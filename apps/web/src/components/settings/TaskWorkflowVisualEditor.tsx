/**
 * Workflow visual editor: left = fixed-scale canvas (nodes + drag connections), right = inspector.
 * Layout: `task_blueprints.preferences.workflow_visual.positions`.
 * Rules: `task_workflow_rules` (+ conditions JSON).
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  ReactFlow,
  ReactFlowProvider,
  reconnectEdge,
  useEdgesState,
  useNodesState,
  MarkerType,
  Handle,
  Position,
  type Connection,
  type CoordinateExtent,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Button,
  Card,
  Checkbox,
  Divider,
  Form,
  Input,
  List,
  Modal,
  Select,
  Space,
  Typography,
  message,
} from 'antd';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';
import '@/styles/aimlink-web-task-workflow-visual.scss';

const { Text, Title } = Typography;

export type VisualWorkflowStatus = {
  id: string;
  internal_code: string;
  display_label: string;
  list_position: number;
  is_start_state?: boolean | null;
  is_end_state?: boolean | null;
  canonical_phase_anchor?: string | null;
};

export type VisualWorkflowRule = {
  id: string;
  from_state_id: string;
  to_state_id: string;
  rule_label: string | null;
  conditions: Record<string, unknown> | null;
  list_position: number;
};

const PHASE_OPTIONS = [
  { value: 'planning', label: 'Planning (P)' },
  { value: 'doing', label: 'Doing (D)' },
  { value: 'checking', label: 'Checking (C)' },
  { value: 'archived', label: 'Archived (A)' },
];

const ROLE_OPTIONS = [
  { value: 'participant', label: 'Participant' },
  { value: 'assignee', label: 'Assignee' },
  { value: 'reviewer', label: 'Reviewer' },
  { value: 'observer', label: 'Observer' },
  { value: 'creator', label: 'Creator' },
  { value: 'assigner', label: 'Assigner' },
];

function phaseColumn(code: string): number {
  const c = (code ?? '').toLowerCase();
  if (c === 'planning') return 0;
  if (c === 'doing') return 1;
  if (c === 'checking') return 2;
  if (c === 'archived') return 3;
  return 1;
}

/** Maps `task_workflow_status.internal_code` (base phase) to node chrome class. */
function phaseStyleKey(code: string): 'planning' | 'doing' | 'checking' | 'archived' | 'other' {
  const c = (code ?? '').toLowerCase();
  if (c === 'planning' || c === 'doing' || c === 'checking' || c === 'archived') return c;
  return 'other';
}

/** React Flow needs separate source/target handles; we stack them at the same spot so only four dots show. */
const WF_HANDLE = {
  SRC_T: 'wf-src-t',
  SRC_R: 'wf-src-r',
  SRC_B: 'wf-src-b',
  SRC_L: 'wf-src-l',
  TGT_T: 'wf-tgt-t',
  TGT_R: 'wf-tgt-r',
  TGT_B: 'wf-tgt-b',
  TGT_L: 'wf-tgt-l',
} as const;

/** Approximate node box (px) for inferring best handles when `conditions` has no anchors. */
const WF_NODE_W = 176;
const WF_NODE_H = 72;

/**
 * Drag/clamp / `nodeExtent` — align with `.aimlink-wf-node { min-width: 148px }`.
 * Using `WF_NODE_W` here caused maxX = w - 176 while typical cards are narrower, so the right edge stopped short.
 */
const WF_NODE_EXTENT_W = 148;

const SRC_HANDLES_LIST = [
  WF_HANDLE.SRC_T,
  WF_HANDLE.SRC_R,
  WF_HANDLE.SRC_B,
  WF_HANDLE.SRC_L,
] as const;

const TGT_HANDLES_LIST = [
  WF_HANDLE.TGT_T,
  WF_HANDLE.TGT_R,
  WF_HANDLE.TGT_B,
  WF_HANDLE.TGT_L,
] as const;

/** Self-loop (from === to): alternate sides so multiple loops stay visible. */
const SELF_LOOP_PAIRS: { sourceHandle: string; targetHandle: string }[] = [
  { sourceHandle: WF_HANDLE.SRC_R, targetHandle: WF_HANDLE.TGT_B },
  { sourceHandle: WF_HANDLE.SRC_B, targetHandle: WF_HANDLE.TGT_R },
  { sourceHandle: WF_HANDLE.SRC_T, targetHandle: WF_HANDLE.TGT_L },
  { sourceHandle: WF_HANDLE.SRC_L, targetHandle: WF_HANDLE.TGT_T },
];

function sideCharFromHandleId(handleId: string): 't' | 'r' | 'b' | 'l' {
  if (handleId.endsWith('-t')) return 't';
  if (handleId.endsWith('-r')) return 'r';
  if (handleId.endsWith('-b')) return 'b';
  if (handleId.endsWith('-l')) return 'l';
  return 'r';
}

function anchorForSide(nodeTopLeft: { x: number; y: number }, side: 't' | 'r' | 'b' | 'l'): { x: number; y: number } {
  const { x, y } = nodeTopLeft;
  const w = WF_NODE_W;
  const h = WF_NODE_H;
  switch (side) {
    case 't':
      return { x: x + w / 2, y };
    case 'r':
      return { x: x + w, y: y + h / 2 };
    case 'b':
      return { x: x + w / 2, y: y + h };
    default:
      return { x, y: y + h / 2 };
  }
}

