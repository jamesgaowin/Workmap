-- aim.link v2 — domain data model (business-oriented names)
-- Tenancy, projects, task workflows, collaboration, assets, inbox, alerts, platform hooks.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- updated_at helper
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- User profile (1:1 Supabase auth user)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  full_name text,
  avatar_url text,
  default_workspace_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_profiles_default_workspace
  ON public.user_profiles (default_workspace_id)
  WHERE default_workspace_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_user_profiles_touch ON public.user_profiles;
CREATE TRIGGER trg_user_profiles_touch
  BEFORE UPDATE ON public.user_profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Workspace = tenant / company
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  public_slug text UNIQUE,
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.workspaces IS 'Top-level tenant; all operational data is partitioned by workspace_id.';

DROP TRIGGER IF EXISTS trg_workspaces_touch ON public.workspaces;
CREATE TRIGGER trg_workspaces_touch
  BEFORE UPDATE ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.workspace_memberships (
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  member_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  access_role text NOT NULL DEFAULT 'member'
    CHECK (access_role IN ('owner', 'admin', 'member', 'guest')),
  invited_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, member_user_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_memberships_user ON public.workspace_memberships (member_user_id);

ALTER TABLE public.user_profiles
  DROP CONSTRAINT IF EXISTS user_profiles_default_workspace_id_fkey;
ALTER TABLE public.user_profiles
  ADD CONSTRAINT user_profiles_default_workspace_id_fkey
  FOREIGN KEY (default_workspace_id) REFERENCES public.workspaces (id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.after_workspace_insert_owner_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.workspace_memberships (workspace_id, member_user_id, access_role)
  VALUES (NEW.id, NEW.created_by_user_id, 'owner')
  ON CONFLICT (workspace_id, member_user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_workspace_insert_owner ON public.workspaces;
CREATE TRIGGER trg_workspace_insert_owner
  AFTER INSERT ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.after_workspace_insert_owner_membership();

CREATE OR REPLACE FUNCTION public.after_auth_user_ensure_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_profiles (id, full_name)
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

DROP TRIGGER IF EXISTS trg_auth_user_profile ON auth.users;
CREATE TRIGGER trg_auth_user_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.after_auth_user_ensure_profile();

-- ---------------------------------------------------------------------------
-- External IdP linkage (legacy SSO / saas-weblogin correlation)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.linked_oauth_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  issuer text NOT NULL,
  issuer_subject text NOT NULL,
  issuer_email text,
  claims jsonb NOT NULL DEFAULT '{}'::jsonb,
  linked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, issuer_subject),
  UNIQUE (user_id, issuer)
);

CREATE INDEX IF NOT EXISTS idx_linked_oauth_profiles_user ON public.linked_oauth_profiles (user_id);

DROP TRIGGER IF EXISTS trg_linked_oauth_touch ON public.linked_oauth_profiles;
CREATE TRIGGER trg_linked_oauth_touch
  BEFORE UPDATE ON public.linked_oauth_profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Custom fields
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.custom_field_host_kind AS ENUM ('project', 'task');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.workspace_field_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  applies_to public.custom_field_host_kind NOT NULL,
  internal_code text NOT NULL,
  display_label text NOT NULL,
  data_shape text NOT NULL
    CHECK (data_shape IN ('text', 'number', 'boolean', 'date', 'select', 'multi_select', 'url', 'json')),
  choice_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  validation_rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_mandatory boolean NOT NULL DEFAULT false,
  list_position int NOT NULL DEFAULT 0,
  retired_at timestamptz,
  defined_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, applies_to, internal_code)
);

CREATE INDEX IF NOT EXISTS idx_workspace_field_defs_ws ON public.workspace_field_definitions (workspace_id);

