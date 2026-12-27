CREATE TABLE markets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('countries','cities','zones')),
 parent_id uuid REFERENCES markets,
 data jsonb NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','READY','ACTIVE','PAUSED','ARCHIVED')),
 version int NOT NULL DEFAULT 1,
 published boolean NOT NULL DEFAULT false,
 CHECK((kind='countries')=(parent_id IS NULL))
);
CREATE UNIQUE INDEX one_country ON markets((data->>'iso2')) WHERE kind='countries';
CREATE UNIQUE INDEX unique_sibling ON markets(parent_id,lower(data->>'name')) WHERE parent_id IS NOT NULL AND status<>'ARCHIVED';
CREATE TABLE market_history(
 market_id uuid REFERENCES markets,version int NOT NULL,actor_id uuid NOT NULL REFERENCES accounts,
 action text NOT NULL, reason text, snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(market_id,version)
);
CREATE TABLE restaurants(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid REFERENCES accounts, city_id uuid NOT NULL REFERENCES markets,
 data jsonb NOT NULL, version int NOT NULL DEFAULT 1, reason text,
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','PENDING','APPROVED','REJECTED','PAUSED','ARCHIVED'))
);
CREATE TABLE restaurant_history(
 restaurant_id uuid REFERENCES restaurants,version int NOT NULL,actor_id uuid NOT NULL REFERENCES accounts,
 action text NOT NULL, reason text, snapshot jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(restaurant_id,version)
);
CREATE TABLE branches(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), restaurant_id uuid NOT NULL REFERENCES restaurants, data jsonb NOT NULL,
 version int NOT NULL DEFAULT 1, zone_ids uuid[] NOT NULL DEFAULT '{}'
);
CREATE TABLE fleets(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),restaurant_id uuid NOT NULL REFERENCES restaurants,user_id uuid NOT NULL REFERENCES accounts,
 branch_ids uuid[] NOT NULL, version int NOT NULL DEFAULT 1,note text,
 status text NOT NULL DEFAULT 'INVITED' CHECK(status IN ('INVITED','INCOMPLETE','ACTIVE','DECLINED','SUSPENDED','ENDED'))
);
CREATE UNIQUE INDEX unique_fleet ON fleets(restaurant_id,user_id) WHERE status NOT IN ('DECLINED','ENDED');
