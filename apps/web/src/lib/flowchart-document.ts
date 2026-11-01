import { isTimeGrain, MINUTES_PER_DAY, MINUTES_PER_HOUR, type TimeGrain } from '@/lib/schedule-time';

export const FLOWCHART_DOCUMENT_SCHEMA_VERSION = 1 as const;

export type FlowchartViewMode = 'schedule' | 'order';
export type FlowchartLinkType = 'FS' | 'FF' | 'SS' | 'SF';
export type LagUnit = 'month' | 'week' | 'day' | 'hour';

export type FlowchartItem = {
  id: string;
  name: string;
  lane: number;
  /** Inclusive minute index from `originDate` 00:00. */
  start: number;
  /** Exclusive minute index. Duration is `end - start`. */
  end: number;
  /**
   * Finish-only marker (single timed `#` on the mind map).
   * A one-hour click/drag range is not a deadline — only this flag is.
   */
  deadlineOnly?: boolean;
  /** Sequence grid. Absent until the user drags or tidies that view. */
  orderCol?: number;
  orderRow?: number;
};

export type FlowchartLink = {
  id: string;
  from: string;
  to: string;
  type: FlowchartLinkType;
  /** Count of `lagUnit`. Positive delays the successor; negative allows overlap. */
  lag: number;
  /** Absent values are days. */
  lagUnit?: LagUnit;
};

export type FlowchartDocumentV1 = {
  schemaVersion: typeof FLOWCHART_DOCUMENT_SCHEMA_VERSION;
  viewMode: FlowchartViewMode;
  /**
   * Calendar day of minute 0 (`YYYY-MM-DD`).
   * Mind-map `#` dates and these minutes are the same schedule.
   */
  originDate?: string;
  /** Schedule viewport center, in minutes after `originDate` 00:00. Empty maps ignore it. */
  viewCenterMinute?: number;
  /** Present once start/end are minutes. Absent legacy rows store start/end as whole days. */
  timeScale?: 'calendar';
  /** Schedule-view snap grain. Order-only view ignores it. */
  timeGrain?: TimeGrain;
  /** Continuous horizontal scale, pixels per minute. Absent rows use `timeGrain`. */
  timePx?: number;
  items: FlowchartItem[];
  links: FlowchartLink[];
};

const LINK_TYPES: readonly FlowchartLinkType[] = ['FS', 'FF', 'SS', 'SF'];
const LAG_UNITS: readonly LagUnit[] = ['month', 'week', 'day', 'hour'];

export function lagUnitOf(value: unknown): LagUnit {
  return LAG_UNITS.includes(value as LagUnit) ? (value as LagUnit) : 'day';
}

function lagMinutes(lag: number, unit: LagUnit | undefined): number {
  switch (lagUnitOf(unit)) {
    case 'hour':
      return lag * MINUTES_PER_HOUR;
    case 'week':
      return lag * 7 * MINUTES_PER_DAY;
    case 'month':
      return lag * 30 * MINUTES_PER_DAY;
    default:
      return lag * MINUTES_PER_DAY;
  }
}

export function defaultFlowchartDocument(): FlowchartDocumentV1 {
  return {
    schemaVersion: FLOWCHART_DOCUMENT_SCHEMA_VERSION,
    viewMode: 'schedule',
    timeScale: 'calendar',
    timeGrain: 'day',
    items: [],
    links: [],
  };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asInt(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : fallback;
}

function normalizeItem(raw: unknown, minuteScale: number): FlowchartItem | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  const startUnits = asInt(raw.start, 0);
  const endUnits = Math.max(startUnits + 1, asInt(raw.end, startUnits + 1));
  const orderCol = asInt(raw.orderCol, -1);
  const orderRow = asInt(raw.orderRow, -1);
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : '',
    lane: Math.max(0, asInt(raw.lane, 0)),
    start: startUnits * minuteScale,
    end: endUnits * minuteScale,
    ...(raw.deadlineOnly === true ? { deadlineOnly: true } : {}),
    ...(orderCol >= 0 && orderRow >= 0 ? { orderCol, orderRow } : {}),
  };
}

function normalizeLink(raw: unknown, itemIds: Set<string>): FlowchartLink | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.from !== 'string' || typeof raw.to !== 'string') return null;
  if (!itemIds.has(raw.from) || !itemIds.has(raw.to) || raw.from === raw.to) return null;
  const type = LINK_TYPES.includes(raw.type as FlowchartLinkType) ? (raw.type as FlowchartLinkType) : 'FS';
  return {
    id: raw.id,
    from: raw.from,
    to: raw.to,
    type,
    lag: asInt(raw.lag, 0),
    lagUnit: lagUnitOf(raw.lagUnit),
  };
}

