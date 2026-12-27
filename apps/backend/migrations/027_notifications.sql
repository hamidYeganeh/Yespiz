CREATE TABLE account_notices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 reference text REFERENCES orders,
 event_key text NOT NULL,
 event_version integer NOT NULL,
 minutes integer,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 read_at timestamptz,
 UNIQUE(reference,event_version)
);
CREATE INDEX notice_inbox ON account_notices(user_id,created_at DESC);
CREATE UNIQUE INDEX one_setup_notice ON account_notices(user_id) WHERE event_key='account-setup';
CREATE FUNCTION notify_setup() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.email_verified_at IS NOT NULL THEN
 INSERT INTO account_notices(user_id,event_key,event_version) VALUES(NEW.id,'account-setup',1) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER account_ready AFTER INSERT OR UPDATE OF email_verified_at ON accounts FOR EACH ROW EXECUTE FUNCTION notify_setup();
INSERT INTO account_notices(user_id,event_key,event_version,created_at)
 SELECT id,'account-setup',1,email_verified_at FROM accounts WHERE email_verified_at IS NOT NULL;
CREATE FUNCTION notify_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE kind text;
BEGIN
 IF NEW.delay_minutes>OLD.delay_minutes THEN kind:='order-delayed';
 ELSIF NEW.state IS DISTINCT FROM OLD.state THEN
 kind:=CASE NEW.state WHEN 'confirmed' THEN 'order-successful' WHEN 'cancelled' THEN 'order-cancelled'
 WHEN 'preparing' THEN 'order-preparing' WHEN 'ready' THEN 'order-ready'
 WHEN 'dispatched' THEN 'order-dispatched' WHEN 'delivered' THEN 'order-delivered' END;
 END IF;
 IF kind IS NOT NULL THEN
 INSERT INTO account_notices(user_id,reference,event_key,event_version,minutes)
 VALUES(NEW.user_id,NEW.reference,kind,NEW.version,NULLIF(NEW.delay_minutes-OLD.delay_minutes,0));
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notice_order_update AFTER UPDATE OF state,delay_minutes ON orders FOR EACH ROW EXECUTE FUNCTION notify_order();
