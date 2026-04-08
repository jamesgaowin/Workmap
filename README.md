# aim.link (v2)

Greenfield repo: **Supabase** + **Cloudflare** (web) + **Expo** (app).

## Apps

| Path | Stack | Notes |
|------|--------|--------|
| [apps/web](./apps/web) | Vite, React, Tailwind | Sign-in UI modeled on legacy `saas-weblogin` / `signin`; **Supabase** email confirmation + Google OAuth |

## Documentation

| Document | Purpose |
|----------|---------|
| [docs/PRD.md](./docs/PRD.md) | Product requirements (living); **independent of Vouchap** |
| [docs/PROMPTS-LOG.md](./docs/PROMPTS-LOG.md) | Archived user prompts for traceability |
| [docs/COMPONENT-LIBRARY.md](./docs/COMPONENT-LIBRARY.md) | NativeWind RN component library & legacy UI reuse |

## Cursor rules

Project rules live in `.cursor/rules/` (PRD/prompt updates, UI componentization).

Legacy architecture reference: `../aim.link` (not modified by this repo).
