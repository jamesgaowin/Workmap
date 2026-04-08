# aim.link web (v2)

Auth and landing page **reuse the original SCSS and assets** from **`aim.link/saas-weblogin`** (`src/pages/home.email/index.scss`, `components/login/index.scss`, `src/assets/home/*`). The scrollable peach marketing shell (`antbim-home`) and fixed login card (`antbim-login`) match the legacy `/signin` layout, including the desktop “Sign in” tab when the card collapses after scroll.

**Auth implementation** uses **Supabase Auth** (not the legacy `standalone/user/*` APIs):

- **Email + password** sign-up with **email confirmation** (enable “Confirm email” in Supabase → Authentication → Providers → Email).
- **Google** via **Sign in with Google**: create OAuth credentials in Google Cloud, then paste **Web client ID + secret** into Supabase → Authentication → Google. In Google Cloud → **Authorized redirect URIs**, add Supabase’s callback exactly as shown in the Supabase Google provider settings (`https://<project-ref>.supabase.co/auth/v1/callback`), **not** your app’s `/auth/callback` URL.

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
