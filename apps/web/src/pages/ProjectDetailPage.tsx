import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEventHandler,
  type MouseEvent,
} from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  CaretDownOutlined,
  CaretRightOutlined,
  FileOutlined,
  GroupOutlined,
  MoreOutlined,
  SortAscendingOutlined,
  TableOutlined,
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
  Tag,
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
import { WorkspaceCustomFieldsPanel } from '@/components/WorkspaceCustomFieldsPanel';
import {
  createWorkTask,
  fetchProfilesMap,
  getDefaultListId,
  pickTaskBlueprintOpenState,
} from '@/lib/project-workflow';
import { canonicalPhaseLabel } from '@/lib/domain-model';
import { parseAllowedTaskBlueprintIds } from '@/lib/project-rules';
import { getAssetSignedUrl, uploadProjectFile } from '@/lib/project-files';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';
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
  confirmer_user_id: string | null;
  canonical_phase: string;
  workflow_state_id: string | null;
  due_on: string | null;
};
type RecentProjectRow = { id: string; title: string };

const ACCESS_LABELS: Record<string, string> = {
  owner: 'Owner',
  lead: 'Lead',
  contributor: 'Contributor',
  observer: 'Observer',
};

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

/** Legacy list quick row hint (the archived Aim.link desktop app task list — concise EN). */
const PROJECT_TASK_QUICK_PLACEHOLDER = 'Task title — press Enter to add to the current list.';

/** Mount overlays inside project detail so z-index stacks under global Modal (PD-236). */
function getProjectDetailPopupContainer(triggerNode: HTMLElement): HTMLElement {
  return triggerNode.closest('.aimlink-project-detail') ?? document.body;
}

/** Max height (px) of antd Select dropdown list body — many lists scroll inside (PD-239). */
const PROJECT_DETAIL_SELECT_LIST_HEIGHT = 240;

type ProjectDetailTab = 'list' | 'table' | 'board' | 'files' | 'mind' | 'overview';

