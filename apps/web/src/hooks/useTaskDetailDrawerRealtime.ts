import { useEffect, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { ensureRealtimeAuthFromSession } from '@/lib/realtime-auth';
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

    let cancelled = false;
    let channel: RealtimeChannel | null = null;

    const schedule = () => {
      onInvalidateRef.current();
    };

    void (async () => {
      try {
        await ensureRealtimeAuthFromSession();
      } catch (e) {
        if (import.meta.env.DEV) console.warn('[useTaskDetailDrawerRealtime] setAuth', e);
      }
      if (cancelled) return;

      const topic = `task-drawer:${workspaceId}:${taskId}`;
      channel = supabase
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
        .subscribe((status, err) => {
          if (import.meta.env.DEV && status !== 'SUBSCRIBED' && status !== 'CLOSED') {
            console.warn('[useTaskDetailDrawerRealtime]', status, err);
          }
        });

      if (cancelled && channel) {
        void supabase.removeChannel(channel);
        channel = null;
      }
    })();

    return () => {
      cancelled = true;
      if (channel) {
        void supabase.removeChannel(channel);
        channel = null;
      }
    };
  }, [taskId, workspaceId, enabled]);
}
