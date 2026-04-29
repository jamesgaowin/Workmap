-- Task detail information model (checklist item owner → reviewer; thread scope for outcomes vs discussion).

BEGIN;

-- Checklist row can designate a responsible user; when set, task reviewer (confirmer) follows (last non-null wins).
ALTER TABLE public.task_checklist_items
  ADD COLUMN IF NOT EXISTS assignee_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;

COMMENT ON COLUMN public.task_checklist_items.assignee_user_id IS
  'Optional owner of this check item; when set, parent task confirmer_user_id is synced (see trigger).';

CREATE OR REPLACE FUNCTION public.task_checklist_sync_task_confirmer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.assignee_user_id IS NOT NULL THEN
    SET LOCAL row_security = off;
    UPDATE public.tasks
    SET confirmer_user_id = NEW.assignee_user_id,
        updated_at = now()
    WHERE id = NEW.task_id;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.task_checklist_sync_task_confirmer() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_task_checklist_sync_confirmer ON public.task_checklist_items;
CREATE TRIGGER trg_task_checklist_sync_confirmer
  AFTER INSERT OR UPDATE OF assignee_user_id ON public.task_checklist_items
  FOR EACH ROW
  EXECUTE FUNCTION public.task_checklist_sync_task_confirmer();

-- Split human thread: general discussion vs workflow-facing notes (assign / complete / review commentary).
ALTER TABLE public.task_thread_messages
  ADD COLUMN IF NOT EXISTS message_scope text NOT NULL DEFAULT 'discussion';

ALTER TABLE public.task_thread_messages
  DROP CONSTRAINT IF EXISTS task_thread_messages_message_scope_check;

ALTER TABLE public.task_thread_messages
  ADD CONSTRAINT task_thread_messages_message_scope_check
  CHECK (message_scope IN ('discussion', 'workflow_outcome'));

COMMENT ON COLUMN public.task_thread_messages.message_scope IS
  'discussion = task log / chat; workflow_outcome = substantive commentary in the workflow (also shown under Task outcomes).';

-- Policies still referenced legacy table name in SQL text; ensure they resolve after work_tasks → tasks rename.
DROP POLICY IF EXISTS task_checklist_items_rw ON public.task_checklist_items;
CREATE POLICY task_checklist_items_rw ON public.task_checklist_items
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_id
        AND public.may_open_project(t.project_id)
    )
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND EXISTS (
      SELECT 1 FROM public.tasks t
      WHERE t.id = task_id
        AND public.may_open_project(t.project_id)
    )
  );

COMMIT;
