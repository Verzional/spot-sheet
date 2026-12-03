# System Architecture: SpotSheet (`com.verzional.spot-sheet`)

## 1. System Context & High-Level Topology

SpotSheet is a hybrid desktop utility split between a **WebView UI layer** (React 19 + TypeScript + Tailwind CSS v4) and a **native Rust core** (Tauri v2), communicating exclusively over Tauri's asynchronous IPC bridge.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  Frontend Layer (WebView2 on Windows / WKWebView on macOS)              │
│  React 19 · TypeScript · Tailwind CSS v4 · WebAudio API                 │
│                                                                         │
│  [Components] ──▶ [Hooks: Audio / Polling] ──▶ [lib/tauri.ts Gateway]   │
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
│  │  SendInput)  │   │  /ffmpeg)     │   │  + UCS Schema)│   │ Cache) │  │
│  └──────┬───────┘   └───────┬───────┘   └───────┬───────┘   └───┬────┘  │
└─────────┼───────────────────┼───────────────────┼───────────────┼───────┘
          │                   │                   │               │
          ▼                   ▼                   ▼               ▼
   [Soundly.exe]       [Local Media FS]    [Gemini 3.5 API]  [spotsheet.db]
   (Focus + Paste)     (.mov/.wav/.mp3)    (JSON Structured) (Settings/Cache)
```

---

## 2. Layer Boundaries & Separation of Concerns

### Frontend (`src/`)
- **`src/types/`**: Canonical TypeScript interfaces mirroring Rust `models.rs` structs.
- **`src/lib/tauri.ts`**: Single IPC boundary. No React component may call `@tauri-apps/api/core` (`invoke`) or `@tauri-apps/api/event` (`listen`) directly.
- **`src/hooks/`**: Stateful side-effect controllers—specifically `useSoundlyStatus` (3-second background polling) and `useCueAudio` (HTML5/WebAudio snippet slicing `[max(0, start_sec - 0.3), end_sec + 0.5]` and loop playback).
- **`src/components/`**: Presentational and interaction components styled with Tailwind CSS v4 studio-dark tokens.

### Backend (`src-tauri/src/`)
- **`models.rs`**: Shared Serde DTOs for IPC payloads, SQLite rows, and Gemini structured JSON responses.
- **`commands/`**: Thin `#[tauri::command]` entrypoints. Responsible only for extracting managed Tauri `State`, delegating work to `services/`, and mapping internal errors into user-readable `Result<T, String>`.
- **`services/`**: Stateless or resource-scoped domain modules owning all external I/O (Win32 APIs, child processes, HTTP requests, SQLite transactions).

---

## 3. Repository & Module Map

```text
spot-sheet/
├── PRD.md
├── Architecture.md
├── .github/workflows/
│   └── build-windows.yml            # CI pipeline building Windows NSIS installer + sidecars
├── src/
│   ├── types/
│   │   └── cue.ts                   # Cue, CueLayers, Project, SoundlyDispatchResult, PrepProgress
│   ├── lib/
│   │   └── tauri.ts                 # Typed invoke() & listen() wrappers
│   ├── hooks/
│   │   ├── useSoundlyStatus.ts      # Polls check_soundly_status every 3000ms
│   │   └── useCueAudio.ts           # Snippet player & loop controller for ai_input.mp3
│   ├── components/
│   │   ├── HeaderBar.tsx            # data-tauri-drag-region, Soundly pill, Pin, Settings, Alt+Space, Hide
│   │   ├── MediaPrepCard.tsx        # URL/file intake, stage progress bar, native drag card (MOV + WAV)
│   │   ├── VibeSearchBar.tsx        # Pinned EN/ID search box + 3-layer pill output card
│   │   ├── CueList.tsx              # Scrollable cue list, checkboxes, 2-line expanded title, pills
│   │   ├── AudioScrubber.tsx        # Bottom anchored mini-player for active cue snippet
│   │   ├── SettingsModal.tsx        # Gemini API key configuration modal
│   │   └── Toast.tsx                # Transient confirmation banner ("Sent '<query>' to Soundly")
│   ├── App.tsx                      # Root layout & active project/cue state coordination
│   └── App.css                      # Tailwind v4 (@import "tailwindcss";) + dark studio globals
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json              # Base cross-platform config (380x840 frameless, alwaysOnTop)
    ├── tauri.release-windows.conf.json # Explicit Windows release override injecting bundle.externalBin sidecars
    ├── capabilities/
    │   └── default.json             # Explicit Tauri v2 plugin & window permissions
    ├── binaries/                    # Gitignored sidecars (populated by Windows CI)
    └── src/
        ├── main.rs                  # Calls spot_sheet_lib::run()
        ├── lib.rs                   # AppState init, plugin registration, Alt+Space shortcut, command handler
        ├── models.rs                # Canonical Serde structs
        ├── commands/
        │   ├── mod.rs
        │   ├── soundly.rs           # check_soundly_status, send_to_soundly
        │   ├── media.rs             # prep_youtube_clip, prep_local_file, get_latest_project
        │   └── ai.rs                # translate_vibe, toggle_cue_done, save_api_key, get_api_key
        └── services/
            ├── mod.rs
            ├── win32_soundly.rs     # Win32 PID/HWND lookup, AttachThreadInput, SendInput automation
            ├── transcode.rs         # yt-dlp + ffprobe + ffmpeg pipeline (sidecar w/ PATH fallback)
            ├── gemini.rs            # Gemini 3.5 Flash Lite REST client + UCS prompt engineering
            └── db.rs                # SQLite connection manager & schema migrations (rusqlite)
```