function centerDistance(
  fromId: string,
  toId: string,
  positionById: Map<string, { x: number; y: number }>,
): number {
  const a = positionById.get(fromId);
  const b = positionById.get(toId);
  if (!a || !b) return 0;
  const ax = a.x + WF_NODE_W / 2;
  const ay = a.y + WF_NODE_H / 2;
  const bx = b.x + WF_NODE_W / 2;
  const by = b.y + WF_NODE_H / 2;
  return Math.hypot(bx - ax, by - ay);
}

/**
 * Pick source/target handles per rule: minimize anchor-to-anchor distance while penalizing reuse of the same
 * side on a node (reduces overlapping outgoing/incoming segments).
 */
function assignHandlesGreedy(
  rules: VisualWorkflowRule[],
  positionById: Map<string, { x: number; y: number }>,
): Map<string, { sourceHandle: string; targetHandle: string }> {
  const out = new Map<string, { sourceHandle: string; targetHandle: string }>();
  const sourceUsage = new Map<string, Map<string, number>>();
  const targetUsage = new Map<string, Map<string, number>>();

  const bump = (coll: Map<string, Map<string, number>>, nodeId: string, hid: string, d: number) => {
    if (!coll.has(nodeId)) coll.set(nodeId, new Map());
    const m = coll.get(nodeId)!;
    m.set(hid, (m.get(hid) ?? 0) + d);
  };

  const sorted = [...rules].sort((a, b) => {
    const da = centerDistance(a.from_state_id, a.to_state_id, positionById);
    const db = centerDistance(b.from_state_id, b.to_state_id, positionById);
    if (db !== da) return db - da;
    const lp = (a.list_position ?? 0) - (b.list_position ?? 0);
    if (lp !== 0) return lp;
    return a.id.localeCompare(b.id);
  });

  const REUSE_PENALTY = 8000;
  let selfLoopOrdinal = 0;

  for (const r of sorted) {
    const sp = positionById.get(r.from_state_id);
    const tp = positionById.get(r.to_state_id);
    if (!sp || !tp) {
      out.set(
        r.id,
        inferHandlesFromPositions(sp ?? { x: 0, y: 0 }, tp ?? { x: 0, y: 0 }),
      );
      continue;
    }

    if (r.from_state_id === r.to_state_id) {
      const pair = SELF_LOOP_PAIRS[selfLoopOrdinal % SELF_LOOP_PAIRS.length]!;
      selfLoopOrdinal += 1;
      bump(sourceUsage, r.from_state_id, pair.sourceHandle, 1);
      bump(targetUsage, r.to_state_id, pair.targetHandle, 1);
      out.set(r.id, pair);
      continue;
    }

    let best: { sourceHandle: string; targetHandle: string } | null = null;
    let bestCost = Infinity;

    for (const sh of SRC_HANDLES_LIST) {
      for (const th of TGT_HANDLES_LIST) {
        const p1 = anchorForSide(sp, sideCharFromHandleId(sh));
        const p2 = anchorForSide(tp, sideCharFromHandleId(th));
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const su = sourceUsage.get(r.from_state_id)?.get(sh) ?? 0;
        const tu = targetUsage.get(r.to_state_id)?.get(th) ?? 0;
        const cost = dist + su * REUSE_PENALTY + tu * REUSE_PENALTY;
        if (cost < bestCost) {
          bestCost = cost;
          best = { sourceHandle: sh, targetHandle: th };
        }
      }
    }

    if (best) {
      bump(sourceUsage, r.from_state_id, best.sourceHandle, 1);
      bump(targetUsage, r.to_state_id, best.targetHandle, 1);
      out.set(r.id, best);
    }
  }

  return out;
}

/** When set in `task_workflow_rules.conditions`, overrides greedy anchor assignment for that rule. */
function parsePersistedHandleOverride(
  r: VisualWorkflowRule,
): { sourceHandle: string; targetHandle: string } | null {
  const c = r.conditions as Record<string, unknown> | null | undefined;
  if (!c) return null;
  const sh = c.source_handle;
  const th = c.target_handle;
  if (typeof sh !== 'string' || typeof th !== 'string') return null;
  if (
    !(SRC_HANDLES_LIST as readonly string[]).includes(sh) ||
    !(TGT_HANDLES_LIST as readonly string[]).includes(th)
  ) {
    return null;
  }
  return { sourceHandle: sh, targetHandle: th };
}

function inferHandlesFromPositions(
  sourceTopLeft: { x: number; y: number },
  targetTopLeft: { x: number; y: number },
): { sourceHandle: string; targetHandle: string } {
  const scx = sourceTopLeft.x + WF_NODE_W / 2;
  const scy = sourceTopLeft.y + WF_NODE_H / 2;
  const tcx = targetTopLeft.x + WF_NODE_W / 2;
  const tcy = targetTopLeft.y + WF_NODE_H / 2;
  const dx = tcx - scx;
  const dy = tcy - scy;
  if (Math.abs(dx) >= Math.abs(dy)) {
    if (dx >= 0) return { sourceHandle: WF_HANDLE.SRC_R, targetHandle: WF_HANDLE.TGT_L };
    return { sourceHandle: WF_HANDLE.SRC_L, targetHandle: WF_HANDLE.TGT_R };
  }
  if (dy >= 0) return { sourceHandle: WF_HANDLE.SRC_B, targetHandle: WF_HANDLE.TGT_T };
  return { sourceHandle: WF_HANDLE.SRC_T, targetHandle: WF_HANDLE.TGT_B };
}

