CREATE TABLE ride_devices (
 token text PRIMARY KEY, platform text NOT NULL CHECK(platform IN ('android','ios')),
 session_hash bytea NOT NULL UNIQUE REFERENCES sessions(token_hash) ON DELETE CASCADE
);
CREATE TABLE ride_push_queue (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid REFERENCES accounts NOT NULL,
 event_type text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 attempts integer NOT NULL DEFAULT 0, next_attempt timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION ride_wake() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
 IF TG_TABLE_NAME='ride_inbox' THEN
   target=NEW.user_id;
   INSERT INTO ride_push_queue(user_id,event_type) SELECT target,'notice'
    WHERE EXISTS(SELECT FROM ride_devices d JOIN sessions ss ON ss.token_hash=d.session_hash WHERE ss.user_id=target);
   PERFORM pg_notify('ride_updates',target::text);
 ELSE
   IF NEW.status='OFFERED' THEN
    FOR target IN SELECT s.user_id FROM orders o JOIN courier_shifts s ON s.branch_id=o.branch_id
       JOIN fleets f ON f.id=s.fleet_id
       WHERE o.reference=NEW.reference AND s.status='ACTIVE' AND f.status='ACTIVE'
       AND s.branch_id=ANY(f.branch_ids) AND NOT EXISTS(SELECT FROM trips x WHERE x.shift_id=s.id AND x.status IN ('ACCEPTED','PICKED_UP','EXCEPTION'))
    LOOP
     PERFORM pg_notify('ride_updates',target::text);
     INSERT INTO ride_push_queue(user_id,event_type) SELECT target,'offer'
       WHERE EXISTS(SELECT FROM ride_devices d JOIN sessions ss ON ss.token_hash=d.session_hash WHERE ss.user_id=target);
    END LOOP;
   ELSE
    SELECT user_id INTO target FROM courier_shifts WHERE id=NEW.shift_id;
    IF target IS NOT NULL THEN PERFORM pg_notify('ride_updates',target::text); END IF;
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ride_new_alert AFTER INSERT ON ride_inbox FOR EACH ROW EXECUTE FUNCTION ride_wake();
CREATE TRIGGER ride_trip_event AFTER INSERT OR UPDATE OF status,returning_at,offer_id ON trips FOR EACH ROW EXECUTE FUNCTION ride_wake();
