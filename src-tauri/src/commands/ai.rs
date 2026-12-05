use std::path::{Path, PathBuf};

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use tauri::{AppHandle, State};

use crate::AppState;
use crate::models::{
    GeminiModelOption, LoadedVibeImage, PrepStage, ProjectData, VibeHistoryEntry, VibeImageInput,
    VibeResult,
};
use crate::services::db::{Database, SETTING_GEMINI_API_KEY, SETTING_GEMINI_MODEL};
use crate::services::{gemini, transcode};

const MAX_LOCAL_IMAGE_FILE_BYTES: u64 = 15 * 1024 * 1024;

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

pub(crate) fn optional_api_key(db: &Database) -> Result<Option<String>, String> {
    Ok(get_api_key_inner(db)?
        .map(|key| key.trim().to_string())
        .filter(|key| !key.is_empty()))
}

pub(crate) fn require_api_key(db: &Database) -> Result<String, String> {
    optional_api_key(db)?.ok_or_else(|| {
        "Gemini API key is not configured. Open Settings to add your key.".to_string()
    })
}

pub(crate) fn get_selected_model(db: &Database) -> Result<String, String> {
    let stored = db.get_setting(SETTING_GEMINI_MODEL)?;
    match stored {
        Some(raw) => match gemini::normalize_model_id(&raw) {
            Ok(valid) => Ok(valid),
            Err(_) => Ok(gemini::DEFAULT_GEMINI_MODEL.to_string()),
        },
        None => Ok(gemini::DEFAULT_GEMINI_MODEL.to_string()),
    }
}

fn save_gemini_model_inner(db: &Database, model: &str) -> Result<String, String> {
    let normalized = gemini::normalize_model_id(model)?;
    db.upsert_setting(SETTING_GEMINI_MODEL, &normalized)?;
    Ok(normalized)
}

fn toggle_cue_done_inner(
    db: &Database,
    project_id: &str,
    cue_id: &str,
    completed: bool,
) -> Result<(), String> {
    let pid = project_id.trim();
    let cid = cue_id.trim();
    if pid.is_empty() || cid.is_empty() {
        return Err("Project ID and Cue ID are required.".to_string());
    }
    db.update_cue_completed(pid, cid, completed)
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
pub fn get_gemini_model(state: State<'_, AppState>) -> Result<String, String> {
    get_selected_model(&state.db)
}

#[tauri::command]
pub fn save_gemini_model(state: State<'_, AppState>, model: String) -> Result<String, String> {
    save_gemini_model_inner(&state.db, &model)
}

#[tauri::command]
pub async fn list_gemini_models(
    state: State<'_, AppState>,
    api_key_override: Option<String>,
) -> Result<Vec<GeminiModelOption>, String> {
    let api_key = match api_key_override
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty())
    {
        Some(key) => key,
        None => require_api_key(&state.db)?,
    };
    gemini::list_gemini_models(&api_key).await
}

#[tauri::command]
pub async fn load_vibe_image(file_path: String) -> Result<LoadedVibeImage, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("Select an image file first.".to_string());
    }

    let path = PathBuf::from(trimmed);
    let metadata = tokio::fs::metadata(&path)
        .await
        .map_err(|_| "The selected picture could not be found.".to_string())?;
    if !metadata.is_file() {
        return Err("The selected picture could not be found.".to_string());
    }
    if metadata.len() == 0 {
        return Err("The selected picture is empty.".to_string());
    }
    if metadata.len() > MAX_LOCAL_IMAGE_FILE_BYTES {
        return Err("Picture is too large (max 15 MB).".to_string());
    }

    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let mime_type = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => return Err("Unsupported picture format. Use PNG, JPEG, or WebP.".to_string()),
    };

    let bytes = tokio::fs::read(&path)
        .await
        .map_err(|err| format!("Failed to read picture: {err}"))?;
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Picture")
        .to_string();

    Ok(LoadedVibeImage {
        name,
        mime_type: mime_type.to_string(),
        data_base64: BASE64_STANDARD.encode(&bytes),
    })
}

#[tauri::command]
pub async fn translate_vibe(
    state: State<'_, AppState>,
    prompt: String,
    image: Option<VibeImageInput>,
) -> Result<VibeResult, String> {
    let trimmed = prompt.trim();
    if trimmed.is_empty() && image.is_none() {
        return Err("Describe a sound or attach a picture first.".to_string());
    }
    let api_key = require_api_key(&state.db)?;
    let model = get_selected_model(&state.db)?;
    let (results, scene_label) =
        gemini::translate_vibe(&api_key, &model, trimmed, image.as_ref()).await?;

    let history_prompt = if !trimmed.is_empty() {
        trimmed.to_string()
    } else {
        scene_label.unwrap_or_else(|| "Picture search".to_string())
    };
    let _ = state.db.record_vibe_history(
        &history_prompt,
        &results,
        transcode::current_unix_timestamp(),
    );
    Ok(results)
}

