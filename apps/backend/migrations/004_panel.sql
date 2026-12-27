ALTER TABLE auth_challenges ADD COLUMN account_id uuid REFERENCES accounts;
ALTER TABLE verification_grants ADD COLUMN audience text NOT NULL DEFAULT 'account';
