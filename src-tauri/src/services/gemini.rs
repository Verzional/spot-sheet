use std::collections::HashSet;
use std::path::Path;
use std::time::Duration;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use reqwest::{Client, StatusCode};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::models::{Cue, CueLayers, GeminiModelOption, VibeLayers};

pub const DEFAULT_GEMINI_MODEL: &str = "gemini-3.5-flash-lite";
const GEMINI_MODELS_BASE: &str = "https://generativelanguage.googleapis.com/v1beta/models";
const REQUEST_TIMEOUT_SECS: u64 = 30;
const SPOTTING_TIMEOUT_SECS: u64 = 60;
const MAX_INLINE_AUDIO_BYTES: usize = 14 * 1024 * 1024;

const VIBE_SYSTEM_PROMPT: &str = r#"You are a supervising sound designer translating rough English, Indonesian, or onomatopoeia sound descriptions into Soundly Cloud search queries using Universal Category System (UCS) conventions.

Decompose the requested sound into three acoustic layers:
1. transient: sharp attack, impact, click, snap, hit, or onset textures.
2. body: main resonant material, texture, friction, mechanical movement, or mid-range character.
3. low_end: sub-bass weight, rumble, thud, boom, or deep resonance.

Rules:
- Return 3 to 4 search queries per layer.
- Every query MUST be 2 to 3 lowercase English words following "object + action/material" style (for example: "metal door slam", "iron hinge scrape", "deep sub thud").
- Do not include Indonesian words, punctuation, numbering, or explanations."#;

#[derive(Debug, Deserialize)]
struct GeminiResponse {
    candidates: Option<Vec<GeminiCandidate>>,
}

#[derive(Debug, Deserialize)]
struct GeminiCandidate {
    content: Option<GeminiContent>,
}

#[derive(Debug, Deserialize)]
struct GeminiContent {
    parts: Option<Vec<GeminiPart>>,
}

#[derive(Debug, Deserialize)]
struct GeminiPart {
    text: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GeminiErrorEnvelope {
    error: Option<GeminiErrorDetail>,
}

#[derive(Debug, Deserialize)]
struct GeminiErrorDetail {
    message: Option<String>,
}

const SPOTTING_SYSTEM_PROMPT: &str = r#"You are a supervising sound editor spotting a reference audio clip for sound redesign in Avid Pro Tools and Soundly Cloud.

Listen to the entire clip and segment it into 8 to 18 actionable chronological sound cues (avoid noisy micro-events under 0.25s unless they are distinct sharp hits).

For each cue return:
- start_sec: float start time in seconds (>= 0.0)
- end_sec: float end time in seconds (> start_sec)
- title: concise 2-line style descriptive label summarizing the sound event
- layers: Soundly Cloud UCS search queries grouped into:
  - hit: 1 to 2 sharp transient/impact queries
  - body: 1 to 2 main resonant material/texture queries
  - move: 1 to 2 movement/whoosh/foley tail queries

Rules:
- Every query pill MUST be 2 to 3 lowercase English words following "object + action/material" style (for example: "metal sword draw", "heavy cloth whoosh", "deep sub impact").
- Return valid JSON strictly matching the response schema."#;

#[derive(Debug, Deserialize)]
struct RawSpottingPayload {
    cues: Vec<RawSpottedCue>,
}

#[derive(Debug, Deserialize)]
struct RawSpottedCue {
    id: Option<String>,
    start_sec: f64,
    end_sec: f64,
    title: String,
    layers: CueLayers,
}

pub fn build_http_client(timeout_secs: u64) -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|err| format!("Failed to initialize HTTP client: {err}"))
}

fn sanitize_pill_list(items: Vec<String>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut cleaned = Vec::new();

    for item in items {
        let normalized = item
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase();
        if normalized.is_empty() {
            continue;
        }
        if seen.insert(normalized.clone()) {
            cleaned.push(normalized);
        }
    }

    cleaned
}

