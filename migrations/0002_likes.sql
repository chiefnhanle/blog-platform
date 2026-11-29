-- Anonymous likes: one per visitor per post. visitor_hash is a salted hash of a
-- random id the browser keeps in localStorage; ip_hash is only for rate limiting.
CREATE TABLE likes (
  post_id      TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  visitor_hash TEXT NOT NULL,
  ip_hash      TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (post_id, visitor_hash)
);
CREATE INDEX likes_ip ON likes (ip_hash, created_at);