export function parseFlowchartDocument(raw: unknown): FlowchartDocumentV1 {
  const fallback = defaultFlowchartDocument();
  if (!isRecord(raw)) return fallback;
  const minuteScale = raw.timeScale === 'calendar' ? 1 : MINUTES_PER_DAY;
  const items = Array.isArray(raw.items)
    ? raw.items.map((item) => normalizeItem(item, minuteScale)).filter((item): item is FlowchartItem => item !== null)
    : [];
  const seen = new Set<string>();
  const uniqueItems = items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
  const ids = new Set(uniqueItems.map((item) => item.id));
  const linkSeen = new Set<string>();
  const links = Array.isArray(raw.links)
    ? raw.links
        .map((link) => normalizeLink(link, ids))
        .filter((link): link is FlowchartLink => {
          if (!link) return false;
          const key = `${link.from}->${link.to}`;
          if (linkSeen.has(key)) return false;
          linkSeen.add(key);
          return true;
        })
    : [];
  const originDate =
    typeof raw.originDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.originDate) ? raw.originDate : undefined;
  const viewCenterMinute = typeof raw.viewCenterMinute === 'number' && Number.isFinite(raw.viewCenterMinute)
    ? raw.viewCenterMinute
    : undefined;
  return {
    schemaVersion: FLOWCHART_DOCUMENT_SCHEMA_VERSION,
    viewMode: raw.viewMode === 'order' ? 'order' : 'schedule',
    timeScale: 'calendar',
    timeGrain: isTimeGrain(raw.timeGrain) ? raw.timeGrain : 'day',
    ...(typeof raw.timePx === 'number' && Number.isFinite(raw.timePx) && raw.timePx > 0 ? { timePx: raw.timePx } : {}),
    ...(originDate ? { originDate } : {}),
    ...(viewCenterMinute != null ? { viewCenterMinute } : {}),
    items: uniqueItems,
    links,
  };
}

export function itemDuration(item: FlowchartItem): number {
  return Math.max(1, item.end - item.start);
}

const LAG_MARK: Record<LagUnit, string> = { hour: 'h', day: 'd', week: 'w', month: 'mo' };

export function formatLinkLabel(type: FlowchartLinkType, lag: number, unit?: LagUnit): string {
  if (!lag) return type;
  const mark = LAG_MARK[lagUnitOf(unit)];
  return lag > 0 ? `${type}+${lag}${mark}` : `${type}${lag}${mark}`;
}

/** True when adding `from -> to` would close a cycle (including a self-link). */
export function wouldCycle(links: FlowchartLink[], from: string, to: string): boolean {
  if (from === to) return true;
  const nextOf = new Map<string, string[]>();
  for (const link of links) {
    const list = nextOf.get(link.from);
    if (list) list.push(link.to);
    else nextOf.set(link.from, [link.to]);
  }
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length) {
    const cur = stack.pop();
    if (cur == null) break;
    if (cur === from) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const next of nextOf.get(cur) ?? []) stack.push(next);
  }
  return false;
}

/**
 * Nearest flowchart-item ancestor. Sections and the root are skipped.
 * `parentOf.get(child) === parent` means `child` sits inside `parent`.
 */
export function flowchartParentOf(
  items: { id: string }[],
  nodes: { id: string; parentId: string | null }[],
): Map<string, string> {
  const itemIds = new Set(items.map((item) => item.id));
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const parentOf = new Map<string, string>();
  for (const item of items) {
    let parentId = nodeById.get(item.id)?.parentId ?? null;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      if (itemIds.has(parentId)) {
        parentOf.set(item.id, parentId);
        break;
      }
      parentId = nodeById.get(parentId)?.parentId ?? null;
    }
  }
  return parentOf;
}

function childrenByParent(parentOf: Map<string, string>): Map<string, string[]> {
  const childrenOf = new Map<string, string[]>();
  for (const [id, parent] of parentOf) {
    const list = childrenOf.get(parent) ?? [];
    list.push(id);
    childrenOf.set(parent, list);
  }
  return childrenOf;
}

function groupIds(id: string, childrenOf: Map<string, string[]>): string[] {
  const ids = [id];
  const stack = [...(childrenOf.get(id) ?? [])];
  const seen = new Set<string>([id]);
  while (stack.length) {
    const childId = stack.pop();
    if (!childId || seen.has(childId)) continue;
    seen.add(childId);
    ids.push(childId);
    for (const grand of childrenOf.get(childId) ?? []) stack.push(grand);
  }
  return ids;
}

