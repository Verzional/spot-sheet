# Product Requirements Document: SpotSheet

## 1. Overview & Problem Statement
**SpotSheet** (`com.verzional.spot-sheet`) is a lightweight, always-on-top desktop companion utility built with **Tauri v2 (Rust + React/TypeScript + Tailwind CSS v4)** to accelerate sound redesign workflows alongside **Soundly Cloud**.

### Core Bottlenecks Solved
1. **Keyword Friction in Soundly Cloud:** Soundly searches rely on concise English/Universal Category System (UCS) descriptors (`Object + Action/Material`). Translating mental sound concepts, Indonesian descriptions, or visual reference images into Soundly-accurate keywords slows down asset hunting.
2. **Manual Reference Spotting ("Pungut-Pungut"):** Listening through a reference clip and manually breaking down layered `SFX`, `Foley`, and `BG` events wastes creative momentum.
3. **Rapid Cue Scrubbing & History Recall:** Reviewing reference moments without juggling a browser or media player lets designers stay locked inside Soundly.

---

## 2. Target Environment & Constraints
- **Target Runtime:** Windows 10 / Windows 11 (`x86_64-pc-windows-msvc`).
- **Development Environment:** macOS (`aarch64-apple-darwin`) with cross-platform compilation guards (`#[cfg(target_os = "windows")]`) so `pnpm tauri dev` runs cleanly on macOS while compiling native Win32 automation for Windows.
- **Companion App:** Soundly Desktop (`Soundly.exe` with Soundly Cloud).
- **Window Footprint:** Slim floating vertical panel (`380px` default width, `840px` default height, resizable `360–460px` wide × `520–900px` tall), frameless (`decorations: false`), always-on-top by default, toggled globally via `Alt + Space`.
- **Asset Sourcing Constraint:** Relies exclusively on Soundly Cloud search dispatch (no local `.wav` library crawling).

---

## 3. Core User Flows

### Flow A: Reference Intake & Audio Prep
1. User pastes a YouTube URL or drops a local video/audio file (`.mp4`, `.mov`, `.mkv`, `.webm`, `.m4v`, `.avi`, `.wav`, `.mp3`, `.m4a`, `.flac`, `.ogg`, `.aac`) anywhere in the window (routed centrally to Media Prep).
2. Background worker downloads the audio stream (`yt-dlp` for YouTube), verifies an audio track exists (`ffprobe`), and extracts lightweight mono `16 kHz / 64 kbps` `.mp3` (`ai_input.mp3`) into `%LOCALAPPDATA%/com.verzional.spot-sheet/projects/<project_id>/`.
3. `ai_input.mp3` is sent to Gemini (defaults to `gemini-3.5-flash-lite`, configurable in Settings) to extract 8–18 chronological sound cues tagged as `sfx`, `foley`, or `bg` (excluding music and spoken dialogue).
4. Project metadata and spotted cues are cached in SQLite (`spotsheet.db`) for instant reopening via **History → Projects**.

### Flow B: Reference-Guided Hunting ("Pungut-Pungut" Loop)
1. User filters the Cue Sheet using instant client-side `SFX`, `Foley`, and `BG` chips (keeping at least one active), or clicks **Re-spot cues** to re-run Gemini spotting with the active model.
2. User clicks a timestamped cue row (e.g., `00:04.0 — Heavy cloth whoosh + sword draw`).
3. Inline play button / bottom scrubber loops `[max(0, start_sec - 0.3), end_sec + 0.5]` of `ai_input.mp3` with timeline scrubbing.
4. Expanded cue card reveals clickable Soundly query pills grouped by acoustic layer (`HIT`, `BODY`, `MOVE`).
5. Clicking any pill triggers the **Soundly Automation Bridge**: copies the query to clipboard, focuses `Soundly.exe` on Windows, and sends `Ctrl + F` → `Ctrl + A` → `Ctrl + V` → `Enter`.
6. User checks off completed cues in SpotSheet (persisted in SQLite).

