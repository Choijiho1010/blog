/** 댓글 API와 로그인 경로 */
import { PROVIDERS, enabledProviders } from './oauth.mjs';
import { cookie, randomToken, readCookie, sign, unsign } from './session.mjs';
import { notifySlack } from './slack.mjs';

export const SESSION_COOKIE = 'jotter_session';
export const STATE_COOKIE = 'jotter_oauth';
export const MAX_BODY = 1000;
export const RATE_LIMIT = { count: 5, minutes: 10 };
const SESSION_DAYS = 30;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RETURN_PATH = /^\/posts\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/;
const AVATAR_HOSTS = ['githubusercontent.com', 'googleusercontent.com', 'pstatic.net'];
const MAX_AVATAR = 500;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });

const redirect = (location, cookies = []) => {
  const headers = new Headers({ Location: location, 'Cache-Control': 'no-store' });
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers });
};

const sameOrigin = (request, url) => request.headers.get('Origin') === url.origin;

async function currentUser(request, env, now) {
  return unsign(readCookie(request, SESSION_COOKIE), env.SESSION_SECRET, now);
}

function cleanName(name, provider) {
  const trimmed = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  return trimmed || `${provider} user`;
}

export function cleanAvatar(value) {
  const text = String(value ?? '');
  if (!text || text.length > MAX_AVATAR) return null;
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname;
  return AVATAR_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? parsed.href : null;
}

const ownerIds = (env) =>
  String(env.COMMENT_OWNER_IDS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

const isOwner = (env, me) => Boolean(me && ownerIds(env).includes(me.uid));

const avatarOf = async (env, uid) => (await env.COMMENTS.prepare('SELECT avatar_url FROM users WHERE id = ?').bind(uid).first())?.avatar_url ?? null;

const commentId = (value) => (Number.isSafeInteger(value) && value > 0 ? value : null);

async function listComments(request, env, url, { isAdmin, now }) {
  const slug = url.searchParams.get('slug') ?? '';
  if (!SLUG.test(slug)) return json({ error: 'slug 형식이 틀렸다' }, 400);
  const providers = enabledProviders(env);
  const me = await currentUser(request, env, now);
  const admin = isOwner(env, me) || (await isAdmin());
  if (!env.COMMENTS) return json({ comments: [], me: null, admin, providers });
  const owners = ownerIds(env);
  const { results } = await env.COMMENTS.prepare(
    `SELECT c.id, c.body, c.created_at, c.user_id, c.parent_id, c.deleted_at, u.name, u.provider, u.avatar_url,
            (SELECT COUNT(*) FROM comment_likes l WHERE l.comment_id = c.id) AS likes,
            EXISTS (SELECT 1 FROM comment_likes l WHERE l.comment_id = c.id AND l.user_id = ?) AS liked
       FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.slug = ?
        AND (c.deleted_at IS NULL
             OR EXISTS (SELECT 1 FROM comments r WHERE r.parent_id = c.id AND r.deleted_at IS NULL))
      ORDER BY c.created_at ASC, c.id ASC`,
  )
    .bind(me?.uid ?? '', slug)
    .all();
  const comments = results.map((row) =>
    row.deleted_at
      ? { id: row.id, parentId: row.parent_id ?? null, createdAt: row.created_at, deleted: true }
      : {
          id: row.id,
          parentId: row.parent_id ?? null,
          body: row.body,
          createdAt: row.created_at,
          name: row.name,
          provider: row.provider,
          avatar: row.avatar_url ?? null,
          likes: Number(row.likes),
          liked: Boolean(row.liked),
          owner: owners.includes(row.user_id),
          mine: Boolean(me && me.uid === row.user_id),
        },
  );
  const myInfo = me ? { name: me.name, provider: me.provider, avatar: await avatarOf(env, me.uid) } : null;
  return json({ comments, me: myInfo, admin, providers });
}

async function postComment(request, env, url, { now, fetchImpl, waitUntil }) {
  if (!sameOrigin(request, url)) return json({ error: '다른 출처에서 온 요청' }, 403);
  if (!env.COMMENTS) return json({ error: '댓글 저장소가 연결되지 않았다' }, 503);
  const me = await currentUser(request, env, now);
  if (!me) return json({ error: '로그인이 필요하다' }, 401);
  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: 'JSON 본문이 필요하다' }, 400);
  }
  const slug = String(input?.slug ?? '');
  const body = String(input?.body ?? '').replace(/\r\n/g, '\n').trim();
  if (!SLUG.test(slug)) return json({ error: 'slug 형식이 틀렸다' }, 400);
  if (!body) return json({ error: '내용이 비어 있다' }, 400);
  if (body.length > MAX_BODY) return json({ error: `${MAX_BODY}자까지 쓸 수 있다` }, 400);
  let parentId = null;
  if (input?.parentId !== undefined && input?.parentId !== null) {
    parentId = commentId(input.parentId);
    const parent = parentId && (await env.COMMENTS.prepare('SELECT slug, parent_id, deleted_at FROM comments WHERE id = ?').bind(parentId).first());
    if (!parent || parent.slug !== slug || parent.deleted_at || parent.parent_id !== null) {
      return json({ error: '답글을 달 수 없는 댓글이다' }, 400);
    }
  }

  const page = await env.ASSETS.fetch(new Request(new URL(`/posts/${slug}/`, url.origin)));
  if (!page.ok) return json({ error: '없는 글이다' }, 404);

  const since = new Date(now - RATE_LIMIT.minutes * 60_000).toISOString();
  const recent = await env.COMMENTS.prepare('SELECT COUNT(*) AS n FROM comments WHERE user_id = ? AND created_at > ?').bind(me.uid, since).first();
  if ((recent?.n ?? 0) >= RATE_LIMIT.count) return json({ error: '잠시 뒤에 다시 써 주세요' }, 429);

  const createdAt = new Date(now).toISOString();
  const row = await env.COMMENTS.prepare('INSERT INTO comments (slug, user_id, body, created_at, parent_id) VALUES (?, ?, ?, ?, ?) RETURNING id')
    .bind(slug, me.uid, body, createdAt, parentId)
    .first();
  const comment = {
    id: row.id,
    parentId,
    body,
    createdAt,
    name: me.name,
    provider: me.provider,
    avatar: await avatarOf(env, me.uid),
    likes: 0,
    liked: false,
    owner: ownerIds(env).includes(me.uid),
    mine: true,
  };
  waitUntil?.(notifySlack(env, { page, link: `${url.origin}/posts/${slug}/#comments`, isReply: parentId !== null, fetchImpl }));
  return json({ comment }, 201);
}