pub fn extract_candidate_text(body: &str) -> Result<String, String> {
    let parsed: GeminiResponse = serde_json::from_str(body)
        .map_err(|err| format!("Unexpected Gemini response format: {err}"))?;

    let text = parsed
        .candidates
        .and_then(|mut c| c.drain(..).next())
        .and_then(|c| c.content)
        .and_then(|c| c.parts)
        .and_then(|mut p| p.drain(..).find_map(|part| part.text))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Gemini returned an empty response.".to_string())?;

    Ok(text)
}

pub fn map_gemini_http_error(status: StatusCode, body: &str) -> String {
    let detail = serde_json::from_str::<GeminiErrorEnvelope>(body)
        .ok()
        .and_then(|env| env.error)
        .and_then(|err| err.message)
        .map(|msg| msg.trim().to_string())
        .filter(|msg| !msg.is_empty());

    match status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
            "Gemini API key was rejected. Check your key in Settings.".to_string()
        }
        StatusCode::TOO_MANY_REQUESTS => {
            "Gemini rate limit reached. Wait a moment and try again.".to_string()
        }
        _ => match detail {
            Some(msg) => format!("Gemini API error ({}): {msg}", status.as_u16()),
            None => format!("Gemini API request failed with HTTP {}.", status.as_u16()),
        },
    }
}

pub fn parse_vibe_response_body(body: &str) -> Result<VibeLayers, String> {
    let raw_json = extract_candidate_text(body)?;
    let parsed: VibeLayers = serde_json::from_str(&raw_json)
        .map_err(|err| format!("Failed to parse Gemini vibe JSON: {err}"))?;

    let layers = VibeLayers {
        transient: sanitize_pill_list(parsed.transient),
        body: sanitize_pill_list(parsed.body),
        low_end: sanitize_pill_list(parsed.low_end),
    };

    if layers.transient.is_empty() && layers.body.is_empty() && layers.low_end.is_empty() {
        return Err("Gemini returned no Soundly queries for that description.".to_string());
    }

    Ok(layers)
}

fn vibe_request_payload(prompt: &str) -> Value {
    json!({
        "systemInstruction": {
            "parts": [{ "text": VIBE_SYSTEM_PROMPT }]
        },
        "contents": [
            {
                "role": "user",
                "parts": [{ "text": prompt }]
            }
        ],
        "generationConfig": {
            "temperature": 0.3,
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "OBJECT",
                "required": ["transient", "body", "low_end"],
                "properties": {
                    "transient": {
                        "type": "ARRAY",
                        "items": { "type": "STRING" }
                    },
                    "body": {
                        "type": "ARRAY",
                        "items": { "type": "STRING" }
                    },
                    "low_end": {
                        "type": "ARRAY",
                        "items": { "type": "STRING" }
                    }
                }
            }
        }
    })
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GeminiModelsListResponse {
    models: Option<Vec<RawGeminiModel>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawGeminiModel {
    name: Option<String>,
    display_name: Option<String>,
    supported_generation_methods: Option<Vec<String>>,
}

pub fn normalize_model_id(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let stripped = trimmed.strip_prefix("models/").unwrap_or(trimmed).trim();
    if stripped.is_empty() {
        return Err("Gemini model ID cannot be empty.".to_string());
    }
    if !stripped
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    {
        return Err(
            "Gemini model ID may only contain letters, digits, '-', '_', and '.'.".to_string(),
        );
    }
    Ok(stripped.to_string())
}

fn generate_content_url(model_id: &str) -> Result<String, String> {
    let normalized = normalize_model_id(model_id)?;
    Ok(format!("{GEMINI_MODELS_BASE}/{normalized}:generateContent"))
}

async fn read_gemini_response(response: reqwest::Response) -> Result<String, String> {
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|err| format!("Failed to read Gemini response body: {err}"))?;

    if !status.is_success() {
        return Err(map_gemini_http_error(status, &body));
    }

    Ok(body)
}

