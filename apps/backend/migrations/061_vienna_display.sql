-- Freeze the initial Vienna menu for browsing only. Never read later edits.
CREATE TABLE catalog_display (
  city_id uuid PRIMARY KEY REFERENCES markets,
  products jsonb NOT NULL
);
INSERT INTO catalog_display(city_id,products)
SELECT city_id,jsonb_agg(jsonb_build_object('id',id,'source',source,'rules',rules) ORDER BY ordinal)
FROM city_catalog_drafts
WHERE city_id='cb30d861-0137-479d-9219-78c31f2d3db5'
GROUP BY city_id HAVING count(*)=42;
