-- When a task due date changes, align linked personal inbox reminder time so To-do grouping stays consistent.

CREATE OR REPLACE FUNCTION public.trg_work_tasks_sync_inbox_reminds()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.due_on IS NOT DISTINCT FROM OLD.due_on THEN
    RETURN NEW;
  END IF;

  UPDATE public.personal_inbox_items
  SET reminds_at = CASE
    WHEN NEW.due_on IS NULL THEN NULL
    ELSE (NEW.due_on::timestamp AT TIME ZONE 'UTC')
  END,
      updated_at = now()
  WHERE linked_task_id = NEW.id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_work_tasks_sync_inbox_reminds ON public.work_tasks;
CREATE TRIGGER trg_work_tasks_sync_inbox_reminds
  AFTER INSERT OR UPDATE OF due_on ON public.work_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_work_tasks_sync_inbox_reminds();
