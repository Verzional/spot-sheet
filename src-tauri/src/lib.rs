use std::fs;
use std::path::PathBuf;

use tauri::Manager;

pub mod commands;
pub mod models;
pub mod services;

use crate::services::db::Database;

pub struct AppState {
    pub db: Database,
    pub app_data_dir: PathBuf,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_drag::init())
        .setup(|app| {
            let app_data_dir = app.path().app_local_data_dir()?;
            fs::create_dir_all(&app_data_dir)?;
            let db_path = app_data_dir.join("spotdeck.db");
            let db = Database::open(&db_path).map_err(std::io::Error::other)?;
            app.manage(AppState { db, app_data_dir });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::ai::save_api_key,
            commands::ai::get_api_key,
        ])
        .run(tauri::generate_context!())
        .expect("error while running SpotDeck");
}
