# Living Post-Mortem & Empirical Patterns Ledger

> **Purpose**: Captures empirical framework quirks, platform traps, and post-mortems specific to **SpotDeck**.
> **Loading Invariant**: Consult this ledger before modifying unfamiliar, stateful, or platform-sensitive subsystems. Append a new `LP-XXX` entry whenever an unexpected bug or framework trap is resolved.

---

## Learned Patterns Index

| ID | Category | Title | Heuristic Summary | Date Added |
| :--- | :--- | :--- | :--- | :--- |
| `LP-001` | Tooling / Deps | Tauri `2.12.x` pin with `tauri-plugin-drag` | Pin `@tauri-apps/api` and `@tauri-apps/cli` to `~2.12.0` while `tauri-plugin-drag` links `gdk-sys 0.18` (conflicts with `tauri 2.13+`) | 2026-12-02 |
| `LP-002` | Build / CI | Tauri v2 auto-merges `tauri.<os>.conf.json` | Name CI-only `externalBin` override `tauri.release-windows.conf.json` instead of `tauri.windows.conf.json` so `cargo clippy`/`test` do not fail without sidecars | 2026-12-03 |

---

### LP-001: Tauri `2.12.x` Pin Required by `tauri-plugin-drag` (`gdk-sys` Conflict)
- **Context / Problem**: Running `pnpm tauri dev` failed with `Error Found version mismatched Tauri packages: tauri (v2.12.7) : @tauri-apps/api (v2.13.0)`. Upgrading Rust `tauri` to `2.13.0` failed Cargo resolution because `tauri v2.13.0` pulls `webkit2gtk v3.0.0` (`gdk-sys v0.19.0`), which conflicts on `links = "gdk-3"` with `tauri-plugin-drag v2.1.1` (`drag` -> `gdk-sys v0.18.x`).
- **Bad Pattern**: Using caret `"^2"` for `@tauri-apps/api` and `@tauri-apps/cli` in `package.json`, allowing npm to drift to `2.13.x` while Cargo stays locked on `tauri 2.12.x`.
- **Rule / Good Pattern**: Pin `@tauri-apps/api` and `@tauri-apps/cli` to `~2.12.0` in `package.json` until `tauri-plugin-drag` supports `tauri 2.13+` (`gdk-sys 0.19`).

### LP-002: Tauri v2 Auto-Merges `tauri.windows.conf.json` on Windows Targets
- **Context / Problem**: On `windows-latest` CI, `pnpm verify` (`cargo clippy` / `cargo test`, run before downloading sidecar binaries) failed inside `tauri-build` with `resource path binaries\ffmpeg-x86_64-pc-windows-msvc.exe doesn't exist` because `tauri-build` automatically detected and merged `src-tauri/tauri.windows.conf.json` even without `--config`.
- **Bad Pattern**: Putting CI-only `bundle.externalBin` paths inside a Tauri platform-named file (`tauri.windows.conf.json`, `tauri.macos.conf.json`, `tauri.linux.conf.json`) when binaries are not checked into git.
- **Rule / Good Pattern**: Name explicit release-only overrides `tauri.release-windows.conf.json` (non-reserved name) and pass `--config src-tauri/tauri.release-windows.conf.json` only in the release build step after sidecars are fetched.

---

## Entry Template

```markdown
### LP-XXX: <Concise Pattern Title>
- **Context / Problem**: <What failed, symptoms, error codes, or subtle trap encountered.>
- **Bad Pattern**: <What causes the issue.>
- **Rule / Good Pattern**: <Exact invariant or pattern to follow.>
```
