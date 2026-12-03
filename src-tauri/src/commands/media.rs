use std::path::Path;

use tauri::{AppHandle, State};

use crate::AppState;
use crate::commands::ai::{get_selected_model, optional_api_key};
use crate::models::{PrepStage, ProjectData, SpottingCategories};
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
    categories: SpottingCategories,
) -> Result<ProjectData, String> {
    // Save transcoded paths immediately so a spotting error or missing key doesn't lose media work.
    state.db.upsert_project(&project)?;

    let maybe_key = optional_api_key(&state.db)?;
    if let Some(api_key) = maybe_key {
        let model = get_selected_model(&state.db)?;
        let passes_label = categories.enabled_labels().join("/");
        transcode::emit_progress(
            app,
            PrepStage::Spotting,
            format!("Spotting {passes_label} with {model}..."),
            Some(80),
        );
        match gemini::spot_reference_audio(
            &api_key,
            &model,
            Path::new(&project.ai_mp3_path),
            categories,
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
    categories: Option<SpottingCategories>,
) -> Result<ProjectData, String> {
    let categories = categories.unwrap_or_default();
    categories.validate()?;
    let (source_key, canonical_url, fallback_title) = transcode::normalize_youtube_url(&url)?;

    if let Some(cached) = state.db.find_project_by_source_key(&source_key)?
        && transcode::artifacts_exist_on_disk(
            &cached.video_pt_path,
            &cached.ref_wav_path,
            &cached.ai_mp3_path,
        )
    {
        if cached.cues.is_empty() && optional_api_key(&state.db)?.is_some() {
            return spot_and_persist_project(&app, &state, cached, categories).await;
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
    spot_and_persist_project(&app, &state, project, categories).await
}

#[tauri::command]
pub async fn prep_local_file(
    app: AppHandle,
    state: State<'_, AppState>,
    file_path: String,
    categories: Option<SpottingCategories>,
) -> Result<ProjectData, String> {
    let categories = categories.unwrap_or_default();
    categories.validate()?;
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
        if cached.cues.is_empty() && optional_api_key(&state.db)?.is_some() {
            return spot_and_persist_project(&app, &state, cached, categories).await;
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
    spot_and_persist_project(&app, &state, project, categories).await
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
