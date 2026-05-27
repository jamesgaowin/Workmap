# workmap-ai

Server-side Work Map AI (`generate_wbs` / `refine_outline`). Uses Google Gemini; API key only in Function secrets (`GEMINI_API_KEY`).

## Security

- **`verify_jwt = true`** (`supabase/config.toml`): callers must send a valid Supabase session JWT.
- Function **re-validates** the user via `auth.getUser()` using `Authorization` + `SUPABASE_ANON_KEY`.
- **System prompts are built only on the server**; client fields `systemInstruction` / `modelOverride` are ignored.
- **`WORKMAP_AI_ALLOWED_ORIGINS`**: comma-separated browser Origins; empty or `*` allows any Origin header policy as documented in `index.ts`.
- Gemini `generateContent` uses **`x-goog-api-key`** header (key not in URL query string).

## Deploy

```bash
cd /path/to/aim.link-v2
supabase functions deploy workmap-ai
```

After code changes, redeploy only — no new web build unless client invoke paths change.

## Secrets

| Name | Required |
|------|----------|
| `GEMINI_API_KEY` | Yes |
| `WORKMAP_AI_ALLOWED_ORIGINS` | No |
| `GEMINI_MODEL_ALLOWLIST` | No |
| `GEMINI_MODEL_FIXED` | No |
| `GEMINI_MODEL_DEFAULT` | No — prefer `gemini-3.5-flash`; **do not** use `gemini-1.5-flash` (404) |

**Free-tier try order** (when fixed/allowlist not set): `gemini-3.5-flash` → `gemini-3-flash` → `gemini-2.5-flash` → `gemini-3.1-flash-lite` → `gemini-2.5-flash-lite`. Pro / 1.5 / 2.0 models are skipped. Long prompts use `gemini-3.1-flash-lite` after the primary model (not `gemini-2.5-pro`).

Use exact name **`GEMINI_API_KEY`** (not `gemini_api_key`).

See `docs/GEMINI-API-SECURITY.md`.
