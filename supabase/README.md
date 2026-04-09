# Supabase (aim.link v2)

- `migrations/20260408200000_drop_legacy_aimlink_schema_20260408120000.sql` — only if you previously applied the removed `20260408120000_*` migration; drops those objects before the rename.
- `migrations/20260408210000_aimlink_domain_schema.sql` — business-named schema (workspaces, projects, work tasks, assets, inbox, alerts).
- `migrations/20260409140000_workspace_default_blueprint_project_lead.sql` — per-workspace default **general** task blueprint (Open → Done), backfill, and `projects.primary_responsible_user_id`.
- `migrations/20260410120000_create_personal_workspace_rpc.sql` — **`public.create_personal_workspace()`** for first-time web sign-in. **Required** for production: if not applied, the API may report *Could not find the function … in the schema cache*.
- `migrations/20260411140000_create_personal_workspace_bypass_rls.sql` — updates that RPC to **`SET LOCAL row_security = off`** before insert. **Apply if you see** *new row violates row-level security policy for table "workspaces"* **when calling the RPC** (SECURITY DEFINER alone does not bypass RLS for the session role on PostgreSQL).
- Run via **`supabase db push`** / **`supabase migration up`**, or paste each file into **Dashboard → SQL Editor**. New functions may take a short time to appear in the API schema cache.
- See `docs/DATABASE-SCHEMA.md` for table map, RLS overview, and upgrade order.

## Storage

Create a bucket (e.g. `aimlink-files`) matching `ant_files.storage_bucket` default, with policies scoped by `space_id` in app logic or via Storage RLS rules.

## Local

```bash
supabase start
supabase db reset
```
