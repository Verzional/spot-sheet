use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct CueLayers {
    #[serde(default)]
    pub hit: Vec<String>,
    #[serde(default)]
    pub body: Vec<String>,
    #[serde(rename = "move", default)]
    pub movement: Vec<String>,
}

const fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct SpottingCategories {
    #[serde(default = "default_true")]
    pub sfx: bool,
    #[serde(default = "default_true")]
    pub foley: bool,
    #[serde(default = "default_true")]
    pub bg: bool,
}

impl Default for SpottingCategories {
    fn default() -> Self {
        Self {
            sfx: true,
            foley: true,
            bg: true,
        }
    }
}

impl SpottingCategories {
    pub fn validate(&self) -> Result<(), String> {
        if !self.sfx && !self.foley && !self.bg {
            return Err("Select at least one spotting pass (SFX, Foley, or BG).".to_string());
        }
        Ok(())
    }

    pub fn enabled_labels(&self) -> Vec<&'static str> {
        let mut labels = Vec::new();
        if self.sfx {
            labels.push("SFX");
        }
        if self.foley {
            labels.push("Foley");
        }
        if self.bg {
            labels.push("BG");
        }
        labels
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Cue {
    pub id: String,
    pub start_sec: f64,
    pub end_sec: f64,
    pub title: String,
    pub layers: CueLayers,
    #[serde(default)]
    pub completed: bool,
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum VibeMode {
    #[default]
    Sfx,
    Foley,
    Bg,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct VibeLayers {
    pub transient: Vec<String>,
    pub body: Vec<String>,
    pub low_end: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ProjectData {
    pub id: String,
    pub source_key: String,
    pub title: String,
    pub video_pt_path: String,
    pub ref_wav_path: String,
    pub ai_mp3_path: String,
    pub cues: Vec<Cue>,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SoundlyDispatchStatus {
    Sent,
    Copied,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SoundlyDispatchResult {
    pub status: SoundlyDispatchStatus,
    pub query: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PrepStage {
    Downloading,
    Probing,
    Transcoding,
    Spotting,
    Ready,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PrepProgress {
    pub stage: PrepStage,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub percent: Option<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct GeminiModelOption {
    pub id: String,
    pub display_name: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cue_round_trip_and_move_rename() {
        let cue = Cue {
            id: "cue-1".to_string(),
            start_sec: 4.0,
            end_sec: 5.8,
            title: "Heavy cloth whoosh + sword draw".to_string(),
            layers: CueLayers {
                hit: vec!["metal ring sharp".to_string()],
                body: vec!["sword unsheathe scrape".to_string()],
                movement: vec!["heavy cloth whoosh".to_string()],
            },
            completed: false,
        };

        let json = serde_json::to_string(&cue).expect("serialize cue");
        assert!(json.contains("\"move\":[\"heavy cloth whoosh\"]"));

        let decoded: Cue = serde_json::from_str(&json).expect("deserialize cue");
        assert_eq!(decoded, cue);
    }

    #[test]
    fn cue_defaults_completed_to_false_when_omitted() {
        let raw = r#"{
            "id": "cue-2",
            "start_sec": 1.2,
            "end_sec": 2.4,
            "title": "Door latch click",
            "layers": { "hit": ["metal latch"], "body": ["wood creak"], "move": ["door swing"] }
        }"#;

        let decoded: Cue = serde_json::from_str(raw).expect("deserialize cue without completed");
        assert!(!decoded.completed);
    }

    #[test]
    fn vibe_layers_and_project_data_round_trip() {
        let vibe = VibeLayers {
            transient: vec!["metal door slam".to_string()],
            body: vec!["heavy iron scrape".to_string()],
            low_end: vec!["deep sub thud".to_string()],
        };
        let vibe_json = serde_json::to_string(&vibe).expect("serialize vibe");
        let vibe_decoded: VibeLayers = serde_json::from_str(&vibe_json).expect("deserialize vibe");
        assert_eq!(vibe_decoded, vibe);

        let project = ProjectData {
            id: "a1b2c3d4e5f6".to_string(),
            source_key: "yt:dQw4w9WgXcQ".to_string(),
            title: "Sword Fight Reference".to_string(),
            video_pt_path: "projects/a1b2c3d4e5f6/video_PT.mov".to_string(),
            ref_wav_path: "projects/a1b2c3d4e5f6/ref_48k.wav".to_string(),
            ai_mp3_path: "projects/a1b2c3d4e5f6/ai_input.mp3".to_string(),
            cues: vec![],
            created_at: 1_764_678_000,
        };
        let proj_json = serde_json::to_string(&project).expect("serialize project");
        let proj_decoded: ProjectData =
            serde_json::from_str(&proj_json).expect("deserialize project");
        assert_eq!(proj_decoded, project);
    }

    #[test]
    fn dispatch_result_and_prep_progress_round_trip() {
        let dispatch = SoundlyDispatchResult {
            status: SoundlyDispatchStatus::Copied,
            query: "metal door slam".to_string(),
        };
        let dispatch_json = serde_json::to_string(&dispatch).expect("serialize dispatch");
        assert!(dispatch_json.contains("\"status\":\"copied\""));
        let dispatch_decoded: SoundlyDispatchResult =
            serde_json::from_str(&dispatch_json).expect("deserialize dispatch");
        assert_eq!(dispatch_decoded, dispatch);

        let progress_without_percent = PrepProgress {
            stage: PrepStage::Probing,
            message: "Probing frame rate...".to_string(),
            percent: None,
        };
        let progress_json =
            serde_json::to_string(&progress_without_percent).expect("serialize progress");
        assert!(!progress_json.contains("percent"));
        assert!(progress_json.contains("\"stage\":\"probing\""));
        let progress_decoded: PrepProgress =
            serde_json::from_str(&progress_json).expect("deserialize progress");
        assert_eq!(progress_decoded, progress_without_percent);

        let progress_with_percent = PrepProgress {
            stage: PrepStage::Transcoding,
            message: "Encoding DNxHR LB...".to_string(),
            percent: Some(65),
        };
        let with_pct_json =
            serde_json::to_string(&progress_with_percent).expect("serialize progress with percent");
        assert!(with_pct_json.contains("\"percent\":65"));
    }

    #[test]
    fn spotting_categories_default_validate_and_deserialize() {
        let defaults = SpottingCategories::default();
        assert!(defaults.sfx && defaults.foley && defaults.bg);
        assert!(defaults.validate().is_ok());
        assert_eq!(defaults.enabled_labels(), vec!["SFX", "Foley", "BG"]);

        let none = SpottingCategories {
            sfx: false,
            foley: false,
            bg: false,
        };
        assert!(none.validate().is_err());

        let partial: SpottingCategories = serde_json::from_str("{}").expect("default bools");
        assert_eq!(partial, defaults);
    }

    #[test]
    fn cue_layers_defaults_omitted_arrays_to_empty() {
        let decoded: CueLayers =
            serde_json::from_str(r#"{"body":["rain city street"]}"#).expect("bg cue layers");
        assert!(decoded.hit.is_empty());
        assert_eq!(decoded.body, vec!["rain city street"]);
        assert!(decoded.movement.is_empty());
    }

    #[test]
    fn vibe_mode_defaults_to_sfx_and_round_trips_snake_case() {
        assert_eq!(VibeMode::default(), VibeMode::Sfx);

        for (variant, expected_json) in [
            (VibeMode::Sfx, "\"sfx\""),
            (VibeMode::Foley, "\"foley\""),
            (VibeMode::Bg, "\"bg\""),
        ] {
            let encoded = serde_json::to_string(&variant).expect("serialize vibe mode");
            assert_eq!(encoded, expected_json);
            let decoded: VibeMode = serde_json::from_str(&encoded).expect("deserialize vibe mode");
            assert_eq!(decoded, variant);
        }
    }
}
