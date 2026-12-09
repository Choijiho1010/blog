/** 검토 사이트 Worker: /api/* 요청을 처리한다 */
import { verifyAccess } from './access.mjs';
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
        return json(result);
      } catch (error) {
        const status = error instanceof PublishError ? error.status : 500;
        return json({ error: error.message }, status);
      }
    },
  };
}

export default createHandler();
