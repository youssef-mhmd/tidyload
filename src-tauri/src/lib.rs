pub mod app;
pub mod cleanup;
pub mod config;
pub mod mover;
pub mod notify_toast;
pub mod readiness;
pub mod rules;
pub mod startup;
pub mod updater;
pub mod watcher;
pub mod worker;

use crate::app::AppCore;
use crate::cleanup::{CleanupResult, Plan};
use crate::config::Config;
use crate::mover::{MoveEntry, UndoResult};
use crate::updater::UpdateInfo;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};

struct AppState {
    core: Arc<AppCore>,
}

#[derive(Debug, Clone, Serialize)]
struct AppSnapshot {
    config: Config,
    paused: bool,
    entries: Vec<MoveEntry>,
    undoable_count: usize,
}

#[tauri::command]
fn get_snapshot(state: State<'_, AppState>) -> AppSnapshot {
    let entries = state.core.move_log.entries();
    let undoable_count = state.core.move_log.undoable_batches().len();
    AppSnapshot {
        config: state.core.get_config(),
        paused: state.core.is_paused(),
        entries,
        undoable_count,
    }
}

#[tauri::command]
fn set_paused(state: State<'_, AppState>, paused: bool) -> bool {
    state.core.set_paused(paused);
    state.core.is_paused()
}

#[tauri::command]
fn save_config(state: State<'_, AppState>, config: Config) -> Result<Config, String> {
    let old = state.core.get_config();
    let updated = state.core.update_config(config)?;
    let just_onboarded = !old.onboarding_completed && updated.onboarding_completed;
    if updated.start_with_windows != old.start_with_windows
        || updated.start_minimized != old.start_minimized
        || just_onboarded
    {
        if let Err(e) = startup::apply(updated.start_with_windows, updated.start_minimized) {
            log::warn!("could not update Windows startup key: {e}");
        }
    }
    Ok(updated)
}

#[tauri::command]
fn cleanup_plan(state: State<'_, AppState>) -> Plan {
    state.core.cleanup_plan()
}

#[tauri::command]
fn cleanup_apply(state: State<'_, AppState>, plan: Plan) -> CleanupResult {
    state.core.cleanup_apply(&plan)
}

#[tauri::command]
fn undo_entry(state: State<'_, AppState>, entry_id: String) -> UndoResult {
    state.core.undo_entry(&entry_id)
}

#[tauri::command]
fn undo_last(state: State<'_, AppState>) -> UndoResult {
    state.core.undo_last()
}

#[tauri::command]
fn open_folder(path: String) {
    let p = Path::new(&path);
    if p.exists() {
        let _ = Command::new("explorer").arg(p).spawn();
    }
}

#[tauri::command]
fn reveal_in_explorer(path: String) {
    let p = Path::new(&path);
    if p.exists() {
        let _ = Command::new("explorer").args(["/select,", &path]).spawn();
    } else if let Some(parent) = p.parent() {
        if parent.exists() {
            let _ = Command::new("explorer").arg(parent).spawn();
        }
    }
}

#[tauri::command]
fn get_app_version() -> String {
    updater::CURRENT_VERSION.to_string()
}

#[tauri::command]
async fn check_for_update() -> Result<UpdateInfo, String> {
    tauri::async_runtime::spawn_blocking(updater::check_latest)
        .await
        .map_err(|e| format!("Update check failed: {e}"))?
}

