# SpotSheet

[![Release](https://img.shields.io/github/v/release/Verzional/spot-sheet?style=flat-square&color=blue)](https://github.com/Verzional/spot-sheet/releases/latest)
[![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square)](src-tauri/Cargo.toml)

Always-on-top desktop sound design companion for **Soundly Cloud**.

![SpotSheet desktop app preview](assets/preview.png)

## Installation

### Windows

Download `SpotSheet_*_x64-setup.exe` from [Releases](https://github.com/Verzional/spot-sheet/releases/latest) and run the NSIS installer (bundles `ffmpeg`, `ffprobe`, and `yt-dlp`). Installed builds check for updates automatically via **Settings → Updates**.

### From Source

Requires Node 22+, `pnpm`, Rust, and `yt-dlp` / `ffmpeg` on `PATH` for reference audio prep:

```sh
git clone https://github.com/Verzional/spot-sheet.git
cd spot-sheet && pnpm install && pnpm tauri dev
```

## Setup

1. Launch **SpotSheet** and press `Alt + Space` anytime to toggle and focus the `380×840` floating panel.
2. Click the **Settings** gear icon, save your **Gemini API key** (stored locally in `%LOCALAPPDATA%\com.verzional.spot-sheet\spotsheet.db`), and optionally pick a Gemini model (defaults to `Gemini 3.5 Flash-Lite`).
3. Keep Soundly running on Windows for automatic search dispatch (falls back to copying tags to the clipboard when Soundly is closed or on macOS).

## Workflows

| Module               | Input / Trigger                                    | Behavior                                                                                                                         |
| :------------------- | :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- |
| **Vibe Search**      | Freeform EN / ID text or image (drop, paste, pick) | Generates `SFX`, `Foley`, and `BG` Soundly tags across 3 layers (`TRANSIENT`, `BODY`, `LOW-END`) with instant pass filtering     |
| **Soundly Bridge**   | Click any Soundly tag pill                         | Copies query to clipboard; focuses Soundly on Windows and sends `Ctrl+F → Ctrl+A → Ctrl+V → Enter`                               |
| **Media Prep**       | YouTube URL or dropped video / audio file          | Verifies audio track via `ffprobe` and extracts `16 kHz / 64 kbps` mono `ai_input.mp3` for spotting and playback                 |
| **Cue Sheet**        | Auto-spotted via Gemini                            | Lists 8–18 chronological cues tagged `SFX`, `Foley`, or `BG` (excluding music and dialogue) with filters, checkboxes, and re-spot |
| **Snippet Scrubber** | Inline cue play or bottom scrubber bar             | Plays and loops `[max(0, start_sec - 0.3), end_sec + 0.5]` of `ai_input.mp3` with timeline scrubbing                             |
| **History**          | Header History modal (`Projects` & `Vibes`)        | Reopens prepped projects (or cleans saved media) and restores past Vibe Searches without re-querying Gemini                      |
