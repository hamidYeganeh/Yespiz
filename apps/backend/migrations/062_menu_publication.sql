-- Listing a product does not approve it for kitchen inventory or checkout.
ALTER TABLE catalog_display
  ADD COLUMN published_revision integer UNIQUE CHECK (published_revision > 0),
  ADD COLUMN published_at timestamptz,
  ADD CHECK ((published_revision IS NULL) = (published_at IS NULL));