---

## 4. IPC Contract Specification

### Commands (`Frontend -> Rust`)

| Command | Input Parameters | Return Type (`Result<T, String>`) | Side Effects |
| :--- | :--- | :--- | :--- |
| `check_soundly_status` | *none* | `bool` | Scans OS process table for `Soundly.exe` (always `false` on non-Windows). |
| `send_to_soundly` | `query: String` | `SoundlyDispatchResult` | Writes `query` to clipboard; on Windows focuses `Soundly.exe` and sends `Ctrl+F -> Ctrl+A -> Ctrl+V -> Enter`. |
| `translate_vibe` | `prompt: String` | `VibeLayers` | Calls Gemini 3.5 Flash Lite text endpoint; returns 3 layers (`transient`, `body`, `low_end`) of 2–3 word UCS tags. |
| `prep_youtube_clip` | `url: String` | `ProjectData` | Checks SQLite cache first; otherwise downloads via `yt-dlp`, transcodes via `ffmpeg`, spots via Gemini audio, saves to SQLite. |
| `prep_local_file` | `file_path: String` | `ProjectData` | Probes & transcodes local `.mp4`/`.mov`, spots audio via Gemini, saves project to SQLite. |
| `get_latest_project` | *none* | `Option<ProjectData>` | Loads most recent cached project on startup so session state persists across restarts. |
| `toggle_cue_done` | `project_id: String, cue_id: String, completed: bool` | `()` | Updates cue completion state inside `projects.cues_json` in SQLite. |
| `save_api_key` | `api_key: String` | `()` | Upserts `gemini_api_key` into SQLite `settings` table. |
| `get_api_key` | *none* | `Option<String>` | Retrieves stored Gemini API key (masked in UI). |

### Events (`Rust -> Frontend`)

| Event Name | Payload Type | Trigger |
| :--- | :--- | :--- |
| `focus-vibe-search` | `()` | Fired when `Alt + Space` transitions the main window from hidden to visible. |
| `prep-progress` | `{ stage: "downloading" \| "probing" \| "transcoding" \| "spotting" \| "ready" \| "error", message: String, percent?: number }` | Streamed during `prep_youtube_clip` / `prep_local_file` execution. |

---

## 5. Core Subsystem Pipelines

### 5.1 Media Prep & Dynamic CFR Transcode (`services/transcode.rs`)
Raw YouTube streams use Variable Frame Rate (VFR) video and compressed Opus/AAC audio, which cause timeline drift and import errors in Avid Pro Tools. Every clip is normalized into a dedicated project directory (`<app_local_data_dir>/projects/<project_id>/`):

1. **Download (URL intake only):**
   ```text
   yt-dlp -f "bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]/b" --merge-output-format mp4 -o source.mp4 <url>
   ```
2. **Frame-Rate Probe:**
   ```text
   ffprobe -v error -select_streams v:0 -show_entries stream=r_frame_rate -of default=noprint_wrappers=1:nokey=1 source.mp4
   ```
   Parses the exact rational frame rate (e.g., `60000/1001` or `24/1`) so Pro Tools maintains frame-accurate sync without pitch/speed drift.
3. **Parallel Normalization (`ffmpeg`):**
   - **Pro Tools Video (`video_PT.mov`):**
     ```text
     ffmpeg -y -i source.mp4 -c:v dnxhd -profile:v dnxhr_lb -pix_fmt yuv422p -r <probed_fps> -fps_mode cfr -an video_PT.mov
     ```
   - **Pro Tools Reference Audio (`ref_48k.wav`):**
     ```text
     ffmpeg -y -i source.mp4 -vn -acodec pcm_s24le -ar 48000 ref_48k.wav
     ```
   - **AI Spotting & Scrubber Audio (`ai_input.mp3`):**
     ```text
     ffmpeg -y -i source.mp4 -vn -ac 1 -ar 16000 -b:a 64k ai_input.mp3
     ```
4. **Binary Resolution Strategy:** `transcode.rs` attempts `app.shell().sidecar("<name>")` first (used in packaged Windows builds) and falls back to `tokio::process::Command::new("<name>")` via system `PATH` if the sidecar is absent (used during macOS development).

