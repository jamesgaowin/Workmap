-- Multiple rows may share the same canonical phase bucket (`internal_code`) within one blueprint
-- (different `display_label` / scenario states). REQ-DOMAIN-001 / TaskWorkflowVisualEditor "Add state".

ALTER TABLE public.task_workflow_status
  DROP CONSTRAINT IF EXISTS task_workflow_states_blueprint_id_internal_code_key;

ALTER TABLE public.task_workflow_status
  DROP CONSTRAINT IF EXISTS task_workflow_status_blueprint_id_internal_code_key;

CREATE INDEX IF NOT EXISTS idx_task_workflow_status_blueprint_phase
  ON public.task_workflow_status (blueprint_id, internal_code);

COMMENT ON INDEX public.idx_task_workflow_status_blueprint_phase IS
  'Non-unique lookup by blueprint + phase bucket; replaces UNIQUE(blueprint_id, internal_code).';
