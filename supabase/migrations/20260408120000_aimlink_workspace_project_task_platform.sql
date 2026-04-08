-- aim.link v2 — core data model
-- Domains: multi-space tenancy (Vouchap-compatible), projects, tasks (lifecycle + deps + files),
--          custom fields, workbench todos, notifications & message/outbox hooks, OAuth external links.
-- UI copy in app remains English; SQL comments in English.

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- Generic: updated_at
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (1:1 auth.users)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  display_name text,
  avatar_url text,
  default_space_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_default_space
  ON public.profiles (default_space_id)
  WHERE default_space_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Spaces & membership (align with Vouchap-style user_spaces)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text UNIQUE,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.spaces IS 'Tenant / organization (multi-space), compatible with Vouchap space model.';

DROP TRIGGER IF EXISTS trg_spaces_updated_at ON public.spaces;
CREATE TRIGGER trg_spaces_updated_at
  BEFORE UPDATE ON public.spaces
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.user_spaces (
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member'
    CHECK (role IN ('owner', 'admin', 'member', 'guest')),
  invited_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (space_id, user_id)
);

COMMENT ON TABLE public.user_spaces IS 'Many-to-many: users belonging to spaces with tenant role.';

CREATE INDEX IF NOT EXISTS idx_user_spaces_user ON public.user_spaces (user_id);

-- FK profiles.default_space_id after spaces exists
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_default_space_id_fkey;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_default_space_id_fkey
  FOREIGN KEY (default_space_id) REFERENCES public.spaces (id) ON DELETE SET NULL;

-- New space: creator becomes owner in user_spaces
CREATE OR REPLACE FUNCTION public.spaces_after_insert_add_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_spaces (space_id, user_id, role)
  VALUES (NEW.id, NEW.created_by, 'owner')
  ON CONFLICT (space_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_spaces_after_insert_owner ON public.spaces;
CREATE TRIGGER trg_spaces_after_insert_owner
  AFTER INSERT ON public.spaces
  FOR EACH ROW EXECUTE FUNCTION public.spaces_after_insert_add_owner();

-- Auth: provision profile row
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name)
  VALUES (
    NEW.id,
    COALESCE(
      NEW.raw_user_meta_data ->> 'full_name',
      NEW.raw_user_meta_data ->> 'name',
      split_part(COALESCE(NEW.email, 'user'), '@', 1)
    )
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ---------------------------------------------------------------------------
-- OAuth / saas-weblogin & middle-platform-oauth bridge
-- Supabase Auth remains canonical; this links external provider subjects.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.oauth_external_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  provider text NOT NULL,
  external_subject text NOT NULL,
  external_email text,
  claims jsonb NOT NULL DEFAULT '{}'::jsonb,
  linked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, external_subject),
  UNIQUE (user_id, provider)
);

COMMENT ON TABLE public.oauth_external_accounts IS 'Maps legacy / middle-platform OAuth subjects to Supabase auth users.';

CREATE INDEX IF NOT EXISTS idx_oauth_external_accounts_user ON public.oauth_external_accounts (user_id);

DROP TRIGGER IF EXISTS trg_oauth_external_accounts_updated_at ON public.oauth_external_accounts;
CREATE TRIGGER trg_oauth_external_accounts_updated_at
  BEFORE UPDATE ON public.oauth_external_accounts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Custom fields (definitions + values for project / task)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.app_entity_scope AS ENUM ('project', 'task');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.custom_field_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  entity_scope public.app_entity_scope NOT NULL,
  key text NOT NULL,
  label text NOT NULL,
  field_type text NOT NULL
    CHECK (field_type IN ('text', 'number', 'boolean', 'date', 'select', 'multi_select', 'url', 'json')),
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  validation jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_required boolean NOT NULL DEFAULT false,
  sort_order int NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (space_id, entity_scope, key)
);

COMMENT ON TABLE public.custom_field_definitions IS 'Per-space custom field schema for projects and tasks.';

CREATE INDEX IF NOT EXISTS idx_custom_field_defs_space ON public.custom_field_definitions (space_id);

