# Workmap — Database schema (Supabase / Postgres)

Business-oriented table and column names. App UI copy stays English.

**`work_tasks` → `tasks`:** If discussion insert fails with `relation "public.work_tasks" does not exist`, apply **`20260429183000_fix_work_tasks_references_after_rename.sql`** (replaces trigger bodies and RLS subqueries that still named `work_tasks`).

**Role / column naming (2026-04-30):** Apply **`20260430180000_role_storage_naming_alignment.sql`** — `workspace_memberships.access_role` uses **`primary_admin`** (not `owner`); `project_access_grants.access_level` uses **`project_manager` / `project_assistant` / `project_member` / `project_observer`**; **`tasks`** columns **`creator_user_id`**, **`assigner_user_id`**, **`reviewer_user_id`**, **`observer_user_id`**; enum **`task_default_accountable_party`** includes **`assignee`** (replaces `executor`); **`user_alert_feed.audience_task_role`** uses **`assignee` / `observer`** for task roles where applicable.

**Upgrading from legacy `20260408120000_*`:** Do **not** only run `20260408210000_*` on a DB that already has the old tables. Apply migrations in repo order:  
1) `20260408200000_drop_legacy_aimlink_schema_20260408120000.sql` — removes old tables, triggers (`on_auth_user_created`), and helper functions  
2) `20260408210000_aimlink_domain_schema.sql` — creates the business-named schema  

Or reset the Supabase project (dev) and run `supabase db push` from scratch (**all data in old tables is lost**).

## Tenancy

| Table | Purpose |
|-------|---------|
| `user_profiles` | One row per `auth.users`: `full_name`, `email`, `avatar_url`, `default_workspace_id`. |
| `workspaces` | Tenant (company) root; `public_slug`, `preferences`, `created_by_user_id`. |
| `workspace_memberships` | `(workspace_id, member_user_id)` with `access_role`: **primary_admin** \| admin \| member \| guest; optional `external_sync` jsonb for directory / external system linkage. **Product UI labels** map as: **primary_admin**+admin → **Admin**, member → **Member**, guest → **Guest**（见 **`docs/PRD.md`** · REQ-DOMAIN-001）。 |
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
| `workspace_field_values` | `host_record_id` points at `projects.id`, `tasks.id`, or `task_thread_messages.id` (matching `applies_to`); `value` jsonb. For **subform** roots, nested cell values are stored as **`{"fields": { "<child_internal_code>": … } }`**. |

## Projects

| Table | Purpose |
|-------|---------|
| `project_lifecycle_phases` | Workspace-level phase catalog for projects (`closes_project`). |
| `projects` | `title`, `summary`, `lifecycle_phase_id`, `is_members_only`（成员制项目 vs 对全 workspace 可见）、`preferences`, **`project_rules`** jsonb（人员范围、角色策略、**`allowed_task_blueprint_ids`** 等；见 PRD REQ-DOMAIN-001）, optional **`primary_responsible_user_id`**（UI：**Project Manager** 人选，须为项目参与者）. |
| `project_access_grants` | `granted_user_id` + `access_level`: **project_manager** \| **project_assistant** \| **project_member** \| **project_observer**. **Product UI labels**: **project_manager** → **Project Manager**, **project_assistant** → **Project Assistant**, **project_member** \| **project_observer** → **Project Member**（**project_observer** 只读；见 **`docs/PRD.md`** · REQ-DOMAIN-001）。 |

Trigger: new project → creator gets **`project_manager`** grant.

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
| `task_default_accountable_party` | Enum: `creator_assigner` \| **`assignee`** \| `reviewer` \| `none`. |
| `task_canonical_phase_registry` | One row per canonical phase: **`default_accountable_party`**（基本状态下默认当前责任人）; read-only for clients (SELECT RLS). |

## Task blueprints & workflow

