import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Button,
  Collapse,
  Drawer,
  Form,
  Input,
  Modal,
  Select,
  Spin,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';

const { TabPane } = Tabs;
const { Panel } = Collapse;
import { DeleteOutlined, DownOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons';
import { TaskChecklistPanel } from '@/components/TaskChecklistPanel';
import { TaskCustomFieldsPanel } from '@/components/TaskCustomFieldsPanel';
import { TaskDiscussionComposer } from '@/components/TaskDiscussionComposer';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useFocusTimer } from '@/context/FocusTimerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  createWorkTask,
  fetchProfilesIdentityMap,
  fetchProfilesMap,
  getDefaultListId,
  getGeneralBlueprintForProject,
} from '@/lib/project-workflow';
import { parseAllowedTaskBlueprintIds } from '@/lib/project-rules';
import { parseMentionedUserIdsFromContent } from '@/lib/task-discussion-mentions';
import {
  isSupabaseMissingTasksReferenceCodeColumn,
  resolveTaskReferenceDisplay,
} from '@/lib/task-reference-display';
import { supabase } from '@/lib/supabase';
import { truncateBreadcrumbSegment } from '@/lib/breadcrumb-label';
import { ensureDefaultPdcaWorkflow } from '@/lib/task-workflow-default-seed';
import {
  formatWorkflowOutcomeBody,
  pdcaPhaseFromWorkflowState,
  workflowStateIdForPdcaPhase,
  type PdcaPhase,
} from '@/lib/task-pdca-workflow';
import { toErrorMessage } from '@/lib/supabase-error';
import { normalizeScheduleOrder, scheduleInstantEqual } from '@/lib/task-schedule';
import { TaskScheduleField } from '@/components/tasks/TaskScheduleField';
import type { WorkspaceMemberMention } from '@/lib/workmap';
import { useTaskDetailDrawerRealtime } from '@/hooks/useTaskDetailDrawerRealtime';
import { useRealtimeDebouncedFn } from '@/lib/realtime-debounce';

const { Text, Paragraph } = Typography;

type TaskRow = {
  id: string;
  workspace_id: string;
  project_id: string;
  list_id: string | null;
  blueprint_id: string;
  headline: string;
  body: string | null;
  reference_code: string | null;
  assignee_user_id: string | null;
  reviewer_user_id: string | null;
  observer_user_id: string | null;
  assigner_user_id: string | null;
  creator_user_id: string;
  workflow_state_id: string | null;
  due_on: string | null;
  planned_start_on: string | null;
  created_at?: string | null;
  parent_task_id: string | null;
};

type MsgRow = {
  id: string;
  author_user_id: string;
  content: string;
  posted_at: string;
  message_scope?: string | null;
};

type ChildTask = { id: string; headline: string; assignee_user_id: string | null };
type PredRow = { id: string; upstream_task_id: string; upstream_headline: string };
type SuccRow = { id: string; downstream_task_id: string; downstream_headline: string };
type TlRow = {
  id: string;
  created_at: string;
  actor_user_id: string | null;
  action_code: string;
  summary: string;
};
type WfRow = {
  id: string;
  changed_at: string;
  actor_user_id: string | null;
  note: string | null;
  prior_state_id: string | null;
  next_state_id: string | null;
};

type LogKind = 'all' | 'discussion' | 'activity';

function displayName(map: Map<string, { full_name: string | null }>, userId: string): string {
  const n = map.get(userId)?.full_name;
  if (n && n.trim()) return n;
  return `${userId.slice(0, 8)}…`;
}

/** Older focus notes stored a `[Focus]` stamp and an absolute time. The log header already has both. */
function focusLogDisplay(content: string): string {
  const match = content.match(/^\[Focus\]\s+(\d{2}:\d{2}:\d{2})\s+·\s+[^\n]*\n([\s\S]*)$/);
  if (!match) return content;
  const note = match[2].trim();
  return note ? `${note} ${match[1]}` : match[1];
}

function shouldHideTimelineEventFromTaskLog(e: TlRow): boolean {
  const summary = (e.summary ?? '').trim().toLowerCase();
  if (summary === 'new discussion message on task') return true;
  if (summary.startsWith('new discussion message on task')) return true;
  return false;
}

type WorkflowRibbonTone = 'planning' | 'doing' | 'checking' | 'archived' | 'empty';

function workflowRibbonToneFromState(
  workflowStateId: string | null,
  states: { id: string; internal_code: string | null }[],
): WorkflowRibbonTone {
  if (!workflowStateId) return 'empty';
  const s = states.find((x) => x.id === workflowStateId);
  const c = (s?.internal_code ?? '').toLowerCase();
  if (c === 'planning' || c === 'doing' || c === 'checking' || c === 'archived') return c;
  return 'empty';
}

