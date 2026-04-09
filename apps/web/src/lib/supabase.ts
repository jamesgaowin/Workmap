import { createBrowserClient } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL ?? '';
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY ?? '';

if (!url.trim() || !anonKey.trim()) {
  console.warn(
    '[aim.link web] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy apps/web/.env.example to apps/web/.env',
  );
}

/**
 * Browser: `createBrowserClient` stores the PKCE code verifier in cookies (not localStorage),
 * which avoids "PKCE code verifier not found" after OAuth when storage is partitioned or cleared between redirects.
 * Fallback `createClient` only runs when env is empty so the module can load (e.g. CI without secrets).
 */
export const supabase =
  url.trim() && anonKey.trim()
    ? createBrowserClient(url, anonKey)
    : createClient(url, anonKey, {
        auth: {
          flowType: 'pkce',
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: true,
        },
      });
