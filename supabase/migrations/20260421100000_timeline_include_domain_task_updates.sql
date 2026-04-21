-- Extend activity timeline on work_tasks UPDATE to cover domain-model fields (canonical phase, roles, dates).

CREATE OR REPLACE FUNCTION public.trg_timeline_after_task_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor uuid := auth.uid();
BEGIN
  IF OLD.headline IS DISTINCT FROM NEW.headline
     OR OLD.assignee_user_id IS DISTINCT FROM NEW.assignee_user_id
     OR OLD.confirmer_user_id IS DISTINCT FROM NEW.confirmer_user_id
     OR OLD.workflow_state_id IS DISTINCT FROM NEW.workflow_state_id
     OR OLD.list_id IS DISTINCT FROM NEW.list_id
     OR OLD.canonical_phase IS DISTINCT FROM NEW.canonical_phase
     OR OLD.supervisor_user_id IS DISTINCT FROM NEW.supervisor_user_id
     OR OLD.assigned_by_user_id IS DISTINCT FROM NEW.assigned_by_user_id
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
        'next_state', NEW.workflow_state_id,
        'prior_phase', OLD.canonical_phase::text,
        'next_phase', NEW.canonical_phase::text
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.trg_timeline_after_task_update() IS
  'Appends task.updated when headline, workflow, list, canonical phase, roles (assignee/confirmer/supervisor/assigner), dates, or parent task change.';
