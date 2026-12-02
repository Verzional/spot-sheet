use tauri::AppHandle;
use tauri_plugin_clipboard_manager::ClipboardExt;

use crate::models::{SoundlyDispatchResult, SoundlyDispatchStatus};
use crate::services::win32_soundly;

#[tauri::command]
pub async fn check_soundly_status() -> Result<bool, String> {
    tokio::task::spawn_blocking(win32_soundly::is_soundly_running)
        .await
        .map_err(|err| format!("Failed to check Soundly status: {err}"))
}

#[tauri::command]
pub async fn send_to_soundly(
    app: AppHandle,
    query: String,
) -> Result<SoundlyDispatchResult, String> {
    let normalized = win32_soundly::normalize_soundly_query(&query)?;

    app.clipboard()
        .write_text(normalized.clone())
        .map_err(|err| format!("Failed to write query to clipboard: {err}"))?;

    let sent_to_soundly = tokio::task::spawn_blocking(win32_soundly::focus_and_paste_soundly)
        .await
        .map_err(|err| format!("Soundly dispatch worker failed: {err}"))??;

    let status = if sent_to_soundly {
        SoundlyDispatchStatus::Sent
    } else {
        SoundlyDispatchStatus::Copied
    };

    Ok(SoundlyDispatchResult {
        status,
        query: normalized,
    })
}
