import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  checkFeed,
  checkPage,
  checkRobots,
  checkSitemap,
  checkUnique,
  parseHtml,
  parseXml,
  sitemapEntries,
} from './lib.mjs';

const SITE = 'https://example.com';

function postHtml({ head = '', body = '', ld } = {}) {
  const data = ld ?? {
    '@context': 'https://schema.org',
    '@type': 'BlogPosting',
    headline: '제목',
    description: '요약',
    datePublished: '2026-12-05T09:00:00+09:00',
    dateModified: '2026-12-05T09:00:00+09:00',
    author: { '@type': 'Person', name: '지호', url: `${SITE}/about/` },
    image: [`${SITE}/og/default.png`],
    mainEntityOfPage: { '@type': 'WebPage', '@id': `${SITE}/posts/a/` },
  };
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="alternate" type="application/rss+xml" title="지호" href="${SITE}/rss.xml">
<title>제목 · 지호</title>
<meta name="description" content="요약">
<link rel="canonical" href="${SITE}/posts/a/">
<meta property="og:type" content="article"><meta property="og:title" content="제목 · 지호">
<meta property="og:description" content="요약"><meta property="og:url" content="${SITE}/posts/a/">
<meta property="og:site_name" content="지호"><meta property="og:locale" content="ko_KR">
<meta property="og:image" content="${SITE}/og/default.png"><meta property="og:image:alt" content="지호">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="article:published_time" content="2026-12-05T09:00:00+09:00">
<meta property="article:modified_time" content="2026-12-05T09:00:00+09:00">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${JSON.stringify(data)}</script>${head}
</head><body><a class="skip-link" href="#main" lang="en">Skip to content</a>
<header><nav aria-label="Main" lang="en"><a href="/posts/">Posts</a></nav></header>
<main id="main"><article><h1>제목</h1><a rel="author" href="/about/">지호</a><time datetime="2026-12-05">2026년 12월 5일</time>
<h2 id="s1">소제목</h2><p><a href="#s1">소제목으로</a></p>${body}</article></main>
<footer lang="en"><a href="/rss.xml">RSS</a></footer></body></html>`;
}

const ctx = {
  site: SITE,
  exists: (p) => ['/posts/', '/about/', '/rss.xml', '/posts/a/'].includes(p),
  ids: (p) => new Set(p === '/posts/a/' ? ['s1', 'main'] : []),
};
const rules = (html) => checkPage({ path: '/posts/a/', doc: parseHtml(html) }, ctx).map((i) => i.rule);

describe('페이지 검사', () => {
  test('조건을 다 갖춘 글은 문제가 없다', () => {
    assert.deepEqual(checkPage({ path: '/posts/a/', doc: parseHtml(postHtml()) }, ctx), []);
  });

  test('그림에 alt·크기가 없으면 잡는다', () => {
    assert.deepEqual(rules(postHtml({ body: '<img src="/x.png">' })), ['img-alt', 'img-size']);
  });

  test('어디로 가는지 모를 링크 글자, 없는 주소, 끝 / 빠짐을 잡는다', () => {
    const found = rules(postHtml({ body: '<a href="/posts/">여기</a><a href="/nope/">없음</a><a href="/about">About</a>' }));
    assert.deepEqual(found, ['link-text', 'link', 'link']);
  });

  test('영어 메뉴 글자에 lang="en"이 없으면 잡는다', () => {
    const html = postHtml().replace('<nav aria-label="Main" lang="en">', '<nav aria-label="Main">');
    assert.deepEqual(rules(html), ['lang-parts']);
  });

  test('확대를 막는 viewport, 빠진 RSS 자동 발견 링크를 잡는다', () => {
    const html = postHtml()
      .replace('width=device-width, initial-scale=1', 'width=device-width, initial-scale=1, maximum-scale=1')
      .replace(/<link rel="alternate"[^>]*>/, '');
    assert.deepEqual(rules(html), ['viewport', 'feed-link']);
  });

  test('제목 단계를 건너뛰거나 h1이 둘이면 잡는다', () => {
    assert.deepEqual(rules(postHtml({ body: '<h4>너무 깊다</h4><h1>또</h1>' })), ['h1', 'heading-order']);
  });

  test('구조화 데이터의 날짜에 시간대가 없거나 글쓴이 주소가 없으면 잡는다', () => {
    const ld = { '@type': 'BlogPosting', headline: '제목', description: '요약', datePublished: '2026-12-05', dateModified: '2026-12-05T09:00:00+09:00', author: { name: '지호' }, image: `${SITE}/og.png`, url: `${SITE}/posts/a/` };
    assert.deepEqual(rules(postHtml({ ld })), ['jsonld', 'jsonld']);
  });

  test('보이는 게시일과 구조화 데이터의 게시일이 다르면 잡는다', () => {
    const html = postHtml().replace('<time datetime="2026-12-05">', '<time datetime="2026-12-04">');
    assert.deepEqual(rules(html), ['date']);
  });
});

describe('사이트 검사', () => {
  test('제목·설명이 겹치면 잡는다(noindex는 뺀다)', () => {
    const page = (path, robots = '') => ({ path, doc: parseHtml(`<title>같다</title><meta name="description" content="같다">${robots}`) });
    const issues = checkUnique([page('/a/'), page('/b/'), page('/c/', '<meta name="robots" content="noindex">')]);
    assert.deepEqual(issues.map((i) => i.rule), ['unique-title', 'unique-description']);
  });

  test('sitemap: 글의 lastmod가 수정일과 다르거나, noindex 페이지가 있거나, 빠진 페이지를 잡는다', () => {
    const pages = [
      { path: '/posts/a/', doc: parseHtml(postHtml()) },
      { path: '/styleguide/', doc: parseHtml('<meta name="robots" content="noindex">') },
      { path: '/about/', doc: parseHtml('<title>About</title>') },
    ];
    const xml = parseXml(`<urlset><url><loc>${SITE}/posts/a/</loc><lastmod>2026-12-01T00:00:00+09:00</lastmod></url><url><loc>${SITE}/styleguide/</loc></url></urlset>`);
    const exists = (p) => pages.some((x) => x.path === p);
    const messages = checkSitemap(sitemapEntries(xml), pages, SITE, { exists }).map((i) => i.message);
    assert.equal(messages.length, 3);
    assert.match(messages[0], /lastmod/);
    assert.match(messages[1], /noindex/);
    assert.match(messages[2], /\/about\//);
  });

  test('sitemap: lastmod 표기가 달라도 한국 시간으로 같은 날이면 통과한다', () => {
    const pages = [{ path: '/posts/a/', doc: parseHtml(postHtml()) }];
    const xml = parseXml(`<urlset><url><loc>${SITE}/posts/a/</loc><lastmod>2026-12-04T23:10:00.000Z</lastmod></url></urlset>`);
    const issues = checkSitemap(sitemapEntries(xml), pages, SITE, { exists: () => true });
    assert.deepEqual(issues, []);
  });

  test('RSS: self 링크, RFC 822 날짜, guid를 본다', () => {
    const good = `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>지호</title><link>${SITE}/</link><description>d</description><language>ko</language>
<atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml"/>
<item><title>t</title><link>${SITE}/posts/a/</link><guid isPermaLink="true">${SITE}/posts/a/</guid><description>d</description><pubDate>Sat, 05 Dec 2026 00:00:00 GMT</pubDate></item></channel></rss>`;
    assert.deepEqual(checkFeed(parseXml(good), SITE, ctx), []);
    const bad = good.replace(/<atom:link[^>]*\/>/, '').replace('Sat, 05 Dec 2026 00:00:00 GMT', '2026-12-05');
    assert.equal(checkFeed(parseXml(bad), SITE, ctx).length, 2);
  });

  test('robots.txt: 전체 막기와 Sitemap 줄', () => {
    assert.deepEqual(checkRobots(`User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap-index.xml\n`, SITE), []);
    assert.equal(checkRobots('User-agent: *\nDisallow: /\n', SITE).length, 2);
  });
});
