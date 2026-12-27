CREATE TABLE social_logins (
 provider text NOT NULL CHECK(provider IN ('google','apple')),
 subject text NOT NULL,
 user_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 PRIMARY KEY(provider,subject), UNIQUE(provider,user_id)
);
CREATE TABLE social_nonces (
 nonce text PRIMARY KEY, expires_at timestamptz NOT NULL,
 provider text,subject text,email text,proof bytea UNIQUE
);
