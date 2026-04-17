import { useCallback, useEffect, useState } from 'react';
import { Button, Drawer, Form, Input, Select, Space, Spin, Typography, message } from 'antd';
import { useTaskDrawer } from '@/context/TaskDrawerContext';
import { useWorkspace } from '@/context/WorkspaceContext';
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
  const { openTaskId, openTask } = useTaskDrawer();
  const { session, workspaceId } = useWorkspace();
  const [loading, setLoading] = useState(false);
  const [task, setTask] = useState<TaskRow | null>(null);
  const [states, setStates] = useState<{ id: string; display_label: string }[]>([]);
  const [members, setMembers] = useState<{ userId: string; label: string }[]>([]);
  const [messages, setMessages] = useState<MsgRow[]>([]);
  const [profileMap, setProfileMap] = useState<Map<string, { full_name: string | null }>>(new Map());
  const [posting, setPosting] = useState(false);
  const [note, setNote] = useState('');
  const [mentionUserIds, setMentionUserIds] = useState<string[]>([]);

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
          'id, project_id, headline, body, assignee_user_id, confirmer_user_id, workflow_state_id, blueprint_id, due_on, planned_start_on',
        )
        .eq('id', openTaskId)
        .maybeSingle();
      if (te || !t) {
        message.error(toErrorMessage(te, 'Task not found.'));
        openTask(null);
        return;
      }
      const row = t as TaskRow;
      setTask(row);

      const { data: st } = await supabase
        .from('task_workflow_states')
        .select('id, display_label')
        .eq('blueprint_id', row.blueprint_id)
        .order('list_position', { ascending: true });
      setStates((st ?? []) as { id: string; display_label: string }[]);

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

  return (
    <Drawer
      title={task?.headline ?? 'Task'}
      width={520}
      visible={!!openTaskId}
      onClose={() => openTask(null)}
      destroyOnClose
    >
      {loading || !task ? (
        <div className="flex justify-center py-12">
          <Spin />
        </div>
      ) : (
        <Space direction="vertical" size="large" style={{ width: '100%' }}>
          <div>
            <Text type="secondary">Status</Text>
            <div className="mt-1">
              <Select
                style={{ width: '100%' }}
                value={task.workflow_state_id ?? undefined}
                options={states.map((s) => ({ value: s.id, label: s.display_label }))}
                onChange={(v) => void saveField({ workflow_state_id: v })}
              />
            </div>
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
            <Text type="secondary">Responsible (assignee)</Text>
            <div className="mt-1">
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                style={{ width: '100%' }}
                placeholder="Unassigned"
                value={task.assignee_user_id ?? undefined}
                options={members.map((m) => ({ value: m.userId, label: m.label }))}
                onChange={(v) => void saveField({ assignee_user_id: (v as string | undefined) ?? null })}
              />
            </div>
          </div>
          <div>
            <Text type="secondary">Confirmer</Text>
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
                  <div key={m.id}>
                    <Text type="secondary" className="text-xs">
                      {displayName(profileMap, m.author_user_id)} · {new Date(m.posted_at).toLocaleString()}
                    </Text>
                    <div className="whitespace-pre-wrap text-sm">{m.content}</div>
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
