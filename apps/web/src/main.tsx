const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root element');
}

function showBuildConfigError(el: HTMLElement): void {
  el.innerHTML = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:36rem;margin:3rem auto;padding:0 1.5rem;color:#171717">
      <h1 style="font-size:1.25rem;font-weight:600;margin-bottom:0.75rem">Configuration required</h1>
      <p style="color:#404040;line-height:1.6;margin-bottom:1rem">
        This deployment is missing <strong>VITE_SUPABASE_URL</strong> and/or <strong>VITE_SUPABASE_ANON_KEY</strong>.
        In Cloudflare Pages, open <strong>Settings → Environment variables</strong> and add both for
        <strong>Production</strong> and <strong>Preview</strong>. They must be present at
        <em>build time</em> (Vite embeds them when <code>npm run build</code> runs), not only at runtime.
      </p>
      <p style="color:#737373;font-size:0.875rem;line-height:1.5;margin-bottom:1rem">
        Local development: copy <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">apps/web/.env.example</code>
        to <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">apps/web/.env</code>.
      </p>
      <p style="color:#737373;font-size:0.875rem;line-height:1.5">
        Troubleshooting: open the latest Cloudflare <strong>build</strong> log and search for
        <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">[aimlink build env]</code>.
        If <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">VITE_SUPABASE_URL</code> shows <strong>no</strong>,
        those variables were not visible when <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">npm run build</code> ran.
        You can also set <strong>SUPABASE_URL</strong> / <strong>SUPABASE_ANON_KEY</strong> as build-time fallbacks with the same values.
      </p>
    </div>
  `;
}

const isProd = import.meta.env.PROD;
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const missingSupabase = !String(url ?? '').trim() || !String(key ?? '').trim();

if (isProd && missingSupabase) {
  showBuildConfigError(rootEl);
} else {
  void import('./root').then(({ mountApp }) => {
    mountApp(rootEl);
  });
}
