/**
 * Google AI Studio free-tier model order (May 2026).
 * Aligns with Vouchap `gemini-proxy` / `gemini-helper` — text-only Work Map (no image_url).
 */

export const GEMINI_SAFE_FALLBACK_MODEL = 'gemini-3.5-flash';

/** Non-zero RPM/RPD on typical free tier; try in this order. */
export const GEMINI_FREE_TIER_MODEL_ORDER = [
  'gemini-3.5-flash',
  'gemini-3-flash',
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-2.5-flash-lite',
] as const;

export const GEMINI_PRIMARY_MODEL = GEMINI_FREE_TIER_MODEL_ORDER[0];

/** Long prompts: use highest-RPD lite — not Pro (0 quota on free tier). */
export const GEMINI_COMPLEX_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

export function normalizeGeminiModelId(model: string): string {
  let s = model.trim();
  if (s.startsWith('models/')) s = s.slice('models/'.length);
  return s.toLowerCase();
}

export function isGeminiModelAllowedOnFreeTier(model: string): boolean {
  const id = normalizeGeminiModelId(model);
  return GEMINI_FREE_TIER_MODEL_ORDER.some((p) => id === p || id.startsWith(`${p}-`));
}

/** Block Pro / 1.5 / 2.0 / 2 Flash — 0 RPM on typical free tier. */
export function isGeminiModelBlockedOnFreeTier(model: string): boolean {
  const id = normalizeGeminiModelId(model);
  if (!id.startsWith('gemini')) return true;
  if (/\bpro\b|gemini-.*-pro|pro-preview/.test(id)) return true;
  if (/gemini-1\.5/.test(id)) return true;
  if (/gemini-2\.0/.test(id)) return true;
  if (/gemini-2-flash/.test(id) && !/gemini-2\.5/.test(id)) return true;
  return !isGeminiModelAllowedOnFreeTier(id);
}

export function pickAllowedGeminiModel(preferred: string, envDefault = ''): string {
  const p = preferred.trim();
  if (p && !isGeminiModelBlockedOnFreeTier(p)) return p;
  const fromEnv = envDefault.trim();
  if (fromEnv && !isGeminiModelBlockedOnFreeTier(fromEnv)) return fromEnv;
  return GEMINI_SAFE_FALLBACK_MODEL;
}

export function buildFreeTierModelOrder(preferComplexFallback: boolean): string[] {
  const base = [...GEMINI_FREE_TIER_MODEL_ORDER];
  if (!preferComplexFallback) return base;
  const primary = base[0];
  const complex = GEMINI_COMPLEX_FALLBACK_MODEL;
  const rest = base.filter((m) => m !== primary && m !== complex);
  return [primary, complex, ...rest];
}

export function filterFreeTierModels(models: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of models) {
    const id = raw.trim();
    if (!id || seen.has(id) || isGeminiModelBlockedOnFreeTier(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.length > 0 ? out : [GEMINI_SAFE_FALLBACK_MODEL];
}