DROP TRIGGER IF EXISTS trg_custom_field_definitions_updated_at ON public.custom_field_definitions;
CREATE TRIGGER trg_custom_field_definitions_updated_at
  BEFORE UPDATE ON public.custom_field_definitions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.custom_field_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  definition_id uuid NOT NULL REFERENCES public.custom_field_definitions (id) ON DELETE CASCADE,
  entity_scope public.app_entity_scope NOT NULL,
  entity_id uuid NOT NULL,
  value jsonb NOT NULL,
  updated_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (definition_id, entity_id)
);

COMMENT ON TABLE public.custom_field_values IS 'EAV-style values; entity_id points to projects.id or tasks.id.';

CREATE INDEX IF NOT EXISTS idx_custom_field_values_entity ON public.custom_field_values (space_id, entity_scope, entity_id);

DROP TRIGGER IF EXISTS trg_custom_field_values_updated_at ON public.custom_field_values;
CREATE TRIGGER trg_custom_field_values_updated_at
  BEFORE UPDATE ON public.custom_field_values
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Projects: status, members, linkage to task types
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_status_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  key text NOT NULL,
  label text NOT NULL,
  color text,
  sort_order int NOT NULL DEFAULT 0,
  is_terminal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (space_id, key)
);

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  status_id uuid REFERENCES public.project_status_definitions (id) ON DELETE SET NULL,
  is_private boolean NOT NULL DEFAULT false,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived_at timestamptz,
  created_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.projects IS 'Project container within a space; is_private gates project_members visibility.';

CREATE INDEX IF NOT EXISTS idx_projects_space ON public.projects (space_id);

DROP TRIGGER IF EXISTS trg_projects_updated_at ON public.projects;
CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'editor'
    CHECK (role IN ('owner', 'maintainer', 'editor', 'viewer')),
  permission_flags jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, user_id)
);

COMMENT ON TABLE public.project_members IS 'Fine-grained project access when projects.is_private is true.';

CREATE INDEX IF NOT EXISTS idx_project_members_user ON public.project_members (user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_project ON public.project_members (project_id);

-- Creator always gets project owner row (private-project RLS bootstrap)
CREATE OR REPLACE FUNCTION public.projects_after_insert_add_creator_member()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.project_members (project_id, space_id, user_id, role)
  VALUES (NEW.id, NEW.space_id, NEW.created_by, 'owner')
  ON CONFLICT (project_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_projects_after_insert_member ON public.projects;
CREATE TRIGGER trg_projects_after_insert_member
  AFTER INSERT ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.projects_after_insert_add_creator_member();

-- Task types (per space) + project <-> task type association
CREATE TABLE IF NOT EXISTS public.task_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  description text,
  icon text,
  sort_order int NOT NULL DEFAULT 0,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (space_id, key)
);

CREATE INDEX IF NOT EXISTS idx_task_types_space ON public.task_types (space_id);

DROP TRIGGER IF EXISTS trg_task_types_updated_at ON public.task_types;
CREATE TRIGGER trg_task_types_updated_at
  BEFORE UPDATE ON public.task_types
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.project_task_types (
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  task_type_id uuid NOT NULL REFERENCES public.task_types (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, task_type_id)
);

COMMENT ON TABLE public.project_task_types IS 'Which task types are enabled for a project (lifecycle scope).';

CREATE TABLE IF NOT EXISTS public.task_status_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  task_type_id uuid NOT NULL REFERENCES public.task_types (id) ON DELETE CASCADE,
  key text NOT NULL,
  label text NOT NULL,
  color text,
  sort_order int NOT NULL DEFAULT 0,
  is_initial boolean NOT NULL DEFAULT false,
  is_terminal boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_type_id, key)
);

COMMENT ON TABLE public.task_status_definitions IS 'Status nodes for a task type (workflow vertices).';

CREATE INDEX IF NOT EXISTS idx_task_status_defs_type ON public.task_status_definitions (task_type_id);

CREATE TABLE IF NOT EXISTS public.task_status_transitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  task_type_id uuid NOT NULL REFERENCES public.task_types (id) ON DELETE CASCADE,
  from_status_id uuid NOT NULL REFERENCES public.task_status_definitions (id) ON DELETE CASCADE,
  to_status_id uuid NOT NULL REFERENCES public.task_status_definitions (id) ON DELETE CASCADE,
  name text,
  guard jsonb NOT NULL DEFAULT '{}'::jsonb,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_type_id, from_status_id, to_status_id)
);

COMMENT ON TABLE public.task_status_transitions IS 'Allowed task status edges (workflow); optional guard JSON for automation rules.';

