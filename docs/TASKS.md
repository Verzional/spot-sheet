# SpotSheet Tasks & Build Board

> **Purpose:** Living Kanban board and granular execution checklist for **SpotSheet** (`com.verzional.spot-sheet`), taking the app from scaffold to Windows release.
> **Rule of Thumb:** Pull one atomic ticket at a time (`[ ]` -> `[~]` -> `[x]`), verify against `.agents/rules/01-verification-loop.md`, and keep `src/types/` and `src-tauri/src/models.rs` in lockstep.

---

## Kanban Overview

| Phase | Focus | Status | Tasks | Exit Gate |
| :--- | :--- | :--- | :---: | :--- |
| **Phase 0** | Foundation, Config & Agentic Tooling | `DONE` | 5 / 5 | `pnpm verify` + `pnpm build` + `pnpm audit:ui` green |
| **Phase 1** | Contracts, SQLite Cache & AppState | `DONE` | 8 / 8 | `:memory:` SQLite & Serde round-trip tests pass |
| **Phase 2** | Frameless Shell, Tray, Hotkey & Modals | `DONE` | 7 / 7 | `Alt+Space`, Settings, Toast, & `380×840` layout audit pass |
| **Phase 3** | Soundly Bridge & Freeform Vibe Search | `DONE` | 7 / 7 | Clipboard + Win32 focus/paste + Gemini UCS pills work |
| **Phase 4** | Media Intake & Reference Prep | `DONE` | 8 / 8 | URL/local clip -> `ai_input.mp3` cache & cue pipeline |
| **Phase 5** | AI Audio Spotting, Cue Sheet & Scrubber | `DONE` | 7 / 7 | End-to-end "Pungut-Pungut" snippet loop + persisted checkboxes |
| **Phase 6** | Hardening & Windows NSIS Release CI | `DONE` | 6 / 6 | `tauri.release-windows.conf.json` CI produces working installer |
| **Phase 7** | Pass Taxonomy, History, Updater & Multimodal Vibe (`v0.2`–`v0.5`) | `DONE` | 7 / 7 | Model picker, Cue/Vibe filters, History modal, Updater & Picture-to-Vibe |

**Status Markers:** `[x]` Done · `[~]` In Progress · `[ ]` Todo · `[!]` Blocked

---

## Phase 0: Foundation, Config & Agentic Tooling (`DONE`)

- [x] **P0-01** Initialize Tauri v2 + React 19 + TypeScript 6 + Vite 8 + Tailwind CSS v4 baseline (`package.json`, `vite.config.ts`, `tsconfig.json`, `src/App.css`).
- [x] **P0-02** Configure Rust crates (`rusqlite`, `reqwest`, `tokio`, `windows` `cfg(windows)`) and Tauri plugins (`opener`, `global-shortcut`, `shell`, `clipboard-manager`, `drag`) in `src-tauri/Cargo.toml` and `src-tauri/src/lib.rs`.
- [x] **P0-03** Configure frameless `380×840` always-on-top window bounds (`src-tauri/tauri.conf.json`) and least-privilege capabilities (`src-tauri/capabilities/default.json`).
- [x] **P0-04** Author `docs/PRD.md` and `docs/ARCHITECTURE.md` with full IPC contracts, SQLite schema, and media pipelines.
- [x] **P0-05** Initialize `AGENTS.md`, `.agents/rules/00`–`04`, `.agents/skills/`, `pnpm verify`, Husky + Commitlint, `scripts/changelog.mjs`, and `scripts/audit-ui.mjs`.

---

## Phase 1: Shared Contracts, SQLite Persistence & AppState (`DONE`)

Goal: Establish the typed IPC boundary, SQLite WAL database, settings storage, and clean module wiring before building UI or external integrations.

- [x] **P1-01 — Rust Domain DTOs (`src-tauri/src/models.rs`)**
  - Define Serde structs matching `docs/ARCHITECTURE.md`: `Cue`, `CueLayers`, `VibeLayers`, `ProjectData`, `SoundlyDispatchResult`, and `PrepProgress` (`stage` enum, `message`, optional `percent`).
  - Derive `Debug, Clone, Serialize, Deserialize, PartialEq`.
  - **Verify:** Unit test JSON round-trip serialization/deserialization for all structs.