async fn send_gemini_request(request: reqwest::RequestBuilder) -> Result<String, String> {
    let response = request.send().await.map_err(|err| {
        if err.is_timeout() {
            "Gemini request timed out. Please try again.".to_string()
        } else {
            "Unable to reach Gemini API. Check your internet connection.".to_string()
        }
    })?;
    read_gemini_response(response).await
}

async fn post_gemini_json(
    api_key: &str,
    model_id: &str,
    timeout_secs: u64,
    payload: &Value,
) -> Result<String, String> {
    let url = generate_content_url(model_id)?;
    let client = build_http_client(timeout_secs)?;
    let request = client
        .post(url)
        .header("x-goog-api-key", api_key)
        .json(payload);
    send_gemini_request(request).await
}

fn is_latest_alias(id: &str) -> bool {
    matches!(
        id,
        "gemini-flash-latest" | "gemini-flash-lite-latest" | "gemini-pro-latest"
    )
}

fn parse_gemini_version(id: &str) -> Option<(u32, u32)> {
    let rest = id.strip_prefix("gemini-")?;
    let version_token = rest.split('-').next()?;
    let mut parts = version_token.split('.');
    let major = parts.next()?.parse::<u32>().ok()?;
    let minor = parts
        .next()
        .and_then(|part| part.parse::<u32>().ok())
        .unwrap_or(0);
    Some((major, minor))
}

fn is_spotdeck_candidate_model(id: &str) -> bool {
    const EXCLUDED_TOKENS: &[&str] = &[
        "-image",
        "-tts",
        "-live",
        "-native-audio",
        "-customtools",
        "-computer-use",
        "-robotics",
        "-deep-research",
        "embedding",
        "-vision",
        "-exp",
    ];

    if !id.starts_with("gemini-") || EXCLUDED_TOKENS.iter().any(|token| id.contains(token)) {
        return false;
    }

    is_latest_alias(id) || parse_gemini_version(id).is_some_and(|(major, _)| major >= 3)
}

fn model_sort_key(id: &str) -> (u8, std::cmp::Reverse<(u32, u32)>, &str) {
    if id == DEFAULT_GEMINI_MODEL {
        (0, std::cmp::Reverse((u32::MAX, u32::MAX)), id)
    } else if is_latest_alias(id) {
        (2, std::cmp::Reverse((0, 0)), id)
    } else {
        let version = parse_gemini_version(id).unwrap_or((0, 0));
        (1, std::cmp::Reverse(version), id)
    }
}

pub fn parse_models_response_body(body: &str) -> Result<Vec<GeminiModelOption>, String> {
    let parsed: GeminiModelsListResponse = serde_json::from_str(body)
        .map_err(|err| format!("Failed to parse Gemini models list: {err}"))?;

    let mut seen = HashSet::new();
    let mut options = Vec::new();

    for raw in parsed.models.unwrap_or_default() {
        let supports_generate = raw
            .supported_generation_methods
            .as_deref()
            .unwrap_or(&[])
            .iter()
            .any(|method| method == "generateContent");
        if !supports_generate {
            continue;
        }

        let Some(name) = raw.name else {
            continue;
        };
        let Ok(id) = normalize_model_id(&name) else {
            continue;
        };
        if !is_spotdeck_candidate_model(&id) || !seen.insert(id.clone()) {
            continue;
        }

        let display_name = raw
            .display_name
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| id.clone());

        options.push(GeminiModelOption { id, display_name });
    }

    let present_ids: HashSet<String> = options.iter().map(|opt| opt.id.clone()).collect();
    options.retain(|opt| {
        opt.id
            .strip_suffix("-preview")
            .is_none_or(|base| !present_ids.contains(base))
    });

    options.sort_by(|a, b| model_sort_key(&a.id).cmp(&model_sort_key(&b.id)));

    Ok(options)
}

pub async fn list_gemini_models(api_key: &str) -> Result<Vec<GeminiModelOption>, String> {
    let client = build_http_client(REQUEST_TIMEOUT_SECS)?;
    let url = format!("{GEMINI_MODELS_BASE}?pageSize=100");
    let request = client.get(url).header("x-goog-api-key", api_key);
    let body = send_gemini_request(request).await?;
    parse_models_response_body(&body)
}

