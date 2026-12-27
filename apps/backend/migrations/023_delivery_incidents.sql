CREATE TABLE delivery_incidents(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 trip_id uuid NOT NULL REFERENCES trips,
 reported_at timestamptz NOT NULL DEFAULT now(),
 report jsonb NOT NULL,
 resolved_by uuid REFERENCES accounts,
 resolution text,
 resolved_at timestamptz
);
CREATE UNIQUE INDEX one_open_incident ON delivery_incidents(trip_id) WHERE resolved_at IS NULL;
INSERT INTO delivery_incidents(trip_id,report) SELECT id,failure FROM trips WHERE status='EXCEPTION';
