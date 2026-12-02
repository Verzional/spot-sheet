use std::collections::HashSet;
use std::time::Duration;

use reqwest::{Client, StatusCode};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::models::VibeLayers;

const GEMINI_ENDPOINT: &str =
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent";
const REQUEST_TIMEOUT_SECS: u64 = 30;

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

pub fn build_http_client() -> Result<Client, String> {
    Client::builder()
        .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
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

pub async fn translate_vibe(api_key: &str, prompt: &str) -> Result<VibeLayers, String> {
    let trimmed_prompt = prompt.trim();
    if trimmed_prompt.is_empty() {
        return Err("Describe a sound before searching.".to_string());
    }

    let client = build_http_client()?;
    let payload = vibe_request_payload(trimmed_prompt);

    let response = client
        .post(GEMINI_ENDPOINT)
        .header("x-goog-api-key", api_key)
        .json(&payload)
        .send()
        .await
        .map_err(|err| {
            if err.is_timeout() {
                "Gemini request timed out. Please try again.".to_string()
            } else {
                "Unable to reach Gemini API. Check your internet connection.".to_string()
            }
        })?;

    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|err| format!("Failed to read Gemini response body: {err}"))?;

    if !status.is_success() {
        return Err(map_gemini_http_error(status, &body));
    }

    parse_vibe_response_body(&body)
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
}
