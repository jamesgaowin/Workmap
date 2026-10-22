use std::sync::Mutex;

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

pub struct Db(pub Mutex<Connection>);

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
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
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  headline TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
"#;

pub fn open(app: &AppHandle) -> Result<Connection, String> {
    let dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    let conn = Connection::open(dir.join("focusing.sqlite")).map_err(|err| err.to_string())?;
    conn.execute_batch(SCHEMA).map_err(|err| err.to_string())?;
    Ok(conn)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionDraft {
    pub id: String,
    pub workspace_id: Option<String>,
    pub user_id: Option<String>,
    pub task_id: Option<String>,
    pub status: String,
    pub phase: String,
    pub work_minutes: i64,
    pub rest_minutes: i64,
    pub started_at: String,
    pub paused_ms: i64,
    pub rounds_completed: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionPatch {
    pub status: Option<String>,
    pub phase: Option<String>,
    pub work_minutes: Option<i64>,
    pub rest_minutes: Option<i64>,
    pub paused_ms: Option<i64>,
    pub rounds_completed: Option<i64>,
    pub task_id: Option<String>,
    pub clear_task: Option<bool>,
    pub ended_at: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionOut {
    pub id: String,
    pub workspace_id: Option<String>,
    pub user_id: Option<String>,
    pub task_id: Option<String>,
    pub status: String,
    pub phase: String,
    pub work_minutes: i64,
    pub rest_minutes: i64,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub paused_ms: i64,
    pub rounds_completed: i64,
    pub updated_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryDraft {
    pub id: String,
    pub session_id: String,
    pub workspace_id: Option<String>,
    pub user_id: Option<String>,
    pub task_id: Option<String>,
    pub elapsed_ms: i64,
    pub comment: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryOut {
    pub id: String,
    pub session_id: String,
    pub workspace_id: Option<String>,
    pub user_id: Option<String>,
    pub task_id: Option<String>,
    pub elapsed_ms: i64,
    pub comment: String,
    pub thread_message_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryOut {
    pub id: String,
    pub comment: String,
    pub elapsed_ms: i64,
    pub created_at: String,
    pub task_id: Option<String>,
    pub task_headline: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TodoOut {
    pub id: String,
    pub headline: String,
}

fn now_iso() -> String {
    chrono_lite()
}

fn chrono_lite() -> String {
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    format_rfc3339(ms as i64)
}

fn format_rfc3339(ms: i64) -> String {
    // Enough for ordering and Supabase timestamptz. Seconds resolution is fine for sync.
    let secs = ms / 1000;
    let days = secs.div_euclid(86_400);
    let tod = secs.rem_euclid(86_400);
    let (year, month, day) = civil_from_days(days);
    let hour = tod / 3600;
    let min = (tod % 3600) / 60;
    let sec = tod % 60;
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{min:02}:{sec:02}.000Z")
}

fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    (year, m as u32, d as u32)
}

pub fn insert_session(conn: &Connection, row: &SessionDraft) -> Result<(), String> {
    conn.execute(
        "INSERT INTO sessions (
            id, workspace_id, user_id, task_id, status, phase, work_minutes, rest_minutes,
            started_at, paused_ms, rounds_completed, updated_at, sync_status
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 'pending')",
        params![
            row.id,
            row.workspace_id,
            row.user_id,
            row.task_id,
            row.status,
            row.phase,
            row.work_minutes,
            row.rest_minutes,
            row.started_at,
            row.paused_ms,
            row.rounds_completed,
            now_iso()
        ],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}

pub fn update_session(conn: &Connection, id: &str, patch: &SessionPatch) -> Result<(), String> {
    let mut stmt = conn
        .prepare(
            "SELECT status, phase, work_minutes, rest_minutes, paused_ms, rounds_completed, task_id, ended_at
             FROM sessions WHERE id = ?1",
        )
        .map_err(|err| err.to_string())?;
    let current = stmt
        .query_row(params![id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, i64>(2)?,
                row.get::<_, i64>(3)?,
                row.get::<_, i64>(4)?,
                row.get::<_, i64>(5)?,
                row.get::<_, Option<String>>(6)?,
                row.get::<_, Option<String>>(7)?,
            ))
        })
        .map_err(|err| err.to_string())?;
    let task_id = if patch.clear_task.unwrap_or(false) {
        None
    } else {
        patch.task_id.clone().or(current.6)
    };
    conn.execute(
        "UPDATE sessions SET status=?1, phase=?2, work_minutes=?3, rest_minutes=?4, paused_ms=?5,
         rounds_completed=?6, task_id=?7, ended_at=?8, updated_at=?9, sync_status='pending' WHERE id=?10",
        params![
            patch.status.clone().unwrap_or(current.0),
            patch.phase.clone().unwrap_or(current.1),
            patch.work_minutes.unwrap_or(current.2),
            patch.rest_minutes.unwrap_or(current.3),
            patch.paused_ms.unwrap_or(current.4),
            patch.rounds_completed.unwrap_or(current.5),
            task_id,
            patch.ended_at.clone().or(current.7),
            now_iso(),
            id
        ],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}

pub fn insert_entry(conn: &Connection, row: &EntryDraft) -> Result<(), String> {
    conn.execute(
        "INSERT INTO entries (
            id, session_id, workspace_id, user_id, task_id, elapsed_ms, comment, created_at, sync_status
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'pending')",
        params![
            row.id,
            row.session_id,
            row.workspace_id,
            row.user_id,
            row.task_id,
            row.elapsed_ms,
            row.comment,
            row.created_at
        ],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}

pub fn list_entries(conn: &Connection, session_id: &str) -> Result<Vec<EntryOut>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, session_id, workspace_id, user_id, task_id, elapsed_ms, comment, thread_message_id, created_at
             FROM entries WHERE session_id = ?1 ORDER BY created_at DESC LIMIT 30",
        )
        .map_err(|err| err.to_string())?;
    let rows = stmt
        .query_map(params![session_id], entry_from_row)
        .map_err(|err| err.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|err| err.to_string())
}

fn entry_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<EntryOut> {
    Ok(EntryOut {
        id: row.get(0)?,
        session_id: row.get(1)?,
        workspace_id: row.get(2)?,
        user_id: row.get(3)?,
        task_id: row.get(4)?,
        elapsed_ms: row.get(5)?,
        comment: row.get(6)?,
        thread_message_id: row.get(7)?,
        created_at: row.get(8)?,
    })
}

pub fn list_history(conn: &Connection, workspace_id: &str) -> Result<Vec<HistoryOut>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT e.id, e.comment, e.elapsed_ms, e.created_at, e.task_id, t.headline
             FROM entries e
             LEFT JOIN todo_cache t ON t.id = e.task_id
             WHERE e.workspace_id IS NULL OR e.workspace_id = ?1
             ORDER BY e.created_at DESC LIMIT 300",
        )
        .map_err(|err| err.to_string())?;
    let rows = stmt
        .query_map(params![workspace_id], |row| {
            Ok(HistoryOut {
                id: row.get(0)?,
                comment: row.get(1)?,
                elapsed_ms: row.get(2)?,
                created_at: row.get(3)?,
                task_id: row.get(4)?,
                task_headline: row.get(5)?,
            })
        })
        .map_err(|err| err.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|err| err.to_string())
}

pub fn list_todos(conn: &Connection, workspace_id: &str) -> Result<Vec<TodoOut>, String> {
    let mut stmt = conn
        .prepare("SELECT id, headline FROM todo_cache WHERE workspace_id = ?1 ORDER BY headline")
        .map_err(|err| err.to_string())?;
    let rows = stmt
        .query_map(params![workspace_id], |row| {
            Ok(TodoOut {
                id: row.get(0)?,
                headline: row.get(1)?,
            })
        })
        .map_err(|err| err.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|err| err.to_string())
}

pub fn replace_todos(conn: &Connection, workspace_id: &str, todos: &[TodoOut]) -> Result<(), String> {
    conn.execute("DELETE FROM todo_cache WHERE workspace_id = ?1", params![workspace_id])
        .map_err(|err| err.to_string())?;
    for todo in todos {
        conn.execute(
            "INSERT INTO todo_cache (id, workspace_id, headline) VALUES (?1, ?2, ?3)",
            params![todo.id, workspace_id, todo.headline],
        )
        .map_err(|err| err.to_string())?;
    }
    Ok(())
}

fn session_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SessionOut> {
    Ok(SessionOut {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        user_id: row.get(2)?,
        task_id: row.get(3)?,
        status: row.get(4)?,
        phase: row.get(5)?,
        work_minutes: row.get(6)?,
        rest_minutes: row.get(7)?,
        started_at: row.get(8)?,
        ended_at: row.get(9)?,
        paused_ms: row.get(10)?,
        rounds_completed: row.get(11)?,
        updated_at: row.get(12)?,
    })
}

pub fn pending_sessions(conn: &Connection) -> Result<Vec<SessionOut>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, workspace_id, user_id, task_id, status, phase, work_minutes, rest_minutes,
                    started_at, ended_at, paused_ms, rounds_completed, updated_at
             FROM sessions WHERE sync_status = 'pending' ORDER BY started_at",
        )
        .map_err(|err| err.to_string())?;
    let rows = stmt.query_map([], session_from_row).map_err(|err| err.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|err| err.to_string())
}

