ALTER TABLE checkout_matches ADD COLUMN courier_shift_id uuid REFERENCES courier_shifts;
CREATE INDEX reserved_shift ON checkout_matches(courier_shift_id,expires_at);
ALTER TABLE trips ADD COLUMN offer_until timestamptz NOT NULL DEFAULT (now()+interval '2 minutes');
CREATE INDEX offered_trips ON trips(offer_until) WHERE status='OFFERED';
ALTER TABLE trips ADD COLUMN offer_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE trip_declines ADD COLUMN offer_id uuid;
UPDATE trip_declines d SET offer_id=t.offer_id FROM trips t WHERE t.id=d.trip_id;
ALTER TABLE trip_declines DROP CONSTRAINT trip_declines_pkey, ADD PRIMARY KEY(offer_id,shift_id);
ALTER TABLE checkout_matches ADD COLUMN unavailable_reason text CHECK(unavailable_reason IN ('CLOSED','NO_CAPACITY','NO_COURIER','BASKET_UNAVAILABLE'));
