# aim.link v2 — Database schema (Supabase / Postgres)

Business-oriented table and column names. App UI copy stays English.

**Upgrading from legacy `20260408120000_*`:** Do **not** only run `20260408210000_*` on a DB that already has the old tables. Apply migrations in repo order:  
1) `20260408200000_drop_legacy_aimlink_schema_20260408120000.sql` — removes old tables, triggers (`on_auth_user_created`), and helper functions  
2) `20260408210000_aimlink_domain_schema.sql` — creates the business-named schema  

Or reset the Supabase project (dev) and run `supabase db push` from scratch (**all data in old tables is lost**).

## Tenancy

| Table | Purpose |
|-------|---------|
| `user_profiles` | One row per `auth.users`: `full_name`, `avatar_url`, `default_workspace_id`. |
| `workspaces` | Tenant (company) root; `public_slug`, `preferences`, `created_by_user_id`. |
| `workspace_memberships` | `(workspace_id, member_user_id)` with `access_role`: owner \| admin \| member \| guest. |

Triggers: new workspace → owner row in memberships; new auth user → `user_profiles` row.

## Identity bridge (SSO / legacy login)

| Table | Purpose |
|-------|---------|
| `linked_oauth_profiles` | Maps `issuer` + `issuer_subject` to `user_id`; `claims` snapshot. |

## Custom fields

| Table | Purpose |
|-------|---------|
| `workspace_field_definitions` | Schema per workspace; `applies_to` = `project` \| `task` (enum `custom_field_host_kind`). |
| `workspace_field_values` | `host_record_id` points at a project or task row; `value` jsonb. |

## Projects

| Table | Purpose |
|-------|---------|
| `project_lifecycle_phases` | Workspace-level phase catalog for projects (`closes_project`). |
| `projects` | `title`, `summary`, `lifecycle_phase_id`, `is_members_only`, `preferences`, optional `primary_responsible_user_id` (project lead / 项目负责人). |
| `project_access_grants` | `granted_user_id` + `access_level`: owner \| lead \| contributor \| observer. |

Trigger: new project → creator gets `owner` grant.

## Task blueprints & workflow

| Table | Purpose |
|-------|---------|
| `task_blueprints` | Workspace-level task “kind” (`internal_code`, `title`). |
| `project_task_blueprints` | Which blueprints are allowed in a project. |
| `task_workflow_states` | States per blueprint (`is_start_state`, `is_end_state`). |
| `task_workflow_rules` | Allowed transitions (`from_state_id` → `to_state_id`, `conditions` jsonb). |

## Work tasks

| Table | Purpose |
|-------|---------|
| `work_tasks` | Unit of work: `headline`, `body` / `body_document`, `workflow_state_id`, assignee/reporter, dates, `parent_task_id`. |
| `task_precedence_links` | Planning links: `upstream_task_id` → `downstream_task_id`, enum `task_precedence_mode`. |
| `task_workflow_history` | Status change audit. |
| `task_change_events` | General event log (`event_kind`, `details`). |

## Discussion

| Table | Purpose |
|-------|---------|
| `task_thread_messages` | Threaded posts on a task (`reply_to_message_id`). |
| `task_thread_mentions` | `(message_id, mentioned_user_id)`. |

## Files

| Table | Purpose |
|-------|---------|
| `uploaded_assets` | Storage metadata: `bucket_name`, `object_path`, `original_filename`, `integrity_hash`. |
| `task_asset_bindings` | Bind asset to task with `usage`: attachment \| deliverable \| outcome \| reference. |

## Inbox / workbench

| Table | Purpose |
|-------|---------|
| `personal_inbox_items` | Per-user queue: `subject`, `workbench_bucket`, `linked_task_id` / `linked_project_id`, enum `inbox_item_origin`. |

RLS: `owner_user_id = auth.uid()` only.

## Alerts & platform hooks

| Table | Purpose |
|-------|---------|
| `user_alert_feed` | In-app alerts for `recipient_user_id`. |
| `outbound_message_jobs` | Async delivery (authenticated denied; use `service_role`). |
| `workspace_activity_feed` | Append-only feed for realtime / websocket fanout. |

## RLS helpers

- `is_workspace_participant(workspace_id)`
- `may_open_project(project_id)`

## Apply

```bash
supabase db push
```

Enable Realtime on tables you subscribe to in the Dashboard. Create Storage bucket aligned with `uploaded_assets.bucket_name` default (`aimlink-files`).
