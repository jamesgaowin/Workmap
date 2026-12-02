import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Trash2, LayoutGrid, Maximize2, Minimize2, Search, Download, X, Keyboard, ChevronLeft, ChevronRight } from 'lucide-react';
import { createPortal } from 'react-dom';
import { fullscreenSafePortalRoot } from '@/lib/fullscreen-portal';
import { message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  formatLinkLabel,
  orderColumns,
  flowchartParentOf,
  labelHasScheduleDate,
  matchMovedParentSpans,
  propagateSchedule,
  scheduleDisplaySpans,
  wouldCycle,
  type FlowchartDocumentV1,
  type FlowchartItem,
  type FlowchartLink,
  type FlowchartLinkType,
  type FlowchartViewMode,
  type LagUnit,
} from '@/lib/flowchart-document';
import {
  arrangeScheduleLanes,
  arrangeSequenceLanes,
  ensureSequenceLinkOrder,
  moveSequenceGroup,
  packSequenceTight,
} from '@/lib/flowchart-layout';
import { MindMapAiAssistantPanel } from '@/components/mind-map/MindMapAiAssistantPanel';
import { MindMapAiFloatingComposer } from '@/components/mind-map/MindMapAiFloatingComposer';
import { refineMindMapOutlineFromGemini } from '@/lib/gemini-work-map-wbs';
import { highlightMentions } from '@/lib/label-mentions';
import { alignMapDocuments, packWorkMapFile, publishMapSnapshot, storedWorkMapPair, unpackWorkMapFile } from '@/lib/map-view-align';
import type { MindMapAiThread, MindMapAiVersion } from '@/lib/mind-map-ai-thread-storage';
import { defaultMindMapDocument, documentFromOutlinePreservingRoot, treeToText, type MindMapDocumentV1, type MindTreeNode } from '@/lib/mind-map-document';
import {
  isSectionTopTask,
  mindRootId,
  mindSections,
  nextSectionLabel,
  sectionIdForNode,
  sectionToneById,
  type SectionTone,
} from '@/lib/flowchart-section-tones';
import {
  TIME_GRAINS,
  MINUTES_PER_DAY,
  MINUTES_PER_HOUR,
  MINUTES_PER_QUARTER_HOUR,
  addGrain,
  axisMajorBands,
  axisTicks,
  clampTimePx,
  fracToTimePx,
  grainAnchorPx,
  grainForPx,
  minuteIndex,
  parentTimeGrain,
  pxPerMinute,
  splitMinutes,
  timePxToFrac,
  timeZoomBounds,
  weekendRanges,
  snapCeil,
  snapFloor,
  deadlinePaintSpan,
  timeGrainLabel,
  type TimeGrain,
} from '@/lib/schedule-time';
import { isKeyboardEventFromImeComposition } from '@/lib/keyboard-ime';
import { toErrorMessage } from '@/lib/supabase-error';
import { fetchMindMapAiThreadFromDb, insertMindMapAiTurn, insertMindMapAiVersion } from '@/lib/workmap-mind-map-ai-thread';
import { bindHistorySwipeBlock } from '@/lib/block-history-swipe';
import { getMindMapById, getWorkspaceMembersForMindMap, isWorkmapSchemaError, persistMindMapDocument, type WorkspaceMemberMention } from '@/lib/workmap';
import '@/styles/aimlink-web-mindmap-editor.scss';
import { FlowchartNameField } from '@/components/flowchart/FlowchartNameField';
import '@/styles/flowchart-editor.scss';

/** Mind-map task nodes at 100% zoom are 36px tall with a 14px vertical gap. */
const ITEM_H = 36;
/** Short bars stay wide enough to hover and click when the time grain is coarse. */
const CLICK_PX = 4;
const ITEM_GAP = 14;
const LANE = ITEM_H + ITEM_GAP;
const HEADER = 44;
const PAD_X = 24;
const PAD_Y = 0;
const ORDER_NODE_W = 200;
const ORDER_LINK_W = 64;
const ORDER_PITCH = ORDER_NODE_W + ORDER_LINK_W;
const SEQ_ZOOM_LEVELS = [1.5, 1.25, 1, 0.8, 0.6] as const;
const SEQ_ZOOM_MIN = 0.6;
const SEQ_ZOOM_MAX = 1.5;
const LINK_TYPES: FlowchartLinkType[] = ['FS', 'FF', 'SS', 'SF'];
const LAG_UNITS: { id: LagUnit; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'day', label: 'Day' },
  { id: 'hour', label: 'Hour' },
];

type Box = { id: string; x: number; y: number; w: number; h: number };
type Point = { x: number; y: number };

type DragSession =
  | { kind: 'create'; pointerId: number; x0: number; y0: number; x: number; y: number }
  | { kind: 'move'; pointerId: number; itemId: string; dx: number; dy: number; ox: number; oy: number }
  | {
      kind: 'resize-start' | 'resize-end';
      pointerId: number;
      itemId: string;
      dx: number;
      dy: number;
      ox: number;
      oy: number;
      originStart: number;
      originEnd: number;
      originOwnStart: number;
      originOwnEnd: number;
      rollup: boolean;
    }
  | { kind: 'link'; pointerId: number; fromId: string; x: number; y: number }
  | { kind: 'marquee'; pointerId: number; x0: number; y0: number; x: number; y: number };

function stepDrag(session: DragSession, point: Point): DragSession {
  if (session.kind === 'create' || session.kind === 'link' || session.kind === 'marquee') {
    return { ...session, x: point.x, y: point.y };
  }
  return { ...session, dx: point.x - session.ox, dy: point.y - session.oy };
}

