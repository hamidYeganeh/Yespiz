CREATE TABLE courier_shifts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 fleet_id uuid NOT NULL REFERENCES fleets,
 user_id uuid NOT NULL REFERENCES accounts,
 branch_id uuid NOT NULL REFERENCES branches,
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL,
 transfer_minutes integer NOT NULL CHECK(transfer_minutes BETWEEN 1 AND 480),
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 100),
 status text NOT NULL DEFAULT 'PLANNED' CHECK(status IN ('PLANNED','ACTIVE','ENDED','CANCELLED')),
 checked_in timestamptz,checked_out timestamptz,
 version integer NOT NULL DEFAULT 1,
 CHECK(ends_at>starts_at)
);
CREATE UNIQUE INDEX one_active_shift ON courier_shifts(user_id) WHERE status='ACTIVE';
CREATE INDEX shift_schedule ON courier_shifts(user_id,starts_at);
CREATE TABLE shift_events(
 shift_id uuid NOT NULL REFERENCES courier_shifts,
 version integer NOT NULL,actor_id uuid NOT NULL REFERENCES accounts,
 reason text NOT NULL,snapshot jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(shift_id,version)
);
CREATE TABLE shift_challenges(
 shift_id uuid PRIMARY KEY REFERENCES courier_shifts,
 action text NOT NULL,
 qr_hash bytea NOT NULL,pin_hash bytea NOT NULL,
 expires_at timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0,consumed_at timestamptz
);
