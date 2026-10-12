import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { message } from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  formatLinkLabel,
  orderColumns,
  propagateSchedule,
  wouldCycle,
  type FlowchartDocumentV1,
  type FlowchartItem,
  type FlowchartLink,
  type FlowchartLinkType,
  type FlowchartViewMode,
} from '@/lib/flowchart-document';
import { highlightMentions } from '@/lib/label-mentions';
import { alignMapDocuments, publishMapSnapshot, storedWorkMapPair } from '@/lib/map-view-align';
import type { MindMapDocumentV1 } from '@/lib/mind-map-document';
import {
  TIME_GRAINS,
  MINUTES_PER_DAY,
  MINUTES_PER_HOUR,
  addGrain,
  axisMajorBands,
  axisTicks,
  clampTimePx,
  fracToTimePx,
  grainAnchorPx,
  grainForPx,
  pxPerMinute,
  splitMinutes,
  timePxToFrac,
  timeZoomBounds,
  weekendRanges,
  snapCeil,
  snapFloor,
  timeGrainLabel,
  type TimeGrain,
} from '@/lib/schedule-time';
import { toErrorMessage } from '@/lib/supabase-error';
import { getMindMapById, getWorkspaceMembersForMindMap, persistMindMapDocument, type WorkspaceMemberMention } from '@/lib/workmap';
import { FlowchartNameField } from '@/components/flowchart/FlowchartNameField';
import '@/styles/flowchart-editor.scss';

/** Mind-map task nodes at 100% zoom are 36px tall with a 14px vertical gap. */
const ITEM_H = 36;
const PLACE_W = 80;
/** Short bars stay wide enough to hover and click when the time grain is coarse. */
const MIN_BAR_W = 36;
const CLICK_PX = 4;
const ITEM_GAP = 14;
const LANE = ITEM_H + ITEM_GAP;
const HEADER = 44;
const PAD_X = 24;
const PAD_Y = 0;
const ORDER_COL = 200;
const ORDER_CARD_W = 168;
const LINK_TYPES: FlowchartLinkType[] = ['FS', 'FF', 'SS', 'SF'];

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

function minuteAt(localX: number, px: number): number {
  if (px <= 0) return 0;
  return Math.max(0, (localX - PAD_X) / px);
}

/** A one-hour bar is a finish instant: only a deadline, no dragged span. */
function isDeadlineOnly(start: number, end: number): boolean {
  return end - start === MINUTES_PER_HOUR;
}

/** Painted length of a deadline-only bar: one grain, or two hours at hour grain. */
function deadlineDisplayMinutes(end: number, grain: TimeGrain, origin: string): number {
  if (grain === 'hour') return 2 * MINUTES_PER_HOUR;
  const probe = Math.max(0, end - 1);
  const floor = snapFloor(probe, grain, origin);
  return Math.max(1, addGrain(floor, grain, origin, 1) - floor);
}

