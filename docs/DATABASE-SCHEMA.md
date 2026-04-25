# aim.link v2 — Database schema (Supabase / Postgres)

Business-oriented table and column names. App UI copy stays English.

**Upgrading from legacy `20260408120000_*`:** Do **not** only run `20260408210000_*` on a DB that already has the old tables. Apply migrations in repo order:  
1) `20260408200000_drop_legacy_aimlink_schema_20260408120000.sql` — removes old tables, triggers (`on_auth_user_created`), and helper functions  
2) `20260408210000_aimlink_domain_schema.sql` — creates the business-named schema  

Or reset the Supabase project (dev) and run `supabase db push` from scratch (**all data in old tables is lost**).

## Tenancy

| Table | Purpose |
|-------|---------|
| `user_profiles` | One row per `auth.users`: `full_name`, `email`, `avatar_url`, `default_workspace_id`. |
| `workspaces` | Tenant (company) root; `public_slug`, `preferences`, `created_by_user_id`. |
| `workspace_memberships` | `(workspace_id, member_user_id)` with `access_role`: owner \| admin \| member \| guest; optional `external_sync` jsonb for directory / external system linkage. |
| `workspace_invitations` | Workspace invite lifecycle: `invited_email`, `invited_role`, `invitation_token`, `status` (`pending/accepted/declined/cancelled/expired`), `expires_at`, accepted/declined/cancelled timestamps. |

Triggers: new workspace → owner row in memberships; new auth user → `user_profiles` row.

## Org structure (team)

| Table | Purpose |
|-------|---------|
| `org_units` | Workspace org tree (`parent_org_unit_id`, `name`); optional `external_sync` jsonb for HR / IdP correlation. |
| `org_unit_members` | Users placed in org units with optional `title`. |

## Identity bridge (SSO / legacy login)

| Table | Purpose |
|-------|---------|
| `linked_oauth_profiles` | Maps `issuer` + `issuer_subject` to `user_id`; `claims` snapshot. |

## Custom fields

| Table | Purpose |
|-------|---------|
| `workspace_field_definitions` | Schema per workspace; `applies_to` = `project` \| `task` \| `task_comment` (enum `custom_field_host_kind`). Optional **`parent_definition_id`** groups nested fields under a root with **`data_shape = subform`**. Shapes include `text` … `json` and **`subform`** (container). |
| `workspace_field_values` | `host_record_id` points at `projects.id`, `work_tasks.id`, or `task_thread_messages.id` (matching `applies_to`); `value` jsonb. For **subform** roots, nested cell values are stored as **`{"fields": { "<child_internal_code>": … } }`**. |

## Projects

| Table | Purpose |
|-------|---------|
| `project_lifecycle_phases` | Workspace-level phase catalog for projects (`closes_project`). |
| `projects` | `title`, `summary`, `lifecycle_phase_id`, `is_members_only`（成员制项目 vs 对全 workspace 可见）、`preferences`, **`project_rules`** jsonb（人员范围、角色策略、**`allowed_task_blueprint_ids`** 等；见 PRD REQ-DOMAIN-001）, optional `primary_responsible_user_id` (project lead / 项目负责人). |
| `project_access_grants` | `granted_user_id` + `access_level`: owner \| lead \| contributor \| observer. |

Trigger: new project → creator gets `owner` grant.

## Work Map (draft)

| Table | Purpose |
|-------|---------|
| `workspace_project_maps` | Pre-project planning surface; JSON documents for mind map and process map until promoted to a real `projects` row (`published_project_id`). |

**`mind_map_document` (client contract):** `schemaVersion: 1` with **`tree`**: array of `{ id, label, parentId, collapsed }` (same semantic shape as the standalone Project-map editor JSON export). Web app: `apps/web/src/lib/mind-map-document.ts`, outline editor route **`/app/project-map/drafts/:draftId`**.

## Workmap (canvas mind maps)

Schema **`workmap`** (migration `20260421140000_workmap_schema_workspace.sql`). Expose **`workmap`** in Supabase Dashboard → Settings → API → **Exposed schemas**.

