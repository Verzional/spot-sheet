use std::path::Path;
use std::sync::{Mutex, MutexGuard};

use rusqlite::{Connection, OptionalExtension, Row, params};

use crate::models::{Cue, ProjectData, VibeHistoryEntry, VibeLayers, VibeResult};

pub const SETTING_GEMINI_API_KEY: &str = "gemini_api_key";
pub const SETTING_GEMINI_MODEL: &str = "gemini_model";
pub const MAX_VIBE_HISTORY_ENTRIES: usize = 50;
const VIBE_MODE_ALL: &str = "all";

const SCHEMA_SQL: &str = r#"
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
    id             TEXT PRIMARY KEY,
    source_key     TEXT UNIQUE NOT NULL,
    title          TEXT NOT NULL,
    video_pt_path  TEXT NOT NULL,
    ref_wav_path   TEXT NOT NULL,
    ai_mp3_path    TEXT NOT NULL,
    cues_json      TEXT NOT NULL,
    created_at     INTEGER NOT NULL,
    last_opened_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS vibe_history (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    mode              TEXT NOT NULL,
    prompt            TEXT NOT NULL,
    normalized_prompt TEXT NOT NULL,
    layers_json       TEXT NOT NULL,
    created_at        INTEGER NOT NULL,
    UNIQUE(mode, normalized_prompt)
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
        Self::migrate_projects_last_opened_at(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    fn migrate_projects_last_opened_at(conn: &Connection) -> Result<(), String> {
        let mut stmt = conn
            .prepare("PRAGMA table_info(projects)")
            .map_err(|err| format!("Failed to inspect projects table schema: {err}"))?;
        let columns: Vec<String> = stmt
            .query_map([], |row| row.get::<_, String>(1))
            .map_err(|err| format!("Failed to read projects columns: {err}"))?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|err| format!("Failed to collect projects columns: {err}"))?;

        if !columns.iter().any(|col| col == "last_opened_at") {
            conn.execute(
                "ALTER TABLE projects ADD COLUMN last_opened_at INTEGER NOT NULL DEFAULT 0",
                [],
            )
            .map_err(|err| format!("Failed to add last_opened_at column: {err}"))?;
        }

        conn.execute(
            "UPDATE projects SET last_opened_at = created_at WHERE last_opened_at = 0",
            [],
        )
        .map_err(|err| format!("Failed to backfill last_opened_at: {err}"))?;

        Ok(())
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
                id, source_key, title, video_pt_path, ref_wav_path, ai_mp3_path, cues_json, created_at, last_opened_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
             ON CONFLICT(source_key) DO UPDATE SET
                id = excluded.id,
                title = excluded.title,
                video_pt_path = excluded.video_pt_path,
                ref_wav_path = excluded.ref_wav_path,
                ai_mp3_path = excluded.ai_mp3_path,
                cues_json = excluded.cues_json,
                created_at = excluded.created_at,
                last_opened_at = MAX(projects.last_opened_at, excluded.last_opened_at)",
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
             ORDER BY last_opened_at DESC, created_at DESC, rowid DESC
             LIMIT 1",
            [],
            row_to_project,
        )
        .optional()
        .map_err(|err| format!("Failed to load latest project: {err}"))?
        .transpose()
    }

    pub fn touch_project_opened(&self, project_id: &str, opened_at: i64) -> Result<(), String> {
        let conn = self.lock_conn()?;
        conn.execute(
            "UPDATE projects SET last_opened_at = ?1 WHERE id = ?2",
            params![opened_at, project_id],
        )
        .map_err(|err| format!("Failed to update project last_opened_at: {err}"))?;
        Ok(())
    }

    pub fn list_projects_with_opened_at(&self) -> Result<Vec<(ProjectData, i64)>, String> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, source_key, title, video_pt_path, ref_wav_path, ai_mp3_path, cues_json, created_at, last_opened_at
                 FROM projects
                 ORDER BY last_opened_at DESC, created_at DESC, rowid DESC",
            )
            .map_err(|err| format!("Failed to prepare project history query: {err}"))?;

        let rows = stmt
            .query_map([], row_to_project_with_opened_at)
            .map_err(|err| format!("Failed to list projects: {err}"))?;

        let mut items = Vec::new();
        for row in rows {
            let parsed = row.map_err(|err| format!("Failed to read project history row: {err}"))??;
            items.push(parsed);
        }
        Ok(items)
    }

    pub fn delete_project(&self, project_id: &str) -> Result<bool, String> {
        let conn = self.lock_conn()?;
        let affected = conn
            .execute("DELETE FROM projects WHERE id = ?1", params![project_id])
            .map_err(|err| format!("Failed to delete project '{project_id}': {err}"))?;
        Ok(affected > 0)
    }

    pub fn normalize_vibe_prompt(prompt: &str) -> String {
        prompt
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase()
    }

    pub fn record_vibe_history(
        &self,
        prompt: &str,
        results: &VibeResult,
        created_at: i64,
    ) -> Result<VibeHistoryEntry, String> {
        let trimmed_prompt = prompt.trim();
        if trimmed_prompt.is_empty() {
            return Err("Cannot record an empty vibe prompt.".to_string());
        }
        let normalized_prompt = Self::normalize_vibe_prompt(trimmed_prompt);
        let layers_json = serde_json::to_string(results)
            .map_err(|err| format!("Failed to serialize vibe results: {err}"))?;

        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT INTO vibe_history (mode, prompt, normalized_prompt, layers_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(mode, normalized_prompt) DO UPDATE SET
                prompt = excluded.prompt,
                layers_json = excluded.layers_json,
                created_at = excluded.created_at",
            params![VIBE_MODE_ALL, trimmed_prompt, normalized_prompt, layers_json, created_at],
        )
        .map_err(|err| format!("Failed to save vibe search history: {err}"))?;

        conn.execute(
            "DELETE FROM vibe_history
             WHERE id NOT IN (
                 SELECT id FROM vibe_history
                 ORDER BY created_at DESC, id DESC
                 LIMIT ?1
             )",
            params![MAX_VIBE_HISTORY_ENTRIES as i64],
        )
        .map_err(|err| format!("Failed to prune vibe search history: {err}"))?;

        conn.query_row(
            "SELECT id, mode, prompt, layers_json, created_at
             FROM vibe_history
             WHERE mode = ?1 AND normalized_prompt = ?2",
            params![VIBE_MODE_ALL, normalized_prompt],
            row_to_vibe_history,
        )
        .map_err(|err| format!("Failed to reload saved vibe history entry: {err}"))?
    }

    pub fn list_vibe_history(&self) -> Result<Vec<VibeHistoryEntry>, String> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, mode, prompt, layers_json, created_at
                 FROM vibe_history
                 ORDER BY created_at DESC, id DESC
                 LIMIT ?1",
            )
            .map_err(|err| format!("Failed to prepare vibe history query: {err}"))?;

        let rows = stmt
            .query_map(params![MAX_VIBE_HISTORY_ENTRIES as i64], row_to_vibe_history)
            .map_err(|err| format!("Failed to query vibe history: {err}"))?;

        let mut entries = Vec::new();
        for row in rows {
            let parsed = row.map_err(|err| format!("Failed to read vibe history row: {err}"))??;
            entries.push(parsed);
        }
        Ok(entries)
    }

    pub fn delete_vibe_history_entry(&self, entry_id: i64) -> Result<bool, String> {
        let conn = self.lock_conn()?;
        let affected = conn
            .execute("DELETE FROM vibe_history WHERE id = ?1", params![entry_id])
            .map_err(|err| format!("Failed to delete vibe history entry {entry_id}: {err}"))?;
        Ok(affected > 0)
    }

    pub fn clear_vibe_history(&self) -> Result<(), String> {
        let conn = self.lock_conn()?;
        conn.execute("DELETE FROM vibe_history", [])
            .map_err(|err| format!("Failed to clear vibe history: {err}"))?;
        Ok(())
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

fn row_to_project_with_opened_at(
    row: &Row<'_>,
) -> rusqlite::Result<Result<(ProjectData, i64), String>> {
    let project = match row_to_project(row)? {
        Ok(proj) => proj,
        Err(err) => return Ok(Err(err)),
    };
    let last_opened_at: i64 = row.get(8)?;
    Ok(Ok((project, last_opened_at)))
}

fn row_to_vibe_history(row: &Row<'_>) -> rusqlite::Result<Result<VibeHistoryEntry, String>> {
    let id: i64 = row.get(0)?;
    let mode_raw: String = row.get(1)?;
    let prompt: String = row.get(2)?;
    let layers_json: String = row.get(3)?;
    let created_at: i64 = row.get(4)?;

    let results = match serde_json::from_str::<VibeResult>(&layers_json) {
        Ok(parsed) if !parsed.is_empty() => parsed,
        _ => match serde_json::from_str::<VibeLayers>(&layers_json) {
            Ok(legacy_layers) => match mode_raw.trim().to_ascii_lowercase().as_str() {
                "foley" => VibeResult {
                    foley: legacy_layers,
                    ..Default::default()
                },
                "bg" => VibeResult {
                    bg: legacy_layers,
                    ..Default::default()
                },
                _ => VibeResult {
                    sfx: legacy_layers,
                    ..Default::default()
                },
            },
            Err(err) => {
                return Ok(Err(format!(
                    "Failed to deserialize vibe layers_json for entry {id}: {err}"
                )));
            }
        },
    };

    Ok(Ok(VibeHistoryEntry {
        id,
        prompt,
        results,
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

    #[test]
    fn legacy_projects_table_migrates_last_opened_at_from_created_at() {
        let conn = Connection::open_in_memory().expect("in-memory conn");
        conn.execute_batch(
            "CREATE TABLE projects (
                id            TEXT PRIMARY KEY,
                source_key    TEXT UNIQUE NOT NULL,
                title         TEXT NOT NULL,
                video_pt_path TEXT NOT NULL,
                ref_wav_path  TEXT NOT NULL,
                ai_mp3_path   TEXT NOT NULL,
                cues_json     TEXT NOT NULL,
                created_at    INTEGER NOT NULL
            );
            INSERT INTO projects (
                id, source_key, title, video_pt_path, ref_wav_path, ai_mp3_path, cues_json, created_at
            ) VALUES (
                'legacy-1', 'yt:legacy12345', 'Legacy Clip', 'v.mov', 'r.wav', 'a.mp3', '[]', 1700000500
            );",
        )
        .expect("seed legacy table");

        let db = Database::init(conn).expect("migrate legacy db");
        let items = db.list_projects_with_opened_at().expect("list migrated");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].0.id, "legacy-1");
        assert_eq!(items[0].1, 1_700_000_500);
    }

    #[test]
    fn project_history_touch_bumps_order_and_delete_removes_row() {
        let db = Database::new_in_memory().expect("in-memory db");
        let older = sample_project("proj-older", "yt:abc123", 1_700_000_000);
        let newer = sample_project("proj-newer", "yt:xyz789", 1_700_000_100);
        db.upsert_project(&older).expect("insert older");
        db.upsert_project(&newer).expect("insert newer");

        db.touch_project_opened("proj-older", 1_700_000_500)
            .expect("bump older");

        let latest = db.get_latest_project().expect("latest").expect("exists");
        assert_eq!(latest.id, "proj-older");

        let history = db.list_projects_with_opened_at().expect("list history");
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].0.id, "proj-older");
        assert_eq!(history[0].1, 1_700_000_500);
        assert_eq!(history[1].0.id, "proj-newer");

        assert!(db.delete_project("proj-older").expect("delete older"));
        assert!(!db.delete_project("proj-older").expect("delete missing"));
        let remaining = db.list_projects_with_opened_at().expect("list remaining");
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].0.id, "proj-newer");
    }

    #[test]
    fn vibe_history_deduplicates_caps_at_50_and_deletes_cleanly() {
        let db = Database::new_in_memory().expect("in-memory db");
        let base_results = VibeResult {
            sfx: VibeLayers {
                transient: vec!["metal door slam".to_string()],
                body: vec!["iron hinge creak".to_string()],
                low_end: vec!["deep sub thud".to_string()],
            },
            foley: VibeLayers {
                transient: vec!["leather glove grab".to_string()],
                body: vec!["coat cloth rub".to_string()],
                low_end: vec!["heavy boot step".to_string()],
            },
            bg: VibeLayers {
                transient: vec!["dust air draft".to_string()],
                body: vec!["warehouse room tone".to_string()],
                low_end: vec!["distant industrial hum".to_string()],
            },
        };
        let updated_results = VibeResult {
            sfx: VibeLayers {
                transient: vec!["heavy steel bang".to_string()],
                body: vec!["rusty iron creak".to_string()],
                low_end: vec!["sub impact boom".to_string()],
            },
            foley: VibeLayers::default(),
            bg: VibeLayers::default(),
        };

        let first = db
            .record_vibe_history("  Pintu Besi   Berat ", &base_results, 100)
            .expect("record initial");
        // Same normalized prompt updates in place
        let deduped = db
            .record_vibe_history("pintu besi berat", &updated_results, 200)
            .expect("deduplicate vibe");
        assert_eq!(deduped.id, first.id);
        assert_eq!(deduped.results, updated_results);
        assert_eq!(db.list_vibe_history().expect("list 1").len(), 1);

        // Insert 55 distinct entries and verify cap at 50
        for idx in 0..55 {
            db.record_vibe_history(
                &format!("ambient room {idx}"),
                &base_results,
                1000 + idx as i64,
            )
            .expect("insert bg entry");
        }
        let capped = db.list_vibe_history().expect("list capped");
        assert_eq!(capped.len(), MAX_VIBE_HISTORY_ENTRIES);
        assert_eq!(capped[0].prompt, "ambient room 54");

        // Single delete & clear all
        assert!(
            db.delete_vibe_history_entry(capped[0].id)
                .expect("delete single vibe")
        );
        assert_eq!(db.list_vibe_history().expect("list after delete").len(), 49);

        db.clear_vibe_history().expect("clear vibe history");
        assert!(db.list_vibe_history().expect("empty after clear").is_empty());
    }

    #[test]
    fn vibe_history_reads_legacy_single_mode_rows() {
        let conn = Connection::open_in_memory().expect("in-memory sqlite");
        let db = Database::init(conn).expect("init schema");
        let legacy_json =
            r#"{"transient":["rain drop drip"],"body":["rain city street"],"low_end":["hvac room drone"]}"#;

        db.lock_conn()
            .expect("lock db")
            .execute(
                "INSERT INTO vibe_history (mode, prompt, normalized_prompt, layers_json, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params!["bg", "rainy neon alley", "rainy neon alley", legacy_json, 1_764_679_000],
            )
            .expect("insert legacy row");

        let entries = db.list_vibe_history().expect("list legacy vibe history");
        assert_eq!(entries.len(), 1);
        assert!(entries[0].results.sfx.is_empty());
        assert!(entries[0].results.foley.is_empty());
        assert_eq!(entries[0].results.bg.transient, vec!["rain drop drip"]);
        assert_eq!(entries[0].results.bg.body, vec!["rain city street"]);
        assert_eq!(entries[0].results.bg.low_end, vec!["hvac room drone"]);
    }
}
