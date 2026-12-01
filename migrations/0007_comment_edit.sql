-- author_hash: salted hash of the commenter's browser id, so only they can edit it (NULL on older comments: nobody can).
-- edited_at: when it was last edited (NULL = never).
ALTER TABLE comments ADD COLUMN author_hash TEXT;
ALTER TABLE comments ADD COLUMN edited_at TEXT;