function todayYmd(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function minuteAt(localX: number, px: number, originMinute = 0): number {
  if (px <= 0) return originMinute;
  return originMinute + (localX - PAD_X) / px;
}

function nowMinute(origin: string): number {
  const now = new Date();
  return minuteIndex(origin, todayYmd(), now.getHours() * 60 + now.getMinutes());
}

/** A click that does not drag fills the one grain cell under the pointer. */
function grainClickSpan(minute: number, grain: TimeGrain, origin: string): { start: number; end: number } {
  let end = snapCeil(minute, grain, origin);
  if (end <= 0) end = addGrain(0, grain, origin, 1);
  const start = addGrain(end, grain, origin, -1);
  if (start >= end) return { start: 0, end: addGrain(0, grain, origin, 1) };
  return { start, end };
}

/** Finish-only marker from a single timed `#` — not a one-hour click/drag range. */
function isDeadlineOnly(item: { deadlineOnly?: boolean } | null | undefined): boolean {
  return item?.deadlineOnly === true;
}

function scheduleBox(
  start: number,
  end: number,
  px: number,
  _grain: TimeGrain,
  _origin: string,
  originMinute = 0,
  _deadlineOnly = false,
): { x: number; w: number } {
  // Paint from stored start/end for every bar. Deadline-only zoom must not change width;
  // Tidy rematerializes deadline width to the current grain.
  const durationPx = Math.max(1, end - start) * px;
  return { x: PAD_X + (start - originMinute) * px, w: Math.max(durationPx, 4) };
}

/** Full label, laid out like a mind-map task: title, then @, then #. No schedule range. */
function FlowchartLabelTip({ name, members }: { name: string; members: WorkspaceMemberMention[] }) {
  const dates = [...name.matchAll(/#\d{4}[/-]\d{2}[/-]\d{2}(?:\s+(?:[01]\d|2[0-3]):[0-5]\d)?/g)].map((match) => match[0]);
  const mentions = highlightMentions(name, members)
    .filter((part) => part.type === 'mention')
    .map((part) => part.text);
  let title = name;
  for (const token of [...mentions, ...dates]) title = title.split(token).join(' ');
  title = title.replace(/\s+/g, ' ').trim();
  const rows: ReactNode[] = [];
  if (title) rows.push(<span key="title" className="flowchart-tip__title">{title}</span>);
  if (mentions.length) {
    rows.push(
      <span key="mentions" className="flowchart-tip__row">
        {mentions.map((text, index) => (
          <span key={index} className="flowchart-tip__mention">{text}</span>
        ))}
      </span>,
    );
  }
  if (dates.length) {
    rows.push(
      <span key="dates" className="flowchart-tip__row">
        {dates.map((text, index) => (
          <span key={index} className="flowchart-tip__date">{text}</span>
        ))}
      </span>,
    );
  }
  if (!rows.length) rows.push(<span key="raw" className="flowchart-tip__title">{name}</span>);
  return <div className="flowchart-tip">{rows}</div>;
}

type TimeScale = { px: number; grain: TimeGrain; origin: string; bounds: { min: number; max: number } };

function scaleOf(doc: FlowchartDocumentV1, viewportWidth: number): TimeScale {
  const origin = doc.originDate && /^\d{4}-\d{2}-\d{2}$/.test(doc.originDate) ? doc.originDate : todayYmd();
  const bounds = timeZoomBounds(Math.max(0, viewportWidth - PAD_X));
  const stored = doc.timePx && doc.timePx > 0 ? doc.timePx : pxPerMinute(doc.timeGrain ?? 'day');
  const px = clampTimePx(stored, bounds);
  return { px, grain: grainForPx(px, bounds), origin, bounds };
}

function bandLabelLeft(start: number, end: number, px: number, scroll: number, viewW: number, originMinute = 0): number {
  const left = PAD_X + (start - originMinute) * px;
  const right = PAD_X + (Math.max(end, start) - originMinute) * px;
  const visLeft = Math.max(left, scroll);
  const visRight = Math.min(right, scroll + Math.max(viewW, 0));
  if (visRight - visLeft < 24) return (left + right) / 2;
  return (visLeft + visRight) / 2;
}

function showAxisLabel(minute: number, scale: TimeScale): boolean {
  if (scale.grain === '15min') {
    const { minuteOfDay } = splitMinutes(minute, scale.origin);
    const mins = minuteOfDay % 60;
    if (mins === 0) return false;
    const cell = MINUTES_PER_QUARTER_HOUR * scale.px;
    if (cell >= 28) return true;
    if (cell >= 18) return mins === 30;
    return false;
  }
  if (scale.grain !== 'hour') return true;
  const cell = MINUTES_PER_HOUR * scale.px;
  if (cell >= 44) return true;
  const hour = Math.floor(splitMinutes(minute, scale.origin).minuteOfDay / 60);
  const stride = cell >= 28 ? 3 : 6;
  return hour % stride === 0;
}

function snappedSpan(a: number, b: number, scale: TimeScale): { start: number; end: number } {
  const start = snapFloor(Math.min(a, b), scale.grain, scale.origin);
  let end = snapCeil(Math.max(a, b), scale.grain, scale.origin);
  if (end <= start) end = addGrain(start, scale.grain, scale.origin, 1);
  return { start, end };
}

/** Stored interval as the pointer is moving it. Descendants ride along on a move. A parent keeps its own interval, not the rolled-up bar. */
function draggedInterval(
  row: FlowchartItem,
  drag: DragSession,
  items: FlowchartItem[],
  parentOf: Map<string, string>,
  scale: TimeScale,
): { start: number; end: number } {
  if (drag.kind === 'create' || drag.kind === 'link' || drag.kind === 'marquee' || Math.hypot(drag.dx, drag.dy) < CLICK_PX) {
    return { start: row.start, end: row.end };
  }
  if (drag.kind === 'move' && (row.id === drag.itemId || descendantOf(parentOf, drag.itemId, row.id))) {
    const shift = groupShift(items, drag.itemId, parentOf, drag.dx, drag.dy, scale, 'schedule');
    return { start: row.start + shift.startDelta, end: row.end + shift.startDelta };
  }
  if (drag.kind === 'resize-end' && row.id === drag.itemId) {
    let end = snapCeil(drag.originEnd + drag.dx / scale.px, scale.grain, scale.origin);
    if (end <= drag.originStart) end = addGrain(drag.originStart, scale.grain, scale.origin, 1);
    return {
      start: drag.rollup ? drag.originOwnStart : drag.originStart,
      end: drag.rollup ? Math.max(drag.originOwnStart + 1, end) : end,
    };
  }
  if (drag.kind === 'resize-start' && row.id === drag.itemId) {
    let start = snapFloor(Math.max(0, drag.originStart + drag.dx / scale.px), scale.grain, scale.origin);
    if (start >= drag.originEnd) start = Math.max(0, addGrain(drag.originEnd, scale.grain, scale.origin, -1));
    return {
      start: drag.rollup ? Math.max(0, Math.min(drag.originOwnEnd - 1, start)) : start,
      end: drag.rollup ? drag.originOwnEnd : drag.originEnd,
    };
  }
  return { start: row.start, end: row.end };
}

function movedRange(item: FlowchartItem, dx: number, scale: TimeScale): { start: number; end: number } {
  const duration = item.end - item.start;
  const start = snapFloor(Math.max(0, item.start + dx / scale.px), scale.grain, scale.origin);
  let end = snapCeil(start + duration, scale.grain, scale.origin);
  if (end <= start) end = addGrain(start, scale.grain, scale.origin, 1);
  return { start, end };
}

function laneAt(localY: number): number {
  return Math.max(0, Math.floor((localY - HEADER - PAD_Y) / LANE));
}

/** Sequence grid cell under the pointer. Creation uses this cell until Tidy canvas runs. */
function sequenceCellAt(x: number, y: number): { orderCol: number; orderRow: number } {
  return {
    orderCol: Math.max(0, Math.floor((x - PAD_X) / ORDER_PITCH)),
    orderRow: laneAt(y),
  };
}

/** True when y sits in the centered 60% of a row's item height. */
function inItemBand(localY: number): boolean {
  if (localY < HEADER + PAD_Y) return false;
  const offset = (localY - HEADER - PAD_Y) % LANE;
  const band = ITEM_H * 0.6;
  const top = (LANE - ITEM_H) / 2 + (ITEM_H - band) / 2;
  return offset >= top && offset < top + band;
}

function boxesIntersect(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Predecessor arrow badge on the left edge: tip points into the bar.
 * Mostly inside the node (only a small sliver peeks out). Lines meet the badge base.
 */
const PRED_ARROW_LEFT = -2;
const PRED_ARROW_W = 10;
const PRED_ARROW_H = 12;

function endpoint(box: Box, side: 'start' | 'finish', inset = 0): Point {
  const y = box.y + box.h / 2;
  if (side === 'start') return { x: box.x + inset, y };
  return { x: box.x + box.w - inset, y };
}

type FlowHierarchy = {
  parentOf: Map<string, string>;
  childrenOf: Map<string, string[]>;
  collapsed: Set<string>;
  childCount: Map<string, number>;
  hidden: Set<string>;
  spanOf: Map<string, { start: number; end: number }>;
  rowOf: Map<string, number>;
  rowForInterval: (start: number, end: number, minRow?: number) => number;
  hostOf: (id: string) => string;
  spanWith: (id: string, ownStart: number, ownEnd: number) => { start: number; end: number };
};

type PackLayout = {
  mode: 'schedule' | 'order';
  px: number;
  grain: TimeGrain;
  origin: string;
  columns: Map<string, number>;
};

function taskParents(items: FlowchartItem[], tree: MindTreeNode[]): Map<string, string> {
  return flowchartParentOf(items, tree);
}

function isFamilyLink(parentOf: Map<string, string>, from: string, to: string): boolean {
  const reaches = (ancestor: string, id: string) => {
    let current = parentOf.get(id);
    const seen = new Set<string>();
    while (current && !seen.has(current)) {
      if (current === ancestor) return true;
      seen.add(current);
      current = parentOf.get(current);
    }
    return false;
  };
  return from !== to && (reaches(from, to) || reaches(to, from));
}

function dropFamilyLinks(items: FlowchartItem[], links: FlowchartLink[], tree: MindTreeNode[]): FlowchartLink[] {
  const parentOf = taskParents(items, tree);
  return links.filter((link) => !isFamilyLink(parentOf, link.from, link.to));
}

function descendantOf(parentOf: Map<string, string>, ancestor: string, id: string): boolean {
  let current = parentOf.get(id);
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    if (current === ancestor) return true;
    seen.add(current);
    current = parentOf.get(current);
  }
  return false;
}

function subtreeIds(root: string, childrenOf: Map<string, string[]>): Set<string> {
  const ids = new Set<string>();
  const stack = [...(childrenOf.get(root) ?? [])];
  while (stack.length) {
    const id = stack.pop();
    if (!id || ids.has(id)) continue;
    ids.add(id);
    for (const child of childrenOf.get(id) ?? []) stack.push(child);
  }
  return ids;
}

function paintSpan(
  id: string,
  span: { start: number; end: number },
  layout: PackLayout,
  deadlineOnly = false,
): { start: number; end: number } {
  if (layout.mode === 'order') {
    const col = layout.columns.get(id) ?? 0;
    return { start: col, end: col + 1 };
  }
  if (!(layout.px > 0)) return span;
  const box = scheduleBox(span.start, span.end, layout.px, layout.grain, layout.origin, 0, deadlineOnly);
  const start = (box.x - PAD_X) / layout.px;
  return { start, end: start + box.w / layout.px };
}

function scheduleWithoutFamily(
  items: FlowchartItem[],
  links: FlowchartLink[],
  tree: MindTreeNode[],
): { items: FlowchartItem[]; links: FlowchartLink[] } {
  const kept = dropFamilyLinks(items, links, tree);
  return { items: propagateSchedule(items, kept, taskParents(items, tree)), links: kept };
}

function buildFlowHierarchy(items: FlowchartItem[], tree: MindTreeNode[], layout: PackLayout): FlowHierarchy {
  const byId = new Map(items.map((item) => [item.id, item]));
  const nodeById = new Map(tree.map((node) => [node.id, node]));
  const parentOf = taskParents(items, tree);
  const childrenOf = new Map<string, string[]>();
  for (const item of items) {
    const parent = parentOf.get(item.id);
    if (!parent) continue;
    const list = childrenOf.get(parent) ?? [];
    list.push(item.id);
    childrenOf.set(parent, list);
  }
  for (const list of childrenOf.values()) {
    list.sort((a, b) => (byId.get(a)?.start ?? 0) - (byId.get(b)?.start ?? 0) || a.localeCompare(b));
  }
  const collapsed = new Set<string>();
  for (const item of items) {
    if (nodeById.get(item.id)?.collapsed) collapsed.add(item.id);
  }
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
  const hidden = new Set(items.filter((item) => ancestorCollapsed(item.id)).map((item) => item.id));
  const hostOf = (id: string): string => {
    let current = id;
    const seen = new Set<string>();
    while (hidden.has(current) && parentOf.has(current) && !seen.has(current)) {
      seen.add(current);
      current = parentOf.get(current)!;
    }
    return current;
  };

  const childCount = new Map<string, number>();
  for (const [id, list] of childrenOf) childCount.set(id, list.length);

  const walkDescendants = (id: string, visit: (item: FlowchartItem) => void) => {
    const stack = [...(childrenOf.get(id) ?? [])];
    const seen = new Set<string>();
    while (stack.length) {
      const childId = stack.pop();
      if (!childId || seen.has(childId)) continue;
      seen.add(childId);
      const child = byId.get(childId);
      if (child) visit(child);
      for (const grand of childrenOf.get(childId) ?? []) stack.push(grand);
    }
  };
  const spanOf = scheduleDisplaySpans(items, parentOf, (id) => labelHasScheduleDate(nodeById.get(id)?.label));
  const spanWith = (id: string, ownStart: number, ownEnd: number) => {
    let start = ownStart;
    let end = ownEnd;
    walkDescendants(id, (child) => {
      start = Math.min(start, child.start);
      end = Math.max(end, child.end);
    });
    if (end <= start) end = start + 1;
    return { start, end };
  };

  const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
  const rowOf = new Map<string, number>();
  const occupied = new Map<number, { start: number; end: number }[]>();
  for (const item of items) {
    rowOf.set(item.id, item.lane);
    if (hidden.has(item.id)) continue;
    const span = paintSpan(
      item.id,
      spanOf.get(item.id) ?? { start: item.start, end: item.end },
      layout,
      isDeadlineOnly(item),
    );
    const list = occupied.get(item.lane) ?? [];
    list.push(span);
    occupied.set(item.lane, list);
  }
  const rowForInterval = (start: number, end: number, minRow = 0) => {
    const span = layout.mode === 'order' ? { start, end } : paintSpan('__new__', { start, end }, layout);
    let row = Math.max(0, Math.floor(minRow));
    while ((occupied.get(row) ?? []).some((item) => overlaps(item, span))) row += 1;
    return row;
  };
  return { parentOf, childrenOf, collapsed, childCount, hidden, spanOf, rowOf, rowForInterval, hostOf, spanWith };
}

/** First-fit rows for the one-time automatic arrangement. Later drags keep the stored lane. */
function compactLanes(
  items: FlowchartItem[],
  tree: MindTreeNode[],
  layout: PackLayout,
  links: FlowchartLink[] = [],
): FlowchartItem[] {
  if (layout.mode !== 'schedule') return items;
  return arrangeScheduleLanes(items, tree, { px: layout.px, grain: layout.grain, origin: layout.origin }, links);
}

function applyGroupToggle(
  items: FlowchartItem[],
  parentId: string,
  tree: MindTreeNode[],
  opening: boolean,
  layout: PackLayout,
): FlowchartItem[] {
  const info = buildFlowHierarchy(items, tree, layout);
  const parent = items.find((item) => item.id === parentId);
  if (!parent) return items;
  const desc = subtreeIds(parentId, info.childrenOf);
  if (!opening) return items;
  const ancestors = new Set<string>();
  let cursor = info.parentOf.get(parentId);
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    ancestors.add(cursor);
    cursor = info.parentOf.get(cursor);
  }
  const assigned = new Map<string, number>();
  const packed: { start: number; end: number }[][] = [];
  const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
  const byId = new Map(items.map((item) => [item.id, item]));
  const placeKids = (id: string, minRow: number) => {
    if (info.collapsed.has(id)) return;
    const kids = [...(info.childrenOf.get(id) ?? [])].sort(
      (a, b) => (info.spanOf.get(a)?.start ?? 0) - (info.spanOf.get(b)?.start ?? 0) || a.localeCompare(b),
    );
    for (const kid of kids) {
      if (info.hidden.has(kid)) continue;
      const span = paintSpan(
        kid,
        info.spanOf.get(kid) ?? { start: 0, end: 1 },
        layout,
        isDeadlineOnly(byId.get(kid)),
      );
      let row = minRow;
      while ((packed[row] ?? []).some((item) => overlaps(item, span))) row += 1;
      if (!packed[row]) packed[row] = [];
      packed[row].push(span);
      assigned.set(kid, row);
      placeKids(kid, row + 1);
    }
  };
  placeKids(parentId, parent.lane + 1);
  const used = [...assigned.values()];
  if (!used.length) return items;
  const last = Math.max(...used);
  const frame = paintSpan(
    parentId,
    info.spanOf.get(parentId) ?? { start: parent.start, end: parent.end },
    layout,
    isDeadlineOnly(parent),
  );
  const displaced = new Set<string>();
  for (const item of items) {
    if (item.id === parentId || ancestors.has(item.id) || desc.has(item.id) || info.hidden.has(item.id)) continue;
    if (item.lane <= parent.lane || item.lane > last) continue;
    const span = paintSpan(
      item.id,
      info.spanOf.get(item.id) ?? { start: item.start, end: item.end },
      layout,
      isDeadlineOnly(item),
    );
    if (overlaps(span, frame)) displaced.add(item.id);
  }
  const laneOf = new Map(items.map((item) => [item.id, item.lane]));
  const paintedOf = (id: string) =>
    paintSpan(id, info.spanOf.get(id) ?? { start: 0, end: 1 }, layout, isDeadlineOnly(byId.get(id)));
  const expandedParent = (id: string) => !info.collapsed.has(id) && (info.childrenOf.get(id) ?? []).length > 0;
  const groupRoots = new Set<string>();
  for (const id of displaced) {
    if (!expandedParent(id)) continue;
    let ancestor = info.parentOf.get(id);
    let nested = false;
    const walked = new Set<string>();
    while (ancestor && !walked.has(ancestor)) {
      walked.add(ancestor);
      if (displaced.has(ancestor) && expandedParent(ancestor)) {
        nested = true;
        break;
      }
      ancestor = info.parentOf.get(ancestor);
    }
    if (!nested) groupRoots.add(id);
  }
  const riding = new Set<string>();
  for (const root of groupRoots) {
    for (const id of subtreeIds(root, info.childrenOf)) riding.add(id);
  }
  const occupied = new Map<number, { start: number; end: number }[]>();
  const occupy = (lane: number, span: { start: number; end: number }) => {
    const list = occupied.get(lane) ?? [];
    list.push(span);
    occupied.set(lane, list);
  };
  for (const item of items) {
    if (displaced.has(item.id) || riding.has(item.id) || assigned.has(item.id) || info.hidden.has(item.id)) continue;
    occupy(item.lane, paintedOf(item.id));
  }
  const landing = new Map<string, number>();
  const movers = items
    .filter((item) => displaced.has(item.id) && !riding.has(item.id))
    .sort((a, b) => a.lane - b.lane || a.id.localeCompare(b.id));
  for (const item of movers) {
    const members = groupRoots.has(item.id) ? [item.id, ...subtreeIds(item.id, info.childrenOf)] : [item.id];
    const visible = members.filter((id) => !info.hidden.has(id));
    let row = last + 1;
    const guard = items.length + last + 2;
    for (let pass = 0; pass < guard; pass++) {
      const delta = row - item.lane;
      const hit = visible.some((id) => {
        const lane = (laneOf.get(id) ?? 0) + delta;
        return (occupied.get(lane) ?? []).some((other) => overlaps(other, paintedOf(id)));
      });
      if (!hit) break;
      row += 1;
    }
    const delta = row - item.lane;
    for (const id of members) {
      const lane = (laneOf.get(id) ?? 0) + delta;
      landing.set(id, lane);
      if (!info.hidden.has(id)) occupy(lane, paintedOf(id));
    }
  }
  return items.map((item) => {
    if (assigned.has(item.id)) return { ...item, lane: assigned.get(item.id)! };
    const lane = landing.get(item.id);
    return lane == null ? item : { ...item, lane };
  });
}

function insertAfterSubtree(tree: MindTreeNode[], anchorId: string, node: MindTreeNode): MindTreeNode[] {
  const descendant = new Set<string>();
  const stack = [anchorId];
  const seen = new Set<string>([anchorId]);
  while (stack.length) {
    const id = stack.pop();
    if (!id) break;
    for (const row of tree) {
      if (row.parentId !== id || seen.has(row.id)) continue;
      seen.add(row.id);
      descendant.add(row.id);
      stack.push(row.id);
    }
  }
  let insertAt = tree.findIndex((row) => row.id === anchorId);
  tree.forEach((row, index) => {
    if (descendant.has(row.id)) insertAt = Math.max(insertAt, index);
  });
  const next = tree.slice();
  next.splice(Math.max(0, insertAt) + 1, 0, node);
  return next;
}

/** Enter adds a successor sibling. Tab adds a child that starts with the selected item, and opens that parent. */
function relateFlowItem(
  items: FlowchartItem[],
  links: FlowchartLink[],
  tree: MindTreeNode[],
  sourceId: string,
  kind: 'sibling' | 'child',
  layout: PackLayout,
): { items: FlowchartItem[]; links: FlowchartLink[]; tree: MindTreeNode[]; id: string } | null {
  const source = items.find((item) => item.id === sourceId);
  const sourceNode = tree.find((node) => node.id === sourceId);
  if (!source || !sourceNode) return null;
  const duration = Math.max(1, source.end - source.start);
  const start = kind === 'sibling' ? source.end : source.start;
  const end = start + duration;
  const id = newId();
  const wasCollapsed = kind === 'child' && sourceNode.collapsed;
  const opened = kind === 'child'
    ? tree.map((node) => (node.id === sourceId ? { ...node, collapsed: false } : node))
    : tree;
  const placed = wasCollapsed ? applyGroupToggle(items, sourceId, opened, true, layout) : items;
  const info = buildFlowHierarchy(placed, opened, layout);
  const lane = info.rowForInterval(
    layout.mode === 'schedule' ? start : 0,
    layout.mode === 'schedule' ? end : 1,
    source.lane + 1,
  );
  const item: FlowchartItem = { id, name: '', lane, start, end };
  const parentId = kind === 'child' ? sourceId : sourceNode.parentId;
  if (!parentId) return null;
  const nextTree = insertAfterSubtree(opened, sourceId, {
    id,
    label: '',
    parentId,
    collapsed: false,
  });
  const nextLinks = kind === 'sibling'
    ? [...links, { id: newId(), from: sourceId, to: id, type: 'FS' as const, lag: 0 }]
    : links;
  return { items: [...placed, item], links: nextLinks, tree: nextTree, id };
}

function nearestInDirection(
  selectedId: string,
  nodes: { id: string; cx: number; cy: number; parentId: string | null }[],
  key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown',
): string | undefined {
  const selected = nodes.find((node) => node.id === selectedId);
  if (!selected) return;
  const candidates: { id: string; score: number; distance: number; directionPenalty: number; directRelationRank: number }[] = [];
  for (const node of nodes) {
    if (node.id === selectedId) continue;
    const dx = node.cx - selected.cx;
    const dy = node.cy - selected.cy;
    let primary = 0;
    let orth = 0;
    if (key === 'ArrowRight') {
      primary = dx;
      orth = Math.abs(dy);
    } else if (key === 'ArrowLeft') {
      primary = -dx;
      orth = Math.abs(dy);
    } else if (key === 'ArrowDown') {
      primary = dy;
      orth = Math.abs(dx);
    } else {
      primary = -dy;
      orth = Math.abs(dx);
    }
    if (primary <= 0.5) continue;
    const isDirectParent = selected.parentId === node.id;
    const isDirectChild = node.parentId === selectedId;
    const directRelationRank = isDirectParent || isDirectChild ? 0 : 1;
    const distance = Math.hypot(primary, orth);
    const directionPenalty = orth / (primary + 0.0001);
    const score = distance * (1 + directionPenalty * 0.65);
    candidates.push({ id: node.id, score, distance, directionPenalty, directRelationRank });
  }
  candidates.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (a.distance !== b.distance) return a.distance - b.distance;
    if (a.directionPenalty !== b.directionPenalty) return a.directionPenalty - b.directionPenalty;
    return a.directRelationRank - b.directRelationRank;
  });
  return candidates[0]?.id;
}

function revealFlowBox(scroller: HTMLElement, box: Box) {
  const margin = 48;
  const viewLeft = scroller.scrollLeft;
  const viewTop = scroller.scrollTop;
  const viewRight = viewLeft + scroller.clientWidth;
  const viewBottom = viewTop + scroller.clientHeight;
  let nextLeft = viewLeft;
  let nextTop = viewTop;
  if (box.x < viewLeft + margin) nextLeft = Math.max(0, box.x - margin);
  else if (box.x + box.w > viewRight - margin) nextLeft = box.x + box.w - (scroller.clientWidth - margin);
  if (box.y < viewTop + margin) nextTop = Math.max(0, box.y - margin);
  else if (box.y + box.h > viewBottom - margin) nextTop = box.y + box.h - (scroller.clientHeight - margin);
  if (nextLeft !== viewLeft || nextTop !== viewTop) {
    scroller.scrollTo({ left: Math.max(0, nextLeft), top: Math.max(0, nextTop), behavior: 'smooth' });
  }
}

function groupShift(
  items: FlowchartItem[],
  leaderId: string,
  parentOf: Map<string, string>,
  dx: number,
  dy: number,
  scale: TimeScale | null,
  mode: 'schedule' | 'order',
): { laneDelta: number; startDelta: number } {
  let laneDelta = Math.round(dy / LANE);
  let startDelta = 0;
  const leader = items.find((item) => item.id === leaderId);
  if (leader && mode === 'schedule' && scale) {
    startDelta = movedRange(leader, dx, scale).start - leader.start;
  }
  for (const item of items) {
    if (item.id !== leaderId && !descendantOf(parentOf, leaderId, item.id)) continue;
    laneDelta = Math.max(laneDelta, -item.lane);
    startDelta = Math.max(startDelta, -item.start);
  }
  return { laneDelta, startDelta };
}

/** Range bar: always both start and end, never deadline-only. */
function asScheduleRange(row: FlowchartItem, start: number, end: number): FlowchartItem {
  const { deadlineOnly: _drop, ...rest } = row;
  return { ...rest, start, end: Math.max(start + 1, end) };
}

/** Move a deadline-only bar: keep single finish `#` and paint width; shift the whole stored span. */
function moveDeadlineOnlyItem(row: FlowchartItem, startDelta: number, laneDelta: number): FlowchartItem {
  const start = Math.max(0, row.start + startDelta);
  const end = Math.max(start + 1, row.end + startDelta);
  return { ...row, deadlineOnly: true, lane: row.lane + laneDelta, start, end };
}

function sequenceDragShift(
  leaderId: string,
  parentOf: Map<string, string>,
  columns: Map<string, number>,
  rows: Map<string, number>,
  dx: number,
  dy: number,
  links: FlowchartLink[],
): { dCol: number; dRow: number } {
  const group = new Set<string>([leaderId]);
  const stack = [leaderId];
  while (stack.length) {
    const id = stack.pop();
    if (!id) continue;
    for (const [child, parent] of parentOf) {
      if (parent !== id || group.has(child)) continue;
      group.add(child);
      stack.push(child);
    }
  }
  let dCol = Math.round(dx / ORDER_PITCH);
  let dRow = Math.round(dy / LANE);
  let minC = Number.POSITIVE_INFINITY;
  let minR = Number.POSITIVE_INFINITY;
  for (const id of group) {
    minC = Math.min(minC, columns.get(id) ?? 0);
    minR = Math.min(minR, rows.get(id) ?? 0);
  }
  if (Number.isFinite(minC)) dCol = Math.max(dCol, -minC);
  if (Number.isFinite(minR)) dRow = Math.max(dRow, -minR);
  const forward = (dc: number) => {
    for (const link of links) {
      const fromMem = group.has(link.from);
      const toMem = group.has(link.to);
      if (!fromMem && !toMem) continue;
      if (fromMem && toMem) continue;
      const fc = (columns.get(link.from) ?? 0) + (fromMem ? dc : 0);
      const tc = (columns.get(link.to) ?? 0) + (toMem ? dc : 0);
      if (fc >= tc) return false;
    }
    return true;
  };
  if (!forward(dCol)) {
    while (dCol !== 0 && !forward(dCol)) dCol += dCol > 0 ? -1 : 1;
    if (!forward(dCol)) dCol = 0;
  }
  return { dCol, dRow };
}

