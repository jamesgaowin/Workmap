-- Store planned start / due with time (align with mind-map # tokens and WBS).
-- Existing date values become timestamptz at 00:00:00 (UTC) for the calendar day.

ALTER TABLE public.tasks
  ALTER COLUMN planned_start_on TYPE timestamptz USING (
    CASE
      WHEN planned_start_on IS NULL THEN NULL
      ELSE planned_start_on::timestamp AT TIME ZONE 'UTC'
    END
  ),
  ALTER COLUMN due_on TYPE timestamptz USING (
    CASE
      WHEN due_on IS NULL THEN NULL
      ELSE due_on::timestamp AT TIME ZONE 'UTC'
    END
  );

-- Inbox remind time = task due instant (column is now timestamptz).
CREATE OR REPLACE FUNCTION public.trg_tasks_sync_inbox_reminds()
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
  SET reminds_at = NEW.due_on,
      updated_at = now()
  WHERE linked_task_id = NEW.id;

  RETURN NEW;
END;
$$;
