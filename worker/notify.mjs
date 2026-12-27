/** 새 글 알림: 이메일 구독(Buttondown), 브라우저 푸시 구독, 공개된 새 글 알림 보내기 */
import { base64UrlToBytes } from './access.mjs';
import { parseVapidKey, sendPush, vapidPublicKey } from './webpush.mjs';

const BUTTONDOWN = 'https://api.buttondown.com/v1';
const PUSH_HOSTS = ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
const MAX_ENDPOINT = 1000;
export const MAX_SUBSCRIPTIONS = 5000;
export const QUEUE_DAYS = 2;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL = 254;
const ALREADY = ['email_already_exists', 'subscriber_already_exists'];

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });

const sameOrigin = (request, url) => request.headers.get('Origin') === url.origin;

const SERVICE_WORKER = `self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(data.title ?? '', { body: data.body ?? '', icon: data.icon, data: { url: data.url } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url;
  if (url) event.waitUntil(self.clients.openWindow(url));
});
`;

const siteUrl = (env) => String(env.SITE_URL ?? '').replace(/\/+$/, '');

export function cleanEndpoint(value) {
  const text = String(value ?? '');
  if (!text || text.length > MAX_ENDPOINT) return null;
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const host = parsed.hostname;
  return PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? parsed.href : null;
}

const keyOfLength = (value, bytes) => {
  const text = String(value ?? '');
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return null;
  try {
    return base64UrlToBytes(text).length === bytes ? text : null;
  } catch {
    return null;
  }
};

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function status(env, { isAdmin }) {
  const jwk = parseVapidKey(env.VAPID_PRIVATE_KEY);
  return json({
    email: Boolean(env.BUTTONDOWN_API_KEY),
    push: jwk && env.COMMENTS && siteUrl(env) ? vapidPublicKey(jwk) : null,
    admin: await isAdmin(),
  });
}

