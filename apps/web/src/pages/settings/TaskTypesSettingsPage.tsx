import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Collapse,
  Form,
  Input,
  Modal,
  Popconfirm,
  Radio,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tabs,
  Tooltip,
  Typography,
  message,
} from 'antd';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  TaskWorkflowVisualEditor,
  type VisualWorkflowRule,
  type VisualWorkflowStatus,
} from '@/components/settings/TaskWorkflowVisualEditor';
import { ensureDefaultPdcaWorkflow } from '@/lib/task-workflow-default-seed';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';

const { Paragraph, Text } = Typography;

type WorkflowControl = 'manual' | 'auto';

type TaskBlueprintRow = {
  id: string;
  internal_code: string;
  title: string;
  list_position: number;
  is_system_blueprint?: boolean | null;
  preferences?: Record<string, unknown> | null;
  retired_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  created_by_user_id?: string | null;
  /** Filled in loadBlueprints */
  task_count?: number;
  creator_display?: string;
};

type WorkflowStatusRow = {
  id: string;
  internal_code: string;
  display_label: string;
  list_position: number;
  is_start_state?: boolean | null;
  is_end_state?: boolean | null;
  canonical_phase_anchor?: string | null;
};

type WorkflowRuleRow = {
  id: string;
  from_state_id: string;
  to_state_id: string;
  rule_label: string | null;
  conditions: Record<string, unknown> | null;
  list_position: number;
};

const MODULE_OPTIONS = [
  { label: 'Task description', value: 'description' },
  { label: 'Checklist', value: 'checklist' },
  { label: 'Subtasks', value: 'subtasks' },
  { label: 'Dependencies', value: 'dependencies' },
  { label: 'Task outcomes', value: 'outcomes' },
  { label: 'Task log', value: 'log' },
  { label: 'Discussion composer', value: 'discussion' },
];

const FIELD_OPTIONS = [
  { label: 'Headline', value: 'headline' },
  { label: 'Reference code', value: 'reference_code' },
  { label: 'Workflow status', value: 'workflow_status' },
  { label: 'Planned start', value: 'planned_start_on' },
  { label: 'Due date', value: 'due_on' },
  { label: 'Assignee', value: 'assignee_user_id' },
  { label: 'Reviewer', value: 'reviewer_user_id' },
  { label: 'Observer', value: 'observer_user_id' },
  { label: 'Body', value: 'body' },
];

function normalizeInternalCode(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 50);
}

function parseStringArray(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function formatTaskTypeDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return '—';
  }
}

