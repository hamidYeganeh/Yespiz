CREATE TABLE oven_queue (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 branch_id uuid NOT NULL REFERENCES branches,
 reference text NOT NULL UNIQUE,
 units integer NOT NULL CHECK(units>0),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL,
 released_at timestamptz,
 CHECK(ends_at>starts_at)
);
CREATE INDEX oven_usage ON oven_queue(branch_id,starts_at,ends_at) WHERE released_at IS NULL;
