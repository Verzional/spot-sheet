# SpotSheet

[![Release](https://img.shields.io/github/v/release/Verzional/spot-sheet?style=flat-square&color=blue)](https://github.com/Verzional/spot-sheet/releases/latest)
[![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square)](src-tauri/Cargo.toml)

Always-on-top desktop sound design companion for **Avid Pro Tools** and **Soundly Cloud**.

## Installation

### Windows

Download `SpotSheet_*_x64-setup.exe` from [Releases](https://github.com/Verzional/spot-sheet/releases/latest) and run the NSIS installer (bundles `ffmpeg`, `ffprobe`, and `yt-dlp`).

### From Source

Requires Node 22+, `pnpm`, Rust, and `yt-dlp` / `ffmpeg` on `PATH` for local media prep:

```sh
git clone https://github.com/Verzional/spot-sheet.git
cd spot-sheet && pnpm install && pnpm tauri dev
```

## Setup

1. Launch **SpotSheet** and press `Alt + Space` anytime to toggle and focus the `380×840` floating panel.
2. Click the **Settings** gear icon and save your **Gemini API key** (stored locally in `%LOCALAPPDATA%\com.verzional.spot-sheet\spotsheet.db`).
3. Keep `Soundly.exe` running for automatic search dispatch (falls back to clipboard copy when Soundly is closed or on macOS).

## Workflows

| Module               | Input / Trigger                          | Behavior                                                                                                   |
| :------------------- | :--------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| **Vibe Search**      | Freeform EN / ID / onomatopoeia text     | Gemini 3.5 Flash Lite translates into 3 UCS layers (`TRANSIENT / HIT`, `BODY / TEXTURE`, `LOW-END / IMPACT`) |
| **Soundly Bridge**   | Click any UCS query pill                 | Copies query to clipboard; focuses `Soundly.exe` on Windows and sends `Ctrl+F → Ctrl+A → Ctrl+V → Enter`  |
| **Media Prep**       | YouTube URL or dropped `.mp4`/`.mov`     | Probes `r_frame_rate` and normalizes `DNxHR LB` CFR `.mov`, `48 kHz / 24-bit` `.wav`, and `16 kHz` `.mp3`  |
| **Pro Tools Drag**   | Drag `MOV` + `WAV` export strip          | Native OS/OLE file drag (`CF_HDROP`) drops both tracks directly onto the Avid Pro Tools timeline           |
| **Cue Sheet**        | Auto-spotted via Gemini 3.5 Flash Lite   | Generates 8–18 chronological cue rows with `HIT` / `BODY` / `MOVE` pills and persisted completion toggles  |
| **Snippet Scrubber** | Inline cue play or bottom scrubber bar   | Loops `[max(0, start_sec - 0.3), end_sec + 0.5]` of `ai_input.mp3` with timeline scrubbing                 |
