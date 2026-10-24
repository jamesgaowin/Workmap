import * as SQLite from 'expo-sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  owner_key TEXT NOT NULL DEFAULT 'local',
  workspace_id TEXT,
  user_id TEXT,
  task_id TEXT,
  status TEXT NOT NULL,
  phase TEXT NOT NULL,
  work_minutes INTEGER NOT NULL,
  rest_minutes INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  paused_ms INTEGER NOT NULL DEFAULT 0,
  rounds_completed INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  owner_key TEXT NOT NULL DEFAULT 'local',
  session_id TEXT NOT NULL,
  workspace_id TEXT,
  user_id TEXT,
  task_id TEXT,
  elapsed_ms INTEGER NOT NULL,
  comment TEXT NOT NULL,
  thread_message_id TEXT,
  created_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);
CREATE TABLE IF NOT EXISTS todo_cache (
  owner_key TEXT NOT NULL DEFAULT 'local',
  id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  headline TEXT NOT NULL,
  PRIMARY KEY (owner_key, workspace_id, id)
);
CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

type Row = Record<string, unknown>;
type Args = Record<string, unknown>;

let opening: Promise<SQLite.SQLiteDatabase> | null = null;

function database(): Promise<SQLite.SQLiteDatabase> {
  if (!opening) {
    opening = SQLite.openDatabaseAsync('focusing.sqlite').then(async (db) => {
      await db.execAsync(SCHEMA);
      return db;
    });
  }
  return opening;
}

