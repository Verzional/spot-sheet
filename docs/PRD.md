# Product Requirements Document: SpotSheet

## 1. Overview & Problem Statement
**SpotSheet** (`com.verzional.spot-sheet`) is a lightweight, always-on-top Windows desktop companion utility built with **Tauri v2 (Rust + React/TypeScript + Tailwind CSS v4)** to accelerate sound redesign workflows alongside **Avid Pro Tools** and **Soundly Cloud**.

### Core Bottlenecks Solved
1. **Keyword Friction in Soundly Cloud:** Soundly searches rely on concise English/Universal Category System (UCS) descriptors (`Object + Action/Material`). Translating mental sound concepts or Indonesian descriptions into Soundly-accurate keywords slows down asset hunting.
2. **Manual Reference Spotting ("Pungut-Pungut"):** Listening through a 60-second reference clip and manually breaking down layered sound events wastes creative momentum.
3. **YouTube-to-Pro Tools Media Friction:** Raw YouTube downloads use Variable Frame Rate (VFR) codecs (VP9/H.264 + Opus/AAC) that cause timeline lag, sync drift, or import errors in Pro Tools on Windows.

---

## 2. Target Environment & Constraints
- **Target Runtime:** Windows 10 / Windows 11 (`x86_64-pc-windows-msvc`).
- **Development Environment:** macOS (`aarch64-apple-darwin`) with cross-platform compilation guards (`#[cfg(target_os = "windows")]`) so `pnpm tauri dev` runs cleanly on macOS while compiling native Win32 automation for Windows.
- **Companion Apps:** Avid Pro Tools (Windows) and Soundly Desktop (`Soundly.exe` with Soundly Cloud).
- **Window Footprint:** Slim floating vertical panel (`380px` default width, `840px` default height, resizable `360–460px` wide × `520–900px` tall), frameless (`decorations: false`), always-on-top by default, toggled globally via `Alt + Space`.
- **Asset Sourcing Constraint:** Relies exclusively on Soundly Cloud search automation (no local `.wav` library crawling).

---

## 3. Core User Flows

### Flow A: YouTube / Video Intake & Media Prep
1. User pastes a YouTube URL (or selects/drops a local `.mp4`/`.mov` file) into the intake card.
2. Background worker downloads the clip (if URL), probes source frame rate via `ffprobe`, and runs `ffmpeg` outputs into `%LOCALAPPDATA%/SpotSheet/projects/<project_id>/` (or OS app local data dir):
   - **Pro Tools Video:** Constant Frame Rate (CFR) `DNxHR LB` `.mov` (`video_PT.mov`).
   - **Pro Tools Reference Audio:** Uncompressed `48 kHz / 24-bit` PCM `.wav` (`ref_48k.wav`).
   - **AI Spotting & Preview Audio:** Lightweight mono `16 kHz / 64 kbps` `.mp3` (`ai_input.mp3`).
3. `ai_input.mp3` is sent to **Gemini 2.5 Flash** (`generateContent` with `responseMimeType: "application/json"`) to extract a chronological cue sheet.
4. UI displays a native draggable export strip (`video_PT.mov` + `ref_48k.wav`) that can be dragged directly onto a Pro Tools timeline, alongside the interactive Cue Sheet.

### Flow B: Reference-Guided Hunting ("Pungut-Pungut" Loop)
1. User clicks a timestamped cue row in the Cue Sheet (e.g., `00:04.0 — Heavy cloth whoosh + sword draw`).
2. Inline play button / bottom scrubber plays `[max(0, start_sec - 0.3), end_sec + 0.5]` of `ai_input.mp3` with a loop toggle.
3. Expanded cue card reveals 4–6 clickable Soundly query pills grouped by acoustic layer (`HIT`, `BODY`, `MOVE`).
4. Clicking any pill triggers the **Soundly Automation Bridge**: copies query to clipboard, focuses `Soundly.exe`, sends `Ctrl + F` → `Ctrl + A` → `Ctrl + V` → `Enter`.
5. User auditions in Soundly (`Space`), spots to Pro Tools (`S`), and checks off the cue in SpotSheet (persisted in SQLite).

### Flow C: Freeform "Vibe" Search (Skip-Prep / Ad-Hoc Mode)
1. At any time (even with no video loaded), user types rough English, Indonesian, or onomatopoeia into the pinned top search bar (e.g., `"suara pintu besi berat digeser terus jedug"`).
2. Backend queries Gemini 2.5 Flash (text-to-UCS structured JSON) to decompose the description into 3 acoustic layers (`TRANSIENT / HIT`, `BODY / TEXTURE`, `LOW-END / IMPACT`), each containing 2–3 word Soundly-optimized search pills.
3. Clicking any pill fires the same Soundly Automation Bridge.

---

## 4. Technical Architecture & Specifications

### 4.1 Repository Structure
```text
spot-sheet/
├── PRD.md
├── .github/workflows/
│   └── build-windows.yml          # CI workflow building Windows NSIS installer + bundling sidecars
├── src/
│   ├── components/
│   │   ├── HeaderBar.tsx          # Custom drag region, Soundly status pill, Pin, Settings, Alt+Space, Hide
│   │   ├── MediaPrepCard.tsx      # URL input, progress bar, native drag card (MOV + WAV badges)
│   │   ├── VibeSearchBar.tsx      # Pinned EN/ID input + inline VibeResults drawer/card
│   │   ├── CueList.tsx            # Scrollable cue rows, checkboxes, 2-line expanded title, layer pills
│   │   ├── AudioScrubber.tsx      # Anchored bottom mini-player for active cue snippet + loop toggle
│   │   ├── SettingsModal.tsx      # Gemini API key input (persisted in SQLite)
│   │   └── Toast.tsx              # Bottom confirmation pill ("Sent '<query>' to Soundly")
│   ├── hooks/
│   │   ├── useSoundlyStatus.ts    # Polls check_soundly_status every 3s
│   │   └── useCueAudio.ts         # WebAudio / HTML5 snippet playback & loop controller
│   ├── lib/
│   │   └── tauri.ts               # Typed invoke() & listen() wrappers
│   ├── types/
│   │   └── cue.ts                 # TypeScript interfaces matching Rust models
│   ├── App.tsx
│   └── App.css                    # Tailwind v4 (@import "tailwindcss";) + studio dark base
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/default.json
    ├── binaries/                  # Sidecar binaries (gitignored; fetched in Windows CI)
    └── src/
        ├── main.rs
        ├── lib.rs
        ├── models.rs
        ├── commands/
        │   ├── mod.rs
        │   ├── soundly.rs         # check_soundly_status, send_to_soundly
        │   ├── media.rs           # prep_youtube_clip, prep_local_file, get_recent_projects
        │   └── ai.rs              # translate_vibe, spot_reference_audio, save_api_key, get_api_key, toggle_cue_done
        └── services/
            ├── mod.rs
            ├── win32_soundly.rs   # Windows HWND lookup,