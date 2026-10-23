#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod db;

use std::io::{Read, Write};
use std::net::TcpListener;

use db::{
    claim_local, count_local, insert_entry, insert_session, list_entries, list_history, list_todos, load_runtime,
    mark_entry_synced, mark_session_synced, pending_entries, pending_sessions, replace_todos, save_runtime,
    update_session, Db, EntryDraft, EntryOut, SessionDraft, SessionPatch, TodoOut,
};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, State, Theme, WindowEvent};

fn conn<'a>(state: &'a State<'a, Db>) -> Result<std::sync::MutexGuard<'a, rusqlite::Connection>, String> {
    state.0.lock().map_err(|err| err.to_string())
}

#[tauri::command]
fn load_timer(state: State<Db>, owner_key: String) -> Result<Option<String>, String> {
    let db = conn(&state)?;
    load_runtime(&db, &owner_key)
}

#[tauri::command]
fn save_timer(state: State<Db>, owner_key: String, value: String) -> Result<(), String> {
    let db = conn(&state)?;
    save_runtime(&db, &owner_key, &value)
}

#[tauri::command]
fn list_own_todos(state: State<Db>, owner_key: String, workspace_id: String) -> Result<Vec<TodoOut>, String> {
    let db = conn(&state)?;
    list_todos(&db, &owner_key, &workspace_id)
}

#[tauri::command]
fn list_session_entries(state: State<Db>, session_id: String) -> Result<Vec<db::EntryOut>, String> {
    let db = conn(&state)?;
    list_entries(&db, &session_id)
}

#[tauri::command]
fn list_focus_history(state: State<Db>, owner_key: String, workspace_id: String) -> Result<Vec<db::HistoryOut>, String> {
    let db = conn(&state)?;
    list_history(&db, &owner_key, &workspace_id)
}

#[tauri::command]
fn insert_focus_session(state: State<Db>, row: SessionDraft) -> Result<(), String> {
    let db = conn(&state)?;
    insert_session(&db, &row)
}

#[tauri::command]
fn update_focus_session(state: State<Db>, id: String, patch: SessionPatch) -> Result<(), String> {
    let db = conn(&state)?;
    update_session(&db, &id, &patch)
}

#[tauri::command]
fn insert_focus_entry(state: State<Db>, row: EntryDraft) -> Result<(), String> {
    let db = conn(&state)?;
    insert_entry(&db, &row)
}

#[tauri::command]
fn pending_focus(state: State<Db>, owner_key: String) -> Result<PendingBundle, String> {
    let connection = conn(&state)?;
    Ok(PendingBundle {
        sessions: pending_sessions(&connection, &owner_key)?,
        entries: pending_entries(&connection, &owner_key)?,
    })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PendingBundle {
    sessions: Vec<db::SessionOut>,
    entries: Vec<EntryOut>,
}

#[tauri::command]
fn count_local_focus(state: State<Db>) -> Result<i64, String> {
    let db = conn(&state)?;
    count_local(&db)
}

#[tauri::command]
fn claim_local_focus(state: State<Db>, user_id: String, workspace_id: String) -> Result<(), String> {
    let db = conn(&state)?;
    claim_local(&db, &user_id, &workspace_id)
}

#[tauri::command]
fn mark_focus_session_synced(state: State<Db>, id: String) -> Result<(), String> {
    let db = conn(&state)?;
    mark_session_synced(&db, &id)
}

#[tauri::command]
fn mark_focus_entry_synced(state: State<Db>, id: String, thread_message_id: Option<String>) -> Result<(), String> {
    let db = conn(&state)?;
    mark_entry_synced(&db, &id, thread_message_id.as_deref())
}

#[tauri::command]
fn save_remote_entry(state: State<Db>, row: EntryOut) -> Result<(), String> {
    let db = conn(&state)?;
    db::upsert_remote_entry(&db, &row)
}

#[tauri::command]
fn replace_todo_cache(state: State<Db>, owner_key: String, workspace_id: String, todos: Vec<TodoOut>) -> Result<(), String> {
    let db = conn(&state)?;
    replace_todos(&db, &owner_key, &workspace_id, &todos)
}

#[tauri::command]
fn capture_oauth() -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:47321").map_err(|err| err.to_string())?;
    let (mut stream, _) = listener.accept().map_err(|err| err.to_string())?;
    let mut buf = [0_u8; 8192];
    let n = stream.read(&mut buf).map_err(|err| err.to_string())?;
    let req = String::from_utf8_lossy(&buf[..n]);
    let first = req.lines().next().unwrap_or("");
    let path = first.split_whitespace().nth(1).unwrap_or("/");
    let body = b"HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n<!doctype html><title>Focusing</title><p>You can close this window and return to Focusing.</p>";
    let _ = stream.write_all(body);
    Ok(format!("http://127.0.0.1:47321{path}"))
}

fn png_icon(bytes: &'static [u8]) -> Image<'static> {
    Image::from_bytes(bytes).expect("focus icon")
}

/// Light surfaces use the dark mark. Dark surfaces use the white mark.
/// The black plate in the source art stays transparent.
fn icons_for(theme: Theme) -> (Image<'static>, Image<'static>) {
    let (tray, window) = match theme {
        Theme::Dark => (
            include_bytes!("../icons/tray-on-dark.png").as_slice(),
            include_bytes!("../icons/window-on-dark.png").as_slice(),
        ),
        _ => (
            include_bytes!("../icons/tray-on-light.png").as_slice(),
            include_bytes!("../icons/window-on-light.png").as_slice(),
        ),
    };
    (png_icon(tray), png_icon(window))
}

fn tray_icon_for(theme: Theme) -> Image<'static> {
    #[cfg(target_os = "macos")]
    {
        let _ = theme;
        png_icon(include_bytes!("../icons/tray-on-dark.png"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        icons_for(theme).0
    }
}

fn apply_theme_icons(app: &tauri::AppHandle, theme: Theme) {
    let window_icon = icons_for(theme).1;
    if let Some(tray) = app.tray_by_id("focus") {
        let _ = tray.set_icon(Some(tray_icon_for(theme)));
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_icon(window_icon);
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let connection = db::open(app.handle())?;
            app.manage(Db(std::sync::Mutex::new(connection)));
            let show = MenuItem::with_id(app, "show", "Show Focusing", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &quit])?;
            let theme = app
                .get_webview_window("main")
                .and_then(|window| window.theme().ok())
                .unwrap_or(Theme::Light);
            let tray = TrayIconBuilder::with_id("focus")
                .icon(tray_icon_for(theme))
                .tooltip("Focusing")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        if let Some(window) = tray.app_handle().get_webview_window("main") {
                            if window.is_visible().unwrap_or(false) {
                                let _ = window.hide();
                            } else {
                                let _ = window.show();
                                let _ = window.set_focus();
                            }
                        }
                    }
                });
            let _ = tray.build(app)?;
            apply_theme_icons(app.handle(), theme);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::ThemeChanged(theme) = event {
                apply_theme_icons(window.app_handle(), *theme);
            }
        })
        .invoke_handler(tauri::generate_handler![
            load_timer,
            save_timer,
            list_own_todos,
            list_session_entries,
            list_focus_history,
            insert_focus_session,
            update_focus_session,
            insert_focus_entry,
            pending_focus,
            count_local_focus,
            claim_local_focus,
            mark_focus_session_synced,
            mark_focus_entry_synced,
            save_remote_entry,
            replace_todo_cache,
            capture_oauth
        ])
        .run(tauri::generate_context!())
        .expect("error while running Focusing");
}
