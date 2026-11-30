-- What an image is: a photo, or a page rendered from a PDF. Posts with pages
-- read like a document (scroll down) instead of a sideways photo carousel.
ALTER TABLE media ADD COLUMN kind TEXT NOT NULL DEFAULT 'photo'; -- 'photo' | 'page'
