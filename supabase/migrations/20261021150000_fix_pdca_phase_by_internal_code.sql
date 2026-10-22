-- Auto planning→doing treated a non-null canonical_phase_anchor as the phase and
-- ignored internal_code. The 2026-04-20 backfill marked the old Open start state
-- as anchor 'doing'; 2026-04-28 renamed that row to internal_code 'planning' and
-- left the anchor. The planner then:
--   * did not see the task as planning
--   * picked that same row as the doing target (lowest list_position with anchor doing)
-- Assignee tasks stayed on Planning, so the drawer showed Take On and never Mark as Done.
--
-- Phase identity is internal_code when it is one of the four PDCA codes.
-- canonical_phase_anchor is only a fallback for a non-canonical code.

BEGIN;

UPDATE public.task_workflow_status
SET canonical_phase_anchor = lower(btrim(internal_code))::public.task_canonical_phase
WHERE lower(btrim(internal_code)) IN ('planning', 'doing', 'checking', 'archived')
  AND (
    canonical_phase_anchor IS NULL
    OR canonical_phase_anchor::text IS DISTINCT FROM lower(btrim(internal_code))
  );

CREATE OR REPLACE FUNCTION public.internal_try_auto_planning_to_doing_for_task(p_task_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.tasks%ROWTYPE;
  ws_curr public.task_workflow_status%ROWTYPE;
  bp public.task_blueprints%ROWTYPE;
  next_doing_id uuid;
  in_planning boolean;
  auto_flow boolean;
  pref_mode text;
  curr_code text;
BEGIN
  SELECT * INTO r FROM public.tasks WHERE id = p_task_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF r.deleted_at IS NOT NULL OR r.assignee_user_id IS NULL THEN
    RETURN;
  END IF;

  SELECT * INTO bp FROM public.task_blueprints WHERE id = r.blueprint_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  pref_mode := bp.preferences->>'workflow_state_control';
  auto_flow :=
    pref_mode = 'auto'
    OR (
      pref_mode IS DISTINCT FROM 'manual'
      AND bp.is_system_blueprint IS TRUE
      AND lower(trim(bp.internal_code)) = ANY (ARRAY['task', 'general']::text[])
    );

  IF NOT auto_flow THEN
    RETURN;
  END IF;

  SELECT * INTO ws_curr FROM public.task_workflow_status WHERE id = r.workflow_state_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  curr_code := lower(btrim(ws_curr.internal_code));
  in_planning :=
    curr_code = 'planning'
    OR (
      curr_code NOT IN ('planning', 'doing', 'checking', 'archived')
      AND ws_curr.canonical_phase_anchor = 'planning'::public.task_canonical_phase
    );

  IF NOT in_planning THEN
    RETURN;
  END IF;

  IF r.planned_start_on IS NOT NULL AND r.planned_start_on > now() THEN
    RETURN;
  END IF;

  SELECT d.id INTO next_doing_id
  FROM public.task_workflow_status d
  WHERE d.blueprint_id = r.blueprint_id
    AND d.id IS DISTINCT FROM r.workflow_state_id
    AND (
      lower(btrim(d.internal_code)) = 'doing'
      OR (
        lower(btrim(d.internal_code)) NOT IN ('planning', 'doing', 'checking', 'archived')
        AND d.canonical_phase_anchor = 'doing'::public.task_canonical_phase
      )
    )
  ORDER BY
    CASE WHEN lower(btrim(d.internal_code)) = 'doing' THEN 0 ELSE 1 END,
    d.list_position ASC,
    d.id ASC
  LIMIT 1;

  IF next_doing_id IS NULL THEN
    RETURN;
  END IF;

  SET LOCAL row_security = off;

  INSERT INTO public.task_workflow_history (
    workspace_id,
    task_id,
    prior_state_id,
    next_state_id,
    actor_user_id,
    note
  )
  VALUES (
    r.workspace_id,
    r.id,
    r.workflow_state_id,
    next_doing_id,
    NULL,
    'Automatic transition to Doing: assignee is set and planned start has passed (or no start time is set).'
  );

  UPDATE public.tasks
  SET workflow_state_id = next_doing_id
  WHERE id = r.id
    AND workflow_state_id = r.workflow_state_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.internal_batch_auto_planning_to_doing()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n integer := 0;
BEGIN
  SET LOCAL row_security = off;

  WITH cand AS (
    SELECT
      t.id AS task_id,
      t.workspace_id,
      t.workflow_state_id AS prior_id,
      dng.did AS next_id
    FROM public.tasks t
    INNER JOIN public.task_blueprints bp ON bp.id = t.blueprint_id
    INNER JOIN public.task_workflow_status ws ON ws.id = t.workflow_state_id
    INNER JOIN LATERAL (
      SELECT d.id AS did
      FROM public.task_workflow_status d
      WHERE d.blueprint_id = t.blueprint_id
        AND d.id IS DISTINCT FROM t.workflow_state_id
        AND (
          lower(btrim(d.internal_code)) = 'doing'
          OR (
            lower(btrim(d.internal_code)) NOT IN ('planning', 'doing', 'checking', 'archived')
            AND d.canonical_phase_anchor = 'doing'::public.task_canonical_phase
          )
        )
      ORDER BY
        CASE WHEN lower(btrim(d.internal_code)) = 'doing' THEN 0 ELSE 1 END,
        d.list_position ASC,
        d.id ASC
      LIMIT 1
    ) dng ON TRUE
    WHERE t.deleted_at IS NULL
      AND t.assignee_user_id IS NOT NULL
      AND (
        bp.preferences->>'workflow_state_control' = 'auto'
        OR (
          bp.preferences->>'workflow_state_control' IS DISTINCT FROM 'manual'
          AND bp.is_system_blueprint IS TRUE
          AND lower(trim(bp.internal_code)) = ANY (ARRAY['task', 'general']::text[])
        )
      )
      AND (
        lower(btrim(ws.internal_code)) = 'planning'
        OR (
          lower(btrim(ws.internal_code)) NOT IN ('planning', 'doing', 'checking', 'archived')
          AND ws.canonical_phase_anchor = 'planning'::public.task_canonical_phase
        )
      )
      AND (t.planned_start_on IS NULL OR t.planned_start_on <= now())
      AND dng.did IS NOT NULL
  ),
  upd AS (
    UPDATE public.tasks t
    SET workflow_state_id = c.next_id
    FROM cand c
    WHERE t.id = c.task_id
      AND t.workflow_state_id = c.prior_id
    RETURNING t.id, t.workspace_id, c.prior_id, c.next_id
  )
  INSERT INTO public.task_workflow_history (
    workspace_id,
    task_id,
    prior_state_id,
    next_state_id,
    actor_user_id,
    note
  )
  SELECT
    u.workspace_id,
    u.id,
    u.prior_id,
    u.next_id,
    NULL,
    'Automatic transition to Doing: assignee is set and planned start has passed (or no start time is set).'
  FROM upd u;

  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

COMMENT ON FUNCTION public.internal_try_auto_planning_to_doing_for_task(uuid) IS
  'Auto: planning→doing when assignee set and start absent or past. Phase is task_workflow_status.internal_code (canonical_phase_anchor only if internal_code is not a PDCA code). Applies when workflow_state_control=auto, or system Task blueprint (task|general) unless preferences explicitly set workflow_state_control to manual.';

COMMENT ON FUNCTION public.internal_batch_auto_planning_to_doing() IS
  'Batch scan for planning→doing (pg_cron): same eligibility as internal_try_auto_planning_to_doing_for_task. Phase match uses internal_code.';

DO $$
DECLARE
  n integer;
BEGIN
  n := public.internal_batch_auto_planning_to_doing();
  RAISE NOTICE 'internal_batch_auto_planning_to_doing (phase by internal_code): % row(s)', n;
END;
$$;

COMMIT;
