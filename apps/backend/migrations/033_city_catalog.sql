ALTER TABLE catalog_releases ADD COLUMN city_id uuid REFERENCES markets;
ALTER TABLE catalog_snapshots ADD COLUMN city_id uuid REFERENCES markets;
ALTER TABLE product_reviews ADD COLUMN city_id uuid REFERENCES markets;
CREATE INDEX published_city ON catalog_releases(city_id,revision DESC);
CREATE TABLE city_catalog_state(
 city_id uuid PRIMARY KEY REFERENCES markets,
 revision integer NOT NULL,
 copied_from uuid REFERENCES markets,
 copied_by uuid REFERENCES accounts,
 copied_at timestamptz
);
CREATE TABLE city_catalog_drafts(
 LIKE catalog_drafts INCLUDING DEFAULTS INCLUDING CONSTRAINTS,
 city_id uuid NOT NULL REFERENCES city_catalog_state,
 PRIMARY KEY(city_id,id),
 FOREIGN KEY(id) REFERENCES catalog_drafts,
 FOREIGN KEY(reviewed_by) REFERENCES accounts
);
-- Existing releases remain available to historical orders by revision.
-- When the old installation had multiple cities there is no safe default.
INSERT INTO city_catalog_state(city_id,revision)
 SELECT m.id,s.revision FROM markets m CROSS JOIN catalog_state s
 WHERE m.kind='cities' AND (SELECT count(*) FROM markets WHERE kind='cities')=1
 AND EXISTS(SELECT FROM catalog_drafts);
INSERT INTO city_catalog_drafts SELECT d.*,s.city_id FROM catalog_drafts d CROSS JOIN city_catalog_state s;
UPDATE catalog_releases SET city_id=(SELECT city_id FROM city_catalog_state);
UPDATE catalog_snapshots SET city_id=(SELECT city_id FROM city_catalog_state);
UPDATE product_reviews SET city_id=(SELECT city_id FROM city_catalog_state);
CREATE TABLE catalog_copy_events(
 city_id uuid NOT NULL REFERENCES markets,
 source_id uuid NOT NULL REFERENCES markets,
 actor_id uuid NOT NULL REFERENCES accounts,
 revision integer PRIMARY KEY,
 previous jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
