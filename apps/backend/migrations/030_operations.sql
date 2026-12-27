CREATE TABLE operation_events (
 reference text NOT NULL REFERENCES orders,
 version integer NOT NULL,
 actor_id uuid NOT NULL REFERENCES accounts,
 action text NOT NULL CHECK(action IN ('claim','note','release','replace','request-return')),
 reason text NOT NULL,
 removed_shift uuid REFERENCES courier_shifts,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(reference,version)
);
CREATE UNIQUE INDEX one_return_request ON operation_events(reference) WHERE action='request-return';
CREATE TABLE operation_reads (
 actor_id uuid NOT NULL REFERENCES accounts,
 viewed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 refs text[] NOT NULL
);
