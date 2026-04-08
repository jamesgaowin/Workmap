# Supabase (aim.link v2)

- `migrations/20260408200000_drop_legacy_aimlink_schema_20260408120000.sql` — only if you previously applied the removed `20260408120000_*` migration; drops those objects before the rename.
- `migrations/20260408210000_aimlink_domain_schema.sql` — business-named schema (workspaces, projects, work tasks, assets, inbox, alerts).
- `migrations/20260409140000_workspace_default_blueprint_project_lead.sql` — per-workspace default **general** task blueprint (Open → Done), backfill, and `projects.primary_responsible_user_id`.
- See `docs/DATABASE-SCHEMA.md` for table map, RLS overview, and upgrade order.

## Storage

Create a bucket (e.g. `aimlink-files`) matching `ant_files.storage_bucket` default, with policies scoped by `space_id` in app logic or via Storage RLS rules.

## Local

```bash
supabase start
supabase db reset
```