#[tauri::command]
pub fn list_vibe_history(state: State<'_, AppState>) -> Result<Vec<VibeHistoryEntry>, String> {
    state.db.list_vibe_history()
}

#[tauri::command]
pub fn delete_vibe_history_entry(
    state: State<'_, AppState>,
    entry_id: i64,
) -> Result<(), String> {
    let deleted = state.db.delete_vibe_history_entry(entry_id)?;
    if !deleted {
        return Err("Vibe history entry was not found.".to_string());
    }
    Ok(())
}

#[tauri::command]
pub fn clear_vibe_history(state: State<'_, AppState>) -> Result<(), String> {
    state.db.clear_vibe_history()
}

#[tauri::command]
pub fn toggle_cue_done(
    state: State<'_, AppState>,
    project_id: String,
    cue_id: String,
    completed: bool,
) -> Result<(), String> {
    toggle_cue_done_inner(&state.db, &project_id, &cue_id, completed)
}

#[tauri::command]
pub async fn spot_project_cues(
    app: AppHandle,
    state: State<'_, AppState>,
    project_id: String,
) -> Result<ProjectData, String> {
    let pid = project_id.trim();
    if pid.is_empty() {
        return Err("Project ID is required for audio spotting.".to_string());
    }

    let api_key = require_api_key(&state.db)?;
    let model = get_selected_model(&state.db)?;
    let mut project = state
        .db
        .find_project_by_id(pid)?
        .ok_or_else(|| format!("Project '{pid}' was not found."))?;

    if !Path::new(&project.ai_mp3_path).is_file() {
        return Err("Reference audio file is missing.".to_string());
    }

    transcode::emit_progress(
        &app,
        PrepStage::Spotting,
        "Spotting cues...",
        Some(80),
    );

    let cues = match gemini::spot_reference_audio(
        &api_key,
        &model,
        Path::new(&project.ai_mp3_path),
    )
    .await
    {
        Ok(spotted) => spotted,
        Err(err) => {
            transcode::emit_progress(&app, PrepStage::Error, err.clone(), None);
            return Err(err);
        }
    };

    project.cues = cues;
    state.db.upsert_project(&project)?;
    transcode::emit_progress(&app, PrepStage::Ready, "Cue sheet ready", Some(100));
    Ok(project)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{Cue, CueCategory, CueLayers};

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

    #[test]
    fn toggle_cue_done_rejects_blank_ids_and_persists_state() {
        let db = Database::new_in_memory().expect("in-memory db");
        assert!(toggle_cue_done_inner(&db, "  ", "cue-01", true).is_err());
        assert!(toggle_cue_done_inner(&db, "proj-1", "", true).is_err());

        let project = ProjectData {
            id: "proj-1".to_string(),
            source_key: "yt:test1234567".to_string(),
            title: "Test".to_string(),
            video_pt_path: "v.mov".to_string(),
            ref_wav_path: "r.wav".to_string(),
            ai_mp3_path: "a.mp3".to_string(),
            cues: vec![Cue {
                id: "cue-01".to_string(),
                start_sec: 0.5,
                end_sec: 1.8,
                title: "Metal latch click".to_string(),
                category: CueCategory::Sfx,
                layers: CueLayers {
                    hit: vec!["metal latch".to_string()],
                    body: vec![],
                    movement: vec![],
                },
                completed: false,
            }],
            created_at: 1_700_000_000,
        };
        db.upsert_project(&project).expect("seed project");

        toggle_cue_done_inner(&db, "proj-1", "cue-01", true).expect("toggle cue");
        let reloaded = db
            .find_project_by_id("proj-1")
            .expect("query")
            .expect("exists");
        assert!(reloaded.cues[0].completed);
    }

    #[test]
    fn gemini_model_defaults_normalizes_and_persists() {
        let db = Database::new_in_memory().expect("in-memory db");
        assert_eq!(
            get_selected_model(&db).expect("default model"),
            gemini::DEFAULT_GEMINI_MODEL
        );

        let saved = save_gemini_model_inner(&db, " models/gemini-3.8-flash ").expect("save model");
        assert_eq!(saved, "gemini-3.8-flash");
        assert_eq!(
            get_selected_model(&db).expect("persisted model"),
            "gemini-3.8-flash"
        );

        assert!(save_gemini_model_inner(&db, "   ").is_err());
        assert!(save_gemini_model_inner(&db, "gemini/bad").is_err());
    }
}
