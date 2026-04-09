-- SECURITY DEFINER still evaluates RLS with the *session* role; inserts inside the RPC
-- can fail with "new row violates row-level security policy for table workspaces".
-- Temporarily disable row security for this transaction so the trusted RPC can create
-- the tenant row as postgres (creator id still forced from auth.uid()).

CREATE OR REPLACE FUNCTION public.create_personal_workspace()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ws_id uuid;
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SET LOCAL row_security = off;

  INSERT INTO public.workspaces (name, created_by_user_id)
  VALUES ('My workspace', uid)
  RETURNING id INTO ws_id;

  RETURN ws_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_personal_workspace() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_personal_workspace() TO authenticated;

COMMENT ON FUNCTION public.create_personal_workspace() IS
  'Creates a personal workspace for the current user; RLS bypassed inside RPC only; triggers add owner + default blueprint.';