async function subscribeEmail(request, env, url, { fetchImpl }) {
  if (!sameOrigin(request, url)) return json({ error: '다른 출처에서 온 요청' }, 403);
  if (!env.BUTTONDOWN_API_KEY) return json({ error: '이메일 구독이 설정되지 않았다' }, 503);
  const input = await readJson(request);
  const email = String(input?.email ?? '').trim();
  if (email.length > MAX_EMAIL || !EMAIL.test(email)) return json({ error: '이메일 주소 형식이 틀렸다' }, 400);
  const ip = request.headers.get('CF-Connecting-IP');
  const res = await fetchImpl(`${BUTTONDOWN}/subscribers`, {
    method: 'POST',
    headers: { Authorization: `Token ${env.BUTTONDOWN_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email_address: email, ...(ip ? { ip_address: ip } : {}) }),
  });
  if (res.status === 200 || res.status === 201) return json({ ok: true }, 201);
  const data = await res.json().catch(() => ({}));
  if (ALREADY.includes(data?.code)) return json({ ok: true }, 201);
  if (res.status === 429 || data?.code === 'rate_limited') return json({ error: '잠시 뒤에 다시 해 주세요' }, 429);
  if (res.status === 400 || res.status === 422) return json({ error: '구독하지 못했다', code: data?.code ?? null }, 400);
  return json({ error: `Buttondown 응답 ${res.status}` }, 502);
}

async function subscribePush(request, env, url, { now }) {
  if (!sameOrigin(request, url)) return json({ error: '다른 출처에서 온 요청' }, 403);
  if (!env.COMMENTS || !parseVapidKey(env.VAPID_PRIVATE_KEY)) return json({ error: '푸시 알림이 설정되지 않았다' }, 503);
  const input = await readJson(request);
  const endpoint = cleanEndpoint(input?.endpoint);
  const p256dh = keyOfLength(input?.keys?.p256dh, 65);
  const auth = keyOfLength(input?.keys?.auth, 16);
  if (!endpoint || !p256dh || !auth) return json({ error: '구독 정보 형식이 틀렸다' }, 400);
  const known = await env.COMMENTS.prepare('SELECT 1 AS hit FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).first();
  if (!known) {
    const count = await env.COMMENTS.prepare('SELECT COUNT(*) AS n FROM push_subscriptions').first();
    if ((count?.n ?? 0) >= MAX_SUBSCRIPTIONS) return json({ error: '구독자가 너무 많다' }, 503);
  }
  await env.COMMENTS.prepare(
    `INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
  )
    .bind(endpoint, p256dh, auth, new Date(now).toISOString())
    .run();
  return json({ ok: true }, 201);
}

async function unsubscribePush(request, env, url) {
  if (!sameOrigin(request, url)) return json({ error: '다른 출처에서 온 요청' }, 403);
  if (!env.COMMENTS) return json({ error: '푸시 알림이 설정되지 않았다' }, 503);
  const input = await readJson(request);
  const endpoint = cleanEndpoint(input?.endpoint);
  if (!endpoint) return json({ error: '구독 정보 형식이 틀렸다' }, 400);
  await env.COMMENTS.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return json({ ok: true });
}

async function testPush(request, env, url, { fetchImpl, now, isAdmin }) {
  if (!sameOrigin(request, url)) return json({ error: '다른 출처에서 온 요청' }, 403);
  if (!(await isAdmin())) return json({ error: '시험 발송은 관리자만 할 수 있다' }, 403);
  const jwk = parseVapidKey(env.VAPID_PRIVATE_KEY);
  if (!env.COMMENTS || !jwk) return json({ error: '푸시 알림이 설정되지 않았다' }, 503);
  const input = await readJson(request);
  const endpoint = cleanEndpoint(input?.endpoint);
  let link;
  try {
    link = new URL(String(input?.url ?? ''), url.origin);
  } catch {
    link = null;
  }
  if (!endpoint || !link || link.origin !== url.origin) return json({ error: '시험 발송 정보 형식이 틀렸다' }, 400);
  const sub = await env.COMMENTS.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).first();
  if (!sub) return json({ error: '저장된 구독이 아니다' }, 404);
  const message = {
    title: String(input?.title ?? '').slice(0, 200),
    body: String(input?.body ?? '').slice(0, 300),
    url: link.href,
    icon: `${siteUrl(env)}/apple-touch-icon.png`,
  };
  const code = await sendPush(sub, message, { jwk, subject: siteUrl(env), fetchImpl, now });
  if (code === 404 || code === 410) await env.COMMENTS.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  return json({ pushStatus: code }, code >= 200 && code < 300 ? 200 : 502);
}

/**
 * @param {Request} request
 * @param {Record<string, any>} env
 * @param {{ fetchImpl: typeof fetch, now: number, isAdmin: () => Promise<boolean> }} ctx
 * @returns {Promise<Response | null>}
 */
export async function handleNotify(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === '/api/notify') {
    if (request.method !== 'GET') return json({ error: 'GET만 받는다' }, 405);
    return status(env, ctx);
  }
  if (path === '/api/notify/push/test') {
    if (request.method !== 'POST') return json({ error: 'POST만 받는다' }, 405);
    return testPush(request, env, url, ctx);
  }
  if (path === '/api/notify/email') {
    if (request.method !== 'POST') return json({ error: 'POST만 받는다' }, 405);
    return subscribeEmail(request, env, url, ctx);
  }
  if (path === '/api/notify/push') {
    if (request.method === 'POST') return subscribePush(request, env, url, ctx);
    if (request.method === 'DELETE') return unsubscribePush(request, env, url);
    return json({ error: 'POST·DELETE만 받는다' }, 405);
  }
  if (path === '/api/notify/sw.js') {
    if (request.method !== 'GET') return json({ error: 'GET만 받는다' }, 405);
    return new Response(SERVICE_WORKER, {
      headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' },
    });
  }
  return null;
}

