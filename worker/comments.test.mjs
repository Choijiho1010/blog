// 댓글 API 시험. D1은 node:sqlite로, 로그인 서비스는 가짜 fetch로 흉내 낸다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { describe, test } from 'node:test';
import { fakeD1 } from './fake-d1.mjs';
import { MAX_BODY, RATE_LIMIT, SESSION_COOKIE, STATE_COOKIE, cleanAvatar, handleComments } from './comments.mjs';
import { createHandler } from './preview.mjs';
import { createSiteHandler } from './site.mjs';
import { sign, unsign } from './session.mjs';
import { eraseUserSql } from '../scripts/comments/erase-user.mjs';

const ORIGIN = 'https://preview.example.com';
const SECRET = 'test-secret';
const NOW = Date.parse('2026-12-16T12:00:00Z');

function makeEnv(extra = {}) {
  return {
    COMMENTS: fakeD1(),
    SESSION_SECRET: SECRET,
    GH_OAUTH_CLIENT_ID: 'gh-id',
    GH_OAUTH_CLIENT_SECRET: 'gh-secret',
    ASSETS: { fetch: async (req) => new Response('ok', { status: new URL(req.url).pathname === '/posts/hello/' ? 200 : 404 }) },
    ...extra,
  };
}

const ctx = (over = {}) => ({ fetchImpl: async () => assert.fail('fetch 호출 없음'), now: NOW, isAdmin: async () => false, ...over });

async function sessionFor(uid, name = '수달') {
  return `${SESSION_COOKIE}=${await sign({ uid, name, provider: uid.split(':')[0], exp: NOW + 60_000 }, SECRET)}`;
}

const req = (path, { method = 'GET', cookie, body, origin = ORIGIN } = {}) =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}), 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

async function addUser(env, uid) {
  await env.COMMENTS.prepare('INSERT INTO users (id, provider, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .bind(uid, uid.split(':')[0], uid, 'x', 'x')
    .run();
}

describe('목록', () => {
  test('켜진 로그인과 빈 목록을 준다', async () => {
    const env = makeEnv();
    const res = await handleComments(req('/api/comments?slug=hello'), env, ctx());
    assert.deepEqual(await res.json(), { comments: [], me: null, admin: false, providers: ['github'] });
  });

  test('비밀값이 없으면 로그인 목록이 비고, slug가 틀리면 400', async () => {
    const env = makeEnv({ SESSION_SECRET: '' });
    assert.deepEqual((await (await handleComments(req('/api/comments?slug=hello'), env, ctx())).json()).providers, []);
    assert.equal((await handleComments(req('/api/comments?slug=../x'), env, ctx())).status, 400);
  });

  test('댓글이 아닌 경로는 넘긴다', async () => {
    assert.equal(await handleComments(req('/api/other'), makeEnv(), ctx()), null);
  });
});

describe('쓰기와 지우기', () => {
  test('로그인 없이는 쓸 수 없다', async () => {
    const res = await handleComments(req('/api/comments', { method: 'POST', body: { slug: 'hello', body: '안녕' } }), makeEnv(), ctx());
    assert.equal(res.status, 401);
  });

  test('다른 출처에서 온 쓰기는 막는다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const res = await handleComments(
      req('/api/comments', { method: 'POST', cookie: await sessionFor('github:1'), origin: 'https://evil.example', body: { slug: 'hello', body: '안녕' } }),
      env,
      ctx(),
    );
    assert.equal(res.status, 403);
  });

  test('쓰고, 목록에 내 댓글로 나온다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    const post = await handleComments(req('/api/comments', { method: 'POST', cookie, body: { slug: 'hello', body: '  <b>안녕</b>  ' } }), env, ctx());
    assert.equal(post.status, 201);
    const list = await (await handleComments(req('/api/comments?slug=hello', { cookie }), env, ctx())).json();
    assert.equal(list.comments.length, 1);
    assert.equal(list.comments[0].body, '<b>안녕</b>');
    assert.equal(list.comments[0].mine, true);
    assert.deepEqual(list.me, { name: '수달', provider: 'github', avatar: null });
  });

  test('빈 글, 너무 긴 글, 없는 글은 막는다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    const send = (slug, body) => handleComments(req('/api/comments', { method: 'POST', cookie, body: { slug, body } }), env, ctx());
    assert.equal((await send('hello', '   ')).status, 400);
    assert.equal((await send('hello', 'ㄱ'.repeat(MAX_BODY + 1))).status, 400);
    assert.equal((await send('nope', '안녕')).status, 404);
  });

  test(`${RATE_LIMIT.minutes}분에 ${RATE_LIMIT.count}개를 넘으면 막는다`, async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    for (let i = 0; i < RATE_LIMIT.count; i += 1) {
      assert.equal((await handleComments(req('/api/comments', { method: 'POST', cookie, body: { slug: 'hello', body: `${i}` } }), env, ctx())).status, 201);
    }
    assert.equal((await handleComments(req('/api/comments', { method: 'POST', cookie, body: { slug: 'hello', body: 'more' } }), env, ctx())).status, 429);
  });

  test('남의 댓글은 못 지우고, 내 댓글과 관리자는 지운다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    await addUser(env, 'google:2');
    const mine = await sessionFor('github:1');
    const other = await sessionFor('google:2');
    const { comment } = await (await handleComments(req('/api/comments', { method: 'POST', cookie: mine, body: { slug: 'hello', body: 'a' } }), env, ctx())).json();
    assert.equal((await handleComments(req(`/api/comments/${comment.id}`, { method: 'DELETE', cookie: other }), env, ctx())).status, 403);
    assert.equal((await handleComments(req(`/api/comments/${comment.id}`, { method: 'DELETE', cookie: mine }), env, ctx())).status, 200);
    const { comment: second } = await (await handleComments(req('/api/comments', { method: 'POST', cookie: mine, body: { slug: 'hello', body: 'b' } }), env, ctx())).json();
    assert.equal((await handleComments(req(`/api/comments/${second.id}`, { method: 'DELETE' }), env, ctx({ isAdmin: async () => true }))).status, 200);
    const list = await (await handleComments(req('/api/comments?slug=hello'), env, ctx())).json();
    assert.equal(list.comments.length, 0);
  });
});

