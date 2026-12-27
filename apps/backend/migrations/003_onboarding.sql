ALTER TABLE auth_challenges ADD COLUMN issued_at timestamptz NOT NULL DEFAULT now();
CREATE INDEX recent_challenges ON auth_challenges(target,issued_at);
CREATE TABLE verification_grants (
  token_hash bytea PRIMARY KEY,
  email text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('sign-up','reset','set-password')),
  expires_at timestamptz NOT NULL
);
CREATE TABLE addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES accounts,
  name text NOT NULL,
  line text NOT NULL,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  unit text, city text, region text, postal_code text, country text, delivery_notes text,
  selected boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX selected_address ON addresses(user_id) WHERE selected;