DROP TRIGGER IF EXISTS trg_workspace_field_defs_touch ON public.workspace_field_definitions;
CREATE TRIGGER trg_workspace_field_defs_touch
  BEFORE UPDATE ON public.workspace_field_definitions
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.workspace_field_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  definition_id uuid NOT NULL REFERENCES public.workspace_field_definitions (id) ON DELETE CASCADE,
  applies_to public.custom_field_host_kind NOT NULL,
  host_record_id uuid NOT NULL,
  value jsonb NOT NULL,
  last_editor_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (definition_id, host_record_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_field_values_lookup
  ON public.workspace_field_values (workspace_id, applies_to, host_record_id);

DROP TRIGGER IF EXISTS trg_workspace_field_values_touch ON public.workspace_field_values;
CREATE TRIGGER trg_workspace_field_values_touch
  BEFORE UPDATE ON public.workspace_field_values
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Projects
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.project_lifecycle_phases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  internal_code text NOT NULL,
  display_label text NOT NULL,
  accent_color text,
  list_position int NOT NULL DEFAULT 0,
  closes_project boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, internal_code)
);

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  title text NOT NULL,
  summary text,
  lifecycle_phase_id uuid REFERENCES public.project_lifecycle_phases (id) ON DELETE SET NULL,
  is_members_only boolean NOT NULL DEFAULT false,
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived_at timestamptz,
  created_by_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.projects IS 'Delivery container; is_members_only restricts visibility to project_access_grants.';

CREATE INDEX IF NOT EXISTS idx_projects_workspace ON public.projects (workspace_id);

DROP TRIGGER IF EXISTS trg_projects_touch ON public.projects;
CREATE TRIGGER trg_projects_touch
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.project_access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  granted_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  access_level text NOT NULL DEFAULT 'contributor'
    CHECK (access_level IN ('owner', 'lead', 'contributor', 'observer')),
  capability_overrides jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, granted_user_id)
);

CREATE INDEX IF NOT EXISTS idx_project_access_user ON public.project_access_grants (granted_user_id);
CREATE INDEX IF NOT EXISTS idx_project_access_project ON public.project_access_grants (project_id);

CREATE OR REPLACE FUNCTION public.after_project_insert_owner_grant()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.project_access_grants (project_id, workspace_id, granted_user_id, access_level)
  VALUES (NEW.id, NEW.workspace_id, NEW.created_by_user_id, 'owner')
  ON CONFLICT (project_id, granted_user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_project_insert_owner ON public.projects;
CREATE TRIGGER trg_project_insert_owner
  AFTER INSERT ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.after_project_insert_owner_grant();

-- ---------------------------------------------------------------------------
-- Task blueprints & workflow (per workspace)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.task_blueprints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  internal_code text NOT NULL,
  title text NOT NULL,
  summary text,
  icon_token text,
  list_position int NOT NULL DEFAULT 0,
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  retired_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, internal_code)
);

CREATE INDEX IF NOT EXISTS idx_task_blueprints_ws ON public.task_blueprints (workspace_id);

DROP TRIGGER IF EXISTS trg_task_blueprints_touch ON public.task_blueprints;
CREATE TRIGGER trg_task_blueprints_touch
  BEFORE UPDATE ON public.task_blueprints
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.project_task_blueprints (
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  blueprint_id uuid NOT NULL REFERENCES public.task_blueprints (id) ON DELETE CASCADE,
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, blueprint_id)
);

CREATE TABLE IF NOT EXISTS public.task_workflow_states (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  blueprint_id uuid NOT NULL REFERENCES public.task_blueprints (id) ON DELETE CASCADE,
  internal_code text NOT NULL,
  display_label text NOT NULL,
  accent_color text,
  list_position int NOT NULL DEFAULT 0,
  is_start_state boolean NOT NULL DEFAULT false,
  is_end_state boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (blueprint_id, internal_code)
);

CREATE INDEX IF NOT EXISTS idx_task_workflow_states_blueprint ON public.task_workflow_states (blueprint_id);

