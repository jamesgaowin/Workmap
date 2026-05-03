import { parseDbScheduleComponents } from '@/lib/task-schedule';

/** Task title column max width (px) — matches project detail table. */
export const TASK_TITLE_COL_MAX_WIDTH = 420;

/** Project name column in Todo table: cap layout width; cell uses middle truncation. */
export const PROJECT_NAME_COL_MAX_WIDTH = 200;

export function taskTableProfileDisplayName(
  map: Map<string, { full_name: string | null }>,
  userId: string,
): string {
  const n = map.get(userId)?.full_name;
  if (n && n.trim()) return n;
  return `${userId.slice(0, 8)}…`;
}

export function formatShortTableDate(iso: string | null): string {
  if (!iso) return '—';
  const p = parseDbScheduleComponents(iso);
  if (!p) return iso;
  const d = new Date(p.y, p.mo - 1, p.d);
  if (Number.isNaN(d.getTime())) return iso;
  const dateStr = d.toLocaleDateString(undefined, { dateStyle: 'medium' });
  if (!p.hasTime) return dateStr;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dateStr} ${pad(p.hh)}:${pad(p.mm)}`;
}

export function formatScheduleRange(planned: string | null, due: string | null): string {
  const a = formatShortTableDate(planned);
  const b = formatShortTableDate(due);
  if (a === '—' && b === '—') return '—';
  return `${a} → ${b}`;
}

export function compareDataTableSortValues(
  va: string | number | Date | null | undefined,
  vb: string | number | Date | null | undefined,
  mul: number,
): number {
  const isEmpty = (v: unknown) => v == null || v === '';
  if (isEmpty(va) && isEmpty(vb)) return 0;
  if (isEmpty(va)) return 1 * mul;
  if (isEmpty(vb)) return -1 * mul;
  if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * mul;
  if (va instanceof Date && vb instanceof Date) return (va.getTime() - vb.getTime()) * mul;
  return String(va).localeCompare(String(vb), undefined, { numeric: true }) * mul;
}

export function workflowStatusChipToneClass(label: string): string {
  const low = label.toLowerCase();
  if (low.includes('plan')) return 'aimlink-project-detail-state-chip--planning';
  if (low.includes('do') || low.includes('progress') || low.includes('active'))
    return 'aimlink-project-detail-state-chip--doing';
  if (low.includes('check') || low.includes('review') || low.includes('verify'))
    return 'aimlink-project-detail-state-chip--checking';
  if (low.includes('archiv') || low.includes('done') || low.includes('complete') || low.includes('closed'))
    return 'aimlink-project-detail-state-chip--archived';
  return 'aimlink-project-detail-state-chip--planning';
}
