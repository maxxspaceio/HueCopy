---
name: "HueCopy Studio"
description: "Dark-first, precision color-grading and AI color-matching desktop design system for HueCopy."
---

## Overview

**HueCopy Studio** is a modern, minimalist, dark-first desktop design system built for photography enthusiasts, content creators, and professional colorists. Inspired by the tactile precision of physical color-grading consoles and Colorby's intuitive reference-based color transfer, the interface recedes into calibrated deep-obsidian neutrals so that the user's photographs, color wheels, and tonal curves remain the unmistakable focal point.

The aesthetic balances **minimalism** (generous breathing room, crisp hairlines, zero visual clutter) with **technical precision** (tabular monospace readouts, live RGB/HSL histograms, and unmistakable active states). Coral-orange (`#FF6B4A`), amber-gold (`#F9BC45`), and studio-teal (`#4FDBCC`)—drawn directly from the HueCopy brand mark—are reserved strictly for primary actions, color-channel indicators, and active states.

## Colors

HueCopy operates exclusively in a calibrated **dark studio polarity** (`#101418` base surface) to prevent eye strain and ambient glare from skewing color perception. Surfaces step outward in subtle tonal layers from `surface-container-lowest` (`#0B0E13`) for image viewports to `surface-container-high` (`#272A2F`) for floating inspector controls.

- **Primary & Primary Container:** Coral-salmon (`#FFB4A3`) for high-contrast interactive text/icons, and vibrant coral (`#FF6B4A`) for primary CTAs such as "一键仿色" and "导出".
- **Secondary (Teal) & Tertiary (Amber):** Used for color-analysis channels, LUT recipe tags, and active comparison indicators.
- **Neutral Surfaces:** Calibrated cool-obsidian tones with low-contrast `outline-variant` hairlines (`#3A3E47`) that separate studio panels without heavy borders.

```yaml
colors:
  primary: "#FFB4A3"
  on-primary: "#630F00"
  primary-container: "#FF6B4A"
  on-primary-container: "#3D0600"
  secondary: "#4FDBCC"
  on-secondary: "#003732"
  secondary-container: "#005049"
  on-secondary-container: "#70F8E8"
  tertiary: "#F9BC45"
  on-tertiary: "#422D00"
  tertiary-container: "#5E4200"
  on-tertiary-container: "#FFDEA8"
  error: "#FFB4AB"
  on-error: "#690005"
  error-container: "#93000A"
  on-error-container: "#FFDAD6"
  success: "#24BFB1"
  on-success: "#00201D"
  warning: "#F9BC45"
  on-warning: "#271900"
  background: "#101418"
  on-background: "#E1E2E9"
  surface: "#101418"
  surface-dim: "#0B0E13"
  surface-bright: "#32353A"
  surface-container-lowest: "#0B0E13"
  surface-container-low: "#16191F"
  surface-container: "#1D2025"
  surface-container-high: "#272A2F"
  surface-container-highest: "#32353A"
  on-surface: "#E1E2E9"
  on-surface-variant: "#A9ABB2"
  outline: "#75777D"
  outline-variant: "#2E323A"
  inverse-surface: "#E1E2E9"
  inverse-on-surface: "#191C21"
  inverse-primary: "#AE3115"
```

## Typography

HueCopy pairs **Afacad Flux** for clean geometric headings, **Instrument Sans** for crisp UI labels and body copy, and **Spline Sans Mono** for all numeric readouts (exposure EV, HSL sliders, hex codes, LUT filenames, and batch progress). All numeric values use `tabular-nums` so slider scrubbing never causes layout jitter.

```yaml
typography:
  display-lg:
    fontFamily: "Afacad Flux"
    fontSize: 36px
    fontWeight: 600
    lineHeight: 44px
    letterSpacing: -0.5px
  display-lg-mobile:
    fontFamily: "Afacad Flux"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.25px
  headline-lg:
    fontFamily: "Afacad Flux"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 30px
    letterSpacing: -0.25px
  headline-md:
    fontFamily: "Afacad Flux"
    fontSize: 18px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0px
  title-md:
    fontFamily: "Instrument Sans"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  body-md:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Instrument Sans"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Instrument Sans"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0.1px
  label-sm:
    fontFamily: "Instrument Sans"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.2px
  mono-md:
    fontFamily: "Spline Sans Mono"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0px
  mono-sm:
    fontFamily: "Spline Sans Mono"
    fontSize: 11px
    fontWeight: 400
    lineHeight: 14px
    letterSpacing: 0px
```

