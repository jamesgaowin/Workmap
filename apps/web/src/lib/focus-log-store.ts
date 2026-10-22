import { formatFocusLogLine, type FocusPersisted } from '@/lib/focus-timer-model';
import { supabase } from '@/lib/supabase';

export type FocusTodoOption = { id: string; headline: string };

export type FocusEntry = {
  id: string;
  comment: string;
  elapsed_ms: number;
  created_at: string;
  task_id: string | null;
};

export type FocusHistoryItem = FocusEntry & {
  task_headline: string | null;
};

export type FocusSessionDraft = {
  id: string;
  workspaceId: string | null;
  userId: string | null;
  taskId: string | null;
  status: 'running' | 'paused' | 'stopped';
  phase: 'work' | 'rest';
  workMinutes: number;
  restMinutes: number;
  startedAt: string;
  pausedMs: number;
  roundsCompleted: number;
};

export type FocusSessionPatch = {
  status?: 'running' | 'paused' | 'stopped';
  phase?: 'work' | 'rest';
  workMinutes?: number;
  restMinutes?: number;
  pausedMs?: number;
  roundsCompleted?: number;
  taskId?: string | null;
  endedAt?: string | null;
};

/** Persistence for focus sessions, comments, history, and the Todo snapshot. */
export type FocusLogStore = {
  /** Desktop can time before an account is linked. The web app cannot. */
  allowsOffline: boolean;
  listOwnTodos(workspaceId: string, userId: string): Promise<FocusTodoOption[]>;
  listSessionEntries(sessionId: string): Promise<FocusEntry[]>;
  insertSession(row: FocusSessionDraft): Promise<void>;
  updateSession(sessionId: string, userId: string | null, patch: FocusSessionPatch): Promise<void>;
  insertEntry(state: FocusPersisted, text: string, elapsedMs: number): Promise<void>;
  listHistory(workspaceId: string, userId: string): Promise<FocusHistoryItem[]>;
  loadRuntime?(): Promise<FocusPersisted | null>;
  saveRuntime?(state: FocusPersisted): Promise<void>;
};

function requireAccount(state: FocusPersisted): { workspaceId: string; userId: string } {
  if (!state.workspaceId || !state.userId) {
    throw new Error('Sign in to a workspace before saving focus.');
  }
  return { workspaceId: state.workspaceId, userId: state.userId };
}

export const supabaseFocusLogStore: FocusLogStore = {
  allowsOffline: false,

  async listOwnTodos(workspaceId, userId) {
    const { data, error } = await supabase
      .from('tasks')
      .select('id, headline')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .or(`assignee_user_id.eq.${userId},reviewer_user_id.eq.${userId}`)
      .order('updated_at', { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => ({
      id: row.id as string,
      headline: ((row.headline as string | null) ?? '').trim() || 'Untitled',
    }));
  },

  async listSessionEntries(sessionId) {
    const { data, error } = await supabase
      .from('task_focus_entries')
      .select('id, comment, elapsed_ms, created_at, task_id')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw new Error(error.message);
    return (data ?? []) as FocusEntry[];
  },

  async insertSession(row) {
    if (!row.workspaceId || !row.userId) {
      throw new Error('Sign in to a workspace before starting the timer.');
    }
    const { error } = await supabase.from('task_focus_sessions').insert({
      id: row.id,
      workspace_id: row.workspaceId,
      user_id: row.userId,
      task_id: row.taskId,
      status: row.status,
      phase: row.phase,
      work_minutes: row.workMinutes,
      rest_minutes: row.restMinutes,
      started_at: row.startedAt,
      paused_ms: row.pausedMs,
      rounds_completed: row.roundsCompleted,
    });
    if (error) throw new Error(error.message);
  },

  async updateSession(sessionId, userId, patch) {
    if (!userId) return;
    const { error } = await supabase
      .from('task_focus_sessions')
      .update({
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.phase ? { phase: patch.phase } : {}),
        ...(patch.workMinutes != null ? { work_minutes: patch.workMinutes } : {}),
        ...(patch.restMinutes != null ? { rest_minutes: patch.restMinutes } : {}),
        ...(patch.pausedMs != null ? { paused_ms: patch.pausedMs } : {}),
        ...(patch.roundsCompleted != null ? { rounds_completed: patch.roundsCompleted } : {}),
        ...(patch.taskId !== undefined ? { task_id: patch.taskId } : {}),
        ...(patch.endedAt !== undefined ? { ended_at: patch.endedAt } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', sessionId)
      .eq('user_id', userId);
    if (error) throw new Error(error.message);
  },

  async insertEntry(state, text, elapsedMs) {
    const { workspaceId, userId } = requireAccount(state);
    if (!state.sessionId) throw new Error('Start the timer before adding a comment.');
    const body = formatFocusLogLine(text, elapsedMs);
    let threadId: string | null = null;
    if (state.taskId) {
      const ins = await supabase
        .from('task_thread_messages')
        .insert({
          workspace_id: workspaceId,
          task_id: state.taskId,
          author_user_id: userId,
          content: body,
          message_scope: 'focus',
        })
        .select('id')
        .single();
      if (ins.error) throw new Error(ins.error.message);
      threadId = (ins.data?.id as string | undefined) ?? null;
    }
    const row = await supabase.from('task_focus_entries').insert({
      session_id: state.sessionId,
      workspace_id: workspaceId,
      task_id: state.taskId,
      author_user_id: userId,
      elapsed_ms: Math.max(0, Math.round(elapsedMs)),
      comment: text.trim(),
      thread_message_id: threadId,
    });
    if (row.error) throw new Error(row.error.message);
  },

  async listHistory(workspaceId, userId) {
    const { data, error } = await supabase
      .from('task_focus_entries')
      .select('id, comment, elapsed_ms, created_at, task_id')
      .eq('author_user_id', userId)
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(300);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as FocusHistoryItem[];
    const taskIds = [...new Set(rows.map((row) => row.task_id).filter((id): id is string => Boolean(id)))];
    const titles = new Map<string, string>();
    if (taskIds.length > 0) {
      const { data: tasks } = await supabase.from('tasks').select('id, headline').in('id', taskIds);
      for (const task of tasks ?? []) {
        const row = task as { id: string; headline: string | null };
        if (row.headline?.trim()) titles.set(row.id, row.headline.trim());
      }
    }
    return rows.map((row) => ({
      ...row,
      task_headline: row.task_id ? titles.get(row.task_id) ?? null : null,
    }));
  },
};
