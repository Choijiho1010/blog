/** 새 댓글이 달리면 Slack 채널에 알린다. 쓴 사람과 내용은 보내지 않는다 */
const TIMEOUT = 5000;

const titleOf = (html) =>
  html
    .match(/<title>([^<]+)<\/title>/)?.[1]
    .replace(/ · [^·]*$/, '')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&quot;|&#34;/g, '"');

/**
 * @param {Record<string, any>} env
 * @param {{ page: Response, link: string, isReply: boolean, fetchImpl: typeof fetch }} input
 */
export async function notifySlack(env, { page, link, isReply, fetchImpl }) {
  if (!env.SLACK_WEBHOOK_URL) return;
  try {
    const title = titleOf(await page.text()) ?? link;
    const res = await fetchImpl(env.SLACK_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `${isReply ? '새 답글' : '새 댓글'}이 달렸어요.\n<${link}|${title}>`, unfurl_links: false }),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!res.ok) console.error(`Slack 알림 실패: ${res.status}`);
  } catch (error) {
    console.error(`Slack 알림 실패: ${error.name}`);
  }
}