- [x] **P1-02 — TypeScript IPC Contracts (`src/types/cue.ts`)**
  - Mirror every field and union type from `src-tauri/src/models.rs` (`Cue`, `CueLayers`, `VibeLayers`, `ProjectData`, `SoundlyDispatchResult`, `PrepProgress`, `PrepStage`).
  - **Verify:** `pnpm typecheck` passes with strict mode.

- [x] **P1-03 — Single Frontend IPC Gateway (`src/lib/tauri.ts`)**
  - Implement typed `invoke` wrappers for all 9 commands (`checkSoundlyStatus`, `sendToSoundly`, `translateVibe`, `prepYoutubeClip`, `prepLocalFile`, `getLatestProject`, `toggleCueDone`, `saveApiKey`, `getApiKey`) and typed `listen` helpers (`onFocusVibeSearch`, `onPrepProgress`).
  - Ensure all functions have explicit return types and return cleanup `UnlistenFn`.

- [x] **P1-04 — SQLite Connection & Schema Migration (`src-tauri/src/services/db.rs`)**
  - Create `Database` wrapper around `rusqlite::Connection` (with `Mutex<Connection>` for thread-safe `AppState` sharing).
  - Run `PRAGMA journal_mode = WAL;` and idempotent `CREATE TABLE IF NOT EXISTS` for `settings` and `projects`.
  - Add `Database::new_in_memory()` helper for deterministic unit tests.

- [x] **P1-05 — SQLite Repository Methods (`src-tauri/src/services/db.rs`)**
  - Implement parameterized queries: `get_setting` / `upsert_setting`, `find_project_by_source_key`, `upsert_project`, `get_latest_project`, and `update_cue_completed` (updating `cues_json`).
  - **Verify:** Unit tests using `:memory:` DB covering cache hit/miss, latest project ordering, and cue toggle persistence.

- [x] **P1-06 — API Key Commands & AppState Wiring (`src-tauri/src/commands/ai.rs`, `src-tauri/src/lib.rs`)**
  - Create `AppState` holding `db: Database` and app data directory path; manage via `.manage(AppState::...)` in `lib.rs`.
  - Implement `save_api_key` (reject blank keys, trim whitespace) and `get_api_key` (returns `Option<String>` or masked indicator as needed by UI).

- [x] **P1-07 — Module Scaffolding & Command Registration (`commands/mod.rs`, `services/mod.rs`, `lib.rs`)**
  - Wire `mod models; mod commands; mod services;` in `src-tauri/src/lib.rs`.
  - Remove template `greet` command from `lib.rs` and `src/App.tsx` once replaced by real commands so `cargo clippy -- -D warnings` remains green.

- [x] **P1-08 — Phase 1 Gatekeeper Check**
  - Run `pnpm verify` and confirm `rusqlite` unused-dependency warning is resolved and all Phase 1 `:memory:` tests pass.

---

## Phase 2: Frameless Shell, Tray, Hotkey & Modals (`DONE`)

Goal: Deliver the always-on-top studio-dark window shell, `Alt + Space` toggle, system tray menu, Settings modal, and Toast notifications.

- [x] **P2-01 — Tailwind v4 Studio-Dark Tokens (`src/App.css`)**
  - Define `@theme` / CSS custom properties for background canvas (`#121316`), elevated card surfaces, subtle borders, scrollbar styling, and layer pill tokens (`transient`/`hit`, `body`/`texture`, `low_end`/`move`).

- [x] **P2-02 — System Tray & Window Toggle Logic (`src-tauri/src/lib.rs`)**
  - Configure Tauri tray icon (`Show / Hide SpotSheet`, `Quit`) and click-to-toggle behavior.
  - Register `Alt + Space` global shortcut using `tauri-plugin-global-shortcut` to toggle visibility; when transitioning hidden -> visible, call `show()` + `set_focus()` and emit `focus-vibe-search`.

