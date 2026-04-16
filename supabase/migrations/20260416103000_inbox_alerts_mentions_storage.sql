-- Personal inbox + in-app alerts from task assignee/confirmer changes; mentions; Storage bucket policies.
-- Completes retained v2 flows: To-do center, Messages bell, project Files uploads.

-- ---------------------------------------------------------------------------
-- Inbox + alerts (SECURITY DEFINER; bypass RLS for cross-user rows)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.internal_upsert_task_role_inbox(
  p_workspace_id uuid,
  p_project_id uuid,
  p_task_id uuid,
  p_headline text,
  p_created_by uuid,
  p_deleted_at timestamptz,
  p_role text,
  p_old_uid uuid,
  p_new_uid uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  subj text;
BEGIN
  SET LOCAL row_security = off;

  IF p_old_uid IS NOT NULL AND (p_old_uid IS DISTINCT FROM p_new_uid) THEN
    DELETE FROM public.personal_inbox_items
    WHERE linked_task_id = p_task_id
      AND owner_user_id = p_old_uid
      AND COALESCE(extra->>'inbox_role', '') = p_role
      AND progress IN ('pending', 'in_progress');
  END IF;

  IF p_deleted_at IS NOT NULL OR p_new_uid IS NULL THEN
    RETURN;
  END IF;

  IF p_role = 'assignee' THEN
    subj := 'Responsible: ' || left(coalesce(p_headline, ''), 400);
  ELSE
    subj := 'Confirm: ' || left(coalesce(p_headline, ''), 400);
  END IF;

  INSERT INTO public.personal_inbox_items (
    workspace_id,
    owner_user_id,
    subject,
    origin_kind,
    linked_task_id,
    linked_project_id,
    progress,
    extra,
    created_by_user_id
  )
  VALUES (
    p_workspace_id,
    p_new_uid,
    subj,
    'task',
    p_task_id,
    p_project_id,
    'pending',
    jsonb_build_object('inbox_role', p_role),
    p_created_by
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
    p_new_uid,
    p_workspace_id,
    'task',
    CASE
      WHEN p_role = 'assignee' THEN 'You were assigned a task'
      ELSE 'You were set as confirmer'
    END,
    subj,
    'task',
    p_task_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.internal_upsert_task_role_inbox(
  uuid, uuid, uuid, text, uuid, timestamptz, text, uuid, uuid
) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.trg_work_tasks_sync_inbox_alerts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.deleted_at IS NULL THEN
      PERFORM public.internal_upsert_task_role_inbox(
        NEW.workspace_id,
        NEW.project_id,
        NEW.id,
        NEW.headline,
        NEW.created_by_user_id,
        NEW.deleted_at,
        'assignee',
        NULL,
        NEW.assignee_user_id
      );
      PERFORM public.internal_upsert_task_role_inbox(
        NEW.workspace_id,
        NEW.project_id,
        NEW.id,
        NEW.headline,
        NEW.created_by_user_id,
        NEW.deleted_at,
        'confirmer',
        NULL,
        NEW.confirmer_user_id
      );
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
      SET LOCAL row_security = off;
      DELETE FROM public.personal_inbox_items
      WHERE linked_task_id = NEW.id
        AND progress IN ('pending', 'in_progress')
        AND origin_kind = 'task';
      RETURN NEW;
    END IF;

    IF OLD.assignee_user_id IS DISTINCT FROM NEW.assignee_user_id THEN
      PERFORM public.internal_upsert_task_role_inbox(
        NEW.workspace_id,
        NEW.project_id,
        NEW.id,
        NEW.headline,
        NEW.created_by_user_id,
        NEW.deleted_at,
        'assignee',
        OLD.assignee_user_id,
        NEW.assignee_user_id
      );
    END IF;
    IF OLD.confirmer_user_id IS DISTINCT FROM NEW.confirmer_user_id THEN
      PERFORM public.internal_upsert_task_role_inbox(
        NEW.workspace_id,
        NEW.project_id,
        NEW.id,
        NEW.headline,
        NEW.created_by_user_id,
        NEW.deleted_at,
        'confirmer',
        OLD.confirmer_user_id,
        NEW.confirmer_user_id
      );
    END IF;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_work_tasks_inbox_alerts ON public.work_tasks;
CREATE TRIGGER trg_work_tasks_inbox_alerts
  AFTER INSERT OR UPDATE OF assignee_user_id, confirmer_user_id, deleted_at ON public.work_tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_work_tasks_sync_inbox_alerts();

-- One-time backfill: open inbox rows for existing tasks (no duplicate alerts)
INSERT INTO public.personal_inbox_items (
  workspace_id,
  owner_user_id,
  subject,
  origin_kind,
  linked_task_id,
  linked_project_id,
  progress,
  extra,
  created_by_user_id
)
SELECT
  w.workspace_id,
  w.assignee_user_id,
  'Responsible: ' || left(w.headline, 400),
  'task',
  w.id,
  w.project_id,
  'pending',
  jsonb_build_object('inbox_role', 'assignee'),
  w.created_by_user_id
FROM public.work_tasks w
WHERE w.deleted_at IS NULL
  AND w.assignee_user_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.personal_inbox_items i
    WHERE i.linked_task_id = w.id
      AND i.owner_user_id = w.assignee_user_id
      AND i.origin_kind = 'task'
      AND COALESCE(i.extra->>'inbox_role', '') = 'assignee'
      AND i.progress IN ('pending', 'in_progress')
  );

INSERT INTO public.personal_inbox_items (
  workspace_id,
  owner_user_id,
  subject,
  origin_kind,
  linked_task_id,
  linked_project_id,
  progress,
  extra,
  created_by_user_id
)
SELECT
  w.workspace_id,
  w.confirmer_user_id,
  'Confirm: ' || left(w.headline, 400),
  'task',
  w.id,
  w.project_id,
  'pending',
  jsonb_build_object('inbox_role', 'confirmer'),
  w.created_by_user_id
FROM public.work_tasks w
WHERE w.deleted_at IS NULL
  AND w.confirmer_user_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.personal_inbox_items i
    WHERE i.linked_task_id = w.id
      AND i.owner_user_id = w.confirmer_user_id
      AND i.origin_kind = 'task'
      AND COALESCE(i.extra->>'inbox_role', '') = 'confirmer'
      AND i.progress IN ('pending', 'in_progress')
  );

