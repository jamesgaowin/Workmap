-- Align storage names with product role vocabulary (tasks.* columns, enums, grants, workspace roles).
-- See docs/PRD.md REQ-DOMAIN-001 · Role naming.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1) Workspace membership roles: owner -> primary_admin (billing / creator seat)
-- ---------------------------------------------------------------------------
ALTER TABLE public.workspace_memberships
  DROP CONSTRAINT IF EXISTS workspace_memberships_access_role_check;

UPDATE public.workspace_memberships
SET access_role = 'primary_admin'
WHERE access_role = 'owner';

ALTER TABLE public.workspace_memberships
  ADD CONSTRAINT workspace_memberships_access_role_check
  CHECK (access_role IN ('primary_admin', 'admin', 'member', 'guest'));

-- ---------------------------------------------------------------------------
-- 2) Project access levels: owner|lead|contributor|observer -> project_* literals
-- ---------------------------------------------------------------------------
ALTER TABLE public.project_access_grants
  DROP CONSTRAINT IF EXISTS project_access_grants_access_level_check;

UPDATE public.project_access_grants SET access_level = 'project_manager' WHERE access_level = 'owner';
UPDATE public.project_access_grants SET access_level = 'project_assistant' WHERE access_level = 'lead';
UPDATE public.project_access_grants SET access_level = 'project_member' WHERE access_level = 'contributor';
UPDATE public.project_access_grants SET access_level = 'project_observer' WHERE access_level = 'observer';

ALTER TABLE public.project_access_grants
  ADD CONSTRAINT project_access_grants_access_level_check
  CHECK (access_level IN ('project_manager', 'project_assistant', 'project_member', 'project_observer'));

ALTER TABLE public.project_access_grants
  ALTER COLUMN access_level SET DEFAULT 'project_member';

-- ---------------------------------------------------------------------------
-- 3) Drop task triggers that reference columns about to be renamed
-- ---------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_work_tasks_inbox_alerts ON public.tasks;
DROP TRIGGER IF EXISTS trg_work_tasks_sync_inbox_reminds ON public.tasks;
DROP TRIGGER IF EXISTS trg_timeline_task_insert ON public.tasks;
DROP TRIGGER IF EXISTS trg_timeline_task_update ON public.tasks;
DROP TRIGGER IF EXISTS trg_task_checklist_sync_confirmer ON public.task_checklist_items;

-- ---------------------------------------------------------------------------
-- 4) Rename task columns (tasks table post work_tasks rename)
-- ---------------------------------------------------------------------------
ALTER TABLE public.tasks RENAME COLUMN created_by_user_id TO creator_user_id;
ALTER TABLE public.tasks RENAME COLUMN assigned_by_user_id TO assigner_user_id;
ALTER TABLE public.tasks RENAME COLUMN confirmer_user_id TO reviewer_user_id;
ALTER TABLE public.tasks RENAME COLUMN supervisor_user_id TO observer_user_id;

-- Index names (optional clarity)
DO $$
BEGIN
  IF to_regclass('public.idx_work_tasks_assigned_by') IS NOT NULL THEN
    EXECUTE 'ALTER INDEX public.idx_work_tasks_assigned_by RENAME TO idx_tasks_assigner_user_id';
  END IF;
EXCEPTION WHEN undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  IF to_regclass('public.idx_work_tasks_supervisor') IS NOT NULL THEN
    EXECUTE 'ALTER INDEX public.idx_work_tasks_supervisor RENAME TO idx_tasks_observer_user_id';
  END IF;
EXCEPTION WHEN undefined_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- 5) Enum task_default_accountable_party: executor -> assignee
-- ---------------------------------------------------------------------------
ALTER TYPE public.task_default_accountable_party RENAME VALUE 'executor' TO 'assignee';

