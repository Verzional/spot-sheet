# Autonomous Verification Protocol

Match verification effort to change risk. Self-verify before declaring behavioral work complete.

---

## 1. Execution Scoping

- **Skip Verification:**
  - Markdown/documentation (`*.md`), comments, or `.agents/` rule/skill edits
  - Purely cosmetic UI tweaks (copy text, padding/spacing, icons, color tokens) with zero behavioral, layout-overflow, or type change
  - Static assets (icons, SVGs, fixtures)
- **Fast Gatekeeper (`pnpm verify`):**
  - Behavioral code in `src/` or `src-tauri/src/`
  - IPC contract changes (`models.rs` <-> `src/types/`, `src/lib/tauri.ts`)
  - Hooks, services, SQLite queries, unit tests, or Vite/TypeScript config
- **Full Build / Heavy Audit (`pnpm build && cargo build --manifest-path src-tauri/Cargo.toml`):**
  - Dependency updates (`package.json`, `Cargo.toml`)
  - Tauri configuration or permissions (`src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`)
  - Pre-release validation (or `pnpm tauri build` when packaging bundles)

---

## 2. Gatekeeper & Resource Cleanup

1. **Primary Gatekeeper:**
   ```bash
   pnpm verify
   ```
   Runs `pnpm typecheck` (`tsc --noEmit`) followed by `pnpm verify:rust` (`cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings && cargo test --manifest-path src-tauri/Cargo.toml`).
2. **UI Visual Audit (when changing layout/components):**
   ```bash
   pnpm audit:ui
   ```
   Captures headless Chromium screenshots at SpotSheet's `380×840` default and `360×520` minimum bounds and verifies zero console/page errors or horizontal overflow.
3. **Resource Cleanup:**
   - Ensure `scripts/audit-ui.mjs` terminates any Vite dev server child process it spawns via `try/finally` and signal traps so no stray port `1420` process lingers.
   - Ensure Rust tests using SQLite or temp files use `std::env::temp_dir()` / in-memory `:memory:` databases and clean up artifacts.

---

## 3. Autonomous Triage Procedure

If verification fails:
1. **Read the exact error output:** Extract file path, line number, and TypeScript/Clippy/Cargo message.
2. **Inspect before editing:** Read the failing code in context—never guess or apply shotgun fixes.
3. **Fix the root cause natively:** Resolve type mismatches, unused items, clippy warnings, or failing tests without lint/compiler suppression hacks.
4. **Re-run `pnpm verify`:** Report green status only after all checks pass with zero warnings or regressions.

---

## 4. Regression Testing Standard

- Accompany bug fixes and new pure domain logic (frame-rate parsing, YouTube URL normalization, Gemini schema parsing, SQLite migrations/queries) with fast, deterministic unit tests (`#[cfg(test)]` in Rust using `:memory:` SQLite or mocked payloads) with zero external network or binary dependencies.
