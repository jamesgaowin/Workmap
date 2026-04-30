-- Task types settings: show creator on workspace task blueprint list
ALTER TABLE public.task_blueprints
  ADD COLUMN IF NOT EXISTS created_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_task_blueprints_created_by_user
  ON public.task_blueprints (created_by_user_id);

COMMENT ON COLUMN public.task_blueprints.created_by_user_id IS
  'Auth user who created this blueprint; NULL for legacy rows or trigger-seeded types.';
