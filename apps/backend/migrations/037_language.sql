ALTER TABLE accounts ADD COLUMN preferred_locale text
  CHECK (preferred_locale IN ('en','de-AT'));
