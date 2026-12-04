use std::path::Path;

use tauri::{AppHandle, State};

use crate::AppState;
use crate::commands::ai::{get_selected_model, optional_api_key};
use crate::models::{PrepStage, ProjectData, ProjectHistoryItem, ProjectSourceKind};
use crate::services::gemini;
use crate::services::transcode::{self, TranscodeArtifacts};

fn project_from_artifacts(artifacts: TranscodeArtifacts) -> ProjectData {
    ProjectData {
        id: artifacts.id,
        source_key: artifacts.source_key,
        title: artifacts.title,
        video_pt_path: artifacts.video_pt_path,
        ref_wav_path: artifacts.ref_wav_path,
        ai_mp3_path: artifacts.ai_mp3_path,
        cues: Vec::new(),
        created_at: artifacts.created_at,
    }
}

async fn spot_and_persist_project(
    app: &AppHandle,
    state: &AppState,
    mut project: ProjectData,
) -> Result<ProjectData, String> {
    // Save transcoded paths immediately so a spotting error or missing key doesn't lose media work.
    state.db.upsert_project(&project)?;

    let maybe_key = optional_api_key(&state.db)?;
    if let Some(api_key) = maybe_key {
        let model = get_selected_model(&state.db)?;
        transcode::emit_progress(
            app,
            PrepStage::Spotting,
            format!("Spotting cues with {model}..."),
            Some(80),
        );
        match gemini::spot_reference_audio(
            &api_key,
            &model,
            Path::new(&project.ai_mp3_path),
        )
        .await
        {
            Ok(cues) => {
                project.cues = cues;
                state.db.upsert_project(&project)?;
            }
            Err(err) => {
                transcode::emit_progress(app, PrepStage::Error, err.clone(), None);
                return Err(err);
            }
        }
    }

    transcode::emit_progress(
        app,
        PrepStage::Ready,
        "Pro Tools assets ready to drag",
        Some(100),
    );
    Ok(project)
}

#[tauri::command]
pub async fn prep_youtube_clip(
    app: AppHandle,
    state: State<'_, AppState>,
    url: String,
) -> Result<ProjectData, String> {
    let (source_key, canonical_url, fallback_title) = transcode::normalize_youtube_url(&url)?;

    if let Some(cached) = state.db.find_project_by_source_key(&source_key)?
        && transcode::artifacts_exist_on_disk(
            &cached.video_pt_path,
            &cached.ref_wav_path,
            &cached.ai_mp3_path,
        )
    {
        let _ = state
            .db
            .touch_project_opened(&cached.id, transcode::current_unix_timestamp());
        if cached.cues.is_empty() && optional_api_key(&state.db)?.is_some() {
            return spot_and_persist_project(&app, &state, cached).await;
        }
        transcode::emit_progress(&app, PrepStage::Ready, "Loaded cached project", Some(100));
        return Ok(cached);
    }

    let artifacts = match transcode::prep_youtube(
        &app,
        &state.app_data_dir,
        &source_key,
        &canonical_url,
        &fallback_title,
    )
    .await
    {
        Ok(done) => done,
        Err(err) => {
            transcode::emit_progress(&app, PrepStage::Error, err.clone(), None);
            return Err(err);
        }
    };

    let project = project_from_artifacts(artifacts);
    spot_and_persist_project(&app, &state, project).await
}