| Table | Purpose |
|-------|---------|
| `task_blueprints` | Workspace-level task **type** (`internal_code`, `title`); **`is_system_blueprint`** marks seeded foundation types (default `internal_code` **`task`** with display **`title` = Task**; migration **`20260430214000_task_blueprint_default_internal_code_task.sql`** keeps legacy `general` readable). **Workspace INSERT** seeds via **`after_workspace_insert_default_task_blueprint`**: PDCA rows in **`task_workflow_status`** + default **`task_workflow_rules`** (migration **`20260714180000_fix_workspace_default_blueprint_pdca.sql`** — replaces broken legacy `task_workflow_states` / open·done seed). **`created_by_user_id`** optional FK to `auth.users` (who created the type — migration **`20260430193000_task_blueprints_created_by_user.sql`**). **`retired_at`** when set: type not assignable to new tasks / inactive in settings UI. **`preferences`** jsonb may include **`workflow_state_control`**: `manual` (default; status editable in task UI) \| `auto` (status driven by rules/automation; task detail hides manual status control). |
| `project_task_blueprints` | Which blueprints are allowed in a project. |
| `task_workflow_status` | States per blueprint (`is_start_state`, `is_end_state`); **`internal_code`** is one of `planning` \| `doing` \| `checking` \| `archived` (phase bucket). **Several rows may share the same `internal_code`** (different `display_label`). Legacy **`UNIQUE (blueprint_id, internal_code)`** removed — migration **`20260430200000_task_workflow_status_drop_unique_blueprint_internal_code.sql`**; index **`idx_task_workflow_status_blueprint_phase`**. |
| `task_workflow_rules` | Allowed transitions (`from_state_id` → `to_state_id`, `conditions` jsonb: **`visible_roles`** is an array but **TaskWorkflowVisualEditor** enforces **exactly one role per rule**. DB uniqueness: index **`task_workflow_rules_blueprint_path_primary_role_uniq`** on `(blueprint_id, from_state_id, to_state_id, lower(trim(coalesce(conditions #>> '{visible_roles,0}', 'participant'))))` — migration **`20260429210000_task_workflow_rules_unique_by_path_and_role.sql`** (replaces legacy **`UNIQUE (blueprint_id, from_state_id, to_state_id)`**). Optional `source_handle` / `target_handle`; `require_comment`, etc. |

## Tasks

| Table | Purpose |
|-------|---------|
| `tasks` | Unit of work: `headline`, `body` / `body_document`, **`reference_code`** (optional human-readable id per project; unique when set — migration **`20260429200000_task_reference_code.sql`**), `workflow_state_id`, **`assignee_user_id`**（**Assignee**）, **`creator_user_id`**（**Creator**）, **`assigner_user_id`**（**Assigner**）, **`reviewer_user_id`**（**Reviewer**）, **`observer_user_id`**（**Observer**）, dates, `parent_task_id`. **Auto workflow**（**`workflow_state_control = auto`**，或**未显式写 `manual`** 的**系统默认** **`task_blueprints`** · **`internal_code` ∈ `task` / `general`** 且 **`is_system_blueprint`**）：当任务处于 **planning**、**assignee** 已填且 **`planned_start_on` 为空或 `<= now()`** 时，由 **`20260502203000_tasks_auto_planning_to_doing.sql`** + **`20260503210000_auto_planning_to_doing_system_default_task.sql`**（触发器 + 可选 **`pg_cron`** 调用 **`internal_batch_auto_planning_to_doing`**) 自动将 **`workflow_state_id`** 推进至蓝本 **doing** 首状态，并写 **`task_workflow_history`**（**`actor_user_id` NULL**）。显式 **`preferences.workflow_state_control = manual`** 时**不**自动推进。阶段匹配以 **`task_workflow_status.internal_code`** 为准（**`canonical_phase_anchor`** 只在 code 不是四基本态时回退）— 迁移 **`20261021150000_fix_pdca_phase_by_internal_code.sql`**，避免旧 Open 起始态锚点 **`doing`** 把任务卡在 Planning。 |
| `task_checklist_items` | Checklist rows bound to a task (`title`, `is_done`, `list_position`, optional **`assignee_user_id`** check-item owner). When set, trigger syncs parent **`tasks.reviewer_user_id`**. Migration **`20260429140000_task_detail_info_structure.sql`** + checklist trigger replaced in **`20260430180000_role_storage_naming_alignment.sql`**. |
| `task_precedence_links` | Planning links: `upstream_task_id` → `downstream_task_id`, enum `task_precedence_mode`. |
| `task_workflow_history` | Status change audit. |
| `task_change_events` | General event log (`event_kind`, `details`). |
| `task_focus_sessions` | Personal focus timer. **`task_id` optional**. **`work_minutes` / `rest_minutes`** (1–60) are the dial marks. **`status`**: `running` \| `paused` \| `stopped`. **`phase`**: `work` \| `rest`. Owner-only RLS. Migration **`20261021183000_task_focus_sessions.sql`**. |
| `task_focus_entries` | Comment captured during a focus session (`elapsed_ms`, `comment`). **`thread_message_id`** is set only when the session was linked to a task (discussion copy, no mentions). |

