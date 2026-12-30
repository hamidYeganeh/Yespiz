-- Credentials are isolated from Yespiz customer login and can only be set with an SMS proof.
CREATE TABLE ride_credentials (
 user_id uuid PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
 secret text NOT NULL
);
CREATE TABLE ride_login_limits (
 bucket text PRIMARY KEY, attempts integer NOT NULL, started_at timestamptz NOT NULL DEFAULT now()
);

-- Manual reconciliation only. Pending deposits do not form part of available funds.
CREATE TABLE ride_deposits (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES accounts,
 cents integer NOT NULL CHECK(cents>0), method text NOT NULL CHECK(method IN ('bank','branch')),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','rejected')),
 receipt text, created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolved_by uuid REFERENCES accounts
);
CREATE UNIQUE INDEX ride_pending_deposit ON ride_deposits(user_id) WHERE status='pending';
CREATE UNIQUE INDEX ride_deposit_receipt ON ride_deposits(receipt) WHERE status='paid';
CREATE INDEX ride_deposit_owner ON ride_deposits(user_id,created_at DESC);
ALTER TABLE ride_payouts ADD COLUMN method text NOT NULL DEFAULT 'bank' CHECK(method IN ('bank','branch'));
ALTER TABLE ride_entries ADD COLUMN deposit_id uuid UNIQUE REFERENCES ride_deposits,
 ADD COLUMN category text CHECK(category IN ('damage','service','correction','cash','late','cancellation'));
ALTER TABLE courier_shifts ADD COLUMN decline_limit integer CHECK(decline_limit > 0);

ALTER TABLE trip_declines ADD COLUMN release_reason text CHECK (release_reason IN ('delay','vehicle','emergency'));

-- Optional reminders are supplied by finance. They never debit a wallet or suspend a courier.
CREATE TABLE ride_reminders (
 user_id uuid PRIMARY KEY REFERENCES accounts, due_at timestamptz NOT NULL,
 description text NOT NULL, updated_by uuid NOT NULL REFERENCES accounts
);
ALTER TABLE ride_payouts ADD COLUMN forwarded_at timestamptz, ADD COLUMN forwarded_by uuid REFERENCES accounts;
