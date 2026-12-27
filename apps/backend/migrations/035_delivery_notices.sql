-- Incident transitions do not increment the order version.
ALTER TABLE account_notices
  ALTER COLUMN event_version DROP NOT NULL,
  ADD COLUMN incident_id uuid REFERENCES delivery_incidents,
  ADD UNIQUE (incident_id, event_key),
  ADD CHECK (
    (incident_id IS NULL AND event_version IS NOT NULL)
    OR (incident_id IS NOT NULL AND event_version IS NULL AND reference IS NOT NULL
        AND event_key IN ('delivery-paused', 'delivery-resumed'))
  );