CREATE INDEX IF NOT EXISTS idx_task_status_transitions_type ON public.task_status_transitions (task_type_id);

-- ---------------------------------------------------------------------------
-- Tasks: hierarchy, dependencies, activity, comments, files
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  task_type_id uuid NOT NULL REFERENCES public.task_types (id) ON DELETE RESTRICT,
  parent_task_id uuid REFERENCES public.tasks (id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  description_format text NOT NULL DEFAULT 'markdown'
    CHECK (description_format IN ('plaintext', 'markdown', 'rich_json')),
  description_rich jsonb,
  status_id uuid REFERENCES public.task_status_definitions (id) ON DELETE SET NULL,
  assignee_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  reporter_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  priority smallint,
  start_at date,
  due_at date,
  sort_order int NOT NULL DEFAULT 0,
  position_hint jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.tasks IS 'Task unit: subtasks via parent_task_id; status_id ties to task_status_definitions.';

CREATE INDEX IF NOT EXISTS idx_tasks_space ON public.tasks (space_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON public.tasks (project_id);
CREATE INDEX IF NOT EXISTS idx_tasks_parent ON public.tasks (parent_task_id);
CREATE INDEX IF NOT EXISTS idx_tasks_assignee ON public.tasks (assignee_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON public.tasks (status_id);

DROP TRIGGER IF EXISTS trg_tasks_updated_at ON public.tasks;
CREATE TRIGGER trg_tasks_updated_at
  BEFORE UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DO $$ BEGIN
  CREATE TYPE public.task_dependency_kind AS ENUM ('finish_to_start', 'start_to_start', 'finish_to_finish', 'start_to_finish');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.task_dependencies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  predecessor_task_id uuid NOT NULL REFERENCES public.tasks (id) ON DELETE CASCADE,
  successor_task_id uuid NOT NULL REFERENCES public.tasks (id) ON DELETE CASCADE,
  dependency_kind public.task_dependency_kind NOT NULL DEFAULT 'finish_to_start',
  lag_days numeric NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (predecessor_task_id, successor_task_id),
  CHECK (predecessor_task_id <> successor_task_id)
);

COMMENT ON TABLE public.task_dependencies IS 'Predecessor / successor links for planning (e.g. Gantt).';

CREATE INDEX IF NOT EXISTS idx_task_deps_pred ON public.task_dependencies (predecessor_task_id);
CREATE INDEX IF NOT EXISTS idx_task_deps_succ ON public.task_dependencies (successor_task_id);

CREATE TABLE IF NOT EXISTS public.task_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.tasks (id) ON DELETE CASCADE,
  from_status_id uuid REFERENCES public.task_status_definitions (id) ON DELETE SET NULL,
  to_status_id uuid REFERENCES public.task_status_definitions (id) ON DELETE SET NULL,
  actor_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  comment text,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.task_status_history IS 'Audit trail of task status transitions.';

CREATE INDEX IF NOT EXISTS idx_task_status_history_task ON public.task_status_history (task_id);

CREATE TABLE IF NOT EXISTS public.task_activity_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.tasks (id) ON DELETE CASCADE,
  actor_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  action text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.task_activity_log IS 'General task lifecycle log (field changes, assignments, etc.).';

CREATE INDEX IF NOT EXISTS idx_task_activity_task ON public.task_activity_log (task_id);
CREATE INDEX IF NOT EXISTS idx_task_activity_created ON public.task_activity_log (created_at DESC);

CREATE TABLE IF NOT EXISTS public.task_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.tasks (id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  parent_comment_id uuid REFERENCES public.task_comments (id) ON DELETE CASCADE,
  body text NOT NULL,
  body_format text NOT NULL DEFAULT 'markdown'
    CHECK (body_format IN ('plaintext', 'markdown', 'rich_json')),
  body_rich jsonb,
  edited_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.task_comments IS 'Threaded discussion on tasks.';

CREATE INDEX IF NOT EXISTS idx_task_comments_task ON public.task_comments (task_id);
CREATE INDEX IF NOT EXISTS idx_task_comments_parent ON public.task_comments (parent_comment_id);

CREATE TABLE IF NOT EXISTS public.task_comment_mentions (
  comment_id uuid NOT NULL REFERENCES public.task_comments (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  PRIMARY KEY (comment_id, user_id)
);

-- AntFile-style blob metadata (Storage path + catalog)
CREATE TABLE IF NOT EXISTS public.ant_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  storage_bucket text NOT NULL DEFAULT 'aimlink-files',
  storage_path text NOT NULL,
  display_name text NOT NULL,
  mime_type text,
  size_bytes bigint,
  checksum_sha256 text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  uploaded_by uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (storage_bucket, storage_path)
);

COMMENT ON TABLE public.ant_files IS 'File catalog entry; binary lives in Supabase Storage (AntFile-style metadata).';

CREATE INDEX IF NOT EXISTS idx_ant_files_space ON public.ant_files (space_id);

DROP TRIGGER IF EXISTS trg_ant_files_updated_at ON public.ant_files;
CREATE TRIGGER trg_ant_files_updated_at
  BEFORE UPDATE ON public.ant_files
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.task_file_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.tasks (id) ON DELETE CASCADE,
  ant_file_id uuid NOT NULL REFERENCES public.ant_files (id) ON DELETE CASCADE,
  link_role text NOT NULL DEFAULT 'attachment'
    CHECK (link_role IN ('attachment', 'deliverable', 'result', 'reference')),
  label text,
  sort_order int NOT NULL DEFAULT 0,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, ant_file_id, link_role)
);

COMMENT ON TABLE public.task_file_links IS 'TaskResultFile / attachment: links tasks to ant_files with semantic role.';

CREATE INDEX IF NOT EXISTS idx_task_file_links_task ON public.task_file_links (task_id);
CREATE INDEX IF NOT EXISTS idx_task_file_links_file ON public.task_file_links (ant_file_id);

-- ---------------------------------------------------------------------------
-- Workbench / middle-platform-todo (personal + space-scoped inbox)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.todo_source_kind AS ENUM ('task', 'project', 'manual', 'mention', 'approval');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.todo_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid REFERENCES public.spaces (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  title text NOT NULL,
  body text,
  source_kind public.todo_source_kind NOT NULL DEFAULT 'manual',
  reference_entity_id uuid,
  task_id uuid REFERENCES public.tasks (id) ON DELETE SET NULL,
  project_id uuid REFERENCES public.projects (id) ON DELETE SET NULL,
  workbench_section text NOT NULL DEFAULT 'inbox'
    CHECK (workbench_section IN ('inbox', 'today', 'upcoming', 'somewhere', 'custom')),
  section_key text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'done', 'snoozed', 'dismissed')),
  due_at timestamptz,
  snoozed_until timestamptz,
  sort_order int NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

