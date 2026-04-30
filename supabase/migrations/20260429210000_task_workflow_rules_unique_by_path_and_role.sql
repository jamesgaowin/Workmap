-- Multiple transitions may share the same (blueprint, from_state, to_state) when each rule
-- targets a different actor role (conditions.visible_roles[0]). App: TaskWorkflowVisualEditor.

ALTER TABLE public.task_workflow_rules
  DROP CONSTRAINT IF EXISTS task_workflow_rules_blueprint_id_from_state_id_to_state_id_key;

-- One row per (blueprint, from, to, primary role). Missing role defaults to participant for uniqueness.
CREATE UNIQUE INDEX IF NOT EXISTS task_workflow_rules_blueprint_path_primary_role_uniq
  ON public.task_workflow_rules (
    blueprint_id,
    from_state_id,
    to_state_id,
    lower(trim(COALESCE(conditions #>> '{visible_roles,0}', 'participant')))
  );

COMMENT ON INDEX public.task_workflow_rules_blueprint_path_primary_role_uniq IS
  'Uniqueness includes first visible_roles entry (single-role transitions). Aligns with TaskWorkflowVisualEditor.';
