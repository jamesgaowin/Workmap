/**
 * Mind map canvas editor (ported from Project-map MindMapEditor).
 * Persists `mind_map_document` on `workmap.mind_maps` (debounced).
 */
import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type MutableRefObject,
} from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useParams, useNavigate } from 'react-router-dom';
import { fullscreenSafePortalRoot } from '@/lib/fullscreen-portal';
import {
  ReactFlow, BaseEdge,
  Handle, Position, useNodesState, useEdgesState, useViewport, useReactFlow, useStore,
  type Node, type Edge, type NodeProps, type NodeTypes, type EdgeProps, type EdgeTypes,
  type OnNodesChange, type NodeChange, type OnSelectionChangeParams,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowLeft, Search, Download,
  Maximize2, Minimize2, Keyboard, X,
  LayoutGrid, Move, ArrowLeftRight,
} from 'lucide-react';
import { ApartmentOutlined } from '@ant-design/icons';
import {
  getMindMapById,
  getWorkspaceMembersForMindMap,
  persistMindMapDocument,
  type WorkmapMindMap,
  type WorkspaceMemberMention,
} from '@/lib/workmap';
import type { FlowchartDocumentV1 } from '@/lib/flowchart-document';
import { alignMapDocuments, publishMapSnapshot, storedWorkMapPair, takeMapSnapshot } from '@/lib/map-view-align';
import { PROJECT_WBS_SYNTHETIC_MAP_ID } from '@/lib/project-wbs-map';
import {
  documentFromEditorTree,
  documentFromOutlinePreservingRoot,
  outlineIndentLevel,
  outlineLeadingWhitespace,
  parseMindMapDocument,
  textToTree,
  treeToText,
  type MindMapDocumentV1,
  type MindTreeNode,
} from '@/lib/mind-map-document';
import { refineMindMapOutlineFromGemini } from '@/lib/gemini-work-map-wbs';
import type { MindMapAiThread, MindMapAiVersion } from '@/lib/mind-map-ai-thread-storage';
import {
  fetchMindMapAiThreadFromDb,
  insertMindMapAiTurn,
  insertMindMapAiVersion,
} from '@/lib/workmap-mind-map-ai-thread';
import { isWorkmapSchemaError } from '@/lib/workmap';
import { isKeyboardEventFromImeComposition } from '@/lib/keyboard-ime';
import { toErrorMessage } from '@/lib/supabase-error';
import { MindMapAiFloatingComposer } from '@/components/mind-map/MindMapAiFloatingComposer';
import { MindMapAiAssistantPanel } from '@/components/mind-map/MindMapAiAssistantPanel';
import { DatePicker, MentionPicker } from '@/components/mind-map/TokenPickers';
import {
  defaultDatetime,
  findDateAnchor,
  findMentionAnchor,
  formatDatetimeForToken,
  getCaretPortalStyle,
  withLeadingSpaceForTokenPrefix,
} from '@/lib/label-mentions';
import { bindHistorySwipeBlock } from '@/lib/block-history-swipe';
import { useWorkspace } from '@/context/WorkspaceContext';
import { message } from 'antd';
import '@/styles/aimlink-web-mindmap-editor.scss';

// ─────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────
export type LayoutDir = 'LR' | 'TB' | 'RL' | 'Text';

interface MindMapEditorPageProps {
  mindMapId?: string;
  embedded?: boolean;
  onBack?: () => void;
  titleOverride?: string;
  /** Project detail WBS tab: seed from tasks/lists; changes reported via callback (no `workmap.mind_maps` row). */
  projectWbs?: {
    seedDocument: MindMapDocumentV1;
    workspaceId: string;
    mapName: string;
    onDocumentChange: (doc: MindMapDocumentV1) => void;
    /** Parent assigns ref; editor updates each render so Save WBS reads `treeRef` (not debounced state). */
    getLatestDocumentRef?: MutableRefObject<(() => MindMapDocumentV1) | null>;
  } | null;
}

function syntheticProjectWbsMindMap(workspaceId: string, name: string): WorkmapMindMap {
  return {
    id: PROJECT_WBS_SYNTHETIC_MAP_ID,
    workspace_id: workspaceId,
    folder_id: null,
    name,
    created_by: '',
    doc_id: '',
    map_kind: 'mind',
    mind_map_document: null,
    created_at: '',
    updated_at: '',
  };
}

// ─────────────────────────────────────────────────────────────────
// Tree helpers
// ─────────────────────────────────────────────────────────────────
const childIds = (tree: MindTreeNode[], pid: string | null) =>
  tree
    .filter(n => n.parentId === pid)
    .slice()
    .sort((a, b) => tree.findIndex((n) => n.id === a.id) - tree.findIndex((n) => n.id === b.id))
    .map((n) => n.id);

function descendants(tree: MindTreeNode[], id: string): string[] {
  const kids = childIds(tree, id);
  return [...kids, ...kids.flatMap(k => descendants(tree, k))];
}
/** Last index in flat `tree` array for `rootId`'s subtree (node + descendants), for DFS-safe inserts. */
function maxSubtreeIndex(tree: MindTreeNode[], rootId: string): number {
  const inSub = new Set<string>([rootId, ...descendants(tree, rootId)]);
  let mx = -1;
  for (let i = 0; i < tree.length; i++) {
    if (inSub.has(tree[i].id)) mx = i;
  }
  return mx;
}
function getDepth(tree: MindTreeNode[], id: string): number {
  const node = tree.find(n => n.id === id);
  if (!node || node.parentId === null) return 0;
  return 1 + getDepth(tree, node.parentId);
}

function roundedOrthogonalPath(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  preferredRadius = 8,
): string {
  const dx = tx - sx;
  const dy = ty - sy;
  const maxRadius = Math.min(Math.abs(dx), Math.abs(dy)) / 2;
  const r = Math.min(preferredRadius, maxRadius);
  if (r <= 0.001) return `M ${sx} ${sy} L ${sx} ${ty} L ${tx} ${ty}`;

  const hSign = dx >= 0 ? 1 : -1;
  const vSign = dy >= 0 ? 1 : -1;
  const cornerStartX = sx;
  const cornerStartY = ty - vSign * r;
  const cornerEndX = sx + hSign * r;
  const cornerEndY = ty;

  return `M ${sx} ${sy} L ${cornerStartX} ${cornerStartY} Q ${sx} ${ty} ${cornerEndX} ${cornerEndY} L ${tx} ${ty}`;
}

const TEXT_TAB_UNIT = '    ';
const LINE_INDENT_UNITS = 4;
/** Horizontal gap (px) from root-line dot center toward first glyph column */
const TEXT_DECO_ROOT_GAP = 10;
/** Nudge root dot center right (px), closer to first glyph; capped by `rootCxFromText +` this value. */
const TEXT_DECO_ROOT_NUDGE_RIGHT = 8;

/**
 * Text-mode tree dot center X.
 * **depth ≥ 1**: `rootCx + depth * stepPx` so every step from root keeps **exactly `stepPx`** between
 * consecutive levels (after root nudge). **depth ≤ 0**: left gutter `padL + ½·step` (unchanged).
 */
function textDecoDotCxFromRoot(rootCx: number, padL: number, stepPx: number, depth: number): number {
  if (depth <= 0) return padL + 0.5 * stepPx;
  return rootCx + depth * stepPx;
}

function lineMetaAtAbs(value: string, abs: number): { lineStart: number; col: number; line: string } {
  const lineStart = value.lastIndexOf('\n', abs - 1) + 1;
  const nl = value.indexOf('\n', lineStart);
  const line = nl === -1 ? value.slice(lineStart) : value.slice(lineStart, nl);
  return { lineStart, col: abs - lineStart, line };
}

function lineLeadingEndCol(line: string): number {
  let j = 0;
  for (; j < line.length; j++) {
    const c = line[j];
    if (c !== ' ' && c !== '\t') break;
  }
  return j;
}

function leadingCharUnit(c: string | undefined): number {
  if (c === '\t') return LINE_INDENT_UNITS;
  if (c === ' ') return 1;
  return 0;
}

/** Backspace in line-leading: remove up to 4 units immediately before `abs`. */
function backspaceLeadingChunk(value: string, abs: number): { next: string; cursor: number } | null {
  const { lineStart, col, line } = lineMetaAtAbs(value, abs);
  const leadEnd = lineLeadingEndCol(line);
  if (col <= 0 || col > leadEnd) return null;
  let from = col;
  let need = LINE_INDENT_UNITS;
  while (from > 0 && need > 0) {
    const u = leadingCharUnit(line[from - 1]);
    if (!u) break;
    need -= u;
    from--;
  }
  const cut = lineStart + from;
  return { next: value.slice(0, cut) + value.slice(abs), cursor: cut };
}

/** Delete in line-leading: remove up to 4 units starting at `abs`. */
function deleteForwardLeadingChunk(value: string, abs: number): { next: string; cursor: number } | null {
  const { lineStart, col, line } = lineMetaAtAbs(value, abs);
  const leadEnd = lineLeadingEndCol(line);
  if (col < 0 || col >= leadEnd) return null;
  let to = col;
  let need = LINE_INDENT_UNITS;
  while (to < leadEnd && need > 0) {
    const u = leadingCharUnit(line[to]);
    if (!u) break;
    need -= u;
    to++;
  }
  return { next: value.slice(0, abs) + value.slice(lineStart + to), cursor: abs };
}

/**
 * Tab / Space in indent zone: insert exactly one 4-space step at caret (or Tab before content = prepend).
 * Space on a line with no leading keeps default (single space for first character).
 */
function insertIndentStepAt(value: string, pos: number, key: 'Tab' | ' '): { next: string; cursor: number } | null {
  const { lineStart, col, line } = lineMetaAtAbs(value, pos);
  const leadEnd = lineLeadingEndCol(line);
  if (key === ' ' && leadEnd === 0) return null;
  if (col <= leadEnd) {
    const abs = lineStart + col;
    return {
      next: value.slice(0, abs) + TEXT_TAB_UNIT + value.slice(abs),
      cursor: abs + TEXT_TAB_UNIT.length,
    };
  }
  if (key === 'Tab') {
    const next = value.slice(0, lineStart) + TEXT_TAB_UNIT + line + value.slice(lineStart + line.length);
    return { next, cursor: pos + TEXT_TAB_UNIT.length };
  }
  return null;
}

let _measureCanvas: HTMLCanvasElement | null = null;
function measureTextWidthPx(text: string, fontCss: string): number {
  if (!text) return 0;
  if (typeof document === 'undefined') return text.length * 8;
  if (!_measureCanvas) _measureCanvas = document.createElement('canvas');
  const ctx = _measureCanvas.getContext('2d');
  if (!ctx) return text.length * 8;
  ctx.font = fontCss;
  return ctx.measureText(text).width;
}

/** Textarea `tab-size: 4`：用四空格宽度近似 Tab 占位，供画布宽测量。 */
function lineWidthForTextModeMeasure(line: string, fontCss: string): number {
  return measureTextWidthPx(line.replace(/\t/g, TEXT_TAB_UNIT), fontCss);
}

function lineStartOffsets(value: string): number[] {
  const lines = value.split('\n');
  const offs: number[] = [];
  let o = 0;
  for (let i = 0; i < lines.length; i++) {
    offs.push(o);
    o += lines[i].length + 1;
  }
  return offs;
}

function lineIndexAt(value: string, pos: number): number {
  return value.slice(0, pos).split('\n').length - 1;
}

let _seq = 100;
const uid = () => `n${++_seq}`;

function addSibling(tree: MindTreeNode[], selId: string): [MindTreeNode[], string] {
  const sel = tree.find(n => n.id === selId);
  if (!sel || sel.parentId === null) return addChild(tree, selId);
  const id  = uid();
  const after = maxSubtreeIndex(tree, selId);
  if (after < 0) return addChild(tree, selId);
  return [
    [
      ...tree.slice(0, after + 1),
      { id, label: '', parentId: sel.parentId, collapsed: false },
      ...tree.slice(after + 1),
    ],
    id,
  ];
}
function addChild(tree: MindTreeNode[], parentId: string): [MindTreeNode[], string] {
  const id     = uid();
  const descs  = descendants(tree, parentId);
  const pIdx   = tree.findIndex(n => n.id === parentId);
  const lastIdx = descs.length ? Math.max(...descs.map(d => tree.findIndex(n => n.id === d))) : pIdx;
  return [[...tree.slice(0, lastIdx + 1), { id, label: '', parentId, collapsed: false }, ...tree.slice(lastIdx + 1)], id];
}
/** Drop every selected node and its subtree. The root stays. A node already inside another selected subtree is not removed twice. */
function removeNodes(tree: MindTreeNode[], ids: Iterable<string>): { next: MindTreeNode[]; removed: Set<string> } {
  const wanted = new Set(ids);
  const removed = new Set<string>();
  for (const id of wanted) {
    const node = tree.find((n) => n.id === id);
    if (!node || node.parentId === null) continue;
    let ancestor: string | null = node.parentId;
    let covered = false;
    while (ancestor) {
      if (wanted.has(ancestor)) {
        covered = true;
        break;
      }
      ancestor = tree.find((n) => n.id === ancestor)?.parentId ?? null;
    }
    if (covered) continue;
    removed.add(id);
    for (const desc of descendants(tree, id)) removed.add(desc);
  }
  if (removed.size === 0) return { next: tree, removed };
  return { next: tree.filter((n) => !removed.has(n.id)), removed };
}
const setLabel      = (tree: MindTreeNode[], id: string, label: string) => tree.map(n => n.id === id ? { ...n, label } : n);
const toggleCollapse= (tree: MindTreeNode[], id: string) => tree.map(n => n.id === id ? { ...n, collapsed: !n.collapsed } : n);

/**
 * 根据拖拽位置在已排序的 slotPositions（升序）中确定插入索引。
 * 使用相邻槽位中点作为分界：越过中点才换槽，避免在槽边界抖动。
 */
function calcInsertIdx(slotPositions: number[], dragPos: number): number {
  // 以每个兄弟节点自身的中心位置为热区边界：
  // 拖移中心超过兄弟中心才触发换位，避免等间距时 1px 即触发的过灵敏问题
  if (slotPositions.length === 0) return 0;
  for (let i = 0; i < slotPositions.length; i++) {
    if (dragPos < slotPositions[i]) return i;
  }
  return slotPositions.length;
}

/** 对 parentId 的直接子节点按 newOrder 重排（保持在数组中的相对位置段） */
function reorderSiblings(tree: MindTreeNode[], parentId: string, newOrder: string[]): MindTreeNode[] {
  const siblings  = tree.filter(n => n.parentId === parentId);
  const idxs      = siblings.map(s => tree.findIndex(n => n.id === s.id)).sort((a, b) => a - b);
  const next      = [...tree];
  newOrder.forEach((sid, i) => { next[idxs[i]] = tree.find(n => n.id === sid)!; });
  return next;
}

/**
 * Move `nodeId` (with its whole subtree) under `newParentId` as the last child.
 * Keeps subtree internal order stable in the flat DFS array.
 */
function moveSubtreeToParent(tree: MindTreeNode[], nodeId: string, newParentId: string): MindTreeNode[] {
  const node = tree.find((n) => n.id === nodeId);
  if (!node || node.parentId === null) return tree; // root cannot be re-parented
  if (node.parentId === newParentId) return tree;
  if (nodeId === newParentId) return tree;

  const desc = descendants(tree, nodeId);
  if (desc.includes(newParentId)) return tree; // cannot move into own descendant

  const subtreeIds = new Set<string>([nodeId, ...desc]);
  const subtree = tree
    .filter((n) => subtreeIds.has(n.id))
    .map((n) => (n.id === nodeId ? { ...n, parentId: newParentId } : n));
  const remaining = tree.filter((n) => !subtreeIds.has(n.id));

  const insertAfter = maxSubtreeIndex(remaining, newParentId);
  if (insertAfter < 0) return tree;
  return [...remaining.slice(0, insertAfter + 1), ...subtree, ...remaining.slice(insertAfter + 1)];
}

/**
 * Pick a drop target parent by dragged-node center hit test.
 * Prefers deeper node, then shorter center distance.
 */
function inferDropParentId(
  tree: MindTreeNode[],
  dragNode: Node,
  rfNodes: Node[],
): string | null {
  const dragTreeNode = tree.find((n) => n.id === dragNode.id);
  if (!dragTreeNode || dragTreeNode.parentId === null) return null;

  const forbidden = new Set<string>([dragNode.id, ...descendants(tree, dragNode.id)]);
  const dragW = dragNode.width ?? (dragNode as { measured?: { width?: number } }).measured?.width ?? TASK_W;
  const dragH = dragNode.height ?? (dragNode as { measured?: { height?: number } }).measured?.height ?? TASK_H;
  const cx = dragNode.position.x + dragW / 2;
  const cy = dragNode.position.y + dragH / 2;

  let best: { id: string; depth: number; dist2: number } | null = null;
  for (const n of rfNodes) {
    if (forbidden.has(n.id)) continue;
    const tw = n.width ?? (n as { measured?: { width?: number } }).measured?.width ?? TASK_W;
    const th = n.height ?? (n as { measured?: { height?: number } }).measured?.height ?? TASK_H;
    const left = n.position.x;
    const right = n.position.x + tw;
    const top = n.position.y;
    const bottom = n.position.y + th;
    if (cx < left || cx > right || cy < top || cy > bottom) continue;

    const depth = getDepth(tree, n.id);
    const ncx = n.position.x + tw / 2;
    const ncy = n.position.y + th / 2;
    const dist2 = (ncx - cx) ** 2 + (ncy - cy) ** 2;
    if (!best || depth > best.depth || (depth === best.depth && dist2 < best.dist2)) {
      best = { id: n.id, depth, dist2 };
    }
  }
  return best?.id ?? null;
}

/** 根据布局方向和节点深度，确定兄弟排序应参考的坐标轴 */
function getSortAxis(dir: LayoutDir, depth: number): 'x' | 'y' {
  if (dir === 'LR' || dir === 'RL') return 'y';
  if (dir === 'Text') return 'y'; // Text 模式：所有节点都垂直排列
  return depth <= 1 ? 'x' : 'y'; // TB: 第二级横排用 X，第三级以下纵排用 Y
}

