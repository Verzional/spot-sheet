---
name: code-review
description: Adversarial diff and PR review checklist for SpotSheet (Tauri v2, React 19/TypeScript, Rust 2024, Win32 automation, SQLite).
---

# SpotSheet Code Review Checklist

Perform a strict adversarial review of the current diff against these five categories before finalizing changes.

---

## 1. Repository, Signing & Security Integrity
- [ ] Zero hardcoded secrets, Gemini API keys, or sensitive user paths committed.
- [ ] Zero machine-specific local paths (`/Users/...`, `/home/...`, `C:\Users\...`, `file:///...`) in code, configs, or markdown.
- [ ] `src-tauri/capabilities/default.json` grants least-privilege permissions only; `src-tauri/tauri.conf.json` contains no Windows-only `bundle.externalBin` overrides.
- [ ] Commit messages conform to Conventional Commits (`commitlint.config.mjs`) and describe domain concepts rather than raw filenames.

## 2. Concurrency, State & Data Boundaries
- [ ] TypeScript uses zero `any`, `!` non-null assertions, or `// @ts-ignore` / `// @ts-expect-error` bypasses.
- [ ] Rust `commands/` and `services/` contain zero `.unwrap()` or `.expect()` calls on runtime inputs; errors return contextualized `Result<T, String>`.
- [ ] Mutex/RwLock guards are never held across `.await` points; blocking SQLite or `ffmpeg`/`yt-dlp` operations do not starve Tokio IPC.
- [ ] SQLite queries in `db.rs` use parameterized `params![]` bindings with `PRAGMA journal_mode = WAL;` and idempotent schema setup.
- [ ] React hooks clean up intervals (`useSoundlyStatus`), WebAudio nodes (`useCueAudio`), and Tauri `listen()` handles on unmount.

## 3. Domain & Tauri Architecture Invariants
- [ ] `src/lib/tauri.ts` remains the sole IPC gateway—no direct `invoke()` or `listen()` calls inside React components or hooks.
- [ ] TypeScript models in `src/types/` match Rust Serde structs in `src-tauri/src/models.rs` field-for-field.
- [ ] Platform-specific Win32 automation (`windows` crate, `SendInput`, `AttachThreadInput`) is strictly gated behind `#[cfg(target_os = "windows")]` with a clean `#[cfg(not(target_os = "windows"))]` fallback.
- [ ] Subprocess invocations (`yt-dlp`, `ffprobe`, `ffmpeg`) pass discrete argument lists (`args`), never shell-interpolated command strings, and support sidecar-first with `PATH` fallback.
- [ ] Check `.agents/rules/04-learned-patterns.md` to confirm no known empirical traps are reintroduced.

## 4. UI, Accessibility & Desktop Ergonomics
- [ ] Layout renders cleanly at both `380×840` default and `360×520` minimum window bounds with zero horizontal overflow.
- [ ] Frameless header preserves `data-tauri-drag-region` on non-interactive chrome while keeping interactive buttons/inputs clickable.
- [ ] Studio-dark (`#121316`) tokens in `src/App.css` preserve WCAG contrast for timestamps, cue titles, and layer pills.
- [ ] Any external `target="_blank"` link or `window.open(..., "_blank")` includes `rel="noopener,noreferrer"`.

## 5. Verification
- [ ] Appropriate tier from `.agents/rules/01-verification-loop.md` ran after final edits and passed (`pnpm verify` green with zero TypeScript or Clippy `-D warnings` diagnostics).