export function labelHasScheduleDate(label: string | undefined): boolean {
  return Boolean(label && /#\d{4}[/-]\d{2}[/-]\d{2}/.test(label));
}

export type MinuteSpan = { start: number; end: number };

/**
 * Painted interval for each item. Stored start/end stay untouched.
 * A parent bar runs from the earliest start to the latest finish among its own time and
 * every scheduled subtask, so the bar contains the children. A parent with no time of its
 * own uses the subtasks only. Nested parents use the span already resolved for each child.
 * An empty placeholder does not pull a parent back to the origin.
 */
export function scheduleDisplaySpans(
  items: FlowchartItem[],
  parentOf: Map<string, string>,
  hasOwnDates: (id: string) => boolean = () => false,
): Map<string, MinuteSpan> {
  const byId = new Map(items.map((item) => [item.id, item]));
  const childrenOf = childrenByParent(parentOf);
  const placeholder = new Map<string, boolean>();
  const isPlaceholder = (id: string, seen: Set<string>): boolean => {
    const cached = placeholder.get(id);
    if (cached != null) return cached;
    if (seen.has(id)) return true;
    seen.add(id);
    const item = byId.get(id);
    const ownMissing = !item || (item.start === 0 && item.end === MINUTES_PER_DAY && !hasOwnDates(id));
    const result = ownMissing && (childrenOf.get(id) ?? []).every((childId) => isPlaceholder(childId, seen));
    placeholder.set(id, result);
    return result;
  };
  const memo = new Map<string, MinuteSpan>();
  const displayOf = (id: string, seen: Set<string>): MinuteSpan => {
    const cached = memo.get(id);
    if (cached) return cached;
    const item = byId.get(id);
    const own: MinuteSpan = item
      ? { start: item.start, end: item.end > item.start ? item.end : item.start + 1 }
      : { start: 0, end: 1 };
    if (seen.has(id)) return own;
    seen.add(id);
    let start = Number.POSITIVE_INFINITY;
    let end = Number.NEGATIVE_INFINITY;
    for (const childId of childrenOf.get(id) ?? []) {
      if (isPlaceholder(childId, new Set())) continue;
      const child = displayOf(childId, seen);
      start = Math.min(start, child.start);
      end = Math.max(end, child.end);
    }
    let span = own;
    if (Number.isFinite(start)) {
      const childSpan: MinuteSpan = { start, end: Math.max(start + 1, end) };
      const missing = !item || (item.start === 0 && item.end === MINUTES_PER_DAY && !hasOwnDates(id));
      span = missing
        ? childSpan
        : { start: Math.min(own.start, childSpan.start), end: Math.max(own.end, childSpan.end) };
    }
    memo.set(id, span);
    return span;
  };
  for (const item of items) displayOf(item.id, new Set());
  return memo;
}

/** Own stored range plus every descendant. Used when a dependency pushes a whole group. */
function groupSpan(id: string, byId: Map<string, FlowchartItem>, childrenOf: Map<string, string[]>): { start: number; end: number } {
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const memberId of groupIds(id, childrenOf)) {
    const member = byId.get(memberId);
    if (!member) continue;
    start = Math.min(start, member.start);
    end = Math.max(end, member.end);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    const item = byId.get(id);
    return item ? { start: item.start, end: item.end } : { start: 0, end: 1 };
  }
  return { start, end };
}

/**
 * Earliest successor start that satisfies one dependency.
 * Duration of the successor is preserved when the constraint is on its finish.
 */
export function earliestSuccessorStart(pred: FlowchartItem, succ: FlowchartItem, link: FlowchartLink): number {
  const duration = itemDuration(succ);
  const lag = lagMinutes(link.lag, link.lagUnit);
  switch (link.type) {
    case 'FS':
      return pred.end + lag;
    case 'SS':
      return pred.start + lag;
    case 'FF':
      return pred.end + lag - duration;
    case 'SF':
      return pred.start + lag - duration;
    default:
      return succ.start;
  }
}

/**
 * Store displayed spans on parents.
 * `onlyLeader` writes just the dragged parent. A link push still updates the whole moved group.
 */
function writeDisplayedSpans(
  byId: Map<string, FlowchartItem>,
  rootId: string,
  childrenOf: Map<string, string[]>,
  hasOwnDates: (id: string) => boolean = () => false,
  onlyLeader = false,
): void {
  const parentOf = new Map<string, string>();
  for (const [parentId, kids] of childrenOf) {
    for (const childId of kids) parentOf.set(childId, parentId);
  }
  const spans = scheduleDisplaySpans([...byId.values()], parentOf, hasOwnDates);
  const parents = (onlyLeader ? [rootId] : groupIds(rootId, childrenOf)).filter((id) => (childrenOf.get(id) ?? []).length > 0);
  for (const id of parents) {
    const item = byId.get(id);
    const span = spans.get(id);
    if (!item || !span || (item.start === span.start && item.end === span.end)) continue;
    byId.set(id, { ...item, start: span.start, end: span.end });
  }
}

