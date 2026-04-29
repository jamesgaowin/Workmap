import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  CaretDownOutlined,
  DeleteOutlined,
  EditOutlined,
  FilterOutlined,
  GroupOutlined,
  MoreOutlined,
  PlusOutlined,
  SearchOutlined,
  SortAscendingOutlined,
} from '@ant-design/icons';
import {
  Button,
  Card,
  Dropdown,
  Form,
  Input,
  Menu,
  Modal,
  Popover,
  Select,
  Space,
  Spin,
  Switch,
  Table,
  Tabs,
  Tooltip,
  Tree,
  Typography,
  message,
} from 'antd';

const { TabPane } = Tabs;
import type { InputRef } from 'antd/es/input';
import type { DataNode } from 'antd/es/tree';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  createWorkTask,
  fetchProfilesMap,
  getDefaultListId,
  pickTaskBlueprintOpenState,
} from '@/lib/project-workflow';
import { truncateBreadcrumbSegment } from '@/lib/breadcrumb-label';
import { projectAccessLevelLabel } from '@/lib/role-labels';
import { parseAllowedTaskBlueprintIds } from '@/lib/project-rules';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';
import DataTable from '@/components/vouchap-web/DataTable';
import type { DataTableColumn } from '@/components/vouchap-web/DataTable';
import cn from 'classnames';

const { Text } = Typography;

type GrantRow = { id: string; granted_user_id: string; access_level: string };
type MemberRow = { member_user_id: string; access_role: string };
type ListRow = { id: string; title: string; is_default: boolean };
type TaskRow = {
  id: string;
  headline: string;
  list_id: string;
  parent_task_id: string | null;
  assignee_user_id: string | null;
  reviewer_user_id: string | null;
  workflow_state_id: string | null;
  due_on: string | null;
};
type RecentProjectRow = { id: string; title: string };

function displayName(map: Map<string, { full_name: string | null }>, userId: string): string {
  const n = map.get(userId)?.full_name;
  if (n && n.trim()) return n;
  return `${userId.slice(0, 8)}…`;
}

function formatOverdue(dueOn: string | null): string | null {
  if (!dueOn) return null;
  const due = new Date(`${dueOn}T23:59:59`);
  const now = new Date();
  if (Number.isNaN(due.getTime())) return null;
  if (due >= now) return null;
  const diffMs = now.getTime() - due.getTime();
  const diffDays = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
  return `Overdue ${diffDays}d`;
}

