-- A courier can explicitly accept a pair of ready orders at one branch.
-- Ordinary single-offer acceptance still requires an entirely free shift.
ALTER TABLE trips ADD COLUMN ride_slot smallint NOT NULL DEFAULT 1 CHECK(ride_slot IN (1,2));
CREATE UNIQUE INDEX ride_slot_occupancy ON trips(shift_id,ride_slot) WHERE status IN ('ACCEPTED','PICKED_UP','EXCEPTION');
DROP INDEX one_open_trip;
