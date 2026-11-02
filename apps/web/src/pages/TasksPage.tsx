import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Select, Spin, Typography, message } from 'antd';
import { buildTaskDataTableColumns } from '@/components/tasks/build-task-data-table-columns';
import type { TaskDataTableLayout, TaskTableMetrics } from '@/components/tasks/task-table-types';
import { compareDataTableSortValues } from '@/components/tasks/task-table-utils';
import { isScheduleOverdue } from '@/lib/task-schedule';
import DataTable from '@/components/vouchap-web/DataTable';
import { TaskCreateCenterModal } from '@/components/app-chrome/TaskCreateCenterModal';
import { TaskOperateBlock, type TaskCenterViewMode } from '@/components/app-chrome/TaskOperateBlock';
import { TasksLeftRail, type TasksMenuKey } from '@/components/app-chrome/TasksLeftRail';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useFocusTimer } from '@/context/FocusTimerContext';
import { FocusTimerPanel } from '@/components/focus-timer/FocusTimerPanel';
import { useWorkspace } from '@/context/WorkspaceContext';
import { DATE_BUCKET_LABEL, DATE_BUCKET_ORDER, bucketForDueOn } from '@/lib/date-buckets';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';
import { useSharedTaskTableColumnWidths } from '@/hooks/useSharedTaskTableColumnWidths';

const { Text } = Typography;

const TASK_CENTER_TABLE_LAYOUT_STORAGE_KEY = 'aimlink_task_center_task_table_layout';

