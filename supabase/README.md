# Supabase (aim.link v2)

- `migrations/20260408210000_aimlink_domain_schema.sql` — business-named schema (workspaces, projects, work tasks, assets, inbox, alerts).
- See `docs/DATABASE-SCHEMA.md` for table map and RLS overview.

## Storage

Create a bucket (e.g. `aimlink-files`) matching `ant_files.storage_bucket` default, with policies scoped by `space_id` in app logic or via Storage RLS rules.

## Local

```bash
supabase start
supabase db reset
```
