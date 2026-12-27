CREATE TABLE trips (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reference text NOT NULL UNIQUE REFERENCES orders,
 package_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 stop_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 shift_id uuid REFERENCES courier_shifts,
 status text NOT NULL DEFAULT 'OFFERED' CHECK(status IN ('OFFERED','ACCEPTED','PICKED_UP','DELIVERED','EXCEPTION')),
 accepted_at timestamptz,picked_up_at timestamptz,delivered_at timestamptz,
 failure jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_open_trip ON trips(shift_id) WHERE status IN ('ACCEPTED','PICKED_UP','EXCEPTION');
CREATE TABLE trip_declines (
 trip_id uuid REFERENCES trips,shift_id uuid REFERENCES courier_shifts,created_at timestamptz DEFAULT now(),PRIMARY KEY(trip_id,shift_id)
);
CREATE TABLE trip_codes (
 trip_id uuid REFERENCES trips,action text NOT NULL CHECK(action IN ('pickup','deliver')),
 pin_hash bytea NOT NULL,qr_hash bytea NOT NULL,expires_at timestamptz NOT NULL,
 attempts integer NOT NULL DEFAULT 0,consumed_at timestamptz,
 PRIMARY KEY(trip_id,action)
);
INSERT INTO trips(reference) SELECT reference FROM orders WHERE state IN ('preparing','ready') AND payment='paid';
