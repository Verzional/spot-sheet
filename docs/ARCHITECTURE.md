# System Architecture: SpotSheet (`com.verzional.spot-sheet`)

## 1. System Context & High-Level Topology

SpotSheet is a hybrid desktop utility split between a **WebView UI layer** (React 19 + TypeScript + Tailwind CSS v4) and a **native Rust core** (Tauri v2), communicating exclusively over Tauri's asynchronous IPC bridge.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Frontend Layer (WebView2 on Windows / WKWebView on macOS)              │
│  React 19 · TypeScript · Tailwind CSS v4 · HTML5 Audio / Canvas API     │
│                                                                         │
│  [Components] ──▶ [Hooks / image.ts] ──▶ [lib/tauri.ts IPC Gateway]     │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │  Typed JSON (invoke / emit events)
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Rust Core (spot_sheet_lib · Tauri v2)                                   │
│                                                                         │
│  ┌───────────────────────────────────────────────────────────────────┐  │
│  │ commands/  (Thin IPC Handlers · Input Validation · AppState)      │  │
│  └──────┬───────────────────┬───────────────────┬────────────────────┘  │
│         │                   │                   │                       │
│  ┌──────▼───────┐   ┌───────▼───────┐   ┌───────▼───────┐   ┌────────┐  │
│  │ win32_soundly│   │   transcode   │   │    gemini     │   │   db   │  │
│  │ (Win32 UIA/  │   │ (yt-dlp/ffprobe│  │ (REST Client  │   │(SQLite │  │
│  │  SendInput)  │   │  /ffmpeg)     │   │  + Schemas)   │   │  WAL)  │  │
│  └──────┬───────┘   └───────┬───────┘   └───────┬───────┘   └───┬────┘  │
└─────────┼───────────────────┼───────────────────┼───────────────┼───────┘
          │                   │                   │               │
          ▼                   ▼                   ▼               ▼
   [Soundly.exe]       [Local Media FS]     [Gemini API]    [spotsheet.db]
   (Focus + Paste)     (ai_input.mp3)      (Models/Spotting (Settings/Projects/
                                            /3-Pass Vibe)    Vibe History)
```

---

## 2. Layer Boundaries & Separation of Concerns

### Frontend (`src/`)
- **`src/types/cue.ts`**: Canonical TypeScript interfaces mirroring Rust `src-tauri/src/models.rs` structs.
- **`src/lib/tauri.ts`**: Single IPC boundary. No React component calls `@tauri-apps/api/core` (`invoke`), `@tauri-apps/api/event` (`listen`), or `@tauri-apps/plugin-updater` directly.
- **`src/lib/image.ts`**: Client-side browser image decoding, max-edge downscaling (`<= 1280px`), and JPEG/PNG normalization before IPC transfer to `translate_vibe`.
- **`src/hooks/`**: Stateful side-effect controllers—`useSoundlyStatus` (3-second polling with in-flight guard) and `useCueAudio` (audio snippet slicing `[max(0, start_sec - 0.3), end_sec + 0.5]` and loop playback).
- **`src/components/`**: Focused UI panels (`HeaderBar`, `VibeSearchBar`, `MediaPrepCard`, `CueList`, `AudioScrubber`, `HistoryModal`, `SettingsModal`, `Toast`) styled with Tailwind CSS v4 tokens in `src/App.css`.

### Backend (`src-tauri/src/`)
- **`models.rs`**: Shared Serde DTOs (`Cue`, `CueCategory`, `CueLayers`, `VibeLayers`, `VibeResult`, `VibeImageInput`, `LoadedVibeImage`, `VibeHistoryEntry`, `ProjectData`, `ProjectHistoryItem`, `SoundlyDispatchResult`, `PrepProgress`, `GeminiModelOption`).
- **`commands/`**: Thin `#[tauri::command]` entrypoints extracting managed Tauri `State`, delegating to `services/`, and returning user-readable `Result<T, String>`.
- **`services/`**: Stateless or resource-scoped domain modules owning external I/O (Win32 APIs, child processes, HTTP requests, SQLite transactions).

