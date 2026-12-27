CREATE TABLE command_results (
  actor_id uuid NOT NULL REFERENCES accounts,
  operation text NOT NULL,
  request_key text NOT NULL,
  payload jsonb NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(actor_id,operation,request_key)
);
CREATE TABLE access_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid NOT NULL REFERENCES accounts,
  subject_id uuid NOT NULL REFERENCES accounts,
  action text NOT NULL,
  role text NOT NULL,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
