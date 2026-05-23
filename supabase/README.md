# Supabase (aim.link v2)

- `migrations/20260408200000_drop_legacy_aimlink_schema_20260408120000.sql` — only if you previously applied the removed `20260408120000_*` migration; drops those objects before the rename.
- `migrations/20260408210000_aimlink_domain_schema.sql` — business-named schema (workspaces, projects, work tasks, assets, inbox, alerts).
- `migrations/20260409140000_workspace_default_blueprint_project_lead.sql` — per-workspace default **general** task blueprint (Open → Done), backfill, and `projects.primary_responsible_user_id`.
- `migrations/20260410120000_create_personal_workspace_rpc.sql` — **`public.create_personal_workspace()`** for first-time web sign-in. **Required** for production: if not applied, the API may report *Could not find the function … in the schema cache*.
- `migrations/20260411140000_create_personal_workspace_bypass_rls.sql` — updates that RPC to **`SET LOCAL row_security = off`** before insert. **Apply if you see** *new row violates row-level security policy for table "workspaces"* **when calling the RPC** (SECURITY DEFINER alone does not bypass RLS for the session role on PostgreSQL).
- `migrations/20260417180000_workspace_create_triggers_bypass_rls.sql` — **`SET LOCAL row_security = off`** inside **`after_workspace_insert_owner_membership`** and **`after_workspace_insert_default_task_blueprint`** so nested inserts (memberships, default **general** blueprint) succeed; adds **`public.create_workspace_as_owner(text)`** RPC; widens **`workspace_memberships_insert`** so the creator may insert their own membership row (**`primary_admin`** after **`20260430180000_*`**). **Required** if creating a workspace from the Web reports RLS on **`workspaces`** / nested tables.
- `migrations/20260430180000_role_storage_naming_alignment.sql` — **roles & task columns**: `workspace_memberships.access_role` **`primary_admin`**; `project_access_grants.access_level` **`project_*`**; **`tasks`** **`creator_user_id` / `assigner_user_id` / `reviewer_user_id` / `observer_user_id`**; enum **`assignee`**; alert/inbox keys aligned. Apply on environments that already ran older migrations that used legacy literals.
- `migrations/20260415180000_v2_retention_domain.sql` — **v2 retained scope**: `project_lists`, task `list_id` + reviewer column (historically `confirmer_user_id` before **`20260430180000_*`**), soft delete + admin recycle paths, `org_units` / `org_unit_members`, `workspace_tags` + assignments, `project_asset_links`, `activity_timeline_events` + triggers, `workspace_memberships.feature_caps`.
- `migrations/20260422100000_timeline_workmap_mind_map_events.sql` — **Timeline**: append **`activity_timeline_events`** when **`workmap.mind_maps`** is created or renamed (**`detail.mind_map_id` / `mind_map_name`**, **`prior_name`** on rename).
- `migrations/20260416103000_inbox_alerts_mentions_storage.sql` — **automation + files**: triggers to populate `personal_inbox_items` + `user_alert_feed` on assignee/reviewer role changes (plus backfill), `@mention` inbox/alerts, Storage bucket **`aimlink-files`** RLS (path prefix = `workspace_id`), and split `project_asset_links` policies so participants can soft-delete links.
- `functions/workmap-ai/index.ts` — Work Map AI proxy (Edge Function; provider-neutral name). The browser calls this function with a **JWT**; it calls Gemini using server-side **`GEMINI_API_KEY`**. **`supabase/config.toml`** sets **`verify_jwt = true`**; the function also runs **`auth.getUser()`**. **System prompts are built only inside the function** (clients send `userText` + structured fields, not `systemInstruction`). Gemini requests use **`x-goog-api-key`** (not URL `?key=`). Optional env: **`WORKMAP_AI_ALLOWED_ORIGINS`**, **`GEMINI_MODEL_ALLOWLIST`**, **`GEMINI_MODEL_FIXED`**. See **`docs/GEMINI-API-SECURITY.md`** and **`functions/workmap-ai/README.md`**.
- Run via **`supabase db push`** / **`supabase migration up`**, or paste each file into **Dashboard → SQL Editor**. New functions may take a short time to appear in the API schema cache.
- See `docs/DATA-MODEL-RETENTION.md` for the feature-to-table map for the retained CSV scope.
- See `docs/DATABASE-SCHEMA.md` for table map, RLS overview, and upgrade order.

## Storage

Migration **`20260416103000`** creates the private bucket **`aimlink-files`** and policies: object key must be `{workspace_id}/...` and the user must be a workspace participant. The web app uploads via this bucket and writes rows in `uploaded_assets` + `project_asset_links`.

## Local

```bash
supabase start
supabase db reset
```
