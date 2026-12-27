CREATE TABLE branch_zone_history (
  branch_id uuid NOT NULL REFERENCES branches,
  version integer NOT NULL,
  actor_id uuid NOT NULL REFERENCES accounts,
  previous_ids uuid[] NOT NULL,
  zone_ids uuid[] NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (branch_id,version)
);
