-- A safety pause spans the entire shift. Custody of collected packages stays intact.
CREATE TABLE ride_safety (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 shift_id uuid NOT NULL REFERENCES courier_shifts,
 reason text NOT NULL CHECK(reason IN ('accident','breakdown','unsafe','medical')),
 note text NOT NULL CHECK(length(note)<=500),
 references_at_report text[] NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz,
 resolved_by uuid REFERENCES accounts,
 resolution text,
 CHECK ((resolved_at IS NULL AND resolved_by IS NULL AND resolution IS NULL)
 OR (resolved_at IS NOT NULL AND resolved_by IS NOT NULL AND resolution IS NOT NULL))
);
CREATE UNIQUE INDEX ride_active_pause ON ride_safety(shift_id) WHERE resolved_at IS NULL;

-- Only the current offer can be reserved. A reoffer always gets a new identity.
CREATE TABLE ride_dispatch (
 offer_id uuid PRIMARY KEY,
 trip_id uuid NOT NULL REFERENCES trips,
 shift_id uuid NOT NULL REFERENCES courier_shifts,
 dispatcher uuid NOT NULL REFERENCES accounts,
 created_at timestamptz NOT NULL DEFAULT now(),
 until_at timestamptz NOT NULL
);
CREATE INDEX ride_dispatch_shift ON ride_dispatch(shift_id,until_at);