- [x] **P2-03 — Custom Frameless Header (`src/components/HeaderBar.tsx`)**
  - Implement compact top bar with `data-tauri-drag-region` on non-interactive surface, Soundly live status indicator pill (`Online` / `Standby`), Always-on-Top pin toggle (`getCurrentWindow().setAlwaysOnTop`), Settings button, `Alt+Space` hint badge, and Hide-to-tray button.
  - Keep all interactive buttons excluded from drag region (`data-tauri-drag-region="false"` or non-drag wrappers).

- [x] **P2-04 — Settings Modal (`src/components/SettingsModal.tsx`)**
  - Build modal for configuring and updating the Gemini 2.5 Flash API key (`getApiKey` / `saveApiKey`), masked input with show/hide toggle, validation feedback, and clear status indicator if key is missing.

- [x] **P2-05 — Transient Toast Banner (`src/components/Toast.tsx`)**
  - Build non-blocking bottom confirmation pill (`"Sent '<query>' to Soundly"` / `"Copied '<query>' to clipboard"` / error alerts) with auto-dismiss timer and clean timer teardown.

- [x] **P2-06 — Root App Shell (`src/App.tsx`)**
  - Assemble vertical `380×840` flex-column layout: fixed `HeaderBar`, pinned `VibeSearchBar` slot, `MediaPrepCard` slot, scrollable `CueList` area (`flex-1 min-h-0 overflow-y-auto`), and anchored `AudioScrubber` footer + `SettingsModal` + `Toast`.

- [x] **P2-07 — Phase 2 UI Visual Audit**
  - Run `pnpm verify` and `pnpm audit:ui` to verify zero TypeScript/Rust issues, zero runtime errors, and zero horizontal overflow at `380×840` and `360×520`.

---

## Phase 3: Soundly Bridge & Freeform Vibe Search (Flow C) (`DONE`)

Goal: Ship immediate standalone value—users can type English, Indonesian, or onomatopoeia and dispatch UCS queries straight into Soundly.

- [x] **P3-01 — Cross-Platform Soundly Service (`src-tauri/src/services/win32_soundly.rs`)**
  - Under `#[cfg(target_os = "windows")]`: implement `is_soundly_running()` (`CreateToolhelp32Snapshot` matching `Soundly.exe` case-insensitively) and `focus_and_paste_soundly()` (`EnumWindows`, `AttachThreadInput`, `ShowWindow(SW_RESTORE)`, `SetForegroundWindow`, `SendInput` for `Ctrl+F -> Ctrl+A -> Ctrl+V -> Enter` with documented timings).
  - Under `#[cfg(not(target_os = "windows"))]`: return `false` for status check and `{ status: "copied", query }` fallback.

- [x] **P3-02 — Soundly IPC Commands (`src-tauri/src/commands/soundly.rs`)**
  - Implement `check_soundly_status` and `send_to_soundly(query)` (writes query to OS clipboard via `tauri-plugin-clipboard-manager`, triggers Win32 paste if running, returns `SoundlyDispatchResult`).
  - Register both commands in `src-tauri/src/lib.rs`.

- [x] **P3-03 — Soundly Status Polling Hook (`src/hooks/useSoundlyStatus.ts`)**
  - Poll `checkSoundlyStatus()` every `3000ms` with an in-flight guard (prevent overlapping polls), immediate initial check, and cleanup on unmount.

- [x] **P3-04 — Gemini REST Client & Vibe Prompt (`src-tauri/src/services/gemini.rs`)**
  - Implement async `reqwest::Client` (with explicit timeout, `rustls-tls`) calling `gemini-2.5-flash:generateContent` using `responseMimeType: "application/json"` and strict `responseSchema` for `VibeLayers` (`transient`, `body`, `low_end`).
  - Enforce prompt rules: accept EN/ID/onomatopoeia, return 2–3 lowercase English UCS words (`Object + Action/Material`) per pill.
  - Ensure API key is sent in `x-goog-api-key` header (avoid leaking key in URLs/error logs).
  - **Verify:** Unit test JSON response parsing and error mapping against mocked Gemini fixtures.

