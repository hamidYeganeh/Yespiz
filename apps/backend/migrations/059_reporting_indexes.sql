-- Limit per-account ingestion using a time range instead of scanning a user's entire history.
CREATE INDEX journey_account_time ON ride_journeys(user_id,logged_at DESC);
CREATE INDEX case_customer_open ON work_cases(customer) WHERE state <> 'resolved';
CREATE INDEX case_reference_open ON work_cases(reference,kind,title) WHERE state <> 'resolved';
CREATE INDEX incident_trip_history ON delivery_incidents(trip_id);
CREATE INDEX report_order_date ON orders(created_at,branch_id) WHERE NOT simulated AND state <> 'pending';
CREATE INDEX cash_branch_history ON ride_cash(branch_id,collected_at DESC);
