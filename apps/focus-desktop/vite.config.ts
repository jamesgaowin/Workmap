import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'path';

function firstTrimmed(...candidates: Array<string | undefined>): string {
  for (const candidate of candidates) {
    const value = candidate?.trim();
    if (value) return value;
  }
  return '';
}

export default defineConfig(({ mode }) => {
  const envMode = mode === 'android' ? 'production' : mode;
  const fromWeb = loadEnv(envMode, path.resolve(__dirname, '../web'), '');
  const fromHere = loadEnv(envMode, __dirname, '');
  const url = firstTrimmed(process.env.VITE_SUPABASE_URL, fromHere.VITE_SUPABASE_URL, fromWeb.VITE_SUPABASE_URL);
  const anonKey = firstTrimmed(
    process.env.VITE_SUPABASE_ANON_KEY,
    fromHere.VITE_SUPABASE_ANON_KEY,
    fromWeb.VITE_SUPABASE_ANON_KEY,
  );
  const android = mode === 'android';
  return {
    base: android ? './' : '/',
    plugins: android ? [react(), viteSingleFile()] : [react()],
    clearScreen: false,
    server: { port: 5174, strictPort: true },
    envPrefix: ['VITE_'],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '../web/src'),
        ...(android
          ? {
              '@tauri-apps/api/core': path.resolve(__dirname, 'src/tauri-stub.ts'),
              '@tauri-apps/api/window': path.resolve(__dirname, 'src/tauri-window-stub.ts'),
              '@tauri-apps/plugin-opener': path.resolve(__dirname, 'src/tauri-opener-stub.ts'),
            }
          : {}),
      },
    },
    build: android
      ? { outDir: path.resolve(__dirname, '../focus-android/web'), emptyOutDir: true }
      : undefined,
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(url),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(anonKey),
    },
  };
});
