use std::collections::HashSet;
use std::path::Path;
use std::time::Duration;

use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64_STANDARD};
use reqwest::{Client, StatusCode};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::models::{
    Cue, CueCategory, CueLayers, GeminiModelOption, VibeImageInput, VibeLayers, VibeResult,
};

pub const DEFAULT_GEMINI_MODEL: &str = "gemini-3.5-flash-lite";
const GEMINI_MODELS_BASE: &str = "https://generativelanguage.googleapis.com/v1beta/models";
const REQUEST_TIMEOUT_SECS: u64 = 30;
const SPOTTING_TIMEOUT_SECS: u64 = 60;
const MAX_INLINE_AUDIO_BYTES: usize = 14 * 1024 * 1024;
const MAX_INLINE_IMAGE_BYTES: usize = 8 * 1024 * 1024;

pub fn build_vibe_system_prompt() -> &'static str {
    r#"You are a supervising sound designer translating rough English, Indonesian, or onomatopoeia sound descriptions into Soundly Cloud search queries across all three sound passes (SFX, Foley, and BG / Ambience) using Universal Category System (UCS) conventions.

Decompose the scene or sound idea into all three passes, each with three layers:
1. sfx (hard sound effects, impacts, mechanicals, vehicles, explosions, weapons, whooshes, UI/sci-fi hits):
   - transient: sharp attack, impact, click, snap, hit, or onset textures.
   - body: main resonant material, texture, friction, mechanical movement, or mid-range character.
   - low_end: sub-bass weight, rumble, thud, boom, or deep resonance.
2. foley (footsteps, cloth movement, prop handling, grabs, rustles, human effort):
   - transient: contact and attack detail (footstep heel/toe, grab, tap, latch, snap, hand impact).
   - body: core surface and material texture (cloth rub, leather creak, wood floor, prop handling).
   - low_end: movement and tail weight (body shift, cloth rustle tail, step weight, breath/effort).
3. bg (room tones, atmospheres, weather beds, walla, electrical hums/drones — NEVER invent sharp hits or impacts):
   - transient: airy high-frequency detail, sparse environmental accents, wind wisps, light drips, distant birds/insects.
   - body: main environment bed, room tone, interior/exterior wash, rain/weather bed, distant traffic or crowd walla.
   - low_end: low room pressure, distant urban rumble, electrical hum, HVAC/air drone.

Rules:
- Populate all three passes (`sfx`, `foley`, `bg`). Return 2 to 3 search queries per layer.
- Every query MUST be 2 to 3 lowercase English words following "object + action/material" style (for example: "metal door slam", "leather shoe step", "rain city street", "hvac room drone").
- Do not include Indonesian words, punctuation, numbering, or explanations."#
}

pub fn build_picture_vibe_system_prompt() -> &'static str {
    r#"You are a supervising sound designer analyzing a reference image (with an optional text focus hint) to generate Soundly Cloud search queries across all three sound passes (SFX, Foley, and BG / Ambience) using Universal Category System (UCS) conventions.

Infer every audible layer implied by the scene, objects, character actions, materials, and environment into all three passes, each with three layers:
1. sfx (hard sound effects, impacts, mechanicals, vehicles, weapons, machinery, energy):
   - transient: sharp attack, impact, click, snap, hit, or onset textures.
   - body: main resonant material, texture, friction, mechanical movement, or mid-range character.
   - low_end: sub-bass weight, rumble, thud, boom, or deep resonance.
2. foley (character interactions, surfaces, props, clothing, footsteps, handling):
   - transient: contact and attack detail (footstep heel/toe, grab, tap, latch, snap, hand impact).
   - body: core surface and material texture (cloth rub, leather creak, wood floor, prop handling).
   - low_end: movement and tail weight (body shift, cloth rustle tail, step weight, breath/effort).
3. bg (acoustic environment, weather, space, room tone, distant background beds — NEVER invent sharp hits or impacts):
   - transient: airy high-frequency detail, sparse environmental accents, wind wisps, light drips, distant birds/insects.
   - body: main environment bed, room tone, interior/exterior wash, rain/weather bed, distant traffic or crowd walla.
   - low_end: low room pressure, distant urban rumble, electrical hum, HVAC/air drone.

