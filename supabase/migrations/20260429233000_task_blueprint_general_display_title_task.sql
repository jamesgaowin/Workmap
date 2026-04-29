-- Default system task blueprint: keep internal_code `general`, show title "Task" (was "General").

UPDATE public.task_blueprints
SET title = 'Task'
WHERE internal_code = 'general'
  AND title = 'General';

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
  SET LOCAL row_security = off;

  IF EXISTS (
    SELECT 1 FROM public.task_blueprints tb
    WHERE tb.workspace_id = NEW.id AND tb.internal_code = 'general'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.task_blueprints (workspace_id, internal_code, title, list_position)
  VALUES (NEW.id, 'general', 'Task', 0)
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

COMMENT ON FUNCTION public.after_workspace_insert_default_task_blueprint() IS
  'Seeds workspace default system blueprint internal_code=general with display title Task (Open/Done workflow).';
