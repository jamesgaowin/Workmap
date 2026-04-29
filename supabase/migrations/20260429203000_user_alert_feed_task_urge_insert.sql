-- Allow workspace participants to notify another member on a task they can open (Urge / peer alerts).
-- Existing policy user_alert_rw only allows recipient = auth.uid(); this adds INSERT for recipient <> self.

DROP POLICY IF EXISTS user_alert_task_peer_insert ON public.user_alert_feed;
CREATE POLICY user_alert_task_peer_insert ON public.user_alert_feed
  FOR INSERT TO authenticated
  WITH CHECK (
    category = 'task_urge'
    AND workspace_id IS NOT NULL
    AND about_kind = 'task'
    AND about_id IS NOT NULL
    AND recipient_user_id IS DISTINCT FROM auth.uid()
    AND public.is_workspace_participant(workspace_id)
    AND EXISTS (
      SELECT 1
      FROM public.tasks t
      WHERE t.id = about_id
        AND t.workspace_id = user_alert_feed.workspace_id
        AND t.deleted_at IS NULL
        AND public.may_open_project(t.project_id)
    )
    AND EXISTS (
      SELECT 1
      FROM public.workspace_memberships wm
      WHERE wm.workspace_id = user_alert_feed.workspace_id
        AND wm.member_user_id = recipient_user_id
    )
  );

COMMENT ON POLICY user_alert_task_peer_insert ON public.user_alert_feed IS
  'Peer task notifications (e.g. Urge executor/reviewer): sender must open the task; recipient must be in the same workspace.';
