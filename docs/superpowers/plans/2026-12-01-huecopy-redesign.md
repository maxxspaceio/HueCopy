# HueCopy Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans or
> superpowers:subagent-driven-development. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Rebuild the UI to the approved HueCopy Stitch designs and rebrand the app.

**Architecture:** Keep the Rust color/LUT engine. Extend the shared adjustment model,
then replace the single-page React shell with four workspaces sharing one header,
one preview renderer, one Look library, and one batch pipeline.

**Tech Stack:** Tauri 2, Rust, React 19, TypeScript, Vite 7, WebGL2, SQLite.

**Spec:** `docs/superpowers/specs/2026-12-01-huecopy-redesign-design.md`

## Global Constraints

- Product `HueCopy`, publisher `MaxxSpace`, identifier `com.maxxspace.huecopy`.
- Exact Stitch colors/typography/spacing; self-hosted fonts and Material Symbols.
- No duplicate export/compare controls.
- Preview must preserve aspect ratio for portrait images.
- Never write the local proxy token or any credential into project files.
- Close `OpenColorby.exe`/`HueCopy.exe` before overwriting release artifacts.
- Existing Looks must deserialize with new fields defaulted.

---

### Task 1: Brand, config, icons, data migration

**Files:** `package.json`, `index.html`, `src-tauri/tauri.conf.json`,
`src-tauri/capabilities/default.json`, `src-tauri/src/lib.rs`,
`src-tauri/icons/*`, `public/logo.png`, `public/favicon.png`.

- [ ] Set product/identifier/version/publisher/copyright in config.
- [ ] Frameless window, min 1120×720, window-control permissions, resize permissions.
- [ ] Generate icons from `docs/logo.png`; add in-app logo/favicon.
- [ ] Copy old app data (library.sqlite3, update.json, WAL/SHM) on first launch.
- [ ] Verify `cargo check` and icon files.

### Task 2: Adjustment model, preview shader, export pipeline

**Files:** `src/lib/api.ts`, `crates/oc-core/src/adjust.rs`,
`crates/oc-core/src/export.rs`, `src/gpu/PreviewRenderer.ts`.

- [ ] Add `grain`, `skinProtection`, `tone`, `wheels`, `curves`.
- [ ] Implement identical math in Rust and GLSL; curve lookup texture.
- [ ] Add CPU tests for curves, wheels, grain, skin protection.
- [ ] Run `cargo test --workspace`.

### Task 3: Design system and shell

**Files:** `src/styles.css`, `src/assets/fonts/*`, `src/components/AppHeader.tsx`,
`src/components/WindowFrame.tsx`, `src/components/ui/*`, `src/App.tsx`.

- [ ] Self-host Afacad Flux, Instrument Sans, Spline Sans Mono, Material Symbols.
- [ ] Tokens, typography, controls, sliders, tabs, cards, popovers.
- [ ] 56px header, workspace tabs, window drag/resize/controls, studio menu.
- [ ] Responsive 1440/1280/minimum layouts.
- [ ] `npm run build`.

### Task 4: Studio workspace

**Files:** `src/features/studio/*`, `src/components/Viewer.tsx`,
`src/lib/palette.ts`, `src/lib/presets.ts`.

- [ ] Reference DNA card with extracted palette and quick presets.
- [ ] Project strip + gallery modal.
- [ ] Stage toolbar, aspect-preserving preview, split, zoom readout.
- [ ] Right inspector tabs, histogram, all controls, LUT actions.
- [ ] Undo/redo and reset.
- [ ] Browser visual verification.

### Task 5: Color wheels and curves workspace

**Files:** `src/features/color/*`, `src/components/Scopes.tsx`.

- [ ] Lift/Gamma/Gain wheels writing `adjustments.wheels`.
- [ ] Interactive 5-point curves writing `adjustments.curves`.
- [ ] HSL mixer and real waveform/vectorscope data.
- [ ] Apply returns to studio without losing edits.
- [ ] Visual verification.

### Task 6: Preset library workspace

**Files:** `src/features/library/*`, reuse Look API.

- [ ] Search, album filters, `.cube` import, save-current.
- [ ] Cards from SQLite Looks with adjustment-derived swatches.
- [ ] Detail inspector: edit, apply, send to batch, export cube, cover, delete.
- [ ] Empty state and error handling.
- [ ] Visual verification.

### Task 7: Batch workspace and backend settings

**Files:** `src/features/batch/*`, `src-tauri/src/batch.rs`, `src/lib/api.ts`,
`src-tauri/src/wic_jpeg.rs`.

- [ ] Queue with per-file status and progress/cancel.
- [ ] Format JPG/PNG, quality, naming template, include cube (fixed),
      output picker, real count summary.
- [ ] Backend tests for naming/format/quality.
- [ ] Visual verification.

### Task 8: Verification, packaging, docs

- [ ] `cargo test --workspace`, `npm run build`, demo screenshots.
- [ ] Tauri release build; default + minimum-size screenshots.
- [ ] Golden path: import → reference → match → adjustments → tools → save → batch.
- [ ] Rebuild NSIS in place; verify name/publisher/icon/cold start.
- [ ] Update `REPORT.md` and commit.
