/**
 * First layout for a generated schedule.
 * Each expanded parent stays with its subtasks. Another group cannot sit inside that frame
 * when their times overlap; the whole group moves down together.
 */

import { flowchartParentOf, labelHasScheduleDate, scheduleDisplaySpans, type FlowchartItem, type FlowchartLink } from '@/lib/flowchart-document';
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
 * Sequence layout. No time axis: predecessors sit left, successors sit right.
 * Tasks with no flow between them stack by WBS order, earlier higher.
 * An expanded parent is a small flow map inside its own frame. Sibling frames
 * do not overlap; a parent frame may contain a child's frame.
 * Does not write stored lanes.
 */
export function arrangeSequenceLanes(
  items: FlowchartItem[],
  tree: MindTreeNode[],
  _columns: Map<string, number>,
  links: FlowchartLink[],
): { columns: Map<string, number>; rows: Map<string, number> } {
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
  const treeIndex = new Map(tree.map((node, index) => [node.id, index]));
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

  const itemIndex = new Map(items.map((item, index) => [item.id, index]));
  const byWbs = (a: string, b: string) =>
    (treeIndex.get(a) ?? itemIndex.get(a) ?? 0) - (treeIndex.get(b) ?? itemIndex.get(b) ?? 0);
  const visible = items.filter((item) => !hidden.has(item.id));
  const visibleIds = new Set(visible.map((item) => item.id));
  const outgoing = new Map<string, string[]>();
  for (const link of links) {
    if (!visibleIds.has(link.from) || !visibleIds.has(link.to) || link.from === link.to) continue;
    const outs = outgoing.get(link.from) ?? [];
    outs.push(link.to);
    outgoing.set(link.from, outs);
  }
  const wbsChildren = (id: string) =>
    (childrenOf.get(id) ?? []).filter((kid) => visibleIds.has(kid)).sort(byWbs);

  type Cell = { c: number; r: number };
  type Lay = { w: number; h: number; cells: Map<string, Cell> };
  type Box = { c: number; r: number; w: number; h: number };
  const hits = (boxes: Box[], c: number, r: number, w: number, h: number) =>
    boxes.some((box) => c < box.c + box.w && box.c < c + w && r < box.r + box.h && box.r < r + h);

  const layoutNode = (id: string): Lay => {
    const kids = wbsChildren(id);
    if (!kids.length || collapsed.has(id)) return { w: 1, h: 1, cells: new Map([[id, { c: 0, r: 0 }]]) };
    const kidLays = new Map(kids.map((kid) => [kid, layoutNode(kid)]));
    const blockOf = new Map<string, string>();
    for (const kid of kids) {
      for (const node of kidLays.get(kid)!.cells.keys()) blockOf.set(node, kid);
    }
    const flowsInto = (fromId: string, toId: string) => {
      for (const [node, block] of blockOf) {
        if (block !== fromId) continue;
        for (const next of outgoing.get(node) ?? []) {
          if (blockOf.get(next) === toId) return true;
        }
      }
      return false;
    };
    const xOf = new Map(kids.map((kid) => [kid, 0]));
    for (let pass = 0; pass < kids.length; pass += 1) {
      let changed = false;
      for (const kid of kids) {
        let x = 0;
        for (const other of kids) {
          if (other === kid || !flowsInto(other, kid)) continue;
          x = Math.max(x, (xOf.get(other) ?? 0) + kidLays.get(other)!.w);
        }
        if (x !== xOf.get(kid)) {
          xOf.set(kid, x);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const cells = new Map<string, Cell>([[id, { c: 0, r: 0 }]]);
    const occupied: Box[] = [{ c: 0, r: 0, w: 1, h: 1 }];
    const topOf = new Map<string, number>();
    for (const kid of kids) {
      const lay = kidLays.get(kid)!;
      let row = 1;
      for (const earlier of kids) {
        if (earlier === kid) break;
        if (flowsInto(earlier, kid) || flowsInto(kid, earlier)) continue;
        row = Math.max(row, topOf.get(earlier) ?? row);
      }
      for (const earlier of kids) {
        if (earlier === kid || !topOf.has(earlier) || !flowsInto(earlier, kid)) continue;
        row = Math.max(row, topOf.get(earlier) ?? row);
      }
      const guard = row + visible.length + 2;
      while (row < guard && hits(occupied, xOf.get(kid) ?? 0, row, lay.w, lay.h)) row += 1;
      const col = xOf.get(kid) ?? 0;
      topOf.set(kid, row);
      occupied.push({ c: col, r: row, w: lay.w, h: lay.h });
      for (const [node, pos] of lay.cells) cells.set(node, { c: col + pos.c, r: row + pos.r });
    }
    let w = 1;
    let h = 1;
    for (const pos of cells.values()) {
      w = Math.max(w, pos.c + 1);
      h = Math.max(h, pos.r + 1);
    }
    return { w, h, cells };
  };

  const roots = visible
    .filter((item) => {
      const parent = parentOf.get(item.id);
      return !parent || !visibleIds.has(parent);
    })
    .map((item) => item.id)
    .sort(byWbs);
  const rootLays = new Map(roots.map((id) => [id, layoutNode(id)]));
  const blockOf = new Map<string, string>();
  for (const id of roots) {
    for (const node of rootLays.get(id)!.cells.keys()) blockOf.set(node, id);
  }
  const flowsInto = (fromId: string, toId: string) => {
    for (const [node, block] of blockOf) {
      if (block !== fromId) continue;
      for (const next of outgoing.get(node) ?? []) {
        if (blockOf.get(next) === toId) return true;
      }
    }
    return false;
  };
  const xOf = new Map(roots.map((id) => [id, 0]));
  for (let pass = 0; pass < roots.length; pass += 1) {
    let changed = false;
    for (const id of roots) {
      let x = 0;
      for (const other of roots) {
        if (other === id || !flowsInto(other, id)) continue;
        x = Math.max(x, (xOf.get(other) ?? 0) + rootLays.get(other)!.w);
      }
      if (x !== xOf.get(id)) {
        xOf.set(id, x);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const displayColumn = new Map<string, number>();
  const rowOf = new Map<string, number>();
  const occupied: Box[] = [];
  const topOf = new Map<string, number>();
  for (const id of roots) {
    const lay = rootLays.get(id)!;
    let row = 0;
    for (const earlier of roots) {
      if (earlier === id) break;
      if (flowsInto(earlier, id) || flowsInto(id, earlier)) continue;
      row = Math.max(row, topOf.get(earlier) ?? row);
    }
    for (const earlier of roots) {
      if (earlier === id || !topOf.has(earlier) || !flowsInto(earlier, id)) continue;
      row = Math.max(row, topOf.get(earlier) ?? row);
    }
    const guard = row + visible.length + 2;
    while (row < guard && hits(occupied, xOf.get(id) ?? 0, row, lay.w, lay.h)) row += 1;
    const col = xOf.get(id) ?? 0;
    topOf.set(id, row);
    occupied.push({ c: col, r: row, w: lay.w, h: lay.h });
    for (const [node, pos] of lay.cells) {
      displayColumn.set(node, col + pos.c);
      rowOf.set(node, row + pos.r);
    }
  }

  const usedRows = [...new Set(rowOf.values())].sort((a, b) => a - b);
  const compactRows = new Map(usedRows.map((row, index) => [row, index]));
  for (const [id, row] of rowOf) rowOf.set(id, compactRows.get(row) ?? 0);
  const usedCols = [...new Set(displayColumn.values())].sort((a, b) => a - b);
  const compactCols = new Map(usedCols.map((col, index) => [col, index]));
  for (const [id, col] of displayColumn) displayColumn.set(id, compactCols.get(col) ?? 0);
  return { columns: displayColumn, rows: rowOf };
}

type SeqCell = { c: number; r: number };
type SeqRect = { c: number; r: number; w: number; h: number };

function seqRectsOverlap(a: SeqRect, b: SeqRect): boolean {
  return a.c < b.c + b.w && b.c < a.c + a.w && a.r < b.r + b.h && b.r < a.r + a.h;
}

function seqContains(outer: SeqRect, inner: SeqRect): boolean {
  return outer.c <= inner.c && outer.r <= inner.r && outer.c + outer.w >= inner.c + inner.w && outer.r + outer.h >= inner.r + inner.h;
}

/**
 * Shift a sequence group, or pull the current arrangement toward the top-left.
 * Stored schedule lanes are left untouched.
 */
function sequenceBoard(
  items: FlowchartItem[],
  tree: MindTreeNode[],
  links: FlowchartLink[],
  columns: Map<string, number>,
  rows: Map<string, number>,
) {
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
  const pos = new Map<string, SeqCell>();
  for (const item of items) {
    const col = columns.get(item.id);
    const row = rows.get(item.id);
    if (col == null || row == null) continue;
    pos.set(item.id, { c: col, r: row });
  }
  const pending = items.filter((item) => !pos.has(item.id));
  for (let guard = pending.length + 2; pending.length && guard > 0; guard -= 1) {
    const stuck: FlowchartItem[] = [];
    for (const item of pending) {
      const parent = parentOf.get(item.id);
      const base = parent ? pos.get(parent) : { c: 0, r: 0 };
      if (!base) {
        stuck.push(item);
        continue;
      }
      pos.set(item.id, { c: base.c, r: base.r + 1 });
    }
    pending.splice(0, pending.length, ...stuck);
  }
  const outgoing = new Map<string, string[]>();
  for (const link of links) {
    if (!pos.has(link.from) || !pos.has(link.to) || link.from === link.to) continue;
    const outs = outgoing.get(link.from) ?? [];
    outs.push(link.to);
    outgoing.set(link.from, outs);
  }
  const isAncestor = (ancestor: string, id: string) => {
    let parent = parentOf.get(id);
    const seen = new Set<string>();
    while (parent && !seen.has(parent)) {
      if (parent === ancestor) return true;
      seen.add(parent);
      parent = parentOf.get(parent);
    }
    return false;
  };
  const membersOf = (id: string) => {
    const ids = [id];
    if (collapsed.has(id)) return ids;
    const stack = [...(childrenOf.get(id) ?? [])];
    const seen = new Set<string>([id]);
    while (stack.length) {
      const child = stack.pop();
      if (!child || seen.has(child)) continue;
      seen.add(child);
      if (!hidden.has(child)) ids.push(child);
      if (!collapsed.has(child)) {
        for (const grand of childrenOf.get(child) ?? []) stack.push(grand);
      }
    }
    return ids;
  };
  const bbox = (id: string): SeqRect => {
    const ids = membersOf(id);
    let minC = Number.POSITIVE_INFINITY;
    let minR = Number.POSITIVE_INFINITY;
    let maxC = 0;
    let maxR = 0;
    for (const member of ids) {
      const cell = pos.get(member);
      if (!cell) continue;
      minC = Math.min(minC, cell.c);
      minR = Math.min(minR, cell.r);
      maxC = Math.max(maxC, cell.c);
      maxR = Math.max(maxR, cell.r);
    }
    if (!Number.isFinite(minC)) {
      const cell = pos.get(id) ?? { c: 0, r: 0 };
      return { c: cell.c, r: cell.r, w: 1, h: 1 };
    }
    return { c: minC, r: minR, w: maxC - minC + 1, h: maxR - minR + 1 };
  };
  const shiftTree = (id: string, dc: number, dr: number) => {
    const stack = [id];
    const seen = new Set<string>();
    while (stack.length) {
      const cur = stack.pop();
      if (!cur || seen.has(cur)) continue;
      seen.add(cur);
      const cell = pos.get(cur);
      if (cell) {
        cell.c += dc;
        cell.r += dr;
      }
      for (const child of childrenOf.get(cur) ?? []) stack.push(child);
    }
  };
  const flowsInto = (fromId: string, toId: string) => {
    const fromSet = new Set(membersOf(fromId));
    const toSet = new Set(membersOf(toId));
    for (const node of fromSet) {
      for (const next of outgoing.get(node) ?? []) {
        if (toSet.has(next)) return true;
      }
    }
    return false;
  };
  const expanded = items.filter((item) => !hidden.has(item.id) && !collapsed.has(item.id) && (childrenOf.get(item.id) ?? []).some((child) => !hidden.has(child))).map((item) => item.id);
  const blocked = (id: string, next: SeqRect) => {
    const own = new Set(membersOf(id));
    for (const item of items) {
      if (own.has(item.id) || hidden.has(item.id)) continue;
      const cell = pos.get(item.id);
      if (!cell) continue;
      if (cell.c >= next.c && cell.c < next.c + next.w && cell.r >= next.r && cell.r < next.r + next.h) return true;
    }
    for (const frameId of expanded) {
      if (frameId === id || own.has(frameId) || isAncestor(frameId, id)) continue;
      const frame = bbox(frameId);
      if (!seqRectsOverlap(next, frame)) continue;
      if (seqContains(frame, next) || seqContains(next, frame)) return true;
      return true;
    }
    return false;
  };
  const layoutOk = () => {
    const seen = new Set<string>();
    for (const item of items) {
      if (hidden.has(item.id)) continue;
      const cell = pos.get(item.id);
      if (!cell || cell.c < 0 || cell.r < 0) return false;
      const key = `${cell.c}:${cell.r}`;
      if (seen.has(key)) return false;
      seen.add(key);
    }
    for (let i = 0; i < expanded.length; i += 1) {
      for (let j = i + 1; j < expanded.length; j += 1) {
        const a = expanded[i];
        const b = expanded[j];
        if (isAncestor(a, b) || isAncestor(b, a)) continue;
        const ra = bbox(a);
        const rb = bbox(b);
        if (seqRectsOverlap(ra, rb)) return false;
      }
    }
    return true;
  };
  return { parentOf, childrenOf, collapsed, hidden, pos, bbox, shiftTree, flowsInto, blocked, layoutOk, expanded };
}

/** Pull each block up, then left, without covering another task or frame. Successors stay to the right of their predecessors. */
export function packSequenceTight(
  items: FlowchartItem[],
  tree: MindTreeNode[],
  links: FlowchartLink[],
  columns: Map<string, number>,
  rows: Map<string, number>,
): FlowchartItem[] {
  const board = sequenceBoard(items, tree, links, columns, rows);
  const visibleChildren = (id: string) =>
    (board.childrenOf.get(id) ?? []).filter((child) => !board.hidden.has(child) && !board.collapsed.has(id));
  const roots = items
    .filter((item) => {
      const parent = board.parentOf.get(item.id);
      return !board.hidden.has(item.id) && (!parent || board.hidden.has(parent));
    })
    .map((item) => item.id);

  const canSit = (id: string, col: number, row: number, siblings: string[], parentId: string | null) => {
    const box = board.bbox(id);
    const next = { c: col, r: row, w: box.w, h: box.h };
    if (next.c < 0 || next.r < 0) return false;
    if (parentId) {
      const parent = board.pos.get(parentId);
      if (parent && next.c <= parent.c && parent.c < next.c + next.w && next.r <= parent.r && parent.r < next.r + next.h) return false;
      if (parent && (next.c < parent.c || next.r < parent.r)) return false;
    }
    for (const other of siblings) {
      if (other === id) continue;
      const taken = board.bbox(other);
      if (seqRectsOverlap(next, taken)) return false;
      if (!board.flowsInto(other, id)) continue;
      const pred = board.pos.get(other);
      if (pred && next.c < pred.c + 1) return false;
      const rowsOverlap = next.r < taken.r + taken.h && taken.r < next.r + next.h;
      if (rowsOverlap && next.c < taken.c + taken.w) return false;
    }
    return !board.blocked(id, next);
  };

  const pull = (ids: string[], parentId: string | null) => {
    const ordered = [...ids].sort((a, b) => {
      const pa = board.pos.get(a) ?? { c: 0, r: 0 };
      const pb = board.pos.get(b) ?? { c: 0, r: 0 };
      return pa.r - pb.r || pa.c - pb.c;
    });
    let moved = false;
    for (const id of ordered) {
      const box = board.bbox(id);
      let col = box.c;
      let row = box.r;
      while (canSit(id, col, row - 1, ids, parentId)) row -= 1;
      while (canSit(id, col - 1, row, ids, parentId)) col -= 1;
      if (col !== box.c || row !== box.r) {
        board.shiftTree(id, col - box.c, row - box.r);
        moved = true;
      }
    }
    return moved;
  };

  const tighten = (parentId: string | null) => {
    const ids = parentId ? visibleChildren(parentId) : roots;
    for (const id of ids) {
      if (visibleChildren(id).length) tighten(id);
    }
    for (let guard = ids.length * ids.length + 2; guard > 0 && pull(ids, parentId); guard -= 1) {
      /* keep sliding blocks up and left */
    }
  };
  tighten(null);

  return items.map((item) => {
    const cell = board.pos.get(item.id);
    if (!cell) return item;
    return { ...item, orderCol: cell.c, orderRow: cell.r };
  });
}

/** Drop a sequence drag. A parent takes its visible subtasks with it. Schedule lanes stay as stored. */
export function moveSequenceGroup(
  items: FlowchartItem[],
  tree: MindTreeNode[],
  links: FlowchartLink[],
  columns: Map<string, number>,
  rows: Map<string, number>,
  leaderId: string,
  dCol: number,
  dRow: number,
): FlowchartItem[] {
  const board = sequenceBoard(items, tree, links, columns, rows);
  const group = new Set<string>([leaderId]);
  const stack = [leaderId];
  while (stack.length) {
    const id = stack.pop();
    if (!id) continue;
    for (const child of board.childrenOf.get(id) ?? []) {
      if (group.has(child)) continue;
      group.add(child);
      stack.push(child);
    }
  }
  let minC = Number.POSITIVE_INFINITY;
  let minR = Number.POSITIVE_INFINITY;
  for (const id of group) {
    const cell = board.pos.get(id);
    if (!cell) continue;
    minC = Math.min(minC, cell.c);
    minR = Math.min(minR, cell.r);
  }
  const clamp = (col: number, row: number) => ({
    c: Math.max(col, Number.isFinite(minC) ? -minC : 0),
    r: Math.max(row, Number.isFinite(minR) ? -minR : 0),
  });
  const snapshot = () => new Map([...board.pos.entries()].map(([id, cell]) => [id, { ...cell }]));
  const restore = (saved: Map<string, SeqCell>) => {
    board.pos.clear();
    for (const [id, cell] of saved) board.pos.set(id, { ...cell });
  };
  const apply = (col: number, row: number) => {
    for (const id of group) {
      const cell = board.pos.get(id);
      if (!cell) continue;
      cell.c += col;
      cell.r += row;
    }
  };
  const base = snapshot();
  const preferred = clamp(dCol, dRow);
  const candidates: Array<{ c: number; r: number }> = [preferred];
  for (let radius = 1; radius <= 12; radius += 1) {
    for (let row = -radius; row <= radius; row += 1) {
      for (let col = -radius; col <= radius; col += 1) {
        if (Math.max(Math.abs(col), Math.abs(row)) !== radius) continue;
        candidates.push(clamp(preferred.c + col, preferred.r + row));
      }
    }
  }
  for (const delta of candidates) {
    restore(base);
    apply(delta.c, delta.r);
    if (board.layoutOk()) break;
  }
  if (!board.layoutOk()) restore(base);
  return items.map((item) => {
    const cell = board.pos.get(item.id);
    if (!cell) return item;
    return { ...item, orderCol: cell.c, orderRow: cell.r };
  });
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
