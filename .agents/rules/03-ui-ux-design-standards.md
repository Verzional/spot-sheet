# UI/UX & Studio-Dark Design Standards

Visual, ergonomic, and interaction standards for SpotSheet's compact floating utility window (`380×840`, frameless, always-on-top).

---

## 1. Window Footprint & Frameless Ergonomics

- **Viewport Constraints:** Design all layouts to fit cleanly inside `380×840` default bounds and down to `360×520` minimum resize bounds without horizontal scrollbars (`overflow-x-hidden` / flex `min-w-0` + `truncate`).
- **Custom Titlebar & Dragging:** Because `decorations: false` is set in `src-tauri/tauri.conf.json`, the top header bar must expose `data-tauri-drag-region` on non-interactive background areas while keeping buttons, inputs, and status pills clickable (`data-tauri-drag-region` omitted or excluded on interactive controls).
- **Zero Unintended Text Selection:** Maintain `user-select: none` on chrome/pills (`src/App.css`) while explicitly enabling `select-text` on text inputs, URLs, and copyable feedback if needed.

---

## 2. Studio-Dark Theme & Tailwind CSS v4 Tokens

- **Tailwind v4 Native Setup:** Keep `@import "tailwindcss";` and `@theme` / CSS custom properties centralized in `src/App.css` rather than scattering raw hardcoded hex colors across components.
- **Studio-Dark Baseline:** Anchor surfaces on the studio-dark `#121316` canvas with clear elevation steps, high-contrast foreground text (`#f3f4f6` / WCAG AA contrast for timestamps, cue titles, and layer pills), and subtle borders that remain legible beside Pro Tools and Soundly windows.
- **Layer Pill Color Semantics:** Differentiate acoustic layers (`TRANSIENT / HIT`, `BODY / TEXTURE`, `LOW-END / IMPACT`) with consistent semantic badge tokens and legible contrast in both default and hover/active states.

---

## 3. Interaction, Audio Scrubber & Native Drag

- **Keyboard-First & Accessible Hit Targets:**
  - Support `Alt + Space` global focus to focus the Vibe Search input immediately.
  - Ensure interactive buttons, cue checkboxes, and query pills have comfortable click targets (at least `28–32px` compact utility height with full-area hit padding) and clear `:focus-visible` outlines.
- **Native Pro Tools Drag (`@crabnebula/tauri-plugin-drag`):**
  - HTML5 `draggable` cannot drop files into Pro Tools on Windows. Always bind native OS drag (`startDrag`) on the Media Prep export strip (`video_PT.mov` + `ref_48k.wav`), and provide clear visual drag affordance + disabled state while transcoding is in progress.
- **Transient Feedback:** Keep confirmation banners (`Toast`) non-blocking so users can rapidly click sequential Soundly pills without losing scroll position or interrupting WebAudio snippet loop playback.
