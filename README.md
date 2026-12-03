# SpotDeck

Always-on-top Tauri v2 desktop companion utility (`com.verzional.spot-deck`) built for sound designers working alongside **Avid Pro Tools** and **Soundly Cloud**.

SpotDeck streamlines three daily bottlenecks in sound redesign:
1. **Keyword Friction:** Translates rough English, Indonesian, or onomatopoeia into Soundly-ready Universal Category System (UCS) queries (`Object + Action/Material`).
2. **Manual Spotting ("Pungut-Pungut"):** Spots reference clips with Gemini 2.5 Flash into chronological cue cards with grouped acoustic layer pills (`HIT`, `BODY`, `MOVE`) and an isolated loopable snippet scrubber.
3. **VFR-to-Pro-Tools Friction:** Downloads YouTube references or normalizes local clips into Constant Frame Rate (CFR) `DNxHR LB` `.mov` + `48 kHz / 24-bit` PCM `.wav`, ready for native drag-and-drop onto a Pro Tools timeline.

---

## Features

- **Frameless Studio-Dark Utility (`380×840`, always-on-top):** Compact floating vertical panel with system tray support and global `Alt + Space` toggle that auto-focuses the search bar.
- **Freeform Vibe Search (EN / ID -> UCS):** Powered by Gemini 2.5 Flash structured JSON output, decomposing any mental sound into three acoustic layers (`TRANSIENT / HIT`, `BODY / TEXTURE`, `LOW-END / IMPACT`).
- **Win32 Soundly Automation Bridge:** Detects `Soundly.exe`, copies clicked pills to clipboard, focuses Soundly, and dispatches `Ctrl+F -> Ctrl+A -> Ctrl+V -> Enter` automatically—falling back cleanly to clipboard copy when Soundly is closed or on macOS.
- **Media Prep & Native Pro Tools Drag:** Accepts YouTube URLs or dropped `.mp4`/`.mov`/`.mkv`/`.webm` files, probes exact rational frame rate via `ffprobe`, transcodes `video_PT.mov` (DNxHR LB CFR), `ref_48k.wav` (48 kHz / 24-bit), and `ai_input.mp3` (16 kHz mono) in parallel, caches projects in SQLite (WAL mode), and exposes a native OS/OLE drag strip (`MOV` + `WAV`).
- **Interactive Cue Sheet & Snippet Scrubber:** Generates 8–18 timestamped cues with persisted completion checkboxes and loops `[max(0, start_sec - 0.3), end_sec + 0.5]` of `ai_input.mp3`.

---

## Installation & Setup (Windows)

1. Download `SpotDeck_<version>_x64-setup.exe` from **GitHub Releases** (the NSIS installer bundles `ffmpeg`, `ffprobe`, and `yt-dlp` sidecars).
2. Launch **SpotDeck** and press `Alt + Space` anytime to toggle it alongside Pro Tools and Soundly.
3. Click the **Settings** gear icon in the header and save your **Gemini API key** (stored locally in `spotdeck.db`).

---

## Local Development

### Prerequisites
- **Node.js 22+** and **pnpm 10+**
- **Rust toolchain** (edition 2024, `clippy` component)
- **Media tools on `PATH` (for live local/YouTube media prep in dev):** `yt-dlp`, `ffmpeg`, `ffprobe` (e.g., `brew install yt-dlp ffmpeg` on macOS)

### Commands

| Command | Description |
| :--- | :--- |
| `pnpm install` | Install frontend dependencies and initialize Husky git hooks |
| `pnpm tauri dev` | Launch SpotDeck desktop app in dev mode (`localhost:1420`) |
| `pnpm verify` | Fast gatekeeper: `tsc --noEmit`, `cargo clippy --all-targets -- -D warnings`, and `cargo test` |
| `pnpm build` | Build production frontend (`dist/`) |
| `pnpm audit:ui` | Run headless Playwright layout/console audit at `380×840` and `360×520` |
| `pnpm changelog` | Regenerate `CHANGELOG.md` `[Unreleased]` section from Conventional Commits |

### Windows Release Build
On Windows (with `yt-dlp-x86_64-pc-windows-msvc.exe`, `ffmpeg-x86_64-pc-windows-msvc.exe`, and `ffprobe-x86_64-pc-windows-msvc.exe` in `src-tauri/binaries/`):

```bash
pnpm tauri build --config src-tauri/tauri.release-windows.conf.json
```

See `.github/workflows/build-windows.yml` for the automated `windows-latest` CI pipeline.

---

## Documentation

- [Product Requirements](docs/PRD.md)
- [System Architecture & IPC Contracts](docs/ARCHITECTURE.md)
- [Tasks & Build Board](docs/TASKS.md)
- [Changelog](CHANGELOG.md)