pub async fn translate_vibe(
    api_key: &str,
    model_id: &str,
    prompt: &str,
) -> Result<VibeLayers, String> {
    let trimmed_prompt = prompt.trim();
    if trimmed_prompt.is_empty() {
        return Err("Describe a sound before searching.".to_string());
    }

    let payload = vibe_request_payload(trimmed_prompt);
    let body = post_gemini_json(api_key, model_id, REQUEST_TIMEOUT_SECS, &payload).await?;
    parse_vibe_response_body(&body)
}

pub fn parse_spotting_response_body(body: &str) -> Result<Vec<Cue>, String> {
    let raw_json = extract_candidate_text(body)?;
    let parsed: RawSpottingPayload = serde_json::from_str(&raw_json)
        .map_err(|err| format!("Failed to parse Gemini cue spotting JSON: {err}"))?;

    let mut cues: Vec<Cue> = parsed
        .cues
        .into_iter()
        .filter_map(|raw| {
            let title = raw.title.split_whitespace().collect::<Vec<_>>().join(" ");
            if title.is_empty() {
                return None;
            }
            let start_sec = if raw.start_sec.is_finite() {
                raw.start_sec.max(0.0)
            } else {
                0.0
            };
            let end_sec = if raw.end_sec.is_finite() {
                raw.end_sec.max(start_sec + 0.25)
            } else {
                start_sec + 1.0
            };
            let id = raw
                .id
                .map(|val| val.trim().to_string())
                .filter(|val| !val.is_empty())
                .unwrap_or_default();

            Some(Cue {
                id,
                start_sec,
                end_sec,
                title,
                layers: CueLayers {
                    hit: sanitize_pill_list(raw.layers.hit),
                    body: sanitize_pill_list(raw.layers.body),
                    movement: sanitize_pill_list(raw.layers.movement),
                },
                completed: false,
            })
        })
        .collect();

    if cues.is_empty() {
        return Err("Gemini returned no actionable audio cues for this clip.".to_string());
    }

    cues.sort_by(|a, b| a.start_sec.total_cmp(&b.start_sec));
    for (idx, cue) in cues.iter_mut().enumerate() {
        if cue.id.is_empty() {
            cue.id = format!("cue-{:02}", idx + 1);
        }
    }

    Ok(cues)
}

