-- Sub-form field grouping + host kind for task thread messages (REQ-DOMAIN / custom forms).

-- ---------------------------------------------------------------------------
-- Host kind: values on discussion messages (task_comment)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'custom_field_host_kind'
      AND e.enumlabel = 'task_comment'
  ) THEN
    ALTER TYPE public.custom_field_host_kind ADD VALUE 'task_comment';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- Optional parent: children belong to a root definition (sub-form container)
-- ---------------------------------------------------------------------------
ALTER TABLE public.workspace_field_definitions
  ADD COLUMN IF NOT EXISTS parent_definition_id uuid REFERENCES public.workspace_field_definitions (id) ON DELETE CASCADE;

ALTER TABLE public.workspace_field_definitions
  DROP CONSTRAINT IF EXISTS workspace_field_definitions_parent_not_self;

ALTER TABLE public.workspace_field_definitions
  ADD CONSTRAINT workspace_field_definitions_parent_not_self
  CHECK (parent_definition_id IS DISTINCT FROM id);

CREATE INDEX IF NOT EXISTS idx_workspace_field_defs_parent
  ON public.workspace_field_definitions (parent_definition_id)
  WHERE parent_definition_id IS NOT NULL;

COMMENT ON COLUMN public.workspace_field_definitions.parent_definition_id IS
  'When set, this definition is a field inside the sub-form rooted at the parent row (parent typically uses data_shape = subform).';

-- ---------------------------------------------------------------------------
-- data_shape: add "subform" (container row whose nested fields are child definitions)
-- ---------------------------------------------------------------------------
ALTER TABLE public.workspace_field_definitions
  DROP CONSTRAINT IF EXISTS workspace_field_definitions_data_shape_check;

ALTER TABLE public.workspace_field_definitions
  ADD CONSTRAINT workspace_field_definitions_data_shape_check
  CHECK (
    data_shape IN (
      'text',
      'number',
      'boolean',
      'date',
      'select',
      'multi_select',
      'url',
      'json',
      'subform'
    )
  );

COMMENT ON COLUMN public.workspace_field_definitions.data_shape IS
  'Field control type; subform = nested group: child definitions reference this row via parent_definition_id.';
