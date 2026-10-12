/**
 * Logs whether Supabase-related env vars are visible to the build (no values printed).
 * On Cloudflare Pages, open the deployment log and search for "[workmap build env]".
 */
const t = (s) => String(s ?? '').trim();

console.log('[workmap build env] CF_PAGES=', process.env.CF_PAGES ?? '(not set)');
console.log('[workmap build env] VITE_SUPABASE_URL:', t(process.env.VITE_SUPABASE_URL) ? 'yes' : 'no');
console.log('[workmap build env] VITE_SUPABASE_ANON_KEY:', t(process.env.VITE_SUPABASE_ANON_KEY) ? 'yes' : 'no');
console.log('[workmap build env] SUPABASE_URL (fallback name):', t(process.env.SUPABASE_URL) ? 'yes' : 'no');
console.log('[workmap build env] SUPABASE_ANON_KEY (fallback name):', t(process.env.SUPABASE_ANON_KEY) ? 'yes' : 'no');
console.log('[workmap build env] PUBLIC_SUPABASE_URL (fallback name):', t(process.env.PUBLIC_SUPABASE_URL) ? 'yes' : 'no');
console.log('[workmap build env] PUBLIC_SUPABASE_ANON_KEY (fallback name):', t(process.env.PUBLIC_SUPABASE_ANON_KEY) ? 'yes' : 'no');

const urlSet = !!(
  t(process.env.VITE_SUPABASE_URL) ||
  t(process.env.SUPABASE_URL) ||
  t(process.env.PUBLIC_SUPABASE_URL)
);
const anonSet = !!(
  t(process.env.VITE_SUPABASE_ANON_KEY) ||
  t(process.env.SUPABASE_ANON_KEY) ||
  t(process.env.PUBLIC_SUPABASE_ANON_KEY)
);
if (anonSet && !urlSet) {
  console.log(
    '[workmap build env] hint: anon key is visible but project URL is not — add VITE_SUPABASE_URL (value: https://<project-ref>.supabase.co from Supabase → Settings → API).',
  );
}
if (urlSet && !anonSet) {
  console.log(
    '[workmap build env] hint: project URL is visible but anon key is not — add VITE_SUPABASE_ANON_KEY (Settings → API → anon public).',
  );
}
