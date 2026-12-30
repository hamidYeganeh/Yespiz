CREATE TABLE ingredient_stock (
  branch_id uuid NOT NULL REFERENCES branches,
  ingredient text NOT NULL,
  half_portions integer CHECK (half_portions >= 0),
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL REFERENCES accounts,
  PRIMARY KEY (branch_id, ingredient)
);
ALTER TABLE checkout_matches ADD COLUMN ingredients jsonb NOT NULL DEFAULT '{}';
