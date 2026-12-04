use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter};
use tauri_plugin_shell::ShellExt;
use tokio::process::Command;

use crate::models::{PrepProgress, PrepStage};

pub const EVENT_PREP_PROGRESS: &str = "prep-progress";

const ALLOWED_MEDIA_EXTENSIONS: &[&str] = &["mp4", "mov", "mkv", "webm", "m4v", "avi"];

pub struct TranscodeArtifacts {
    pub id: String,
    pub source_key: String,
    pub title: String,
    pub video_pt_path: String,
    pub ref_wav_path: String,
    pub ai_mp3_path: String,
    pub created_at: i64,
}

struct ToolOutput {
    success: bool,
    stdout: String,
    stderr: String,
}

pub fn emit_progress(
    app: &AppHandle,
    stage: PrepStage,
    message: impl Into<String>,
    percent: Option<u8>,
) {
    let payload = PrepProgress {
        stage,
        message: message.into(),
        percent,
    };
    let _ = app.emit(EVENT_PREP_PROGRESS, payload);
}

pub fn current_unix_timestamp() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|dur| dur.as_secs() as i64)
        .unwrap_or(0)
}

/// Pure-Rust FIPS 180-4 SHA-256 hex digest (zero external crate overhead).
pub fn sha256_hex(input: &[u8]) -> String {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];

    let mut state: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];

    let bit_len = (input.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity(input.len() + 72);
    padded.extend_from_slice(input);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for (slot, word_bytes) in w.iter_mut().take(16).zip(chunk.as_chunks::<4>().0) {
            *slot = u32::from_be_bytes(*word_bytes);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    let mut out = String::with_capacity(64);
    for word in state {
        out.push_str(&format!("{word:08x}"));
    }
    out
}

pub fn project_dir_id(source_key: &str) -> String {
    sha256_hex(source_key.as_bytes())[..12].to_string()
}

fn is_valid_youtube_id(candidate: &str) -> bool {
    candidate.len() == 11
        && candidate
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn extract_youtube_video_id(raw_url: &str) -> Result<String, String> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty() {
        return Err("Enter a YouTube URL to prep.".to_string());
    }
    if trimmed.starts_with('-') || trimmed.contains(char::is_whitespace) {
        return Err("Enter a valid YouTube video URL.".to_string());
    }

    let without_scheme = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"))
        .unwrap_or(trimmed);

    let (host_raw, rest) = without_scheme
        .split_once('/')
        .ok_or_else(|| "Enter a valid YouTube video URL.".to_string())?;

    let host = host_raw.to_ascii_lowercase();
    let is_youtu_be = host == "youtu.be" || host == "www.youtu.be";
    let is_youtube = host == "youtube.com"
        || host == "www.youtube.com"
        || host == "m.youtube.com"
        || host == "music.youtube.com";

    if !is_youtu_be && !is_youtube {
        return Err("Only YouTube URLs (youtube.com or youtu.be) are supported.".to_string());
    }

    let path_and_query = rest.split('#').next().unwrap_or(rest);
    let (path, query) = match path_and_query.split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (path_and_query, None),
    };

    if is_youtu_be {
        let id = path.split('/').next().unwrap_or("");
        if is_valid_youtube_id(id) {
            return Ok(id.to_string());
        }
        return Err("Could not extract a valid YouTube video ID from youtu.be link.".to_string());
    }

    if let Some(q) = query {
        for pair in q.split('&') {
            if let Some(v) = pair.strip_prefix("v=")
                && is_valid_youtube_id(v)
            {
                return Ok(v.to_string());
            }
        }
    }

    let segments: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    if segments.len() >= 2 && matches!(segments[0], "shorts" | "embed" | "live" | "v") {
        let id = segments[1];
        if is_valid_youtube_id(id) {
            return Ok(id.to_string());
        }
    }

    Err("Could not extract a valid YouTube video ID from that URL.".to_string())
}

pub fn normalize_youtube_url(raw_url: &str) -> Result<(String, String, String), String> {
    let video_id = extract_youtube_video_id(raw_url)?;
    let source_key = format!("yt:{video_id}");
    let canonical_url = format!("https://www.youtube.com/watch?v={video_id}");
    let fallback_title = format!("YouTube Clip ({video_id})");
    Ok((source_key, canonical_url, fallback_title))
}

pub fn validate_local_media_path(file_path: &str) -> Result<PathBuf, String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("Select or drop a local video file to prep.".to_string());
    }

    let path = PathBuf::from(trimmed);
    if !path.is_file() {
        return Err("The selected media file could not be found on disk.".to_string());
    }

    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if !ALLOWED_MEDIA_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!(
            "Unsupported media format '.{ext}'. Use .mp4, .mov, .mkv, .webm, .m4v, or .avi."
        ));
    }

    Ok(path)
}