---

## 3. Repository & Module Map

```text
spot-sheet/
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   └── TASKS.md
├── assets/
│   └── preview.png                      # README multi-state Playwright app preview
├── .github/workflows/
│   └── build-windows.yml                # CI pipeline: sidecars, NSIS installer, latest.json, Release
├── src/
│   ├── types/cue.ts
│   ├── lib/
│   │   ├── image.ts                     # Picture decode/resize helper for Picture-to-Vibe
│   │   └── tauri.ts                     # Typed invoke(), listen(), window, and updater wrappers
│   ├── hooks/
│   │   ├── useSoundlyStatus.ts
│   │   └── useCueAudio.ts
│   ├── components/
│   │   ├── HeaderBar.tsx
│   │   ├── VibeSearchBar.tsx
│   │   ├── MediaPrepCard.tsx
│   │   ├── CueList.tsx
│   │   ├── AudioScrubber.tsx
│   │   ├── HistoryModal.tsx
│   │   ├── SettingsModal.tsx
│   │   └── Toast.tsx
│   ├── App.tsx                          # Root shell, central onFileDrop routing, update banner, modals
│   └── App.css
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── tauri.release-windows.conf.json  # Injects bundle.externalBin for Windows release builds
    ├── capabilities/default.json
    ├── binaries/                        # Gitignored Windows CI sidecars
    └── src/
        ├── main.rs                      # Calls spot_sheet_lib::run()
        ├── lib.rs                       # AppState init, plugins, tray, Alt+Space shortcut, command handler
        ├── models.rs
        ├── commands/
        │   ├── mod.rs
        │   ├── soundly.rs
        │   ├── media.rs
        │   └── ai.rs
        └── services/
            ├── mod.rs
            ├── win32_soundly.rs
            ├── transcode.rs
            ├── gemini.rs
            └── db.rs
```

---

## 4. IPC Contract Specification

### Commands (`Frontend -> Rust`)

| Command | Input Parameters | Return Type (`Result<T, String>`) | Side Effects / Notes |
| :--- | :--- | :--- | :--- |
| `check_soundly_status` | *none* | `bool` | Scans OS processes for `Soundly.exe` (`false` on non-Windows). |
| `send_to_soundly` | `query: String` | `SoundlyDispatchResult` | Writes `query` to clipboard; on Windows focuses `Soundly.exe` and sends `Ctrl+F -> Ctrl+A -> Ctrl+V -> Enter`. |
| `load_vibe_image` | `file_path: String` | `LoadedVibeImage` | Validates (`png`/`jpeg`/`webp`, `<= 15 MB`) and base64-encodes a dropped image path. |
| `translate_vibe` | `prompt: String, image?: VibeImageInput` | `VibeResult` | Calls Gemini for 3 passes (`sfx`, `foley`, `bg`) from text and/or picture; records entry in `vibe_history`. |
| `list_vibe_history` | *none* | `Vec<VibeHistoryEntry>` | Lists up to 50 recent Vibe searches (with legacy single-mode row deserialization fallback). |
| `delete_vibe_history_entry` | `entry_id: i64` | `()` | Deletes one row from `vibe_history`. |
| `clear_vibe_history` | *none* | `()` | Clears all rows in `vibe_history`. |
| `prep_youtube_clip` | `url: String` | `ProjectData` | Checks SQLite cache + `ai_input.mp3`; otherwise downloads audio via `yt-dlp`, extracts MP3, spots cues via Gemini, saves to SQLite. |
| `prep_local_file` | `file_path: String` | `ProjectData` | Probes & extracts `ai_input.mp3` from local video/audio file, spots cues via Gemini, saves to SQLite. |
| `spot_project_cues` | `project_id: String` | `ProjectData` | Re-runs Gemini cue spotting against an existing project's `ai_input.mp3`. |
| `get_latest_project` | *none* | `Option<ProjectData>` | Loads the most recently opened project if `ai_input.mp3` still exists on disk. |
| `list_projects` | *none* | `Vec<ProjectHistoryItem>` | Lists saved projects sorted by `last_opened_at DESC` with cue counts and disk availability. |
| `open_project` | `project_id: String` | `ProjectData` | Verifies `ai_input.mp3` exists, bumps `last_opened_at`, and returns full `ProjectData`. |
| `delete_project` | `project_id: String` | `()` | Deletes project DB row and safely removes `<app_data_dir>/projects/<id>/` via canonical path check. |
| `toggle_cue_done` | `project_id: String, cue_id: String, completed: bool` | `()` | Updates cue completion state inside `projects.cues_json`. |
| `save_api_key` | `api_key: String` | `()` | Trims and upserts `gemini_api_key` in `settings`. |
| `get_api_key` | *none* | `Option<String>` | Retrieves stored Gemini API key. |
| `get_gemini_model` | *none* | `String` | Returns stored `gemini_model` or defaults to `gemini-3.5-flash-lite`. |
| `save_gemini_model` | `model: String` | `String` | Validates/normalizes model ID and persists `gemini_model`. |
| `list_gemini_models` | `api_key_override?: String` | `Vec<GeminiModelOption>` | Queries Gemini Models API and filters/sorts curated models for SpotSheet. |

