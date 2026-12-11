/** 빌드 결과(HTML)를 검사하는 규칙 함수. 파일 읽기는 cli.mjs가 한다. */
import { selectAll, selectOne } from 'css-select';
import { getAttributeValue, textContent } from 'domutils';
import { parseDocument } from 'htmlparser2';

export function parseHtml(html) {
  return parseDocument(html);
}

export function parseXml(xml) {
  return parseDocument(xml, { xmlMode: true });
}

const attr = (el, name) => (el ? getAttributeValue(el, name) : undefined);
const text = (el) => (el ? textContent(el).replace(/\s+/g, ' ').trim() : '');
const meta = (doc, key) => {
  const el =
    selectOne(`meta[property="${key}"]`, doc) ?? selectOne(`meta[name="${key}"]`, doc);
  return attr(el, 'content');
};

export function langOf(el) {
  for (let node = el; node; node = node.parent) {
    const lang = attr(node, 'lang');
    if (lang) return lang;
  }
  return undefined;
}

export function accessibleName(el) {
  const label = attr(el, 'aria-label');
  if (label) return label.trim();
  const own = text(el);
  if (own) return own;
  return selectAll('img[alt]', el)
    .map((img) => attr(img, 'alt'))
    .join(' ')
    .trim();
}

export const GENERIC_LINK_TEXT =
  /^(here|click|click here|more|read more|link|this|view all|여기|이곳|클릭|링크|더보기|더 보기|자세히)$/i;

const RFC822 = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} (GMT|[+-]\d{4})$/;
const ISO_WITH_TZ = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

