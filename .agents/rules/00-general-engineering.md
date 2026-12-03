# General Engineering Rules

Baseline code quality, type safety, concurrency, and modularity invariants for SpotSheet (TypeScript + Rust).

---

## 1. Type & Null Safety

- **TypeScript (`src/`):**
  - Strictly forbid `any`, non-null assertions (`!`), and unsafe type casts (`as unknown as ...`). Use `unknown` with explicit runtime narrowing or type guards at IPC and storage boundaries.
  - Provide explicit return types on exported functions, hooks, and IPC wrappers in `src/lib/tauri.ts`.
  - Keep `tsconfig.json` strictness intact (`strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`).
- **Rust (`src-tauri/`):**
  - Never use `.unwrap()` or `.expect()` in runtime command/service paths (`commands/`, `services/`). Return `Result<T, String>` (or typed domain errors mapped to user-readable strings at the command boundary).
  - Reserve `.expect()` strictly for unrecoverable startup wiring in `lib.rs` / `main.rs` or unit tests (`#[cfg(test)]`).
  - Validate untrusted external inputs (YouTube URLs, local file paths, Gemini JSON payloads, SQLite rows) before executing subprocesses or filesystem writes.

---

## 2. Concurrency & State Safety

- **Rust Async & Shared State:**
  - Keep blocking I/O (SQLite queries via `rusqlite`, synchronous Win32 API calls, file hashing) off Tokio worker threads where it could stall IPC responsiveness; scope `Mutex`/`RwLock` guards tightly and never hold locks across `.await` points.
  - Keep IPC transfer structs in `models.rs` immutable/owned (`Serialize`, `Deserialize`, `Clone`, `Debug`) so payloads crossing the Tauri bridge are unambiguous.
- **React State & Effects:**
  - Keep component state minimal and localized; avoid mirroring derived state in `useEffect` when it can be computed during render.
  - Clean up timers, WebAudio nodes, and Tauri event listeners (`unlisten()`) deterministically in hook cleanup functions.

---

## 3. Clean Tooling Compliance

- Code must pass `tsc --noEmit`, `cargo clippy --all-targets -- -D warnings`, and `cargo test` cleanly.
- Never suppress diagnostics with `// @ts-ignore`, `// @ts-expect-error`, `#[allow(warnings)]`, or `#[allow(dead_code)]` to silence real issues. Only allow lints on `#[cfg(target_os = ...)]` platform shims if strictly unavoidable and documented.

---

## 4. Pure Core / Imperative Shell & Decomposition

- Separate pure domain transformations (UCS query formatting, timestamp window math `[max(0, start_sec - 0.3), end_sec + 0.5]`, frame-rate rational parsing, SQLite row mapping) from side-effecting I/O (`yt-dlp`/`ffmpeg` child processes, HTTP requests, Win32 `SendInput`, DOM playback).
- Keep functions and React components small, single-purpose, and shallowly nested; extract helpers rather than duplicating validation or error-mapping logic across commands.
