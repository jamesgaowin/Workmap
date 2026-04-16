# aim.link v2 Web — deployment checklist

## Environment

- **VITE_SUPABASE_URL** — project URL
- **VITE_SUPABASE_ANON_KEY** — anon (public) key
- **Build**: Node ≥ 18; from repo root `npm ci` then `npm run build`

## Pre-flight

1. `npm run typecheck`
2. `npm run build` — note Vite chunk-size warnings; see `docs/ANTD-OVERRIDES.md` for CSS strategy
3. Confirm Supabase migrations applied for the target project (`supabase db push` or CI)

## Deploy (Cloudflare Pages typical)

1. Connect repo; set **build command** `npm run build`, **output directory** `apps/web/dist` (or per monorepo settings)
2. Inject `VITE_*` env vars in the Pages project
3. **Preview** deployment before production promote

## Rollback

- Revert Git tag / previous Pages deployment in the dashboard
- If a bad migration shipped, restore DB from backup before rollback; do not rely on client-only rollback for schema

## Post-deploy smoke

- Sign in (email / Google per environment)
- `/app/projects` list + detail
- `/app/tasks` and `/app/todo` load without console errors
