-- Human-readable task reference (editable; not the primary UUID).
-- Uniqueness is per project among non-deleted rows with a non-empty code.
--
-- Workflow UI: set on the task type row, e.g.
--   UPDATE public.task_blueprints
--   SET preferences = coalesce(preferences, '{}'::jsonb) || '{"workflow_state_control":"auto"}'::jsonb
--   WHERE id = '<blueprint_uuid>';
-- Values: manual (default) | auto — when auto, Web task detail hides manual status Select.

BEGIN;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS reference_code text;

COMMENT ON COLUMN public.tasks.reference_code IS
  'User- or rule-defined readable task code (e.g. PROJ-102). Empty = unset. Distinct per project when set.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_project_reference_code_unique
  ON public.tasks (project_id, reference_code)
  WHERE reference_code IS NOT NULL
    AND btrim(reference_code) <> ''
    AND deleted_at IS NULL;

COMMIT;
