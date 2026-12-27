ALTER TABLE branches
 ADD COLUMN schedule jsonb,
 ADD COLUMN prep_minutes integer CHECK(prep_minutes BETWEEN 1 AND 1440),
 ADD COLUMN business_paused boolean NOT NULL DEFAULT true,
 ADD COLUMN admin_paused boolean NOT NULL DEFAULT false,
 ADD COLUMN hours_version integer NOT NULL DEFAULT 0;
CREATE TABLE branch_hours_history(
 branch_id uuid NOT NULL REFERENCES branches,
 version integer NOT NULL,
 actor_id uuid NOT NULL REFERENCES accounts,
 action text NOT NULL,
 reason text NOT NULL,
 snapshot jsonb NOT NULL,
 changed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(branch_id,version)
);
