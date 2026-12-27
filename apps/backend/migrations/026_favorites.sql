CREATE TABLE favorite_items (
 user_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 product_id text NOT NULL REFERENCES catalog_drafts,
 saved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,product_id)
);
