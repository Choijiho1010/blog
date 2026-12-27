/** commentErrorText 검사 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { commentErrorText, type CommentAction } from './comment-errors.ts';

const ACTIONS: CommentAction[] = ['load', 'post', 'reply', 'like', 'delete', 'signOut'];

describe('댓글 오류 문구', () => {
  it('어떤 오류든 무엇을 하면 되는지 말한다', () => {
    for (const action of ACTIONS) {
      for (const status of [undefined, 400, 401, 403, 404, 429, 500, 502, 503]) {
        assert.match(commentErrorText(action, status), /주세요\.$/, `${action} ${status}`);
      }
    }
  });

  it('서버에 닿지 못하면 인터넷 연결을 말한다', () => {
    assert.match(commentErrorText('post'), /^댓글을 등록하지 못했어요\. 인터넷 연결/);
  });

  it('쓰던 글이 있을 때만 복사해 두라고 한다', () => {
    assert.match(commentErrorText('post', 401), /복사/);
    assert.match(commentErrorText('reply', 401), /복사/);
    assert.doesNotMatch(commentErrorText('like', 401), /복사/);
  });

  it('내 댓글이 아니면 계정을 확인하라고 한다', () => {
    assert.match(commentErrorText('delete', 403), /계정을 확인/);
  });

  it('지워진 댓글에 한 일은 삭제됐다고 말한다', () => {
    for (const [action, status] of [['like', 404], ['delete', 404], ['reply', 400]] as const) {
      assert.match(commentErrorText(action, status), /^이미 삭제된 댓글/);
    }
    assert.doesNotMatch(commentErrorText('post', 404), /삭제된/);
  });
});