pub fn compute_local_source_key(path: &Path) -> Result<(String, String), String> {
    let metadata =
        fs::metadata(path).map_err(|err| format!("Failed to read media file metadata: {err}"))?;
    let file_len = metadata.len();
    let modified_secs = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let mut file =
        File::open(path).map_err(|err| format!("Failed to open media file for hashing: {err}"))?;
    let mut prefix = vec![0u8; 65_536];
    let bytes_read = file
        .read(&mut prefix)
        .map_err(|err| format!("Failed to read media file header: {err}"))?;
    prefix.truncate(bytes_read);

    let title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Local Reference")
        .to_string();

    let mut fingerprint = Vec::with_capacity(prefix.len() + title.len() + 32);
    fingerprint.extend_from_slice(&file_len.to_le_bytes());
    fingerprint.extend_from_slice(&modified_secs.to_le_bytes());
    fingerprint.extend_from_slice(title.as_bytes());
    fingerprint.extend_from_slice(&prefix);

    let digest = sha256_hex(&fingerprint);
    Ok((format!("file:{}", &digest[..12]), title))
}

pub fn parse_r_frame_rate(raw: &str) -> Result<String, String> {
    let first_line = raw
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .ok_or_else(|| "ffprobe did not report a video frame rate.".to_string())?;

    if let Some((num_str, den_str)) = first_line.split_once('/') {
        let num: u64 = num_str
            .trim()
            .parse()
            .map_err(|_| format!("Invalid rational frame rate numerator: '{first_line}'"))?;
        let den: u64 = den_str
            .trim()
            .parse()
            .map_err(|_| format!("Invalid rational frame rate denominator: '{first_line}'"))?;
        if num == 0 || den == 0 {
            return Err(format!("Zero frame rate reported by ffprobe: '{first_line}'"));
        }
        return Ok(format!("{num}/{den}"));
    }

    let fps: f64 = first_line
        .parse()
        .map_err(|_| format!("Unrecognized frame rate reported by ffprobe: '{first_line}'"))?;
    if !fps.is_finite() || fps <= 0.0 {
        return Err(format!("Invalid numeric frame rate reported by ffprobe: '{first_line}'"));
    }

    Ok(first_line.to_string())
}

async fn run_tool(app: &AppHandle, tool: &str, args: &[String]) -> Result<ToolOutput, String> {
    if let Ok(sidecar_cmd) = app.shell().sidecar(tool)
        && let Ok(output) = sidecar_cmd.args(args).output().await
    {
        return Ok(ToolOutput {
            success: output.status.success(),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        });
    }

    let mut command = Command::new(tool);
    command.args(args);

    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let output = command.output().await.map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            format!(
                "'{tool}' was not found. Install {tool} on your PATH (or use the packaged Windows build)."
            )
        } else {
            format!("Failed to launch '{tool}': {err}")
        }
    })?;

    Ok(ToolOutput {
        success: output.status.success(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
    })
}

fn summarize_stderr(stderr: &str) -> String {
    stderr
        .lines()
        .rev()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .unwrap_or("unknown process error")
        .to_string()
}

pub fn is_inside_projects_dir(candidate: &Path, app_data_dir: &Path) -> bool {
    let projects_root = app_data_dir.join("projects");
    match (fs::canonicalize(candidate), fs::canonicalize(&projects_root)) {
        (Ok(cand), Ok(root)) => cand.starts_with(&root),
        _ => candidate.starts_with(&projects_root),
    }
}

async fn probe_frame_rate(app: &AppHandle, input_path: &Path) -> Result<String, String> {
    let input_str = input_path.to_string_lossy().to_string();
    let args = vec![
        "-v".to_string(),
        "error".to_string(),
        "-select_streams".to_string(),
        "v:0".to_string(),
        "-show_entries".to_string(),
        "stream=r_frame_rate".to_string(),
        "-of".to_string(),
        "default=noprint_wrappers=1:nokey=1".to_string(),
        input_str,
    ];

    let output = run_tool(app, "ffprobe", &args).await?;
    if !output.success {
        return Err(format!(
            "ffprobe failed to inspect video stream: {}",
            summarize_stderr(&output.stderr)
        ));
    }

    parse_r_frame_rate(&output.stdout)
}

