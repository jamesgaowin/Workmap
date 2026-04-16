-- Project INSERT runs AFTER triggers that seed project_access_grants + project_lists.
-- Those inserts are evaluated with the invoker's RLS (SECURITY DEFINER does not bypass RLS
-- for the session role in Supabase/Postgres). Workspace members who are not owner/admin
-- fail project_grants_insert, the transaction rolls back, and the client often reports
-- RLS failure on public.projects.

CREATE OR REPLACE FUNCTION public.after_project_insert_owner_grant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  SET LOCAL row_security = off;
  INSERT INTO public.project_access_grants (project_id, workspace_id, granted_user_id, access_level)
  VALUES (NEW.id, NEW.workspace_id, NEW.created_by_user_id, 'owner')
  ON CONFLICT (project_id, granted_user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.after_project_insert_default_list()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  SET LOCAL row_security = off;
  INSERT INTO public.project_lists (workspace_id, project_id, title, sort_order, is_default)
  VALUES (NEW.workspace_id, NEW.id, 'General', 0, true);
  RETURN NEW;
END;
$$;

-- Also allow authenticated bootstrap insert matching the trigger (defense in depth if triggers change).
DROP POLICY IF EXISTS project_grants_insert ON public.project_access_grants;
CREATE POLICY project_grants_insert ON public.project_access_grants
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND (
      EXISTS (
        SELECT 1 FROM public.workspace_memberships m
        WHERE m.workspace_id = project_access_grants.workspace_id AND m.member_user_id = auth.uid()
          AND m.access_role IN ('owner', 'admin')
      )
      OR EXISTS (
        SELECT 1 FROM public.project_access_grants g
        WHERE g.project_id = project_access_grants.project_id AND g.granted_user_id = auth.uid()
          AND g.access_level IN ('owner', 'lead')
      )
      OR (
        project_access_grants.granted_user_id = auth.uid()
        AND project_access_grants.access_level = 'owner'
        AND EXISTS (
          SELECT 1 FROM public.projects p
          WHERE p.id = project_access_grants.project_id
            AND p.workspace_id = project_access_grants.workspace_id
            AND p.created_by_user_id = auth.uid()
        )
      )
    )
  );
