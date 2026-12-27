// 새 글 알림 시험. 암호화는 RFC 8291 예제 값으로, Buttondown·푸시 서비스·GitHub는 가짜 fetch로 흉내 낸다.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { base64UrlToBytes } from './access.mjs';
import { fakeD1 } from './fake-d1.mjs';
import { MAX_SUBSCRIPTIONS, QUEUE_DAYS, cleanEndpoint, enqueuePost, handleNotify, sendQueued } from './notify.mjs';
import { createHandler } from './preview.mjs';
import { toB64Url } from './session.mjs';
import { encryptPayload, parseVapidKey, vapidAuthorization, vapidPublicKey } from './webpush.mjs';

const ORIGIN = 'https://preview.example.com';
const SITE = 'https://blog.example.com';
const NOW = Date.parse('2026-12-17T03:00:00Z');
const FCM = 'https://fcm.googleapis.com/fcm/send/abc123';

async function vapidJwk() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { kty: 'EC', crv: 'P-256', x, y, d };
}

async function browserKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return { p256dh: toB64Url(raw), auth: toB64Url(crypto.getRandomValues(new Uint8Array(16))) };
}

async function makeEnv(extra = {}) {
  return { COMMENTS: fakeD1(), SITE_URL: SITE, VAPID_PRIVATE_KEY: JSON.stringify(await vapidJwk()), BUTTONDOWN_API_KEY: 'bd-key', ...extra };
}

const req = (path, { method = 'GET', body, origin = ORIGIN, headers = {} } = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: { ...(origin ? { Origin: origin } : {}), 'Content-Type': 'application/json', ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

function fakeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const call = { url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body };
    calls.push(call);
    for (const [match, respond] of routes) if (call.url.startsWith(match)) return respond(call);
    return assert.fail(`예상하지 못한 요청: ${call.method} ${call.url}`);
  };
  return { calls, fetchImpl };
}

const ctx = (fetchImpl = async () => assert.fail('fetch 호출 없음'), admin = false) => ({ fetchImpl, now: NOW, isAdmin: async () => admin });

