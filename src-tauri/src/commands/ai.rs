use tauri::State;

use crate::AppState;
use crate::models::VibeLayers;
use crate::services::db::{Database, SETTING_GEMINI_API_KEY};
use crate::services::gemini;

fn save_api_key_inner(db: &Database, api_key: &str) -> Result<(), String> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return Err("Gemini API key cannot be empty.".to_string());
    }
    db.upsert_setting(SETTING_GEMINI_API_KEY, trimmed)
}

fn get_api_key_inner(db: &Database) -> Result<Option<String>, String> {
    db.get_setting(SETTING_GEMINI_API_KEY)
}

fn require_api_key(db: &Database) -> Result<String, String> {
    get_api_key_inner(db)?
        .map(|key| key.trim().to_string())
        .filter(|key| !key.is_empty())
        .ok_or_else(|| {
            "Gemini API key is not configured. Open Settings to add your key.".to_string()
        })
}

#[tauri::command]
pub fn save_api_key(state: State<'_, AppState>, api_key: String) -> Result<(), String> {
    save_api_key_inner(&state.db, &api_key)
}

#[tauri::command]
pub fn get_api_key(state: State<'_, AppState>) -> Result<Option<String>, String> {
    get_api_key_inner(&state.db)
}

#[tauri::command]
pub async fn translate_vibe(
    state: State<'_, AppState>,
    prompt: String,
) -> Result<VibeLayers, String> {
    let trimmed = prompt.trim();
    if trimmed.is_empty() {
        return Err("Describe a sound before searching.".to_string());
    }
    let api_key = require_api_key(&state.db)?;
    gemini::translate_vibe(&api_key, trimmed).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_api_key_trims_and_rejects_blank() {
        let db = Database::new_in_memory().expect("in-memory db");

        assert!(save_api_key_inner(&db, "   ").is_err());
        assert_eq!(get_api_key_inner(&db).expect("read empty"), None);

        save_api_key_inner(&db, "  gemini-test-token  ").expect("save key");
        assert_eq!(
            get_api_key_inner(&db).expect("read saved"),
            Some("gemini-test-token".to_string())
        );
    }

    #[test]
    fn require_api_key_returns_actionable_error_when_missing() {
        let db = Database::new_in_memory().expect("in-memory db");
        let err = require_api_key(&db).expect_err("missing key should error");
        assert!(err.contains("Settings"));
    }
}
