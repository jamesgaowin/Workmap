/**
 * Shared schedule clock for mind-map `#` dates and the flowchart time axis.
 * Instants are whole minutes after `originDate` at 00:00, so a day is always 1440 minutes.
 */

export const MINUTES_PER_QUARTER_HOUR = 15;
export const MINUTES_PER_HOUR = 60;
export const MINUTES_PER_DAY = 1440;
/** Visible span at the finest zoom (about six hours fill the viewport). */
const FINEST_VIEW_MINUTES = 6 * MINUTES_PER_HOUR;

export type TimeGrain = '15min' | 'hour' | 'day' | 'week' | 'month' | 'quarter';

/** Left is zoomed out, right is zoomed in. */
export const TIME_GRAINS: readonly TimeGrain[] = ['quarter', 'month', 'week', 'day', 'hour', '15min'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const COL_PX = 72;

export function isTimeGrain(value: unknown): value is TimeGrain {
  return (
    value === '15min' ||
    value === 'hour' ||
    value === 'day' ||
    value === 'week' ||
    value === 'month' ||
    value === 'quarter'
  );
}

export function timeGrainLabel(grain: TimeGrain): string {
  switch (grain) {
    case '15min':
      return '15 min';
    case 'hour':
      return 'Hour';
    case 'day':
      return 'Day';
    case 'week':
      return 'Week';
    case 'month':
      return 'Month';
    case 'quarter':
      return 'Quarter';
  }
}

/** Next coarser grain for major grid lines (hour→day, 15min→hour, …). */
export function parentTimeGrain(grain: TimeGrain): TimeGrain | null {
  switch (grain) {
    case '15min':
      return 'hour';
    case 'hour':
      return 'day';
    case 'day':
      return 'week';
    case 'week':
      return 'month';
    case 'month':
      return 'quarter';
    case 'quarter':
      return null;
  }
}

export function pxPerMinute(grain: TimeGrain): number {
  switch (grain) {
    case '15min':
      return COL_PX / MINUTES_PER_QUARTER_HOUR;
    case 'hour':
      return COL_PX / MINUTES_PER_HOUR;
    case 'day':
      return COL_PX / MINUTES_PER_DAY;
    case 'week':
      return COL_PX / (7 * MINUTES_PER_DAY);
    case 'month':
      return COL_PX / (30 * MINUTES_PER_DAY);
    case 'quarter':
      return COL_PX / (91 * MINUTES_PER_DAY);
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function parseYmd(ymd: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

export function formatYmd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function addDays(ymd: string, days: number): string {
  const parts = parseYmd(ymd);
  if (!parts) return ymd;
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return formatYmd(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}

function dayNumber(ymd: string): number {
  const parts = parseYmd(ymd);
  if (!parts) return 0;
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86_400_000);
}

export function addMonths(ymd: string, months: number): string {
  const parts = parseYmd(ymd);
  if (!parts) return ymd;
  const next = new Date(Date.UTC(parts.year, parts.month - 1 + months, 1));
  return formatYmd(next.getUTCFullYear(), next.getUTCMonth() + 1, 1);
}

export function splitMinutes(total: number, origin: string): { ymd: string; minuteOfDay: number } {
  const dayIndex = Math.floor(total / MINUTES_PER_DAY);
  const minuteOfDay = total - dayIndex * MINUTES_PER_DAY;
  return { ymd: addDays(origin, dayIndex), minuteOfDay };
}

export function minuteIndex(origin: string, ymd: string, minuteOfDay = 0): number {
  return (dayNumber(ymd) - dayNumber(origin)) * MINUTES_PER_DAY + minuteOfDay;
}

function weekdayMondayOffset(ymd: string): number {
  const parts = parseYmd(ymd);
  if (!parts) return 0;
  const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  return (weekday + 6) % 7;
}

function rawFloor(minute: number, grain: TimeGrain, origin: string): number {
  const safe = Math.floor(minute);
  const { ymd, minuteOfDay } = splitMinutes(safe, origin);
  if (grain === '15min') return safe - (minuteOfDay % MINUTES_PER_QUARTER_HOUR);
  if (grain === 'hour') return safe - (minuteOfDay % MINUTES_PER_HOUR);
  if (grain === 'day') return safe - minuteOfDay;
  if (grain === 'week') return safe - minuteOfDay - weekdayMondayOffset(ymd) * MINUTES_PER_DAY;
  const parts = parseYmd(ymd);
  if (!parts) return safe - minuteOfDay;
  if (grain === 'month') return minuteIndex(origin, formatYmd(parts.year, parts.month, 1));
  const quarterMonth = Math.floor((parts.month - 1) / 3) * 3 + 1;
  return minuteIndex(origin, formatYmd(parts.year, quarterMonth, 1));
}

function stepBoundary(minute: number, grain: TimeGrain, origin: string, direction: 1 | -1): number {
  const floor = rawFloor(minute, grain, origin);
  if (grain === '15min') return floor + direction * MINUTES_PER_QUARTER_HOUR;
  if (grain === 'hour') return floor + direction * MINUTES_PER_HOUR;
  if (grain === 'day') return floor + direction * MINUTES_PER_DAY;
  if (grain === 'week') return floor + direction * 7 * MINUTES_PER_DAY;
  const { ymd } = splitMinutes(floor, origin);
  const months = (grain === 'quarter' ? 3 : 1) * direction;
  return minuteIndex(origin, addMonths(ymd, months));
}

export function snapFloor(minute: number, grain: TimeGrain, origin: string): number {
  return rawFloor(minute, grain, origin);
}

export function addGrain(minute: number, grain: TimeGrain, origin: string, count: number): number {
  if (count === 0) return snapFloor(minute, grain, origin);
  let cursor = rawFloor(minute, grain, origin);
  const direction: 1 | -1 = count > 0 ? 1 : -1;
  for (let step = 0; step < Math.abs(count); step += 1) {
    const next = stepBoundary(cursor, grain, origin, direction);
    if (next === cursor) break;
    cursor = next;
  }
  return cursor;
}

export function snapCeil(minute: number, grain: TimeGrain, origin: string): number {
  const floor = snapFloor(minute, grain, origin);
  if (floor === Math.floor(minute)) return floor;
  return addGrain(floor, grain, origin, 1);
}

/**
 * Grain cell that holds a finish instant (exclusive end).
 * Used for the one-grain width of deadline-only bars.
 */
export function deadlineGrainCell(end: number, grain: TimeGrain, origin: string): { start: number; end: number } {
  const probe = Math.max(0, Math.floor(end) - 1);
  const start = snapFloor(probe, grain, origin);
  return { start, end: addGrain(start, grain, origin, 1) };
}

/**
 * Deadline-only paint span: always one grain long, right edge on the finish instant.
 */
export function deadlinePaintSpan(end: number, grain: TimeGrain, origin: string): { start: number; end: number } {
  const cell = deadlineGrainCell(end, grain, origin);
  const length = Math.max(1, cell.end - cell.start);
  return { start: end - length, end };
}

export function axisTicks(
  origin: string,
  fromMinute: number,
  toMinute: number,
  grain: TimeGrain,
): { minute: number; label: string }[] {
  const end = Math.max(fromMinute, toMinute);
  const marks: number[] = [];
  let cursor = rawFloor(fromMinute, grain, origin);
  if (cursor < fromMinute) cursor = stepBoundary(cursor, grain, origin, 1);
  while (cursor <= end && marks.length < 12000) {
    marks.push(cursor);
    const next = stepBoundary(cursor, grain, origin, 1);
    if (next <= cursor) break;
    cursor = next;
  }
  return marks.map((minute) => ({ minute, label: tickLabel(minute, grain, origin) }));
}

/** Saturday and Sunday spans, clipped to the visible minute range. */
export function weekendRanges(
  origin: string,
  fromMinute: number,
  toMinute: number,
): { start: number; end: number }[] {
  const end = Math.max(fromMinute, toMinute);
  const ranges: { start: number; end: number }[] = [];
  let dayStart = rawFloor(fromMinute, 'day', origin);
  while (dayStart < end && ranges.length < 4000) {
    const { ymd } = splitMinutes(dayStart, origin);
    const parts = parseYmd(ymd);
    if (parts) {
      const weekday = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
      if (weekday === 0 || weekday === 6) {
        const start = Math.max(fromMinute, dayStart);
        const finish = Math.min(end, dayStart + MINUTES_PER_DAY);
        if (finish > start) ranges.push({ start, end: finish });
      }
    }
    const next = dayStart + MINUTES_PER_DAY;
    if (next <= dayStart) break;
    dayStart = next;
  }
  return ranges;
}

/** Minor-cell width at which that grain takes over the axis, inside the interval before its anchor. */
const GRAIN_CELL_MIN: Record<TimeGrain, number> = {
  '15min': 16,
  hour: 16,
  day: 32,
  week: 36,
  month: 40,
  quarter: 0,
};

export type TimeZoomBounds = { min: number; max: number };

function nominalMinutes(grain: TimeGrain): number {
  switch (grain) {
    case '15min':
      return MINUTES_PER_QUARTER_HOUR;
    case 'hour':
      return MINUTES_PER_HOUR;
    case 'day':
      return MINUTES_PER_DAY;
    case 'week':
      return 7 * MINUTES_PER_DAY;
    case 'month':
      return 30 * MINUTES_PER_DAY;
    case 'quarter':
      return 91 * MINUTES_PER_DAY;
  }
}

/** One grain of `grain`, in minutes — used for “near in time” packing slack. */
export function grainMinutes(grain: TimeGrain): number {
  return nominalMinutes(grain);
}

/** Quarter at the left; 15 min at the right (about six hours across `visiblePx`). */
export function timeZoomBounds(visiblePx: number): TimeZoomBounds {
  const min = pxPerMinute('quarter');
  const fitted = visiblePx > 0 ? visiblePx / FINEST_VIEW_MINUTES : pxPerMinute('15min');
  return { min, max: Math.max(fitted, min * 1.001) };
}

export function clampTimePx(px: number, bounds: TimeZoomBounds): number {
  if (!Number.isFinite(px) || px <= 0) return pxPerMinute('day');
  return Math.min(bounds.max, Math.max(bounds.min, px));
}

/**
 * Finest grain whose cell is wide enough to read.
 * Each threshold sits inside the log interval between that grain and the next coarser one.
 */
export function grainForPx(px: number, bounds: TimeZoomBounds): TimeGrain {
  // Enter 15 min only near the finest anchor so the Hour tick stays Hour.
  const fineAtMax = bounds.max * MINUTES_PER_QUARTER_HOUR;
  const fineMin = Math.max(GRAIN_CELL_MIN['15min'], fineAtMax * 0.72);
  const order: TimeGrain[] = ['15min', 'hour', 'day', 'week', 'month', 'quarter'];
  for (const grain of order) {
    const minCell = grain === '15min' ? fineMin : GRAIN_CELL_MIN[grain];
    if (px * nominalMinutes(grain) >= minCell) return grain;
  }
  return 'quarter';
}

export function grainAnchorPx(grain: TimeGrain, bounds: TimeZoomBounds): number {
  if (grain === '15min') return bounds.max;
  if (grain === 'quarter') return bounds.min;
  // Hour stays at ~one day across the viewport (previous finest max).
  if (grain === 'hour') {
    const dayFill = (bounds.max * FINEST_VIEW_MINUTES) / MINUTES_PER_DAY;
    return clampTimePx(dayFill, bounds);
  }
  return clampTimePx(pxPerMinute(grain), bounds);
}

export function timePxToFrac(px: number, bounds: TimeZoomBounds): number {
  const logMin = Math.log(bounds.min);
  const logMax = Math.log(bounds.max);
  if (!(logMax > logMin)) return 0;
  return (Math.log(clampTimePx(px, bounds)) - logMin) / (logMax - logMin);
}

export function fracToTimePx(frac: number, bounds: TimeZoomBounds): number {
  const t = Math.max(0, Math.min(1, frac));
  const logMin = Math.log(bounds.min);
  const logMax = Math.log(bounds.max);
  return Math.exp(logMin + t * (logMax - logMin));
}

function isoWeekYear(ymd: string): { year: number; week: number } | null {
  const parts = parseYmd(ymd);
  if (!parts) return null;
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const weekday = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - weekday);
  const isoYear = date.getUTCFullYear();
  const yearStart = Date.UTC(isoYear, 0, 1);
  const week = Math.ceil((date.getTime() - yearStart) / 86_400_000 / 7 + 1 / 7);
  return { year: isoYear, week };
}

function tickLabel(minute: number, grain: TimeGrain, origin: string): string {
  const { ymd, minuteOfDay } = splitMinutes(minute, origin);
  const parts = parseYmd(ymd);
  if (!parts) return '';
  if (grain === '15min') {
    const mins = minuteOfDay % 60;
    // On-the-hour is already the major row (`HH:00` / date); minor shows quarters only.
    if (mins === 0) return '';
    return `:${pad2(mins)}`;
  }
  if (grain === 'hour') return pad2(Math.floor(minuteOfDay / 60));
  if (grain === 'day') return String(parts.day);
  if (grain === 'week') {
    const iso = isoWeekYear(ymd);
    return iso ? `W${iso.week}` : '';
  }
  if (grain === 'month') return MONTHS[parts.month - 1] ?? '';
  return `Q${Math.floor((parts.month - 1) / 3) + 1}`;
}

export type AxisBand = { start: number; end: number; label: string };

function majorKey(minute: number, grain: TimeGrain, origin: string): string {
  const { ymd, minuteOfDay } = splitMinutes(minute, origin);
  const parts = parseYmd(ymd);
  if (!parts) return '';
  if (grain === '15min') return `${ymd}T${pad2(Math.floor(minuteOfDay / 60))}`;
  if (grain === 'hour') return ymd;
  if (grain === 'day') return `${parts.year}-${parts.month}`;
  if (grain === 'week') return String(isoWeekYear(ymd)?.year ?? parts.year);
  return String(parts.year);
}

function majorLabel(minute: number, grain: TimeGrain, origin: string): string {
  const { ymd, minuteOfDay } = splitMinutes(minute, origin);
  const parts = parseYmd(ymd);
  if (!parts) return '';
  const month = MONTHS[parts.month - 1] ?? '';
  if (grain === '15min') {
    const hour = Math.floor(minuteOfDay / 60);
    if (hour === 0) return `${month} ${parts.day}, ${parts.year}`;
    return `${pad2(hour)}:00`;
  }
  if (grain === 'hour') return `${month} ${parts.day}, ${parts.year}`;
  if (grain === 'day') return `${month} ${parts.year}`;
  if (grain === 'week') return String(isoWeekYear(ymd)?.year ?? parts.year);
  return String(parts.year);
}

/** Top-row spans: year, year-month, or year-month-day, depending on the minor grain. */
export function axisMajorBands(origin: string, fromMinute: number, toMinute: number, grain: TimeGrain): AxisBand[] {
  const ticks = axisTicks(origin, fromMinute, toMinute, grain);
  if (ticks.length === 0) return [];
  const bands: AxisBand[] = [];
  let bandStart = ticks[0].minute;
  let key = majorKey(bandStart, grain, origin);
  let label = majorLabel(bandStart, grain, origin);
  for (let index = 1; index < ticks.length; index += 1) {
    const minute = ticks[index].minute;
    const nextKey = majorKey(minute, grain, origin);
    if (nextKey === key) continue;
    bands.push({ start: bandStart, end: minute, label });
    bandStart = minute;
    key = nextKey;
    label = majorLabel(minute, grain, origin);
  }
  bands.push({ start: bandStart, end: addGrain(ticks[ticks.length - 1].minute, grain, origin, 1), label });
  return bands;
}
