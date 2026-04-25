-- Store a full mind_map_document jsonb per AI output version (immutable snapshot of the map file at generation time).

ALTER TABLE workmap.mind_map_ai_versions
  ADD COLUMN IF NOT EXISTS mind_map_document jsonb;

COMMENT ON COLUMN workmap.mind_map_ai_versions.mind_map_document IS
  'Optional MindMapDocumentV1 snapshot when the model returned a valid outline; null for error-only rows.';
