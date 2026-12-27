/** 한 사람의 로그인 정보, 댓글, 좋아요를 모두 지우는 SQL을 만든다 */
import { pathToFileURL } from 'node:url';

const USER_ID = /^(?:naver|google|github):[A-Za-z0-9_-]+$/;

export function eraseUserSql(uid) {
  if (!USER_ID.test(uid ?? '')) throw new Error('사용자 번호 형식이 틀렸다. 예: github:123');
  return [
    `DELETE FROM comment_likes WHERE user_id = '${uid}' OR comment_id IN (SELECT id FROM comments WHERE user_id = '${uid}');`,
    `UPDATE comments SET body = '', user_id = 'deleted', deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE user_id = '${uid}';`,
    'DELETE FROM comments WHERE deleted_at IS NOT NULL AND parent_id IS NOT NULL;',
    'DELETE FROM comments WHERE deleted_at IS NOT NULL AND id NOT IN (SELECT parent_id FROM comments WHERE parent_id IS NOT NULL);',
    `DELETE FROM users WHERE id = '${uid}';`,
  ].join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    console.log(eraseUserSql(process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
