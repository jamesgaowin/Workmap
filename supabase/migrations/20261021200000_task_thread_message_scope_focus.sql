-- Focus timer notes are their own thread type, not discussion posts.

BEGIN;

ALTER TABLE public.task_thread_messages
  DROP CONSTRAINT IF EXISTS task_thread_messages_message_scope_check;

ALTER TABLE public.task_thread_messages
  ADD CONSTRAINT task_thread_messages_message_scope_check
  CHECK (message_scope IN ('discussion', 'workflow_outcome', 'focus'));

COMMENT ON COLUMN public.task_thread_messages.message_scope IS
  'discussion = task log / chat; workflow_outcome = workflow commentary; focus = focus-timer note.';

UPDATE public.task_thread_messages
SET message_scope = 'focus'
WHERE message_scope = 'discussion'
  AND content LIKE '[Focus]%';

CREATE OR REPLACE FUNCTION public.trg_timeline_after_task_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pid uuid;
BEGIN
  IF NEW.message_scope = 'focus' THEN
    RETURN NEW;
  END IF;

  SELECT t.project_id INTO pid FROM public.tasks t WHERE t.id = NEW.task_id;
  PERFORM public.internal_append_timeline(
    NEW.workspace_id,
    pid,
    NEW.task_id,
    NEW.author_user_id,
    'task.discussion',
    'New discussion message on task',
    jsonb_build_object('message_id', NEW.id)
  );
  RETURN NEW;
END;
$$;

COMMIT;
