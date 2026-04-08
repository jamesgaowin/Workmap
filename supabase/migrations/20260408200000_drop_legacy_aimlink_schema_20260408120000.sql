-- Tear down objects created by legacy migration:
--   20260408120000_aimlink_workspace_project_task_platform.sql
-- Run BEFORE 20260408210000_aimlink_domain_schema.sql when upgrading a DB that applied the legacy file.
-- Safe to run on empty DB (all IF EXISTS).

-- Auth hook from legacy schema (new schema uses trg_auth_user_profile)
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

-- Dependent tables first is unnecessary if CASCADE; single batch is OK in PG 14+.
DROP TABLE IF EXISTS
  public.task_comment_mentions,
  public.task_comments,
  public.task_file_links,
  public.ant_files,
  public.task_activity_log,
  public.task_status_history,
  public.task_dependencies,
  public.tasks,
  public.task_status_transitions,
  public.task_status_definitions,
  public.project_task_types,
  public.task_types,
  public.project_members,
  public.projects,
  public.project_status_definitions,
  public.custom_field_values,
  public.custom_field_definitions,
  public.todo_items,
  public.notifications,
  public.mp_message_outbox,
  public.mp_realtime_outbox,
  public.oauth_external_accounts,
  public.user_spaces,
  public.spaces,
  public.profiles
CASCADE;

-- Legacy SECURITY DEFINER helpers (names from old migration)
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;
DROP FUNCTION IF EXISTS public.spaces_after_insert_add_owner() CASCADE;
DROP FUNCTION IF EXISTS public.projects_after_insert_add_creator_member() CASCADE;
DROP FUNCTION IF EXISTS public.user_is_space_member(uuid) CASCADE;
DROP FUNCTION IF EXISTS public.user_can_access_project(uuid) CASCADE;
DROP FUNCTION IF EXISTS public.set_updated_at() CASCADE;

DROP TYPE IF EXISTS public.app_entity_scope CASCADE;
DROP TYPE IF EXISTS public.task_dependency_kind CASCADE;
DROP TYPE IF EXISTS public.todo_source_kind CASCADE;
