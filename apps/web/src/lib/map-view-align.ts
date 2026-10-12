/**
 * One work map stores both relationships.
 * Mind map: parent / child (`parentId`). Flowchart: predecessor / successor (links and times).
 * Switching views fills in missing tasks. It does not turn one relationship into the other.
 * Sections stay in the mind map. Only task nodes (under a section) match flowchart items.
 */

import {
  MIND_MAP_DOCUMENT_SCHEMA_VERSION,
  documentFromOutlinePreservingRoot,
  parseMindMapDocument,
  type MindMapDocumentV1,
  type MindTreeNode,
} from '@/lib/mind-map-document';
import {
  FLOWCHART_DOCUMENT_SCHEMA_VERSION,
  defaultFlowchartDocument,
  flowchartParentOf,
  lagUnitOf,
  parseFlowchartDocument,
  propagateSchedule,
  type FlowchartDocumentV1,
  type FlowchartItem,
  type FlowchartLink,
  type FlowchartLinkType,
} from '@/lib/flowchart-document';
import { MINUTES_PER_DAY, MINUTES_PER_HOUR, addDays, isTimeGrain, minuteIndex, splitMinutes } from '@/lib/schedule-time';

const ROOT_ID = 'root';
const SECTION_TITLE = 'Section 1';
const LINK_TYPES: readonly FlowchartLinkType[] = ['FS', 'FF', 'SS', 'SF'];

export type GeneratedFlowchartItem = {
  name: string;
  lane: number;
  start: number;
  end: number;
};

export type GeneratedFlowchartLink = {
  from: number;
  to: number;
  type: FlowchartLinkType;
  lag: number;
};

type MapPair = {
  mind: MindMapDocumentV1;
  flow: FlowchartDocumentV1;
};

const snapshots = new Map<string, MapPair>();

export function publishMapSnapshot(mindMapId: string, pair: MapPair): void {
  snapshots.set(mindMapId, pair);
}

export function takeMapSnapshot(mindMapId: string): MapPair | null {
  return snapshots.get(mindMapId) ?? null;
}

/** `{}` and a v1 document with an empty tree are empty. They must not become the sample starter map. */
export function isEmptyMindRaw(raw: unknown): boolean {
  if (raw == null) return true;
  if (typeof raw !== 'object' || Array.isArray(raw)) return false;
  const rec = raw as Record<string, unknown>;
  if (Object.keys(rec).length === 0) return true;
  return Array.isArray(rec.tree) && rec.tree.length === 0;
}

/** Null means “no mind map yet”, so callers can build root + one section instead of the sample template. */
export function mindFromStoredRaw(raw: unknown, title: string): MindMapDocumentV1 | null {
  if (isEmptyMindRaw(raw)) return null;
  return parseMindMapDocument(raw, title);
}

function newSectionId(): string {
  return `section-${crypto.randomUUID()}`;
}

function skeletonMind(title: string): MindMapDocumentV1 {
  const label = title.trim() || 'Untitled';
  return {
    schemaVersion: MIND_MAP_DOCUMENT_SCHEMA_VERSION,
    tree: [
      { id: ROOT_ID, label, parentId: null, collapsed: false },
      { id: newSectionId(), label: SECTION_TITLE, parentId: ROOT_ID, collapsed: false },
    ],
    layout: { dir: 'TB', layoutMode: 'auto' },
  };
}

function rootOf(tree: MindTreeNode[], title: string): { tree: MindTreeNode[]; root: MindTreeNode } {
  const existing = tree.find((node) => node.parentId === null);
  if (existing) return { tree, root: existing };
  const root: MindTreeNode = {
    id: ROOT_ID,
    label: title.trim() || 'Untitled',
    parentId: null,
    collapsed: false,
  };
  return { tree: [root, ...tree], root };
}

function ensureFirstSection(tree: MindTreeNode[], rootId: string): { tree: MindTreeNode[]; sectionId: string } {
  const first = tree.find((node) => node.parentId === rootId);
  if (first) return { tree, sectionId: first.id };
  const section: MindTreeNode = {
    id: newSectionId(),
    label: SECTION_TITLE,
    parentId: rootId,
    collapsed: false,
  };
  return { tree: [...tree, section], sectionId: section.id };
}

