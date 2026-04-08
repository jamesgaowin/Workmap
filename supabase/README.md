# Supabase (aim.link v2)

- `migrations/20260408120000_aimlink_workspace_project_task_platform.sql` — core workspace, project/task lifecycle, todos, notifications, OAuth bridge.
- See `docs/DATABASE-SCHEMA.md` for table map and RLS overview.

## Storage

Create a bucket (e.g. `aimlink-files`) matching `ant_files.storage_bucket` default, with policies scoped by `space_id` in app logic or via Storage RLS rules.

## Local

```bash
supabase start
supabase db reset
```
