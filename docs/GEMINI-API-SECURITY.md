# Gemini API security (aim.link v2 Web)

## Architecture

| Layer | Responsibility |
|-------|----------------|
| **`apps/web`** | Calls Supabase Edge Function `workmap-ai` with the user JWT. No Google API key in the Vite bundle. |
| **`workmap-ai`** | Holds `GEMINI_API_KEY` (Supabase secret). Validates session via `auth.getUser()`. Builds system prompts server-side. |
| **Google Cloud** | Restrict key by API; rotate if ever exposed in an old frontend build. |

Build-time env (Cloudflare Pages / local): only **`VITE_SUPABASE_URL`** and **`VITE_SUPABASE_ANON_KEY`**.

## Configure secrets (server only)

```bash
cd aim.link-v2   # repo root
supabase secrets set GEMINI_API_KEY=your_key_here
supabase functions deploy workmap-ai
```

Optional Edge env:

- `WORKMAP_AI_ALLOWED_ORIGINS` — production web Origins (e.g. `https://appv2.aim.link`)
- `GEMINI_MODEL_ALLOWLIST` / `GEMINI_MODEL_FIXED` / `GEMINI_MODEL_DEFAULT` — server-side model policy. Do **not** use retired IDs such as `gemini-1.5-flash` (404). Default cascade: `gemini-3.5-flash` → `gemini-3-flash` → `gemini-2.5-flash` → `gemini-3.1-flash-lite` → `gemini-2.5-flash-lite` (see `workmap-ai/gemini-free-tier-models.ts`).

## Do not

- Put `VITE_GEMINI_API_KEY` or `EXPO_PUBLIC_GEMINI_API_KEY` in Cloudflare, `.env`, or source.
- Commit keys matching `AIza…` (pre-commit hook blocks staged leaks).
- Ship an old `apps/web/dist` built before the Edge proxy migration (may embed a browser-side key).

## Ops checklist

- [ ] `GEMINI_API_KEY` only in Supabase secrets (exact name)
- [ ] `workmap-ai` deployed after security updates
- [ ] Cloudflare build env has **no** Gemini `VITE_*` keys
- [ ] Rebuild and deploy web if production might still serve a pre-2026-05-01 bundle
- [ ] GCP: API restrictions + usage alerts
- [ ] Rotate key if an old bundle or doc ever contained a real key

## Verify web bundle

```bash
npm run build -w @aimlink/web
grep -rE 'AIza|generativelanguage|VITE_GEMINI_API' apps/web/dist
# Expect no matches
```

## Pre-commit

```bash
pip3 install --user pre-commit
export PATH="$HOME/Library/Python/3.9/bin:$PATH"   # adjust for your Python version
pre-commit install
```