// ─────────────────────────────────────────────────────────────────
// Label parser
// ─────────────────────────────────────────────────────────────────
type LabelToken = { type: 'plain' | 'mention' | 'date'; text: string };
const DATE_TOKEN_PREFIX_RE = /^#\d{4}[/-]\d{2}[/-]\d{2}(?:\s+(?:[01]\d|2[0-3]):[0-5]\d)?/;
function parseLabel(text: string, members: WorkspaceMemberMention[]): LabelToken[] {
  const out: LabelToken[] = [];
  const re = /(@[^@#\s]+(?:\s|$)|#[^@#]+|[^@#]+)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const v = m[1];
    if (!v) continue;
    if (v.startsWith('@')) {
      // 提取 @ 后的名字（去除末尾空格）
      const name = v.slice(1).trimEnd();
      // 只有通过选单插入的成员名才识别为 mention（检查是否在成员列表中）
      // 支持多语言字符的精确匹配
      const isMember = members.some(m => {
        const memberName = (m.name || m.email.split('@')[0]).trim();
        return memberName === name;
      });
      if (isMember) {
        out.push({ type: 'mention', text: v.trimEnd() });
      } else {
        // 不在成员列表中的 @xxx 当作普通文本，不渲染为人名样式
        out.push({ type: 'plain', text: v });
      }
    } else if (v.startsWith('#')) {
      const datePrefix = v.match(DATE_TOKEN_PREFIX_RE)?.[0] ?? '';
      if (datePrefix) {
        out.push({ type: 'date', text: datePrefix.trimEnd() });
        const rest = v.slice(datePrefix.length);
        if (rest) out.push({ type: 'plain', text: rest });
      } else {
        out.push({ type: 'plain', text: v });
      }
    } else {
      out.push({ type: 'plain', text: v });
    }
  }
  return out;
}

/** Map view (non–text-mode) task display: title line; all @ on one line; all # on one line. */
function stackedRichLinesFromTokens(tokens: LabelToken[]): React.ReactNode[] {
  const lines: React.ReactNode[] = [];
  let i = 0;
  while (i < tokens.length && tokens[i].type === 'plain') i++;
  const titleText = tokens
    .slice(0, i)
    .map(t => t.text)
    .join('')
    .replace(/\s+$/u, '');
  if (titleText.trim()) {
    lines.push(
      <span key="mm-line-title" className="mm-node__line mm-node__line--title">
        {titleText.trimEnd()}
      </span>,
    );
  }

  const mentionSpans: React.ReactNode[] = [];
  const dateSpans: React.ReactNode[] = [];
  const orphanChunks: string[] = [];

  while (i < tokens.length) {
    const t = tokens[i];
    if (t.type === 'mention') {
      mentionSpans.push(<span key={`mt-${i}`} className="mm-token-mention">{t.text}</span>);
      i += 1;
    } else if (t.type === 'date') {
      dateSpans.push(<span key={`dt-${i}`} className="mm-token-date">{t.text}</span>);
      i += 1;
    } else {
      if (t.text.trim()) orphanChunks.push(t.text);
      i += 1;
    }
  }

  if (mentionSpans.length > 0) {
    lines.push(
      <span
        key="mm-line-mentions"
        className="mm-node__line mm-node__line--meta-row mm-node__line--mentions-row"
      >
        {mentionSpans}
      </span>,
    );
  }
  if (dateSpans.length > 0) {
    lines.push(
      <span
        key="mm-line-dates"
        className="mm-node__line mm-node__line--meta-row mm-node__line--dates-row"
      >
        {dateSpans}
      </span>,
    );
  }

  const orphan = orphanChunks.join('').replace(/\s+/gu, ' ').trim();
  if (orphan) {
    lines.push(
      <span key="mm-line-tail" className="mm-node__line mm-node__line--tail">
        {orphan}
      </span>,
    );
  }

  return lines;
}

// ─────────────────────────────────────────────────────────────────
// Layout
// ─────────────────────────────────────────────────────────────────
const HANDLE_POS: Record<LayoutDir, { target: Position; source: Position }> = {
  LR: { target: Position.Left,   source: Position.Right  },
  RL: { target: Position.Right,  source: Position.Left   },
  TB: { target: Position.Top,    source: Position.Bottom },
  Text: { target: Position.Top,    source: Position.Bottom },
};

// Node sizes — 与 CSS 固定宽度对应（box-sizing: border-box）。
// 任务 `.mm-node` 为 296px；根 `.mm-node--root` 与清单 `.mm-node--list` 为 224px。
// 连线端点用这个宽度，LR/RL 从左右缘接出，宽了就会停在节点外面。
const TASK_W = 296, TASK_H = 36;
const ROOT_W = 224, LIST_W = 224;
const NODE_W: Record<number, number> = { 0: ROOT_W, 1: LIST_W };
const NODE_H: Record<number, number> = { 0: TASK_H, 1: TASK_H };

// Spacing constants
const LR_V_GAP    = 14;  // vertical gap between sibling subtree blocks (LR/RL)
const LR_H_GAP    = 62;  // horizontal gap between rank columns (LR/RL)
const TB_V_GAP    = 8;   // vertical gap between nodes in the same column (TB)
const TB_H_PAD    = 30;  // horizontal padding between depth-1 columns (TB)
const TB_RANK_GAP = 40;  // vertical gap between root row and depth-1 row (TB)
const TB_TREE_INDENT = 20; // horizontal indent per depth level for tree layout (depth >= 2)
const TB_SOURCE_X_OFFSET = 20; // TB: source anchor x-offset for wider nodes
const TEXT_V_GAP = 4;   // vertical gap between nodes in text mode (smaller spacing)
const TEXT_TREE_INDENT = 20; // horizontal indent per depth level for text mode

function buildEdgeSpec(visible: MindTreeNode[], hidden: Set<string>, dir: LayoutDir): Edge[] {
  return visible
    .filter(n => n.parentId && !hidden.has(n.parentId))
    .map(n => ({
      id: `e-${n.parentId}-${n.id}`,
      source: n.parentId!, target: n.id,
      type: 'mindedge',
      data: { dir },
      style: { stroke: '#C5C9D6', strokeWidth: 1.5 },
    }));
}

function buildNodeSpec(
  visible: MindTreeNode[],
  tree: MindTreeNode[],
  getPos: (id: string) => { cx: number; cy: number },
  tPos: Position, sPos: Position,
  getNodeH: (id: string, depth: number) => number,
): Node[] {
  return visible.map(n => {
    const { cx, cy } = getPos(n.id);
    const d  = getDepth(tree, n.id);
    const nw = NODE_W[d] ?? TASK_W;
    const nh = getNodeH(n.id, d);
    return {
      id: n.id, type: 'mindnode',
      position: { x: cx - nw / 2, y: cy - nh / 2 },
      width: nw, height: nh,
      selected: false, draggable: true,
      data: {
        label: n.label, depth: d,
        collapsed: n.collapsed,
        hasKids:    childIds(tree, n.id).length > 0,
        childCount: tree.filter(x => x.parentId === n.id).length,
        targetPos: tPos, sourcePos: sPos, isEditing: false,
      },
    };
  });
}

// ── LR / RL ──────────────────────────────────────────────────────
function computeLayoutLRRL(
  tree: MindTreeNode[], dir: 'LR' | 'RL',
  tPos: Position, sPos: Position, hidden: Set<string>,
  getNodeH: (id: string, depth: number) => number,
): { nodes: Node[]; edges: Edge[] } {
  const visible = tree.filter(n => !hidden.has(n.id));
  const root = visible.find(n => !n.parentId);
  if (!root) return { nodes: [], edges: [] };

  const V_GAP = LR_V_GAP;
  const H_GAP = LR_H_GAP;

  const shCache = new Map<string, number>();
  function subtreeH(id: string): number {
    if (shCache.has(id)) return shCache.get(id)!;
    const d    = getDepth(tree, id);
    const ownH = getNodeH(id, d);
    const kids = visible.filter(n => n.parentId === id);
    if (!kids.length) { shCache.set(id, ownH); return ownH; }
    const span = kids.reduce((s, k) => s + subtreeH(k.id), 0) + (kids.length - 1) * V_GAP;
    const h = Math.max(ownH, span);
    shCache.set(id, h);
    return h;
  }
  visible.forEach(n => subtreeH(n.id));

  // 根节点固定在画布中心 (0, 0)，子节点从中心向不同方向展开
  function getCX(depth: number): number {
    if (depth === 0) return 0; // 根节点在中心
    let cx = (NODE_W[0] ?? 224) / 2;
    for (let d = 1; d <= depth; d++) {
      cx += (NODE_W[d - 1] ?? TASK_W) / 2 + H_GAP + (NODE_W[d] ?? TASK_W) / 2;
    }
    return dir === 'LR' ? cx : -cx;
  }

  const positions = new Map<string, { cx: number; cy: number }>();
  function place(id: string, cx: number, cy: number) {
    positions.set(id, { cx, cy });
    const kids = visible.filter(n => n.parentId === id);
    if (!kids.length) return;
    const depth  = getDepth(tree, kids[0].id);
    const kidCX  = getCX(depth);
    const totalH = kids.reduce((s, k) => s + subtreeH(k.id), 0) + (kids.length - 1) * V_GAP;
    let curY = cy - totalH / 2;
    for (const kid of kids) {
      const h = subtreeH(kid.id);
      place(kid.id, kidCX, curY + h / 2);
      curY += h + V_GAP;
    }
  }

  place(root.id, 0, 0); // 根节点固定在画布中心

  const nodes = buildNodeSpec(
    visible, tree,
    id => positions.get(id) ?? { cx: 0, cy: 0 },
    tPos, sPos, getNodeH,
  );
  return { nodes, edges: buildEdgeSpec(visible, hidden, dir) };
}

// ── Text ──────────────────────────────────────────────────────
function computeLayoutText(
  tree: MindTreeNode[],
  tPos: Position, sPos: Position, hidden: Set<string>,
  getNodeH: (id: string, depth: number) => number,
): { nodes: Node[]; edges: Edge[] } {
  const visible = tree.filter(n => !hidden.has(n.id));
  const pos     = new Map<string, { cx: number; cy: number }>();

  // 文本模式：所有节点垂直 L 形排列，逐级缩进
  function placeTree(id: string, leftX: number, topY: number): number {
    const d = getDepth(tree, id);
    const h = getNodeH(id, d);
    const w = NODE_W[d] ?? TASK_W;
    // depth 0（根）不缩进，depth 1（清单）缩进 1 级，depth 2（任务）缩进 2 级…
    const indentLevel = d;
    const xOffset = indentLevel * TEXT_TREE_INDENT;
    const cx = leftX + xOffset + w / 2;
    pos.set(id, { cx, cy: topY + h / 2 });

    const kids = visible.filter(n => n.parentId === id);
    if (!kids.length) return h;

    let y = topY + h + TEXT_V_GAP;
    for (const kid of kids) {
      y += placeTree(kid.id, leftX, y) + TEXT_V_GAP;
    }
    return y - topY - TEXT_V_GAP;
  }

  const root = visible.find(n => !n.parentId);
  if (!root) return { nodes: [], edges: [] };

  // 根节点固定在画布中心 (0, 0)
  const rootW  = NODE_W[0] ?? 224;
  const rootH  = getNodeH(root.id, 0);
  pos.set(root.id, { cx: 0, cy: 0 });

  const rootKids = visible.filter(n => n.parentId === root.id);
  if (rootKids.length > 0) {
    const rootLeftX = -rootW / 2; // 根节点左端
    let y = rootH / 2 + TEXT_V_GAP;
    for (const kid of rootKids) {
      y += placeTree(kid.id, rootLeftX, y) + TEXT_V_GAP;
    }
  }

  // Text 模式下，所有节点的 sourcePos 为 Left（连线起点在左端）
  const nodes = buildNodeSpec(visible, tree, id => pos.get(id) ?? { cx: 0, cy: 0 }, tPos, sPos, getNodeH).map(n => {
    return { ...n, data: { ...n.data, sourcePos: Position.Left, isTextMode: true } };
  });

  return { nodes, edges: buildEdgeSpec(visible, hidden, 'Text') };
}

// ── TB ──────────────────────────────────────────────────────
function computeLayoutTB(
  tree: MindTreeNode[], dir: 'TB',
  tPos: Position, sPos: Position, hidden: Set<string>,
  getNodeH: (id: string, depth: number) => number,
): { nodes: Node[]; edges: Edge[] } {
  const visible = tree.filter(n => !hidden.has(n.id));
  const pos     = new Map<string, { cx: number; cy: number }>();

  // 第一级子节点（清单）的列宽：按当前 TB 树形几何规则递归计算右边界，
  // 使清单横向排布能正确考虑其左侧整树宽度。
  function treeWidthForList(id: string): number {
    const listW = NODE_W[1] ?? TASK_W; // 清单节点自身宽度

    // 递归计算某任务子树从 listLeftX=0 起的最右边界
    // 规则：当前节点左端 = 上级节点“下侧接出点” + 固定右偏移
    function subtreeRightBound(nodeId: string, nodeLeftX: number): number {
      const depth = getDepth(tree, nodeId);
      const nodeW = NODE_W[depth] ?? TASK_W;
      let maxRight = nodeLeftX + nodeW;
      const kids = visible.filter(n => n.parentId === nodeId);
      for (const kid of kids) {
        const childLeftX = nodeLeftX + TB_SOURCE_X_OFFSET + TB_TREE_INDENT;
        maxRight = Math.max(maxRight, subtreeRightBound(kid.id, childLeftX));
      }
      return maxRight;
    }

    let maxRight = listW;
    const secondLevelKids = visible.filter(n => n.parentId === id);
    for (const kid of secondLevelKids) {
      const secondLevelLeftX = TB_SOURCE_X_OFFSET + TB_TREE_INDENT;
      maxRight = Math.max(maxRight, subtreeRightBound(kid.id, secondLevelLeftX));
    }
    return maxRight;
  }

  // 第二级及以下：文档式树形布局
  // - depth >= 2：左端 = 上级节点下侧接出点 + 固定右偏移（形成“先下再右”的 L 形）
  function placeTree(id: string, leftX: number, topY: number, parentId: string): number {
    const d = getDepth(tree, id);
    const h = getNodeH(id, d);
    const w = NODE_W[d] ?? TASK_W;
    const parentPos = pos.get(parentId);
    const parentNode = tree.find(n => n.id === parentId);
    const parentDepth = parentNode ? getDepth(tree, parentId) : 1;
    const parentW = NODE_W[parentDepth] ?? TASK_W;
    const parentLeftX = parentPos ? parentPos.cx - parentW / 2 : leftX;
    const parentSourceX = parentLeftX + TB_SOURCE_X_OFFSET;
    const nodeLeftX = parentSourceX + TB_TREE_INDENT;
    const cx = nodeLeftX + w / 2;
    pos.set(id, { cx, cy: topY + h / 2 });

    const kids = visible.filter(n => n.parentId === id);
    if (!kids.length) return h;

    let y = topY + h + TB_V_GAP;
    for (const kid of kids) {
      y += placeTree(kid.id, leftX, y, id) + TB_V_GAP;
    }
    return y - topY - TB_V_GAP;
  }

  const root = visible.find(n => !n.parentId);
  if (!root) return { nodes: [], edges: [] };

  const rootH  = getNodeH(root.id, 0);
  pos.set(root.id, { cx: 0, cy: 0 });

  const listNodes = visible.filter(n => n.parentId === root.id);
  if (listNodes.length > 0) {
    const colWidths = listNodes.map(n => treeWidthForList(n.id));
    const totalW    = colWidths.reduce((s, w) => s + w, 0) + Math.max(0, listNodes.length - 1) * TB_H_PAD;
    const listY = rootH / 2 + TB_RANK_GAP; // 从根节点中心向下
    let curX = -totalW / 2; // 从中心向左开始
    
    for (let i = 0; i < listNodes.length; i++) {
      const listNode = listNodes[i];
      const listNodeLeftX = curX; // 清单左端（所有节点的左对齐基准点）
      const listNodeH = getNodeH(listNode.id, 1);
      const listNodeW_actual = NODE_W[1] ?? TASK_W;
      
      // 第一级子节点（清单）：左端对齐，不缩进（作为基准点）
      pos.set(listNode.id, { cx: listNodeLeftX + listNodeW_actual / 2, cy: listY + listNodeH / 2 });
      
      // 第二级及以下：树形布局，从清单左端开始，逐级缩进
      const secondLevelKids = visible.filter(n => n.parentId === listNode.id);
      if (secondLevelKids.length > 0) {
        let y = listY + listNodeH + TB_V_GAP;
        for (const kid of secondLevelKids) {
          const kidH = placeTree(kid.id, listNodeLeftX, y, listNode.id);
          y += kidH + TB_V_GAP;
        }
      }
      
      curX += colWidths[i] + TB_H_PAD;
    }
  }

  // TB 模式分层锚点：
  // - 第二级（depth=1）：接入 Top，接出 Bottom
  // - 第三级及以下（depth>=2）：接入 Left，接出 Bottom
  const nodes = buildNodeSpec(visible, tree, id => pos.get(id) ?? { cx: 0, cy: 0 }, tPos, sPos, getNodeH).map(n => {
    const depth = (n.data as NodeData)?.depth ?? 0;
    const nextData: NodeData = {
      ...(n.data as NodeData),
      // 根节点保持下侧中心；其余节点跟随 TB 接出点（左起 8px）
      badgeOffsetX: depth === 0 ? undefined : TB_SOURCE_X_OFFSET,
    };
    if (depth >= 2) {
      nextData.targetPos = Position.Left;
      nextData.sourcePos = Position.Bottom;
      return { ...n, data: nextData };
    }
    return { ...n, data: nextData };
  });
  return { nodes, edges: buildEdgeSpec(visible, hidden, dir) };
}

// ── Entry point ───────────────────────────────────────────────────
function computeLayout(
  tree: MindTreeNode[], dir: LayoutDir,
  getNodeH: (id: string, depth: number) => number,
): { nodes: Node[]; edges: Edge[] } {
  const collapsed = new Set(tree.filter(n => n.collapsed).map(n => n.id));
  const hidden    = new Set<string>();
  collapsed.forEach(id => descendants(tree, id).forEach(d => hidden.add(d)));
  const { target: tPos, source: sPos } = HANDLE_POS[dir];
  if (dir === 'TB') return computeLayoutTB(tree, dir, tPos, sPos, hidden, getNodeH);
  if (dir === 'Text') return computeLayoutText(tree, tPos, sPos, hidden, getNodeH);
  return computeLayoutLRRL(tree, dir, tPos, sPos, hidden, getNodeH);
}

/**
 * Rebuild edges from the current tree (same parent links + collapse-hidden rules as `computeLayout`),
 * without moving nodes. Used in freeform when the layout effect is skipped.
 */
function computeEdgesForTree(tree: MindTreeNode[], dir: LayoutDir): Edge[] {
  const collapsed = new Set(tree.filter(n => n.collapsed).map(n => n.id));
  const hidden    = new Set<string>();
  collapsed.forEach(id => descendants(tree, id).forEach(d => hidden.add(d)));
  const visible = tree.filter(n => !hidden.has(n.id));
  return buildEdgeSpec(visible, hidden, dir);
}

// Default height getter — used before any node is measured
function defaultNodeH(_id: string, depth: number): number {
  return NODE_H[depth] ?? TASK_H;
}

function areSetsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) if (!b.has(value)) return false;
  return true;
}

/**
 * How long to keep `pendingSelectionFromClickRef` set after a programmatic selection.
 * React Flow may emit `onSelectionChange` after the current task; a 0ms timeout cleared
 * the guard before those events, allowing stale multi-select to overwrite single-click selection
 * (double blue focus rings in freeform / free layout).
 */
const PENDING_SELECTION_GUARD_MS = 100;

/** Ignore stale `onSelectionChange` for a short window (see `PENDING_SELECTION_GUARD_MS`). */
function armPendingSelectionGuard(
  pendingRef: { current: Set<string> | null },
  timerRef: { current: number | null },
  ids: Set<string>,
) {
  pendingRef.current = ids;
  if (timerRef.current != null) window.clearTimeout(timerRef.current);
  timerRef.current = window.setTimeout(() => {
    pendingRef.current = null;
    timerRef.current = null;
  }, PENDING_SELECTION_GUARD_MS);
}

// ─────────────────────────────────────────────────────────────────
// Global callback registry
// ─────────────────────────────────────────────────────────────────
const CB = {
  onLabelChange:      (_id: string, _label: string) => {},
  onToggleCollapse:   (_id: string) => {},
  setEditingId:       (_id: string | null) => {},
  onNodeHeightChange: (_id: string, _h: number, _epoch?: number) => {},
  members:            [] as WorkspaceMemberMention[],
};

// ─────────────────────────────────────────────────────────────────
// Custom Node
// ─────────────────────────────────────────────────────────────────
interface NodeData extends Record<string, unknown> {
  label: string; depth: number; collapsed: boolean;
  hasKids: boolean; childCount: number;
  targetPos: Position; sourcePos: Position; isEditing: boolean;
  isDropTarget?: boolean;
  badgeOffsetX?: number;
  isTextMode?: boolean;
  /** Bumped on whole-tree replace (load file / AI version); ResizeObserver height CB ignores stale epochs. */
  measureEpoch?: number;
}

