-- Profile and other singletons (display_name, bio, avatar_key, header_key, joined_at)
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE posts (
  id         TEXT PRIMARY KEY,           -- time-sortable
  content    TEXT NOT NULL DEFAULT '',   -- plain text as typed
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT
);
CREATE INDEX posts_created_at ON posts (created_at DESC);

CREATE TABLE media (
  id           TEXT PRIMARY KEY,
  post_id      TEXT REFERENCES posts (id) ON DELETE CASCADE,
  r2_key       TEXT NOT NULL,
  content_type TEXT NOT NULL,
  width        INTEGER,
  height       INTEGER,
  alt          TEXT,
  position     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX media_post ON media (post_id, position);

CREATE TABLE comments (
  id          TEXT PRIMARY KEY,
  post_id     TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  author_name TEXT,                      -- optional nickname; NULL = Anonymous
  body        TEXT NOT NULL,
  ip_hash     TEXT,                      -- salted hash, only for rate limiting
  hidden      INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX comments_post ON comments (post_id, created_at);
CREATE INDEX comments_ip ON comments (ip_hash, created_at);

-- Failed sign-in attempts, for brute-force protection
CREATE TABLE login_attempts (
  ip_hash    TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX login_attempts_ip ON login_attempts (ip_hash, created_at);