function isProjectDetailView(v: string | null): v is ProjectDetailTab {
  return (
    v === 'list' ||
    v === 'table' ||
    v === 'board' ||
    v === 'files' ||
    v === 'mind' ||
    v === 'overview'
  );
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
    confirmerUserId?: string;
    parentTaskId?: string;
    dueOn?: string;
  }>();

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsForm] = Form.useForm<{
    title: string;
    summary?: string;
    membersOnly: boolean;
    projectRulesText: string;
  }>();

  const [pageLoading, setPageLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  /** When `notFound` is true, distinguishes deleted/missing project vs wrong workspace (PD-012). */
  const [notFoundKind, setNotFoundKind] = useState<'missing' | 'wrong_workspace'>('missing');

  const [files, setFiles] = useState<
    { id: string; asset_id: string; caption: string | null; filename: string; objectPath: string }[]
  >([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const quickTaskInputRef = useRef<InputRef | null>(null);
  const detailTab = useMemo((): ProjectDetailTab => {
    const raw = searchParams.get('view');
    return isProjectDetailView(raw) ? raw : 'list';
  }, [searchParams]);

  const setDetailTabSynced = useCallback(
    (tab: ProjectDetailTab) => {
      setSearchParams(
        (prev) => {
          const n = new URLSearchParams(prev);
          if (tab === 'list') {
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

  const [quickHeadline, setQuickHeadline] = useState('');
  const [quickSubmitting, setQuickSubmitting] = useState(false);
  const [taskSearchPopoverOpen, setTaskSearchPopoverOpen] = useState(false);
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

    const bp = await pickTaskBlueprintOpenState(projectId, allowedBp);
    setBlueprintReady(!!bp);

    if (bp) {
      const { data: states } = await supabase
        .from('task_workflow_states')
        .select('id, display_label')
        .eq('blueprint_id', bp.blueprintId)
        .order('list_position', { ascending: true });
      const st = (states ?? []) as { id: string; display_label: string }[];
      setStateLabels(new Map(st.map((s) => [s.id, s.display_label])));
      setStateOrder(st.map((s) => s.id));

      const { data: taskRows, error: tErr } = await supabase
        .from('work_tasks')
        .select(
          'id, headline, list_id, parent_task_id, assignee_user_id, confirmer_user_id, canonical_phase, workflow_state_id, due_on',
        )
        .eq('project_id', projectId)
        .is('deleted_at', null)
        .order('list_position', { ascending: true });

      if (tErr) message.error(toErrorMessage(tErr, 'Could not load tasks.'));
      else setTasks((taskRows ?? []) as TaskRow[]);

      const assignees = (taskRows ?? [])
        .map((t) => [t.assignee_user_id, t.confirmer_user_id])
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

    const { data: fl } = await supabase
      .from('project_asset_links')
      .select('id, caption, asset_id, uploaded_assets(original_filename, object_path)')
      .eq('project_id', projectId)
      .is('deleted_at', null);
    setFiles(
      (fl ?? []).map((r) => {
        const row = r as {
          id: string;
          caption: string | null;
          asset_id: string;
          uploaded_assets:
            | { original_filename: string; object_path: string }
            | { original_filename: string; object_path: string }[]
            | null;
        };
        const a = row.uploaded_assets;
        const asset = Array.isArray(a) ? a[0] : a;
        return {
          id: row.id,
          asset_id: row.asset_id,
          caption: row.caption,
          filename: asset?.original_filename ?? 'File',
          objectPath: asset?.object_path ?? '',
        };
      }),
    );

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
    if (!q) return filteredTasks;
    return filteredTasks.filter((t) => t.headline.toLowerCase().includes(q));
  }, [filteredTasks, taskSearch]);

  const listSelectOptions = useMemo(
    () => [
      { value: 'all' as const, label: 'All lists' },
      ...lists.map((l) => ({ value: l.id as string, label: l.title })),
    ],
    [lists],
  );

  const savePrimaryResponsible = async (userId: string | null) => {
    if (!projectId) return;
    if (userId && !grantedSet.has(userId)) {
      message.error('Project lead must be a project participant.');
      return;
    }
    const { error } = await supabase
      .from('projects')
      .update({ primary_responsible_user_id: userId })
      .eq('id', projectId);
    if (error) {
      message.error(toErrorMessage(error, 'Could not update project lead.'));
      await load();
      return;
    }
    setPrimaryResponsible(userId);
    message.success('Project lead updated.');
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
        access_level: 'contributor',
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

  const submitQuickTask = useCallback(async () => {
    const headline = quickHeadline.trim();
    if (!headline || !projectId || !projWorkspaceId || !blueprintReady) return;
    let listId: string;
    if (listFilter === 'all') {
      listId = lists.find((l) => l.is_default)?.id ?? lists[0]?.id ?? '';
    } else {
      listId = listFilter;
    }
    if (!listId) {
      message.warning('Add a task list before creating tasks.');
      return;
    }
    setQuickSubmitting(true);
    try {
      const bp = await pickTaskBlueprintOpenState(projectId, allowedBlueprintIds);
      if (!bp) {
        message.error('Task blueprint is not available for this project.');
        return;
      }
      await createWorkTask({
        workspaceId: projWorkspaceId,
        projectId,
        blueprintId: bp.blueprintId,
        openStateId: bp.openStateId,
        listId,
        headline,
        createdByUserId: session.user.id,
        assigneeUserId: null,
        confirmerUserId: null,
        parentTaskId: null,
        dueOn: null,
      });
      setQuickHeadline('');
      message.success('Task created.');
      await load();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not create task.'));
    } finally {
      setQuickSubmitting(false);
    }
  }, [
    quickHeadline,
    projectId,
    projWorkspaceId,
    blueprintReady,
    allowedBlueprintIds,
    listFilter,
    lists,
    session.user.id,
    load,
  ]);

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
      if (v.confirmerUserId && !grantedSet.has(v.confirmerUserId)) {
        message.error('Confirmer must be a project participant.');
        return;
      }
      setTaskCreating(true);
      await createWorkTask({
        workspaceId: projWorkspaceId,
        projectId,
        blueprintId: bp.blueprintId,
        openStateId: bp.openStateId,
        listId: v.listId,
        headline: v.headline,
        createdByUserId: session.user.id,
        assigneeUserId: v.assigneeUserId ?? null,
        confirmerUserId: v.confirmerUserId ?? null,
        parentTaskId: v.parentTaskId ?? null,
        dueOn: v.dueOn?.trim() || null,
      });
      message.success('Task created.');
      setTaskOpen(false);
      taskForm.resetFields();
      await load();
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

  const onPickFile = () => fileInputRef.current?.click();

  const onFileChosen: ChangeEventHandler<HTMLInputElement> = async (ev) => {
    const f = ev.target.files?.[0];
    ev.target.value = '';
    if (!f || !projectId || !projWorkspaceId) return;
    setUploadingFile(true);
    try {
      await uploadProjectFile({
        workspaceId: projWorkspaceId,
        projectId,
        file: f,
        caption: null,
        userId: session.user.id,
      });
      message.success('File uploaded.');
      await load();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not upload file.'));
    } finally {
      setUploadingFile(false);
    }
  };

  const downloadFile = async (objectPath: string) => {
    try {
      const url = await getAssetSignedUrl(objectPath, 3600);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not open download.'));
    }
  };

  const removeFileLink = async (linkId: string) => {
    const { error } = await supabase
      .from('project_asset_links')
      .update({
        deleted_at: new Date().toISOString(),
        deleted_by_user_id: session.user.id,
      })
      .eq('id', linkId);
    if (error) message.error(toErrorMessage(error, 'Could not remove file from project.'));
    else {
      message.success('File removed from project.');
      await load();
    }
  };

  const confirmRemoveFile = (linkId: string, filename: string) => {
    Modal.confirm({
      title: 'Remove file from project?',
      content: `This will unlink "${filename}" from the project. The stored asset may remain in storage until cleaned up separately.`,
      okText: 'Remove',
      okType: 'danger',
      cancelText: 'Cancel',
      onOk: () => void removeFileLink(linkId),
    });
  };

  const openNewTaskModal = async () => {
    const defList =
      lists.find((l) => l.is_default)?.id ?? lists[0]?.id ?? (await getDefaultListId(projectId!)) ?? '';
    taskForm.setFieldsValue({
      listId: defList,
      headline: '',
      assigneeUserId: undefined,
      confirmerUserId: undefined,
      parentTaskId: undefined,
      dueOn: undefined,
    });
    setTaskOpen(true);
  };

  const taskColumns = useMemo(
    () => [
      {
        title: 'Task title',
        dataIndex: 'headline',
        render: (h: string, row: TaskRow) => (
          <Tooltip title={h}>
            <Button
              type="link"
              className="px-0 aimlink-project-detail-table-title-link"
              onMouseDown={(e) => {
                if (e.button !== 0) return;
                blurQuickTaskInput();
              }}
              onClick={(e) => openTaskFromTitleClick(e, row.id)}
            >
              {h}
            </Button>
          </Tooltip>
        ),
      },
      {
        title: 'Executor',
        dataIndex: 'assignee_user_id',
        render: (uid: string | null) =>
          uid ? displayName(profileMap, uid) : <span className="text-neutral-400">—</span>,
      },
      {
        title: 'Reviewer',
        dataIndex: 'confirmer_user_id',
        render: (uid: string | null) =>
          uid ? displayName(profileMap, uid) : <span className="text-neutral-400">—</span>,
      },
      {
        title: 'Phase',
        dataIndex: 'canonical_phase',
        width: 110,
        render: (_: string, row: TaskRow) => (
          <Tag className="m-0">{canonicalPhaseLabel(row.canonical_phase)}</Tag>
        ),
      },
      {
        title: 'State',
        dataIndex: 'workflow_state_id',
        width: 120,
        render: (sid: string | null) =>
          sid ? (stateLabels.get(sid) ?? sid.slice(0, 8)) : '—',
      },
      {
        title: 'Deadline',
        dataIndex: 'due_on',
        width: 120,
        render: (d: string | null) => formatDueCell(d),
      },
    ],
    [blurQuickTaskInput, openTaskFromTitleClick, profileMap, stateLabels],
  );

  const listViewRows = useMemo(() => {
    const roots: TaskRow[] = [];
    const childrenMap = new Map<string, TaskRow[]>();
    for (const task of filteredTasksForView) {
      if (!task.parent_task_id) {
        roots.push(task);
        continue;
      }
      const siblings = childrenMap.get(task.parent_task_id);
      if (siblings) siblings.push(task);
      else childrenMap.set(task.parent_task_id, [task]);
    }
    const rows: { task: TaskRow; depth: number }[] = [];
    const walk = (t: TaskRow, depth: number) => {
      rows.push({ task: t, depth });
      for (const c of childrenMap.get(t.id) ?? []) walk(c, depth + 1);
    };
    for (const r of roots) walk(r, 0);
    return rows;
  }, [filteredTasksForView]);

  const taskRowMoreMenu = useMemo(
    () => (
      <Menu>
        <Menu.Item key="sub" disabled>
          Add subtask
        </Menu.Item>
        <Menu.Item key="move" disabled>
          Move to list
        </Menu.Item>
        <Menu.Item key="del" disabled>
          Delete task
        </Menu.Item>
      </Menu>
    ),
    [],
  );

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

  const showDisplayShell =
    detailTab === 'list' || detailTab === 'table' || detailTab === 'board' || detailTab === 'files';
  const showSectionSidebar = detailTab === 'list' || detailTab === 'table' || detailTab === 'files';
  const showTaskOperateShell = detailTab === 'list' || detailTab === 'table' || detailTab === 'board';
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
            <div className="aimlink-project-details-task-drawer-title">Sections</div>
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
                      <div className="aimlink-sidebar-menu-txt aimlink-sidebar-menu-badge">
                        {st.done}/{st.total}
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

  const taskOperateViewLabel =
    detailTab === 'list'
      ? 'List view'
      : detailTab === 'table'
        ? 'Table view'
        : detailTab === 'board'
          ? 'Board view'
          : detailTab === 'mind'
            ? 'Mind map'
            : detailTab === 'overview'
              ? 'Overview'
              : 'Files';

  const projectTaskControlBar = showTaskOperateShell ? (
    <div className="aimlink-project-detail-control" role="toolbar" aria-label="Task list actions">
      <span className="aimlink-project-detail-control__list-label">List:</span>
      <Select
        size="small"
        className="aimlink-project-detail-control__select"
        value={listFilter === 'all' ? 'all' : listFilter}
        options={listSelectOptions}
        onChange={(v) => setListFilter(v === 'all' ? 'all' : (v as string))}
        disabled={!lists.length}
        showSearch
        optionFilterProp="label"
        aria-label="Which task list to show"
        getPopupContainer={getProjectDetailPopupContainer}
        listHeight={PROJECT_DETAIL_SELECT_LIST_HEIGHT}
      />
      <Popover
        trigger="click"
        visible={taskSearchPopoverOpen}
        onVisibleChange={setTaskSearchPopoverOpen}
        placement="bottomLeft"
        getPopupContainer={getProjectDetailPopupContainer}
        content={
          <Input
            allowClear
            placeholder="Search tasks…"
            value={taskSearch}
            onChange={(e) => setTaskSearch(e.target.value)}
            className="aimlink-project-detail-control__search-popover-input"
            aria-label="Search task titles in current list"
          />
        }
      >
        <Button size="small" type="default" aria-label="Open task search">
          Search
        </Button>
      </Popover>
      <Tooltip title="Coming soon — filter tasks in the current list">
        <span className="aimlink-project-detail-control__tooltip-wrap">
          <Button
            size="small"
            type="default"
            className="aimlink-project-detail-control__filter-soon"
            aria-disabled
            aria-label="Filter tasks (coming soon)"
            onClick={() => message.info('Filter is coming soon.')}
          >
            Filter
          </Button>
        </span>
      </Tooltip>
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
        <Button size="small" type="default" aria-label="More task actions">
          More
        </Button>
      </Dropdown>
    </div>
  ) : null;

  const taskToolbar = showTaskOperateShell ? (
    <div className="aimlink-project-details-task-toolbar-wrap--operate-only">
      <div className="aimlink-project-details-task-operate" role="toolbar" aria-label="Task view options">
        <div className="aimlink-project-details-task-operate-left">
          <Button
            size="small"
            type="text"
            className="aimlink-project-details-task-operate-btn"
            icon={<SortAscendingOutlined aria-hidden />}
            disabled
            title="Coming soon — sort order and multi-column sorting"
          >
            Sort
          </Button>
          <Button
            size="small"
            type="text"
            className="aimlink-project-details-task-operate-btn"
            icon={<GroupOutlined aria-hidden />}
            disabled
            title="Coming soon — group by assignee, due date, or state"
          >
            No grouping
          </Button>
        </div>
        <div className="aimlink-project-details-task-operate-right">
          <span className="aimlink-project-details-task-operate-view">
            <TableOutlined className="aimlink-project-details-task-operate-view-icon" aria-hidden />
            <span>{taskOperateViewLabel}</span>
          </span>
          <Button
            size="small"
            type="text"
            className="aimlink-project-details-task-operate-btn"
            disabled
            title="Coming soon — save filters and layout as a personal view"
          >
            Save view
          </Button>
        </div>
      </div>
    </div>
  ) : null;

  const detailTabs = (
    <Tabs activeKey={detailTab} onChange={(k) => setDetailTabSynced(k as ProjectDetailTab)}>
        <TabPane tab="Overview" key="overview">
          <div className="aimlink-project-detail-overview-tab">
            {projectSummary ? (
              <Card size="small" className="aimlink-project-detail-overview-summary-card">
                <Text type="secondary" className="aimlink-project-detail-overview-summary-label">
                  Summary
                </Text>
                <p className="aimlink-project-detail-overview-summary-body">{projectSummary}</p>
              </Card>
            ) : null}
            {projectId && projWorkspaceId ? (
              <section className="aimlink-web-card-section aimlink-project-detail-overview--custom-fields">
                <WorkspaceCustomFieldsPanel
                  workspaceId={projWorkspaceId}
                  hostRecordId={projectId}
                  appliesTo="project"
                  editorUserId={session.user.id}
                  sectionTitle="Project custom fields"
                />
              </section>
            ) : null}
          </div>
        </TabPane>
        <TabPane tab="List view" key="list">
          <Card size="small" className="aimlink-project-tasklist-card">
            {!blueprintReady ? (
              <Text type="warning">No task blueprint linked.</Text>
            ) : (
              <>
                <Input
                  ref={quickTaskInputRef}
                  className="aimlink-project-tasklist-quick"
                  placeholder={PROJECT_TASK_QUICK_PLACEHOLDER}
                  value={quickHeadline}
                  onChange={(e) => setQuickHeadline(e.target.value)}
                  onPressEnter={() => void submitQuickTask()}
                  disabled={!lists.length || quickSubmitting}
                  allowClear
                  aria-label="Quick add task to the current list"
                  suffix={quickSubmitting ? <Spin size="small" /> : undefined}
                />
                <div className="aimlink-project-tasklist-head">
                  <span className="aimlink-project-tasklist-head__muted" aria-hidden>
                    #
                  </span>
                  <span>Task title</span>
                  <span>Executor</span>
                  <span>Reviewer</span>
                  <span>Deadline</span>
                  <span className="aimlink-project-tasklist-head__actions" aria-hidden />
                </div>
                <ul className="aimlink-project-tasklist">
                  {listViewRows.length === 0 ? (
                    <li className="aimlink-project-tasklist-empty">
                      <Text type="secondary">No tasks in this list.</Text>
                    </li>
                  ) : (
                    listViewRows.map(({ task: t, depth }, idx) => (
                      <li
                        key={t.id}
                        style={{ marginLeft: depth * 16 }}
                        className="aimlink-project-tasklist-row"
                      >
                        <div className="aimlink-project-tasklist-row-index">{idx + 1}</div>
                        <div className="aimlink-project-tasklist-row-main">
                          <Tooltip title={t.headline}>
                            <Button
                              type="link"
                              className="aimlink-project-tasklist-row-title"
                              onMouseDown={(e) => {
                                if (e.button !== 0) return;
                                blurQuickTaskInput();
                              }}
                              onClick={(e) => openTaskFromTitleClick(e, t.id)}
                            >
                              {t.headline}
                            </Button>
                          </Tooltip>
                          <div className="aimlink-project-tasklist-row-meta">
                            <Tag className="m-0 aimlink-project-tasklist-tag">{canonicalPhaseLabel(t.canonical_phase)}</Tag>
                            {t.workflow_state_id ? (
                              <span className="aimlink-project-tasklist-tag--state">
                                {stateLabels.get(t.workflow_state_id) ?? 'State'}
                              </span>
                            ) : null}
                            {formatOverdue(t.due_on) ? (
                              <span className="aimlink-project-tasklist-tag--overdue">
                                {formatOverdue(t.due_on)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <div className="aimlink-project-tasklist-row-cell--assignee aimlink-ellipsis">
                          {t.assignee_user_id ? displayName(profileMap, t.assignee_user_id) : '—'}
                        </div>
                        <div className="aimlink-project-tasklist-row-cell--confirmer aimlink-ellipsis">
                          {t.confirmer_user_id ? displayName(profileMap, t.confirmer_user_id) : '—'}
                        </div>
                        <div className="aimlink-project-tasklist-row-cell--due">
                          {formatDueCell(t.due_on)}
                        </div>
                        <div className="aimlink-project-tasklist-row-actions">
                          <Dropdown
                            overlay={taskRowMoreMenu}
                            trigger={['click']}
                            placement="bottomRight"
                            getPopupContainer={getProjectDetailPopupContainer}
                          >
                            <Button
                              type="text"
                              className="aimlink-project-tasklist-row-trail"
                              icon={<MoreOutlined />}
                              aria-label="More actions for this task"
                              onClick={(e) => e.stopPropagation()}
                            />
                          </Dropdown>
                          <Button
                            type="text"
                            className="aimlink-project-tasklist-row-trail"
                            icon={<CaretRightOutlined />}
                            aria-label="Open task"
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              blurQuickTaskInput();
                            }}
                            onClick={(e) => openTaskFromTitleClick(e, t.id)}
                          />
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              </>
            )}
          </Card>
        </TabPane>
        <TabPane tab="Table view" key="table">
          <Table<TaskRow>
            className="aimlink-project-detail-table"
            rowKey="id"
            dataSource={filteredTasksForView}
            pagination={false}
            locale={{ emptyText: 'No data.' }}
            columns={taskColumns}
          />
        </TabPane>
        <TabPane tab="Board view" key="board">
          <div className="aimlink-project-detail-kanban-track">
            {stateOrder.length === 0 ? (
              <Text type="secondary" className="aimlink-project-detail-kanban-empty--full">
                No workflow states for this project.
              </Text>
            ) : (
              stateOrder.map((sid) => {
                const colTasks = filteredTasksForView.filter((t) => t.workflow_state_id === sid);
                return (
                  <div key={sid} className="aimlink-project-detail-kanban-col">
                    <Card
                      title={stateLabels.get(sid) ?? sid}
                      size="small"
                      className="aimlink-project-detail-kanban-card"
                    >
                      <div className="flex flex-col gap-2">
                        {colTasks.length === 0 ? (
                          <div className="aimlink-project-detail-kanban-empty">No tasks</div>
                        ) : (
                          colTasks.map((t) => (
                            <Button
                              key={t.id}
                              block
                              type="default"
                              className="aimlink-project-detail-kanban-item"
                              onMouseDown={(e) => {
                                if (e.button !== 0) return;
                                blurQuickTaskInput();
                              }}
                              onClick={(e) => openTaskFromTitleClick(e, t.id)}
                            >
                              <div className="flex flex-col items-stretch gap-1 text-left">
                                <span>{t.headline}</span>
                                <Tag className="m-0 self-start">{canonicalPhaseLabel(t.canonical_phase)}</Tag>
                              </div>
                            </Button>
                          ))
                        )}
                      </div>
                    </Card>
                  </div>
                );
              })
            )}
          </div>
        </TabPane>
        <TabPane tab="Files" key="files">
          <Card size="small" className="aimlink-project-detail-files-card">
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={onFileChosen}
              aria-hidden
            />
            <div className="mb-3 flex flex-wrap gap-2">
              <Button type="primary" loading={uploadingFile} onClick={onPickFile}>
                Upload file
              </Button>
              <Text type="secondary" className="self-center text-sm">
                Files are stored in your workspace bucket; members with project access can download.
              </Text>
            </div>
            {files.length === 0 ? (
              <Text type="secondary">No project files yet.</Text>
            ) : (
              <ul className="aimlink-project-detail-files-list">
                {files.map((f) => (
                  <li key={f.id} className="aimlink-project-detail-files-row">
                    <span className="aimlink-project-detail-files-row__name">
                      <FileOutlined className="aimlink-project-detail-files-row__icon" aria-hidden />
                      <Text strong>{f.filename}</Text>
                      {f.caption ? (
                        <Text type="secondary" className="ml-2">
                          {f.caption}
                        </Text>
                      ) : null}
                    </span>
                    <Space className="aimlink-project-detail-files-row-actions">
                      <Button
                        size="small"
                        disabled={!f.objectPath}
                        onClick={() => void downloadFile(f.objectPath)}
                      >
                        Download
                      </Button>
                      <Button
                        size="small"
                        danger
                        onClick={() => confirmRemoveFile(f.id, f.filename)}
                      >
                        Remove
                      </Button>
                    </Space>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </TabPane>
        <TabPane tab="Mind map & outline" key="mind">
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
              >
                <h1 className="aimlink-project-detail-topbar__title-text">{projectTitle}</h1>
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
              });
              setSettingsOpen(true);
            }}
          >
            Project settings
          </Button>
        </div>
        <div className="aimlink-project-detail-topbar__row aimlink-project-detail-topbar__row--tabs">
          <div className="aimlink-project-detail-subnav--scroll" role="tablist" aria-label="Project views">
            <button
              type="button"
              className="aimlink-project-detail-subnav__item aimlink-disabled"
              disabled
              title="Coming soon — WBS map"
            >
              WBS map
            </button>
            <button
              type="button"
              className="aimlink-project-detail-subnav__item aimlink-disabled"
              disabled
              title="Coming soon — Gantt"
            >
              Gantt
            </button>
            <button
              type="button"
              className="aimlink-project-detail-subnav__item aimlink-disabled"
              disabled
              title="Coming soon — Process map"
            >
              Process map
            </button>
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
              aria-selected={detailTab === 'board'}
              aria-current={detailTab === 'board' ? 'page' : undefined}
              className={`aimlink-project-detail-subnav__item${detailTab === 'board' ? ' is-active' : ''}`}
              onClick={() => setDetailTabSynced('board')}
            >
              Kanban
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'list'}
              aria-current={detailTab === 'list' ? 'page' : undefined}
              className={`aimlink-project-detail-subnav__item${detailTab === 'list' ? ' is-active' : ''}`}
              onClick={() => setDetailTabSynced('list')}
            >
              Task list
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'overview'}
              aria-current={detailTab === 'overview' ? 'page' : undefined}
              className={`aimlink-project-detail-subnav__item${detailTab === 'overview' ? ' is-active' : ''}`}
              onClick={() => setDetailTabSynced('overview')}
            >
              Overview
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'mind'}
              aria-current={detailTab === 'mind' ? 'page' : undefined}
              className={`aimlink-project-detail-subnav__item${detailTab === 'mind' ? ' is-active' : ''}`}
              onClick={() => setDetailTabSynced('mind')}
            >
              Mind map
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={detailTab === 'files'}
              aria-current={detailTab === 'files' ? 'page' : undefined}
              className={`aimlink-project-detail-subnav__item${detailTab === 'files' ? ' is-active' : ''}`}
              onClick={() => setDetailTabSynced('files')}
            >
              Files
            </button>
          </div>
          <Button
            type="primary"
            size="small"
            aria-label="Create new task"
            className="aimlink-project-detail-topbar__new-task"
            onClick={() => void openNewTaskModal()}
            disabled={!blueprintReady || !lists.length}
          >
            New task
          </Button>
        </div>
      </div>

      {showDisplayShell ? (
        <div className="aimlink-project-details-task-container">
          {showSectionSidebar ? taskSidebar : null}
          <div className="aimlink-project-details-task-right">
            <div ref={taskRightContentRef} className="aimlink-project-details-task-right-content">
              {showTaskOperateShell ? projectTaskControlBar : null}
              {showTaskOperateShell ? taskToolbar : null}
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
            name="projectRulesText"
            label="Project rules (JSON)"
            extra='Optional keys: member_scope, org_unit_scope, role_policy, allowed_task_blueprint_ids (uuid[]). Empty object {} is valid.'
          >
            <Input.TextArea rows={8} className="font-mono text-xs" />
          </Form.Item>
        </Form>
        <section className="aimlink-project-detail-settings-section">
          <h3>Project lead</h3>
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
                  render: (lvl: string) => ACCESS_LABELS[lvl] ?? lvl,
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
          <Form.Item name="assigneeUserId" label="Executor (assignee)">
            <Select
              allowClear
              placeholder="Optional"
              options={participantOptions}
              showSearch
              optionFilterProp="label"
              listHeight={PROJECT_DETAIL_SELECT_LIST_HEIGHT}
            />
          </Form.Item>
          <Form.Item name="confirmerUserId" label="Reviewer (confirmer)">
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
