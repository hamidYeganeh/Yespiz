ALTER TABLE checkout_matches ADD COLUMN destination jsonb, ADD COLUMN zone_id uuid REFERENCES markets;
CREATE TABLE checkout_quotes (
 id uuid PRIMARY KEY,
 match_id uuid NOT NULL UNIQUE REFERENCES checkout_matches,
 snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 consumed_at timestamptz
);