async fn probe_has_audio_stream(app: &AppHandle, input_path: &Path) -> Result<bool, String> {
    let input_str = input_path.to_string_lossy().to_string();
    let args = vec![
        "-v".to_string(),
        "error".to_string(),
        "-select_streams".to_string(),
        "a:0".to_string(),
        "-show_entries".to_string(),
        "stream=codec_type".to_string(),
        "-of".to_string(),
        "default=noprint_wrappers=1:nokey=1".to_string(),
        input_str,
    ];

    let output = run_tool(app, "ffprobe", &args).await?;
    if !output.success {
        return Err(format!(
            "ffprobe failed to inspect audio stream: {}",
            summarize_stderr(&output.stderr)
        ));
    }

    Ok(output
        .stdout
        .lines()
        .any(|line| line.trim().eq_ignore_ascii_case("audio")))
}

async fn run_ffmpeg_checked(app: &AppHandle, label: &str, args: Vec<String>) -> Result<(), String> {
    let output = run_tool(app, "ffmpeg", &args).await?;
    if !output.success {
        return Err(format!(
            "ffmpeg failed while generating {label}: {}",
            summarize_stderr(&output.stderr)
        ));
    }
    Ok(())
}

async fn transcode_media_bundle(
    app: &AppHandle,
    input_path: &Path,
    project_dir: &Path,
) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    emit_progress(app, PrepStage::Probing, "Probing source frame rate...", Some(35));
    let probed_fps = probe_frame_rate(app, input_path).await?;
    if !probe_has_audio_stream(app, input_path).await? {
        return Err(
            "This video has no audio track to extract or spot. Select a clip containing audio."
                .to_string(),
        );
    }

    emit_progress(
        app,
        PrepStage::Transcoding,
        format!("Transcoding CFR DNxHR ({probed_fps} fps) + 48k WAV..."),
        Some(55),
    );

    let input_str = input_path.to_string_lossy().to_string();
    let video_pt = project_dir.join("video_PT.mov");
    let ref_wav = project_dir.join("ref_48k.wav");
    let ai_mp3 = project_dir.join("ai_input.mp3");

    let video_args = vec![
        "-y".to_string(),
        "-i".to_string(),
        input_str.clone(),
        "-c:v".to_string(),
        "dnxhd".to_string(),
        "-profile:v".to_string(),
        "dnxhr_lb".to_string(),
        "-pix_fmt".to_string(),
        "yuv422p".to_string(),
        "-r".to_string(),
        probed_fps,
        "-fps_mode".to_string(),
        "cfr".to_string(),
        "-an".to_string(),
        video_pt.to_string_lossy().to_string(),
    ];

    let wav_args = vec![
        "-y".to_string(),
        "-i".to_string(),
        input_str.clone(),
        "-vn".to_string(),
        "-acodec".to_string(),
        "pcm_s24le".to_string(),
        "-ar".to_string(),
        "48000".to_string(),
        ref_wav.to_string_lossy().to_string(),
    ];

    let mp3_args = vec![
        "-y".to_string(),
        "-i".to_string(),
        input_str,
        "-vn".to_string(),
        "-ac".to_string(),
        "1".to_string(),
        "-ar".to_string(),
        "16000".to_string(),
        "-b:a".to_string(),
        "64k".to_string(),
        ai_mp3.to_string_lossy().to_string(),
    ];

    let result = tokio::try_join!(
        run_ffmpeg_checked(app, "video_PT.mov", video_args),
        run_ffmpeg_checked(app, "ref_48k.wav", wav_args),
        run_ffmpeg_checked(app, "ai_input.mp3", mp3_args),
    );

    if let Err(err) = result {
        let _ = fs::remove_file(&video_pt);
        let _ = fs::remove_file(&ref_wav);
        let _ = fs::remove_file(&ai_mp3);
        return Err(err);
    }

    Ok((video_pt, ref_wav, ai_mp3))
}

pub fn classify_yt_dlp_error(stderr: &str) -> String {
    let lower = stderr.to_ascii_lowercase();
    if lower.contains("private video") {
        return "This YouTube video is private and cannot be downloaded.".to_string();
    }
    if lower.contains("video unavailable") || lower.contains("this video is unavailable") {
        return "This YouTube video is unavailable or has been removed.".to_string();
    }
    if lower.contains("confirm your age") || lower.contains("sign in to confirm") {
        return "This YouTube video is age-restricted or requires sign-in.".to_string();
    }
    if lower.contains("http error 429") || lower.contains("too many requests") {
        return "YouTube rate-limited the download request. Wait a moment and try again."
            .to_string();
    }
    format!("yt-dlp failed to download clip: {}", summarize_stderr(stderr))
}

