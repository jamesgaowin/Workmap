import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Drawer, Form, Input, Select, Space, Spin, Typography, message } from 'antd';
import { TaskChecklistPanel } from '@/components/TaskChecklistPanel';
import { TaskCustomFieldsPanel } from '@/components/TaskCustomFieldsPanel';
import { WorkspaceCustomFieldsPanel } from '@/components/WorkspaceCustomFieldsPanel';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
import type { CanonicalPhase, DefaultAccountableParty } from '@/lib/domain-model';
import { CANONICAL_PHASE_OPTIONS, defaultAccountableLabel } from '@/lib/domain-model';
import { fetchCanonicalPhaseAccountableMap } from '@/lib/domain-registry';
import { fetchProfilesMap } from '@/lib/project-workflow';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';

const { Text, Paragraph } = Typography;

type TaskRow = {
  id: string;
  project_id: string;
  blueprint_id: string;
  headline: string;
  body: string | null;
  assignee_user_id: string | null;
  confirmer_user_id: string | null;
  supervisor_user_id: string | null;
  assigned_by_user_id: string | null;
  created_by_user_id: string;
  canonical_phase: CanonicalPhase;
  workflow_state_id: string | null;
  due_on: string | null;
  planned_start_on: string | null;
};

type MsgRow = { id: string; author_user_id: string; content: string; posted_at: string };

function displayName(map: Map<string, { full_name: string | null }>, userId: string): string {
  const n = map.get(userId)?.full_name;
  if (n && n.trim()) return n;
  return `${userId.slice(0, 8)}…`;
}

