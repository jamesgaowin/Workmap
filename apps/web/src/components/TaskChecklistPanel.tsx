import { useCallback, useEffect, useState } from 'react';
import { Button, Checkbox, Input, Typography, message } from 'antd';
import { supabase } from '@/lib/supabase';
import { toErrorMessage } from '@/lib/supabase-error';

const { Text } = Typography;

type Item = { id: string; title: string; is_done: boolean; list_position: number };

type Props = {
  workspaceId: string;
  taskId: string;
};

export function TaskChecklistPanel({ workspaceId, taskId }: Props) {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('task_checklist_items')
      .select('id, title, is_done, list_position')
      .eq('task_id', taskId)
      .order('list_position', { ascending: true });
    setLoading(false);
    if (error) {
      if (error.message.includes('task_checklist_items')) {
        setItems([]);
        return;
      }
      message.error(toErrorMessage(error, 'Could not load checklist.'));
      setItems([]);
      return;
    }
    setItems((data ?? []) as Item[]);
  }, [taskId]);

  useEffect(() => {
    void load();
  }, [load]);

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

  const toggle = async (row: Item, checked: boolean) => {
    const { error } = await supabase.from('task_checklist_items').update({ is_done: checked }).eq('id', row.id);
    if (error) message.error(toErrorMessage(error, 'Could not update item.'));
    else setItems((prev) => prev.map((i) => (i.id === row.id ? { ...i, is_done: checked } : i)));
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
      <Text type="secondary">Checklist</Text>
      <div className="mt-2 space-y-2">
        {items.length === 0 ? (
          <Text type="secondary" className="text-sm">
            No check items yet.
          </Text>
        ) : (
          items.map((it) => (
            <div key={it.id} className="flex items-start gap-2">
              <Checkbox checked={it.is_done} onChange={(e) => void toggle(it, e.target.checked)} />
              <span className={it.is_done ? 'text-sm text-neutral-400 line-through' : 'text-sm'}>{it.title}</span>
            </div>
          ))
        )}
        <div className="flex w-full gap-2">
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