fn spotting_request_payload(encoded_audio_b64: &str) -> Value {
    json!({
        "systemInstruction": {
            "parts": [{ "text": SPOTTING_SYSTEM_PROMPT }]
        },
        "contents": [
            {
                "role": "user",
                "parts": [
                    {
                        "inlineData": {
                            "mimeType": "audio/mp3",
                            "data": encoded_audio_b64
                        }
                    },
                    {
                        "text": "Spot this reference audio into chronological sound design cues with Soundly UCS queries."
                    }
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.2,
            "responseMimeType": "application/json",
            "responseSchema": {
                "type": "OBJECT",
                "required": ["cues"],
                "properties": {
                    "cues": {
                        "type": "ARRAY",
                        "items": {
                            "type": "OBJECT",
                            "required": ["start_sec", "end_sec", "title", "layers"],
                            "properties": {
                                "start_sec": { "type": "NUMBER" },
                                "end_sec": { "type": "NUMBER" },
                                "title": { "type": "STRING" },
                                "layers": {
                                    "type": "OBJECT",
                                    "required": ["hit", "body", "move"],
                                    "properties": {
                                        "hit": { "type": "ARRAY", "items": { "type": "STRING" } },
                                        "body": { "type": "ARRAY", "items": { "type": "STRING" } },
                                        "move": { "type": "ARRAY", "items": { "type": "STRING" } }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    })
}

pub fn validate_audio_payload_size(len: usize) -> Result<(), String> {
    if len == 0 {
        return Err("Prepared reference audio file is empty.".to_string());
    }
    if len > MAX_INLINE_AUDIO_BYTES {
        return Err(
            "Reference audio exceeds the inline Gemini spotting size limit (~30 minutes at 64kbps). Trim the clip before spotting."
                .to_string(),
        );
    }
    Ok(())
}

pub async fn spot_reference_audio(
    api_key: &str,
    model_id: &str,
    ai_mp3_path: &Path,
) -> Result<Vec<Cue>, String> {
    let bytes = tokio::fs::read(ai_mp3_path)
        .await
        .map_err(|err| format!("Failed to read prepared audio for spotting: {err}"))?;
    validate_audio_payload_size(bytes.len())?;

    let encoded = BASE64_STANDARD.encode(&bytes);
    let payload = spotting_request_payload(&encoded);
    let body = post_gemini_json(api_key, model_id, SPOTTING_TIMEOUT_SECS, &payload).await?;
    parse_spotting_response_body(&body)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_vibe_response_normalizes_and_deduplicates_pills() {
        let body = r#"{
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": "{\"transient\":[\"Metal Door Slam\",\"metal  door slam\",\"  \"],\"body\":[\"Iron Hinge Scrape\"],\"low_end\":[\"Deep Sub Thud\"]}"
                    }]
                }
            }]
        }"#;

        let parsed = parse_vibe_response_body(body).expect("parse valid vibe payload");
        assert_eq!(parsed.transient, vec!["metal door slam"]);
        assert_eq!(parsed.body, vec!["iron hinge scrape"]);
        assert_eq!(parsed.low_end, vec!["deep sub thud"]);
    }

    #[test]
    fn parse_vibe_response_rejects_empty_candidates() {
        let body = r#"{ "candidates": [] }"#;
        assert!(parse_vibe_response_body(body).is_err());
    }

    #[test]
    fn map_gemini_http_error_handles_auth_rate_limit_and_server_errors() {
        let auth_msg = map_gemini_http_error(StatusCode::FORBIDDEN, r#"{"error":{"message":"API key invalid"}}"#);
        assert!(auth_msg.contains("Settings"));

        let rate_msg = map_gemini_http_error(StatusCode::TOO_MANY_REQUESTS, "{}");
        assert!(rate_msg.contains("rate limit"));

        let server_msg = map_gemini_http_error(
            StatusCode::BAD_REQUEST,
            r#"{"error":{"message":"Invalid schema"}}"#,
        );
        assert!(server_msg.contains("400"));
        assert!(server_msg.contains("Invalid schema"));
    }

    #[test]
    fn parse_spotting_response_clamps_sorts_normalizes_and_assigns_ids() {
        let body = r#"{
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": "{\"cues\":[{\"start_sec\":5.2,\"end_sec\":4.1,\"title\":\"Sword  unsheathe ring\",\"layers\":{\"hit\":[\"Metal Ring Sharp\",\"metal ring sharp\"],\"body\":[\"Sword Draw Scrape\"],\"move\":[\"Heavy Cloth Whoosh\"]}},{\"start_sec\":-1.0,\"end_sec\":0.0,\"title\":\"Opening sub boom\",\"layers\":{\"hit\":[],\"body\":[\"Room Tone Dark\"],\"move\":[\"Deep Sub Boom\"]}},{\"start_sec\":2.0,\"end_sec\":3.0,\"title\":\"   \",\"layers\":{\"hit\":[],\"body\":[],\"move\":[]}}]}"
                    }]
                }
            }]
        }"#;

        let cues = parse_spotting_response_body(body).expect("parse spotting payload");
        assert_eq!(cues.len(), 2);

        assert_eq!(cues[0].id, "cue-01");
        assert_eq!(cues[0].start_sec, 0.0);
        assert_eq!(cues[0].end_sec, 0.25);
        assert_eq!(cues[0].title, "Opening sub boom");
        assert!(!cues[0].completed);

        assert_eq!(cues[1].id, "cue-02");
        assert_eq!(cues[1].start_sec, 5.2);
        assert_eq!(cues[1].end_sec, 5.45);
        assert_eq!(cues[1].title, "Sword unsheathe ring");
        assert_eq!(cues[1].layers.hit, vec!["metal ring sharp"]);
        assert_eq!(cues[1].layers.body, vec!["sword draw scrape"]);
        assert_eq!(cues[1].layers.movement, vec!["heavy cloth whoosh"]);
    }

    #[test]
    fn parse_spotting_response_rejects_empty_cues() {
        let body = r#"{
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": "{\"cues\":[]}"
                    }]
                }
            }]
        }"#;
        assert!(parse_spotting_response_body(body).is_err());
    }

    #[test]
    fn validate_audio_payload_size_rejects_empty_and_oversized() {
        assert!(validate_audio_payload_size(0).is_err());
        assert!(validate_audio_payload_size(480_000).is_ok());
        assert!(validate_audio_payload_size(MAX_INLINE_AUDIO_BYTES).is_ok());
        assert!(validate_audio_payload_size(MAX_INLINE_AUDIO_BYTES + 1).is_err());
    }

    #[test]
    fn normalize_model_id_strips_prefix_and_rejects_invalid_chars() {
        assert_eq!(
            normalize_model_id(" models/gemini-3.5-flash-lite ").expect("valid model"),
            "gemini-3.5-flash-lite"
        );
        assert_eq!(
            normalize_model_id("gemini-3.8-flash").expect("valid bare model"),
            "gemini-3.8-flash"
        );
        assert!(normalize_model_id("   ").is_err());
        assert!(normalize_model_id("gemini/../../evil").is_err());
        assert!(normalize_model_id("gemini?key=123").is_err());
    }

    #[test]
    fn parse_models_response_filters_to_generate_content_gemini_models() {
        let body = r#"{
            "models": [
                {
                    "name": "models/gemini-flash-latest",
                    "displayName": "Gemini Flash Latest",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.1-flash-lite-preview",
                    "displayName": "Gemini 3.1 Flash Lite Preview",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.1-flash-lite",
                    "displayName": "Gemini 3.1 Flash Lite",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3-flash-preview",
                    "displayName": "Gemini 3 Flash Preview",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.5-flash-lite",
                    "displayName": "Gemini 3.5 Flash-Lite",
                    "supportedGenerationMethods": ["generateContent", "countTokens"]
                },
                {
                    "name": "models/gemini-3.5-flash-lite",
                    "displayName": "Duplicate Should Skip",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-2.5-flash",
                    "displayName": "Gemini 2.5 Flash",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-2.5-flash-image",
                    "displayName": "Nano Banana",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.1-flash-image",
                    "displayName": "Nano Banana 2",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-2.5-flash-preview-tts",
                    "displayName": "Gemini 2.5 Flash Preview TTS",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.1-pro-preview-customtools",
                    "displayName": "Gemini 3.1 Pro Preview Custom Tools",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/text-embedding-004",
                    "displayName": "Embedding Model",
                    "supportedGenerationMethods": ["embedContent"]
                },
                {
                    "name": "models/gemini-pro-vision-legacy",
                    "displayName": "No Generate Content",
                    "supportedGenerationMethods": ["countTokens"]
                },
                {
                    "name": "models/gemma-3-27b-it",
                    "displayName": "Gemma 3",
                    "supportedGenerationMethods": ["generateContent"]
                }
            ]
        }"#;

        let models = parse_models_response_body(body).expect("parse models list");
        assert_eq!(
            models,
            vec![
                GeminiModelOption {
                    id: "gemini-3.5-flash-lite".to_string(),
                    display_name: "Gemini 3.5 Flash-Lite".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-3.1-flash-lite".to_string(),
                    display_name: "Gemini 3.1 Flash Lite".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-3-flash-preview".to_string(),
                    display_name: "Gemini 3 Flash Preview".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-flash-latest".to_string(),
                    display_name: "Gemini Flash Latest".to_string(),
                },
            ]
        );
    }
}
