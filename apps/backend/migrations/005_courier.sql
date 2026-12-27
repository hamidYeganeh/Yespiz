CREATE TABLE courier_proofs (
 token_hash bytea PRIMARY KEY, phone text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE rider_profiles (
 user_id uuid PRIMARY KEY REFERENCES accounts, details jsonb NOT NULL
);
