/**
 * First layout for a generated schedule.
 * Each expanded parent stays with its subtasks. Another group cannot sit inside that frame
 * when their times overlap; the whole group moves down together.
 */

import { flowchartParentOf, labelHasScheduleDate, scheduleDisplaySpans, type FlowchartItem } from '@/lib/flowchart-document';
import type { MindTreeNode } from '@/lib/mind-map-document';
import {
  MINUTES_PER_HOUR,
  addGrain,
  pxPerMinute,
  snapFloor,
  type TimeGrain,
} from '@/lib/schedule-time';

const PAD_X = 24;
const MIN_BAR_W = 36;

export type SchedulePackLayout = {
  px: number;
  grain: TimeGrain;
  origin: string;
};

type Span = { start: number; end: number };
type Frame = Span & { top: number; bottom: number };

function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end;
}

function isDeadlineOnly(start: number, end: number): boolean {
  return end - start === MINUTES_PER_HOUR;
}

function deadlineDisplayMinutes(end: number, grain: TimeGrain, origin: string): number {
  if (grain === 'hour') return 2 * MINUTES_PER_HOUR;
  const probe = Math.max(0, end - 1);
  const floor = snapFloor(probe, grain, origin);
  return Math.max(1, addGrain(floor, grain, origin, 1) - floor);
}

function paintedSpan(span: Span, layout: SchedulePackLayout): Span {
  if (!(layout.px > 0)) return span;
  const px = layout.px;
  let x: number;
  let w: number;
  if (isDeadlineOnly(span.start, span.end)) {
    w = deadlineDisplayMinutes(span.end, layout.grain, layout.origin) * px;
    x = PAD_X + span.end * px - w;
    w = Math.max(w, 4);
  } else {
    x = PAD_X + span.start * px;
    w = Math.max(Math.max(1, span.end - span.start) * px, MIN_BAR_W);
  }
  const start = (x - PAD_X) / px;
  return { start, end: start + w / px };
}

function descendantIds(root: string, childrenOf: Map<string, string[]>): string[] {
  const ids: string[] = [];
  const stack = [...(childrenOf.get(root) ?? [])];
  const seen = new Set<string>();
  while (stack.length) {
    const id = stack.pop();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    for (const child of childrenOf.get(id) ?? []) stack.push(child);
  }
  return ids;
}

/** Pack a generated schedule so parent frames do not cover unrelated groups. */
export function arrangeScheduleLanes(
  items: FlowchartItem[],
  tree: MindTreeNode[],
  layout: SchedulePackLayout,
): FlowchartItem[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const parentOf = flowchartParentOf(items, tree);
  const childrenOf = new Map<string, string[]>();
  for (const item of items) {
    const parent = parentOf.get(item.id);
    if (!parent) continue;
    const list = childrenOf.get(parent) ?? [];
    list.push(item.id);
    childrenOf.set(parent, list);
  }
  const nodeById = new Map(tree.map((node) => [node.id, node]));
  const collapsed = new Set(items.filter((item) => nodeById.get(item.id)?.collapsed).map((item) => item.id));
  const hidden = new Set<string>();
  const ancestorCollapsed = (id: string) => {
    let parent = parentOf.get(id);
    const seen = new Set<string>();
    while (parent && !seen.has(parent)) {
      if (collapsed.has(parent)) return true;
      seen.add(parent);
      parent = parentOf.get(parent);
    }
    return false;
  };
  for (const item of items) {
    if (ancestorCollapsed(item.id)) hidden.add(item.id);
  }

  const spanOf = new Map<string, Span>();
  const unionOf = (id: string): Span => {
    const cached = spanOf.get(id);
    if (cached) return cached;
    const item = byId.get(id);
    let start = item?.start ?? 0;
    let end = item?.end ?? 1;
    for (const child of descendantIds(id, childrenOf)) {
      const row = byId.get(child);
      if (!row) continue;
      start = Math.min(start, row.start);
      end = Math.max(end, row.end);
    }
    if (end <= start) end = start + 1;
    const span = { start, end };
    spanOf.set(id, span);
    return span;
  };
  for (const item of items) unionOf(item.id);
  const hasOwnDates = (id: string) => labelHasScheduleDate(nodeById.get(id)?.label);
  const displayOf = scheduleDisplaySpans(items, parentOf, hasOwnDates);
  const paint = (id: string) => paintedSpan(displayOf.get(id) ?? { start: byId.get(id)?.start ?? 0, end: byId.get(id)?.end ?? 1 }, layout);

  const bars = new Map<number, Span[]>();
  const frames: Frame[] = [];
  const laneOf = new Map<string, number>();

  const occupy = (row: number, span: Span) => {
    const list = bars.get(row) ?? [];
    list.push(span);
    bars.set(row, list);
  };
  const inFrame = (row: number, span: Span) =>
    frames.some((frame) => row > frame.top && row <= frame.bottom && overlaps(span, frame));
  const rowBlocked = (row: number, span: Span) =>
    (bars.get(row) ?? []).some((bar) => overlaps(bar, span)) || inFrame(row, span);

  const packRelative = (rootId: string) => {
    const rel = new Map<string, number>();
    const local: Span[][] = [];
    const place = (id: string, minRow: number) => {
      if (hidden.has(id) || rel.has(id)) return;
      const span = paint(id);
      let row = minRow;
      while ((local[row] ?? []).some((bar) => overlaps(bar, span))) row += 1;
      if (!local[row]) local[row] = [];
      local[row].push(span);
      rel.set(id, row);
      if (collapsed.has(id)) return;
      const kids = [...(childrenOf.get(id) ?? [])].sort(
        (a, b) => unionOf(a).start - unionOf(b).start || a.localeCompare(b),
      );
      for (const kid of kids) place(kid, row + 1);
    };
    place(rootId, 0);
    return rel;
  };

  const framesFor = (rel: Map<string, number>, startRow: number): Frame[] => {
    const out: Frame[] = [];
    for (const id of rel.keys()) {
      if (collapsed.has(id)) continue;
      const members = [id, ...descendantIds(id, childrenOf).filter((child) => rel.has(child))];
      if (members.length < 2) continue;
      const rows = members.map((member) => startRow + (rel.get(member) ?? 0));
      const span = members.reduce(
        (bound, member) => {
          const painted = paint(member);
          return { start: Math.min(bound.start, painted.start), end: Math.max(bound.end, painted.end) };
        },
        { start: Number.POSITIVE_INFINITY, end: 0 },
      );
      out.push({ top: Math.min(...rows), bottom: Math.max(...rows), start: span.start, end: span.end });
    }
    return out;
  };

  const groupFits = (rel: Map<string, number>, startRow: number) => {
    for (const [id, relRow] of rel) {
      if (rowBlocked(startRow + relRow, paint(id))) return false;
    }
    for (const frame of framesFor(rel, startRow)) {
      for (let row = frame.top + 1; row <= frame.bottom; row += 1) {
        if ((bars.get(row) ?? []).some((bar) => overlaps(bar, frame))) return false;
      }
      if (frames.some((existing) => frame.top <= existing.bottom && existing.top <= frame.bottom && overlaps(frame, existing))) {
        return false;
      }
    }
    return true;
  };

  const placeGroup = (rootId: string, minRow: number) => {
    const rel = packRelative(rootId);
    if (!rel.size) return;
    let startRow = Math.max(0, minRow);
    const limit = items.length + startRow + 2;
    for (let pass = 0; pass < limit; pass += 1) {
      if (groupFits(rel, startRow)) break;
      startRow += 1;
    }
    for (const [id, relRow] of rel) {
      const row = startRow + relRow;
      laneOf.set(id, row);
      occupy(row, paint(id));
    }
    for (const frame of framesFor(rel, startRow)) frames.push(frame);
  };

  const roots = items
    .filter((item) => !parentOf.has(item.id) && !hidden.has(item.id))
    .sort((a, b) => unionOf(a.id).start - unionOf(b.id).start || a.id.localeCompare(b.id));
  for (const root of roots) placeGroup(root.id, 0);

  return items.map((item) => (laneOf.has(item.id) ? { ...item, lane: laneOf.get(item.id)! } : item));
}