-- ---------------------------------------------------------------------------
-- 6) Alerts + inbox metadata
-- ---------------------------------------------------------------------------
UPDATE public.user_alert_feed
SET audience_task_role = 'assignee'
WHERE lower(coalesce(audience_task_role, '')) = 'executor';

UPDATE public.user_alert_feed
SET audience_task_role = 'observer'
WHERE lower(coalesce(audience_task_role, '')) = 'supervisor';

UPDATE public.personal_inbox_items
SET extra = jsonb_set(extra, '{inbox_role}', '"reviewer"', true)
WHERE coalesce(extra->>'inbox_role', '') = 'confirmer';

-- ---------------------------------------------------------------------------
-- 7) Task blueprint UI field keys in preferences (enabled_fields)
-- ---------------------------------------------------------------------------
UPDATE public.task_blueprints b
SET preferences = jsonb_set(
  b.preferences,
  '{ui_config,enabled_fields}',
  (
    SELECT COALESCE(
      jsonb_agg(
        CASE elem::text
          WHEN 'confirmer_user_id' THEN to_jsonb('reviewer_user_id'::text)
          WHEN 'supervisor_user_id' THEN to_jsonb('observer_user_id'::text)
          ELSE to_jsonb(elem::text)
        END
      ),
      '[]'::jsonb
    )
    FROM jsonb_array_elements_text(COALESCE(b.preferences #> '{ui_config,enabled_fields}', '[]'::jsonb)) AS elem
  ),
  true
)
WHERE b.preferences ? 'ui_config'
  AND (b.preferences #> '{ui_config,enabled_fields}') IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 8) Core helpers + RLS helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_workspace_participant(p_workspace uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_memberships m
    WHERE m.workspace_id = p_workspace AND m.member_user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.may_open_project(p_project uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.workspace_memberships m
      ON m.workspace_id = p.workspace_id AND m.member_user_id = auth.uid()
    WHERE p.id = p_project
      AND (
        p.created_by_user_id = auth.uid()
        OR NOT p.is_members_only
        OR EXISTS (
          SELECT 1 FROM public.project_access_grants g
          WHERE g.project_id = p.id AND g.granted_user_id = auth.uid()
        )
        OR m.access_role IN ('primary_admin', 'admin')
      )
  );
$$;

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
      AND m.access_role IN ('primary_admin', 'admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_workspace_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_workspace_admin(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- 9) Workspace + project policies (embedded role literals)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS workspaces_update ON public.workspaces;
CREATE POLICY workspaces_update ON public.workspaces
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspaces.id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('primary_admin', 'admin')
    )
  );

DROP POLICY IF EXISTS workspace_memberships_insert ON public.workspace_memberships;
CREATE POLICY workspace_memberships_insert ON public.workspace_memberships
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspace_memberships.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('primary_admin', 'admin')
    )
    OR (
      member_user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.workspaces w
        WHERE w.id = workspace_memberships.workspace_id
          AND w.created_by_user_id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS workspace_memberships_update ON public.workspace_memberships;
CREATE POLICY workspace_memberships_update ON public.workspace_memberships
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspace_memberships.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('primary_admin', 'admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspace_memberships.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('primary_admin', 'admin')
    )
  );

DROP POLICY IF EXISTS workspace_memberships_delete ON public.workspace_memberships;
CREATE POLICY workspace_memberships_delete ON public.workspace_memberships
  FOR DELETE TO authenticated
  USING (
    member_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspace_memberships.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('primary_admin', 'admin')
    )
  );

DROP POLICY IF EXISTS projects_delete ON public.projects;
CREATE POLICY projects_delete ON public.projects
  FOR DELETE TO authenticated
  USING (
    created_by_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = projects.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('primary_admin', 'admin')
    )
  );

