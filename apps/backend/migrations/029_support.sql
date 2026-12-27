CREATE TABLE support_threads(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer uuid UNIQUE NOT NULL REFERENCES accounts,
 assigned_to uuid REFERENCES accounts,
 state text NOT NULL DEFAULT 'OPEN' CHECK(state IN ('OPEN','ANSWERED','CLOSED')),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 version integer NOT NULL DEFAULT 0
);
CREATE TABLE support_messages(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 thread_id uuid NOT NULL REFERENCES support_threads,
 author uuid NOT NULL REFERENCES accounts,
 kind text NOT NULL CHECK(kind IN ('text','audio','image','video','file')),
 content text NOT NULL,
 media_type text,
 attachment bytea,
 sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK((kind='text' AND attachment IS NULL) OR (kind<>'text' AND attachment IS NOT NULL AND octet_length(attachment) BETWEEN 1 AND 8388608))
);
CREATE INDEX thread_history ON support_messages(thread_id,sent_at);
CREATE TABLE support_access(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 thread_id uuid NOT NULL REFERENCES support_threads,
 actor_id uuid NOT NULL REFERENCES accounts,
 action text NOT NULL,
 happened_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