CREATE TABLE IF NOT EXISTS public.task_workflow_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  blueprint_id uuid NOT NULL REFERENCES public.task_blueprints (id) ON DELETE CASCADE,
  from_state_id uuid NOT NULL REFERENCES public.task_workflow_states (id) ON DELETE CASCADE,
  to_state_id uuid NOT NULL REFERENCES public.task_workflow_states (id) ON DELETE CASCADE,
  rule_label text,
  conditions jsonb NOT NULL DEFAULT '{}'::jsonb,
  list_position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (blueprint_id, from_state_id, to_state_id)
);

CREATE INDEX IF NOT EXISTS idx_task_workflow_rules_blueprint ON public.task_workflow_rules (blueprint_id);

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.work_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects (id) ON DELETE CASCADE,
  blueprint_id uuid NOT NULL REFERENCES public.task_blueprints (id) ON DELETE RESTRICT,
  parent_task_id uuid REFERENCES public.work_tasks (id) ON DELETE CASCADE,
  headline text NOT NULL,
  body text,
  body_notation text NOT NULL DEFAULT 'markdown'
    CHECK (body_notation IN ('plaintext', 'markdown', 'rich_json')),
  body_document jsonb,
  workflow_state_id uuid REFERENCES public.task_workflow_states (id) ON DELETE SET NULL,
  assignee_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  reporter_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  importance smallint,
  planned_start_on date,
  due_on date,
  list_position int NOT NULL DEFAULT 0,
  board_layout jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived_at timestamptz,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_work_tasks_workspace ON public.work_tasks (workspace_id);
CREATE INDEX IF NOT EXISTS idx_work_tasks_project ON public.work_tasks (project_id);
CREATE INDEX IF NOT EXISTS idx_work_tasks_parent ON public.work_tasks (parent_task_id);
CREATE INDEX IF NOT EXISTS idx_work_tasks_assignee ON public.work_tasks (assignee_user_id);
CREATE INDEX IF NOT EXISTS idx_work_tasks_state ON public.work_tasks (workflow_state_id);

DROP TRIGGER IF EXISTS trg_work_tasks_touch ON public.work_tasks;
CREATE TRIGGER trg_work_tasks_touch
  BEFORE UPDATE ON public.work_tasks
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DO $$ BEGIN
  CREATE TYPE public.task_precedence_mode AS ENUM ('finish_to_start', 'start_to_start', 'finish_to_finish', 'start_to_finish');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.task_precedence_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  upstream_task_id uuid NOT NULL REFERENCES public.work_tasks (id) ON DELETE CASCADE,
  downstream_task_id uuid NOT NULL REFERENCES public.work_tasks (id) ON DELETE CASCADE,
  precedence_mode public.task_precedence_mode NOT NULL DEFAULT 'finish_to_start',
  lag_calendar_days numeric NOT NULL DEFAULT 0,
  recorded_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (upstream_task_id, downstream_task_id),
  CHECK (upstream_task_id <> downstream_task_id)
);

CREATE INDEX IF NOT EXISTS idx_precedence_upstream ON public.task_precedence_links (upstream_task_id);
CREATE INDEX IF NOT EXISTS idx_precedence_downstream ON public.task_precedence_links (downstream_task_id);

CREATE TABLE IF NOT EXISTS public.task_workflow_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.work_tasks (id) ON DELETE CASCADE,
  prior_state_id uuid REFERENCES public.task_workflow_states (id) ON DELETE SET NULL,
  next_state_id uuid REFERENCES public.task_workflow_states (id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  note text,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_task_workflow_history_task ON public.task_workflow_history (task_id);

CREATE TABLE IF NOT EXISTS public.task_change_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.work_tasks (id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  event_kind text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_task_change_events_task ON public.task_change_events (task_id);

CREATE TABLE IF NOT EXISTS public.task_thread_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.work_tasks (id) ON DELETE CASCADE,
  author_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  reply_to_message_id uuid REFERENCES public.task_thread_messages (id) ON DELETE CASCADE,
  content text NOT NULL,
  content_notation text NOT NULL DEFAULT 'markdown'
    CHECK (content_notation IN ('plaintext', 'markdown', 'rich_json')),
  content_document jsonb,
  revised_at timestamptz,
  posted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_thread_messages_task ON public.task_thread_messages (task_id);
CREATE INDEX IF NOT EXISTS idx_thread_messages_reply ON public.task_thread_messages (reply_to_message_id);

CREATE TABLE IF NOT EXISTS public.task_thread_mentions (
  message_id uuid NOT NULL REFERENCES public.task_thread_messages (id) ON DELETE CASCADE,
  mentioned_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  PRIMARY KEY (message_id, mentioned_user_id)
);

-- ---------------------------------------------------------------------------
-- Files (Storage metadata + task binding)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.uploaded_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  bucket_name text NOT NULL DEFAULT 'aimlink-files',
  object_path text NOT NULL,
  original_filename text NOT NULL,
  content_type text,
  byte_length bigint,
  integrity_hash text,
  properties jsonb NOT NULL DEFAULT '{}'::jsonb,
  uploaded_by_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bucket_name, object_path)
);