Also return scene_label: a concise 3 to 5 word plain English label summarizing what is in the picture (for example: "rainy neon city alley").

Rules:
- Populate all three passes (`sfx`, `foley`, `bg`). Return 2 to 3 search queries per layer.
- Every query MUST be 2 to 3 lowercase English words following "object + action/material" style (for example: "metal door slam", "leather shoe step", "rain city street", "hvac room drone").
- Do not include punctuation, numbering, or explanations."#
}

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

pub fn build_spotting_system_prompt() -> &'static str {
    r#"You are a supervising sound editor spotting a reference audio clip for sound redesign in Avid Pro Tools and Soundly Cloud.

Listen to the entire clip and segment it into 8 to 18 actionable chronological sound cues covering all three Soundly-searchable passes below (avoid noisy micro-events under 0.25s unless they are distinct sharp hits):
- sfx: Hard sound effects, impacts, mechanicals, vehicles, explosions, weapons, whooshes, UI/sci-fi hits.
- foley: Footsteps, cloth movement, prop handling, grabs, rustles, vocal effort/breaths.
- bg: Room tones, interior/exterior environments, weather/wind/rain beds, distant city/crowd walla, electrical hums/drones.

Strictly exclude (NEVER SPOT THESE):
- Music / Score (MX): Always IGNORE background music, instruments, synths, beats, melodies, and songs.
- Spoken Dialogue (DX): Always IGNORE speech, narration, singing, and spoken lines (non-verbal vocal textures like crowd walla, gasps, or screams are allowed under foley or bg).

For each cue return:
- start_sec: float start time in seconds (>= 0.0)
- end_sec: float end time in seconds (> start_sec)
- title: concise 2-line style descriptive label summarizing the sound event
- category: one of "sfx", "foley", or "bg" matching the primary pass of the cue
- layers: Soundly Cloud UCS search queries grouped into:
  - hit: 0 to 2 sharp transient/impact queries (return [] for continuous bg / ambient beds where no impact applies — never fabricate hits on room tone)
  - body: 1 to 2 main resonant material, texture, or ambient bed queries
  - move: 0 to 2 movement/whoosh/foley tail queries (return [] for static bg / ambient beds where no movement applies)

Rules:
- Every query pill MUST be 2 to 3 lowercase English words following "object + action/material" style (for example: "metal sword draw", "heavy cloth whoosh", "rain city street", "room tone hum").
- Return valid JSON strictly matching the response schema."#
}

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
    category: Option<String>,
    layers: CueLayers,
}

fn parse_cue_category(raw: Option<&str>) -> CueCategory {
    match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("foley") => CueCategory::Foley,
        Some("bg") => CueCategory::Bg,
        _ => CueCategory::Sfx,
    }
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

