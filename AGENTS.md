# AGENTS.md — SpotSheet Agentic Workflow Guide

Welcome to **SpotSheet** (`com.verzional.spot-sheet`). This file specifies repository architecture, verification protocols, and pointers to domain rules and specialized skills.

---

## 1. Project Overview & Tech Stack

**SpotSheet** is an always-on-top Tauri v2 desktop companion utility for sound designers working alongside Avid Pro Tools and Soundly Cloud—accelerating YouTube/local clip CFR normalization, Gemini 3.5 Flash Lite audio spotting, EN/ID-to-UCS vibe translation, and Win32 Soundly search automation.

- **Frontend Stack:** React 19, TypeScript (strict), Tailwind CSS v4 (`@tailwindcss/vite`), Vite 8, `lucide-react`
- **Backend Core:** Rust (2024 edition), Tauri v2 (`tauri`, `tokio`, `reqwest`, `rusqlite`, `serde`), `windows` crate (Windows-only)
- **Tooling:** `pnpm`, `tsc --noEmit`, `cargo clippy` (`-D warnings`), `cargo test`, `husky` + `commitlint`, Playwright

---

## 2. Directory Architecture

```text
spot-sheet/
├── .agents/
│   ├── rules/
│   │   ├── 00-general-engineering.md
│   │   ├── 01-verification-loop.md
│   │   ├── 02-tauri-architecture.md
│   │   ├── 03-ui-ux-design-standards.md
│   │   └── 04-learned-patterns.md
│   └── skills/
│       ├── code-review/SKILL.md
│       └── perf-audit/SKILL.md
├── .husky/
│   ├── commit-msg
│   └── pre-commit
├── docs/
│   ├── PRD.md
│   └── ARCHITECTURE.md
├── scripts/
│   ├── audit-ui.mjs
│   └── changelog.mjs
├── src/                        # React UI, hooks, typed IPC gateway, TS models
└── src-tauri/                  # Rust core, Tauri config, capabilities, commands & services
```

---

## 3. Engineering Operating Standards

### Git Branch & Commit Protocol
- Branch flow: Trunk-based on `main` (`feature/* -> main`).
- Commit format: Conventional Commits (`<type>(<scope>): <subject>`), enforced by `commitlint.config.mjs` via `.husky/commit-msg`.

### Verification Scoping
Follow `.agents/rules/01-verification-loop.md`:
- **Skip checks:** Docs/markdown (`*.md`), comments, `.agents/` files, static assets, or purely cosmetic Tailwind copy/spacing tweaks with zero behavioral or type change.
- **Fast gatekeeper (`pnpm verify`):** Required after modifying TypeScript/React logic, Rust commands/services, types/IPC contracts, tests, or project config.
- **Full build / release check (`pnpm build && cargo build --manifest-path src-tauri/Cargo.toml`):** Required for dependency updates, Tauri capabilities (`src-tauri/capabilities/default.json`), `src-tauri/tauri.conf.json`, or pre-release validation.

---

## 4. Conventional Commit Standards

| Type | Description |
| :--- | :--- |
| `feat` | A new user-facing feature or capability |
| `fix` | A bug fix |
| `refactor` | Code restructuring without functional change |
| `perf` | Performance improvement |
| `test` | Adding or updating tests |
| `docs` | Documentation changes |
| `style` | Code formatting only (whitespace/indentation) — never CSS/UI changes |
| `chore` | Build scripts, tooling, or configuration |

---

## 5. Domain Rules & Specialized Skills

Consult `.agents/rules/` for architectural invariants and empirical post-mortems, and `.agents/skills/` for focused audits:
- **Code Review** (`.agents/skills/code-review/SKILL.md`): Adversarial diff/PR checklist across TypeScript, Rust/Tauri IPC, Win32 gating, and UI ergonomics.
- **Performance Audit** (`.agents/skills/perf-audit/SKILL.md`): Bundle/compile speed, WebAudio/polling/SQLite latency, and deterministic test speed.
- **Architecture & Spec:** See `docs/ARCHITECTURE.md` and `docs/PRD.md` for full IPC contracts, SQLite schema, and media pipeline details.
- **Execution Board:** Track active phases and atomic tasks in `docs/TASKS.md`.
