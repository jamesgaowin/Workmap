-- Auto workflow (task_blueprints.preferences.workflow_state_control = 'auto'):
-- When task is in planning phase, assignee is set, and planned start is absent or already
-- passed (planned_start_on <= now()), transition to the blueprint's first Doing state
-- without a user button. Writes task_workflow_history (actor_user_id NULL).
--
-- Delivery:
-- 1) AFTER trigger on tasks (assignee / planned_start_on / workflow_state_id)
-- 2) internal_batch_auto_planning_to_doing() for periodic runs (clock crossing start time)
-- Optional: pg_cron schedule below (skipped when extension missing).

BEGIN;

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

  IF coalesce(bp.preferences->>'workflow_state_control', 'manual') <> 'auto' THEN
    RETURN;
  END IF;

  SELECT * INTO ws_curr FROM public.task_workflow_status WHERE id = r.workflow_state_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  in_planning :=
    (ws_curr.canonical_phase_anchor IS NOT NULL AND ws_curr.canonical_phase_anchor = 'planning'::public.task_canonical_phase)
    OR (ws_curr.canonical_phase_anchor IS NULL AND ws_curr.internal_code = 'planning');

  IF NOT in_planning THEN
    RETURN;
  END IF;

  IF r.planned_start_on IS NOT NULL AND r.planned_start_on > now() THEN
    RETURN;
  END IF;

  SELECT d.id INTO next_doing_id
  FROM public.task_workflow_status d
  WHERE d.blueprint_id = r.blueprint_id
    AND (
      (d.canonical_phase_anchor IS NOT NULL AND d.canonical_phase_anchor = 'doing'::public.task_canonical_phase)
      OR (d.canonical_phase_anchor IS NULL AND d.internal_code = 'doing')
    )
  ORDER BY d.list_position ASC, d.id ASC
  LIMIT 1;

  IF next_doing_id IS NULL OR next_doing_id = r.workflow_state_id THEN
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

CREATE OR REPLACE FUNCTION public.trg_tasks_try_auto_planning_to_doing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.internal_try_auto_planning_to_doing_for_task(NEW.id);
  ELSE
    IF NEW.assignee_user_id IS DISTINCT FROM OLD.assignee_user_id
       OR NEW.planned_start_on IS DISTINCT FROM OLD.planned_start_on
       OR NEW.workflow_state_id IS DISTINCT FROM OLD.workflow_state_id
    THEN
      PERFORM public.internal_try_auto_planning_to_doing_for_task(NEW.id);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_tasks_try_auto_planning_to_doing ON public.tasks;
CREATE TRIGGER trg_tasks_try_auto_planning_to_doing
  AFTER INSERT OR UPDATE OF assignee_user_id, planned_start_on, workflow_state_id
  ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_tasks_try_auto_planning_to_doing();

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
        AND (
          (d.canonical_phase_anchor IS NOT NULL AND d.canonical_phase_anchor = 'doing'::public.task_canonical_phase)
          OR (d.canonical_phase_anchor IS NULL AND d.internal_code = 'doing')
        )
      ORDER BY d.list_position ASC, d.id ASC
      LIMIT 1
    ) dng ON TRUE
    WHERE t.deleted_at IS NULL
      AND t.assignee_user_id IS NOT NULL
      AND coalesce(bp.preferences->>'workflow_state_control', 'manual') = 'auto'
      AND (
        (ws.canonical_phase_anchor IS NOT NULL AND ws.canonical_phase_anchor = 'planning'::public.task_canonical_phase)
        OR (ws.canonical_phase_anchor IS NULL AND ws.internal_code = 'planning')
      )
      AND (t.planned_start_on IS NULL OR t.planned_start_on <= now())
      AND dng.did IS NOT NULL
      AND dng.did <> t.workflow_state_id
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

REVOKE EXECUTE ON FUNCTION public.internal_try_auto_planning_to_doing_for_task(uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.internal_batch_auto_planning_to_doing() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.internal_try_auto_planning_to_doing_for_task(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.internal_try_auto_planning_to_doing_for_task(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.internal_batch_auto_planning_to_doing() TO service_role;

COMMENT ON FUNCTION public.internal_try_auto_planning_to_doing_for_task(uuid) IS
  'Auto (workflow_state_control=auto): planning→doing when assignee set and start absent or past.';
COMMENT ON FUNCTION public.internal_batch_auto_planning_to_doing() IS
  'Batch scan for auto planning→doing (use with pg_cron when planned_start_on crosses now()).';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(j.jobid)
    FROM cron.job AS j
    WHERE j.jobname = 'task_auto_planning_to_doing';

    PERFORM cron.schedule(
      'task_auto_planning_to_doing',
      '*/5 * * * *',
      $cron$SELECT public.internal_batch_auto_planning_to_doing()$cron$
    );
  END IF;
EXCEPTION
  WHEN undefined_table THEN
    NULL;
  WHEN undefined_object THEN
    NULL;
END;
$$;

COMMIT;