CREATE INDEX IF NOT EXISTS idx_uploaded_assets_ws ON public.uploaded_assets (workspace_id);

DROP TRIGGER IF EXISTS trg_uploaded_assets_touch ON public.uploaded_assets;
CREATE TRIGGER trg_uploaded_assets_touch
  BEFORE UPDATE ON public.uploaded_assets
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE IF NOT EXISTS public.task_asset_bindings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  task_id uuid NOT NULL REFERENCES public.work_tasks (id) ON DELETE CASCADE,
  asset_id uuid NOT NULL REFERENCES public.uploaded_assets (id) ON DELETE CASCADE,
  usage text NOT NULL DEFAULT 'attachment'
    CHECK (usage IN ('attachment', 'deliverable', 'outcome', 'reference')),
  caption text,
  list_position int NOT NULL DEFAULT 0,
  extras jsonb NOT NULL DEFAULT '{}'::jsonb,
  attached_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  attached_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, asset_id, usage)
);

CREATE INDEX IF NOT EXISTS idx_task_asset_task ON public.task_asset_bindings (task_id);
CREATE INDEX IF NOT EXISTS idx_task_asset_asset ON public.task_asset_bindings (asset_id);

-- ---------------------------------------------------------------------------
-- Personal inbox / workbench
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE public.inbox_item_origin AS ENUM ('task', 'project', 'manual', 'mention', 'approval');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS public.personal_inbox_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES public.workspaces (id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  subject text NOT NULL,
  note text,
  origin_kind public.inbox_item_origin NOT NULL DEFAULT 'manual',
  related_record_id uuid,
  linked_task_id uuid REFERENCES public.work_tasks (id) ON DELETE SET NULL,
  linked_project_id uuid REFERENCES public.projects (id) ON DELETE SET NULL,
  workbench_bucket text NOT NULL DEFAULT 'inbox'
    CHECK (workbench_bucket IN ('inbox', 'today', 'upcoming', 'somewhere', 'custom')),
  bucket_key text,
  progress text NOT NULL DEFAULT 'pending'
    CHECK (progress IN ('pending', 'in_progress', 'done', 'snoozed', 'dismissed')),
  reminds_at timestamptz,
  hidden_until timestamptz,
  list_position int NOT NULL DEFAULT 0,
  extra jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by_user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_inbox_owner ON public.personal_inbox_items (owner_user_id);
CREATE INDEX IF NOT EXISTS idx_inbox_workspace ON public.personal_inbox_items (workspace_id);
CREATE INDEX IF NOT EXISTS idx_inbox_task ON public.personal_inbox_items (linked_task_id);

DROP TRIGGER IF EXISTS trg_personal_inbox_touch ON public.personal_inbox_items;
CREATE TRIGGER trg_personal_inbox_touch
  BEFORE UPDATE ON public.personal_inbox_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Alerts & platform outboxes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_alert_feed (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  workspace_id uuid REFERENCES public.workspaces (id) ON DELETE CASCADE,
  category text NOT NULL,
  subject text NOT NULL,
  detail text,
  about_kind text,
  about_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  seen_at timestamptz,
  issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_alert_recipient ON public.user_alert_feed (recipient_user_id);
CREATE INDEX IF NOT EXISTS idx_user_alert_unread ON public.user_alert_feed (recipient_user_id) WHERE seen_at IS NULL;

CREATE TABLE IF NOT EXISTS public.outbound_message_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid REFERENCES public.workspaces (id) ON DELETE CASCADE,
  target_user_id uuid REFERENCES auth.users (id) ON DELETE CASCADE,
  medium text NOT NULL DEFAULT 'in_app',
  message_template text,
  job_body jsonb NOT NULL DEFAULT '{}'::jsonb,
  dispatch_status text NOT NULL DEFAULT 'pending'
    CHECK (dispatch_status IN ('pending', 'processing', 'sent', 'failed')),
  try_count int NOT NULL DEFAULT 0,
  last_failure_text text,
  queued_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_outbound_jobs_pending ON public.outbound_message_jobs (dispatch_status, queued_at);

CREATE TABLE IF NOT EXISTS public.workspace_activity_feed (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces (id) ON DELETE CASCADE,
  channel_name text NOT NULL,
  event_body jsonb NOT NULL DEFAULT '{}'::jsonb,
  emitted_at timestamptz NOT NULL DEFAULT now(),
  receipt_ack_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_workspace_activity_ws ON public.workspace_activity_feed (workspace_id, emitted_at DESC);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.linked_oauth_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_field_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_field_values ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_lifecycle_phases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_blueprints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_task_blueprints ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_workflow_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_workflow_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_precedence_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_workflow_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_change_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_thread_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_thread_mentions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.uploaded_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_asset_bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_inbox_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_alert_feed ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.outbound_message_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_activity_feed ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_workspace_participant(p_workspace uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_memberships m
    WHERE m.workspace_id = p_workspace AND m.member_user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.may_open_project(p_project uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.workspace_memberships m
      ON m.workspace_id = p.workspace_id AND m.member_user_id = auth.uid()
    WHERE p.id = p_project
      AND (
        p.created_by_user_id = auth.uid()
        OR NOT p.is_members_only
        OR EXISTS (
          SELECT 1 FROM public.project_access_grants g
          WHERE g.project_id = p.id AND g.granted_user_id = auth.uid()
        )
        OR m.access_role IN ('owner', 'admin')
      )
  );
$$;

-- user_profiles
DROP POLICY IF EXISTS user_profiles_select ON public.user_profiles;
CREATE POLICY user_profiles_select ON public.user_profiles FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS user_profiles_update ON public.user_profiles;
CREATE POLICY user_profiles_update ON public.user_profiles
  FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());
DROP POLICY IF EXISTS user_profiles_insert ON public.user_profiles;
CREATE POLICY user_profiles_insert ON public.user_profiles
  FOR INSERT TO authenticated WITH CHECK (id = auth.uid());

-- workspaces
DROP POLICY IF EXISTS workspaces_select ON public.workspaces;
CREATE POLICY workspaces_select ON public.workspaces
  FOR SELECT TO authenticated USING (public.is_workspace_participant(id));
DROP POLICY IF EXISTS workspaces_insert ON public.workspaces;
CREATE POLICY workspaces_insert ON public.workspaces
  FOR INSERT TO authenticated WITH CHECK (created_by_user_id = auth.uid());
DROP POLICY IF EXISTS workspaces_update ON public.workspaces;
CREATE POLICY workspaces_update ON public.workspaces
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspaces.id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('owner', 'admin')
    )
  );

-- workspace_memberships
DROP POLICY IF EXISTS workspace_memberships_select ON public.workspace_memberships;
CREATE POLICY workspace_memberships_select ON public.workspace_memberships
  FOR SELECT TO authenticated USING (public.is_workspace_participant(workspace_id));
DROP POLICY IF EXISTS workspace_memberships_insert ON public.workspace_memberships;
CREATE POLICY workspace_memberships_insert ON public.workspace_memberships
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspace_memberships.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('owner', 'admin')
    )
  );