COMMENT ON TABLE public.todo_items IS 'Todo / Workbench rows for App + middle-platform-todo; optional task/project linkage.';

CREATE INDEX IF NOT EXISTS idx_todo_items_user ON public.todo_items (user_id);
CREATE INDEX IF NOT EXISTS idx_todo_items_space ON public.todo_items (space_id);
CREATE INDEX IF NOT EXISTS idx_todo_items_task ON public.todo_items (task_id);

DROP TRIGGER IF EXISTS trg_todo_items_updated_at ON public.todo_items;
CREATE TRIGGER trg_todo_items_updated_at
  BEFORE UPDATE ON public.todo_items
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Notifications + middle-platform-message / websocket fanout hooks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  space_id uuid REFERENCES public.spaces (id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text,
  resource_type text,
  resource_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.notifications IS 'In-app notification inbox; bridges to push/email via workers reading mp_message_outbox.';

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications (recipient_id);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON public.notifications (recipient_id) WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS public.mp_message_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid REFERENCES public.spaces (id) ON DELETE CASCADE,
  recipient_user_id uuid REFERENCES auth.users (id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'in_app',
  template_key text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'sent', 'failed')),
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

COMMENT ON TABLE public.mp_message_outbox IS 'middle-platform-message: async delivery queue (email, SMS, third-party).';

CREATE INDEX IF NOT EXISTS idx_mp_message_outbox_pending ON public.mp_message_outbox (status, created_at);

CREATE TABLE IF NOT EXISTS public.mp_realtime_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces (id) ON DELETE CASCADE,
  topic text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);

COMMENT ON TABLE public.mp_realtime_outbox IS 'middle-platform-websocket: append-only events for fanout / client sync.';

