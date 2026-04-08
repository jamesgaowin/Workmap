# aim.link web (v2)

Auth UI matches **overseas** deployment: **`saas-weblogin`** branch `origin/master-oversea` / page **`login.new`** — white `antbim-home` shell, **`antbim-login1`** panel SCSS (`login.new/components/login/index.scss`), assets under `src/assets/home` and `src/assets/en` (e.g. `register_user.svg`). This is **not** the domestic long-scroll `home.email` `/signin` layout.

**Auth implementation** uses **Supabase Auth** (not the legacy `standalone/user/*` APIs):

- **Email + password** sign-up with **email confirmation** (enable “Confirm email” in Supabase → Authentication → Providers → Email). The UI can **resend** the confirmation message (`auth.resend`); redirect uses **`/auth/callback`**, which calls **`exchangeCodeForSession`** when `?code=` is present (PKCE), then provisions a **default workspace** if the user has none.
- **Google** via **Sign in with Google**: create OAuth credentials in Google Cloud, then paste **Web client ID + secret** into Supabase → Authentication → Google. In Google Cloud → **Authorized redirect URIs**, add Supabase’s callback exactly as shown in the Supabase Google provider settings (`https://<project-ref>.supabase.co/auth/v1/callback`), **not** your app’s `/auth/callback` URL.
- **Signed-in users** who open **`/signin`** are redirected to **`/app`**.

## Redirect URLs (Authentication → URL configuration)

Add **both** (adjust host for production):

- `http://localhost:5173/auth/callback` — OAuth PKCE return + optional email confirmation landing (set Site URL / Redirect URLs).
- `http://localhost:5173/auth/reset-password` — password recovery email.

**Site URL** can be `http://localhost:5173` for local dev.

## Run

```bash
cd apps/web
cp .env.example .env
npm install
npm run dev
```

## Build (e.g. Cloudflare Pages)

- Build command: `npm run build`
- Output directory: `dist`
- Root directory: `apps/web` (if the Pages project mounts the monorepo)
