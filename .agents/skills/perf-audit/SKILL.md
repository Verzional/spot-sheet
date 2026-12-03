---
name: perf-audit
description: Performance, resource lifecycle, bundle overhead, and verification-speed audit for SpotSheet (Vite/React + Tauri v2/Rust).
---

# SpotSheet Performance & Resource Audit

Audit SpotSheet across compile/bundle speed, runtime latency, media/IPC overhead, and verification execution speed.

---

## 1. Build, Compile & Bundle Overhead
- [ ] Frontend imports from `lucide-react` and `@tauri-apps/*` remain tree-shakeable (no barrel-wide imports or heavy polyfills).
- [ ] `src-tauri/Cargo.toml` features remain minimal (`reqwest` with `rustls-tls`, `rusqlite` `bundled`, `windows` restricted to actively used Win32 modules).
- [ ] Tailwind CSS v4 (`@tailwindcss/vite`) avoids bloated safelists or redundant global CSS rules in `src/App.css`.

## 2. Runtime Latency, Media & Resource Lifecycle
- [ ] **Audio Scrubber (`useCueAudio`):** Reuses a single decoded buffer / `<audio>` or `AudioContext` instance per loaded project (`ai_input.mp3`) instead of re-fetching/re-decoding on every cue click or loop cycle.
- [ ] **Soundly Status Polling (`useSoundlyStatus`):** Polls at a bounded interval (`3000ms`), skips overlapping invocations while a check is in flight, and clears timers cleanly on unmount.
- [ ] **Media Transcoding (`transcode.rs`):** Runs `video_PT.mov`, `ref_48k.wav`, and `ai_input.mp3` normalization efficiently without redundant `source.mp4` re-reads, and cleans up temporary/orphaned files cleanly.
- [ ] **Gemini API Payloads (`gemini.rs`):** Sends lightweight mono `16 kHz / 64 kbps` `ai_input.mp3` (never raw `.wav` or `.mov`) and enforces deterministic JSON `responseSchema` with bounded request timeouts.
- [ ] **React Rendering:** Cue list rows avoid unnecessary full-tree re-renders during scrubber time updates (isolate rapid time-progress state inside `AudioScrubber`).

## 3. Verification Speed & Cleanup
- [ ] Rust unit tests use `:memory:` SQLite databases and fixture JSON strings with zero network calls or `ffmpeg`/`yt-dlp` subprocess execution in `pnpm verify`.
- [ ] Headless UI audit (`pnpm audit:ui`) cleans up any spawned Vite dev server process and browser context on exit or failure.
