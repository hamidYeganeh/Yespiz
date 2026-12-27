CREATE TABLE stripe_customers (
 user_id uuid PRIMARY KEY REFERENCES accounts,
 customer_id text UNIQUE NOT NULL
);