describe('로그인', () => {
  test('시작하면 state 쿠키를 남기고 GitHub로 보낸다. 돌아갈 주소는 글 주소만 받는다', async () => {
    const env = makeEnv();
    const res = await handleComments(req('/api/auth/github/start?return=https://evil.example/'), env, ctx());
    assert.equal(res.status, 302);
    const location = new URL(res.headers.get('Location'));
    assert.equal(location.origin + location.pathname, 'https://github.com/login/oauth/authorize');
    assert.equal(location.searchParams.get('redirect_uri'), `${ORIGIN}/api/auth/github/callback`);
    const token = res.headers.get('Set-Cookie').match(new RegExp(`${STATE_COOKIE}=([^;]+)`))[1];
    const saved = await unsign(token, SECRET, NOW);
    assert.equal(saved.state, location.searchParams.get('state'));
    assert.equal(saved.returnTo, '/');
  });

  test('설정 안 된 로그인은 404', async () => {
    assert.equal((await handleComments(req('/api/auth/naver/start'), makeEnv(), ctx())).status, 404);
  });

  test('state가 맞으면 사용자를 저장하고 로그인 쿠키를 준다', async () => {
    const env = makeEnv();
    const token = await sign({ state: 's1', provider: 'github', returnTo: '/posts/hello/', exp: NOW + 60_000 }, SECRET);
    const fetchImpl = async (url, init) => {
      if (url === 'https://github.com/login/oauth/access_token') {
        assert.equal(new URLSearchParams(init.body).get('code'), 'c1');
        return Response.json({ access_token: 't1' });
      }
      if (url === 'https://api.github.com/user') return Response.json({ id: 42, login: 'otter', name: null, email: 'x@example.com', avatar_url: 'https://avatars.githubusercontent.com/u/42?v=4' });
      return assert.fail(url);
    };
    const res = await handleComments(req('/api/auth/github/callback?code=c1&state=s1', { cookie: `${STATE_COOKIE}=${token}` }), env, ctx({ fetchImpl }));
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('Location'), '/posts/hello/#comments');
    const session = res.headers.getSetCookie().find((c) => c.startsWith(`${SESSION_COOKIE}=`));
    assert.match(session, /HttpOnly; Secure; SameSite=Lax/);
    const user = await env.COMMENTS.prepare("SELECT * FROM users WHERE id <> 'deleted'").first();
    assert.equal(user.id, 'github:42');
    assert.equal(user.name, 'otter');
    assert.equal(user.avatar_url, 'https://avatars.githubusercontent.com/u/42?v=4');
    assert.ok(!Object.values(user).includes('x@example.com'));
  });

  test('state가 다르면 로그인하지 않는다', async () => {
    const env = makeEnv();
    const token = await sign({ state: 's1', provider: 'github', returnTo: '/posts/hello/', exp: NOW + 60_000 }, SECRET);
    const res = await handleComments(req('/api/auth/github/callback?code=c1&state=other', { cookie: `${STATE_COOKIE}=${token}` }), env, ctx());
    assert.equal(res.headers.get('Location'), '/');
    assert.ok(!res.headers.getSetCookie().some((c) => c.startsWith(`${SESSION_COOKIE}=`)));
  });

  test('네이버와 구글 프로필에서 이름을 읽는다', async () => {
    for (const [provider, idKey, secretKey, routes, expected] of [
      ['naver', 'NAVER_CLIENT_ID', 'NAVER_CLIENT_SECRET', { 'https://nid.naver.com/oauth2.0/token': { access_token: 't' }, 'https://openapi.naver.com/v1/nid/me': { resultcode: '00', response: { id: 'abc', nickname: '달수', profile_image: 'https://phinf.pstatic.net/contact/a.png' } } }, ['naver:abc', '달수', 'https://phinf.pstatic.net/contact/a.png']],
      ['google', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', { 'https://oauth2.googleapis.com/token': { access_token: 't' }, 'https://openidconnect.googleapis.com/v1/userinfo': { sub: '9', name: 'Ji', picture: 'https://lh3.googleusercontent.com/a/x' } }, ['google:9', 'Ji', 'https://lh3.googleusercontent.com/a/x']],
    ]) {
      const env = makeEnv({ [idKey]: 'id', [secretKey]: 'secret' });
      const token = await sign({ state: 's', provider, returnTo: '/posts/hello/', exp: NOW + 60_000 }, SECRET);
      const fetchImpl = async (url) => Response.json(routes[url] ?? assert.fail(url));
      const res = await handleComments(req(`/api/auth/${provider}/callback?code=c&state=s`, { cookie: `${STATE_COOKIE}=${token}` }), env, ctx({ fetchImpl }));
      assert.equal(res.status, 302);
      const user = await env.COMMENTS.prepare("SELECT id, name, avatar_url FROM users WHERE id <> 'deleted'").first();
      assert.deepEqual([user.id, user.name, user.avatar_url], expected);
    }
  });

  test('로그아웃은 같은 출처에서만 쿠키를 지운다', async () => {
    assert.equal((await handleComments(req('/api/auth/logout', { method: 'POST', origin: 'https://evil.example' }), makeEnv(), ctx())).status, 403);
    const res = await handleComments(req('/api/auth/logout', { method: 'POST' }), makeEnv(), ctx());
    assert.match(res.headers.get('Set-Cookie'), /Max-Age=0/);
  });
});

