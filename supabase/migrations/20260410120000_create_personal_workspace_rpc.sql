-- RPC for first-time workspace creation: avoids fragile client INSERT under RLS when JWT/session
-- timing leaves auth.uid() unset, and centralizes creator = auth.uid().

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

  -- RLS applies to the session user even inside SECURITY DEFINER; see migration 20260411140000.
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
  'Creates a personal workspace for the current user; triggers add owner membership and default task blueprint.';