## Discussion

| Table | Purpose |
|-------|---------|
| `task_thread_messages` | Threaded posts on a task (`reply_to_message_id`). **`message_scope`**: `discussion` (task log / chat) \| `workflow_outcome` (shown under task outcomes) \| `focus` (focus-timer note in the task log). Default `discussion`. Migrations **`20260429140000_task_detail_info_structure.sql`**, **`20261021200000_task_thread_message_scope_focus.sql`**. |
| `task_thread_mentions` | `(message_id, mentioned_user_id)`. |

## Timeline (aggregated activity)

| Table | Purpose |
|-------|---------|
| `activity_timeline_events` | Workspace feed of task/project/discussion actions (`action_code`, `summary`, `detail` jsonb) for the **Timeline** surface. `task.updated` detail includes workflow state deltas (`prior_state` / `next_state`). `task.deleted` / `task.restored` fire on **`tasks.deleted_at`** toggle. After **`20260422100000_timeline_workmap_mind_map_events.sql`**, **`workmap.mind_map.created`** / **`workmap.mind_map.renamed`** append from **`workmap.mind_maps`** with **`detail.mind_map_id`** / **`mind_map_name`** (and **`prior_name`** on rename). |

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
| `user_alert_feed` | In-app alerts for `recipient_user_id`; optional **`audience_task_role`** hint for task-centric Message routing（任务侧典型值：**`assignee`**、**`reviewer`**、**`observer`**、**`assigner`**、**`creator`** 等；迁移 **`20260430180000_*`** 将历史 **`executor` / `supervisor`** 数据更新为新键）。**Peer insert**：除 **`user_alert_rw`**（本人收件）外，迁移 **`20260429203000_user_alert_feed_task_urge_insert.sql`** 增加 **`user_alert_task_peer_insert`**，允许 **`category = task_urge`**、`about_kind = task` 且发送者对 **`about_id`** 任务 **`may_open_project`**、收件人与发送人同属 **`workspace_id`** 时向**他人**插入提醒（任务 **Urge**）。 |
| `outbound_message_jobs` | Async delivery (authenticated denied; use `service_role`). |
| `workspace_activity_feed` | Append-only feed for realtime / websocket fanout. |

## Billing (`crm` schema)

Adaven-CRM product adapter reads/writes these tables with the Hub service role. Members read entitlements via RPC.

| Table / RPC | Purpose |
|-------------|---------|
| `crm.sku_edition` | Plan catalog (`WORKSPACE_TRIAL_30`, `WORKSPACE_TEAM_MONTHLY`, `WORKSPACE_TEAM_YEARLY`, `WORKMAP_AI_CREDIT_PACK`). |
| `crm.sku_addon` | Reference add-on pricing. |
| `crm.workspace_orders` | Orders keyed by **`workspace_id`** (not `space_id`). `source` = `registration` \| `ops_grant` \| `purchase`. |
| `crm.workspace_ai_monthly_usage` | UTC-month Work Map AI turn counts. |
| `crm.get_workspace_entitlements(p_workspace_id)` | Member-readable snapshot: subscription, members, projects, AI quota. |
| `crm.assert_can_invite_member` / `assert_can_create_project` / `consume_workmap_ai_turn` | Gates used by invitation RPC, project RPC, and `workmap-ai`. |

Creating a workspace fires **`trg_workspaces_crm_on_created`** → 30-day `WORKSPACE_TRIAL_30` order.

## RLS helpers

- `is_workspace_participant(workspace_id)`
- `may_open_project(project_id)`

## Apply

```bash
supabase db push
```

**Supabase Realtime (task detail live sync)**: migration **`20260503180000_realtime_publication_task_detail.sql`** adds **`tasks`**, **`task_thread_messages`**, **`activity_timeline_events`**, **`task_workflow_history`**, **`task_precedence_links`**, **`task_checklist_items`**, **`workspace_field_values`** to publication **`supabase_realtime`** when present. You can still enable or verify tables in the Dashboard. Create Storage bucket aligned with `uploaded_assets.bucket_name` default (`aimlink-files`).
