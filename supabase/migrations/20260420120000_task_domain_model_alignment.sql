-- aim.link v2 — align schema with task-first domain model (PRD REQ-DOMAIN-001).
-- Canonical task phase, assigner/supervisor roles, checklist items, project map drafts,
-- external sync hooks, optional notification audience role hint.

-- ---------------------------------------------------------------------------
-- Canonical lifecycle phase (product rollup; orthogonal to blueprint states)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.task_canonical_phase AS ENUM (
    'planning',
    'doing',
    'checking',
    'archived'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.work_tasks
  ADD COLUMN IF NOT EXISTS canonical_phase public.task_canonical_phase NOT NULL DEFAULT 'planning';

COMMENT ON COLUMN public.work_tasks.canonical_phase IS
  'Product-level phase: planning | doing | checking | archived. Complements blueprint-specific task_workflow_states.';

ALTER TABLE public.work_tasks
  ADD COLUMN IF NOT EXISTS assigned_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;

COMMENT ON COLUMN public.work_tasks.assigned_by_user_id IS
  'User who last assigned the executor (assigner role in domain model).';

CREATE INDEX IF NOT EXISTS idx_work_tasks_assigned_by
  ON public.work_tasks (assigned_by_user_id)
  WHERE assigned_by_user_id IS NOT NULL;

ALTER TABLE public.work_tasks
  ADD COLUMN IF NOT EXISTS supervisor_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;

COMMENT ON COLUMN public.work_tasks.supervisor_user_id IS
  'Optional supervisor overseeing the task.';

CREATE INDEX IF NOT EXISTS idx_work_tasks_supervisor
  ON public.work_tasks (supervisor_user_id)
  WHERE supervisor_user_id IS NOT NULL;

COMMENT ON COLUMN public.work_tasks.created_by_user_id IS 'Task creator.';
COMMENT ON COLUMN public.work_tasks.assignee_user_id IS 'Executor (person doing the work).';
COMMENT ON COLUMN public.work_tasks.confirmer_user_id IS 'Reviewer / confirmer.';

-- Backfill canonical_phase from existing rows (best-effort heuristic).
UPDATE public.work_tasks w
SET canonical_phase = 'archived'::public.task_canonical_phase
WHERE w.archived_at IS NOT NULL
   OR w.deleted_at IS NOT NULL;

UPDATE public.work_tasks w
SET canonical_phase = 'checking'::public.task_canonical_phase
WHERE w.canonical_phase IS DISTINCT FROM 'archived'::public.task_canonical_phase
  AND w.workflow_state_id IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM public.task_workflow_states s
    WHERE s.id = w.workflow_state_id
      AND s.is_end_state = true
  );

UPDATE public.work_tasks w
SET canonical_phase = 'doing'::public.task_canonical_phase
WHERE w.canonical_phase = 'planning'::public.task_canonical_phase
  AND w.assignee_user_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Task checklist items (check items attached to a task)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.work_tasks (id) ON DELETE CASCADE,
  title text NOT NULL,
  is_done boolean NOT NULL DEFAULT false,
  list_position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_task_checklist_task ON public.task_checklist_items (task_id);
CREATE INDEX IF NOT EXISTS idx_task_checklist_ws ON public.task_checklist_items (workspace_id);

COMMENT ON TABLE public.task_checklist_items IS
  'Per-task checklist rows; supports domain requirement for check items on tasks.';

DROP TRIGGER IF EXISTS trg_task_checklist_items_touch ON public.task_checklist_items;
CREATE TRIGGER trg_task_checklist_items_touch
  BEFORE UPDATE ON public.task_checklist_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.task_checklist_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS task_checklist_items_rw ON public.task_checklist_items;
CREATE POLICY task_checklist_items_rw ON public.task_checklist_items
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND EXISTS (
      SELECT 1 FROM public.work_tasks t
      WHERE t.id = task_id
        AND public.may_open_project(t.project_id)
    )
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND EXISTS (
      SELECT 1 FROM public.work_tasks t
      WHERE t.id = task_id
        AND public.may_open_project(t.project_id)
    )
  );

-- ---------------------------------------------------------------------------
-- Project map = workspace-level draft (mind + process graphs); publish → project
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.workspace_project_map_status AS ENUM ('draft', 'archived');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.workspace_project_maps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'Untitled map',
  status public.workspace_project_map_status NOT NULL DEFAULT 'draft',
  mind_map_document jsonb NOT NULL DEFAULT '{}'::jsonb,
  process_map_document jsonb NOT NULL DEFAULT '{}'::jsonb,
  published_project_id uuid REFERENCES public.projects (id) ON DELETE SET NULL,
  created_by_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS workspace_project_maps_one_published_project
  ON public.workspace_project_maps (published_project_id)
  WHERE published_project_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_workspace_project_maps_ws
  ON public.workspace_project_maps (workspace_id, status);

COMMENT ON TABLE public.workspace_project_maps IS
  'Draft project map (mind map + process map documents). When mature, client sets published_project_id to the created project.';

DROP TRIGGER IF EXISTS trg_workspace_project_maps_touch ON public.workspace_project_maps;
CREATE TRIGGER trg_workspace_project_maps_touch
  BEFORE UPDATE ON public.workspace_project_maps
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.workspace_project_maps ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_project_maps_rw ON public.workspace_project_maps;
DROP POLICY IF EXISTS workspace_project_maps_select ON public.workspace_project_maps;
DROP POLICY IF EXISTS workspace_project_maps_insert ON public.workspace_project_maps;
DROP POLICY IF EXISTS workspace_project_maps_update ON public.workspace_project_maps;
DROP POLICY IF EXISTS workspace_project_maps_delete ON public.workspace_project_maps;

CREATE POLICY workspace_project_maps_select ON public.workspace_project_maps
  FOR SELECT TO authenticated
  USING (public.is_workspace_participant(workspace_id));

CREATE POLICY workspace_project_maps_insert ON public.workspace_project_maps
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND created_by_user_id = auth.uid()
  );

CREATE POLICY workspace_project_maps_update ON public.workspace_project_maps
  FOR UPDATE TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));

CREATE POLICY workspace_project_maps_delete ON public.workspace_project_maps
  FOR DELETE TO authenticated
  USING (public.is_workspace_participant(workspace_id));

-- ---------------------------------------------------------------------------
-- External directory sync hooks (org + membership)
-- ---------------------------------------------------------------------------
ALTER TABLE public.org_units
  ADD COLUMN IF NOT EXISTS external_sync jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.org_units.external_sync IS
  'Optional linkage to external HR/IdP systems, e.g. {"system":"...","external_id":"..."}.';

ALTER TABLE public.workspace_memberships
  ADD COLUMN IF NOT EXISTS external_sync jsonb NOT NULL DEFAULT '{}'::jsonb;

COMMENT ON COLUMN public.workspace_memberships.external_sync IS
  'Optional linkage when team membership is provisioned from an external directory.';

-- ---------------------------------------------------------------------------
-- Message / alerts: optional hint of which task role the notification targets
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_alert_feed
  ADD COLUMN IF NOT EXISTS audience_task_role text;

COMMENT ON COLUMN public.user_alert_feed.audience_task_role IS
  'Optional domain hint: creator | assigner | executor | reviewer | supervisor — for Message routing from comments/activity.';
