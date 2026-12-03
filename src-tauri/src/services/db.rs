use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::models::{Cue, ProjectData};

pub const SETTING_GEMINI_API_KEY: &str = "gemini_api_key";
pub const SETTING_GEMINI_MODEL: &str = "gemini_model";

const SCHEMA_SQL: &str = r#"
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
    id            TEXT PRIMARY KEY,
    source_key    TEXT UNIQUE NOT NULL,
    title         TEXT NOT NULL,
    video_pt_path TEXT NOT NULL,
    ref_wav_path  TEXT NOT NULL,
    ai_mp3_path   TEXT NOT NULL,
    cues_json     TEXT NOT NULL,
    created_at    INTEGER NOT NULL
);
"#;

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        let conn = Connection::open(path)
            .map_err(|err| format!("Failed to open SQLite database: {err}"))?;
        Self::init(conn)
    }

    pub fn new_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|err| format!("Failed to open in-memory SQLite database: {err}"))?;
        Self::init(conn)
    }

    fn init(conn: Connection) -> Result<Self, String> {
        conn.execute_batch(SCHEMA_SQL)
            .map_err(|err| format!("Failed to initialize SQLite schema: {err}"))?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn lock_conn(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.conn
            .lock()
            .map_err(|_| "Database connection lock poisoned".to_string())
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>, String> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT value FROM settings WHERE key = ?1",
            params![key],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|err| format!("Failed to read setting '{key}': {err}"))
    }

    pub fn upsert_setting(&self, key: &str, value: &str) -> Result<(), String> {
        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|err| format!("Failed to save setting '{key}': {err}"))?;
        Ok(())
    }

    pub fn find_project_by_source_key(
        &self,
        source_key: &str,
    ) -> Result<Option<ProjectData>, String> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT id, source_key, title, video_pt_path, ref_wav_path, ai_mp3_path, cues_json, created_at
             FROM projects
             WHERE source_key = ?1",
            params![source_key],
            row_to_project,
        )
        .optional()
        .map_err(|err| format!("Failed to query project by source_key: {err}"))?
        .transpose()
    }

    pub fn find_project_by_id(&self, project_id: &str) -> Result<Option<ProjectData>, String> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT id, source_key, title, video_pt_path, ref_wav_path, ai_mp3_path, cues_json, created_at
             FROM projects
             WHERE id = ?1",
            params![project_id],
            row_to_project,
        )
        .optional()
        .map_err(|err| format!("Failed to query project by id: {err}"))?
        .transpose()
    }

    pub fn upsert_project(&self, project: &ProjectData) -> Result<(), String> {
        let cues_json = serde_json::to_string(&project.cues)
            .map_err(|err| format!("Failed to serialize project cues: {err}"))?;
        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT INTO projects (
                id, source_key, title, video_pt_path, ref_wav_path, ai_mp3_path, cues_json, created_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(source_key) DO UPDATE SET
                id = excluded.id,
                title = excluded.title,
                video_pt_path = excluded.video_pt_path,
                ref_wav_path = excluded.ref_wav_path,
                ai_mp3_path = excluded.ai_mp3_path,
                cues_json = excluded.cues_json,
                created_at = excluded.created_at",
            params![
                project.id,
                project.source_key,
                project.title,
                project.video_pt_path,
                project.ref_wav_path,
                project.ai_mp3_path,
                cues_json,
                project.created_at,
            ],
        )
        .map_err(|err| format!("Failed to save project '{}': {err}", project.id))?;
        Ok(())
    }

    pub fn get_latest_project(&self) -> Result<Option<ProjectData>, String> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT id, source_key, title, video_pt_path, ref_wav_path, ai_mp3_path, cues_json, created_at
             FROM projects
             ORDER BY created_at DESC, rowid DESC
             LIMIT 1",
            [],
            row_to_project,
        )
        .optional()
        .map_err(|err| format!("Failed to load latest project: {err}"))?
        .transpose()
    }

    pub fn update_cue_completed(
        &self,
        project_id: &str,
        cue_id: &str,
        completed: bool,
    ) -> Result<(), String> {
        let conn = self.lock_conn()?;
        let cues_json: Option<String> = conn
            .query_row(
                "SELECT cues_json FROM projects WHERE id = ?1",
                params![project_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|err| format!("Failed to load cues for project '{project_id}': {err}"))?;

        let raw_cues = cues_json
            .ok_or_else(|| format!("Project '{project_id}' was not found in database"))?;

        let mut cues: Vec<Cue> = serde_json::from_str(&raw_cues)
            .map_err(|err| format!("Failed to parse stored cues for '{project_id}': {err}"))?;

        let target = cues
            .iter_mut()
            .find(|cue| cue.id == cue_id)
            .ok_or_else(|| format!("Cue '{cue_id}' was not found in project '{project_id}'"))?;
        target.completed = completed;

        let updated_json = serde_json::to_string(&cues)
            .map_err(|err| format!("Failed to serialize updated cues: {err}"))?;

        conn.execute(
            "UPDATE projects SET cues_json = ?1 WHERE id = ?2",
            params![updated_json, project_id],
        )
        .map_err(|err| format!("Failed to update cue completion state: {err}"))?;

        Ok(())
    }
}

