function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

export function getOnboardingCompletedAt(prefs: unknown): string | null {
  const root = asRecord(prefs);
  const v2 = asRecord(root?.v2);
  const at = v2?.onboardingCompletedAt;
  return typeof at === 'string' && at.length > 0 ? at : null;
}

export function mergeOnboardingCompleted(prefs: unknown, completedAtIso: string): Record<string, unknown> {
  const root = { ...(asRecord(prefs) ?? {}) };
  const v2 = { ...(asRecord(root.v2) ?? {}) };
  v2.onboardingCompletedAt = completedAtIso;
  root.v2 = v2;
  return root;
}