function isTaskNode(node: MindTreeNode, rootId: string): boolean {
  return node.parentId !== null && node.parentId !== rootId && node.id !== rootId;
}

function cloneFlow(flow: FlowchartDocumentV1): FlowchartDocumentV1 {
  return {
    schemaVersion: flow.schemaVersion ?? FLOWCHART_DOCUMENT_SCHEMA_VERSION,
    viewMode: flow.viewMode,
    timeScale: 'calendar',
    timeGrain: flow.timeGrain ?? 'day',
    ...(typeof flow.timePx === 'number' && flow.timePx > 0 ? { timePx: flow.timePx } : {}),
    ...(flow.originDate ? { originDate: flow.originDate } : {}),
    items: flow.items.map((item) => ({ ...item })),
    links: flow.links.map((link) => ({ ...link })),
  };
}

/** Same shape the mind-map editor highlights. One token is the finish day; two are start then finish. */
function scheduleDateRe(): RegExp {
  return /#[0-9]{4}[/-][0-9]{2}[/-][0-9]{2}(?:\s+(?:[01][0-9]|2[0-3]):[0-5][0-9])?/g;
}

type ScheduleDate = { ymd: string; minuteOfDay: number | null; token: string };

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function todayYmd(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function tokenParts(token: string): { ymd: string; minuteOfDay: number | null } | null {
  const match = /^#(\d{4})[/-](\d{2})[/-](\d{2})(?:\s+([01]\d|2[0-3]):([0-5]\d))?/.exec(token);
  if (!match) return null;
  const minuteOfDay = match[4] != null ? Number(match[4]) * 60 + Number(match[5]) : null;
  return { ymd: `${match[1]}-${match[2]}-${match[3]}`, minuteOfDay };
}

function readScheduleDates(label: string): ScheduleDate[] {
  return [...label.matchAll(scheduleDateRe())].flatMap((match) => {
    const token = match[0];
    const parts = tokenParts(token);
    return parts ? [{ ...parts, token }] : [];
  });
}

function formatDayToken(ymd: string, minuteOfDay: number | null, previous: ScheduleDate[]): string {
  const hit = previous.find((date) => date.ymd === ymd && date.minuteOfDay === minuteOfDay);
  if (hit) return hit.token;
  const [year, month, day] = ymd.split('-');
  if (minuteOfDay == null) return `#${year}/${month}/${day}`;
  const hours = String(Math.floor(minuteOfDay / 60)).padStart(2, '0');
  const minutes = String(minuteOfDay % 60).padStart(2, '0');
  return `#${year}/${month}/${day} ${hours}:${minutes}`;
}

function replaceScheduleDates(label: string, tokens: string[]): string {
  let index = 0;
  const replaced = label.replace(scheduleDateRe(), () => (index < tokens.length ? tokens[index++] : ''));
  const cleaned = replaced.replace(/[ \t]{2,}/g, ' ').trim();
  const rest = tokens.slice(index);
  if (!rest.length) return cleaned;
  return cleaned ? `${cleaned} ${rest.join(' ')}` : rest.join(' ');
}

function ensureOrigin(flow: FlowchartDocumentV1, dates: string[]): string {
  const earliest = dates.reduce<string | null>((min, ymd) => (min == null || ymd < min ? ymd : min), null);
  let origin = flow.originDate && /^\d{4}-\d{2}-\d{2}$/.test(flow.originDate) ? flow.originDate : (earliest ?? todayYmd());
  if (earliest && earliest < origin) {
    const shift = minuteIndex(earliest, origin) / MINUTES_PER_DAY;
    origin = earliest;
    for (const item of flow.items) {
      item.start += shift * MINUTES_PER_DAY;
      item.end += shift * MINUTES_PER_DAY;
    }
  }
  flow.originDate = origin;
  return origin;
}

/** Mind-map dates win. One date is the finish day and the bar is one unit long. */
function applyMindSchedule(tasks: MindTreeNode[], flow: FlowchartDocumentV1): void {
  const specs = tasks.flatMap((task) => {
    const dates = readScheduleDates(task.label);
    return dates.length ? [{ id: task.id, dates }] : [];
  });
  if (!specs.length) return;
  const origin = ensureOrigin(flow, specs.flatMap((spec) => spec.dates.map((date) => date.ymd)));
  for (const spec of specs) {
    const item = flow.items.find((row) => row.id === spec.id);
    if (!item) continue;
    if (spec.dates.length === 1) {
      const only = spec.dates[0]!;
      if (only.minuteOfDay == null) {
        const start = Math.max(0, minuteIndex(origin, only.ymd));
        item.start = start;
        item.end = start + MINUTES_PER_DAY;
      } else {
        const end = Math.max(0, minuteIndex(origin, only.ymd, only.minuteOfDay));
        item.start = Math.max(0, end - MINUTES_PER_HOUR);
        item.end = Math.max(item.start + 1, end);
      }
    } else {
      const first = spec.dates[0]!;
      const last = spec.dates[spec.dates.length - 1]!;
      let start = minuteIndex(origin, first.ymd, first.minuteOfDay ?? 0);
      let end = last.minuteOfDay == null
        ? minuteIndex(origin, last.ymd) + MINUTES_PER_DAY
        : minuteIndex(origin, last.ymd, last.minuteOfDay);
      if (end < start) [start, end] = [end, start];
      item.start = Math.max(0, start);
      item.end = Math.max(item.start + MINUTES_PER_HOUR, end);
    }
    item.name = replaceScheduleDates(item.name, []);
  }
}

/** Flowchart bars win. A one-unit bar keeps a single finish time; a dragged span writes start and finish. */
function applyFlowSchedule(tasks: MindTreeNode[], flow: FlowchartDocumentV1): void {
  if (!flow.items.length) return;
  const origin = ensureOrigin(flow, []);
  const byId = new Map(flow.items.map((item) => [item.id, item]));
  for (const task of tasks) {
    const item = byId.get(task.id);
    if (!item) continue;
    const previous = readScheduleDates(task.label);
    const duration = item.end - item.start;
    if (item.start === 0 && item.end === MINUTES_PER_DAY && previous.length === 0) {
      item.name = replaceScheduleDates(task.label, []);
      continue;
    }
    const startPart = splitMinutes(item.start, origin);
    const endPart = splitMinutes(item.end, origin);
    const alignedDays = startPart.minuteOfDay === 0 && endPart.minuteOfDay === 0;
    let tokens: string[];
    if (duration === MINUTES_PER_HOUR) {
      tokens = [formatDayToken(endPart.ymd, endPart.minuteOfDay, previous)];
    } else if (alignedDays && duration === MINUTES_PER_DAY) {
      tokens = [formatDayToken(startPart.ymd, null, previous)];
    } else if (alignedDays && duration > MINUTES_PER_DAY) {
      tokens = [formatDayToken(startPart.ymd, null, previous), formatDayToken(addDays(endPart.ymd, -1), null, previous)];
    } else {
      tokens = [
        formatDayToken(startPart.ymd, startPart.minuteOfDay === 0 ? null : startPart.minuteOfDay, previous),
        formatDayToken(endPart.ymd, endPart.minuteOfDay === 0 ? 0 : endPart.minuteOfDay, previous),
      ];
    }
    task.label = replaceScheduleDates(task.label, tokens);
    item.name = replaceScheduleDates(task.label, []);
  }
}

function alignActiveMind(mind: MindMapDocumentV1, flow: FlowchartDocumentV1): MapPair {
  const tree = mind.tree.map((node) => ({ ...node }));
  const root = tree.find((node) => node.parentId === null);
  const rootId = root?.id ?? ROOT_ID;
  const tasks = tree.filter((node) => isTaskNode(node, rootId));
  const taskIds = new Set(tasks.map((node) => node.id));
  const labels = new Map(tasks.map((node) => [node.id, node.label]));

  const kept: FlowchartItem[] = [];
  for (const item of flow.items) {
    if (!taskIds.has(item.id)) continue;
    kept.push({ ...item, name: labels.get(item.id) ?? item.name });
  }
  const keptIds = new Set(kept.map((item) => item.id));
  let lane = kept.reduce((max, item) => Math.max(max, item.lane), -1);
  for (const task of tasks) {
    if (keptIds.has(task.id)) continue;
    lane += 1;
    kept.push({ id: task.id, name: task.label, lane, start: 0, end: MINUTES_PER_DAY });
    keptIds.add(task.id);
  }

  flow.items = kept;
  applyMindSchedule(tasks, flow);

  return {
    mind: { ...mind, tree },
    flow: {
      ...flow,
      links: flow.links.filter((link) => keptIds.has(link.from) && keptIds.has(link.to) && link.from !== link.to),
    },
  };
}

function alignActiveFlowchart(mind: MindMapDocumentV1 | null, flow: FlowchartDocumentV1, title: string): MapPair {
  const base = mind ?? skeletonMind(title);
  const rooted = rootOf(base.tree.map((node) => ({ ...node })), title);
  const withSection = ensureFirstSection(rooted.tree, rooted.root.id);
  const sectionId = withSection.sectionId;
  const rootId = rooted.root.id;
  const itemById = new Map(flow.items.map((item) => [item.id, item]));

  const removed = new Set(
    withSection.tree.filter((node) => isTaskNode(node, rootId) && !itemById.has(node.id)).map((node) => node.id),
  );
  let tree = withSection.tree.filter((node) => !removed.has(node.id));
  const alive = new Set(tree.map((node) => node.id));

  tree = tree.map((node) => {
    if (node.parentId === null || node.parentId === rootId) return node;
    const parentMissing = !node.parentId || !alive.has(node.parentId);
    const name = itemById.get(node.id)?.name;
    const title = replaceScheduleDates(name ?? node.label, []);
    const previous = readScheduleDates(node.label).map((date) => date.token).join(' ');
    return {
      ...node,
      parentId: parentMissing ? sectionId : node.parentId,
      label: previous ? `${title} ${previous}`.trim() : title,
    };
  });

  const have = new Set(tree.map((node) => node.id));
  for (const item of flow.items) {
    if (have.has(item.id)) continue;
    tree.push({
      id: item.id,
      label: item.name,
      parentId: sectionId,
      collapsed: false,
    });
    have.add(item.id);
  }

  const syncedTasks = tree.filter((node) => isTaskNode(node, rootId));
  applyFlowSchedule(syncedTasks, flow);

  const itemIds = new Set(flow.items.map((item) => item.id));
  return {
    mind: { ...base, tree },
    flow: {
      ...flow,
      links: flow.links.filter((link) => itemIds.has(link.from) && itemIds.has(link.to) && link.from !== link.to),
    },
  };
}

/**
 * `active` is the view the user is editing. Tasks removed there are removed on the other side.
 * Tasks added there are inserted on the other side without inventing the other relationship.
 */
export function alignMapDocuments(input: {
  mind: MindMapDocumentV1 | null;
  flow: FlowchartDocumentV1;
  active: 'mind' | 'flowchart';
  title: string;
}): MapPair {
  const flow = cloneFlow(input.flow);
  if (input.active === 'flowchart') {
    return alignActiveFlowchart(input.mind, flow, input.title);
  }
  return alignActiveMind(input.mind ?? skeletonMind(input.title), flow);
}

export function seedFlowchartFromMind(mind: MindMapDocumentV1, title: string): FlowchartDocumentV1 {
  return alignMapDocuments({
    mind,
    flow: defaultFlowchartDocument(),
    active: 'mind',
    title,
  }).flow;
}

export function flowchartOutlineText(flow: FlowchartDocumentV1): string {
  const indexOf = new Map(flow.items.map((item, index) => [item.id, index]));
  const itemLines = flow.items.map(
    (item, index) => `${index}. ${item.name} lane=${item.lane} start=${item.start} end=${item.end}`,
  );
  const linkLines = flow.links.map((link) => {
    const from = indexOf.get(link.from) ?? '?';
    const to = indexOf.get(link.to) ?? '?';
    const lag = link.lag > 0 ? `+${link.lag}` : link.lag < 0 ? String(link.lag) : '';
    return `${link.type}${lag} ${from}->${to}`;
  });
  return [...itemLines, ...linkLines].join('\n');
}

function asInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
}