export function TaskDetailDrawer() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { openTaskId, openTask } = useTaskDrawer();
  const { session, workspaceId } = useWorkspace();
  const [loading, setLoading] = useState(false);
  const [task, setTask] = useState<TaskRow | null>(null);
  const [states, setStates] = useState<{ id: string; display_label: string; canonical_phase_anchor: CanonicalPhase | null }[]>(
    [],
  );
  const [phaseAccountable, setPhaseAccountable] = useState<Map<CanonicalPhase, DefaultAccountableParty>>(new Map());
  const [members, setMembers] = useState<{ userId: string; label: string }[]>([]);
  const [messages, setMessages] = useState<MsgRow[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());
  const [posting, setPosting] = useState(false);
  const [note, setNote] = useState('');
  const [mentionUserIds, setMentionUserIds] = useState<string[]>([]);
  const [expandedCommentFieldsId, setExpandedCommentFieldsId] = useState<string | null>(null);

  useEffect(() => {
    void fetchCanonicalPhaseAccountableMap().then(setPhaseAccountable);
  }, []);

  useEffect(() => {
    setExpandedCommentFieldsId(null);
  }, [openTaskId]);

  const load = useCallback(async () => {
    if (!openTaskId) {
      setTask(null);
      return;
    }
    setLoading(true);
    try {
      const { data: t, error: te } = await supabase
        .from('work_tasks')
        .select(
          'id, project_id, headline, body, assignee_user_id, confirmer_user_id, supervisor_user_id, assigned_by_user_id, created_by_user_id, canonical_phase, workflow_state_id, blueprint_id, due_on, planned_start_on',
        )
        .eq('id', openTaskId)
        .maybeSingle();
      if (te || !t) {
        message.error(toErrorMessage(te, 'Task not found.'));
        openTask(null);
        return;
      }
      const row = {
        ...(t as TaskRow),
        canonical_phase: ((t as TaskRow).canonical_phase ?? 'planning') as CanonicalPhase,
      };
      setTask(row);

      const { data: st } = await supabase
        .from('task_workflow_states')
        .select('id, display_label, canonical_phase_anchor')
        .eq('blueprint_id', row.blueprint_id)
        .order('list_position', { ascending: true });
      setStates(
        (st ?? []) as { id: string; display_label: string; canonical_phase_anchor: CanonicalPhase | null }[],
      );

      const { data: grants } = await supabase
        .from('project_access_grants')
        .select('granted_user_id')
        .eq('project_id', row.project_id);
      const ids = [...new Set((grants ?? []).map((g) => g.granted_user_id))];
      const pmap = await fetchProfilesMap(ids);
      setProfileMap(pmap);
      setMembers(
        ids.map((userId) => ({
          userId,
          label: displayName(pmap, userId),
        })),
      );

      const { data: th } = await supabase
        .from('task_thread_messages')
        .select('id, author_user_id, content, posted_at')
        .eq('task_id', openTaskId)
        .order('posted_at', { ascending: true });
      setMessages((th ?? []) as MsgRow[]);
      const msgAuthors = [...new Set((th ?? []).map((m) => m.author_user_id))];
      if (msgAuthors.length) {
        const extra = await fetchProfilesMap(msgAuthors);
        setProfileMap((prev) => new Map([...prev, ...extra]));
      }
    } finally {
      setLoading(false);
    }
  }, [openTaskId, openTask]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveField = async (patch: Partial<TaskRow>) => {
    if (!openTaskId || !task) return;
    const { error } = await supabase.from('work_tasks').update(patch).eq('id', openTaskId);
    if (error) {
      message.error(toErrorMessage(error, 'Could not save task.'));
      return;
    }
    message.success('Saved.');
    setTask({ ...task, ...patch });
  };

  const onWorkflowStateChange = async (stateId: string) => {
    if (!task) return;
    const st = states.find((s) => s.id === stateId);
    const anchor = st?.canonical_phase_anchor ?? null;
    const patch: Partial<TaskRow> = { workflow_state_id: stateId };
    if (anchor) patch.canonical_phase = anchor;
    await saveField(patch);
  };

  const onAssigneeChange = (next: string | null) => {
    if (!task) return;
    const patch: Partial<TaskRow> = { assignee_user_id: next };
    if (next !== task.assignee_user_id) patch.assigned_by_user_id = session.user.id;
    void saveField(patch);
  };

  const postMessage = async () => {
    if (!openTaskId || !note.trim()) return;
    setPosting(true);
    try {
      const { data: inserted, error } = await supabase
        .from('task_thread_messages')
        .insert({
          workspace_id: workspaceId,
          task_id: openTaskId,
          author_user_id: session.user.id,
          content: note.trim(),
        })
        .select('id')
        .single();
      if (error || !inserted) throw error ?? new Error('No message id.');
      const mids = mentionUserIds.filter((id) => id && id !== session.user.id);
      if (mids.length) {
        const { error: me } = await supabase.from('task_thread_mentions').insert(
          mids.map((mentioned_user_id) => ({
            message_id: inserted.id,
            mentioned_user_id,
          })),
        );
        if (me) throw me;
      }
      setNote('');
      setMentionUserIds([]);
      await load();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not post message.'));
    } finally {
      setPosting(false);
    }
  };

  /** Clears `?task=` so ProjectDetailPage URL sync does not immediately re-open the drawer after mask close. */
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

  return (
    <Drawer
      title={task?.headline ?? 'Task'}
      width={520}
      visible={!!openTaskId}
      onClose={closeDrawer}
      maskClosable
      keyboard
      destroyOnClose
    >
      {loading || !task ? (
        <div className="flex justify-center py-12">
          <Spin />
        </div>
      ) : (
        <Space direction="vertical" size="large" style={{ width: '100%' }}>
          <div>
            <Text type="secondary">Workflow status</Text>
            <div className="mt-1">
              <Select
                style={{ width: '100%' }}
                value={task.workflow_state_id ?? undefined}
                options={states.map((s) => ({ value: s.id, label: s.display_label }))}
                onChange={(v) => void onWorkflowStateChange(v as string)}
              />
            </div>
          </div>
          <div>
            <Text type="secondary">Canonical phase</Text>
            <div className="mt-1">
              <Select
                style={{ width: '100%' }}
                value={task.canonical_phase}
                options={CANONICAL_PHASE_OPTIONS}
                onChange={(v) => void saveField({ canonical_phase: v as CanonicalPhase })}
              />
            </div>
            <Text type="secondary" className="mt-1 block text-xs">
              Default accountable:{' '}
              {defaultAccountableLabel(phaseAccountable.get(task.canonical_phase) ?? 'none')}
            </Text>
          </div>
          <div>
            <Text type="secondary">Planned start</Text>
            <div className="mt-1">
              <Input
                type="date"
                key={`ps-${task.id}-${task.planned_start_on ?? ''}`}
                defaultValue={task.planned_start_on ?? ''}
                onBlur={(e) => {
                  const v = e.target.value.trim() || null;
                  if (v !== (task.planned_start_on ?? null)) void saveField({ planned_start_on: v });
                }}
              />
            </div>
          </div>
          <div>
            <Text type="secondary">Due date</Text>
            <div className="mt-1">
              <Input
                type="date"
                key={`due-${task.id}-${task.due_on ?? ''}`}
                defaultValue={task.due_on ?? ''}
                onBlur={(e) => {
                  const v = e.target.value.trim() || null;
                  if (v !== (task.due_on ?? null)) void saveField({ due_on: v });
                }}
              />
            </div>
          </div>
          <div>
            <Text type="secondary">Executor (assignee)</Text>
            <div className="mt-1">
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                style={{ width: '100%' }}
                placeholder="Unassigned"
                value={task.assignee_user_id ?? undefined}
                options={members.map((m) => ({ value: m.userId, label: m.label }))}
                onChange={(v) => onAssigneeChange((v as string | undefined) ?? null)}
              />
            </div>
          </div>
          <div>
            <Text type="secondary">Reviewer (confirmer)</Text>
            <div className="mt-1">
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                style={{ width: '100%' }}
                placeholder="Unassigned"
                value={task.confirmer_user_id ?? undefined}
                options={members.map((m) => ({ value: m.userId, label: m.label }))}
                onChange={(v) => void saveField({ confirmer_user_id: (v as string | undefined) ?? null })}
              />
            </div>
          </div>
          <div>
            <Text type="secondary">Supervisor</Text>
            <div className="mt-1">
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                style={{ width: '100%' }}
                placeholder="None"
                value={task.supervisor_user_id ?? undefined}
                options={members.map((m) => ({ value: m.userId, label: m.label }))}
                onChange={(v) => void saveField({ supervisor_user_id: (v as string | undefined) ?? null })}
              />
            </div>
          </div>
          <TaskChecklistPanel workspaceId={workspaceId} taskId={task.id} />
          <TaskCustomFieldsPanel workspaceId={workspaceId} taskId={task.id} editorUserId={session.user.id} />
          <div>
            <Text type="secondary">Description</Text>
            <Form layout="vertical" className="mt-1">
              <Input.TextArea
                rows={4}
                defaultValue={task.body ?? ''}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v !== (task.body ?? '')) void saveField({ body: v || null });
                }}
              />
            </Form>
          </div>
          <div>
            <Text strong>Discussion</Text>
            <div className="mt-2 max-h-64 space-y-3 overflow-y-auto border border-neutral-200 p-3">
              {messages.length === 0 ? (
                <Paragraph type="secondary" style={{ marginBottom: 0 }}>
                  No messages yet.
                </Paragraph>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="space-y-2">
                    <Text type="secondary" className="text-xs">
                      {displayName(profileMap, m.author_user_id)} · {new Date(m.posted_at).toLocaleString()}
                    </Text>
                    <div className="whitespace-pre-wrap text-sm">{m.content}</div>
                    <Button
                      type="link"
                      size="small"
                      className="h-auto p-0"
                      onClick={() =>
                        setExpandedCommentFieldsId((cur) => (cur === m.id ? null : m.id))
                      }
                    >
                      {expandedCommentFieldsId === m.id ? 'Hide custom fields' : 'Custom fields on this comment'}
                    </Button>
                    {expandedCommentFieldsId === m.id ? (
                      <WorkspaceCustomFieldsPanel
                        workspaceId={workspaceId}
                        hostRecordId={m.id}
                        appliesTo="task_comment"
                        editorUserId={session.user.id}
                        sectionTitle="Comment custom fields"
                      />
                    ) : null}
                  </div>
                ))
              )}
            </div>
            <Select
              mode="multiple"
              allowClear
              showSearch
              optionFilterProp="label"
              className="mb-2"
              style={{ width: '100%' }}
              placeholder="Mention participants (optional)"
              value={mentionUserIds}
              onChange={(v) => setMentionUserIds(v as string[])}
              options={members.map((m) => ({ value: m.userId, label: m.label }))}
            />
            <Input.TextArea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Write a comment…"
              autoSize={{ minRows: 2, maxRows: 6 }}
              className="mb-2"
            />
            <Button type="primary" loading={posting} onClick={() => void postMessage()}>
              Post
            </Button>
          </div>
        </Space>
      )}
    </Drawer>
  );
}