function WorkflowStateNode({ data, selected }: NodeProps) {
  const d = data as { label: string; code: string };
  const h = 'aimlink-wf-handle';
  const phase = phaseStyleKey(d.code);
  const phaseMod =
    phase === 'other' ? ' aimlink-wf-node--phase-other' : ` aimlink-wf-node--phase-${phase}`;
  return (
    <div
      className={`aimlink-wf-node${phaseMod}${selected ? ' aimlink-wf-node--selected' : ''}`}
    >
      <Handle
        id={WF_HANDLE.TGT_T}
        type="target"
        position={Position.Top}
        className={`${h} ${h}--stack ${h}--target`}
        isConnectable
        style={{ left: '50%' }}
      />
      <Handle
        id={WF_HANDLE.SRC_T}
        type="source"
        position={Position.Top}
        className={`${h} ${h}--stack ${h}--source`}
        isConnectable
        style={{ left: '50%' }}
      />
      <Handle
        id={WF_HANDLE.TGT_R}
        type="target"
        position={Position.Right}
        className={`${h} ${h}--stack ${h}--target`}
        isConnectable
        style={{ top: '50%' }}
      />
      <Handle
        id={WF_HANDLE.SRC_R}
        type="source"
        position={Position.Right}
        className={`${h} ${h}--stack ${h}--source`}
        isConnectable
        style={{ top: '50%' }}
      />
      <Handle
        id={WF_HANDLE.TGT_B}
        type="target"
        position={Position.Bottom}
        className={`${h} ${h}--stack ${h}--target`}
        isConnectable
        style={{ left: '50%' }}
      />
      <Handle
        id={WF_HANDLE.SRC_B}
        type="source"
        position={Position.Bottom}
        className={`${h} ${h}--stack ${h}--source`}
        isConnectable
        style={{ left: '50%' }}
      />
      <Handle
        id={WF_HANDLE.TGT_L}
        type="target"
        position={Position.Left}
        className={`${h} ${h}--stack ${h}--target`}
        isConnectable
        style={{ top: '50%' }}
      />
      <Handle
        id={WF_HANDLE.SRC_L}
        type="source"
        position={Position.Left}
        className={`${h} ${h}--stack ${h}--source`}
        isConnectable
        style={{ top: '50%' }}
      />
      <div className="aimlink-wf-node__code">{d.code}</div>
      <div className="aimlink-wf-node__label">{d.label}</div>
    </div>
  );
}

const nodeTypes: NodeTypes = { workflowState: WorkflowStateNode };

type WorkflowVisualPrefs = {
  positions?: Record<string, { x: number; y: number }>;
};

function parseVisibleRoles(conditions: Record<string, unknown> | null | undefined): string[] {
  const raw = conditions?.visible_roles;
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === 'string');
}

/** Single role per rule — persisted as `visible_roles: [one]` for compatibility. */
function primaryRoleForRule(r: VisualWorkflowRule): string {
  const roles = parseVisibleRoles(r.conditions as Record<string, unknown>);
  const raw = roles[0] ?? 'participant';
  return raw.toLowerCase();
}

function transitionExists(
  list: VisualWorkflowRule[],
  fromId: string,
  toId: string,
  roleLower: string,
): boolean {
  const rl = roleLower.toLowerCase();
  return list.some(
    (x) =>
      x.from_state_id === fromId &&
      x.to_state_id === toId &&
      primaryRoleForRule(x) === rl,
  );
}

/** Edge stroke color follows the single role in `visible_roles`. */
const ROLE_EDGE_STROKE: Record<string, string> = {
  participant: '#0284c7',
  assignee: '#16a34a',
  reviewer: '#7c3aed',
  observer: '#64748b',
  creator: '#ea580c',
  assigner: '#db2777',
};

const DEFAULT_EDGE_STROKE = '#64748b';

function edgeStrokeForRule(r: VisualWorkflowRule): string {
  const key = primaryRoleForRule(r);
  if (ROLE_EDGE_STROKE[key]) return ROLE_EDGE_STROKE[key];
  return DEFAULT_EDGE_STROKE;
}

/** Inner drawing area size (logical px at zoom=1). Scroll parent if content exceeds viewport. */
const CANVAS_INNER_WIDTH = 960;
const CANVAS_INNER_HEIGHT = 440;

/** Clamp node top-left so the workflow node box stays inside [0,w]×[0,h] minus node dimensions. */
function clampWorkflowNodePosition(
  pos: { x: number; y: number },
  maxNX: number,
  maxNY: number,
): { x: number; y: number } {
  return {
    x: Math.min(Math.max(0, pos.x), Math.max(0, maxNX)),
    y: Math.min(Math.max(0, pos.y), Math.max(0, maxNY)),
  };
}