DROP POLICY IF EXISTS workspace_memberships_update ON public.workspace_memberships;
CREATE POLICY workspace_memberships_update ON public.workspace_memberships
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspace_memberships.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('owner', 'admin')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspace_memberships.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('owner', 'admin')
    )
  );
DROP POLICY IF EXISTS workspace_memberships_delete ON public.workspace_memberships;
CREATE POLICY workspace_memberships_delete ON public.workspace_memberships
  FOR DELETE TO authenticated
  USING (
    member_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = workspace_memberships.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('owner', 'admin')
    )
  );

-- linked_oauth_profiles
DROP POLICY IF EXISTS linked_oauth_select ON public.linked_oauth_profiles;
CREATE POLICY linked_oauth_select ON public.linked_oauth_profiles
  FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS linked_oauth_insert ON public.linked_oauth_profiles;
CREATE POLICY linked_oauth_insert ON public.linked_oauth_profiles
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS linked_oauth_update ON public.linked_oauth_profiles;
CREATE POLICY linked_oauth_update ON public.linked_oauth_profiles
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS linked_oauth_delete ON public.linked_oauth_profiles;
CREATE POLICY linked_oauth_delete ON public.linked_oauth_profiles
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- Workspace-scoped catalogs
DROP POLICY IF EXISTS workspace_field_defs_policy ON public.workspace_field_definitions;
CREATE POLICY workspace_field_defs_policy ON public.workspace_field_definitions
  FOR ALL TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));
