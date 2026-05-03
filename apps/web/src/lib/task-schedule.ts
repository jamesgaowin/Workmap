/**
 * Planned start / due schedule: mind-map #tokens, WBS labels, and DB (timestamptz) — one shape.
 *
 * **Timezone**: All wall-clock dates/times are interpreted in the **runtime (browser) timezone**
 * (device locale). Values sent to Postgres `timestamptz` are **ISO 8601 UTC** (`Date` → `toISOString()`)
 * so the stored instant matches “this calendar day / clock time where the user is”.
 * Reads from API use full ISO strings; parsing uses `new Date(iso)` and **local** `getFullYear`…`getMinutes`.
 *
 * Legacy: plain `YYYY-MM-DD` or naive `YYYY-MM-DDTHH:mm:ss` without offset may still appear in old rows;
 * parsers keep best-effort compatibility.
 */

const YMD_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const NAIVE_LOCAL_DT = /^(\d{4})-(\d{2})-(\d{2})T(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

/** Wall-clock in local TZ → single instant as ISO UTC (for `timestamptz`). */
function localWallTimeToIsoUtc(y: number, mo: number, d: number, hh: number, mm: number, ss = 0): string {
  return new Date(y, mo - 1, d, hh, mm, ss, 0).toISOString();
}

export type ParsedScheduleComponents = {
  ymd: string;
  y: number;
  mo: number;
  d: number;
  hh: number;
  mm: number;
  ss: number;
  hasTime: boolean;
};

/** Parse DB or ISO-ish string into local calendar + optional time. */
export function parseDbScheduleComponents(raw: string | null | undefined): ParsedScheduleComponents | null {
  const s = raw?.trim();
  if (!s) return null;

  const wholeDate = s.match(YMD_ONLY);
  if (wholeDate) {
    const y = +wholeDate[1]!;
    const mo = +wholeDate[2]!;
    const d = +wholeDate[3]!;
    const ymd = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return { ymd, y, mo, d, hh: 0, mm: 0, ss: 0, hasTime: false };
  }

  const naive = s.match(NAIVE_LOCAL_DT);
  if (naive) {
    const y = +naive[1]!;
    const mo = +naive[2]!;
    const d = +naive[3]!;
    const hh = +naive[4]!;
    const mm = +naive[5]!;
    const ss = naive[6] != null ? +naive[6]! : 0;
    const ymd = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const hasTime = hh !== 0 || mm !== 0 || ss !== 0;
    return { ymd, y, mo, d, hh, mm, ss, hasTime };
  }

  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return null;
  const y = dt.getFullYear();
  const mo = dt.getMonth() + 1;
  const d = dt.getDate();
  const hh = dt.getHours();
  const mm = dt.getMinutes();
  const ss = dt.getSeconds();
  const ymd = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const hasTime = hh !== 0 || mm !== 0 || ss !== 0;
  return { ymd, y, mo, d, hh, mm, ss, hasTime };
}

/** Milliseconds for ordering (local wall-clock semantics). */
export function scheduleToComparable(raw: string | null | undefined): number | null {
  const p = parseDbScheduleComponents(raw);
  if (!p) return null;
  return new Date(p.y, p.mo - 1, p.d, p.hh, p.mm, p.ss).getTime();
}

/** Same calendar instant whether DB returned `…Z`, `…+00:00`, or legacy `YYYY-MM-DD`. */
export function scheduleInstantEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = scheduleToComparable(a ?? null);
  const cb = scheduleToComparable(b ?? null);
  if (ca === null && cb === null) return true;
  if (ca === null || cb === null) return false;
  return ca === cb;
}

/**
 * If both set and planned > due, swap so start ≤ end (same token/field semantics as mind map order).
 */
export function normalizeScheduleOrder(
  planned: string | null,
  due: string | null,
): { plannedStartOn: string | null; dueOn: string | null } {
  const a = scheduleToComparable(planned);
  const b = scheduleToComparable(due);
  if (a == null || b == null) return { plannedStartOn: planned, dueOn: due };
  if (a > b) return { plannedStartOn: due, dueOn: planned };
  return { plannedStartOn: planned, dueOn: due };
}

const HASH_SCHEDULE = /^#(\d{4}[/-]\d{2}[/-]\d{2})(?:\s+([01]?\d|2[0-3]):([0-5]\d))?/;

/**
 * First schedule in a # fragment: `#2026/05/20` or `#2026-05-20 17:30`.
 * Returns DB string and full length consumed (so headline can drop the whole token).
 */
