# aim.link v2 — Database schema (Supabase / Postgres)

English identifiers and comments match product-facing language in the app.

## Tenancy (Vouchap-style spaces)

| Table | Purpose |
|-------|---------|
| `profiles` | `auth.users` profile row; `default_space_id`. |
| `spaces` | Organization / tenant. |
| `user_spaces` | Membership + role: `owner`, `admin`, `member`, `guest`. |

Triggers: new `spaces` row → creator inserted as `owner` in `user_spaces`. New `auth.users` → `profiles` row.

## Identity bridge (saas-weblogin / middle-platform-oauth)

| Table | Purpose |
|-------|---------|
| `oauth_external_accounts` | Map external `(provider, external_subject)` to `user_id`; stores optional `claims` json. |

Supabase Auth remains canonical; this table is for legacy OAuth correlation and auditing.

## Custom fields

| Table | Purpose |
|-------|---------|
| `custom_field_definitions` | Per-space schema: `entity_scope` `project` \| `task`, `field_type`, `options`, etc. |
| `custom_field_values` | `(definition_id, entity_id)` → `value` jsonb. |

## Projects

| Table | Purpose |
|-------|---------|
| `project_status_definitions` | Status catalog per space. |
| `projects` | Project container; `is_private` + `project_members` for fine-grained access. |
| `project_members` | `owner`, `maintainer`, `editor`, `viewer`; `permission_flags` jsonb. |
| `project_task_types` | Which `task_types` are enabled on a project. |

Trigger: after `projects` insert, creator is added as `project_members.owner`.

## Task model & workflow

| Table | Purpose |
|-------|---------|
| `task_types` | Per-space task kind (`key` unique per space). |
| `task_status_definitions` | Status nodes per `task_type_id` (`is_initial`, `is_terminal`). |
| `task_status_transitions` | Allowed edges; optional `guard` jsonb. |
| `tasks` | Work item: `parent_task_id` (subtasks), `status_id`, assignee/reporter, dates, `metadata`. |
| `task_dependencies` | Predecessor/successor + `dependency_kind` (FS/SS/FF/SF) + `lag_days`. |
| `task_status_history` | Status change audit. |
| `task_activity_log` | General lifecycle events (`action` + `payload`). |

## Collaboration on tasks

| Table | Purpose |
|-------|---------|
| `task_comments` | Threaded comments (`parent_comment_id`); `body` / optional `body_rich`. |
| `task_comment_mentions` | `(comment_id, user_id)`. |

## Files (AntFile / TaskResultFile)

| Table | Purpose |
|-------|---------|
| `ant_files` | Storage metadata: bucket, path, `display_name`, mime, checksum, `meta` jsonb. |
| `task_file_links` | Links task ↔ file with `link_role`: `attachment`, `deliverable`, `result`, `reference`. |

Binary objects live in **Supabase Storage**; rows here are the catalog.

## Workbench / middle-platform-todo

| Table | Purpose |
|-------|---------|
| `todo_items` | Per-user inbox; `workbench_section`, `source_kind`, optional `task_id` / `project_id`. |

RLS: owner-only (`user_id = auth.uid()`).

## Notifications & platform hooks

| Table | Purpose |
|-------|---------|
| `notifications` | In-app inbox for `recipient_id`. |
| `mp_message_outbox` | Async delivery queue (email/SMS/3P). RLS denies `authenticated`; use `service_role`. |
| `mp_realtime_outbox` | Append-only events for websocket fanout / sync. |

Enable **Supabase Realtime** on tables you subscribe to (e.g. `notifications`, `mp_realtime_outbox`, `task_comments`) in Dashboard or SQL `ALTER PUBLICATION`.

## RLS helpers

- `user_is_space_member(space_id)`
- `user_can_access_project(project_id)` — public projects, `project_members`, space `owner`/`admin`, or `created_by`.

## Apply migrations

From repo root (with [Supabase CLI](https://supabase.com/docs/guides/cli)):

```bash
supabase link --project-ref <ref>
supabase db push
```

Or paste the SQL file into the SQL Editor on a linked project.