function MindNode({ id, data, selected }: NodeProps) {
  const d      = data as NodeData;
  const isTask = d.depth >= 2;

  const [draft,       setDraft]       = useState(d.label);
  const [mention,     setMention]     = useState<{ start: number; query: string } | null>(null);
  const [datePick,    setDatePick]    = useState<boolean>(false);
  const [datePickerFocused, setDatePickerFocused] = useState(false);
  const [dateAnchorStart, setDateAnchorStart] = useState<number | null>(null);
  const [mentionIdx,  setMentionIdx]  = useState(0);
  // Portal dropdown position (fixed, screen coords)
  const [portalStyle, setPortalStyle] = useState<React.CSSProperties>({});

  const inputRef       = useRef<HTMLTextAreaElement>(null);
  const blurTimer      = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isComposing    = useRef(false);
  const mentionListRef = useRef<HTMLDivElement>(null);
  const dateInputRef   = useRef<HTMLInputElement>(null);
  const nodeRef        = useRef<HTMLDivElement>(null);
  /** Last `.mm-node__body` height while in read mode — used so edit textarea starts at the same height. */
  const cachedReadBodyHeightPxRef = useRef<number | null>(null);

  // Report actual rendered height to parent via CB so layout can adapt
  const measureEpoch = d.measureEpoch ?? 0;
  useEffect(() => {
    const el = nodeRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const h = el.offsetHeight;
      if (h > 0) CB.onNodeHeightChange(id, h, measureEpoch);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [id, measureEpoch]);

  // While reading, keep cached body height fresh (label / layout / fonts) for edit handoff without jump.
  useEffect(() => {
    if (d.isEditing) return;
    const node = nodeRef.current;
    if (!node) return;
    const body = node.querySelector<HTMLElement>('.mm-node__body');
    if (!body) return;
    const sync = () => {
      cachedReadBodyHeightPxRef.current = Math.round(body.getBoundingClientRect().height);
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(body);
    return () => ro.disconnect();
  }, [d.isEditing, d.label, d.depth, d.isTextMode, id]);

  const clearBlurTimer = () => {
    if (blurTimer.current) { clearTimeout(blurTimer.current); blurTimer.current = null; }
  };

  // Update portal position from caret
  const updatePortalPos = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    setPortalStyle(getCaretPortalStyle(el));
  }, []);

  // Auto-focus on editing start
  useEffect(() => {
    if (!d.isEditing) { setDraft(d.label); return; }
    setDraft(d.label);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }));
  }, [d.isEditing]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!d.isEditing) setDraft(d.label); }, [d.label, d.isEditing]);

  // Auto-resize textarea to match content (WYSIWYG); floor = read-mode body height to avoid edit flash.
  const syncTextareaHeight = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const floor = cachedReadBodyHeightPxRef.current;
    el.style.height = 'auto';
    const sh = el.scrollHeight;
    const next =
      floor != null && floor > 0 && d.isEditing ? Math.max(sh, floor) : sh;
    el.style.height = `${next}px`;
    if (floor != null && floor > 0 && d.isEditing) {
      el.style.minHeight = `${floor}px`;
    }
  }, [d.isEditing]);

  useLayoutEffect(() => {
    if (!d.isEditing) return;
    syncTextareaHeight();
    const idr = requestAnimationFrame(() => syncTextareaHeight());
    return () => cancelAnimationFrame(idr);
  }, [d.isEditing, syncTextareaHeight]);

  useEffect(() => {
    if (d.isEditing) syncTextareaHeight();
  }, [draft, d.isEditing, syncTextareaHeight]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val    = e.target.value;
    const cursor = e.target.selectionStart ?? val.length;
    setDraft(val);
    if (!isTask) return;
    // During IME composition selectionStart is unreliable → skip anchor detection
    // to avoid accidentally closing the dropdown mid-composition
    if ((e.nativeEvent as InputEvent).isComposing) return;

    const nativeEvt = e.nativeEvent as InputEvent;
    const inputChar = nativeEvt.data ?? '';
    const mentionTyped = nativeEvt.inputType === 'insertText' && (inputChar === '@' || inputChar === '＠');
    const hashTyped = nativeEvt.inputType === 'insertText' && (inputChar === '#' || inputChar === '＃');
    const plainTypingWhileDateOpen =
      datePick
      && nativeEvt.inputType?.startsWith('insert')
      && !hashTyped;

    let ma = mention || mentionTyped ? findMentionAnchor(val, cursor) : null;
    // @ 后继续输入若无任何成员匹配，则 @ 及后续文字当作普通文本，不识别为提及
    if (ma && ma.query.trim() !== '') {
      const q = ma.query.toLowerCase();
      const hasMatch = CB.members.some(m => {
        const text = (m.name || m.email).toLowerCase();
        let qi = 0;
        for (let i = 0; i < text.length && qi < q.length; i++) {
          if (text[i] === q[qi]) qi++;
        }
        return qi === q.length;
      });
      if (!hasMatch) ma = null;
    }
    const da = !ma && hashTyped ? findDateAnchor(val, cursor) : null;
    setMention(ma);
    setDatePick(plainTypingWhileDateOpen ? false : !!da);
    setDateAnchorStart(da ? da.start : null);
    if (plainTypingWhileDateOpen || da) setDatePickerFocused(false);
    if (ma || da) updatePortalPos();
  };

  const commit = useCallback(() => {
    clearBlurTimer();
    const text = draft.replace(/\n+/g, ' ').trim();
    CB.onLabelChange(id, text || d.label || 'New node');
    CB.setEditingId(null);
    setMention(null); setDatePick(false);
  }, [draft, d.label, id]); // eslint-disable-line react-hooks/exhaustive-deps

  const insertMember = (m: WorkspaceMemberMention) => {
    if (!mention) return;
    clearBlurTimer();
    const name   = m.name || m.email.split('@')[0];
    const rawBefore = draft.slice(0, mention.start);
    const before = rawBefore && !/\s$/.test(rawBefore) ? `${rawBefore} ` : rawBefore;
    const after  = draft.slice(mention.start + 1 + mention.query.length);
    setDraft(`${before}@${name} ${after}`);
    setMention(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const insertDate = (fmt: string) => {
    clearBlurTimer();
    const start = dateAnchorStart ?? draft.lastIndexOf('#');
    if (start < 0) return;
    const beforeRaw = draft.slice(0, start);
    const before = withLeadingSpaceForTokenPrefix(beforeRaw);
    const after = draft.slice(start + 1).replace(/^[ \t]+/, '');
    setDraft(`${before}#${fmt} ${after}`);
    setDatePick(false);
    setDateAnchorStart(null);
    const nextCaret = (before + `#${fmt} `).length;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(nextCaret, nextCaret);
    });
  };

  // Reset selection when mention query changes
  useEffect(() => { setMentionIdx(0); }, [mention?.query]);

  // Scroll selected item into view
  useEffect(() => {
    const list = mentionListRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>('.mm-dropdown-item--active');
    active?.scrollIntoView({ block: 'nearest' });
  }, [mentionIdx]);

  const filteredMembers = useMemo(() => {
    if (!mention) return [];
    if (!mention.query.trim()) return CB.members;
    const q = mention.query.toLowerCase();
    return CB.members.filter(m => {
      const text = (m.name || m.email).toLowerCase();
      // Fuzzy: all chars of q appear in text in order
      let qi = 0;
      for (let i = 0; i < text.length && qi < q.length; i++) {
        if (text[i] === q[qi]) qi++;
      }
      return qi === q.length;
    });
  }, [mention]);
  useEffect(() => {
    setMentionIdx((idx) => {
      if (filteredMembers.length <= 0) return 0;
      return Math.min(Math.max(idx, 0), filteredMembers.length - 1);
    });
  }, [filteredMembers.length]);

  const labelTokens = useMemo(() => parseLabel(d.label, CB.members), [d.label, CB.members]);

  const cls = ['mm-node',
    selected ? 'mm-node--selected' : '',
    d.isDropTarget ? 'mm-node--drop-target' : '',
    d.depth === 0 ? 'mm-node--root' : d.depth === 1 ? 'mm-node--list' : 'mm-node--task',
    d.isTextMode ? 'mm-node--text-mode' : '',
  ].filter(Boolean).join(' ');

  return (
    <div ref={nodeRef} className={cls}>
      {d.depth > 0 && <Handle type="target" position={d.targetPos} className="mm-handle" />}

      {/* 内容区：flex:1，独立 overflow:hidden 防文字超出 */}
      <div className="mm-node__body">
      {d.isEditing ? (
        <div className="mm-node__edit-wrap nodrag" onMouseDown={e => e.stopPropagation()}>
          <textarea
            ref={inputRef}
            className="mm-node__input nodrag nowheel"
            value={draft}
            rows={1}
            placeholder={isTask ? '@person  #due' : d.depth === 1 ? 'Section name' : 'Title'}
            onChange={handleChange}
            onBlur={() => {
              blurTimer.current = setTimeout(() => {
                if (mention !== null || datePick) return;
                setMention(null);
                setDatePick(false);
                commit();
              }, 180);
            }}
            onCompositionStart={() => { isComposing.current = true; }}
            onCompositionEnd={() => { isComposing.current = false; }}
            onKeyDown={e => {
              e.stopPropagation();
              if (isComposing.current) return;

              if (mention !== null) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setMentionIdx(i => {
                    if (filteredMembers.length <= 0) return 0;
                    return (i + 1 + filteredMembers.length) % filteredMembers.length;
                  });
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setMentionIdx(i => {
                    if (filteredMembers.length <= 0) return 0;
                    return (i - 1 + filteredMembers.length) % filteredMembers.length;
                  });
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filteredMembers.length > 0) {
                    insertMember(filteredMembers[Math.min(mentionIdx, filteredMembers.length - 1)]);
                  }
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  clearBlurTimer();
                  setMention(null);
                  return;
                }
              }

              if (datePick) {
                if (
                  !datePickerFocused
                  && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Enter')
                ) {
                  e.preventDefault();
                  dateInputRef.current?.focus();
                  return;
                }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                  e.preventDefault();
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setDatePick(false);
                  setDateAnchorStart(null);
                  setDatePickerFocused(false);
                  return;
                }
                setDatePick(false);
                setDateAnchorStart(null);
                setDatePickerFocused(false);
              }

              if (e.key === 'Escape') {
                e.preventDefault();
                clearBlurTimer();
                setMention(null); setDatePick(false);
                CB.setEditingId(null);
              }
              // Enter without Shift = commit (no newline in label)
              if (e.key === 'Enter' && !e.shiftKey && !mention && !datePick) {
                e.preventDefault();
                commit();
              }
            }}
          />

          {/* @mention portal dropdown */}
          {mention !== null && createPortal(
            <MentionPicker
              members={filteredMembers}
              activeIndex={mentionIdx}
              style={portalStyle}
              listRef={mentionListRef}
              onHover={setMentionIdx}
              onSelect={(m) => {
                clearBlurTimer();
                insertMember(m);
              }}
            />,
            fullscreenSafePortalRoot()
          )}

          {/* # date picker portal */}
          {datePick && createPortal(
            <DatePicker
              style={portalStyle}
              inputRef={dateInputRef}
              defaultValue={defaultDatetime()}
              onInputFocus={() => {
                clearBlurTimer();
                setDatePickerFocused(true);
              }}
              autoFocusInput={false}
              onConfirm={(value) => {
                clearBlurTimer();
                setDatePickerFocused(false);
                insertDate(formatDatetimeForToken(value));
              }}
              onCancel={() => {
                clearBlurTimer();
                setDatePick(false);
                setDateAnchorStart(null);
                setDatePickerFocused(false);
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
            />,
            fullscreenSafePortalRoot()
          )}
        </div>
      ) : (
        <div className="mm-node__display" onDoubleClick={() => CB.setEditingId(id)}>
          {/* Text 模式：内联 token（原样）。地图模式任务：标题一行，各 @ / # 单独一行。根/清单：纯文本 */}
          {(isTask || d.isTextMode) ? (
            isTask && !d.isTextMode ? (
              <span className="mm-node__rich mm-node__rich--stack">
                {d.label
                  ? stackedRichLinesFromTokens(labelTokens)
                  : <em className="mm-node__placeholder">Double-click to edit</em>}
              </span>
            ) : (
              <span className="mm-node__rich">
                {d.label
                  ? labelTokens.map((t, i) =>
                      t.type === 'mention' ? <span key={i} className="mm-token-mention">{t.text}</span>
                      : t.type === 'date'  ? <span key={i} className="mm-token-date">{t.text}</span>
                      :                      <span key={i}>{t.text}</span>
                    )
                  : <em className="mm-node__placeholder">Double-click to edit</em>}
              </span>
            )
          ) : (
            <span className="mm-node__label">
              {d.label || <em className="mm-node__placeholder">Double-click to edit</em>}
            </span>
          )}
        </div>
      )}
      </div>{/* end mm-node__body */}

      {/* 折叠/展开徽标：绝对定位在连线起点（sourcePos 方向的边缘中点），显示子节点数量 */}
      {d.hasKids && (
        <button
          className={`mm-node__badge${d.collapsed ? ' mm-node__badge--collapsed' : ''}`}
          data-pos={d.sourcePos}
          style={d.badgeOffsetX != null
            ? ({ ['--mm-badge-offset-x' as any]: `${d.badgeOffsetX}px` } as React.CSSProperties)
            : undefined}
          title={d.collapsed ? 'Expand' : 'Collapse'}
          onMouseDown={e => e.stopPropagation()}
          onClick={e => { e.stopPropagation(); CB.onToggleCollapse(id); }}
        >
          {d.childCount}
        </button>
      )}
      <Handle type="source" position={d.sourcePos} className="mm-handle" />
    </div>
  );
}

const nodeTypes: NodeTypes = { mindnode: MindNode };

// ─────────────────────────────────────────────────────────────────
// Custom Edge — 直接从节点位置/尺寸计算端点，绕过 handle DOM 测量
// 彻底消除因 handle getBoundingClientRect 偏差导致的"回头"问题
// ─────────────────────────────────────────────────────────────────
function MindEdge({ id, source, target, data, style }: EdgeProps) {
  const dir = (data?.dir as LayoutDir) ?? 'LR';

  const sourceNode = useStore(s => s.nodeLookup.get(source));
  const targetNode = useStore(s => s.nodeLookup.get(target));
  if (!sourceNode || !targetNode) return null;

  // internals.positionAbsolute 是经过父节点偏移后的绝对坐标（支持嵌套）
  const sp = (sourceNode as any).internals?.positionAbsolute ?? sourceNode.position;
  const tp = (targetNode as any).internals?.positionAbsolute ?? targetNode.position;
  const sW = sourceNode.width  ?? TASK_W;
  // Prefer explicit height (from our layout) over stale measured.height
  const sH = sourceNode.height ?? (sourceNode as any).measured?.height ?? TASK_H;
  const tW = targetNode.width  ?? TASK_W;
  const tH = targetNode.height ?? (targetNode as any).measured?.height ?? TASK_H;

  // 根据布局方向计算连线起终点
  const sourceDepth = (sourceNode.data as NodeData)?.depth ?? 0;
  const targetDepth = (targetNode.data as NodeData)?.depth ?? 0;
  // Text 模式下始终使用 L 形连线；TB 在“接入左侧”的树形段（targetDepth>=2）使用折线
  const isTreeLayout = dir === 'Text' || (dir === 'TB' && targetDepth >= 2);

  let edgePath: string;

  if (isTreeLayout) {
    if (dir === 'Text') {
      const sx = sp.x;
      const sy = sp.y + sH;
      const tx = tp.x;
      const ty = tp.y + tH / 2;
      edgePath = roundedOrthogonalPath(sx, sy, tx, ty, 8);
    } else {
      // TB 树形段：根节点保持下侧中心；其余父节点从下侧左起 8px 接出
      const sx = sourceDepth === 0 ? sp.x + sW / 2 : sp.x + TB_SOURCE_X_OFFSET;
      const sy = sp.y + sH;
      const tx = tp.x;
      const ty = tp.y + tH / 2;
      edgePath = roundedOrthogonalPath(sx, sy, tx, ty, 8);
    }
  } else {
    // LR/RL 或 TB 第一级：使用贝塞尔曲线
    let sx: number, sy: number, tx: number, ty: number;
    let c1x: number, c1y: number, c2x: number, c2y: number;

    if (dir === 'LR') {
      sx = sp.x + sW; sy = sp.y + sH / 2;
      tx = tp.x;      ty = tp.y + tH / 2;
      const cp = (tx - sx) / 2;
      c1x = sx + cp; c1y = sy;
      c2x = tx - cp; c2y = ty;
    } else if (dir === 'RL') {
      sx = sp.x;      sy = sp.y + sH / 2;
      tx = tp.x + tW; ty = tp.y + tH / 2;
      const cp = (sx - tx) / 2;
      c1x = sx - cp; c1y = sy;
      c2x = tx + cp; c2y = ty;
    } else { // TB
      // Top-Bottom: 根节点保持下侧中心 -> child top-center
      sx = sourceDepth === 0 ? sp.x + sW / 2 : sp.x + TB_SOURCE_X_OFFSET; sy = sp.y + sH;
      tx = tp.x + tW / 2; ty = tp.y;
      const cp = (ty - sy) / 2;
      c1x = sx; c1y = sy + cp;
      c2x = tx; c2y = ty - cp;
    }
    edgePath = `M ${sx} ${sy} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${tx} ${ty}`;
  }

  return <BaseEdge id={id} path={edgePath} style={style as React.CSSProperties} />;
}

const edgeTypes: EdgeTypes = { mindedge: MindEdge };

// ─────────────────────────────────────────────────────────────────
// Map layout directions: same icon as header Work Map (ApartmentOutlined), rotated.
// ─────────────────────────────────────────────────────────────────
const MAP_DIR_OPTIONS: {
  value: 'LR' | 'TB' | 'RL';
  iconRotateDeg: number;
  title: string;
  ariaLabel: string;
}[] = [
  { value: 'LR', iconRotateDeg: -90, title: 'Left to right', ariaLabel: 'Left to right layout' },
  { value: 'TB', iconRotateDeg: 0, title: 'Top to bottom', ariaLabel: 'Top to bottom layout' },
  { value: 'RL', iconRotateDeg: 90, title: 'Right to left', ariaLabel: 'Right to left layout' },
];

// ── Zoom ruler: hooks require <ReactFlow>; UI is portaled into `#mm-zoom-toolbar-slot` (left of LR/TB/RL group). ──
const SNAP_LEVELS = [1.5, 1.25, 1.0, 0.8, 0.6] as const;
const ZOOM_MIN = 0.6,
  ZOOM_MAX = 1.5,
  ZOOM_RANGE = ZOOM_MAX - ZOOM_MIN;
const MM_ZOOM_TOOLBAR_SLOT_ID = 'mm-zoom-toolbar-slot';

function ZoomRuler() {
  const { zoom } = useViewport();
  const { zoomTo } = useReactFlow();
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const toFrac = (z: number) => (Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z)) - ZOOM_MIN) / ZOOM_RANGE;
  const toZoom = (f: number) => ZOOM_MIN + Math.max(0, Math.min(1, f)) * ZOOM_RANGE;

  const stepUp = () => {
    const next = [...SNAP_LEVELS].sort((a, b) => a - b).find((l) => l > zoom + 0.01);
    if (next) zoomTo(next, { duration: 220 });
  };
  const stepDown = () => {
    const next = [...SNAP_LEVELS].sort((a, b) => b - a).find((l) => l < zoom - 0.01);
    if (next) zoomTo(next, { duration: 220 });
  };

  const applyFromEvent = (clientX: number) => {
    if (!trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    zoomTo(toZoom(frac), { duration: 0 });
  };

  const onTrackMouseDown = (e: ReactMouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    applyFromEvent(e.clientX);
    const onMove = (ev: MouseEvent) => {
      if (dragging.current) applyFromEvent(ev.clientX);
    };
    const onUp = () => {
      dragging.current = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleFrac = toFrac(zoom);

  return (
    <div className="mm-zoom-ruler mm-zoom-ruler--toolbar">
      <button type="button" className="mm-zoom-btn" onClick={stepDown} disabled={zoom <= ZOOM_MIN + 0.01} title="Zoom out">
        －
      </button>

      <div className="mm-zoom-track" ref={trackRef} onMouseDown={onTrackMouseDown}>
        <div className="mm-zoom-track-line" />

        {SNAP_LEVELS.map((level) => {
          const frac = toFrac(level);
          const active = Math.abs(zoom - level) < 0.02;
          return (
            <div
              key={level}
              className={`mm-zoom-tick${active ? ' active' : ''}`}
              style={{ left: `${frac * 100}%` }}
              onMouseDown={(e) => {
                e.stopPropagation();
                zoomTo(level, { duration: 220 });
              }}
            >
              <div className="mm-zoom-tick-dot" />
            </div>
          );
        })}

        <div className="mm-zoom-handle" style={{ left: `${handleFrac * 100}%` }} onMouseDown={onTrackMouseDown} />
      </div>

      <button type="button" className="mm-zoom-btn" onClick={stepUp} disabled={zoom >= ZOOM_MAX - 0.01} title="Zoom in">
        ＋
      </button>

      <div className="mm-zoom-pct" aria-live="polite">
        <span className="mm-zoom-pct__digits">{Math.min(999, Math.max(0, Math.round(zoom * 100)))}</span>
        <span className="mm-zoom-pct__suffix">%</span>
      </div>
    </div>
  );
}

function ZoomRulerToolbarPortal({ active }: { active: boolean }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!active) {
      setNode(null);
      return;
    }
    const el = document.getElementById(MM_ZOOM_TOOLBAR_SLOT_ID);
    setNode(el);
  }, [active]);
  if (!active || !node) return null;
  return createPortal(<ZoomRuler />, node);
}

// ─────────────────────────────────────────────────────────────────
// Default tree
// ─────────────────────────────────────────────────────────────────
const DEFAULT_TREE: MindTreeNode[] = [
  { id: 'root', label: '',         parentId: null,   collapsed: false },
  { id: 'l1',   label: 'Section 1', parentId: 'root', collapsed: false },
  { id: 'l2',   label: 'Section 2', parentId: 'root', collapsed: false },
  { id: 't1',   label: 'Task 1',   parentId: 'l1',   collapsed: false },
  { id: 't2',   label: 'Task 2',   parentId: 'l1',   collapsed: false },
];
const { nodes: initNodesComputed, edges: initEdges } = computeLayout(DEFAULT_TREE, 'LR', defaultNodeH);
const initNodes = initNodesComputed.map((n) => ({
  ...n,
  data: { ...(n.data as NodeData), measureEpoch: 0 },
}));