export function jsonLdBlocks(doc) {
  return selectAll('script[type="application/ld+json"]', doc).map((el) => {
    try {
      return { ok: true, value: JSON.parse(textContent(el)) };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  });
}

export function findLd(doc, type) {
  const nodes = [];
  for (const block of jsonLdBlocks(doc)) {
    if (!block.ok) continue;
    const list = Array.isArray(block.value) ? block.value : [block.value];
    for (const item of list) {
      if (item?.['@graph']) nodes.push(...item['@graph']);
      else nodes.push(item);
    }
  }
  return nodes.filter((n) => [n?.['@type']].flat().includes(type));
}

export function pageInfo(doc) {
  const robots = meta(doc, 'robots') ?? '';
  return {
    lang: attr(selectOne('html', doc), 'lang'),
    title: text(selectOne('title', doc)),
    description: meta(doc, 'description') ?? '',
    canonical: attr(selectOne('link[rel="canonical"]', doc), 'href'),
    noindex: /noindex/i.test(robots),
    ogType: meta(doc, 'og:type'),
  };
}

/**
 * @param {{ path: string, doc: any }} page
 * @param {{ site: string, exists: (p: string) => boolean, ids: (p: string) => Set<string> }} ctx
 * @returns {{ rule: string, path: string, message: string }[]}
 */
export function checkPage(page, ctx) {
  const { path, doc } = page;
  const issues = [];
  const fail = (rule, message) => issues.push({ rule, path, message });
  const info = pageInfo(doc);
  const site = ctx.site.replace(/\/$/, '');
  const is404 = path === '/404/' || path === '/404.html';

  if (info.lang !== 'ko') fail('lang', `<html lang>이 ko가 아니다: ${info.lang}`);

  const viewport = attr(selectOne('meta[name="viewport"]', doc), 'content') ?? '';
  if (!/width=device-width/.test(viewport)) fail('viewport', 'meta viewport에 width=device-width가 없다');
  if (/user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0*)?(?![\d.])/.test(viewport)) fail('viewport', `확대를 막는다: ${viewport}`);
  if (!selectOne('meta[charset]', doc)) fail('charset', 'meta charset이 없다');

  const feed = attr(selectOne('link[rel="alternate"][type="application/rss+xml"]', doc), 'href');
  if (feed !== `${site}/rss.xml`) fail('feed-link', `RSS 자동 발견 링크가 ${site}/rss.xml가 아니다: ${feed}`);

  if (!info.title) fail('title', '<title>이 비었다');
  if (!info.description) fail('description', 'meta description이 비었다');

  if (!info.noindex) {
    const expected = `${site}${path}`;
    if (info.canonical !== expected) fail('canonical', `canonical이 ${expected}가 아니다: ${info.canonical}`);
  }

  const headings = selectAll('h1, h2, h3, h4, h5, h6', doc);
  const h1s = headings.filter((h) => h.name === 'h1');
  if (h1s.length !== 1) fail('h1', `h1이 ${h1s.length}개다`);
  let prev = 0;
  for (const h of headings) {
    const level = Number(h.name[1]);
    if (prev && level > prev + 1) fail('heading-order', `h${prev} 다음에 h${level}: "${text(h).slice(0, 40)}"`);
    prev = level;
  }

  const mains = selectAll('main', doc);
  if (mains.length !== 1) fail('landmark', `main이 ${mains.length}개다`);
  if (!selectOne('a.skip-link[href="#main"]', doc) || attr(mains[0], 'id') !== 'main') {
    fail('landmark', '본문 건너뛰기 링크(#main)가 없거나 main에 id가 없다');
  }
  if (!selectOne('header', doc) || !selectOne('nav', doc) || !selectOne('footer', doc)) {
    fail('landmark', 'header, nav, footer 중 빠진 것이 있다');
  }

  if (!is404) {
    for (const key of ['og:title', 'og:description', 'og:type', 'og:url', 'og:site_name', 'og:locale', 'og:image', 'og:image:alt', 'og:image:width', 'og:image:height']) {
      if (!meta(doc, key)) fail('og', `${key}가 없다`);
    }
    const ogImage = meta(doc, 'og:image');
    if (ogImage && !/^https?:\/\//.test(ogImage)) fail('og', `og:image는 절대 주소여야 한다: ${ogImage}`);
    if (!info.noindex && meta(doc, 'og:url') !== info.canonical) fail('og', 'og:url이 canonical과 다르다');
    if (meta(doc, 'twitter:card') !== 'summary_large_image') fail('og', 'twitter:card가 summary_large_image가 아니다');
  }

  if (info.ogType === 'article') {
    for (const key of ['article:published_time', 'article:modified_time']) {
      const v = meta(doc, key);
      if (!v || !ISO_WITH_TZ.test(v)) fail('article', `${key}가 없거나 시간대가 없다: ${v}`);
    }
    const [post] = findLd(doc, 'BlogPosting');
    if (!post) {
      fail('jsonld', 'BlogPosting 구조화 데이터가 없다');
    } else {
      if (post.headline !== text(h1s[0])) fail('jsonld', 'headline이 h1과 다르다');
      for (const key of ['datePublished', 'dateModified']) {
        if (!ISO_WITH_TZ.test(post[key] ?? '')) fail('jsonld', `${key}가 없거나 시간대가 없다: ${post[key]}`);
      }
      if (!post.author?.name || !/^https?:\/\//.test(post.author?.url ?? '')) fail('jsonld', 'author.name과 author.url(절대 주소)이 필요하다');
      if (!post.image || ![post.image].flat().every((u) => /^https?:\/\//.test(typeof u === 'string' ? u : u?.url))) {
        fail('jsonld', 'image(절대 주소)가 필요하다');
      }
      if (!post.description) fail('jsonld', 'description이 없다');
      const url = post.mainEntityOfPage?.['@id'] ?? post.mainEntityOfPage ?? post.url;
      if (url !== info.canonical) fail('jsonld', 'mainEntityOfPage가 canonical과 다르다');
      const visible = attr(selectOne('article time[datetime]', doc), 'datetime');
      if (!visible || !String(post.datePublished).startsWith(visible)) {
        fail('date', `보이는 게시일(${visible})과 datePublished(${post.datePublished})가 다르다`);
      }
    }
    const byline = selectOne('article a[rel~="author"]', doc);
    if (!byline || !text(byline)) fail('byline', '글쓴이 이름(rel=author 링크)이 없다');
  }

  for (const block of jsonLdBlocks(doc)) if (!block.ok) fail('jsonld', `JSON-LD를 읽을 수 없다: ${block.error}`);

  for (const img of selectAll('img', doc)) {
    const src = attr(img, 'src') ?? '';
    if (attr(img, 'alt') === undefined) fail('img-alt', `alt가 없다: ${src}`);
    const w = Number(attr(img, 'width'));
    const h = Number(attr(img, 'height'));
    if (!(w > 0 && h > 0)) fail('img-size', `width·height가 없다(레이아웃 밀림): ${src}`);
  }

  for (const el of selectAll('nav a, button, .section-head h1, .section-head h2, .section-head a, .tag, .pill, footer a, .skip-link', doc)) {
    const t = text(el);
    if (!/[A-Za-z]{2,}/.test(t) || /[\u3131-\uD79D]/.test(t)) continue;
    if (langOf(el) !== 'en') fail('lang-parts', `영어 글자에 lang="en"이 없다: "${t.slice(0, 30)}"`);
  }

  const pageIds = ctx.ids(path);
  for (const a of selectAll('a[href]', doc)) {
    const href = attr(a, 'href');
    const name = accessibleName(a);
    if (!name) fail('link-name', `이름 없는 링크: ${href}`);
    else if (GENERIC_LINK_TEXT.test(name)) fail('link-text', `어디로 가는지 모를 링크 글자 "${name}": ${href}`);
    checkHref(href, { path, site, pageIds, ctx, fail });
  }
  for (const button of selectAll('button', doc)) {
    if (!accessibleName(button)) fail('link-name', '이름 없는 버튼');
  }

  return issues;
}

function checkHref(href, { path, site, pageIds, ctx, fail }) {
  if (href === '#' || href === '') return fail('link', `빈 링크: "${href}"`);
  if (href.startsWith('#')) {
    if (!pageIds.has(decodeURIComponent(href.slice(1)))) fail('link', `없는 위치로 가는 링크: ${href}`);
    return;
  }
  let url;
  try {
    url = new URL(href, `${site}${path}`);
  } catch {
    return fail('link', `주소를 읽을 수 없다: ${href}`);
  }
  if (url.origin !== new URL(site).origin) return;
  let target = decodeURIComponent(url.pathname);
  const isFile = /\.[a-z0-9]+$/i.test(target);
  if (!isFile && !target.endsWith('/')) {
    fail('link', `끝에 /가 없다(돌려보내기 생김): ${href}`);
    target += '/';
  }
  if (!ctx.exists(target)) return fail('link', `없는 주소: ${href}`);
  if (url.hash && !ctx.ids(target).has(decodeURIComponent(url.hash.slice(1)))) fail('link', `없는 위치: ${href}`);
}

export function checkUnique(pages) {
  const issues = [];
  for (const key of ['title', 'description']) {
    const seen = new Map();
    for (const p of pages) {
      const info = pageInfo(p.doc);
      if (info.noindex) continue;
      const v = info[key];
      if (!v) continue;
      if (seen.has(v)) issues.push({ rule: `unique-${key}`, path: p.path, message: `${seen.get(v)}와 ${key}가 같다: "${v}"` });
      else seen.set(v, p.path);
    }
  }
  return issues;
}

export function checkSiteLd(pages, site) {
  const issues = [];
  const base = site.replace(/\/$/, '');
  const home = pages.find((p) => p.path === '/');
  const [website] = home ? findLd(home.doc, 'WebSite') : [];
  if (!website?.name || website?.url !== `${base}/`) issues.push({ rule: 'jsonld', path: '/', message: 'WebSite(name, url)가 없다' });
  const about = pages.find((p) => p.path === '/about/');
  const [profile] = about ? findLd(about.doc, 'ProfilePage') : [];
  if (!profile?.mainEntity?.name) issues.push({ rule: 'jsonld', path: '/about/', message: 'ProfilePage(mainEntity.name)가 없다' });
  return issues;
}

function seoulDay(value) {
  const time = Date.parse(value);
  return Number.isNaN(time) ? '' : new Date(time + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * @param {{ loc: string, lastmod?: string }[]} entries
 * @param {{ path: string, doc: any }[]} pages
 */
export function checkSitemap(entries, pages, site, ctx) {
  const issues = [];
  const base = site.replace(/\/$/, '');
  const fail = (message) => issues.push({ rule: 'sitemap', path: '/sitemap-index.xml', message });
  const listed = new Set();
  for (const { loc, lastmod } of entries) {
    if (!loc.startsWith(`${base}/`)) {
      fail(`절대 주소가 아니거나 다른 사이트다: ${loc}`);
      continue;
    }
    const path = loc.slice(base.length);
    listed.add(path);
    if (!ctx.exists(path)) fail(`없는 주소: ${loc}`);
    const page = pages.find((p) => p.path === path);
    if (page && pageInfo(page.doc).noindex) fail(`noindex 페이지가 들어 있다: ${path}`);
    if (page && pageInfo(page.doc).ogType === 'article') {
      const modified = meta(page.doc, 'article:modified_time') ?? '';
      if (!lastmod) fail(`글 주소에 lastmod가 없다: ${path}`);
      else if (seoulDay(modified) !== seoulDay(lastmod)) fail(`lastmod(${lastmod})가 글 수정일(${modified})과 다르다: ${path}`);
    }
  }
  for (const p of pages) {
    if (p.path === '/404/' || pageInfo(p.doc).noindex) continue;
    if (!listed.has(p.path)) fail(`색인할 페이지가 빠졌다: ${p.path}`);
  }
  return issues;
}

export function sitemapEntries(xmlDoc) {
  return selectAll('url', xmlDoc).map((u) => ({
    loc: text(selectOne('loc', u)),
    lastmod: text(selectOne('lastmod', u)) || undefined,
  }));
}

export function sitemapIndexLocs(xmlDoc) {
  return selectAll('sitemap > loc', xmlDoc).map(text);
}

export function checkFeed(xmlDoc, site, ctx) {
  const issues = [];
  const base = site.replace(/\/$/, '');
  const fail = (message) => issues.push({ rule: 'rss', path: '/rss.xml', message });
  const channel = selectOne('rss > channel', xmlDoc);
  if (!channel) return [{ rule: 'rss', path: '/rss.xml', message: 'rss > channel이 없다' }];
  const child = (el, name) => el.children.find((c) => c.name === name);
  for (const name of ['title', 'link', 'description', 'language']) {
    if (!text(child(channel, name))) fail(`channel ${name}가 없다`);
  }
  const self = channel.children.find((c) => c.name === 'atom:link' && attr(c, 'rel') === 'self');
  if (attr(self, 'href') !== `${base}/rss.xml`) fail('atom:link rel="self"가 없거나 주소가 다르다');
  for (const item of channel.children.filter((c) => c.name === 'item')) {
    const link = text(child(item, 'link'));
    const label = text(child(item, 'title')) || link;
    if (!text(child(item, 'title'))) fail(`item title이 없다: ${link}`);
    if (!text(child(item, 'description'))) fail(`item description이 없다: ${label}`);
    if (!text(child(item, 'guid'))) fail(`item guid가 없다: ${label}`);
    if (!RFC822.test(text(child(item, 'pubDate')))) fail(`pubDate가 RFC 822 꼴이 아니다: ${label}`);
    if (!link.startsWith(`${base}/`) || !ctx.exists(link.slice(base.length))) fail(`item link가 없는 주소다: ${link}`);
  }
  return issues;
}

export function checkRobots(body, site) {
  const issues = [];
  const base = site.replace(/\/$/, '');
  if (/^Disallow:\s*\/\s*$/m.test(body)) issues.push({ rule: 'robots', path: '/robots.txt', message: '사이트 전체를 막고 있다' });
  if (!body.includes(`Sitemap: ${base}/sitemap-index.xml`)) issues.push({ rule: 'robots', path: '/robots.txt', message: 'Sitemap 줄이 없다' });
  return issues;
}

export function pngSize(buffer) {
  const sig = '89504e470d0a1a0a';
  if (buffer.subarray(0, 8).toString('hex') !== sig) return undefined;
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

export function checkAssets(home, ctx) {
  const issues = [];
  const fail = (message) => issues.push({ rule: 'assets', path: '/', message });
  const icons = selectAll('link[rel="icon"]', home.doc);
  if (!icons.length) fail('파비콘(link rel=icon)이 없다');
  for (const icon of icons) if (!ctx.exists(attr(icon, 'href'))) fail(`파비콘 파일이 없다: ${attr(icon, 'href')}`);
  if (!ctx.exists('/favicon.ico')) fail('/favicon.ico가 없다');
  const touch = selectOne('link[rel="apple-touch-icon"]', home.doc);
  const touchSize = touch && ctx.png(attr(touch, 'href'));
  if (!touchSize || touchSize.width !== 180 || touchSize.height !== 180) fail('apple-touch-icon(180×180 PNG)이 없다');
  const og = meta(home.doc, 'og:image');
  if (og) {
    const path = new URL(og).pathname;
    const size = ctx.png(path);
    const w = Number(meta(home.doc, 'og:image:width'));
    const h = Number(meta(home.doc, 'og:image:height'));
    if (!size) fail(`og:image 파일이 없거나 PNG가 아니다: ${path}`);
    else if (size.width !== w || size.height !== h) fail(`og:image 크기(${size.width}×${size.height})가 메타(${w}×${h})와 다르다`);
    else if (size.width * size.height < 50_000) fail('og:image가 너무 작다(5만 화소 미만)');
  }
  return issues;
}
