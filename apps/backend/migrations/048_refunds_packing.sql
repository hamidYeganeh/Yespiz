ALTER TABLE orders ADD COLUMN refunded_minor integer NOT NULL DEFAULT 0 CHECK (refunded_minor >= 0);
UPDATE orders o SET refunded_minor=(q.snapshot->>'total')::int
 FROM checkout_quotes q WHERE o.quote_id=q.id AND o.payment='refunded';
ALTER TABLE refund_approvals DROP CONSTRAINT refund_approvals_pkey,
 ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ADD COLUMN provider_id text UNIQUE,
 ADD COLUMN completed_at timestamptz;
CREATE INDEX refund_order ON refund_approvals(reference,created_at);
ALTER TABLE stripe_intents ADD COLUMN approval_id uuid REFERENCES refund_approvals(id),
 ADD COLUMN last_failure text;
ALTER TABLE kitchen_events ADD COLUMN packed_quantities integer[];
ALTER TABLE account_baskets ADD COLUMN revision uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE checkout_matches ADD COLUMN route_minutes jsonb NOT NULL DEFAULT '{}';
