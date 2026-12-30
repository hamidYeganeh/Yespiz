ALTER TABLE ride_journeys ADD COLUMN app text NOT NULL DEFAULT 'courier' CHECK(app IN ('courier','customer'));
ALTER TABLE ride_journeys ADD COLUMN elapsed_ms integer CHECK(elapsed_ms BETWEEN 0 AND 3600000);
CREATE INDEX journey_scope ON ride_journeys(app,logged_at DESC,id);
CREATE TABLE app_satisfaction (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 customer uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
 stars smallint NOT NULL CHECK(stars BETWEEN 1 AND 5),
 category text NOT NULL CHECK(category IN ('ordering','payment','delivery','speed','other')),
 note text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX satisfaction_time ON app_satisfaction(created_at DESC);
CREATE TABLE work_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('quality','service','delivery','operations','feedback')),
 branch_id uuid REFERENCES branches,
 customer uuid REFERENCES accounts,
 reference text REFERENCES orders,
 title text NOT NULL,
 priority text NOT NULL CHECK(priority IN ('normal','urgent')),
 due_at timestamptz NOT NULL,
 state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','working','resolved')),
 assignee uuid REFERENCES accounts,
 created_by uuid NOT NULL REFERENCES accounts,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 version integer NOT NULL DEFAULT 1
);
CREATE INDEX active_cases ON work_cases(branch_id,state,due_at);
CREATE TABLE case_history (
 case_id uuid NOT NULL REFERENCES work_cases,
 version integer NOT NULL,
 actor_id uuid NOT NULL REFERENCES accounts,
 action text NOT NULL,
 note text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(case_id,version)
);
CREATE TABLE food_checks (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 reference text NOT NULL REFERENCES orders,
 operator_id uuid NOT NULL REFERENCES accounts,
 seal boolean NOT NULL,
 recipe boolean NOT NULL,
 condition boolean NOT NULL,
 note text NOT NULL,
 passed boolean GENERATED ALWAYS AS (seal AND recipe AND condition) STORED,
 checked_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX food_reference ON food_checks(reference,id DESC);
CREATE TABLE content_versions (
 slot text NOT NULL CHECK(slot IN ('home','courier')),
 locale text NOT NULL CHECK(locale IN ('en','de')),
 version integer NOT NULL,
 headline text NOT NULL,
 message text NOT NULL,
 action text NOT NULL CHECK(action IN ('draft','publish','withdraw')),
 expires_at timestamptz,
 author uuid NOT NULL REFERENCES accounts,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(slot,locale,version)
);
CREATE INDEX report_order_branch ON orders(branch_id,created_at);
CREATE INDEX report_offer_branch ON kitchen_offers(branch_id,created_at);
CREATE INDEX report_branch_owner ON restaurants(owner_id);
