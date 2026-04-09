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

Optional **fallback names** (same build-time requirement): **`SUPABASE_URL`** / **`SUPABASE_ANON_KEY`** and **`PUBLIC_SUPABASE_URL`** / **`PUBLIC_SUPABASE_ANON_KEY`**. The root **`npm run build`** runs **`scripts/log-build-env.mjs`** first; in the Cloudflare build log, lines prefixed **`[aimlink build env]`** show **`yes` / `no`** for whether each name is set (values are never printed). If both **`VITE_*`** lines are **`no`**, the build never saw those variables—**trigger a new deployment** after saving them.

**If the dashboard shows variables but the log stays `no`:** confirm they are attached to **this** Pages project and environment (**Production** vs **Preview** branch deploy); use **Plaintext** (or ensure secrets still participate in the **build** step—Workers-only bindings do not apply to static **`vite build`**). If the Pages **Root directory** is **`apps/web`**, environment variables must still be available to the process that runs **`npm run build`** from that root (prefer configuring the **repo root** as Pages root and keep **`npm run build`** as documented above so one `package.json` owns the pipeline).

**SPA routing on Pages:** If there is **no** top-level **`404.html`**, Cloudflare serves unknown paths as an SPA (see [Serving Pages](https://developers.cloudflare.com/pages/configuration/serving-pages/)). Do **not** add Netlify-style **`/* /index.html 200`** in **`_redirects`** — Pages rejects it as an infinite loop and the rule is ignored.

## Documentation

| Document | Purpose |
|----------|---------|
| [docs/PRD.md](./docs/PRD.md) | Product requirements (living); **independent of Vouchap** |
| [docs/PROMPTS-LOG.md](./docs/PROMPTS-LOG.md) | Archived user prompts for traceability |
| [docs/COMPONENT-LIBRARY.md](./docs/COMPONENT-LIBRARY.md) | NativeWind RN component library & legacy UI reuse |

## Cursor rules

Project rules live in `.cursor/rules/` (PRD/prompt updates, UI componentization).

Legacy architecture reference: `../aim.link` (not modified by this repo).