export function matchHashScheduleToken(hashFragment: string): { dbValue: string; consumedLength: number } | null {
  const m = hashFragment.match(HASH_SCHEDULE);
  if (!m) return null;
  const ymd = m[1]!.replace(/\//g, '-');
  const [Y, Mo, D] = ymd.split('-').map((x) => +x);
  if (m[2] != null && m[3] != null) {
    const hh = +m[2]!;
    const mm = +m[3]!;
    const dbValue = localWallTimeToIsoUtc(Y, Mo, D, hh, mm, 0);
    return { dbValue, consumedLength: m[0].length };
  }
  const dbValue = localWallTimeToIsoUtc(Y, Mo, D, 0, 0, 0);
  return { dbValue, consumedLength: m[0].length };
}

/** Mind-map / WBS label token `#yyyy/MM/dd` or `#yyyy/MM/dd HH:mm` from DB value. */
export function formatScheduleTokenForMindMap(db: string | null | undefined): string | null {
  const p = parseDbScheduleComponents(db);
  if (!p) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const slash = `${p.y}/${pad(p.mo)}/${pad(p.d)}`;
  if (p.hasTime) return `${slash} ${pad(p.hh)}:${pad(p.mm)}`;
  return slash;
}

/** `<input type="datetime-local" />` value from DB (local components). */
export function toDatetimeLocalInputValue(db: string | null | undefined): string {
  const p = parseDbScheduleComponents(db);
  if (!p) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  if (p.hasTime) return `${p.ymd}T${pad(p.hh)}:${pad(p.mm)}`;
  return `${p.ymd}T00:00`;
}

/**
 * From datetime-local: date-only if time is 00:00, else full `YYYY-MM-DDTHH:mm:00`.
 */
export function fromDatetimeLocalToDb(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const [y, mo, d] = t.split('-').map((x) => +x);
    return localWallTimeToIsoUtc(y, mo, d, 0, 0, 0);
  }
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return t;
  const y = +m[1]!;
  const mo = +m[2]!;
  const d = +m[3]!;
  const hh = +m[4]!;
  const mm = +m[5]!;
  if (hh === 0 && mm === 0) return localWallTimeToIsoUtc(y, mo, d, 0, 0, 0);
  return localWallTimeToIsoUtc(y, mo, d, hh, mm, 0);
}

/** Overdue: date-only = end of that calendar day (local); with time = that instant. */
export function dueInstantForOverdueCheck(dueOn: string | null | undefined): Date | null {
  if (!dueOn?.trim()) return null;
  const p = parseDbScheduleComponents(dueOn);
  if (!p) {
    const d = new Date(dueOn);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (p.hasTime) return new Date(p.y, p.mo - 1, p.d, p.hh, p.mm, p.ss);
  return new Date(`${p.ymd}T23:59:59`);
}

export function isScheduleOverdue(dueOn: string | null | undefined, now = new Date()): boolean {
  const d = dueInstantForOverdueCheck(dueOn);
  if (!d) return false;
  return d < now;
}

/**
 * Build value for `timestamptz`: **ISO UTC** instant for the user’s local calendar date (+ optional time).
 * Avoids naive `YYYY-MM-DDTHH:mm:ss` strings that Postgres may interpret as UTC wall time.
 */
export function composeDbSchedule(ymd: string, includeTime: boolean, hh: number, mm: number): string {
  const parts = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!parts) return ymd;
  const y = +parts[1]!;
  const mo = +parts[2]!;
  const d = +parts[3]!;
  if (!includeTime) return localWallTimeToIsoUtc(y, mo, d, 0, 0, 0);
  return localWallTimeToIsoUtc(y, mo, d, hh, mm, 0);
}

/** Local calendar date (+ optional time) for UI — matches drawer summary & task table cells. */
export function formatScheduleLocalDateTime(x: ParsedScheduleComponents): string {
  const datePart = new Date(x.y, x.mo - 1, x.d).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  if (!x.hasTime) return datePart;
  return `${datePart} ${String(x.hh).padStart(2, '0')}:${String(x.mm).padStart(2, '0')}`;
}

/** One-line summary for schedule trigger (English). */
export function formatTaskScheduleSummary(planned: string | null, due: string | null): string {
  const p = planned ? parseDbScheduleComponents(planned) : null;
  const d = due ? parseDbScheduleComponents(due) : null;
  if (!p && !d) return '';
  if (!p && d) return `Due ${formatScheduleLocalDateTime(d)}`;
  if (p && d) return `${formatScheduleLocalDateTime(p)} → ${formatScheduleLocalDateTime(d)}`;
  if (p && !d) return `Starts ${formatScheduleLocalDateTime(p)}`;
  return '';
}
