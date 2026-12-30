-- The active market charges in EUR. Values are integer cents, never order totals.
ALTER TABLE trips ADD COLUMN rider_fee integer CHECK (rider_fee > 0);
CREATE TABLE ride_payouts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES accounts,
 cents integer NOT NULL CHECK(cents>0), status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','rejected')),
 receipt text, created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolved_by uuid REFERENCES accounts
);
CREATE INDEX ride_payout_owner ON ride_payouts(user_id,created_at DESC);
CREATE UNIQUE INDEX ride_receipts ON ride_payouts(receipt) WHERE status='paid';

CREATE TABLE ride_entries (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES accounts,
 trip_id uuid UNIQUE REFERENCES trips, payout_id uuid UNIQUE REFERENCES ride_payouts,
 kind text NOT NULL CHECK(kind IN ('delivery','bonus','adjustment','withdrawal')),
 cents integer NOT NULL CHECK(cents<>0), description text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), actor_id uuid REFERENCES accounts,
 CHECK((kind='delivery')=(trip_id IS NOT NULL)), CHECK((kind='withdrawal')=(payout_id IS NOT NULL)),
 CHECK(kind='adjustment' OR (kind='withdrawal' AND cents<0) OR (kind IN ('delivery','bonus') AND cents>0))
);
CREATE INDEX ride_entries_owner ON ride_entries(user_id,created_at DESC);
CREATE TABLE ride_tickets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES accounts, subject text NOT NULL,
 body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), reply text, answered_by uuid REFERENCES accounts, answered_at timestamptz
);
CREATE INDEX ride_ticket_owner ON ride_tickets(user_id,created_at DESC);
CREATE TABLE ride_reviews (
 trip_id uuid PRIMARY KEY REFERENCES trips, stars smallint NOT NULL CHECK(stars BETWEEN 1 AND 5),
 note text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ride_messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, trip_id uuid NOT NULL REFERENCES trips,
 shift_id uuid NOT NULL REFERENCES courier_shifts, sender text NOT NULL CHECK(sender IN ('courier','customer')),
 body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ride_messages_trip ON ride_messages(trip_id,shift_id,id);
CREATE TABLE ride_inbox (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES accounts,
 title text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(), read_at timestamptz
);
CREATE INDEX ride_inbox_owner ON ride_inbox(user_id,created_at DESC);

CREATE FUNCTION ride_alert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='courier_shifts' THEN
   INSERT INTO ride_inbox(user_id,title,body) VALUES(NEW.user_id,'Shift update', NEW.status || ' · ' || to_char(NEW.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI UTC'));
 ELSIF TG_TABLE_NAME='fleets' THEN
   INSERT INTO ride_inbox(user_id,title,body) SELECT NEW.user_id,'Restaurant membership', (data->>'name') || ' · ' || NEW.status FROM restaurants WHERE id=NEW.restaurant_id;
 ELSIF TG_TABLE_NAME='ride_entries' THEN
   INSERT INTO ride_inbox(user_id,title,body) VALUES(NEW.user_id,'Wallet · ' || NEW.kind,NEW.description);
 ELSIF TG_TABLE_NAME='ride_messages' AND NEW.sender='customer' THEN
   INSERT INTO ride_inbox(user_id,title,body) SELECT user_id,'New delivery message','Open the active stop to reply.' FROM courier_shifts WHERE id=NEW.shift_id;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ride_shift AFTER INSERT OR UPDATE OF status,starts_at,ends_at ON courier_shifts FOR EACH ROW EXECUTE FUNCTION ride_alert();
CREATE TRIGGER ride_fleet AFTER INSERT OR UPDATE OF status ON fleets FOR EACH ROW EXECUTE FUNCTION ride_alert();
CREATE TRIGGER ride_balance AFTER INSERT ON ride_entries FOR EACH ROW EXECUTE FUNCTION ride_alert();
CREATE TRIGGER ride_message AFTER INSERT ON ride_messages FOR EACH ROW EXECUTE FUNCTION ride_alert();

-- Only the delivery transition can earn a fee. Demo and returned trips never pay.
CREATE FUNCTION ride_credit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='DELIVERED' AND OLD.status<>'DELIVERED' AND NEW.rider_fee IS NOT NULL THEN
  INSERT INTO ride_entries(user_id,trip_id,kind,cents,description)
  SELECT s.user_id,NEW.id,'delivery',NEW.rider_fee,coalesce(b.data->>'name','Delivery')
  FROM courier_shifts s JOIN branches b ON b.id=s.branch_id JOIN orders o ON o.reference=NEW.reference
  WHERE s.id=NEW.shift_id AND NOT o.simulated AND o.payment='paid';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ride_credit_once AFTER UPDATE OF status ON trips FOR EACH ROW EXECUTE FUNCTION ride_credit();
