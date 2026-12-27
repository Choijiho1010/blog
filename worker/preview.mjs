/** 검토 사이트 Worker: /api/* 요청을 처리한다 */
import { verifyAccess } from './access.mjs';
import { handleComments } from './comments.mjs';
import { enqueuePost, handleNotify, sendQueued } from './notify.mjs';
import { PublishError, SLUG_PATTERN, publish } from './publish.mjs';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export function createHandler({ fetchImpl = (...args) => fetch(...args), now } = {}) {
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/comments') || url.pathname.startsWith('/api/auth/')) {
        const isAdmin = async () => (await verifyAccess(request, env, { fetchImpl })).ok;
        const handled = await handleComments(request, env, { fetchImpl, now: now ? now() : Date.now(), isAdmin });
        if (handled) return handled;
      }
      if (url.pathname.startsWith('/api/notify')) {
        const isAdmin = async () => (await verifyAccess(request, env, { fetchImpl })).ok;
        const handled = await handleNotify(request, env, { fetchImpl, now: now ? Number(now()) : Date.now(), isAdmin });
        if (handled) return handled;
      }
      if (url.pathname !== '/api/publish') {
        if (url.pathname.startsWith('/api/')) return json({ error: '없는 API' }, 404);
        return env.ASSETS.fetch(request);
      }
      if (request.method !== 'POST') return json({ error: 'POST만 받는다' }, 405);

      const origin = request.headers.get('Origin');
      if (origin !== url.origin) return json({ error: '다른 출처에서 온 요청' }, 403);

      const auth = await verifyAccess(request, env, { fetchImpl });
      if (!auth.ok) return json({ error: auth.error }, 403);

      let slug;
      try {
        ({ slug } = await request.json());
      } catch {
        return json({ error: 'JSON 본문이 필요하다' }, 400);
      }
      if (typeof slug !== 'string' || !SLUG_PATTERN.test(slug)) return json({ error: 'slug 형식이 틀렸다' }, 400);

      const source = await env.ASSETS.fetch(new Request(new URL(`/review/source/${slug}.md`, url.origin)));
      if (!source.ok) return json({ error: `초안을 찾지 못했다: ${slug}` }, 404);
      const markdown = await source.text();

      try {
        const result = await publish({ slug, markdown, env, by: auth.email, fetchImpl, ...(now ? { now: now() } : {}) });
        if (result.mode !== 'new') return json(result);
        const post = { slug, title: result.title, description: result.description };
        const notify = await enqueuePost(env, post, now ? Number(now()) : Date.now()).then(
          () => 'queued',
          (error) => `failed: ${error.message}`,
        );
        return json({ ...result, notify });
      } catch (error) {
        const status = error instanceof PublishError ? error.status : 500;
        return json({ error: error.message }, status);
      }
    },
    async scheduled(_controller, env, ctx) {
      ctx.waitUntil(sendQueued(env, { fetchImpl, now: now ? Number(now()) : Date.now() }));
    },
  };
}

export default createHandler();
