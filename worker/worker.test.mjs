// 검토 사이트 Worker 시험. GitHub와 Access는 가짜 fetch로 흉내 낸다.
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { describe, test } from 'node:test';
import { verifyAccess } from './access.mjs';
import { createHandler } from './preview.mjs';
import { base64ToUtf8, commitTitle, dateOf, prepareMarkdown, publish, seoulStamp, titleOf, utf8ToBase64 } from './publish.mjs';

const DRAFT = `---
title: "첫 글: 블로그를 열었다"
description: 요약
date: 2026-12-08
category: tech
draft: true
---

본문이다.
`;

const b64url = (buf) => Buffer.from(buf).toString('base64url');

function makeAccess({ team = 'me.cloudflareaccess.com', aud = 'aud-123', email = 'me@example.com', exp = Math.floor(Date.now() / 1000) + 600 } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
  const head = b64url(JSON.stringify({ alg: 'RS256', kid: 'k1', typ: 'JWT' }));
  const body = b64url(JSON.stringify({ aud: [aud], iss: `https://${team}`, email, exp }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${head}.${body}`);
  const token = `${head}.${body}.${b64url(signer.sign(privateKey))}`;
  const fetchCerts = async (url) => {
    assert.equal(url, `https://${team}/cdn-cgi/access/certs`);
    return Response.json({ keys: [jwk] });
  };
  return { token, fetchCerts, env: { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud } };
}

describe('머리말 다듬기', () => {
  test('draft·sample 줄을 빼고 나머지는 그대로 둔다', () => {
    const out = prepareMarkdown(DRAFT.replace('draft: true', 'draft: true\nsample: false'));
    assert.ok(!/draft:|sample:/.test(out));
    assert.ok(out.includes('title: "첫 글: 블로그를 열었다"'));
    assert.ok(out.endsWith('본문이다.\n'));
    assert.throws(() => prepareMarkdown('머리말 없음'));
  });

  test('제목을 꺼내고, 한글을 base64로 바꾼다', () => {
    assert.equal(titleOf(DRAFT), '첫 글: 블로그를 열었다');
    assert.equal(Buffer.from(utf8ToBase64('한글 ✓'), 'base64').toString('utf8'), '한글 ✓');
    assert.equal(base64ToUtf8(`${utf8ToBase64('한글 ✓').slice(0, 4)}\n${utf8ToBase64('한글 ✓').slice(4)}`), '한글 ✓');
  });

  test('날짜를 주면 date 줄을 바꾸고, 없으면 더한다', () => {
    const stamped = prepareMarkdown(DRAFT, { date: '2026-12-12T07:31:05+09:00' });
    assert.equal(dateOf(stamped), '2026-12-12T07:31:05+09:00');
    assert.equal(stamped.match(/^date:/gm).length, 1);
    assert.equal(dateOf(prepareMarkdown(DRAFT.replace('date: 2026-12-08\n', ''), { date: '2026-12-12T07:31:05+09:00' })), '2026-12-12T07:31:05+09:00');
    assert.equal(dateOf(prepareMarkdown(DRAFT)), '2026-12-08');
    assert.equal(dateOf(prepareMarkdown(DRAFT.replace('category: tech', 'updated: 2026-12-09\ncategory: tech'), { date: '2026-12-12' })), '2026-12-12');
  });

  test('날짜는 한국 시간으로 적는다', () => {
    assert.equal(seoulStamp(new Date('2026-12-11T22:31:05Z')), '2026-12-12T07:31:05+09:00');
    assert.equal(seoulStamp(new Date('2026-12-08T13:00:00Z')), '2026-12-08T22:00:00+09:00');
  });
});

describe('Access 확인', () => {
  const req = (token) => new Request('https://preview.example.com/api/publish', { headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {} });

  test('올바른 토큰은 통과한다', async () => {
    const a = makeAccess();
    assert.deepEqual(await verifyAccess(req(a.token), a.env, { fetchImpl: a.fetchCerts }), { ok: true, email: 'me@example.com' });
  });

  test('설정이 비어 있으면 막는다', async () => {
    const r = await verifyAccess(req('x.y.z'), {});
    assert.equal(r.ok, false);
  });

  test('토큰이 없거나, 대상이 다르거나, 만료됐거나, 허용 이메일이 아니면 막는다', async () => {
    const a = makeAccess();
    assert.equal((await verifyAccess(req(), a.env, { fetchImpl: a.fetchCerts })).ok, false);
    assert.equal((await verifyAccess(req(a.token), { ...a.env, ACCESS_AUD: 'other' }, { fetchImpl: a.fetchCerts })).ok, false);
    const old = makeAccess({ exp: Math.floor(Date.now() / 1000) - 10 });
    assert.match((await verifyAccess(req(old.token), old.env, { fetchImpl: old.fetchCerts })).error, /만료/);
    const r = await verifyAccess(req(a.token), { ...a.env, ALLOWED_EMAILS: 'other@example.com' }, { fetchImpl: a.fetchCerts });
    assert.match(r.error, /허용된 계정/);
  });

  test('서명을 바꾼 토큰은 막는다', async () => {
    const a = makeAccess();
    const [h, , s] = a.token.split('.');
    const forged = `${h}.${b64url(JSON.stringify({ aud: ['aud-123'], iss: 'https://me.cloudflareaccess.com', email: 'evil@example.com', exp: 9999999999 }))}.${s}`;
    assert.match((await verifyAccess(req(forged), a.env, { fetchImpl: a.fetchCerts })).error, /서명/);
  });
});

function fakeGitHub({ existing = false, existingContent, autoMergeError } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const path = String(url).replace('https://api.github.com', '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body, auth: init.headers?.Authorization });
    if (method === 'GET' && path.startsWith('/repos/o/r/git/ref/heads/main')) return Response.json({ object: { sha: 'base-sha' } });
    if (method === 'POST' && path === '/repos/o/r/git/refs') return Response.json({}, { status: 201 });
    if (method === 'GET' && path.startsWith('/repos/o/r/contents/')) return existing ? Response.json({ sha: 'old-blob', content: existingContent }) : Response.json({ message: 'Not Found' }, { status: 404 });
    if (method === 'PUT' && path.startsWith('/repos/o/r/contents/')) return Response.json({}, { status: existing ? 200 : 201 });
    if (method === 'POST' && path === '/repos/o/r/pulls') return Response.json({ number: 7, node_id: 'PR_7', html_url: 'https://github.com/o/r/pull/7' }, { status: 201 });
    if (method === 'POST' && path === '/graphql') return Response.json(autoMergeError ? { errors: [{ message: autoMergeError }] } : { data: {} });
    return Response.json({ message: 'unexpected' }, { status: 500 });
  };
  return { calls, fetchImpl };
}

const ENV = { GITHUB_REPO: 'o/r', GITHUB_BASE: 'main', GITHUB_TOKEN: 'test-token' };
const NOW = new Date('2026-12-08T13:00:00Z');

describe('공개', () => {
  test('새 글: 브랜치 → 파일 → PR → 자동 머지 순서로 부른다', async () => {
    const gh = fakeGitHub();
    const r = await publish({ slug: 'first-post', markdown: DRAFT, env: ENV, by: 'me@example.com', fetchImpl: gh.fetchImpl, now: NOW });
    assert.equal(r.mode, 'new');
    assert.equal(r.prUrl, 'https://github.com/o/r/pull/7');
    assert.equal(r.autoMerge, true);
    assert.deepEqual(gh.calls.map((c) => `${c.method} ${c.path.split('?')[0]}`), [
      'GET /repos/o/r/git/ref/heads/main',
      'POST /repos/o/r/git/refs',
      'GET /repos/o/r/contents/src/content/posts/first-post.md',
      'PUT /repos/o/r/contents/src/content/posts/first-post.md',
      'POST /repos/o/r/pulls',
      'POST /graphql',
    ]);
    assert.equal(gh.calls[1].body.ref, 'refs/heads/publish/first-post-20261208-130000');
    const put = gh.calls[3].body;
    assert.equal(put.branch, 'publish/first-post-20261208-130000');
    assert.equal(put.sha, undefined);
    assert.ok(!Buffer.from(put.content, 'base64').toString('utf8').includes('draft:'));
    assert.equal(dateOf(Buffer.from(put.content, 'base64').toString('utf8')), '2026-12-08T22:00:00+09:00');
    assert.equal(r.date, '2026-12-08T22:00:00+09:00');
    assert.equal(put.message, 'feat(posts): "첫 글: 블로그를 열었다" 글을 올린다');
    assert.equal(gh.calls[4].body.title, put.message);
    assert.equal(gh.calls[5].body.variables.id, 'PR_7');
    assert.ok(gh.calls.every((c) => c.auth === 'Bearer test-token'));
  });

  test('고친 글: 기존 파일의 sha로 덮어쓴다', async () => {
    const gh = fakeGitHub({ existing: true });
    const r = await publish({ slug: 'first-post', markdown: DRAFT, env: ENV, fetchImpl: gh.fetchImpl, now: NOW });
    assert.equal(r.mode, 'update');
    assert.equal(gh.calls[3].body.sha, 'old-blob');
    assert.equal(gh.calls[3].body.message, 'fix(posts): "첫 글: 블로그를 열었다" 글을 고친다');
    assert.equal(gh.calls[4].body.title, gh.calls[3].body.message);
    assert.equal(dateOf(Buffer.from(gh.calls[3].body.content, 'base64').toString('utf8')), '2026-12-08');
  });

  test('고친 글: 공개된 글의 날짜를 그대로 둔다', async () => {
    const live = utf8ToBase64(DRAFT.replace('date: 2026-12-08', 'date: 2026-12-05T08:10:00+09:00').replace('draft: true\n', ''));
    const gh = fakeGitHub({ existing: true, existingContent: live.replace(/(.{60})/g, '$1\n') });
    const r = await publish({ slug: 'first-post', markdown: DRAFT, env: ENV, fetchImpl: gh.fetchImpl, now: NOW });
    assert.equal(r.mode, 'update');
    assert.equal(r.date, '2026-12-05T08:10:00+09:00');
    assert.equal(dateOf(Buffer.from(gh.calls[3].body.content, 'base64').toString('utf8')), '2026-12-05T08:10:00+09:00');
  });

  test('커밋 제목: 형식을 지키고 100자를 넘지 않는다', () => {
    const header = /^(feat|fix)\(posts\): \S.*[^.]$/;
    for (const mode of ['new', 'update']) {
      const short = commitTitle(mode, '짧은 제목');
      assert.match(short, header);
      const long = commitTitle(mode, '아주 긴 제목 '.repeat(30));
      assert.match(long, header);
      assert.ok([...long].length <= 100);
      assert.ok(long.includes('…'));
    }
  });

  test('자동 머지를 못 걸면 PR은 남기고 경고를 준다', async () => {
    const gh = fakeGitHub({ autoMergeError: 'Auto merge is not allowed for this repository' });
    const r = await publish({ slug: 'first-post', markdown: DRAFT, env: ENV, fetchImpl: gh.fetchImpl, now: NOW });
    assert.equal(r.autoMerge, false);
    assert.match(r.warning, /not allowed/);
  });

  test('DRY_RUN이면 GitHub를 부르지 않는다', async () => {
    const gh = fakeGitHub();
    const r = await publish({ slug: 'first-post', markdown: DRAFT, env: { ...ENV, DRY_RUN: '1' }, fetchImpl: gh.fetchImpl, now: NOW });
    assert.equal(r.dryRun, true);
    assert.equal(gh.calls.length, 0);
  });

  test('토큰이 없거나 slug가 틀리면 멈춘다', async () => {
    await assert.rejects(() => publish({ slug: 'first-post', markdown: DRAFT, env: { GITHUB_REPO: 'o/r' } }), /GITHUB_TOKEN/);
    await assert.rejects(() => publish({ slug: '../x', markdown: DRAFT, env: ENV }), /slug/);
  });
});

describe('Worker 요청 처리', () => {
  const assets = {
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === '/review/source/first-post.md') return new Response(DRAFT);
      return new Response('static', { status: pathname === '/' ? 200 : 404 });
    },
  };

  test('Access를 통과하면 초안을 읽어 공개한다', async () => {
    const a = makeAccess();
    const gh = fakeGitHub();
    const handler = createHandler({ fetchImpl: async (url, init) => (String(url).includes('cloudflareaccess') ? a.fetchCerts(url) : gh.fetchImpl(url, init)), now: () => NOW });
    const res = await handler.fetch(
      new Request('https://preview.example.com/api/publish', {
        method: 'POST',
        headers: { Origin: 'https://preview.example.com', 'Cf-Access-Jwt-Assertion': a.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: 'first-post' }),
      }),
      { ...ENV, ...a.env, ASSETS: assets },
    );
    assert.equal(res.status, 200);
    assert.equal((await res.json()).prNumber, 7);
  });

  test('다른 출처, GET, 없는 초안, 틀린 slug는 막는다', async () => {
    const handler = createHandler();
    const env = { ...ENV, DEV_ALLOW_NO_ACCESS: '1', DRY_RUN: '1', ASSETS: assets };
    const post = (body, origin = 'https://preview.example.com') =>
      handler.fetch(new Request('https://preview.example.com/api/publish', { method: 'POST', headers: { Origin: origin }, body: JSON.stringify(body) }), env);
    assert.equal((await post({ slug: 'first-post' }, 'https://evil.example.com')).status, 403);
    assert.equal((await handler.fetch(new Request('https://preview.example.com/api/publish'), env)).status, 405);
    assert.equal((await post({ slug: 'missing-post' })).status, 404);
    assert.equal((await post({ slug: '../../etc' })).status, 400);
    const ok = await post({ slug: 'first-post' });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).dryRun, true);
  });

  test('API가 아닌 주소는 정적 파일로 넘긴다', async () => {
    const res = await createHandler().fetch(new Request('https://preview.example.com/'), { ASSETS: assets });
    assert.equal(await res.text(), 'static');
  });
});