function formatDueCell(dueOn: string | null): string {
  if (!dueOn) return '—';
  const d = new Date(`${dueOn}T12:00:00`);
  if (Number.isNaN(d.getTime())) return dueOn;
  return d.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

/** Mount overlays inside project detail so z-index stacks under global Modal (PD-236). */
function getProjectDetailPopupContainer(triggerNode: HTMLElement): HTMLElement {
  return triggerNode.closest('.aimlink-project-detail') ?? document.body;
}

/** Max height (px) of antd Select dropdown list body — many lists scroll inside (PD-239). */
const PROJECT_DETAIL_SELECT_LIST_HEIGHT = 240;

type ProjectDetailTab = 'table' | 'mind';
type TableGroupBy = 'none' | 'section' | 'assignee' | 'reviewer' | 'state';

const PROJECT_DETAIL_TABLE_GROUP_OPTIONS: { value: TableGroupBy; label: string }[] = [
  { value: 'none', label: 'No grouping' },
  { value: 'section', label: 'Section' },
  { value: 'assignee', label: 'Assignee' },
  { value: 'reviewer', label: 'Reviewer' },
  { value: 'state', label: 'State' },
];

function compareDataTableSortValues(
  va: string | number | Date | null | undefined,
  vb: string | number | Date | null | undefined,
  mul: number,
): number {
  const isEmpty = (v: unknown) => v == null || v === '';
  if (isEmpty(va) && isEmpty(vb)) return 0;
  if (isEmpty(va)) return 1 * mul;
  if (isEmpty(vb)) return -1 * mul;
  if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * mul;
  if (va instanceof Date && vb instanceof Date) return (va.getTime() - vb.getTime()) * mul;
  return String(va).localeCompare(String(vb), undefined, { numeric: true }) * mul;
}

function isProjectDetailView(v: string | null): v is ProjectDetailTab {
  return v === 'table' || v === 'mind';
}

export function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { session, workspaceId } = useWorkspace();
  const { openTask, openTaskId } = useTaskDrawer();

  const [projectTitle, setProjectTitle] = useState('');
  const [recentProjects, setRecentProjects] = useState<RecentProjectRow[]>([]);
  const [projectSummary, setProjectSummary] = useState<string | null>(null);
  const [projWorkspaceId, setProjWorkspaceId] = useState<string | null>(null);
  const [primaryResponsible, setPrimaryResponsible] = useState<string | null>(null);
  /** When true, project is only visible to participants (`is_members_only`). */
  const [membersOnlyProject, setMembersOnlyProject] = useState(false);
  const [projectRulesText, setProjectRulesText] = useState('{}');

  const [grants, setGrants] = useState<GrantRow[]>([]);
  const [memberships, setMemberships] = useState<MemberRow[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());

  const [lists, setLists] = useState<ListRow[]>([]);
  const [listFilter, setListFilter] = useState<string | 'all'>('all');
  const [taskSearch, setTaskSearch] = useState('');
  const [tableGroupBy, setTableGroupBy] = useState<TableGroupBy>('none');
  const [stateFilterValues, setStateFilterValues] = useState<string[]>([]);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [tableSortKey, setTableSortKey] = useState<string>('headline');
  const [tableSortDir, setTableSortDir] = useState<'asc' | 'desc'>('asc');
  const [tableFilterPopoverOpen, setTableFilterPopoverOpen] = useState(false);
  const [sectionEditorOpen, setSectionEditorOpen] = useState(false);
  const [sectionEditorMode, setSectionEditorMode] = useState<'create' | 'rename'>('create');
  const [sectionEditingListId, setSectionEditingListId] = useState<string | null>(null);
  const [sectionSaving, setSectionSaving] = useState(false);
  const [sectionForm] = Form.useForm<{ title: string }>();

  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [stateLabels, setStateLabels] = useState<Map<string, string>>(new Map());
  const [stateOrder, setStateOrder] = useState<string[]>([]);
  const [blueprintReady, setBlueprintReady] = useState(false);
  /** From `projects.project_rules`; drives new-task blueprint resolution. */
  const [allowedBlueprintIds, setAllowedBlueprintIds] = useState<string[] | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addForm] = Form.useForm<{ userId: string }>();

  const [taskOpen, setTaskOpen] = useState(false);
  const [taskCreating, setTaskCreating] = useState(false);
  const [taskForm] = Form.useForm<{
    headline: string;
    listId: string;
    assigneeUserId?: string;
    reviewerUserId?: string;
    parentTaskId?: string;
    dueOn?: string;
  }>();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsForm] = Form.useForm<{
    title: string;
    summary?: string;
    membersOnly: boolean;
    projectRulesText: string;
    /** `project_task_blueprints` — task type picker in drawer is limited to these. */
    linkedBlueprintIds: string[];
  }>();

  /** Workspace blueprints for Project settings → Task types multiselect. */
  const [workspaceTaskTypeOptions, setWorkspaceTaskTypeOptions] = useState<{ value: string; label: string }[]>([]);
  /** Current `project_task_blueprints` rows for this project (refreshed in `load`). */
  const [linkedTaskTypeIds, setLinkedTaskTypeIds] = useState<string[]>([]);

  const [pageLoading, setPageLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  /** When `notFound` is true, distinguishes deleted/missing project vs wrong workspace (PD-012). */
  const [notFoundKind, setNotFoundKind] = useState<'missing' | 'wrong_workspace'>('missing');

  const quickTaskInputRef = useRef<InputRef | null>(null);
  const detailTab = useMemo((): ProjectDetailTab => {
    const raw = searchParams.get('view');
    return isProjectDetailView(raw) ? raw : 'table';
  }, [searchParams]);

  const setDetailTabSynced = useCallback(
    (tab: ProjectDetailTab) => {
      setSearchParams(
        (prev) => {
          const n = new URLSearchParams(prev);
          if (tab === 'table') {
            n.delete('view');
          } else {
            n.set('view', tab);
          }
          return n;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const taskRightContentRef = useRef<HTMLDivElement | null>(null);
  const standaloneTabsRef = useRef<HTMLDivElement | null>(null);

  const [taskSectionRailOpen, setTaskSectionRailOpen] = useState(true);

  const setTaskQuerySynced = useCallback(
    (taskId: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (!taskId) next.delete('task');
          else next.set('task', taskId);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const openTaskFromProject = useCallback(
    (taskId: string | null) => {
      openTask(taskId);
      setTaskQuerySynced(taskId);
    },
    [openTask, setTaskQuerySynced],
  );

  const blurQuickTaskInput = useCallback(() => {
    quickTaskInputRef.current?.blur?.();
  }, []);

  /** PD-238: blur quick-add before opening a task; ignore 2nd click of a double-click so quick-add never “inherits” stray Enter. */
  const openTaskFromTitleClick = useCallback(
    (e: MouseEvent, taskId: string) => {
      if (e.detail >= 2) {
        e.preventDefault();
        return;
      }
      openTaskFromProject(taskId);
    },
    [openTaskFromProject],
  );

  const load = useCallback(async () => {
    if (!projectId) return;
    setPageLoading(true);
    setNotFound(false);
    setNotFoundKind('missing');

    type LoadedProject = {
      id: string;
      title: string;
      summary: string | null;
      workspace_id: string;
      primary_responsible_user_id: string | null;
      is_members_only?: boolean;
      project_rules?: Record<string, unknown> | null;
    };

    let proj: LoadedProject | null = null;
    {
      const { data, error: pErr } = await supabase
        .from('projects')
        .select('id, title, summary, workspace_id, primary_responsible_user_id, is_members_only, project_rules')
        .eq('id', projectId)
        .is('deleted_at', null)
        .maybeSingle();
      if (!pErr && data) proj = data as LoadedProject;
      else if (pErr?.message?.includes('project_rules')) {
        const { data: d2, error: e2 } = await supabase
          .from('projects')
          .select('id, title, summary, workspace_id, primary_responsible_user_id, is_members_only')
          .eq('id', projectId)
          .is('deleted_at', null)
          .maybeSingle();
        if (!e2 && d2) proj = { ...(d2 as Omit<LoadedProject, 'project_rules'>), project_rules: {} };
      }
    }

    if (!proj) {
      setNotFound(true);
      setPageLoading(false);
      return;
    }

    setProjectTitle(proj.title);
    setProjectSummary(proj.summary ?? null);
    setProjWorkspaceId(proj.workspace_id);
    setPrimaryResponsible(proj.primary_responsible_user_id ?? null);
    const pr = proj as {
      is_members_only?: boolean;
      project_rules?: Record<string, unknown> | null;
    };
    setMembersOnlyProject(Boolean(pr.is_members_only));
    try {
      setProjectRulesText(JSON.stringify(pr.project_rules ?? {}, null, 2));
    } catch {
      setProjectRulesText('{}');
    }
    const allowedBp = parseAllowedTaskBlueprintIds(pr.project_rules ?? null);
    setAllowedBlueprintIds(allowedBp);

    if (proj.workspace_id !== workspaceId) {
      message.error('This project belongs to another workspace.');
      setNotFoundKind('wrong_workspace');
      setNotFound(true);
      setPageLoading(false);
      return;
    }

    const { data: grantRows, error: gErr } = await supabase
      .from('project_access_grants')
      .select('id, granted_user_id, access_level')
      .eq('project_id', projectId);

    if (gErr) {
      message.error(toErrorMessage(gErr, 'Could not load project access.'));
      setPageLoading(false);
      return;
    }

    const gs = (grantRows ?? []) as GrantRow[];
    setGrants(gs);

    const { data: memRows, error: mErr } = await supabase
      .from('workspace_memberships')
      .select('member_user_id, access_role')
      .eq('workspace_id', proj.workspace_id);

    if (mErr) {
      message.error(toErrorMessage(mErr, 'Could not load workspace members.'));
      setPageLoading(false);
      return;
    }

    const ms = (memRows ?? []) as MemberRow[];
    setMemberships(ms);

    const ids = [...new Set([...gs.map((g) => g.granted_user_id), ...ms.map((m) => m.member_user_id)])];
    const pmap = await fetchProfilesMap(ids);
    setProfileMap(pmap);

    const { data: listRows } = await supabase
      .from('project_lists')
      .select('id, title, is_default')
      .eq('project_id', projectId)
      .is('deleted_at', null)
      .order('sort_order', { ascending: true });
    setLists((listRows ?? []) as ListRow[]);

    const [{ data: ptpData }, { data: tbData }] = await Promise.all([
      supabase.from('project_task_blueprints').select('blueprint_id').eq('project_id', projectId),
      supabase
        .from('task_blueprints')
        .select('id, title, internal_code')
        .eq('workspace_id', proj.workspace_id)
        .is('retired_at', null)
        .order('title', { ascending: true }),
    ]);
    setLinkedTaskTypeIds((ptpData ?? []).map((r) => r.blueprint_id as string).filter(Boolean));
    setWorkspaceTaskTypeOptions(
      (tbData ?? []).map((b) => ({
        value: b.id as string,
        label: (b.title as string)?.trim() || (b.internal_code as string) || 'Task',
      })),
    );

    const bp = await pickTaskBlueprintOpenState(projectId, allowedBp);
    setBlueprintReady(!!bp);

    if (bp) {
      const { data: states } = await supabase
        .from('task_workflow_status')
        .select('id, display_label')
        .eq('blueprint_id', bp.blueprintId)
        .order('list_position', { ascending: true });
      const st = (states ?? []) as { id: string; display_label: string }[];
      setStateLabels(new Map(st.map((s) => [s.id, s.display_label])));
      setStateOrder(st.map((s) => s.id));

      const { data: taskRows, error: tErr } = await supabase
        .from('tasks')
        .select(
          'id, headline, list_id, parent_task_id, assignee_user_id, reviewer_user_id, workflow_state_id, due_on',
        )
        .eq('project_id', projectId)
        .is('deleted_at', null)
        .order('list_position', { ascending: true });

      if (tErr) message.error(toErrorMessage(tErr, 'Could not load tasks.'));
      else setTasks((taskRows ?? []) as TaskRow[]);

      const assignees = (taskRows ?? [])
        .map((t) => [t.assignee_user_id, t.reviewer_user_id])
        .flat()
        .filter((x): x is string => !!x);
      if (assignees.length) {
        const extra = await fetchProfilesMap(assignees);
        setProfileMap((prev) => new Map([...prev, ...extra]));
      }
    } else {
      setTasks([]);
      setStateLabels(new Map());
      setStateOrder([]);
    }

    {
      const query = supabase
        .from('projects')
        .select('id, title')
        .eq('workspace_id', proj.workspace_id)
        .is('deleted_at', null)
        .limit(12);
      let rows: { id: string; title: string }[] | null = null;
      const { data: r1, error: e1 } = await query.order('updated_at', { ascending: false });
      if (!e1) rows = (r1 ?? []) as { id: string; title: string }[];
      else {
        const { data: r2 } = await supabase
          .from('projects')
          .select('id, title')
          .eq('workspace_id', proj.workspace_id)
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .limit(12);
        rows = (r2 ?? []) as { id: string; title: string }[];
      }
      setRecentProjects(rows ?? []);
    }

    setPageLoading(false);
  }, [projectId, workspaceId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    taskRightContentRef.current?.scrollTo(0, 0);
    standaloneTabsRef.current?.scrollTo(0, 0);
  }, [detailTab, projectId]);

  useEffect(() => {
    if (!projectId || pageLoading || notFound) return;
    const taskInQuery = searchParams.get('task');
    if (taskInQuery && taskInQuery !== openTaskId) {
      openTask(taskInQuery);
      return;
    }
    if (!taskInQuery && openTaskId) {
      openTask(null);
    }
  }, [projectId, pageLoading, notFound, searchParams, openTaskId, openTask]);

  useEffect(() => {
    if (!projectId || pageLoading || notFound) return;
    const taskInQuery = searchParams.get('task');
    if (openTaskId && taskInQuery !== openTaskId) {
      setTaskQuerySynced(openTaskId);
      return;
    }
    if (!openTaskId && taskInQuery) {
      setTaskQuerySynced(null);
    }
  }, [projectId, pageLoading, notFound, searchParams, openTaskId, setTaskQuerySynced]);

  const grantedSet = new Set(grants.map((g) => g.granted_user_id));
  const addCandidates = memberships.filter((m) => !grantedSet.has(m.member_user_id));

  const filteredTasks = useMemo(() => {
    if (listFilter === 'all') return tasks;
    return tasks.filter((t) => t.list_id === listFilter);
  }, [tasks, listFilter]);

  const doneStateId = stateOrder.length > 0 ? stateOrder[stateOrder.length - 1]! : null;

  const listStats = useMemo(() => {
    const m = new Map<string, { total: number; done: number }>();
    for (const l of lists) m.set(l.id, { total: 0, done: 0 });
    for (const t of tasks) {
      const s = m.get(t.list_id);
      if (!s) continue;
      s.total += 1;
      if (doneStateId && t.workflow_state_id === doneStateId) s.done += 1;
    }
    return m;
  }, [tasks, lists, doneStateId]);

  const allTaskStats = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const t of tasks) {
      total += 1;
      if (doneStateId && t.workflow_state_id === doneStateId) done += 1;
    }
    return { total, done };
  }, [tasks, doneStateId]);

  const filteredTasksForView = useMemo(() => {
    const q = taskSearch.trim().toLowerCase();
    const searched = !q ? filteredTasks : filteredTasks.filter((t) => t.headline.toLowerCase().includes(q));
    return searched.filter((t) => {
      if (stateFilterValues.length) {
        const sid = t.workflow_state_id ?? '__none__';
        if (!stateFilterValues.includes(sid)) return false;
      }
      if (!overdueOnly) return true;
      return Boolean(formatOverdue(t.due_on));
    });
  }, [filteredTasks, overdueOnly, stateFilterValues, taskSearch]);

  const projectDetailDataTableColumns = useMemo((): DataTableColumn<TaskRow>[] => {
    return [
      {
        id: 'headline',
        label: 'Task title',
        stopRowPress: true,
        minWidth: 160,
        getSortValue: (row) => row.headline.toLowerCase(),
        getValue: (row) => (
          <Tooltip title={row.headline}>
            <Button
              type="link"
              className="px-0 aimlink-project-detail-table-title-link"
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                blurQuickTaskInput();
              }}
              onClick={(e) => openTaskFromTitleClick(e, row.id)}
            >
              {row.headline}
            </Button>
          </Tooltip>
        ),
      },
      {
        id: 'assignee',
        label: 'Assignee',
        getSortValue: (row) =>
          row.assignee_user_id
            ? displayName(profileMap, row.assignee_user_id).toLowerCase()
            : '\uffff',
        getValue: (row) =>
          row.assignee_user_id ? (
            displayName(profileMap, row.assignee_user_id)
          ) : (
            <span className="text-neutral-400">—</span>
          ),
      },
      {
        id: 'reviewer',
        label: 'Reviewer',
        getSortValue: (row) =>
          row.reviewer_user_id
            ? displayName(profileMap, row.reviewer_user_id).toLowerCase()
            : '\uffff',
        getValue: (row) =>
          row.reviewer_user_id ? (
            displayName(profileMap, row.reviewer_user_id)
          ) : (
            <span className="text-neutral-400">—</span>
          ),
      },
      {
        id: 'status',
        label: 'Status',
        minWidth: 88,
        getSortValue: (row) =>
          row.workflow_state_id
            ? (stateLabels.get(row.workflow_state_id) ?? row.workflow_state_id).toLowerCase()
            : '\uffff',
        getValue: (row) => {
          const label = row.workflow_state_id ? (stateLabels.get(row.workflow_state_id) ?? row.workflow_state_id) : '—';
          const low = label.toLowerCase();
          const tone =
            low.includes('plan')
              ? 'aimlink-project-detail-state-chip--planning'
              : low.includes('do') || low.includes('progress') || low.includes('active')
                ? 'aimlink-project-detail-state-chip--doing'
                : low.includes('check') || low.includes('review') || low.includes('verify')
                  ? 'aimlink-project-detail-state-chip--checking'
                  : low.includes('archiv') || low.includes('done') || low.includes('complete') || low.includes('closed')
                    ? 'aimlink-project-detail-state-chip--archived'
                    : 'aimlink-project-detail-state-chip--planning';
          const chipClass = label === '—' ? 'aimlink-project-detail-state-chip aimlink-project-detail-state-chip--empty' : `aimlink-project-detail-state-chip ${tone}`;
          return <span className={chipClass} title={label}>{label}</span>;
        },
      },
      {
        id: 'due',
        label: 'Deadline',
        minWidth: 120,
        getSortValue: (row) => row.due_on ?? '',
        getValue: (row) => formatDueCell(row.due_on),
      },
    ];
  }, [blurQuickTaskInput, openTaskFromTitleClick, profileMap, stateLabels]);

  const sortedTasksForView = useMemo(() => {
    const col = projectDetailDataTableColumns.find((c) => c.id === tableSortKey);
    const mul = tableSortDir === 'asc' ? 1 : -1;
    const rows = [...filteredTasksForView];
    if (!col?.getSortValue) return rows;
    rows.sort((a, b) => {
      const va = col.getSortValue!(a);
      const vb = col.getSortValue!(b);
      return compareDataTableSortValues(va, vb, mul);
    });
    return rows;
  }, [filteredTasksForView, projectDetailDataTableColumns, tableSortDir, tableSortKey]);

  const groupedTableRows = useMemo(() => {
    if (tableGroupBy === 'none') return [] as { key: string; label: string; rows: TaskRow[] }[];
    const groups = new Map<string, { label: string; rows: TaskRow[] }>();
    for (const row of sortedTasksForView) {
      let key = '';
      let label = '';
      if (tableGroupBy === 'section') {
        const section = lists.find((l) => l.id === row.list_id);
        key = section?.id ?? '__none__';
        label = section?.title ?? 'No section';
      } else if (tableGroupBy === 'assignee') {
        key = row.assignee_user_id ?? '__none__';
        label = row.assignee_user_id ? displayName(profileMap, row.assignee_user_id) : 'Unassigned';
      } else if (tableGroupBy === 'reviewer') {
        key = row.reviewer_user_id ?? '__none__';
        label = row.reviewer_user_id ? displayName(profileMap, row.reviewer_user_id) : 'No Reviewer';
      } else if (tableGroupBy === 'state') {
        key = row.workflow_state_id ?? '__none__';
        label = row.workflow_state_id ? (stateLabels.get(row.workflow_state_id) ?? row.workflow_state_id) : 'No status';
      }
      const existing = groups.get(key);
      if (existing) existing.rows.push(row);
      else groups.set(key, { label, rows: [row] });
    }
    return [...groups.entries()].map(([key, value]) => ({ key, label: value.label, rows: value.rows }));
  }, [lists, profileMap, sortedTasksForView, stateLabels, tableGroupBy]);

  const savePrimaryResponsible = async (userId: string | null) => {
    if (!projectId) return;
    if (userId && !grantedSet.has(userId)) {
      message.error('Project Manager must be a project participant.');
      return;
    }
    const { error } = await supabase
      .from('projects')
      .update({ primary_responsible_user_id: userId })
      .eq('id', projectId);
    if (error) {
      message.error(toErrorMessage(error, 'Could not update Project Manager.'));
      await load();
      return;
    }
    setPrimaryResponsible(userId);
    message.success('Project Manager updated.');
  };

  const onAddParticipant = async () => {
    if (!projectId || !projWorkspaceId) return;
    try {
      const v = await addForm.validateFields();
      setAdding(true);
      const { error } = await supabase.from('project_access_grants').insert({
        project_id: projectId,
        workspace_id: projWorkspaceId,
        granted_user_id: v.userId,
        access_level: 'project_member',
      });
      if (error) throw error;
      message.success('Participant added.');
      setAddOpen(false);
      addForm.resetFields();
      await load();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not add participant.'));
    } finally {
      setAdding(false);
    }
  };

  const openCreateSection = () => {
    sectionForm.setFieldsValue({ title: '' });
    setSectionEditingListId(null);
    setSectionEditorMode('create');
    setSectionEditorOpen(true);
  };

  const openRenameSection = (listId: string, title: string) => {
    sectionForm.setFieldsValue({ title });
    setSectionEditingListId(listId);
    setSectionEditorMode('rename');
    setSectionEditorOpen(true);
  };

  const submitSectionEditor = async () => {
    if (!projectId || !projWorkspaceId) return;
    try {
      const values = await sectionForm.validateFields();
      const title = values.title.trim();
      if (!title) return;
      setSectionSaving(true);
      if (sectionEditorMode === 'create') {
        const maxSortOrder = Math.max(0, lists.length - 1);
        const { data, error } = await supabase
          .from('project_lists')
          .insert({
            workspace_id: projWorkspaceId,
            project_id: projectId,
            title,
            sort_order: maxSortOrder + 1,
            is_default: false,
          })
          .select('id, title, is_default')
          .single();
        if (error) throw error;
        if (data?.id) {
          const createdList: ListRow = {
            id: data.id,
            title: data.title ?? title,
            is_default: Boolean(data.is_default),
          };
          setLists((prev) => [...prev, createdList]);
          setListFilter(data.id);
        }
        message.success('Section created.');
        setSectionEditorOpen(false);
        sectionForm.resetFields();
        return;
      } else if (sectionEditingListId) {
        const { error } = await supabase
          .from('project_lists')
          .update({ title })
          .eq('id', sectionEditingListId)
          .eq('project_id', projectId);
        if (error) throw error;
        setLists((prev) => prev.map((item) => (item.id === sectionEditingListId ? { ...item, title } : item)));
        message.success('Section renamed.');
      }
      setSectionEditorOpen(false);
      sectionForm.resetFields();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not save section.'));
    } finally {
      setSectionSaving(false);
    }
  };

  const deleteSectionWithTasks = (listId: string, title: string) => {
    if (!projectId) return;
    Modal.confirm({
      title: `Delete section "${title}"?`,
      content: 'All tasks in this section will also be deleted.',
      okText: 'Delete',
      okType: 'danger',
      cancelText: 'Cancel',
      onOk: async () => {
        if (lists.length <= 1) {
          message.warning('At least one section is required.');
          return;
        }
        try {
          const deletedAt = new Date().toISOString();
          const { error: taskDeleteError } = await supabase
            .from('tasks')
            .update({
              deleted_at: deletedAt,
              deleted_by_user_id: session.user.id,
            })
            .eq('project_id', projectId)
            .eq('list_id', listId)
            .is('deleted_at', null);
          if (taskDeleteError) throw taskDeleteError;

          const deletedList = lists.find((item) => item.id === listId) ?? null;
          const fallbackDefaultList = lists.find((item) => item.id !== listId);

          const { error: listDeleteError } = await supabase
            .from('project_lists')
            .update({
              deleted_at: deletedAt,
              deleted_by_user_id: session.user.id,
            })
            .eq('id', listId)
            .eq('project_id', projectId);
          if (listDeleteError) throw listDeleteError;

          if (deletedList?.is_default && fallbackDefaultList) {
            await supabase
              .from('project_lists')
              .update({ is_default: true })
              .eq('id', fallbackDefaultList.id)
              .eq('project_id', projectId);
          }
          if (listFilter === listId) setListFilter('all');
          message.success('Section and related tasks deleted.');
          await load();
        } catch (e) {
          message.error(toErrorMessage(e, 'Could not delete section.'));
        }
      },
    });
  };

  const onCreateTask = async () => {
    if (!projectId || !projWorkspaceId) return;
    try {
      const v = await taskForm.validateFields();
      const bp = await pickTaskBlueprintOpenState(projectId, allowedBlueprintIds);
      if (!bp) {
        message.error('Task blueprint is not available for this project.');
        return;
      }
      if (v.assigneeUserId && !grantedSet.has(v.assigneeUserId)) {
        message.error('Assignee must be a project participant.');
        return;
      }
      if (v.reviewerUserId && !grantedSet.has(v.reviewerUserId)) {
        message.error('Reviewer must be a project participant.');
        return;
      }
      setTaskCreating(true);
      const created = await createWorkTask({
        workspaceId: projWorkspaceId,
        projectId,
        blueprintId: bp.blueprintId,
        openStateId: bp.openStateId,
        listId: v.listId,
        headline: v.headline,
        createdByUserId: session.user.id,
        assigneeUserId: v.assigneeUserId ?? null,
        reviewerUserId: v.reviewerUserId ?? null,
        parentTaskId: v.parentTaskId ?? null,
        dueOn: v.dueOn?.trim() || null,
      });
      setTasks((prev) => [...prev, created as TaskRow]);
      const extraIds = [created.assignee_user_id, created.reviewer_user_id].filter((x): x is string => Boolean(x));
      if (extraIds.length) {
        const extra = await fetchProfilesMap(extraIds);
        setProfileMap((prev) => new Map([...prev, ...extra]));
      }
      if (listFilter !== 'all' && listFilter !== v.listId) {
        setListFilter(v.listId);
      }
      message.success('Task created.');
      setTaskOpen(false);
      taskForm.resetFields();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not create task.'));
    } finally {
      setTaskCreating(false);
    }
  };

  const saveProjectSettings = async () => {
    if (!projectId) return;
    try {
      const v = await settingsForm.validateFields();
      let rules: Record<string, unknown> = {};
      const raw = v.projectRulesText?.trim();
      if (raw) {
        try {
          rules = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          message.error('Project rules must be valid JSON.');
          return;
        }
      }

      const nextLinked = (v.linkedBlueprintIds ?? []).filter(Boolean) as string[];
      if (!nextLinked.length) {
        message.error('Select at least one task type for this project.');
        return;
      }

      const { data: taskBpRows, error: tbErr } = await supabase
        .from('tasks')
        .select('blueprint_id')
        .eq('project_id', projectId)
        .is('deleted_at', null);
      if (tbErr) throw tbErr;
      const inUse = new Set((taskBpRows ?? []).map((t) => t.blueprint_id as string).filter(Boolean));
      for (const bid of inUse) {
        if (!nextLinked.includes(bid)) {
          message.error(
            'Cannot remove a task type that is still used by one or more tasks. Reassign those tasks first.',
          );
          return;
        }
      }

      const { data: existingLinks, error: linkReadErr } = await supabase
        .from('project_task_blueprints')
        .select('blueprint_id')
        .eq('project_id', projectId);
      if (linkReadErr) throw linkReadErr;
      const current = new Set((existingLinks ?? []).map((r) => r.blueprint_id as string).filter(Boolean));
      const next = new Set(nextLinked);
      for (const bid of current) {
        if (!next.has(bid)) {
          const { error: delErr } = await supabase
            .from('project_task_blueprints')
            .delete()
            .eq('project_id', projectId)
            .eq('blueprint_id', bid);
          if (delErr) throw delErr;
        }
      }
      for (const bid of next) {
        if (!current.has(bid)) {
          const { error: insErr } = await supabase.from('project_task_blueprints').insert({
            project_id: projectId,
            blueprint_id: bid,
          });
          if (insErr) throw insErr;
        }
      }

      const { error } = await supabase
        .from('projects')
        .update({
          title: v.title.trim(),
          summary: v.summary?.trim() || null,
          is_members_only: v.membersOnly,
          project_rules: rules,
        })
        .eq('id', projectId);
      if (error) throw error;
      setProjectTitle(v.title.trim());
      setProjectSummary(v.summary?.trim() || null);
      setMembersOnlyProject(v.membersOnly);
      setProjectRulesText(JSON.stringify(rules, null, 2));
      setLinkedTaskTypeIds(nextLinked);
      message.success('Project updated.');
      setSettingsOpen(false);
      await load();
    } catch (e) {
      if (e && typeof e === 'object' && 'errorFields' in e) return;
      message.error(toErrorMessage(e, 'Could not save project settings.'));
    }
  };

  const mindTreeData = useMemo((): DataNode[] => {
    const byParent = new Map<string | null, TaskRow[]>();
    for (const t of filteredTasksForView) {
      const k = t.parent_task_id;
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k)!.push(t);
    }
    const build = (parent: string | null): DataNode[] =>
      (byParent.get(parent) ?? []).map((t) => ({
        title: t.headline,
        key: t.id,
        children: build(t.id).length ? build(t.id) : undefined,
      }));
    return build(null);
  }, [filteredTasksForView]);

  const participantOptions = grants.map((g) => ({
    value: g.granted_user_id,
    label: displayName(profileMap, g.granted_user_id),
  }));

  const addOptions = addCandidates.map((m) => ({
    value: m.member_user_id,
    label: displayName(profileMap, m.member_user_id),
  }));

  const listOptions = lists.map((l) => ({ value: l.id, label: l.title }));

  const openNewTaskModal = async () => {
    const defList =
      lists.find((l) => l.is_default)?.id ?? lists[0]?.id ?? (await getDefaultListId(projectId!)) ?? '';
    taskForm.setFieldsValue({
      listId: defList,
      headline: '',
      assigneeUserId: undefined,
      reviewerUserId: undefined,
      parentTaskId: undefined,
      dueOn: undefined,
    });
    setTaskOpen(true);
  };

  if (!projectId) {
    return <Text type="danger">Invalid project.</Text>;
  }

  if (pageLoading) {
    return (
      <div
        className="aimlink-web-page aimlink-project-detail--loading"
        aria-busy="true"
        aria-live="polite"
      >
        <Spin size="large" tip="Loading project…" />
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="aimlink-web-page aimlink-project-detail--denied">
        <Text type="danger">
          {notFoundKind === 'wrong_workspace'
            ? 'This project belongs to another workspace. Switch workspace in the header, then open the project again.'
            : 'Project not found, or you do not have access.'}
        </Text>
        <div className="mt-4">
          <Link to="/app/projects" className="aimlink-web-page-head__back aimlink-project-detail-back-link">
            ← Back to projects
          </Link>
        </div>
      </div>
    );
  }

  const showDisplayShell = detailTab === 'table';
  const showSectionSidebar = detailTab === 'table';
  const showTaskOperateShell = detailTab === 'table';
  const recentProjectMenu = (
    <Menu
      onClick={({ key }) => {
        const nextProjectId = String(key);
        if (!nextProjectId || nextProjectId === projectId) return;
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('task');
        const queryString = nextParams.toString();
        navigate(`/app/projects/${nextProjectId}${queryString ? `?${queryString}` : ''}`);
      }}
    >
      {recentProjects.length === 0 ? <Menu.Item disabled key="__empty">No recent projects</Menu.Item> : null}
      {recentProjects.map((p) => (
        <Menu.Item key={p.id} disabled={p.id === projectId}>
          {p.title}
        </Menu.Item>
      ))}
    </Menu>
  );

  const taskSidebar = showSectionSidebar ? (
    <div
      className={cn(
        'aimlink-drawer',
        'aimlink-drawer-static',
        'aimlink-project-details-task-drawer',
        !taskSectionRailOpen && 'aimlink-drawer-hidden',
      )}
      aria-label="Task sections"
    >
      <button
        type="button"
        className="aimlink-drawer-collapse"
        onClick={() => setTaskSectionRailOpen((v) => !v)}
        title={taskSectionRailOpen ? 'Collapse section sidebar' : 'Expand section sidebar'}
        aria-expanded={taskSectionRailOpen}
      >
        <span className="aimlink-drawer-collapse-icon" aria-hidden>
          ‹
        </span>
      </button>
      <div className="aimlink-drawer-static-panel">
        <div className="aimlink-project-left">
          <nav className="aimlink-sidebar" aria-label="Task section views">
            <div className="aimlink-project-details-task-drawer-title aimlink-project-details-task-drawer-title--with-action">
              <span>Sections</span>
              <Button
                type="text"
                size="small"
                icon={<PlusOutlined />}
                className="aimlink-project-details-task-drawer-add"
                onClick={openCreateSection}
              >
                Section
              </Button>
            </div>
            <ul className="aimlink-sidebar-wrapper aimlink-project-details-task-invlist">
              <li className={cn('aimlink-sidebar-menu', listFilter === 'all' && 'aimlink-sidebar-menu-selected')}>
                <div
                  className="aimlink-sidebar-menu-wrapper"
                  role="button"
                  tabIndex={0}
                  onClick={() => setListFilter('all')}
                  onKeyDown={(ev) => {
                    if (ev.key === 'Enter' || ev.key === ' ') {
                      ev.preventDefault();
                      setListFilter('all');
                    }
                  }}
                >
                  <div className="aimlink-sidebar-menu-title aimlink-ellipsis">All sections</div>
                  <div className="aimlink-sidebar-menu-txt aimlink-sidebar-menu-badge">
                    {allTaskStats.done}/{allTaskStats.total}
                  </div>
                </div>
              </li>
              {lists.map((l) => {
                const st = listStats.get(l.id) ?? { total: 0, done: 0 };
                return (
                  <li
                    key={l.id}
                    className={cn('aimlink-sidebar-menu', listFilter === l.id && 'aimlink-sidebar-menu-selected')}
                  >
                    <div
                      className="aimlink-sidebar-menu-wrapper"
                      role="button"
                      tabIndex={0}
                      onClick={() => setListFilter(l.id)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter' || ev.key === ' ') {
                          ev.preventDefault();
                          setListFilter(l.id);
                        }
                      }}
                    >
                      <div className="aimlink-sidebar-menu-title aimlink-ellipsis">{l.title}</div>
                      <div className="aimlink-sidebar-menu-txt">
                        <span className="aimlink-sidebar-menu-badge">
                          {st.done}/{st.total}
                        </span>
                        <Dropdown
                          trigger={['click']}
                          placement="bottomRight"
                          getPopupContainer={getProjectDetailPopupContainer}
                          overlay={
                            <Menu>
                              <Menu.Item
                                key={`rename-${l.id}`}
                                icon={<EditOutlined />}
                                onClick={({ domEvent }) => {
                                  domEvent.stopPropagation();
                                  openRenameSection(l.id, l.title);
                                }}
                              >
                                Rename section
                              </Menu.Item>
                              <Menu.Item
                                key={`delete-${l.id}`}
                                icon={<DeleteOutlined />}
                                danger
                                onClick={({ domEvent }) => {
                                  domEvent.stopPropagation();
                                  deleteSectionWithTasks(l.id, l.title);
                                }}
                              >
                                Delete section
                              </Menu.Item>
                            </Menu>
                          }
                        >
                          <Button
                            type="text"
                            size="small"
                            className="aimlink-project-details-task-section-more"
                            icon={<MoreOutlined />}
                            onClick={(e) => e.stopPropagation()}
                          />
                        </Dropdown>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </div>
    </div>
  ) : null;

  const projectTaskToolbarUnified = showTaskOperateShell ? (
    <div className="aimlink-project-detail-task-toolbar-unified" role="toolbar" aria-label="Task table controls">
      <div className="aimlink-project-detail-task-toolbar-unified__main">
        <Dropdown
          overlay={
            <Menu
              selectedKeys={[tableGroupBy]}
              onClick={({ key }) => setTableGroupBy(key as TableGroupBy)}
            >
              {PROJECT_DETAIL_TABLE_GROUP_OPTIONS.map((opt) => (
                <Menu.Item key={opt.value}>{opt.label}</Menu.Item>
              ))}
            </Menu>
          }
          trigger={['click']}
          getPopupContainer={getProjectDetailPopupContainer}
        >
          <Button
            size="small"
            type="default"
            className="aimlink-project-detail-task-toolbar-unified__compact-btn"
            aria-label="Group tasks by"
            icon={<GroupOutlined className="aimlink-project-detail-toolbar-accent-icon" aria-hidden />}
          >
            <span className="aimlink-project-detail-task-toolbar-unified__btn-tag">
              {PROJECT_DETAIL_TABLE_GROUP_OPTIONS.find((opt) => opt.value === tableGroupBy)?.label ?? 'Group'}
            </span>
            <CaretDownOutlined className="aimlink-project-detail-task-toolbar-unified__btn-chevron" aria-hidden />
          </Button>
        </Dropdown>
        <Button
          size="small"
          type="default"
          className="aimlink-project-detail-task-toolbar-unified__compact-btn"
          icon={<SortAscendingOutlined className="aimlink-project-detail-toolbar-accent-icon" aria-hidden />}
          disabled
          title="Coming soon — sort order and multi-column sorting"
        >
          <span className="aimlink-project-detail-task-toolbar-unified__btn-tag">Sort</span>
          <CaretDownOutlined className="aimlink-project-detail-task-toolbar-unified__btn-chevron" aria-hidden />
        </Button>
        <Popover
          trigger="click"
          visible={tableFilterPopoverOpen}
          onVisibleChange={setTableFilterPopoverOpen}
          placement="bottomLeft"
          getPopupContainer={getProjectDetailPopupContainer}
          content={
            <div className="aimlink-project-detail-filter-popover">
              <div className="aimlink-project-detail-filter-popover__title">Filter</div>
              <div className="aimlink-project-detail-filter-popover__row">
                <span>Status</span>
                <Select<string[]>
                  mode="multiple"
                  size="small"
                  allowClear
                  value={stateFilterValues}
                  className="aimlink-project-detail-filter-popover__select"
                  onChange={setStateFilterValues}
                  options={[
                    { value: '__none__', label: 'No status' },
                    ...stateOrder.map((sid) => ({ value: sid, label: stateLabels.get(sid) ?? sid })),
                  ]}
                />
              </div>
              <div className="aimlink-project-detail-filter-popover__row">
                <span>Overdue only</span>
                <Switch size="small" checked={overdueOnly} onChange={setOverdueOnly} />
              </div>
            </div>
          }
        >
          <Button
            size="small"
            type="default"
            className="aimlink-project-detail-task-toolbar-unified__compact-btn"
            aria-label="Filter tasks"
            icon={<FilterOutlined className="aimlink-project-detail-toolbar-accent-icon" aria-hidden />}
          >
            <span className="aimlink-project-detail-task-toolbar-unified__btn-tag">Filter</span>
            <CaretDownOutlined className="aimlink-project-detail-task-toolbar-unified__btn-chevron" aria-hidden />
          </Button>
        </Popover>
        <div className="aimlink-project-detail-toolbar-search-wrap">
          <Input
            allowClear
            prefix={<SearchOutlined className="aimlink-project-detail-toolbar-search-icon" aria-hidden />}
            placeholder="Search tasks…"
            value={taskSearch}
            onChange={(e) => setTaskSearch(e.target.value)}
            className="aimlink-project-detail-toolbar-search-input"
            aria-label="Search task titles in current list"
          />
        </div>
        <Dropdown
          overlay={
            <Menu>
              <Menu.Item key="batch" disabled>
                Batch edit selected tasks
              </Menu.Item>
              <Menu.Item key="import" disabled>
                Import tasks
              </Menu.Item>
              <Menu.Item key="export" disabled>
                Export tasks
              </Menu.Item>
            </Menu>
          }
          trigger={['click']}
          getPopupContainer={getProjectDetailPopupContainer}
        >
          <Button
            size="small"
            type="default"
            className="aimlink-project-detail-task-toolbar-unified__compact-btn"
            aria-label="More task actions"
            icon={<MoreOutlined className="aimlink-project-detail-toolbar-accent-icon" aria-hidden />}
          >
            <span className="aimlink-project-detail-task-toolbar-unified__btn-tag">More</span>
            <CaretDownOutlined className="aimlink-project-detail-task-toolbar-unified__btn-chevron" aria-hidden />
          </Button>
        </Dropdown>
      </div>
      <Button
        type="primary"
        size="small"
        aria-label="Create new task"
        className="aimlink-project-detail-task-toolbar-unified__new-task"
        onClick={() => void openNewTaskModal()}
        disabled={!blueprintReady || !lists.length}
      >
        New task
      </Button>
    </div>
  ) : null;

  const detailTabs = (
    <Tabs
      activeKey={detailTab}
      onChange={(k) => setDetailTabSynced(k as ProjectDetailTab)}
      renderTabBar={() => <></>}
    >
        <TabPane tab="Table view" key="table">
          <div className="aimlink-project-detail-table-pane">
            {tableGroupBy !== 'none' && groupedTableRows.length === 0 ? (
              <div className="aimlink-project-detail-table-empty">No tasks match the current filters.</div>
            ) : (
              <div className="aimlink-project-detail-data-table-wrap">
              <DataTable<TaskRow>
                columns={projectDetailDataTableColumns}
                data={tableGroupBy === 'none' ? sortedTasksForView : undefined}
                sections={
                  tableGroupBy !== 'none' && groupedTableRows.length > 0
                    ? groupedTableRows.map((group) => ({
                        title: group.label,
                        data: group.rows,
                        count: group.rows.length,
                        countLabel: 'tasks',
                      }))
                    : undefined
                }
                keyExtractor={(row) => row.id}
                onRowPress={(row) => {
                  blurQuickTaskInput();
                  openTaskFromProject(row.id);
                }}
                sortKey={tableSortKey}
                sortDirection={tableSortDir}
                onSort={(columnId, direction) => {
                  setTableSortKey(columnId);
                  setTableSortDir(direction);
                }}
                emptyMessage="No data."
                selectable={false}
              />
              </div>
            )}
          </div>
        </TabPane>
        <TabPane tab="WBS map" key="mind">
          <Card size="small" className="aimlink-project-detail-mind-card">
            {mindTreeData.length === 0 ? (
              <Text type="secondary">No root tasks in this filter.</Text>
            ) : (
              <Tree
                className="aimlink-project-detail-mind-tree"
                showLine
                defaultExpandAll
                treeData={mindTreeData}
                onSelect={(keys) => {
                  if (!keys[0]) return;
                  blurQuickTaskInput();
                  openTaskFromProject(String(keys[0]));
                }}
              />
            )}
          </Card>
        </TabPane>
      </Tabs>
  );

  return (
    <div
      className={cn(
        'aimlink-web-page',
        'aimlink-project-detail',
        showDisplayShell && 'aimlink-project-detail--task-shell',
      )}
    >
      <div className="aimlink-project-detail-topbar">
        <div className="aimlink-project-detail-topbar__row aimlink-project-detail-topbar__row--head">
          <div className="aimlink-project-detail-topbar__title-wrap">
            <div className="aimlink-project-detail-topbar__breadcrumb" aria-label="Project path">
              <span>Project</span>
              <span className="aimlink-project-detail-topbar__breadcrumb-sep">/</span>
            </div>
            <Dropdown overlay={recentProjectMenu} trigger={['click']} getPopupContainer={getProjectDetailPopupContainer}>
              <button
                type="button"
                className="aimlink-project-detail-topbar__title-trigger"
                aria-label="Switch recent project"
                title={(projectTitle ?? '').trim() || undefined}
              >
                <h1 className="aimlink-project-detail-topbar__title-text">
                  {(projectTitle ?? '').trim() ? truncateBreadcrumbSegment(projectTitle) : projectTitle}
                </h1>
                <CaretDownOutlined className="aimlink-project-detail-topbar__title-trigger-icon" aria-hidden />
              </button>
            </Dropdown>
          </div>
          <Button
            type="default"
            size="small"
            className="aimlink-project-detail-settings-btn"
            aria-label="Project settings"
            onClick={() => {
              settingsForm.setFieldsValue({
                title: projectTitle,
                summary: projectSummary ?? '',
                membersOnly: membersOnlyProject,
                projectRulesText,
                linkedBlueprintIds: linkedTaskTypeIds.length ? linkedTaskTypeIds : [],
              });
              setSettingsOpen(true);
            }}
          >
            Project settings
          </Button>
        </div>
        <div className="aimlink-project-detail-topbar__row aimlink-project-detail-topbar__row--tabs">
          <div className="aimlink-project-detail-subnav-center">
            <div className="aimlink-project-detail-subnav--scroll" role="tablist" aria-label="Project views">
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === 'table'}
                aria-current={detailTab === 'table' ? 'page' : undefined}
                className={`aimlink-project-detail-subnav__item${detailTab === 'table' ? ' is-active' : ''}`}
                onClick={() => setDetailTabSynced('table')}
              >
                Table
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === 'mind'}
                aria-current={detailTab === 'mind' ? 'page' : undefined}
                className={`aimlink-project-detail-subnav__item${detailTab === 'mind' ? ' is-active' : ''}`}
                onClick={() => setDetailTabSynced('mind')}
              >
                WBS map
              </button>
            </div>
          </div>
          {detailTab === 'mind' ? (
            <Button
              type="primary"
              size="small"
              aria-label="Create new task"
              className="aimlink-project-detail-topbar__new-task aimlink-project-detail-topbar__new-task--rail-end"
              onClick={() => void openNewTaskModal()}
              disabled={!blueprintReady || !lists.length}
            >
              New task
            </Button>
          ) : null}
        </div>
      </div>

      {showDisplayShell ? (
        <div className="aimlink-project-details-task-container">
          {showSectionSidebar ? taskSidebar : null}
          <div className="aimlink-project-details-task-right">
            <div ref={taskRightContentRef} className="aimlink-project-details-task-right-content">
              {showTaskOperateShell ? projectTaskToolbarUnified : null}
              {detailTabs}
            </div>
          </div>
        </div>
      ) : (
        <div ref={standaloneTabsRef} className="aimlink-project-details-standalone-tabs">
          {detailTabs}
        </div>
      )}

      <Modal
        title={sectionEditorMode === 'create' ? 'New section' : 'Rename section'}
        visible={sectionEditorOpen}
        onCancel={() => {
          setSectionEditorOpen(false);
          sectionForm.resetFields();
        }}
        onOk={() => void submitSectionEditor()}
        confirmLoading={sectionSaving}
        destroyOnClose
        keyboard
        maskClosable
      >
        <Form form={sectionForm} layout="vertical" className="mt-2">
          <Form.Item name="title" label="Section name" rules={[{ required: true, message: 'Required' }]}>
            <Input maxLength={120} placeholder="Section title" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Project settings"
        visible={settingsOpen}
        onOk={() => void saveProjectSettings()}
        onCancel={() => setSettingsOpen(false)}
        destroyOnClose
        keyboard
        maskClosable
      >
        <Form form={settingsForm} layout="vertical" className="mt-2">
          <Form.Item name="title" label="Title" rules={[{ required: true, message: 'Required' }]}>
            <Input />
          </Form.Item>
          <Form.Item name="summary" label="Summary">
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item
            name="membersOnly"
            label="Members-only project"
            valuePropName="checked"
            extra="When enabled, only workspace members granted access to this project can see it (not the entire workspace)."
          >
            <Switch />
          </Form.Item>
          <Form.Item
            name="linkedBlueprintIds"
            label="Task types for this project"
            rules={[
              {
                validator: async (_, value: string[] | undefined) => {
                  if (value && value.length > 0) return;
                  throw new Error('Select at least one task type');
                },
              },
            ]}
            extra="Only types selected here appear in the task drawer and can be assigned to tasks. New projects start with the default Task type; add other workspace types to allow switching. You cannot remove a type that existing tasks still use."
          >
            <Select
              mode="multiple"
              placeholder="Select task types"
              options={workspaceTaskTypeOptions}
              optionFilterProp="label"
              showSearch
              getPopupContainer={getProjectDetailPopupContainer}
              listHeight={PROJECT_DETAIL_SELECT_LIST_HEIGHT}
            />
          </Form.Item>
          <Form.Item
            name="projectRulesText"
            label="Project rules (JSON)"
            extra='Optional keys: member_scope, org_unit_scope, role_policy, allowed_task_blueprint_ids (uuid[]; when non-empty, intersects with task types above — use to temporarily tighten which linked types apply). Empty object {} is valid.'
          >
            <Input.TextArea rows={8} className="font-mono text-xs" />
          </Form.Item>
        </Form>
        <section className="aimlink-project-detail-settings-section">
          <h3>Project Manager</h3>
          <Space wrap>
            <Select
              allowClear
              placeholder="Unassigned"
              className="aimlink-project-detail-lead-select"
              style={{ minWidth: 260 }}
              value={primaryResponsible ?? undefined}
              options={participantOptions}
              onChange={(v) => void savePrimaryResponsible((v as string | undefined) ?? null)}
              disabled={participantOptions.length === 0}
              getPopupContainer={getProjectDetailPopupContainer}
              listHeight={PROJECT_DETAIL_SELECT_LIST_HEIGHT}
            />
          </Space>
        </section>
        <section className="aimlink-project-detail-settings-section">
          <div className="aimlink-project-detail-settings-section__head">
            <h3>Participants</h3>
            <Button
              type="primary"
              size="small"
              aria-label="Add project participant"
              onClick={() => setAddOpen(true)}
              disabled={addOptions.length === 0}
            >
              Add participant
            </Button>
          </div>
          {grants.length === 0 ? (
            <Text type="secondary">No participants yet. Add workspace members who should access this project.</Text>
          ) : (
            <Table<GrantRow>
              rowKey="id"
              dataSource={grants}
              pagination={false}
              size="small"
              locale={{ emptyText: 'No data.' }}
              columns={[
                {
                  title: 'User',
                  dataIndex: 'granted_user_id',
                  render: (uid: string) => displayName(profileMap, uid),
                },
                {
                  title: 'Access',
                  dataIndex: 'access_level',
                  width: 160,
                  render: (lvl: string) => projectAccessLevelLabel(lvl),
                },
              ]}
            />
          )}
        </section>
      </Modal>

      <Modal
        title="Add participant"
        visible={addOpen}
        onCancel={() => {
          setAddOpen(false);
          addForm.resetFields();
        }}
        onOk={onAddParticipant}
        confirmLoading={adding}
        destroyOnClose
        keyboard
        maskClosable
      >
        <Form form={addForm} layout="vertical" className="mt-2">
          <Form.Item name="userId" label="Workspace member" rules={[{ required: true, message: 'Required' }]}>
            <Select
              placeholder="Select user"
              options={addOptions}
              showSearch
              optionFilterProp="label"
              listHeight={PROJECT_DETAIL_SELECT_LIST_HEIGHT}
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="New task"
        visible={taskOpen}
        onCancel={() => {
          setTaskOpen(false);
          taskForm.resetFields();
        }}
        onOk={onCreateTask}
        confirmLoading={taskCreating}
        destroyOnClose
        width={560}
        keyboard
        maskClosable
      >
        <Form form={taskForm} layout="vertical" className="mt-2">
          <Form.Item name="headline" label="Title" rules={[{ required: true, message: 'Required' }]}>
            <Input placeholder="Task title" maxLength={500} />
          </Form.Item>
          <Form.Item name="listId" label="List" rules={[{ required: true, message: 'Required' }]}>
            <Select options={listOptions} listHeight={PROJECT_DETAIL_SELECT_LIST_HEIGHT} />
          </Form.Item>
          <Form.Item name="parentTaskId" label="Parent task (optional)">
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="Top level"
              listHeight={PROJECT_DETAIL_SELECT_LIST_HEIGHT}
              options={filteredTasks.map((t) => ({
                value: t.id,
                label: t.headline,
              }))}
            />
          </Form.Item>
          <Form.Item name="assigneeUserId" label="Assignee">
            <Select
              allowClear
              placeholder="Optional"
              options={participantOptions}
              showSearch
              optionFilterProp="label"
              listHeight={PROJECT_DETAIL_SELECT_LIST_HEIGHT}
            />
          </Form.Item>
          <Form.Item name="reviewerUserId" label="Reviewer">
            <Select
              allowClear
              placeholder="Optional"
              options={participantOptions}
              showSearch
              optionFilterProp="label"
              listHeight={PROJECT_DETAIL_SELECT_LIST_HEIGHT}
            />
          </Form.Item>
          <Form.Item name="dueOn" label="Due date (optional)">
            <Input type="date" />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