/** Lowest visible row of an expanded parent, counting its shown subtasks. */
function groupBottomLane(
  id: string,
  laneOf: Map<string, number>,
  childrenOf: Map<string, string[]>,
  collapsed: Set<string>,
  hidden: Set<string>,
  skip: Set<string>,
): number {
  let bottom = laneOf.get(id) ?? 0;
  if (collapsed.has(id)) return bottom;
  const stack = [...(childrenOf.get(id) ?? [])];
  const seen = new Set<string>();
  while (stack.length) {
    const childId = stack.pop();
    if (!childId || seen.has(childId) || skip.has(childId)) continue;
    seen.add(childId);
    if (!hidden.has(childId)) bottom = Math.max(bottom, laneOf.get(childId) ?? bottom);
    if (!collapsed.has(childId)) {
      for (const grand of childrenOf.get(childId) ?? []) stack.push(grand);
    }
  }
  return bottom;
}

/**
 * Landing row after the pointer is released.
 * While dragging, the bar follows the pointer even through an overlapping row.
 * An expanded parent occupies every row through its last visible subtask.
 */
function placedLaneDelta(
  items: FlowchartItem[],
  leaderId: string,
  hierarchy: Pick<FlowHierarchy, 'parentOf' | 'childrenOf' | 'collapsed' | 'hidden' | 'spanOf'>,
  laneDelta: number,
  startDelta: number,
  scale: TimeScale,
): number {
  if (laneDelta === 0 && startDelta === 0) return laneDelta;
  const moved = new Set<string>();
  for (const item of items) {
    if (item.id === leaderId || descendantOf(hierarchy.parentOf, leaderId, item.id)) moved.add(item.id);
  }
  const laneOf = new Map(items.map((item) => [item.id, item.lane]));
  const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;
  const layout: PackLayout = { mode: 'schedule', px: scale.px, grain: scale.grain, origin: scale.origin, columns: new Map() };
  const byId = new Map(items.map((item) => [item.id, item]));
  const painted = (id: string, delta: number) => {
    const span = hierarchy.spanOf.get(id) ?? { start: 0, end: 1 };
    return paintSpan(id, { start: span.start + delta, end: span.end + delta }, layout, isDeadlineOnly(byId.get(id)));
  };
  let extra = 0;
  let lowest = 0;
  for (const item of items) lowest = Math.max(lowest, item.lane);
  const guard = items.length + lowest + 2;
  for (let pass = 0; pass < guard; pass++) {
    let bump = 0;
    for (const item of items) {
      if (!moved.has(item.id) || hierarchy.hidden.has(item.id)) continue;
      const lane = item.lane + laneDelta + extra;
      const span = painted(item.id, startDelta);
      for (const other of items) {
        if (moved.has(other.id) || hierarchy.hidden.has(other.id) || other.lane !== lane) continue;
        if (!overlaps(span, painted(other.id, 0))) continue;
        const next = groupBottomLane(other.id, laneOf, hierarchy.childrenOf, hierarchy.collapsed, hierarchy.hidden, moved) + 1;
        bump = Math.max(bump, next - lane);
      }
    }
    if (bump <= 0) break;
    extra += bump;
  }
  return laneDelta + extra;
}

/**
 * Cubic free curve: always leaves to the right and arrives from the left
 * (horizontal tangents), even when the target sits left of the source.
 */
function curve(a: Point, b: Point): string {
  const dx = Math.max(48, Math.abs(b.x - a.x) * 0.65);
  const c1x = a.x + dx;
  const c2x = b.x - dx;
  return `M ${a.x} ${a.y} C ${c1x} ${a.y}, ${c2x} ${b.y}, ${b.x} ${b.y}`;
}

function newId(): string {
  return crypto.randomUUID();
}