### Events (`Rust -> Frontend`)

| Event Name | Payload Type | Trigger |
| :--- | :--- | :--- |
| `focus-vibe-search` | `()` | Fired when `Alt + Space` transitions the main window from hidden to visible. |
| `prep-progress` | `{ stage: "downloading" \| "probing" \| "transcoding" \| "spotting" \| "ready" \| "error", message: String, percent?: number }` | Streamed during `prep_youtube_clip`, `prep_local_file`, and `spot_project_cues`. |

---

## 5. Core Subsystem Pipelines

### 5.1 Reference Audio Intake & Extraction (`services/transcode.rs`)
Raw video/audio inputs are reduced quickly to a lightweight reference MP3 inside `<app_local_data_dir>/projects/<sha256_prefix_12>/`:

1. **YouTube Audio Download (URL intake only):**
   ```text
   yt-dlp --print title --no-playlist -- <canonical_url>
   yt-dlp -f bestaudio/best --no-playlist -o source.audio -- <canonical_url>
   ```
2. **Audio Stream Verification:**
   ```text
   ffprobe -v error -select_streams a -show_entries stream=codec_type -of default=noprint_wrappers=1:nokey=1 <input>
   ```
   Rejects silent video-only clips before transcoding.
3. **Reference Audio Extraction (`ai_input.mp3`):**
   ```text
   ffmpeg -y -i <input> -vn -ac 1 -ar 16000 -b:a 64k ai_input.mp3
   ```
   Supports `.mp4`, `.mov`, `.mkv`, `.webm`, `.m4v`, `.avi`, `.wav`, `.mp3`, `.m4a`, `.flac`, `.ogg`, and `.aac`.
4. **Binary Resolution:** `transcode.rs` attempts `app.shell().sidecar("<name>")` first (bundled Windows builds) and falls back to `tokio::process::Command::new("<name>")` on `PATH` (macOS development).

### 5.2 Gemini AI Engine (`services/gemini.rs`)
- **Endpoint:** `POST https://generativelanguage.googleapis.com/v1beta/models/<model_id>:generateContent` (with `x-goog-api-key` header). Default model: `gemini-3.5-flash-lite`.
- **Model Curating (`list_gemini_models`):** Filters official `generateContent` Gemini models into SpotSheet's core lineup (mapping human-readable names and sorting newest tiers cleanly while excluding live/TTS/image-gen-only variants).
- **Audio Spotting Mode:** Reads `ai_input.mp3` (up to `14 MB` inlineData `"audio/mp3"`), excludes Music (`MX`) and Spoken Dialogue (`DX`), and produces **8–18 cues** categorized as `sfx`, `foley`, or `bg` with `hit`/`body`/`move` UCS query pills.
- **3-Pass Vibe Translation Mode (`translate_vibe`):** Accepts EN/ID/onomatopoeia text and/or an inline `PNG`/`JPEG`/`WebP` image (`<= 8 MB` after client-side normalization) and returns a single structured `VibeResult` containing all three passes (`sfx`, `foley`, `bg`), each with `transient`, `body`, and `low_end` arrays of 2–3 word lowercase UCS queries (plus optional `scene_label`).

