CREATE TABLE referrals (
  customer uuid PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
  inviter uuid NOT NULL REFERENCES accounts,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (customer <> inviter)
);
CREATE TABLE referral_rules (
  city_id uuid PRIMARY KEY REFERENCES markets,
  version integer NOT NULL,
  settings jsonb NOT NULL,
  changed_by uuid NOT NULL REFERENCES accounts,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
