-- Distinguish mind maps from flowchart maps. Flowchart payload stays in process_map_document.

ALTER TABLE workmap.mind_maps
  ADD COLUMN IF NOT EXISTS map_kind text;

UPDATE workmap.mind_maps
SET map_kind = 'mind'
WHERE map_kind IS NULL;

ALTER TABLE workmap.mind_maps
  ALTER COLUMN map_kind SET DEFAULT 'mind';

ALTER TABLE workmap.mind_maps
  ALTER COLUMN map_kind SET NOT NULL;

ALTER TABLE workmap.mind_maps
  DROP CONSTRAINT IF EXISTS workmap_mind_maps_map_kind_check;

ALTER TABLE workmap.mind_maps
  ADD CONSTRAINT workmap_mind_maps_map_kind_check
  CHECK (map_kind IN ('mind', 'flowchart'));

COMMENT ON COLUMN workmap.mind_maps.map_kind IS
  'mind uses mind_map_document; flowchart uses process_map_document (schedule / order views).';
