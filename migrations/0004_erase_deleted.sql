-- 삭제한 댓글의 본문과 좋아요를 지운다. 남은 답글이 없는 댓글은 줄째 지운다.
DELETE FROM comment_likes WHERE comment_id IN (SELECT id FROM comments WHERE deleted_at IS NOT NULL);
DELETE FROM comments WHERE deleted_at IS NOT NULL AND parent_id IS NOT NULL;
DELETE FROM comments WHERE deleted_at IS NOT NULL AND id NOT IN (SELECT parent_id FROM comments WHERE parent_id IS NOT NULL);
UPDATE comments SET body = '' WHERE deleted_at IS NOT NULL;
