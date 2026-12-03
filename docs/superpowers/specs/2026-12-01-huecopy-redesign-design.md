# HueCopy Redesign and Rebrand — Design Spec

Date: 2026-12-01
Status: Historical — approved by user ("确定，执行") on 2026-12-01. This document
records the design intent at that date; it is **not** a description of the
shipping implementation. See "Current implementation notes" below.
Source designs: `docs/stitch_ui/` (4 screens), `docs/logo.png`, `docs/stitch_ui/huecopy_design_system.md`

## Current implementation notes (2026-12-03)

The shipping code is the authority. These are the differences that matter when
re-reading this spec:

- **Version.** The mockups showed `Studio 2.4`. The app now renders
  `Studio <version>` from the Vite-injected `__APP_VERSION__`, sourced from
  `package.json` (the single source of truth). `npm run sync:version` mirrors it
  into `tauri.conf.json`, `Cargo.toml`, the README badge and both lockfiles;
  `npm run check:parity` verifies they all agree.
- **Workspaces.** Four workspaces exist in `src/lib/workspaces.ts`
  (`studio`, `color`, `library`, `batch`) and the header exposes all four as
  tabs. 色轮与曲线精修 is also reachable from the Studio 色轮/曲线 button or the
  `C` shortcut, and `Escape` returns to Studio. `?` opens the in-app shortcut
  help panel.
- **File formats / color.** RAW, HEIC/HEIF, 16-bit TIFF and Display P3 are
  implemented, not "not implemented": see `crates/oc-core/src/image_io.rs`
  (ICC / EXIF / 16-bit tests) and `crates/oc-core/src/wic_decode.rs`. Export
  writes a 16-bit TIFF container and embeds sRGB or P3 ICC; the grading pipeline
  itself stays 8-bit. README's 色彩管理与文件格式 table is the current reference.
- **AI.** Matching and suggestions are local, deterministic rules
  (`crates/oc-core/src/suggest.rs`), not model inference.
- **Architecture.** `src/App.tsx` is a thin entry; state lives in
  `src/state/useAppController.ts` + `editorReducer`, and every native call goes
  through the `src/lib/backend.ts` adapter.

## Goal

Rebrand the app from OpenColorby to **HueCopy** (company **MaxxSpace**) and rebuild the
React UI so every primary screen follows the approved Stitch designs: colors,
typography, spacing, component shapes, and four workspaces. Preserve the existing Rust
color engine and P1 functionality. Add the color controls visible in the designs that
can be implemented truthfully.

## Brand

- Product name: HueCopy
- Company / publisher / copyright: MaxxSpace
- Identifier: `com.maxxspace.huecopy`
- Version shown in app (historical mockup): `Studio 2.4`; see the implementation
  notes above for the current, single-sourced version display.
- Logo: `docs/logo.png`, used for the window/NSIS icon, favicon, and 36px in-app mark.
- Data migration: on first launch copy `library.sqlite3` and `update.json` from
  `%APPDATA%\ai.opencolorby.desktop` when the new app-data directory is empty.

## Shell

- Frameless Tauri window with a 56px studio header.
- Header: logo, HueCopy, version pill, three workspace tabs
  (仿色工作台 / 预设配方库 / 批量导出), contextual global actions,
  window controls, and a drag region.
- Invisible 6px resize handles around the window using
  `startResizeDragging`; double-clicking the header toggles maximize.
- No bottom status bar. Update check, preview benchmark, and version details move
  into the version pill popover.

## Design tokens

Use the exact values from `huecopy_design_system.md` as CSS custom properties:
primary `#FFB4A3`, primary-container `#FF6B4A`, secondary `#4FDBCC`,
tertiary `#F9BC45`, background/surface `#101418`, surface container ladder
`#0B0E13 / #16191F / #1D2025 / #272A2F / #32353A`,
on-surface `#E1E2E9`, on-surface-variant `#A9ABB2`, outline-variant `#2E323A`.
Type: Afacad Flux headings, Instrument Sans body, Spline Sans Mono numeric
readouts, all self-hosted. Numeric values use `tabular-nums`.
Radii: 8px controls, 12px cards, 16px panels, full pills. Spacing on a 4/8px grid.

## Workspaces

### 1. 仿色工作台 (Studio)

Grid `272px / 1fr / 328px`.