| Table | Purpose |
|-------|---------|
| `workmap.folders` | Folder tree per `workspace_id`; `parent_id` optional. |
| `workmap.mind_maps` | Canvas mind map rows: `folder_id`, `name`, `doc_id`, **`mind_map_document`** / **`process_map_document`** jsonb (same v1 tree contract as drafts). |
| `workmap.folder_permissions` | Optional per-folder ACL (ported shape from Project-map). |
| `workmap.mind_map_permissions` | Optional per-map ACL. |
| `workmap.mind_map_ai_turns` | Canvas mind map **AI assistant** user prompts (one row per submit); `workspace_id` denormalized from `mind_maps` for RLS. Migration **`20260424103000_workmap_mind_map_ai_threads.sql`**. |
| `workmap.mind_map_ai_versions` | Immutable model outputs per turn (`model_name`, `outline_text`, optional `error_message`, optional **`mind_map_document`** jsonb snapshot of the map file at generation time); FK to `mind_map_ai_turns`. Base: **`20260424103000_workmap_mind_map_ai_threads.sql`**; column: **`20260424140000_mind_map_ai_versions_document_snapshot.sql`**. |

RLS: `public.is_workspace_participant(workspace_id)`; inserts require `created_by = auth.uid()`.

Web: `apps/web/src/lib/workmap.ts`, list + folders on **`/app/project-map`** tab **Canvas mind maps**, editor **`/app/project-map/mind/:id`** (`MindMapEditorPage`, `ReactFlowProvider` in `App.tsx`).

## Canonical phases (system reference)

| Table / type | Purpose |
|--------------|---------|
| `task_canonical_phase` | Enum: `planning` \| `doing` \| `checking` \| `archived`. |
| `task_default_accountable_party` | Enum: `creator_assigner` \| `executor` \| `reviewer` \| `none`. |
| `task_canonical_phase_registry` | One row per canonical phase: **`default_accountable_party`**（基本状态下默认当前责任人）; read-only for clients (SELECT RLS). |

## Task blueprints & workflow

| Table | Purpose |
|-------|---------|
| `task_blueprints` | Workspace-level task **type** (`internal_code`, `title`); **`is_system_blueprint`** marks seeded foundation types (e.g. `general`). |
| `project_task_blueprints` | Which blueprints are allowed in a project. |
| `task_workflow_states` | States per blueprint (`is_start_state`, `is_end_state`); optional **`canonical_phase_anchor`** ties a custom scenario state to one base phase. |
| `task_workflow_rules` | Allowed transitions (`from_state_id` → `to_state_id`, `conditions` jsonb). |

## Work tasks

| Table | Purpose |
|-------|---------|
| `work_tasks` | Unit of work: `headline`, `body` / `body_document`, `workflow_state_id`, `canonical_phase` (`planning` \| `doing` \| `checking` \| `archived` — product rollup alongside blueprint states), assignee/reporter, `assigned_by_user_id` (assigner), `confirmer_user_id` (reviewer), `supervisor_user_id`, dates, `parent_task_id`. |
| `task_checklist_items` | Checklist rows bound to a task (`title`, `is_done`, `list_position`). |
| `task_precedence_links` | Planning links: `upstream_task_id` → `downstream_task_id`, enum `task_precedence_mode`. |
| `task_workflow_history` | Status change audit. |
| `task_change_events` | General event log (`event_kind`, `details`). |

## Discussion

| Table | Purpose |
|-------|---------|
| `task_thread_messages` | Threaded posts on a task (`reply_to_message_id`). |
| `task_thread_mentions` | `(message_id, mentioned_user_id)`. |

## Timeline (aggregated activity)

| Table | Purpose |
|-------|---------|
| `activity_timeline_events` | Workspace feed of task/project/discussion actions (`action_code`, `summary`, `detail` jsonb) for the **Timeline** surface. After **`20260421100000_timeline_include_domain_task_updates.sql`**, **`task.updated`** **`detail`** may include **`prior_phase` / `next_phase`** (and workflow state ids). After **`20260421120000_timeline_task_soft_delete_events.sql`**, **`task.deleted`** / **`task.restored`** fire on **`work_tasks.deleted_at`** toggle. After **`20260422100000_timeline_workmap_mind_map_events.sql`**, **`workmap.mind_map.created`** / **`workmap.mind_map.renamed`** append from **`workmap.mind_maps`** with **`detail.mind_map_id`** / **`mind_map_name`** (and **`prior_name`** on rename). |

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
| `user_alert_feed` | In-app alerts for `recipient_user_id`; optional `audience_task_role` hint for task-centric Message routing. |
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
