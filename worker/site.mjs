/** 운영 사이트 Worker: 댓글과 로그인 요청만 처리하고, 나머지는 정적 파일로 답한다 */
import { handleComments } from './comments.mjs';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export function createSiteHandler({ fetchImpl = (...args) => fetch(...args), now = () => Date.now() } = {}) {
  return {
    async fetch(request, env, ctx) {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/comments') || url.pathname.startsWith('/api/auth/')) {
        const handled = await handleComments(request, env, { fetchImpl, now: now(), isAdmin: async () => false, waitUntil: (task) => ctx.waitUntil(task) });
        if (handled) return handled;
      }
      if (url.pathname.startsWith('/api/')) return json({ error: '없는 API' }, 404);
      return env.ASSETS.fetch(request);
    },
  };
}

export default createSiteHandler();