#[tauri::command]
async fn install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    download_url: String,
    asset_name: String,
) -> Result<(), String> {
    let staged = tauri::async_runtime::spawn_blocking(move || {
        updater::download_and_stage(&download_url, &asset_name)
    })
    .await
    .map_err(|e| format!("Update download failed: {e}"))??;

    updater::launch_staged_update(&staged)?;
    state.core.stop();
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn open_url(url: String) {
    if url.starts_with("https://") || url.starts_with("http://") {
        let _ = Command::new("cmd").args(["/C", "start", "", &url]).spawn();
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

fn parse_cli_args() -> (bool, Option<String>, Option<PathBuf>) {
    let mut background = false;
    let mut folder: Option<String> = None;
    let mut data_dir: Option<PathBuf> = None;

    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--background" => background = true,
            "--folder" => folder = args.next(),
            "--data-dir" => data_dir = args.next().map(PathBuf::from),
            _ => {}
        }
    }
    (background, folder, data_dir)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();
    let (background, folder_override, data_dir) = parse_cli_args();

    let core = AppCore::new(data_dir, folder_override);
    let core_for_setup = Arc::clone(&core);
    let core_for_exit = Arc::clone(&core);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .manage(AppState { core })
        .invoke_handler(tauri::generate_handler![
            get_snapshot,
            set_paused,
            save_config,
            cleanup_plan,
            cleanup_apply,
            undo_entry,
            undo_last,
            open_folder,
            reveal_in_explorer,
            get_app_version,
            check_for_update,
            install_update,
            open_url,
        ])
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .setup(move |app| {
            let handle = app.handle().clone();

            // Subscribe backend changes -> push events to React UI
            let h_act = handle.clone();
            core_for_setup.move_log.subscribe(Arc::new(move || {
                let _ = h_act.emit("activity-updated", ());
            }));

            let h_state = handle.clone();
            core_for_setup.subscribe_state(Arc::new(move || {
                let _ = h_state.emit("state-changed", ());
            }));

            // Build Windows system tray menu
            let open_i = MenuItem::with_id(app, "open", "Open TidyLoad", true, None::<&str>)?;
            let pause_i = MenuItem::with_id(app, "pause", "Pause sorting", true, None::<&str>)?;
            let sep1 = PredefinedMenuItem::separator(app)?;
            let sort_i = MenuItem::with_id(app, "sort", "Sort existing files now", true, None::<&str>)?;
            let undo_i = MenuItem::with_id(app, "undo", "Undo last", true, None::<&str>)?;
            let folder_i = MenuItem::with_id(app, "folder", "Open Downloads", true, None::<&str>)?;
            let sep2 = PredefinedMenuItem::separator(app)?;
            let quit_i = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;

            let menu = Menu::with_items(
                app,
                &[&open_i, &pause_i, &sep1, &sort_i, &undo_i, &folder_i, &sep2, &quit_i],
            )?;

            let pause_item_for_state = pause_i.clone();
            let core_for_tray_state = Arc::clone(&core_for_setup);
            core_for_setup.subscribe_state(Arc::new(move || {
                let label = if core_for_tray_state.is_paused() {
                    "Resume sorting"
                } else {
                    "Pause sorting"
                };
                let _ = pause_item_for_state.set_text(label);
            }));

            let core_for_menu = Arc::clone(&core_for_setup);
            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("TidyLoad — Download Sorter")
                .on_menu_event(move |app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "pause" => {
                        let next = !core_for_menu.is_paused();
                        core_for_menu.set_paused(next);
                    }
                    "sort" => {
                        let c = Arc::clone(&core_for_menu);
                        std::thread::spawn(move || {
                            let plan = c.cleanup_plan();
                            let res = c.cleanup_apply(&plan);
                            let body = if res.moved == 0 {
                                "Downloads is already tidy.".to_string()
                            } else {
                                format!("Sorted {} file(s). Use Undo last to restore.", res.moved)
                            };
                            c.notifier.message("TidyLoad Cleanup", &body);
                        });
                    }
                    "undo" => {
                        let c = Arc::clone(&core_for_menu);
                        std::thread::spawn(move || {
                            let res = c.undo_last();
                            let body = if res.restored == 0 && res.skipped == 0 {
                                "Nothing to undo.".to_string()
                            } else {
                                format!("Put back {} file(s).", res.restored)
                            };
                            c.notifier.message("TidyLoad Undo", &body);
                        });
                    }
                    "folder" => {
                        open_folder(core_for_menu.get_config().watched_folder);
                    }
                    "quit" => {
                        core_for_menu.stop();
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            tray_builder.build(app)?;

            // Start watcher + worker
            core_for_setup.start();

            // Show window on first-run onboarding, or when not started in --background mode
            let cfg_now = core_for_setup.get_config();
            if !cfg_now.onboarding_completed || !background {
                show_main_window(&handle);
            }

            // Quietly check GitHub Releases once after startup
            let h_upd = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_secs(5));
                if let Ok(info) = updater::check_latest() {
                    if info.has_update {
                        let _ = h_upd.emit("update-available", info);
                    }
                }
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building TidyLoad")
        .run(move |_app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                core_for_exit.stop();
            }
        });
}