pub fn pending_entries(conn: &Connection) -> Result<Vec<EntryOut>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT id, session_id, workspace_id, user_id, task_id, elapsed_ms, comment, thread_message_id, created_at
             FROM entries WHERE sync_status = 'pending' ORDER BY created_at",
        )
        .map_err(|err| err.to_string())?;
    let rows = stmt.query_map([], entry_from_row).map_err(|err| err.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|err| err.to_string())
}

pub fn attach_account(conn: &Connection, user_id: &str, workspace_id: &str) -> Result<(), String> {
    conn.execute(
        "UPDATE sessions SET user_id = COALESCE(user_id, ?1), workspace_id = COALESCE(workspace_id, ?2),
         sync_status = 'pending' WHERE user_id IS NULL OR workspace_id IS NULL",
        params![user_id, workspace_id],
    )
    .map_err(|err| err.to_string())?;
    conn.execute(
        "UPDATE entries SET user_id = COALESCE(user_id, ?1), workspace_id = COALESCE(workspace_id, ?2),
         sync_status = 'pending' WHERE user_id IS NULL OR workspace_id IS NULL",
        params![user_id, workspace_id],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}

pub fn mark_session_synced(conn: &Connection, id: &str) -> Result<(), String> {
    conn.execute("UPDATE sessions SET sync_status = 'synced' WHERE id = ?1", params![id])
        .map_err(|err| err.to_string())?;
    Ok(())
}

pub fn mark_entry_synced(conn: &Connection, id: &str, thread_message_id: Option<&str>) -> Result<(), String> {
    conn.execute(
        "UPDATE entries SET sync_status = 'synced', thread_message_id = COALESCE(?2, thread_message_id) WHERE id = ?1",
        params![id, thread_message_id],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}

pub fn upsert_remote_entry(conn: &Connection, row: &EntryOut) -> Result<(), String> {
    conn.execute(
        "INSERT OR IGNORE INTO entries (
            id, session_id, workspace_id, user_id, task_id, elapsed_ms, comment, thread_message_id, created_at, sync_status
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'synced')",
        params![
            row.id,
            row.session_id,
            row.workspace_id,
            row.user_id,
            row.task_id,
            row.elapsed_ms,
            row.comment,
            row.thread_message_id,
            row.created_at
        ],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}

pub fn load_runtime(conn: &Connection) -> Result<Option<String>, String> {
    let mut stmt = conn
        .prepare("SELECT value FROM app_state WHERE key = 'runtime'")
        .map_err(|err| err.to_string())?;
    let mut rows = stmt.query([]).map_err(|err| err.to_string())?;
    if let Some(row) = rows.next().map_err(|err| err.to_string())? {
        return Ok(Some(row.get(0).map_err(|err| err.to_string())?));
    }
    Ok(None)
}

pub fn save_runtime(conn: &Connection, value: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO app_state (key, value) VALUES ('runtime', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![value],
    )
    .map_err(|err| err.to_string())?;
    Ok(())
}
