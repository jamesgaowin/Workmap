-- After `work_tasks` → `tasks` rename, function bodies and some RLS expressions still referenced `public.work_tasks`
-- (runtime error: relation "public.work_tasks" does not exist). Recreate affected functions and policies.

BEGIN;

-- ---------------------------------------------------------------------------
-- Triggers: discussion → timeline
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_timeline_after_task_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pid uuid;
BEGIN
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

-- ---------------------------------------------------------------------------
-- Triggers: @mention → inbox (still used when posting with mentions)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_inbox_after_thread_mention()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  th uuid;
  hid text;
  ws uuid;
  pid uuid;
  actor uuid;
BEGIN
  SET LOCAL row_security = off;

  SELECT m.task_id, t.headline, t.workspace_id, t.project_id, m.author_user_id
    INTO th, hid, ws, pid, actor
  FROM public.task_thread_messages m
  JOIN public.tasks t ON t.id = m.task_id
  WHERE m.id = NEW.message_id;

  IF th IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.tasks WHERE id = th AND deleted_at IS NOT NULL) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.personal_inbox_items (
    workspace_id,
    owner_user_id,
    subject,
    note,
    origin_kind,
    linked_task_id,
    linked_project_id,
    related_record_id,
    progress,
    extra,
    created_by_user_id
  )
  VALUES (
    ws,
    NEW.mentioned_user_id,
    'You were mentioned: ' || left(coalesce(hid, ''), 400),
    NULL,
    'mention',
    th,
    pid,
    NEW.message_id,
    'pending',
    jsonb_build_object('message_id', NEW.message_id),
    COALESCE(actor, NEW.mentioned_user_id)
  );

  INSERT INTO public.user_alert_feed (
    recipient_user_id,
    workspace_id,
    category,
    subject,
    detail,
    about_kind,
    about_id
  )
  VALUES (
    NEW.mentioned_user_id,
    ws,
    'mention',
    'You were mentioned in a task',
    left(coalesce(hid, ''), 500),
    'task',
    th
  );

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- RLS: subqueries must use `tasks`, not legacy name
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS precedence_rw ON public.task_precedence_links;
CREATE POLICY precedence_rw ON public.task_precedence_links
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = upstream_task_id))
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = downstream_task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = upstream_task_id))
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = downstream_task_id))
  );

DROP POLICY IF EXISTS workflow_history_rw ON public.task_workflow_history;
CREATE POLICY workflow_history_rw ON public.task_workflow_history
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS change_events_rw ON public.task_change_events;
CREATE POLICY change_events_rw ON public.task_change_events
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS thread_messages_rw ON public.task_thread_messages;
CREATE POLICY thread_messages_rw ON public.task_thread_messages
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS thread_mentions_rw ON public.task_thread_mentions;
CREATE POLICY thread_mentions_rw ON public.task_thread_mentions
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.task_thread_messages msg
      JOIN public.tasks t ON t.id = msg.task_id
      WHERE msg.id = task_thread_mentions.message_id
        AND public.may_open_project(t.project_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.task_thread_messages msg
      JOIN public.tasks t ON t.id = msg.task_id
      WHERE msg.id = task_thread_mentions.message_id
        AND public.may_open_project(t.project_id)
    )
  );

DROP POLICY IF EXISTS task_asset_bindings_rw ON public.task_asset_bindings;
CREATE POLICY task_asset_bindings_rw ON public.task_asset_bindings
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS task_tag_assign_policy ON public.task_tag_assignments;
CREATE POLICY task_tag_assign_policy ON public.task_tag_assignments
  FOR ALL TO authenticated
  USING (
    public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.may_open_project((SELECT t.project_id FROM public.tasks t WHERE t.id = task_id))
  );

COMMIT;
