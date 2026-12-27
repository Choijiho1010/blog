-- 삭제한 댓글 자리에서 쓴 사람 정보를 뗀다
INSERT INTO users (id, provider, name, created_at, updated_at) VALUES ('deleted', 'none', '', '', '');
UPDATE comments SET user_id = 'deleted' WHERE deleted_at IS NOT NULL;
