-- aim.link v2 — schema extensions aligned with retained product scope:
-- project lists (清单), confirmer role, org tree, tags, soft-delete + recycle, activity timeline,
-- project-level files, per-member feature caps.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_workspace_admin(p_workspace uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_memberships m
    WHERE m.workspace_id = p_workspace
      AND m.member_user_id = auth.uid()
      AND m.access_role IN ('owner', 'admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_workspace_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_workspace_admin(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Membership feature caps (JSON map: feature_key -> bool; absent key => allowed)
-- ---------------------------------------------------------------------------
ALTER TABLE public.workspace_memberships
  ADD COLUMN IF NOT EXISTS feature_caps jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.workspace_memberships.feature_caps IS
  'Per-member feature toggles for v2 settings; e.g. {"project_map":false}. Empty object = all allowed.';

-- ---------------------------------------------------------------------------
-- Project lists (清单) — container between project and tasks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Untitled list',
  sort_order int NOT NULL DEFAULT 0,
  is_default boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  deleted_at timestamptz,
  deleted_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_lists_project ON public.project_lists (project_id);
CREATE INDEX IF NOT EXISTS idx_project_lists_workspace ON public.project_lists (workspace_id);

DROP TRIGGER IF EXISTS trg_project_lists_touch ON public.project_lists;
CREATE TRIGGER trg_project_lists_touch
  BEFORE UPDATE ON public.project_lists
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

COMMENT ON TABLE public.project_lists IS 'Checklist / work breakdown lists inside a project; tasks belong to one list.';

-- Default list per project
CREATE OR REPLACE FUNCTION public.after_project_insert_default_list()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.project_lists (workspace_id, project_id, title, sort_order, is_default)
  VALUES (NEW.workspace_id, NEW.id, 'General', 0, true);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_project_insert_default_list ON public.projects;
CREATE TRIGGER trg_project_insert_default_list
  AFTER INSERT ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.after_project_insert_default_list();

-- Backfill lists for projects that have none
INSERT INTO public.project_lists (workspace_id, project_id, title, sort_order, is_default)
SELECT p.workspace_id, p.id, 'General', 0, true
FROM public.projects p
WHERE NOT EXISTS (
  SELECT 1 FROM public.project_lists pl WHERE pl.project_id = p.id
);

-- ---------------------------------------------------------------------------
-- Tasks: list + confirmer (确认人)
-- ---------------------------------------------------------------------------
ALTER TABLE public.work_tasks
  ADD COLUMN IF NOT EXISTS list_id uuid REFERENCES public.project_lists (id) ON DELETE SET NULL;
ALTER TABLE public.work_tasks
  ADD COLUMN IF NOT EXISTS confirmer_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_work_tasks_list ON public.work_tasks (list_id);

UPDATE public.work_tasks t
SET list_id = pl.id
FROM public.project_lists pl
WHERE t.list_id IS NULL
  AND pl.project_id = t.project_id
  AND pl.is_default = true;

ALTER TABLE public.work_tasks
  ALTER COLUMN list_id SET NOT NULL;

-- Soft delete on tasks
ALTER TABLE public.work_tasks
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.work_tasks
  ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;

-- Soft delete on projects + lists
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- Org tree (multi-level customer team)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.org_units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  parent_org_unit_id uuid REFERENCES public.org_units (id) ON DELETE CASCADE,
  name text NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (parent_org_unit_id IS DISTINCT FROM id)
);

CREATE INDEX IF NOT EXISTS idx_org_units_ws ON public.org_units (workspace_id);
CREATE INDEX IF NOT EXISTS idx_org_units_parent ON public.org_units (parent_org_unit_id);

DROP TRIGGER IF EXISTS trg_org_units_touch ON public.org_units;
CREATE TRIGGER trg_org_units_touch
  BEFORE UPDATE ON public.org_units
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.org_unit_members (
  org_unit_id uuid NOT NULL REFERENCES public.org_units (id) ON DELETE CASCADE,
  member_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  title text,
  PRIMARY KEY (org_unit_id, member_user_id)
);

CREATE INDEX IF NOT EXISTS idx_org_unit_members_user ON public.org_unit_members (member_user_id);

-- ---------------------------------------------------------------------------
-- Tags (project + task)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.workspace_tag_kind AS ENUM ('project', 'task');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.workspace_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  tag_kind public.workspace_tag_kind NOT NULL,
  name text NOT NULL,
  color text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Case-insensitive uniqueness per workspace + tag kind (plain UNIQUE cannot use lower(name))
CREATE UNIQUE INDEX IF NOT EXISTS workspace_tags_workspace_kind_name_lower
  ON public.workspace_tags (workspace_id, tag_kind, (lower(name)));

CREATE INDEX IF NOT EXISTS idx_workspace_tags_ws ON public.workspace_tags (workspace_id);

CREATE TABLE IF NOT EXISTS public.project_tag_assignments (
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES public.workspace_tags (id) ON DELETE CASCADE,
  PRIMARY KEY (project_id, tag_id)
);

CREATE TABLE IF NOT EXISTS public.task_tag_assignments (
  task_id uuid NOT NULL REFERENCES public.work_tasks (id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES public.workspace_tags (id) ON DELETE CASCADE,
  PRIMARY KEY (task_id, tag_id)
);

-- ---------------------------------------------------------------------------
-- Project-level file links (project Files tab, not only task attachments)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_asset_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.uploaded_assets (id) ON DELETE CASCADE,
  caption text,
  linked_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  deleted_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  UNIQUE (project_id, asset_id)
);

CREATE INDEX IF NOT EXISTS idx_project_asset_project ON public.project_asset_links (project_id);

-- Soft-delete metadata on uploaded assets (recycle bin for files)
ALTER TABLE public.uploaded_assets
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
ALTER TABLE public.uploaded_assets
  ADD COLUMN IF NOT EXISTS deleted_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------------
-- Activity timeline (dynamic feed)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_timeline_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects (id) ON DELETE SET NULL,
  task_id uuid REFERENCES public.work_tasks (id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  action_code text NOT NULL,
  summary text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_timeline_ws_time
  ON public.activity_timeline_events (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_timeline_project
  ON public.activity_timeline_events (project_id, created_at DESC);

COMMENT ON TABLE public.activity_timeline_events IS
  'Workspace-visible timeline aggregating task/project/discussion actions for the Activity page.';

CREATE OR REPLACE FUNCTION public.internal_append_timeline(
  p_workspace uuid,
  p_project uuid,
  p_task uuid,
  p_actor uuid,
  p_action text,
  p_summary text,
  p_detail jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_workspace IS NULL THEN
    RETURN;
  END IF;
  SET LOCAL row_security = off;
  INSERT INTO public.activity_timeline_events (
    workspace_id, project_id, task_id, actor_user_id, action_code, summary, detail
  )
  VALUES (
    p_workspace, p_project, p_task, p_actor, p_action, p_summary, COALESCE(p_detail, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.internal_append_timeline(uuid, uuid, uuid, uuid, text, text, jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.trg_timeline_after_task_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.internal_append_timeline(
    NEW.workspace_id,
    NEW.project_id,
    NEW.id,
    NEW.created_by_user_id,
    'task.created',
    'Task created: ' || left(NEW.headline, 200),
    jsonb_build_object('headline', NEW.headline)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_timeline_task_insert ON public.work_tasks;
CREATE TRIGGER trg_timeline_task_insert
  AFTER INSERT ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION public.trg_timeline_after_task_insert();

CREATE OR REPLACE FUNCTION public.trg_timeline_after_task_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF OLD.headline IS DISTINCT FROM NEW.headline OR OLD.assignee_user_id IS DISTINCT FROM NEW.assignee_user_id
     OR OLD.confirmer_user_id IS DISTINCT FROM NEW.confirmer_user_id
     OR OLD.workflow_state_id IS DISTINCT FROM NEW.workflow_state_id
     OR OLD.list_id IS DISTINCT FROM NEW.list_id
  THEN
    PERFORM public.internal_append_timeline(
      NEW.workspace_id,
      NEW.project_id,
      NEW.id,
      actor,
      'task.updated',
      'Task updated: ' || left(NEW.headline, 200),
      jsonb_build_object(
        'prior_state', OLD.workflow_state_id,
        'next_state', NEW.workflow_state_id
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_timeline_task_update ON public.work_tasks;
CREATE TRIGGER trg_timeline_task_update
  AFTER UPDATE ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION public.trg_timeline_after_task_update();

CREATE OR REPLACE FUNCTION public.trg_timeline_after_task_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pid uuid;
BEGIN
  SELECT t.project_id INTO pid FROM public.work_tasks t WHERE t.id = NEW.task_id;
  PERFORM public.internal_append_timeline(
    NEW.workspace_id,
    pid,
    NEW.task_id,
    NEW.author_user_id,
    'task.discussion',
    'New discussion message on task',
    jsonb_build_object('message_id', NEW.id)
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_timeline_thread_insert ON public.task_thread_messages;
CREATE TRIGGER trg_timeline_thread_insert
  AFTER INSERT ON public.task_thread_messages
  FOR EACH ROW EXECUTE FUNCTION public.trg_timeline_after_task_message();

CREATE OR REPLACE FUNCTION public.trg_timeline_after_project_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF OLD.title IS DISTINCT FROM NEW.title OR OLD.summary IS DISTINCT FROM NEW.summary THEN
    PERFORM public.internal_append_timeline(
      NEW.workspace_id,
      NEW.id,
      NULL,
      actor,
      'project.updated',
      'Project updated: ' || left(NEW.title, 200),
      '{}'::jsonb
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_timeline_project_update ON public.projects;
CREATE TRIGGER trg_timeline_project_update
  AFTER UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.trg_timeline_after_project_update();

-- ---------------------------------------------------------------------------
-- RLS: new + updated policies (soft delete / recycle)
-- ---------------------------------------------------------------------------
ALTER TABLE public.project_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.org_unit_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_tag_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_tag_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_asset_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_timeline_events ENABLE ROW LEVEL SECURITY;

-- project_lists (participants + workspace admins for recycle)
DROP POLICY IF EXISTS project_lists_select ON public.project_lists;
CREATE POLICY project_lists_select ON public.project_lists
  FOR SELECT TO authenticated
  USING (
    (
      public.may_open_project(project_id)
      AND deleted_at IS NULL
      AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.deleted_at IS NULL)
    )
    OR (
      deleted_at IS NOT NULL
      AND public.is_workspace_admin(workspace_id)
    )
    OR public.is_workspace_admin(workspace_id)
  );

DROP POLICY IF EXISTS project_lists_mutate_participant ON public.project_lists;
CREATE POLICY project_lists_mutate_participant ON public.project_lists
  FOR INSERT TO authenticated
  WITH CHECK (
    public.may_open_project(project_id)
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.deleted_at IS NULL)
  );

DROP POLICY IF EXISTS project_lists_update_participant ON public.project_lists;
CREATE POLICY project_lists_update_participant ON public.project_lists
  FOR UPDATE TO authenticated
  USING (
    public.may_open_project(project_id)
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.deleted_at IS NULL)
    AND deleted_at IS NULL
  )
  WITH CHECK (
    public.may_open_project(project_id)
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.deleted_at IS NULL)
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS project_lists_delete_participant ON public.project_lists;
CREATE POLICY project_lists_delete_participant ON public.project_lists
  FOR DELETE TO authenticated
  USING (
    public.may_open_project(project_id)
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS project_lists_admin ON public.project_lists;
CREATE POLICY project_lists_admin ON public.project_lists
  FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- org
DROP POLICY IF EXISTS org_units_policy ON public.org_units;
CREATE POLICY org_units_policy ON public.org_units
  FOR ALL TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));

DROP POLICY IF EXISTS org_unit_members_policy ON public.org_unit_members;
CREATE POLICY org_unit_members_policy ON public.org_unit_members
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.org_units o
      WHERE o.id = org_unit_members.org_unit_id
        AND public.is_workspace_participant(o.workspace_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.org_units o
      WHERE o.id = org_unit_members.org_unit_id
        AND public.is_workspace_participant(o.workspace_id)
    )
  );

-- tags
DROP POLICY IF EXISTS workspace_tags_policy ON public.workspace_tags;
CREATE POLICY workspace_tags_policy ON public.workspace_tags
  FOR ALL TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));

DROP POLICY IF EXISTS project_tag_assign_policy ON public.project_tag_assignments;
CREATE POLICY project_tag_assign_policy ON public.project_tag_assignments
  FOR ALL TO authenticated
  USING (public.may_open_project(project_id))
  WITH CHECK (public.may_open_project(project_id));

DROP POLICY IF EXISTS task_tag_assign_policy ON public.task_tag_assignments;
CREATE POLICY task_tag_assign_policy ON public.task_tag_assignments
  FOR ALL TO authenticated
  USING (
    public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  );

-- project assets
DROP POLICY IF EXISTS project_asset_links_policy ON public.project_asset_links;
CREATE POLICY project_asset_links_policy ON public.project_asset_links
  FOR ALL TO authenticated
  USING (
    public.may_open_project(project_id)
    AND deleted_at IS NULL
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.deleted_at IS NULL)
  )
  WITH CHECK (
    public.may_open_project(project_id)
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS project_asset_links_admin ON public.project_asset_links;
CREATE POLICY project_asset_links_admin ON public.project_asset_links
  FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- timeline read-only for members
DROP POLICY IF EXISTS activity_timeline_select ON public.activity_timeline_events;
CREATE POLICY activity_timeline_select ON public.activity_timeline_events
  FOR SELECT TO authenticated
  USING (public.is_workspace_participant(workspace_id));

DROP POLICY IF EXISTS activity_timeline_no_mutate ON public.activity_timeline_events;
CREATE POLICY activity_timeline_no_mutate ON public.activity_timeline_events
  FOR INSERT TO authenticated WITH CHECK (false);

DROP POLICY IF EXISTS activity_timeline_no_update ON public.activity_timeline_events;
CREATE POLICY activity_timeline_no_update ON public.activity_timeline_events
  FOR UPDATE TO authenticated USING (false);

DROP POLICY IF EXISTS activity_timeline_no_delete ON public.activity_timeline_events;
CREATE POLICY activity_timeline_no_delete ON public.activity_timeline_events
  FOR DELETE TO authenticated USING (false);

-- Replace projects_select / update / delete for soft delete
DROP POLICY IF EXISTS projects_select ON public.projects;
CREATE POLICY projects_select ON public.projects
  FOR SELECT TO authenticated
  USING (
    (public.may_open_project(id) AND deleted_at IS NULL)
    OR (deleted_at IS NOT NULL AND public.is_workspace_admin(workspace_id))
  );

DROP POLICY IF EXISTS projects_update ON public.projects;
CREATE POLICY projects_update ON public.projects
  FOR UPDATE TO authenticated
  USING (
    (
      public.may_open_project(id)
      AND deleted_at IS NULL
    )
    OR (
      deleted_at IS NOT NULL
      AND public.is_workspace_admin(workspace_id)
    )
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
  );

-- uploaded_assets: participants for live files; admins can see/update recycled blobs
DROP POLICY IF EXISTS uploaded_assets_rw ON public.uploaded_assets;
CREATE POLICY uploaded_assets_rw ON public.uploaded_assets
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND deleted_at IS NULL
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND deleted_at IS NULL
  );

DROP POLICY IF EXISTS uploaded_assets_admin ON public.uploaded_assets;
CREATE POLICY uploaded_assets_admin ON public.uploaded_assets
  FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- work_tasks: participants work live rows; admins can manage recycle / restore
DROP POLICY IF EXISTS work_tasks_rw ON public.work_tasks;
CREATE POLICY work_tasks_rw ON public.work_tasks
  FOR ALL TO authenticated
  USING (
    public.may_open_project(project_id)
    AND deleted_at IS NULL
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.deleted_at IS NULL)
  )
  WITH CHECK (
    public.may_open_project(project_id)
    AND deleted_at IS NULL
    AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.deleted_at IS NULL)
  );

DROP POLICY IF EXISTS work_tasks_admin ON public.work_tasks;
CREATE POLICY work_tasks_admin ON public.work_tasks
  FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id))
  WITH CHECK (public.is_workspace_admin(workspace_id));

-- Grants on new tables
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_lists TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_units TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.org_unit_members TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workspace_tags TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_tag_assignments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.task_tag_assignments TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_asset_links TO authenticated;
GRANT SELECT ON public.activity_timeline_events TO authenticated;
