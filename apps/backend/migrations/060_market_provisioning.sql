CREATE TABLE market_provisioning (
  operation text PRIMARY KEY,
  boundary_sha256 text NOT NULL,
  completed_at timestamptz NOT NULL DEFAULT now()
);
