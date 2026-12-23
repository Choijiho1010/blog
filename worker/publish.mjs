/** 공개: 초안을 블로그 저장소에 넣는 PR을 만들고 자동 머지를 건다. 새 글의 날짜는 누른 시각으로 적는다 */

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const API = 'https://api.github.com';

export function prepareMarkdown(markdown, { date } = {}) {
  const text = markdown.replace(/\r\n/g, '\n');
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) throw new Error('머리말(---)이 없다');
  const lines = m[1].split('\n').filter((line) => !/^(draft|sample):\s*(true|false)\s*$/.test(line));
  if (date) {
    const at = lines.findIndex((line) => /^date:/.test(line));
    if (at === -1) lines.push(`date: ${date}`);
    else lines[at] = `date: ${date}`;
  }
  return `---\n${lines.join('\n')}\n---\n${text.slice(m[0].length)}`;
}

export function dateOf(markdown) {
  const front = markdown.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---/);
  return front?.[1].match(/^date:\s*(\S.*)$/m)?.[1].trim();
}

export function seoulStamp(date) {
  return `${new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 19)}+09:00`;
}

function fieldOf(markdown, key) {
  const m = markdown.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
  return m ? m[1].trim().replace(/^(['"])(.*)\1$/, '$2') : undefined;
}

export const titleOf = (markdown) => fieldOf(markdown, 'title');

export const descriptionOf = (markdown) => fieldOf(markdown, 'description');

export function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function base64ToUtf8(text) {
  const binary = atob(text.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(binary, (ch) => ch.charCodeAt(0)));
}

function publishedDate(file) {
  try {
    return typeof file?.content === 'string' ? dateOf(base64ToUtf8(file.content)) : undefined;
  } catch {
    return undefined;
  }
}

const HEADER_MAX = 100;

export function commitTitle(mode, title) {
  const [type, verb] = mode === 'update' ? ['fix', '고친다'] : ['feat', '올린다'];
  const head = `${type}(posts): `;
  const tail = ` 글을 ${verb}`;
  const room = HEADER_MAX - head.length - tail.length - 2;
  const chars = [...title.replace(/\s+/g, ' ').trim()];
  const name = chars.length > room ? `${chars.slice(0, room - 1).join('').trimEnd()}…` : chars.join('');
  return `${head}"${name}"${tail}`;
}

function stamp(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
}

/**
 * @param {{ slug: string, markdown: string, env: Record<string, string | undefined>, by?: string, fetchImpl?: typeof fetch, now?: Date }} input
 */
export async function publish({ slug, markdown, env, by = 'unknown', fetchImpl = fetch, now = new Date() }) {
  if (!SLUG_PATTERN.test(slug)) throw new PublishError(400, 'slug 형식이 틀렸다');
  const repo = env.GITHUB_REPO;
  const base = env.GITHUB_BASE || 'main';
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new PublishError(500, 'GITHUB_REPO 설정이 틀렸다');
  const draft = prepareMarkdown(markdown);
  const title = titleOf(draft) ?? slug;
  const path = `src/content/posts/${slug}.md`;
  const branch = `publish/${slug}-${stamp(now)}`;

  if (env.DRY_RUN === '1') {
    return { ok: true, dryRun: true, repo, base, branch, path, title, bytes: new TextEncoder().encode(draft).length };
  }
  if (!env.GITHUB_TOKEN) throw new PublishError(500, 'GITHUB_TOKEN(Worker secret)이 없다');

  const gh = async (method, url, payload, okStatuses = [200, 201]) => {
    const res = await fetchImpl(url.startsWith('http') ? url : `${API}${url}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${env.GITHUB_TOKEN}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'blog-publish-worker',
        ...(payload ? { 'Content-Type': 'application/json' } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (!okStatuses.includes(res.status)) {
      const detail = (await res.text()).slice(0, 300);
      throw new PublishError(502, `GitHub ${method} ${url.replace(API, '')} → ${res.status} ${detail}`);
    }
    return res.status === 204 ? null : res.json().then((data) => ({ status: res.status, data }));
  };

  const head = await gh('GET', `/repos/${repo}/git/ref/heads/${encodeURIComponent(base)}`);
  await gh('POST', `/repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: head.data.object.sha });

  const existing = await gh('GET', `/repos/${repo}/contents/${path}?ref=${encodeURIComponent(base)}`, undefined, [200, 404]);
  const mode = existing.status === 200 ? 'update' : 'new';
  const body = prepareMarkdown(markdown, { date: mode === 'update' ? publishedDate(existing.data) : seoulStamp(now) });
  const subject = commitTitle(mode, title);
  await gh('PUT', `/repos/${repo}/contents/${path}`, {
    message: subject,
    content: utf8ToBase64(body),
    branch,
    ...(mode === 'update' ? { sha: existing.data.sha } : {}),
  });

  const pr = await gh('POST', `/repos/${repo}/pulls`, {
    title: subject,
    head: branch,
    base,
    body: `검토 페이지에서 공개 버튼으로 만든 PR이다.\n\n- 글: \`${path}\`\n- 누른 사람: ${by}\n- 필수 검사를 통과하면 자동으로 머지되고 배포된다.`,
  });

  let warning;
  try {
    const result = await gh('POST', '/graphql', {
      query:
        'mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { pullRequest { number } } }',
      variables: { id: pr.data.node_id },
    });
    if (result.data.errors?.length) warning = `Auto-merge off: ${result.data.errors[0].message}`;
  } catch (error) {
    warning = `Auto-merge off: ${error.message}`;
  }

  return { ok: true, mode, branch, path, title, description: descriptionOf(body) ?? '', date: dateOf(body), prUrl: pr.data.html_url, prNumber: pr.data.number, autoMerge: !warning, warning };
}

export class PublishError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
