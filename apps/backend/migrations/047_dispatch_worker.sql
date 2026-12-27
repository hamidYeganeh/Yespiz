CREATE TABLE dispatch_worker (
 singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
 started_at timestamptz NOT NULL,
 heartbeat_at timestamptz,
 last_success_at timestamptz,
 failures bigint NOT NULL DEFAULT 0
);
CREATE INDEX refund_queue_due ON stripe_intents(retry_at NULLS FIRST,created_at)
 WHERE result IN ('refund_required','refund_submitted')
 AND coalesce(refund_status,'pending') NOT IN ('succeeded','failed','canceled');
