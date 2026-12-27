CREATE TABLE stripe_intents (
  reference text PRIMARY KEY REFERENCES orders,
  intent_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  result text CHECK(result IN ('confirmed','refund_required','refund_submitted')),
  refund_id text UNIQUE
);