describe('푸시 암호화와 서명', () => {
  test('RFC 8291 예제 값과 같은 결과를 낸다', async () => {
    const pub = base64UrlToBytes('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const sender = { x: toB64Url(pub.slice(1, 33)), y: toB64Url(pub.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' };
    const out = await encryptPayload(
      new TextEncoder().encode('When I grow up, I want to be a watermelon'),
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      { salt: base64UrlToBytes('DGv6ra1nlYgDCS1FRnbzlw'), sender },
    );
    assert.equal(
      toB64Url(out),
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  test('VAPID 토큰은 공개 키로 검증되고 대상·만료·연락처를 담는다', async () => {
    const jwk = await vapidJwk();
    const header = await vapidAuthorization(FCM, jwk, SITE, NOW);
    const [, token, key] = header.match(/^vapid t=([^,]+), k=(.+)$/);
    assert.equal(key, vapidPublicKey(jwk));
    const [h, p, s] = token.split('.');
    const pubKey = await crypto.subtle.importKey('raw', base64UrlToBytes(key), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pubKey, base64UrlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
    assert.ok(ok);
    const claims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(p)));
    assert.equal(claims.aud, 'https://fcm.googleapis.com');
    assert.equal(claims.sub, SITE);
    assert.ok(claims.exp > NOW / 1000 && claims.exp <= NOW / 1000 + 24 * 3600);
  });

  test('VAPID 키 형식이 틀리면 읽지 않는다', () => {
    assert.equal(parseVapidKey(''), null);
    assert.equal(parseVapidKey('{"kty":"EC","crv":"P-256","x":"a","y":"b"}'), null);
    assert.equal(parseVapidKey('not json'), null);
  });

  test('푸시 주소는 https와 알려진 푸시 서비스만 받는다', () => {
    assert.equal(cleanEndpoint(FCM), FCM);
    assert.ok(cleanEndpoint('https://web.push.apple.com/QGx'));
    assert.ok(cleanEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x'));
    assert.equal(cleanEndpoint('http://fcm.googleapis.com/x'), null);
    assert.equal(cleanEndpoint('https://evil.example.com/fcm.googleapis.com'), null);
    assert.equal(cleanEndpoint('https://fcm.googleapis.com.evil.com/x'), null);
    assert.equal(cleanEndpoint(`https://fcm.googleapis.com/${'a'.repeat(1000)}`), null);
  });
});

describe('알림 설정 조회와 서비스 워커', () => {
  test('설정이 없으면 둘 다 꺼져 있다', async () => {
    const res = await handleNotify(req('/api/notify'), {}, ctx());
    assert.deepEqual(await res.json(), { email: false, push: null, admin: false });
  });

  test('설정이 있으면 이메일과 공개 키를 알린다', async () => {
    const env = await makeEnv();
    const data = await (await handleNotify(req('/api/notify'), env, ctx())).json();
    assert.equal(data.email, true);
    assert.equal(data.push, vapidPublicKey(parseVapidKey(env.VAPID_PRIVATE_KEY)));
    assert.equal(base64UrlToBytes(data.push).length, 65);
  });

  test('서비스 워커는 사이트 전체 범위로 내려 준다', async () => {
    const res = await handleNotify(req('/api/notify/sw.js'), {}, ctx());
    assert.equal(res.headers.get('Service-Worker-Allowed'), '/');
    assert.match(res.headers.get('Content-Type'), /javascript/);
    assert.match(await res.text(), /showNotification/);
  });

  test('다른 API 경로는 넘긴다', async () => {
    assert.equal(await handleNotify(req('/api/comments'), {}, ctx()), null);
  });
});

describe('이메일 구독', () => {
  const buttondown = (status, data = {}) => fakeFetch([['https://api.buttondown.com/v1/subscribers', () => Response.json(data, { status })]]);

  test('Buttondown에 주소와 방문자 IP를 넘긴다', async () => {
    const env = await makeEnv();
    const bd = buttondown(201, { id: 'sub_1' });
    const res = await handleNotify(req('/api/notify/email', { method: 'POST', body: { email: ' me@example.com ' }, headers: { 'CF-Connecting-IP': '203.0.113.9' } }), env, ctx(bd.fetchImpl));
    assert.equal(res.status, 201);
    assert.equal(bd.calls.length, 1);
    assert.equal(bd.calls[0].headers.Authorization, 'Token bd-key');
    assert.deepEqual(JSON.parse(bd.calls[0].body), { email_address: 'me@example.com', ip_address: '203.0.113.9' });
  });

  test('이미 구독한 주소도 같은 성공으로 답한다', async () => {
    const env = await makeEnv();
    const res = await handleNotify(req('/api/notify/email', { method: 'POST', body: { email: 'me@example.com' } }), env, ctx(buttondown(400, { code: 'email_already_exists' }).fetchImpl));
    assert.equal(res.status, 201);
  });

  test('Buttondown이 거절하면 오류 코드를 돌려준다', async () => {
    const env = await makeEnv();
    const res = await handleNotify(req('/api/notify/email', { method: 'POST', body: { email: 'me@example.com' } }), env, ctx(buttondown(400, { code: 'ip_address_spammy' }).fetchImpl));
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'ip_address_spammy');
    const limited = await handleNotify(req('/api/notify/email', { method: 'POST', body: { email: 'me@example.com' } }), env, ctx(buttondown(429).fetchImpl));
    assert.equal(limited.status, 429);
  });

  test('형식이 틀린 주소, 다른 출처, 키 없음은 Buttondown을 부르지 않는다', async () => {
    const env = await makeEnv();
    assert.equal((await handleNotify(req('/api/notify/email', { method: 'POST', body: { email: 'nope' } }), env, ctx())).status, 400);
    assert.equal((await handleNotify(req('/api/notify/email', { method: 'POST', body: { email: `${'a'.repeat(250)}@x.co` } }), env, ctx())).status, 400);
    assert.equal((await handleNotify(req('/api/notify/email', { method: 'POST', body: { email: 'me@example.com' }, origin: 'https://evil.example.com' }), env, ctx())).status, 403);
    assert.equal((await handleNotify(req('/api/notify/email', { method: 'POST', body: { email: 'me@example.com' } }), { ...env, BUTTONDOWN_API_KEY: '' }, ctx())).status, 503);
  });
});

describe('푸시 구독', () => {
  const count = async (env) => (await env.COMMENTS.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first()).n;

  test('구독을 저장하고 같은 주소는 한 줄로 고친다', async () => {
    const env = await makeEnv();
    const keys = await browserKeys();
    assert.equal((await handleNotify(req('/api/notify/push', { method: 'POST', body: { endpoint: FCM, keys } }), env, ctx())).status, 201);
    const keys2 = await browserKeys();
    assert.equal((await handleNotify(req('/api/notify/push', { method: 'POST', body: { endpoint: FCM, keys: keys2 } }), env, ctx())).status, 201);
    assert.equal(await count(env), 1);
    const row = await env.COMMENTS.prepare('SELECT p256dh, auth FROM push_subscriptions').first();
    assert.deepEqual({ ...row }, keys2);
  });

  test('키 길이, 푸시 서비스 주소, 출처가 틀리면 막는다', async () => {
    const env = await makeEnv();
    const keys = await browserKeys();
    const post = (body, origin) => handleNotify(req('/api/notify/push', { method: 'POST', body, origin }), env, ctx());
    assert.equal((await post({ endpoint: FCM, keys: { ...keys, auth: 'short' } })).status, 400);
    assert.equal((await post({ endpoint: FCM, keys: { ...keys, p256dh: keys.auth } })).status, 400);
    assert.equal((await post({ endpoint: 'https://evil.example.com/x', keys })).status, 400);
    assert.equal((await post({ endpoint: FCM, keys }, 'https://evil.example.com')).status, 403);
    assert.equal(await count(env), 0);
  });

  test('VAPID 키가 없으면 받지 않는다', async () => {
    const env = await makeEnv({ VAPID_PRIVATE_KEY: '' });
    const res = await handleNotify(req('/api/notify/push', { method: 'POST', body: { endpoint: FCM, keys: await browserKeys() } }), env, ctx());
    assert.equal(res.status, 503);
  });

  test('구독자 수가 한도에 닿으면 새 구독을 막는다', async () => {
    const env = await makeEnv();
    for (let i = 0; i < MAX_SUBSCRIPTIONS; i += 1) {
      await env.COMMENTS.prepare('INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?)').bind(`${FCM}-${i}`, 'k', 'a', 'x').run();
    }
    const res = await handleNotify(req('/api/notify/push', { method: 'POST', body: { endpoint: FCM, keys: await browserKeys() } }), env, ctx());
    assert.equal(res.status, 503);
  });

  test('시험 발송은 관리자가 자기 구독 한 곳에만 보낸다', async () => {
    const env = await makeEnv();
    await handleNotify(req('/api/notify/push', { method: 'POST', body: { endpoint: FCM, keys: await browserKeys() } }), env, ctx());
    const body = { endpoint: FCM, title: '안녕', body: '설명', url: '/posts/hello/' };
    assert.equal((await handleNotify(req('/api/notify/push/test', { method: 'POST', body }), env, ctx())).status, 403);
    assert.equal((await handleNotify(req('/api/notify/push/test', { method: 'POST', body: { ...body, url: 'https://evil.example.com/' } }), env, ctx(undefined, true))).status, 400);
    assert.equal((await handleNotify(req('/api/notify/push/test', { method: 'POST', body: { ...body, endpoint: `${FCM}-other` } }), env, ctx(undefined, true))).status, 404);
    const push = fakeFetch([[FCM, () => new Response(null, { status: 201 })]]);
    const res = await handleNotify(req('/api/notify/push/test', { method: 'POST', body }), env, ctx(push.fetchImpl, true));
    assert.equal(res.status, 200);
    assert.deepEqual(push.calls.map((c) => c.url), [FCM]);
    assert.equal(push.calls[0].headers['Content-Encoding'], 'aes128gcm');
  });

  test('구독을 끄면 지운다', async () => {
    const env = await makeEnv();
    await handleNotify(req('/api/notify/push', { method: 'POST', body: { endpoint: FCM, keys: await browserKeys() } }), env, ctx());
    assert.equal((await handleNotify(req('/api/notify/push', { method: 'DELETE', body: { endpoint: FCM } }), env, ctx())).status, 200);
    assert.equal(await count(env), 0);
  });
});

describe('새 글 알림 보내기', () => {
  const POST = { slug: 'hello', title: '안녕', description: '첫 글이다' };

  async function setup({ live = 200, pushStatus = 201, emailStatus = 201, env: extra = {} } = {}) {
    const env = await makeEnv(extra);
    await env.COMMENTS.prepare('INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?)')
      .bind(FCM, ...Object.values(await browserKeys()), 'x')
      .run();
    const fake = fakeFetch([
      [`${SITE}/posts/`, () => new Response(null, { status: live })],
      ['https://api.buttondown.com/v1/emails', () => Response.json({ id: 'em_1' }, { status: emailStatus })],
      [FCM, () => new Response(null, { status: pushStatus })],
    ]);
    return { env, fake };
  }

  test('공개 주소가 열리기 전에는 보내지 않는다', async () => {
    const { env, fake } = await setup({ live: 404 });
    await enqueuePost(env, POST, NOW);
    assert.deepEqual(await sendQueued(env, { fetchImpl: fake.fetchImpl, now: NOW }), []);
    assert.equal(fake.calls.length, 1);
    assert.equal(fake.calls[0].url, `${SITE}/posts/hello/`);
  });

  test('공개되면 메일과 푸시를 한 번만 보낸다', async () => {
    const { env, fake } = await setup();
    await enqueuePost(env, POST, NOW);
    const [done] = await sendQueued(env, { fetchImpl: fake.fetchImpl, now: NOW + 60_000 });
    assert.deepEqual(done, { slug: 'hello', email: 'sent 201', push: 'sent 1, gone 0, failed 0' });

    const email = fake.calls.find((c) => c.url.includes('buttondown'));
    assert.equal(email.headers['X-Buttondown-Live-Dangerously'], 'true');
    assert.deepEqual(JSON.parse(email.body), {
      subject: '안녕',
      body: `첫 글이다\n\n[안녕](${SITE}/posts/hello/)`,
      slug: 'hello',
      canonical_url: `${SITE}/posts/hello/`,
      description: '첫 글이다',
      status: 'about_to_send',
    });
    const push = fake.calls.find((c) => c.url === FCM);
    assert.equal(push.headers['Content-Encoding'], 'aes128gcm');
    assert.match(push.headers.Authorization, /^vapid t=.+, k=.+$/);
    assert.ok(push.body.length > 86);

    const before = fake.calls.length;
    assert.deepEqual(await sendQueued(env, { fetchImpl: fake.fetchImpl, now: NOW + 120_000 }), []);
    assert.equal(fake.calls.length, before);
    const row = await env.COMMENTS.prepare('SELECT sent_at, email_result, push_result FROM notify_queue').first();
    assert.ok(row.sent_at);
    assert.equal(row.push_result, 'sent 1, gone 0, failed 0');
  });

  test('없어진 푸시 구독은 지운다', async () => {
    const { env, fake } = await setup({ pushStatus: 410 });
    await enqueuePost(env, POST, NOW);
    const [done] = await sendQueued(env, { fetchImpl: fake.fetchImpl, now: NOW });
    assert.equal(done.push, 'sent 0, gone 1, failed 0');
    assert.equal((await env.COMMENTS.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first()).n, 0);
  });

  test('설정이 빠진 쪽은 건너뛰고 실패는 기록한다', async () => {
    const { env, fake } = await setup({ emailStatus: 400, env: { VAPID_PRIVATE_KEY: '' } });
    await enqueuePost(env, POST, NOW);
    const [done] = await sendQueued(env, { fetchImpl: fake.fetchImpl, now: NOW });
    assert.equal(done.email, 'failed 400');
    assert.equal(done.push, 'skipped');
  });

  test('대기열에서 빠진 글을 다시 공개하면 다시 넣고, 보낸 글은 다시 넣지 않는다', async () => {
    const { env, fake } = await setup();
    await enqueuePost(env, POST, NOW);
    await env.COMMENTS.prepare('UPDATE notify_queue SET expired_at = ?').bind('x').run();
    await enqueuePost(env, { ...POST, title: '다시' }, NOW + 1000);
    const again = await env.COMMENTS.prepare('SELECT title, expired_at FROM notify_queue').first();
    assert.deepEqual({ ...again }, { title: '다시', expired_at: null });
    await sendQueued(env, { fetchImpl: fake.fetchImpl, now: NOW + 2000 });
    await enqueuePost(env, { ...POST, title: '세 번째' }, NOW + 3000);
    const sent = await env.COMMENTS.prepare('SELECT title, sent_at FROM notify_queue').first();
    assert.equal(sent.title, '다시');
    assert.ok(sent.sent_at);
  });

  test(`${QUEUE_DAYS}일 안에 공개되지 않으면 대기열에서 뺀다`, async () => {
    const { env, fake } = await setup({ live: 404 });
    await enqueuePost(env, POST, NOW);
    await sendQueued(env, { fetchImpl: fake.fetchImpl, now: NOW + QUEUE_DAYS * 86_400_000 + 1 });
    const row = await env.COMMENTS.prepare('SELECT sent_at, expired_at FROM notify_queue').first();
    assert.equal(row.sent_at, null);
    assert.ok(row.expired_at);
    assert.equal(fake.calls.length, 0);
  });
});

describe('공개 버튼과 대기열', () => {
  const DRAFT = '---\ntitle: "새 글"\ndescription: 설명 한 줄\ndate: 2026-12-01\ncategory: tech\ndraft: true\n---\n본문\n';

  function github({ existing }) {
    return fakeFetch([
      ['https://api.github.com/repos/o/r/git/ref/heads/main', () => Response.json({ object: { sha: 'base' } })],
      ['https://api.github.com/repos/o/r/git/refs', () => Response.json({}, { status: 201 })],
      [
        'https://api.github.com/repos/o/r/contents/',
        (c) =>
          c.method === 'GET'
            ? existing
              ? Response.json({ sha: 'old', content: Buffer.from('---\ndate: 2026-11-01\n---\n').toString('base64') })
              : Response.json({}, { status: 404 })
            : Response.json({}, { status: 201 }),
      ],
      ['https://api.github.com/repos/o/r/pulls', () => Response.json({ number: 1, node_id: 'PR_1', html_url: 'https://github.com/o/r/pull/1' }, { status: 201 })],
      ['https://api.github.com/graphql', () => Response.json({ data: {} })],
    ]);
  }

  async function publishWith(existing) {
    const env = await makeEnv({
      DEV_ALLOW_NO_ACCESS: '1',
      GITHUB_REPO: 'o/r',
      GITHUB_TOKEN: 't',
      ASSETS: { fetch: async () => new Response(DRAFT) },
    });
    const gh = github({ existing });
    const handler = createHandler({ fetchImpl: gh.fetchImpl, now: () => new Date(NOW) });
    const res = await handler.fetch(req('/api/publish', { method: 'POST', body: { slug: 'new-post' } }), env);
    const rows = (await env.COMMENTS.prepare('SELECT slug, title, description FROM notify_queue').all()).results;
    return { data: await res.json(), rows: rows.map((r) => ({ ...r })) };
  }

  test('새 글을 공개하면 대기열에 넣는다', async () => {
    const { data, rows } = await publishWith(false);
    assert.equal(data.notify, 'queued');
    assert.deepEqual(rows, [{ slug: 'new-post', title: '새 글', description: '설명 한 줄' }]);
  });

  test('이미 있는 글을 고쳐 공개하면 알리지 않는다', async () => {
    const { data, rows } = await publishWith(true);
    assert.equal(data.mode, 'update');
    assert.equal(data.notify, undefined);
    assert.deepEqual(rows, []);
  });

  test('cron이 대기열을 보낸다', async () => {
    const env = await makeEnv();
    await enqueuePost(env, { slug: 'hello', title: '안녕', description: '' }, NOW);
    const fake = fakeFetch([
      [`${SITE}/posts/`, () => new Response(null, { status: 200 })],
      ['https://api.buttondown.com/v1/emails', () => Response.json({}, { status: 201 })],
    ]);
    const waits = [];
    await createHandler({ fetchImpl: fake.fetchImpl, now: () => new Date(NOW) }).scheduled({}, env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    const row = await env.COMMENTS.prepare('SELECT email_result, push_result FROM notify_queue').first();
    assert.deepEqual({ ...row }, { email_result: 'sent 201', push_result: 'sent 0, gone 0, failed 0' });
  });
});