export function TaskTypesSettingsPage() {
  const { workspaceId } = useWorkspace();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [blueprints, setBlueprints] = useState<TaskBlueprintRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusRows, setStatusRows] = useState<WorkflowStatusRow[]>([]);
  const [ruleRows, setRuleRows] = useState<WorkflowRuleRow[]>([]);
  const [statusSaving, setStatusSaving] = useState<Record<string, boolean>>({});
  const [ruleCreating, setRuleCreating] = useState(false);
  const [ruleSaving, setRuleSaving] = useState<Record<string, boolean>>({});
  const [ruleOrderSaving, setRuleOrderSaving] = useState(false);
  const [detailTab, setDetailTab] = useState<'config' | 'workflow'>('config');
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [retiredToggling, setRetiredToggling] = useState<Record<string, boolean>>({});
  const [createForm] = Form.useForm<{ title: string }>();
  const [configForm] = Form.useForm<{ moduleKeys: string[]; fieldKeys: string[] }>();
  const [ruleForm] = Form.useForm<{ from_state_id: string; to_state_id: string; rule_label?: string; conditions_json?: string }>();

  const selectedBlueprint = useMemo(
    () => blueprints.find((bp) => bp.id === selectedId) ?? null,
    [blueprints, selectedId],
  );

  const selectedPrefs = useMemo(
    () => ((selectedBlueprint?.preferences ?? {}) as Record<string, unknown>) || {},
    [selectedBlueprint],
  );

  const workflowControl: WorkflowControl =
    selectedPrefs.workflow_state_control === 'auto' ? 'auto' : 'manual';

  const loadBlueprints = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('task_blueprints')
      .select(
        'id, internal_code, title, list_position, is_system_blueprint, preferences, retired_at, created_at, updated_at, created_by_user_id',
      )
      .eq('workspace_id', workspaceId)
      .order('list_position', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) {
      setLoading(false);
      message.error(toErrorMessage(error, 'Failed to load task types.'));
      return;
    }
    const raw = (data ?? []) as TaskBlueprintRow[];

    const { data: taskRows, error: taskErr } = await supabase
      .from('tasks')
      .select('blueprint_id')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null);

    if (taskErr) {
      console.warn('[loadBlueprints] task counts', taskErr);
    }

    const creatorIds = [
      ...new Set(
        raw.map((r) => r.created_by_user_id).filter((x): x is string => typeof x === 'string' && x.length > 0),
      ),
    ];
    const countByBlueprint = new Map<string, number>();
    for (const t of taskRows ?? []) {
      const bid = (t as { blueprint_id?: string }).blueprint_id;
      if (!bid) continue;
      countByBlueprint.set(bid, (countByBlueprint.get(bid) ?? 0) + 1);
    }

    let profileById = new Map<string, { full_name?: string | null; email?: string | null }>();
    if (creatorIds.length > 0) {
      const { data: profs, error: pErr } = await supabase
        .from('user_profiles')
        .select('id, full_name, email')
        .in('id', creatorIds);
      if (pErr) {
        console.warn('[loadBlueprints] user_profiles', pErr);
      } else {
        profileById = new Map(
          (profs ?? []).map((p) => [
            p.id as string,
            { full_name: p.full_name as string | null, email: p.email as string | null },
          ]),
        );
      }
    }

    const rows: TaskBlueprintRow[] = raw.map((r) => {
      const p = r.created_by_user_id ? profileById.get(r.created_by_user_id) : undefined;
      const name = p?.full_name?.trim();
      const em = p?.email?.trim();
      const creator_display = name || em || '—';
      return {
        ...r,
        task_count: countByBlueprint.get(r.id) ?? 0,
        creator_display,
      };
    });

    setLoading(false);
    setBlueprints(rows);
    setSelectedId((prev) => (prev && rows.some((x) => x.id === prev) ? prev : null));
  }, [workspaceId]);

  const loadWorkflowStatuses = useCallback(async (blueprintId: string | null) => {
    if (!blueprintId) {
      setStatusRows([]);
      setRuleRows([]);
      return;
    }
    try {
      await ensureDefaultPdcaWorkflow(workspaceId, blueprintId);
    } catch (e) {
      console.warn('[loadWorkflowStatuses] ensureDefaultPdcaWorkflow', e);
    }
    const [{ data: statuses, error: statusErr }, { data: rules, error: ruleErr }] = await Promise.all([
      supabase
        .from('task_workflow_status')
        .select('id, internal_code, display_label, list_position, is_start_state, is_end_state, canonical_phase_anchor')
        .eq('blueprint_id', blueprintId)
        .order('list_position', { ascending: true }),
      supabase
        .from('task_workflow_rules')
        .select('id, from_state_id, to_state_id, rule_label, conditions, list_position')
        .eq('blueprint_id', blueprintId)
        .order('list_position', { ascending: true }),
    ]);
    if (statusErr) {
      message.error(toErrorMessage(statusErr, 'Failed to load workflow statuses.'));
      setStatusRows([]);
      setRuleRows([]);
      return;
    }
    if (ruleErr) {
      message.error(toErrorMessage(ruleErr, 'Failed to load workflow rules.'));
      setRuleRows([]);
    } else {
      setRuleRows((rules ?? []) as WorkflowRuleRow[]);
    }
    setStatusRows((statuses ?? []) as WorkflowStatusRow[]);
  }, [workspaceId]);

  useEffect(() => {
    void loadBlueprints();
  }, [loadBlueprints]);

  useEffect(() => {
    void loadWorkflowStatuses(selectedId);
  }, [selectedId, loadWorkflowStatuses]);

  useEffect(() => {
    if (!selectedBlueprint) {
      configForm.resetFields();
      return;
    }
    const uiConfig = (selectedPrefs.ui_config ?? {}) as Record<string, unknown>;
    configForm.setFieldsValue({
      moduleKeys: parseStringArray(uiConfig.enabled_modules),
      fieldKeys: parseStringArray(uiConfig.enabled_fields),
    });
  }, [selectedBlueprint, selectedPrefs, configForm]);

  const createBlueprint = async () => {
    try {
      const values = await createForm.validateFields();
      const title = values.title.trim();
      const internalCode = normalizeInternalCode(title);
      if (!internalCode) {
        message.error('Internal code is required.');
        return;
      }
      setCreating(true);
      const { data: authData } = await supabase.auth.getUser();
      const createdBy = authData.user?.id ?? null;
      const nextPosition = blueprints.length ? Math.max(...blueprints.map((b) => b.list_position ?? 0)) + 1 : 0;
      const { data, error } = await supabase
        .from('task_blueprints')
        .insert({
          workspace_id: workspaceId,
          internal_code: internalCode,
          title,
          list_position: nextPosition,
          created_by_user_id: createdBy,
          preferences: {
            workflow_state_control: 'manual',
            ui_config: { enabled_modules: MODULE_OPTIONS.map((m) => m.value), enabled_fields: FIELD_OPTIONS.map((f) => f.value) },
          },
        })
        .select('id')
        .single();
      if (error) throw error;
      const newId = data?.id as string | undefined;
      if (newId) {
        try {
          await ensureDefaultPdcaWorkflow(workspaceId, newId);
        } catch (se) {
          message.warning(toErrorMessage(se, 'Task type created but default workflow seed failed.'));
        }
      }
      message.success('Task type created.');
      createForm.resetFields();
      setCreateModalOpen(false);
      await loadBlueprints();
      if (newId) {
        setSelectedId(newId);
        setDetailTab('config');
      }
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not create task type.'));
    } finally {
      setCreating(false);
    }
  };

  const saveConfig = async () => {
    if (!selectedBlueprint) return;
    setSaving(true);
    try {
      const values = await configForm.validateFields();
      const base = ((selectedBlueprint.preferences ?? {}) as Record<string, unknown>) || {};
      const nextPrefs: Record<string, unknown> = {
        ...base,
        ui_config: {
          enabled_modules: values.moduleKeys ?? [],
          enabled_fields: values.fieldKeys ?? [],
        },
      };
      const { error } = await supabase
        .from('task_blueprints')
        .update({ preferences: nextPrefs })
        .eq('id', selectedBlueprint.id);
      if (error) throw error;
      message.success('Field / module config saved.');
      await loadBlueprints();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Save failed.'));
    } finally {
      setSaving(false);
    }
  };

  const saveWorkflowControl = async (value: WorkflowControl) => {
    if (!selectedBlueprint) return;
    setSaving(true);
    try {
      const base = ((selectedBlueprint.preferences ?? {}) as Record<string, unknown>) || {};
      const nextPrefs: Record<string, unknown> = {
        ...base,
        workflow_state_control: value,
      };
      const { error } = await supabase
        .from('task_blueprints')
        .update({ preferences: nextPrefs })
        .eq('id', selectedBlueprint.id);
      if (error) throw error;
      message.success('Workflow mode updated.');
      await loadBlueprints();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not update workflow mode.'));
    } finally {
      setSaving(false);
    }
  };

  const mergeWorkflowPreferences = async (patch: Record<string, unknown>) => {
    if (!selectedBlueprint) return;
    try {
      const base = ((selectedBlueprint.preferences ?? {}) as Record<string, unknown>) || {};
      const nextPrefs = { ...base, ...patch };
      const { error } = await supabase
        .from('task_blueprints')
        .update({ preferences: nextPrefs })
        .eq('id', selectedBlueprint.id);
      if (error) throw error;
      await loadBlueprints();
      await loadWorkflowStatuses(selectedBlueprint.id);
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not save workflow preferences.'));
      throw e;
    }
  };

  const saveStatusLabel = async (rowId: string, nextLabel: string) => {
    const label = nextLabel.trim();
    if (!label) return;
    setStatusSaving((prev) => ({ ...prev, [rowId]: true }));
    try {
      const { error } = await supabase.from('task_workflow_status').update({ display_label: label }).eq('id', rowId);
      if (error) throw error;
      setStatusRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, display_label: label } : r)));
      message.success('Status label saved.');
    } catch (e) {
      message.error(toErrorMessage(e, 'Failed to save status label.'));
    } finally {
      setStatusSaving((prev) => ({ ...prev, [rowId]: false }));
    }
  };

  const setBlueprintActive = async (blueprintId: string, active: boolean) => {
    const row = blueprints.find((b) => b.id === blueprintId);
    if (!row || row.is_system_blueprint) return;
    setRetiredToggling((p) => ({ ...p, [blueprintId]: true }));
    try {
      const { error } = await supabase
        .from('task_blueprints')
        .update({ retired_at: active ? null : new Date().toISOString() })
        .eq('id', blueprintId);
      if (error) throw error;
      message.success(active ? 'Task type is now active.' : 'Task type retired.');
      await loadBlueprints();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not update availability.'));
    } finally {
      setRetiredToggling((p) => ({ ...p, [blueprintId]: false }));
    }
  };

  const deleteBlueprint = async () => {
    if (!selectedBlueprint || selectedBlueprint.is_system_blueprint) return;
    setSaving(true);
    try {
      const { error } = await supabase.from('task_blueprints').delete().eq('id', selectedBlueprint.id);
      if (error) {
        const txt = toErrorMessage(error, 'Could not delete task type.');
        if (txt.includes('foreign key') || txt.includes('violates foreign key')) {
          message.error('This task type is in use (tasks/projects/rules). Remove dependencies first.');
          return;
        }
        throw error;
      }
      message.success('Task type deleted.');
      await loadBlueprints();
      setSelectedId(null);
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not delete task type.'));
    } finally {
      setSaving(false);
    }
  };

  const parseRuleConditions = (raw: string | undefined): Record<string, unknown> => {
    const txt = raw?.trim();
    if (!txt) return {};
    const parsed = JSON.parse(txt) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Conditions JSON must be an object.');
    }
    return parsed as Record<string, unknown>;
  };

  const createRule = async () => {
    if (!selectedBlueprint) return;
    try {
      const values = await ruleForm.validateFields();
      const conditions = parseRuleConditions(values.conditions_json);
      const nextPosition = ruleRows.length ? Math.max(...ruleRows.map((r) => r.list_position ?? 0)) + 1 : 0;
      setRuleCreating(true);
      const { error } = await supabase.from('task_workflow_rules').insert({
        workspace_id: workspaceId,
        blueprint_id: selectedBlueprint.id,
        from_state_id: values.from_state_id,
        to_state_id: values.to_state_id,
        rule_label: values.rule_label?.trim() || null,
        conditions,
        list_position: nextPosition,
      });
      if (error) throw error;
      message.success('Workflow rule created.');
      ruleForm.resetFields();
      await loadWorkflowStatuses(selectedBlueprint.id);
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not create workflow rule.'));
    } finally {
      setRuleCreating(false);
    }
  };

  const saveRule = async (ruleId: string, patch: Partial<Pick<WorkflowRuleRow, 'rule_label' | 'conditions'>>) => {
    setRuleSaving((prev) => ({ ...prev, [ruleId]: true }));
    try {
      const { error } = await supabase.from('task_workflow_rules').update(patch).eq('id', ruleId);
      if (error) throw error;
      setRuleRows((prev) => prev.map((r) => (r.id === ruleId ? { ...r, ...patch } : r)));
      message.success('Workflow rule saved.');
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not save workflow rule.'));
    } finally {
      setRuleSaving((prev) => ({ ...prev, [ruleId]: false }));
    }
  };

  const deleteRule = async (ruleId: string) => {
    const { error } = await supabase.from('task_workflow_rules').delete().eq('id', ruleId);
    if (error) {
      message.error(toErrorMessage(error, 'Could not delete rule.'));
      return;
    }
    setRuleRows((prev) => prev.filter((r) => r.id !== ruleId));
    message.success('Workflow rule deleted.');
  };

  const statusLabelById = useMemo(
    () => new Map(statusRows.map((s) => [s.id, s.display_label])),
    [statusRows],
  );

  const ruleIndexById = useMemo(
    () => new Map(ruleRows.map((r, idx) => [r.id, idx])),
    [ruleRows],
  );

  const persistRuleOrder = async (rows: WorkflowRuleRow[]) => {
    const payload = rows.map((r, idx) => ({ id: r.id, list_position: idx }));
    setRuleOrderSaving(true);
    try {
      const updates = await Promise.all(
        payload.map((p) =>
          supabase.from('task_workflow_rules').update({ list_position: p.list_position }).eq('id', p.id),
        ),
      );
      const firstErr = updates.find((u) => u.error)?.error;
      if (firstErr) throw firstErr;
      setRuleRows((prev) =>
        [...prev]
          .sort((a, b) => payload.find((p) => p.id === a.id)!.list_position - payload.find((p) => p.id === b.id)!.list_position)
          .map((r, idx) => ({ ...r, list_position: idx })),
      );
      message.success('Rule order updated.');
    } catch (e) {
      message.error(toErrorMessage(e, 'Failed to update rule order.'));
    } finally {
      setRuleOrderSaving(false);
    }
  };

  const moveRule = async (ruleId: string, direction: 'up' | 'down') => {
    const current = ruleRows.findIndex((r) => r.id === ruleId);
    if (current < 0) return;
    const target = direction === 'up' ? current - 1 : current + 1;
    if (target < 0 || target >= ruleRows.length) return;
    const next = [...ruleRows];
    const [item] = next.splice(current, 1);
    next.splice(target, 0, item);
    setRuleRows(next.map((r, idx) => ({ ...r, list_position: idx })));
    await persistRuleOrder(next);
  };

  const reachableStateIdsByFromId = useMemo(() => {
    const out = new Map<string, string[]>();
    const stateIds = statusRows.map((s) => s.id);
    const edges = new Map<string, string[]>();
    for (const sid of stateIds) edges.set(sid, []);
    for (const r of ruleRows) {
      const arr = edges.get(r.from_state_id);
      if (arr) arr.push(r.to_state_id);
    }
    for (const sid of stateIds) {
      const visited = new Set<string>();
      const q = [...(edges.get(sid) ?? [])];
      while (q.length) {
        const head = q.shift()!;
        if (visited.has(head)) continue;
        visited.add(head);
        for (const nxt of edges.get(head) ?? []) {
          if (!visited.has(nxt)) q.push(nxt);
        }
      }
      out.set(sid, [...visited]);
    }
    return out;
  }, [statusRows, ruleRows]);

  return (
    <div className="aimlink-web-page aimlink-settings-page">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="m-0">Task types</h1>
          <Paragraph type="secondary" className="mb-0 mt-2">
            Create and manage task types (blueprints). Open a row to edit field modules and workflow.
          </Paragraph>
        </div>
        <Button type="primary" onClick={() => setCreateModalOpen(true)}>
          Create new
        </Button>
      </div>

      {selectedBlueprint ? (
        <Card
          className="mt-4"
          title={
            <Space>
              <Button type="link" className="px-0" onClick={() => setSelectedId(null)}>
                Back to list
              </Button>
              <Text strong>{selectedBlueprint.title || 'Task'}</Text>
              {selectedBlueprint.is_system_blueprint ? <Tag color="blue">System</Tag> : null}
              {!selectedBlueprint.is_system_blueprint ? (
                <Popconfirm
                  title="Delete this task type? This is permanent. Deletion fails if this type is still referenced."
                  okText="Delete"
                  okButtonProps={{ danger: true, loading: saving }}
                  onConfirm={() => void deleteBlueprint()}
                >
                  <Button danger type="link" className="px-0">
                    Delete type
                  </Button>
                </Popconfirm>
              ) : null}
            </Space>
          }
        >
          <Tabs activeKey={detailTab} onChange={(k) => setDetailTab(k as 'config' | 'workflow')}>
            <Tabs.TabPane tab="Field / module configuration" key="config">
              <Form form={configForm} layout="vertical">
                <Form.Item name="moduleKeys" label="Enabled modules">
                  <Checkbox.Group options={MODULE_OPTIONS} />
                </Form.Item>
                <Form.Item name="fieldKeys" label="Enabled fields">
                  <Checkbox.Group options={FIELD_OPTIONS} />
                </Form.Item>
                <Button type="primary" loading={saving} onClick={() => void saveConfig()}>
                  Save field / module config
                </Button>
              </Form>
            </Tabs.TabPane>
            <Tabs.TabPane tab="Workflow configuration" key="workflow">
              <Form layout="vertical">
                <Form.Item label="Workflow mode">
                  <Radio.Group
                    value={workflowControl}
                    onChange={(e) => void saveWorkflowControl(e.target.value as WorkflowControl)}
                    disabled={saving}
                  >
                    <Radio.Button value="manual">Manual (editable in task detail)</Radio.Button>
                    <Radio.Button value="auto">Auto (task detail is read-only)</Radio.Button>
                  </Radio.Group>
                </Form.Item>
              </Form>

              {workflowControl === 'manual' ? (
                <Alert
                  className="mb-3"
                  type="info"
                  showIcon
                  message="Visual flow designer is optimized for Auto mode"
                  description="Switch to Auto to use the drag-and-drop canvas (states + transitions). In Manual mode you can still edit the tables below."
                />
              ) : (
                <Paragraph type="secondary" className="mb-2">
                  Visual designer (reference: Jiandaoyun-style flow canvas — nodes, connectors, per-transition role
                  visibility). Default PDCA transitions are seeded for every task type; extend with additional states or
                  edges as needed.
                </Paragraph>
              )}

              {workflowControl === 'auto' && selectedBlueprint ? (
                <div className="mb-4">
                  <TaskWorkflowVisualEditor
                    workspaceId={workspaceId}
                    blueprintId={selectedBlueprint.id}
                    blueprintPreferences={selectedPrefs}
                    statuses={statusRows as VisualWorkflowStatus[]}
                    rules={ruleRows as VisualWorkflowRule[]}
                    readOnly={saving}
                    onReload={async () => {
                      await loadWorkflowStatuses(selectedBlueprint.id);
                      await loadBlueprints();
                    }}
                    onMergePreferences={mergeWorkflowPreferences}
                  />
                </div>
              ) : null}

              <Collapse ghost defaultActiveKey={workflowControl === 'manual' ? ['tables'] : []}>
                <Collapse.Panel header="List view (statuses & rules)" key="tables">
                  <Table<WorkflowStatusRow>
                rowKey="id"
                dataSource={statusRows}
                pagination={false}
                size="small"
                columns={[
                  { title: 'Code', dataIndex: 'internal_code', width: 140 },
                  {
                    title: 'Display label',
                    dataIndex: 'display_label',
                    render: (_v, row) => (
                      <Input
                        defaultValue={row.display_label}
                        onBlur={(e) => void saveStatusLabel(row.id, e.target.value)}
                        disabled={!!statusSaving[row.id]}
                      />
                    ),
                  },
                  { title: 'Order', dataIndex: 'list_position', width: 90 },
                ]}
              />

              <Card type="inner" title="Workflow rules" className="mt-3">
                <Form form={ruleForm} layout="vertical">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Form.Item name="from_state_id" label="From status" rules={[{ required: true }]}>
                      <Select
                        options={statusRows.map((s) => ({
                          value: s.id,
                          label: `${s.display_label} (${s.internal_code})`,
                        }))}
                      />
                    </Form.Item>
                    <Form.Item name="to_state_id" label="To status" rules={[{ required: true }]}>
                      <Select
                        options={statusRows.map((s) => ({
                          value: s.id,
                          label: `${s.display_label} (${s.internal_code})`,
                        }))}
                      />
                    </Form.Item>
                  </div>
                  <Form.Item name="rule_label" label="Rule label (optional)">
                    <Input placeholder="e.g. Only reviewer can move Checking -> Archived" />
                  </Form.Item>
                  <Form.Item name="conditions_json" label="Conditions JSON (optional)">
                    <Input.TextArea rows={3} placeholder='e.g. {"required_role":"reviewer"}' />
                  </Form.Item>
                  <Button type="primary" loading={ruleCreating} onClick={() => void createRule()}>
                    Add rule
                  </Button>
                </Form>

                <Table<WorkflowRuleRow>
                  className="mt-4"
                  rowKey="id"
                  dataSource={ruleRows}
                  pagination={false}
                  loading={ruleOrderSaving}
                  size="small"
                  columns={[
                    {
                      title: 'From',
                      dataIndex: 'from_state_id',
                      width: 180,
                      render: (id: string) => statusLabelById.get(id) ?? id,
                    },
                    {
                      title: 'To',
                      dataIndex: 'to_state_id',
                      width: 180,
                      render: (id: string) => statusLabelById.get(id) ?? id,
                    },
                    {
                      title: 'Label',
                      dataIndex: 'rule_label',
                      render: (_v, row) => (
                        <Input
                          defaultValue={row.rule_label ?? ''}
                          disabled={!!ruleSaving[row.id]}
                          onBlur={(e) => void saveRule(row.id, { rule_label: e.target.value.trim() || null })}
                        />
                      ),
                    },
                    {
                      title: 'Conditions JSON',
                      dataIndex: 'conditions',
                      render: (_v, row) => (
                        <Input.TextArea
                          rows={2}
                          defaultValue={JSON.stringify(row.conditions ?? {}, null, 0)}
                          disabled={!!ruleSaving[row.id]}
                          onBlur={(e) => {
                            try {
                              const conditions = parseRuleConditions(e.target.value);
                              void saveRule(row.id, { conditions });
                            } catch (err) {
                              message.error(toErrorMessage(err, 'Invalid JSON.'));
                            }
                          }}
                        />
                      ),
                    },
                    {
                      title: '',
                      key: 'x',
                      width: 180,
                      render: (_v, row) => (
                        <Space size={4}>
                          <Button
                            size="small"
                            disabled={ruleOrderSaving || (ruleIndexById.get(row.id) ?? 0) === 0}
                            onClick={() => void moveRule(row.id, 'up')}
                          >
                            Up
                          </Button>
                          <Button
                            size="small"
                            disabled={ruleOrderSaving || (ruleIndexById.get(row.id) ?? 0) === ruleRows.length - 1}
                            onClick={() => void moveRule(row.id, 'down')}
                          >
                            Down
                          </Button>
                          <Button danger type="link" onClick={() => void deleteRule(row.id)}>
                            Delete
                          </Button>
                        </Space>
                      ),
                    },
                  ]}
                />
              </Card>

                  <Card type="inner" title="Status reachability preview" className="mt-3">
                    <Paragraph type="secondary" className="mb-2">
                      Graph preview based on workflow rules (direct + indirect reachability).
                    </Paragraph>
                    <Table<WorkflowStatusRow>
                      rowKey="id"
                      dataSource={statusRows}
                      pagination={false}
                      size="small"
                      columns={[
                        {
                          title: 'From status',
                          key: 'from',
                          width: 220,
                          render: (_v, row) => `${row.display_label} (${row.internal_code})`,
                        },
                        {
                          title: 'Reachable statuses',
                          key: 'reachable',
                          render: (_v, row) => {
                            const reachable = reachableStateIdsByFromId.get(row.id) ?? [];
                            if (!reachable.length) return <Text type="secondary">None</Text>;
                            return (
                              <Space size={[6, 6]} wrap>
                                {reachable.map((sid) => (
                                  <Tag key={`${row.id}-${sid}`}>{statusLabelById.get(sid) ?? sid}</Tag>
                                ))}
                              </Space>
                            );
                          },
                        },
                      ]}
                    />
                  </Card>
                </Collapse.Panel>
              </Collapse>
            </Tabs.TabPane>
          </Tabs>
        </Card>
      ) : (
        <Table<TaskBlueprintRow>
          loading={loading}
          rowKey="id"
          dataSource={blueprints}
          pagination={false}
          scroll={{ x: 1100 }}
          size="middle"
          columns={[
            {
              title: 'Type name',
              key: 'name',
              width: 280,
              fixed: 'left',
              render: (_v, row) => (
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-slate-900">{row.title || 'Task'}</span>
                  {row.is_system_blueprint ? (
                    <Tag className="m-0 border-slate-200 bg-slate-50 px-1 text-[10px] leading-4 font-medium text-slate-500">System</Tag>
                  ) : null}
                </div>
              ),
            },
            {
              title: 'Creator',
              dataIndex: 'creator_display',
              width: 180,
              render: (v: string | undefined) => v ?? '—',
            },
            {
              title: 'Created',
              dataIndex: 'created_at',
              width: 170,
              render: (iso: string | null | undefined) => formatTaskTypeDateTime(iso),
            },
            {
              title: 'Updated',
              dataIndex: 'updated_at',
              width: 170,
              render: (iso: string | null | undefined) => formatTaskTypeDateTime(iso),
            },
            {
              title: 'Linked tasks',
              dataIndex: 'task_count',
              width: 120,
              render: (n: number | undefined) => (typeof n === 'number' ? n : 0),
            },
            {
              title: 'Active',
              key: 'active',
              width: 100,
              render: (_v, row) => (
                <Tooltip title={row.is_system_blueprint ? 'System types stay active for this workspace.' : undefined}>
                  <Switch
                    checked={!row.retired_at}
                    loading={!!retiredToggling[row.id]}
                    disabled={!!row.is_system_blueprint}
                    onChange={(checked) => void setBlueprintActive(row.id, checked)}
                  />
                </Tooltip>
              ),
            },
            {
              title: 'Actions',
              key: 'actions',
              width: 100,
              fixed: 'right',
              render: (_v, row) => (
                <Button
                  type="link"
                  onClick={() => {
                    setSelectedId(row.id);
                    setDetailTab('config');
                  }}
                >
                  Edit
                </Button>
              ),
            },
          ]}
        />
      )}

      <Modal
        title="Create task type"
        visible={createModalOpen}
        okText="Create"
        confirmLoading={creating}
        onCancel={() => {
          setCreateModalOpen(false);
          createForm.resetFields();
        }}
        onOk={() => void createBlueprint()}
        destroyOnClose
      >
        <Form form={createForm} layout="vertical">
          <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Title is required' }]}>
            <Input placeholder="e.g. Product spec" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