/** Client assigns ids. Every generated task hangs under one section. Links stay predecessor links. */
export function documentsFromGeneratedFlowchart(input: {
  mapName: string;
  items: GeneratedFlowchartItem[];
  links: GeneratedFlowchartLink[];
}): { mapName: string; mind: MindMapDocumentV1; flow: FlowchartDocumentV1; outlineText: string } {
  const mapName = input.mapName.trim().slice(0, 200) || 'Flowchart';
  const items: FlowchartItem[] = input.items.map((item, index) => {
    const start = Math.max(0, asInt(item.start, 0));
    const end = Math.max(start + 1, asInt(item.end, start + 1));
    return {
      id: crypto.randomUUID(),
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `Task ${index + 1}`,
      lane: Math.max(0, asInt(item.lane, index)),
      start: start * MINUTES_PER_DAY,
      end: end * MINUTES_PER_DAY,
    };
  });
  const links: FlowchartLink[] = [];
  for (const link of input.links) {
    const from = items[asInt(link.from, -1)];
    const to = items[asInt(link.to, -1)];
    if (!from || !to || from.id === to.id) continue;
    const type = LINK_TYPES.includes(link.type) ? link.type : 'FS';
    const lag = asInt(link.lag, 0);
    if (links.some((existing) => existing.from === from.id && existing.to === to.id)) continue;
    links.push({ id: crypto.randomUUID(), from: from.id, to: to.id, type, lag });
  }
  const flow: FlowchartDocumentV1 = {
    schemaVersion: FLOWCHART_DOCUMENT_SCHEMA_VERSION,
    viewMode: 'schedule',
    timeScale: 'calendar',
    timeGrain: 'day',
    items,
    links,
  };
  const aligned = alignMapDocuments({ mind: null, flow, active: 'flowchart', title: mapName });
  return {
    mapName,
    mind: aligned.mind,
    flow: aligned.flow,
    outlineText: flowchartOutlineText(aligned.flow),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One stored JSON: the tree, the schedule, and the predecessor links. */
export function isUnifiedWorkMapFile(raw: unknown): boolean {
  if (!isRecord(raw) || !Array.isArray(raw.tree)) return false;
  return isRecord(raw.schedule) || Array.isArray(raw.links) || typeof raw.flowchartView === 'string';
}

export function packWorkMapFile(mind: MindMapDocumentV1, flow: FlowchartDocumentV1): Record<string, unknown> {
  const schedule: Record<string, { lane: number; start: number; end: number }> = {};
  for (const item of flow.items) {
    schedule[item.id] = { lane: item.lane, start: item.start, end: item.end };
  }
  return {
    schemaVersion: MIND_MAP_DOCUMENT_SCHEMA_VERSION,
    tree: mind.tree,
    ...(mind.layout ? { layout: mind.layout } : {}),
    timeScale: 'calendar',
    timeGrain: flow.timeGrain ?? 'day',
    ...(typeof flow.timePx === 'number' && flow.timePx > 0 ? { timePx: flow.timePx } : {}),
    flowchartView: flow.viewMode,
    ...(flow.originDate ? { originDate: flow.originDate } : {}),
    schedule,
    links: flow.links,
  };
}

function flowFromUnified(raw: Record<string, unknown>, mind: MindMapDocumentV1 | null): FlowchartDocumentV1 {
  const scale = raw.timeScale === 'calendar' ? 1 : MINUTES_PER_DAY;
  const labels = new Map((mind?.tree ?? []).map((node) => [node.id, node.label]));
  const schedule = isRecord(raw.schedule) ? raw.schedule : {};
  const items: FlowchartItem[] = [];
  for (const [id, bar] of Object.entries(schedule)) {
    if (!isRecord(bar)) continue;
    const startUnits = Math.max(0, asInt(bar.start, 0));
    const endUnits = Math.max(startUnits + 1, asInt(bar.end, startUnits + 1));
    items.push({
      id,
      name: replaceScheduleDates(labels.get(id) ?? '', []),
      lane: Math.max(0, asInt(bar.lane, 0)),
      start: startUnits * scale,
      end: endUnits * scale,
    });
  }
  const itemIds = new Set(items.map((item) => item.id));
  const links: FlowchartLink[] = [];
  if (Array.isArray(raw.links)) {
    for (const entry of raw.links) {
      if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.from !== 'string' || typeof entry.to !== 'string') continue;
      if (!itemIds.has(entry.from) || !itemIds.has(entry.to) || entry.from === entry.to) continue;
      const type = LINK_TYPES.includes(entry.type as FlowchartLinkType) ? (entry.type as FlowchartLinkType) : 'FS';
      if (links.some((link) => link.from === entry.from && link.to === entry.to)) continue;
      links.push({ id: entry.id, from: entry.from, to: entry.to, type, lag: asInt(entry.lag, 0), lagUnit: lagUnitOf(entry.lagUnit) });
    }
  }
  const originDate = typeof raw.originDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.originDate) ? raw.originDate : undefined;
  return {
    schemaVersion: FLOWCHART_DOCUMENT_SCHEMA_VERSION,
    viewMode: raw.flowchartView === 'order' ? 'order' : 'schedule',
    timeScale: 'calendar',
    timeGrain: isTimeGrain(raw.timeGrain) ? raw.timeGrain : 'day',
    ...(typeof raw.timePx === 'number' && Number.isFinite(raw.timePx) && raw.timePx > 0 ? { timePx: raw.timePx } : {}),
    ...(originDate ? { originDate } : {}),
    items,
    links,
  };
}