## Layout & Spacing

The desktop application uses a **Full-Viewport Studio Shell** (`1280px+` target) built on a strict **4px / 8px** spacing grid:
- **Left Icon/Nav Rail (`64px`–`220px`)** or **Top Studio Header (`56px`)** for switching between the three core workspaces: 仿色工作台 (Studio), 预设配方库 (Presets), and 批量导出 (Batch).
- **Central Canvas (`surface-container-lowest`)** occupies the dominant area with generous dark padding around the active image, ensuring zero visual interference.
- **Inspector / Parameter Panels (`300px`–`340px`)** use compact `12px`–`16px` internal padding and `8px` vertical gaps between slider groups.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 24px
```

## Elevation & Depth

HueCopy relies on **tonal surface layering** paired with **1px low-contrast outlines** (`outline-variant`) rather than heavy drop shadows.
- **Viewport & Canvas (`surface-container-lowest`):** Sits deepest in the hierarchy so photographs pop naturally.
- **Sidebars & Inspector Panels (`surface-container-low`):** Gently separated from the main canvas by a crisp `1px` `outline-variant` hairline.
- **Interactive Cards & Controls (`surface-container` / `surface-container-high`):** Step up in brightness on hover and selection, with subtle `1px` rings in `primary` or `outline` when active.

## Shapes

The shape language mirrors the rounded-squircle geometry of the HueCopy app icon: friendly yet disciplined.
- **Buttons, Inputs & Chips:** `8px` (`DEFAULT`) or `9999px` (`full`) for pill toggles and filter chips.
- **Cards & Reference Thumbnails:** `12px` (`md`) for preset cards and reference image slots.
- **Large Panels & Modals:** `16px` (`lg`) for floating overlays and export summary panels.

```yaml
rounded:
  sm: 6px
  DEFAULT: 8px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Studio controls must feel instantaneous and zero-latency. Slider thumbs, toggle pills, and comparison splitters respond within `100ms` using `ease-out`, while panel transitions and modal overlays enter smoothly over `200ms`.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 200ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
  surface-exit:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.3, 0, 1, 1)
```

## Voice & Content Strategy

- **Tone of Voice:** Concise, accurate, and creator-friendly. Use authentic Chinese photography & color-grading terminology (仿色、参考图、目标图、LUT 配方、色温、色调、高光、阴影、胶片颗粒) paired with standard English abbreviations where natural (`RGB`, `HSL`, `LUT`, `.cube`, `RAW`, `EV`).
- **Action Labels:** Always use clear verb-object labels (`应用仿色`, `生成 LUT 配方`, `批量导出`, `重置参数`) rather than generic `确定` or `提交`.
- **Numbers & Units:** All numeric values (`+18`, `0.00 EV`, `85%`, `12 张`) use `tabular-nums` and `Spline Sans Mono`.

## Components

The tokens above are implemented as React + TypeScript components in
`src/components/`, with class names defined in `src/styles.css`. The
implementation is React + TypeScript, not standalone HTML reference files;
the canonical inventory is:

| Component | File | Notes |
|---|---|---|
| Buttons & icon buttons | `src/components/MaterialIcon.tsx`, `src/styles.css` | `.button-primary`, `.button-icon`, `.button-with-icon` |
| Cards & panels | `src/styles.css` | `.card-elevated`, `.card-action`, `.card-interactive`, `.card-interactive-2` |
| Sliders | `src/components/Slider.tsx`, `src/components/AdjustmentControls.tsx` | continuous / discrete sliders, HSL 8-band mixer |
| Tabs | `src/components/AppHeader.tsx` | three workspace tabs, version pill, global actions |
| Preview | `src/components/Viewer.tsx` | WebGL2 canvas, split compare, zoom, window resizers in `WindowResizers.tsx` |
| Color tools | `src/components/ColorWheel.tsx`, `src/components/CurveEditor.tsx` | Lift/Gamma/Gain wheels, 5-point master/RGB curves |
| Scopes | `src/components/Histogram.tsx`, `src/components/Scopes.tsx` | RGB histogram, luma waveform, vectorscope |
| Overlays | `src/components/GalleryModal.tsx`, `src/components/SaveLookDialog.tsx` | project gallery and save-Look dialogs |

The four workspaces live in `src/features/studio/`, `src/features/color/`,
`src/features/library/` and `src/features/batch/`. All CSS custom properties
and global styles are defined once in `src/styles.css`.