#[derive(Debug, Default, Deserialize)]
struct RawVibeLayers {
    #[serde(default)]
    transient: Vec<String>,
    #[serde(default)]
    body: Vec<String>,
    #[serde(default)]
    low_end: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct RawVibeResponse {
    scene_label: Option<String>,
    #[serde(default)]
    sfx: RawVibeLayers,
    #[serde(default)]
    foley: RawVibeLayers,
    #[serde(default)]
    bg: RawVibeLayers,
}

fn sanitize_vibe_layers(raw: RawVibeLayers) -> VibeLayers {
    VibeLayers {
        transient: sanitize_pill_list(raw.transient),
        body: sanitize_pill_list(raw.body),
        low_end: sanitize_pill_list(raw.low_end),
    }
}

pub fn validate_vibe_image(image: &VibeImageInput) -> Result<(&'static str, &str), String> {
    let normalized_mime = match image.mime_type.trim().to_ascii_lowercase().as_str() {
        "image/png" => "image/png",
        "image/jpeg" | "image/jpg" => "image/jpeg",
        "image/webp" => "image/webp",
        _ => return Err("Unsupported image format. Use PNG, JPEG, or WebP.".to_string()),
    };

    let data = image.data_base64.trim();
    if data.is_empty() {
        return Err("Attached picture is empty.".to_string());
    }
    if (data.len() / 4) * 3 > MAX_INLINE_IMAGE_BYTES + 3 {
        return Err("Attached picture is too large. Choose a smaller image.".to_string());
    }

    let decoded = BASE64_STANDARD
        .decode(data)
        .map_err(|_| "Invalid picture data. Try attaching the image again.".to_string())?;
    if decoded.is_empty() {
        return Err("Attached picture is empty.".to_string());
    }
    if decoded.len() > MAX_INLINE_IMAGE_BYTES {
        return Err("Attached picture is too large. Choose a smaller image.".to_string());
    }

    Ok((normalized_mime, data))
}

pub fn parse_vibe_response_with_label(body: &str) -> Result<(VibeResult, Option<String>), String> {
    let raw_json = extract_candidate_text(body)?;
    let parsed: RawVibeResponse = serde_json::from_str(&raw_json)
        .map_err(|err| format!("Failed to parse Gemini vibe JSON: {err}"))?;

    let results = VibeResult {
        sfx: sanitize_vibe_layers(parsed.sfx),
        foley: sanitize_vibe_layers(parsed.foley),
        bg: sanitize_vibe_layers(parsed.bg),
    };

    if results.is_empty() {
        return Err("Gemini returned no Soundly queries for that input.".to_string());
    }

    let scene_label = parsed
        .scene_label
        .map(|label| label.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|label| !label.is_empty());

    Ok((results, scene_label))
}

#[cfg(test)]
pub fn parse_vibe_response_body(body: &str) -> Result<VibeResult, String> {
    parse_vibe_response_with_label(body).map(|(results, _)| results)
}

fn vibe_layers_schema() -> Value {
    json!({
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
    })
}

fn vibe_request_payload(prompt: &str, image: Option<(&str, &str)>) -> Value {
    let pass_schema = vibe_layers_schema();
    match image {
        Some((mime_type, data_base64)) => {
            let user_text = if prompt.is_empty() {
                "Generate Soundly search tags for this picture.".to_string()
            } else {
                format!("Focus on: {prompt}")
            };

            json!({
                "systemInstruction": {
                    "parts": [{ "text": build_picture_vibe_system_prompt() }]
                },
                "contents": [
                    {
                        "role": "user",
                        "parts": [
                            {
                                "inlineData": {
                                    "mimeType": mime_type,
                                    "data": data_base64
                                }
                            },
                            { "text": user_text }
                        ]
                    }
                ],
                "generationConfig": {
                    "temperature": 0.3,
                    "responseMimeType": "application/json",
                    "responseSchema": {
                        "type": "OBJECT",
                        "required": ["scene_label", "sfx", "foley", "bg"],
                        "properties": {
                            "scene_label": { "type": "STRING" },
                            "sfx": pass_schema,
                            "foley": pass_schema,
                            "bg": pass_schema
                        }
                    }
                }
            })
        }
        None => json!({
            "systemInstruction": {
                "parts": [{ "text": build_vibe_system_prompt() }]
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
                    "required": ["sfx", "foley", "bg"],
                    "properties": {
                        "sfx": pass_schema,
                        "foley": pass_schema,
                        "bg": pass_schema
                    }
                }
            }
        }),
    }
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

fn official_model_display_name(id: &str) -> Option<&'static str> {
    match id {
        "gemini-4-carbon" => Some("Gemini 4 Carbon"),
        "gemini-4-neon" => Some("Gemini 4 Neon"),
        "gemini-4-hydrogen" => Some("Gemini 4 Hydrogen"),
        "gemini-3.8-flash" => Some("Gemini 3.8 Flash"),
        "gemini-3.6-flash" => Some("Gemini 3.6 Flash"),
        "gemini-3.5-flash-lite" => Some("Gemini 3.5 Flash-Lite"),
        "gemini-3.1-flash-lite" => Some("Gemini 3.1 Flash-Lite"),
        "gemini-3.1-pro-preview" | "gemini-3.1-pro" => Some("Gemini 3.1 Pro"),
        "gemini-3-flash-preview" | "gemini-3-flash" => Some("Gemini 3 Flash"),
        _ => None,
    }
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

fn is_spotsheet_candidate_model(id: &str) -> bool {
    const EXCLUDED_TOKENS: &[&str] = &[
        "-latest",
        "-image",
        "-nano-banana",
        "-tts",
        "-live",
        "-transcribe",
        "-omni",
        "-argon",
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

    parse_gemini_version(id).is_some_and(|(major, _)| major >= 3)
}

fn model_tier_rank(id: &str) -> u8 {
    match id {
        "gemini-4-carbon" => 0,
        "gemini-4-neon" => 1,
        "gemini-4-hydrogen" => 2,
        _ => 3,
    }
}

fn model_sort_key(id: &str) -> (u8, std::cmp::Reverse<(u32, u32)>, u8, &str) {
    if id == DEFAULT_GEMINI_MODEL {
        (0, std::cmp::Reverse((u32::MAX, u32::MAX)), 0, id)
    } else {
        let version = parse_gemini_version(id).unwrap_or((0, 0));
        (1, std::cmp::Reverse(version), model_tier_rank(id), id)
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
        if !is_spotsheet_candidate_model(&id) || !seen.insert(id.clone()) {
            continue;
        }

        let display_name = official_model_display_name(&id)
            .map(str::to_string)
            .or_else(|| {
                raw.display_name
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
            })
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
    image: Option<&VibeImageInput>,
) -> Result<(VibeResult, Option<String>), String> {
    let trimmed_prompt = prompt.trim();
    let validated_image = match image {
        Some(img) => Some(validate_vibe_image(img)?),
        None => None,
    };

    if trimmed_prompt.is_empty() && validated_image.is_none() {
        return Err("Describe a sound or attach a picture first.".to_string());
    }

    let payload = vibe_request_payload(trimmed_prompt, validated_image);
    let body = post_gemini_json(api_key, model_id, REQUEST_TIMEOUT_SECS, &payload).await?;
    parse_vibe_response_with_label(&body)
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

            let hit = sanitize_pill_list(raw.layers.hit);
            let body = sanitize_pill_list(raw.layers.body);
            let movement = sanitize_pill_list(raw.layers.movement);
            if hit.is_empty() && body.is_empty() && movement.is_empty() {
                return None;
            }

            Some(Cue {
                id,
                start_sec,
                end_sec,
                title,
                category: parse_cue_category(raw.category.as_deref()),
                layers: CueLayers {
                    hit,
                    body,
                    movement,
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
            "parts": [{ "text": build_spotting_system_prompt() }]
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
                            "required": ["start_sec", "end_sec", "title", "category", "layers"],
                            "properties": {
                                "start_sec": { "type": "NUMBER" },
                                "end_sec": { "type": "NUMBER" },
                                "title": { "type": "STRING" },
                                "category": {
                                    "type": "STRING",
                                    "enum": ["sfx", "foley", "bg"]
                                },
                                "layers": {
                                    "type": "OBJECT",
                                    "required": ["body"],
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
            "Audio clip is too long for automatic spotting (max ~30 minutes). Trim the clip and try again."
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
                        "text": "{\"sfx\":{\"transient\":[\"Metal Door Slam\",\"metal  door slam\",\"  \"],\"body\":[\"Iron Hinge Scrape\"],\"low_end\":[\"Deep Sub Thud\"]},\"foley\":{\"transient\":[\"Glove Grab\"],\"body\":[\"Cloth Rub\"],\"low_end\":[]},\"bg\":{\"transient\":[],\"body\":[\"Room Tone Hum\"],\"low_end\":[]}}"
                    }]
                }
            }]
        }"#;

        let parsed = parse_vibe_response_body(body).expect("parse valid vibe payload");
        assert_eq!(parsed.sfx.transient, vec!["metal door slam"]);
        assert_eq!(parsed.sfx.body, vec!["iron hinge scrape"]);
        assert_eq!(parsed.sfx.low_end, vec!["deep sub thud"]);
        assert_eq!(parsed.foley.transient, vec!["glove grab"]);
        assert_eq!(parsed.bg.body, vec!["room tone hum"]);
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
                        "text": "{\"cues\":[{\"start_sec\":5.2,\"end_sec\":4.1,\"title\":\"Sword  unsheathe ring\",\"category\":\"foley\",\"layers\":{\"hit\":[\"Metal Ring Sharp\",\"metal ring sharp\"],\"body\":[\"Sword Draw Scrape\"],\"move\":[\"Heavy Cloth Whoosh\"]}},{\"start_sec\":-1.0,\"end_sec\":0.0,\"title\":\"Opening sub boom\",\"category\":\"unknown\",\"layers\":{\"hit\":[],\"body\":[\"Room Tone Dark\"],\"move\":[\"Deep Sub Boom\"]}},{\"start_sec\":2.0,\"end_sec\":3.0,\"title\":\"   \",\"layers\":{\"hit\":[],\"body\":[],\"move\":[]}}]}"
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
        assert_eq!(cues[0].category, CueCategory::Sfx);
        assert!(!cues[0].completed);

        assert_eq!(cues[1].id, "cue-02");
        assert_eq!(cues[1].start_sec, 5.2);
        assert_eq!(cues[1].end_sec, 5.45);
        assert_eq!(cues[1].title, "Sword unsheathe ring");
        assert_eq!(cues[1].category, CueCategory::Foley);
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
                    "name": "models/gemini-3.1-pro-preview",
                    "displayName": "Gemini 3.1 Pro Preview",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3-flash-preview",
                    "displayName": "Gemini 3 Flash Preview",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.6-flash",
                    "displayName": "Gemini 3.6 Flash Raw",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.8-flash",
                    "displayName": "Gemini 3.8 Flash",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-4-hydrogen",
                    "displayName": "Gemini 4 Hydrogen Raw",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-4-neon",
                    "displayName": "Gemini 4 Neon Raw",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-4-carbon",
                    "displayName": "Gemini 4 Carbon Raw",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-4-argon",
                    "displayName": "Gemini 4 Argon (Deprecated)",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-4-live",
                    "displayName": "Gemini 4 Live",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.8-live",
                    "displayName": "Gemini 3.8 Live",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.8-flash-tts",
                    "displayName": "Gemini 3.8 Flash TTS",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-3.5-transcribe",
                    "displayName": "Gemini 3.5 Transcribe",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-omni-1.2-flash",
                    "displayName": "Gemini Omni Flash",
                    "supportedGenerationMethods": ["generateContent"]
                },
                {
                    "name": "models/gemini-nano-banana-2.1",
                    "displayName": "Nano Banana 2.1",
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
                    "name": "models/gemini-3.1-flash-image",
                    "displayName": "Nano Banana 2",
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
                    id: "gemini-4-carbon".to_string(),
                    display_name: "Gemini 4 Carbon".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-4-neon".to_string(),
                    display_name: "Gemini 4 Neon".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-4-hydrogen".to_string(),
                    display_name: "Gemini 4 Hydrogen".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-3.8-flash".to_string(),
                    display_name: "Gemini 3.8 Flash".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-3.6-flash".to_string(),
                    display_name: "Gemini 3.6 Flash".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-3.1-flash-lite".to_string(),
                    display_name: "Gemini 3.1 Flash-Lite".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-3.1-pro-preview".to_string(),
                    display_name: "Gemini 3.1 Pro".to_string(),
                },
                GeminiModelOption {
                    id: "gemini-3-flash-preview".to_string(),
                    display_name: "Gemini 3 Flash".to_string(),
                },
            ]
        );
    }

    #[test]
    fn build_spotting_prompt_covers_all_passes_excludes_mx_dx_and_requires_category_schema() {
        let prompt = build_spotting_system_prompt();
        assert!(prompt.contains("sfx:"));
        assert!(prompt.contains("foley:"));
        assert!(prompt.contains("bg:"));
        assert!(prompt.contains("category:"));
        assert!(prompt.contains("Music / Score (MX)"));
        assert!(prompt.contains("Spoken Dialogue (DX)"));

        let payload = spotting_request_payload("AAAA");
        let item_schema = &payload["generationConfig"]["responseSchema"]["properties"]["cues"]["items"];
        assert_eq!(
            item_schema["properties"]["category"]["enum"],
            json!(["sfx", "foley", "bg"])
        );
        let required = item_schema["required"]
            .as_array()
            .expect("required cue properties");
        assert!(required.iter().any(|val| val == "category"));
    }

    #[test]
    fn parse_spotting_response_allows_bg_cues_without_hit_or_move_and_skips_empty_layers() {
        let body = r#"{
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": "{\"cues\":[{\"start_sec\":0.0,\"end_sec\":8.0,\"title\":\"Rainy alley room tone\",\"category\":\"bg\",\"layers\":{\"body\":[\"Rain City Street\",\"Room Tone Hum\"]}},{\"start_sec\":8.0,\"end_sec\":9.0,\"title\":\"Empty Music Segment\",\"category\":\"sfx\",\"layers\":{\"hit\":[],\"body\":[],\"move\":[]}}]}"
                    }]
                }
            }]
        }"#;

        let cues = parse_spotting_response_body(body).expect("parse bg spotting response");
        assert_eq!(cues.len(), 1);
        assert_eq!(cues[0].title, "Rainy alley room tone");
        assert_eq!(cues[0].category, CueCategory::Bg);
        assert!(cues[0].layers.hit.is_empty());
        assert_eq!(cues[0].layers.body, vec!["rain city street", "room tone hum"]);
        assert!(cues[0].layers.movement.is_empty());
    }

    #[test]
    fn build_vibe_prompt_covers_all_three_passes_and_bg_guardrails() {
        let prompt = build_vibe_system_prompt();
        assert!(prompt.contains("1. sfx") && prompt.contains("2. foley") && prompt.contains("3. bg"));
        assert!(prompt.contains("footstep heel/toe") && prompt.contains("cloth rub"));
        assert!(prompt.contains("room tone") && prompt.contains("HVAC") && prompt.contains("NEVER invent sharp hits or impacts"));
    }

    #[test]
    fn picture_vibe_validation_payload_and_response_label_work() {
        let valid = VibeImageInput {
            mime_type: "image/jpg".to_string(),
            data_base64: BASE64_STANDARD.encode(b"fake-jpeg-bytes"),
        };
        let (mime, _) = validate_vibe_image(&valid).expect("valid jpg");
        assert_eq!(mime, "image/jpeg");

        let bad_mime = VibeImageInput {
            mime_type: "image/gif".to_string(),
            data_base64: BASE64_STANDARD.encode(b"gif"),
        };
        assert!(validate_vibe_image(&bad_mime).is_err());

        let empty_img = VibeImageInput {
            mime_type: "image/png".to_string(),
            data_base64: "   ".to_string(),
        };
        assert!(validate_vibe_image(&empty_img).is_err());

        let payload = vibe_request_payload("", Some((mime, &valid.data_base64)));
        let parts = payload["contents"][0]["parts"]
            .as_array()
            .expect("multimodal parts");
        assert_eq!(parts.len(), 2);
        assert_eq!(parts[0]["inlineData"]["mimeType"], "image/jpeg");
        assert_eq!(
            parts[1]["text"],
            "Generate Soundly search tags for this picture."
        );
        assert_eq!(
            payload["generationConfig"]["responseSchema"]["required"],
            json!(["scene_label", "sfx", "foley", "bg"])
        );

        let body = r#"{
            "candidates": [{
                "content": {
                    "parts": [{
                        "text": "{\"scene_label\":\"  Rainy   alley neon sign \",\"sfx\":{\"transient\":[\"Water Splash Hit\"],\"body\":[\"Electric Neon Buzz\"],\"low_end\":[\"Distant Thunder Rumble\"]},\"foley\":{\"transient\":[\"Wet Shoe Step\"],\"body\":[\"Raincoat Cloth Rub\"],\"low_end\":[\"Heavy Puddle Walk\"]},\"bg\":{\"transient\":[\"Rain Drop Drip\"],\"body\":[\"Rain City Street\"],\"low_end\":[\"Neon Hum Drone\"]}}"
                    }]
                }
            }]
        }"#;
        let (results, label) = parse_vibe_response_with_label(body).expect("parse labeled vibe");
        assert_eq!(label.as_deref(), Some("Rainy alley neon sign"));
        assert_eq!(results.sfx.transient, vec!["water splash hit"]);
        assert_eq!(results.foley.body, vec!["raincoat cloth rub"]);
        assert_eq!(results.bg.low_end, vec!["neon hum drone"]);
        assert_eq!(parse_vibe_response_body(body).expect("wrapper parses"), results);
    }
}