function TimeRuler({
  px,
  bounds,
  grain,
  onChange,
}: {
  px: number;
  bounds: { min: number; max: number };
  grain: TimeGrain;
  onChange: (px: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const frac = timePxToFrac(px, bounds);
  // Drop collapsed anchors so Hour and 15 min never share one screen point.
  const ticks: { level: TimeGrain; anchor: number; frac: number }[] = [];
  for (const level of TIME_GRAINS) {
    const anchor = grainAnchorPx(level, bounds);
    const at = timePxToFrac(anchor, bounds);
    const prev = ticks[ticks.length - 1];
    if (prev && Math.abs(at - prev.frac) < 0.03) {
      ticks[ticks.length - 1] = { level, anchor, frac: at };
      continue;
    }
    ticks.push({ level, anchor, frac: at });
  }

  const pick = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onChange(fracToTimePx(ratio, bounds));
  };

  const onTrackMouseDown = (event: React.MouseEvent) => {
    event.preventDefault();
    pick(event.clientX);
    const onMove = (ev: MouseEvent) => pick(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const step = (direction: -1 | 1) => {
    const next =
      direction > 0
        ? ticks.find((row) => row.anchor > px * 1.02)
        : [...ticks].reverse().find((row) => row.anchor < px * 0.98);
    if (next) onChange(next.anchor);
  };

  return (
    <div className="flowchart-zoom" aria-label="Time scale">
      <button type="button" className="flowchart-zoom__btn" title="Zoom out" disabled={frac <= 0.01} onClick={() => step(-1)}>
        －
      </button>
      <div className="flowchart-zoom__track" ref={trackRef} onMouseDown={onTrackMouseDown}>
        <div className="flowchart-zoom__line" />
        {ticks.map((row) => {
          const underHandle = Math.abs(row.frac - frac) < 0.025;
          return (
            <div
              key={row.level}
              className={`flowchart-zoom__tick${row.level === grain && !underHandle ? ' flowchart-zoom__tick--active' : ''}`}
              style={{ left: `${row.frac * 100}%` }}
              onMouseDown={(event) => {
                event.stopPropagation();
                onChange(row.anchor);
              }}
            >
              {!underHandle ? <div className="flowchart-zoom__dot" /> : null}
            </div>
          );
        })}
        <div className="flowchart-zoom__handle" style={{ left: `${frac * 100}%` }} onMouseDown={onTrackMouseDown} />
      </div>
      <button type="button" className="flowchart-zoom__btn" title="Zoom in" disabled={frac >= 0.99} onClick={() => step(1)}>
        ＋
      </button>
      <div className="flowchart-zoom__label" aria-live="polite">{timeGrainLabel(grain)}</div>
    </div>
  );
}

function SequenceZoomRuler({
  zoom,
  onZoom,
}: {
  zoom: number;
  onZoom: (next: number, animate: boolean) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const toFrac = (value: number) => (Math.max(SEQ_ZOOM_MIN, Math.min(SEQ_ZOOM_MAX, value)) - SEQ_ZOOM_MIN) / (SEQ_ZOOM_MAX - SEQ_ZOOM_MIN);
  const toZoom = (frac: number) => SEQ_ZOOM_MIN + Math.max(0, Math.min(1, frac)) * (SEQ_ZOOM_MAX - SEQ_ZOOM_MIN);
  const stepUp = () => {
    const next = [...SEQ_ZOOM_LEVELS].sort((a, b) => a - b).find((level) => level > zoom + 0.01);
    if (next) onZoom(next, true);
  };
  const stepDown = () => {
    const next = [...SEQ_ZOOM_LEVELS].sort((a, b) => b - a).find((level) => level < zoom - 0.01);
    if (next) onZoom(next, true);
  };
  const applyFromEvent = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onZoom(toZoom(frac), false);
  };
  const onTrackMouseDown = (event: React.MouseEvent) => {
    event.preventDefault();
    applyFromEvent(event.clientX);
    const onMove = (ev: MouseEvent) => applyFromEvent(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };
  return (
    <div className="mm-zoom-ruler mm-zoom-ruler--toolbar" aria-label="Canvas zoom">
      <button type="button" className="mm-zoom-btn" onClick={stepDown} disabled={zoom <= SEQ_ZOOM_MIN + 0.01} title="Zoom out">
        －
      </button>
      <div className="mm-zoom-track" ref={trackRef} onMouseDown={onTrackMouseDown}>
        <div className="mm-zoom-track-line" />
        {SEQ_ZOOM_LEVELS.map((level) => {
          const active = Math.abs(zoom - level) < 0.02;
          return (
            <div
              key={level}
              className={`mm-zoom-tick${active ? ' active' : ''}`}
              style={{ left: `${toFrac(level) * 100}%` }}
              onMouseDown={(event) => {
                event.stopPropagation();
                onZoom(level, true);
              }}
            >
              <div className="mm-zoom-tick-dot" />
            </div>
          );
        })}
        <div className="mm-zoom-handle" style={{ left: `${toFrac(zoom) * 100}%` }} onMouseDown={onTrackMouseDown} />
      </div>
      <button type="button" className="mm-zoom-btn" onClick={stepUp} disabled={zoom >= SEQ_ZOOM_MAX - 0.01} title="Zoom in">
        ＋
      </button>
      <div className="mm-zoom-pct" aria-live="polite">
        <span className="mm-zoom-pct__digits">{Math.min(999, Math.max(0, Math.round(zoom * 100)))}</span>
        <span className="mm-zoom-pct__suffix">%</span>
      </div>
    </div>
  );
}

export function FlowchartEditor({ mindMapId, title }: { mindMapId: string; title?: string }) {
  const { workspaceId, workMapAiEnabled, session } = useWorkspace();
  const [doc, setDoc] = useState<FlowchartDocumentV1 | null>(null);
  const [members, setMembers] = useState<WorkspaceMemberMention[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [placeCursor, setPlaceCursor] = useState<{ x: number; y: number; w: number } | null>(null);
  const [panning, setPanning] = useState(false);
  const panRef = useRef<{ pointerId: number; x: number; y: number; left: number; top: number } | null>(null);
  const selectOnly = (id: string | null) => {
    setSelectedIds(id ? [id] : []);
  };
  /** Cmd/Ctrl (and Shift, same as WBS map) toggles membership without clearing the rest. */
  const toggleSelect = (id: string) => {
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((row) => row !== id) : [...ids, id]));
  };
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [linkEditor, setLinkEditor] = useState<{ id: string; x: number; y: number } | null>(null);
  const [sectionMenu, setSectionMenu] = useState<{ taskId: string; x: number; y: number } | null>(null);
  const [sectionDraft, setSectionDraft] = useState('');
  const [drag, setDrag] = useState<DragSession | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [scrollLeft, setScrollLeft] = useState(0);
  const [nowMinuteMark, setNowMinuteMark] = useState(() => Date.now());
  const [orderZoom, setOrderZoom] = useState(1);
  const orderZoomRef = useRef(1);
  const zoomScrollRef = useRef<{ left: number; top: number } | null>(null);
  const zoomAnimRef = useRef(0);
  orderZoomRef.current = orderZoom;
  const [scheduleOriginMinute, setScheduleOriginMinute] = useState(0);
  const [scheduleFuturePx, setScheduleFuturePx] = useState(0);
  const scheduleOriginRef = useRef(0);
  const scheduleFutureRef = useRef(0);
  const scrollLockRef = useRef<number | null>(null);
  const viewPlacedRef = useRef<string | null>(null);
  const centerSaveRef = useRef(0);
  const [labelTip, setLabelTip] = useState<{ left: number; top: number; above: boolean; name: string } | null>(null);
  const [hierarchyVersion, setHierarchyVersion] = useState(0);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiDraft, setAiDraft] = useState('');
  const [aiThread, setAiThread] = useState<MindMapAiThread>({ mindMapId: '', updatedAt: '', turns: [] });
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPanelError, setAiPanelError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const aiSubmitterName = useMemo(() => {
    const meta = (session.user.user_metadata ?? {}) as Record<string, unknown>;
    const candidates = [meta.full_name, meta.name, meta.display_name, session.user.email?.split('@')[0]];
    for (const value of candidates) {
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return 'User';
  }, [session.user.user_metadata, session.user.email]);

  const boardRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<FlowchartDocumentV1 | null>(null);
  const dragLive = useRef<DragSession | null>(null);
  const skipSave = useRef(true);
  const mindRef = useRef<MindMapDocumentV1 | null>(null);
  const titleRef = useRef('Untitled flow map');
  const mapTitle = title?.trim() || 'Untitled flow map';
  const searchRef = useRef<HTMLInputElement>(null);
  const hourBoostRef = useRef<string | null>(null);
  const pendingFocusId = useRef<string | null>(null);
  useEffect(() => {
    if (title?.trim()) titleRef.current = title.trim();
  }, [title]);
  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement === editorRef.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const pairedPersistRef = useRef<{ id: string; mind: MindMapDocumentV1; flow: FlowchartDocumentV1 } | null>(null);
  const zoomAnchor = useRef<{ minute: number; offset: number } | null>(null);
  docRef.current = doc;

  useEffect(() => {
    let cancelled = false;
    skipSave.current = true;
    viewPlacedRef.current = null;
    scheduleOriginRef.current = 0;
    scheduleFutureRef.current = 0;
    setScheduleOriginMinute(0);
    setScheduleFuturePx(0);
    setLoading(true);
    setError(null);
    setDoc(null);
    selectOnly(null);
    setSelectedLinkId(null);
    setEditingId(null);
    setLinkEditor(null);
    void (async () => {
      try {
        const [row, people] = await Promise.all([
          getMindMapById(mindMapId),
          workspaceId ? getWorkspaceMembersForMindMap(workspaceId) : Promise.resolve([]),
        ]);
        if (cancelled) return;
        setMembers(people);
        titleRef.current = row.name?.trim() || 'Untitled flow map';
        const stored = storedWorkMapPair(row, titleRef.current);
        mindRef.current = stored.mind;
        setDoc(stored.flow);
      } catch (e) {
        if (!cancelled) setError(toErrorMessage(e, 'Could not load flow map.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mindMapId, workspaceId]);

  useEffect(() => {
    if (!workMapAiEnabled) setAiPanelOpen(false);
  }, [workMapAiEnabled]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const thread = await fetchMindMapAiThreadFromDb(mindMapId);
        if (!cancelled) setAiThread(thread);
      } catch (e) {
        if (!cancelled && !isWorkmapSchemaError(e)) {
          message.error(toErrorMessage(e, 'Could not load AI history.'));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mindMapId]);

  const applyMindToFlow = (mind: MindMapDocumentV1) => {
    const current = docRef.current;
    if (!current) return null;
    const aligned = alignMapDocuments({
      mind,
      flow: current,
      active: 'mind',
      title: titleRef.current,
    });
    mindRef.current = aligned.mind;
    setDoc(aligned.flow);
    return aligned;
  };

  const submitAiPrompt = async () => {
    const prompt = aiDraft.trim();
    const current = docRef.current;
    if (!prompt || !current || !workspaceId) return;
    if (!workMapAiEnabled) {
      message.warning('Work Map AI is disabled for this workspace.');
      return;
    }
    setAiBusy(true);
    setAiPanelError(null);
    try {
      const created = await insertMindMapAiTurn({
        mindMapId,
        workspaceId,
        userPrompt: prompt,
      });
      setAiPanelOpen(true);
      setAiDraft('');
      let thread = await fetchMindMapAiThreadFromDb(mindMapId);
      setAiThread(thread);
      const mindNow = mindRef.current ?? defaultMindMapDocument(titleRef.current);
      const memberMentionNames = members
        .map((member) => (member.name && member.name.trim() ? member.name.trim() : ''))
        .filter(Boolean);
      const priorCompletedTurns = thread.turns
        .filter((turn) => turn.id !== created.id)
        .map((turn) => ({
          userPrompt: turn.userPrompt,
          modelOutlines: turn.versions.map((version, index) => ({
            label: version.errorMessage ? `Attempt ${index + 1} (error)` : `Version ${index + 1}`,
            body: (version.errorMessage ?? version.outlineText ?? '').trim() || '(empty)',
          })),
        }));
      try {
        const { document, modelUsed } = await refineMindMapOutlineFromGemini(prompt, treeToText(mindNow.tree), {
          memberMentionNames,
          priorCompletedTurns: priorCompletedTurns.length ? priorCompletedTurns : undefined,
          workMapAiEnabled,
          workspaceId,
        });
        const aligned = applyMindToFlow(document);
        await insertMindMapAiVersion({
          mindMapId,
          turnId: created.id,
          modelName: modelUsed,
          outlineText: aligned ? treeToText(aligned.mind.tree) : treeToText(document.tree),
          mindMapDocument: aligned ? packWorkMapFile(aligned.mind, aligned.flow) : document,
        });
        thread = await fetchMindMapAiThreadFromDb(mindMapId);
        setAiThread(thread);
        message.success('Map updated from AI.');
      } catch (gemErr) {
        const msg = gemErr instanceof Error ? gemErr.message : String(gemErr);
        setAiPanelError(msg);
        message.error(msg);
        await insertMindMapAiVersion({
          mindMapId,
          turnId: created.id,
          modelName: '—',
          outlineText: '',
          errorMessage: msg,
        });
        thread = await fetchMindMapAiThreadFromDb(mindMapId);
        setAiThread(thread);
      }
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not save your prompt.'));
      setAiPanelOpen(false);
    } finally {
      setAiBusy(false);
    }
  };

  const openHistoricalAiVersion = (version: MindMapAiVersion) => {
    if (version.storedFile) {
      const pair = unpackWorkMapFile(version.storedFile, titleRef.current);
      if (pair.mind) mindRef.current = pair.mind;
      setDoc(pair.flow);
      return;
    }
    if (version.documentSnapshot) {
      applyMindToFlow(version.documentSnapshot);
      return;
    }
    const outline = version.outlineText?.trim() ?? '';
    if (outline) {
      applyMindToFlow(documentFromOutlinePreservingRoot(outline));
      return;
    }
    message.warning('No stored map data for this version.');
  };

  useEffect(() => {
    return () => {
      const pair = pairedPersistRef.current;
      pairedPersistRef.current = null;
      if (!pair) return;
      void persistMindMapDocument(pair.id, {
        mind: pair.mind,
        flow: pair.flow,
      }).catch((e) => {
        message.error(toErrorMessage(e, 'Could not save flow map.'));
      });
    };
  }, []);

  useEffect(() => {
    const tick = () => setNowMinuteMark(Date.now());
    tick();
    const id = window.setInterval(tick, 30_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    if (!doc || loading) return;
    const scheduled = scheduleWithoutFamily(doc.items, doc.links, mindRef.current?.tree ?? []);
    if (scheduled.links.length !== doc.links.length) {
      skipSave.current = false;
      setDoc({ ...doc, ...scheduled });
      return;
    }
    const aligned = alignMapDocuments({
      mind: mindRef.current,
      flow: doc,
      active: 'flowchart',
      title: titleRef.current,
    });
    mindRef.current = aligned.mind;
    pairedPersistRef.current = { id: mindMapId, mind: aligned.mind, flow: aligned.flow };
    publishMapSnapshot(mindMapId, aligned);
    if (skipSave.current) {
      skipSave.current = false;
      return;
    }
    const handle = window.setTimeout(() => {
      void persistMindMapDocument(mindMapId, {
        mind: aligned.mind,
        flow: aligned.flow,
      }).catch((e) => {
        message.error(toErrorMessage(e, 'Could not save flow map.'));
      });
    }, 500);
    return () => window.clearTimeout(handle);
  }, [doc, loading, mindMapId]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const measure = () => setViewport({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading, doc]);

  useEffect(() => {
    if (!doc || loading || viewport.w <= 0) return;
    const compactKey = `workmap.flowchart.laneCompact.v1:${mindMapId}`;
    try {
      if (localStorage.getItem(compactKey) === '1') return;
      localStorage.setItem(compactKey, '1');
    } catch {
      return;
    }
    const layoutScale = scaleOf(doc, viewport.w);
    const packed = compactLanes(
      doc.items,
      mindRef.current?.tree ?? [],
      {
        mode: doc.viewMode === 'order' ? 'order' : 'schedule',
        px: layoutScale.px,
        grain: layoutScale.grain,
        origin: layoutScale.origin,
        columns: orderColumns(doc.items, doc.links),
      },
      doc.links,
    );
    if (packed.some((item, index) => item.lane !== doc.items[index]?.lane)) {
      skipSave.current = false;
      setDoc({ ...doc, items: packed });
    }
  }, [doc, loading, mindMapId, viewport.w]);

  const scale = doc ? scaleOf(doc, viewport.w) : null;

  useEffect(() => {
    if (!doc || loading || viewport.w <= 0) return;
    if (hourBoostRef.current === mindMapId) return;
    hourBoostRef.current = mindMapId;
    if (doc.timeGrain !== 'hour' || !(doc.timePx && doc.timePx > 0)) return;
    const bounds = timeZoomBounds(Math.max(0, viewport.w - PAD_X));
    const hourAnchor = grainAnchorPx('hour', bounds);
    const previousMax = (viewport.w - PAD_X) / (2 * MINUTES_PER_DAY);
    if (doc.timePx <= previousMax * 1.05 && hourAnchor > doc.timePx * 1.5) {
      setDoc((prev) => (prev && prev.timeGrain === 'hour' ? { ...prev, timePx: hourAnchor } : prev));
    }
  }, [doc, loading, mindMapId, viewport.w]);

  const commitZoom = (nextPx: number, clientX?: number) => {
    const el = scrollerRef.current;
    const current = docRef.current;
    if (!el || !current || current.viewMode !== 'schedule') return;
    const bounds = timeZoomBounds(Math.max(0, el.clientWidth - PAD_X));
    const stored = current.timePx && current.timePx > 0 ? current.timePx : pxPerMinute(current.timeGrain ?? 'day');
    const px = clampTimePx(stored, bounds);
    const next = clampTimePx(nextPx, bounds);
    if (!(next > 0) || Math.abs(next - px) < px * 1e-4) return;
    const rect = el.getBoundingClientRect();
    const offset = clientX == null ? el.clientWidth / 2 : clientX - rect.left;
    const minute = scheduleOriginRef.current + (el.scrollLeft + offset - PAD_X) / px;
    zoomAnchor.current = { minute, offset };
    setDoc((prev) => (prev ? { ...prev, timePx: next, timeGrain: grainForPx(next, bounds) } : prev));
  };

  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    const el = scrollerRef.current;
    if (!anchor || !el || !scale) return;
    zoomAnchor.current = null;
    el.scrollLeft = Math.max(0, PAD_X + (anchor.minute - scheduleOriginRef.current) * scale.px - anchor.offset);
    setScrollLeft(el.scrollLeft);
  }, [doc?.timePx, scale]);

  const applyOrderZoom = (nextZoom: number, anchor: { clientX: number; clientY: number } | 'center', animate: boolean) => {
    const el = scrollerRef.current;
    if (!el) return;
    const target = Math.max(SEQ_ZOOM_MIN, Math.min(SEQ_ZOOM_MAX, nextZoom));
    const place = (zoom: number) => {
      const prev = orderZoomRef.current;
      if (Math.abs(zoom - prev) < 1e-4) return;
      const rect = el.getBoundingClientRect();
      const ox = anchor === 'center' ? el.clientWidth / 2 : anchor.clientX - rect.left;
      const oy = anchor === 'center' ? el.clientHeight / 2 : anchor.clientY - rect.top;
      const contentX = (el.scrollLeft + ox) / Math.max(prev, 0.01);
      const contentY = (el.scrollTop + oy) / Math.max(prev, 0.01);
      orderZoomRef.current = zoom;
      zoomScrollRef.current = {
        left: Math.max(0, contentX * zoom - ox),
        top: Math.max(0, contentY * zoom - oy),
      };
      setOrderZoom(zoom);
    };
    window.cancelAnimationFrame(zoomAnimRef.current);
    if (!animate || Math.abs(target - orderZoomRef.current) < 0.004) {
      place(target);
      return;
    }
    const from = orderZoomRef.current;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 220);
      const eased = 1 - (1 - t) * (1 - t);
      place(from + (target - from) * eased);
      if (t < 1) zoomAnimRef.current = requestAnimationFrame(tick);
    };
    zoomAnimRef.current = requestAnimationFrame(tick);
  };

  useLayoutEffect(() => {
    const pending = zoomScrollRef.current;
    const el = scrollerRef.current;
    if (!pending || !el || doc?.viewMode === 'schedule') return;
    zoomScrollRef.current = null;
    el.scrollLeft = pending.left;
    el.scrollTop = pending.top;
    setScrollLeft(el.scrollLeft);
  }, [doc?.viewMode, orderZoom]);

  useLayoutEffect(() => {
    if (!doc || doc.viewMode !== 'schedule' || !scale || viewport.w <= 0) return;
    if (viewPlacedRef.current === mindMapId) return;
    const el = scrollerRef.current;
    if (!el) return;
    const labels = new Map((mindRef.current?.tree ?? []).map((node) => [node.id, node.label]));
    const hasContent = doc.items.some((item) => labelHasScheduleDate(labels.get(item.id)) || item.start !== 0 || item.end !== MINUTES_PER_DAY);
    let center = nowMinute(scale.origin);
    if (hasContent) {
      if (typeof doc.viewCenterMinute === 'number' && Number.isFinite(doc.viewCenterMinute)) center = doc.viewCenterMinute;
      else if (doc.items.length) {
        const starts = doc.items.map((item) => item.start);
        const ends = doc.items.map((item) => item.end);
        center = (Math.min(...starts) + Math.max(...ends)) / 2;
      }
    }
    const originMinute = center - (viewport.w * 2 - PAD_X) / scale.px;
    scheduleOriginRef.current = originMinute;
    setScheduleOriginMinute(originMinute);
    viewPlacedRef.current = mindMapId;
    scrollLockRef.current = Math.max(0, viewport.w * 2 - el.clientWidth / 2);
  }, [doc, mindMapId, scale, viewport.w]);

  useLayoutEffect(() => {
    const left = scrollLockRef.current;
    const el = scrollerRef.current;
    if (left == null || !el) return;
    scrollLockRef.current = null;
    el.scrollLeft = left;
    setScrollLeft(el.scrollLeft);
  }, [scheduleOriginMinute]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !doc) return;
    const onWheel = (event: WheelEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientHeight : 1;
      if (event.ctrlKey) {
        const current = docRef.current;
        if (!current) return;
        const dy = event.deltaY * unit;
        if (dy === 0) return;
        if (current.viewMode !== 'schedule') {
          applyOrderZoom(orderZoomRef.current * Math.exp(-dy * 0.0012), { clientX: event.clientX, clientY: event.clientY }, false);
          return;
        }
        const bounds = timeZoomBounds(Math.max(0, el.clientWidth - PAD_X));
        const stored = current.timePx && current.timePx > 0 ? current.timePx : pxPerMinute(current.timeGrain ?? 'day');
        const px = clampTimePx(stored, bounds);
        commitZoom(px * Math.exp(-dy * 0.0012), event.clientX);
        return;
      }
      let dx = event.deltaX * unit;
      let dy = event.deltaY * unit;
      if (event.shiftKey && dx === 0) {
        dx = dy;
        dy = 0;
      }
      if (dx) el.scrollLeft += dx;
      if (dy) el.scrollTop += dy;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    const unbindHistorySwipe = bindHistorySwipeBlock(el);
    return () => {
      el.removeEventListener('wheel', onWheel);
      unbindHistorySwipe();
    };
  }, [Boolean(doc), doc?.viewMode, loading]);

  const flowColumns = useMemo(() => {
    if (!doc) return new Map<string, number>();
    const tree = mindRef.current?.tree ?? [];
    const parentOf = flowchartParentOf(doc.items, tree);
    const links = doc.links.filter((link) => !isFamilyLink(parentOf, link.from, link.to));
    const ranked = orderColumns(doc.items, links);
    const collapsed = new Set(tree.filter((node) => node.collapsed).map((node) => node.id));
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
    for (const item of doc.items) {
      if (ancestorCollapsed(item.id)) hidden.add(item.id);
    }
    const visibleRanks = [...new Set(doc.items.filter((item) => !hidden.has(item.id)).map((item) => ranked.get(item.id) ?? 0))].sort((a, b) => a - b);
    const remap = new Map(visibleRanks.map((value, index) => [value, index]));
    const next = new Map<string, number>();
    for (const item of doc.items) {
      if (hidden.has(item.id)) continue;
      next.set(item.id, remap.get(ranked.get(item.id) ?? 0) ?? 0);
    }
    return next;
  }, [doc, hierarchyVersion]);

  const sequence = useMemo(() => {
    if (!doc || doc.viewMode !== 'order') return null;
    const tree = mindRef.current?.tree ?? [];
    const parentOf = flowchartParentOf(doc.items, tree);
    const links = doc.links.filter((link) => !isFamilyLink(parentOf, link.from, link.to));
    return arrangeSequenceLanes(doc.items, tree, flowColumns, links);
  }, [doc, flowColumns, hierarchyVersion]);

  const sequenceManual = doc?.items.some((item) => item.orderCol != null && item.orderRow != null) ?? false;
  const columns = useMemo(() => {
    if (!doc || doc.viewMode !== 'order') return flowColumns;
    const auto = sequence?.columns ?? flowColumns;
    if (!sequenceManual) return auto;
    const parentOf = flowchartParentOf(doc.items, mindRef.current?.tree ?? []);
    const next = new Map(auto);
    for (const item of doc.items) {
      if (item.orderCol != null) {
        next.set(item.id, item.orderCol);
        continue;
      }
      const parent = parentOf.get(item.id);
      const parentCol = parent ? doc.items.find((row) => row.id === parent)?.orderCol : undefined;
      const autoParent = parent != null ? auto.get(parent) : undefined;
      const autoCol = auto.get(item.id);
      if (parentCol != null && autoParent != null && autoCol != null) next.set(item.id, parentCol + (autoCol - autoParent));
    }
    return next;
  }, [doc, flowColumns, sequence, sequenceManual]);
  const sequenceRows = useMemo(() => {
    const auto = sequence?.rows ?? new Map<string, number>();
    if (!doc || doc.viewMode !== 'order' || !sequenceManual) return auto;
    const parentOf = flowchartParentOf(doc.items, mindRef.current?.tree ?? []);
    const next = new Map(auto);
    for (const item of doc.items) {
      if (item.orderRow != null) {
        next.set(item.id, item.orderRow);
        continue;
      }
      const parent = parentOf.get(item.id);
      const parentRow = parent ? doc.items.find((row) => row.id === parent)?.orderRow : undefined;
      const autoParent = parent != null ? auto.get(parent) : undefined;
      const autoRow = auto.get(item.id);
      if (parentRow != null && autoParent != null && autoRow != null) next.set(item.id, parentRow + (autoRow - autoParent));
    }
    return next;
  }, [doc, sequence, sequenceManual]);

  // Sequence has no time axis, but precedence must still read left → right (no backward links).
  useEffect(() => {
    if (!doc || doc.viewMode !== 'order') return;
    const parentOf = flowchartParentOf(doc.items, mindRef.current?.tree ?? []);
    const orderLinks = doc.links.filter((link) => !isFamilyLink(parentOf, link.from, link.to));
    let needsRepair = false;
    for (const link of orderLinks) {
      const fc = columns.get(link.from);
      const tc = columns.get(link.to);
      if (fc == null || tc == null || link.from === link.to) continue;
      if (fc >= tc) {
        needsRepair = true;
        break;
      }
    }
    if (!needsRepair) return;
    const ordered = ensureSequenceLinkOrder(doc.items, mindRef.current?.tree ?? [], orderLinks, columns, sequenceRows);
    const same = ordered.every(
      (item, index) => item.orderCol === doc.items[index]?.orderCol && item.orderRow === doc.items[index]?.orderRow,
    );
    if (!same) setDoc({ ...doc, items: ordered });
  }, [columns, doc, sequenceRows]);

  const hierarchy = useMemo(() => {
    const layoutScale = scale ?? (doc ? scaleOf(doc, viewport.w) : null);
    return buildFlowHierarchy(doc?.items ?? [], mindRef.current?.tree ?? [], {
      mode: doc?.viewMode === 'order' ? 'order' : 'schedule',
      px: layoutScale?.px ?? 1,
      grain: layoutScale?.grain ?? 'day',
      origin: layoutScale?.origin ?? todayYmd(),
      columns,
    });
  }, [columns, doc, hierarchyVersion, scale, viewport.w]);

  const baseBoxes = useMemo(() => {
    if (!doc || !scale) return new Map<string, Box>();
    const boxes = new Map<string, Box>();
    const schedule = doc.viewMode === 'schedule';
    for (const item of doc.items) {
      if (hierarchy.hidden.has(item.id)) continue;
      const row = schedule ? (hierarchy.rowOf.get(item.id) ?? item.lane) : (sequenceRows.get(item.id) ?? 0);
      const col = columns.get(item.id) ?? 0;
      const span = hierarchy.spanOf.get(item.id) ?? { start: item.start, end: item.end };
      const placed = schedule
        ? scheduleBox(span.start, span.end, scale.px, scale.grain, scale.origin, scheduleOriginMinute, isDeadlineOnly(item))
        : null;
      const x = placed ? placed.x : PAD_X + col * ORDER_PITCH;
      const w = placed ? placed.w : ORDER_NODE_W;
      const y = HEADER + PAD_Y + row * LANE + (LANE - ITEM_H) / 2;
      boxes.set(item.id, { id: item.id, x, y, w, h: ITEM_H });
    }
    return boxes;
  }, [columns, doc, hierarchy, scale, scheduleOriginMinute, sequenceRows]);

  useLayoutEffect(() => {
    const id = pendingFocusId.current;
    if (!id) return;
    const box = baseBoxes.get(id);
    const scroller = scrollerRef.current;
    if (!box || !scroller) return;
    pendingFocusId.current = null;
    scroller.scrollTo({
      left: Math.max(0, box.x + box.w / 2 - scroller.clientWidth / 2),
      top: Math.max(0, box.y + box.h / 2 - scroller.clientHeight / 2),
      behavior: 'smooth',
    });
  }, [baseBoxes]);

  const liveSpanOf = useMemo(() => {
    if (!doc || !scale || doc.viewMode !== 'schedule' || !drag) return null;
    if (drag.kind === 'create' || drag.kind === 'link' || drag.kind === 'marquee') return null;
    if (Math.hypot(drag.dx, drag.dy) < CLICK_PX) return null;
    const hasOwnDates = (id: string) => labelHasScheduleDate(mindRef.current?.tree.find((node) => node.id === id)?.label);
    const items = doc.items.map((row) => {
      const span = draggedInterval(row, drag, doc.items, hierarchy.parentOf, scale);
      return span.start === row.start && span.end === row.end ? row : { ...row, start: span.start, end: span.end };
    });
    return scheduleDisplaySpans(items, hierarchy.parentOf, hasOwnDates);
  }, [doc, drag, hierarchy.parentOf, scale]);

  const displayBox = useCallback(
    (id: string): Box | null => {
      const box = baseBoxes.get(id);
      if (!box || !doc || !scale) return null;
      let next = box;
      const span = liveSpanOf?.get(id);
      if (span && doc.viewMode === 'schedule') {
        const item = doc.items.find((row) => row.id === id);
        const deadline = isDeadlineOnly(item) && !(drag?.kind === 'resize-start' || drag?.kind === 'resize-end');
        const placed = scheduleBox(span.start, span.end, scale.px, scale.grain, scale.origin, scheduleOriginMinute, deadline);
        next = { ...next, x: placed.x, w: placed.w };
      }
      if (drag?.kind === 'move' && Math.hypot(drag.dx, drag.dy) >= CLICK_PX && drag.itemId) {
        const leaderId = drag.itemId;
        if (id === leaderId || descendantOf(hierarchy.parentOf, leaderId, id)) {
          if (doc.viewMode !== 'schedule') {
            const shift = sequenceDragShift(
              leaderId,
              hierarchy.parentOf,
              columns,
              sequenceRows,
              drag.dx,
              drag.dy,
              doc.links.filter((link) => !isFamilyLink(hierarchy.parentOf, link.from, link.to)),
            );
            return {
              ...next,
              x: box.x + shift.dCol * ORDER_PITCH,
              y: box.y + shift.dRow * LANE,
            };
          }
          const shift = groupShift(doc.items, leaderId, hierarchy.parentOf, drag.dx, drag.dy, scale, doc.viewMode);
          const minY = HEADER + PAD_Y + (LANE - ITEM_H) / 2;
          const y = Math.max(minY, box.y + shift.laneDelta * LANE);
          return { ...next, y };
        }
      }
      return next;
    },
    [baseBoxes, columns, doc, drag, hierarchy.parentOf, liveSpanOf, scale, scheduleOriginMinute, sequenceRows],
  );

  const boxes = useMemo(() => {
    const map = new Map<string, Box>();
    for (const id of baseBoxes.keys()) {
      const box = displayBox(id);
      if (box) map.set(id, box);
    }
    return map;
  }, [baseBoxes, displayBox]);

  const boardSize = useMemo(() => {
    let maxX = viewport.w;
    let maxY = HEADER + 2 * LANE;
    if (doc?.viewMode === 'order') {
      let maxCol = 0;
      for (const rank of columns.values()) maxCol = Math.max(maxCol, rank);
      maxX = PAD_X + (maxCol + 1) * ORDER_PITCH + ORDER_LINK_W;
    } else if (doc && scale) {
      const contentEnd = doc.items.reduce((max, item) => Math.max(max, hierarchy.spanOf.get(item.id)?.end ?? item.end), 0);
      const rightMinute = Math.max(contentEnd, nowMinute(scale.origin), doc.viewCenterMinute ?? nowMinute(scale.origin));
      maxX = PAD_X + (rightMinute - scheduleOriginMinute) * scale.px + scheduleFuturePx + viewport.w * 2;
    }
    for (const box of boxes.values()) {
      maxX = Math.max(maxX, box.x + box.w + ORDER_LINK_W);
      maxY = Math.max(maxY, box.y + box.h + LANE);
    }
    maxY += 3 * LANE;
    maxY = Math.max(maxY, HEADER + 2 * LANE);
    return {
      width: Math.max(maxX, viewport.w),
      height: Math.max(maxY, viewport.h),
    };
    }, [boxes, columns, doc, scale, scheduleFuturePx, scheduleOriginMinute, viewport.h, viewport.w]);

  const localPoint = (event: PointerEvent | React.PointerEvent): Point => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const zoom = docRef.current?.viewMode === 'order' ? orderZoomRef.current : 1;
    return { x: (event.clientX - rect.left) / zoom, y: (event.clientY - rect.top) / zoom };
  };

  const itemAtPoint = (point: Point, ignoreId?: string): string | null => {
    const entries = [...boxes.values()].reverse();
    for (const box of entries) {
      if (box.id === ignoreId) continue;
      if (point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h) return box.id;
    }
    return null;
  };

  const updateItems = (items: FlowchartItem[], links: FlowchartLink[]) => {
    const next = scheduleWithoutFamily(items, links, mindRef.current?.tree ?? []);
    setDoc((prev) => (prev ? { ...prev, ...next } : prev));
  };

  const commitDrag = (session: DragSession, point: Point) => {
    const current = docRef.current;
    if (!current) return;
    if (session.kind === 'marquee') {
      const rect = {
        x: Math.min(session.x0, point.x),
        y: Math.min(session.y0, point.y),
        w: Math.abs(point.x - session.x0),
        h: Math.abs(point.y - session.y0),
      };
      const hits =
        rect.w < 4 && rect.h < 4
          ? []
          : [...boxes.values()].filter((box) => boxesIntersect(box, rect)).map((box) => box.id);
      setSelectedIds(hits);
      setSelectedLinkId(null);
      setLinkEditor(null);
      return;
    }
    if (session.kind === 'create') {
      const moved = Math.hypot(point.x - session.x0, point.y - session.y0);
      const scaleNow = scaleOf(current, viewport.w);
      let start = 0;
      let end = MINUTES_PER_DAY;
      if (current.viewMode === 'schedule' && moved < 8) {
        const span = grainClickSpan(minuteAt(session.x0, scaleNow.px, scheduleOriginRef.current), scaleNow.grain, scaleNow.origin);
        start = span.start;
        end = span.end;
      } else if (current.viewMode === 'schedule') {
        const span = snappedSpan(minuteAt(session.x0, scaleNow.px, scheduleOriginRef.current), minuteAt(point.x, scaleNow.px, scheduleOriginRef.current), scaleNow);
        start = span.start;
        end = span.end;
      }
      const cursorLane = laneAt(session.y0);
      const lane = current.viewMode === 'schedule'
        ? hierarchy.rowForInterval(start, end, cursorLane)
        : laneAt(point.y);
      const sequenceClick = current.viewMode !== 'schedule' ? sequenceCellAt(point.x, point.y) : null;
      const placedItems = sequenceClick
        ? current.items.map((row) => {
            if (row.orderCol != null && row.orderRow != null) return row;
            const col = columns.get(row.id);
            const rowIndex = sequenceRows.get(row.id);
            if (col == null || rowIndex == null) return row;
            return { ...row, orderCol: col, orderRow: rowIndex };
          })
        : current.items;
      const item: FlowchartItem = {
        id: newId(),
        name: '',
        lane,
        start,
        end,
        ...(sequenceClick ?? {}),
      };
      const depthOf = (id: string) => {
        let depth = 0;
        let cursor = id;
        const seen = new Set<string>();
        while (hierarchy.parentOf.has(cursor) && !seen.has(cursor)) {
          seen.add(cursor);
          cursor = hierarchy.parentOf.get(cursor)!;
          depth += 1;
        }
        return depth;
      };
      const hostParent = groupFrames
        .filter((frame) => session.x0 >= frame.x && session.x0 <= frame.x + frame.w && session.y0 >= frame.y && session.y0 <= frame.y + frame.h)
        .sort((a, b) => depthOf(b.id) - depthOf(a.id))[0]?.id;
      const mind = mindRef.current;
      if (hostParent && mind?.tree.some((node) => node.id === hostParent)) {
        mindRef.current = {
          ...mind,
          tree: insertAfterSubtree(mind.tree, hostParent, { id: item.id, label: item.name, parentId: hostParent, collapsed: false }),
        };
      }
      setDoc((prev) => {
        if (!prev) return prev;
        const originDate = prev.originDate ?? scaleNow.origin;
        return {
          ...prev,
          originDate,
          ...scheduleWithoutFamily([...placedItems, item], prev.links, mindRef.current?.tree ?? []),
        };
      });
      selectOnly(item.id);
      setSelectedLinkId(null);
      setLinkEditor(null);
      setEditingId(item.id);
      return;
    }
    if (session.kind === 'link') {
      const target = itemAtPoint(point, session.fromId);
      if (!target) return;
      if (isFamilyLink(hierarchy.parentOf, session.fromId, target)) {
        message.info('A parent and its subtask can\'t be linked.');
        return;
      }
      if (current.links.some((link) => link.from === session.fromId && link.to === target)) {
        message.info('Those items are already connected.');
        return;
      }
      if (wouldCycle(current.links, session.fromId, target)) {
        message.warning('That connection would create a cycle.');
        return;
      }
      const link: FlowchartLink = { id: newId(), from: session.fromId, to: target, type: 'FS', lag: 0 };
      const nextLinks = [...current.links, link];
      if (current.viewMode === 'order') {
        const parentOf = hierarchy.parentOf;
        const orderLinks = nextLinks.filter((link) => !isFamilyLink(parentOf, link.from, link.to));
        const ordered = ensureSequenceLinkOrder(
          current.items,
          mindRef.current?.tree ?? [],
          orderLinks,
          columns,
          sequenceRows,
        );
        updateItems(ordered, nextLinks);
      } else {
        updateItems(current.items, nextLinks);
      }
      setSelectedLinkId(link.id);
      selectOnly(null);
      return;
    }
    const item = current.items.find((row) => row.id === session.itemId);
    if (!item) return;
    if (Math.hypot(session.dx, session.dy) < CLICK_PX) {
      selectOnly(item.id);
      return;
    }
    if (session.kind === 'move') {
      if (current.viewMode !== 'schedule') {
        const orderLinks = current.links.filter((link) => !isFamilyLink(hierarchy.parentOf, link.from, link.to));
        const shift = sequenceDragShift(item.id, hierarchy.parentOf, columns, sequenceRows, session.dx, session.dy, orderLinks);
        if (shift.dCol === 0 && shift.dRow === 0) {
          selectOnly(item.id);
          return;
        }
        const moved = moveSequenceGroup(current.items, mindRef.current?.tree ?? [], orderLinks, columns, sequenceRows, item.id, shift.dCol, shift.dRow);
        setDoc({ ...current, items: moved });
        selectOnly(item.id);
        return;
      }
      const scaleNow = current.viewMode === 'schedule' ? scaleOf(current, viewport.w) : null;
      const shift = groupShift(current.items, item.id, hierarchy.parentOf, session.dx, session.dy, scaleNow, current.viewMode);
      const laneDelta = current.viewMode === 'schedule' && scaleNow
        ? placedLaneDelta(current.items, item.id, hierarchy, shift.laneDelta, shift.startDelta, scaleNow)
        : shift.laneDelta;
      if (laneDelta === 0 && shift.startDelta === 0) {
        selectOnly(item.id);
        return;
      }
      const shifted = current.items.map((row) => {
        if (row.id !== item.id && !descendantOf(hierarchy.parentOf, item.id, row.id)) return row;
        // Single-time (deadline) bars stay single-time on move; only finish is revised.
        if (isDeadlineOnly(row)) return moveDeadlineOnlyItem(row, shift.startDelta, laneDelta);
        const start = row.start + shift.startDelta;
        return { ...row, lane: row.lane + laneDelta, start, end: start + (row.end - row.start) };
      });
      updateItems(
        current.viewMode === 'schedule'
          ? matchMovedParentSpans(shifted, item.id, hierarchy.parentOf, (id) => labelHasScheduleDate(mindRef.current?.tree.find((node) => node.id === id)?.label))
          : shifted,
        current.links,
      );
      return;
    }
    if (current.viewMode !== 'schedule') return;
    const scaleNow = scaleOf(current, viewport.w);
    // Any start/end drag always stores a start+end range (never collapses to deadline-only).
    if (session.kind === 'resize-end') {
      let end = snapCeil(session.originEnd + session.dx / scaleNow.px, scaleNow.grain, scaleNow.origin);
      if (end <= session.originStart) end = addGrain(session.originStart, scaleNow.grain, scaleNow.origin, 1);
      const hasKids = (hierarchy.childrenOf.get(item.id) ?? []).length > 0;
      const next = current.items.map((row) => {
        if (row.id !== item.id) return row;
        if (hasKids) return asScheduleRange(row, session.originStart, end);
        const ownEnd = session.rollup
          ? Math.max(session.originOwnStart + 1, session.originOwnEnd + (end - session.originEnd))
          : end;
        const ownStart = session.rollup ? session.originOwnStart : session.originStart;
        return asScheduleRange(row, ownStart, ownEnd);
      });
      const dated = (id: string) => labelHasScheduleDate(mindRef.current?.tree.find((node) => node.id === id)?.label);
      updateItems(hasKids ? matchMovedParentSpans(next, item.id, hierarchy.parentOf, dated) : next, current.links);
      return;
    }
    let start = snapFloor(Math.max(0, session.originStart + session.dx / scaleNow.px), scaleNow.grain, scaleNow.origin);
    if (start >= session.originEnd) start = Math.max(0, addGrain(session.originEnd, scaleNow.grain, scaleNow.origin, -1));
    const hasKids = (hierarchy.childrenOf.get(item.id) ?? []).length > 0;
    const next = current.items.map((row) => {
      if (row.id !== item.id) return row;
      if (hasKids) return asScheduleRange(row, start, session.originEnd);
      const ownStart = session.rollup
        ? Math.max(0, Math.min(session.originOwnEnd - 1, session.originOwnStart + (start - session.originStart)))
        : start;
      const ownEnd = session.rollup ? session.originOwnEnd : session.originEnd;
      return asScheduleRange(row, ownStart, ownEnd);
    });
    const dated = (id: string) => labelHasScheduleDate(mindRef.current?.tree.find((node) => node.id === id)?.label);
    updateItems(hasKids ? matchMovedParentSpans(next, item.id, hierarchy.parentOf, dated) : next, current.links);
  };

  const track = (pointerId: number, session: DragSession) => {
    dragLive.current = session;
    setDrag(session);
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      const point = localPoint(event);
      const prev = dragLive.current;
      if (!prev || prev.pointerId !== pointerId) return;
      const next = stepDrag(prev, point);
      dragLive.current = next;
      setDrag(next);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      const point = localPoint(event);
      const prev = dragLive.current;
      dragLive.current = null;
      setDrag(null);
      if (prev && prev.pointerId === pointerId) commitDrag(stepDrag(prev, point), point);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const downloadFlow = () => {
    const current = docRef.current;
    if (!current) return;
    const blob = new Blob([JSON.stringify(current, null, 2)], { type: 'application/json' });
    const name = (titleRef.current || 'flow-map').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'flow-map';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const focusSearchItem = (id: string) => {
    setShowSearch(false);
    setSearchTerm('');
    setSelectedLinkId(null);
    setLinkEditor(null);
    selectOnly(id);
    const mind = mindRef.current;
    const flow = docRef.current;
    const parentOf = mind && flow ? flowchartParentOf(flow.items, mind.tree) : new Map<string, string>();
    const open = new Set<string>();
    let cursor = parentOf.get(id);
    while (cursor) {
      if (mind?.tree.some((node) => node.id === cursor && node.collapsed)) open.add(cursor);
      cursor = parentOf.get(cursor);
    }
    const scroller = scrollerRef.current;
    const box = baseBoxes.get(id);
    if (!open.size || !mind || !flow) {
      if (box && scroller) {
        scroller.scrollTo({
          left: Math.max(0, box.x + box.w / 2 - scroller.clientWidth / 2),
          top: Math.max(0, box.y + box.h / 2 - scroller.clientHeight / 2),
          behavior: 'smooth',
        });
      }
      return;
    }
    pendingFocusId.current = id;
    const tree = mind.tree.map((node) => (open.has(node.id) ? { ...node, collapsed: false } : node));
    const aligned = alignMapDocuments({
      mind: { ...mind, tree },
      flow,
      active: 'flowchart',
      title: titleRef.current,
    });
    setDoc(aligned.flow);
    mindRef.current = aligned.mind;
    pairedPersistRef.current = { id: mindMapId, mind: aligned.mind, flow: aligned.flow };
    publishMapSnapshot(mindMapId, aligned);
    setHierarchyVersion((version) => version + 1);
    void persistMindMapDocument(mindMapId, { mind: aligned.mind, flow: aligned.flow }).catch((e) => {
      message.error(toErrorMessage(e, 'Could not save flow map.'));
    });
  };

  useEffect(() => {
    if (!doc) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
      const mod = event.metaKey || event.ctrlKey;
      if (!typing && mod && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setShowSearch(true);
        window.setTimeout(() => searchRef.current?.focus(), 50);
        return;
      }
      if (!typing && mod && event.shiftKey && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        downloadFlow();
        return;
      }
      if (!typing && mod && event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        if (document.fullscreenElement) void document.exitFullscreen();
        else void editorRef.current?.requestFullscreen();
        return;
      }
      const isEnter = event.key === 'Enter' || event.key === 'NumpadEnter';
      const isTab = event.key === 'Tab';
      if (!typing && !editingId && !mod && !event.altKey && ((isEnter && !event.shiftKey) || isTab) && selectedIds.length === 1) {
        const sourceId = selectedIds[0];
        const current = docRef.current;
        const mind = mindRef.current;
        if (!sourceId || !current || !mind) return;
        event.preventDefault();
        const layoutScale = scale ?? scaleOf(current, viewport.w);
        const related = relateFlowItem(current.items, current.links, mind.tree, sourceId, isTab ? 'child' : 'sibling', {
          mode: current.viewMode === 'order' ? 'order' : 'schedule',
          px: layoutScale.px,
          grain: layoutScale.grain,
          origin: layoutScale.origin,
          columns,
        });
        if (!related) return;
        mindRef.current = { ...mind, tree: related.tree };
        pendingFocusId.current = related.id;
        setDoc({
          ...current,
          ...scheduleWithoutFamily(related.items, related.links, related.tree),
        });
        selectOnly(related.id);
        setSelectedLinkId(null);
        setLinkEditor(null);
        setEditingId(related.id);
        setHierarchyVersion((version) => version + 1);
        return;
      }
      const arrow =
        event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'ArrowUp' || event.key === 'ArrowDown';
      if (arrow && !typing && !editingId && selectedIds.length > 0) {
        event.preventDefault();
        const anchor = selectedIds[selectedIds.length - 1];
        if (!anchor) return;
        const nodes = [...boxes.values()].map((box) => ({
          id: box.id,
          cx: box.x + box.w / 2,
          cy: box.y + box.h / 2,
          parentId: hierarchy.parentOf.get(box.id) ?? null,
        }));
        const nextId = nearestInDirection(anchor, nodes, event.key);
        if (!nextId) return;
        selectOnly(nextId);
        setSelectedLinkId(null);
        setLinkEditor(null);
        const nextBox = boxes.get(nextId);
        const scroller = scrollerRef.current;
        if (nextBox && scroller) revealFlowBox(scroller, nextBox);
        return;
      }
      if (event.key !== 'Backspace' && event.key !== 'Delete') return;
      if (typing) return;
      if (editingId) return;
      if (selectedLinkId) {
        event.preventDefault();
        setDoc((prev) =>
          prev
            ? {
                ...prev,
                ...scheduleWithoutFamily(
                  prev.items,
                  prev.links.filter((link) => link.id !== selectedLinkId),
                  mindRef.current?.tree ?? [],
                ),
              }
            : prev,
        );
        setSelectedLinkId(null);
        setLinkEditor(null);
        return;
      }
      if (selectedIds.length === 0) return;
      event.preventDefault();
      const drop = new Set(selectedIds);
      setDoc((prev) => {
        if (!prev) return prev;
        const items = prev.items.filter((item) => !drop.has(item.id));
        const links = prev.links.filter((link) => !drop.has(link.from) && !drop.has(link.to));
        return { ...prev, ...scheduleWithoutFamily(items, links, mindRef.current?.tree ?? []) };
      });
      selectOnly(null);
      setEditingId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [boxes, columns, doc, editingId, hierarchy, scale, selectedIds, selectedLinkId, viewport.w]);

  const sectionTones = useMemo(
    () => sectionToneById(mindRef.current?.tree ?? []),
    // hierarchyVersion bumps whenever the mind tree is rewritten from this editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hierarchyVersion, doc?.items.length, mindMapId],
  );
  const sections = useMemo(
    () => mindSections(mindRef.current?.tree ?? []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hierarchyVersion, doc?.items.length, mindMapId],
  );

  if (loading) {
    return <div className="flowchart-editor flowchart-editor--status">Loading flow map…</div>;
  }
  if (error || !doc) {
    return <div className="flowchart-editor flowchart-editor--status">{error || 'Flow map unavailable.'}</div>;
  }

  const schedule = doc.viewMode === 'schedule';
  const timeScale = scaleOf(doc, viewport.w);

  const resizeOrigin = (item: FlowchartItem) => {
    const span = hierarchy.spanOf.get(item.id) ?? { start: item.start, end: item.end };
    const rollup = span.start !== item.start || span.end !== item.end;
    if (rollup) {
      return {
        originStart: span.start,
        originEnd: span.end,
        originOwnStart: item.start,
        originOwnEnd: item.end,
        rollup: true,
      };
    }
    return {
      originStart: item.start,
      originEnd: item.end,
      originOwnStart: item.start,
      originOwnEnd: item.end,
      rollup: false,
    };
  };

  const commitMindTree = (tree: MindTreeNode[], nextFlow?: FlowchartDocumentV1) => {
    const mind = mindRef.current;
    const flow = nextFlow ?? docRef.current;
    if (!mind || !flow) return;
    const aligned = alignMapDocuments({
      mind: { ...mind, tree },
      flow,
      active: 'flowchart',
      title: titleRef.current,
    });
    setDoc(aligned.flow);
    mindRef.current = aligned.mind;
    pairedPersistRef.current = { id: mindMapId, mind: aligned.mind, flow: aligned.flow };
    publishMapSnapshot(mindMapId, aligned);
    setHierarchyVersion((version) => version + 1);
    void persistMindMapDocument(mindMapId, { mind: aligned.mind, flow: aligned.flow }).catch((e) => {
      message.error(toErrorMessage(e, 'Could not save flow map.'));
    });
  };

  const toggleCollapsed = (id: string) => {
    const mind = mindRef.current;
    const flow = docRef.current;
    if (!mind || !flow) return;
    const wasCollapsed = Boolean(mind.tree.find((node) => node.id === id)?.collapsed);
    const tree = mind.tree.map((node) => (node.id === id ? { ...node, collapsed: !node.collapsed } : node));
    const layoutScale = scale ?? scaleOf(flow, viewport.w);
    const items = applyGroupToggle(flow.items, id, tree, wasCollapsed, {
      mode: flow.viewMode === 'order' ? 'order' : 'schedule',
      px: layoutScale.px,
      grain: layoutScale.grain,
      origin: layoutScale.origin,
      columns,
    });
    const nextFlow = { ...flow, items };
    commitMindTree(tree, nextFlow);
    setSelectedIds((ids) => ids.filter((itemId) => !buildFlowHierarchy(flow.items, tree, {
      mode: flow.viewMode === 'order' ? 'order' : 'schedule',
      px: scale?.px ?? 1,
      grain: scale?.grain ?? 'day',
      origin: scale?.origin ?? todayYmd(),
      columns,
    }).hidden.has(itemId)));
  };

  const toneOfTask = (taskId: string): SectionTone | null => {
    const sectionId = sectionIdForNode(taskId, mindRef.current?.tree ?? []);
    return sectionId ? sectionTones.get(sectionId) ?? null : null;
  };

  const moveTaskToSection = (taskId: string, sectionId: string) => {
    const mind = mindRef.current;
    if (!mind) return;
    const current = sectionIdForNode(taskId, mind.tree);
    if (current === sectionId) {
      setSectionMenu(null);
      setSectionDraft('');
      return;
    }
    const tree = mind.tree.map((node) => (node.id === taskId ? { ...node, parentId: sectionId } : node));
    commitMindTree(tree);
    setSectionMenu(null);
    setSectionDraft('');
  };

  const createSectionAndMove = (taskId: string, rawLabel: string) => {
    const mind = mindRef.current;
    if (!mind) return;
    const rootId = mindRootId(mind.tree);
    if (!rootId) return;
    const label = rawLabel.trim() || nextSectionLabel(mind.tree);
    const sectionId = `section-${crypto.randomUUID()}`;
    const section: MindTreeNode = { id: sectionId, label, parentId: rootId, collapsed: false };
    const tree = [
      ...mind.tree.map((node) => (node.id === taskId ? { ...node, parentId: sectionId } : node)),
      section,
    ];
    commitMindTree(tree);
    setSectionMenu(null);
    setSectionDraft('');
  };

  /**
   * @param inset Offset from the painted edge. Start-side successors use PRED_ARROW_LEFT so the
   *   line meets the left predecessor-arrow badge (badge itself is not part of the stroke).
   */
  const linkAnchor = (itemId: string, side: 'start' | 'finish', inset = 0): Point | null => {
    const hostId = hierarchy.hostOf(itemId);
    const host = boxes.get(hostId);
    const item = doc.items.find((row) => row.id === itemId);
    if (!host || !item) return null;
    if (hostId === itemId || !schedule) return endpoint(host, side, inset);
    const minute = side === 'start'
      ? (hierarchy.spanOf.get(itemId)?.start ?? item.start)
      : (hierarchy.spanOf.get(itemId)?.end ?? item.end);
    const edgeX = PAD_X + (minute - scheduleOriginMinute) * timeScale.px;
    const x = side === 'start' ? edgeX + inset : edgeX - inset;
    return { x, y: host.y + host.h / 2 };
  };
  const flowLinks = doc.links.filter((link) => !isFamilyLink(hierarchy.parentOf, link.from, link.to));
  const itemsWithPred = new Set(flowLinks.map((link) => link.to));
  const groupFrames = doc.items.flatMap((item) => {
    if (hierarchy.collapsed.has(item.id) || !(hierarchy.childCount.get(item.id) ?? 0)) return [];
    const members = [item.id];
    const stack = [...(hierarchy.childrenOf.get(item.id) ?? [])];
    const seen = new Set<string>();
    while (stack.length) {
      const child = stack.pop();
      if (!child || seen.has(child) || hierarchy.hidden.has(child)) continue;
      seen.add(child);
      members.push(child);
      if (!hierarchy.collapsed.has(child)) {
        for (const grand of hierarchy.childrenOf.get(child) ?? []) stack.push(grand);
      }
    }
    const rects = members
      .map((id) => boxes.get(id))
      .filter((box): box is Box => Boolean(box));
    if (rects.length < 2) return [];
    const top = Math.min(...rects.map((box) => box.y));
    const bottom = Math.max(...rects.map((box) => box.y + box.h));
    let left = Math.min(...rects.map((box) => box.x));
    let right = Math.max(...rects.map((box) => box.x + box.w));
    const span = schedule ? (liveSpanOf?.get(item.id) ?? hierarchy.spanOf.get(item.id)) : undefined;
    if (schedule && span) {
      const painted = scheduleBox(
        span.start,
        span.end,
        timeScale.px,
        timeScale.grain,
        timeScale.origin,
        scheduleOriginMinute,
        isDeadlineOnly(item),
      );
      left = Math.min(left, painted.x);
      right = Math.max(right, painted.x + painted.w);
    }
    // L1 frames get fill + border; nested frames share the section border only (no fill stack).
    const topLevel = isSectionTopTask(item.id, mindRef.current?.tree ?? []);
    const tone = toneOfTask(item.id);
    return [{
      id: item.id,
      x: left,
      y: top,
      w: Math.max(0, right - left),
      h: Math.max(0, bottom - top),
      fill: topLevel ? tone?.fill ?? null : null,
      border: tone?.border ?? null,
      topLevel,
    }];
  });
  const axisFrom = schedule && timeScale.px > 0
    ? scheduleOriginMinute + (scrollLeft - PAD_X) / timeScale.px - Math.max(viewport.w, 1) / timeScale.px
    : 0;
  const axisTo = schedule && timeScale.px > 0
    ? scheduleOriginMinute + (scrollLeft + Math.max(viewport.w, 1) - PAD_X) / timeScale.px + Math.max(viewport.w, 1) / timeScale.px
    : 0;
  const ticks = schedule ? axisTicks(timeScale.origin, axisFrom, axisTo, timeScale.grain) : [];
  const majorBands = schedule ? axisMajorBands(timeScale.origin, axisFrom, axisTo, timeScale.grain) : [];
  const majorGrain = schedule ? parentTimeGrain(timeScale.grain) : null;
  const majorTicks = schedule && majorGrain ? axisTicks(timeScale.origin, axisFrom, axisTo, majorGrain) : [];
  const majorTickSet = new Set(majorTicks.map((tick) => tick.minute));
  const weekends =
    schedule && timeScale.grain !== 'month' && timeScale.grain !== 'quarter'
      ? weekendRanges(timeScale.origin, axisFrom, axisTo)
      : [];
  // nowMinuteMark refreshes every 30s so the now line tracks wall clock.
  const nowAt = schedule ? nowMinute(timeScale.origin) + nowMinuteMark * 0 : 0;
  const nowX = schedule && timeScale.px > 0 ? PAD_X + (nowAt - scheduleOriginMinute) * timeScale.px : 0;
  const nowEdge: 'left' | 'right' | null = (() => {
    if (!schedule || timeScale.px <= 0 || viewport.w <= 0) return null;
    if (nowX < scrollLeft + 8) return 'left';
    if (nowX > scrollLeft + viewport.w - 8) return 'right';
    return null;
  })();
  const jumpToNow = () => {
    const el = scrollerRef.current;
    if (!el || !schedule || timeScale.px <= 0) return;
    const px = timeScale.px;
    const third = viewport.w / 3;
    let origin = scheduleOriginRef.current;
    let x = PAD_X + (nowAt - origin) * px;
    if (x < third) {
      origin -= (third - x + 48) / px;
      scheduleOriginRef.current = origin;
      setScheduleOriginMinute(origin);
      x = PAD_X + (nowAt - origin) * px;
      scrollLockRef.current = Math.max(0, x - third);
      return;
    }
    const target = Math.max(0, x - third);
    if (target + viewport.w > el.scrollWidth - 24) {
      scheduleFutureRef.current += Math.max(viewport.w * 2, target + viewport.w - el.scrollWidth + viewport.w);
      setScheduleFuturePx(scheduleFutureRef.current);
      scrollLockRef.current = target;
      return;
    }
    el.scrollLeft = target;
    setScrollLeft(target);
  };
  const linkHoverId = drag?.kind === 'link' ? itemAtPoint({ x: drag.x, y: drag.y }, drag.fromId) : null;

  const draftRect = (() => {
    if (drag?.kind !== 'create') return null;
    if (schedule) {
      const span = snappedSpan(minuteAt(drag.x0, timeScale.px, scheduleOriginMinute), minuteAt(drag.x, timeScale.px, scheduleOriginMinute), timeScale);
      const row = hierarchy.rowForInterval(span.start, span.end, laneAt(drag.y0));
      return {
        x: PAD_X + (span.start - scheduleOriginMinute) * timeScale.px,
        y: HEADER + PAD_Y + row * LANE + (LANE - ITEM_H) / 2,
        w: (span.end - span.start) * timeScale.px,
        h: ITEM_H,
      };
    }
    const cell = sequenceCellAt(drag.x, drag.y);
    return {
      x: PAD_X + cell.orderCol * ORDER_PITCH,
      y: HEADER + PAD_Y + cell.orderRow * LANE + (LANE - ITEM_H) / 2,
      w: ORDER_NODE_W,
      h: ITEM_H,
    };
  })();

  const setView = (viewMode: FlowchartViewMode) => {
    setLinkEditor(null);
    setDoc((prev) => (prev && prev.viewMode !== viewMode ? { ...prev, viewMode } : prev));
  };

  const tidyCanvas = () => {
    const current = docRef.current;
    const mind = mindRef.current;
    if (!current || !mind) return;
    const scaleNow = scaleOf(current, viewport.w);
    if (current.viewMode === 'order') {
      const parentOf = flowchartParentOf(current.items, mind.tree);
      const orderLinks = current.links.filter((link) => !isFamilyLink(parentOf, link.from, link.to));
      // Fresh sequence pack (clears view-switch frame overlaps), then tighten without re-overlapping.
      const arranged = arrangeSequenceLanes(current.items, mind.tree, orderColumns(current.items, orderLinks), orderLinks);
      const seeded = current.items.map((item) => ({
        ...item,
        orderCol: arranged.columns.get(item.id) ?? item.orderCol ?? 0,
        orderRow: arranged.rows.get(item.id) ?? item.orderRow ?? 0,
      }));
      const packed = packSequenceTight(seeded, mind.tree, orderLinks, arranged.columns, arranged.rows);
      const same = packed.every(
        (item, index) => item.orderCol === current.items[index]?.orderCol && item.orderRow === current.items[index]?.orderRow,
      );
      if (!same) setDoc({ ...current, items: packed });
      return;
    }
    const packed = compactLanes(
      current.items,
      mind.tree,
      {
        mode: 'schedule',
        px: scaleNow.px,
        grain: scaleNow.grain,
        origin: scaleNow.origin,
        columns: orderColumns(current.items, current.links),
      },
      current.links,
    );
    // Deadline-only: rematerialize paint width to the current grain (zoom alone must not).
    const tidied = packed.map((item) => {
      if (!isDeadlineOnly(item)) return item;
      const next = deadlinePaintSpan(item.end, scaleNow.grain, scaleNow.origin);
      if (item.start === next.start && item.end === next.end) return item;
      return { ...item, deadlineOnly: true as const, start: next.start, end: next.end };
    });
    const same = tidied.every(
      (item, index) =>
        item.lane === current.items[index]?.lane &&
        item.start === current.items[index]?.start &&
        item.end === current.items[index]?.end &&
        Boolean(item.deadlineOnly) === Boolean(current.items[index]?.deadlineOnly),
    );
    if (same) return;
    setDoc({ ...current, items: tidied });
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
      return;
    }
    void editorRef.current?.requestFullscreen();
  };

  const patchLink = (id: string, patch: Partial<Pick<FlowchartLink, 'type' | 'lag' | 'lagUnit'>>) => {
    setDoc((prev) => {
      if (!prev) return prev;
      const links = prev.links.map((link) => (link.id === id ? { ...link, ...patch } : link));
      return { ...prev, ...scheduleWithoutFamily(prev.items, links, mindRef.current?.tree ?? []) };
    });
  };

  const removeLink = (id: string) => {
    setDoc((prev) => {
      if (!prev) return prev;
      const links = prev.links.filter((link) => link.id !== id);
      return { ...prev, ...scheduleWithoutFamily(prev.items, links, mindRef.current?.tree ?? []) };
    });
    setSelectedLinkId(null);
    setLinkEditor(null);
  };

  const searchQuery = searchTerm.trim().toLowerCase();
  const searchResults = searchQuery
    ? doc.items.filter((item) => (item.name.trim() || 'Untitled item').toLowerCase().includes(searchQuery))
    : [];

  return (
    <div className="flowchart-editor aimlink-mindmap-port" ref={editorRef}>
      <div className="mindmap-toolbar">
        <div className="mindmap-title">
          <div className="mindmap-title__name" title={mapTitle}>{mapTitle}</div>
        </div>
        {schedule ? (
          <TimeRuler px={timeScale.px} bounds={timeScale.bounds} grain={timeScale.grain} onChange={(nextPx) => commitZoom(nextPx)} />
        ) : (
          <SequenceZoomRuler zoom={orderZoom} onZoom={(next, animate) => applyOrderZoom(next, 'center', animate)} />
        )}
        <button type="button" className="mm-mode-btn" onClick={tidyCanvas} title="Arrange tasks so groups stay together and frames do not overlap">
          <LayoutGrid size={13} /> Tidy canvas
        </button>
        <div className="mm-dir-group" role="group" aria-label="View mode">
          <button type="button" className={`mm-dir-btn${schedule ? ' active' : ''}`} aria-pressed={schedule} onClick={() => setView('schedule')}>
            Schedule
          </button>
          <button type="button" className={`mm-dir-btn${!schedule ? ' active' : ''}`} aria-pressed={!schedule} title="What must come first. Dates stay saved, but hidden." onClick={() => setView('order')}>
            Sequence
          </button>
        </div>
        <div className="mindmap-toolbar-actions">
          <button
            type="button"
            className="btn-tool btn-tool--icon"
            title="Ctrl/Cmd+F"
            onClick={() => {
              setShowSearch(true);
              window.setTimeout(() => searchRef.current?.focus(), 50);
            }}
          >
            <Search size={14} />
          </button>
          <button type="button" className="btn-tool btn-tool--icon" onClick={downloadFlow} title="Shift+Ctrl/Cmd+S">
            <Download size={14} />
          </button>
          <button type="button" className="btn-tool btn-tool--icon" onClick={toggleFullscreen} title="Alt+Ctrl/Cmd+F">
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button type="button" className="btn-tool btn-tool--icon" onClick={() => setShowShortcuts((open) => !open)} title="Shortcuts">
            <Keyboard size={14} />
          </button>
        </div>
      </div>
      <div className="flowchart-editor__stage">
      {schedule && nowEdge ? (
        <button
          type="button"
          className={`flowchart-now-jump flowchart-now-jump--${nowEdge}`}
          onClick={jumpToNow}
          title="Jump to current time"
          aria-label="Jump to current time"
        >
          <span className="flowchart-now-jump__glow" aria-hidden />
          <span className="flowchart-now-jump__chevrons" aria-hidden>
            {nowEdge === 'left' ? (
              <>
                <ChevronLeft size={16} strokeWidth={2.5} className="flowchart-now-jump__chev flowchart-now-jump__chev--a" />
                <ChevronLeft size={16} strokeWidth={2.5} className="flowchart-now-jump__chev flowchart-now-jump__chev--b" />
              </>
            ) : (
              <>
                <ChevronRight size={16} strokeWidth={2.5} className="flowchart-now-jump__chev flowchart-now-jump__chev--a" />
                <ChevronRight size={16} strokeWidth={2.5} className="flowchart-now-jump__chev flowchart-now-jump__chev--b" />
              </>
            )}
          </span>
          <span className="flowchart-now-jump__label">Now</span>
        </button>
      ) : null}
      <div
        className={`flowchart-editor__scroller${panning ? ' flowchart-editor__scroller--pan' : ''}`}
        ref={scrollerRef}
        onScroll={(event) => {
          const el = event.currentTarget;
          if (docRef.current?.viewMode === 'schedule') {
            const edge = Math.max(120, el.clientWidth * 0.75);
            const pxNow = scale?.px ?? 0;
            if (el.scrollLeft < edge && pxNow > 0) {
              const grow = Math.max(edge, el.clientWidth);
              scheduleOriginRef.current -= grow / pxNow;
              scrollLockRef.current = el.scrollLeft + grow;
              setScheduleOriginMinute(scheduleOriginRef.current);
            } else if (el.scrollWidth > el.clientWidth && el.scrollLeft + el.clientWidth > el.scrollWidth - edge) {
              scheduleFutureRef.current += el.clientWidth;
              setScheduleFuturePx(scheduleFutureRef.current);
            }
            const px = scale?.px ?? 0;
            if (px > 0 && docRef.current.items.some((item) => labelHasScheduleDate(mindRef.current?.tree.find((node) => node.id === item.id)?.label) || item.start !== 0 || item.end !== MINUTES_PER_DAY)) {
              const center = scheduleOriginRef.current + (el.scrollLeft + el.clientWidth / 2 - PAD_X) / px;
              window.clearTimeout(centerSaveRef.current);
              centerSaveRef.current = window.setTimeout(() => {
                setDoc((prev) => (prev && prev.viewMode === 'schedule' ? { ...prev, viewCenterMinute: center } : prev));
              }, 400);
            }
          }
          setScrollLeft(el.scrollLeft);
          setLabelTip(null);
        }}
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button !== 2) return;
          event.preventDefault();
          const el = event.currentTarget;
          panRef.current = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            left: el.scrollLeft,
            top: el.scrollTop,
          };
          setPanning(true);
          setPlaceCursor(null);
          el.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const pan = panRef.current;
          if (!pan || event.pointerId !== pan.pointerId) return;
          const el = event.currentTarget;
          el.scrollLeft = pan.left - (event.clientX - pan.x);
          el.scrollTop = pan.top - (event.clientY - pan.y);
        }}
        onPointerUp={(event) => {
          if (panRef.current?.pointerId !== event.pointerId) return;
          panRef.current = null;
          setPanning(false);
        }}
        onPointerCancel={(event) => {
          if (panRef.current?.pointerId !== event.pointerId) return;
          panRef.current = null;
          setPanning(false);
        }}
      >
        <div
          className="flowchart-board-scale"
          style={schedule ? undefined : { width: boardSize.width * orderZoom, height: boardSize.height * orderZoom }}
        >
        <div
          className={`flowchart-board${schedule ? '' : ' flowchart-board--order'}${placeCursor && !drag && !panning ? ' flowchart-board--place' : ''}`}
          ref={boardRef}
          role="application"
          aria-label="Flow map canvas"
          style={{
            width: boardSize.width,
            height: boardSize.height,
            ['--flowchart-lane' as string]: `${LANE}px`,
            ['--flowchart-header' as string]: `${HEADER}px`,
            ...(schedule ? {} : { transform: `scale(${orderZoom})`, transformOrigin: '0 0' }),
          }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            const target = event.target as HTMLElement;
            if (target.closest('.flowchart-item, .flowchart-link-label, .flowchart-board__axis')) return;
            setLinkEditor(null);
            setSelectedLinkId(null);
            setPlaceCursor(null);
            const point = localPoint(event.nativeEvent);
            if (inItemBand(point.y)) {
              track(event.pointerId, { kind: 'create', pointerId: event.pointerId, x0: point.x, y0: point.y, x: point.x, y: point.y });
              return;
            }
            track(event.pointerId, { kind: 'marquee', pointerId: event.pointerId, x0: point.x, y0: point.y, x: point.x, y: point.y });
          }}
          onPointerMove={(event) => {
            if (drag || panning) return;
            const point = localPoint(event.nativeEvent);
            if (itemAtPoint(point) || !inItemBand(point.y)) {
              setPlaceCursor(null);
              return;
            }
            if (!schedule) {
              const cell = sequenceCellAt(point.x, point.y);
              setPlaceCursor({
                x: PAD_X + cell.orderCol * ORDER_PITCH,
                y: HEADER + PAD_Y + cell.orderRow * LANE + (LANE - ITEM_H) / 2,
                w: ORDER_NODE_W,
              });
              return;
            }
            const minute = minuteAt(point.x, timeScale.px, scheduleOriginMinute);
            const span = grainClickSpan(minute, timeScale.grain, timeScale.origin);
            const box = scheduleBox(span.start, span.end, timeScale.px, timeScale.grain, timeScale.origin, scheduleOriginMinute, false);
            const row = hierarchy.rowForInterval(span.start, span.end, laneAt(point.y));
            setPlaceCursor({
              x: box.x,
              y: HEADER + PAD_Y + row * LANE + (LANE - ITEM_H) / 2,
              w: box.w,
            });
          }}
          onPointerLeave={() => setPlaceCursor(null)}
        >
          {schedule
            ? weekends.map((band) => (
                <span
                  key={`weekend-${band.start}`}
                  className="flowchart-board__weekend"
                  style={{ left: PAD_X + (band.start - scheduleOriginMinute) * timeScale.px, width: (band.end - band.start) * timeScale.px }}
                />
              ))
            : null}
          {schedule
            ? ticks
                .filter((tick) => !majorTickSet.has(tick.minute))
                .map((tick) => (
                  <span key={`grid-${tick.minute}`} className="flowchart-board__vline" style={{ left: PAD_X + (tick.minute - scheduleOriginMinute) * timeScale.px }} />
                ))
            : null}
          {schedule
            ? majorTicks.map((tick) => (
                <span
                  key={`grid-major-${tick.minute}`}
                  className="flowchart-board__vline flowchart-board__vline--major"
                  style={{ left: PAD_X + (tick.minute - scheduleOriginMinute) * timeScale.px }}
                />
              ))
            : null}
          {schedule ? (
            <span className="flowchart-board__now" style={{ left: nowX }} title="Current time" aria-hidden>
              <span className="flowchart-board__now-cap" />
            </span>
          ) : null}
          {schedule
            ? Array.from({ length: Math.max(1, Math.round((boardSize.height - HEADER) / LANE)) }, (_, lane) => (
                <span key={`hline-${lane}`} className="flowchart-board__hline" style={{ top: HEADER + (lane + 1) * LANE }} />
              ))
            : null}
          {schedule ? (
            <div className="flowchart-board__axis" style={{ width: boardSize.width }}>
              <div className="flowchart-board__axis-row flowchart-board__axis-row--major">
                {majorBands.map((band) => (
                  <span key={`major-${band.start}`} style={{ left: bandLabelLeft(band.start, band.end, timeScale.px, scrollLeft, viewport.w, scheduleOriginMinute) }}>
                    {band.label}
                  </span>
                ))}
              </div>
              <div className="flowchart-board__axis-row">
                {ticks.map((tick) => {
                  if (!tick.label || !showAxisLabel(tick.minute, timeScale)) return null;
                  const next = addGrain(tick.minute, timeScale.grain, timeScale.origin, 1);
                  const center = (tick.minute + next) / 2;
                  return (
                    <span key={tick.minute} style={{ left: PAD_X + (center - scheduleOriginMinute) * timeScale.px }}>{tick.label}</span>
                  );
                })}
              </div>
            </div>
          ) : null}
          {groupFrames.map((frame) => (
            <div
              key={`group-${frame.id}`}
              className={`flowchart-group${frame.topLevel ? '' : ' flowchart-group--nested'}`}
              style={{
                left: frame.x,
                top: frame.y,
                width: frame.w,
                height: frame.h,
                ...(frame.fill ? { background: frame.fill } : {}),
              }}
            />
          ))}
          <svg className="flowchart-board__links" width={boardSize.width} height={boardSize.height}>
            {flowLinks.map((link) => {
              const predSide = link.type === 'SS' || link.type === 'SF' ? 'start' : 'finish';
              const succSide = link.type === 'FS' || link.type === 'SS' ? 'start' : 'finish';
              // Line meets the left pred-arrow badge (start) or finish edge — arrow is a node mark, not stroke end.
              const a = linkAnchor(link.from, predSide, 0);
              const b = linkAnchor(link.to, succSide, succSide === 'start' ? PRED_ARROW_LEFT : 0);
              if (!a || !b) return null;
              const ends = { a, b };
              const path = curve(ends.a, ends.b);
              const selected = selectedLinkId === link.id;
              const hot = hoveredLinkId === link.id;
              const markHover = () => setHoveredLinkId(link.id);
              const clearHover = () => setHoveredLinkId((current) => (current === link.id ? null : current));
              return (
                <g key={link.id}>
                  <path
                    d={path}
                    className={`flowchart-link${selected ? ' flowchart-link--selected' : ''}${hot ? ' flowchart-link--hot' : ''}`}
                  />
                  <path
                    d={path}
                    className="flowchart-link__hit"
                    onPointerEnter={markHover}
                    onPointerLeave={clearHover}
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      event.stopPropagation();
                      setSelectedLinkId(link.id);
                      selectOnly(null);
                      setLinkEditor({ id: link.id, x: event.clientX, y: event.clientY });
                    }}
                  />
                </g>
              );
            })}
            {drag?.kind === 'link' ? (
              <path
                className="flowchart-link flowchart-link--draft"
                d={curve(
                  endpoint(boxes.get(drag.fromId) ?? { id: '', x: drag.x, y: drag.y, w: 0, h: 0 }, 'finish'),
                  { x: drag.x, y: drag.y },
                )}
              />
            ) : null}
          </svg>
          {flowLinks.map((link) => {
            const predSide = link.type === 'SS' || link.type === 'SF' ? 'start' : 'finish';
            const succSide = link.type === 'FS' || link.type === 'SS' ? 'start' : 'finish';
            const a = linkAnchor(link.from, predSide, 0);
            const b = linkAnchor(link.to, succSide, succSide === 'start' ? PRED_ARROW_LEFT : 0);
            if (!a || !b) return null;
            const ends = { a, b };
            const shown = hoveredLinkId === link.id;
            return (
              <span
                key={`label-${link.id}`}
                className={`flowchart-link-label${shown ? ' flowchart-link-label--shown' : ''}${selectedLinkId === link.id ? ' flowchart-link-label--selected' : ''}`}
                style={{ left: (ends.a.x + ends.b.x) / 2, top: (ends.a.y + ends.b.y) / 2 }}
              >
                {formatLinkLabel(link.type, link.lag, link.lagUnit)}
              </span>
            );
          })}
          {doc.items.map((item) => {
            const box = boxes.get(item.id);
            if (!box) return null;
            const selected = selectedIds.includes(item.id);
            const drop = linkHoverId === item.id;
            const isParent = (hierarchy.childCount.get(item.id) ?? 0) > 0;
            const isL1 = isSectionTopTask(item.id, mindRef.current?.tree ?? []);
            // Section wash only on L1 bars so nested parents do not restack the same tint.
            const sectionWash = isL1;
            const tone = toneOfTask(item.id);
            const deadlineOnly = schedule && isDeadlineOnly(item);
            return (
              <div
                key={item.id}
                className={`flowchart-item${isParent ? ' flowchart-item--parent' : ''}${sectionWash ? ' flowchart-item--section-top' : ''}${selected ? ' flowchart-item--selected' : ''}${drop ? ' flowchart-item--drop' : ''}${deadlineOnly ? ' flowchart-item--deadline' : ''}`}
                style={{
                  left: box.x,
                  top: box.y,
                  width: box.w,
                  height: box.h,
                  ...(sectionWash && tone ? { ['--flow-section-item' as string]: tone.item } : {}),
                }}
                title={deadlineOnly ? 'Deadline only' : undefined}
                onMouseEnter={(event) => {
                  if (editingId === item.id || !item.name.trim()) return;
                  const label = event.currentTarget.querySelector<HTMLElement>('.flowchart-item__label');
                  if (!label || label.scrollWidth <= label.clientWidth + 1) return;
                  const rect = event.currentTarget.getBoundingClientRect();
                  const width = 296;
                  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
                  const above = rect.bottom + 8 + 72 > window.innerHeight && rect.top > 120;
                  setLabelTip({
                    left,
                    top: above ? rect.top - 8 : rect.bottom + 8,
                    above,
                    name: item.name,
                  });
                }}
                onMouseLeave={() => setLabelTip(null)}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.stopPropagation();
                  setLabelTip(null);
                  setSelectedLinkId(null);
                  setLinkEditor(null);
                  setSectionMenu(null);
                  const additive = event.metaKey || event.ctrlKey || event.shiftKey;
                  if (additive) {
                    toggleSelect(item.id);
                    return;
                  }
                  selectOnly(item.id);
                  const point = localPoint(event.nativeEvent);
                  track(event.pointerId, {
                    kind: 'move',
                    pointerId: event.pointerId,
                    itemId: item.id,
                    dx: 0,
                    dy: 0,
                    ox: point.x,
                    oy: point.y,
                  });
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  setEditingId(item.id);
                }}
              >
                {isL1 && tone ? (
                  <button
                    type="button"
                    className="flowchart-item__section-mark"
                    style={{ ['--section-accent' as string]: tone.accent }}
                    title="Change section"
                    aria-label="Change section"
                    onPointerDown={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation();
                      const rect = event.currentTarget.getBoundingClientRect();
                      setLinkEditor(null);
                      setSectionDraft('');
                      setSectionMenu({ taskId: item.id, x: rect.left, y: rect.bottom + 4 });
                    }}
                  />
                ) : null}
                {deadlineOnly ? <span className="flowchart-item__deadline-break" aria-hidden /> : null}
                {schedule ? (
                  <>
                    <span
                      className="flowchart-item__resize flowchart-item__resize--start"
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.stopPropagation();
                        const point = localPoint(event.nativeEvent);
                        const origin = resizeOrigin(item);
                        track(event.pointerId, {
                          kind: 'resize-start',
                          pointerId: event.pointerId,
                          itemId: item.id,
                          dx: 0,
                          dy: 0,
                          ox: point.x,
                          oy: point.y,
                          ...origin,
                        });
                      }}
                    />
                    <span
                      className="flowchart-item__resize flowchart-item__resize--end"
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.stopPropagation();
                        const point = localPoint(event.nativeEvent);
                        const origin = resizeOrigin(item);
                        track(event.pointerId, {
                          kind: 'resize-end',
                          pointerId: event.pointerId,
                          itemId: item.id,
                          dx: 0,
                          dy: 0,
                          ox: point.x,
                          oy: point.y,
                          ...origin,
                        });
                      }}
                    />
                  </>
                ) : null}
                {editingId === item.id ? (
                  <FlowchartNameField
                    value={item.name}
                    members={members}
                    onCommit={(name) => {
                      setDoc((prev) =>
                        prev
                          ? {
                              ...prev,
                              items: prev.items.map((row) =>
                                row.id === item.id ? { ...row, name: name || 'Untitled item' } : row,
                              ),
                            }
                          : prev,
                      );
                      setEditingId(null);
                    }}
                    onCancel={() => {
                      setDoc((prev) =>
                        prev
                          ? {
                              ...prev,
                              items: prev.items.map((row) =>
                                row.id === item.id && !row.name.trim() ? { ...row, name: 'Untitled item' } : row,
                              ),
                            }
                          : prev,
                      );
                      setEditingId(null);
                    }}
                  />
                ) : (
                  <div className="flowchart-item__label">
                    {item.name
                      ? highlightMentions(item.name, members).map((part, index) =>
                          part.type === 'mention' ? (
                            <span key={index} className="flowchart-mention">{part.text}</span>
                          ) : (
                            <span key={index}>{part.text}</span>
                          ),
                        )
                      : <span className="flowchart-item__placeholder">Untitled item</span>}
                  </div>
                )}
              </div>
            );
          })}
          {groupFrames.map((frame) => (
            <div
              key={`group-edge-${frame.id}`}
              className={`flowchart-group-edge${frame.topLevel ? '' : ' flowchart-group-edge--nested'}`}
              style={{
                left: frame.x,
                top: frame.y,
                width: frame.w,
                height: frame.h,
                ...(frame.border ? { borderColor: frame.border } : {}),
              }}
            />
          ))}
          {doc.items.map((item) => {
            const box = boxes.get(item.id);
            const childCount = hierarchy.childCount.get(item.id) ?? 0;
            if (!box || childCount === 0) return null;
            const collapsed = hierarchy.collapsed.has(item.id);
            return (
              <button
                key={`kids-${item.id}`}
                type="button"
                className={`flowchart-item__kids${collapsed ? ' flowchart-item__kids--collapsed' : ''}`}
                style={{ left: box.x - 9, top: box.y + box.h - 9 }}
                title={collapsed ? 'Expand' : 'Collapse'}
                aria-label={collapsed ? 'Expand subtasks' : 'Collapse subtasks'}
                onPointerDown={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  toggleCollapsed(item.id);
                }}
              >
                {childCount}
              </button>
            );
          })}
          {doc.items.map((item) => {
            const box = boxes.get(item.id);
            if (!box || !itemsWithPred.has(item.id)) return null;
            return (
              <span
                key={`pred-arrow-${item.id}`}
                className="flowchart-item__pred-arrow"
                style={{ left: box.x + PRED_ARROW_LEFT, top: box.y + box.h / 2 - PRED_ARROW_H / 2 }}
                aria-hidden
              >
                <svg viewBox="0 0 10 10" width={PRED_ARROW_W} height={PRED_ARROW_H}>
                  <path d="M 0 1.2 L 9 5 L 0 8.8 Z" />
                </svg>
              </span>
            );
          })}
          {doc.items.map((item) => {
            const box = boxes.get(item.id);
            if (!box) return null;
            return (
              <button
                key={`handle-${item.id}`}
                type="button"
                className="flowchart-item__handle"
                style={{ left: box.x + box.w - 5, top: box.y + box.h / 2 - 6 }}
                title="Drag to another item to connect"
                aria-label="Connect item"
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.stopPropagation();
                  const point = localPoint(event.nativeEvent);
                  selectOnly(item.id);
                  track(event.pointerId, { kind: 'link', pointerId: event.pointerId, fromId: item.id, x: point.x, y: point.y });
                }}
              />
            );
          })}
          {placeCursor && !drag ? (
            <div className="flowchart-item flowchart-item--pending" style={{ left: placeCursor.x, top: placeCursor.y, width: placeCursor.w, height: ITEM_H }}>
              <span className="flowchart-item__placeholder">Add new</span>
            </div>
          ) : null}
          {drag?.kind === 'marquee' ? (
            <div
              className="flowchart-marquee"
              style={{
                left: Math.min(drag.x0, drag.x),
                top: Math.min(drag.y0, drag.y),
                width: Math.abs(drag.x - drag.x0),
                height: Math.abs(drag.y - drag.y0),
              }}
            />
          ) : null}
          {draftRect && Math.hypot((drag && drag.kind === 'create' ? drag.x - drag.x0 : 0), (drag && drag.kind === 'create' ? drag.y - drag.y0 : 0)) >= 8 ? (
            <div className="flowchart-item flowchart-item--pending" style={{ left: draftRect.x, top: draftRect.y, width: draftRect.w, height: draftRect.h }}>
              <span className="flowchart-item__placeholder">Add new</span>
            </div>
          ) : null}
          {doc.items.length === 0 && drag?.kind !== 'create' ? (
            <div className="flowchart-board__empty">Drag on the canvas to create an item</div>
          ) : null}
        </div>
        </div>
      </div>
      {workMapAiEnabled && doc ? (
        <div className="aimlink-mindmap-port flowchart-ai-host">
          <div className={`mindmap-main${aiPanelOpen ? ' mindmap-main--split' : ''}`}>
            <div className="mindmap-main__editor">
              {aiPanelOpen ? null : (
                <MindMapAiFloatingComposer
                  draft={aiDraft}
                  onDraftChange={setAiDraft}
                  onOpenHistoryPanel={() => setAiPanelOpen(true)}
                  onSubmit={() => {
                    void submitAiPrompt();
                  }}
                  disabled={!doc}
                  busy={aiBusy}
                />
              )}
            </div>
            <MindMapAiAssistantPanel
              open={aiPanelOpen}
              onClose={() => setAiPanelOpen(false)}
              turns={aiThread.turns}
              busy={aiBusy}
              errorBanner={aiPanelError}
              draft={aiDraft}
              onDraftChange={setAiDraft}
              onSubmit={() => {
                void submitAiPrompt();
              }}
              onOpenVersionOnCanvas={(_turnId, versionId) => {
                for (const turn of aiThread.turns) {
                  const version = turn.versions.find((item) => item.id === versionId);
                  if (version) {
                    openHistoricalAiVersion(version);
                    return;
                  }
                }
              }}
              submitterName={aiSubmitterName}
            />
          </div>
        </div>
      ) : null}
      </div>
      <div className="mindmap-hint">
        <div className="mindmap-hint__body">
          Double-click: edit · Enter: sibling · Tab: child · Delete · Arrows · Ctrl/Cmd+click: multi-select
          <span className="mm-hint-sep">·</span>
          <kbd>@</kbd> person
        </div>
        <a
          className="mindmap-hint__rf-attribution"
          href="https://reactflow.dev"
          target="_blank"
          rel="noopener noreferrer"
        >
          React Flow
        </a>
      </div>
      {showSearch ? (
        <div className="mm-overlay" onClick={() => { setShowSearch(false); setSearchTerm(''); }}>
          <div className="mm-modal" onClick={(event) => event.stopPropagation()}>
            <div className="mm-modal-header">
              <Search size={14} />
              <input
                ref={searchRef}
                className="mm-search-input"
                placeholder="Search items…"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setShowSearch(false);
                    setSearchTerm('');
                  }
                  if (event.key === 'Enter' && !isKeyboardEventFromImeComposition(event) && searchResults.length) {
                    focusSearchItem(searchResults[0].id);
                  }
                }}
              />
              <button type="button" className="mm-modal-close" onClick={() => { setShowSearch(false); setSearchTerm(''); }}>
                <X size={13} />
              </button>
            </div>
            <div className="mm-modal-body">
              {searchResults.length === 0 && searchTerm ? <div className="mm-empty">No items found</div> : null}
              {searchResults.map((item) => (
                <button key={item.id} type="button" className="mm-list-item" onClick={() => focusSearchItem(item.id)}>
                  {item.name.trim() || 'Untitled item'}
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
      {showShortcuts ? (
        <div className="mm-overlay" onClick={() => setShowShortcuts(false)}>
          <div className="mm-modal mm-shortcuts" onClick={(event) => event.stopPropagation()}>
            <div className="mm-modal-header">
              <Keyboard size={14} /> Shortcuts
              <button type="button" className="mm-modal-close" onClick={() => setShowShortcuts(false)}><X size={13} /></button>
            </div>
            <table className="mm-sc-table"><tbody>
              {([
                ['Item', 'Double-click', 'Edit name'],
                ['Item', 'Enter', 'Insert sibling'],
                ['Item', 'Tab', 'Insert child'],
                ['Item', 'Ctrl/Cmd+click', 'Add or remove from the selection'],
                ['Item', 'Shift+click', 'Add or remove from the selection'],
                ['Item', 'Delete', 'Delete the selection'],
                ['Item', '↑↓←→', 'Move the selection'],
                ['Item', '@', 'Assign a person'],
                ['Schedule', 'Click a row', 'Add a deadline'],
                ['Schedule', 'Drag across a row', 'Add an item'],
                ['Schedule', 'Drag a bar', 'Move its time'],
                ['Schedule', 'Drag either end', 'Change the length'],
                ['Schedule', 'Ctrl or pinch', 'Zoom the time scale'],
                ['Sequence', 'Click or drag', 'Place an item'],
                ['Sequence', 'Drag a task', 'Move it; a parent moves its frame'],
                ['Sequence', 'Ctrl or pinch', 'Zoom the canvas'],
                ['Canvas', 'Right-drag', 'Pan'],
                ['Canvas', 'Scroll', 'Pan'],
                ['Canvas', 'Shift + scroll', 'Pan sideways'],
                ['Actions', 'Ctrl/Cmd+F', 'Search'],
                ['Actions', 'Alt+Ctrl/Cmd+F', 'Fullscreen'],
                ['Actions', 'Shift+Ctrl/Cmd+S', 'Download'],
              ] as const).map(([cat, key, desc]) => (
                <tr key={`${cat}-${key}`}><td className="mm-sc-cat">{cat}</td><td className="mm-sc-key"><kbd>{key}</kbd></td><td className="mm-sc-desc">{desc}</td></tr>
              ))}
            </tbody></table>
          </div>
        </div>
      ) : null}
      {linkEditor ? (
        <LinkEditor
          link={doc.links.find((link) => link.id === linkEditor.id) ?? null}
          x={linkEditor.x}
          y={linkEditor.y}
          onChange={(patch) => patchLink(linkEditor.id, patch)}
          onRemove={() => removeLink(linkEditor.id)}
          onClose={() => setLinkEditor(null)}
        />
      ) : null}
      {sectionMenu
        ? createPortal(
            <SectionPicker
              x={sectionMenu.x}
              y={sectionMenu.y}
              sections={sections}
              tones={sectionTones}
              currentId={sectionIdForNode(sectionMenu.taskId, mindRef.current?.tree ?? [])}
              draft={sectionDraft}
              onDraftChange={setSectionDraft}
              onPick={(sectionId) => moveTaskToSection(sectionMenu.taskId, sectionId)}
              onCreate={() => createSectionAndMove(sectionMenu.taskId, sectionDraft)}
              onClose={() => {
                setSectionMenu(null);
                setSectionDraft('');
              }}
            />,
            fullscreenSafePortalRoot(editorRef.current),
          )
        : null}
      {labelTip
        ? createPortal(
            <div
              className={`flowchart-tip-anchor${labelTip.above ? ' flowchart-tip-anchor--above' : ''}`}
              style={{ left: labelTip.left, top: labelTip.top }}
            >
              <FlowchartLabelTip name={labelTip.name} members={members} />
            </div>,
            fullscreenSafePortalRoot(editorRef.current),
          )
        : null}
    </div>
  );
}

function SectionPicker({
  x,
  y,
  sections,
  tones,
  currentId,
  draft,
  onDraftChange,
  onPick,
  onCreate,
  onClose,
}: {
  x: number;
  y: number;
  sections: MindTreeNode[];
  tones: Map<string, SectionTone>;
  currentId: string | null;
  draft: string;
  onDraftChange: (value: string) => void;
  onPick: (sectionId: string) => void;
  onCreate: () => void;
  onClose: () => void;
}) {
  const left = Math.max(8, Math.min(x, window.innerWidth - 220));
  const top = Math.max(8, Math.min(y, window.innerHeight - 220));
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.flowchart-section-picker')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, [onClose]);
  return (
    <div className="flowchart-section-picker" style={{ left, top }} role="dialog" aria-label="Change section">
      <div className="flowchart-section-picker__list" role="listbox" aria-label="Sections">
        {sections.map((section) => {
          const tone = tones.get(section.id);
          const selected = section.id === currentId;
          return (
            <button
              key={section.id}
              type="button"
              role="option"
              aria-selected={selected}
              className={`flowchart-section-picker__row${selected ? ' flowchart-section-picker__row--current' : ''}`}
              onClick={() => onPick(section.id)}
            >
              <span
                className="flowchart-section-picker__swatch"
                style={{ background: tone?.accent ?? '#94a3b8' }}
                aria-hidden
              />
              <span className="flowchart-section-picker__name">{section.label.trim() || 'Untitled section'}</span>
            </button>
          );
        })}
      </div>
      <form
        className="flowchart-section-picker__new"
        onSubmit={(event) => {
          event.preventDefault();
          onCreate();
        }}
      >
        <input
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          placeholder="New section"
          aria-label="New section name"
          autoFocus
        />
        <button type="submit" title="Add section" aria-label="Add section">
          +
        </button>
      </form>
    </div>
  );
}

function LinkEditor({
  link,
  x,
  y,
  onChange,
  onRemove,
  onClose,
}: {
  link: FlowchartLink | null;
  x: number;
  y: number;
  onChange: (patch: Partial<Pick<FlowchartLink, 'type' | 'lag' | 'lagUnit'>>) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [lagText, setLagText] = useState(link ? String(link.lag) : '0');
  useEffect(() => {
    if (link) setLagText(String(link.lag));
  }, [link]);

  if (!link) return null;
  const left = Math.min(x, window.innerWidth - 292);
  const top = Math.min(y + 8, window.innerHeight - 96);
  return (
    <div className="flowchart-link-editor" style={{ left, top }} role="dialog" aria-label="Dependency">
      <div className="flowchart-link-editor__types" role="group" aria-label="Dependency type">
        {LINK_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            aria-pressed={link.type === type}
            title={linkTypeTitle(type)}
            onClick={() => onChange({ type })}
          >
            {type}
          </button>
        ))}
        <button type="button" className="flowchart-link-editor__remove" title="Remove link" aria-label="Remove link" onClick={onRemove}>
          <Trash2 size={14} strokeWidth={2} />
        </button>
      </div>
      <label className="flowchart-link-editor__lag">
        Lag
        <input
          type="number"
          step={1}
          value={lagText}
          aria-label="Lag"
          onChange={(event) => {
            const raw = event.target.value;
            setLagText(raw);
            if (raw === '' || raw === '-' || raw === '+') return;
            const next = Number.parseInt(raw, 10);
            if (Number.isFinite(next)) onChange({ lag: next });
          }}
        />
        <select
          aria-label="Lag unit"
          value={link.lagUnit ?? 'day'}
          onChange={(event) => onChange({ lagUnit: event.target.value as LagUnit })}
        >
          {LAG_UNITS.map((unit) => (
            <option key={unit.id} value={unit.id}>{unit.label}</option>
          ))}
        </select>
      </label>
    </div>
  );
}

function linkTypeTitle(type: FlowchartLinkType): string {
  switch (type) {
    case 'FS':
      return 'Finish to start';
    case 'FF':
      return 'Finish to finish';
    case 'SS':
      return 'Start to start';
    case 'SF':
      return 'Start to finish';
    default:
      return type;
  }
}
