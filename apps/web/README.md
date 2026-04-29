# aim.link web (v2)

Web **`/signin`** UI follows legacy **`saas-weblogin`** page **`login.new`** (Git branch **`origin/master-oversea`** for reference): white **`aimlink-auth-shell`** layout, **`aimlink-login-panel`** BEM prefix in SCSS (ported from `login.new/components/login/index.scss`), assets under `src/assets/home` and `src/assets/en` (e.g. `register_user.svg`, `login-new-top-mark.svg` — byte copy of legacy `saas-weblogin` `home/antLoge.svg` on `origin/master-oversea`). This is **not** the long-scroll `home.email` marketing `/signin` layout.

**Wordmarks:** use **`src/lib/brand-logos.ts`** — **`AIMLINK_LOGO_DARK_ON_LIGHT`** (`login-new-top-mark.svg`) on **light** surfaces (`/signin`, `/organization` main column); **`AIMLINK_LOGO_LIGHT_ON_DARK`** (`logo-header.svg`) on the **dark** app header (`--nav-bg`).

**Auth implementation** uses **Supabase Auth** (not the legacy `standalone/user/*` APIs):

- **Email + password** sign-up with **email confirmation** (enable “Confirm email” in Supabase → Authentication → Providers → Email). If you use **email OTP** (magic link / code) instead of link-only confirmation, set the **Confirm signup** template to include **`{{ .Token }}`** (Supabase may deliver **6** or **8** digits depending on project settings). This app expects **`SIGNUP_EMAIL_OTP_LENGTH`** in **`src/lib/auth-helpers.ts`** (default **8**) — **change that constant** if your dashboard uses a different OTP length. The **`/signin`** UI (**`register-done`**) collects that code and calls **`verifyOtp({ email, token, type: 'email' })`** (`verifySignupEmailOtp`); it can also **resend** the signup message (`auth.resend` with `type: 'signup'`). The **email not confirmed** login branch offers the same **Verify code** path. Redirect still uses **`/auth/callback`** for link-based flows, which relies on **`detectSessionInUrl`** / **`auth.initialize()`** for PKCE (do **not** call **`exchangeCodeForSession`** twice). After a session exists, **`navigateToPostAuthLanding`** (`src/lib/workspace-gate.ts`) sends the user to **`/organization`** when they have **no workspace memberships** or **no valid `user_profiles.default_workspace_id`**, otherwise to **`/app`**. On **`/organization`**, pick an existing tenant or **Create organization** (inserts **`workspaces`**; trigger adds **`workspace_memberships`**; then updates **`user_profiles.default_workspace_id`**).
- **Google** via **Sign in with Google**: create OAuth credentials in Google Cloud, then paste **Web client ID + secret** into Supabase → Authentication → Google. In Google Cloud → **Authorized redirect URIs**, add Supabase’s callback exactly as shown in the Supabase Google provider settings (`https://<project-ref>.supabase.co/auth/v1/callback`), **not** your app’s `/auth/callback` URL.
- **PKCE verifier:** The web client uses **`@supabase/ssr` → `createBrowserClient`**, which keeps the PKCE **code verifier in cookies** (not `localStorage`). **`/auth/callback`** must **not** call **`exchangeCodeForSession`** manually: **`detectSessionInUrl`** runs the exchange once inside **`auth.initialize()`**; a second exchange clears the verifier and triggers “code verifier not found”. You must still finish the flow on the **same origin** (avoid mixing hosts or opening the link in another browser/device).
- **Signed-in users** who open **`/signin`** are redirected to **`/organization`** or **`/app`** via the same workspace gate as OAuth callback.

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

### “Error sending confirmation email” (signup / resend)

That string comes from **Supabase Auth (GoTrue)** when it cannot deliver the message — the web app only surfaces `auth.signUp` / `auth.resend` errors. Fix it in the **Supabase project**, not in Vite:

1. **Dashboard → Project Settings → Auth** (or **Authentication → Emails**): configure **Custom SMTP** (Resend, SendGrid, Postmark, SES, etc.). The built-in provider has **low quotas**; heavy testing or production almost always needs custom SMTP.
2. Check **SMTP host / port / user / password**, **Sender email** (must be allowed by the provider), and TLS mode. A rejected sender or bad credentials often surfaces as this generic error.
3. **Logs → Auth** (or **Edge Functions / Postgres** logs if you route mail elsewhere): open the failed request for the real upstream reason.
4. **Authentication → URL configuration**: ensure **Site URL** and **Redirect URLs** include your app’s **`/auth/callback`** (see above). A bad `emailRedirectTo` alone usually yields a different error, but keep the allowlist correct.
5. **Rate limits**: wait and retry, or use custom SMTP with your own limits.

