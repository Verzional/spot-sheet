use std::path::Path;

use tauri::{AppHandle, State};

use crate::AppState;
use crate::models::{PrepStage, ProjectData, VibeLayers};
use crate::services::db::{Database, SETTING_GEMINI_API_KEY};
use crate::services::{gemini, transcode};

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
    let mut project = state
        .db
        .find_project_by_id(pid)?
        .ok_or_else(|| format!("Project '{pid}' was not found."))?;

    if !Path::new(&project.ai_mp3_path).is_file() {
        return Err("Prepared reference audio (ai_input.mp3) is missing on disk.".to_string());
    }

    transcode::emit_progress(
        &app,
        PrepStage::Spotting,
        "Spotting cues with Gemini 3.5 Flash Lite...",
        Some(80),
    );

    let cues = match gemini::spot_reference_audio(&api_key, Path::new(&project.ai_mp3_path)).await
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
    use crate::models::{Cue, CueLayers};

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
}