async function setLike(request, env, url, id, on, { now }) {
  if (!sameOrigin(request, url)) return json({ error: '다른 출처에서 온 요청' }, 403);
  if (!env.COMMENTS) return json({ error: '댓글 저장소가 연결되지 않았다' }, 503);
  const me = await currentUser(request, env, now);
  if (!me) return json({ error: '로그인이 필요하다' }, 401);
  const row = await env.COMMENTS.prepare('SELECT id FROM comments WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!row) return json({ error: '없는 댓글이다' }, 404);
  if (on) {
    await env.COMMENTS.prepare('INSERT OR IGNORE INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)').bind(id, me.uid, new Date(now).toISOString()).run();
  } else {
    await env.COMMENTS.prepare('DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?').bind(id, me.uid).run();
  }
  const count = await env.COMMENTS.prepare('SELECT COUNT(*) AS n FROM comment_likes WHERE comment_id = ?').bind(id).first();
  return json({ likes: Number(count?.n ?? 0), liked: on });
}

async function deleteComment(request, env, url, id, { isAdmin, now }) {
  if (!sameOrigin(request, url)) return json({ error: '다른 출처에서 온 요청' }, 403);
  if (!env.COMMENTS) return json({ error: '댓글 저장소가 연결되지 않았다' }, 503);
  const row = await env.COMMENTS.prepare('SELECT user_id, parent_id FROM comments WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!row) return json({ error: '없는 댓글이다' }, 404);
  const me = await currentUser(request, env, now);
  const allowed = (me && me.uid === row.user_id) || isOwner(env, me) || (await isAdmin());
  if (!allowed) return json({ error: '지울 수 없는 댓글이다' }, 403);
  const removeIfEmpty = 'DELETE FROM comments WHERE id = ? AND deleted_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM comments r WHERE r.parent_id = comments.id)';
  await env.COMMENTS.batch([
    env.COMMENTS.prepare('DELETE FROM comment_likes WHERE comment_id = ?').bind(id),
    env.COMMENTS.prepare("UPDATE comments SET body = '', user_id = 'deleted', deleted_at = ? WHERE id = ?").bind(new Date(now).toISOString(), id),
    env.COMMENTS.prepare(removeIfEmpty).bind(id),
    env.COMMENTS.prepare(removeIfEmpty).bind(row.parent_id),
  ]);
  return json({ ok: true });
}

async function startLogin(env, url, provider, { now }) {
  if (!enabledProviders(env).includes(provider)) return json({ error: '설정되지 않은 로그인이다' }, 404);
  const back = url.searchParams.get('return') ?? '/';
  const returnTo = RETURN_PATH.test(back) ? back : '/';
  const state = randomToken();
  const p = PROVIDERS[provider];
  const redirectUri = `${url.origin}/api/auth/${provider}/callback`;
  const token = await sign({ state, provider, returnTo, exp: now + 10 * 60_000 }, env.SESSION_SECRET);
  return redirect(p.authorizeUrl({ clientId: env[p.idKey], redirectUri, state }), [cookie(STATE_COOKIE, token, { maxAge: 600, path: '/api/auth/' })]);
}

async function finishLogin(request, env, url, provider, { fetchImpl, now }) {
  if (!enabledProviders(env).includes(provider)) return json({ error: '설정되지 않은 로그인이다' }, 404);
  const saved = await unsign(readCookie(request, STATE_COOKIE), env.SESSION_SECRET, now);
  const clearState = cookie(STATE_COOKIE, '', { maxAge: 0, path: '/api/auth/' });
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!saved || saved.provider !== provider || !state || saved.state !== state || !code) {
    return redirect('/', [clearState]);
  }
  const p = PROVIDERS[provider];
  let profile;
  try {
    profile = await p.exchange({
      code,
      state,
      clientId: env[p.idKey],
      clientSecret: env[p.secretKey],
      redirectUri: `${url.origin}/api/auth/${provider}/callback`,
      fetchImpl,
    });
  } catch (error) {
    return json({ error: error.message }, 502, { 'Set-Cookie': clearState });
  }
  const uid = `${provider}:${profile.id}`;
  const name = cleanName(profile.name, provider);
  const avatar = cleanAvatar(profile.avatar);
  const stamp = new Date(now).toISOString();
  await env.COMMENTS.prepare(
    `INSERT INTO users (id, provider, name, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, avatar_url = excluded.avatar_url, updated_at = excluded.updated_at`,
  )
    .bind(uid, provider, name, avatar, stamp, stamp)
    .run();
  const session = await sign({ uid, name, provider, exp: now + SESSION_DAYS * 86_400_000 }, env.SESSION_SECRET);
  return redirect(`${saved.returnTo}#comments`, [clearState, cookie(SESSION_COOKIE, session, { maxAge: SESSION_DAYS * 86_400 })]);
}

/**
 * @param {Request} request
 * @param {Record<string, any>} env
 * @param {{ fetchImpl: typeof fetch, now: number, isAdmin: () => Promise<boolean>, waitUntil?: (task: Promise<unknown>) => void }} ctx
 * @returns {Promise<Response | null>}
 */
export async function handleComments(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === '/api/comments') {
    if (request.method === 'GET') return listComments(request, env, url, ctx);
    if (request.method === 'POST') return postComment(request, env, url, ctx);
    return json({ error: 'GET·POST만 받는다' }, 405);
  }
  const like = path.match(/^\/api\/comments\/(\d+)\/like$/);
  if (like) {
    if (request.method !== 'PUT' && request.method !== 'DELETE') return json({ error: 'PUT·DELETE만 받는다' }, 405);
    return setLike(request, env, url, Number(like[1]), request.method === 'PUT', ctx);
  }
  const del = path.match(/^\/api\/comments\/(\d+)$/);
  if (del) {
    if (request.method !== 'DELETE') return json({ error: 'DELETE만 받는다' }, 405);
    return deleteComment(request, env, url, Number(del[1]), ctx);
  }
  const auth = path.match(/^\/api\/auth\/(naver|google|github)\/(start|callback)$/);
  if (auth) {
    if (request.method !== 'GET') return json({ error: 'GET만 받는다' }, 405);
    return auth[2] === 'start' ? startLogin(env, url, auth[1], ctx) : finishLogin(request, env, url, auth[1], ctx);
  }
  if (path === '/api/auth/logout') {
    if (request.method !== 'POST') return json({ error: 'POST만 받는다' }, 405);
    if (!sameOrigin(request, url)) return json({ error: '다른 출처에서 온 요청' }, 403);
    return json({ ok: true }, 200, { 'Set-Cookie': cookie(SESSION_COOKIE, '', { maxAge: 0 }) });
  }
  return null;
}