#### `unexpected_failure` (shown as `Error sending confirmation email (unexpected_failure)`)

That **`unexpected_failure`** value is GoTrue’s **generic** `error_code` when sending mail failed — it does **not** name the root cause. You must read **Dashboard → Logs → Auth** for the same timestamp as the failed **`/signup`** or **`/otp`** / resend request: the log line usually includes a JSON field such as **`"error":"unencrypted connection"`**, **`535`**, **`timeout`**, or an SMTP provider message.

Typical fixes (match your provider’s docs):

| Symptom in Auth logs | What to try |
|----------------------|-------------|
| **`unencrypted connection`** | Wrong TLS mode: use **port 587 + STARTTLS**, or **465 + SSL/TLS** as required by the host; do not mix implicit TLS on 587 unless the provider says so. |
| **Authentication failed / 535** | User/password or API key wrong; for API-key SMTP products, confirm you use the **SMTP password** they assign, not the public API key format if they differ. |
| **`534 5.7.9 Application-specific password required`** (**Gmail** / `gsmtp`) | The Google account has **2-Step Verification**. You cannot use the normal Gmail password in Supabase SMTP. Either: (1) create an **App Password** — Google Account → **Security** → **2-Step Verification** → **App passwords** — then use that 16-character value as the SMTP password in Supabase (user stays your full `@gmail.com` address), or (2) switch SMTP to **Resend / SendGrid / Postmark / SES** (recommended for production volume and deliverability). See [Google: Sign in with App Passwords](https://support.google.com/accounts/answer/185833). |
| **Sender / domain not verified** | Verify the **From** domain (SPF/DKIM) in Resend, SES, etc.; use an address the provider allows. |
| **Timeout / connection refused** | Firewall, wrong host/port, or **provider outage** — check the provider’s status page. |

If logs show no extra detail, copy the **`error_id`** from the browser **Network** tab response body and open a ticket with **Supabase support** (instance-specific issues have been reported in the past).

After SMTP is valid, retry **Sign up** or **Resend verification code**. The UI also shows **`(code)`** or **`(HTTP status)`** after the message when the API returns them (`describeAuthError` in `src/lib/auth-helpers.ts`).

## Signed-in app (`/app`)

**Browser tab (legacy parity):** Tab icons come from **`src/assets/app/`** (byte copies of the archived Aim.link desktop **`public/`** favicon set). **`main.tsx`** calls **`installAppFavicon()`** so Vite emits correct URLs (and may inline the `.ico` as a data URL); logged-in **`document.title`** follows **`src/lib/document-meta.ts`** (`AppLayout` / `/organization`). **`/signin`** keeps **`Log In — aim.link`**.

**Desktop shell UI parity (traceable reuse)** — logged-in routes render inside **`.ant4-pc`** (see `AppLayout`). Theme CSS variables are ported into **`aimlink-web-theme-scope.scss`** from the archived desktop **`theme.scss`**. The project list keeps the same **`ant4-*`** surface as the archived **`project/`** module, with styles in **`aimlink-web-project-port.scss`** (ported from `project/index.scss` + `list.view/index.scss`). This keeps visual diffs against the old tree meaningful; full feature parity (filters, grouping, board/table views, etc.) is not in scope for the first web iteration.

**Project detail page** — structured parity work is tracked in **`docs/PROJECT-DETAIL-PARITY-CHECKLIST.md`** (checkboxes `PD-xxx`). Reference tokens, legacy paths, out-of-scope items, and **`?view=`** URL convention: **`docs/PROJECT-DETAIL-PARITY-SCOPE.md`**. Manual RLS / signed-URL / remove-file matrix: **`docs/PROJECT-DETAIL-RLS-MANUAL-TEST.md`**.

After login, **`/app`** index redirects to **`/app/todo`** (default module). Flow for creating projects (aligned with legacy **create project → roster → assign**):

1. **New project** — creates a `projects` row, links the workspace **general** task blueprint (`internal_code = general`), and grants the creator **`project_manager`** on `project_access_grants` (DB trigger; migration **`20260430180000_role_storage_naming_alignment.sql`** aligns stored `access_level` values).
2. **Participants** — add users who are already in **`workspace_memberships`** as `project_access_grants` (**`project_member`** by default).
3. **Project Manager (designation)** — optional `projects.primary_responsible_user_id` (product UI: **Project Manager** person; not the same as `project_access_grants.access_level`); must be a current participant.
4. **Tasks** — create **`tasks`** with optional **`assignee_user_id`** (maps to legacy **任务负责人**).

Apply migration **`20260409140000_workspace_default_blueprint_project_lead.sql`** so each workspace gets the default **Open → Done** blueprint (new workspaces via trigger; existing workspaces backfilled).

## Environment variables

| Variable | When |
|----------|------|
| `VITE_SUPABASE_URL` | **Build time** (Vite embeds into the bundle) |
| `VITE_SUPABASE_ANON_KEY` | **Build time** |
| `SUPABASE_*` / `PUBLIC_SUPABASE_*` | **Build time** (same values; accepted as fallbacks) |
| `VITE_GEMINI_API_KEY` | **Build time** (optional; Work Map Chat composer → Gemini WBS). `EXPO_PUBLIC_GEMINI_API_KEY` / `GEMINI_API_KEY` are merged in `vite.config.ts` into `import.meta.env.VITE_GEMINI_API_KEY`. |
| `VITE_GEMINI_MODEL` | **Build time** (optional; if unset, Work Map WBS uses a **Vouchap-aligned model cascade** starting with **`gemini-1.5-flash`**. Set this to force a **single** model ID.) |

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

## Domain model — workspace custom fields (“custom form”)

Per **`docs/PRD.md` · REQ-DOMAIN-001**, structured custom data uses **`workspace_field_definitions`** + **`workspace_field_values`** (no separate “form” table).

1. **Schema** (`workspace_field_definitions`): per workspace, **`applies_to`** = **`task`**, **`project`**, or **`task_comment`** (message row). Each field has **`internal_code`**, **`display_label`**, **`data_shape`** (`text`, `number`, `boolean`, `date`, `select`, `multi_select`, `url`, `json`, **`subform`**), **`choice_options`** where needed, **`list_position`**, optional **`parent_definition_id`** (child fields nested under a **`subform`** root).
2. **Values** (`workspace_field_values`): one row per `(workspace_id, applies_to, definition_id, host_record_id)` — **`host_record_id`** is **`tasks.id`**, **`projects.id`**, or **`task_thread_messages.id`** matching **`applies_to`**; payload in **`value` (jsonb)**. For a **`subform`** root definition, store nested answers as **`{ "fields": { "<child_internal_code>": <jsonb> } }`** (one **`workspace_field_values`** row for the subform root).
3. **UI** (`WorkspaceCustomFieldsPanel`): shared panel; **`TaskCustomFieldsPanel`** wraps **`applies_to = task`**. **`TaskDetailDrawer`** also mounts comment fields (**`task_comment`**) per message; **Project Overview** mounts **`applies_to = project`**.

Workspace admins can insert definitions via SQL or a future **Settings → Custom fields** screen; until then, use Supabase SQL or Table Editor. After **`20260420200000_custom_field_subform_and_task_comment_host.sql`**, enum and **`subform`** / **`parent_definition_id`** are available.

## Work Map (Web)

**`/app/project-map`** (**`ProjectMapPage`**) has **Draft maps** ( **`workspace_project_maps`** ), **Canvas mind maps** ( **`workmap.folders`** / **`workmap.mind_maps`** — expose schema **`workmap`** in Supabase API settings), and **Published projects**. Draft editing: **`/app/project-map/drafts/:draftId`** (**`ProjectMapDraftEditorPage`**): **Save** persists **`title`**, **`mind_map_document`** (v1 **`tree`**), **`process_map_document`**. Canvas editing: **`/app/project-map/mind/:mindMapId`** (**`MindMapEditorPage`**, wrapped in **`ReactFlowProvider`** in **`App.tsx`**), debounced saves to **`workmap.mind_maps`**. Outline uses **four spaces per indent level** in Work Map Text mode (mind map editor and `mind-map-document` helpers). **Publish as project** (drafts) requires no unsaved changes. See **`docs/DATABASE-SCHEMA.md`**, **`src/lib/mind-map-document.ts`**, **`src/lib/workmap.ts`**. Styles: **`aimlink-web-project-map-port.scss`**, **`aimlink-web-mindmap-editor.scss`**.
