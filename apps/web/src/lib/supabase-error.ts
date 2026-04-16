/** Normalize PostgREST / Supabase client errors (not always `instanceof Error`). */
export function toErrorMessage(err: unknown, fallback = 'Request failed.'): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string' && m.trim()) return m.trim();
  }
  if (err instanceof Error && err.message.trim()) return err.message.trim();
  return fallback;
}
