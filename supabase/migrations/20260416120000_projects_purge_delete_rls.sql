-- Hard-delete (purge) is only for rows already soft-deleted; workspace admins only.
-- Live projects are retired via soft delete (deleted_at), not SQL DELETE.

DROP POLICY IF EXISTS projects_delete ON public.projects;
CREATE POLICY projects_delete ON public.projects
  FOR DELETE TO authenticated
  USING (
    deleted_at IS NOT NULL
    AND public.is_workspace_admin(workspace_id)
  );