describe('검토 사이트 Worker 연결', () => {
  test('댓글 경로는 댓글 API로, 그 밖의 /api/는 404로 간다', async () => {
    const handler = createHandler({ fetchImpl: async () => Response.json({ keys: [] }) });
    const env = makeEnv();
    assert.equal((await handler.fetch(req('/api/comments?slug=hello'), env)).status, 200);
    assert.equal((await handler.fetch(req('/api/nothing'), env)).status, 404);
  });
});

const write = (env, cookie, body) => handleComments(req('/api/comments', { method: 'POST', cookie, body: { slug: 'hello', ...body } }), env, ctx());
const list = async (env, cookie) => (await (await handleComments(req('/api/comments?slug=hello', { cookie }), env, ctx())).json()).comments;
const like = (env, id, method, cookie, origin) => handleComments(req(`/api/comments/${id}/like`, { method, cookie, origin }), env, ctx());

describe('답글', () => {
  test('댓글에 답글을 달면 parentId가 붙는다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    const { comment: top } = await (await write(env, cookie, { body: '글' })).json();
    const res = await write(env, cookie, { body: '답', parentId: top.id });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).comment.parentId, top.id);
    const all = await list(env, cookie);
    assert.deepEqual(all.map((c) => c.parentId), [null, top.id]);
  });

  test('답글의 답글, 다른 글, 지운 댓글, 없는 댓글, 숫자가 아닌 값에는 달 수 없다', async () => {
    const env = makeEnv({ ASSETS: { fetch: async () => new Response('ok') } });
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    const { comment: top } = await (await write(env, cookie, { body: '글' })).json();
    const { comment: reply } = await (await write(env, cookie, { body: '답', parentId: top.id })).json();
    const { comment: other } = await (await handleComments(req('/api/comments', { method: 'POST', cookie, body: { slug: 'other', body: '딴 글' } }), env, ctx())).json();
    const { comment: gone } = await (await write(env, cookie, { body: '지울 글' })).json();
    await handleComments(req(`/api/comments/${gone.id}`, { method: 'DELETE', cookie }), env, ctx());
    for (const parentId of [reply.id, other.id, gone.id, 9999, 'x', 1.5, -1]) {
      assert.equal((await write(env, cookie, { body: '답', parentId })).status, 400, String(parentId));
    }
  });

  test('답글이 남은 댓글을 지우면 자리만 남고, 답글이 없으면 사라진다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    const { comment: top } = await (await write(env, cookie, { body: '글' })).json();
    const { comment: reply } = await (await write(env, cookie, { body: '답', parentId: top.id })).json();
    await handleComments(req(`/api/comments/${top.id}`, { method: 'DELETE', cookie }), env, ctx());
    const after = await list(env, cookie);
    assert.deepEqual(after[0], { id: top.id, parentId: null, createdAt: top.createdAt, deleted: true });
    assert.equal(after[1].body, '답');
    await handleComments(req(`/api/comments/${reply.id}`, { method: 'DELETE', cookie }), env, ctx());
    assert.deepEqual(await list(env, cookie), []);
  });
});

