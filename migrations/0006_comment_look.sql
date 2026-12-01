-- A commenter's own picture (R2 key) and text style, as JSON: {"font": "serif", "effect": "glitter", ...}.
-- NULL = initial letter / plain text. See src/shared/commentStyle.ts.
ALTER TABLE comments ADD COLUMN avatar_key TEXT;
ALTER TABLE comments ADD COLUMN style TEXT;
