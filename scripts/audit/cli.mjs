#!/usr/bin/env node
/** 빌드 결과 검사 명령: node scripts/audit/cli.mjs [dist 폴더] */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { selectAll } from 'css-select';
import { getAttributeValue } from 'domutils';
import { HtmlValidate } from 'html-validate';
import {
  checkAssets,
  checkFeed,
  checkPage,
  checkRobots,
  checkSiteLd,
  checkSitemap,
  checkUnique,
  parseHtml,
  parseXml,
  pngSize,
  sitemapEntries,
  sitemapIndexLocs,
} from './lib.mjs';

export const BUDGET = {
  html: 30_000,
  css: 50_000,
  js: 20_000,
};

const VALIDATE_CONFIG = {
  extends: ['html-validate:recommended'],
  rules: {
    'valid-id': ['error', { relaxed: true }],
    'no-inline-style': 'off',
    'attribute-boolean-style': 'off',
    'void-style': 'off',
    'no-trailing-whitespace': 'off',
    'long-title': 'off',
  },
};

const dist = process.argv[2] ?? 'dist';
const site = process.env.SITE_URL ?? 'https://choijiho.com';

if (!existsSync(dist)) {
  console.error(`${dist} 폴더가 없다. 먼저 빌드한다.`);
  process.exit(2);
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = walk(dist);
const htmlFiles = files.filter((f) => f.endsWith('.html'));

function toPath(file) {
  const rel = relative(dist, file).split(sep).join('/');
  if (rel === 'index.html') return '/';
  if (rel.endsWith('/index.html')) return `/${rel.slice(0, -'index.html'.length)}`;
  return `/${rel.replace(/\.html$/, '/')}`;
}

function fileFor(path) {
  const clean = path.split('#')[0].split('?')[0];
  if (clean.endsWith('/')) {
    const index = join(dist, clean, 'index.html');
    if (existsSync(index)) return index;
    const flat = join(dist, `${clean.slice(0, -1)}.html`);
    return existsSync(flat) ? flat : undefined;
  }
  const file = join(dist, clean);
  return existsSync(file) && statSync(file).isFile() ? file : undefined;
}

const docs = new Map();
function docFor(path) {
  const file = fileFor(path);
  if (!file || !file.endsWith('.html')) return undefined;
  if (!docs.has(file)) docs.set(file, parseHtml(readFileSync(file, 'utf8')));
  return docs.get(file);
}

const idCache = new Map();
const ctx = {
  site,
  exists: (path) => Boolean(fileFor(path)),
  ids: (path) => {
    if (!idCache.has(path)) {
      const doc = docFor(path);
      const ids = new Set(doc ? selectAll('[id]', doc).map((el) => getAttributeValue(el, 'id')) : []);
      idCache.set(path, ids);
    }
    return idCache.get(path);
  },
  png: (path) => {
    const file = fileFor(path);
    return file ? pngSize(readFileSync(file)) : undefined;
  },
};

const pages = htmlFiles.map((file) => ({ path: toPath(file), file, doc: docFor(toPath(file)) }));
const issues = [];

const validator = new HtmlValidate(VALIDATE_CONFIG);
for (const page of pages) {
  const report = await validator.validateFile(page.file);
  for (const result of report.results) {
    for (const m of result.messages) {
      issues.push({ rule: `html:${m.ruleId}`, path: page.path, message: `${m.line}:${m.column} ${m.message}` });
    }
  }
}

for (const page of pages) issues.push(...checkPage(page, ctx));

issues.push(...checkUnique(pages));
issues.push(...checkSiteLd(pages, site));
const home = pages.find((p) => p.path === '/');
if (home) issues.push(...checkAssets(home, ctx));

const indexFile = fileFor('/sitemap-index.xml');
if (!indexFile) {
  issues.push({ rule: 'sitemap', path: '/sitemap-index.xml', message: '없다' });
} else {
  const entries = sitemapIndexLocs(parseXml(readFileSync(indexFile, 'utf8'))).flatMap((loc) => {
    const file = fileFor(new URL(loc).pathname);
    return file ? sitemapEntries(parseXml(readFileSync(file, 'utf8'))) : [];
  });
  issues.push(...checkSitemap(entries, pages, site, ctx));
}

const feedFile = fileFor('/rss.xml');
if (feedFile) issues.push(...checkFeed(parseXml(readFileSync(feedFile, 'utf8')), site, ctx));
else issues.push({ rule: 'rss', path: '/rss.xml', message: '없다' });

const robotsFile = fileFor('/robots.txt');
if (robotsFile) issues.push(...checkRobots(readFileSync(robotsFile, 'utf8'), site));
else issues.push({ rule: 'robots', path: '/robots.txt', message: '없다' });

const gz = (buffer) => gzipSync(buffer, { level: 9 }).length;
const gzFile = new Map();
const sizeOf = (href) => {
  if (!href || /^https?:/.test(href)) return 0;
  const file = fileFor(href);
  if (!file) return 0;
  if (!gzFile.has(file)) gzFile.set(file, gz(readFileSync(file)));
  return gzFile.get(file);
};
const weights = pages.map((page) => {
  const html = gz(readFileSync(page.file));
  const css = selectAll('link[rel="stylesheet"]', page.doc).reduce((n, el) => n + sizeOf(getAttributeValue(el, 'href')), 0);
  const js = selectAll('script[src]', page.doc).reduce((n, el) => n + sizeOf(getAttributeValue(el, 'src')), 0);
  return { path: page.path, html, css, js };
});
for (const w of weights) {
  for (const key of Object.keys(BUDGET)) {
    if (w[key] > BUDGET[key]) issues.push({ rule: 'budget', path: w.path, message: `${key} ${w[key]}B > 예산 ${BUDGET[key]}B` });
  }
}

const max = (key) => weights.reduce((a, b) => (b[key] > a[key] ? b : a));
console.log(`검사한 페이지 ${pages.length}개 (${dist}, ${site})`);
for (const key of Object.keys(BUDGET)) {
  const m = max(key);
  console.log(`  가장 무거운 ${key}(gzip): ${m.path} ${m[key]}B (예산 ${BUDGET[key]}B)`);
}
if (issues.length === 0) {
  console.log('문제 없음');
  process.exit(0);
}
const byRule = Map.groupBy(issues, (i) => i.rule);
for (const [rule, list] of byRule) {
  console.log(`\n[${rule}] ${list.length}건`);
  for (const i of list.slice(0, 15)) console.log(`  ${i.path}  ${i.message}`);
  if (list.length > 15) console.log(`  … ${list.length - 15}건 더`);
}
console.log(`\n문제 ${issues.length}건`);
process.exit(1);
