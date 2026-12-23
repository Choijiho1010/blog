-- 댓글 답글, 하트, 프로필 사진
ALTER TABLE users ADD COLUMN avatar_url TEXT;

ALTER TABLE comments ADD COLUMN parent_id INTEGER REFERENCES comments(id);

CREATE INDEX comments_by_parent ON comments (parent_id);

CREATE TABLE comment_likes (
  comment_id INTEGER NOT NULL REFERENCES comments(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (comment_id, user_id)
);