function text(value: unknown): string | null {
  if (value == null || value === '') return null;
  return String(value);
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function nowIso(): string {
  return new Date().toISOString();
}

function entry(row: Row) {
  return {
    id: row.id,
    sessionId: row.sessionId,
    workspaceId: row.workspaceId,
    userId: row.userId,
    taskId: row.taskId,
    elapsedMs: row.elapsedMs,
    comment: row.comment,
    threadMessageId: row.threadMessageId,
    createdAt: row.createdAt,
  };
}

export async function runCommand(cmd: string, args: Args): Promise<unknown> {
  const db = await database();
  switch (cmd) {
    case 'load_timer': {
      const key = `runtime:${String(args.ownerKey ?? 'local')}`;
      const row = await db.getFirstAsync<Row>('SELECT value FROM app_state WHERE key = ?', key);
      return row?.value ?? null;
    }
    case 'save_timer': {
      const key = `runtime:${String(args.ownerKey ?? 'local')}`;
      await db.runAsync(
        'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key,
        String(args.value ?? ''),
      );
      return null;
    }
    case 'list_own_todos': {
      return db.getAllAsync(
        'SELECT id, headline FROM todo_cache WHERE owner_key = ? AND workspace_id = ? ORDER BY headline',
        String(args.ownerKey ?? 'local'),
        String(args.workspaceId ?? ''),
      );
    }
    case 'list_session_entries': {
      const rows = await db.getAllAsync<Row>(
        `SELECT id, session_id AS sessionId, workspace_id AS workspaceId, user_id AS userId, task_id AS taskId,
                elapsed_ms AS elapsedMs, comment, thread_message_id AS threadMessageId, created_at AS createdAt
         FROM entries WHERE session_id = ? ORDER BY created_at DESC LIMIT 30`,
        String(args.sessionId ?? ''),
      );
      return rows.map(entry);
    }
    case 'list_focus_history': {
      return db.getAllAsync(
        `SELECT e.id, e.comment, e.elapsed_ms AS elapsedMs, e.created_at AS createdAt, e.task_id AS taskId, t.headline AS taskHeadline
         FROM entries e
         LEFT JOIN todo_cache t ON t.id = e.task_id AND t.owner_key = e.owner_key
         WHERE e.owner_key = ?
           AND (? = 'local' OR e.workspace_id IS NULL OR e.workspace_id = ?)
         ORDER BY e.created_at DESC LIMIT 300`,
        String(args.ownerKey ?? 'local'),
        String(args.ownerKey ?? 'local'),
        String(args.workspaceId ?? ''),
      );
    }
    case 'insert_focus_session': {
      const row = (args.row ?? {}) as Args;
      await db.runAsync(
        `INSERT INTO sessions (
          id, owner_key, workspace_id, user_id, task_id, status, phase, work_minutes, rest_minutes,
          started_at, paused_ms, rounds_completed, updated_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        String(row.id),
        String(row.ownerKey ?? 'local'),
        text(row.workspaceId),
        text(row.userId),
        text(row.taskId),
        String(row.status),
        String(row.phase),
        num(row.workMinutes),
        num(row.restMinutes),
        String(row.startedAt),
        num(row.pausedMs),
        num(row.roundsCompleted),
        nowIso(),
      );
      return null;
    }
    case 'update_focus_session': {
      const patch = (args.patch ?? {}) as Args;
      const current = await db.getFirstAsync<Row>(
        `SELECT status, phase, work_minutes AS workMinutes, rest_minutes AS restMinutes, paused_ms AS pausedMs,
                rounds_completed AS roundsCompleted, task_id AS taskId, ended_at AS endedAt
         FROM sessions WHERE id = ?`,
        String(args.id),
      );
      if (!current) throw new Error('Focus session was not found.');
      const taskId = patch.clearTask ? null : text(patch.taskId) ?? text(current.taskId);
      await db.runAsync(
        `UPDATE sessions SET status=?, phase=?, work_minutes=?, rest_minutes=?, paused_ms=?,
         rounds_completed=?, task_id=?, ended_at=?, updated_at=?, sync_status='pending' WHERE id=?`,
        patch.status != null ? String(patch.status) : String(current.status),
        patch.phase != null ? String(patch.phase) : String(current.phase),
        patch.workMinutes != null ? num(patch.workMinutes) : num(current.workMinutes),
        patch.restMinutes != null ? num(patch.restMinutes) : num(current.restMinutes),
        patch.pausedMs != null ? num(patch.pausedMs) : num(current.pausedMs),
        patch.roundsCompleted != null ? num(patch.roundsCompleted) : num(current.roundsCompleted),
        taskId,
        patch.endedAt != null ? text(patch.endedAt) : text(current.endedAt),
        nowIso(),
        String(args.id),
      );
      return null;
    }
    case 'insert_focus_entry': {
      const row = (args.row ?? {}) as Args;
      await db.runAsync(
        `INSERT INTO entries (
          id, owner_key, session_id, workspace_id, user_id, task_id, elapsed_ms, comment, created_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        String(row.id),
        String(row.ownerKey ?? 'local'),
        String(row.sessionId),
        text(row.workspaceId),
        text(row.userId),
        text(row.taskId),
        num(row.elapsedMs),
        String(row.comment ?? ''),
        String(row.createdAt),
      );
      return null;
    }
    case 'pending_focus': {
      const ownerKey = String(args.ownerKey ?? 'local');
      const sessions = await db.getAllAsync(
        `SELECT id, workspace_id AS workspaceId, user_id AS userId, task_id AS taskId, status, phase,
                work_minutes AS workMinutes, rest_minutes AS restMinutes, started_at AS startedAt, ended_at AS endedAt,
                paused_ms AS pausedMs, rounds_completed AS roundsCompleted, updated_at AS updatedAt
         FROM sessions WHERE sync_status = 'pending' AND owner_key = ? ORDER BY started_at`,
        ownerKey,
      );
      const entries = (
        await db.getAllAsync<Row>(
          `SELECT id, session_id AS sessionId, workspace_id AS workspaceId, user_id AS userId, task_id AS taskId,
                  elapsed_ms AS elapsedMs, comment, thread_message_id AS threadMessageId, created_at AS createdAt
           FROM entries WHERE sync_status = 'pending' AND owner_key = ? ORDER BY created_at`,
          ownerKey,
        )
      ).map(entry);
      return { sessions, entries };
    }
    case 'count_local_focus': {
      const sessions = await db.getFirstAsync<Row>("SELECT COUNT(*) AS n FROM sessions WHERE owner_key = 'local'");
      const entries = await db.getFirstAsync<Row>("SELECT COUNT(*) AS n FROM entries WHERE owner_key = 'local'");
      return num(sessions?.n) + num(entries?.n);
    }
    case 'claim_local_focus': {
      const userId = String(args.userId ?? '');
      const workspaceId = String(args.workspaceId ?? '');
      await db.runAsync(
        `UPDATE sessions SET owner_key = ?, user_id = ?,
         workspace_id = CASE WHEN workspace_id IS NULL OR workspace_id = '' THEN ? ELSE workspace_id END,
         sync_status = 'pending' WHERE owner_key = 'local'`,
        userId,
        userId,
        workspaceId,
      );
      await db.runAsync(
        `UPDATE entries SET owner_key = ?, user_id = ?,
         workspace_id = CASE WHEN workspace_id IS NULL OR workspace_id = '' THEN ? ELSE workspace_id END,
         sync_status = 'pending' WHERE owner_key = 'local'`,
        userId,
        userId,
        workspaceId,
      );
      const runtimeKey = `runtime:${userId}`;
      await db.runAsync(
        `INSERT INTO app_state (key, value)
         SELECT ?, value FROM app_state WHERE key = 'runtime:local'
         AND NOT EXISTS (SELECT 1 FROM app_state WHERE key = ?)`,
        runtimeKey,
        runtimeKey,
      );
      await db.runAsync("DELETE FROM app_state WHERE key = 'runtime:local'");
      return null;
    }
    case 'mark_focus_session_synced': {
      await db.runAsync("UPDATE sessions SET sync_status = 'synced' WHERE id = ?", String(args.id));
      return null;
    }
    case 'mark_focus_entry_synced': {
      await db.runAsync(
        'UPDATE entries SET sync_status = ?, thread_message_id = COALESCE(?, thread_message_id) WHERE id = ?',
        'synced',
        text(args.threadMessageId),
        String(args.id),
      );
      return null;
    }
    case 'save_remote_entry': {
      const row = (args.row ?? {}) as Args;
      await db.runAsync(
        `INSERT OR IGNORE INTO entries (
          id, owner_key, session_id, workspace_id, user_id, task_id, elapsed_ms, comment, thread_message_id, created_at, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')`,
        String(row.id),
        text(row.userId) ?? 'local',
        String(row.sessionId),
        text(row.workspaceId),
        text(row.userId),
        text(row.taskId),
        num(row.elapsedMs),
        String(row.comment ?? ''),
        text(row.threadMessageId),
        String(row.createdAt),
      );
      return null;
    }
    case 'replace_todo_cache': {
      const ownerKey = String(args.ownerKey ?? 'local');
      const workspaceId = String(args.workspaceId ?? '');
      const todos = Array.isArray(args.todos) ? (args.todos as Args[]) : [];
      await db.runAsync('DELETE FROM todo_cache WHERE owner_key = ? AND workspace_id = ?', ownerKey, workspaceId);
      for (const todo of todos) {
        await db.runAsync(
          'INSERT INTO todo_cache (owner_key, id, workspace_id, headline) VALUES (?, ?, ?, ?)',
          ownerKey,
          String(todo.id),
          workspaceId,
          String(todo.headline ?? 'Untitled'),
        );
      }
      return null;
    }
    default:
      throw new Error(`Unknown command ${cmd}`);
  }
}