### 5.3 Win32 Soundly Automation Bridge (`services/win32_soundly.rs`)
```text
1. Write query text to OS clipboard (tauri-plugin-clipboard-manager)
2. Enumerate processes (CreateToolhelp32Snapshot) -> match "Soundly.exe" (case-insensitive)
3. EnumWindows -> find visible top-level HWND belonging to Soundly PID
4. AttachThreadInput(current_thread, foreground_thread, true)
5. ShowWindow(hwnd, SW_RESTORE) -> SetForegroundWindow(hwnd)
6. AttachThreadInput(current_thread, foreground_thread, false)
7. Sleep(45ms) -> SendInput(Ctrl+F) -> Sleep(45ms) -> SendInput(Ctrl+A, Ctrl+V) -> Sleep(20ms) -> SendInput(Enter)
```
On non-Windows hosts or when `Soundly.exe` is closed, step 1 still succeeds and returns `{ status: "copied", query }`.

### 5.4 In-App Updater (`tauri-plugin-updater` + CI)
- `.github/workflows/build-windows.yml` signs Windows NSIS installers (`createUpdaterArtifacts: true`) on tagged `v*` pushes and publishes `SpotSheet_*_x64-setup.exe`, `.exe.sig`, and `latest.json` to GitHub Releases.
- Startup check (silent if offline/up-to-date) and manual check in **Settings → Updates** prompt the user via the top update banner or settings tab.

---

## 6. Persistence & Filesystem Layout

### Local Directory Structure (`%LOCALAPPDATA%/com.verzional.spot-sheet/`)
```text
com.verzional.spot-sheet/
├── spotsheet.db                      # SQLite WAL database
└── projects/
    └── <sha256_prefix_12>/
        └── ai_input.mp3              # 16 kHz mono MP3 for Gemini spotting & WebAudio scrubber
```

### SQLite Schema (`services/db.rs`)
```sql
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,           -- gemini_api_key, gemini_model
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
    id             TEXT PRIMARY KEY,
    source_key     TEXT UNIQUE NOT NULL,
    title          TEXT NOT NULL,
    video_pt_path  TEXT NOT NULL,     -- legacy column (empty string in audio-only builds)
    ref_wav_path   TEXT NOT NULL,     -- legacy column (empty string in audio-only builds)
    ai_mp3_path    TEXT NOT NULL,
    cues_json      TEXT NOT NULL,
    created_at     INTEGER NOT NULL,
    last_opened_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS vibe_history (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    mode              TEXT NOT NULL,  -- "all" for 3-pass entries; legacy rows preserve sfx/foley/bg
    prompt            TEXT NOT NULL,
    normalized_prompt TEXT NOT NULL,
    layers_json       TEXT NOT NULL,  -- VibeResult JSON (falls back to legacy VibeLayers JSON on read)
    created_at        INTEGER NOT NULL,
    UNIQUE(mode, normalized_prompt)
);
```

---

## 7. Cross-Platform Development & Windows Release Build

- **Local Development (macOS):** `src-tauri/tauri.conf.json` omits `bundle.externalBin` so `pnpm tauri dev` and `cargo test` run without Windows `.exe` binaries in `src-tauri/binaries/`, falling back to `yt-dlp` and `ffmpeg` on `PATH`.
- **Windows Release Packaging (GitHub Actions):** `.github/workflows/build-windows.yml` downloads `yt-dlp.exe`, `ffmpeg.exe`, and `ffprobe.exe` into `src-tauri/binaries/*-x86_64-pc-windows-msvc.exe` and merges `src-tauri/tauri.release-windows.conf.json` during `pnpm tauri build`.
