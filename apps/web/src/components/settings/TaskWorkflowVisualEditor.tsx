/**
 * Workflow visual editor: left = fixed-scale canvas (nodes + drag connections), right = inspector.
 * Layout: `task_blueprints.preferences.workflow_visual.positions`.
 * Rules: `task_workflow_rules` (+ conditions JSON).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  MarkerType,
  Handle,
  Position,
  type Connection,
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

function WorkflowStateNode({ data, selected }: NodeProps) {
  const d = data as { label: string; code: string };
  return (
    <div className={`aimlink-wf-node${selected ? ' aimlink-wf-node--selected' : ''}`}>
      <Handle type="target" position={Position.Left} className="aimlink-wf-handle" isConnectable />
      <div className="aimlink-wf-node__code">{d.code}</div>
      <div className="aimlink-wf-node__label">{d.label}</div>
      <Handle type="source" position={Position.Right} className="aimlink-wf-handle" isConnectable />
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

/** Inner drawing area size (logical px at zoom=1). Scroll parent if content exceeds viewport. */
const CANVAS_INNER_WIDTH = 960;
const CANVAS_INNER_HEIGHT = 440;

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

  const initialNodes: Node[] = useMemo(() => {
    return statuses.map((s, idx) => {
      const p = savedPositions[s.id];
      const col = phaseColumn(s.internal_code);
      const x = p?.x ?? 48 + col * 200;
      const y = p?.y ?? 48 + (idx % 6) * 56;
      return {
        id: s.id,
        type: 'workflowState',
        position: { x, y },
        data: { label: s.display_label, code: s.internal_code },
        draggable: !readOnly,
        selectable: true,
        selected: false,
      };
    });
  }, [statuses, savedPositions, readOnly]);

  const initialEdges: Edge[] = useMemo(
    () =>
      rules.map((r) => ({
        id: r.id,
        source: r.from_state_id,
        target: r.to_state_id,
        label: r.rule_label ?? '',
        markerEnd: { type: MarkerType.ArrowClosed },
        data: { rule: r },
        selected: false,
        style: { strokeWidth: 2 },
      })),
    [rules],
  );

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
  const [edgeForm] = Form.useForm<{ rule_label: string; visible_roles: string[]; require_comment: boolean }>();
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
      visible_roles: parseVisibleRoles(cond),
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
    async (params: Connection) => {
      if (readOnly || !params.source || !params.target) return;
      const dup = rules.some((r) => r.from_state_id === params.source && r.to_state_id === params.target);
      if (dup) {
        message.warning('This transition already exists.');
        return;
      }
      const nextPos = rules.length ? Math.max(...rules.map((r) => r.list_position ?? 0)) + 1 : 0;
      try {
        const { error } = await supabase.from('task_workflow_rules').insert({
          workspace_id: workspaceId,
          blueprint_id: blueprintId,
          from_state_id: params.source,
          to_state_id: params.target,
          rule_label: 'New transition',
          conditions: { visible_roles: ['participant'], require_comment: false },
          list_position: nextPos,
        });
        if (error) throw error;
        message.success('Transition created — configure it on the right.');
        await onReload();
      } catch (e) {
        message.error(toErrorMessage(e, 'Could not add transition.'));
      }
    },
    [readOnly, rules, workspaceId, blueprintId, onReload],
  );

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
      const conditions: Record<string, unknown> = {
        ...(selectedRule.conditions ?? {}),
        visible_roles: v.visible_roles ?? [],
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
      setNodes((prev: Node[]) =>
        prev.map((n: Node) => {
          const st = statuses.find((s) => s.id === n.id);
          if (!st) return n;
          const col = order.indexOf(st.internal_code);
          const colSafe = col < 0 ? 1 : col;
          const stack = byPhase.get(st.internal_code) ?? [];
          const row = Math.max(0, stack.findIndex((x) => x.id === st.id));
          return {
            ...n,
            position: { x: 56 + colSafe * 220, y: 56 + row * 120 },
          };
        }),
      );
      const positions: Record<string, { x: number; y: number }> = {};
      for (const s of statuses) {
        const col = order.indexOf(s.internal_code);
        const colSafe = col < 0 ? 1 : col;
        const stack = byPhase.get(s.internal_code) ?? [];
        const row = Math.max(0, stack.findIndex((x) => x.id === s.id));
        positions[s.id] = { x: 56 + colSafe * 220, y: 56 + row * 120 };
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
  }, [statuses, setNodes, blueprintPreferences, onMergePreferences]);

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
                Drag nodes to reposition. Drag from the dot on the right of a node to another node to create a
                transition. Zoom is locked — scroll the canvas area if the diagram is larger than the frame.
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
          </div>
          <div className="aimlink-wf-visual__canvas-scroll">
            <div
              className="aimlink-wf-visual__canvas-inner"
              style={{ width: CANVAS_INNER_WIDTH, height: CANVAS_INNER_HEIGHT }}
            >
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={readOnly ? () => {} : onNodesChange}
                onEdgesChange={readOnly ? () => {} : onEdgesChangeWrapped}
                onConnect={readOnly ? undefined : (c: Connection) => void onConnect(c)}
                onNodeDragStop={readOnly ? undefined : onNodeDragStop}
                onSelectionChange={onSelectionChange}
                onPaneClick={() => clearCanvasSelection()}
                nodeTypes={nodeTypes}
                nodesDraggable={!readOnly}
                nodesConnectable={!readOnly}
                elementsSelectable
                deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
                minZoom={1}
                maxZoom={1}
                zoomOnScroll={false}
                zoomOnPinch={false}
                zoomOnDoubleClick={false}
                panOnScroll={false}
                panOnDrag={false}
                defaultViewport={{ x: 0, y: 0, zoom: 1 }}
                translateExtent={[
                  [-80, -80],
                  [CANVAS_INNER_WIDTH + 80, CANVAS_INNER_HEIGHT + 80],
                ]}
                proOptions={{ hideAttribution: true }}
                connectionRadius={28}
                elevateEdgesOnSelect
                defaultEdgeOptions={{
                  style: { stroke: '#64748b', strokeWidth: 2 },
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
                  <strong>{statusLabelById.get(selectedRule.to_state_id) ?? selectedRule.to_state_id}</strong>
                </Text>
                <Form.Item name="rule_label" label="Action label">
                  <Input placeholder="e.g. Mark as done" />
                </Form.Item>
                <Form.Item name="visible_roles" label="Who can use this action">
                  <Checkbox.Group options={ROLE_OPTIONS} />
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
                  Each row is a transition (rule) leaving this state. Configure roles and labels here or select the edge
                  on the canvas.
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
                          {parseVisibleRoles(r.conditions as Record<string, unknown>).length ? (
                            <span className="aimlink-wf-visual__out-roles">
                              {' '}
                              · {parseVisibleRoles(r.conditions as Record<string, unknown>).join(', ')}
                            </span>
                          ) : null}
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
