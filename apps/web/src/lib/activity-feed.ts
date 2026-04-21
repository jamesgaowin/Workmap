import { canonicalPhaseLabel } from '@/lib/domain-model';

/** English labels for `activity_timeline_events.action_code` (Timeline UI). */
export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  'task.created': 'Task created',
  'task.updated': 'Task updated',
  'task.deleted': 'Task deleted',
  'task.restored': 'Task restored',
  'task.discussion': 'Discussion',
  'project.updated': 'Project updated',
};

export function activityActionLabel(code: string): string {
  return ACTIVITY_ACTION_LABELS[code] ?? code;
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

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
  return null;
}