DROP POLICY IF EXISTS project_grants_insert ON public.project_access_grants;
CREATE POLICY project_grants_insert ON public.project_access_grants
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND (
      EXISTS (
        SELECT 1 FROM public.workspace_memberships m
        WHERE m.workspace_id = project_access_grants.workspace_id AND m.member_user_id = auth.uid()
          AND m.access_role IN ('primary_admin', 'admin')
      )
      OR EXISTS (
        SELECT 1 FROM public.project_access_grants g
        WHERE g.project_id = project_access_grants.project_id AND g.granted_user_id = auth.uid()
          AND g.access_level IN ('project_manager', 'project_assistant')
      )
      OR (
        project_access_grants.granted_user_id = auth.uid()
        AND project_access_grants.access_level = 'project_manager'
        AND EXISTS (
          SELECT 1 FROM public.projects p
          WHERE p.id = project_access_grants.project_id
            AND p.workspace_id = project_access_grants.workspace_id
            AND p.created_by_user_id = auth.uid()
        )
      )
    )
  );

DROP POLICY IF EXISTS project_grants_update ON public.project_access_grants;
CREATE POLICY project_grants_update ON public.project_access_grants
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = project_access_grants.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('primary_admin', 'admin')
    )
    OR EXISTS (
      SELECT 1 FROM public.project_access_grants g
      WHERE g.project_id = project_access_grants.project_id AND g.granted_user_id = auth.uid()
        AND g.access_level IN ('project_manager', 'project_assistant')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = project_access_grants.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('primary_admin', 'admin')
    )
    OR EXISTS (
      SELECT 1 FROM public.project_access_grants g
      WHERE g.project_id = project_access_grants.project_id AND g.granted_user_id = auth.uid()
        AND g.access_level IN ('project_manager', 'project_assistant')
    )
  );

DROP POLICY IF EXISTS project_grants_delete ON public.project_access_grants;
CREATE POLICY project_grants_delete ON public.project_access_grants
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = project_access_grants.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('primary_admin', 'admin')
    )
    OR EXISTS (
      SELECT 1 FROM public.project_access_grants g
      WHERE g.project_id = project_access_grants.project_id AND g.granted_user_id = auth.uid()
        AND g.access_level IN ('project_manager', 'project_assistant')
    )
  );

