use std::fs;
use std::path::PathBuf;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub mod commands;
pub mod models;
pub mod services;

use crate::services::db::Database;

pub const EVENT_FOCUS_VIBE_SEARCH: &str = "focus-vibe-search";
const TRAY_MENU_TOGGLE_ID: &str = "toggle";
const TRAY_MENU_QUIT_ID: &str = "quit";

pub struct AppState {
    pub db: Database,
    pub app_data_dir: PathBuf,
}

fn toggle_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };

    let is_visible = window.is_visible().unwrap_or(false);
    let is_minimized = window.is_minimized().unwrap_or(false);

    if is_visible && !is_minimized {
        let _ = window.hide();
    } else {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.emit(EVENT_FOCUS_VIBE_SEARCH, ());
    }
}

fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    let toggle_item =
        MenuItem::with_id(app, TRAY_MENU_TOGGLE_ID, "Show / Hide SpotSheet", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, TRAY_MENU_QUIT_ID, "Quit SpotSheet", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&toggle_item, &quit_item])?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("SpotSheet (Alt+Space)")
        .show_menu_on_left_click(false)
        .on_menu_event(|app_handle, event| match event.id.as_ref() {
            TRAY_MENU_TOGGLE_ID => toggle_main_window(app_handle),
            TRAY_MENU_QUIT_ID => app_handle.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let alt_space = Shortcut::new(Some(Modifiers::ALT), Code::Space);

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed && shortcut == &alt_space {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(move |app| {
            let app_data_dir = app.path().app_local_data_dir()?;
            fs::create_dir_all(&app_data_dir)?;
            let db_path = app_data_dir.join("spotsheet.db");
            let db = Database::open(&db_path).map_err(std::io::Error::other)?;
            app.manage(AppState { db, app_data_dir });

            setup_tray(app)?;

            if let Err(err) = app.global_shortcut().register(alt_space) {
                eprintln!("SpotSheet: failed to register Alt+Space shortcut: {err}");
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::ai::save_api_key,
            commands::ai::get_api_key,
            commands::ai::get_gemini_model,
            commands::ai::save_gemini_model,
            commands::ai::list_gemini_models,
            commands::ai::translate_vibe,
            commands::ai::list_vibe_history,
            commands::ai::delete_vibe_history_entry,
            commands::ai::clear_vibe_history,
            commands::ai::toggle_cue_done,
            commands::ai::spot_project_cues,
            commands::media::prep_youtube_clip,
            commands::media::prep_local_file,
            commands::media::get_latest_project,
            commands::media::list_projects,
            commands::media::open_project,
            commands::media::delete_project,
            commands::soundly::check_soundly_status,
            commands::soundly::send_to_soundly,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SpotSheet");
}
