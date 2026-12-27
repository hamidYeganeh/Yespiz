-- Public referral identifiers are unrelated to login tokens and account IDs.
ALTER TABLE accounts ADD COLUMN invitation_code text NOT NULL UNIQUE
  DEFAULT upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