- [x] **P3-05 — Vibe Translation Command (`src-tauri/src/commands/ai.rs`)**
  - Implement `translate_vibe(prompt)` reading stored `gemini_api_key` from `AppState.db` (returning actionable error if key is unset), delegating to `gemini::translate_vibe`, and returning `VibeLayers`.

- [x] **P3-06 — Vibe Search Bar & 3-Layer Drawer (`src/components/VibeSearchBar.tsx`)**
  - Build pinned search input listening to `onFocusVibeSearch` (`Alt+Space` auto-focus + select), Enter-to-translate loading spinner, clear/collapse toggle, and 3-layer clickable pill cards (`TRANSIENT / HIT`, `BODY / TEXTURE`, `LOW-END / IMPACT`).
  - Clicking any pill invokes `sendToSoundly(pill)` and triggers `Toast`.

- [x] **P3-07 — Phase 3 Gatekeeper & Flow C Check**
  - Run `pnpm verify` (confirms `reqwest` unused-dependency warning is gone) and `pnpm audit:ui`.

---

## Phase 4: Media Intake & Reference Audio Extraction (Flow A) (`DONE`)

Goal: Download YouTube audio or accept local media files, extract lightweight `16kHz MP3` (`ai_input.mp3`), and cache projects in SQLite.

- [x] **P4-01 — Binary Resolution & Process Helpers (`src-tauri/src/services/transcode.rs`)**
  - Implement `resolve_tool` / runner supporting bundled Tauri sidecars (`app.shell().sidecar(...)`) with fallback to system `PATH` (`yt-dlp`, `ffprobe`, `ffmpeg`).
  - Use discrete argument arrays (`args`)—never shell string interpolation—and map missing-binary errors clearly.

- [x] **P4-02 — YouTube URL Normalization & Project Dir Hashing (`src-tauri/src/services/transcode.rs`)**
  - Normalize YouTube URLs (`youtube.com/watch?v=...`, `youtu.be/...`, `youtube.com/shorts/...`) into stable `source_key` (`yt:<video_id>`) and local files into `file:<sha256_prefix>` + project directory `<app_local_data_dir>/projects/<hash12>/`.
  - **Verify:** Unit tests for URL normalization and `r_frame_rate` rational parsing (`60000/1001`, `24/1`, invalid strings).

- [x] **P4-03 — Download, Probe & Parallel Transcode Pipeline (`src-tauri/src/services/transcode.rs`)**
  - Emit `prep-progress` events across stages (`downloading` -> `probing` -> `transcoding` -> `spotting` -> `ready` / `error`).
  - Run `yt-dlp`, `ffprobe` (`r_frame_rate`), and parallel `ffmpeg` tasks (`video_PT.mov` DNxHR LB CFR, `ref_48k.wav` 48kHz PCM24, `ai_input.mp3` 16kHz mono 64k).
  - Clean up or retain `source.mp4` consistently as designed and guard against partial output files on failure.

- [x] **P4-04 — Media Prep Commands & Cache Hit Path (`src-tauri/src/commands/media.rs`)**
  - Implement `prep_youtube_clip(url)`, `prep_local_file(file_path)`, and `get_latest_project()`.
  - Check SQLite `projects` by `source_key` + verify output files still exist on disk before returning cached `ProjectData`.
  - Register media commands in `src-tauri/src/lib.rs`.

- [x] **P4-05 — Local File Drop / Picker Support (`src/components/MediaPrepCard.tsx`, `src-tauri/capabilities/default.json`)**
  - Support pasting a YouTube URL AND dropping a local `.mp4`/`.mov` file onto the intake card (via Tauri window drag-drop listener) or picking a file cleanly.

- [x] **P4-06 — Media Prep Card & Native OLE Drag Strip (`src/components/MediaPrepCard.tsx`)**
  - Build URL/file intake UI, live `onPrepProgress` stage progress bar, project title summary, and draggable export strip (`video_PT.mov` + `ref_48k.wav` badges).
  - Bind `@crabnebula/tauri-plugin-drag` (`startDrag`) on drag initiation with `[project.video_pt_path, project.ref_wav_path]`.

