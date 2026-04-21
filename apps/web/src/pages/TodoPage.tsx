import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Dropdown, Input, Menu, Spin, Tag, message } from 'antd';
import {
  CaretRightOutlined,
  PlusOutlined,
  SearchOutlined,
  SortAscendingOutlined,
} from '@ant-design/icons';
import { TodoLeftRail, type TodoNavKey } from '@/components/app-chrome/TodoLeftRail';
import {
  DATE_BUCKET_ORDER,
  type DateBucketKey,
  bucketForDueOn,
} from '@/lib/date-buckets';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  createWorkTask,
  getDefaultListId,
  getGeneralBlueprintForProject,
} from '@/lib/project-workflow';
import { canonicalPhaseLabel } from '@/lib/domain-model';
import { supabase } from '@/lib/supabase';

type TodoTaskRow = {
  id: string;
  headline: string;
  project_id: string;
  blueprint_id: string;
  canonical_phase: string;
  workflow_state_id: string | null;
  due_on: string | null;
  assignee_user_id: string | null;
  confirmer_user_id: string | null;
  created_by_user_id: string | null;
  project_title: string | null;
  created_at: string;
  updated_at: string;
};

const NAV_TITLE: Record<TodoNavKey, string> = {
  myTodo: 'My To-Do',
  allTask: 'Pending Execute',
  todayAdd: 'Pending Review',
  todayFinish: 'Pending Assign',
};

const TODO_GROUP_LABEL: Record<DateBucketKey, string> = {
  overdue: 'Overdue',
  today: 'Today',
  week: 'Within 7 days',
  later: 'Later',
  none: 'Not Scheduled',
};

/** Legacy `sortList` keys from the archived Aim.link desktop app `pages/todo/data.js`: 1 / 3 / 2. */
type SortKey = '1' | '2' | '3';

const SORT_LABEL: Record<SortKey, string> = {
  '1': 'Earliest Deadline',
  '3': 'Last Update',
  '2': 'No Grouping',
};

/** Legacy `locales.commonComponent.task.info35` (en-US, the archived Aim.link desktop app). */
const QUICK_INBOX_PLACEHOLDER =
  'Task title, @Executor, @Reviewer1, @Reviewer2… #Deadline, ENTER to create';

function navShowsInbox(nav: TodoNavKey) {
  return nav === 'myTodo' || nav === 'allTask' || nav === 'todayAdd' || nav === 'todayFinish';
}

function formatDueShort(dueOn: string | null) {
  if (!dueOn) return 'No deadline';
  const [y, m, d] = dueOn.split('-').map(Number);
  if (!y || !m || !d) return dueOn;
  return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
}

