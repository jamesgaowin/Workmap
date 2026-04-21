-- workmap schema (ported from standalone Project-map), bound to public.workspaces.
-- After deploy: Supabase Dashboard → Settings → API → Exposed schemas → add `workmap`.

CREATE SCHEMA IF NOT EXISTS workmap;

DO $$ BEGIN
  CREATE TYPE workmap.perm_role AS ENUM ('view', 'edit', 'manage');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS workmap.folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  parent_id uuid REFERENCES workmap.folders (id) ON DELETE CASCADE,
  name text NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workmap_folders_workspace ON workmap.folders (workspace_id);
CREATE INDEX IF NOT EXISTS idx_workmap_folders_parent ON workmap.folders (parent_id);

CREATE TABLE IF NOT EXISTS workmap.mind_maps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  folder_id uuid REFERENCES workmap.folders (id) ON DELETE SET NULL,
  name text NOT NULL,
  created_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  doc_id text NOT NULL,
  mind_map_document jsonb NOT NULL DEFAULT '{}'::jsonb,
  process_map_document jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workmap_mind_maps_doc_id_unique UNIQUE (doc_id)
);

CREATE INDEX IF NOT EXISTS idx_workmap_mind_maps_workspace ON workmap.mind_maps (workspace_id);
CREATE INDEX IF NOT EXISTS idx_workmap_mind_maps_folder ON workmap.mind_maps (folder_id);

CREATE TABLE IF NOT EXISTS workmap.folder_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  folder_id uuid NOT NULL REFERENCES workmap.folders (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role workmap.perm_role NOT NULL DEFAULT 'view',
  granted_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (folder_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_workmap_folder_perms_folder ON workmap.folder_permissions (folder_id);
CREATE INDEX IF NOT EXISTS idx_workmap_folder_perms_user ON workmap.folder_permissions (user_id);

CREATE TABLE IF NOT EXISTS workmap.mind_map_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mind_map_id uuid NOT NULL REFERENCES workmap.mind_maps (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role workmap.perm_role NOT NULL DEFAULT 'view',
  granted_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mind_map_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_workmap_mind_map_perms_map ON workmap.mind_map_permissions (mind_map_id);
CREATE INDEX IF NOT EXISTS idx_workmap_mind_map_perms_user ON workmap.mind_map_permissions (user_id);

DROP TRIGGER IF EXISTS trg_workmap_folders_touch ON workmap.folders;
CREATE TRIGGER trg_workmap_folders_touch
  BEFORE UPDATE ON workmap.folders
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_workmap_mind_maps_touch ON workmap.mind_maps;
CREATE TRIGGER trg_workmap_mind_maps_touch
  BEFORE UPDATE ON workmap.mind_maps
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

GRANT USAGE ON SCHEMA workmap TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA workmap TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA workmap TO authenticated;

ALTER TABLE workmap.folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE workmap.mind_maps ENABLE ROW LEVEL SECURITY;
ALTER TABLE workmap.folder_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workmap.mind_map_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workmap_folders_select ON workmap.folders;
DROP POLICY IF EXISTS workmap_folders_insert ON workmap.folders;
DROP POLICY IF EXISTS workmap_folders_update ON workmap.folders;
DROP POLICY IF EXISTS workmap_folders_delete ON workmap.folders;

CREATE POLICY workmap_folders_select ON workmap.folders
  FOR SELECT TO authenticated
  USING (public.is_workspace_participant (workspace_id));

CREATE POLICY workmap_folders_insert ON workmap.folders
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_participant (workspace_id)
    AND created_by = auth.uid ()
  );

CREATE POLICY workmap_folders_update ON workmap.folders
  FOR UPDATE TO authenticated
  USING (public.is_workspace_participant (workspace_id))
  WITH CHECK (public.is_workspace_participant (workspace_id));

CREATE POLICY workmap_folders_delete ON workmap.folders
  FOR DELETE TO authenticated
  USING (public.is_workspace_participant (workspace_id));

DROP POLICY IF EXISTS workmap_mind_maps_select ON workmap.mind_maps;
DROP POLICY IF EXISTS workmap_mind_maps_insert ON workmap.mind_maps;
DROP POLICY IF EXISTS workmap_mind_maps_update ON workmap.mind_maps;
DROP POLICY IF EXISTS workmap_mind_maps_delete ON workmap.mind_maps;

CREATE POLICY workmap_mind_maps_select ON workmap.mind_maps
  FOR SELECT TO authenticated
  USING (public.is_workspace_participant (workspace_id));

CREATE POLICY workmap_mind_maps_insert ON workmap.mind_maps
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_participant (workspace_id)
    AND created_by = auth.uid ()
  );

CREATE POLICY workmap_mind_maps_update ON workmap.mind_maps
  FOR UPDATE TO authenticated
  USING (public.is_workspace_participant (workspace_id))
  WITH CHECK (public.is_workspace_participant (workspace_id));

CREATE POLICY workmap_mind_maps_delete ON workmap.mind_maps
  FOR DELETE TO authenticated
  USING (public.is_workspace_participant (workspace_id));

DROP POLICY IF EXISTS workmap_folder_perms_all ON workmap.folder_permissions;
CREATE POLICY workmap_folder_perms_all ON workmap.folder_permissions
  FOR ALL TO authenticated
  USING (
    folder_id IN (
      SELECT id FROM workmap.folders
      WHERE public.is_workspace_participant (workspace_id)
    )
  )
  WITH CHECK (
    folder_id IN (
      SELECT id FROM workmap.folders
      WHERE public.is_workspace_participant (workspace_id)
    )
  );

DROP POLICY IF EXISTS workmap_mind_map_perms_all ON workmap.mind_map_permissions;
CREATE POLICY workmap_mind_map_perms_all ON workmap.mind_map_permissions
  FOR ALL TO authenticated
  USING (
    mind_map_id IN (
      SELECT id FROM workmap.mind_maps
      WHERE public.is_workspace_participant (workspace_id)
    )
  )
  WITH CHECK (
    mind_map_id IN (
      SELECT id FROM workmap.mind_maps
      WHERE public.is_workspace_participant (workspace_id)
    )
  );

COMMENT ON SCHEMA workmap IS 'Project-map module: folders + mind_maps (ported from Project-map workmap schema; workspace_id replaces legacy space_id).';
COMMENT ON COLUMN workmap.mind_maps.doc_id IS 'Reserved for future Yjs / realtime doc id; unique per row.';
COMMENT ON COLUMN workmap.mind_maps.mind_map_document IS 'Mind map tree JSON; v2 uses schemaVersion 1 + tree (see apps/web mind-map-document.ts).';
