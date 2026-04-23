-- Fix potential "column reference workspace_id is ambiguous" in invitation RLS expressions
-- by fully qualifying table columns in policy predicates.

DROP POLICY IF EXISTS workspace_invitations_select ON public.workspace_invitations;

CREATE POLICY workspace_invitations_select ON public.workspace_invitations
  FOR SELECT TO authenticated
  USING (
    public.is_workspace_admin(public.workspace_invitations.workspace_id)
    OR public.workspace_invitations.invited_by_user_id = auth.uid()
    OR lower(public.workspace_invitations.invited_email) = lower(
      coalesce(
        (SELECT u.email FROM auth.users u WHERE u.id = auth.uid()),
        ''
      )
    )
  );