export function TodoPage() {
  const { session, workspaceId } = useWorkspace();
  const { openTask } = useTaskDrawer();
  const [rows, setRows] = useState<TodoTaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [navKey, setNavKey] = useState<TodoNavKey>('myTodo');
  const [sortKey, setSortKey] = useState<SortKey>('1');
  const [searchValue, setSearchValue] = useState('');
  /** Match desktop web shell default: focus near-term groups; expand the rest as needed. */
  const [openGroups, setOpenGroups] = useState<Record<DateBucketKey, boolean>>(() => ({
    overdue: true,
    today: true,
    week: false,
    later: false,
    none: false,
  }));
  const [quickDraft, setQuickDraft] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [stateLabelById, setStateLabelById] = useState<Map<string, string>>(new Map());
  const [doneStateByBlueprint, setDoneStateByBlueprint] = useState<Map<string, string>>(new Map());

  const load = useCallback(async () => {
    setLoading(true);
    const uid = session.user.id;
    const { data, error } = await supabase
      .from('work_tasks')
      .select(
        'id, headline, project_id, blueprint_id, canonical_phase, workflow_state_id, due_on, assignee_user_id, confirmer_user_id, created_by_user_id, created_at, updated_at, projects(title)',
      )
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .or(`assignee_user_id.eq.${uid},confirmer_user_id.eq.${uid},created_by_user_id.eq.${uid}`)
      .order('created_at', { ascending: false });
    setLoading(false);
    if (error) {
      message.error(error.message);
      return;
    }
    const list = ((data ?? []) as Record<string, unknown>[]).map((r) => {
      const project = r.projects as { title: string } | { title: string }[] | null | undefined;
      const projectRow = Array.isArray(project) ? project[0] : project;
      return {
        id: String(r.id ?? ''),
        headline: String(r.headline ?? ''),
        project_id: String(r.project_id ?? ''),
        blueprint_id: String(r.blueprint_id ?? ''),
        canonical_phase: String(r.canonical_phase ?? 'planning'),
        workflow_state_id: (r.workflow_state_id as string | null) ?? null,
        due_on: (r.due_on as string | null) ?? null,
        assignee_user_id: (r.assignee_user_id as string | null) ?? null,
        confirmer_user_id: (r.confirmer_user_id as string | null) ?? null,
        created_by_user_id: (r.created_by_user_id as string | null) ?? null,
        project_title: projectRow?.title ?? null,
        created_at: String(r.created_at ?? ''),
        updated_at: String(r.updated_at ?? ''),
      } satisfies TodoTaskRow;
    });
    const blueprintIds = [...new Set(list.map((r) => r.blueprint_id).filter(Boolean))];
    const stateIds = [...new Set(list.map((r) => r.workflow_state_id).filter((v): v is string => !!v))];
    if (blueprintIds.length === 0) {
      setRows(list);
      setStateLabelById(new Map());
      setDoneStateByBlueprint(new Map());
      return;
    }
    const { data: states, error: stateErr } = await supabase
      .from('task_workflow_states')
      .select('id, blueprint_id, internal_code, display_label')
      .in('blueprint_id', blueprintIds);
    if (stateErr) {
      message.error(stateErr.message);
      return;
    }
    const labelMap = new Map<string, string>();
    const doneMap = new Map<string, string>();
    const doneStateIds = new Set<string>();
    for (const s of (states ?? []) as {
      id: string;
      blueprint_id: string;
      internal_code: string;
      display_label: string;
    }[]) {
      if (stateIds.includes(s.id)) labelMap.set(s.id, s.display_label);
      if (s.internal_code === 'done') {
        doneMap.set(s.blueprint_id, s.id);
        doneStateIds.add(s.id);
      }
    }
    setRows(list.filter((r) => !r.workflow_state_id || !doneStateIds.has(r.workflow_state_id)));
    setStateLabelById(labelMap);
    setDoneStateByBlueprint(doneMap);
  }, [session.user.id, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo<Partial<Record<TodoNavKey, number>>>(
    () => ({
      myTodo: rows.length,
      allTask: rows.filter((r) => r.assignee_user_id === session.user.id).length,
      todayAdd: rows.filter((r) => r.confirmer_user_id === session.user.id).length,
      todayFinish: rows.filter((r) => r.created_by_user_id === session.user.id && !r.assignee_user_id).length,
    }),
    [rows, session.user.id],
  );

  const visibleRows = useMemo(() => {
    if (!navShowsInbox(navKey)) return [];
    let list = rows;
    if (navKey === 'allTask') {
      list = list.filter((r) => r.assignee_user_id === session.user.id);
    } else if (navKey === 'todayAdd') {
      list = list.filter((r) => r.confirmer_user_id === session.user.id);
    } else if (navKey === 'todayFinish') {
      list = list.filter((r) => r.created_by_user_id === session.user.id && !r.assignee_user_id);
    }
    const q = searchValue.trim().toLowerCase();
    if (q) list = list.filter((r) => r.headline.toLowerCase().includes(q));
    const sorted = [...list];
    if (sortKey === '1') {
      sorted.sort((a, b) => {
        if (!a.due_on && !b.due_on) return 0;
        if (!a.due_on) return 1;
        if (!b.due_on) return -1;
        return a.due_on.localeCompare(b.due_on);
      });
    } else if (sortKey === '3') {
      sorted.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    }
    return sorted;
  }, [rows, navKey, searchValue, sortKey, session.user.id]);

  const grouped = useMemo(() => {
    const m = new Map<DateBucketKey, TodoTaskRow[]>();
    for (const k of DATE_BUCKET_ORDER) m.set(k, []);
    for (const r of visibleRows) {
      const b = bucketForDueOn(r.due_on);
      m.get(b)!.push(r);
    }
    for (const k of DATE_BUCKET_ORDER) {
      m.get(k)!.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime());
    }
    return m;
  }, [visibleRows]);

  const markDone = async (item: TodoTaskRow) => {
    const doneStateId = doneStateByBlueprint.get(item.blueprint_id);
    if (!doneStateId) {
      message.error('This task workflow has no done state.');
      return;
    }
    const { error } = await supabase
      .from('work_tasks')
      .update({ workflow_state_id: doneStateId })
      .eq('id', item.id);
    if (error) message.error(error.message);
    else {
      message.success('Marked done.');
      await load();
    }
  };

  const quickCreateTask = async () => {
    const headline = quickDraft.trim();
    if (!headline) return;
    setQuickSubmitting(true);
    const uid = session.user.id;
    const { data: accessRows, error: accessErr } = await supabase
      .from('project_access_grants')
      .select('project_id')
      .eq('granted_user_id', uid)
      .order('granted_at', { ascending: false })
      .limit(1);
    if (accessErr) {
      setQuickSubmitting(false);
      message.error(accessErr.message);
      return;
    }
    let projectId = accessRows?.[0]?.project_id ?? null;
    if (!projectId) {
      const { data: fallbackRows, error: fallbackErr } = await supabase
        .from('projects')
        .select('id')
        .eq('workspace_id', workspaceId)
        .is('deleted_at', null)
        .is('archived_at', null)
        .order('created_at', { ascending: true })
        .limit(1);
      if (fallbackErr) {
        setQuickSubmitting(false);
        message.error(fallbackErr.message);
        return;
      }
      projectId = fallbackRows?.[0]?.id ?? null;
    }
    if (!projectId) {
      setQuickSubmitting(false);
      message.error('No project found. Create a project first.');
      return;
    }
    const bp = await getGeneralBlueprintForProject(projectId);
    if (!bp) {
      setQuickSubmitting(false);
      message.error('This project has no task blueprint.');
      return;
    }
    const listId = await getDefaultListId(projectId);
    if (!listId) {
      setQuickSubmitting(false);
      message.error('Could not resolve default list for project.');
      return;
    }
    let taskError: Error | null = null;
    try {
      await createWorkTask({
        workspaceId,
        projectId,
        blueprintId: bp.blueprintId,
        openStateId: bp.openStateId,
        listId,
        headline: headline.slice(0, 500),
        createdByUserId: uid,
        assigneeUserId: uid,
        confirmerUserId: null,
      });
    } catch (e) {
      taskError = e as Error;
    }
    setQuickSubmitting(false);
    if (taskError) message.error(taskError.message);
    else {
      setQuickDraft('');
      message.success('Task created.');
      await load();
    }
  };

  const sortMenu = (
    <Menu
      selectedKeys={[sortKey]}
      onClick={({ key }) => {
        setSortKey(key as SortKey);
      }}
    >
      {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
        <Menu.Item key={k}>{SORT_LABEL[k]}</Menu.Item>
      ))}
    </Menu>
  );

  const showQuick = navKey === 'myTodo' && searchValue === '';

  const toggleGroup = (g: DateBucketKey) => {
    setOpenGroups((o) => ({ ...o, [g]: !o[g] }));
  };

  const renderItem = (item: TodoTaskRow) => (
    <div key={item.id} className="aimlink-todo-item">
      <div className="aimlink-todo-item-box">
        <div className="aimlink-todo-item-content">
          <div className="aimlink-todo-item-left">
            <div className="aimlink-todo-left-name">
              <span className="aimlink-todo-item-left-name">{item.headline}</span>
            </div>
            <div className="aimlink-todo-left-info">
              <Tag className="m-0">{canonicalPhaseLabel(item.canonical_phase)}</Tag>
              <span>{item.workflow_state_id ? (stateLabelById.get(item.workflow_state_id) ?? 'Open') : 'Open'}</span>
              <span>{formatDueShort(item.due_on)}</span>
              {item.project_title ? <span>{item.project_title}</span> : null}
            </div>
          </div>
          <div className="aimlink-todo-item-right">
            <Button type="link" className="px-0" onClick={() => openTask(item.id)}>
              Open task
            </Button>
            {item.project_id ? (
              <Link to={`/app/projects/${item.project_id}`}>Project</Link>
            ) : null}
            <Button type="link" className="px-0" onClick={() => void markDone(item)}>
              Done
            </Button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="aimlink-todo-container">
      <TodoLeftRail
        open={drawerOpen}
        onToggleOpen={() => setDrawerOpen((v) => !v)}
        selected={navKey}
        onSelect={setNavKey}
        counts={counts}
      />
      <div className="aimlink-todo">
        <div className="aimlink-todo-header">
          <div className="aimlink-todo-header-left">
            <div className="aimlink-todo-header-left-title">{NAV_TITLE[navKey]}</div>
            <div className="aimlink-todo-header-left-count">{visibleRows.length}</div>
          </div>
          <div className="aimlink-todo-header-right">
            {navShowsInbox(navKey) ? (
              <>
                <div className="aimlink-todo-header-right-search">
                  <Input
                    allowClear
                    placeholder="Search"
                    value={searchValue}
                    onChange={(e) => setSearchValue(e.target.value)}
                    prefix={<SearchOutlined />}
                    style={{ width: 180 }}
                  />
                </div>
                <Dropdown overlay={sortMenu} trigger={['click']} overlayClassName="aimlink-todo-dropdown">
                  <div className="aimlink-todo-header-right-sort">
                    <SortAscendingOutlined />
                    {SORT_LABEL[sortKey]}
                  </div>
                </Dropdown>
              </>
            ) : null}
          </div>
        </div>

        {showQuick ? (
          <div className="aimlink-todo-quick">
            <div className="aimlink-todo-quick-task">
              <span className="aimlink-todo-quick-task-prefix" aria-hidden>
                <PlusOutlined />
              </span>
              <Input
                value={quickDraft}
                placeholder={QUICK_INBOX_PLACEHOLDER}
                disabled={quickSubmitting}
                allowClear
                bordered={false}
                onChange={(e) => setQuickDraft(e.target.value)}
                onPressEnter={() => void quickCreateTask()}
              />
            </div>
          </div>
        ) : null}

        <div className="aimlink-todo-scroll">
          <div className="aimlink-todo-scroll-container">
            <div className="aimlink-todo-group-content">
              <Spin spinning={loading}>
                {(
                  DATE_BUCKET_ORDER.map((bk) => {
                    const items = grouped.get(bk) ?? [];
                    const expanded = openGroups[bk];
                    return (
                      <div key={bk} className="aimlink-todo-group-block">
                        <div
                          className="aimlink-todo-group-title"
                          role="button"
                          tabIndex={0}
                          onClick={() => toggleGroup(bk)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              toggleGroup(bk);
                            }
                          }}
                        >
                          <span className="aimlink-todo-group-title-icon">
                            <CaretRightOutlined
                              style={{ transform: expanded ? 'rotate(90deg)' : undefined, transition: 'transform 0.2s' }}
                            />
                          </span>
                          <span className="aimlink-todo-group-title-name">{TODO_GROUP_LABEL[bk]}</span>
                          <span className="aimlink-todo-group-title-count">{items.length}</span>
                        </div>
                        {expanded ? (
                          <div className="aimlink-todo-group-body">
                            {items.length > 0 ? items.map(renderItem) : null}
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </Spin>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
