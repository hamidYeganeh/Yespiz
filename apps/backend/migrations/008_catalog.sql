CREATE TABLE catalog_drafts (
 id text PRIMARY KEY,
 ordinal integer NOT NULL,
 kind text NOT NULL CHECK(kind IN ('pizza','drink')),
 source jsonb NOT NULL,
 rules jsonb NOT NULL,
 approved_price integer CHECK(approved_price BETWEEN 1 AND 99999),
 reviewed_by uuid REFERENCES accounts,
 allergens text[],
 cross_contact text,
 enabled boolean NOT NULL DEFAULT false,
 CHECK ((approved_price IS NULL)=(reviewed_by IS NULL)),
 CHECK (NOT enabled OR (approved_price IS NOT NULL AND allergens IS NOT NULL AND cross_contact IS NOT NULL))
);
CREATE TABLE catalog_state (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 revision integer NOT NULL DEFAULT 0
);
INSERT INTO catalog_state DEFAULT VALUES;
CREATE TABLE catalog_releases (
 revision integer PRIMARY KEY,
 items jsonb NOT NULL,
 recipes jsonb NOT NULL,
 published_by uuid NOT NULL REFERENCES accounts,
 reason text NOT NULL,
 published_at timestamptz NOT NULL DEFAULT now()
);
