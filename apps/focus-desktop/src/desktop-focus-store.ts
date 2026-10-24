import { focusInvoke as invoke } from './host';
import type { FocusHistoryItem, FocusLogStore, FocusSessionDraft, FocusSessionPatch } from '@/lib/focus-log-store';
import type { FocusPersisted } from '@/lib/focus-timer-model';

type TodoRow = { id: string; headline: string };

export function createDesktopFocusStore(ownerKey: string): FocusLogStore {
  const accountUserId = ownerKey === 'local' ? null : ownerKey;
  return {
    allowsOffline: true,

    async listOwnTodos(workspaceId, _userId) {
      const rows = await invoke<TodoRow[]>('list_own_todos', { ownerKey, workspaceId });
      return rows;
    },

    async listSessionEntries(sessionId) {
      const rows = await invoke<Array<{ id: string; comment: string; elapsedMs: number; createdAt: string; taskId: string | null }>>(
        'list_session_entries',
        { sessionId },
      );
      return rows.map((row) => ({
        id: row.id,
        comment: row.comment,
        elapsed_ms: row.elapsedMs,
        created_at: row.createdAt,
        task_id: row.taskId,
      }));
    },

    async insertSession(row: FocusSessionDraft) {
      await invoke('insert_focus_session', {
        row: { ...row, ownerKey, userId: row.userId ?? accountUserId },
      });
    },

    async updateSession(sessionId, _userId, patch: FocusSessionPatch) {
      await invoke('update_focus_session', {
        id: sessionId,
        patch: {
          status: patch.status,
          phase: patch.phase,
          workMinutes: patch.workMinutes,
          restMinutes: patch.restMinutes,
          pausedMs: patch.pausedMs,
          roundsCompleted: patch.roundsCompleted,
          taskId: patch.taskId ?? undefined,
          clearTask: patch.taskId === null,
          endedAt: patch.endedAt ?? undefined,
        },
      });
    },

    async insertEntry(state: FocusPersisted, text, elapsedMs) {
      if (!state.sessionId) throw new Error('Start the timer before adding a comment.');
      await invoke('insert_focus_entry', {
        row: {
          id: crypto.randomUUID(),
          ownerKey,
          sessionId: state.sessionId,
          workspaceId: state.workspaceId,
          userId: state.userId ?? accountUserId,
          taskId: state.taskId,
          elapsedMs: Math.max(0, Math.round(elapsedMs)),
          comment: text.trim(),
          createdAt: new Date().toISOString(),
        },
      });
    },

    async listHistory(workspaceId, _userId) {
      const rows = await invoke<
        Array<{ id: string; comment: string; elapsedMs: number; createdAt: string; taskId: string | null; taskHeadline: string | null }>
      >('list_focus_history', { ownerKey, workspaceId });
      return rows.map(
        (row): FocusHistoryItem => ({
          id: row.id,
          comment: row.comment,
          elapsed_ms: row.elapsedMs,
          created_at: row.createdAt,
          task_id: row.taskId,
          task_headline: row.taskHeadline,
        }),
      );
    },

    async loadRuntime() {
      const raw = await invoke<string | null>('load_timer', { ownerKey });
      if (!raw) return null;
      try {
        return JSON.parse(raw) as FocusPersisted;
      } catch {
        return null;
      }
    },

    async saveRuntime(state) {
      await invoke('save_timer', { ownerKey, value: JSON.stringify(state) });
    },
  };
}