/**
 * Move only items whose schedule changed onto a free row.
 * Every other item keeps the lane it already has.
 */
export function reflowChangedScheduleLanes(
  items: FlowchartItem[],
  tree: MindTreeNode[],
  layout: SchedulePackLayout,
  changed: Set<string>,
): FlowchartItem[] {
  if (!changed.size) return items;
  const byId = new Map(items.map((item) => [item.id, item]));
  const parentOf = flowchartParentOf(items, tree);
  const nodeById = new Map(tree.map((node) => [node.id, node]));
  const collapsed = new Set(items.filter((item) => nodeById.get(item.id)?.collapsed).map((item) => item.id));
  const hidden = new Set<string>();
  const ancestorCollapsed = (id: string) => {
    let parent = parentOf.get(id);
    const seen = new Set<string>();
    while (parent && !seen.has(parent)) {
      if (collapsed.has(parent)) return true;
      seen.add(parent);
      parent = parentOf.get(parent);
    }
    return false;
  };
  for (const item of items) {
    if (ancestorCollapsed(item.id)) hidden.add(item.id);
  }
  const displayOf = scheduleDisplaySpans(items, parentOf, (id) => labelHasScheduleDate(nodeById.get(id)?.label));
  const paintOf = (id: string): Span => {
    const item = byId.get(id);
    const span = displayOf.get(id) ?? { start: item?.start ?? 0, end: item?.end ?? 1 };
    return paintedSpan(span, layout);
  };
  const occupied = new Map<number, Span[]>();
  for (const item of items) {
    if (hidden.has(item.id) || changed.has(item.id)) continue;
    const list = occupied.get(item.lane) ?? [];
    list.push(paintOf(item.id));
    occupied.set(item.lane, list);
  }
  const laneOf = new Map(items.map((item) => [item.id, item.lane]));
  const ordered = items
    .filter((item) => changed.has(item.id) && !hidden.has(item.id))
    .sort((a, b) => a.lane - b.lane || a.id.localeCompare(b.id));
  for (const item of ordered) {
    const span = paintOf(item.id);
    let row = Math.max(0, item.lane);
    const limit = items.length + row + 2;
    for (let pass = 0; pass < limit; pass += 1) {
      if (!(occupied.get(row) ?? []).some((bar) => overlaps(bar, span))) break;
      row += 1;
      if (pass + 1 >= limit) break;
    }
    laneOf.set(item.id, row);
    const list = occupied.get(row) ?? [];
    list.push(span);
    occupied.set(row, list);
  }
  return items.map((item) => {
    const lane = laneOf.get(item.id);
    return lane == null || lane === item.lane ? item : { ...item, lane };
  });
}

export function nominalScheduleLayout(grain: TimeGrain, origin: string): SchedulePackLayout {
  return { px: pxPerMinute(grain), grain, origin };
}