CREATE INDEX IF NOT EXISTS idx_mp_realtime_outbox_space_created ON public.mp_realtime_outbox (space_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_spaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.oauth_external_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_field_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custom_field_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_status_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_task_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_status_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_status_transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_comment_mentions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ant_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_file_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.todo_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mp_message_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mp_realtime_outbox ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.user_is_space_member(p_space uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_spaces us
    WHERE us.space_id = p_space AND us.user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.user_can_access_project(p_project uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.user_spaces us ON us.space_id = p.space_id AND us.user_id = auth.uid()
    WHERE p.id = p_project
      AND (
        p.created_by = auth.uid()
        OR NOT p.is_private
        OR EXISTS (
          SELECT 1 FROM public.project_members pm
          WHERE pm.project_id = p.id AND pm.user_id = auth.uid()
        )
        OR us.role IN ('owner', 'admin')
      )
  );
$$;

-- Profiles
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_insert_own ON public.profiles;
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (id = auth.uid());

-- Spaces
DROP POLICY IF EXISTS spaces_select_member ON public.spaces;
CREATE POLICY spaces_select_member ON public.spaces
  FOR SELECT TO authenticated USING (public.user_is_space_member(id));

DROP POLICY IF EXISTS spaces_insert_authenticated ON public.spaces;
CREATE POLICY spaces_insert_authenticated ON public.spaces
  FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid());

DROP POLICY IF EXISTS spaces_update_admin ON public.spaces;
CREATE POLICY spaces_update_admin ON public.spaces
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_spaces us
      WHERE us.space_id = spaces.id AND us.user_id = auth.uid()
        AND us.role IN ('owner', 'admin')
    )
  );

-- user_spaces (first owner row is inserted by SECURITY DEFINER trigger on spaces)
DROP POLICY IF EXISTS user_spaces_select_member ON public.user_spaces;
CREATE POLICY user_spaces_select_member ON public.user_spaces
  FOR SELECT TO authenticated USING (public.user_is_space_member(space_id));

DROP POLICY IF EXISTS user_spaces_insert_admin ON public.user_spaces;
CREATE POLICY user_spaces_insert_admin ON public.user_spaces
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_spaces us
      WHERE us.space_id = user_spaces.space_id AND us.user_id = auth.uid()
        AND us.role IN ('owner', 'admin')
    )
  );

DROP POLICY IF EXISTS user_spaces_update_admin ON public.user_spaces;
CREATE POLICY user_spaces_update_admin ON public.user_spaces
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_spaces us
      WHERE us.space_id = user_spaces.space_id AND us.user_id = auth.uid()
        AND us.role IN ('owner', 'admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_spaces us
      WHERE us.space_id = user_spaces.space_id AND us.user_id = auth.uid()
        AND us.role IN ('owner', 'admin')
    )
  );

DROP POLICY IF EXISTS user_spaces_delete_admin_or_self ON public.user_spaces;
CREATE POLICY user_spaces_delete_admin_or_self ON public.user_spaces
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_spaces us
      WHERE us.space_id = user_spaces.space_id AND us.user_id = auth.uid()
        AND us.role IN ('owner', 'admin')
    )
  );

-- oauth_external_accounts
DROP POLICY IF EXISTS oauth_ext_select_own ON public.oauth_external_accounts;
CREATE POLICY oauth_ext_select_own ON public.oauth_external_accounts
  FOR SELECT TO authenticated USING (user_id = auth.uid());

DROP POLICY IF EXISTS oauth_ext_mutate_own ON public.oauth_external_accounts;
CREATE POLICY oauth_ext_mutate_own ON public.oauth_external_accounts
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS oauth_ext_update_own ON public.oauth_external_accounts;
CREATE POLICY oauth_ext_update_own ON public.oauth_external_accounts
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS oauth_ext_delete_own ON public.oauth_external_accounts;
CREATE POLICY oauth_ext_delete_own ON public.oauth_external_accounts
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- Space-scoped definitions & config
DROP POLICY IF EXISTS cf_defs_space ON public.custom_field_definitions;
CREATE POLICY cf_defs_space ON public.custom_field_definitions
  FOR ALL TO authenticated
  USING (public.user_is_space_member(space_id))
  WITH CHECK (public.user_is_space_member(space_id));

