-- Task domain rename/refactor:
-- 1) work_tasks -> tasks
-- 2) task_workflow_states -> task_workflow_status (seed planning/doing/checking/archived)
-- 3) remove tasks.canonical_phase

BEGIN;

ALTER TABLE IF EXISTS public.work_tasks RENAME TO tasks;
ALTER TABLE IF EXISTS public.task_workflow_states RENAME TO task_workflow_status;

-- `canonical_phase` is removed from `tasks`, so timeline trigger function must not reference it.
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
     OR OLD.confirmer_user_id IS DISTINCT FROM NEW.confirmer_user_id
     OR OLD.workflow_state_id IS DISTINCT FROM NEW.workflow_state_id
     OR OLD.list_id IS DISTINCT FROM NEW.list_id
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
        'next_state', NEW.workflow_state_id
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE IF EXISTS public.tasks
  DROP COLUMN IF EXISTS canonical_phase;

-- Keep legacy columns for compatibility, but enforce the canonical 4-state set.
ALTER TABLE IF EXISTS public.task_workflow_status
  DROP CONSTRAINT IF EXISTS task_workflow_states_internal_code_check;

ALTER TABLE IF EXISTS public.task_workflow_status
  DROP CONSTRAINT IF EXISTS task_workflow_status_internal_code_check;

-- Normalize existing statuses to the canonical 4-state set without deleting rows
-- (deleting rows can trigger task updates and historical trigger side effects).
WITH mapped AS (
  SELECT
    id,
    blueprint_id,
    CASE
      WHEN lower(internal_code) IN ('planning', 'plan', 'planned', 'open', 'todo', 'new') THEN 'planning'
      WHEN lower(internal_code) IN ('doing', 'in_progress', 'inprogress', 'active', 'working') THEN 'doing'
      WHEN lower(internal_code) IN ('checking', 'review', 'qa', 'verify', 'verifying') THEN 'checking'
      WHEN lower(internal_code) IN ('archived', 'done', 'closed', 'complete', 'completed', 'cancelled', 'canceled') THEN 'archived'
      ELSE 'planning'
    END AS normalized_code,
    row_number() OVER (
      PARTITION BY blueprint_id,
      CASE
        WHEN lower(internal_code) IN ('planning', 'plan', 'planned', 'open', 'todo', 'new') THEN 'planning'
        WHEN lower(internal_code) IN ('doing', 'in_progress', 'inprogress', 'active', 'working') THEN 'doing'
        WHEN lower(internal_code) IN ('checking', 'review', 'qa', 'verify', 'verifying') THEN 'checking'
        WHEN lower(internal_code) IN ('archived', 'done', 'closed', 'complete', 'completed', 'cancelled', 'canceled') THEN 'archived'
        ELSE 'planning'
      END
      ORDER BY list_position, created_at, id
    ) AS rn
  FROM public.task_workflow_status
)
DELETE FROM public.task_workflow_status t
USING mapped m
WHERE t.id = m.id
  AND m.rn > 1;

WITH mapped AS (
  SELECT
    id,
    CASE
      WHEN lower(internal_code) IN ('planning', 'plan', 'planned', 'open', 'todo', 'new') THEN 'planning'
      WHEN lower(internal_code) IN ('doing', 'in_progress', 'inprogress', 'active', 'working') THEN 'doing'
      WHEN lower(internal_code) IN ('checking', 'review', 'qa', 'verify', 'verifying') THEN 'checking'
      WHEN lower(internal_code) IN ('archived', 'done', 'closed', 'complete', 'completed', 'cancelled', 'canceled') THEN 'archived'
      ELSE 'planning'
    END AS normalized_code
  FROM public.task_workflow_status
)
UPDATE public.task_workflow_status t
SET internal_code = m.normalized_code
FROM mapped m
WHERE t.id = m.id
  AND t.internal_code IS DISTINCT FROM m.normalized_code;

UPDATE public.task_workflow_status
SET
  display_label = CASE internal_code
    WHEN 'planning' THEN 'Planning'
    WHEN 'doing' THEN 'Doing'
    WHEN 'checking' THEN 'Checking'
    WHEN 'archived' THEN 'Archived'
    ELSE display_label
  END,
  list_position = CASE internal_code
    WHEN 'planning' THEN 10
    WHEN 'doing' THEN 20
    WHEN 'checking' THEN 30
    WHEN 'archived' THEN 40
    ELSE list_position
  END,
  is_start_state = (internal_code = 'planning'),
  is_end_state = (internal_code = 'archived');

INSERT INTO public.task_workflow_status (
  workspace_id,
  blueprint_id,
  internal_code,
  display_label,
  list_position,
  is_start_state,
  is_end_state
)
SELECT
  b.workspace_id,
  b.id,
  s.internal_code,
  s.display_label,
  s.list_position,
  s.is_start_state,
  s.is_end_state
FROM public.task_blueprints b
CROSS JOIN (
  VALUES
    ('planning'::text, 'Planning'::text, 10, true, false),
    ('doing'::text, 'Doing'::text, 20, false, false),
    ('checking'::text, 'Checking'::text, 30, false, false),
    ('archived'::text, 'Archived'::text, 40, false, true)
) AS s(internal_code, display_label, list_position, is_start_state, is_end_state)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.task_workflow_status t
  WHERE t.blueprint_id = b.id
    AND t.internal_code = s.internal_code
);

ALTER TABLE IF EXISTS public.task_workflow_status
  ADD CONSTRAINT task_workflow_status_internal_code_check
  CHECK (internal_code IN ('planning', 'doing', 'checking', 'archived'));

COMMIT;