describe('삭제하면 DB에서도 지운다', () => {
  const rows = async (env, table) => (await env.COMMENTS.prepare(`SELECT * FROM ${table}`).all()).results;

  test('답글이 남은 댓글은 본문과 좋아요를 지우고, 마지막 답글까지 지우면 줄도 사라진다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    const { comment: top } = await (await write(env, cookie, { body: '비밀 글' })).json();
    const { comment: a } = await (await write(env, cookie, { body: '답 1', parentId: top.id })).json();
    const { comment: b } = await (await write(env, cookie, { body: '답 2', parentId: top.id })).json();
    for (const c of [top, a, b]) await like(env, c.id, 'PUT', cookie);
    const del = (id) => handleComments(req(`/api/comments/${id}`, { method: 'DELETE', cookie }), env, ctx());

    assert.equal((await del(top.id)).status, 200);
    let left = await rows(env, 'comments');
    assert.deepEqual(left.map((c) => [c.id, c.body, c.user_id]), [[top.id, '', 'deleted'], [a.id, '답 1', 'github:1'], [b.id, '답 2', 'github:1']]);
    assert.deepEqual((await rows(env, 'comment_likes')).map((l) => l.comment_id), [a.id, b.id]);

    await del(a.id);
    left = await rows(env, 'comments');
    assert.deepEqual(left.map((c) => c.id), [top.id, b.id]);

    await del(b.id);
    assert.deepEqual(await rows(env, 'comments'), []);
    assert.deepEqual(await rows(env, 'comment_likes'), []);
  });

  test('답글만 지우면 살아 있는 원래 댓글은 그대로다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    const { comment: top } = await (await write(env, cookie, { body: '글' })).json();
    const { comment: reply } = await (await write(env, cookie, { body: '답', parentId: top.id })).json();
    await handleComments(req(`/api/comments/${reply.id}`, { method: 'DELETE', cookie }), env, ctx());
    assert.deepEqual((await rows(env, 'comments')).map((c) => [c.id, c.body]), [[top.id, '글']]);
  });

  test('한 사람을 지우면 남의 답글은 남고 그 사람의 흔적은 남지 않는다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    await addUser(env, 'github:2');
    const gone = await sessionFor('github:1');
    const stay = await sessionFor('github:2');
    const { comment: top } = await (await write(env, gone, { body: '지울 글' })).json();
    const { comment: reply } = await (await write(env, stay, { body: '남의 답글', parentId: top.id })).json();
    const { comment: own } = await (await write(env, stay, { body: '남의 글' })).json();
    await write(env, gone, { body: '지울 답글', parentId: own.id });
    await like(env, own.id, 'PUT', gone);
    await like(env, top.id, 'PUT', stay);
    for (const sql of eraseUserSql('github:1').split('\n')) await env.COMMENTS.prepare(sql).run();
    assert.deepEqual((await rows(env, 'comments')).map((c) => [c.id, c.body, c.user_id]), [[top.id, '', 'deleted'], [reply.id, '남의 답글', 'github:2'], [own.id, '남의 글', 'github:2']]);
    assert.deepEqual(await rows(env, 'comment_likes'), []);
    assert.deepEqual((await rows(env, 'users')).map((u) => u.id).sort(), ['deleted', 'github:2']);
    assert.deepEqual((await list(env)).map((c) => c.deleted ?? false), [true, false, false]);
    for (const bad of ['', undefined, 'deleted', "github:1' OR 1=1 --"]) assert.throws(() => eraseUserSql(bad));
  });

  test('0004와 0005는 전에 삭제한 댓글만 정리한다', () => {
    const db = new DatabaseSync(':memory:');
    const sql = (name) => readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), 'utf8');
    for (const name of ['0001_comments', '0002_replies_likes_avatars', '0003_notify']) db.exec(sql(name));
    db.exec(`INSERT INTO users (id, provider, name, created_at, updated_at) VALUES ('u', 'github', 'u', 'x', 'x');
      INSERT INTO comments (id, slug, user_id, body, created_at, deleted_at, parent_id) VALUES
        (1, 's', 'u', '산 글', 'x', NULL, NULL), (2, 's', 'u', '지운 글', 'x', 'x', NULL),
        (3, 's', 'u', '답글 남은 지운 글', 'x', 'x', NULL), (4, 's', 'u', '산 답글', 'x', NULL, 3),
        (5, 's', 'u', '지운 답글', 'x', 'x', 1), (6, 's', 'u', '모두 지운 글', 'x', 'x', NULL), (7, 's', 'u', '모두 지운 답글', 'x', 'x', 6);
      INSERT INTO comment_likes VALUES (1, 'u', 'x'), (2, 'u', 'x'), (3, 'u', 'x'), (5, 'u', 'x');`);
    db.exec(sql('0004_erase_deleted'));
    db.exec(sql('0005_detach_deleted'));
    assert.deepEqual(db.prepare('SELECT id, body, user_id FROM comments ORDER BY id').all().map((c) => [c.id, c.body, c.user_id]), [[1, '산 글', 'u'], [3, '', 'deleted'], [4, '산 답글', 'u']]);
    assert.deepEqual(db.prepare('SELECT comment_id FROM comment_likes').all().map((l) => l.comment_id), [1]);
  });
});

