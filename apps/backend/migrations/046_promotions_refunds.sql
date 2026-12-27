ALTER TABLE city_catalog_drafts ADD COLUMN promo boolean NOT NULL DEFAULT false;
CREATE TABLE refund_approvals(
 reference text PRIMARY KEY REFERENCES orders,
 actor_id uuid NOT NULL REFERENCES accounts,
 amount_minor integer NOT NULL CHECK(amount_minor>0),
 reason text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
