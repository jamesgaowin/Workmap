import { useCallback, useEffect, useState } from 'react';
import { Button, Checkbox, Input, Select, Typography, message } from 'antd';
import { supabase } from '@/lib/supabase';
import { ensureRealtimeAuthFromSession } from '@/lib/realtime-auth';
import { toErrorMessage } from '@/lib/supabase-error';
import { useRealtimeDebouncedFn } from '@/lib/realtime-debounce';

const { Text } = Typography;

export type ChecklistItemRow = {
  id: string;
  title: string;
  is_done: boolean;
  list_position: number;
  assignee_user_id: string | null;
};

type Props = {
  workspaceId: string;
  taskId: string;
  members: { userId: string; label: string }[];
  onAssigneeSet?: () => void;
};

export function TaskChecklistPanel({ workspaceId, taskId, members, onAssigneeSet }: Props) {
  const [items, setItems] = useState<ChecklistItemRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('task_checklist_items')
      .select('id, title, is_done, list_position, assignee_user_id')
      .eq('task_id', taskId)
      .order('list_position', { ascending: true });
    setLoading(false);
    if (error) {
      if (error.message.includes('task_checklist_items') || error.message.includes('assignee_user_id')) {
        setItems([]);
        return;
      }
      message.error(toErrorMessage(error, 'Could not load checklist.'));
      setItems([]);
      return;
    }
    setItems((data ?? []) as ChecklistItemRow[]);
  }, [taskId]);

  useEffect(() => {
    void load();
  }, [load]);

  const debouncedLoad = useRealtimeDebouncedFn(() => void load(), 220);

  useEffect(() => {
    if (!taskId) return;
    let cancelled = false;
    let ch: ReturnType<typeof supabase.channel> | null = null;
    void (async () => {
      try {
        await ensureRealtimeAuthFromSession();
      } catch (e) {
        if (import.meta.env.DEV) console.warn('[TaskChecklistPanel realtime] setAuth', e);
      }
      if (cancelled) return;
      ch = supabase
        .channel(`task-checklist:${taskId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'task_checklist_items', filter: `task_id=eq.${taskId}` },
          debouncedLoad,
        )
        .subscribe();
      if (cancelled && ch) {
        void supabase.removeChannel(ch);
        ch = null;
      }
    })();
    return () => {
      cancelled = true;
      if (ch) void supabase.removeChannel(ch);
    };
  }, [taskId, debouncedLoad]);

  const addItem = async () => {
    const title = draft.trim();
    if (!title) return;
    setSaving(true);
    try {
      const nextPos = items.length ? Math.max(...items.map((i) => i.list_position)) + 1 : 0;
      const { error } = await supabase.from('task_checklist_items').insert({
        workspace_id: workspaceId,
        task_id: taskId,
        title,
        is_done: false,
        list_position: nextPos,
      });
      if (error) throw error;
      setDraft('');
      await load();
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not add checklist item.'));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (row: ChecklistItemRow, checked: boolean) => {
    const { error } = await supabase.from('task_checklist_items').update({ is_done: checked }).eq('id', row.id);
    if (error) message.error(toErrorMessage(error, 'Could not update item.'));
    else setItems((prev) => prev.map((i) => (i.id === row.id ? { ...i, is_done: checked } : i)));
  };

  const setAssignee = async (row: ChecklistItemRow, userId: string | null) => {
    const { error } = await supabase.from('task_checklist_items').update({ assignee_user_id: userId }).eq('id', row.id);
    if (error) {
      message.error(toErrorMessage(error, 'Could not set check item owner.'));
      return;
    }
    setItems((prev) => prev.map((i) => (i.id === row.id ? { ...i, assignee_user_id: userId } : i)));
    if (userId) onAssigneeSet?.();
  };

  if (loading) {
    return (
      <div>
        <Text type="secondary">Checklist</Text>
        <div className="mt-1 text-sm text-neutral-500">Loading…</div>
      </div>
    );
  }

  return (
    <div>
      <Text type="secondary" className="text-xs">
        Check item owners sync to the task reviewer when set.
      </Text>
      <div className="mt-2 space-y-2">
        {items.length === 0 ? (
          <Text type="secondary" className="text-sm">
            No check items yet.
          </Text>
        ) : (
          items.map((it) => (
            <div key={it.id} className="flex flex-wrap items-center gap-2 border-b border-neutral-100 py-2 last:border-0">
              <Checkbox checked={it.is_done} onChange={(e) => void toggle(it, e.target.checked)} />
              <span className={it.is_done ? 'min-w-0 flex-1 text-sm text-neutral-400 line-through' : 'min-w-0 flex-1 text-sm'}>
                {it.title}
              </span>
              <Select
                allowClear
                showSearch
                optionFilterProp="label"
                size="small"
                className="min-w-[140px]"
                placeholder="Reviewer"
                value={it.assignee_user_id ?? undefined}
                options={members.map((m) => ({ value: m.userId, label: m.label }))}
                onChange={(v) => void setAssignee(it, (v as string | undefined) ?? null)}
              />
            </div>
          ))
        )}
        <div className="flex w-full gap-2 pt-1">
          <Input
            className="min-w-0 flex-1"
            placeholder="New check item…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onPressEnter={() => void addItem()}
          />
          <Button type="default" loading={saving} onClick={() => void addItem()}>
            Add
          </Button>
        </div>
      </div>
    </div>
  );
}
