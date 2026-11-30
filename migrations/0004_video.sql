-- Videos (media.kind = 'video') get a still frame shown before they play.
ALTER TABLE media ADD COLUMN poster_key TEXT;