DROP POLICY IF EXISTS cf_values_space ON public.custom_field_values;
CREATE POLICY cf_values_space ON public.custom_field_values
  FOR ALL TO authenticated
  USING (public.user_is_space_member(space_id))
  WITH CHECK (public.user_is_space_member(space_id));

DROP POLICY IF EXISTS project_status_space ON public.project_status_definitions;
CREATE POLICY project_status_space ON public.project_status_definitions
  FOR ALL TO authenticated
  USING (public.user_is_space_member(space_id))
  WITH CHECK (public.user_is_space_member(space_id));

DROP POLICY IF EXISTS task_types_space ON public.task_types;
CREATE POLICY task_types_space ON public.task_types
  FOR ALL TO authenticated
  USING (public.user_is_space_member(space_id))
  WITH CHECK (public.user_is_space_member(space_id));

DROP POLICY IF EXISTS task_status_defs_space ON public.task_status_definitions;
CREATE POLICY task_status_defs_space ON public.task_status_definitions
  FOR ALL TO authenticated
  USING (public.user_is_space_member(space_id))
  WITH CHECK (public.user_is_space_member(space_id));

DROP POLICY IF EXISTS task_status_trans_space ON public.task_status_transitions;
CREATE POLICY task_status_trans_space ON public.task_status_transitions
  FOR ALL TO authenticated
  USING (public.user_is_space_member(space_id))
  WITH CHECK (public.user_is_space_member(space_id));

-- Projects
DROP POLICY IF EXISTS projects_select ON public.projects;
CREATE POLICY projects_select ON public.projects
  FOR SELECT TO authenticated USING (public.user_can_access_project(id));

DROP POLICY IF EXISTS projects_insert ON public.projects;
CREATE POLICY projects_insert ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK (public.user_is_space_member(space_id) AND created_by = auth.uid());

DROP POLICY IF EXISTS projects_update ON public.projects;
CREATE POLICY projects_update ON public.projects
  FOR UPDATE TO authenticated
  USING (public.user_can_access_project(id))
  WITH CHECK (public.user_can_access_project(id));

DROP POLICY IF EXISTS projects_delete ON public.projects;
CREATE POLICY projects_delete ON public.projects
  FOR DELETE TO authenticated
  USING (
    created_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.user_spaces us
      WHERE us.space_id = projects.space_id AND us.user_id = auth.uid()
        AND us.role IN ('owner', 'admin')
    )
  );

DROP POLICY IF EXISTS project_members_select ON public.project_members;
CREATE POLICY project_members_select ON public.project_members
  FOR SELECT TO authenticated
  USING (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project(project_id)
  );

DROP POLICY IF EXISTS project_members_mutate ON public.project_members;
CREATE POLICY project_members_mutate ON public.project_members
  FOR INSERT TO authenticated
  WITH CHECK (
    public.user_is_space_member(space_id)
    AND (
      EXISTS (
        SELECT 1 FROM public.user_spaces us
        WHERE us.space_id = project_members.space_id AND us.user_id = auth.uid()
          AND us.role IN ('owner', 'admin')
      )
      OR EXISTS (
        SELECT 1 FROM public.project_members pm
        WHERE pm.project_id = project_members.project_id AND pm.user_id = auth.uid()
          AND pm.role IN ('owner', 'maintainer')
      )
    )
  );

DROP POLICY IF EXISTS project_members_update ON public.project_members;
CREATE POLICY project_members_update ON public.project_members
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_spaces us
      WHERE us.space_id = project_members.space_id AND us.user_id = auth.uid()
        AND us.role IN ('owner', 'admin')
    )
    OR EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.project_id = project_members.project_id AND pm.user_id = auth.uid()
        AND pm.role IN ('owner', 'maintainer')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_spaces us
      WHERE us.space_id = project_members.space_id AND us.user_id = auth.uid()
        AND us.role IN ('owner', 'admin')
    )
    OR EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.project_id = project_members.project_id AND pm.user_id = auth.uid()
        AND pm.role IN ('owner', 'maintainer')
    )
  );

DROP POLICY IF EXISTS project_members_delete ON public.project_members;
CREATE POLICY project_members_delete ON public.project_members
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.user_spaces us
      WHERE us.space_id = project_members.space_id AND us.user_id = auth.uid()
        AND us.role IN ('owner', 'admin')
    )
    OR EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.project_id = project_members.project_id AND pm.user_id = auth.uid()
        AND pm.role IN ('owner', 'maintainer')
    )
  );

