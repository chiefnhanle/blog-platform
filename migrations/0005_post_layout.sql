-- How a post's tile looks in the gallery, as JSON: {"frame": "oval", "size": 1.5}.
-- NULL = the default (original shape, normal size). See src/shared/layout.ts.
ALTER TABLE posts ADD COLUMN layout TEXT;