- [x] **P4-07 — Startup Session Hydration (`src/App.tsx`)**
  - Call `getLatestProject()` on mount to restore the most recent cached project and cue checklist across restarts.

- [x] **P4-08 — Phase 4 Gatekeeper & Local Pipeline Smoke Check**
  - Run `pnpm verify` and `pnpm audit:ui`; test `prep_local_file` / `prep_youtube_clip` on macOS using Homebrew `yt-dlp` and `ffmpeg`.

---

## Phase 5: Gemini Audio Spotting, Cue Sheet & Snippet Scrubber (Flow B) (`DONE`)

Goal: Complete the "Pungut-Pungut" workflow—spot `ai_input.mp3` into 8–18 actionable cues, scrub/loop snippets cleanly, and persist completed checkboxes.

- [x] **P5-01 — Gemini Audio Spotting (`src-tauri/src/services/gemini.rs`)**
  - Implement `spot_reference_audio(ai_mp3_path, api_key)`: read `ai_input.mp3`, base64-encode as `inlineData` (`mimeType: "audio/mp3"`), enforce structured JSON `responseSchema` for `Vec<Cue>` (8–18 cues, timestamps `start_sec` / `end_sec`, 2-line descriptive title, and `hit`/`body`/`move` UCS query pills).
  - Wire `gemini::spot_reference_audio` into `prep_youtube_clip` and `prep_local_file` after transcoding finishes.
  - **Verify:** Unit tests for cue JSON parsing, timestamp clamping, and ID generation.

- [x] **P5-02 — Cue Completion Command (`src-tauri/src/commands/ai.rs`)**
  - Implement `toggle_cue_done(project_id, cue_id, completed)` updating `projects.cues_json` via `db::update_cue_completed`.
  - Register in `src-tauri/src/lib.rs`.

- [x] **P5-03 — Local Audio Asset Access for WebView (`src-tauri/tauri.conf.json` / `src/lib/tauri.ts`)**
  - Enable Tauri v2 `assetProtocol` (`scope` covering `$APPLOCALDATA/projects/**`) or provide a clean audio source resolver so `ai_input.mp3` loads reliably in WebView2 (Windows) and WKWebView (macOS).

- [x] **P5-04 — Snippet Playback & Loop Hook (`src/hooks/useCueAudio.ts`)**
  - Reuse a single audio buffer / element per loaded `ai_mp3_path`; slice playback to `[max(0, start_sec - 0.3), end_sec + 0.5]`.
  - Support play/pause, loop toggle, cue switching, live scrubber position, and full resource cleanup on project switch/unmount.

- [x] **P5-05 — Interactive Cue Sheet (`src/components/CueList.tsx`)**
  - Render scrollable cue rows with timestamp badge (`MM:SS.d`), completion checkbox (`toggleCueDone` with optimistic update + rollback on error), 2-line expanded title, inline play button, and grouped clickable Soundly pills (`HIT`, `BODY`, `MOVE`) wired to `sendToSoundly`.

- [x] **P5-06 — Bottom Audio Scrubber (`src/components/AudioScrubber.tsx`)**
  - Anchor mini-player at bottom of window showing active cue label, snippet time window, play/pause button, loop toggle, and progress scrubber bar (isolated state updates so `CueList` does not re-render every frame).

- [x] **P5-07 — Phase 5 Gatekeeper & End-to-End Flow Verification**
  - Run `pnpm verify` and `pnpm audit:ui`; test Flow A -> Flow B end-to-end on a sample clip (spotting, looping snippet, sending pills, checking off cues, restarting app to confirm persistence).

---

## Phase 6: Hardening & Windows NSIS Release CI (`DONE`)

Goal: Lock down edge cases, verify cross-platform release packaging on Windows, and ship `v0.1.0`.

- [x] **P6-01 — Resilience & Error UX Pass**
  - Audit and handle missing Gemini API key, rate-limit/network timeouts, unavailable/private YouTube URLs, missing `ffmpeg`/`yt-dlp` binaries, and corrupted/missing cached project files on disk.

