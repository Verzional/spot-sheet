# Changelog

All notable changes to **SpotSheet** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] - 2026-12-05

### Added
- **vibe**: add Picture-to-Vibe (drag-and-drop, clipboard paste, or file picker) with automatic scene labeling
- **vibe**: generate `SFX`, `Foley`, and `BG` Soundly tags in a single pass with multi-select pass filter chips and backward-compatible SQLite history
- **history**: align Vibes history cards with Projects layout (compact pass badges, tag count, and timestamp)

### Changed
- **media**: switch Media Prep to fast audio-only extraction (`ai_input.mp3`), centralize drag-and-drop routing for video/audio/images, and remove Pro Tools drag export

## [0.4.0] - 2026-12-05

### Added
- **ai**: tag spotted cues with `sfx`, `foley`, or `bg` category and align Gemini model selector with official docs
- **ui**: make Cue Sheet `SFX` / `Foley` / `BG` chips an instant client-side filter
- **history**: add searchable History modal for prepped projects (with safe media deletion) and Vibe Searches (with instant zero-API restore)
- **updater**: add in-app updates via GitHub Releases (`Settings -> Updates` tab and update banner)

### Fixed
- **ui**: unify dismissible error toasts, center toast layout, align card headers, and simplify app copy
- **ci**: pass updater override config via file path on Windows

## [0.3.0] - 2026-12-03

### Added
- **ai**: add `SFX` / `Foley` / `BG` pass toggles for cue spotting (with Music `MX` & Dialogue `DX` exclusion and Cue Sheet re-spot) and single-select `SFX` / `Foley` / `BG` mode with adaptive layer labels for Vibe Search

### Changed
- **brand**: rebrand app, bundle identifier (`com.verzional.spot-sheet`), crate names, database (`spotsheet.db`), and CI release artifacts from SpotDeck to **SpotSheet**

## [0.2.0] - 2026-12-03

### Added
- **ai**: add Gemini model persistence, IPC commands, and curated model filtering
- **ui**: add Gemini model selector and harmonize studio-dark chrome

### Changed
- **ui**: redesign audio scrubber as studio timeline bar

### Fixed
- **media**: use `-fps_mode cfr`, block self-drops, and guard silent clips
- **ai**: migrate Gemini endpoint and labels to `gemini-3.5-flash-lite`

## [0.1.0] - 2026-12-03

### Added
- **ui**: add CueList, AudioScrubber, useCueAudio, and asset URL gateway
- **spotting**: implement Gemini audio spotting, cue completion, and asset protocol
- **ui**: add MediaPrepCard, native Pro Tools drag, and session hydration
- **media**: implement CFR transcode pipeline, hashing, and media commands
- **vibe**: add Gemini 2.5 Flash UCS translation and VibeSearchBar UI
- **soundly**: implement cross-platform Soundly automation bridge and polling
- **ui**: build frameless studio-dark shell, settings modal, and toast
- **tray**: add system tray menu, Alt+Space toggle, and window wrappers
- **db**: implement SQLite WAL store, AppState, and API key commands
- **ipc**: define shared Rust/TypeScript contracts and IPC gateway

### Fixed
- **ci**: rename Windows release override config to avoid Tauri auto-merge
- **resilience**: guard oversized audio spotting payloads and improve prep error UX
- **deps**: pin Tauri JS packages to 2.12.x and use import.meta.dirname
