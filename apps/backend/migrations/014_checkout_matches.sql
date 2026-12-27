ALTER TABLE branches ADD COLUMN travel_minutes integer NOT NULL DEFAULT 20 CHECK(travel_minutes BETWEEN 1 AND 240);
ALTER TABLE oven_queue ADD COLUMN expires_at timestamptz;
CREATE TABLE checkout_matches(
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES accounts,
 branch_id uuid REFERENCES branches,
 payload jsonb NOT NULL,
 revision integer NOT NULL,
 subtotal integer NOT NULL,
 promised_at timestamptz,
 expires_at timestamptz NOT NULL
);
CREATE INDEX current_matches ON checkout_matches(user_id,expires_at);