pub async fn prep_youtube(
    app: &AppHandle,
    app_data_dir: &Path,
    source_key: &str,
    canonical_url: &str,
    fallback_title: &str,
) -> Result<TranscodeArtifacts, String> {
    let id = project_dir_id(source_key);
    let project_dir = app_data_dir.join("projects").join(&id);
    fs::create_dir_all(&project_dir)
        .map_err(|err| format!("Failed to create project directory: {err}"))?;

    emit_progress(app, PrepStage::Downloading, "Downloading YouTube clip...", Some(15));

    let title_args = vec![
        "--print".to_string(),
        "title".to_string(),
        "--no-playlist".to_string(),
        "--".to_string(),
        canonical_url.to_string(),
    ];
    let title = match run_tool(app, "yt-dlp", &title_args).await {
        Ok(out) if out.success => out
            .stdout
            .lines()
            .map(str::trim)
            .find(|line| !line.is_empty())
            .unwrap_or(fallback_title)
            .to_string(),
        _ => fallback_title.to_string(),
    };

    let source_mp4 = project_dir.join("source.mp4");
    let _ = fs::remove_file(&source_mp4);

    let download_args = vec![
        "-f".to_string(),
        "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b".to_string(),
        "--merge-output-format".to_string(),
        "mp4".to_string(),
        "--no-playlist".to_string(),
        "-o".to_string(),
        source_mp4.to_string_lossy().to_string(),
        "--".to_string(),
        canonical_url.to_string(),
    ];

    let dl_output = run_tool(app, "yt-dlp", &download_args).await?;
    if !dl_output.success {
        let _ = fs::remove_file(&source_mp4);
        return Err(classify_yt_dlp_error(&dl_output.stderr));
    }

    let transcode_result = transcode_media_bundle(app, &source_mp4, &project_dir).await;
    let _ = fs::remove_file(&source_mp4);

    let (video_pt, ref_wav, ai_mp3) = transcode_result?;

    Ok(TranscodeArtifacts {
        id,
        source_key: source_key.to_string(),
        title,
        video_pt_path: video_pt.to_string_lossy().to_string(),
        ref_wav_path: ref_wav.to_string_lossy().to_string(),
        ai_mp3_path: ai_mp3.to_string_lossy().to_string(),
        created_at: current_unix_timestamp(),
    })
}

pub async fn prep_local(
    app: &AppHandle,
    app_data_dir: &Path,
    input_path: &Path,
    source_key: &str,
    title: &str,
) -> Result<TranscodeArtifacts, String> {
    let id = project_dir_id(source_key);
    let project_dir = app_data_dir.join("projects").join(&id);
    fs::create_dir_all(&project_dir)
        .map_err(|err| format!("Failed to create project directory: {err}"))?;

    let (video_pt, ref_wav, ai_mp3) = transcode_media_bundle(app, input_path, &project_dir).await?;

    Ok(TranscodeArtifacts {
        id,
        source_key: source_key.to_string(),
        title: title.to_string(),
        video_pt_path: video_pt.to_string_lossy().to_string(),
        ref_wav_path: ref_wav.to_string_lossy().to_string(),
        ai_mp3_path: ai_mp3.to_string_lossy().to_string(),
        created_at: current_unix_timestamp(),
    })
}

pub fn artifacts_exist_on_disk(video_pt: &str, ref_wav: &str, ai_mp3: &str) -> bool {
    Path::new(video_pt).is_file() && Path::new(ref_wav).is_file() && Path::new(ai_mp3).is_file()
}

