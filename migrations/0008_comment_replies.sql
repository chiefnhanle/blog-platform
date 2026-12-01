-- Replies sit one level deep: parent_id is the comment they're under. reply_to is the reply
-- being answered, if it isn't that comment itself. by_owner: written signed in, shown as EoL.
ALTER TABLE comments ADD COLUMN parent_id TEXT REFERENCES comments (id) ON DELETE CASCADE;
ALTER TABLE comments ADD COLUMN reply_to TEXT;
ALTER TABLE comments ADD COLUMN by_owner INTEGER NOT NULL DEFAULT 0;
CREATE INDEX comments_parent ON comments (parent_id);

-- Like likes on posts (0002). The owner's has by_owner = 1.
CREATE TABLE comment_likes (
  comment_id   TEXT NOT NULL REFERENCES comments (id) ON DELETE CASCADE,
  visitor_hash TEXT NOT NULL,
  ip_hash      TEXT,
  by_owner     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (comment_id, visitor_hash)
);
CREATE INDEX comment_likes_ip ON comment_likes (ip_hash, created_at);