-- ---------------------------------------------------------------------------
-- 10) Project / workspace seed triggers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.after_workspace_insert_owner_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  SET LOCAL row_security = off;
  INSERT INTO public.workspace_memberships (workspace_id, member_user_id, access_role)
  VALUES (NEW.id, NEW.created_by_user_id, 'primary_admin')
  ON CONFLICT (workspace_id, member_user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.after_project_insert_owner_grant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  SET LOCAL row_security = off;
  INSERT INTO public.project_access_grants (project_id, workspace_id, granted_user_id, access_level)
  VALUES (NEW.id, NEW.workspace_id, NEW.created_by_user_id, 'project_manager')
  ON CONFLICT (project_id, granted_user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 11) Checklist -> task reviewer sync
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.task_checklist_sync_task_reviewer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.assignee_user_id IS NOT NULL THEN
    SET LOCAL row_security = off;
    UPDATE public.tasks
    SET reviewer_user_id = NEW.assignee_user_id,
        updated_at = now()
    WHERE id = NEW.task_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.task_checklist_sync_task_reviewer() FROM PUBLIC;

DROP FUNCTION IF EXISTS public.task_checklist_sync_task_confirmer();

CREATE TRIGGER trg_task_checklist_sync_reviewer
  AFTER INSERT OR UPDATE OF assignee_user_id ON public.task_checklist_items
  FOR EACH ROW
  EXECUTE FUNCTION public.task_checklist_sync_task_reviewer();

COMMENT ON COLUMN public.task_checklist_items.assignee_user_id IS
  'Optional checklist item owner; when set, parent tasks.reviewer_user_id is synced (see trigger).';

-- ---------------------------------------------------------------------------
-- 12) Inbox + alerts on task role changes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.internal_upsert_task_role_inbox(
  p_workspace_id uuid,
  p_project_id uuid,
  p_task_id uuid,
  p_headline text,
  p_created_by uuid,
  p_deleted_at timestamptz,
  p_role text,
  p_old_uid uuid,
  p_new_uid uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  subj text;
BEGIN
  SET LOCAL row_security = off;

  IF p_old_uid IS NOT NULL AND (p_old_uid IS DISTINCT FROM p_new_uid) THEN
    DELETE FROM public.personal_inbox_items
    WHERE linked_task_id = p_task_id
      AND owner_user_id = p_old_uid
      AND COALESCE(extra->>'inbox_role', '') = p_role
      AND progress IN ('pending', 'in_progress');
  END IF;

  IF p_deleted_at IS NOT NULL OR p_new_uid IS NULL THEN
    RETURN;
  END IF;

  IF p_role = 'assignee' THEN
    subj := 'Assignee: ' || left(coalesce(p_headline, ''), 400);
  ELSE
    subj := 'Reviewer: ' || left(coalesce(p_headline, ''), 400);
  END IF;

  INSERT INTO public.personal_inbox_items (
    workspace_id,
    owner_user_id,
    subject,
    origin_kind,
    linked_task_id,
    linked_project_id,
    progress,
    extra,
    created_by_user_id
  )
  VALUES (
    p_workspace_id,
    p_new_uid,
    subj,
    'task',
    p_task_id,
    p_project_id,
    'pending',
    jsonb_build_object('inbox_role', p_role),
    p_created_by
  );

  INSERT INTO public.user_alert_feed (
    recipient_user_id,
    workspace_id,
    category,
    subject,
    detail,
    about_kind,
    about_id
  )
  VALUES (
    p_new_uid,
    p_workspace_id,
    'task',
    CASE
      WHEN p_role = 'assignee' THEN 'You were assigned a task'
      ELSE 'You were set as reviewer'
    END,
    subj,
    'task',
    p_task_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.internal_upsert_task_role_inbox(
  uuid, uuid, uuid, text, uuid, timestamptz, text, uuid, uuid
) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.trg_tasks_sync_inbox_alerts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NULL THEN
      PERFORM public.internal_upsert_task_role_inbox(
        NEW.workspace_id,
        NEW.project_id,
        NEW.id,
        NEW.headline,
        NEW.creator_user_id,
        NEW.deleted_at,
        'assignee',
        NULL,
        NEW.assignee_user_id
      );
      PERFORM public.internal_upsert_task_role_inbox(
        NEW.workspace_id,
        NEW.project_id,
        NEW.id,
        NEW.headline,
        NEW.creator_user_id,
        NEW.deleted_at,
        'reviewer',
        NULL,
        NEW.reviewer_user_id
      );
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      SET LOCAL row_security = off;
      DELETE FROM public.personal_inbox_items
      WHERE linked_task_id = NEW.id
        AND progress IN ('pending', 'in_progress')
        AND origin_kind = 'task';
      RETURN NEW;
    END IF;

    IF OLD.assignee_user_id IS DISTINCT FROM NEW.assignee_user_id THEN
      PERFORM public.internal_upsert_task_role_inbox(
        NEW.workspace_id,
        NEW.project_id,
        NEW.id,
        NEW.headline,
        NEW.creator_user_id,
        NEW.deleted_at,
        'assignee',
        OLD.assignee_user_id,
        NEW.assignee_user_id
      );
    END IF;
    IF OLD.reviewer_user_id IS DISTINCT FROM NEW.reviewer_user_id THEN
      PERFORM public.internal_upsert_task_role_inbox(
        NEW.workspace_id,
        NEW.project_id,
        NEW.id,
        NEW.headline,
        NEW.creator_user_id,
        NEW.deleted_at,
        'reviewer',
        OLD.reviewer_user_id,
        NEW.reviewer_user_id
      );
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_tasks_sync_inbox_alerts() FROM PUBLIC;

CREATE TRIGGER trg_tasks_inbox_alerts
  AFTER INSERT OR UPDATE OF assignee_user_id, reviewer_user_id, deleted_at ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_tasks_sync_inbox_alerts();

DROP FUNCTION IF EXISTS public.trg_work_tasks_sync_inbox_alerts();

CREATE OR REPLACE FUNCTION public.trg_tasks_sync_inbox_reminds()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.due_on IS NOT DISTINCT FROM OLD.due_on THEN
    RETURN NEW;
  END IF;

  UPDATE public.personal_inbox_items
  SET reminds_at = CASE
    WHEN NEW.due_on IS NULL THEN NULL
    ELSE (NEW.due_on::timestamp AT TIME ZONE 'UTC')
  END,
      updated_at = now()
  WHERE linked_task_id = NEW.id;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_tasks_sync_inbox_reminds
  AFTER INSERT OR UPDATE OF due_on ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_tasks_sync_inbox_reminds();

DROP FUNCTION IF EXISTS public.trg_work_tasks_sync_inbox_reminds();

-- ---------------------------------------------------------------------------
-- 13) Timeline: task insert / update
-- ---------------------------------------------------------------------------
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
    NEW.creator_user_id,
    'task.created',
    'Task created: ' || left(NEW.headline, 200),
    jsonb_build_object('headline', NEW.headline)
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_timeline_after_task_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    PERFORM public.internal_append_timeline(
      NEW.workspace_id,
      NEW.project_id,
      NEW.id,
      actor,
      'task.deleted',
      'Task deleted: ' || left(NEW.headline, 200),
      jsonb_build_object('deleted_at', NEW.deleted_at)
    );
    RETURN NEW;
  END IF;

  IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL THEN
    PERFORM public.internal_append_timeline(
      NEW.workspace_id,
      NEW.project_id,
      NEW.id,
      actor,
      'task.restored',
      'Task restored: ' || left(NEW.headline, 200),
      '{}'::jsonb
    );
    RETURN NEW;
  END IF;

  IF OLD.headline IS DISTINCT FROM NEW.headline
     OR OLD.assignee_user_id IS DISTINCT FROM NEW.assignee_user_id
     OR OLD.reviewer_user_id IS DISTINCT FROM NEW.reviewer_user_id
     OR OLD.workflow_state_id IS DISTINCT FROM NEW.workflow_state_id
     OR OLD.list_id IS DISTINCT FROM NEW.list_id
     OR OLD.observer_user_id IS DISTINCT FROM NEW.observer_user_id
     OR OLD.assigner_user_id IS DISTINCT FROM NEW.assigner_user_id
     OR OLD.due_on IS DISTINCT FROM NEW.due_on
     OR OLD.planned_start_on IS DISTINCT FROM NEW.planned_start_on
     OR OLD.parent_task_id IS DISTINCT FROM NEW.parent_task_id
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

CREATE TRIGGER trg_timeline_task_insert
  AFTER INSERT ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_timeline_after_task_insert();

CREATE TRIGGER trg_timeline_task_update
  AFTER UPDATE ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_timeline_after_task_update();

COMMENT ON COLUMN public.user_alert_feed.audience_task_role IS
  'Optional domain hint: creator | assigner | assignee | reviewer | observer — for Message routing.';

COMMENT ON COLUMN public.tasks.creator_user_id IS 'User who created the task.';
COMMENT ON COLUMN public.tasks.assigner_user_id IS 'User who last changed assignee_user_id (assigner).';
COMMENT ON COLUMN public.tasks.reviewer_user_id IS 'Reviewer (quality / acceptance).';
COMMENT ON COLUMN public.tasks.observer_user_id IS 'Observer (oversight; optional).';

COMMENT ON POLICY user_alert_task_peer_insert ON public.user_alert_feed IS
  'Peer task notifications (e.g. Urge assignee/reviewer): sender must open the task; recipient must be in the same workspace.';

COMMIT;
