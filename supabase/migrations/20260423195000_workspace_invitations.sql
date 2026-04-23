-- Workspace member invitations (Vouchap-style flow):
-- - Admin/owner creates invitation in Members settings.
-- - Invitee signs up / signs in with invited email.
-- - Invitee handles pending invitations: accept / decline / deal later.

CREATE TABLE IF NOT EXISTS public.workspace_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  invited_email text NOT NULL,
  invited_role text NOT NULL DEFAULT 'member'
    CHECK (invited_role IN ('admin', 'member', 'guest')),
  invited_by_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  invitation_token text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  accepted_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  accepted_at timestamptz,
  declined_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_workspace_invitations_ws_status
  ON public.workspace_invitations (workspace_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_workspace_invitations_email_status
  ON public.workspace_invitations ((lower(invited_email)), status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_workspace_invitation_pending_per_email
  ON public.workspace_invitations (workspace_id, (lower(invited_email)))
  WHERE status = 'pending';

DROP TRIGGER IF EXISTS trg_workspace_invitations_touch ON public.workspace_invitations;
CREATE TRIGGER trg_workspace_invitations_touch
  BEFORE UPDATE ON public.workspace_invitations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.workspace_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS workspace_invitations_select ON public.workspace_invitations;
CREATE POLICY workspace_invitations_select ON public.workspace_invitations
  FOR SELECT TO authenticated
  USING (
    public.is_workspace_admin(workspace_id)
    OR invited_by_user_id = auth.uid()
    OR lower(invited_email) = lower(coalesce((SELECT u.email FROM auth.users u WHERE u.id = auth.uid()), ''))
  );

CREATE OR REPLACE FUNCTION public._normalize_email(p_email text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT lower(trim(both FROM coalesce(p_email, '')));
$$;

CREATE OR REPLACE FUNCTION public._ensure_invitation_token()
RETURNS text
LANGUAGE plpgsql
VOLATILE
AS $$
DECLARE
  token text;
BEGIN
  LOOP
    token := replace(gen_random_uuid()::text, '-', '') || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4);
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.workspace_invitations i WHERE i.invitation_token = token
    );
  END LOOP;
  RETURN token;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_workspace_invitation(
  p_workspace_id uuid,
  p_invited_email text,
  p_invited_role text DEFAULT 'member',
  p_expires_in_hours int DEFAULT 168
)
RETURNS TABLE (
  invitation_id uuid,
  invitation_token text,
  invited_email text,
  invited_role text,
  status text,
  expires_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  norm_email text := public._normalize_email(p_invited_email);
  role_val text := lower(trim(both FROM coalesce(p_invited_role, 'member')));
  ttl_hours int := greatest(coalesce(p_expires_in_hours, 168), 1);
  inv public.workspace_invitations%ROWTYPE;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_workspace_id IS NULL THEN
    RAISE EXCEPTION 'workspace_id is required';
  END IF;
  IF norm_email = '' THEN
    RAISE EXCEPTION 'invited_email is required';
  END IF;
  IF role_val NOT IN ('admin', 'member', 'guest') THEN
    RAISE EXCEPTION 'invited_role must be admin/member/guest';
  END IF;
  IF NOT public.is_workspace_admin(p_workspace_id) THEN
    RAISE EXCEPTION 'Only workspace owner/admin can invite members';
  END IF;

  SET LOCAL row_security = off;

  SELECT *
  INTO inv
  FROM public.workspace_invitations i
  WHERE i.workspace_id = p_workspace_id
    AND lower(i.invited_email) = norm_email
    AND i.status = 'pending'
  ORDER BY i.created_at DESC
  LIMIT 1;

  IF inv.id IS NOT NULL THEN
    UPDATE public.workspace_invitations i
    SET
      invited_role = role_val,
      invited_by_user_id = uid,
      invitation_token = public._ensure_invitation_token(),
      expires_at = now() + make_interval(hours => ttl_hours),
      accepted_by_user_id = NULL,
      accepted_at = NULL,
      declined_at = NULL,
      cancelled_at = NULL
    WHERE i.id = inv.id
    RETURNING * INTO inv;
  ELSE
    INSERT INTO public.workspace_invitations (
      workspace_id,
      invited_email,
      invited_role,
      invited_by_user_id,
      invitation_token,
      status,
      expires_at
    )
    VALUES (
      p_workspace_id,
      norm_email,
      role_val,
      uid,
      public._ensure_invitation_token(),
      'pending',
      now() + make_interval(hours => ttl_hours)
    )
    RETURNING * INTO inv;
  END IF;

  RETURN QUERY
  SELECT inv.id, inv.invitation_token, inv.invited_email, inv.invited_role, inv.status, inv.expires_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_workspace_invitations(
  p_workspace_id uuid,
  p_limit int DEFAULT 200
)
RETURNS TABLE (
  id uuid,
  workspace_id uuid,
  invited_email text,
  invited_role text,
  invited_by_user_id uuid,
  invited_by_name text,
  invitation_token text,
  status text,
  expires_at timestamptz,
  accepted_by_user_id uuid,
  accepted_at timestamptz,
  declined_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lim int := least(greatest(coalesce(p_limit, 200), 1), 500);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NOT public.is_workspace_admin(p_workspace_id) THEN
    RAISE EXCEPTION 'Only workspace owner/admin can list invitations';
  END IF;

  SET LOCAL row_security = off;

  RETURN QUERY
  SELECT
    i.id,
    i.workspace_id,
    i.invited_email,
    i.invited_role,
    i.invited_by_user_id,
    up.full_name AS invited_by_name,
    i.invitation_token,
    CASE
      WHEN i.status = 'pending' AND i.expires_at < now() THEN 'expired'
      ELSE i.status
    END AS status,
    i.expires_at,
    i.accepted_by_user_id,
    i.accepted_at,
    i.declined_at,
    i.cancelled_at,
    i.created_at
  FROM public.workspace_invitations i
  LEFT JOIN public.user_profiles up ON up.id = i.invited_by_user_id
  WHERE i.workspace_id = p_workspace_id
  ORDER BY i.created_at DESC
  LIMIT lim;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_my_pending_workspace_invitations()
RETURNS TABLE (
  id uuid,
  workspace_id uuid,
  workspace_name text,
  invited_email text,
  invited_role text,
  invited_by_user_id uuid,
  invited_by_name text,
  invitation_token text,
  status text,
  expires_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  current_email text;
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT lower(u.email) INTO current_email
  FROM auth.users u
  WHERE u.id = uid;

  IF coalesce(current_email, '') = '' THEN
    RAISE EXCEPTION 'Current account has no email';
  END IF;

  SET LOCAL row_security = off;

  RETURN QUERY
  SELECT
    i.id,
    i.workspace_id,
    w.name AS workspace_name,
    i.invited_email,
    i.invited_role,
    i.invited_by_user_id,
    up.full_name AS invited_by_name,
    i.invitation_token,
    i.status,
    i.expires_at,
    i.created_at
  FROM public.workspace_invitations i
  JOIN public.workspaces w ON w.id = i.workspace_id
  LEFT JOIN public.user_profiles up ON up.id = i.invited_by_user_id
  WHERE lower(i.invited_email) = current_email
    AND i.status = 'pending'
    AND i.expires_at >= now()
  ORDER BY i.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_workspace_invitation_by_token(
  p_token text
)
RETURNS TABLE (
  id uuid,
  workspace_id uuid,
  workspace_name text,
  invited_email text,
  invited_role text,
  invited_by_user_id uuid,
  invited_by_name text,
  status text,
  expires_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid uuid := auth.uid();
  token_val text := trim(both FROM coalesce(p_token, ''));
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF token_val = '' THEN
    RAISE EXCEPTION 'Invitation token is required';
  END IF;

  SET LOCAL row_security = off;

  RETURN QUERY
  SELECT
    i.id,
    i.workspace_id,
    w.name AS workspace_name,
    i.invited_email,
    i.invited_role,
    i.invited_by_user_id,
    up.full_name AS invited_by_name,
    CASE
      WHEN i.status = 'pending' AND i.expires_at < now() THEN 'expired'
      ELSE i.status
    END AS status,
    i.expires_at,
    i.created_at
  FROM public.workspace_invitations i
  JOIN public.workspaces w ON w.id = i.workspace_id
  LEFT JOIN public.user_profiles up ON up.id = i.invited_by_user_id
  WHERE i.invitation_token = token_val
  LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_workspace_invitation(
  p_invitation_id uuid
)
RETURNS TABLE (
  invitation_id uuid,
  workspace_id uuid,
  membership_role text,
  status text
)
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
    UPDATE public.workspace_invitations
    SET status = 'expired'
    WHERE id = inv.id;
    RAISE EXCEPTION 'Invitation has expired';
  END IF;

  INSERT INTO public.workspace_memberships (workspace_id, member_user_id, access_role, invited_by_user_id)
  VALUES (inv.workspace_id, uid, inv.invited_role, inv.invited_by_user_id)
  ON CONFLICT (workspace_id, member_user_id) DO NOTHING;

  UPDATE public.workspace_invitations i
  SET
    status = 'accepted',
    accepted_by_user_id = uid,
    accepted_at = now()
  WHERE i.id = inv.id;

  RETURN QUERY
  SELECT inv.id, inv.workspace_id, inv.invited_role, 'accepted'::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.decline_workspace_invitation(
  p_invitation_id uuid
)
RETURNS TABLE (
  invitation_id uuid,
  status text
)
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
    UPDATE public.workspace_invitations
    SET status = 'expired'
    WHERE id = inv.id;
    RAISE EXCEPTION 'Invitation has expired';
  END IF;

  UPDATE public.workspace_invitations i
  SET
    status = 'declined',
    declined_at = now()
  WHERE i.id = inv.id;

  RETURN QUERY
  SELECT inv.id, 'declined'::text;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_workspace_invitation(
  p_invitation_id uuid
)
RETURNS TABLE (
  invitation_id uuid,
  status text
)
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

  UPDATE public.workspace_invitations i
  SET
    status = 'cancelled',
    cancelled_at = now()
  WHERE i.id = inv.id;

  RETURN QUERY
  SELECT inv.id, 'cancelled'::text;
END;
$$;

REVOKE ALL ON FUNCTION public.create_workspace_invitation(uuid, text, text, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.list_workspace_invitations(uuid, int) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_pending_workspace_invitations() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_workspace_invitation_by_token(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.accept_workspace_invitation(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.decline_workspace_invitation(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_workspace_invitation(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_workspace_invitation(uuid, text, text, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_workspace_invitations(uuid, int) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_pending_workspace_invitations() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_workspace_invitation_by_token(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_workspace_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decline_workspace_invitation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_workspace_invitation(uuid) TO authenticated;

COMMENT ON TABLE public.workspace_invitations IS
  'Workspace member invitations: created by owner/admin, accepted/declined by invited email account.';