DROP POLICY IF EXISTS workspace_field_values_policy ON public.workspace_field_values;
CREATE POLICY workspace_field_values_policy ON public.workspace_field_values
  FOR ALL TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));
DROP POLICY IF EXISTS project_phases_policy ON public.project_lifecycle_phases;
CREATE POLICY project_phases_policy ON public.project_lifecycle_phases
  FOR ALL TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));
DROP POLICY IF EXISTS task_blueprints_policy ON public.task_blueprints;
CREATE POLICY task_blueprints_policy ON public.task_blueprints
  FOR ALL TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));
DROP POLICY IF EXISTS task_workflow_states_policy ON public.task_workflow_states;
CREATE POLICY task_workflow_states_policy ON public.task_workflow_states
  FOR ALL TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));
DROP POLICY IF EXISTS task_workflow_rules_policy ON public.task_workflow_rules;
CREATE POLICY task_workflow_rules_policy ON public.task_workflow_rules
  FOR ALL TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));

-- projects
DROP POLICY IF EXISTS projects_select ON public.projects;
CREATE POLICY projects_select ON public.projects
  FOR SELECT TO authenticated USING (public.may_open_project(id));
DROP POLICY IF EXISTS projects_insert ON public.projects;
CREATE POLICY projects_insert ON public.projects
  FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_participant(workspace_id) AND created_by_user_id = auth.uid());
DROP POLICY IF EXISTS projects_update ON public.projects;
CREATE POLICY projects_update ON public.projects
  FOR UPDATE TO authenticated
  USING (public.may_open_project(id)) WITH CHECK (public.may_open_project(id));
DROP POLICY IF EXISTS projects_delete ON public.projects;
CREATE POLICY projects_delete ON public.projects
  FOR DELETE TO authenticated
  USING (
    created_by_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.workspace_memberships m
      WHERE m.workspace_id = projects.workspace_id AND m.member_user_id = auth.uid()
        AND m.access_role IN ('owner', 'admin')
    )
  );

DROP POLICY IF EXISTS project_grants_select ON public.project_access_grants;
CREATE POLICY project_grants_select ON public.project_access_grants
  FOR SELECT TO authenticated
  USING (public.is_workspace_participant(workspace_id) AND public.may_open_project(project_id));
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
    )
  );
DROP POLICY IF EXISTS project_grants_update ON public.project_access_grants;
CREATE POLICY project_grants_update ON public.project_access_grants
  FOR UPDATE TO authenticated
  USING (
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
  )
  WITH CHECK (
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
  );
