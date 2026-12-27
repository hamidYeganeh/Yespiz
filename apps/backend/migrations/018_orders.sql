CREATE TABLE orders (
 reference text PRIMARY KEY,
 quote_id uuid NOT NULL UNIQUE REFERENCES checkout_quotes,
 user_id uuid NOT NULL REFERENCES accounts,
 branch_id uuid NOT NULL REFERENCES branches,
 created_at timestamptz NOT NULL DEFAULT now(),
 state text NOT NULL CHECK(state IN ('pending','cancelled','confirmed','preparing','ready','dispatched','delivered')),
 payment text NOT NULL CHECK(payment IN ('pending','failed','paid','refunded')),
 simulated boolean NOT NULL DEFAULT false,
 cancellation jsonb,
 version integer NOT NULL DEFAULT 1
);
CREATE INDEX account_orders ON orders(user_id,created_at DESC);
CREATE INDEX kitchen_orders ON orders(branch_id,state);
