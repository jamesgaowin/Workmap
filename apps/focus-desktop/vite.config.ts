import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

function firstTrimmed(...candidates: Array<string | undefined>): string {
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (value) return value;
  }
  return '';
}

export default defineConfig(({ mode }) => {
  const fromWeb = loadEnv(mode, path.resolve(__dirname, '../web'), '');
  const fromHere = loadEnv(mode, __dirname, '');
  const url = firstTrimmed(process.env.VITE_SUPABASE_URL, fromHere.VITE_SUPABASE_URL, fromWeb.VITE_SUPABASE_URL);
  const anonKey = firstTrimmed(
    process.env.VITE_SUPABASE_ANON_KEY,
    fromHere.VITE_SUPABASE_ANON_KEY,
    fromWeb.VITE_SUPABASE_ANON_KEY,
  );
  return {
    plugins: [react()],
    clearScreen: false,
    server: { port: 5174, strictPort: true },
    envPrefix: ['VITE_'],
    resolve: {
      alias: { '@': path.resolve(__dirname, '../web/src') },
    },
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(anonKey),
    },
  };
});
