# aim.link web (v2)

Web **`/signin`** UI follows legacy **`saas-weblogin`** page **`login.new`** (Git branch **`origin/master-oversea`** for reference): white **`aimlink-auth-shell`** layout, **`aimlink-login-panel`** BEM prefix in SCSS (ported from `login.new/components/login/index.scss`), assets under `src/assets/home` and `src/assets/en` (e.g. `register_user.svg`, `login-new-top-mark.svg` — byte copy of legacy `saas-weblogin` `home/antLoge.svg` on `origin/master-oversea`). This is **not** the long-scroll `home.email` marketing `/signin` layout.

**Auth implementation** uses **Supabase Auth** (not the legacy `standalone/user/*` APIs):

- **Email + password** sign-up with **email confirmation** (enable “Confirm email” in Supabase → Authentication → Providers → Email). The UI can **resend** the confirmation message (`auth.resend`); redirect uses **`/auth/callback`**, which calls **`exchangeCodeForSession`** when `?code=` is present (PKCE), then provisions a **default workspace** if the user has none.
- **Google** via **Sign in with Google**: create OAuth credentials in Google Cloud, then paste **Web client ID + secret** into Supabase → Authentication → Google. In Google Cloud → **Authorized redirect URIs**, add Supabase’s callback exactly as shown in the Supabase Google provider settings (`https://<project-ref>.supabase.co/auth/v1/callback`), **not** your app’s `/auth/callback` URL.
- **PKCE verifier:** The web client uses **`@supabase/ssr` → `createBrowserClient`**, which keeps the PKCE **code verifier in cookies** (not `localStorage`). **`/auth/callback`** must **not** call **`exchangeCodeForSession`** manually: **`detectSessionInUrl`** runs the exchange once inside **`auth.initialize()`**; a second exchange clears the verifier and triggers “code verifier not found”. You must still finish the flow on the **same origin** (avoid mixing hosts or opening the link in another browser/device).
- **Signed-in users** who open **`/signin`** are redirected to **`/app`**.

## Redirect URLs (Authentication → URL configuration)

Add **both** (adjust host for production):

- `http://localhost:5173/auth/callback` — OAuth PKCE return + optional email confirmation landing (set Site URL / Redirect URLs).
- `http://localhost:5173/auth/reset-password` — password recovery email.

**Site URL** can be `http://localhost:5173` for local dev.

**Production (Cloudflare Pages custom domain)** — example: **`https://appv2.aim.link`** (DNS → your Pages project). Callbacks use **`window.location.origin`**, so **no code change** when the domain changes; you must allowlist URLs in Supabase:

- **Site URL:** `https://appv2.aim.link` (or your canonical origin).
- **Redirect URLs:** include  
  `https://appv2.aim.link/auth/callback` and  
  `https://appv2.aim.link/auth/reset-password`  
  (keep localhost entries too if you develop locally).

Google Cloud **Authorized redirect URIs** still list only **`https://<project-ref>.supabase.co/auth/v1/callback`** (Supabase → Google provider), not `appv2.aim.link`.

## Signed-in app (`/app`)

**Browser tab (legacy parity):** Tab icons come from **`src/assets/app/`** (byte copies of the archived Aim.link desktop **`public/`** favicon set). **`main.tsx`** calls **`installAppFavicon()`** so Vite emits correct URLs (and may inline the `.ico` as a data URL); logged-in **`document.title`** follows **`src/lib/document-meta.ts`** (`AppLayout` / `/organization`). **`/signin`** keeps **`Sign in — aim.link`**.

**Desktop shell UI parity (traceable reuse)** — logged-in routes render inside **`.ant4-pc`** (see `AppLayout`). Theme CSS variables are ported into **`aimlink-web-theme-scope.scss`** from the archived desktop **`theme.scss`**. The project list keeps the same **`ant4-*`** surface as the archived **`project/`** module, with styles in **`aimlink-web-project-port.scss`** (ported from `project/index.scss` + `list.view/index.scss`). This keeps visual diffs against the old tree meaningful; full feature parity (filters, grouping, board/table views, etc.) is not in scope for the first web iteration.

**Project detail page** — structured parity work is tracked in **`docs/PROJECT-DETAIL-PARITY-CHECKLIST.md`** (checkboxes `PD-xxx`). Reference tokens, legacy paths, out-of-scope items, and **`?view=`** URL convention: **`docs/PROJECT-DETAIL-PARITY-SCOPE.md`**. Manual RLS / signed-URL / remove-file matrix: **`docs/PROJECT-DETAIL-RLS-MANUAL-TEST.md`**.

After login, **`/app`** redirects to **`/app/projects`**. Flow (aligned with legacy **create project → roster → assign**):

1. **New project** — creates a `projects` row, links the workspace **general** task blueprint (`internal_code = general`), and grants the creator **owner** on `project_access_grants` (DB trigger).
2. **Participants** — add users who are already in **`workspace_memberships`** as `project_access_grants` (contributor by default).
3. **Project lead** — optional `projects.primary_responsible_user_id` (maps to legacy **项目负责人**); must be a current participant.
4. **Tasks** — create **`work_tasks`** with optional **`assignee_user_id`** (maps to legacy **任务负责人**).

Apply migration **`20260409140000_workspace_default_blueprint_project_lead.sql`** so each workspace gets the default **Open → Done** blueprint (new workspaces via trigger; existing workspaces backfilled).

## Environment variables

| Variable | When |
|----------|------|
| `VITE_SUPABASE_URL` | **Build time** (Vite embeds into the bundle) |
| `VITE_SUPABASE_ANON_KEY` | **Build time** |
| `SUPABASE_*` / `PUBLIC_SUPABASE_*` | **Build time** (same values; accepted as fallbacks) |

**Cloudflare Pages:** add both in **Settings → Environment variables** for **Production** and **Preview**, then redeploy. Without them, production shows an on-page “Configuration required” notice instead of the app.

Build-time fallbacks **`SUPABASE_URL`** / **`SUPABASE_ANON_KEY`** are also read (see root **`vite.config.ts`** `define`). After push, check Cloudflare’s **build** log for **`[aimlink build env]`** (`yes`/`no` only)—if **`VITE_*`** stay **`no`**, the build container did not receive those variables. Full troubleshooting: repo **root `README.md` → Cloudflare Pages**.

## Run

```bash
cd apps/web
cp .env.example .env
npm install
npm run dev
```

From the **monorepo root**, use `npm run dev` (workspace) or `npm run dev -w @aimlink/web`.

## Build (e.g. Cloudflare Pages)

**Preferred (monorepo root):** from repository root, `npm ci && npm run build` — output is **`apps/web/dist`**. See root [`README.md`](../../README.md) and [`wrangler.toml`](../../wrangler.toml).

**Alternative:** set the Pages **Root directory** to `apps/web`, then build command `npm run build` and output directory `dist`.
