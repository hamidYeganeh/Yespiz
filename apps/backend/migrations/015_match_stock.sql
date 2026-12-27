CREATE TABLE match_stock (
 match_id uuid NOT NULL REFERENCES checkout_matches ON DELETE CASCADE,
 product_id text NOT NULL,
 quantity integer NOT NULL CHECK(quantity>0),
 PRIMARY KEY(match_id,product_id)
);
CREATE INDEX branch_match_expiry ON checkout_matches(branch_id,revision,expires_at);
