CREATE TABLE product_reviews (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 product_id text NOT NULL REFERENCES catalog_drafts,
 order_reference text NOT NULL,
 author_id uuid NOT NULL REFERENCES accounts,
 display_name text NOT NULL,
 stars smallint NOT NULL CHECK(stars BETWEEN 1 AND 5),
 content text NOT NULL,
 visible boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(product_id,order_reference)
);
