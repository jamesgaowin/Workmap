-- Canvas mind map editor: persist AI user prompts + immutable model output versions (workmap schema).
-- After deploy: ensure `workmap` remains in API Exposed schemas (same as base workmap migration).

CREATE TABLE IF NOT EXISTS workmap.mind_map_ai_turns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
  mind_map_id uuid NOT NULL REFERENCES workmap.mind_maps (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid () REFERENCES auth.users (id) ON DELETE CASCADE,
  user_prompt text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now ()
);

CREATE INDEX IF NOT EXISTS idx_workmap_ai_turns_map ON workmap.mind_map_ai_turns (mind_map_id);
CREATE INDEX IF NOT EXISTS idx_workmap_ai_turns_workspace ON workmap.mind_map_ai_turns (workspace_id);
CREATE INDEX IF NOT EXISTS idx_workmap_ai_turns_created ON workmap.mind_map_ai_turns (mind_map_id, created_at);

CREATE TABLE IF NOT EXISTS workmap.mind_map_ai_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid (),
  turn_id uuid NOT NULL REFERENCES workmap.mind_map_ai_turns (id) ON DELETE CASCADE,
  mind_map_id uuid NOT NULL REFERENCES workmap.mind_maps (id) ON DELETE CASCADE,
  model_name text NOT NULL,
  outline_text text NOT NULL DEFAULT '',
  error_message text,
  created_by uuid NOT NULL DEFAULT auth.uid () REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now ()
);

CREATE INDEX IF NOT EXISTS idx_workmap_ai_versions_turn ON workmap.mind_map_ai_versions (turn_id);
CREATE INDEX IF NOT EXISTS idx_workmap_ai_versions_map ON workmap.mind_map_ai_versions (mind_map_id);
CREATE INDEX IF NOT EXISTS idx_workmap_ai_versions_created ON workmap.mind_map_ai_versions (turn_id, created_at);

GRANT SELECT, INSERT, DELETE ON workmap.mind_map_ai_turns TO authenticated;
GRANT SELECT, INSERT, DELETE ON workmap.mind_map_ai_versions TO authenticated;

ALTER TABLE workmap.mind_map_ai_turns ENABLE ROW LEVEL SECURITY;
ALTER TABLE workmap.mind_map_ai_versions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workmap_mind_map_ai_turns_select ON workmap.mind_map_ai_turns;
DROP POLICY IF EXISTS workmap_mind_map_ai_turns_insert ON workmap.mind_map_ai_turns;
DROP POLICY IF EXISTS workmap_mind_map_ai_turns_delete ON workmap.mind_map_ai_turns;

CREATE POLICY workmap_mind_map_ai_turns_select ON workmap.mind_map_ai_turns
  FOR SELECT TO authenticated
  USING (
    mind_map_id IN (
      SELECT mm.id
      FROM workmap.mind_maps mm
      WHERE public.is_workspace_participant (mm.workspace_id)
    )
  );

CREATE POLICY workmap_mind_map_ai_turns_insert ON workmap.mind_map_ai_turns
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid ()
    AND mind_map_id IN (
      SELECT mm.id
      FROM workmap.mind_maps mm
      WHERE public.is_workspace_participant (mm.workspace_id)
    )
    AND workspace_id IN (
      SELECT mm.workspace_id
      FROM workmap.mind_maps mm
      WHERE mm.id = mind_map_id
    )
  );

CREATE POLICY workmap_mind_map_ai_turns_delete ON workmap.mind_map_ai_turns
  FOR DELETE TO authenticated
  USING (created_by = auth.uid ());

DROP POLICY IF EXISTS workmap_mind_map_ai_versions_select ON workmap.mind_map_ai_versions;
DROP POLICY IF EXISTS workmap_mind_map_ai_versions_insert ON workmap.mind_map_ai_versions;
DROP POLICY IF EXISTS workmap_mind_map_ai_versions_delete ON workmap.mind_map_ai_versions;

CREATE POLICY workmap_mind_map_ai_versions_select ON workmap.mind_map_ai_versions
  FOR SELECT TO authenticated
  USING (
    mind_map_id IN (
      SELECT mm.id
      FROM workmap.mind_maps mm
      WHERE public.is_workspace_participant (mm.workspace_id)
    )
  );

CREATE POLICY workmap_mind_map_ai_versions_insert ON workmap.mind_map_ai_versions
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = auth.uid ()
    AND EXISTS (
      SELECT 1
      FROM workmap.mind_map_ai_turns t
      WHERE t.id = turn_id
        AND t.mind_map_id = mind_map_id
        AND t.created_by = auth.uid ()
    )
    AND mind_map_id IN (
      SELECT mm.id
      FROM workmap.mind_maps mm
      WHERE public.is_workspace_participant (mm.workspace_id)
    )
  );

CREATE POLICY workmap_mind_map_ai_versions_delete ON workmap.mind_map_ai_versions
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM workmap.mind_map_ai_turns t
      WHERE t.id = turn_id
        AND t.created_by = auth.uid ()
    )
  );

COMMENT ON TABLE workmap.mind_map_ai_turns IS 'User AI prompt rounds for a canvas mind map; one row per submit.';
COMMENT ON TABLE workmap.mind_map_ai_versions IS 'Immutable Gemini (or other) outputs per turn; outline_text is 4-space indented outline snapshot.';
