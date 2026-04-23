-- Hotfix: avoid potential PL/pgSQL output-column name ambiguity by
-- redefining invitation action RPCs to RETURNS void.
-- Frontend does not consume return payload for these actions.

DROP FUNCTION IF EXISTS public.accept_workspace_invitation(uuid);
CREATE OR REPLACE FUNCTION public.accept_workspace_invitation(
  p_invitation_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  current_email text;
  inv public.workspace_invitations%ROWTYPE;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_invitation_id IS NULL THEN
    RAISE EXCEPTION 'invitation_id is required';
  END IF;

  SELECT lower(u.email) INTO current_email
  FROM auth.users u
  WHERE u.id = uid;

  IF coalesce(current_email, '') = '' THEN
    RAISE EXCEPTION 'Current account has no email';
  END IF;

  SET LOCAL row_security = off;

  SELECT * INTO inv
  FROM public.workspace_invitations i
  WHERE i.id = p_invitation_id
  LIMIT 1;

  IF inv.id IS NULL THEN
    RAISE EXCEPTION 'Invitation not found';
  END IF;
  IF lower(inv.invited_email) <> current_email THEN
    RAISE EXCEPTION 'Email does not match invitation';
  END IF;
  IF inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Invitation is not pending';
  END IF;
  IF inv.expires_at < now() THEN
    UPDATE public.workspace_invitations wi
    SET status = 'expired'
    WHERE wi.id = inv.id;
    RAISE EXCEPTION 'Invitation has expired';
  END IF;

  INSERT INTO public.workspace_memberships (workspace_id, member_user_id, access_role, invited_by_user_id)
  VALUES (inv.workspace_id, uid, inv.invited_role, inv.invited_by_user_id)
  ON CONFLICT ON CONSTRAINT workspace_memberships_pkey DO NOTHING;

  UPDATE public.workspace_invitations wi
  SET
    status = 'accepted',
    accepted_by_user_id = uid,
    accepted_at = now()
  WHERE wi.id = inv.id;
END;
$$;

DROP FUNCTION IF EXISTS public.decline_workspace_invitation(uuid);
CREATE OR REPLACE FUNCTION public.decline_workspace_invitation(
  p_invitation_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  current_email text;
  inv public.workspace_invitations%ROWTYPE;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_invitation_id IS NULL THEN
    RAISE EXCEPTION 'invitation_id is required';
  END IF;

  SELECT lower(u.email) INTO current_email
  FROM auth.users u
  WHERE u.id = uid;

  IF coalesce(current_email, '') = '' THEN
    RAISE EXCEPTION 'Current account has no email';
  END IF;

  SET LOCAL row_security = off;

  SELECT * INTO inv
  FROM public.workspace_invitations i
  WHERE i.id = p_invitation_id
  LIMIT 1;

  IF inv.id IS NULL THEN
    RAISE EXCEPTION 'Invitation not found';
  END IF;
  IF lower(inv.invited_email) <> current_email THEN
    RAISE EXCEPTION 'Email does not match invitation';
  END IF;
  IF inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Invitation is not pending';
  END IF;

  IF inv.expires_at < now() THEN
    UPDATE public.workspace_invitations wi
    SET status = 'expired'
    WHERE wi.id = inv.id;
    RAISE EXCEPTION 'Invitation has expired';
  END IF;

  UPDATE public.workspace_invitations wi
  SET
    status = 'declined',
    declined_at = now()
  WHERE wi.id = inv.id;
END;
$$;

DROP FUNCTION IF EXISTS public.cancel_workspace_invitation(uuid);
CREATE OR REPLACE FUNCTION public.cancel_workspace_invitation(
  p_invitation_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  inv public.workspace_invitations%ROWTYPE;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_invitation_id IS NULL THEN
    RAISE EXCEPTION 'invitation_id is required';
  END IF;

  SET LOCAL row_security = off;

  SELECT * INTO inv
  FROM public.workspace_invitations i
  WHERE i.id = p_invitation_id
  LIMIT 1;

  IF inv.id IS NULL THEN
    RAISE EXCEPTION 'Invitation not found';
  END IF;
  IF NOT public.is_workspace_admin(inv.workspace_id) THEN
    RAISE EXCEPTION 'Only workspace owner/admin can cancel invitations';
  END IF;
  IF inv.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending invitations can be cancelled';
  END IF;

  UPDATE public.workspace_invitations wi
  SET
    status = 'cancelled',
    cancelled_at = now()
  WHERE wi.id = inv.id;
END;
$$;

REVOKE ALL ON FUNCTION public.accept_workspace_invitation(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.decline_workspace_invitation(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_workspace_invitation(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.accept_workspace_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decline_workspace_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_workspace_invitation(uuid) TO authenticated;