/** The dragged parent takes the span shown on the chart. Other parents keep their stored times. */
export function matchMovedParentSpans(
  items: FlowchartItem[],
  leaderId: string,
  parentOf: Map<string, string>,
  hasOwnDates: (id: string) => boolean = () => false,
): FlowchartItem[] {
  const byId = new Map(items.map((item) => [item.id, { ...item }]));
  writeDisplayedSpans(byId, leaderId, childrenByParent(parentOf), hasOwnDates, true);
  return items.map((item) => byId.get(item.id) ?? item);
}

/**
 * Push successors forward so every link is satisfied. Predecessors stay put.
 * Successors that are already late enough are not pulled earlier.
 * A parent is scheduled by the span of itself and its subtasks. Moving that group
 * shifts every member, then the parent's stored interval becomes the span on the chart.
 */
export function propagateSchedule(
  items: FlowchartItem[],
  links: FlowchartLink[],
  parentOf: Map<string, string> = new Map(),
): FlowchartItem[] {
  const byId = new Map<string, FlowchartItem>();
  for (const item of items) {
    const duration = itemDuration(item);
    const start = item.start;
    byId.set(item.id, { ...item, start, end: start + duration, lane: Math.max(0, item.lane) });
  }
  const childrenOf = childrenByParent(parentOf);

  const incoming = new Map<string, FlowchartLink[]>();
  const outgoing = new Map<string, string[]>();
  for (const item of items) {
    incoming.set(item.id, []);
    outgoing.set(item.id, []);
  }
  for (const link of links) {
    if (!byId.has(link.from) || !byId.has(link.to)) continue;
    incoming.get(link.to)?.push(link);
    outgoing.get(link.from)?.push(link.to);
  }

  const indeg = new Map<string, number>();
  for (const item of items) indeg.set(item.id, 0);
  for (const link of links) {
    if (!indeg.has(link.from) || !indeg.has(link.to)) continue;
    indeg.set(link.to, (indeg.get(link.to) ?? 0) + 1);
  }

  const queue = items.filter((item) => (indeg.get(item.id) ?? 0) === 0).map((item) => item.id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift();
    if (!id) break;
    order.push(id);
    for (const next of outgoing.get(id) ?? []) {
      const left = (indeg.get(next) ?? 1) - 1;
      indeg.set(next, left);
      if (left === 0) queue.push(next);
    }
  }

  for (const id of order) {
    const item = byId.get(id);
    if (!item) continue;
    const span = groupSpan(id, byId, childrenOf);
    let minStart = span.start;
    for (const link of incoming.get(id) ?? []) {
      const pred = byId.get(link.from);
      if (!pred) continue;
      const predSpan = groupSpan(link.from, byId, childrenOf);
      const need = earliestSuccessorStart(
        { ...pred, start: predSpan.start, end: predSpan.end },
        { ...item, start: span.start, end: span.end },
        link,
      );
      if (need > minStart) minStart = need;
    }
    if (minStart > span.start) {
      const delta = minStart - span.start;
      for (const memberId of groupIds(id, childrenOf)) {
        const member = byId.get(memberId);
        if (!member) continue;
        const start = member.start + delta;
        byId.set(memberId, { ...member, start, end: start + (member.end - member.start) });
      }
      writeDisplayedSpans(byId, id, childrenOf);
    }
  }

  return items.map((item) => byId.get(item.id) ?? item);
}

/** Sequence columns from flow links only. Tasks with no predecessor stay in column 0. */
export function orderColumns(items: FlowchartItem[], links: FlowchartLink[]): Map<string, number> {
  const rank = new Map<string, number>();
  for (const item of items) rank.set(item.id, 0);
  const guard = Math.max(items.length, 1);
  for (let pass = 0; pass < guard; pass++) {
    let changed = false;
    for (const link of links) {
      if (!rank.has(link.from) || !rank.has(link.to)) continue;
      const next = (rank.get(link.from) ?? 0) + 1;
      if (next > (rank.get(link.to) ?? 0)) {
        rank.set(link.to, next);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const used = [...new Set(rank.values())].sort((a, b) => a - b);
  const compact = new Map(used.map((value, index) => [value, index]));
  return new Map([...rank].map(([id, value]) => [id, compact.get(value) ?? 0]));
}