-- ---------------------------------------------------------------------------
-- @mention → inbox + alert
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
  JOIN public.work_tasks t ON t.id = m.task_id
  WHERE m.id = NEW.message_id;

  IF th IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM public.work_tasks WHERE id = th AND deleted_at IS NOT NULL) THEN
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

DROP TRIGGER IF EXISTS trg_inbox_thread_mention ON public.task_thread_mentions;
CREATE TRIGGER trg_inbox_thread_mention
  AFTER INSERT ON public.task_thread_mentions
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_inbox_after_thread_mention();

-- ---------------------------------------------------------------------------
-- Storage: private bucket + workspace-scoped object paths (first segment = workspace_id)
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('aimlink-files', 'aimlink-files', false, 52428800, NULL)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS aimlink_files_select ON storage.objects;
CREATE POLICY aimlink_files_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'aimlink-files'
    AND split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_workspace_participant(split_part(name, '/', 1)::uuid)
  );

DROP POLICY IF EXISTS aimlink_files_insert ON storage.objects;
CREATE POLICY aimlink_files_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'aimlink-files'
    AND split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_workspace_participant(split_part(name, '/', 1)::uuid)
  );

DROP POLICY IF EXISTS aimlink_files_update ON storage.objects;
CREATE POLICY aimlink_files_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'aimlink-files'
    AND split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_workspace_participant(split_part(name, '/', 1)::uuid)
  )
  WITH CHECK (
    bucket_id = 'aimlink-files'
    AND split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_workspace_participant(split_part(name, '/', 1)::uuid)
  );

DROP POLICY IF EXISTS aimlink_files_delete ON storage.objects;
CREATE POLICY aimlink_files_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'aimlink-files'
    AND split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND public.is_workspace_participant(split_part(name, '/', 1)::uuid)
  );

-- ---------------------------------------------------------------------------
-- project_asset_links: allow participants to soft-delete links (recycle flow)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS project_asset_links_policy ON public.project_asset_links;

CREATE POLICY project_asset_links_participant_select ON public.project_asset_links
  FOR SELECT TO authenticated
  USING (
    public.may_open_project(project_id)
    AND EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_id
        AND (
          p.deleted_at IS NULL
          OR public.is_workspace_admin(project_asset_links.workspace_id)
        )
    )
    AND (
      deleted_at IS NULL
      OR public.is_workspace_admin(workspace_id)
    )
  );

CREATE POLICY project_asset_links_participant_insert ON public.project_asset_links
  FOR INSERT TO authenticated
  WITH CHECK (
    public.may_open_project(project_id)
    AND deleted_at IS NULL
  );

CREATE POLICY project_asset_links_participant_update ON public.project_asset_links
  FOR UPDATE TO authenticated
  USING (public.may_open_project(project_id))
  WITH CHECK (public.may_open_project(project_id));
