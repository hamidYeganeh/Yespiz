ALTER TABLE orders ADD COLUMN delay_minutes integer NOT NULL DEFAULT 0 CHECK(delay_minutes>=0);
CREATE TABLE kitchen_events(
 reference text NOT NULL REFERENCES orders,
 version integer NOT NULL,
 action text NOT NULL,
 minutes integer,
 actor_id uuid NOT NULL REFERENCES accounts,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(reference,version)
);
