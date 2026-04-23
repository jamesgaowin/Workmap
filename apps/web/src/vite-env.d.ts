/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  /** Injected via `vite.config` `define` (may be empty if unset). */
  readonly VITE_GEMINI_API_KEY: string;
  /** Optional: force a single model ID; if unset, `gemini-work-map-wbs.ts` uses the Vouchap-aligned cascade. */
  readonly VITE_GEMINI_MODEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
