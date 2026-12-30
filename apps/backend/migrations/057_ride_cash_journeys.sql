ALTER TABLE orders DROP CONSTRAINT orders_payment_check;
ALTER TABLE orders ADD CONSTRAINT orders_payment_check CHECK(payment IN ('pending','failed','cash_due','paid','refunded'));
ALTER TABLE order_reviews ADD COLUMN courier_rating smallint CHECK(courier_rating BETWEEN 1 AND 5);

-- Cash in custody is a liability to the kitchen, never a wallet credit.
CREATE TABLE ride_cash (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reference text NOT NULL UNIQUE REFERENCES orders,
 branch_id uuid NOT NULL REFERENCES branches,
 user_id uuid NOT NULL REFERENCES accounts,
 cents integer NOT NULL CHECK(cents>0),
 tip integer NOT NULL DEFAULT 0 CHECK(tip BETWEEN 0 AND 10000),
 collected_at timestamptz NOT NULL DEFAULT now(),
 handed_at timestamptz,
 received_at timestamptz,
 received_by uuid REFERENCES accounts,
 CHECK((received_by IS NULL AND received_at IS NULL) OR
       (received_by IS NOT NULL AND received_at IS NOT NULL AND handed_at IS NOT NULL))
);
CREATE INDEX ride_cash_owner ON ride_cash(user_id,collected_at DESC);
CREATE INDEX ride_cash_open ON ride_cash(branch_id) WHERE received_at IS NULL;
CREATE TABLE ride_journeys (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 session_id uuid NOT NULL,
 seq integer NOT NULL,
 page text NOT NULL,
 action text NOT NULL,
 logged_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(user_id, session_id, seq)
);
CREATE INDEX ride_journey_times ON ride_journeys(logged_at);