describe('운영 사이트 Worker', () => {
  test('댓글은 답하고, 공개·알림 API는 없고, 나머지는 정적 파일이다', async () => {
    const handler = createSiteHandler({ fetchImpl: async () => assert.fail('fetch 호출 없음'), now: () => NOW });
    const env = makeEnv();
    assert.equal((await handler.fetch(req('/api/comments?slug=hello'), env)).status, 200);
    for (const path of ['/api/publish', '/api/notify/config', '/api/x']) assert.equal((await handler.fetch(req(path, { method: 'POST' }), env)).status, 404, path);
    assert.equal(await (await handler.fetch(req('/posts/hello/'), env)).text(), 'ok');
  });

  test('블로그 주인으로 로그인하면 남의 댓글을 지울 수 있고, 다른 사람은 못 지운다', async () => {
    const handler = createSiteHandler({ now: () => NOW });
    const env = makeEnv({ COMMENT_OWNER_IDS: 'github:9' });
    for (const id of ['github:1', 'github:2', 'github:9']) await addUser(env, id);
    const { comment } = await (await write(env, await sessionFor('github:1'), { body: '글' })).json();
    const remove = async (uid) => (await handler.fetch(req(`/api/comments/${comment.id}`, { method: 'DELETE', cookie: await sessionFor(uid) }), env)).status;
    const admin = async (uid) => (await (await handler.fetch(req('/api/comments?slug=hello', { cookie: await sessionFor(uid) }), env)).json()).admin;
    assert.deepEqual([await admin('github:2'), await admin('github:9')], [false, true]);
    assert.equal(await remove('github:2'), 403);
    assert.equal(await remove('github:9'), 200);
  });
});

