import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

/** Resolve Supabase env for Vite `define` (fixes Cloudflare Pages + monorepo where `process.env` must be read explicitly). */
function resolveSupabaseEnv(mode: string) {
  const fromFiles = loadEnv(mode, path.resolve(__dirname), '');
  const url =
    process.env.VITE_SUPABASE_URL?.trim() ||
    process.env.SUPABASE_URL?.trim() ||
    fromFiles.VITE_SUPABASE_URL?.trim() ||
    fromFiles.SUPABASE_URL?.trim() ||
    '';
  const anonKey =
    process.env.VITE_SUPABASE_ANON_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim() ||
    fromFiles.VITE_SUPABASE_ANON_KEY?.trim() ||
    fromFiles.SUPABASE_ANON_KEY?.trim() ||
    '';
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