fn row_to_project(row: &Row<'_>) -> rusqlite::Result<Result<ProjectData, String>> {
    let id: String = row.get(0)?;
    let source_key: String = row.get(1)?;
    let title: String = row.get(2)?;
    let video_pt_path: String = row.get(3)?;
    let ref_wav_path: String = row.get(4)?;
    let ai_mp3_path: String = row.get(5)?;
    let cues_json: String = row.get(6)?;
    let created_at: i64 = row.get(7)?;

    let cues = match serde_json::from_str::<Vec<Cue>>(&cues_json) {
        Ok(parsed) => parsed,
        Err(err) => {
            return Ok(Err(format!(
                "Failed to deserialize cues_json for project '{id}': {err}"
            )));
        }
    };

    Ok(Ok(ProjectData {
        id,
        source_key,
        title,
        video_pt_path,
        ref_wav_path,
        ai_mp3_path,
        cues,
        created_at,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{CueCategory, CueLayers};

    fn sample_project(id: &str, source_key: &str, created_at: i64) -> ProjectData {
        ProjectData {
            id: id.to_string(),
            source_key: source_key.to_string(),
            title: format!("Project {id}"),
            video_pt_path: format!("projects/{id}/video_PT.mov"),
            ref_wav_path: format!("projects/{id}/ref_48k.wav"),
            ai_mp3_path: format!("projects/{id}/ai_input.mp3"),
            cues: vec![
                Cue {
                    id: "cue-1".to_string(),
                    start_sec: 1.5,
                    end_sec: 3.0,
                    title: "Heavy door creak + metallic thud".to_string(),
                    category: CueCategory::Sfx,
                    layers: CueLayers {
                        hit: vec!["metal door slam".to_string()],
                        body: vec!["iron hinge creak".to_string()],
                        movement: vec!["heavy door slide".to_string()],
                    },
                    completed: false,
                },
                Cue {
                    id: "cue-2".to_string(),
                    start_sec: 4.0,
                    end_sec: 5.2,
                    title: "Cloth rustle + footsteps".to_string(),
                    category: CueCategory::Foley,
                    layers: CueLayers {
                        hit: vec!["boot step concrete".to_string()],
                        body: vec!["heavy coat rustle".to_string()],
                        movement: vec!["fast cloth whoosh".to_string()],
                    },
                    completed: false,
                },
            ],
            created_at,
        }
    }

    #[test]
    fn settings_upsert_and_read() {
        let db = Database::new_in_memory().expect("in-memory db");
        assert_eq!(
            db.get_setting(SETTING_GEMINI_API_KEY)
                .expect("read missing key"),
            None
        );

        db.upsert_setting(SETTING_GEMINI_API_KEY, "test-key-1")
            .expect("insert key");
        assert_eq!(
            db.get_setting(SETTING_GEMINI_API_KEY)
                .expect("read inserted key"),
            Some("test-key-1".to_string())
        );

        db.upsert_setting(SETTING_GEMINI_API_KEY, "test-key-2")
            .expect("update key");
        assert_eq!(
            db.get_setting(SETTING_GEMINI_API_KEY)
                .expect("read updated key"),
            Some("test-key-2".to_string())
        );
    }

    #[test]
    fn project_cache_hit_miss_and_latest_ordering() {
        let db = Database::new_in_memory().expect("in-memory db");
        assert_eq!(db.get_latest_project().expect("empty latest"), None);
        assert_eq!(
            db.find_project_by_source_key("yt:missing")
                .expect("cache miss"),
            None
        );

        let older = sample_project("proj-older", "yt:abc123", 1_700_000_000);
        let newer = sample_project("proj-newer", "yt:xyz789", 1_700_000_100);
        db.upsert_project(&older).expect("insert older");
        db.upsert_project(&newer).expect("insert newer");

        let hit = db
            .find_project_by_source_key("yt:abc123")
            .expect("cache lookup")
            .expect("cache hit");
        assert_eq!(hit, older);

        let by_id = db
            .find_project_by_id("proj-older")
            .expect("id lookup")
            .expect("id hit");
        assert_eq!(by_id, older);
        assert_eq!(
            db.find_project_by_id("proj-missing").expect("id miss"),
            None
        );

        let latest = db
            .get_latest_project()
            .expect("latest lookup")
            .expect("latest project");
        assert_eq!(latest.id, "proj-newer");
    }

    #[test]
    fn cue_completion_persists_and_rejects_missing_ids() {
        let db = Database::new_in_memory().expect("in-memory db");
        let proj = sample_project("proj-1", "file:deadbeef", 1_700_000_200);
        db.upsert_project(&proj).expect("insert project");

        db.update_cue_completed("proj-1", "cue-2", true)
            .expect("toggle cue done");

        let reloaded = db
            .find_project_by_source_key("file:deadbeef")
            .expect("reload")
            .expect("project exists");
        assert!(!reloaded.cues[0].completed);
        assert!(reloaded.cues[1].completed);

        let missing_cue = db.update_cue_completed("proj-1", "cue-999", true);
        assert!(missing_cue.is_err());

        let missing_project = db.update_cue_completed("proj-missing", "cue-1", true);
        assert!(missing_project.is_err());
    }
}