function readStoredTaskTableLayout(): TaskDataTableLayout | null {
  try {
    const raw = localStorage.getItem(TASK_CENTER_TABLE_LAYOUT_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as unknown;
    if (
      p &&
      typeof p === 'object' &&
      Array.isArray((p as TaskDataTableLayout).orderIds) &&
      Array.isArray((p as TaskDataTableLayout).visibleIds)
    ) {
      return p as TaskDataTableLayout;
    }
  } catch {
    /* ignore */
  }
  return null;
}

type Row = {
  id: string;
  headline: string;
  project_id: string;
  blueprint_id: string | null;
  parent_task_id: string | null;
  assignee_user_id: string | null;
  reviewer_user_id: string | null;
  creator_user_id: string | null;
  workflow_state_id: string | null;
  due_on: string | null;
  planned_start_on: string | null;
  created_at: string | null;
  updated_at: string | null;
  projects: { title: string } | null;
};

export function TasksPage() {
  const { session, workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const focusTimer = useFocusTimer();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());
  const [stateLabels, setStateLabels] = useState<Map<string, string>>(new Map());
  const [stateOrder, setStateOrder] = useState<string[]>([]);
  const [blueprintLabels, setBlueprintLabels] = useState<Map<string, string>>(new Map());
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [menuKey, setMenuKey] = useState<TasksMenuKey>('mine');
  const [viewMode, setViewMode] = useState<TaskCenterViewMode>('list');
  const [searchText, setSearchText] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState<string[]>([]);
  const [bulkStateId, setBulkStateId] = useState<string | null>(null);
  const [bulkStateOptions, setBulkStateOptions] = useState<{ id: string; display_label: string }[]>([]);
  const [taskTableMetrics, setTaskTableMetrics] = useState<Record<string, TaskTableMetrics>>({});
  const [tableSortKey, setTableSortKey] = useState<string>('headline');
  const [tableSortDir, setTableSortDir] = useState<'asc' | 'desc'>('asc');
  const [taskTableLayout, setTaskTableLayout] = useState<TaskDataTableLayout | null>(() =>
    typeof window !== 'undefined' ? readStoredTaskTableLayout() : null,
  );
  const { columnWidthsPx, onColumnWidthChange } = useSharedTaskTableColumnWidths();

  const persistTaskTableLayout = useCallback((nextLayout: TaskDataTableLayout) => {
    setTaskTableLayout(nextLayout);
    try {
      localStorage.setItem(TASK_CENTER_TABLE_LAYOUT_STORAGE_KEY, JSON.stringify(nextLayout));
    } catch {
      /* ignore */
    }
  }, []);

  const openTaskFromTitleClick = useCallback(
    (e: MouseEvent, taskId: string) => {
      if (e.detail >= 2) {
        e.preventDefault();
        return;
      }
      openTask(taskId);
    },
    [openTask],
  );

  const load = useCallback(async () => {
    setLoading(true);
    const uid = session.user.id;
    let q = supabase
      .from('tasks')
      .select(
        'id, headline, project_id, blueprint_id, parent_task_id, assignee_user_id, reviewer_user_id, creator_user_id, workflow_state_id, due_on, planned_start_on, created_at, updated_at, projects(title)',
      )
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null);

    const mineFamily =
      menuKey === 'mine' ||
      menuKey === 'pendingExecute' ||
      menuKey === 'pendingReview' ||
      menuKey === 'pendingAssign';

    if (mineFamily) {
      q = q.or(`assignee_user_id.eq.${uid},reviewer_user_id.eq.${uid},creator_user_id.eq.${uid}`);
    }

    const { data, error } = await q.order('updated_at', { ascending: false }).limit(400);
    setLoading(false);
    if (error) {
      message.error(error.message);
      setTaskTableMetrics({});
      setBlueprintLabels(new Map());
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
        blueprint_id: (r.blueprint_id as string | null) ?? null,
        parent_task_id: (r.parent_task_id as string | null) ?? null,
        assignee_user_id: (r.assignee_user_id as string | null) ?? null,
        reviewer_user_id: (r.reviewer_user_id as string | null) ?? null,
        creator_user_id: (r.creator_user_id as string | null) ?? null,
        workflow_state_id: (r.workflow_state_id as string | null) ?? null,
        due_on: (r.due_on as string | null) ?? null,
        planned_start_on: (r.planned_start_on as string | null) ?? null,
        created_at: (r.created_at as string | null) ?? null,
        updated_at: (r.updated_at as string | null) ?? null,
        projects: proj ? { title: proj.title } : null,
      };
    });
    setRows(list);

    const taskIds = list.map((t) => t.id);
    const predCount = new Map<string, number>();
    const discCount = new Map<string, number>();
    if (taskIds.length > 0) {
      const [{ data: predRows }, { data: discRows, error: discErr }] = await Promise.all([
        supabase.from('task_precedence_links').select('downstream_task_id').in('downstream_task_id', taskIds),
        supabase.from('task_thread_messages').select('task_id, message_scope').in('task_id', taskIds),
      ]);
      for (const r of predRows ?? []) {
        const id = (r as { downstream_task_id?: string }).downstream_task_id;
        if (!id) continue;
        predCount.set(id, (predCount.get(id) ?? 0) + 1);
      }
      if (discErr) {
        console.warn('[TasksPage] discussion counts', discErr);
      }
      for (const m of discRows ?? []) {
        const row = m as { task_id?: string; message_scope?: string };
        if (row.message_scope === 'workflow_outcome' || row.message_scope === 'focus') continue;
        const tid = row.task_id;
        if (!tid) continue;
        discCount.set(tid, (discCount.get(tid) ?? 0) + 1);
      }
    }
    const subCount = new Map<string, number>();
    for (const t of list) {
      if (t.parent_task_id) subCount.set(t.parent_task_id, (subCount.get(t.parent_task_id) ?? 0) + 1);
    }
    const metrics: Record<string, TaskTableMetrics> = {};
    for (const t of list) {
      metrics[t.id] = {
        subtasks: subCount.get(t.id) ?? 0,
        predecessors: predCount.get(t.id) ?? 0,
        discussions: discCount.get(t.id) ?? 0,
      };
    }
    setTaskTableMetrics(metrics);
    const ids = [
      ...new Set(
        list.flatMap((r) => [r.assignee_user_id, r.reviewer_user_id]).filter((x): x is string => !!x),
      ),
    ];
    if (ids.length) setProfileMap(await fetchProfilesMap(ids));

    const sids = [...new Set(list.map((r) => r.workflow_state_id).filter((x): x is string => !!x))];
    if (sids.length) {
      const { data: states } = await supabase
        .from('task_workflow_status')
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

    const bpIds = [...new Set(list.map((r) => r.blueprint_id).filter((x): x is string => !!x))];
    if (bpIds.length > 0) {
      const { data: bps } = await supabase.from('task_blueprints').select('id, title').in('id', bpIds);
      const bm = new Map<string, string>();
      for (const row of (bps ?? []) as { id: string; title: string | null }[]) {
        bm.set(row.id, (row.title ?? '').trim() || row.id);
      }
      for (const bid of bpIds) {
        if (!bm.has(bid)) bm.set(bid, `${bid.slice(0, 8)}…`);
      }
      setBlueprintLabels(bm);
    } else {
      setBlueprintLabels(new Map());
    }
  }, [session.user.id, workspaceId, menuKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const scopeDescription =
    menuKey === 'mine'
      ? 'My Todo'
      : menuKey === 'pendingExecute'
        ? 'Pending execute (assigned to you)'
        : menuKey === 'pendingReview'
          ? 'Pending review (you are reviewer)'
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
      pendingReview: rows.filter((r) => r.reviewer_user_id === uid).length,
      pendingAssign: rows.filter((r) => r.creator_user_id === uid && !r.assignee_user_id).length,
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
      filtered = filtered.filter((r) => r.reviewer_user_id === uid);
    } else if (menuKey === 'pendingAssign') {
      filtered = filtered.filter((r) => r.creator_user_id === uid && !r.assignee_user_id);
    } else if (menuKey === 'createdToday') {
      filtered = filtered.filter((r) => {
        if (!r.created_at) return false;
        const created = new Date(r.created_at);
        return created >= start && created < end;
      });
    } else if (menuKey === 'overdue') {
      filtered = filtered.filter((r) => isScheduleOverdue(r.due_on, now));
    } else if (menuKey === 'completedToday') {
      filtered = filtered.filter((r) => {
        const label = r.workflow_state_id ? (stateLabels.get(r.workflow_state_id) ?? '').toLowerCase() : '';
        if (!label.includes('done') && !label.includes('complete') && !label.includes('completed')) return false;
        if (!r.updated_at) return false;
        const updated = new Date(r.updated_at);
        return updated >= start && updated < end;
      });
    } else if (menuKey === 'assignmentRecord') {
      filtered = filtered.filter((r) => !!r.reviewer_user_id);
    }
    const q = searchText.trim().toLowerCase();
    if (!q) return filtered;
    return filtered.filter((r) => {
      const typeQ = r.blueprint_id ? (blueprintLabels.get(r.blueprint_id) ?? '').toLowerCase() : '';
      return (
        r.headline.toLowerCase().includes(q) ||
        (r.projects?.title ?? '').toLowerCase().includes(q) ||
        typeQ.includes(q)
      );
    });
  }, [rows, searchText, menuKey, stateLabels, session.user.id, blueprintLabels]);

  const todoDataTableColumns = useMemo(() => {
    const base = buildTaskDataTableColumns<Row>({
      profileMap,
      stateLabels,
      blueprintLabels,
      taskTableMetrics,
      onTitleOpen: openTaskFromTitleClick,
      projectColumn: {
        getProjectId: (r) => r.project_id,
        getProjectTitle: (r) => r.projects?.title ?? null,
      },
    });
    return base.map((col) => {
      if (col.id !== 'headline') return col;
      return {
        ...col,
        getValue: (row: Row) => (
          <span className="aimlink-focus-title-cell">
            {col.getValue(row)}
            <button
              type="button"
              className="aimlink-focus-row-btn"
              onClick={(e) => {
                e.stopPropagation();
                void focusTimer.focusTask({ id: row.id, headline: row.headline });
              }}
            >
              Focus
            </button>
          </span>
        ),
      };
    });
  }, [blueprintLabels, focusTimer.focusTask, openTaskFromTitleClick, profileMap, stateLabels, taskTableMetrics]);

  const sortedDisplayRows = useMemo(() => {
    const col = todoDataTableColumns.find((c) => c.id === tableSortKey);
    const mul = tableSortDir === 'asc' ? 1 : -1;
    const next = [...displayRows];
    if (!col?.getSortValue) return next;
    next.sort((a, b) => {
      const va = col.getSortValue!(a);
      const vb = col.getSortValue!(b);
      return compareDataTableSortValues(va, vb, mul);
    });
    return next;
  }, [displayRows, todoDataTableColumns, tableSortDir, tableSortKey]);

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
        .from('task_workflow_status')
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
      .from('tasks')
      .update({ workflow_state_id: bulkStateId })
      .in('id', selectedRowKeys)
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
                <div className="aimlink-project-detail-data-table-wrap">
                  <DataTable<Row>
                    columns={todoDataTableColumns}
                    data={sortedDisplayRows}
                    keyExtractor={(row) => row.id}
                    onRowPress={(row) => openTask(row.id)}
                    sortKey={tableSortKey}
                    sortDirection={tableSortDir}
                    onSort={(columnId, direction) => {
                      setTableSortKey(columnId);
                      setTableSortDir(direction);
                    }}
                    columnLayout={taskTableLayout ?? undefined}
                    onColumnLayoutChange={persistTaskTableLayout}
                    columnWidthsPx={columnWidthsPx}
                    onColumnWidthChange={onColumnWidthChange}
                    emptyMessage="No data."
                    selectable
                    selectedIds={selectedRowKeys}
                    onSelectedIdsChange={setSelectedRowKeys}
                  />
                </div>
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
                                  <div key={t.id} className="aimlink-focus-title-cell">
                                    <Button
                                      block
                                      type="default"
                                      className="aimlink-task-board-card-btn"
                                      onClick={() => openTask(t.id)}
                                    >
                                      {t.headline}
                                    </Button>
                                    <button
                                      type="button"
                                      className="aimlink-focus-row-btn"
                                      onClick={() => void focusTimer.focusTask({ id: t.id, headline: t.headline })}
                                    >
                                      Focus
                                    </button>
                                  </div>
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
                                  <span className="aimlink-focus-title-cell">
                                    <Button type="link" className="px-0" onClick={() => openTask(t.id)}>
                                      {t.headline}
                                    </Button>
                                    <button
                                      type="button"
                                      className="aimlink-focus-row-btn"
                                      onClick={() => void focusTimer.focusTask({ id: t.id, headline: t.headline })}
                                    >
                                      Focus
                                    </button>
                                  </span>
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
      {focusTimer.state.placement !== 'button' &&
      focusTimer.state.placement !== 'hidden' &&
      focusTimer.state.placement !== 'desktop' &&
      !focusTimer.pipHost ? (
        <aside className="aimlink-focus-dock" aria-label="Focus timer">
          <FocusTimerPanel variant="dock" />
        </aside>
      ) : null}
      <TaskCreateCenterModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => void load()}
      />
    </div>
  );
}