### Flow C: Text & Picture "Vibe" Search (3-Pass Ad-Hoc Mode)
1. At any time, user types rough English, Indonesian, or onomatopoeia into **Vibe Search** and/or attaches a picture (`PNG`, `JPEG`, `WebP`) via file picker, clipboard paste (`Ctrl+V` / `Cmd+V`), or window drag-and-drop.
2. A single Gemini call decomposes the sound or image into **all three passes** (`SFX`, `Foley`, and `BG`), each grouped into `TRANSIENT`, `BODY`, and `LOW-END` layers of 2–3 word lowercase UCS Soundly tags (plus a concise `scene_label` when an image is submitted without text).
3. `SFX`, `Foley`, and `BG` chips in the Vibe Search header act as instant multi-select filters over the generated passes without re-querying Gemini.
4. Past searches are deduplicated and stored in SQLite `vibe_history` (including backward compatibility for legacy single-mode entries) for instant recall from **History → Vibes**.

### Flow D: Settings, Model Selection & In-App Updates
1. **Settings → API & Models:** Save Gemini API key locally, fetch curated Gemini models (`list_gemini_models`), and select the active Gemini model.
2. **Settings → Updates & Banner:** Packaged Windows builds check GitHub Releases (`latest.json`) via `tauri-plugin-updater` and download/install signed updates in-app.

---

## 4. Technical Architecture & Specifications

### 4.1 Repository Structure
```text
spot-sheet/
├── README.md
├── assets/
│   └── preview.png                # README multi-state Playwright app preview
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   └── TASKS.md
├── .github/workflows/
│   └── build-windows.yml          # Windows CI: sidecars, NSIS installer, updater latest.json, GitHub Release
├── src/
│   ├── components/
│   │   ├── AudioScrubber.tsx      # Anchored bottom mini-player for active cue snippet + loop toggle
│   │   ├── CueList.tsx            # Filterable cue rows, checkboxes, re-spot button, layer pills
│   │   ├── HeaderBar.tsx          # Drag region, Pin, History, Settings, Hide-to-tray
│   │   ├── HistoryModal.tsx       # Tabbed Projects & Vibes history modal with search and cleanup
│   │   ├── MediaPrepCard.tsx      # URL input, drop affordance, stage progress bar, active clip status
│   │   ├── SettingsModal.tsx      # Gemini API key, curated model picker, and Updates tab
│   │   ├── Toast.tsx              # Centered dismissible notification pills
│   │   └── VibeSearchBar.tsx      # Text + image Vibe input, SFX/Foley/BG filters, 3-pass pill drawer
│   ├── hooks/
│   │   ├── useSoundlyStatus.ts    # Polls check_soundly_status every 3s
│   │   └── useCueAudio.ts         # WebAudio / HTML5 snippet playback & loop controller
│   ├── lib/
│   │   ├── image.ts               # Client-side image decode, resize/JPEG compression for Picture-to-Vibe
│   │   └── tauri.ts               # Typed invoke(), listen(), and updater wrappers
│   ├── types/
│   │   └── cue.ts                 # TypeScript interfaces matching Rust models
│   ├── App.tsx                    # Root shell, central file-drop routing, update banner, modal state
│   └── App.css                    # Tailwind v4 (@import "tailwindcss";) + studio dark tokens
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── tauri.release-windows.conf.json
    ├── capabilities/default.json
    ├── binaries/                  # Sidecar binaries (gitignored; fetched in Windows CI)
    └── src/
        ├── main.rs
        ├── lib.rs
        ├── models.rs
        ├── commands/
        │   ├── mod.rs
        │   ├── soundly.rs         # check_soundly_status, send_to_soundly
        │   ├── media.rs           # prep_youtube_clip, prep_local_file, project history CRUD
        │   └── ai.rs              # API key, Gemini model picker, load_vibe_image, translate_vibe, vibe history, cue spotting
        └── services/
            ├── mod.rs
            ├── win32_soundly.rs   # Windows HWND lookup, AttachThreadInput, SendInput automation
            ├── transcode.rs       # yt-dlp + ffprobe + ffmpeg audio extraction (sidecar w/ PATH fallback)
            ├── gemini.rs          # Gemini REST client, model curation, 3-pass Vibe & spotting schemas
            └── db.rs              # SQLite WAL connection manager, migrations & history repositories
```
