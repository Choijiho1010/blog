/** 댓글 오류를 독자가 읽을 문구로 바꾼다 */
export type CommentAction = 'load' | 'post' | 'reply' | 'like' | 'delete' | 'signOut';

const FAILED: Record<CommentAction, string> = {
  load: '댓글을 불러오지 못했어요.',
  post: '댓글을 등록하지 못했어요.',
  reply: '답글을 등록하지 못했어요.',
  like: '좋아요를 반영하지 못했어요.',
  delete: '댓글을 삭제하지 못했어요.',
  signOut: '로그아웃하지 못했어요.',
};

export const EMPTY_BODY = '내용을 입력해 주세요.';

export function commentErrorText(action: CommentAction, status?: number): string {
  const writing = action === 'post' || action === 'reply';
  if (status === undefined) return `${FAILED[action]} 인터넷 연결을 확인하고 다시 시도해 주세요.`;
  if (status === 401) {
    return writing
      ? '로그인이 만료됐어요. 쓴 글을 복사해 두고, 새로고침한 뒤 다시 로그인해 주세요.'
      : '로그인이 만료됐어요. 새로고침한 뒤 다시 로그인해 주세요.';
  }
  if (status === 403 && action === 'delete') return '내가 쓴 댓글만 삭제할 수 있어요. 로그인한 계정을 확인해 주세요.';
  if (status === 429) return '짧은 시간에 댓글을 많이 남겼어요. 잠시 뒤 다시 시도해 주세요.';
  if ((status === 404 && (action === 'like' || action === 'delete')) || (status === 400 && action === 'reply')) {
    return '이미 삭제된 댓글이에요. 새로고침해 주세요.';
  }
  return `${FAILED[action]} 잠시 뒤 다시 시도해 주세요.`;
}
