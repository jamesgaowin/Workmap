-- Default task blueprint per workspace (Open -> Done) + optional project lead column.
-- Aligns Web flow with legacy: create project → add participants → assign responsible (task assignee + project lead).

-- ---------------------------------------------------------------------------
-- Project lead (maps to legacy 项目负责人)
-- ---------------------------------------------------------------------------
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS primary_responsible_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;

COMMENT ON COLUMN public.projects.primary_responsible_user_id IS 'Optional business project lead; should be a participant with project access.';

CREATE INDEX IF NOT EXISTS idx_projects_primary_responsible
  ON public.projects (primary_responsible_user_id)
  WHERE primary_responsible_user_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- After workspace is created: seed one "general" task blueprint + workflow
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.after_workspace_insert_default_task_blueprint()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  bp_id uuid;
  st_open uuid;
  st_done uuid;
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.task_blueprints tb
    WHERE tb.workspace_id = NEW.id AND tb.internal_code = 'general'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.task_blueprints (workspace_id, internal_code, title, list_position)
  VALUES (NEW.id, 'general', 'General', 0)
  RETURNING id INTO bp_id;

  INSERT INTO public.task_workflow_states (
    workspace_id, blueprint_id, internal_code, display_label, list_position, is_start_state, is_end_state
  )
  VALUES (NEW.id, bp_id, 'open', 'Open', 0, true, false)
  RETURNING id INTO st_open;

  INSERT INTO public.task_workflow_states (
    workspace_id, blueprint_id, internal_code, display_label, list_position, is_start_state, is_end_state
  )
  VALUES (NEW.id, bp_id, 'done', 'Done', 1, false, true)
  RETURNING id INTO st_done;

  INSERT INTO public.task_workflow_rules (workspace_id, blueprint_id, from_state_id, to_state_id, list_position)
  VALUES (NEW.id, bp_id, st_open, st_done, 0);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workspace_default_task_blueprint ON public.workspaces;
CREATE TRIGGER trg_workspace_default_task_blueprint
  AFTER INSERT ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.after_workspace_insert_default_task_blueprint();

-- ---------------------------------------------------------------------------
-- Backfill existing workspaces (created before this migration)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  bp_id uuid;
  st_open uuid;
  st_done uuid;
BEGIN
  FOR r IN
    SELECT w.id AS wid
    FROM public.workspaces w
    WHERE NOT EXISTS (
      SELECT 1 FROM public.task_blueprints tb
      WHERE tb.workspace_id = w.id AND tb.internal_code = 'general'
    )
  LOOP
    INSERT INTO public.task_blueprints (workspace_id, internal_code, title, list_position)
    VALUES (r.wid, 'general', 'General', 0)
    RETURNING id INTO bp_id;

    INSERT INTO public.task_workflow_states (
      workspace_id, blueprint_id, internal_code, display_label, list_position, is_start_state, is_end_state
    )
    VALUES (r.wid, bp_id, 'open', 'Open', 0, true, false)
    RETURNING id INTO st_open;

    INSERT INTO public.task_workflow_states (
      workspace_id, blueprint_id, internal_code, display_label, list_position, is_start_state, is_end_state
    )
    VALUES (r.wid, bp_id, 'done', 'Done', 1, false, true)
    RETURNING id INTO st_done;

    INSERT INTO public.task_workflow_rules (workspace_id, blueprint_id, from_state_id, to_state_id, list_position)
    VALUES (r.wid, bp_id, st_open, st_done, 0);
  END LOOP;
END $$;