describe('하트', () => {
  test('로그인과 같은 출처가 필요하다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    const { comment } = await (await write(env, cookie, { body: '글' })).json();
    assert.equal((await like(env, comment.id, 'PUT')).status, 401);
    assert.equal((await like(env, comment.id, 'PUT', cookie, 'https://evil.example')).status, 403);
    assert.equal((await like(env, comment.id, 'POST', cookie)).status, 405);
  });

  test('한 사람은 한 번만 세고, 끄면 빠진다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    await addUser(env, 'google:2');
    const mine = await sessionFor('github:1');
    const other = await sessionFor('google:2');
    const { comment } = await (await write(env, mine, { body: '글' })).json();
    await like(env, comment.id, 'PUT', mine);
    assert.deepEqual(await (await like(env, comment.id, 'PUT', mine)).json(), { likes: 1, liked: true });
    assert.deepEqual(await (await like(env, comment.id, 'PUT', other)).json(), { likes: 2, liked: true });
    const seen = (await list(env, other))[0];
    assert.deepEqual([seen.likes, seen.liked], [2, true]);
    assert.deepEqual(await (await like(env, comment.id, 'DELETE', other)).json(), { likes: 1, liked: false });
    const anon = (await list(env))[0];
    assert.deepEqual([anon.likes, anon.liked], [1, false]);
  });

  test('지운 댓글과 없는 댓글에는 누를 수 없다', async () => {
    const env = makeEnv();
    await addUser(env, 'github:1');
    const cookie = await sessionFor('github:1');
    const { comment } = await (await write(env, cookie, { body: '글' })).json();
    await handleComments(req(`/api/comments/${comment.id}`, { method: 'DELETE', cookie }), env, ctx());
    assert.equal((await like(env, comment.id, 'PUT', cookie)).status, 404);
    assert.equal((await like(env, 9999, 'PUT', cookie)).status, 404);
  });
});

describe('프로필 사진과 작성자 표시', () => {
  test('https와 알려진 사진 주소만 받는다', () => {
    assert.equal(cleanAvatar('https://avatars.githubusercontent.com/u/1?v=4'), 'https://avatars.githubusercontent.com/u/1?v=4');
    assert.equal(cleanAvatar('https://ssl.pstatic.net/static/pwe/address/img_profile.png'), 'https://ssl.pstatic.net/static/pwe/address/img_profile.png');
    for (const bad of ['', null, 'http://avatars.githubusercontent.com/u/1', 'https://evil.example/a.png', 'https://githubusercontent.com.evil.example/a.png', 'javascript:alert(1)', `https://lh3.googleusercontent.com/${'a'.repeat(500)}`]) {
      assert.equal(cleanAvatar(bad), null, String(bad));
    }
  });

  test('목록과 내 정보에 사진을 싣고, 설정한 아이디에 작성자 표시를 단다', async () => {
    const env = makeEnv({ COMMENT_OWNER_IDS: ' github:1 , naver:x' });
    await addUser(env, 'github:1');
    await addUser(env, 'google:2');
    await env.COMMENTS.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').bind('https://avatars.githubusercontent.com/u/1', 'github:1').run();
    const owner = await sessionFor('github:1');
    await write(env, owner, { body: '주인' });
    await write(env, await sessionFor('google:2'), { body: '손님' });
    const res = await (await handleComments(req('/api/comments?slug=hello', { cookie: owner }), env, ctx())).json();
    assert.deepEqual(res.comments.map((c) => [c.avatar, c.owner]), [['https://avatars.githubusercontent.com/u/1', true], [null, false]]);
    assert.equal(res.me.avatar, 'https://avatars.githubusercontent.com/u/1');
  });
});