export function TaskDetailDrawer() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { openTaskId, openTask } = useTaskDrawer();
  const { session, workspaceId } = useWorkspace();
  const focusTimer = useFocusTimer();
  const [loading, setLoading] = useState(false);
  const [task, setTask] = useState<TaskRow | null>(null);
  const [projectTitle, setProjectTitle] = useState('');
  const [blueprintOptions, setBlueprintOptions] = useState<{ value: string; label: string }[]>([]);
  const [mentionMembers, setMentionMembers] = useState<WorkspaceMemberMention[]>([]);
  const [states, setStates] = useState<
    { id: string; display_label: string; internal_code: string | null; list_position?: number | null }[]
  >([]);
  const [stateLabelById, setStateLabelById] = useState<Map<string, string>>(new Map());
  const [members, setMembers] = useState<{ userId: string; label: string }[]>([]);
  const [grantUserIds, setGrantUserIds] = useState<Set<string>>(new Set());
  const [messages, setMessages] = useState<MsgRow[]>([]);
  const [timeline, setTimeline] = useState<TlRow[]>([]);
  const [wfHistory, setWfHistory] = useState<WfRow[]>([]);
  const [children, setChildren] = useState<ChildTask[]>([]);
  const [predecessors, setPredecessors] = useState<PredRow[]>([]);
  const [successors, setSuccessors] = useState<SuccRow[]>([]);
  const [projectTaskOptions, setProjectTaskOptions] = useState<{ value: string; label: string }[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());
  const [posting, setPosting] = useState(false);
  const [note, setNote] = useState('');
  const [logTab, setLogTab] = useState<LogKind>('all');
  const [subtaskModalOpen, setSubtaskModalOpen] = useState(false);
  const [subtaskHeadline, setSubtaskHeadline] = useState('');
  const [subtaskSaving, setSubtaskSaving] = useState(false);
  const [predModalOpen, setPredModalOpen] = useState(false);
  const [succModalOpen, setSuccModalOpen] = useState(false);
  const [predPick, setPredPick] = useState<string | null>(null);
  const [succPick, setSuccPick] = useState<string | null>(null);
  const [linkSaving, setLinkSaving] = useState(false);
  const [referenceCodeColumnSupported, setReferenceCodeColumnSupported] = useState(true);
  const [listSectionTitle, setListSectionTitle] = useState('');
  const [parentTrail, setParentTrail] = useState<{ id: string; headline: string }[]>([]);
  const [headerMetaTaskId, setHeaderMetaTaskId] = useState<string | null>(null);
  const [headerElevated, setHeaderElevated] = useState(false);
  const [logFooterFused, setLogFooterFused] = useState(false);
  type WorkflowOutcomeKind = 'mark_done' | 'recall' | 'confirm' | 'reject';
  const [workflowOutcomeModal, setWorkflowOutcomeModal] = useState<{
    kind: WorkflowOutcomeKind;
    title: string;
    outcomeLabel: string;
    targetPhase: PdcaPhase;
  } | null>(null);
  const [workflowOutcomeNote, setWorkflowOutcomeNote] = useState('');
  const [pdcaActionBusy, setPdcaActionBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taskRef = useRef<TaskRow | null>(null);
  const loadGenerationRef = useRef(0);
  const seededWorkflowRef = useRef<Set<string>>(new Set());

  useLayoutEffect(() => {
    taskRef.current = task;
  }, [task]);

  const syncLogFooterFused = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const threshold = 8;
    setLogFooterFused(el.scrollHeight - el.scrollTop - el.clientHeight <= threshold);
  }, []);

  useEffect(() => {
    setLogTab('all');
    setHeaderElevated(false);
    setLogFooterFused(false);
    setWorkflowOutcomeModal(null);
    setWorkflowOutcomeNote('');
  }, [openTaskId]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onResize = () => syncLogFooterFused();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [syncLogFooterFused, task?.id]);

  const load = useCallback(async (opts?: { quiet?: boolean }) => {
    const quiet = opts?.quiet ?? false;
    if (!openTaskId) {
      loadGenerationRef.current += 1;
      setTask(null);
      setHeaderMetaTaskId(null);
      setLoading(false);
      return;
    }
    const generation = ++loadGenerationRef.current;
    const previousId = taskRef.current?.id ?? null;
    const switchedTask = !!previousId && previousId !== openTaskId;

    if (!quiet) setLoading(true);
    if (switchedTask && !quiet) {
      setTask(null);
      setBlueprintOptions([]);
      setReferenceCodeColumnSupported(true);
      setListSectionTitle('');
      setParentTrail([]);
      setMessages([]);
      setTimeline([]);
      setWfHistory([]);
      setChildren([]);
      setPredecessors([]);
      setSuccessors([]);
      setProjectTaskOptions([]);
      setProfileMap(new Map());
      setMembers([]);
      setMentionMembers([]);
      setGrantUserIds(new Set());
      setStates([]);
      setStateLabelById(new Map());
      setProjectTitle('');
      setHeaderMetaTaskId(null);
    }
    try {
      const baseSelect =
        'id, workspace_id, project_id, list_id, parent_task_id, headline, body, assignee_user_id, reviewer_user_id, observer_user_id, assigner_user_id, creator_user_id, workflow_state_id, blueprint_id, due_on, planned_start_on, created_at';
      let refSupported = true;
      let t = null as Record<string, unknown> | null;
      let te = null as { message?: string } | null;

      const first = await supabase
        .from('tasks')
        .select(`${baseSelect}, reference_code`)
        .eq('id', openTaskId)
        .is('deleted_at', null)
        .maybeSingle();
      t = first.data as Record<string, unknown> | null;
      te = first.error;

      if (te && isSupabaseMissingTasksReferenceCodeColumn(te)) {
        refSupported = false;
        const second = await supabase
          .from('tasks')
          .select(baseSelect)
          .eq('id', openTaskId)
          .is('deleted_at', null)
          .maybeSingle();
        t = second.data as Record<string, unknown> | null;
        te = second.error;
      }

      setReferenceCodeColumnSupported(refSupported);

      if (te || !t) {
        message.error(toErrorMessage(te, 'Task not found.'));
        openTask(null);
        return;
      }
      const raw = t;
      const row: TaskRow = {
        ...(t as TaskRow),
        reference_code: refSupported && typeof raw.reference_code === 'string' ? raw.reference_code : null,
        created_at: typeof raw.created_at === 'string' ? raw.created_at : null,
        parent_task_id: typeof raw.parent_task_id === 'string' ? raw.parent_task_id : null,
      };
      const shouldPrimeBlueprintPicker = switchedTask || previousId !== row.id;

      try {
        const ws = row.workspace_id as string;
        const bid = row.blueprint_id as string;
        const seedKey = `${ws}:${bid}`;
        if (ws && bid && !seededWorkflowRef.current.has(seedKey)) {
          seededWorkflowRef.current.add(seedKey);
          await ensureDefaultPdcaWorkflow(ws, bid);
        }
      } catch (e) {
        console.warn('[TaskDetailDrawer] ensureDefaultPdcaWorkflow', e);
      }

      const resolveParentTrail = async (startParentId: string | null) => {
        const trail: { id: string; headline: string }[] = [];
        let pid = startParentId;
        for (let i = 0; i < 40 && pid; i += 1) {
          const { data: p } = await supabase
            .from('tasks')
            .select('id, headline, parent_task_id')
            .eq('id', pid)
            .is('deleted_at', null)
            .maybeSingle();
          if (!p) break;
          const pr = p as { id: string; headline: string; parent_task_id: string | null };
          trail.unshift({ id: pr.id, headline: pr.headline });
          pid = pr.parent_task_id;
        }
        return trail;
      };

      /* Shell: labels + options needed before first paint with `task` (avoid Select showing raw UUIDs). */
      const [
        { data: proj },
        { data: st },
        { data: grants },
        { data: bpRow },
        { data: listRow },
      ] = await Promise.all([
        supabase.from('projects').select('title, project_rules').eq('id', row.project_id).maybeSingle(),
        supabase
          .from('task_workflow_status')
          .select('id, display_label, internal_code, list_position')
          .eq('blueprint_id', row.blueprint_id)
          .order('list_position', { ascending: true }),
        supabase.from('project_access_grants').select('granted_user_id').eq('project_id', row.project_id),
        supabase.from('task_blueprints').select('title, preferences').eq('id', row.blueprint_id).maybeSingle(),
        row.list_id
          ? supabase.from('project_lists').select('title').eq('id', row.list_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      if (generation !== loadGenerationRef.current) return;

      setParentTrail([]);
      setListSectionTitle(typeof listRow?.title === 'string' ? listRow.title.trim() : '');
      setProjectTitle((proj?.title as string) ?? 'Project');

      const bpTitle = ((bpRow?.title as string | undefined) ?? '').trim() || 'Task';
      if (shouldPrimeBlueprintPicker) {
        setBlueprintOptions([{ value: row.blueprint_id, label: bpTitle }]);
      }

      const stRows = (st ?? []) as {
        id: string;
        display_label: string;
        internal_code: string | null;
        list_position?: number | null;
      }[];
      setStates(stRows);
      setStateLabelById(new Map(stRows.map((s) => [s.id, s.display_label])));

      const gRows = grants ?? [];
      const ids = [...new Set(gRows.map((g: { granted_user_id: string }) => g.granted_user_id))];
      setGrantUserIds(new Set(ids));
      setTask(row);
      setHeaderMetaTaskId(row.id);
      setLoading(false);

      void (async () => {
        const [pmap, idMap] = await Promise.all([fetchProfilesMap(ids), fetchProfilesIdentityMap(ids)]);
        if (generation !== loadGenerationRef.current) return;
        setProfileMap(pmap);
        setMembers(
          ids.map((userId: string) => ({
            userId,
            label: displayName(pmap, userId),
          })),
        );
        setMentionMembers(
          ids.map((userId: string) => {
            const pr = idMap.get(userId);
            return {
              id: userId,
              name: pr?.full_name ?? null,
              email: pr?.email?.trim() || '',
            };
          }),
        );
      })();

      void (async () => {
        const trail = await resolveParentTrail(row.parent_task_id);
        if (generation !== loadGenerationRef.current) return;
        setParentTrail(trail);
      })();

      const [
        { data: th },
        { data: tl },
        { data: wh },
        { data: ch },
        { data: predLinks },
        { data: succLinks },
        { data: pt },
        { data: bpLinks },
      ] = await Promise.all([
        supabase
          .from('task_thread_messages')
          .select('id, author_user_id, content, posted_at, message_scope')
          .eq('task_id', openTaskId)
          .order('posted_at', { ascending: true }),
        supabase
          .from('activity_timeline_events')
          .select('id, created_at, actor_user_id, action_code, summary')
          .eq('task_id', openTaskId)
          .order('created_at', { ascending: true }),
        supabase
          .from('task_workflow_history')
          .select('id, changed_at, actor_user_id, note, prior_state_id, next_state_id')
          .eq('task_id', openTaskId)
          .order('changed_at', { ascending: true }),
        supabase
          .from('tasks')
          .select('id, headline, assignee_user_id')
          .eq('parent_task_id', openTaskId)
          .is('deleted_at', null)
          .order('list_position', { ascending: true }),
        supabase.from('task_precedence_links').select('id, upstream_task_id').eq('downstream_task_id', openTaskId),
        supabase.from('task_precedence_links').select('id, downstream_task_id').eq('upstream_task_id', openTaskId),
        supabase
          .from('tasks')
          .select('id, headline')
          .eq('project_id', row.project_id)
          .is('deleted_at', null)
          .neq('id', openTaskId)
          .order('headline', { ascending: true }),
        supabase
          .from('project_task_blueprints')
          .select('blueprint_id, task_blueprints(id, title, internal_code, retired_at)')
          .eq('project_id', row.project_id),
      ]);

      if (generation !== loadGenerationRef.current) return;

      setMessages((th ?? []) as MsgRow[]);
      const msgAuthors = [...new Set((th ?? []).map((m: MsgRow) => m.author_user_id))];
      if (msgAuthors.length) {
        const extra = await fetchProfilesMap(msgAuthors);
        if (generation !== loadGenerationRef.current) return;
        setProfileMap((prev) => new Map([...prev, ...extra]));
      }

      if (generation !== loadGenerationRef.current) return;
      setTimeline((tl ?? []) as TlRow[]);
      setWfHistory((wh ?? []) as WfRow[]);
      setChildren((ch ?? []) as ChildTask[]);

      const predRows = predLinks ?? [];
      const succRows = succLinks ?? [];
      const linkTaskIds = [
        ...new Set([
          ...predRows.map((p: { upstream_task_id: string }) => p.upstream_task_id),
          ...succRows.map((s: { downstream_task_id: string }) => s.downstream_task_id),
        ]),
      ];
      const linkTaskHeadlines = new Map<string, string>();
      if (linkTaskIds.length) {
        const { data: linkTasks } = await supabase.from('tasks').select('id, headline').in('id', linkTaskIds);
        for (const lt of linkTasks ?? []) {
          linkTaskHeadlines.set(lt.id as string, (lt.headline as string) || 'Untitled');
        }
      }
      if (generation !== loadGenerationRef.current) return;
      setPredecessors(
        predRows.map((p: { id: string; upstream_task_id: string }) => ({
          id: p.id,
          upstream_task_id: p.upstream_task_id,
          upstream_headline: linkTaskHeadlines.get(p.upstream_task_id) ?? 'Task',
        })),
      );
      setSuccessors(
        succRows.map((s: { id: string; downstream_task_id: string }) => ({
          id: s.id,
          downstream_task_id: s.downstream_task_id,
          downstream_headline: linkTaskHeadlines.get(s.downstream_task_id) ?? 'Task',
        })),
      );

      setProjectTaskOptions(
        (pt ?? []).map((p: { id: string; headline: string }) => ({
          value: p.id,
          label: p.headline || 'Untitled',
        })),
      );

      const bopts = (bpLinks ?? [])
        .map((it) => {
          const bp = it.task_blueprints as { id?: string; title?: string; internal_code?: string; retired_at?: string | null } | null;
          if (bp?.retired_at) return null;
          const id = bp?.id ?? (it.blueprint_id as string | undefined);
          if (!id) return null;
          const title = (bp?.title ?? '').trim() || 'Task';
          return { value: id, label: title };
        })
        .filter((v): v is { value: string; label: string } => !!v);
      const projRules = (proj as { project_rules?: Record<string, unknown> | null } | null)?.project_rules ?? null;
      const allowedIds = parseAllowedTaskBlueprintIds(projRules);
      let blueprintOpts = bopts;
      if (allowedIds?.length) {
        const allow = new Set(allowedIds);
        blueprintOpts = bopts.filter((o) => allow.has(o.value));
      }
      const curBp = row.blueprint_id;
      if (curBp && !blueprintOpts.some((o) => o.value === curBp)) {
        blueprintOpts = [{ value: curBp, label: bpTitle }, ...blueprintOpts];
      }
      if (!blueprintOpts.length && curBp) {
        blueprintOpts = [{ value: curBp, label: bpTitle }];
      }
      setBlueprintOptions(blueprintOpts);
    } finally {
      if (!quiet && generation === loadGenerationRef.current && !taskRef.current) setLoading(false);
    }
  }, [openTaskId, openTask]);

  const quietReloadDrawer = useRealtimeDebouncedFn(() => {
    void load({ quiet: true });
  }, 250);

  useTaskDetailDrawerRealtime({
    taskId: openTaskId,
    workspaceId,
    enabled: !!session?.user && !!openTaskId,
    onInvalidate: quietReloadDrawer,
  });

  useEffect(() => {
    void load();
  }, [load]);

  const syncTaskToUrl = useCallback(
    (taskId: string | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (taskId) next.set('task', taskId);
          else next.delete('task');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const openNestedTask = useCallback(
    (taskId: string) => {
      syncTaskToUrl(taskId);
      openTask(taskId);
    },
    [openTask, syncTaskToUrl],
  );

  const saveField = async (patch: Partial<TaskRow>, opts?: { quiet?: boolean }) => {
    if (!openTaskId || !task) return;
    let nextPatch: Partial<TaskRow> = patch;
    if (!referenceCodeColumnSupported && 'reference_code' in patch) {
      const { reference_code: _ignored, ...rest } = patch;
      nextPatch = rest as Partial<TaskRow>;
      if (Object.keys(nextPatch).length === 0) return;
    }
    const { error } = await supabase.from('tasks').update(nextPatch).eq('id', openTaskId);
    if (error) {
      message.error(toErrorMessage(error, 'Could not save task.'));
      return;
    }
    if (!opts?.quiet) message.success('Saved.');
    setTask({ ...task, ...nextPatch });
  };

  const saveScheduleFields = async (patch: { planned_start_on?: string | null; due_on?: string | null }) => {
    if (!task) return;
    const nextPs = patch.planned_start_on !== undefined ? patch.planned_start_on : task.planned_start_on;
    const nextDue = patch.due_on !== undefined ? patch.due_on : task.due_on;
    const ord = normalizeScheduleOrder(nextPs ?? null, nextDue ?? null);
    if (scheduleInstantEqual(ord.plannedStartOn, task.planned_start_on) && scheduleInstantEqual(ord.dueOn, task.due_on)) {
      return;
    }
    await saveField(
      { planned_start_on: ord.plannedStartOn, due_on: ord.dueOn },
      { quiet: true },
    );
  };

  const onBlueprintChange = async (nextBlueprintId: string) => {
    if (!task || nextBlueprintId === task.blueprint_id) return;
    const nextLabel = blueprintOptions.find((o) => o.value === nextBlueprintId)?.label ?? 'selected type';
    Modal.confirm({
      title: 'Switch task type?',
      content: `Switch to "${nextLabel}"? This will rebind workflow status to the target type flow.`,
      okText: 'Switch',
      cancelText: 'Cancel',
      onOk: async () => {
        try {
          const { data: nextStates, error: se } = await supabase
            .from('task_workflow_status')
            .select('id, internal_code, list_position')
            .eq('blueprint_id', nextBlueprintId)
            .order('list_position', { ascending: true });
          if (se) throw se;
          const rows = (nextStates ?? []) as { id: string; internal_code: string; list_position: number }[];
          const planningId =
            rows.find((s) => s.internal_code === 'planning')?.id ??
            rows.find((s) => s.internal_code === 'doing')?.id ??
            rows[0]?.id ??
            null;
          await saveField(
            {
              blueprint_id: nextBlueprintId,
              workflow_state_id: planningId,
            },
            { quiet: true },
          );
          await load();
          message.success('Task type updated.');
        } catch (e) {
          message.error(toErrorMessage(e, 'Could not update task type.'));
        }
      },
    });
  };

  const onAssigneeChange = (next: string | null) => {
    if (!task) return;
    const patch: Partial<TaskRow> = { assignee_user_id: next };
    if (next !== task.assignee_user_id) patch.assigner_user_id = session.user.id;
    void saveField(patch, { quiet: true });
  };

  const takeOn = () => {
    if (!task) return;
    onAssigneeChange(session.user.id);
  };

  const pdcaPhase = useMemo(
    () => pdcaPhaseFromWorkflowState(states, task?.workflow_state_id ?? null),
    [states, task?.workflow_state_id],
  );
  const isPdcaAssignee = !!(task && task.assignee_user_id === session.user.id);
  const isPdcaReviewer = !!(task && task.reviewer_user_id === session.user.id);
  const canUsePdcaActions = !!(task && grantUserIds.has(session.user.id));
  /** Two-button PDCA rows (checking · assignee or reviewer): fixed equal size via `--pair` in SCSS. */
  const workflowActionsIsPair =
    canUsePdcaActions && pdcaPhase === 'checking' && (isPdcaAssignee || isPdcaReviewer);

  const sendUrgeAlert = useCallback(
    async (recipientUserId: string | null, audienceRole: 'assignee' | 'reviewer', kind: 'doing' | 'checking') => {
      if (!task || !recipientUserId) {
        message.warning(audienceRole === 'assignee' ? 'No assignee assigned.' : 'No reviewer assigned.');
        return;
      }
      setPdcaActionBusy(true);
      try {
        const subject =
          kind === 'doing'
            ? `Reminder: ${(task.headline ?? '').slice(0, 200)}`
            : `Review reminder: ${(task.headline ?? '').slice(0, 200)}`;
        const me = displayName(profileMap, session.user.id);
        const { error } = await supabase.from('user_alert_feed').insert({
          recipient_user_id: recipientUserId,
          workspace_id: task.workspace_id,
          category: 'task_urge',
          subject,
          detail: `${me} sent you an Urge on this task.`,
          about_kind: 'task',
          about_id: task.id,
          audience_task_role: audienceRole,
          payload: { kind: `urge_${kind}` },
        });
        if (error) throw error;
        message.success('Notification sent.');
      } catch (e) {
        message.error(toErrorMessage(e, 'Could not send notification.'));
      } finally {
        setPdcaActionBusy(false);
      }
    },
    [task, profileMap, session.user.id],
  );

  const runWorkflowWithOutcome = useCallback(
    async (nextPhase: PdcaPhase, outcomeLabel: string, note: string) => {
      if (!task) return;
      const nextId = workflowStateIdForPdcaPhase(states, nextPhase);
      if (!nextId) {
        message.error('Target workflow state is not available for this task type.');
        return;
      }
      const priorId = task.workflow_state_id;
      const body = formatWorkflowOutcomeBody(outcomeLabel, note);
      setPdcaActionBusy(true);
      try {
        let ins = await supabase
          .from('task_thread_messages')
          .insert({
            workspace_id: task.workspace_id,
            task_id: task.id,
            author_user_id: session.user.id,
            content: body,
            message_scope: 'workflow_outcome' as const,
          })
          .select('id')
          .single();
        if (ins.error?.message?.includes('message_scope')) {
          ins = await supabase
            .from('task_thread_messages')
            .insert({
              workspace_id: task.workspace_id,
              task_id: task.id,
              author_user_id: session.user.id,
              content: body,
            })
            .select('id')
            .single();
        }
        if (ins.error) throw ins.error;
        const { error: hErr } = await supabase.from('task_workflow_history').insert({
          workspace_id: task.workspace_id,
          task_id: task.id,
          prior_state_id: priorId,
          next_state_id: nextId,
          actor_user_id: session.user.id,
          note: note.trim() || null,
        });
        if (hErr) throw hErr;
        const { error: uErr } = await supabase.from('tasks').update({ workflow_state_id: nextId }).eq('id', task.id);
        if (uErr) throw uErr;
        message.success('Updated.');
        setWorkflowOutcomeModal(null);
        setWorkflowOutcomeNote('');
        await load();
      } catch (e) {
        message.error(toErrorMessage(e, 'Could not update workflow.'));
      } finally {
        setPdcaActionBusy(false);
      }
    },
    [task, states, session.user.id, load],
  );

  const discussionMessages = useMemo(
    () => messages.filter((m) => (m.message_scope ?? 'discussion') === 'discussion'),
    [messages],
  );

  const focusMessages = useMemo(
    () => messages.filter((m) => m.message_scope === 'focus'),
    [messages],
  );

  const outcomeMessages = useMemo(
    () => messages.filter((m) => m.message_scope === 'workflow_outcome'),
    [messages],
  );

  const mergedLog = useMemo(() => {
    const lines: { key: string; at: string; body: string; sub?: string }[] = [];
    for (const m of discussionMessages) {
      lines.push({
        key: `m-${m.id}`,
        at: m.posted_at,
        body: m.content,
        sub: `${displayName(profileMap, m.author_user_id)} · Discussion`,
      });
    }
    for (const m of focusMessages) {
      lines.push({
        key: `f-${m.id}`,
        at: m.posted_at,
        body: focusLogDisplay(m.content),
        sub: `${displayName(profileMap, m.author_user_id)} · Focus`,
      });
    }
    for (const e of timeline) {
      if (shouldHideTimelineEventFromTaskLog(e)) continue;
      lines.push({
        key: `t-${e.id}`,
        at: e.created_at,
        body: e.summary,
        sub: `${e.actor_user_id ? displayName(profileMap, e.actor_user_id) : 'System'} · ${e.action_code}`,
      });
    }
    for (const w of wfHistory) {
      const from = w.prior_state_id ? stateLabelById.get(w.prior_state_id) ?? '—' : '—';
      const to = w.next_state_id ? stateLabelById.get(w.next_state_id) ?? '—' : '—';
      const actor = w.actor_user_id ? displayName(profileMap, w.actor_user_id) : 'System';
      const note = w.note?.trim() ? ` — ${w.note.trim()}` : '';
      lines.push({
        key: `w-${w.id}`,
        at: w.changed_at,
        body: `Status: ${from} → ${to}${note}`,
        sub: `${actor} · Workflow`,
      });
    }
    lines.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    return lines;
  }, [discussionMessages, focusMessages, timeline, wfHistory, profileMap, stateLabelById]);

  const activityOnlyLog = useMemo(() => {
    const lines: { key: string; at: string; body: string; sub?: string }[] = [];
    for (const e of timeline) {
      if (shouldHideTimelineEventFromTaskLog(e)) continue;
      lines.push({
        key: `t-${e.id}`,
        at: e.created_at,
        body: e.summary,
        sub: `${e.actor_user_id ? displayName(profileMap, e.actor_user_id) : 'System'} · ${e.action_code}`,
      });
    }
    for (const w of wfHistory) {
      const from = w.prior_state_id ? stateLabelById.get(w.prior_state_id) ?? '—' : '—';
      const to = w.next_state_id ? stateLabelById.get(w.next_state_id) ?? '—' : '—';
      const actor = w.actor_user_id ? displayName(profileMap, w.actor_user_id) : 'System';
      const note = w.note?.trim() ? ` — ${w.note.trim()}` : '';
      lines.push({
        key: `w-${w.id}`,
        at: w.changed_at,
        body: `Status: ${from} → ${to}${note}`,
        sub: `${actor} · Workflow`,
      });
    }
    lines.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    return lines;
  }, [timeline, wfHistory, profileMap, stateLabelById]);

  const discussionOnlyLog = useMemo(() => {
    return discussionMessages.map((m) => ({
      key: `m-${m.id}`,
      at: m.posted_at,
      body: m.content,
      sub: `${displayName(profileMap, m.author_user_id)} · Discussion`,
    }));
  }, [discussionMessages, profileMap]);

  const logLinesForTab = useMemo(() => {
    if (logTab === 'discussion') return discussionOnlyLog;
    if (logTab === 'activity') return activityOnlyLog;
    return mergedLog;
  }, [logTab, mergedLog, discussionOnlyLog, activityOnlyLog]);

  useLayoutEffect(() => {
    syncLogFooterFused();
  }, [
    syncLogFooterFused,
    task?.id,
    loading,
    logTab,
    logLinesForTab.length,
    messages.length,
    timeline.length,
    wfHistory.length,
    children.length,
    predecessors.length,
    successors.length,
    outcomeMessages.length,
  ]);

  const postMessage = async () => {
    if (!openTaskId || !note.trim() || loading) return;
    setPosting(true);
    try {
      let insertRes = await supabase
        .from('task_thread_messages')
        .insert({
          workspace_id: workspaceId,
          task_id: openTaskId,
          author_user_id: session.user.id,
          content: note.trim(),
          message_scope: 'discussion',
        })
        .select('id')
        .single();
      if (insertRes.error?.message?.includes('message_scope')) {
        insertRes = await supabase
          .from('task_thread_messages')
          .insert({
            workspace_id: workspaceId,
            task_id: openTaskId,
            author_user_id: session.user.id,
            content: note.trim(),
          })
          .select('id')
          .single();
      }
      if (insertRes.error || !insertRes.data?.id) throw insertRes.error ?? new Error('No message id.');
      const mids = parseMentionedUserIdsFromContent(note.trim(), mentionMembers).filter(
        (id) => id && id !== session.user.id,
      );
      if (mids.length) {
        const { error: me } = await supabase.from('task_thread_mentions').insert(
          mids.map((mentioned_user_id) => ({
            message_id: insertRes.data.id as string,
            mentioned_user_id,
          })),
        );
        if (me) throw me;
      }
      setNote('');
      await load();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not post message.'));
    } finally {
      setPosting(false);
    }
  };

  const closeDrawer = useCallback(() => {
    if (searchParams.has('task')) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('task');
          return next;
        },
        { replace: true },
      );
    }
    openTask(null);
  }, [searchParams, setSearchParams, openTask]);

  const onWorkflowOutcomeModalOk = async () => {
    if (!workflowOutcomeModal) return;
    const n = workflowOutcomeNote.trim();
    if (!n) {
      message.warning('Please enter a comment.');
      return;
    }
    await runWorkflowWithOutcome(workflowOutcomeModal.targetPhase, workflowOutcomeModal.outcomeLabel, n);
  };

  const drawerWorkflowRibbonTone = useMemo(
    () => workflowRibbonToneFromState(task?.workflow_state_id ?? null, states),
    [task?.workflow_state_id, states],
  );

  const drawerWorkflowRibbonLabel = useMemo(() => {
    if (!task?.workflow_state_id) return 'No status';
    return states.find((s) => s.id === task.workflow_state_id)?.display_label?.trim() || '—';
  }, [task?.workflow_state_id, states]);

  const addSubtask = async () => {
    if (!task) return;
    const headline = subtaskHeadline.trim();
    if (!headline) return;
    let listId = task.list_id;
    if (!listId) {
      listId = await getDefaultListId(task.project_id);
    }
    if (!listId) {
      message.error('No task section (list) found for this project.');
      return;
    }
    const bp = await getGeneralBlueprintForProject(task.project_id);
    if (!bp) {
      message.error('Task blueprint is not available.');
      return;
    }
    setSubtaskSaving(true);
    try {
      await createWorkTask({
        workspaceId: task.workspace_id,
        projectId: task.project_id,
        blueprintId: bp.blueprintId,
        openStateId: bp.openStateId,
        listId,
        headline,
        createdByUserId: session.user.id,
        assigneeUserId: null,
        parentTaskId: task.id,
      });
      message.success('Subtask created.');
      setSubtaskModalOpen(false);
      setSubtaskHeadline('');
      await load();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not create subtask.'));
    } finally {
      setSubtaskSaving(false);
    }
  };

  const softDeleteChild = (childId: string) => {
    Modal.confirm({
      title: 'Remove this subtask?',
      content: 'The task will be moved to recycle (soft delete).',
      okText: 'Remove',
      okType: 'danger',
      onOk: async () => {
        try {
          const deletedAt = new Date().toISOString();
          const { error } = await supabase
            .from('tasks')
            .update({ deleted_at: deletedAt, deleted_by_user_id: session.user.id })
            .eq('id', childId);
          if (error) throw error;
          await load();
        } catch (e) {
          message.error(toErrorMessage(e, 'Could not remove subtask.'));
        }
      },
    });
  };

  const addPredecessor = async () => {
    if (!task || !predPick) return;
    if (predPick === task.id) return;
    setLinkSaving(true);
    try {
      const { error } = await supabase.from('task_precedence_links').insert({
        workspace_id: task.workspace_id,
        upstream_task_id: predPick,
        downstream_task_id: task.id,
      });
      if (error) throw error;
      setPredModalOpen(false);
      setPredPick(null);
      await load();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not add predecessor.'));
    } finally {
      setLinkSaving(false);
    }
  };

  const addSuccessor = async () => {
    if (!task || !succPick) return;
    if (succPick === task.id) return;
    setLinkSaving(true);
    try {
      const { error } = await supabase.from('task_precedence_links').insert({
        workspace_id: task.workspace_id,
        upstream_task_id: task.id,
        downstream_task_id: succPick,
      });
      if (error) throw error;
      setSuccModalOpen(false);
      setSuccPick(null);
      await load();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not add successor.'));
    } finally {
      setLinkSaving(false);
    }
  };

  const removePrecedence = (linkId: string) => {
    Modal.confirm({
      title: 'Remove this link?',
      okType: 'danger',
      onOk: async () => {
        const { error } = await supabase.from('task_precedence_links').delete().eq('id', linkId);
        if (error) message.error(toErrorMessage(error, 'Could not remove link.'));
        else await load();
      },
    });
  };

  const predOptions = projectTaskOptions.filter(
    (o) => o.value !== openTaskId && !predecessors.some((p) => p.upstream_task_id === o.value),
  );

  const succOptions = projectTaskOptions.filter(
    (o) => o.value !== openTaskId && !successors.some((s) => s.downstream_task_id === o.value),
  );

  const drawerTitle = (
    <div className="aimlink-task-drawer__header">
      {task ? (
        <>
          <div className="aimlink-task-drawer__header-main">
            <div className="aimlink-task-drawer__breadcrumb">
              <span className="aimlink-task-drawer__crumb aimlink-task-drawer__crumb--project" title={projectTitle || undefined}>
                {projectTitle.trim() ? truncateBreadcrumbSegment(projectTitle) : '…'}
              </span>
              {listSectionTitle ? (
                <Fragment>
                  <RightOutlined className="aimlink-task-drawer__crumb-sep" aria-hidden />
                  <span
                    className="aimlink-task-drawer__crumb aimlink-task-drawer__crumb--section"
                    title={listSectionTitle}
                  >
                    {truncateBreadcrumbSegment(listSectionTitle)}
                  </span>
                </Fragment>
              ) : null}
              {parentTrail.map((p) => (
                <Fragment key={p.id}>
                  <RightOutlined className="aimlink-task-drawer__crumb-sep" aria-hidden />
                  <button
                    type="button"
                    className="aimlink-task-drawer__crumb aimlink-task-drawer__crumb--link"
                    title={p.headline?.trim() || undefined}
                    onClick={() => openNestedTask(p.id)}
                  >
                    {truncateBreadcrumbSegment(p.headline || 'Untitled')}
                  </button>
                </Fragment>
              ))}
            </div>
            <div className="aimlink-task-drawer__title-row">
              <div className="aimlink-task-drawer__title-main">
                <Input.TextArea
                  className="aimlink-task-drawer__headline-input"
                  key={`hl-${task.id}-${task.headline}`}
                  defaultValue={task.headline}
                  bordered={false}
                  autoSize={{ minRows: 1, maxRows: 12 }}
                  onBlur={(e) => {
                    const v = e.target.value.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
                    if (v && v !== task.headline) void saveField({ headline: v }, { quiet: true });
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    if ((e.nativeEvent as KeyboardEvent).isComposing) return;
                    e.preventDefault();
                    (e.currentTarget as HTMLTextAreaElement).blur();
                  }}
                />
              </div>
            </div>
            <div className="aimlink-task-drawer__title-tags">
              <div className="aimlink-task-drawer__title-tags-left">
                <span className="aimlink-task-drawer__type-tag-shell">
                  <span className="aimlink-task-drawer__type-tag-expand-icon" aria-hidden>
                    <DownOutlined />
                  </span>
                  <Select
                    size="small"
                    className="aimlink-task-drawer__type-tag-select"
                    style={{ width: 'max-content', maxWidth: '100%' }}
                    dropdownMatchSelectWidth={false}
                    suffixIcon={null}
                    optionFilterProp="label"
                    value={task.blueprint_id}
                    options={blueprintOptions}
                    onChange={(v) => void onBlueprintChange(v as string)}
                  />
                </span>
                <Tag className="aimlink-task-drawer__meta-tag aimlink-ui-data-tag--reference">
                  {resolveTaskReferenceDisplay(task.id, task.reference_code, task.created_at ?? null)}
                </Tag>
                <button
                  type="button"
                  className="aimlink-task-drawer__focus"
                  onClick={() => void focusTimer.focusTask({ id: task.id, headline: task.headline })}
                >
                  Focus
                </button>
              </div>
              {canUsePdcaActions && pdcaPhase && pdcaPhase !== 'archived' ? (
                <div
                  className={
                    workflowActionsIsPair
                      ? 'aimlink-task-drawer__workflow-actions aimlink-task-drawer__workflow-actions--pair'
                      : 'aimlink-task-drawer__workflow-actions'
                  }
                >
                  {pdcaPhase === 'planning' ? (
                    <Button
                      type="primary"
                      size="small"
                      className="aimlink-task-drawer__take-on"
                      disabled={loading || pdcaActionBusy}
                      onClick={takeOn}
                    >
                      Take On
                    </Button>
                  ) : null}
                  {pdcaPhase === 'doing' && isPdcaAssignee ? (
                    <Button
                      type="primary"
                      size="small"
                      disabled={loading || pdcaActionBusy}
                      onClick={() =>
                        setWorkflowOutcomeModal({
                          kind: 'mark_done',
                          title: 'Mark as Done',
                          outcomeLabel: 'Mark as Done',
                          targetPhase: 'checking',
                        })
                      }
                    >
                      Mark as Done
                    </Button>
                  ) : null}
                  {pdcaPhase === 'doing' && !isPdcaAssignee ? (
                    <Button
                      type="primary"
                      size="small"
                      disabled={loading || pdcaActionBusy || !task.assignee_user_id}
                      onClick={() => void sendUrgeAlert(task.assignee_user_id, 'assignee', 'doing')}
                    >
                      Urge
                    </Button>
                  ) : null}
                  {pdcaPhase === 'checking' && isPdcaAssignee ? (
                    <>
                      <Button
                        type="default"
                        size="small"
                        disabled={loading || pdcaActionBusy}
                        onClick={() =>
                          setWorkflowOutcomeModal({
                            kind: 'recall',
                            title: 'Recall to Doing',
                            outcomeLabel: 'Recall',
                            targetPhase: 'doing',
                          })
                        }
                      >
                        Recall
                      </Button>
                      <Button
                        type="primary"
                        size="small"
                        disabled={loading || pdcaActionBusy || !task.reviewer_user_id}
                        onClick={() => void sendUrgeAlert(task.reviewer_user_id, 'reviewer', 'checking')}
                      >
                        Urge
                      </Button>
                    </>
                  ) : null}
                  {pdcaPhase === 'checking' && isPdcaReviewer ? (
                    <>
                      <Button
                        type="primary"
                        size="small"
                        disabled={loading || pdcaActionBusy}
                        onClick={() =>
                          setWorkflowOutcomeModal({
                            kind: 'confirm',
                            title: 'Confirm completion',
                            outcomeLabel: 'Confirm',
                            targetPhase: 'archived',
                          })
                        }
                      >
                        Confirm
                      </Button>
                      <Button
                        danger
                        type="default"
                        size="small"
                        disabled={loading || pdcaActionBusy}
                        onClick={() =>
                          setWorkflowOutcomeModal({
                            kind: 'reject',
                            title: 'Reject back to Doing',
                            outcomeLabel: 'Reject',
                            targetPhase: 'doing',
                          })
                        }
                      >
                        Reject
                      </Button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </>
      ) : (
        <div className="aimlink-task-drawer__breadcrumb">
          <span
            className="aimlink-task-drawer__crumb aimlink-task-drawer__crumb--project"
            title={headerMetaTaskId ? projectTitle || undefined : undefined}
          >
            {headerMetaTaskId && projectTitle.trim() ? truncateBreadcrumbSegment(projectTitle) : '…'}
          </span>
        </div>
      )}
    </div>
  );

  return (
    <Drawer
      title={drawerTitle}
      width={900}
      placement="right"
      visible={!!openTaskId}
      closable={false}
      onClose={closeDrawer}
      maskClosable
      keyboard
      destroyOnClose
      className={`aimlink-task-drawer${headerElevated ? ' aimlink-task-drawer--header-elevated' : ''}${
        logFooterFused ? ' aimlink-task-drawer--log-footer-fused' : ''
      }${task ? ' aimlink-task-drawer--has-ribbon' : ''}${task ? ` aimlink-task-drawer--ribbon-${drawerWorkflowRibbonTone}` : ''}`}
      style={
        task
          ? ({ ['--aimlink-task-ribbon-label' as string]: JSON.stringify(drawerWorkflowRibbonLabel) } as React.CSSProperties)
          : undefined
      }
    >
      {!task ? (
        <div className="aimlink-task-drawer__body-loading-only">
          <Spin />
        </div>
      ) : (
        <div className="aimlink-task-drawer__body-stack">
          <div
            ref={scrollRef}
            className="aimlink-task-drawer__scroll"
            onScroll={(e) => {
              const el = e.currentTarget;
              setHeaderElevated(el.scrollTop > 4);
              const threshold = 8;
              setLogFooterFused(el.scrollHeight - el.scrollTop - el.clientHeight <= threshold);
            }}
          >
            <Collapse
              className="aimlink-task-drawer__section-collapse"
              defaultActiveKey={['desc', 'checklist', 'subtasks', 'deps', 'outcomes', 'log']}
            >
              <Panel
                header={<span className="aimlink-task-drawer__panel-header-text">Task description</span>}
                key="desc"
              >
                    <div className="aimlink-task-drawer__panel-body space-y-3">
                      {!referenceCodeColumnSupported ? (
                        <Paragraph type="secondary" className="mb-0 text-xs">
                          Reference code is read-only until <code className="rounded bg-neutral-100 px-1">tasks.reference_code</code> exists
                          (apply latest migration). Edit the title row tag after migration.
                        </Paragraph>
                      ) : null}
                      <TaskScheduleField
                        taskId={task.id}
                        plannedStartOn={task.planned_start_on}
                        dueOn={task.due_on}
                        getPopupContainer={(n) =>
                          (n.closest('.aimlink-task-drawer') as HTMLElement) ?? document.body
                        }
                        onCommit={(patch) => void saveScheduleFields(patch)}
                      />
                      <div>
                        <div className="aimlink-task-drawer__meta-label">Assignee</div>
                        <Select
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          className="w-full"
                          placeholder="Unassigned"
                          value={task.assignee_user_id ?? undefined}
                          options={members.map((m) => ({ value: m.userId, label: m.label }))}
                          onChange={(v) => onAssigneeChange((v as string | undefined) ?? null)}
                        />
                      </div>
                      <div>
                        <div className="aimlink-task-drawer__meta-label">Reviewer</div>
                        <Select
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          className="w-full"
                          placeholder="Unassigned"
                          value={task.reviewer_user_id ?? undefined}
                          options={members.map((m) => ({ value: m.userId, label: m.label }))}
                          onChange={(v) =>
                            void saveField({ reviewer_user_id: (v as string | undefined) ?? null }, { quiet: true })
                          }
                        />
                      </div>
                      <div>
                        <div className="aimlink-task-drawer__meta-label">Observer</div>
                        <Select
                          allowClear
                          showSearch
                          optionFilterProp="label"
                          className="w-full"
                          placeholder="None"
                          value={task.observer_user_id ?? undefined}
                          options={members.map((m) => ({ value: m.userId, label: m.label }))}
                          onChange={(v) =>
                            void saveField({ observer_user_id: (v as string | undefined) ?? null }, { quiet: true })
                          }
                        />
                      </div>
                      <TaskCustomFieldsPanel
                        workspaceId={workspaceId}
                        taskId={task.id}
                        editorUserId={session.user.id}
                      />
                      <div>
                        <div className="aimlink-task-drawer__meta-label">Detailed description</div>
                        <Form layout="vertical" className="mt-1">
                          <Input.TextArea
                            rows={4}
                            key={`body-${task.id}-${task.body ?? ''}`}
                            defaultValue={task.body ?? ''}
                            onBlur={(e) => {
                              const v = e.target.value.trim();
                              if (v !== (task.body ?? '')) void saveField({ body: v || null }, { quiet: true });
                            }}
                          />
                        </Form>
                      </div>
                    </div>
              </Panel>
              <Panel header={<span className="aimlink-task-drawer__panel-header-text">Checklist</span>} key="checklist">
                    <div className="aimlink-task-drawer__panel-body">
                    <TaskChecklistPanel
                      workspaceId={workspaceId}
                      taskId={task.id}
                      members={members}
                      onAssigneeSet={() => void load()}
                    />
                    </div>
              </Panel>
              <Panel header={<span className="aimlink-task-drawer__panel-header-text">Subtasks</span>} key="subtasks">
                    <div className="aimlink-task-drawer__panel-body space-y-1">
                      {children.length === 0 ? (
                        <Text type="secondary" className="text-sm">
                          No subtasks yet.
                        </Text>
                      ) : (
                        children.map((c) => (
                          <div key={c.id} className="aimlink-task-drawer__link-row">
                            <Button type="link" className="h-auto p-0 text-left" onClick={() => openNestedTask(c.id)}>
                              {c.headline}
                            </Button>
                            <span className="flex items-center gap-2">
                              <Text type="secondary" className="text-xs">
                                {c.assignee_user_id ? displayName(profileMap, c.assignee_user_id) : '—'}
                              </Text>
                              <Button
                                type="text"
                                danger
                                size="small"
                                icon={<DeleteOutlined />}
                                onClick={() => softDeleteChild(c.id)}
                              />
                            </span>
                          </div>
                        ))
                      )}
                      <Button
                        type="link"
                        className="mt-2 h-auto p-0"
                        icon={<PlusOutlined />}
                        onClick={() => setSubtaskModalOpen(true)}
                      >
                        Add subtask
                      </Button>
                    </div>
              </Panel>
              <Panel
                header={<span className="aimlink-task-drawer__panel-header-text">Collaborative tasks</span>}
                key="deps"
              >
                    <div className="aimlink-task-drawer__panel-body space-y-3">
                      <div>
                        <Text type="secondary" className="text-xs">
                          Predecessors (upstream)
                        </Text>
                        {predecessors.length === 0 ? (
                          <div className="text-sm text-neutral-400">None</div>
                        ) : (
                          predecessors.map((p) => (
                            <div key={p.id} className="aimlink-task-drawer__link-row">
                              <Button type="link" className="h-auto p-0" onClick={() => openNestedTask(p.upstream_task_id)}>
                                {p.upstream_headline}
                              </Button>
                              <Button type="text" danger size="small" icon={<DeleteOutlined />} onClick={() => removePrecedence(p.id)} />
                            </div>
                          ))
                        )}
                        <Button type="link" className="mt-1 h-auto p-0" icon={<PlusOutlined />} onClick={() => setPredModalOpen(true)}>
                          Add predecessor task
                        </Button>
                      </div>
                      <div>
                        <Text type="secondary" className="text-xs">
                          Successors (downstream)
                        </Text>
                        {successors.length === 0 ? (
                          <div className="text-sm text-neutral-400">None</div>
                        ) : (
                          successors.map((s) => (
                            <div key={s.id} className="aimlink-task-drawer__link-row">
                              <Button type="link" className="h-auto p-0" onClick={() => openNestedTask(s.downstream_task_id)}>
                                {s.downstream_headline}
                              </Button>
                              <Button type="text" danger size="small" icon={<DeleteOutlined />} onClick={() => removePrecedence(s.id)} />
                            </div>
                          ))
                        )}
                        <Button type="link" className="mt-1 h-auto p-0" icon={<PlusOutlined />} onClick={() => setSuccModalOpen(true)}>
                          Add successor task
                        </Button>
                      </div>
                    </div>
              </Panel>
              <Panel header={<span className="aimlink-task-drawer__panel-header-text">Task outcomes</span>} key="outcomes">
                    <div className="aimlink-task-drawer__panel-body">
                      {outcomeMessages.length === 0 ? (
                        <Paragraph type="secondary" className="text-sm" style={{ marginBottom: 8 }}>
                          {'No workflow outcomes yet. System-generated outcomes will appear here once wired.'}
                        </Paragraph>
                      ) : (
                        <div className="max-h-48 space-y-2 overflow-y-auto">
                          {outcomeMessages.map((m) => (
                            <div key={m.id} className="rounded-md border border-neutral-100 p-2">
                              <Text type="secondary" className="text-xs">
                                {displayName(profileMap, m.author_user_id)} · {new Date(m.posted_at).toLocaleString()}
                              </Text>
                              <div className="whitespace-pre-wrap text-sm">{m.content}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
              </Panel>
              <Panel header={<span className="aimlink-task-drawer__panel-header-text">Task log</span>} key="log">
                    <div className="aimlink-task-drawer__panel-body aimlink-task-drawer__log-tabs">
                      <Tabs size="small" activeKey={logTab} onChange={(k) => setLogTab(k as LogKind)}>
                        <TabPane tab="All" key="all" />
                        <TabPane tab="Discuss" key="discussion" />
                        <TabPane tab="Activity log" key="activity" />
                      </Tabs>
                      <div className="aimlink-task-drawer__log-stream">
                        {logLinesForTab.length === 0 ? (
                          <Text type="secondary" className="text-sm">
                            Nothing in this view yet.
                          </Text>
                        ) : (
                          logLinesForTab.map((line) => (
                            <div key={line.key} className="aimlink-task-drawer__log-line">
                              <Text type="secondary" className="text-xs">
                                {new Date(line.at).toLocaleString()}
                                {line.sub ? ` · ${line.sub}` : ''}
                              </Text>
                              <div className="whitespace-pre-wrap text-sm">{line.body}</div>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
              </Panel>
            </Collapse>
          </div>

          {loading ? (
            <div className="aimlink-task-drawer__body-loading-overlay" aria-busy="true" aria-label="Loading task details">
              <Spin size="large" />
            </div>
          ) : null}

          <div className="aimlink-task-drawer__footer-shell">
            <div className="aimlink-task-drawer__footer-card">
              <div className="aimlink-task-drawer__meta-label">Task discussion</div>
              <div className="aimlink-task-drawer__composer-row">
                <TaskDiscussionComposer
                  value={note}
                  onChange={setNote}
                  members={mentionMembers}
                  minRows={3}
                  className="aimlink-task-drawer__composer-input"
                  disabled={loading}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      void postMessage();
                    }
                  }}
                />
                <Button
                  type="primary"
                  disabled={loading || !note.trim()}
                  loading={posting}
                  onClick={() => void postMessage()}
                >
                  Post
                </Button>
              </div>
            </div>
          </div>

          <Modal
            title="Add subtask"
            visible={subtaskModalOpen}
            onCancel={() => setSubtaskModalOpen(false)}
            onOk={() => void addSubtask()}
            confirmLoading={subtaskSaving}
            okText="Create"
          >
            <Input
              placeholder="Subtask title"
              value={subtaskHeadline}
              onChange={(e) => setSubtaskHeadline(e.target.value)}
              onPressEnter={() => void addSubtask()}
            />
          </Modal>

          <Modal
            title="Add predecessor"
            visible={predModalOpen}
            onCancel={() => setPredModalOpen(false)}
            footer={[
              <Button key="c" onClick={() => setPredModalOpen(false)}>
                Cancel
              </Button>,
              <Button key="o" type="primary" loading={linkSaving} disabled={!predPick} onClick={() => void addPredecessor()}>
                Add
              </Button>,
            ]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              className="w-full"
              placeholder="Select upstream task"
              value={predPick ?? undefined}
              onChange={(v) => setPredPick(v as string)}
              options={predOptions}
            />
          </Modal>

          <Modal
            title="Add successor"
            visible={succModalOpen}
            onCancel={() => setSuccModalOpen(false)}
            footer={[
              <Button key="c" onClick={() => setSuccModalOpen(false)}>
                Cancel
              </Button>,
              <Button key="o" type="primary" loading={linkSaving} disabled={!succPick} onClick={() => void addSuccessor()}>
                Add
              </Button>,
            ]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              className="w-full"
              placeholder="Select downstream task"
              value={succPick ?? undefined}
              onChange={(v) => setSuccPick(v as string)}
              options={succOptions}
            />
          </Modal>

          <Modal
            title={workflowOutcomeModal?.title}
            visible={!!workflowOutcomeModal}
            destroyOnClose
            onCancel={() => {
              setWorkflowOutcomeModal(null);
              setWorkflowOutcomeNote('');
            }}
            confirmLoading={pdcaActionBusy}
            okText="Confirm"
            onOk={() => void onWorkflowOutcomeModalOk()}
          >
            <Paragraph type="secondary" className="mb-3">
              This will be recorded under Task outcomes with your comment.
            </Paragraph>
            <Input.TextArea
              rows={4}
              value={workflowOutcomeNote}
              onChange={(e) => setWorkflowOutcomeNote(e.target.value)}
              placeholder="Comment (required)…"
            />
          </Modal>
        </div>
      )}
    </Drawer>
  );
}