DROP POLICY IF EXISTS project_grants_delete ON public.project_access_grants;
CREATE POLICY project_grants_delete ON public.project_access_grants
  FOR DELETE TO authenticated
  USING (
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
  );

DROP POLICY IF EXISTS project_blueprints_rw ON public.project_task_blueprints;
CREATE POLICY project_blueprints_rw ON public.project_task_blueprints
  FOR ALL TO authenticated
  USING (public.may_open_project(project_id))
  WITH CHECK (public.may_open_project(project_id));

DROP POLICY IF EXISTS work_tasks_rw ON public.work_tasks;
CREATE POLICY work_tasks_rw ON public.work_tasks
  FOR ALL TO authenticated
  USING (public.may_open_project(project_id))
  WITH CHECK (public.may_open_project(project_id));

DROP POLICY IF EXISTS precedence_rw ON public.task_precedence_links;
CREATE POLICY precedence_rw ON public.task_precedence_links
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = upstream_task_id))
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = downstream_task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = upstream_task_id))
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = downstream_task_id))
  );

DROP POLICY IF EXISTS workflow_history_rw ON public.task_workflow_history;
CREATE POLICY workflow_history_rw ON public.task_workflow_history
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS change_events_rw ON public.task_change_events;
CREATE POLICY change_events_rw ON public.task_change_events
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS thread_messages_rw ON public.task_thread_messages;
CREATE POLICY thread_messages_rw ON public.task_thread_messages
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS thread_mentions_rw ON public.task_thread_mentions;
CREATE POLICY thread_mentions_rw ON public.task_thread_mentions
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.task_thread_messages msg
      JOIN public.work_tasks t ON t.id = msg.task_id
      WHERE msg.id = task_thread_mentions.message_id
        AND public.may_open_project(t.project_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.task_thread_messages msg
      JOIN public.work_tasks t ON t.id = msg.task_id
      WHERE msg.id = task_thread_mentions.message_id
        AND public.may_open_project(t.project_id)
    )
  );

DROP POLICY IF EXISTS uploaded_assets_rw ON public.uploaded_assets;
CREATE POLICY uploaded_assets_rw ON public.uploaded_assets
  FOR ALL TO authenticated
  USING (public.is_workspace_participant(workspace_id))
  WITH CHECK (public.is_workspace_participant(workspace_id));

DROP POLICY IF EXISTS task_asset_bindings_rw ON public.task_asset_bindings;
CREATE POLICY task_asset_bindings_rw ON public.task_asset_bindings
  FOR ALL TO authenticated
  USING (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  )
  WITH CHECK (
    public.is_workspace_participant(workspace_id)
    AND public.may_open_project((SELECT t.project_id FROM public.work_tasks t WHERE t.id = task_id))
  );

DROP POLICY IF EXISTS personal_inbox_rw ON public.personal_inbox_items;
CREATE POLICY personal_inbox_rw ON public.personal_inbox_items
  FOR ALL TO authenticated
  USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid());

DROP POLICY IF EXISTS user_alert_rw ON public.user_alert_feed;
CREATE POLICY user_alert_rw ON public.user_alert_feed
  FOR ALL TO authenticated
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

DROP POLICY IF EXISTS outbound_jobs_deny_select ON public.outbound_message_jobs;
CREATE POLICY outbound_jobs_deny_select ON public.outbound_message_jobs
  FOR SELECT TO authenticated USING (false);

DROP POLICY IF EXISTS workspace_activity_select ON public.workspace_activity_feed;
CREATE POLICY workspace_activity_select ON public.workspace_activity_feed
  FOR SELECT TO authenticated USING (public.is_workspace_participant(workspace_id));
DROP POLICY IF EXISTS workspace_activity_insert ON public.workspace_activity_feed;
CREATE POLICY workspace_activity_insert ON public.workspace_activity_feed
  FOR INSERT TO authenticated WITH CHECK (public.is_workspace_participant(workspace_id));

GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
