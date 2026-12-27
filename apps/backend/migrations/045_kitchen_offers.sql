ALTER TABLE orders DROP CONSTRAINT orders_state_check;
ALTER TABLE orders ADD CONSTRAINT orders_state_check CHECK(state IN ('pending','matching','waiting','cancelled','confirmed','preparing','ready','dispatched','delivered'));
ALTER TABLE orders ALTER COLUMN branch_id DROP NOT NULL;
ALTER TABLE orders ADD COLUMN next_dispatch timestamptz;
CREATE INDEX dispatch_due ON orders(next_dispatch) WHERE state IN ('matching','waiting');
CREATE TABLE kitchen_offers(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reference text NOT NULL REFERENCES orders,
 branch_id uuid NOT NULL REFERENCES branches, round int NOT NULL CHECK(round BETWEEN 1 AND 3),
 status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','ACCEPTED','DECLINED','EXPIRED','CLOSED')),
 expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '60 seconds',
 version int NOT NULL DEFAULT 1, reason text,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX one_winner ON kitchen_offers(reference) WHERE status='ACCEPTED';
CREATE UNIQUE INDEX one_open ON kitchen_offers(reference,branch_id) WHERE status='OPEN';
CREATE INDEX offer_history ON kitchen_offers(reference,created_at);
CREATE INDEX inbox ON kitchen_offers(branch_id,expires_at) WHERE status='OPEN';
ALTER TABLE stripe_intents ADD COLUMN refund_status text;
ALTER TABLE stripe_intents ADD COLUMN retry_at timestamptz;
