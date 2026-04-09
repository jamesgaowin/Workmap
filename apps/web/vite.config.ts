import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

function firstTrimmed(
  ...candidates: Array<string | undefined>
): string {
  for (const c of candidates) {
    const s = c?.trim();
    if (s) return s;
  }
  return '';
}

/** Resolve Supabase env for Vite `define` (fixes Cloudflare Pages + monorepo where `process.env` must be read explicitly). */
function resolveSupabaseEnv(mode: string) {
  const fromFiles = loadEnv(mode, path.resolve(__dirname), '');
  const url = firstTrimmed(
    process.env.VITE_SUPABASE_URL,
    process.env.SUPABASE_URL,
    process.env.PUBLIC_SUPABASE_URL,
    fromFiles.VITE_SUPABASE_URL,
    fromFiles.SUPABASE_URL,
    fromFiles.PUBLIC_SUPABASE_URL,
  );
  const anonKey = firstTrimmed(
    process.env.VITE_SUPABASE_ANON_KEY,
    process.env.SUPABASE_ANON_KEY,
    process.env.PUBLIC_SUPABASE_ANON_KEY,
    fromFiles.VITE_SUPABASE_ANON_KEY,
    fromFiles.SUPABASE_ANON_KEY,
    fromFiles.PUBLIC_SUPABASE_ANON_KEY,
  );
  return { url, anonKey };
}

export default defineConfig(({ mode }) => {
  const { url, anonKey } = resolveSupabaseEnv(mode);

  return {
    plugins: [react()],
    resolve: {
      alias: { '@': path.resolve(__dirname, 'src') },
    },
    server: { port: 5173 },
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(anonKey),
    },
  };
});