pub fn remove_project_dir(app_data_dir: &Path, project_id: &str) -> Result<(), String> {
    let trimmed = project_id.trim();
    if trimmed.is_empty()
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || !trimmed
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Invalid project directory identifier.".to_string());
    }

    let projects_root = app_data_dir.join("projects");
    let target = projects_root.join(trimmed);
    if !target.exists() {
        return Ok(());
    }

    let canonical_root = fs::canonicalize(&projects_root)
        .map_err(|err| format!("Failed to resolve projects directory: {err}"))?;
    let canonical_target = fs::canonicalize(&target)
        .map_err(|err| format!("Failed to resolve project directory: {err}"))?;

    if !canonical_target.starts_with(&canonical_root) || canonical_target == canonical_root {
        return Err("Refusing to delete directory outside SpotSheet projects folder.".to_string());
    }

    fs::remove_dir_all(&canonical_target)
        .map_err(|err| format!("Failed to remove project media directory: {err}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sha256_matches_fips_vector_and_project_id_length() {
        assert_eq!(
            sha256_hex(b"abc"),
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
        let id = project_dir_id("yt:dQw4w9WgXcQ");
        assert_eq!(id.len(), 12);
        assert!(id.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn youtube_url_normalization_handles_standard_short_and_shorts_urls() {
        let (key1, url1, _) =
            normalize_youtube_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12s")
                .expect("watch url");
        assert_eq!(key1, "yt:dQw4w9WgXcQ");
        assert_eq!(url1, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");

        let (key2, _, _) =
            normalize_youtube_url("https://youtu.be/dQw4w9WgXcQ?si=abc").expect("youtu.be");
        assert_eq!(key2, "yt:dQw4w9WgXcQ");

        let (key3, _, _) =
            normalize_youtube_url("https://youtube.com/shorts/dQw4w9WgXcQ").expect("shorts");
        assert_eq!(key3, "yt:dQw4w9WgXcQ");

        assert!(normalize_youtube_url("--exec whoami").is_err());
        assert!(normalize_youtube_url("https://example.com/watch?v=dQw4w9WgXcQ").is_err());
        assert!(normalize_youtube_url("https://youtube.com/watch?v=short").is_err());
    }

    #[test]
    fn parse_r_frame_rate_validates_rationals_and_rejects_invalid_values() {
        assert_eq!(
            parse_r_frame_rate("60000/1001\n").expect("ntsc 59.94"),
            "60000/1001"
        );
        assert_eq!(parse_r_frame_rate("24/1").expect("24 fps"), "24/1");
        assert_eq!(parse_r_frame_rate("29.97").expect("decimal fps"), "29.97");

        assert!(parse_r_frame_rate("0/0").is_err());
        assert!(parse_r_frame_rate("N/A").is_err());
        assert!(parse_r_frame_rate("   ").is_err());
    }

    #[test]
    fn validate_local_media_path_rejects_missing_or_unsupported_files() {
        assert!(validate_local_media_path("   ").is_err());
        assert!(validate_local_media_path("/nonexistent/path/video.mp4").is_err());

        let temp_txt = std::env::temp_dir().join("spotsheet_test_unsupported.txt");
        fs::write(&temp_txt, b"hello").expect("write temp txt");
        let res = validate_local_media_path(&temp_txt.to_string_lossy());
        let _ = fs::remove_file(&temp_txt);
        assert!(res.is_err());
    }

    #[test]
    fn classify_yt_dlp_error_maps_common_youtube_failures() {
        assert!(classify_yt_dlp_error("ERROR: [youtube] abc: Private video").contains("private"));
        assert!(
            classify_yt_dlp_error("ERROR: [youtube] abc: Video unavailable")
                .contains("unavailable")
        );
        assert!(
            classify_yt_dlp_error("ERROR: Sign in to confirm your age")
                .contains("age-restricted")
        );
        assert!(classify_yt_dlp_error("HTTP Error 429: Too Many Requests").contains("rate-limited"));
        assert!(classify_yt_dlp_error("ERROR: network reset").contains("network reset"));
    }

    #[test]
    fn is_inside_projects_dir_detects_generated_artifacts() {
        let base = std::env::temp_dir().join("spotsheet_test_app_data");
        let projects = base.join("projects");
        let artifact_dir = projects.join("abc123def456");
        fs::create_dir_all(&artifact_dir).expect("create test projects dir");

        let generated_mov = artifact_dir.join("video_PT.mov");
        fs::write(&generated_mov, b"mov").expect("write dummy mov");
        assert!(is_inside_projects_dir(&generated_mov, &base));

        let external_mov = std::env::temp_dir().join("spotsheet_external_clip.mov");
        fs::write(&external_mov, b"ext").expect("write external mov");
        assert!(!is_inside_projects_dir(&external_mov, &base));

        let _ = fs::remove_file(&generated_mov);
        let _ = fs::remove_file(&external_mov);
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn remove_project_dir_deletes_valid_dir_and_rejects_traversal() {
        let base = std::env::temp_dir().join("spotsheet_test_remove_dir");
        let _ = fs::remove_dir_all(&base);
        let project_dir = base.join("projects").join("proj_123");
        fs::create_dir_all(&project_dir).expect("create project dir");
        fs::write(project_dir.join("video_PT.mov"), b"mov").expect("write dummy mov");

        remove_project_dir(&base, "proj_123").expect("delete valid project dir");
        assert!(!project_dir.exists());

        // Succeeds cleanly when already absent
        remove_project_dir(&base, "proj_123").expect("idempotent delete");

        // Rejects path traversal / invalid IDs
        assert!(remove_project_dir(&base, "").is_err());
        assert!(remove_project_dir(&base, "../outside").is_err());
        assert!(remove_project_dir(&base, "a/b").is_err());
        assert!(remove_project_dir(&base, "a\\b").is_err());

        let _ = fs::remove_dir_all(&base);
    }
}
