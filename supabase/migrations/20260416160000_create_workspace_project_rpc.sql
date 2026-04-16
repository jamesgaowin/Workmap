-- Client INSERT into public.projects can still fail when AFTER INSERT triggers hit RLS on
-- dependent tables, or when policies drift. Same pattern as create_personal_workspace().

CREATE OR REPLACE FUNCTION public.create_workspace_project(
  p_workspace_id uuid,
  p_title text,
  p_summary text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  pid uuid;
  uid uuid := auth.uid();
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_title IS NULL OR btrim(p_title) = '' THEN
    RAISE EXCEPTION 'Title is required';
  END IF;
  IF NOT public.is_workspace_participant(p_workspace_id) THEN
    RAISE EXCEPTION 'Not a workspace member';
  END IF;

  SET LOCAL row_security = off;

  INSERT INTO public.projects (
    workspace_id,
    title,
    summary,
    created_by_user_id
  )
  VALUES (
    p_workspace_id,
    btrim(p_title),
    NULLIF(btrim(COALESCE(p_summary, '')), ''),
    uid
  )
  RETURNING id INTO pid;

  RETURN pid;
END;
$$;

REVOKE ALL ON FUNCTION public.create_workspace_project(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_workspace_project(uuid, text, text) TO authenticated;

COMMENT ON FUNCTION public.create_workspace_project(uuid, text, text) IS
  'Creates a project in a workspace for the current user; bypasses RLS inside RPC; triggers seed grants and default list.';
