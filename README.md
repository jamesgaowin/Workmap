# aim.link (v2)

Greenfield repo: **Supabase** + **Cloudflare** (web) + **Expo** (app).

## Apps

| Path | Stack | Notes |
|------|--------|--------|
| [apps/web](./apps/web) | Vite, React, Tailwind | Sign-in UI modeled on legacy `saas-weblogin` / `signin`; **Supabase** email confirmation + Google OAuth |

## Cloudflare Pages

The web app lives under **`apps/web`**, but the repo root has **`package.json`** (npm workspaces) so the default build command **`npm run build`** works from **`/`**.

- **Build command:** `npm run build` (or `npm ci && npm run build` if you prefer a clean install).
- **Build output directory:** `apps/web/dist` (also declared in [`wrangler.toml`](./wrangler.toml) as `pages_build_output_dir` for Pages + Wrangler).

Do **not** leave the build running only in `apps/web` without either setting **Root directory** to `apps/web` in the dashboard *or* using the root workspace setup above.

**Rollup on Linux (Pages):** `apps/web` declares **`@rollup/rollup-linux-x64-gnu`** under `optionalDependencies` so `npm ci` on Cloudflare’s Linux builders still installs Rollup’s native binary (npm workspaces can otherwise omit it; see [npm/cli#4828](https://github.com/npm/cli/issues/4828)).

**Supabase env at build time:** Set **`VITE_SUPABASE_URL`** and **`VITE_SUPABASE_ANON_KEY`** under **Settings → Environment variables** for both **Production** and **Preview**. Vite inlines `VITE_*` during **`npm run build`**; if they are missing, the deployed site shows a configuration message instead of a blank page.

## Documentation

| Document | Purpose |
|----------|---------|
| [docs/PRD.md](./docs/PRD.md) | Product requirements (living); **independent of Vouchap** |
| [docs/PROMPTS-LOG.md](./docs/PROMPTS-LOG.md) | Archived user prompts for traceability |
| [docs/COMPONENT-LIBRARY.md](./docs/COMPONENT-LIBRARY.md) | NativeWind RN component library & legacy UI reuse |

## Cursor rules

Project rules live in `.cursor/rules/` (PRD/prompt updates, UI componentization).

Legacy architecture reference: `../aim.link` (not modified by this repo).