- [x] **P6-02 — Windows Release Override Config (`src-tauri/tauri.release-windows.conf.json`)**
  - Create `tauri.release-windows.conf.json` injecting `bundle.externalBin` (`binaries/ffmpeg`, `binaries/ffprobe`, `binaries/yt-dlp`) while keeping `src-tauri/tauri.conf.json` clean for macOS dev.

- [x] **P6-03 — GitHub Actions Windows CI (`.github/workflows/build-windows.yml`)**
  - Configure `windows-latest` workflow: install Node/pnpm + Rust toolchain, download `yt-dlp.exe`, `ffmpeg.exe`, `ffprobe.exe` into `src-tauri/binaries/*-x86_64-pc-windows-msvc.exe`, run `pnpm verify`, and execute `pnpm tauri build --config src-tauri/tauri.release-windows.conf.json`.

- [x] **P6-04 — Full Cross-Platform Audit**
  - Run `.agents/skills/code-review/SKILL.md` and `.agents/skills/perf-audit/SKILL.md` across the entire codebase, plus `pnpm build && cargo build --manifest-path src-tauri/Cargo.toml` and `pnpm audit:ui`.

- [x] **P6-05 — Windows + Soundly Acceptance Smoke Test**
  - Verified NSIS installer (`SpotSheet_*_x64-setup.exe`) workflow, `Alt + Space` toggle, and Soundly search dispatch on Windows.

- [x] **P6-06 — Release Tag & Changelog Cut**
  - Run `pnpm changelog`, promote `[Unreleased]` -> `[0.1.0]` in `CHANGELOG.md`, and tag `v0.1.0`.

---

## Phase 7: Pass Taxonomy, History, Updater & Multimodal Vibe (`v0.2.0`–`v0.5.0`) (`DONE`)

Goal: Refine the production workflow based on real studio use—curated Gemini model selection, cue categorization & instant filtering, searchable SQLite History, GitHub auto-updates, fast audio-only Media Prep, Picture-to-Vibe, and simultaneous 3-pass Vibe Search.

- [x] **P7-01 — Curated Gemini Model Selector (`v0.2.0`, `v0.4.0`)**
  - Persist selected model (`gemini_model`, default `gemini-3.5-flash-lite`) in SQLite and fetch/filter official Gemini models in Settings.

- [x] **P7-02 — Cue Pass Taxonomy & Client Filtering (`v0.3.0`, `v0.4.0`)**
  - Tag spotted cues with `sfx`, `foley`, or `bg` (excluding music and dialogue), support Cue Sheet instant pass filter chips, and add re-spot action.

- [x] **P7-03 — SQLite Project & Vibe History Modal (`v0.4.0`)**
  - Track `projects.last_opened_at` and `vibe_history` table (`MAX_VIBE_HISTORY_ENTRIES = 50`) with safe canonical project cleanup and zero-API history recall.

- [x] **P7-04 — In-App GitHub Auto-Updater & Toast UX (`v0.4.0`)**
  - Integrate `tauri-plugin-updater` + `tauri-plugin-process`, generate signed `latest.json` in Windows CI, add update banner & `Settings -> Updates` tab, and simplify UI copy.

- [x] **P7-05 — Audio-Only Media Prep & Drag Removal (`v0.5.0`)**
  - Replace DNxHR `.mov` + `48 kHz` `.wav` transcoding and `@crabnebula/tauri-plugin-drag` with fast `yt-dlp bestaudio` + `ffmpeg` `ai_input.mp3` extraction and centralized window drag-and-drop routing.

- [x] **P7-06 — Picture-to-Vibe (`v0.5.0`)**
  - Add client image normalization (`src/lib/image.ts`), `load_vibe_image` command, clipboard paste (`Ctrl+V`), file picker, image drag-and-drop routing, and multimodal Gemini `scene_label` generation.

- [x] **P7-07 — Simultaneous 3-Pass Vibe Search & Clean Vibes History UI (`v0.5.0`)**
  - Return `sfx`, `foley`, and `bg` passes (`VibeResult`) in a single Gemini call with multi-select pass filters, backward-compatible legacy `vibe_history` deserialization, and unified Projects-style Vibes history cards.
