-- Creating a workspace from the browser runs AFTER INSERT triggers that write
-- workspace_memberships, task_blueprints, task_workflow_* , etc.
-- With Supabase/Postgres, SECURITY DEFINER does not bypass RLS for the session role;
-- those nested INSERTs can fail and abort the whole operation (often reported as
-- workspaces RLS). Same mitigation as create_personal_workspace: SET LOCAL row_security = off
-- inside trusted SECURITY DEFINER bodies.

CREATE OR REPLACE FUNCTION public.after_workspace_insert_owner_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  SET LOCAL row_security = off;
  INSERT INTO public.workspace_memberships (workspace_id, member_user_id, access_role)
  VALUES (NEW.id, NEW.created_by_user_id, 'owner')
  ON CONFLICT (workspace_id, member_user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.after_workspace_insert_default_task_blueprint()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  bp_id uuid;
  st_open uuid;
  st_done uuid;
BEGIN
  SET LOCAL row_security = off;

  IF EXISTS (
    SELECT 1 FROM public.task_blueprints tb
    WHERE tb.workspace_id = NEW.id AND tb.internal_code = 'general'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.task_blueprints (workspace_id, internal_code, title, list_position)
  VALUES (NEW.id, 'general', 'General', 0)
  RETURNING id INTO bp_id;

  INSERT INTO public.task_workflow_states (
    workspace_id, blueprint_id, internal_code, display_label, list_position, is_start_state, is_end_state
  )
  VALUES (NEW.id, bp_id, 'open', 'Open', 0, true, false)
  RETURNING id INTO st_open;

  INSERT INTO public.task_workflow_states (
    workspace_id, blueprint_id, internal_code, display_label, list_position, is_start_state, is_end_state
  )
  VALUES (NEW.id, bp_id, 'done', 'Done', 1, false, true)
  RETURNING id INTO st_done;

  INSERT INTO public.task_workflow_rules (workspace_id, blueprint_id, from_state_id, to_state_id, list_position)
  VALUES (NEW.id, bp_id, st_open, st_done, 0);

  RETURN NEW;
END;
$$;

-- Optional RPC: mirrors create_personal_workspace; Web prefers this over direct insert.
CREATE OR REPLACE FUNCTION public.create_workspace_as_owner(p_display_name text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  ws_id uuid;
  uid uuid := auth.uid();
  name text := trim(both from p_display_name);
BEGIN
  IF uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF name = '' THEN
    RAISE EXCEPTION 'Organization name is required';
  END IF;

  SET LOCAL row_security = off;

  INSERT INTO public.workspaces (name, created_by_user_id)
  VALUES (name, uid)
  RETURNING id INTO ws_id;

  RETURN ws_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_workspace_as_owner(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_workspace_as_owner(text) TO authenticated;

COMMENT ON FUNCTION public.create_workspace_as_owner(text) IS
  'Creates a workspace for the current user; RLS bypassed inside RPC only; triggers add owner + default blueprint.';

-- Allow the workspace creator to insert their own owner row from the client when not using triggers.
DROP POLICY IF EXISTS workspace_memberships_insert ON public.workspace_memberships;
CREATE POLICY workspace_memberships_insert ON public.workspace_memberships
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspace_memberships.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('owner', 'admin')
    )
    OR (
      member_user_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.workspaces w
        WHERE w.id = workspace_memberships.workspace_id
          AND w.created_by_user_id = auth.uid()
      )
    )
  );
