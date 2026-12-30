CREATE TABLE trip_packages (
  id uuid PRIMARY KEY,
  trip_id uuid NOT NULL REFERENCES trips ON DELETE CASCADE,
  sequence integer NOT NULL CHECK (sequence BETWEEN 1 AND 100),
  collected_at timestamptz,
  collected_by uuid REFERENCES courier_shifts,
  UNIQUE(trip_id,sequence)
);
INSERT INTO trip_packages(id,trip_id,sequence,collected_at,collected_by)
 SELECT package_id,id,1,picked_up_at,CASE WHEN picked_up_at IS NOT NULL THEN shift_id END FROM trips;
CREATE FUNCTION first_trip_package() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO trip_packages(id,trip_id,sequence) VALUES(NEW.package_id,NEW.id,1);
  RETURN NEW;
END $$;
CREATE TRIGGER trip_first_package AFTER INSERT ON trips FOR EACH ROW EXECUTE FUNCTION first_trip_package();
ALTER TABLE trips DROP CONSTRAINT trips_status_check,
 ADD CONSTRAINT trips_status_check CHECK(status IN ('OFFERED','ACCEPTED','PICKED_UP','EXCEPTION','DELIVERED','RETURNED')),
 ADD COLUMN returning_at timestamptz, ADD COLUMN returned_at timestamptz;
ALTER TABLE trip_codes DROP CONSTRAINT trip_codes_action_check,
 ADD CONSTRAINT trip_codes_action_check CHECK(action IN ('pickup','deliver','return')),
 ADD COLUMN package_id uuid REFERENCES trip_packages;
UPDATE trip_codes c SET package_id=t.package_id FROM trips t WHERE c.trip_id=t.id AND c.action='pickup';
CREATE INDEX trip_shift_history ON trips(shift_id,status);