### 5.2 Gemini 3.5 Flash Lite AI Engine (`services/gemini.rs`)
- **Endpoint:** `POST https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent` (with `x-goog-api-key` header)
- **Structured Output:** Sets `generationConfig.responseMimeType = "application/json"` with explicit `responseSchema` definitions so deserialization into `models.rs` is deterministic.
- **Audio Spotting Mode:** Reads `ai_input.mp3` (~480 KB for 60s), encodes as `inlineData` (`mimeType: "audio/mp3"`), and instructs the model to act as a supervising sound editor—segmenting the clip into **8–18 actionable cues** rather than noisy micro-events.
- **Vibe Translation Mode:** Accepts freeform English, Indonesian, or onomatopoeia and decomposes the mental sound into 3 acoustic layers (`transient`, `body`, `low_end`), strictly constraining every pill string to **2–3 lowercase English words** (`Object + Action/Material` UCS syntax).

### 5.3 Win32 Soundly Automation Bridge (`services/win32_soundly.rs`)
Because Windows restricts background processes from stealing foreground focus (`SetForegroundWindow`), `win32_soundly.rs` executes a guarded focus-attachment sequence:

```text
1. Write query text to OS clipboard (CF_UNICODETEXT via tauri-plugin-clipboard-manager)
2. Enumerate processes (CreateToolhelp32Snapshot) -> match "Soundly.exe" (case-insensitive)
3. EnumWindows -> find visible top-level HWND belonging to Soundly PID
4. AttachThreadInput(current_thread, foreground_thread, true)
5. ShowWindow(hwnd, SW_RESTORE) -> SetForegroundWindow(hwnd)
6. AttachThreadInput(current_thread, foreground_thread, false)
7. Sleep(45ms) -> SendInput(Ctrl+F) -> Sleep(45ms) -> SendInput(Ctrl+A, Ctrl+V) -> Sleep(20ms) -> SendInput(Enter)
```
- **Fallback Behavior:** If `Soundly.exe` is not running (or when running on macOS), step 1 still succeeds and the command returns `{ status: "copied", query }`, allowing the user to paste manually (`Ctrl+V`).

### 5.4 Native OS File Drag-and-Drop (`CF_HDROP`)
- Standard HTML5 drag events cannot pass local file handles to external Win32 applications like Pro Tools.
- `MediaPrepCard.tsx` binds `@crabnebula/tauri-plugin-drag` (`startDrag`) on `onMouseDown` / drag initiation, passing `[project.video_pt_path, project.ref_wav_path]` as absolute OS paths so Windows initiates an OLE `DoDragDrop` (`CF_HDROP`) operation that drops both tracks directly onto the Pro Tools timeline.

---

## 6. Persistence & Filesystem Layout

### Local Directory Structure (`%LOCALAPPDATA%/com.verzional.spot-sheet/`)
```text
com.verzional.spot-sheet/
├── spotsheet.db                      # SQLite database (WAL mode enabled)
└── projects/
    └── <sha256_prefix_12>/
        ├── source.mp4               # Original download (deleted after transcode or kept for re-probe)
        ├── video_PT.mov             # DNxHR LB CFR video for Pro Tools
        ├── ref_48k.wav              # 48kHz / 24-bit reference audio for Pro Tools
        └── ai_input.mp3             # 16kHz mono audio for Gemini API & WebAudio scrubber
```

### SQLite Schema (`services/db.rs`)
```sql
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
    id            TEXT PRIMARY KEY,
    source_key    TEXT UNIQUE NOT NULL, -- Normalized YouTube video ID or local file hash
    title         TEXT NOT NULL,
    video_pt_path TEXT NOT NULL,
    ref_wav_path  TEXT NOT NULL,
    ai_mp3_path   TEXT NOT NULL,
    cues_json     TEXT NOT NULL,        -- Serialized Vec<Cue> including `completed` flags
    created_at    INTEGER NOT NULL
);
```

---

## 7. Cross-Platform Development & Windows Release Build

- **Local Development (macOS):**
  - `src-tauri/tauri.conf.json` omits `bundle.externalBin` so `pnpm tauri dev` and `cargo check` succeed without Windows `.exe` binaries in `src-tauri/binaries/`.
  - Win32 code in `win32_soundly.rs` is gated behind `#[cfg(target_os = "windows")]` with a `#[cfg(not(target_os = "windows"))]` clipboard fallback.
  - Local `yt-dlp` and `ffmpeg` installed via Homebrew are picked up automatically via `PATH` fallback.
- **Windows Release Packaging (GitHub Actions):**
  - `.github/workflows/build-windows.yml` runs on `windows-latest`, downloads official Windows x64 binaries (`yt-dlp.exe`, `ffmpeg.exe`, `ffprobe.exe`) into `src-tauri/binaries/` with the `-x86_64-pc-windows-msvc.exe` suffix, and builds with:
    ```bash
    pnpm tauri build --config src-tauri/tauri.release-windows.conf.json
    ```
  - `tauri.release-windows.conf.json` merges `"bundle": { "externalBin": ["binaries/ffmpeg", "binaries/ffprobe", "binaries/yt-dlp"] }` onto the base config, producing a self-contained NSIS installer (`SpotSheet_*_x64-setup.exe`).