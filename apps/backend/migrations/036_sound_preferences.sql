CREATE TABLE sound_preferences (
  user_id uuid PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
  settings jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