export async function enqueuePost(env, { slug, title, description }, now) {
  if (!env.COMMENTS) return;
  await env.COMMENTS.prepare(
    `INSERT INTO notify_queue (slug, title, description, queued_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(slug) DO UPDATE SET title = excluded.title, description = excluded.description, queued_at = excluded.queued_at, expired_at = NULL
     WHERE notify_queue.sent_at IS NULL`,
  )
    .bind(slug, title, description ?? '', new Date(now).toISOString())
    .run();
}

async function sendEmail(env, post, link, fetchImpl) {
  if (!env.BUTTONDOWN_API_KEY) return 'skipped';
  const body = `${post.description ? `${post.description}\n\n` : ''}[${post.title}](${link})`;
  const res = await fetchImpl(`${BUTTONDOWN}/emails`, {
    method: 'POST',
    headers: {
      Authorization: `Token ${env.BUTTONDOWN_API_KEY}`,
      'Content-Type': 'application/json',
      'X-Buttondown-Live-Dangerously': 'true',
    },
    body: JSON.stringify({ subject: post.title, body, slug: post.slug, canonical_url: link, description: post.description, status: 'about_to_send' }),
  });
  if (res.ok) return `sent ${res.status}`;
  const data = await res.json().catch(() => ({}));
  return `failed ${res.status} ${data?.code ?? ''}`.trim();
}

async function sendPushes(env, post, link, fetchImpl, now) {
  const jwk = parseVapidKey(env.VAPID_PRIVATE_KEY);
  if (!jwk) return 'skipped';
  const site = siteUrl(env);
  const { results } = await env.COMMENTS.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions').all();
  const message = { title: post.title, body: post.description, url: link, icon: `${site}/apple-touch-icon.png` };
  const outcomes = await Promise.allSettled(results.map((sub) => sendPush(sub, message, { jwk, subject: site, fetchImpl, now })));
  let sent = 0;
  let gone = 0;
  let failed = 0;
  for (const [i, outcome] of outcomes.entries()) {
    const code = outcome.status === 'fulfilled' ? outcome.value : 0;
    if (code >= 200 && code < 300) sent += 1;
    else if (code === 404 || code === 410) {
      gone += 1;
      await env.COMMENTS.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(results[i].endpoint).run();
    } else failed += 1;
  }
  return `sent ${sent}, gone ${gone}, failed ${failed}`;
}

/**
 * @param {Record<string, any>} env
 * @param {{ fetchImpl: typeof fetch, now: number }} ctx
 */
export async function sendQueued(env, { fetchImpl, now }) {
  const site = siteUrl(env);
  if (!env.COMMENTS || !site) return [];
  const { results } = await env.COMMENTS.prepare('SELECT slug, title, description, queued_at FROM notify_queue WHERE sent_at IS NULL AND expired_at IS NULL').all();
  const done = [];
  for (const post of results) {
    const stamp = new Date(now).toISOString();
    if (Date.parse(post.queued_at) < now - QUEUE_DAYS * 86_400_000) {
      await env.COMMENTS.prepare('UPDATE notify_queue SET expired_at = ? WHERE slug = ?').bind(stamp, post.slug).run();
      continue;
    }
    const link = `${site}/posts/${post.slug}/`;
    const live = await fetchImpl(link, { method: 'HEAD', redirect: 'manual' }).catch(() => null);
    if (live?.status !== 200) continue;
    const claimed = await env.COMMENTS.prepare('UPDATE notify_queue SET sent_at = ? WHERE slug = ? AND sent_at IS NULL RETURNING slug').bind(stamp, post.slug).first();
    if (!claimed) continue;
    const email = await sendEmail(env, post, link, fetchImpl).catch((error) => `failed ${error.message}`);
    const push = await sendPushes(env, post, link, fetchImpl, now).catch((error) => `failed ${error.message}`);
    await env.COMMENTS.prepare('UPDATE notify_queue SET email_result = ?, push_result = ? WHERE slug = ?').bind(email, push, post.slug).run();
    done.push({ slug: post.slug, email, push });
  }
  return done;
}