function scheduleBox(start: number, end: number, px: number, grain: TimeGrain, origin: string): { x: number; w: number } {
  if (isDeadlineOnly(start, end)) {
    const w = deadlineDisplayMinutes(end, grain, origin) * px;
    return { x: PAD_X + end * px - w, w: Math.max(w, 4) };
  }
  const durationPx = Math.max(1, end - start) * px;
  return { x: PAD_X + start * px, w: Math.max(durationPx, MIN_BAR_W) };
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

function bandLabelLeft(start: number, end: number, px: number, scroll: number, viewW: number): number {
  const left = PAD_X + start * px;
  const right = PAD_X + Math.max(end, start) * px;
  const visLeft = Math.max(left, scroll);
  const visRight = Math.min(right, scroll + Math.max(viewW, 0));
  if (visRight - visLeft < 24) return (left + right) / 2;
  return (visLeft + visRight) / 2;
}

function showAxisLabel(minute: number, scale: TimeScale): boolean {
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

function endpoint(box: Box, side: 'start' | 'finish'): Point {
  const y = box.y + box.h / 2;
  return side === 'start' ? { x: box.x, y } : { x: box.x + box.w, y };
}

function linkEnds(from: Box, to: Box, type: FlowchartLinkType): { a: Point; b: Point } {
  const predSide = type === 'SS' || type === 'SF' ? 'start' : 'finish';
  const succSide = type === 'FS' || type === 'SS' ? 'start' : 'finish';
  return { a: endpoint(from, predSide), b: endpoint(to, succSide) };
}

function curve(a: Point, b: Point): string {
  const dx = Math.max(28, Math.abs(b.x - a.x) / 2);
  const c1x = a.x + (b.x >= a.x ? dx : -dx);
  const c2x = b.x + (b.x >= a.x ? -dx : dx);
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
  const anchors = TIME_GRAINS.map((level) => grainAnchorPx(level, bounds));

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
    const ordered = anchors.map((anchor, index) => ({ anchor, level: TIME_GRAINS[index] }));
    const next =
      direction > 0
        ? ordered.find((row) => row.anchor > px * 1.02)
        : [...ordered].reverse().find((row) => row.anchor < px * 0.98);
    if (next) onChange(next.anchor);
  };

  return (
    <div className="flowchart-zoom" aria-label="Time scale">
      <button type="button" className="flowchart-zoom__btn" title="Zoom out" disabled={frac <= 0.01} onClick={() => step(-1)}>
        －
      </button>
      <div className="flowchart-zoom__track" ref={trackRef} onMouseDown={onTrackMouseDown}>
        <div className="flowchart-zoom__line" />
        {TIME_GRAINS.map((level) => (
          <div
            key={level}
            className={`flowchart-zoom__tick${level === grain ? ' flowchart-zoom__tick--active' : ''}`}
            style={{ left: `${timePxToFrac(grainAnchorPx(level, bounds), bounds) * 100}%` }}
            onMouseDown={(event) => {
              event.stopPropagation();
              onChange(grainAnchorPx(level, bounds));
            }}
          >
            <div className="flowchart-zoom__dot" />
          </div>
        ))}
        <div className="flowchart-zoom__handle" style={{ left: `${frac * 100}%` }} onMouseDown={onTrackMouseDown} />
      </div>
      <button type="button" className="flowchart-zoom__btn" title="Zoom in" disabled={frac >= 0.99} onClick={() => step(1)}>
        ＋
      </button>
      <div className="flowchart-zoom__label" aria-live="polite">{timeGrainLabel(grain)}</div>
    </div>
  );
}

export function FlowchartEditor({ mindMapId }: { mindMapId: string }) {
  const { workspaceId } = useWorkspace();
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
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [linkEditor, setLinkEditor] = useState<{ id: string; x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<DragSession | null>(null);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const [scrollLeft, setScrollLeft] = useState(0);
  const [labelTip, setLabelTip] = useState<{ left: number; top: number; above: boolean; name: string } | null>(null);

  const boardRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<FlowchartDocumentV1 | null>(null);
  const dragLive = useRef<DragSession | null>(null);
  const skipSave = useRef(true);
  const mindRef = useRef<MindMapDocumentV1 | null>(null);
  const titleRef = useRef('Untitled flowchart');
  const pairedPersistRef = useRef<{ id: string; mind: MindMapDocumentV1; flow: FlowchartDocumentV1 } | null>(null);
  const zoomAnchor = useRef<{ minute: number; offset: number } | null>(null);
  docRef.current = doc;

  useEffect(() => {
    let cancelled = false;
    skipSave.current = true;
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
        titleRef.current = row.name?.trim() || 'Untitled flowchart';
        const stored = storedWorkMapPair(row, titleRef.current);
        mindRef.current = stored.mind;
        setDoc(stored.flow);
      } catch (e) {
        if (!cancelled) setError(toErrorMessage(e, 'Could not load flowchart.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mindMapId, workspaceId]);

  useEffect(() => {
    return () => {
      const pair = pairedPersistRef.current;
      pairedPersistRef.current = null;
      if (!pair) return;
      void persistMindMapDocument(pair.id, {
        mind: pair.mind,
        flow: pair.flow,
      }).catch((e) => {
        message.error(toErrorMessage(e, 'Could not save flowchart.'));
      });
    };
  }, []);

  useEffect(() => {
    if (!doc || loading) return;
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
        message.error(toErrorMessage(e, 'Could not save flowchart.'));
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

  const scale = doc ? scaleOf(doc, viewport.w) : null;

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
    const minute = Math.max(0, (el.scrollLeft + offset - PAD_X) / px);
    zoomAnchor.current = { minute, offset };
    setDoc((prev) => (prev ? { ...prev, timePx: next, timeGrain: grainForPx(next, bounds) } : prev));
  };

  useLayoutEffect(() => {
    const anchor = zoomAnchor.current;
    const el = scrollerRef.current;
    if (!anchor || !el || !scale) return;
    zoomAnchor.current = null;
    el.scrollLeft = Math.max(0, PAD_X + anchor.minute * scale.px - anchor.offset);
    setScrollLeft(el.scrollLeft);
  }, [doc?.timePx, scale]);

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
        if (!current || current.viewMode !== 'schedule') return;
        const dy = event.deltaY * unit;
        if (dy === 0) return;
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
    return () => el.removeEventListener('wheel', onWheel);
  }, [Boolean(doc), doc?.viewMode, loading]);

  const columns = useMemo(() => (doc ? orderColumns(doc.items, doc.links) : new Map<string, number>()), [doc]);

  const baseBoxes = useMemo(() => {
    if (!doc || !scale) return new Map<string, Box>();
    const boxes = new Map<string, Box>();
    const stack = new Map<string, number>();
    const schedule = doc.viewMode === 'schedule';
    for (const item of doc.items) {
      const lane = item.lane;
      const col = columns.get(item.id) ?? 0;
      const placed = schedule ? scheduleBox(item.start, item.end, scale.px, scale.grain, scale.origin) : null;
      const x = placed ? placed.x : PAD_X + col * ORDER_COL;
      const w = placed ? placed.w : ORDER_CARD_W;
      const stackKey = schedule ? `${lane}` : `${col}-${lane}`;
      const stackIndex = stack.get(stackKey) ?? 0;
      stack.set(stackKey, stackIndex + 1);
      const y = HEADER + PAD_Y + lane * LANE + (LANE - ITEM_H) / 2 + (schedule ? 0 : stackIndex * (ITEM_H + 6));
      boxes.set(item.id, { id: item.id, x, y, w, h: ITEM_H });
    }
    return boxes;
  }, [columns, doc, scale]);

  const displayBox = useCallback(
    (id: string): Box | null => {
      const box = baseBoxes.get(id);
      if (!box || !doc || !scale) return null;
      if (!drag || drag.kind === 'create' || drag.kind === 'link' || drag.kind === 'marquee' || drag.itemId !== id) return box;
      const item = doc.items.find((row) => row.id === id);
      if (!item) return box;
      if (Math.hypot(drag.dx, drag.dy) < CLICK_PX) return box;
      if (drag.kind === 'move') {
        const lanes = Math.round(drag.dy / LANE);
        const minY = HEADER + PAD_Y + (LANE - ITEM_H) / 2;
        if (doc.viewMode === 'order') return { ...box, y: Math.max(minY, box.y + lanes * LANE) };
        const next = movedRange(item, drag.dx, scale);
        const placed = scheduleBox(next.start, next.end, scale.px, scale.grain, scale.origin);
        return {
          ...box,
          x: placed.x,
          w: placed.w,
          y: Math.max(minY, box.y + lanes * LANE),
        };
      }
      if (doc.viewMode !== 'schedule') return box;
      if (drag.kind === 'resize-end') {
        let end = snapCeil(drag.originEnd + drag.dx / scale.px, scale.grain, scale.origin);
        if (end <= drag.originStart) end = addGrain(drag.originStart, scale.grain, scale.origin, 1);
        return {
          ...box,
          x: PAD_X + drag.originStart * scale.px,
          w: Math.max(MIN_BAR_W, (end - drag.originStart) * scale.px),
        };
      }
      let nextStart = snapFloor(Math.max(0, drag.originStart + drag.dx / scale.px), scale.grain, scale.origin);
      if (nextStart >= drag.originEnd) nextStart = Math.max(0, addGrain(drag.originEnd, scale.grain, scale.origin, -1));
      return { ...box, x: PAD_X + nextStart * scale.px, w: Math.max(MIN_BAR_W, (drag.originEnd - nextStart) * scale.px) };
    },
    [baseBoxes, doc, drag, scale],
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
    let maxY = HEADER + 8 * LANE;
    if (doc?.viewMode === 'order') {
      let maxCol = 0;
      for (const rank of columns.values()) maxCol = Math.max(maxCol, rank);
      maxX = PAD_X + (maxCol + 3) * ORDER_COL;
    } else if (doc && scale) {
      const contentEnd = doc.items.reduce((max, item) => Math.max(max, item.end), 0);
      const spanEnd = Math.max(contentEnd, addGrain(0, scale.grain, scale.origin, 18));
      maxX = PAD_X + addGrain(spanEnd, scale.grain, scale.origin, 2) * scale.px;
    }
    let maxLane = 0;
    for (const item of doc?.items ?? []) maxLane = Math.max(maxLane, item.lane);
    for (const box of boxes.values()) maxY = Math.max(maxY, box.y + box.h + LANE);
    maxY = Math.max(maxY, HEADER + (maxLane + 4) * LANE);
    return {
      width: Math.max(maxX, viewport.w),
      height: Math.max(maxY, viewport.h),
    };
    }, [boxes, columns, doc, scale, viewport.h, viewport.w]);

  const localPoint = (event: PointerEvent | React.PointerEvent): Point => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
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
    setDoc((prev) => (prev ? { ...prev, items: propagateSchedule(items, links), links } : prev));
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
      const lane = laneAt(session.y0);
      const scaleNow = scaleOf(current, viewport.w);
      let start = 0;
      let end = MINUTES_PER_DAY;
      if (current.viewMode === 'schedule' && moved < 8) {
        let deadline = snapCeil(minuteAt(session.x0, scaleNow.px), scaleNow.grain, scaleNow.origin);
        if (deadline <= 0) deadline = addGrain(0, scaleNow.grain, scaleNow.origin, 1);
        end = deadline;
        start = Math.max(0, end - MINUTES_PER_HOUR);
      } else if (current.viewMode === 'schedule') {
        const span = snappedSpan(minuteAt(session.x0, scaleNow.px), minuteAt(point.x, scaleNow.px), scaleNow);
        start = span.start;
        end = span.end;
      }
      const item: FlowchartItem = { id: newId(), name: '', lane, start, end };
      setDoc((prev) => {
        if (!prev) return prev;
        const originDate = prev.originDate ?? scaleNow.origin;
        return {
          ...prev,
          originDate,
          links: prev.links,
          items: propagateSchedule([...prev.items, item], prev.links),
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
      if (current.links.some((link) => link.from === session.fromId && link.to === target)) {
        message.info('Those items are already connected.');
        return;
      }
      if (wouldCycle(current.links, session.fromId, target)) {
        message.warning('That connection would create a cycle.');
        return;
      }
      const link: FlowchartLink = { id: newId(), from: session.fromId, to: target, type: 'FS', lag: 0 };
      updateItems(current.items, [...current.links, link]);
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
      const lanes = Math.round(session.dy / LANE);
      if (current.viewMode === 'order') {
        if (lanes === 0) {
          selectOnly(item.id);
          return;
        }
        updateItems(
          current.items.map((row) => (row.id === item.id ? { ...row, lane: Math.max(0, row.lane + lanes) } : row)),
          current.links,
        );
        return;
      }
      const scaleNow = scaleOf(current, viewport.w);
      const next = movedRange(item, session.dx, scaleNow);
      if (next.start === item.start && next.end === item.end && lanes === 0) {
        selectOnly(item.id);
        return;
      }
      updateItems(
        current.items.map((row) =>
          row.id === item.id ? { ...row, start: next.start, end: next.end, lane: Math.max(0, row.lane + lanes) } : row,
        ),
        current.links,
      );
      return;
    }
    if (current.viewMode !== 'schedule') return;
    const scaleNow = scaleOf(current, viewport.w);
    if (session.kind === 'resize-end') {
      const start = session.originStart;
      let end = snapCeil(session.originEnd + session.dx / scaleNow.px, scaleNow.grain, scaleNow.origin);
      if (end <= start) end = addGrain(start, scaleNow.grain, scaleNow.origin, 1);
      updateItems(
        current.items.map((row) => (row.id === item.id ? { ...row, start, end } : row)),
        current.links,
      );
      return;
    }
    let start = snapFloor(Math.max(0, session.originStart + session.dx / scaleNow.px), scaleNow.grain, scaleNow.origin);
    if (start >= session.originEnd) start = Math.max(0, addGrain(session.originEnd, scaleNow.grain, scaleNow.origin, -1));
    updateItems(
      current.items.map((row) => (row.id === item.id ? { ...row, start, end: session.originEnd } : row)),
      current.links,
    );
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

  useEffect(() => {
    if (!doc) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Backspace' && event.key !== 'Delete') return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (editingId) return;
      if (selectedLinkId) {
        event.preventDefault();
        setDoc((prev) =>
          prev
            ? {
                ...prev,
                items: propagateSchedule(
                  prev.items,
                  prev.links.filter((link) => link.id !== selectedLinkId),
                ),
                links: prev.links.filter((link) => link.id !== selectedLinkId),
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
        return { ...prev, items: propagateSchedule(items, links), links };
      });
      selectOnly(null);
      setEditingId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, editingId, selectedIds, selectedLinkId]);

  if (loading) {
    return <div className="flowchart-editor flowchart-editor--status">Loading flowchart…</div>;
  }
  if (error || !doc) {
    return <div className="flowchart-editor flowchart-editor--status">{error || 'Flowchart unavailable.'}</div>;
  }

  const schedule = doc.viewMode === 'schedule';
  const timeScale = scaleOf(doc, viewport.w);
  const axisEnd = schedule ? Math.max(0, (boardSize.width - PAD_X) / timeScale.px) : 0;
  const ticks = schedule ? axisTicks(timeScale.origin, 0, axisEnd, timeScale.grain) : [];
  const majorBands = schedule ? axisMajorBands(timeScale.origin, 0, axisEnd, timeScale.grain) : [];
  const weekends =
    schedule && timeScale.grain !== 'month' && timeScale.grain !== 'quarter'
      ? weekendRanges(timeScale.origin, 0, axisEnd)
      : [];
  const linkHoverId = drag?.kind === 'link' ? itemAtPoint({ x: drag.x, y: drag.y }, drag.fromId) : null;

  const draftRect = (() => {
    if (drag?.kind !== 'create') return null;
    if (schedule) {
      const span = snappedSpan(minuteAt(drag.x0, timeScale.px), minuteAt(drag.x, timeScale.px), timeScale);
      const lane = laneAt(drag.y0);
      return {
        x: PAD_X + span.start * timeScale.px,
        y: HEADER + PAD_Y + lane * LANE + (LANE - ITEM_H) / 2,
        w: (span.end - span.start) * timeScale.px,
        h: ITEM_H,
      };
    }
    const lane = laneAt(drag.y0);
    return {
      x: PAD_X,
      y: HEADER + PAD_Y + lane * LANE + (LANE - ITEM_H) / 2,
      w: ORDER_CARD_W,
      h: ITEM_H,
    };
  })();

  const setView = (viewMode: FlowchartViewMode) => {
    setLinkEditor(null);
    setDoc((prev) => (prev && prev.viewMode !== viewMode ? { ...prev, viewMode } : prev));
  };

  const patchLink = (id: string, patch: Partial<Pick<FlowchartLink, 'type' | 'lag'>>) => {
    setDoc((prev) => {
      if (!prev) return prev;
      const links = prev.links.map((link) => (link.id === id ? { ...link, ...patch } : link));
      return { ...prev, links, items: propagateSchedule(prev.items, links) };
    });
  };

  const removeLink = (id: string) => {
    setDoc((prev) => {
      if (!prev) return prev;
      const links = prev.links.filter((link) => link.id !== id);
      return { ...prev, links, items: propagateSchedule(prev.items, links) };
    });
    setSelectedLinkId(null);
    setLinkEditor(null);
  };

  const removeSelected = () => {
    if (selectedLinkId) removeLink(selectedLinkId);
    else if (selectedIds.length > 0) {
      const drop = new Set(selectedIds);
      setDoc((prev) => {
        if (!prev) return prev;
        const items = prev.items.filter((item) => !drop.has(item.id));
        const links = prev.links.filter((link) => !drop.has(link.from) && !drop.has(link.to));
        return { ...prev, items: propagateSchedule(items, links), links };
      });
      selectOnly(null);
      setEditingId(null);
    }
  };

  return (
    <div className="flowchart-editor">
      <div className="flowchart-editor__toolbar">
        <div className="flowchart-editor__modes" role="group" aria-label="View mode">
          <button type="button" aria-pressed={schedule} onClick={() => setView('schedule')}>
            Schedule
          </button>
          <button type="button" aria-pressed={!schedule} onClick={() => setView('order')}>
            Order only
          </button>
        </div>
        {schedule ? (
          <TimeRuler px={timeScale.px} bounds={timeScale.bounds} grain={timeScale.grain} onChange={(nextPx) => commitZoom(nextPx)} />
        ) : null}
        <p className="flowchart-editor__hint">
          {schedule
            ? 'Right-drag to pan. Scroll to pan. Shift pans sideways. Ctrl or a pinch zooms. Click a row to add a deadline, or drag across a row to add an item. Drag near a grid line to select.'
            : 'Right-drag to pan. Click or drag across a row to place an item, or near a grid line to select. Connections define the sequence.'}
        </p>
        <button
          type="button"
          className="flowchart-editor__delete"
          disabled={selectedIds.length === 0 && !selectedLinkId}
          onClick={removeSelected}
        >
          Delete
        </button>
      </div>
      <div
        className={`flowchart-editor__scroller${panning ? ' flowchart-editor__scroller--pan' : ''}`}
        ref={scrollerRef}
        onScroll={(event) => {
          setScrollLeft(event.currentTarget.scrollLeft);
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
          className={`flowchart-board${schedule ? '' : ' flowchart-board--order'}${placeCursor && !drag && !panning ? ' flowchart-board--place' : ''}`}
          ref={boardRef}
          role="application"
          aria-label="Flowchart canvas"
          style={{
            width: boardSize.width,
            height: boardSize.height,
            ['--flowchart-lane' as string]: `${LANE}px`,
            ['--flowchart-header' as string]: `${HEADER}px`,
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
            const lane = laneAt(point.y);
            setPlaceCursor({
              x: point.x - PLACE_W / 2,
              y: HEADER + PAD_Y + lane * LANE + (LANE - ITEM_H) / 2,
              w: PLACE_W,
            });
          }}
          onPointerLeave={() => setPlaceCursor(null)}
        >
          {schedule
            ? weekends.map((band) => (
                <span
                  key={`weekend-${band.start}`}
                  className="flowchart-board__weekend"
                  style={{ left: PAD_X + band.start * timeScale.px, width: (band.end - band.start) * timeScale.px }}
                />
              ))
            : null}
          {schedule
            ? ticks.map((tick) => (
                <span key={`grid-${tick.minute}`} className="flowchart-board__vline" style={{ left: PAD_X + tick.minute * timeScale.px }} />
              ))
            : null}
          {schedule
            ? Array.from({ length: Math.max(1, Math.round((boardSize.height - HEADER) / LANE)) }, (_, lane) => (
                <span key={`hline-${lane}`} className="flowchart-board__hline" style={{ top: HEADER + (lane + 1) * LANE }} />
              ))
            : null}
          {schedule ? (
            <div className="flowchart-board__axis" style={{ width: boardSize.width }}>
              <div className="flowchart-board__axis-row flowchart-board__axis-row--major">
                {majorBands.map((band) => (
                  <span key={`major-${band.start}`} style={{ left: bandLabelLeft(band.start, band.end, timeScale.px, scrollLeft, viewport.w) }}>
                    {band.label}
                  </span>
                ))}
              </div>
              <div className="flowchart-board__axis-row">
                {ticks.map((tick) => {
                  if (!showAxisLabel(tick.minute, timeScale)) return null;
                  const next = addGrain(tick.minute, timeScale.grain, timeScale.origin, 1);
                  const center = (tick.minute + next) / 2;
                  return (
                    <span key={tick.minute} style={{ left: PAD_X + center * timeScale.px }}>{tick.label}</span>
                  );
                })}
              </div>
            </div>
          ) : null}
          <svg className="flowchart-board__links" width={boardSize.width} height={boardSize.height}>
            {doc.links.map((link) => {
              const from = boxes.get(link.from);
              const to = boxes.get(link.to);
              if (!from || !to) return null;
              const ends = linkEnds(from, to, link.type);
              const path = curve(ends.a, ends.b);
              const selected = selectedLinkId === link.id;
              return (
                <path
                  key={link.id}
                  d={path}
                  className={`flowchart-link${selected ? ' flowchart-link--selected' : ''}`}
                  onPointerDown={(event) => {
                    if (event.button !== 0) return;
                    event.stopPropagation();
                    setSelectedLinkId(link.id);
                    selectOnly(null);
                    setLinkEditor({ id: link.id, x: event.clientX, y: event.clientY });
                  }}
                />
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
          {doc.links.map((link) => {
            const from = boxes.get(link.from);
            const to = boxes.get(link.to);
            if (!from || !to) return null;
            const ends = linkEnds(from, to, link.type);
            return (
              <button
                key={`label-${link.id}`}
                type="button"
                className={`flowchart-link-label${selectedLinkId === link.id ? ' flowchart-link-label--selected' : ''}`}
                style={{ left: (ends.a.x + ends.b.x) / 2, top: (ends.a.y + ends.b.y) / 2 }}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  event.stopPropagation();
                }}
                onClick={(event) => {
                  setSelectedLinkId(link.id);
                  selectOnly(null);
                  setLinkEditor({ id: link.id, x: event.clientX, y: event.clientY });
                }}
              >
                {formatLinkLabel(link.type, link.lag)}
              </button>
            );
          })}
          {doc.items.map((item) => {
            const box = boxes.get(item.id);
            if (!box) return null;
            const selected = selectedIds.includes(item.id);
            const drop = linkHoverId === item.id;
            return (
              <div
                key={item.id}
                className={`flowchart-item${selected ? ' flowchart-item--selected' : ''}${drop ? ' flowchart-item--drop' : ''}`}
                style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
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
                  selectOnly(item.id);
                  setSelectedLinkId(null);
                  setLinkEditor(null);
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
                {schedule ? (
                  <>
                    <span
                      className="flowchart-item__resize flowchart-item__resize--start"
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.stopPropagation();
                        const point = localPoint(event.nativeEvent);
                        const originStart = scale && isDeadlineOnly(item.start, item.end)
                          ? Math.max(0, item.end - deadlineDisplayMinutes(item.end, scale.grain, scale.origin))
                          : item.start;
                        track(event.pointerId, {
                          kind: 'resize-start',
                          pointerId: event.pointerId,
                          itemId: item.id,
                          dx: 0,
                          dy: 0,
                          ox: point.x,
                          oy: point.y,
                          originStart,
                          originEnd: item.end,
                        });
                      }}
                    />
                    <span
                      className="flowchart-item__resize flowchart-item__resize--end"
                      onPointerDown={(event) => {
                        if (event.button !== 0) return;
                        event.stopPropagation();
                        const point = localPoint(event.nativeEvent);
                        const originStart = scale && isDeadlineOnly(item.start, item.end)
                          ? Math.max(0, item.end - deadlineDisplayMinutes(item.end, scale.grain, scale.origin))
                          : item.start;
                        track(event.pointerId, {
                          kind: 'resize-end',
                          pointerId: event.pointerId,
                          itemId: item.id,
                          dx: 0,
                          dy: 0,
                          ox: point.x,
                          oy: point.y,
                          originStart,
                          originEnd: item.end,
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
                <button
                  type="button"
                  className="flowchart-item__handle"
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
              </div>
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
      {labelTip
        ? createPortal(
            <div
              className={`flowchart-tip-anchor${labelTip.above ? ' flowchart-tip-anchor--above' : ''}`}
              style={{ left: labelTip.left, top: labelTip.top }}
            >
              <FlowchartLabelTip name={labelTip.name} members={members} />
            </div>,
            document.body,
          )
        : null}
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
  onChange: (patch: Partial<Pick<FlowchartLink, 'type' | 'lag'>>) => void;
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
  const left = Math.min(x, window.innerWidth - 240);
  const top = Math.min(y + 8, window.innerHeight - 180);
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
      </div>
      <label className="flowchart-link-editor__lag">
        Lag (days)
        <input
          type="number"
          step={1}
          value={lagText}
          aria-label="Lag in days"
          onChange={(event) => {
            const raw = event.target.value;
            setLagText(raw);
            if (raw === '' || raw === '-' || raw === '+') return;
            const next = Number.parseInt(raw, 10);
            if (Number.isFinite(next)) onChange({ lag: next });
          }}
        />
      </label>
      <p className="flowchart-link-editor__preview">{formatLinkLabel(link.type, link.lag)}</p>
      <div className="flowchart-link-editor__actions">
        <button type="button" onClick={onRemove}>Remove link</button>
        <button type="button" onClick={onClose}>Close</button>
      </div>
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
