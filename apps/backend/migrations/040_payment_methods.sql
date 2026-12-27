CREATE TABLE payment_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  version integer NOT NULL DEFAULT 0,
  methods jsonb NOT NULL,
  changed_by uuid REFERENCES accounts,
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO payment_settings(methods) VALUES('{"card":true,"klarna":false,"googlePay":false,"applePay":false}');
CREATE TABLE payment_method_history (
  version integer PRIMARY KEY,
  methods jsonb NOT NULL,
  actor_id uuid NOT NULL REFERENCES accounts,
  changed_at timestamptz NOT NULL DEFAULT now()
);