- Left: 参考图色彩 DNA card with extracted 5-color palette, match state,
  quick presets from the Look library (or built-in adjustment presets when empty),
  and a 4-column project strip. Import/open controls live here and in the empty stage.
- Center: file name + dimensions, undo/redo, compare toggle, 色轮/曲线 entry,
  zoom readout; aspect-preserving WebGL preview with split divider and labels;
  bottom dock with engine status, reset, and 一键仿色.
- Right: live RGB histogram, tabs 仿色引擎 / 光影微调 / LUT 配方.
  - 仿色引擎: strength, skin protection, tone transfer, temperature, exposure, grain.
  - 光影微调: highlights, shadows, contrast, vibrance, saturation, clarity,
    plus HSL 8-band editor.
  - LUT 配方: export `.cube`, import `.cube`, save current recipe.
- No duplicate compare switch or export button. Compare appears once in the stage
  toolbar; export appears once in the header.

### 2. 色轮与曲线精修

Grid `1fr / 540px`; reuses the header and preview renderer.

- Left: preview with back-to-studio, reset, hold-to-compare; real-time luma
  waveform and vectorscope derived from rendered pixels.
- Right: three interactive Lift/Gamma/Gain wheels with luma sliders;
  interactive 5-point tone curve with RGB/R/G/B channels and S-curve/fade presets;
  HSL 8-band mixer; apply button returns to Studio.

### 3. 预设配方库

Grid `1fr / 328px`.

- Search, `.cube` import, save-current-recipe, album filter chips, responsive
  preset card grid from the SQLite Look library, with empty state.
- Detail inspector: large cover, editable name/album, strength, parameter summary,
  apply to studio, send to batch, export `.cube`, use current photo as cover, delete.
- Card swatches are derived from the stored adjustments; no fake images.

### 4. 批量仿色与导出

Grid `1fr / 340px`.

- Queue from the imported folder with real per-file progress/status.
- Right panel: master recipe, format JPG / PNG / TIFF (16-bit TIFF container is
  implemented in the shipping app), JPEG quality, include `.cube` (fixed LUT only), naming template `{name}_HueCopy`,
  output directory, count/size summary, start/cancel.
- Backend batch adds quality, naming template, JPG/PNG output, and optional
  recipe `.cube` for fixed mode.

## Color engine additions

Extend `Adjustments` in both Rust and TypeScript, keeping preview and export in sync:

- `grain` 0..1: deterministic per-pixel monochrome film grain after the LUT.
- `skinProtection` 0..1: attenuates LUT strength on skin-hue pixels.
- `tone` -1..1: filmic S-curve before the LUT.
- `wheels` 3 × `[x, y, luma]`: Lift/Gamma/Gain color offsets with luma masks.
- `curves` 4 × 5 points: master RGB then R/G/B piecewise-linear tone curves.

Order: clarity → exposure → temperature/tint → shadows/highlights → contrast →
wheels → tone → curves → HSL → vibrance → saturation → LUT (skin-protected) →
grain. GLSL preview and Rust export implement the same order. Curves are uploaded
as a 256×1 RGB lookup texture to WebGL. New fields use serde defaults so existing
Looks remain valid.

## Real vs unsupported

Implemented: local JPEG/PNG import, reference matching, LUT generation/import/export,
manual adjustments, HSL, clarity, grain, skin protection, tone transfer, color
wheels, tone curves, histograms/scopes, Looks, batch export, update check.

Not implemented and labeled truthfully (2026-12-01 scope; see the implementation
notes above — RAW / HEIC / TIFF 16-bit / Display P3 have since shipped):
- True AI inference (local rule-based suggestions are used instead).
- Cloud/remote processing.
- The illustrative ISO/f-stop/EXIF metadata in the mockups is not available for
  arbitrary imported images; show real dimensions/sRGB instead.

Native OS title bar is replaced by a custom frame; Windows still owns snap and
DPI behavior. Stitch's remote placeholder photos and 1024px min-height are design
artifacts and are not copied.

## Verification

- `cargo test --workspace` and `npm run build`.
- Browser demo at 1440×900 and 1280×800 for all four workspaces (the color
  workspace is reached via the `C` shortcut, not a header tab).
- Tauri release build; UIA/PrintWindow screenshots of default and minimum sizes.
- Golden path: import folder → pick reference → match → adjust → color tools →
  save Look → apply Look → batch export JPG/PNG → single export.
- Rebuild NSIS in place, verify product name, publisher MaxxSpace, icon, and cold start.
