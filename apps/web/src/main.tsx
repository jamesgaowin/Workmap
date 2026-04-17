import { installAppFavicon } from '@/lib/document-meta';

installAppFavicon();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root element');
}

function showBuildConfigError(
  el: HTMLElement,
  detail: { missingUrl: boolean; missingKey: boolean },
): void {
  const missing: string[] = [];
  if (detail.missingUrl) {
    missing.push(
      '<strong>VITE_SUPABASE_URL</strong> (Supabase → Project Settings → API → <em>Project URL</em>, e.g. <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">https://&lt;ref&gt;.supabase.co</code>)',
    );
  }
  if (detail.missingKey) {
    missing.push(
      '<strong>VITE_SUPABASE_ANON_KEY</strong> (same screen → <em>anon public</em> key)',
    );
  }
  const missingList = missing.length
    ? `<ul style="margin:0.5rem 0 1rem 1.1rem;padding:0;color:#404040;line-height:1.6">${missing.map((m) => `<li style="margin-bottom:0.35rem">${m}</li>`).join('')}</ul>`
    : '';

  el.innerHTML = `
    <div style="font-family:system-ui,-apple-system,sans-serif;max-width:36rem;margin:3rem auto;padding:0 1.5rem;color:#171717">
      <h1 style="font-size:1.25rem;font-weight:600;margin-bottom:0.75rem">Configuration required</h1>
      <p style="color:#404040;line-height:1.6;margin-bottom:0.75rem">
        This build is missing the following (embedded at <em>build time</em> by Vite):
      </p>
      ${missingList}
      <p style="color:#404040;line-height:1.6;margin-bottom:1rem">
        In Cloudflare Pages, open <strong>Settings → Environment variables</strong> and add the missing name(s) for
        <strong>Production</strong> and <strong>Preview</strong>, then trigger a new deployment.
        Build-time fallbacks with the same values also work: <strong>SUPABASE_URL</strong>, <strong>SUPABASE_ANON_KEY</strong>,
        <strong>PUBLIC_SUPABASE_URL</strong>, <strong>PUBLIC_SUPABASE_ANON_KEY</strong>.
      </p>
      <p style="color:#737373;font-size:0.875rem;line-height:1.5;margin-bottom:1rem">
        Local development: copy <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">apps/web/.env.example</code>
        to <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">apps/web/.env</code>.
      </p>
      <p style="color:#737373;font-size:0.875rem;line-height:1.5">
        Troubleshooting: open the latest Cloudflare <strong>build</strong> log and search for
        <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">[aimlink build env]</code>.
        Each line reports <strong>yes</strong> if that variable name was visible when <code style="background:#f5f5f5;padding:0.1rem 0.35rem;border-radius:4px">npm run build</code> ran.
      </p>
    </div>
  `;
}

const isProd = import.meta.env.PROD;
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
const missingUrl = !String(url ?? '').trim();
const missingKey = !String(key ?? '').trim();
const missingSupabase = missingUrl || missingKey;

if (isProd && missingSupabase) {
  showBuildConfigError(rootEl, { missingUrl, missingKey });
} else {
  void import('./root').then(({ mountApp }) => {
    mountApp(rootEl);
  });
}
