# Tauri v2 & Hybrid Architecture Standards

Architectural invariants and module boundaries for SpotSheet's React/TypeScript UI and Rust backend (see `docs/ARCHITECTURE.md` for full contracts).

---

## 1. Layer Boundaries & IPC Contract

- **Frontend IPC Gateway (`src/lib/tauri.ts`):**
  - `src/lib/tauri.ts` is the **single** IPC boundary. React components and hooks must never import `@tauri-apps/api/core` (`invoke`) or `@tauri-apps/api/event` (`listen`) directly.
  - Mirror Rust Serde structs from `src-tauri/src/models.rs` in `src/types/` with exact field names and union variants.
- **Thin Rust Commands (`src-tauri/src/commands/`):**
  - `#[tauri::command]` handlers extract managed `State`, validate inputs, delegate to `src-tauri/src/services/`, and map internal errors into user-readable `Result<T, String>`.
  - Register every new command in `tauri::generate_handler![...]` inside `src-tauri/src/lib.rs` and avoid leaving unregistered template commands behind.
- **Domain Services (`src-tauri/src/services/`):**
  - Own all external I/O: SQLite (`db.rs`), Gemini 2.5 Flash REST calls (`gemini.rs`), media transcoding (`transcode.rs`), and Win32 automation (`win32_soundly.rs`).
  - Never import `tauri::WebviewWindow` UI concerns into pure domain helpers unless streaming explicit progress events (`prep-progress`).

---

## 2. Cross-Platform Development & Win32 Gating

- SpotSheet is developed on **macOS** (`aarch64-apple-darwin`) and targets **Windows 10/11** (`x86_64-pc-windows-msvc`).
- Gate all `windows` crate imports and Win32 API calls (`CreateToolhelp32Snapshot`, `EnumWindows`, `AttachThreadInput`, `SetForegroundWindow`, `SendInput`) strictly behind `#[cfg(target_os = "windows")]`.
- Always provide a `#[cfg(not(target_os = "windows"))]` fallback (e.g., clipboard copy returning `{ status: "copied", query }` and `check_soundly_status -> false`) so `cargo clippy` and `cargo test` pass cleanly on macOS.
- Keep `src-tauri/tauri.conf.json` free of Windows-only `bundle.externalBin` entries; keep sidecar bundling isolated in an explicit non-reserved release config (`tauri.release-windows.conf.json`, never `tauri.windows.conf.json` which Tauri v2 auto-merges during `cargo test`/`clippy`) as documented in `docs/ARCHITECTURE.md`.

---

## 3. Media Pipeline, Persistence & Security

- **Binary Resolution (`transcode.rs`):** Attempt bundled Tauri sidecar (`app.shell().sidecar(...)`) first and fall back to system `PATH` (`yt-dlp`, `ffprobe`, `ffmpeg`) during local development.
- **Pro Tools Media Normalization:** Always probe rational frame rate (`r_frame_rate`) with `ffprobe` and transcode `video_PT.mov` with `-fps_mode cfr` (`dnxhr_lb`) and `ref_48k.wav` at `48000` Hz `pcm_s24le`. Pass file paths cleanly as argument arrays (`Command::args`), never through shell string interpolation.
- **SQLite (`db.rs`):** Enable `PRAGMA journal_mode = WAL;`, use parameterized queries exclusively (`params![]`), and ensure schema initialization is idempotent (`CREATE TABLE IF NOT EXISTS`). Never log or expose stored `gemini_api_key` values to frontend logs or error messages.
- **Capabilities (`src-tauri/capabilities/default.json`):** Grant least-privilege plugin permissions only; never broaden shell/fs scopes beyond what SpotSheet actively uses.
- **External Links:** Any `target="_blank"` link or `window.open(..., "_blank")` in React must include `rel="noopener,noreferrer"`.
