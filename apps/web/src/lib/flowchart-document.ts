import { isTimeGrain, MINUTES_PER_DAY, type TimeGrain } from '@/lib/schedule-time';

export const FLOWCHART_DOCUMENT_SCHEMA_VERSION = 1 as const;

export type FlowchartViewMode = 'schedule' | 'order';
export type FlowchartLinkType = 'FS' | 'FF' | 'SS' | 'SF';

export type FlowchartItem = {
  id: string;
  name: string;
  lane: number;
  /** Inclusive minute index from `originDate` 00:00. */
  start: number;
  /** Exclusive minute index. Duration is `end - start`. */
  end: number;
};

export type FlowchartLink = {
  id: string;
  from: string;
  to: string;
  type: FlowchartLinkType;
  /** Days. Positive delays the successor; negative allows overlap. */
  lag: number;
};

export type FlowchartDocumentV1 = {
  schemaVersion: typeof FLOWCHART_DOCUMENT_SCHEMA_VERSION;
  viewMode: FlowchartViewMode;
  /**
   * Calendar day of minute 0 (`YYYY-MM-DD`).
   * Mind-map `#` dates and these minutes are the same schedule.
   */
  originDate?: string;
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
  const startUnits = Math.max(0, asInt(raw.start, 0));
  const endUnits = Math.max(startUnits + 1, asInt(raw.end, startUnits + 1));
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : '',
    lane: Math.max(0, asInt(raw.lane, 0)),
    start: startUnits * minuteScale,
    end: endUnits * minuteScale,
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
  return {
    schemaVersion: FLOWCHART_DOCUMENT_SCHEMA_VERSION,
    viewMode: raw.viewMode === 'order' ? 'order' : 'schedule',
    timeScale: 'calendar',
    timeGrain: isTimeGrain(raw.timeGrain) ? raw.timeGrain : 'day',
    ...(typeof raw.timePx === 'number' && Number.isFinite(raw.timePx) && raw.timePx > 0 ? { timePx: raw.timePx } : {}),
    ...(originDate ? { originDate } : {}),
    items: uniqueItems,
    links,
  };
}

export function itemDuration(item: FlowchartItem): number {
  return Math.max(1, item.end - item.start);
}

export function formatLinkLabel(type: FlowchartLinkType, lag: number): string {
  if (!lag) return type;
  return lag > 0 ? `${type}+${lag}` : `${type}${lag}`;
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
 * Earliest successor start that satisfies one dependency.
 * Duration of the successor is preserved when the constraint is on its finish.
 */
export function earliestSuccessorStart(pred: FlowchartItem, succ: FlowchartItem, link: FlowchartLink): number {
  const duration = itemDuration(succ);
  const lag = link.lag * MINUTES_PER_DAY;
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
 * Push successors forward so every link is satisfied. Predecessors stay put.
 * Successors that are already late enough are not pulled earlier.
 */
export function propagateSchedule(items: FlowchartItem[], links: FlowchartLink[]): FlowchartItem[] {
  const byId = new Map<string, FlowchartItem>();
  for (const item of items) {
    const duration = itemDuration(item);
    const start = Math.max(0, item.start);
    byId.set(item.id, { ...item, start, end: start + duration, lane: Math.max(0, item.lane) });
  }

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
    const duration = item.end - item.start;
    let minStart = item.start;
    for (const link of incoming.get(id) ?? []) {
      const pred = byId.get(link.from);
      if (!pred) continue;
      const need = earliestSuccessorStart(pred, item, link);
      if (need > minStart) minStart = need;
    }
    if (minStart > item.start) {
      const start = Math.max(0, minStart);
      byId.set(id, { ...item, start, end: start + duration });
    }
  }

  return items.map((item) => byId.get(item.id) ?? item);
}

/** Column index from dependency depth. Items with no predecessors sit in column 0. */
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
  return rank;
}
