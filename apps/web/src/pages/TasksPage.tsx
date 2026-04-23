import { useCallback, useEffect, useMemo, useState, type Key } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Select, Spin, Table, Tag, Typography, message } from 'antd';
import { TaskCreateCenterModal } from '@/components/app-chrome/TaskCreateCenterModal';
import { TaskOperateBlock, type TaskCenterViewMode } from '@/components/app-chrome/TaskOperateBlock';
import { TasksLeftRail, type TasksMenuKey } from '@/components/app-chrome/TasksLeftRail';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import { DATE_BUCKET_LABEL, DATE_BUCKET_ORDER, bucketForDueOn } from '@/lib/date-buckets';
import { canonicalPhaseLabel } from '@/lib/domain-model';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';

const { Text } = Typography;

type Row = {
  id: string;
  headline: string;
  project_id: string;
  blueprint_id: string;
  canonical_phase: string;
  assignee_user_id: string | null;
  confirmer_user_id: string | null;
  created_by_user_id: string | null;
  workflow_state_id: string | null;
  due_on: string | null;
  created_at: string | null;
  updated_at: string | null;
  projects: { title: string } | null;
};

export function TasksPage() {
  const { session, workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());
  const [stateLabels, setStateLabels] = useState<Map<string, string>>(new Map());
  const [stateOrder, setStateOrder] = useState<string[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [menuKey, setMenuKey] = useState<TasksMenuKey>('mine');
  const [viewMode, setViewMode] = useState<TaskCenterViewMode>('list');
  const [searchText, setSearchText] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<Key[]>([]);
  const [bulkStateId, setBulkStateId] = useState<string | null>(null);
  const [bulkStateOptions, setBulkStateOptions] = useState<{ id: string; display_label: string }[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const uid = session.user.id;
    let q = supabase
      .from('work_tasks')
      .select(
        'id, headline, project_id, blueprint_id, canonical_phase, assignee_user_id, confirmer_user_id, created_by_user_id, workflow_state_id, due_on, created_at, updated_at, projects(title)',
      )
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null);

    const mineFamily =
      menuKey === 'mine' ||
      menuKey === 'pendingExecute' ||
      menuKey === 'pendingReview' ||
      menuKey === 'pendingAssign';

    if (mineFamily) {
      q = q.or(`assignee_user_id.eq.${uid},confirmer_user_id.eq.${uid},created_by_user_id.eq.${uid}`);
    }

    const { data, error } = await q.order('updated_at', { ascending: false }).limit(400);
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    const raw = (data ?? []) as Record<string, unknown>[];
    const list: Row[] = raw.map((r) => {
      const pr = r.projects as { title: string } | { title: string }[] | null | undefined;
      const proj = Array.isArray(pr) ? pr[0] : pr;
      return {
        id: r.id as string,
        headline: r.headline as string,
        project_id: r.project_id as string,
        blueprint_id: r.blueprint_id as string,
        canonical_phase: String(r.canonical_phase ?? 'planning'),
        assignee_user_id: (r.assignee_user_id as string | null) ?? null,
        confirmer_user_id: (r.confirmer_user_id as string | null) ?? null,
        created_by_user_id: (r.created_by_user_id as string | null) ?? null,
        workflow_state_id: (r.workflow_state_id as string | null) ?? null,
        due_on: (r.due_on as string | null) ?? null,
        created_at: (r.created_at as string | null) ?? null,
        updated_at: (r.updated_at as string | null) ?? null,
        projects: proj ? { title: proj.title } : null,
      };
    });
    setRows(list);
    const ids = [
      ...new Set(
        list.flatMap((r) => [r.assignee_user_id, r.confirmer_user_id]).filter((x): x is string => !!x),
      ),
    ];
    if (ids.length) setProfileMap(await fetchProfilesMap(ids));

    const sids = [...new Set(list.map((r) => r.workflow_state_id).filter((x): x is string => !!x))];
    if (sids.length) {
      const { data: states } = await supabase
        .from('task_workflow_states')
        .select('id, display_label, list_position')
        .in('id', sids)
        .order('list_position', { ascending: true });
      const st = (states ?? []) as { id: string; display_label: string }[];
      setStateLabels(new Map(st.map((s) => [s.id, s.display_label])));
      setStateOrder(st.map((s) => s.id));
    } else {
      setStateLabels(new Map());
      setStateOrder([]);
    }
  }, [session.user.id, workspaceId, menuKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const dn = (id: string | null) => {
    if (!id) return '—';
    return profileMap.get(id)?.full_name?.trim() || `${id.slice(0, 8)}…`;
  };

  const scopeDescription =
    menuKey === 'mine'
      ? 'My Todo'
      : menuKey === 'pendingExecute'
        ? 'Pending execute (assigned to you)'
        : menuKey === 'pendingReview'
          ? 'Pending review (you are confirmer)'
          : menuKey === 'pendingAssign'
            ? 'Pending assign (you created, no assignee yet)'
            : menuKey === 'all'
              ? 'All tasks in workspace'
              : menuKey === 'createdToday'
                ? 'Tasks created today'
                : menuKey === 'completedToday'
                  ? 'Tasks completed today'
                  : menuKey === 'overdue'
                    ? 'Overdue tasks'
                    : 'Assignment record';

  const railCounts = useMemo(() => {
    const mineKeys: TasksMenuKey[] = ['mine', 'pendingExecute', 'pendingReview', 'pendingAssign'];
    if (!mineKeys.includes(menuKey)) return undefined;
    const uid = session.user.id;
    return {
      mine: rows.length,
      pendingExecute: rows.filter((r) => r.assignee_user_id === uid).length,
      pendingReview: rows.filter((r) => r.confirmer_user_id === uid).length,
      pendingAssign: rows.filter((r) => r.created_by_user_id === uid && !r.assignee_user_id).length,
    };
  }, [rows, menuKey, session.user.id]);

  const displayRows = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const now = new Date();
    const uid = session.user.id;
    let filtered = rows;
    if (menuKey === 'pendingExecute') {
      filtered = filtered.filter((r) => r.assignee_user_id === uid);
    } else if (menuKey === 'pendingReview') {
      filtered = filtered.filter((r) => r.confirmer_user_id === uid);
    } else if (menuKey === 'pendingAssign') {
      filtered = filtered.filter((r) => r.created_by_user_id === uid && !r.assignee_user_id);
    } else if (menuKey === 'createdToday') {
      filtered = filtered.filter((r) => {
        if (!r.created_at) return false;
        const created = new Date(r.created_at);
        return created >= start && created < end;
      });
    } else if (menuKey === 'overdue') {
      filtered = filtered.filter((r) => {
        if (!r.due_on) return false;
        const due = new Date(`${r.due_on}T23:59:59`);
        return due < now;
      });
    } else if (menuKey === 'completedToday') {
      filtered = filtered.filter((r) => {
        const label = r.workflow_state_id ? (stateLabels.get(r.workflow_state_id) ?? '').toLowerCase() : '';
        if (!label.includes('done') && !label.includes('complete') && !label.includes('completed')) return false;
        if (!r.updated_at) return false;
        const updated = new Date(r.updated_at);
        return updated >= start && updated < end;
      });
    } else if (menuKey === 'assignmentRecord') {
      filtered = filtered.filter((r) => !!r.confirmer_user_id);
    }
    const q = searchText.trim().toLowerCase();
    if (!q) return filtered;
    return filtered.filter(
      (r) =>
        r.headline.toLowerCase().includes(q) || (r.projects?.title ?? '').toLowerCase().includes(q),
    );
  }, [rows, searchText, menuKey, stateLabels, session.user.id]);

  useEffect(() => {
    setSelectedRowKeys([]);
    setBulkStateId(null);
    setBulkStateOptions([]);
  }, [menuKey, viewMode]);

  const selectedRows = useMemo(
    () => displayRows.filter((r) => selectedRowKeys.includes(r.id)),
    [displayRows, selectedRowKeys],
  );

  const bulkBlueprintId = useMemo(() => {
    const ids = [...new Set(selectedRows.map((r) => r.blueprint_id))];
    return ids.length === 1 ? ids[0]! : null;
  }, [selectedRows]);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (!bulkBlueprintId) {
        setBulkStateOptions([]);
        setBulkStateId(null);
        return;
      }
      const { data, error } = await supabase
        .from('task_workflow_states')
        .select('id, display_label, list_position')
        .eq('blueprint_id', bulkBlueprintId)
        .order('list_position', { ascending: true });
      if (cancelled) return;
      if (error) {
        message.error(error.message);
        return;
      }
      setBulkStateOptions((data ?? []) as { id: string; display_label: string }[]);
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [bulkBlueprintId]);

  const applyBulkState = async () => {
    if (!bulkStateId || selectedRowKeys.length === 0) return;
    if (!bulkBlueprintId) {
      message.warning('Select tasks that share the same workflow blueprint.');
      return;
    }
    const mismatched = selectedRows.filter((r) => r.blueprint_id !== bulkBlueprintId);
    if (mismatched.length > 0) {
      message.warning('All selected tasks must use the same workflow blueprint.');
      return;
    }
    const { error } = await supabase
      .from('work_tasks')
      .update({ workflow_state_id: bulkStateId })
      .in('id', selectedRowKeys as string[])
      .eq('workspace_id', workspaceId)
      .eq('blueprint_id', bulkBlueprintId);
    if (error) message.error(error.message);
    else {
      message.success('Status updated.');
      setSelectedRowKeys([]);
      setBulkStateId(null);
      await load();
    }
  };

  const boardOrder = useMemo(() => {
    const inRows = [...new Set(rows.map((r) => r.workflow_state_id).filter((x): x is string => !!x))];
    const ordered = stateOrder.filter((s) => inRows.includes(s));
    const rest = inRows.filter((s) => !ordered.includes(s));
    return [...ordered, ...rest];
  }, [rows, stateOrder]);

  const tableColumns = [
    {
      title: 'Title',
      dataIndex: 'headline',
      render: (t: string, r: Row) => (
        <div className="aimlink-task-list-title-cell">
          <Button type="link" className="px-0" onClick={() => openTask(r.id)}>
            {t}
          </Button>
          <div className="aimlink-task-list-title-meta">
            <Tag className="aimlink-task-list-chip m-0">{canonicalPhaseLabel(r.canonical_phase)}</Tag>
            {r.workflow_state_id ? (
              <span className="aimlink-task-list-chip">{stateLabels.get(r.workflow_state_id) ?? 'State'}</span>
            ) : null}
            {r.due_on ? <span className="aimlink-task-list-chip--due">Due {r.due_on}</span> : null}
          </div>
        </div>
      ),
    },
    {
      title: 'Due',
      key: 'due',
      width: 120,
      render: (_: unknown, r: Row) => r.due_on ?? '—',
    },
    {
      title: 'Project',
      key: 'proj',
      render: (_: unknown, r: Row) =>
        r.projects?.title ? (
          <Link to={`/app/projects/${r.project_id}`}>{r.projects.title}</Link>
        ) : (
          '—'
        ),
    },
    {
      title: 'State',
      key: 'st',
      width: 120,
      render: (_: unknown, r: Row) =>
        r.workflow_state_id ? stateLabels.get(r.workflow_state_id) ?? '—' : '—',
    },
    { title: 'Responsible', key: 'a', render: (_: unknown, r: Row) => dn(r.assignee_user_id) },
    { title: 'Confirmer', key: 'c', render: (_: unknown, r: Row) => dn(r.confirmer_user_id) },
  ];

  return (
    <div className="aimlink-task">
      <TasksLeftRail
        open={drawerOpen}
        onToggleOpen={() => setDrawerOpen((v) => !v)}
        selected={menuKey}
        onSelect={setMenuKey}
        onNewTask={() => setCreateOpen(true)}
        counts={railCounts}
      />
      <div className="aimlink-task-wrapper">
        <div className="aimlink-task-filter">
          <TaskOperateBlock
            scopeDescription={scopeDescription}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            searchText={searchText}
            onSearchTextChange={setSearchText}
            onRefresh={() => void load()}
          />
        </div>
        <div className="aimlink-task-list">
          <div className="view-list">
            <Spin spinning={loading}>
              {viewMode === 'list' && selectedRowKeys.length > 0 ? (
                <div className="aimlink-task-bulk-bar">
                  <span className="aimlink-task-bulk-bar__title">
                    Batch selected {selectedRowKeys.length} task{selectedRowKeys.length === 1 ? '' : 's'}
                    {!bulkBlueprintId && selectedRowKeys.length > 1 ? (
                      <span className="aimlink-task-bulk-bar__warn">
                        {' '}
                        — Select tasks that use the same workflow blueprint to change status in batch.
                      </span>
                    ) : null}
                  </span>
                  <Select
                    placeholder="Status"
                    className="aimlink-task-bulk-bar__select"
                    style={{ minWidth: 200 }}
                    disabled={!bulkBlueprintId}
                    value={bulkStateId ?? undefined}
                    onChange={(v) => setBulkStateId(v)}
                    options={bulkStateOptions.map((s) => ({ value: s.id, label: s.display_label }))}
                    allowClear
                  />
                  <Button type="primary" disabled={!bulkStateId} onClick={() => void applyBulkState()}>
                    Apply
                  </Button>
                </div>
              ) : null}
              {viewMode === 'list' ? (
                <Table<Row>
                  rowKey="id"
                  pagination={{ pageSize: 30 }}
                  locale={{ emptyText: 'No data.' }}
                  dataSource={displayRows}
                  rowSelection={{
                    selectedRowKeys,
                    onChange: (keys) => setSelectedRowKeys(keys),
                  }}
                  columns={tableColumns}
                />
              ) : null}
              {viewMode === 'board' ? (
                boardOrder.length === 0 ? (
                  <Text type="secondary">No workflow states in the current result set.</Text>
                ) : (
                  <div className="aimlink-task-board">
                    {boardOrder.map((sid) => (
                      <div key={sid} className="aimlink-task-board-column">
                        <Card
                          className="aimlink-task-board-card"
                          title={stateLabels.get(sid) ?? 'State'}
                          size="small"
                        >
                          <div className="aimlink-task-board-card-body">
                            {displayRows.filter((t) => t.workflow_state_id === sid).length === 0 ? (
                              <div className="aimlink-task-board-empty">No tasks</div>
                            ) : (
                              displayRows
                                .filter((t) => t.workflow_state_id === sid)
                                .map((t) => (
                                  <Button
                                    key={t.id}
                                    block
                                    type="default"
                                    className="aimlink-task-board-card-btn"
                                    onClick={() => openTask(t.id)}
                                  >
                                    {t.headline}
                                  </Button>
                                ))
                            )}
                          </div>
                        </Card>
                      </div>
                    ))}
                  </div>
                )
              ) : null}
              {viewMode === 'time' ? (
                <div className="aimlink-task-timeview">
                  {displayRows.length === 0 ? (
                    <div className="aimlink-task-timeview-empty">No tasks for this filter.</div>
                  ) : (
                    DATE_BUCKET_ORDER.map((bk) => {
                      const items = displayRows.filter((r) => bucketForDueOn(r.due_on) === bk);
                      return (
                        <div key={bk} className="aimlink-task-timeview-lane">
                          <div className="aimlink-task-timeview-lane-title">
                            {DATE_BUCKET_LABEL[bk]}
                            <span className="aimlink-task-timeview-lane-count"> ({items.length})</span>
                          </div>
                          <div className="aimlink-task-timeview-lane-body">
                            {items.length === 0 ? (
                              <div className="aimlink-task-timeview-lane-empty">No tasks</div>
                            ) : (
                              items.map((t) => (
                                <div key={t.id} className="aimlink-task-timeview-row">
                                  <Button type="link" className="px-0" onClick={() => openTask(t.id)}>
                                    {t.headline}
                                  </Button>
                                  <div className="aimlink-task-timeview-row-meta">
                                    {t.projects?.title ? (
                                      <Link to={`/app/projects/${t.project_id}`}>{t.projects.title}</Link>
                                    ) : null}
                                    {t.due_on ? <span className="text-neutral-500">Due {t.due_on}</span> : null}
                                  </div>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : null}
            </Spin>
          </div>
        </div>
      </div>
      <TaskCreateCenterModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => void load()}
      />
    </div>
  );
}
