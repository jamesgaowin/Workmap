/**
 * Logs whether Supabase-related env vars are visible to the build (no values printed).
 * On Cloudflare Pages, open the deployment log and search for "[aimlink build env]".
 */
const t = (s) => String(s ?? '').trim();

console.log('[aimlink build env] CF_PAGES=', process.env.CF_PAGES ?? '(not set)');
console.log('[aimlink build env] VITE_SUPABASE_URL:', t(process.env.VITE_SUPABASE_URL) ? 'yes' : 'no');
console.log('[aimlink build env] VITE_SUPABASE_ANON_KEY:', t(process.env.VITE_SUPABASE_ANON_KEY) ? 'yes' : 'no');
console.log('[aimlink build env] SUPABASE_URL (fallback name):', t(process.env.SUPABASE_URL) ? 'yes' : 'no');
console.log('[aimlink build env] SUPABASE_ANON_KEY (fallback name):', t(process.env.SUPABASE_ANON_KEY) ? 'yes' : 'no');

const urlSet = !!(t(process.env.VITE_SUPABASE_URL) || t(process.env.SUPABASE_URL));
const anonSet = !!(t(process.env.VITE_SUPABASE_ANON_KEY) || t(process.env.SUPABASE_ANON_KEY));
if (anonSet && !urlSet) {
  console.log(
    '[aimlink build env] hint: Supabase anon key is set but project URL is missing — add VITE_SUPABASE_URL (e.g. https://<project-ref>.supabase.co) for Production + Preview, then redeploy.',
  );
}
