CREATE TABLE catalog_snapshots(
 revision integer PRIMARY KEY,
 products jsonb NOT NULL,
 created_by uuid NOT NULL REFERENCES accounts,
 reason text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
