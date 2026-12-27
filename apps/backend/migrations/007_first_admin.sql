CREATE TABLE first_admin_invitation(
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 token_hash bytea NOT NULL,
 email text NOT NULL,
 expires_at timestamptz NOT NULL,
 accepted_at timestamptz,
 accepted_by uuid REFERENCES accounts
);