function WorkflowVisualEditorInner({
  workspaceId,
  blueprintId,
  blueprintPreferences,
  statuses,
  rules,
  readOnly,
  onReload,
  onMergePreferences,
}: {
  workspaceId: string;
  blueprintId: string;
  blueprintPreferences: Record<string, unknown>;
  statuses: VisualWorkflowStatus[];
  rules: VisualWorkflowRule[];
  readOnly: boolean;
  onReload: () => Promise<void>;
  onMergePreferences: (patch: Record<string, unknown>) => Promise<void>;
}) {
  const visual = (blueprintPreferences.workflow_visual ?? {}) as WorkflowVisualPrefs;
  const savedPositions = visual.positions ?? {};

  const positionById = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>();
    statuses.forEach((s, idx) => {
      const p = savedPositions[s.id];
      const col = phaseColumn(s.internal_code);
      m.set(s.id, {
        x: p?.x ?? 48 + col * 200,
        y: p?.y ?? 48 + (idx % 6) * 56,
      });
    });
    return m;
  }, [statuses, savedPositions]);

  const canvasInnerRef = useRef<HTMLDivElement>(null);
  const [canvasInnerSize, setCanvasInnerSize] = useState<{ w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const el = canvasInnerRef.current;
    if (!el) return;
    const apply = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      if (w < 8 || h < 8) return;
      setCanvasInnerSize((prev) => (prev?.w === w && prev?.h === h ? prev : { w, h }));
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const workflowExtents = useMemo(() => {
    const w = canvasInnerSize?.w ?? CANVAS_INNER_WIDTH;
    const h = canvasInnerSize?.h ?? CANVAS_INNER_HEIGHT;
    const maxNX = Math.max(0, w - WF_NODE_EXTENT_W);
    const maxNY = Math.max(0, h - WF_NODE_H);
    return {
      maxNX,
      maxNY,
      nodeExtent: [
        [0, 0],
        [maxNX, maxNY],
      ] as CoordinateExtent,
      translateExtent: [
        [0, 0],
        [w, h],
      ] as CoordinateExtent,
    };
  }, [canvasInnerSize]);

  const initialNodes: Node[] = useMemo(() => {
    const { maxNX, maxNY } = workflowExtents;
    return statuses.map((s) => {
      const raw = positionById.get(s.id) ?? { x: 0, y: 0 };
      const pos = clampWorkflowNodePosition(raw, maxNX, maxNY);
      return {
        id: s.id,
        type: 'workflowState',
        position: pos,
        data: { label: s.display_label, code: s.internal_code },
        draggable: !readOnly,
        selectable: true,
        selected: false,
      };
    });
  }, [statuses, positionById, readOnly, workflowExtents]);

  const handleAssignments = useMemo(() => {
    const greedy = assignHandlesGreedy(rules, positionById);
    for (const r of rules) {
      const o = parsePersistedHandleOverride(r);
      if (o) greedy.set(r.id, o);
    }
    return greedy;
  }, [rules, positionById]);

  const initialEdges: Edge[] = useMemo(() => {
    const sorted = [...rules].sort((a, b) => {
      const lp = (a.list_position ?? 0) - (b.list_position ?? 0);
      if (lp !== 0) return lp;
      return a.id.localeCompare(b.id);
    });
    const byPair = new Map<string, VisualWorkflowRule[]>();
    for (const r of sorted) {
      const k = `${r.from_state_id}|${r.to_state_id}`;
      if (!byPair.has(k)) byPair.set(k, []);
      byPair.get(k)!.push(r);
    }
    const bundleMeta = new Map<string, { i: number; n: number }>();
    for (const [, g] of byPair) {
      g.forEach((r, idx) => bundleMeta.set(r.id, { i: idx, n: g.length }));
    }
    return rules.map((r) => {
      const sp = positionById.get(r.from_state_id);
      const tp = positionById.get(r.to_state_id);
      const meta = bundleMeta.get(r.id);
      const n = meta?.n ?? 1;
      const i = meta?.i ?? 0;
      const multiSamePair = n > 1;
      const handleProps =
        handleAssignments.get(r.id) ??
        (sp && tp ? inferHandlesFromPositions(sp, tp) : { sourceHandle: WF_HANDLE.SRC_R, targetHandle: WF_HANDLE.TGT_L });
      const stepPosition = multiSamePair ? 0.2 + (0.6 * i) / Math.max(1, n - 1) : 0.5;
      const pathOptions = multiSamePair
        ? { stepPosition, offset: 14 + i * 5, borderRadius: 6 }
        : undefined;
      const stroke = edgeStrokeForRule(r);
      return {
        id: r.id,
        source: r.from_state_id,
        target: r.to_state_id,
        ...handleProps,
        label: r.rule_label ?? '',
        type: 'smoothstep',
        pathOptions,
        markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
        data: { rule: r },
        selected: false,
        style: { stroke, strokeWidth: 2 },
      };
    });
  }, [rules, positionById, handleAssignments]);

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;

  useEffect(() => {
    setNodes(initialNodes);
  }, [initialNodes, setNodes]);

  useEffect(() => {
    setEdges(initialEdges);
  }, [initialEdges, setEdges]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [layoutBusy, setLayoutBusy] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addForm] = Form.useForm<{ internal_code: string; display_label: string }>();
  const [edgeForm] = Form.useForm<{ rule_label: string; visible_role: string; require_comment: boolean }>();
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [pendingConnection, setPendingConnection] = useState<Connection | null>(null);
  const [connectForm] = Form.useForm<{ role: string }>();
  const [nodeForm] = Form.useForm<{ display_label: string; internal_code: string }>();

  const statusLabelById = useMemo(
    () => new Map(statuses.map((s) => [s.id, s.display_label] as const)),
    [statuses],
  );

  const selectedStatus = useMemo(
    () => statuses.find((s) => s.id === selectedNodeId) ?? null,
    [statuses, selectedNodeId],
  );
  const selectedRule = useMemo(() => rules.find((r) => r.id === selectedEdgeId) ?? null, [rules, selectedEdgeId]);

  const outgoingRules = useMemo(() => {
    if (!selectedNodeId) return [];
    return rules.filter((r) => r.from_state_id === selectedNodeId).sort((a, b) => a.list_position - b.list_position);
  }, [rules, selectedNodeId]);

  useEffect(() => {
    if (!selectedRule) {
      edgeForm.resetFields();
      return;
    }
    const cond = (selectedRule.conditions ?? {}) as Record<string, unknown>;
    edgeForm.setFieldsValue({
      rule_label: selectedRule.rule_label ?? '',
      visible_role: primaryRoleForRule(selectedRule),
      require_comment: Boolean(cond.require_comment),
    });
  }, [selectedRule, edgeForm]);

  useEffect(() => {
    if (!selectedStatus) {
      nodeForm.resetFields();
      return;
    }
    nodeForm.setFieldsValue({
      display_label: selectedStatus.display_label,
      internal_code: selectedStatus.internal_code,
    });
  }, [selectedStatus, nodeForm]);

  const persistPositions = useCallback(async () => {
    const positions: Record<string, { x: number; y: number }> = {};
    for (const n of nodesRef.current) {
      positions[n.id] = { x: n.position.x, y: n.position.y };
    }
    const prevVisual = (blueprintPreferences.workflow_visual ?? {}) as WorkflowVisualPrefs;
    await onMergePreferences({
      workflow_visual: {
        ...prevVisual,
        positions,
      },
    });
  }, [blueprintPreferences, onMergePreferences]);

  const onNodeDragStop = useCallback(() => {
    if (readOnly) return;
    void persistPositions();
  }, [readOnly, persistPositions]);

  const clearCanvasSelection = useCallback(() => {
    setNodes((nds: Node[]) => nds.map((n) => ({ ...n, selected: false })));
    setEdges((eds: Edge[]) => eds.map((e) => ({ ...e, selected: false })));
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  }, [setNodes, setEdges]);

  const selectEdgeOnCanvas = useCallback(
    (edgeId: string) => {
      setEdges((eds: Edge[]) => eds.map((e) => ({ ...e, selected: e.id === edgeId })));
      setNodes((nds: Node[]) => nds.map((n) => ({ ...n, selected: false })));
      setSelectedEdgeId(edgeId);
      setSelectedNodeId(null);
    },
    [setEdges, setNodes],
  );

  const onConnect = useCallback(
    (params: Connection) => {
      if (readOnly || !params.source || !params.target) return;
      setPendingConnection(params);
      connectForm.setFieldsValue({ role: 'participant' });
      setConnectModalOpen(true);
    },
    [readOnly, connectForm],
  );

  const onReconnect = useCallback(
    async (oldEdge: Edge, newConnection: Connection) => {
      if (readOnly) return;
      if (!newConnection.source || !newConnection.target) return;
      if (!newConnection.sourceHandle || !newConnection.targetHandle) {
        message.warning('Drop the line on a valid anchor.');
        return;
      }
      const rule = rules.find((x) => x.id === oldEdge.id);
      if (!rule) return;

      if (
        !(SRC_HANDLES_LIST as readonly string[]).includes(newConnection.sourceHandle) ||
        !(TGT_HANDLES_LIST as readonly string[]).includes(newConnection.targetHandle)
      ) {
        message.error('Use a source anchor on the start node and a target anchor on the end node.');
        return;
      }

      const role = primaryRoleForRule(rule);
      const others = rules.filter((x) => x.id !== rule.id);
      if (transitionExists(others, newConnection.source, newConnection.target, role)) {
        message.error('Another transition for this path and role already exists.');
        return;
      }

      setEdges((els: Edge[]) => reconnectEdge(oldEdge, newConnection, els, { shouldReplaceId: false }));

      const conditions: Record<string, unknown> = {
        ...(rule.conditions ?? {}),
        source_handle: newConnection.sourceHandle,
        target_handle: newConnection.targetHandle,
      };

      try {
        const { error } = await supabase
          .from('task_workflow_rules')
          .update({
            from_state_id: newConnection.source,
            to_state_id: newConnection.target,
            conditions,
          })
          .eq('id', rule.id);
        if (error) throw error;
        message.success('Transition anchors updated.');
        await onReload();
      } catch (e) {
        message.error(toErrorMessage(e, 'Could not save anchor change.'));
        await onReload();
      }
    },
    [readOnly, rules, setEdges, onReload],
  );

  const confirmNewTransition = useCallback(async () => {
    if (readOnly) return;
    try {
      const v = await connectForm.validateFields();
      const params = pendingConnection;
      if (!params?.source || !params.target) return;
      const role = v.role.toLowerCase();
      if (transitionExists(rules, params.source, params.target, role)) {
        message.warning('A transition for this path and role already exists.');
        return;
      }
      const nextPos = rules.length ? Math.max(...rules.map((r) => r.list_position ?? 0)) + 1 : 0;
      const conditions: Record<string, unknown> = {
        visible_roles: [v.role],
        require_comment: false,
      };
      if (params.sourceHandle && params.targetHandle) {
        conditions.source_handle = params.sourceHandle;
        conditions.target_handle = params.targetHandle;
      }
      const { error } = await supabase.from('task_workflow_rules').insert({
        workspace_id: workspaceId,
        blueprint_id: blueprintId,
        from_state_id: params.source,
        to_state_id: params.target,
        rule_label: 'New transition',
        conditions,
        list_position: nextPos,
      });
      if (error) throw error;
      message.success('Transition created — configure it on the right.');
      setConnectModalOpen(false);
      setPendingConnection(null);
      await onReload();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not add transition.'));
    }
  }, [
    readOnly,
    connectForm,
    pendingConnection,
    rules,
    workspaceId,
    blueprintId,
    onReload,
  ]);

  const onEdgesChangeWrapped = useCallback(
    (changes: EdgeChange[]) => {
      if (!readOnly) onEdgesChange(changes);
      if (readOnly) return;
      const removes = changes.filter((c): c is EdgeChange & { type: 'remove'; id: string } => c.type === 'remove');
      if (!removes.length) return;
      void (async () => {
        for (const ch of removes) {
          const { error } = await supabase.from('task_workflow_rules').delete().eq('id', ch.id);
          if (error) {
            message.error(toErrorMessage(error, 'Could not delete transition.'));
            await onReload();
            return;
          }
        }
        message.success('Transition removed.');
        clearCanvasSelection();
        await onReload();
      })();
    },
    [onEdgesChange, readOnly, onReload, clearCanvasSelection],
  );

  const onSelectionChange = useCallback(
    ({ nodes: ns, edges: es }: { nodes: Node[]; edges: Edge[] }) => {
      const n0 = ns[0];
      const e0 = es[0];
      if (e0) {
        setSelectedEdgeId(e0.id);
        setSelectedNodeId(null);
      } else if (n0) {
        setSelectedNodeId(n0.id);
        setSelectedEdgeId(null);
      } else {
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
      }
    },
    [],
  );

  const saveEdgeInspector = async () => {
    if (!selectedRule || readOnly) return;
    try {
      const v = await edgeForm.validateFields();
      const roleLower = v.visible_role.toLowerCase();
      const conflict = rules.some(
        (x) =>
          x.id !== selectedRule.id &&
          x.from_state_id === selectedRule.from_state_id &&
          x.to_state_id === selectedRule.to_state_id &&
          primaryRoleForRule(x) === roleLower,
      );
      if (conflict) {
        message.error('Another transition for this path already uses this role. Pick a different role or delete the other rule.');
        return;
      }
      const conditions: Record<string, unknown> = {
        ...(selectedRule.conditions ?? {}),
        visible_roles: [v.visible_role],
        require_comment: v.require_comment,
      };
      const { error } = await supabase
        .from('task_workflow_rules')
        .update({
          rule_label: v.rule_label?.trim() || null,
          conditions,
        })
        .eq('id', selectedRule.id);
      if (error) throw error;
      message.success('Transition saved.');
      await onReload();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Save failed.'));
    }
  };

  const saveNodeInspector = async () => {
    if (!selectedStatus || readOnly) return;
    try {
      const v = await nodeForm.validateFields();
      const label = v.display_label.trim();
      if (!label) {
        message.error('Label is required.');
        return;
      }
      const nextCode = v.internal_code;
      const { error } = await supabase
        .from('task_workflow_status')
        .update({
          display_label: label,
          internal_code: nextCode,
          canonical_phase_anchor: nextCode,
        })
        .eq('id', selectedStatus.id);
      if (error) throw error;
      message.success('State saved.');
      await onReload();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Save failed.'));
    }
  };

  const addState = async () => {
    if (readOnly) return;
    try {
      const v = await addForm.validateFields();
      const label = v.display_label.trim();
      if (!label) {
        message.error('Label is required.');
        return;
      }
      const nextPos = statuses.length ? Math.max(...statuses.map((s) => s.list_position ?? 0)) + 10 : 10;
      const code = v.internal_code;
      const isStart = code === 'planning' && !statuses.some((s) => s.internal_code === 'planning');
      const isEnd = code === 'archived' && !statuses.some((s) => s.internal_code === 'archived');
      const { error } = await supabase.from('task_workflow_status').insert({
        workspace_id: workspaceId,
        blueprint_id: blueprintId,
        internal_code: code,
        display_label: label,
        list_position: nextPos,
        is_start_state: isStart,
        is_end_state: isEnd,
        canonical_phase_anchor: code,
      });
      if (error) throw error;
      message.success('State added.');
      setAddOpen(false);
      addForm.resetFields();
      await onReload();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not add state.'));
    }
  };

  const deleteSelectedNode = async () => {
    if (!selectedStatus || readOnly) return;
    const samePhase = statuses.filter((s) => s.internal_code === selectedStatus.internal_code);
    if (samePhase.length <= 1) {
      message.warning('Keep at least one node per base phase, or delete the whole task type.');
      return;
    }
    const { count, error: cErr } = await supabase
      .from('tasks')
      .select('*', { count: 'exact', head: true })
      .eq('workflow_state_id', selectedStatus.id);
    if (cErr) {
      message.error(toErrorMessage(cErr, 'Could not verify tasks.'));
      return;
    }
    if ((count ?? 0) > 0) {
      message.error('Tasks still reference this state. Move tasks to another state first.');
      return;
    }
    const { error } = await supabase.from('task_workflow_status').delete().eq('id', selectedStatus.id);
    if (error) {
      message.error(toErrorMessage(error, 'Could not delete state.'));
      return;
    }
    message.success('State deleted.');
    clearCanvasSelection();
    await onReload();
  };

  const autoLayout = useCallback(async () => {
    setLayoutBusy(true);
    try {
      const byPhase = new Map<string, VisualWorkflowStatus[]>();
      for (const s of statuses) {
        const k = s.internal_code;
        if (!byPhase.has(k)) byPhase.set(k, []);
        byPhase.get(k)!.push(s);
      }
      const order = ['planning', 'doing', 'checking', 'archived'];
      const { maxNX, maxNY } = workflowExtents;
      setNodes((prev: Node[]) =>
        prev.map((n: Node) => {
          const st = statuses.find((s) => s.id === n.id);
          if (!st) return n;
          const col = order.indexOf(st.internal_code);
          const colSafe = col < 0 ? 1 : col;
          const stack = byPhase.get(st.internal_code) ?? [];
          const row = Math.max(0, stack.findIndex((x) => x.id === st.id));
          const next = clampWorkflowNodePosition(
            { x: 56 + colSafe * 220, y: 56 + row * 120 },
            maxNX,
            maxNY,
          );
          return {
            ...n,
            position: next,
          };
        }),
      );
      const positions: Record<string, { x: number; y: number }> = {};
      for (const s of statuses) {
        const col = order.indexOf(s.internal_code);
        const colSafe = col < 0 ? 1 : col;
        const stack = byPhase.get(s.internal_code) ?? [];
        const row = Math.max(0, stack.findIndex((x) => x.id === s.id));
        positions[s.id] = clampWorkflowNodePosition(
          { x: 56 + colSafe * 220, y: 56 + row * 120 },
          maxNX,
          maxNY,
        );
      }
      const prevVisual = (blueprintPreferences.workflow_visual ?? {}) as WorkflowVisualPrefs;
      await onMergePreferences({
        workflow_visual: {
          ...prevVisual,
          positions,
        },
      });
      message.success('Layout arranged.');
    } finally {
      setLayoutBusy(false);
    }
  }, [statuses, setNodes, blueprintPreferences, onMergePreferences, workflowExtents]);

  const inspectorTitle = selectedEdgeId
    ? 'Transition (rule)'
    : selectedNodeId
      ? 'State (node)'
      : 'Properties';

  return (
    <div className="aimlink-wf-visual">
      <div className="aimlink-wf-visual__split">
        <div className="aimlink-wf-visual__canvas-wrap">
          <div className="aimlink-wf-visual__canvas-toolbar">
            <Space wrap size="small">
              <Text type="secondary">
                Drag nodes to reposition (they stay inside the shaded canvas). Drag from an anchor to another node — pick
                the role in the dialog (one role per transition). Drag a transition line&apos;s end to another anchor to
                reroute (saved to this rule). Parallel transitions share the same states but stay visually separated. Zoom is
                locked — scroll inside the shaded panel when content is taller than the view.
              </Text>
              {!readOnly ? (
                <>
                  <Button type="primary" size="small" onClick={() => setAddOpen(true)}>
                    Add state node
                  </Button>
                  <Button size="small" loading={layoutBusy} onClick={() => void autoLayout()}>
                    Auto layout
                  </Button>
                  <Button size="small" onClick={() => clearCanvasSelection()}>
                    Clear selection
                  </Button>
                </>
              ) : null}
            </Space>
            <div className="aimlink-wf-visual__legend" aria-label="Diagram color legend">
              <div className="aimlink-wf-visual__legend-group">
                <span className="aimlink-wf-visual__legend-caption">Nodes (base phase):</span>
                <span className="aimlink-wf-visual__legend-chip">
                  <span className="aimlink-wf-visual__swatch aimlink-wf-visual__swatch--phase-planning" /> Planning
                </span>
                <span className="aimlink-wf-visual__legend-chip">
                  <span className="aimlink-wf-visual__swatch aimlink-wf-visual__swatch--phase-doing" /> Doing
                </span>
                <span className="aimlink-wf-visual__legend-chip">
                  <span className="aimlink-wf-visual__swatch aimlink-wf-visual__swatch--phase-checking" /> Checking
                </span>
                <span className="aimlink-wf-visual__legend-chip">
                  <span className="aimlink-wf-visual__swatch aimlink-wf-visual__swatch--phase-archived" /> Archived
                </span>
              </div>
              <div className="aimlink-wf-visual__legend-group">
                <span className="aimlink-wf-visual__legend-caption">Transitions (one role per line; color = role):</span>
                {ROLE_OPTIONS.map((o) => (
                  <span key={o.value} className="aimlink-wf-visual__legend-chip">
                    <span
                      className="aimlink-wf-visual__swatch aimlink-wf-visual__swatch--role"
                      style={{
                        background:
                          ROLE_EDGE_STROKE[o.value as keyof typeof ROLE_EDGE_STROKE] ?? DEFAULT_EDGE_STROKE,
                      }}
                    />
                    {o.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="aimlink-wf-visual__canvas-scroll">
            <div ref={canvasInnerRef} className="aimlink-wf-visual__canvas-inner">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={readOnly ? () => {} : onNodesChange}
                onEdgesChange={readOnly ? () => {} : onEdgesChangeWrapped}
                onConnect={readOnly ? undefined : (c: Connection) => void onConnect(c)}
                onReconnect={readOnly ? undefined : (oe: Edge, nc: Connection) => void onReconnect(oe, nc)}
                onNodeDragStop={readOnly ? undefined : onNodeDragStop}
                onSelectionChange={onSelectionChange}
                onPaneClick={() => clearCanvasSelection()}
                nodeTypes={nodeTypes}
                nodesDraggable={!readOnly}
                nodesConnectable={!readOnly}
                edgesReconnectable={!readOnly}
                reconnectRadius={28}
                elementsSelectable
                deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
                minZoom={1}
                maxZoom={1}
                zoomOnScroll={false}
                zoomOnPinch={false}
                zoomOnDoubleClick={false}
                panOnScroll={false}
                panOnDrag={false}
                preventScrolling={false}
                nodeExtent={workflowExtents.nodeExtent}
                defaultViewport={{ x: 0, y: 0, zoom: 1 }}
                translateExtent={workflowExtents.translateExtent}
                proOptions={{ hideAttribution: true }}
                connectionRadius={28}
                elevateEdgesOnSelect
                defaultEdgeOptions={{
                  style: { strokeWidth: 2 },
                  interactionWidth: 24,
                }}
              >
                <Background gap={16} size={1} color="#e5e7eb" />
              </ReactFlow>
            </div>
          </div>
        </div>

        <aside className="aimlink-wf-visual__inspector">
          <Card size="small" bordered={false} className="aimlink-wf-visual__inspector-card">
            <Title level={5} className="aimlink-wf-visual__inspector-title">
              {inspectorTitle}
            </Title>

            {selectedEdgeId && selectedRule ? (
              <Form form={edgeForm} layout="vertical" disabled={readOnly} className="aimlink-wf-visual__form">
                <Text type="secondary" className="aimlink-wf-visual__hint">
                  Edit this transition rule. Target state:{' '}
                  <strong>{statusLabelById.get(selectedRule.to_state_id) ?? selectedRule.to_state_id}</strong>. One role per
                  transition; the same two states can have several transitions if each uses a different role.
                </Text>
                <Form.Item name="rule_label" label="Action label">
                  <Input placeholder="e.g. Mark as done" />
                </Form.Item>
                <Form.Item
                  name="visible_role"
                  label="Who can use this action"
                  rules={[{ required: true, message: 'Select a role' }]}
                >
                  <Select options={ROLE_OPTIONS} placeholder="Select role" allowClear={false} />
                </Form.Item>
                <Form.Item name="require_comment" valuePropName="checked">
                  <Checkbox>Require comment before transition</Checkbox>
                </Form.Item>
                {!readOnly ? (
                  <Button type="primary" block onClick={() => void saveEdgeInspector()}>
                    Save transition
                  </Button>
                ) : null}
              </Form>
            ) : selectedNodeId && selectedStatus ? (
              <div className="aimlink-wf-visual__form">
                <Form form={nodeForm} layout="vertical" disabled={readOnly}>
                  <Text type="secondary" className="aimlink-wf-visual__hint">
                    State row in <code>task_workflow_status</code>. Base phase must remain one of the four PDCA codes.
                  </Text>
                  <Form.Item name="display_label" label="State display name" rules={[{ required: true }]}>
                    <Input />
                  </Form.Item>
                  <Form.Item name="internal_code" label="Base phase (PDCA)" rules={[{ required: true }]}>
                    <Select options={PHASE_OPTIONS} />
                  </Form.Item>
                  {!readOnly ? (
                    <Space direction="vertical" className="w-full" size="middle">
                      <Button type="primary" block onClick={() => void saveNodeInspector()}>
                        Save state
                      </Button>
                      <Button danger block onClick={() => void deleteSelectedNode()}>
                        Delete state
                      </Button>
                    </Space>
                  ) : null}
                </Form>

                <Divider orientation="left">Outgoing actions</Divider>
                <Text type="secondary" className="aimlink-wf-visual__hint mb-2 block">
                  Each row is one transition with exactly one role. The same target can appear on multiple rows when each
                  uses a different role.
                </Text>
                <List
                  size="small"
                  bordered
                  dataSource={outgoingRules}
                  locale={{ emptyText: 'No outgoing transitions. Drag from this node to another to create one.' }}
                  renderItem={(r) => (
                    <List.Item
                      className={
                        selectedEdgeId === r.id ? 'aimlink-wf-visual__out-item aimlink-wf-visual__out-item--active' : ''
                      }
                      actions={
                        readOnly
                          ? []
                          : [
                              <Button key="e" type="link" size="small" onClick={() => selectEdgeOnCanvas(r.id)}>
                                Edit rule
                              </Button>,
                            ]
                      }
                    >
                      <div>
                        <div className="aimlink-wf-visual__out-label">{r.rule_label || 'Untitled action'}</div>
                        <div className="aimlink-wf-visual__out-meta">
                          → {statusLabelById.get(r.to_state_id) ?? r.to_state_id}
                          <span className="aimlink-wf-visual__out-roles">
                            {' '}
                            ·{' '}
                            {ROLE_OPTIONS.find((o) => o.value === primaryRoleForRule(r))?.label ?? primaryRoleForRule(r)}
                          </span>
                        </div>
                      </div>
                    </List.Item>
                  )}
                />
              </div>
            ) : (
              <div className="aimlink-wf-visual__empty">
                <Text type="secondary">
                  Select a <strong>state node</strong> on the canvas to edit its name, phase, and outgoing actions.
                </Text>
                <Text type="secondary" className="mt-2 block">
                  Select a <strong>transition line</strong> to edit the rule (roles, label, comment requirement).
                </Text>
              </div>
            )}
          </Card>
        </aside>
      </div>

      <Modal
        title="New transition"
        visible={connectModalOpen}
        okText="Create"
        onCancel={() => {
          setConnectModalOpen(false);
          setPendingConnection(null);
        }}
        onOk={() => void confirmNewTransition()}
        destroyOnClose
      >
        <Form form={connectForm} layout="vertical">
          <Text type="secondary" className="block mb-3">
            One role per transition. To add another action between the same two states, pick a different role here or edit
            an existing transition.
          </Text>
          <Form.Item
            name="role"
            label="Who can use this action"
            rules={[{ required: true, message: 'Select a role' }]}
            initialValue="participant"
          >
            <Select options={ROLE_OPTIONS} placeholder="Select role" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Add workflow state"
        visible={addOpen}
        onCancel={() => {
          setAddOpen(false);
          addForm.resetFields();
        }}
        onOk={() => void addState()}
        okText="Add"
        destroyOnClose
      >
        <Form form={addForm} layout="vertical">
          <Form.Item
            name="internal_code"
            label="Base phase"
            initialValue="doing"
            rules={[{ required: true, message: 'Pick a phase' }]}
          >
            <Select options={PHASE_OPTIONS} />
          </Form.Item>
          <Form.Item name="display_label" label="Display name" rules={[{ required: true, message: 'Required' }]}>
            <Input placeholder="e.g. In review" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

export function TaskWorkflowVisualEditor(props: {
  workspaceId: string;
  blueprintId: string;
  blueprintPreferences: Record<string, unknown>;
  statuses: VisualWorkflowStatus[];
  rules: VisualWorkflowRule[];
  readOnly: boolean;
  onReload: () => Promise<void>;
  onMergePreferences: (patch: Record<string, unknown>) => Promise<void>;
}) {
  return (
    <ReactFlowProvider>
      <WorkflowVisualEditorInner {...props} />
    </ReactFlowProvider>
  );
}
