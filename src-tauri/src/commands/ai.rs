use tauri::State;

use crate::AppState;
use crate::services::db::{Database, SETTING_GEMINI_API_KEY};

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

#[tauri::command]
pub fn save_api_key(state: State<'_, AppState>, api_key: String) -> Result<(), String> {
    save_api_key_inner(&state.db, &api_key)
}

#[tauri::command]
pub fn get_api_key(state: State<'_, AppState>) -> Result<Option<String>, String> {
    get_api_key_inner(&state.db)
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
}
