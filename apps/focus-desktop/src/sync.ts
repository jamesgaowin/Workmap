import { focusInvoke as invoke } from './host';
import { formatFocusLogLine } from '@/lib/focus-timer-model';
import { supabase } from './supabase';

type PendingSession = {
  id: string;
  workspaceId: string | null;
  userId: string | null;
  taskId: string | null;
  status: 'running' | 'paused' | 'stopped';
  phase: 'work' | 'rest';
  workMinutes: number;
  restMinutes: number;
  startedAt: string;
  endedAt: string | null;
  pausedMs: number;
  roundsCompleted: number;
  updatedAt: string;
};

type PendingEntry = {
  id: string;
  sessionId: string;
  workspaceId: string | null;
  userId: string | null;
  taskId: string | null;
  elapsedMs: number;
  comment: string;
  threadMessageId: string | null;
  createdAt: string;
};

export function rememberedWorkspaceId(userId: string): string | null {
  return localStorage.getItem(`focusing.workspaceId.${userId}`);
}

export function rememberWorkspaceId(userId: string, workspaceId: string) {
  localStorage.setItem(`focusing.workspaceId.${userId}`, workspaceId);
}

export async function countLocalFocus(): Promise<number> {
  return invoke<number>('count_local_focus');
}

export async function claimLocalFocus(userId: string, workspaceId: string): Promise<void> {
  await invoke('claim_local_focus', { userId, workspaceId });
}

export async function syncFocus(workspaceId: string): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user.id;
  if (!userId || !workspaceId) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  const pending = await invoke<{ sessions: PendingSession[]; entries: PendingEntry[] }>('pending_focus', {
    ownerKey: userId,
  });

  for (const session of pending.sessions) {
    if (!session.workspaceId || !session.userId) continue;
    const existing = await supabase
      .from('task_focus_sessions')
      .select('updated_at')
      .eq('id', session.id)
      .maybeSingle();
    const remoteUpdated = (existing.data?.updated_at as string | undefined) ?? '';
    if (remoteUpdated && remoteUpdated > session.updatedAt) {
      await invoke('mark_focus_session_synced', { id: session.id });
      continue;
    }
    const { error } = await supabase.from('task_focus_sessions').upsert({
      id: session.id,
      workspace_id: session.workspaceId,
      user_id: session.userId,
      task_id: session.taskId,
      status: session.status,
      phase: session.phase,
      work_minutes: session.workMinutes,
      rest_minutes: session.restMinutes,
      started_at: session.startedAt,
      ended_at: session.endedAt,
      paused_ms: session.pausedMs,
      rounds_completed: session.roundsCompleted,
      updated_at: session.updatedAt,
    });
    if (!error) await invoke('mark_focus_session_synced', { id: session.id });
  }

  for (const entry of pending.entries) {
    if (!entry.workspaceId || !entry.userId) continue;
    let threadId = entry.threadMessageId;
    if (entry.taskId && !threadId) {
      const ins = await supabase
        .from('task_thread_messages')
        .insert({
          workspace_id: entry.workspaceId,
          task_id: entry.taskId,
          author_user_id: entry.userId,
          content: formatFocusLogLine(entry.comment, entry.elapsedMs),
          message_scope: 'focus',
        })
        .select('id')
        .single();
      if (!ins.error) threadId = (ins.data?.id as string | undefined) ?? null;
    }
    const { error } = await supabase.from('task_focus_entries').upsert({
      id: entry.id,
      session_id: entry.sessionId,
      workspace_id: entry.workspaceId,
      task_id: entry.taskId,
      author_user_id: entry.userId,
      elapsed_ms: entry.elapsedMs,
      comment: entry.comment,
      thread_message_id: threadId,
      created_at: entry.createdAt,
    });
    if (!error) await invoke('mark_focus_entry_synced', { id: entry.id, threadMessageId: threadId });
  }

  const history = await supabase
    .from('task_focus_entries')
    .select('id, session_id, workspace_id, author_user_id, task_id, elapsed_ms, comment, thread_message_id, created_at')
    .eq('author_user_id', userId)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(300);
  if (!history.error) {
    for (const row of history.data ?? []) {
      await invoke('save_remote_entry', {
        row: {
          id: row.id,
          sessionId: row.session_id,
          workspaceId: row.workspace_id,
          userId: row.author_user_id,
          taskId: row.task_id,
          elapsedMs: row.elapsed_ms,
          comment: row.comment,
          threadMessageId: row.thread_message_id,
          createdAt: row.created_at,
        },
      });
    }
  }

  const todos = await supabase
    .from('tasks')
    .select('id, headline')
    .eq('workspace_id', workspaceId)
    .is('deleted_at', null)
    .or(`assignee_user_id.eq.${userId},reviewer_user_id.eq.${userId}`)
    .order('updated_at', { ascending: false })
    .limit(200);
  if (!todos.error) {
    await invoke('replace_todo_cache', {
      ownerKey: userId,
      workspaceId,
      todos: (todos.data ?? []).map((row) => ({
        id: row.id as string,
        headline: ((row.headline as string | null) ?? '').trim() || 'Untitled',
      })),
    });
    window.dispatchEvent(new Event('focus-todos-refresh'));
  }
}
