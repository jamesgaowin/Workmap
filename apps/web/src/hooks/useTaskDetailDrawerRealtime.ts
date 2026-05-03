import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import type { RealtimeChannel } from '@supabase/supabase-js';

type Args = {
  taskId: string | null;
  workspaceId: string | null | undefined;
  /** When false, no channel (e.g. unauthenticated shell). */
  enabled: boolean;
  onInvalidate: () => void;
};

/**
 * Subscribes to Postgres changes for the task detail drawer: task row, subtasks, discussion,
 * activity log, workflow history, precedence links. RLS on the server decides which events arrive.
 */
export function useTaskDetailDrawerRealtime({ taskId, workspaceId, enabled, onInvalidate }: Args) {
  const onInvalidateRef = useRef(onInvalidate);
  onInvalidateRef.current = onInvalidate;

  useEffect(() => {
    if (!enabled || !taskId || !workspaceId) return;

    const schedule = () => {
      onInvalidateRef.current();
    };

    const topic = `task-drawer:${workspaceId}:${taskId}`;
    const channel: RealtimeChannel = supabase
      .channel(topic)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks', filter: `id=eq.${taskId}` },
        schedule,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tasks', filter: `parent_task_id=eq.${taskId}` },
        schedule,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'task_thread_messages', filter: `task_id=eq.${taskId}` },
        schedule,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'activity_timeline_events', filter: `task_id=eq.${taskId}` },
        schedule,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'task_workflow_history', filter: `task_id=eq.${taskId}` },
        schedule,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'task_precedence_links',
          filter: `downstream_task_id=eq.${taskId}`,
        },
        schedule,
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'task_precedence_links',
          filter: `upstream_task_id=eq.${taskId}`,
        },
        schedule,
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [taskId, workspaceId, enabled]);
}
