CREATE TABLE order_contacts (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 reference text NOT NULL REFERENCES orders,
 channel text NOT NULL CHECK(channel IN ('kitchen','courier')),
 participant uuid NOT NULL REFERENCES accounts,
 actor_id uuid NOT NULL REFERENCES accounts,
 sender text NOT NULL CHECK(sender IN ('support','kitchen','courier')),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 1000),
 sent_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX order_contact_history ON order_contacts(reference,channel,participant,id);
CREATE TABLE contact_access (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 reference text NOT NULL REFERENCES orders,
 channel text NOT NULL,
 actor_id uuid NOT NULL REFERENCES accounts,
 viewed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