DROP POLICY IF EXISTS project_task_types_rw ON public.project_task_types;
CREATE POLICY project_task_types_rw ON public.project_task_types
  FOR ALL TO authenticated
  USING (public.user_can_access_project(project_id))
  WITH CHECK (public.user_can_access_project(project_id));

-- Tasks & relations
DROP POLICY IF EXISTS tasks_rw ON public.tasks;
CREATE POLICY tasks_rw ON public.tasks
  FOR ALL TO authenticated
  USING (public.user_can_access_project(project_id))
  WITH CHECK (public.user_can_access_project(project_id));

DROP POLICY IF EXISTS task_deps_rw ON public.task_dependencies;
CREATE POLICY task_deps_rw ON public.task_dependencies
  FOR ALL TO authenticated
  USING (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = predecessor_task_id))
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = successor_task_id))
  )
  WITH CHECK (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = predecessor_task_id))
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = successor_task_id))
  );

DROP POLICY IF EXISTS task_status_hist_rw ON public.task_status_history;
CREATE POLICY task_status_hist_rw ON public.task_status_history
  FOR ALL TO authenticated
  USING (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS task_activity_rw ON public.task_activity_log;
CREATE POLICY task_activity_rw ON public.task_activity_log
  FOR ALL TO authenticated
  USING (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS task_comments_rw ON public.task_comments;
CREATE POLICY task_comments_rw ON public.task_comments
  FOR ALL TO authenticated
  USING (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS task_comment_mentions_rw ON public.task_comment_mentions;
CREATE POLICY task_comment_mentions_rw ON public.task_comment_mentions
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.task_comments c
      JOIN public.tasks tk ON tk.id = c.task_id
      WHERE c.id = task_comment_mentions.comment_id
        AND public.user_can_access_project(tk.project_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.task_comments c
      JOIN public.tasks tk ON tk.id = c.task_id
      WHERE c.id = task_comment_mentions.comment_id
        AND public.user_can_access_project(tk.project_id)
    )
  );

DROP POLICY IF EXISTS ant_files_rw ON public.ant_files;
CREATE POLICY ant_files_rw ON public.ant_files
  FOR ALL TO authenticated
  USING (public.user_is_space_member(space_id))
  WITH CHECK (public.user_is_space_member(space_id));

DROP POLICY IF EXISTS task_file_links_rw ON public.task_file_links;
CREATE POLICY task_file_links_rw ON public.task_file_links
  FOR ALL TO authenticated
  USING (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.user_is_space_member(space_id)
    AND public.user_can_access_project((SELECT project_id FROM public.tasks t WHERE t.id = task_id))
  );

-- Todo / workbench: per-user rows
DROP POLICY IF EXISTS todo_items_rw ON public.todo_items;
CREATE POLICY todo_items_rw ON public.todo_items
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Notifications
DROP POLICY IF EXISTS notifications_rw ON public.notifications;
CREATE POLICY notifications_rw ON public.notifications
  FOR ALL TO authenticated
  USING (recipient_id = auth.uid())
  WITH CHECK (recipient_id = auth.uid());

-- Middle-platform queues: tighten later (service_role bypasses RLS)
DROP POLICY IF EXISTS mp_msg_outbox_deny ON public.mp_message_outbox;
CREATE POLICY mp_msg_outbox_deny ON public.mp_message_outbox
  FOR SELECT TO authenticated USING (false);

DROP POLICY IF EXISTS mp_rt_outbox_select ON public.mp_realtime_outbox;
CREATE POLICY mp_rt_outbox_select ON public.mp_realtime_outbox
  FOR SELECT TO authenticated USING (public.user_is_space_member(space_id));

DROP POLICY IF EXISTS mp_rt_outbox_write ON public.mp_realtime_outbox;
CREATE POLICY mp_rt_outbox_write ON public.mp_realtime_outbox
  FOR INSERT TO authenticated WITH CHECK (public.user_is_space_member(space_id));

-- Grants (Supabase defaults may already cover; safe to repeat)
GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;

</think>
正在修正 RLS 策略中的错误（`autonomous` 笔误、`user_spaces` 冲突策略），并简化 `user_spaces` 的插入/管理策略。

<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>
Read
