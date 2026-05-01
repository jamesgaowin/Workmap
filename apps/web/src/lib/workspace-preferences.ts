export type V2FeatureNavKey = 'todo' | 'tasks' | 'projects' | 'activity' | 'projectMap';

export type V2FeatureNav = Record<V2FeatureNavKey, boolean>;

const DEFAULT_FEATURE_NAV: V2FeatureNav = {
  todo: true,
  tasks: true,
  projects: true,
  activity: true,
  projectMap: true,
};

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

/** Reads `workspaces.preferences.v2.featureNav` (missing keys default to enabled). */
export function parseWorkspaceFeatureNav(rawPrefs: unknown): V2FeatureNav {
  const root = asRecord(rawPrefs);
  const v2 = asRecord(root?.v2);
  const fn = asRecord(v2?.featureNav);
  const out = { ...DEFAULT_FEATURE_NAV };
  (Object.keys(DEFAULT_FEATURE_NAV) as V2FeatureNavKey[]).forEach((k) => {
    if (fn && fn[k] === false) out[k] = false;
  });
  return out;
}

/** Todo module in the shell merges legacy **Todo** + **Task** nav; either flag enables `/app/todo`. */
export function effectiveTodoNavEnabled(fn: V2FeatureNav): boolean {
  return fn.todo || fn.tasks;
}

/** Deep-merge feature toggles into existing `workspaces.preferences` JSON. */
export function mergeWorkspaceFeatureNav(
  existingPrefs: unknown,
  patch: Partial<Record<V2FeatureNavKey, boolean>>,
): Record<string, unknown> {
  const root = asRecord(existingPrefs) ?? {};
  const v2 = { ...(asRecord(root.v2) ?? {}) };
  const prevFn = { ...(asRecord(v2.featureNav) ?? {}) };
  const nextFn = { ...prevFn };
  (Object.keys(patch) as V2FeatureNavKey[]).forEach((k) => {
    const v = patch[k];
    if (v === undefined) return;
    nextFn[k] = v;
  });
  v2.featureNav = nextFn;
  return { ...root, v2 };
}

/** `preferences.v2.workMapAiEnabled` — default true unless explicitly `false` (third-party Work Map AI). */
export function parseWorkspaceWorkMapAiEnabled(rawPrefs: unknown): boolean {
  const root = asRecord(rawPrefs);
  const v2 = asRecord(root?.v2);
  if (v2 && v2.workMapAiEnabled === false) return false;
  return true;
}

/** Merge Work Map AI toggle into `workspaces.preferences` JSON (alongside {@link mergeWorkspaceFeatureNav}). */
export function mergeWorkspaceWorkMapAiEnabled(
  existingPrefs: unknown,
  workMapAiEnabled: boolean,
): Record<string, unknown> {
  const root = asRecord(existingPrefs) ?? {};
  const v2 = { ...(asRecord(root.v2) ?? {}) };
  v2.workMapAiEnabled = workMapAiEnabled;
  return { ...root, v2 };
}
