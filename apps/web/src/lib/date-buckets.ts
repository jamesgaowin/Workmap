/** Local calendar helpers for due / reminder grouping (legacy time lanes). */

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function parseDateOnly(s: string | null): Date | null {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export type DateBucketKey = 'overdue' | 'today' | 'week' | 'later' | 'none';

export const DATE_BUCKET_ORDER: DateBucketKey[] = ['overdue', 'today', 'week', 'later', 'none'];

export const DATE_BUCKET_LABEL: Record<DateBucketKey, string> = {
  overdue: 'Overdue',
  today: 'Due today',
  week: 'Due within 7 days',
  later: 'Due later',
  none: 'Unscheduled',
};

export function bucketForDueOn(dueOn: string | null): DateBucketKey {
  if (!dueOn) return 'none';
  const parsedDay = parseDateOnly(dueOn);
  const base = parsedDay ?? new Date(dueOn);
  if (Number.isNaN(base.getTime())) return 'none';
  const t0 = startOfDay(new Date());
  const due = startOfDay(base);
  if (due.getTime() < t0.getTime()) return 'overdue';
  if (due.getTime() === t0.getTime()) return 'today';
  const weekEnd = addDays(t0, 7);
  if (due.getTime() <= weekEnd.getTime()) return 'week';
  return 'later';
}

/** Groups by calendar day of `reminds_at` (or `none`). */
export function bucketForReminder(remindsAt: string | null): DateBucketKey {
  if (!remindsAt) return 'none';
  const d = startOfDay(new Date(remindsAt));
  const t0 = startOfDay(new Date());
  if (d.getTime() < t0.getTime()) return 'overdue';
  if (d.getTime() === t0.getTime()) return 'today';
  const weekEnd = addDays(t0, 7);
  if (d.getTime() <= weekEnd.getTime()) return 'week';
  return 'later';
}
