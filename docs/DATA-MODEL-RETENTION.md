# Data model — retained v2 scope (English UI)

This maps **user-visible modules** from `aim-link-v2-feature-inventory.csv` (rows marked **保留=1**) to **Supabase tables and fields**. Code paths are omitted.

## Tenancy & people

| Capability | Tables & fields |
|------------|-----------------|
| Workspace / “organization” | `workspaces` (`id`, `name`, `preferences`, `created_by_user_id`, …) |
| Membership & roles | `workspace_memberships` (`workspace_id`, `member_user_id`, `access_role` **primary_admin** / admin / member / guest, `feature_caps` jsonb) |
| User profile | `user_profiles` (`id` = auth user, `full_name`, `avatar_url`, `default_workspace_id`) |
| Switch organization | Same tables; client sets `user_profiles.default_workspace_id` |

## Projects & lists (项目 → 清单 → 任务)

| Capability | Tables & fields |
|------------|-----------------|
| Project | `projects` (`workspace_id`, `title`, `summary`, `lifecycle_phase_id`, `archived_at`, `deleted_at`, `primary_responsible_user_id`, …) |
| Project list (清单) | `project_lists` (`project_id`, `workspace_id`, `title`, `sort_order`, `is_default`, `archived_at`, `deleted_at`) |
| Task | `tasks` (`project_id`, `workspace_id`, `blueprint_id`, `list_id`, `parent_task_id`, `headline`, `body`, **`reference_code`** readable id, `workflow_state_id`, **`assignee_user_id`**, **`reviewer_user_id`**, **`creator_user_id`**, **`assigner_user_id`**, **`observer_user_id`**, `reporter_user_id`, `due_on`, `deleted_at`, …) |
| Task checklist | `task_checklist_items` (`task_id`, `title`, `is_done`, optional **`assignee_user_id`** row owner; DB trigger may set parent **`tasks.reviewer_user_id`**) |
| Workflow states | `task_workflow_status`, `task_blueprints`, `project_task_blueprints`, `task_workflow_rules`, `task_workflow_history` |
| Dependencies | `task_precedence_links` |

## Collaboration & timeline

| Capability | Tables & fields |
|------------|-----------------|
| Task discussion (专项讨论) | `task_thread_messages` (`task_id`, `author_user_id`, `content`, `reply_to_message_id`, **`message_scope`** `discussion` \| `workflow_outcome`), `task_thread_mentions` |
| Activity / Dynamic | `activity_timeline_events` (`workspace_id`, `project_id`, `task_id`, `actor_user_id`, `action_code`, `summary`, `detail`, `created_at`) — populated by triggers on task/project/message changes |
| In-app messages / bell | `user_alert_feed` (`recipient_user_id`, `subject`, `detail`, `seen_at`, …) |
| To-do / workbench | `personal_inbox_items` (`owner_user_id`, `linked_task_id`, `linked_project_id`, `progress`, …) |

## Files

| Capability | Tables & fields |
|------------|-----------------|
| Project Files tab | `uploaded_assets`, `project_asset_links` (`project_id`, `asset_id`, `caption`, `deleted_at`) |
| Task attachments | `task_asset_bindings` |

## Tags & org structure

| Capability | Tables & fields |
|------------|-----------------|
| Project tags (settings) | `workspace_tags` (`tag_kind = project`), `project_tag_assignments` |
| Task tags (settings) | `workspace_tags` (`tag_kind = task`), `task_tag_assignments` |
| KA / multi-level org | `org_units` (`parent_org_unit_id`, `name`, `sort_order`), `org_unit_members` (`org_unit_id`, `member_user_id`, `title`) |

## Access control (settings)

| Capability | Tables & fields |
|------------|-----------------|
| Project participants | `project_access_grants` (`project_id`, `granted_user_id`, **`access_level`** = **`project_manager` / `project_assistant` / `project_member` / `project_observer`**, `capability_overrides`) |
| Feature toggles per member | `workspace_memberships.feature_caps` (e.g. `{"project_map": false}`) |
| Workspace admin | `workspace_memberships.access_role` in (**`primary_admin`**, **`admin`**) — used by RLS helper **`is_workspace_admin`** |

## Recycle bin (settings)

| Capability | Tables & fields |
|------------|-----------------|
| Soft delete | `projects.deleted_at`, `tasks.deleted_at`, `project_lists.deleted_at`, `uploaded_assets.deleted_at`, `project_asset_links.deleted_at` |
| Restore / purge | Rows visible to workspace admins via RLS; client sets `deleted_at` / `deleted_by_user_id` to restore or clear |

## Auth (weblogin scope)

| Capability | Tables & fields |
|------------|-----------------|
| Email / OAuth | Supabase `auth.users` + `user_profiles` |
| Legal modals | Client-only copy; optional future `legal_acceptances` table not required for v2 MVP |

## Migration order

Apply SQL files in `supabase/migrations/` by timestamp through `20260415180000_v2_retention_domain.sql`.
