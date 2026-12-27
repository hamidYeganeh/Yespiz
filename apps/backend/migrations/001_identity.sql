CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  phone text,
  email_verified_at timestamptz,
  phone_verified_at timestamptz,
  password_hash text,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  birth date,
  gender text NOT NULL DEFAULT 'unspecified' CHECK (gender IN ('male','female','unspecified')),
  photo text,
  disabled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (email IS NOT NULL OR phone IS NOT NULL),
  CHECK (email IS NULL OR (email = lower(trim(email)) AND email <> '')),
  CHECK (phone IS NULL OR phone ~ '^\+[1-9][0-9]{6,14}$'),
  CHECK (email_verified_at IS NULL OR email IS NOT NULL),
  CHECK (phone_verified_at IS NULL OR phone IS NOT NULL)
);
CREATE UNIQUE INDEX account_email ON accounts(email) WHERE email_verified_at IS NOT NULL;
CREATE UNIQUE INDEX account_phone ON accounts(phone) WHERE phone_verified_at IS NOT NULL;

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES accounts,
  role text NOT NULL CHECK (role IN ('CUSTOMER','BUSINESS','RIDER','ADMIN')),
  scope_type text NOT NULL CHECK (scope_type IN ('account','platform','country','city','restaurant','branch','assignment')),
  scope_id uuid,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','REVOKED')),
  version integer NOT NULL DEFAULT 1,
  CHECK ((scope_type IN ('account','platform')) = (scope_id IS NULL))
);
CREATE UNIQUE INDEX current_membership ON memberships(user_id,role,scope_type,scope_id)
  NULLS NOT DISTINCT WHERE status <> 'REVOKED';

CREATE TABLE role_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES accounts,
  role text NOT NULL CHECK (role IN ('BUSINESS','RIDER')),
  details jsonb NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES accounts,
  reason text,
  CHECK ((status = 'PENDING') = (reviewed_by IS NULL)),
  CHECK ((status = 'PENDING') = (reviewed_at IS NULL)),
  CHECK (status <> 'REJECTED' OR length(trim(coalesce(reason,''))) > 0)
);
CREATE UNIQUE INDEX pending_request ON role_requests(user_id,role) WHERE status = 'PENDING';

CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES accounts,
  audience text NOT NULL CHECK (audience IN ('account','admin','business','courier')),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX session_owner ON sessions(user_id);

CREATE TABLE auth_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  audience text NOT NULL,
  purpose text NOT NULL,
  target text NOT NULL,
  code_digest bytea NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at timestamptz
);
CREATE UNIQUE INDEX outstanding_challenge ON auth_challenges(audience,purpose,target)
  WHERE consumed_at IS NULL;
