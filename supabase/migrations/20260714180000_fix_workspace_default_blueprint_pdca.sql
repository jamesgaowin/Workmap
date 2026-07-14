-- Fix workspace creation: after_workspace_insert_default_task_blueprint still wrote
-- legacy table `task_workflow_states` and codes open/done (removed in 20260428112000).
-- New workspaces failed on INSERT because the AFTER INSERT trigger rolled back the txn.
-- Align seed with task-workflow-default-seed.ts / REQ-WORKFLOW-PDCA-001.

CREATE OR REPLACE FUNCTION public.after_workspace_insert_default_task_blueprint()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  bp_id uuid;
  st_planning uuid;
  st_doing uuid;
  st_checking uuid;
  st_archived uuid;
BEGIN
  SET LOCAL row_security = off;

  IF EXISTS (
    SELECT 1 FROM public.task_blueprints tb
    WHERE tb.workspace_id = NEW.id AND tb.internal_code IN ('task', 'general')
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.task_blueprints (
    workspace_id, internal_code, title, list_position, is_system_blueprint
  )
  VALUES (NEW.id, 'task', 'Task', 0, true)
  RETURNING id INTO bp_id;

  INSERT INTO public.task_workflow_status (
    workspace_id, blueprint_id, internal_code, display_label,
    list_position, is_start_state, is_end_state, canonical_phase_anchor
  )
  VALUES
    (NEW.id, bp_id, 'planning', 'Planning', 10, true, false, 'planning'::public.task_canonical_phase),
    (NEW.id, bp_id, 'doing', 'Doing', 20, false, false, 'doing'::public.task_canonical_phase),
    (NEW.id, bp_id, 'checking', 'Checking', 30, false, false, 'checking'::public.task_canonical_phase),
    (NEW.id, bp_id, 'archived', 'Archived', 40, false, true, 'archived'::public.task_canonical_phase);

  SELECT id INTO st_planning
  FROM public.task_workflow_status
  WHERE blueprint_id = bp_id AND internal_code = 'planning'
  ORDER BY list_position, id
  LIMIT 1;

  SELECT id INTO st_doing
  FROM public.task_workflow_status
  WHERE blueprint_id = bp_id AND internal_code = 'doing'
  ORDER BY list_position, id
  LIMIT 1;

  SELECT id INTO st_checking
  FROM public.task_workflow_status
  WHERE blueprint_id = bp_id AND internal_code = 'checking'
  ORDER BY list_position, id
  LIMIT 1;

  SELECT id INTO st_archived
  FROM public.task_workflow_status
  WHERE blueprint_id = bp_id AND internal_code = 'archived'
  ORDER BY list_position, id
  LIMIT 1;

  INSERT INTO public.task_workflow_rules (
    workspace_id, blueprint_id, from_state_id, to_state_id, rule_label, conditions, list_position
  )
  VALUES
    (
      NEW.id, bp_id, st_planning, st_doing, 'Take on',
      jsonb_build_object(
        'action_key', 'take_on',
        'visible_roles', jsonb_build_array('participant'),
        'require_comment', false
      ),
      0
    ),
    (
      NEW.id, bp_id, st_doing, st_checking, 'Mark as done',
      jsonb_build_object(
        'action_key', 'mark_done',
        'visible_roles', jsonb_build_array('assignee'),
        'require_comment', true
      ),
      1
    ),
    (
      NEW.id, bp_id, st_checking, st_archived, 'Confirm',
      jsonb_build_object(
        'action_key', 'confirm',
        'visible_roles', jsonb_build_array('reviewer'),
        'require_comment', true
      ),
      2
    ),
    (
      NEW.id, bp_id, st_checking, st_doing, 'Recall',
      jsonb_build_object(
        'action_key', 'recall',
        'visible_roles', jsonb_build_array('assignee'),
        'require_comment', true
      ),
      3
    ),
    (
      NEW.id, bp_id, st_checking, st_doing, 'Reject',
      jsonb_build_object(
        'action_key', 'reject',
        'visible_roles', jsonb_build_array('reviewer'),
        'require_comment', true
      ),
      4
    );

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.after_workspace_insert_default_task_blueprint() IS
  'Seeds workspace system blueprint internal_code=task (title Task) with PDCA task_workflow_status + default workflow rules.';
