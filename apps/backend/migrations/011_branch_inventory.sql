CREATE TABLE branch_inventory (
 branch_id uuid NOT NULL REFERENCES branches,
 product_id text NOT NULL REFERENCES catalog_drafts,
 revision integer NOT NULL REFERENCES catalog_releases,
 available boolean NOT NULL,
 disabled_extras text[] NOT NULL DEFAULT '{}',
 paused_until timestamptz,
 remaining integer CHECK(remaining IS NULL OR remaining>=0),
 version integer NOT NULL DEFAULT 1,
 updated_by uuid NOT NULL REFERENCES accounts,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(branch_id,product_id)
);
CREATE INDEX stock_by_product ON branch_inventory(product_id,revision) WHERE available;
