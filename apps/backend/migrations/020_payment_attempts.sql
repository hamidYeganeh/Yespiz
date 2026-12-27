CREATE TABLE payment_attempts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reference text NOT NULL REFERENCES orders,
 request_key text NOT NULL,
 provider text NOT NULL,
 amount integer NOT NULL CHECK(amount>=0),
 currency text NOT NULL,
 status text NOT NULL CHECK(status IN ('pending','failed','paid')),
 created_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 UNIQUE(reference,request_key)
);
CREATE UNIQUE INDEX one_paid_attempt ON payment_attempts(reference) WHERE status='paid';
CREATE TABLE order_history(
 reference text NOT NULL REFERENCES orders,
 version integer NOT NULL,
 state text NOT NULL,
 payment text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(reference,version)
);
INSERT INTO order_history(reference,version,state,payment) SELECT reference,version,state,payment FROM orders;
CREATE FUNCTION record_order_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO order_history(reference,version,state,payment) VALUES(NEW.reference,NEW.version,NEW.state,NEW.payment);
 RETURN NEW;
END $$;
CREATE TRIGGER order_changed AFTER INSERT OR UPDATE OF version ON orders FOR EACH ROW EXECUTE FUNCTION record_order_change();