#[tauri::command]
pub async fn prep_local_file(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
) -> Result<ProjectData, String> {
    let path = transcode::validate_local_media_path(&file_path)?;
    if transcode::is_inside_projects_dir(&path, &state.app_data_dir) {
        return Err("Cannot import SpotSheet's own exported project files.".to_string());
    }
    let path_for_hash = path.clone();
    let (source_key, title) =
        tokio::task::spawn_blocking(move || transcode::compute_local_source_key(&path_for_hash))
            .await
            .map_err(|err| format!("Failed to hash local media file: {err}"))??;

    if let Some(cached) = state.db.find_project_by_source_key(&source_key)?
        && transcode::artifacts_exist_on_disk(
            &cached.video_pt_path,
            &cached.ref_wav_path,
            &cached.ai_mp3_path,
        )
    {
        let _ = state
            .db
            .touch_project_opened(&cached.id, transcode::current_unix_timestamp());
        if cached.cues.is_empty() && optional_api_key(&state.db)?.is_some() {
            return spot_and_persist_project(&app, &state, cached).await;
        }
        transcode::emit_progress(&app, PrepStage::Ready, "Loaded cached project", Some(100));
        return Ok(cached);
    }

    let artifacts =
        match transcode::prep_local(&app, &state.app_data_dir, &path, &source_key, &title).await {
            Ok(done) => done,
            Err(err) => {
                transcode::emit_progress(&app, PrepStage::Error, err.clone(), None);
                return Err(err);
            }
        };

    let project = project_from_artifacts(artifacts);
    spot_and_persist_project(&app, &state, project).await
}

#[tauri::command]
pub fn get_latest_project(state: State<'_, AppState>) -> Result<Option<ProjectData>, String> {
    let Some(project) = state.db.get_latest_project()? else {
        return Ok(None);
    };
    if transcode::artifacts_exist_on_disk(
        &project.video_pt_path,
        &project.ref_wav_path,
        &project.ai_mp3_path,
    ) {
        Ok(Some(project))
    } else {
        Ok(None)
    }
}

#[tauri::command]
pub fn list_projects(state: State<'_, AppState>) -> Result<Vec<ProjectHistoryItem>, String> {
    let rows = state.db.list_projects_with_opened_at()?;
    let items = rows
        .into_iter()
        .map(|(project, last_opened_at)| {
            let source_kind = if project.source_key.starts_with("yt:") {
                ProjectSourceKind::Youtube
            } else {
                ProjectSourceKind::Local
            };
            let cue_count = project.cues.len();
            let completed_cue_count = project.cues.iter().filter(|cue| cue.completed).count();
            let files_available = transcode::artifacts_exist_on_disk(
                &project.video_pt_path,
                &project.ref_wav_path,
                &project.ai_mp3_path,
            );
            ProjectHistoryItem {
                id: project.id,
                source_key: project.source_key,
                source_kind,
                title: project.title,
                cue_count,
                completed_cue_count,
                created_at: project.created_at,
                last_opened_at,
                files_available,
            }
        })
        .collect();
    Ok(items)
}

#[tauri::command]
pub fn open_project(state: State<'_, AppState>, project_id: String) -> Result<ProjectData, String> {
    let pid = project_id.trim();
    if pid.is_empty() {
        return Err("Project ID is required.".to_string());
    }
    let project = state
        .db
        .find_project_by_id(pid)?
        .ok_or_else(|| format!("Project '{pid}' was not found."))?;
    if !transcode::artifacts_exist_on_disk(
        &project.video_pt_path,
        &project.ref_wav_path,
        &project.ai_mp3_path,
    ) {
        return Err("Local media files for this project are missing on disk.".to_string());
    }
    state
        .db
        .touch_project_opened(pid, transcode::current_unix_timestamp())?;
    Ok(project)
}

#[tauri::command]
pub async fn delete_project(state: State<'_, AppState>, project_id: String) -> Result<(), String> {
    let pid = project_id.trim().to_string();
    if pid.is_empty() {
        return Err("Project ID is required.".to_string());
    }
    let exists = state.db.find_project_by_id(&pid)?.is_some();
    if !exists {
        return Err(format!("Project '{pid}' was not found."));
    }

    let app_data_dir = state.app_data_dir.clone();
    let dir_id = pid.clone();
    tokio::task::spawn_blocking(move || transcode::remove_project_dir(&app_data_dir, &dir_id))
        .await
        .map_err(|err| format!("Failed to clean up project directory: {err}"))??;

    state.db.delete_project(&pid)?;
    Ok(())
}
