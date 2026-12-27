CREATE TABLE account_baskets(
 user_id uuid PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
 city_id uuid NOT NULL REFERENCES markets,
 contents jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