/** Split the stored file into the two in-memory views. A legacy tree-only document has an empty flowchart. */
export function unpackWorkMapFile(raw: unknown, title: string): { mind: MindMapDocumentV1 | null; flow: FlowchartDocumentV1 } {
  if (!isUnifiedWorkMapFile(raw)) {
    return { mind: mindFromStoredRaw(raw, title), flow: defaultFlowchartDocument() };
  }
  const mind = mindFromStoredRaw(raw, title);
  return { mind, flow: flowFromUnified(raw as Record<string, unknown>, mind) };
}

/**
 * Read one row. Unified files ignore a leftover process column.
 * Older rows still keep the tree and the flowchart in two columns until they are saved or migrated.
 */
export function storedWorkMapPair(
  row: { mind_map_document: unknown; process_map_document?: unknown },
  title: string,
): { mind: MindMapDocumentV1 | null; flow: FlowchartDocumentV1 } {
  if (isUnifiedWorkMapFile(row.mind_map_document)) return unpackWorkMapFile(row.mind_map_document, title);
  return {
    mind: mindFromStoredRaw(row.mind_map_document, title),
    flow: parseFlowchartDocument(row.process_map_document),
  };
}

/** Outline is the parent-child tree. `links` index task lines only, in outline order. */
export function documentsFromGeneratedOutline(input: {
  mapName: string;
  outline: string;
  links: GeneratedFlowchartLink[];
}): { mapName: string; mind: MindMapDocumentV1; flow: FlowchartDocumentV1; outlineText: string } {
  const mapName = input.mapName.trim().slice(0, 200) || 'Work map';
  const mind = documentFromOutlinePreservingRoot(input.outline);
  const seeded = alignMapDocuments({
    mind,
    flow: defaultFlowchartDocument(),
    active: 'mind',
    title: mapName,
  });
  const root = seeded.mind.tree.find((node) => node.parentId === null);
  const tasks = seeded.mind.tree.filter((node) => isTaskNode(node, root?.id ?? ROOT_ID));
  const links: FlowchartLink[] = [];
  for (const link of input.links) {
    const from = tasks[asInt(link.from, -1)];
    const to = tasks[asInt(link.to, -1)];
    if (!from || !to || from.id === to.id) continue;
    const type = LINK_TYPES.includes(link.type) ? link.type : 'FS';
    const lag = asInt(link.lag, 0);
    if (links.some((existing) => existing.from === from.id && existing.to === to.id)) continue;
    links.push({ id: crypto.randomUUID(), from: from.id, to: to.id, type, lag });
  }
  const items = propagateSchedule(seeded.flow.items, links, flowchartParentOf(seeded.flow.items, seeded.mind.tree));
  return {
    mapName,
    mind: seeded.mind,
    flow: { ...seeded.flow, items, links },
    outlineText: input.outline.trim(),
  };
}
