CREATE TABLE trip_position (
 trip_id uuid PRIMARY KEY REFERENCES trips ON DELETE CASCADE,
 lat numeric(6,3) CHECK(lat BETWEEN -90 AND 90),
 lng numeric(6,3) CHECK(lng BETWEEN -180 AND 180),
 observed_at timestamptz NOT NULL,
 received_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION clear_trip_position() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status<>'PICKED_UP' OR NEW.shift_id IS DISTINCT FROM OLD.shift_id THEN
 DELETE FROM trip_position WHERE trip_id=NEW.id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER trip_position_cleanup AFTER UPDATE OF status,shift_id ON trips FOR EACH ROW EXECUTE FUNCTION clear_trip_position();