// ─────────────────────────────────────────────────────────────────
// Main Component
// ─────────────────────────────────────────────────────────────────
export function MindMapEditorPage({
  mindMapId,
  embedded = false,
  onBack,
  titleOverride,
  projectWbs,
}: MindMapEditorPageProps = {}) {
  const { session, workMapAiEnabled } = useWorkspace();
  const { id: routeId } = useParams<{ id: string }>();
  const id = mindMapId ?? routeId;
  const navigate = useNavigate();
  const projectWbsRef = useRef(projectWbs);
  projectWbsRef.current = projectWbs;

  const [mindMap,      setMindMap]      = useState<WorkmapMindMap | null>(null);
  const [loading,      setLoading]      = useState(true);
  const [dir,          setDir]          = useState<LayoutDir>('TB');
  const [tree,         setTree]         = useState<MindTreeNode[]>(DEFAULT_TREE);
  const [selectedId,   setSelectedId]   = useState<string>('root'); // 主选中节点（用于向后兼容）
  const [selectedIds,  setSelectedIds]  = useState<Set<string>>(new Set(['root'])); // 多选节点集合
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [rightPanning, setRightPanning] = useState(false);
  const [editingId,    setEditingId]    = useState<string | null>(null);
  const [layoutVersion,setLayoutVersion]= useState(0);
  const [clipboard,    setClipboard]    = useState<MindTreeNode[] | null>(null);
  const [showSearch,   setShowSearch]   = useState(false);
  const [searchTerm,   setSearchTerm]   = useState('');
  const [showShortcuts,setShowShortcuts]= useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [layoutMode,   setLayoutMode]   = useState<'free' | 'auto'>('auto');
  const lastMapDirRef  = useRef<'LR' | 'TB' | 'RL'>('TB');
  // Text 模式文本编辑器
  const [textContent,  setTextContent]  = useState<string>('');
  const textEditorRef  = useRef<HTMLTextAreaElement>(null);
  const [textMention, setTextMention] = useState<{ start: number; query: string } | null>(null);
  const [textMentionIdx, setTextMentionIdx] = useState(0);
  const [textDatePick, setTextDatePick] = useState<boolean>(false);
  const [textDateAnchorStart, setTextDateAnchorStart] = useState<number | null>(null);
  const [textDatePickerFocused, setTextDatePickerFocused] = useState(false);
  const textDateInputRef = useRef<HTMLInputElement>(null);
  const textMentionListRef = useRef<HTMLDivElement>(null);
  const [textPortalStyle, setTextPortalStyle] = useState<React.CSSProperties>({});
  const textDecorationRef = useRef<HTMLDivElement>(null);
  const textEditorContainerRef = useRef<HTMLDivElement>(null);
  /** Text 模式：唯一滚动视口（与 textarea 内滚二选一；现为外层滚 + textarea overflow:hidden） */
  const textScrollRef = useRef<HTMLDivElement>(null);
  const [textPaintMetrics, setTextPaintMetrics] = useState({
    fontCss: 'normal 400 16px ui-monospace, Menlo, Monaco, Consolas, monospace',
    stepPx: 38.4,
    rowPx: 28.8,
  });
  const [textDecoPad, setTextDecoPad] = useState({ top: 24, left: 44, right: 24, bottom: 24 });
  /** 装饰 SVG 画布尺寸（与 textarea 共享同一滚动坐标系） */
  const [decoViewport, setDecoViewport] = useState({ sw: 800, sh: 600 });

  /** AI assistant (replaces minimap): dock + right rail; thread persisted in DB (`workmap.mind_map_ai_*`). */
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [aiDraft, setAiDraft] = useState('');
  const [aiThread, setAiThread] = useState<MindMapAiThread>({ mindMapId: '', updatedAt: '', turns: [] });
  const [aiBusy, setAiBusy] = useState(false);
  const [aiPanelError, setAiPanelError] = useState<string | null>(null);
  const aiSubmitterName = useMemo(() => {
    const md = (session.user.user_metadata ?? {}) as Record<string, unknown>;
    const candidates = [md.full_name, md.name, md.display_name, session.user.email?.split('@')[0]];
    for (const value of candidates) {
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return 'User';
  }, [session.user.user_metadata, session.user.email]);

  const syncTextDecoFromTextarea = useCallback(() => {
    if (dir !== 'Text') return;
    const ta = textEditorRef.current;
    const wrap = textEditorContainerRef.current;
    const scrollHost = textScrollRef.current;
    if (!ta || !wrap) return;
    const cs = getComputedStyle(ta);
    const fontCss = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const fs = parseFloat(cs.fontSize) || 16;
    const lhRaw = cs.lineHeight;
    let rowPx: number;
    if (lhRaw.endsWith('px')) rowPx = parseFloat(lhRaw);
    else rowPx = fs * (parseFloat(lhRaw) || 1.8);
    rowPx = Math.max(12, rowPx);
    const stepPx = Math.max(8, measureTextWidthPx(TEXT_TAB_UNIT, fontCss));
    setTextPaintMetrics({ fontCss, stepPx, rowPx });
    const padT = parseFloat(cs.paddingTop) || 0;
    const padL = parseFloat(cs.paddingLeft) || 0;
    const padR = parseFloat(cs.paddingRight) || 0;
    const padB = parseFloat(cs.paddingBottom) || 0;
    setTextDecoPad({ top: padT, left: padL, right: padR, bottom: padB });
    const lines = (ta.value ?? '').split('\n');
    const numLines = Math.max(1, lines.length);
    const geoMinH = Math.ceil(padT + padB + numLines * rowPx);
    let maxLineTextW = 0;
    for (const line of lines) {
      maxLineTextW = Math.max(maxLineTextW, lineWidthForTextModeMeasure(line, fontCss));
    }
    const contentBoxW = padL + maxLineTextW + padR;
    /** 视口尺寸取自滚动盒/容器，避免 textarea 与 inner 同环时 client 尺寸锁死 */
    const vw = Math.max(
      32,
      scrollHost?.clientWidth ?? 0,
      wrap.clientWidth ?? 0,
    );
    const vh = Math.max(32, scrollHost?.clientHeight ?? 0, wrap.clientHeight ?? 0);
    const swBase = Math.max(vw, contentBoxW);
    const shBase = Math.max(vh, geoMinH);
    // Ensure actual overflow when content exceeds viewport; avoid equal-size edge case on some browsers.
    const sw = Math.ceil(contentBoxW > vw ? swBase + 1 : swBase);
    const sh = Math.ceil(geoMinH > vh ? shBase + 1 : shBase);
    setDecoViewport({ sw, sh });
    wrap.style.setProperty('--mm-text-indent-step', `${stepPx}px`);
  }, [dir]);

  useLayoutEffect(() => {
    if (dir !== 'Text' || loading) return;
    const ta = textEditorRef.current;
    const scrollHost = textScrollRef.current;
    const wrap = textEditorContainerRef.current;
    if (!ta) return;
    syncTextDecoFromTextarea();
    const ro = new ResizeObserver(() => syncTextDecoFromTextarea());
    ro.observe(ta);
    if (scrollHost) ro.observe(scrollHost);
    if (wrap) ro.observe(wrap);
    let raf1 = 0;
    let raf2 = 0;
    let raf3 = 0;
    raf1 = requestAnimationFrame(() => {
      syncTextDecoFromTextarea();
      raf2 = requestAnimationFrame(() => {
        syncTextDecoFromTextarea();
        raf3 = requestAnimationFrame(() => syncTextDecoFromTextarea());
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      cancelAnimationFrame(raf3);
      ro.disconnect();
    };
  }, [dir, id, textContent, loading, mindMap?.id, syncTextDecoFromTextarea]);

  useEffect(() => {
    if (dir !== 'Text') return;
    const host = textScrollRef.current;
    if (!host) return;
    host.scrollTop = 0;
    host.scrollLeft = 0;
  }, [id, dir]);

  useEffect(() => { setTextMentionIdx(0); }, [textMention?.query]);

  useEffect(() => {
    const list = textMentionListRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>('.mm-dropdown-item--active');
    active?.scrollIntoView({ block: 'nearest' });
  }, [textMentionIdx]);

  const textFilteredMembers = useMemo(() => {
    if (!textMention) return [];
    if (!textMention.query.trim()) return CB.members;
    const q = textMention.query.toLowerCase();
    return CB.members.filter(m => {
      const text = (m.name || m.email).toLowerCase();
      let qi = 0;
      for (let i = 0; i < text.length && qi < q.length; i++) {
        if (text[i] === q[qi]) qi++;
      }
      return qi === q.length;
    });
  }, [textMention]);
  useEffect(() => {
    setTextMentionIdx((idx) => {
      if (textFilteredMembers.length <= 0) return 0;
      return Math.min(Math.max(idx, 0), textFilteredMembers.length - 1);
    });
  }, [textFilteredMembers.length]);

  // Text 模式：装饰 SVG 与 textarea scrollWidth/scrollHeight 同坐标系；圆点按 padding + 行距 + depth×stepPx；随滚动平移
  const textDecorationSvg = useMemo(() => {
    const empty = {
      viewBox: '0 0 1 1',
      width: 1,
      height: 1,
      padLForGuide: 0,
      dots: [] as Array<{ cx: number; cy: number }>,
      paths: [] as string[],
      rootDot: null as { cx: number; cy: number } | null,
    };
    if (dir !== 'Text') return empty;

    const lines = textContent.split('\n');
    const { fontCss, stepPx, rowPx } = textPaintMetrics;
    const { top: padT, left: padL } = textDecoPad;
    const { sw, sh } = decoViewport;
    const dotRadius = 4;

    const lineCy = (lineIdx: number) => padT + (lineIdx + 0.5) * rowPx;

    const rootLine = lines[0] ?? '';
    const rootLeadW = measureTextWidthPx(outlineLeadingWhitespace(rootLine), fontCss);
    const rootContentX = padL + rootLeadW;
    const firstIndentDotCx = padL + 0.5 * stepPx;
    const rootCxGrid = firstIndentDotCx - stepPx;
    const rootCxFromText = rootContentX - TEXT_DECO_ROOT_GAP;
    const rootCxBase = Math.min(rootCxFromText, rootCxGrid);
    /** Final root X; all deeper dots use `rootCx + depth * stepPx` so horizontal gaps stay `stepPx`. */
    const rootCx = Math.max(
      dotRadius + 1,
      Math.min(rootCxFromText + TEXT_DECO_ROOT_NUDGE_RIGHT, rootCxBase + TEXT_DECO_ROOT_NUDGE_RIGHT),
    );
    const rootCy = lineCy(0);
    const rootDot = { cx: rootCx, cy: rootCy };

    const dots: Array<{ cx: number; cy: number }> = [];
    const paths: string[] = [];

    for (let idx = 1; idx < lines.length; idx++) {
      const line = lines[idx];
      const depth = outlineIndentLevel(line);
      const cx = textDecoDotCxFromRoot(rootCx, padL, stepPx, depth);
      const cy = lineCy(idx);
      dots.push({ cx, cy });

      let parentIdx = -1;
      for (let i = idx - 1; i >= 0; i--) {
        const prevDepth = i === 0 ? -1 : outlineIndentLevel(lines[i]);
        if (prevDepth < depth) {
          parentIdx = i;
          break;
        }
      }

      if (parentIdx >= 0) {
        let pcx: number;
        let pcy: number;
        if (parentIdx === 0) {
          pcx = rootDot.cx;
          pcy = rootDot.cy;
        } else {
          const pd = outlineIndentLevel(lines[parentIdx]);
          pcx = textDecoDotCxFromRoot(rootCx, padL, stepPx, pd);
          pcy = lineCy(parentIdx);
        }
        paths.push(roundedOrthogonalPath(pcx, pcy, cx, cy, 7));
      }
    }

    return {
      viewBox: `0 0 ${sw} ${sh}`,
      width: sw,
      height: sh,
      padLForGuide: padL,
      dots,
      paths,
      rootDot,
    };
  }, [textContent, dir, textPaintMetrics, textDecoPad, decoViewport]);

  const [rfNodes, setRfNodes, onRfNodesChange] = useNodesState<Node>(initNodes);
  const [rfEdges, setRfEdges, onRfEdgesChange] = useEdgesState<Edge>(initEdges);

  const reactFlowInstance = useReactFlow();
  const containerRef  = useRef<HTMLDivElement>(null);
  const unbindHistorySwipe = useRef<(() => void) | null>(null);
  const setFlowCanvas = useCallback((node: HTMLDivElement | null) => {
    unbindHistorySwipe.current?.();
    unbindHistorySwipe.current = node ? bindHistorySwipeBlock(node) : null;
  }, []);
  useEffect(() => () => unbindHistorySwipe.current?.(), []);
  const searchRef     = useRef<HTMLInputElement>(null);
  const treeRef       = useRef(tree);
  const rfNodesRef    = useRef<Node[]>(initNodes);
  // For parent-drag-with-children
  const dragStartRef  = useRef<Map<string, { x: number; y: number }>>(new Map());
  // 记录用户手动拖移根节点后的坐标（布局重算时以此为锚点偏移整棵树）
  const rootPosRef    = useRef<{ x: number; y: number } | null>(null);
  // For sibling reorder during drag
  type DragOrderState = {
    dragId:   string;
    parentId: string;
    axis:     'x' | 'y';
    nodeW:    number;  // 同级节点宽度（同深度）
    nodeH:    number;  // 同级节点高度（同深度）
    slots:    Array<{ id: string; pos: number; origX: number; origY: number }>;
  };
  const dragOrderRef  = useRef<DragOrderState | null>(null);
  const dragDropParentRef = useRef<string | null>(null);
  const dragDescIdsRef = useRef<string[]>([]);
  const dragLatestNodeRef = useRef<Node | null>(null);
  const dragRafRef = useRef<number | null>(null);
  // Guard against React Flow emitting stale selection right after node click.
  const pendingSelectionFromClickRef = useRef<Set<string> | null>(null);
  const pendingSelectionClearTimerRef = useRef<number | null>(null);
  /** Freeform: skip redundant `setRfEdges` when only labels change (same parent links + collapse). */
  const freeEdgeStructureSigRef = useRef<string>('');
  const wasFreeLayoutModeRef      = useRef(false);

  // Measured node heights from ResizeObserver (border-box)
  const measuredHeightsRef    = useRef<Map<string, number>>(new Map());
  const heightRelayoutRaf     = useRef<number | null>(null);
  /** Incremented on whole-tree replace so stale RO callbacks cannot write heights for recycled ids. */
  const layoutMeasureEpochRef = useRef(0);
  const layoutSettleTimerRef  = useRef<number | null>(null);
  // 跟踪拖拽状态，避免拖拽过程中触发布局重算导致 removeChild 报错
  const isDraggingRef          = useRef(false);
  /** True while a left-drag marquee is active, so select changes match the drawn rect. */
  const boxSelectingRef        = useRef(false);
  const marqueeDragRef = useRef<{ pointerId: number; sx0: number; sy0: number } | null>(null);
  const rightPanRef = useRef<{ pointerId: number; x: number; y: number; vx: number; vy: number; zoom: number } | null>(null);

  const canvasPoint = (el: HTMLElement, clientX: number, clientY: number) => {
    const bounds = el.getBoundingClientRect();
    return { sx: clientX - bounds.left, sy: clientY - bounds.top };
  };

  const selectMarquee = (el: HTMLElement, sx: number, sy: number, sw: number, sh: number) => {
    const bounds = el.getBoundingClientRect();
    const ids = new Set<string>();
    el.querySelectorAll<HTMLElement>('.react-flow__node').forEach((nodeEl) => {
      const id = nodeEl.getAttribute('data-id');
      if (!id) return;
      const rect = nodeEl.getBoundingClientRect();
      const nx = rect.left - bounds.left;
      const ny = rect.top - bounds.top;
      if (nx < sx + sw && nx + rect.width > sx && ny < sy + sh && ny + rect.height > sy) ids.add(id);
    });
    setSelectedIds(ids);
    const primary = Array.from(ids).at(-1);
    if (primary) setSelectedId(primary);
  };

  const onCanvasPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button === 2) {
      event.preventDefault();
      event.stopPropagation();
      const vp = reactFlowInstance.getViewport();
      rightPanRef.current = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        vx: vp.x,
        vy: vp.y,
        zoom: vp.zoom,
      };
      setRightPanning(true);
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('.react-flow__node, .react-flow__edge, .react-flow__panel, .mm-zoom-ruler, .mm-node__badge, button, input, textarea')) return;
    if (!target.closest('.react-flow__pane')) return;
    const point = canvasPoint(event.currentTarget, event.clientX, event.clientY);
    marqueeDragRef.current = { pointerId: event.pointerId, sx0: point.sx, sy0: point.sy };
    boxSelectingRef.current = true;
    pendingSelectionFromClickRef.current = null;
    setMarquee({ x: point.sx, y: point.sy, w: 0, h: 0 });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onCanvasPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const pan = rightPanRef.current;
    if (pan && event.pointerId === pan.pointerId) {
      reactFlowInstance.setViewport({
        x: pan.vx + (event.clientX - pan.x),
        y: pan.vy + (event.clientY - pan.y),
        zoom: pan.zoom,
      });
      return;
    }
    const drag = marqueeDragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const point = canvasPoint(event.currentTarget, event.clientX, event.clientY);
    const sx = Math.min(drag.sx0, point.sx);
    const sy = Math.min(drag.sy0, point.sy);
    const sw = Math.abs(point.sx - drag.sx0);
    const sh = Math.abs(point.sy - drag.sy0);
    setMarquee({ x: sx, y: sy, w: sw, h: sh });
    if (sw < 4 && sh < 4) return;
    selectMarquee(event.currentTarget, sx, sy, sw, sh);
  };

  const endCanvasPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (rightPanRef.current?.pointerId === event.pointerId) {
      rightPanRef.current = null;
      setRightPanning(false);
    }
    const drag = marqueeDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    marqueeDragRef.current = null;
    setMarquee(null);
    const point = canvasPoint(event.currentTarget, event.clientX, event.clientY);
    const sw = Math.abs(point.sx - drag.sx0);
    const sh = Math.abs(point.sy - drag.sy0);
    if (sw < 4 && sh < 4) {
      const empty = new Set<string>();
      setSelectedIds(empty);
      armPendingSelectionGuard(pendingSelectionFromClickRef, pendingSelectionClearTimerRef, empty);
    }
    window.setTimeout(() => {
      boxSelectingRef.current = false;
    }, 0);
  };
  // 首次布局重算延后到 React Flow 首帧渲染之后，避免挂载即 replace nodes 导致 removeChild
  const layoutEffectHasRunRef  = useRef(false);
  // 切换布局方向时的过渡：先收起 → 移动画布 → 逐级展开，并记住用户之前的展开/收起
  const layoutTransitionRef    = useRef<{ savedCollapsed: Map<string, boolean> } | null>(null);
  // 逐级展开过程中不调整 viewport，避免 TB/Text 下根节点抖动
  const isExpandingRef         = useRef(false);
  const [isExpanding, setIsExpanding] = useState(false);
  // 记录根节点的目标屏幕位置（TB/BT 模式下固定，避免子节点展开时根节点抖动）
  const rootTargetScreenPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => { treeRef.current   = tree;    }, [tree]);
  useEffect(() => { rfNodesRef.current = rfNodes; }, [rfNodes]);
  
  // Text 模式：树结构 → 文本内容同步（只在切换到 Text 模式或树结构变化时）
  const textContentSyncedRef = useRef<string>('');
  useEffect(() => {
    if (dir === 'Text') {
      const root = tree.find(n => !n.parentId);
      if (root) {
        const text = treeToText(tree);
        // 只在树结构真正变化时更新文本（避免循环更新）
        if (text !== textContentSyncedRef.current) {
          textContentSyncedRef.current = text;
          setTextContent(text);
        }
      }
    } else {
      // 切换到非 Text 模式时，重置同步标记
      textContentSyncedRef.current = '';
    }
  }, [tree, dir]); // eslint-disable-line react-hooks/exhaustive-deps
  
  // Text 模式：文本内容变化时更新树结构
  // 确保根节点始终存在，即使文本被完全删除
  const handleTextChange = useCallback((newText: string) => {
    setTextContent(newText);
    textContentSyncedRef.current = newText; // 更新同步标记
    const root = tree.find(n => !n.parentId);
    if (root) {
      // 始终使用现有的根节点 ID，确保根节点不会被删除
      const newTree = textToTree(newText, root.id);
      // 验证：确保根节点存在且唯一
      const rootNodes = newTree.filter(n => !n.parentId);
      if (rootNodes.length === 0) {
        // 如果根节点丢失（不应该发生），重新添加
        newTree.unshift({ id: root.id, label: '', parentId: null, collapsed: false });
      } else if (rootNodes.length > 1) {
        // 如果有多个根节点（不应该发生），只保留第一个，其他的改为第一个的子节点
        const firstRoot = rootNodes[0];
        for (let i = 1; i < rootNodes.length; i++) {
          const extraRoot = rootNodes[i];
          extraRoot.parentId = firstRoot.id;
        }
      }
      treeRef.current = newTree;
      setTree(newTree);
    } else {
      // 如果没有根节点（不应该发生），创建一个
      const newRootId = 'root';
      const newTree = textToTree(newText, newRootId);
      treeRef.current = newTree;
      setTree(newTree);
    }
  }, [tree]);

  // getNodeH: actual measured height when available, otherwise layout default
  const getNodeH = useCallback((nid: string, depth: number): number =>
    measuredHeightsRef.current.get(nid) ?? NODE_H[depth] ?? TASK_H,
  []);

  // Callbacks
  CB.onLabelChange = useCallback((nid: string, label: string) => {
    setTree((prev: MindTreeNode[]) => {
      const next = setLabel(prev, nid, label);
      treeRef.current = next;
      return next;
    });
    setRfNodes((prev: Node[]) => prev.map((n: Node) =>
      n.id === nid ? { ...n, data: { ...n.data as NodeData, label } } : n
    ));
  }, [setRfNodes]);
  CB.onToggleCollapse = useCallback((nid: string) => {
    setTree((prev: MindTreeNode[]) => { const next = toggleCollapse(prev, nid); treeRef.current = next; return next; });
    setLayoutVersion(v => v + 1);
  }, []);
  CB.setEditingId = useCallback((nid: string | null) => setEditingId(nid), []);

  // Height reported by each node's ResizeObserver → rAF-batched relayout
  // 拖拽过程中延迟布局重算，避免与 React Flow 的 DOM 更新冲突
  CB.onNodeHeightChange = useCallback((nid: string, h: number, epoch?: number) => {
    if (epoch !== undefined && epoch !== layoutMeasureEpochRef.current) return;
    const prev = measuredHeightsRef.current.get(nid);
    if (prev !== undefined && Math.abs(prev - h) < 2) return;
    measuredHeightsRef.current.set(nid, h);
    // 如果正在拖拽，延迟到拖拽结束后再重算布局
    if (isDraggingRef.current) return;
    if (heightRelayoutRaf.current !== null) cancelAnimationFrame(heightRelayoutRaf.current);
    heightRelayoutRaf.current = requestAnimationFrame(() => {
      heightRelayoutRaf.current = null;
      if (!isDraggingRef.current) setLayoutVersion(v => v + 1);
    });
  }, []);

  // 切换布局方向时重置根节点锚点（方向变了，原坐标已无意义）
  useEffect(() => { rootPosRef.current = null; }, [dir]);
  useEffect(() => {
    if (dir !== 'Text') {
      lastMapDirRef.current = dir;
    }
  }, [dir]);

  // 切换布局方向：先收起 → 移动画布到根位置 → 再逐级展开（并恢复用户之前的展开/收起）
  const handleDirChange = useCallback((newDir: LayoutDir) => {
    if (newDir === dir) return;
    // 自由模式仅切换连线方向，不做自动收起/展开与视口过渡
    if (layoutMode === 'free') {
      layoutTransitionRef.current = null;
      setDir(newDir);
      setLayoutVersion(v => v + 1);
      return;
    }

    // 如果从 Text 模式切换出去，强制同步文本内容到树结构
    if (dir === 'Text' && newDir !== 'Text') {
      const root = treeRef.current.find(n => !n.parentId);
      if (root) {
        // 强制同步：无论是否变化，都重新解析文本
        const newTree = textToTree(textContent, root.id);
        // 验证：确保根节点存在且唯一
        const rootNodes = newTree.filter(n => !n.parentId);
        if (rootNodes.length === 0) {
          newTree.unshift({ id: root.id, label: '', parentId: null, collapsed: false });
        } else if (rootNodes.length > 1) {
          const firstRoot = rootNodes[0];
          for (let i = 1; i < rootNodes.length; i++) {
            rootNodes[i].parentId = firstRoot.id;
          }
        }
        treeRef.current = newTree;
        textContentSyncedRef.current = textContent; // 更新同步标记
        
        // 保存展开/收起状态，然后收起所有节点
        const savedCollapsed = new Map(newTree.map(n => [n.id, n.collapsed]));
        const collapsedTree = newTree.map(n => ({ ...n, collapsed: true }));
        treeRef.current = collapsedTree;
        
        // 同步更新状态并切换方向，确保布局 effect 能正确触发
        setTree(collapsedTree);
        layoutTransitionRef.current = { savedCollapsed };
        setDir(newDir);
        setLayoutVersion(v => v + 1);
        return;
      }
    }
    
    const currentTree = treeRef.current;
    if (currentTree.length <= 1) {
      setDir(newDir);
      setLayoutVersion(v => v + 1);
      return;
    }
    layoutTransitionRef.current = {
      savedCollapsed: new Map(currentTree.map(n => [n.id, n.collapsed])),
    };
    const collapsedTree = currentTree.map(n => ({ ...n, collapsed: true }));
    treeRef.current = collapsedTree;
    setTree(collapsedTree);
    setDir(newDir);
    setLayoutVersion(v => v + 1);
  }, [dir, layoutMode, textContent]);

  // 逐级展开并恢复用户之前的展开/收起（在 viewport 移动后由 viewport effect 调度）
  const runExpandSequence = useCallback((savedCollapsed: Map<string, boolean>) => {
    const currentTree = treeRef.current;
    if (currentTree.length === 0) return;
    const maxDepth = Math.max(...currentTree.map(n => getDepth(currentTree, n.id)));
    isExpandingRef.current = true;
    setIsExpanding(true);
    let depth = 1;
    function step() {
      if (depth <= maxDepth) {
        setTree((prev: MindTreeNode[]) => prev.map(n => ({ ...n, collapsed: getDepth(prev, n.id) > depth })));
        setLayoutVersion(v => v + 1);
        depth += 1;
        setTimeout(step, 90);
      } else {
        setTree((prev: MindTreeNode[]) => prev.map(n => ({ ...n, collapsed: savedCollapsed.get(n.id) ?? false })));
        setLayoutVersion(v => v + 1);
        isExpandingRef.current = false;
        setIsExpanding(false);
      }
    }
    setTimeout(step, 120);
  }, []);

  // 自动整理只在首次打开或切换方向时把镜头移到根节点。
  // 增删节点、测高重排只改 layoutVersion，不移动视口。
  // 自由画布模式下完全不调整视口；逐级展开过程中也不调整，避免根节点抖动
  const lastViewportAdjustRef = useRef<{ dir: LayoutDir; layoutVersion: number } | null>(null);
  /** Set when a mind map row finishes loading; cleared after first successful auto-viewport (useLayoutEffect or delayed effect). */
  const pendingInitialViewportMapIdRef = useRef<string | null>(null);

  const applyMindMapAutoViewport = useCallback(
    (nodes: Node[], opts: { isFirstAdjust: boolean; layoutVersionForRef: number }): boolean => {
      if (!reactFlowInstance.viewportInitialized) return false;
      const container = containerRef.current?.querySelector<HTMLElement>('.react-flow__viewport');
      if (!container) return false;

      const currentRootNode = nodes.find((n) => {
        const tNode = treeRef.current.find((t) => t.id === n.id);
        return tNode && !tNode.parentId;
      });
      if (!currentRootNode || nodes.length === 0) return false;

      const viewport = reactFlowInstance.getViewport();
      const viewportW = container.clientWidth;
      const viewportH = container.clientHeight;
      const padding = 100;
      const zoom = opts.isFirstAdjust ? 1.0 : viewport.zoom;
      const rootW = currentRootNode.width ?? (NODE_W[0] ?? 224);
      const rootHalfW = (rootW * zoom) / 2;
      const rootEdgeSafeGap = 24;
      let viewportX: number;
      let viewportY: number;

      if (dir === 'LR') {
        // Keep full root visible on the left edge after width changes.
        viewportX = padding + rootHalfW + rootEdgeSafeGap;
        viewportY = viewportH / 2;
      } else if (dir === 'RL') {
        // Root half width on the right edge (zoom control lives in toolbar, not on canvas).
        viewportX = viewportW - padding - rootHalfW - rootEdgeSafeGap;
        viewportY = viewportH / 2;
      } else if (dir === 'TB') {
        viewportX = viewportW / 2;
        viewportY = padding;
      } else if (dir === 'Text') {
        const rootH = currentRootNode.height ?? (NODE_H[0] ?? 36);
        const targetScreenX = viewportW / 2;
        const targetScreenY = padding + rootH / 2;
        const rootCenterX = 0;
        const rootCenterY = 0;
        viewportX = targetScreenX - rootCenterX * zoom;
        viewportY = targetScreenY - rootCenterY * zoom;
      } else {
        viewportX = viewportW / 2;
        viewportY = viewportH / 2;
      }
      reactFlowInstance.setViewport({ x: viewportX, y: viewportY, zoom }, { duration: 0 });
      lastViewportAdjustRef.current = { dir, layoutVersion: opts.layoutVersionForRef };
      rootTargetScreenPosRef.current = null;
      return true;
    },
    [dir, reactFlowInstance],
  );

  /** New map open: apply framing before first paint so nodes are not shown under default viewport (then 250ms jump). */
  useLayoutEffect(() => {
    if (loading || !mindMap || layoutMode === 'free') return;
    if (pendingInitialViewportMapIdRef.current !== mindMap.id) return;

    let cancelled = false;
    const tryApply = (): boolean => {
      if (cancelled) return false;
      return applyMindMapAutoViewport(rfNodesRef.current, {
        isFirstAdjust: true,
        layoutVersionForRef: layoutVersion,
      });
    };

    const armInstantPosCleanup = (el: HTMLElement | null | undefined) => {
      if (!el) return () => {};
      el.classList.add('mm-instant-pos');
      let id2 = 0;
      const id1 = requestAnimationFrame(() => {
        id2 = requestAnimationFrame(() => {
          el.classList.remove('mm-instant-pos');
        });
      });
      return () => {
        cancelAnimationFrame(id1);
        cancelAnimationFrame(id2);
        el.classList.remove('mm-instant-pos');
      };
    };

    if (tryApply()) {
      pendingInitialViewportMapIdRef.current = null;
      const flowEl = containerRef.current?.querySelector<HTMLElement>('.mindmap-flow-container');
      return armInstantPosCleanup(flowEl);
    }

    let rafId = 0;
    let n = 0;
    const step = () => {
      if (cancelled) return;
      if (tryApply()) {
        pendingInitialViewportMapIdRef.current = null;
        return;
      }
      n += 1;
      if (n > 16) return;
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [loading, mindMap?.id, mindMap, layoutMode, layoutVersion, applyMindMapAutoViewport]);

  useEffect(() => {
    if (layoutMode === 'free') return;
    if (isExpandingRef.current) return;

    const neverAdjusted = lastViewportAdjustRef.current === null;
    const dirChanged = lastViewportAdjustRef.current != null && lastViewportAdjustRef.current.dir !== dir;
    if (!neverAdjusted && !dirChanged) return;

    const isFirstAdjust = neverAdjusted;
    const delay =
      isFirstAdjust && pendingInitialViewportMapIdRef.current ? 0 : isFirstAdjust ? 250 : 120;
    const timer = setTimeout(() => {
      const snapshotFirst = lastViewportAdjustRef.current === null;
      if (!applyMindMapAutoViewport(rfNodesRef.current, {
        isFirstAdjust: snapshotFirst,
        layoutVersionForRef: layoutVersion,
      })) {
        return;
      }
      pendingInitialViewportMapIdRef.current = null;

      // 若本次是「先收起再移动」的布局切换，在画布到位后逐级展开并恢复用户展开/收起
      const transition = layoutTransitionRef.current;
      layoutTransitionRef.current = null;
      if (transition) runExpandSequence(transition.savedCollapsed);
    }, delay);

    return () => clearTimeout(timer);
  }, [dir, layoutVersion, layoutMode, reactFlowInstance, runExpandSequence, applyMindMapAutoViewport]);

  // Structural layout recompute（仅在自动整理模式下）
  useEffect(() => {
    // Text 模式下不计算画布布局
    if (dir === 'Text') return;
    // 自由画布模式下不自动重算布局，让用户自由拖拽节点
    if (layoutMode === 'free') return;
    // 拖拽过程中跳过布局重算，避免与 React Flow 的 DOM 更新冲突导致 removeChild 报错
    if (isDraggingRef.current) return;

    const runLayout = () => {
      if (isDraggingRef.current) return;
      const { nodes: newNodes, edges } = computeLayout(treeRef.current, dir, getNodeH);

      // 若用户手动拖移过根节点，以其当前位置为锚点整体偏移布局结果
      const rootId = treeRef.current.find(n => !n.parentId)?.id;
      let finalNodes = newNodes;
      if (rootId && rootPosRef.current !== null) {
        const computedRoot = newNodes.find(n => n.id === rootId);
        if (computedRoot) {
          const dx = rootPosRef.current.x - computedRoot.position.x;
          const dy = rootPosRef.current.y - computedRoot.position.y;
          if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
            finalNodes = newNodes.map(n => ({
              ...n,
              position: { x: n.position.x + dx, y: n.position.y + dy },
            }));
          }
        }
      }

      // 同批提交 nodes + edges，避免 React Flow 只收到 nodes 而丢失连线
      // Do not merge `measured` from previous nodes by id: after AI/history switches,
      // `textToTree` reuses ids like n1000… for the same shape; stale measured dims
      // desync subtree heights from computeLayout + ResizeObserver.
      const epoch = layoutMeasureEpochRef.current;
      flushSync(() => {
        setRfNodes(() =>
          finalNodes.map((n) => ({
            ...n,
            selected: selectedIds.has(n.id),
            data: { ...n.data as NodeData, isEditing: n.id === editingId, measureEpoch: epoch },
          })),
        );
        setRfEdges(edges);
      });
      layoutEffectHasRunRef.current = true;
      // 根节点固定在画布中心 (0,0)，布局重算时世界坐标不变，无需调整 viewport
    };

    // 首次进入模块时延后到 React Flow 首帧渲染后再重算，避免挂载即 replace 导致 removeChild
    if (!layoutEffectHasRunRef.current) {
      let raf2: number | undefined;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(runLayout);
      });
      return () => {
        cancelAnimationFrame(raf1);
        if (raf2 !== undefined) cancelAnimationFrame(raf2);
      };
    }

    const timer = setTimeout(runLayout, 0);
    return () => clearTimeout(timer);
  }, [layoutVersion, dir, layoutMode, tree]); // 添加 tree 依赖，确保从 Text 模式切换回来时能触发布局重算

  // State-only update (preserves drag positions)
  useEffect(() => {
    setRfNodes((prev: Node[]) => prev.map((n: Node) => ({
      ...n, selected: selectedIds.has(n.id),
      data: { ...n.data as NodeData, isEditing: n.id === editingId },
    })));
  }, [selectedIds, editingId]);

  // Freeform: auto-layout effect skips `setRfEdges`; keep edges in sync whenever tree topology
  // (parent links / collapse) changes. Runs after `tree` state commits — reliable vs `setRfEdges`
  // in the same handler as `setTree(re-parent)` (batching / ordering could leave stale edges).
  useEffect(() => {
    if (dir === 'Text') return;
    if (layoutMode !== 'free') {
      wasFreeLayoutModeRef.current = false;
      return;
    }
    const sig = tree
      .map((n) => `${n.id}:${n.parentId ?? ''}:${n.collapsed ? '1' : '0'}`)
      .join('|');
    const enteredFree = !wasFreeLayoutModeRef.current;
    wasFreeLayoutModeRef.current = true;
    if (!enteredFree && sig === freeEdgeStructureSigRef.current) return;
    freeEdgeStructureSigRef.current = sig;
    setRfEdges(computeEdgesForTree(tree, dir));
  }, [tree, dir, layoutMode, setRfEdges]);

  // Filter onNodesChange: allow position/dimension; in auto layout block RF `select` so it
  // does not fight `computeLayout` refreshes. In free layout, apply `select` so internal RF
  // selection stays aligned with `nodes[].selected` and `onSelectionChange` does not lag.
  const handleNodesChange: OnNodesChange = useCallback((changes: NodeChange[]) => {
    // Map layouts use explicit width/height from computeLayout + measuredHeightsRef; letting RF
    // apply `dimensions` after a whole-tree swap can fight layout and cause overlap.
    const ignoreRfDimensions = dir !== 'Text';
    const allowRfSelect = layoutMode === 'free' || boxSelectingRef.current;
    const allowed = changes.filter((c) => {
      if (isDraggingRef.current && c.type === 'position') return false;
      return (allowRfSelect || c.type !== 'select') && !(ignoreRfDimensions && c.type === 'dimensions');
    });
    if (allowed.length) onRfNodesChange(allowed);
  }, [onRfNodesChange, dir, layoutMode]);

  // ── Drag: parent-with-children + sibling reorder ───────────────
  const onNodeDragStart = useCallback((_: ReactMouseEvent, node: Node) => {
    isDraggingRef.current = true;
    dragDropParentRef.current = null;
    // Lock selection to the dragged node during drag, preventing RF transient
    // selection events from flashing previous selection outlines.
    const dragSelection = new Set([node.id]);
    setSelectedId(node.id);
    setSelectedIds(dragSelection);
    pendingSelectionFromClickRef.current = dragSelection;
    if (pendingSelectionClearTimerRef.current != null) {
      window.clearTimeout(pendingSelectionClearTimerRef.current);
      pendingSelectionClearTimerRef.current = null;
    }
    setRfNodes((prev: Node[]) => prev.map((n: Node) => ({
      ...n,
      data: { ...(n.data as NodeData), isDropTarget: false },
    })));
    // 1. Capture start positions of dragged node + its descendants
    const map   = new Map<string, { x: number; y: number }>();
    const descs = descendants(treeRef.current, node.id);
    dragDescIdsRef.current = descs;
    rfNodesRef.current.forEach(n => {
      if (n.id === node.id || descs.includes(n.id))
        map.set(n.id, { x: n.position.x, y: n.position.y });
    });
    dragStartRef.current = map;

    // 2. Capture sibling slots for reorder tracking
    const tNode = treeRef.current.find(n => n.id === node.id);
    if (!tNode?.parentId) { dragOrderRef.current = null; return; }
    const depth  = getDepth(treeRef.current, node.id);
    const axis   = getSortAxis(dir, depth);
    const nodeW  = NODE_W[depth] ?? TASK_W;
    const nodeH  = NODE_H[depth] ?? TASK_H;
    const siblings = treeRef.current.filter(n => n.parentId === tNode.parentId);
    const slots  = siblings
      .map(s => {
        const rf = rfNodesRef.current.find(n => n.id === s.id);
        // position 是左上角，加半高/半宽得到节点中心，用于热区比较
        return {
          id: s.id, origX: rf?.position.x ?? 0, origY: rf?.position.y ?? 0,
          pos: rf ? (axis === 'y' ? rf.position.y + nodeH / 2 : rf.position.x + nodeW / 2) : 0,
        };
      })
      .sort((a, b) => a.pos - b.pos);
    dragOrderRef.current = { dragId: node.id, parentId: tNode.parentId, axis, nodeW, nodeH, slots };
  }, [dir]);

  const applyDragFrame = useCallback((node: Node) => {
    const startPos = dragStartRef.current.get(node.id);
    if (!startPos) return;
    const dx = node.position.x - startPos.x;
    const dy = node.position.y - startPos.y;

    const descs = dragDescIdsRef.current;
    const posUpdates = new Map<string, { x: number; y: number }>();

    // Move descendants with parent
    posUpdates.set(node.id, { x: node.position.x, y: node.position.y });
    for (const desc of descs) {
      const orig = dragStartRef.current.get(desc);
      if (orig) posUpdates.set(desc, { x: orig.x + dx, y: orig.y + dy });
    }

    // Auto-mode: shift siblings to make way
    if (layoutMode === 'auto' && dragOrderRef.current?.dragId === node.id) {
      const { axis, slots, nodeW, nodeH } = dragOrderRef.current;
      const dragPos   = axis === 'y' ? node.position.y + nodeH / 2 : node.position.x + nodeW / 2;
      const others    = slots.filter(s => s.id !== node.id);
      const slotPoss  = slots.map(s => s.pos);
      const insertIdx = calcInsertIdx(others.map(s => s.pos), dragPos);

      others.forEach((s, k) => {
        const targetSlot  = k < insertIdx ? k : k + 1;
        const centerCoord = slotPoss[Math.min(targetSlot, slotPoss.length - 1)];
        posUpdates.set(s.id, {
          x: axis === 'y' ? s.origX : centerCoord - nodeW / 2,
          y: axis === 'y' ? centerCoord - nodeH / 2 : s.origY,
        });
      });
    }

    const dropParentId = inferDropParentId(treeRef.current, node, rfNodesRef.current);
    const dropTargetChanged = dropParentId !== dragDropParentRef.current;
    if (dropTargetChanged) {
      dragDropParentRef.current = dropParentId;
    }

    if (posUpdates.size > 0) {
      setRfNodes((prev: Node[]) => prev.map((n: Node) => {
        const upd = posUpdates.get(n.id);
        const shouldDropHint = !!dropParentId && n.id === dropParentId && n.id !== node.id;
        if (!upd) {
          const prevDropHint = !!(n.data as NodeData).isDropTarget;
          if (!dropTargetChanged || prevDropHint === shouldDropHint) return n;
          return { ...n, data: { ...(n.data as NodeData), isDropTarget: shouldDropHint } };
        }
        // 保留所有 React Flow 内部属性（internals, measured 等），只更新 position
        return {
          ...n,
          position: upd,
          data: { ...(n.data as NodeData), isDropTarget: shouldDropHint },
        };
      }));
      return;
    }
    if (dropTargetChanged) {
      setRfNodes((prev: Node[]) => prev.map((n: Node) => {
        const shouldDropHint = !!dropParentId && n.id === dropParentId && n.id !== node.id;
        const prevDropHint = !!(n.data as NodeData).isDropTarget;
        if (prevDropHint === shouldDropHint) return n;
        return { ...n, data: { ...(n.data as NodeData), isDropTarget: shouldDropHint } };
      }));
    }
  }, [layoutMode, setRfNodes]);

  const onNodeDrag = useCallback((_: ReactMouseEvent, node: Node) => {
    dragLatestNodeRef.current = node;
    if (dragRafRef.current != null) return;
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = null;
      const latest = dragLatestNodeRef.current;
      if (!latest) return;
      applyDragFrame(latest);
    });
  }, [applyDragFrame]);

  // ── Drag stop: finalise sibling order ──────────────────────────
  const onNodeDragStop = useCallback((_: ReactMouseEvent, node: Node) => {
    isDraggingRef.current = false;
    if (dragRafRef.current != null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    dragLatestNodeRef.current = null;
    dragDescIdsRef.current = [];
    dragDropParentRef.current = null;
    setRfNodes((prev: Node[]) => prev.map((n: Node) => {
      if (!(n.data as NodeData).isDropTarget) return n;
      return { ...n, data: { ...(n.data as NodeData), isDropTarget: false } };
    }));
    
    // 若拖移了根节点，记录其新位置作为后续布局锚点
    const rootId = treeRef.current.find(n => !n.parentId)?.id;
    if (rootId && node.id === rootId) {
      rootPosRef.current = { x: node.position.x, y: node.position.y };
    }

    const ord = dragOrderRef.current;
    if (!ord || ord.dragId !== node.id) { dragOrderRef.current = null; return; }

    // Drop on another node => re-parent as its child.
    let dropParentId = inferDropParentId(treeRef.current, node, rfNodesRef.current);
    if (mindMap?.id === PROJECT_WBS_SYNTHETIC_MAP_ID && dropParentId) {
      const rootId = treeRef.current.find((n) => !n.parentId)?.id ?? 'root';
      const dragDepth = getDepth(treeRef.current, node.id);
      // Tasks must stay under a section (or another task), never directly under project root.
      if (dragDepth >= 2 && dropParentId === rootId) dropParentId = null;
      // Sections are only direct children of root — cannot nest under tasks/other sections via drag target.
      if (dragDepth === 1 && dropParentId !== rootId) dropParentId = null;
    }
    if (dropParentId) {
      setTree((prev: MindTreeNode[]) => {
        const next = moveSubtreeToParent(prev, node.id, dropParentId);
        treeRef.current = next;
        return next;
      });
      dragOrderRef.current = null;
      return;
    }

    const { parentId, axis, slots, nodeW, nodeH } = ord;
    // position 是左上角，加半高/半宽取中心
    const dragPos  = axis === 'y' ? node.position.y + nodeH / 2 : node.position.x + nodeW / 2;
    const others   = slots.filter(s => s.id !== node.id);
    const insertIdx = calcInsertIdx(others.map(s => s.pos), dragPos);

    const newOrder = [
      ...others.slice(0, insertIdx).map(s => s.id),
      node.id,
      ...others.slice(insertIdx).map(s => s.id),
    ];

    // Apply new order to tree
    setTree((prev: MindTreeNode[]) => {
      const next = reorderSiblings(prev, parentId, newOrder);
      treeRef.current = next;
      return next;
    });

    dragOrderRef.current = null;

    // `setTree` 已触发 auto-layout 重排；这里不再 bump `layoutVersion`，
    // 避免触发“按 layoutVersion 自动重设 viewport”的逻辑把当前画布位置重置。
    // 拖拽结束后仅在确有待处理高度变化时再触发一次布局重算。
    requestAnimationFrame(() => {
      if (heightRelayoutRaf.current !== null) {
        cancelAnimationFrame(heightRelayoutRaf.current);
        heightRelayoutRaf.current = null;
        setLayoutVersion(v => v + 1);
      }
      pendingSelectionFromClickRef.current = null;
    });
  }, [layoutMode, mindMap?.id]);

  // Load mind map row + tree from `mind_map_document`; @mentions from workspace members.
  useEffect(() => {
    if (projectWbs && id === PROJECT_WBS_SYNTHETIC_MAP_ID) {
      let cancelled = false;
      setLoading(true);
      setMindMap(null);
      (async () => {
        const pw = projectWbs;
        let workspaceId: string | null = null;
        try {
          const mm = syntheticProjectWbsMindMap(pw.workspaceId, pw.mapName);
          if (cancelled) return;
          workspaceId = mm.workspace_id;
          const doc = pw.seedDocument;
          const nextTree = doc.tree.length ? doc.tree : setLabel([...DEFAULT_TREE], 'root', pw.mapName);

          const resolvedDir: LayoutDir =
            doc.layout?.dir === 'LR' || doc.layout?.dir === 'TB' || doc.layout?.dir === 'RL' || doc.layout?.dir === 'Text'
              ? doc.layout.dir
              : 'TB';
          const resolvedLayout: 'free' | 'auto' =
            doc.layout?.layoutMode === 'free' || doc.layout?.layoutMode === 'auto' ? doc.layout.layoutMode : 'auto';

          if (heightRelayoutRaf.current !== null) {
            cancelAnimationFrame(heightRelayoutRaf.current);
            heightRelayoutRaf.current = null;
          }
          if (layoutSettleTimerRef.current != null) {
            window.clearTimeout(layoutSettleTimerRef.current);
            layoutSettleTimerRef.current = null;
          }
          layoutMeasureEpochRef.current += 1;
          const loadMeasureEpoch = layoutMeasureEpochRef.current;
          measuredHeightsRef.current.clear();
          rootPosRef.current = null;
          dragOrderRef.current = null;
          pendingSelectionFromClickRef.current = null;
          if (pendingSelectionClearTimerRef.current != null) {
            window.clearTimeout(pendingSelectionClearTimerRef.current);
            pendingSelectionClearTimerRef.current = null;
          }

          const rootId = nextTree.find((n) => !n.parentId)?.id ?? 'root';
          setSelectedId(rootId);
          setSelectedIds(new Set([rootId]));
          setEditingId(null);

          setTree(() => {
            treeRef.current = nextTree;
            return nextTree;
          });
          setDir(resolvedDir);
          setLayoutMode(resolvedLayout);

          if (resolvedDir === 'Text') {
            const ttext = treeToText(nextTree);
            textContentSyncedRef.current = ttext;
            setTextContent(ttext);
            const { nodes: tn, edges: te } = computeLayout(nextTree, 'Text', getNodeH);
            const mappedTextNodes = tn.map((n) => ({
              ...n,
              selected: n.id === rootId,
              data: { ...n.data as NodeData, isEditing: false, measureEpoch: loadMeasureEpoch },
            }));
            flushSync(() => {
              setRfNodes(mappedTextNodes);
              setRfEdges(te);
            });
            rfNodesRef.current = mappedTextNodes;
          } else {
            const { nodes: newNodes, edges: freshEdges } = computeLayout(nextTree, resolvedDir, getNodeH);
            const mappedMapNodes = newNodes.map((n) => ({
              ...n,
              selected: n.id === rootId,
              data: { ...n.data as NodeData, isEditing: false, measureEpoch: loadMeasureEpoch },
            }));
            flushSync(() => {
              setRfNodes(mappedMapNodes);
              setRfEdges(freshEdges);
            });
            rfNodesRef.current = mappedMapNodes;
          }

          if (resolvedLayout !== 'free') {
            pendingInitialViewportMapIdRef.current = mm.id;
          } else {
            pendingInitialViewportMapIdRef.current = null;
          }
          setLayoutVersion((v) => v + 1);
          setMindMap(mm);
        } catch (e) {
          console.error('Project WBS mind map init failed:', e);
          pendingInitialViewportMapIdRef.current = null;
          if (!cancelled) setMindMap(null);
        }
        if (workspaceId && !cancelled) {
          try {
            CB.members = await getWorkspaceMembersForMindMap(workspaceId);
          } catch (e) {
            console.error('getWorkspaceMembersForMindMap failed:', e);
          }
        }
        if (!cancelled) setLoading(false);
      })();

      return () => {
        cancelled = true;
        if (layoutSettleTimerRef.current != null) {
          window.clearTimeout(layoutSettleTimerRef.current);
          layoutSettleTimerRef.current = null;
        }
      };
    }

    if (!id) {
      pendingInitialViewportMapIdRef.current = null;
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setMindMap(null);

    (async () => {
      let workspaceId: string | null = null;
      try {
        const mm = await getMindMapById(id);
        if (cancelled) return;
        workspaceId = mm.workspace_id;
        const doc = parseMindMapDocument(mm.mind_map_document, mm.name);
        const nextTree = doc.tree.length ? doc.tree : setLabel([...DEFAULT_TREE], 'root', mm.name);

        const resolvedDir: LayoutDir =
          doc.layout?.dir === 'LR' || doc.layout?.dir === 'TB' || doc.layout?.dir === 'RL' || doc.layout?.dir === 'Text'
            ? doc.layout.dir
            : 'LR';
        const resolvedLayout: 'free' | 'auto' =
          doc.layout?.layoutMode === 'free' || doc.layout?.layoutMode === 'auto' ? doc.layout.layoutMode : 'auto';

        if (heightRelayoutRaf.current !== null) {
          cancelAnimationFrame(heightRelayoutRaf.current);
          heightRelayoutRaf.current = null;
        }
        if (layoutSettleTimerRef.current != null) {
          window.clearTimeout(layoutSettleTimerRef.current);
          layoutSettleTimerRef.current = null;
        }
        layoutMeasureEpochRef.current += 1;
        const loadMeasureEpoch = layoutMeasureEpochRef.current;
        measuredHeightsRef.current.clear();
        rootPosRef.current = null;
        dragOrderRef.current = null;
        pendingSelectionFromClickRef.current = null;
        if (pendingSelectionClearTimerRef.current != null) {
          window.clearTimeout(pendingSelectionClearTimerRef.current);
          pendingSelectionClearTimerRef.current = null;
        }

        const rootId = nextTree.find((n) => !n.parentId)?.id ?? 'root';
        setSelectedId(rootId);
        setSelectedIds(new Set([rootId]));
        setEditingId(null);

        setTree(() => {
          treeRef.current = nextTree;
          return nextTree;
        });
        setDir(resolvedDir);
        setLayoutMode(resolvedLayout);

        // Free / Text 模式会跳过自动布局 effect，必须在切换文件时用当前树重建 RF，否则会残留上一文件的节点。
        if (resolvedDir === 'Text') {
          const ttext = treeToText(nextTree);
          textContentSyncedRef.current = ttext;
          setTextContent(ttext);
          const { nodes: tn, edges: te } = computeLayout(nextTree, 'Text', getNodeH);
          const mappedTextNodes = tn.map((n) => ({
            ...n,
            selected: n.id === rootId,
            data: { ...n.data as NodeData, isEditing: false, measureEpoch: loadMeasureEpoch },
          }));
          flushSync(() => {
            setRfNodes(mappedTextNodes);
            setRfEdges(te);
          });
          rfNodesRef.current = mappedTextNodes;
        } else {
          const { nodes: newNodes, edges: freshEdges } = computeLayout(nextTree, resolvedDir, getNodeH);
          const mappedMapNodes = newNodes.map((n) => ({
            ...n,
            selected: n.id === rootId,
            data: { ...n.data as NodeData, isEditing: false, measureEpoch: loadMeasureEpoch },
          }));
          flushSync(() => {
            setRfNodes(mappedMapNodes);
            setRfEdges(freshEdges);
          });
          rfNodesRef.current = mappedMapNodes;
        }

        if (resolvedLayout !== 'free') {
          pendingInitialViewportMapIdRef.current = mm.id;
        } else {
          pendingInitialViewportMapIdRef.current = null;
        }
        setLayoutVersion((v) => v + 1);
        setMindMap(mm);
      } catch (e) {
        console.error('getMindMapById failed:', e);
        pendingInitialViewportMapIdRef.current = null;
        if (!cancelled) setMindMap(null);
      }
      if (workspaceId && !cancelled) {
        try {
          CB.members = await getWorkspaceMembersForMindMap(workspaceId);
        } catch (e) {
          console.error('getWorkspaceMembersForMindMap failed:', e);
        }
      }
      if (!cancelled) setLoading(false);
    })();

    return () => {
      cancelled = true;
      if (layoutSettleTimerRef.current != null) {
        window.clearTimeout(layoutSettleTimerRef.current);
        layoutSettleTimerRef.current = null;
      }
    };
    // Project WBS: parent remounts this component (`key={wbsMapEpoch}`) when DB sync completes; do not
    // depend on `projectWbs` here or every seed rebuild would reset the canvas while editing.
  }, [id, getNodeH]);

  const pairedPersistRef = useRef<{ id: string; mind: ReturnType<typeof documentFromEditorTree>; flow: FlowchartDocumentV1 } | null>(null);
  useEffect(() => {
    return () => {
      const pair = pairedPersistRef.current;
      pairedPersistRef.current = null;
      if (!pair) return;
      void persistMindMapDocument(pair.id, {
        mind: pair.mind,
        flow: pair.flow,
      }).catch((e) => console.error('persistMindMapDocument failed:', e));
    };
  }, []);

  // Debounced persist of both relationship documents, or project WBS callback.
  useEffect(() => {
    if (!mindMap || loading) return;
    const doc = documentFromEditorTree(tree, { dir, layoutMode });
    if (mindMap.id === PROJECT_WBS_SYNTHETIC_MAP_ID) {
      const t = setTimeout(() => {
        projectWbsRef.current?.onDocumentChange(doc);
      }, 400);
      return () => clearTimeout(t);
    }
    const aligned = alignMapDocuments({
      mind: doc,
      flow: takeMapSnapshot(mindMap.id)?.flow ?? storedWorkMapPair(mindMap, mindMap.name).flow,
      active: 'mind',
      title: mindMap.name,
    });
    pairedPersistRef.current = { id: mindMap.id, mind: aligned.mind, flow: aligned.flow };
    publishMapSnapshot(mindMap.id, aligned);
    const t = setTimeout(() => {
      void persistMindMapDocument(mindMap.id, {
        mind: aligned.mind,
        flow: aligned.flow,
      }).catch((e) => console.error('persistMindMapDocument failed:', e));
    }, 1000);
    return () => clearTimeout(t);
  }, [tree, dir, layoutMode, mindMap, loading]);

  useEffect(() => {
    const fn = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', fn);
    return () => document.removeEventListener('fullscreenchange', fn);
  }, []);

  // Structural helpers
  /** 自由模式下将新节点插入 rfNodes/rfEdges，无需全量重排 */
  const freeInsertNode = useCallback((newId: string, next: MindTreeNode[]) => {
    const d  = getDepth(next, newId);
    const nw = NODE_W[d] ?? TASK_W;
    const nh = NODE_H[d] ?? TASK_H;
    const { target: tPos, source: sPos } = HANDLE_POS[dir];
    const parentId = next.find(n => n.id === newId)?.parentId;

    // 在已有同级节点末尾之后放置；若找不到则放在父节点旁边
    const siblings = parentId
      ? rfNodesRef.current.filter(n => next.find(t => t.id === n.id)?.parentId === parentId)
      : [];
    const lastSib = siblings.length
      ? siblings.reduce((a, b) => (a.position.y > b.position.y ? a : b))
      : null;
    const parentNode = parentId ? rfNodesRef.current.find(n => n.id === parentId) : null;

    let posX: number, posY: number;
    if (lastSib) {
      // position 是左上角：同级节点同一列，新节点紧接 lastSib 下方
      posX = lastSib.position.x;
      posY = lastSib.position.y + nh + LR_V_GAP;
    } else if (parentNode) {
      const parentDepth = getDepth(next, parentId!);
      const pw = NODE_W[parentDepth] ?? TASK_W;
      const ph = NODE_H[parentDepth] ?? TASK_H;
      // 新节点左上角：父节点右边缘 + H_GAP；Y 与父节点中心对齐（等高时 = 同 top）
      posX = parentNode.position.x + pw + LR_H_GAP;
      posY = parentNode.position.y + ph / 2 - nh / 2;
    } else {
      posX = 200; posY = 0;
    }

    setRfNodes((prev: Node[]) => [
      ...prev.map((n: Node) => ({ ...n, selected: false })),
      {
        id: newId, type: 'mindnode',
        position: { x: posX, y: posY },
        width: nw, height: nh,
        selected: true, draggable: true,
        data: {
          label: '', depth: d, collapsed: false, hasKids: false, childCount: 0,
          targetPos: tPos, sourcePos: sPos, isEditing: false,
          measureEpoch: layoutMeasureEpochRef.current,
        },
      },
    ]);
    if (parentId) {
      setRfEdges((prev: Edge[]) => [
        ...prev,
        { id: `e-${parentId}-${newId}`, source: parentId, target: newId,
          type: 'mindedge', data: { dir }, style: { stroke: '#C5C9D6', strokeWidth: 1.5 } },
      ]);
    }
  }, [dir, setRfNodes, setRfEdges]);

  const doAddSibling = useCallback(() => {
    const [next, newId] = addSibling(treeRef.current, selectedId);
    treeRef.current = next;
    setTree(next);
    setSelectedId(newId);
    setSelectedIds(new Set([newId]));
    if (layoutMode === 'auto') {
      setLayoutVersion(v => v + 1);
    } else {
      freeInsertNode(newId, next);
    }
    setTimeout(() => setEditingId(newId), 80);
  }, [selectedId, layoutMode, freeInsertNode]);

  const doAddChild = useCallback(() => {
    const [next, newId] = addChild(treeRef.current, selectedId);
    treeRef.current = next;
    setTree(next);
    setSelectedId(newId);
    setSelectedIds(new Set([newId]));
    if (layoutMode === 'auto') {
      setLayoutVersion(v => v + 1);
    } else {
      freeInsertNode(newId, next);
    }
    setTimeout(() => setEditingId(newId), 80);
  }, [selectedId, layoutMode, freeInsertNode]);

  const doDelete = useCallback(() => {
    const before = treeRef.current;
    const ids = selectedIds.size > 0 ? selectedIds : [selectedId];
    const { next, removed } = removeNodes(before, ids);
    if (removed.size === 0) return;
    treeRef.current = next;
    setTree(next);
    const primary = before.find((n) => n.id === selectedId);
    const parentId = primary?.parentId ?? null;
    const focus = parentId && next.some((n) => n.id === parentId)
      ? parentId
      : next.find((n) => !n.parentId)?.id ?? null;
    if (focus) {
      const sel = new Set([focus]);
      armPendingSelectionGuard(pendingSelectionFromClickRef, pendingSelectionClearTimerRef, sel);
      setSelectedId(focus);
      setSelectedIds(sel);
    }
    if (layoutMode === 'auto') {
      setLayoutVersion(v => v + 1);
    } else {
      setRfNodes((prev: Node[]) => prev.filter((n: Node) => !removed.has(n.id)));
      setRfEdges((prev: Edge[]) => prev.filter((e: Edge) => !removed.has(e.source) && !removed.has(e.target)));
    }
  }, [selectedId, selectedIds, layoutMode]);

  // Keyboard
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    const isMac = /mac/i.test(navigator.platform);
    const mod   = isMac ? e.metaKey : e.ctrlKey;
    const tgt   = e.target as HTMLElement;
    if (tgt.tagName === 'INPUT' && !tgt.classList.contains('mm-node__input')) return;
    if (tgt.tagName === 'TEXTAREA') return;
    if (editingId && tgt.classList.contains('mm-node__input')) return;

    const mapStructureKey =
      e.key === 'Tab' ||
      e.key === 'Delete' ||
      e.key === 'Backspace' ||
      e.key === ' ' ||
      e.key === 'Enter' ||
      e.key === 'NumpadEnter' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight' ||
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown';
    if (dir === 'Text' && mapStructureKey && !mod) return;

    if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
      e.preventDefault(); setShowSearch(true); setTimeout(() => searchRef.current?.focus(), 50); return;
    }
    if (mod && e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); handleFullscreen(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); handleExport(); return; }
    if (mod && e.key.toLowerCase() === 'a' && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      const allIds = new Set(treeRef.current.map(n => n.id));
      armPendingSelectionGuard(pendingSelectionFromClickRef, pendingSelectionClearTimerRef, allIds);
      setSelectedIds(allIds);
      if (allIds.size > 0) {
        setSelectedId(Array.from(allIds)[allIds.size - 1]);
      }
      // 同步到 React Flow 的选中状态
      setRfNodes((prev: Node[]) => prev.map((n: Node) => ({ ...n, selected: allIds.has(n.id) })));
      return;
    }
    // `e.code === 'Slash'` improves reliability across keyboard layouts/IME.
    if (mod && (e.key === '/' || e.code === 'Slash')) {
      e.preventDefault();
      if (selectedId) {
        setTree((prev: MindTreeNode[]) => { const next = toggleCollapse(prev, selectedId); treeRef.current = next; return next; });
        setLayoutVersion(v => v + 1);
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 'c' && !e.shiftKey) {
      const descs   = descendants(treeRef.current, selectedId);
      const subtree = treeRef.current.filter(n => n.id === selectedId || descs.includes(n.id));
      setClipboard(subtree); return;
    }
    if (mod && e.key.toLowerCase() === 'v' && !e.shiftKey) {
      // Text 模式：支持粘贴多行文本，根据缩进创建节点
      if (dir === 'Text') {
        e.preventDefault();
        navigator.clipboard.readText().then(text => {
          if (!text) return;
          const lines = text.split(/\r?\n/);
          
          // 多选模式：每个选中节点粘贴一行文本（忽略空行）
          if (selectedIds.size > 1) {
            const selectedArray = Array.from(selectedIds);
            const nonEmptyLines = lines.filter(line => line.trim());
            const newNodes: MindTreeNode[] = [];
            
            selectedArray.forEach((nodeId, index) => {
              if (index >= nonEmptyLines.length) return;
              const line = nonEmptyLines[index].trim();
              if (!line) return;
              
              const selectedNode = treeRef.current.find(n => n.id === nodeId);
              if (!selectedNode || selectedNode.parentId === null) return;
              
              const newNode: MindTreeNode = {
                id: uid(),
                label: line,
                parentId: selectedNode.parentId,
                collapsed: false,
              };
              newNodes.push(newNode);
            });
            
            if (newNodes.length > 0) {
              setTree((prev: MindTreeNode[]) => { const next = [...prev, ...newNodes]; treeRef.current = next; return next; });
              setLayoutVersion(v => v + 1);
            }
            return;
          }
          
          // 单选模式：根据缩进创建节点树
          if (!selectedId) return;
          const nonEmptyLines = lines.filter(line => line.trim());
          if (nonEmptyLines.length === 0) return;
          
          // 解析缩进层级（支持空格和制表符）
          const parseIndent = (line: string): number => {
            let indent = 0;
            for (let i = 0; i < line.length; i++) {
              if (line[i] === ' ') indent++;
              else if (line[i] === '\t') indent += 2; // 制表符算作 2 个空格
              else break;
            }
            return Math.floor(indent / 2); // 每 2 个空格算一级
          };
          
          const selectedNode = treeRef.current.find(n => n.id === selectedId);
          if (!selectedNode) return;
          
          // 构建节点树
          const newNodes: MindTreeNode[] = [];
          const stack: Array<{ id: string; depth: number }> = [{ id: selectedId, depth: getDepth(treeRef.current, selectedId) }];
          
          for (const line of nonEmptyLines) {
            const indent = parseIndent(line);
            const label = line.trim();
            if (!label) continue;
            
            // 找到合适的父节点
            while (stack.length > 0 && stack[stack.length - 1].depth >= indent) {
              stack.pop();
            }
            const parent = stack[stack.length - 1];
            if (!parent) continue;
            
            const newNode: MindTreeNode = {
              id: uid(),
              label,
              parentId: parent.id,
              collapsed: false,
            };
            newNodes.push(newNode);
            stack.push({ id: newNode.id, depth: indent });
          }
          
          if (newNodes.length > 0) {
            setTree((prev: MindTreeNode[]) => { const next = [...prev, ...newNodes]; treeRef.current = next; return next; });
            setLayoutVersion(v => v + 1);
          }
        }).catch(() => {});
        return;
      }
      
      // 其他模式：粘贴剪贴板中的节点树
      if (!clipboard || !selectedId) return;
      e.preventDefault();
      const idMap = new Map<string, string>();
      clipboard.forEach(n => idMap.set(n.id, uid()));
      const root0 = clipboard[0];
      const reId  = clipboard.map(n => ({
        ...n, id: idMap.get(n.id)!,
        parentId: n.id === root0.id ? selectedId : (idMap.get(n.parentId || '') || null), collapsed: false,
      }));
      setTree((prev: MindTreeNode[]) => { const next = [...prev, ...reId]; treeRef.current = next; return next; });
      setLayoutVersion(v => v + 1); return;
    }
    if (!selectedId) return;
    const isEnter = e.key === 'Enter' || e.key === 'NumpadEnter';
    if (isEnter && !mod && !e.shiftKey) { e.preventDefault(); doAddSibling(); return; }
    if (e.key === 'Tab')                           { e.preventDefault(); doAddChild();   return; }
    if (e.key === 'Delete' || e.key === 'Backspace'){ e.preventDefault(); doDelete();    return; }
    if (e.key === ' ')                             { e.preventDefault(); setEditingId(selectedId); return; }

    if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
      e.preventDefault();
      e.stopPropagation(); // 捕获阶段拦截，防止 React Flow 内置键盘移动节点
      const cur  = treeRef.current;
      const sel  = cur.find(n => n.id === selectedId);
      if (!sel) return;
      const selectedNode = rfNodesRef.current.find((n) => n.id === selectedId);
      if (!selectedNode) return;
      const selectedW = selectedNode.width ?? (selectedNode as any).measured?.width ?? TASK_W;
      const selectedH = selectedNode.height ?? (selectedNode as any).measured?.height ?? TASK_H;
      const selectedCx = selectedNode.position.x + selectedW / 2;
      const selectedCy = selectedNode.position.y + selectedH / 2;

      let nextId: string | undefined;
      type Candidate = { id: string; score: number; distance: number; directionPenalty: number; directRelationRank: number };
      const candidates: Candidate[] = [];
      for (const n of rfNodesRef.current) {
        if (n.id === selectedId) continue;
        const w = n.width ?? (n as any).measured?.width ?? TASK_W;
        const h = n.height ?? (n as any).measured?.height ?? TASK_H;
        const cx = n.position.x + w / 2;
        const cy = n.position.y + h / 2;
        const dx = cx - selectedCx;
        const dy = cy - selectedCy;

        let primary = 0;
        let orth = 0;
        if (e.key === 'ArrowRight') { primary = dx; orth = Math.abs(dy); }
        else if (e.key === 'ArrowLeft') { primary = -dx; orth = Math.abs(dy); }
        else if (e.key === 'ArrowDown') { primary = dy; orth = Math.abs(dx); }
        else { primary = -dy; orth = Math.abs(dx); } // ArrowUp

        // 仅保留“在该方向上”的节点，允许极小浮点误差。
        if (primary <= 0.5) continue;
        const isDirectParent = sel.parentId === n.id;
        const isDirectChild = n.parentId === selectedId;
        const directRelationRank = (isDirectParent || isDirectChild) ? 0 : 1;
        const distance = Math.hypot(primary, orth);
        const directionPenalty = orth / (primary + 0.0001);
        // 连续权重：方向越偏离、代价越高；同方向下按距离近优先。
        const score = distance * (1 + directionPenalty * 0.65);
        candidates.push({ id: n.id, score, distance, directionPenalty, directRelationRank });
      }
      // 统一规则（加权而非硬优先级）：综合“方向上最邻近”。
      candidates.sort((a, b) => {
        if (a.score !== b.score) return a.score - b.score;
        if (a.distance !== b.distance) return a.distance - b.distance;
        if (a.directionPenalty !== b.directionPenalty) return a.directionPenalty - b.directionPenalty;
        return a.directRelationRank - b.directRelationRank;
      });
      nextId = candidates[0]?.id;
      if (nextId && cur.some((n) => n.id === nextId)) {
        const nextSel = new Set([nextId]);
        armPendingSelectionGuard(pendingSelectionFromClickRef, pendingSelectionClearTimerRef, nextSel);
        setSelectedId(nextId);
        setSelectedIds(nextSel);
        requestAnimationFrame(() => {
          if (dir === 'Text') return;
          const rfHost = containerRef.current?.querySelector<HTMLElement>('.react-flow');
          if (!rfHost) return;
          const vw = rfHost.clientWidth;
          const vh = rfHost.clientHeight;
          if (vw <= 0 || vh <= 0) return;
          const node = rfNodesRef.current.find((n) => n.id === nextId);
          if (!node) return;
          const nodeW = node.width ?? (node as any).measured?.width ?? TASK_W;
          const nodeH = node.height ?? (node as any).measured?.height ?? TASK_H;
          const vx = node.position.x;
          const vy = node.position.y;
          const margin = 48;
          const { x: vpX, y: vpY, zoom } = reactFlowInstance.getViewport();
          const left = vx * zoom + vpX;
          const top = vy * zoom + vpY;
          const right = (vx + nodeW) * zoom + vpX;
          const bottom = (vy + nodeH) * zoom + vpY;
          let nextX = vpX;
          let nextY = vpY;
          if (left < margin) nextX += margin - left;
          else if (right > vw - margin) nextX -= right - (vw - margin);
          if (top < margin) nextY += margin - top;
          else if (bottom > vh - margin) nextY -= bottom - (vh - margin);
          if (nextX !== vpX || nextY !== vpY) {
            reactFlowInstance.setViewport({ x: nextX, y: nextY, zoom }, { duration: 180 });
          }
        });
      }
    }
  }, [selectedId, editingId, dir, clipboard, selectedIds, doAddSibling, doAddChild, doDelete, reactFlowInstance]);

  useEffect(() => {
    // 用捕获阶段确保在 React Flow 内部处理器之前拦截键盘事件
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [handleKeyDown]);

  const handleExport = useCallback(() => {
    const blob = new Blob([JSON.stringify(treeRef.current, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), {
      href: URL.createObjectURL(blob), download: `${mindMap?.name || 'mindmap'}.json`,
    });
    a.click(); URL.revokeObjectURL(a.href);
  }, [mindMap]);

  const handleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) containerRef.current?.requestFullscreen().catch(() => {});
    else document.exitFullscreen();
  }, []);

  const applyMindMapAiOutline = useCallback(
    (
      nextDocBase: MindMapDocumentV1,
      options?: {
        forceLayoutMode?: 'free' | 'auto';
        forceDir?: LayoutDir;
      },
    ) => {
      if (!mindMap) return;
      if (heightRelayoutRaf.current !== null) {
        cancelAnimationFrame(heightRelayoutRaf.current);
        heightRelayoutRaf.current = null;
      }
      if (layoutSettleTimerRef.current != null) {
        window.clearTimeout(layoutSettleTimerRef.current);
        layoutSettleTimerRef.current = null;
      }
      layoutMeasureEpochRef.current += 1;
      const measureEpoch = layoutMeasureEpochRef.current;
      const targetDir = options?.forceDir ?? dir;
      const targetLayoutMode = options?.forceLayoutMode ?? layoutMode;
      const merged: MindMapDocumentV1 = {
        ...nextDocBase,
        layout: { dir: targetDir, layoutMode: targetLayoutMode },
      };
      const parsed = parseMindMapDocument(merged, mindMap.name);
      const nextTree = parsed.tree.length ? parsed.tree : setLabel([...DEFAULT_TREE], 'root', mindMap.name);
      const rootId = nextTree.find((n) => !n.parentId)?.id ?? 'root';
      setSelectedId(rootId);
      setSelectedIds(new Set([rootId]));
      setEditingId(null);
      measuredHeightsRef.current.clear();
      // History/version open must not inherit old free-drag anchors/order.
      rootPosRef.current = null;
      dragOrderRef.current = null;
      pendingSelectionFromClickRef.current = null;
      if (pendingSelectionClearTimerRef.current != null) {
        window.clearTimeout(pendingSelectionClearTimerRef.current);
        pendingSelectionClearTimerRef.current = null;
      }
      setTree(() => {
        treeRef.current = nextTree;
        return nextTree;
      });
      setDir(targetDir);
      setLayoutMode(targetLayoutMode);
      if (targetDir === 'Text') {
        const ttext = treeToText(nextTree);
        textContentSyncedRef.current = ttext;
        setTextContent(ttext);
        const { nodes: tn, edges: te } = computeLayout(nextTree, 'Text', getNodeH);
        const mappedTextNodes = tn.map((n) => ({
          ...n,
          selected: n.id === rootId,
          data: { ...(n.data as NodeData), isEditing: false, measureEpoch },
        }));
        flushSync(() => {
          setRfNodes(mappedTextNodes);
          setRfEdges(te);
        });
        rfNodesRef.current = mappedTextNodes;
      } else {
        const { nodes: newNodes, edges: freshEdges } = computeLayout(nextTree, targetDir, getNodeH);
        const mappedMapNodes = newNodes.map((n) => ({
          ...n,
          selected: n.id === rootId,
          data: { ...(n.data as NodeData), isEditing: false, measureEpoch },
        }));
        flushSync(() => {
          setRfNodes(mappedMapNodes);
          setRfEdges(freshEdges);
        });
        rfNodesRef.current = mappedMapNodes;
      }
      setLayoutVersion((v) => v + 1);
      // Settle pass: after DOM measures new node heights, reflow once more (single timer; cleared on next apply).
      layoutSettleTimerRef.current = window.setTimeout(() => {
        layoutSettleTimerRef.current = null;
        setLayoutVersion((v) => v + 1);
      }, 120);
    },
    [mindMap, dir, layoutMode, getNodeH],
  );

  const openHistoricalAiVersionOnCanvas = useCallback(
    (_turnId: string, versionId: string) => {
      if (!mindMap) return;
      let found: MindMapAiVersion | undefined;
      for (const t of aiThread.turns) {
        found = t.versions.find((x) => x.id === versionId);
        if (found) break;
      }
      if (!found) return;
      if (found.documentSnapshot) {
        if (found.storedFile) {
          setMindMap((prev) => (prev ? { ...prev, mind_map_document: found.storedFile } : prev));
        }
        // Keep current view style unchanged (dir/layoutMode) while switching content.
        applyMindMapAiOutline(found.documentSnapshot);
        return;
      }
      const outline = found.outlineText?.trim() ?? '';
      if (outline) {
        applyMindMapAiOutline(documentFromOutlinePreservingRoot(outline));
        return;
      }
      message.warning('No stored map data for this version.');
    },
    [mindMap, aiThread.turns, applyMindMapAiOutline],
  );

  useEffect(() => {
    if (!mindMap?.id || mindMap.id === PROJECT_WBS_SYNTHETIC_MAP_ID) return;
    let cancelled = false;
    void (async () => {
      try {
        const thread = await fetchMindMapAiThreadFromDb(mindMap.id);
        if (!cancelled) {
          setAiThread(thread);
        }
      } catch (e) {
        console.error(e);
        if (!cancelled) {
          if (isWorkmapSchemaError(e)) {
            message.warning(
              'AI history requires workmap tables. Deploy migration 20260424103000_workmap_mind_map_ai_threads.sql and expose the workmap schema.',
            );
          } else {
            message.error(toErrorMessage(e, 'Could not load AI history.'));
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [mindMap?.id]);

  useEffect(() => {
    if (!workMapAiEnabled) setAiPanelOpen(false);
  }, [workMapAiEnabled]);

  const submitAiPrompt = useCallback(async () => {
    const prompt = aiDraft.trim();
    if (!prompt || !mindMap || !id) return;
    if (mindMap.id === PROJECT_WBS_SYNTHETIC_MAP_ID) return;
    if (!workMapAiEnabled) {
      message.warning('Work Map AI is disabled for this workspace.');
      return;
    }
    setAiBusy(true);
    setAiPanelError(null);
    try {
      const created = await insertMindMapAiTurn({
        mindMapId: id,
        workspaceId: mindMap.workspace_id,
        userPrompt: prompt,
      });
      setAiPanelOpen(true);
      setAiDraft('');
      let thread = await fetchMindMapAiThreadFromDb(id);
      setAiThread(thread);
      const outlineBefore = dir === 'Text' ? textContent : treeToText(treeRef.current);
      const memberMentionNames = CB.members
        .map((r) => (r.name && r.name.trim() ? r.name.trim() : ''))
        .filter(Boolean);
      const priorCompletedTurns = thread.turns
        .filter((t) => t.id !== created.id)
        .map((t) => ({
          userPrompt: t.userPrompt,
          modelOutlines: t.versions.map((v, vi) => ({
            label: v.errorMessage ? `Attempt ${vi + 1} (error)` : `Version ${vi + 1}`,
            body: (v.errorMessage ?? v.outlineText ?? '').trim() || '(empty)',
          })),
        }));
      try {
        const { document, modelUsed } = await refineMindMapOutlineFromGemini(prompt, outlineBefore, {
          memberMentionNames,
          priorCompletedTurns: priorCompletedTurns.length ? priorCompletedTurns : undefined,
          workMapAiEnabled,
          workspaceId: mindMap.workspace_id,
        });
        const merged: MindMapDocumentV1 = { ...document, layout: { dir, layoutMode } };
        const parsed = parseMindMapDocument(merged, mindMap.name);
        const outlineStored = treeToText(parsed.tree.length ? parsed.tree : treeRef.current);
        await insertMindMapAiVersion({
          mindMapId: id,
          turnId: created.id,
          modelName: modelUsed,
          outlineText: outlineStored,
          mindMapDocument: merged,
        });
        thread = await fetchMindMapAiThreadFromDb(id);
        setAiThread(thread);
        applyMindMapAiOutline(document);
        message.success('Map updated from AI.');
      } catch (gemErr) {
        const msg = gemErr instanceof Error ? gemErr.message : String(gemErr);
        setAiPanelError(msg);
        message.error(msg);
        await insertMindMapAiVersion({
          mindMapId: id,
          turnId: created.id,
          modelName: '—',
          outlineText: '',
          errorMessage: msg,
        });
        thread = await fetchMindMapAiThreadFromDb(id);
        setAiThread(thread);
      }
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not save your prompt.'));
      setAiPanelOpen(false);
    } finally {
      setAiBusy(false);
    }
  }, [aiDraft, mindMap, id, dir, layoutMode, textContent, applyMindMapAiOutline, workMapAiEnabled]);

  const searchResults = useMemo(() => {
    if (!searchTerm.trim()) return [];
    const q = searchTerm.toLowerCase();
    return treeRef.current.filter(n => n.label.toLowerCase().includes(q));
  }, [searchTerm, tree]);

  const isProjectWbsCanvas = mindMap?.id === PROJECT_WBS_SYNTHETIC_MAP_ID;

  const pwLatest = projectWbsRef.current?.getLatestDocumentRef;
  if (pwLatest && isProjectWbsCanvas) {
    pwLatest.current = () => documentFromEditorTree(treeRef.current, { dir, layoutMode });
  }

  if (loading) {
    return (
      <div className="aimlink-mindmap-port">
        <div className={`mindmap-editor-page${embedded ? ' mindmap-editor-page--embedded' : ''}`}>
          <div className="mindmap-loading">Loading...</div>
        </div>
      </div>
    );
  }
  if (!mindMap) {
    return (
      <div className="aimlink-mindmap-port">
        <div className={`mindmap-editor-page${embedded ? ' mindmap-editor-page--embedded' : ''}`}>
          <div className="mindmap-loading">WBS map not found.</div>
          <button
            type="button"
            onClick={() => {
              if (embedded) onBack?.();
              else navigate('/app/work-map');
            }}
          >
            Back
          </button>
        </div>
      </div>
    );
  }

  const hideEmbeddedCanvasTitle = embedded && isProjectWbsCanvas;

  return (
    <div className="aimlink-mindmap-port">
    <div
      className={`mindmap-editor-page${embedded ? ' mindmap-editor-page--embedded' : ''}${hideEmbeddedCanvasTitle ? ' mindmap-editor-page--embedded-wbs' : ''}`}
      ref={containerRef}
      tabIndex={-1}
    >
      {/* Toolbar */}
      <div className="mindmap-toolbar">
        {!embedded ? (
          <button type="button" className="btn-back" onClick={() => navigate('/app/work-map')}>
            <ArrowLeft size={14} /> Back
          </button>
        ) : null}
        {!hideEmbeddedCanvasTitle ? (
          <div className="mindmap-title">
            <div className="mindmap-title__name" title={titleOverride || mindMap.name}>
              {titleOverride || mindMap.name}
            </div>
          </div>
        ) : (
          /* Same flex behavior as `.mindmap-title` so zoom + controls stay right-aligned after title removal (WBS embed). */
          <div className="mindmap-toolbar-leading-spacer" aria-hidden />
        )}
        {dir !== 'Text' ? (
          <div className="mm-zoom-toolbar-slot" id={MM_ZOOM_TOOLBAR_SLOT_ID} aria-label="Canvas zoom" />
        ) : null}
        {dir !== 'Text' && layoutMode === 'auto' ? (
          <div className="mm-dir-group">
            {MAP_DIR_OPTIONS.map((d) => (
              <button
                key={d.value}
                type="button"
                className={`mm-dir-btn mm-dir-btn--icon-only${dir === d.value ? ' active' : ''}`}
                title={d.title}
                aria-label={d.ariaLabel}
                aria-pressed={dir === d.value}
                onClick={() => handleDirChange(d.value)}
              >
                <span
                  className="mm-dir-btn__workmap-icon"
                  style={{ transform: `rotate(${d.iconRotateDeg}deg)` }}
                  aria-hidden
                >
                  <ApartmentOutlined />
                </span>
              </button>
            ))}
          </div>
        ) : null}
        {dir !== 'Text' ? (
          <button
            className={`mm-mode-btn${layoutMode === 'auto' ? ' active' : ''}`}
            onClick={() => {
              const next = layoutMode === 'auto' ? 'free' : 'auto';
              setLayoutMode(next);
              if (next === 'auto') setLayoutVersion((v) => v + 1);
            }}
            title={layoutMode === 'auto' ? 'Auto layout (click for freeform canvas)' : 'Freeform canvas (click for auto layout)'}
          >
            {layoutMode === 'auto' ? (
              <>
                <LayoutGrid size={13} /> Auto layout
              </>
            ) : (
              <>
                <Move size={13} /> Freeform
              </>
            )}
          </button>
        ) : null}
        <button
          type="button"
          className={`mm-dir-btn mm-dir-btn--text${dir === 'Text' ? ' active' : ''}`}
          onClick={() => {
            if (dir === 'Text') {
              handleDirChange(lastMapDirRef.current);
              return;
            }
            lastMapDirRef.current = dir;
            handleDirChange('Text');
          }}
          title={dir === 'Text' ? 'Switch to map mode' : 'Switch to text mode'}
        >
          <ArrowLeftRight size={13} />
          {dir === 'Text' ? 'Map mode' : 'Text mode'}
        </button>

        <div className="mindmap-toolbar-actions">
          <button
            className="btn-tool btn-tool--icon"
            onClick={() => {
              setShowSearch(true);
              setTimeout(() => searchRef.current?.focus(), 50);
            }}
            title="Ctrl/Cmd+F"
          >
            <Search size={14} />
          </button>
          <button className="btn-tool btn-tool--icon" onClick={handleExport} title="Shift+Ctrl/Cmd+S">
            <Download size={14} />
          </button>
          <button className="btn-tool btn-tool--icon" onClick={handleFullscreen} title="Alt+Ctrl/Cmd+F">
            {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button type="button" className="btn-tool btn-tool--icon" onClick={() => setShowShortcuts((v) => !v)} title="Shortcuts">
            <Keyboard size={14} />
          </button>
        </div>
      </div>

      {/* Canvas / Text Editor */}
      <div className={`mindmap-main${aiPanelOpen && workMapAiEnabled ? ' mindmap-main--split' : ''}`}>
        <div className="mindmap-main__editor">
        {dir === 'Text' && (
        <div ref={textEditorContainerRef} className="mindmap-text-editor-container">
          <div ref={textScrollRef} className="mindmap-text-scroll">
            {/* 内层画布与 textarea 同像素尺寸，由外层 mindmap-text-scroll 统一滚动，避免 transform 与内滚合成滞后 */}
            <div
              className="mindmap-text-inner"
              style={{
                position: 'relative',
                width: textDecorationSvg.width,
                height: textDecorationSvg.height,
              }}
            >
            <div ref={textDecorationRef} className="mindmap-text-decoration" aria-hidden="true">
              <div
                className="mindmap-text-decoration-pan"
                style={{
                  width: textDecorationSvg.width,
                  height: textDecorationSvg.height,
                }}
              >
                <div
                  className="mindmap-text-indent-guide"
                  style={{ backgroundPosition: `${textDecorationSvg.padLForGuide}px 0` }}
                />
                <svg
                  className="mindmap-text-decoration-svg"
                  width={textDecorationSvg.width}
                  height={textDecorationSvg.height}
                  viewBox={textDecorationSvg.viewBox}
                >
                  <defs>
                    <circle id="mm-text-dot-shape" r="4" fill="#98A2B3" />
                  </defs>
                  {textDecorationSvg.paths.map((d, i) => (
                    <path key={`p-${i}`} d={d} fill="none" stroke="#98A2B3" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
                  ))}
                  {textDecorationSvg.rootDot ? (
                    <use href="#mm-text-dot-shape" x={textDecorationSvg.rootDot.cx} y={textDecorationSvg.rootDot.cy} />
                  ) : null}
                  {textDecorationSvg.dots.map((dot, i) => (
                    <use key={`d-${i}`} href="#mm-text-dot-shape" x={dot.cx} y={dot.cy} />
                  ))}
                </svg>
              </div>
            </div>
            <textarea
            ref={textEditorRef}
            className="mindmap-text-editor mindmap-text-editor--scroll-canvas"
            value={textContent}
            onWheel={(e) => {
              const host = textScrollRef.current;
              if (!host) return;
              const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * host.clientHeight : e.deltaY;
              const dxRaw = e.deltaMode === 1 ? e.deltaX * 16 : e.deltaMode === 2 ? e.deltaX * host.clientWidth : e.deltaX;
              const dx = e.shiftKey && dxRaw === 0 ? dy : dxRaw;
              const prevTop = host.scrollTop;
              const prevLeft = host.scrollLeft;
              if (dy !== 0) host.scrollTop += dy;
              if (dx !== 0) host.scrollLeft += dx;
              if (host.scrollTop !== prevTop || host.scrollLeft !== prevLeft) {
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            onChange={(e) => {
              const val = e.target.value;
              const cursor = e.target.selectionStart ?? val.length;
              handleTextChange(val);
              if ((e.nativeEvent as InputEvent).isComposing) return;
              const nativeEvt = e.nativeEvent as InputEvent;
              const inputChar = nativeEvt.data ?? '';
              const mentionTyped = nativeEvt.inputType === 'insertText' && (inputChar === '@' || inputChar === '＠');
              const hashTyped = nativeEvt.inputType === 'insertText' && (inputChar === '#' || inputChar === '＃');
              const plainTypingWhileDateOpen =
                textDatePick
                && nativeEvt.inputType?.startsWith('insert')
                && !hashTyped;
              let ma = (textMention || mentionTyped) ? findMentionAnchor(val, cursor) : null;
              if (ma && ma.query.trim() !== '') {
                const q = ma.query.toLowerCase();
                const hasMatch = CB.members.some(m => {
                  const text = (m.name || m.email).toLowerCase();
                  let qi = 0;
                  for (let i = 0; i < text.length && qi < q.length; i++) {
                    if (text[i] === q[qi]) qi++;
                  }
                  return qi === q.length;
                });
                if (!hasMatch) ma = null;
              }
              const da = !ma && hashTyped ? findDateAnchor(val, cursor) : null;
              setTextMention(ma);
              setTextDatePick(plainTypingWhileDateOpen ? false : !!da);
              setTextDateAnchorStart(da ? da.start : null);
              if (plainTypingWhileDateOpen || da) setTextDatePickerFocused(false);
              if ((ma || da) && textEditorRef.current) {
                setTextPortalStyle(getCaretPortalStyle(textEditorRef.current));
              }
            }}
            onKeyDown={(e) => {
              const textarea = e.currentTarget;
              const start = textarea.selectionStart;
              const end = textarea.selectionEnd;
              const value = textarea.value;
              if (isKeyboardEventFromImeComposition(e)) return;

              if (textMention !== null) {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setTextMentionIdx(i => {
                    if (textFilteredMembers.length <= 0) return 0;
                    return (i + 1 + textFilteredMembers.length) % textFilteredMembers.length;
                  });
                  return;
                }
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setTextMentionIdx(i => {
                    if (textFilteredMembers.length <= 0) return 0;
                    return (i - 1 + textFilteredMembers.length) % textFilteredMembers.length;
                  });
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const m = textFilteredMembers[Math.min(textMentionIdx, textFilteredMembers.length - 1)];
                  if (m && textMention && textFilteredMembers.length > 0) {
                    const name = m.name || m.email.split('@')[0];
                    const rawBefore = value.slice(0, textMention.start);
                    const before = rawBefore && !/\s$/.test(rawBefore) ? `${rawBefore} ` : rawBefore;
                    const after = value.slice(textMention.start + 1 + textMention.query.length);
                    const next = `${before}@${name} ${after}`;
                    const caret = (before + `@${name} `).length;
                    handleTextChange(next);
                    setTextMention(null);
                    setTimeout(() => textarea.setSelectionRange(caret, caret), 0);
                  }
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setTextMention(null);
                  return;
                }
              }

              if (textDatePick) {
                if (!textDatePickerFocused && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Enter')) {
                  e.preventDefault();
                  textDateInputRef.current?.focus();
                  return;
                }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  // 日期选择器不需要上下键导航，但需要阻止文本编辑器处理
                  return;
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  return;
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setTextDatePick(false);
                  setTextDateAnchorStart(null);
                  setTextDatePickerFocused(false);
                  return;
                } else {
                  setTextDatePick(false);
                  setTextDateAnchorStart(null);
                  setTextDatePickerFocused(false);
                }
              }

              if (e.key === 'Backspace' && start === end) {
                const r = backspaceLeadingChunk(value, start);
                if (r) {
                  e.preventDefault();
                  handleTextChange(r.next);
                  setTimeout(() => textarea.setSelectionRange(r.cursor, r.cursor), 0);
                  return;
                }
              }
              if (e.key === 'Delete' && start === end) {
                const r = deleteForwardLeadingChunk(value, start);
                if (r) {
                  e.preventDefault();
                  handleTextChange(r.next);
                  setTimeout(() => textarea.setSelectionRange(r.cursor, r.cursor), 0);
                  return;
                }
              }
              if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && start === end && start < value.length) {
                const ins = insertIndentStepAt(value, start, ' ');
                if (ins) {
                  e.preventDefault();
                  handleTextChange(ins.next);
                  setTimeout(() => textarea.setSelectionRange(ins.cursor, ins.cursor), 0);
                  return;
                }
              }

              if (e.key === 'Tab') {
                e.preventDefault();
                const lines = value.split('\n');
                const startLine = lineIndexAt(value, start);
                const endLine = lineIndexAt(value, Math.max(end - 1, 0));
                const lo = Math.min(startLine, endLine);
                const hi = Math.max(startLine, endLine);
                const lineStarts = lineStartOffsets(value);

                const stripOneUnit = (line: string): [string, number] => {
                  if (line.startsWith('\t')) return [line.slice(1), 1];
                  const m = line.match(/^ {1,4}/);
                  if (m) return [line.slice(m[0].length), m[0].length];
                  return [line, 0];
                };

                if (e.shiftKey) {
                  let removedBeforeStart = 0;
                  let removedBeforeEnd = 0;
                  for (let li = lo; li <= hi; li++) {
                    const [nextLine, n] = stripOneUnit(lines[li]);
                    const ls = lineStarts[li]!;
                    if (n > 0) {
                      if (ls <= start) removedBeforeStart += n;
                      if (ls < end) removedBeforeEnd += n;
                    }
                    lines[li] = nextLine;
                  }
                  const newValue = lines.join('\n');
                  handleTextChange(newValue);
                  const newStart = Math.max(0, start - removedBeforeStart);
                  const newEnd = Math.max(newStart, end - removedBeforeEnd);
                  setTimeout(() => textarea.setSelectionRange(newStart, newEnd), 0);
                } else if (start === end) {
                  const ins = insertIndentStepAt(value, start, 'Tab');
                  if (ins) {
                    handleTextChange(ins.next);
                    setTimeout(() => textarea.setSelectionRange(ins.cursor, ins.cursor), 0);
                  } else {
                    let addedBeforeStart = 0;
                    let addedBeforeEnd = 0;
                    const u = TEXT_TAB_UNIT.length;
                    for (let li = lo; li <= hi; li++) {
                      const ls = lineStarts[li]!;
                      if (ls <= start) addedBeforeStart += u;
                      if (ls < end) addedBeforeEnd += u;
                      lines[li] = TEXT_TAB_UNIT + lines[li];
                    }
                    const newValue = lines.join('\n');
                    handleTextChange(newValue);
                    setTimeout(() => textarea.setSelectionRange(start + addedBeforeStart, end + addedBeforeEnd), 0);
                  }
                } else {
                  let addedBeforeStart = 0;
                  let addedBeforeEnd = 0;
                  const u = TEXT_TAB_UNIT.length;
                  for (let li = lo; li <= hi; li++) {
                    const ls = lineStarts[li]!;
                    if (ls <= start) addedBeforeStart += u;
                    if (ls < end) addedBeforeEnd += u;
                    lines[li] = TEXT_TAB_UNIT + lines[li];
                  }
                  const newValue = lines.join('\n');
                  handleTextChange(newValue);
                  setTimeout(() => textarea.setSelectionRange(start + addedBeforeStart, end + addedBeforeEnd), 0);
                }
              } else if (e.key === 'Enter' && !e.shiftKey) {
                // Enter: 换行，保持当前行的缩进
                e.preventDefault();
                const lineStart = value.substring(0, start).lastIndexOf('\n') + 1;
                const currentLine = value.substring(lineStart, start);
                const indentMatch = currentLine.match(/^(\s*)/);
                const indent = indentMatch ? indentMatch[1] : '';
                const newValue = value.substring(0, start) + '\n' + indent + value.substring(end);
                const newStart = start + 1 + indent.length;
                handleTextChange(newValue);
                setTimeout(() => {
                  textarea.setSelectionRange(newStart, newStart);
                }, 0);
              }
            }}
            placeholder="Type here. Tab / Space: +4 spaces in indent; Backspace: -4 in indent. # opens date…"
            spellCheck={false}
          />
            </div>
          </div>
          
          {/* @ 人员选择 */}
          {textMention !== null && createPortal(
            <MentionPicker
              members={textFilteredMembers}
              activeIndex={textMentionIdx}
              style={textPortalStyle}
              listRef={textMentionListRef}
              onHover={setTextMentionIdx}
              onSelect={(m) => {
                if (!textEditorRef.current || !textMention) return;
                const ta = textEditorRef.current;
                const name = m.name || m.email.split('@')[0];
                const rawBefore = textContent.slice(0, textMention.start);
                const before = rawBefore && !/\s$/.test(rawBefore) ? `${rawBefore} ` : rawBefore;
                const after = textContent.slice(textMention.start + 1 + textMention.query.length);
                const next = `${before}@${name} ${after}`;
                const caret = (before + `@${name} `).length;
                handleTextChange(next);
                setTextMention(null);
                requestAnimationFrame(() => {
                  ta.focus();
                  ta.setSelectionRange(caret, caret);
                });
              }}
            />,
            fullscreenSafePortalRoot()
          )}

          {/* # 日期选择 */}
          {textDatePick && createPortal(
            <DatePicker
              style={textPortalStyle}
              inputRef={textDateInputRef}
              defaultValue={defaultDatetime()}
              onConfirm={(value) => {
                const fmt = formatDatetimeForToken(value);
                const start = textDateAnchorStart ?? textContent.lastIndexOf('#');
                if (start >= 0) {
                  const beforeRaw = textContent.slice(0, start);
                  const before = withLeadingSpaceForTokenPrefix(beforeRaw);
                  const after = textContent.slice(start + 1).replace(/^[ \t]+/, '');
                  const next = `${before}#${fmt} ${after}`;
                  const nextCaret = (before + `#${fmt} `).length;
                  handleTextChange(next);
                  setTimeout(() => textEditorRef.current?.setSelectionRange(nextCaret, nextCaret), 0);
                }
                setTextDatePick(false);
                setTextDateAnchorStart(null);
                setTextDatePickerFocused(false);
                requestAnimationFrame(() => {
                  const host = textScrollRef.current;
                  const prevTop = host?.scrollTop ?? 0;
                  const prevLeft = host?.scrollLeft ?? 0;
                  try {
                    textEditorRef.current?.focus({ preventScroll: true } as FocusOptions);
                  } catch {
                    textEditorRef.current?.focus();
                  }
                  if (host) {
                    host.scrollTop = prevTop;
                    host.scrollLeft = prevLeft;
                  }
                });
              }}
              onCancel={() => {
                setTextDatePick(false);
                setTextDateAnchorStart(null);
                setTextDatePickerFocused(false);
                requestAnimationFrame(() => {
                  try {
                    textEditorRef.current?.focus({ preventScroll: true } as FocusOptions);
                  } catch {
                    textEditorRef.current?.focus();
                  }
                });
              }}
              onInputFocus={() => setTextDatePickerFocused(true)}
              autoFocusInput={false}
            />,
            fullscreenSafePortalRoot()
          )}
        </div>
        )}

        {/* React Flow 画布始终挂载，仅通过样式隐藏，避免卸载时 removeChild 异常 */}
        <div
          ref={setFlowCanvas}
          className={`mindmap-flow-container${isExpanding ? ' mm-expanding' : ''}${dir === 'Text' ? ' mindmap-flow-container--hidden' : ''}${rightPanning ? ' mm-panning' : ''}`}
          onContextMenu={(event) => event.preventDefault()}
          onPointerDownCapture={onCanvasPointerDown}
          onPointerMove={onCanvasPointerMove}
          onPointerUp={endCanvasPointer}
          onPointerCancel={endCanvasPointer}
        >
          <ReactFlow
          nodes={rfNodes} edges={rfEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          proOptions={{ hideAttribution: true }}
          onNodesChange={handleNodesChange}
          onEdgesChange={onRfEdgesChange}
          onNodeClick={(e: ReactMouseEvent, n: Node) => {
            if (editingId) return;
            const isMac = /mac/i.test(navigator.platform);
            const mod = isMac ? e.metaKey : e.ctrlKey;
            const shift = e.shiftKey;
            
            if (mod || shift) {
              // Ctrl/Cmd+Click 或 Shift+Click：多选
              setSelectedIds(prev => {
                const next = new Set(prev);
                if (next.has(n.id)) {
                  next.delete(n.id);
                } else {
                  next.add(n.id);
                }
                if (next.size > 0) {
                  setSelectedId(Array.from(next)[next.size - 1]); // 最后一个作为主选中
                }
                pendingSelectionFromClickRef.current = new Set(next);
                if (pendingSelectionClearTimerRef.current != null) {
                  window.clearTimeout(pendingSelectionClearTimerRef.current);
                }
                pendingSelectionClearTimerRef.current = window.setTimeout(() => {
                  pendingSelectionFromClickRef.current = null;
                  pendingSelectionClearTimerRef.current = null;
                }, PENDING_SELECTION_GUARD_MS);
                return next;
              });
            } else {
              // 普通点击：单选
              const next = new Set([n.id]);
              setSelectedId(n.id);
              setSelectedIds(next);
              pendingSelectionFromClickRef.current = next;
              if (pendingSelectionClearTimerRef.current != null) {
                window.clearTimeout(pendingSelectionClearTimerRef.current);
              }
              pendingSelectionClearTimerRef.current = window.setTimeout(() => {
                pendingSelectionFromClickRef.current = null;
                pendingSelectionClearTimerRef.current = null;
              }, PENDING_SELECTION_GUARD_MS);
            }
          }}
          onSelectionChange={(params: OnSelectionChangeParams<Node, Edge>) => {
            if (isDraggingRef.current || boxSelectingRef.current) return;
            if (params.nodes.length > 0) {
              const ids = new Set<string>(params.nodes.map((n: Node) => n.id));
              const pending = pendingSelectionFromClickRef.current;
              if (pending && !areSetsEqual(ids, pending)) return;
              setSelectedIds(ids);
              setSelectedId(Array.from(ids)[ids.size - 1]!);
            }
          }}
          multiSelectionKeyCode={['Meta', 'Control']}
          selectionOnDrag={false}
          panOnDrag={false}
          onPaneContextMenu={(event: ReactMouseEvent) => event.preventDefault()}
          onNodeContextMenu={(event: ReactMouseEvent) => event.preventDefault()}
          onSelectionContextMenu={(event: ReactMouseEvent) => event.preventDefault()}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          minZoom={ZOOM_MIN} maxZoom={ZOOM_MAX}
          zoomOnScroll={false}
          panOnScroll
          panOnScrollSpeed={1}
          preventScrolling
          zoomOnPinch
          zoomActivationKeyCode={null}
          deleteKeyCode={null}
          nodesFocusable={false}
        >
          <ZoomRulerToolbarPortal active={dir !== 'Text'} />
        </ReactFlow>
        {marquee && (marquee.w > 0 || marquee.h > 0) ? (
          <div className="mm-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />
        ) : null}
        </div>
        {workMapAiEnabled && !isProjectWbsCanvas && !aiPanelOpen ? (
          <MindMapAiFloatingComposer
            draft={aiDraft}
            onDraftChange={setAiDraft}
            onOpenHistoryPanel={() => setAiPanelOpen(true)}
            onSubmit={() => {
              void submitAiPrompt();
            }}
            disabled={!mindMap}
            busy={aiBusy}
          />
        ) : null}
        </div>
        {workMapAiEnabled && !isProjectWbsCanvas ? (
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
            onOpenVersionOnCanvas={openHistoricalAiVersionOnCanvas}
            submitterName={aiSubmitterName}
          />
        ) : null}
      </div>

      {/* Hint + React Flow attribution (same row, link right-aligned) */}
      <div className="mindmap-hint">
        <div className="mindmap-hint__body">
          Double-click / Space: edit · Enter: sibling · Tab: child · Delete · Arrows · Ctrl/Cmd+/: fold
          <span className="mm-hint-sep">·</span>
          <kbd>@</kbd> person <kbd>#</kbd> due date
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

      {/* Search modal */}
      {showSearch && (
        <div className="mm-overlay" onClick={() => { setShowSearch(false); setSearchTerm(''); }}>
          <div className="mm-modal" onClick={e => e.stopPropagation()}>
            <div className="mm-modal-header">
              <Search size={14} />
              <input ref={searchRef} className="mm-search-input" placeholder="Search nodes…"
                value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') { setShowSearch(false); setSearchTerm(''); }
                  if (
                    e.key === 'Enter'
                    && !isKeyboardEventFromImeComposition(e)
                    && searchResults.length
                  ) {
                    const id = searchResults[0].id;
                    const nextSel = new Set([id]);
                    armPendingSelectionGuard(pendingSelectionFromClickRef, pendingSelectionClearTimerRef, nextSel);
                    setSelectedId(id);
                    setSelectedIds(nextSel);
                    setShowSearch(false);
                    setSearchTerm('');
                  }
                }} />
              <button className="mm-modal-close" onClick={() => { setShowSearch(false); setSearchTerm(''); }}><X size={13} /></button>
            </div>
            <div className="mm-modal-body">
              {searchResults.length === 0 && searchTerm && <div className="mm-empty">No nodes found</div>}
              {searchResults.map(n => (
                <button
                  key={n.id}
                  className="mm-list-item"
                  onClick={() => {
                    const nextSel = new Set([n.id]);
                    armPendingSelectionGuard(pendingSelectionFromClickRef, pendingSelectionClearTimerRef, nextSel);
                    setSelectedId(n.id);
                    setSelectedIds(nextSel);
                    setShowSearch(false);
                    setSearchTerm('');
                  }}
                >
                  {n.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Shortcuts modal */}
      {showShortcuts && (
        <div className="mm-overlay" onClick={() => setShowShortcuts(false)}>
          <div className="mm-modal mm-shortcuts" onClick={e => e.stopPropagation()}>
            <div className="mm-modal-header"><Keyboard size={14} /> Shortcuts
              <button className="mm-modal-close" onClick={() => setShowShortcuts(false)}><X size={13} /></button>
            </div>
            <table className="mm-sc-table"><tbody>
              {[['Node','Enter','Insert sibling'],['Node','Tab','Insert child'],['Node','Delete','Delete node'],
                ['Node','↑↓←→','Navigate'],['Node','Ctrl/Cmd+/','Expand / collapse'],['Node','Space','Edit node'],
                ['Node','Ctrl/Cmd+C','Copy (with subtree)'],['Node','Ctrl/Cmd+V','Paste'],
                ['Task','@','Assign person'],['Task','#','Due date'],
                ['Actions','Ctrl/Cmd+F','Search'],['Actions','Alt+Ctrl/Cmd+F','Fullscreen'],['Actions','Shift+Ctrl/Cmd+S','Export JSON'],
              ].map(([cat,key,desc],i) => (
                <tr key={i}><td className="mm-sc-cat">{cat}</td><td className="mm-sc-key"><kbd>{key}</kbd></td><td className="mm-sc-desc">{desc}</td></tr>
              ))}
            </tbody></table>
          </div>
        </div>
      )}
    </div>
    </div>
  );
}