describe('Slack 알림', () => {
  const HOOK = 'https://hooks.slack.com/services/T0/B0/test';
  const PAGE = '<html><head><title>글 &quot;제목&quot; &amp; 둘 · 이름</title></head></html>';
  const setup = async ({ hook = HOOK, reply = async () => new Response('ok') } = {}) => {
    const sent = [];
    const tasks = [];
    const env = makeEnv({ SLACK_WEBHOOK_URL: hook, ASSETS: { fetch: async (r) => new Response(PAGE, { status: r.url.endsWith('/posts/hello/') ? 200 : 404 }) } });
    await addUser(env, 'github:1');
    const handler = createSiteHandler({ now: () => NOW, fetchImpl: async (url, init) => (sent.push({ url, ...JSON.parse(init.body) }), reply()) });
    const send = async (body, cookie) => {
      const res = await handler.fetch(req('/api/comments', { method: 'POST', cookie, body: { slug: 'hello', ...body } }), env, { waitUntil: (task) => tasks.push(task) });
      await Promise.all(tasks);
      return res;
    };
    return { sent, send, cookie: await sessionFor('github:1', '비밀이름') };
  };

  test('댓글과 답글을 알리고, 쓴 사람과 내용은 보내지 않는다', async () => {
    const { sent, send, cookie } = await setup();
    const { comment } = await (await send({ body: '비밀내용' }, cookie)).json();
    await send({ body: '비밀내용', parentId: comment.id }, cookie);
    const link = `<${ORIGIN}/posts/hello/#comments|글 "제목" &amp; 둘>`;
    assert.deepEqual(sent, [
      { url: HOOK, text: `새 댓글이 달렸어요.\n${link}`, unfurl_links: false },
      { url: HOOK, text: `새 답글이 달렸어요.\n${link}`, unfurl_links: false },
    ]);
    assert.doesNotMatch(JSON.stringify(sent), /비밀|github:1/);
  });

  test('저장하지 않은 댓글과 주소가 없을 때는 알리지 않는다', async () => {
    const on = await setup();
    assert.equal((await on.send({ body: '글' })).status, 401);
    assert.equal((await on.send({ body: ' ' }, on.cookie)).status, 400);
    assert.equal((await on.send({ body: '글', slug: 'none' }, on.cookie)).status, 404);
    for (let i = 0; i < 5; i += 1) await on.send({ body: '글' }, on.cookie);
    assert.equal((await on.send({ body: '글' }, on.cookie)).status, 429);
    assert.equal(on.sent.length, 5);
    const off = await setup({ hook: '' });
    assert.equal((await off.send({ body: '글' }, off.cookie)).status, 201);
    assert.equal(off.sent.length, 0);
  });

  test('Slack이 실패해도 댓글은 저장되고, 주소를 기록에 남기지 않는다', async (t) => {
    const log = t.mock.method(console, 'error', () => {});
    for (const reply of [async () => new Response('no_service', { status: 404 }), async () => { throw new TypeError(`fetch failed ${HOOK}`); }]) {
      const { send, cookie } = await setup({ reply });
      assert.equal((await send({ body: '글' }, cookie)).status, 201);
    }
    assert.equal(log.mock.callCount(), 2);
    assert.doesNotMatch(JSON.stringify(log.mock.calls.map((c) => c.arguments)), /hooks\.slack/);
  });
});
