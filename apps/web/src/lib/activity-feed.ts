import { canonicalPhaseLabel } from '@/lib/domain-model';

/** English labels for `activity_timeline_events.action_code` (Timeline UI). */
export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  'task.created': 'Task created',
  'task.updated': 'Task updated',
  'task.deleted': 'Task deleted',
  'task.restored': 'Task restored',
  'task.discussion': 'Discussion',
  'project.updated': 'Project updated',
  'workmap.mind_map.created': 'Mind map created',
  'workmap.mind_map.renamed': 'Mind map renamed',
};

export function activityActionLabel(code: string): string {
  return ACTIVITY_ACTION_LABELS[code] ?? code;
}

/** Options for Timeline "Type" filter (known codes only). */
export function timelineKnownActionFilterOptions(): { value: string; label: string }[] {
  return Object.entries(ACTIVITY_ACTION_LABELS).map(([value, label]) => ({ value, label }));
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseUuid(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return UUID_RE.test(t) ? t : null;
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Mind map id/name carried in `detail` (e.g. workmap triggers or future writers). */
export function timelineMindMapRefFromDetail(detail: Json | undefined): { id: string; name?: string } | null {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return null;
  const d = detail as Record<string, Json>;
  const id = parseUuid(d.mind_map_id ?? d.mindMapId);
  if (!id) return null;
  const n = d.mind_map_name ?? d.mindMapName;
  const name = typeof n === 'string' && n.trim() ? n.trim() : undefined;
  return name ? { id, name } : { id };
}

/** Secondary line under summary when `detail` jsonb carries useful deltas. */
export function activityDetailHint(actionCode: string, detail: Json | undefined): string | null {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return null;
  const d = detail as Record<string, Json>;
  if (actionCode === 'task.updated') {
    const prior = d.prior_phase;
    const next = d.next_phase;
    if (
      typeof prior === 'string' &&
      typeof next === 'string' &&
      prior !== next
    ) {
      return `Phase: ${canonicalPhaseLabel(prior)} → ${canonicalPhaseLabel(next)}`;
    }
  }
  if (actionCode === 'workmap.mind_map.renamed') {
    const prior = d.prior_name;
    if (typeof prior === 'string' && prior.trim()) {
      return `Previous name: ${prior.trim()}`;
    }
  }
  return null;
}
