# Changelog

All notable changes to **SpotDeck** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
