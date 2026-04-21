-- aim.link v2 — REQ-DOMAIN-001 supplement:
-- Default accountable party per canonical phase; anchor workflow states to a base phase;
-- blueprint system flag; structured project rules (scope, roles, visibility, allowed task types).

-- ---------------------------------------------------------------------------
-- Who is accountable by default in each canonical phase (system reference)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.task_default_accountable_party AS ENUM (
    'creator_assigner',
    'executor',
    'reviewer',
    'none'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.task_canonical_phase_registry (
  phase public.task_canonical_phase PRIMARY KEY,
  default_accountable_party public.task_default_accountable_party NOT NULL,
  description text,
  sort_order int NOT NULL
);

COMMENT ON TABLE public.task_canonical_phase_registry IS
  'System reference: each canonical phase maps to the default accountable party (creator+assigner / executor / reviewer / none).';

INSERT INTO public.task_canonical_phase_registry (phase, default_accountable_party, description, sort_order)
VALUES
  ('planning', 'creator_assigner', 'Planning: creator and assigner drive scope and assignment.', 0),
  ('doing', 'executor', 'Doing: executor is the primary accountable party.', 1),
  ('checking', 'reviewer', 'Checking: reviewer is the primary accountable party.', 2),
  ('archived', 'none', 'Archived: no active accountable party.', 3)
ON CONFLICT (phase) DO NOTHING;

ALTER TABLE public.task_canonical_phase_registry ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS task_canonical_phase_registry_select ON public.task_canonical_phase_registry;
CREATE POLICY task_canonical_phase_registry_select ON public.task_canonical_phase_registry
  FOR SELECT TO authenticated
  USING (true);

-- ---------------------------------------------------------------------------
-- Custom scenario states sit under exactly one canonical phase (per blueprint)
-- ---------------------------------------------------------------------------
ALTER TABLE public.task_workflow_states
  ADD COLUMN IF NOT EXISTS canonical_phase_anchor public.task_canonical_phase;

COMMENT ON COLUMN public.task_workflow_states.canonical_phase_anchor IS
  'Which of the four base phases this workflow state belongs to; enables user-defined labels per base phase while staying in the four-phase model.';

CREATE INDEX IF NOT EXISTS idx_task_workflow_states_phase_anchor
  ON public.task_workflow_states (blueprint_id, canonical_phase_anchor)
  WHERE canonical_phase_anchor IS NOT NULL;

-- Best-effort backfill for the default "general" blueprint (Open / Done).
UPDATE public.task_workflow_states s
SET canonical_phase_anchor = 'archived'::public.task_canonical_phase
FROM public.task_blueprints b
WHERE s.blueprint_id = b.id
  AND b.internal_code = 'general'
  AND s.is_end_state = true
  AND s.canonical_phase_anchor IS NULL;

UPDATE public.task_workflow_states s
SET canonical_phase_anchor = 'doing'::public.task_canonical_phase
FROM public.task_blueprints b
WHERE s.blueprint_id = b.id
  AND b.internal_code = 'general'
  AND s.is_start_state = true
  AND s.canonical_phase_anchor IS NULL;

-- ---------------------------------------------------------------------------
-- Task type = task_blueprint; mark workspace-seeded foundation blueprints
-- ---------------------------------------------------------------------------
ALTER TABLE public.task_blueprints
  ADD COLUMN IF NOT EXISTS is_system_blueprint boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.task_blueprints.is_system_blueprint IS
  'True for workspace-seeded foundation blueprints (e.g. general). User-defined task types are additional blueprint rows with custom internal_code/title.';

UPDATE public.task_blueprints
SET is_system_blueprint = true
WHERE internal_code = 'general';

-- ---------------------------------------------------------------------------
-- Project rules: member scope, role policy, allowed task types (JSON contract)
-- ---------------------------------------------------------------------------
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS project_rules jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.projects.project_rules IS
  'Structured rules beyond RLS: keys include member_scope (e.g. grants_only | workspace_subset), org_unit_scope (uuid[] optional), role_policy (object), allowed_task_blueprint_ids (uuid[]; empty = all blueprints linked in project_task_blueprints). Public visibility remains projects.is_members_only (inverse of "public to whole workspace").';
