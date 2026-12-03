import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(join(root, relative), "utf8");
const failures = [];

function check(name, condition, detail = "") {
  if (condition) {
    console.log(`  ok   ${name}`);
  } else {
    failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

const contract = JSON.parse(read("pipeline-contract.json"));
const ts = read("src/gpu/contract.ts");
const rust = read("crates/oc-core/src/contract.rs");
const lib = read("crates/oc-core/src/lib.rs");
const commands = read("src-tauri/src/commands.rs");
const renderer = read("src/gpu/PreviewRenderer.ts");
const adjust = read("crates/oc-core/src/adjust.rs");
const exportRs = read("crates/oc-core/src/export.rs");
const grainTs = read("src/gpu/grain.ts");
const keysTs = read("src/lib/adjustmentKeys.ts");
const api = read("src/lib/api.ts");
const app = read("src/App.tsx");
const suggestRs = read("crates/oc-core/src/suggest.rs");
const controller = read("src/state/useAppController.ts");
const backend = read("src/lib/backend.ts");
const sampleContext = read("src/state/SampleContext.tsx");
const shell = read("src/AppShell.tsx");
const studio = read("src/features/studio/StudioWorkspace.tsx");
const color = read("src/features/color/ColorWorkspace.tsx");
const tauriConf = JSON.parse(read("src-tauri/tauri.conf.json"));
const capabilities = JSON.parse(read("src-tauri/capabilities/default.json"));
const cacheRs = read("src-tauri/src/cache.rs");
const pkgJson = JSON.parse(read("package.json"));
const pkgLock = JSON.parse(read("package-lock.json"));
const cargoToml = read("Cargo.toml");
const cargoLock = read("Cargo.lock");
const readme = read("README.md");
const header = read("src/components/AppHeader.tsx");
const viteConfig = read("vite.config.ts");
const designSpec = read("docs/superpowers/specs/2026-12-01-huecopy-redesign-design.md");
const designSystem = read("docs/stitch_ui/huecopy_design_system.md");
const styles = read("src/styles.css");
const shortcutsTs = read("src/lib/shortcuts.ts");
const helpDialog = read("src/components/ShortcutHelpDialog.tsx");
const viewer = read("src/components/Viewer.tsx");
const workspaceDrawer = read("src/components/WorkspaceDrawer.tsx");
const library = read("src/features/library/LibraryWorkspace.tsx");
const batch = read("src/features/batch/BatchWorkspace.tsx");
const eslintConfig = read("eslint.config.js");
const prettierConfig = read(".prettierrc.json");
const ciWorkflow = read(".github/workflows/ci.yml");
const vitestConfig = read("vitest.config.ts");
const unitTests = read("tests/core.test.ts");
const smokeScript = read("scripts/smoke.mjs");
const subsetScript = read("scripts/subset-icons.py");
const iconManifest = JSON.parse(read("src/assets/fonts/icon-subset.json"));

const stripComments = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
const controllerCode = stripComments(controller);

console.log("Pipeline & architecture parity check");

check("TS imports the shared JSON", ts.includes("../../pipeline-contract.json"));
check("Rust embeds the shared JSON", rust.includes("../../../pipeline-contract.json"));
check(
  "TS exposes every contract constant",
  [
    "PIPELINE_ORDER",
    "GRAIN_GRID",
    "GRAIN_AMPLITUDE",
    "CLARITY_BLUR_MAX_EDGE",
    "CLARITY_BLUR_RADIUS_CELLS",
    "CLARITY_BLUR_RATIO",
    "DEFAULT_LUT_SIZE",
    "PREVIEW_MAX_EDGE",
    "PREVIEW_QUALITY",
  ].every((name) => ts.includes(`export const ${name}`)),
);

const rustOrderBlock = rust.match(/pub const PIPELINE_ORDER: &\[&str\] = &\[([\s\S]*?)\];/);
const rustOrder = rustOrderBlock
  ? [...rustOrderBlock[1].matchAll(/"([a-z]+)"/g)].map((match) => match[1])
  : [];
check(
  "Rust pipeline order matches JSON",
  JSON.stringify(rustOrder) === JSON.stringify(contract.pipelineOrder),
  `rust=[${rustOrder.join(",")}] json=[${contract.pipelineOrder.join(",")}]`,
);

check(
  "Rust numeric constants are read from JSON",
  [
    "version",
    "grid",
    "amplitudeMilli",
    "blurMaxEdge",
    "blurRadiusCells",
    "defaultSize",
    "maxEdge",
    "quality",
  ].every((key) => rust.includes(`b"${key}"`)),
);
check("oc-core DEFAULT_LUT_SIZE uses the contract", lib.includes("contract::DEFAULT_LUT_SIZE"));
check(
  "Tauri preview constants use the contract",
  commands.includes("oc_core::contract::PREVIEW_MAX_EDGE") &&
    commands.includes("oc_core::contract::PREVIEW_QUALITY"),
);

function jsGrainHash(gx, gy) {
  let hash = (Math.imul(gx, 374761393) + Math.imul(gy, 668265263) + 0x9e3779b9) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 0;
  hash = (hash ^ (hash >>> 16)) >>> 0;
  return hash & 0xffff;
}

check(
  "JS grain hash is wired to the shared contract",
  grainTs.includes("./contract") && grainTs.includes("Math.imul"),
);
check(
  "JS grain hash matches every golden sample",
  contract.grain.hashSamples.every((sample) => jsGrainHash(sample.gx, sample.gy) === sample.hash),
);

const rustSamplesBlock = rust.match(/pub const GRAIN_HASH_SAMPLES[^=]*=\s*&\[([\s\S]*?)\];/);
const rustSamples = rustSamplesBlock
  ? [...rustSamplesBlock[1].matchAll(/\((\d+),\s*(\d+),\s*(\d+)\)/g)].map((m) => ({
      gx: Number(m[1]),
      gy: Number(m[2]),
      hash: Number(m[3]),
    }))
  : [];
check(
  "Rust golden samples match JSON",
  JSON.stringify(rustSamples) === JSON.stringify(contract.grain.hashSamples),
  `rust=${JSON.stringify(rustSamples)}`,
);

check(
  "Rust grain derives cells from UV, not pixel indices",
  adjust.includes("pub fn apply_grain(rgb: [f32; 3], grain: f32, u: f32, v: f32)") &&
    adjust.includes("crate::contract::GRAIN_GRID"),
);
check(
  "Export passes normalized UV to grain",
  exportRs.includes("apply_grain(output, adjustments.grain, u, v)"),
);
check(
  "GLSL grain uses the normalized UV grid",
  renderer.includes("floor(uv * GRAIN_GRID)") && !renderer.includes("grain_noise(gl_FragCoord.xy)"),
);
check(
  "Split view shows the untouched original",
  renderer.includes("v_uv.x < u_split ? original : result"),
);
check(
  "Clarity radius comes from the contract on both sides",
  renderer.includes("CLARITY_BLUR_RATIO") && adjust.includes("clarity_blur_ratio()"),
);

const glslOrderLine = renderer.match(/\/\/ Pipeline order[^:]*:\s*([^\n]+)/);
const glslOrder = glslOrderLine ? glslOrderLine[1].trim().split(/\s+/) : [];
check(
  "GLSL pipeline order matches JSON",
  JSON.stringify(glslOrder) === JSON.stringify(contract.pipelineOrder),
  `glsl=[${glslOrder.join(",")}]`,
);

const tsKeyBlock = keysTs.match(/export const NUMERIC_KEYS[^=]*=\s*\[([\s\S]*?)\];/);
const tsKeys = tsKeyBlock ? [...tsKeyBlock[1].matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1]) : [];
const rustKeyBlock = suggestRs.match(/pub const VALID_SUGGESTION_KEYS[^=]*=\s*&\[([\s\S]*?)\];/);
const rustKeys = rustKeyBlock
  ? [...rustKeyBlock[1].matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1])
  : [];
check(
  "Suggestion key whitelists match across TS and Rust",
  JSON.stringify(tsKeys) === JSON.stringify(rustKeys) && tsKeys.length === 12,
  `ts=[${tsKeys.join(",")}] rust=[${rustKeys.join(",")}]`,
);
check(
  "ColorSuggestion.key is typed as NumericKey",
  api.includes("key: NumericKey") && keysTs.includes("isNumericKey"),
);
check(
  "Suggestions are validated at the IPC boundary",
  api.includes("result.filter((item) => isNumericKey(item.key))"),
);
check(
  "No unchecked string index into adjustments",
  !app.includes("as unknown as Record<string, number>") && !app.includes("[key as NumericKey]"),
);

// --- Backend adapter: environment detection must have exactly one home. ---
function sourceFiles(dir, acc = []) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const relative = `${dir}/${entry.name}`;
    if (entry.isDirectory()) sourceFiles(relative, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(relative);
  }
  return acc;
}

// api.ts only declares isTauri(); every real call site must be the adapter.
const isTauriCallers = sourceFiles("src").filter(
  (file) => !file.endsWith("src/lib/api.ts") && /\bisTauri\s*\(/.test(read(file)),
);
check(
  "Runtime detection lives only in the backend adapter",
  isTauriCallers.length === 1 && isTauriCallers[0] === "src/lib/backend.ts",
  `callers=[${isTauriCallers.join(",")}]`,
);
check(
  "Both backend implementations satisfy the interface",
  backend.includes("class TauriBackend implements HueCopyBackend") &&
    backend.includes("class DemoBackend implements HueCopyBackend") &&
    backend.includes("new TauriBackend() : new DemoBackend()"),
);
check(
  "Controller talks only to the backend adapter",
  controller.includes("getBackend()") &&
    controller.includes("DemoUnsupportedError") &&
    controller.includes("backend.startBatch(") &&
    controller.includes("backend.exportPhoto(") &&
    controller.includes("backend.match("),
);
// Strip comments so explanatory prose cannot trip the branch detector.
check(
  "No demo capability branches remain in the controller",
  !/\bif\s*\(\s*demo\s*\)/.test(controllerCode) &&
    !controllerCode.includes("isTauri(") &&
    !controllerCode.includes("makeDemoTarget") &&
    !controllerCode.includes("demoMatchDelay"),
);

// --- Sampling & shortcuts: no periodic setState, no listener churn. ---
check(
  "No periodic pixel polling remains",
  !controllerCode.includes("setInterval") &&
    !controllerCode.includes("samplePixels") &&
    !stripComments(sampleContext).includes("setInterval"),
);
check(
  "One bounded sampler lives in its own context",
  sampleContext.includes("requestAnimationFrame") &&
    sampleContext.includes("SETTLE_MS") &&
    shell.includes("SampleProvider") &&
    !controllerCode.includes("setSample"),
);
check(
  "Keyboard shortcuts register once with a ref snapshot",
  controllerCode.includes("shortcutsRef.current = shortcuts") &&
    /addEventListener\("keydown"[\s\S]{0,3000}?\n {2}\}, \[\]\);/.test(controllerCode),
);
check(
  "Workspaces read the pixel sample through its own context",
  studio.includes("usePixelSample()") &&
    color.includes("usePixelSample()") &&
    !studio.includes("sample: ImageData | null") &&
    !color.includes("sample: ImageData | null"),
);

// --- Native security: CSP, allowlist, bounded caches. ---
const csp = tauriConf.app?.security?.csp;
check(
  "Tauri CSP is enabled with an explicit directive set",
  csp &&
    typeof csp === "object" &&
    ["default-src", "connect-src", "script-src", "style-src", "img-src", "object-src"].every(
      (key) => typeof csp[key] === "string",
    ) &&
    csp["connect-src"].includes("ipc:") &&
    csp["connect-src"].includes("http://ipc.localhost"),
);
check(
  "Capabilities stay an explicit allowlist",
  Array.isArray(capabilities.permissions) &&
    capabilities.permissions.length > 0 &&
    capabilities.windows?.length === 1 &&
    !capabilities.permissions.some((permission) => permission.includes("*")),
);
check(
  "StatsCache is bounded with LRU eviction",
  cacheRs.includes("const STATS_CACHE_CAPACITY") &&
    cacheRs.includes("pop_front()") &&
    cacheRs.includes("push_back(") &&
    !cacheRs.includes("HashMap<PathBuf, CachedStats>"),
);

// --- Version single source + documentation accuracy. ---
const version = pkgJson.version;
const escapedVersion = version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ownCrateVersions = [
  ...cargoLock.matchAll(
    /\[\[package\]\]\r?\nname = "(?:huecopy|oc-core)"\r?\nversion = "([^"]+)"/g,
  ),
].map((match) => match[1]);
check(
  "package.json is the single version source",
  tauriConf.version === version &&
    new RegExp(`version\\s*=\\s*"${escapedVersion}"`).test(cargoToml) &&
    pkgLock.version === version &&
    pkgLock.packages?.[""]?.version === version &&
    ownCrateVersions.length === 2 &&
    ownCrateVersions.every((item) => item === version) &&
    readme.includes(`version-v${version}-blue`) &&
    readme.includes(`alt="Version v${version}"`) &&
    viteConfig.includes("__APP_VERSION__: JSON.stringify(pkg.version)") &&
    Boolean(pkgJson.scripts?.["sync:version"]),
  `version=${version} cargoLock=[${ownCrateVersions.join(",")}]`,
);
check(
  "UI version text reads the injected __APP_VERSION__",
  header.includes("Studio {__APP_VERSION__}") &&
    shell.includes("HueCopy ${__APP_VERSION__}") &&
    !header.includes("Studio 0.0.1") &&
    !shell.includes("HueCopy 0.0.1"),
);
check(
  "Redesign spec is historical and no longer asserts stale capabilities",
  designSpec.includes("Status: Historical") &&
    designSpec.includes("Current implementation notes") &&
    !designSpec.includes("Version shown in app: `Studio 2.4`") &&
    !designSpec.includes("TIFF 16-bit disabled and labeled") &&
    !designSpec.includes("- RAW decoding, TIFF 16-bit, Display P3, true AI inference."),
);
check(
  "Design system lists real components instead of sticker sheets",
  !designSystem.includes("@components/") &&
    !designSystem.includes("sticker sheet") &&
    designSystem.includes("src/components/Slider.tsx") &&
    designSystem.includes("src/components/Viewer.tsx"),
);

// --- Accessibility: focus, motion, text selection, keyboard navigation. ---
check(
  "Focus ring, reduced-motion and selectable text are in the stylesheet",
  /:focus-visible/.test(styles) &&
    styles.includes("prefers-reduced-motion: reduce") &&
    styles.includes("animation-duration: 0.01ms !important") &&
    styles.includes("user-select: auto") &&
    styles.indexOf("user-select: auto") > styles.indexOf("user-select: none"),
);
check(
  "Workspace tabs use roving tabindex and arrow-key navigation",
  header.includes('role="tablist"') &&
    header.includes('aria-controls="workspace-panel"') &&
    header.includes("tabIndex={workspace === item.id ? 0 : -1}") &&
    header.includes("onTablistKeyDown") &&
    shell.includes('id="workspace-panel"') &&
    shell.includes('role="tabpanel"') &&
    shell.includes("aria-labelledby={`workspace-tab-${workspace}`}"),
);
check(
  "Overflow menu has arrow navigation, focus trap and aria association",
  header.includes('aria-haspopup="menu"') &&
    header.includes('role="menu"') &&
    header.includes("onMenuKeyDown") &&
    header.includes('case "Tab":') &&
    header.includes("focusTriggerOnCloseRef") &&
    header.includes('aria-labelledby="header-menu-trigger"'),
);

// --- Color tab + in-app shortcut help. ---
check(
  "Header exposes four workspace tabs including the color workspace",
  (header.match(/id: "(?:studio|library|batch|color)"/g) ?? []).length === 4 &&
    header.includes('id: "color"') &&
    color.includes("onBack") &&
    color.includes("返回工作台"),
);
check(
  "Shortcut help opens with ? or the menu and owns its own keys",
  controllerCode.includes('event.key === "?"') &&
    controllerCode.includes("s.setHelpOpen(true)") &&
    controllerCode.includes("if (s.helpOpen) return;") &&
    header.includes("onShowShortcutHelp") &&
    shell.includes("ShortcutHelpDialog") &&
    helpDialog.includes("SHORTCUTS") &&
    styles.includes(".shortcut-table"),
);
const shortcutSection = readme.split("## 快捷键")[1]?.split("\n## ")[0] ?? "";
const readmeActions = [...shortcutSection.matchAll(/^\|[^|]+\|\s*([^|]+?)\s*\|$/gm)]
  .map((match) => match[1].trim())
  .filter((action) => action && action !== "操作" && !action.startsWith("---"));
const shortcutActions = [...shortcutsTs.matchAll(/action: "([^"]+)"/g)].map((match) => match[1]);
check(
  "Shortcut help data mirrors the README table",
  readmeActions.length === shortcutActions.length &&
    readmeActions.length === 14 &&
    shortcutActions.every((action) => readmeActions.includes(action)),
  `readme=${readmeActions.length} ts=${shortcutActions.length}`,
);

// --- Viewer zoom & pan. ---
const fitBlock = stripComments(viewer).match(/const fitScale =[\s\S]*?: null;/)?.[0] ?? "";
check(
  "Viewer offers fit / 100% / 200% zoom with drag panning and a live readout",
  viewer.includes('export type ZoomMode = "fit" | "100" | "200"') &&
    viewer.includes("setZoomMode") &&
    viewer.includes("maxPanX") &&
    viewer.includes("panningRef") &&
    viewer.includes("zoom-readout") &&
    fitBlock.length > 0 &&
    !/\b1\s*,/.test(fitBlock) &&
    styles.includes(".viewer-zoom-controls") &&
    styles.includes("overflow: hidden") &&
    studio.includes("onZoomChange"),
);

// --- Responsive drawers & forced colors. ---
check(
  "Every workspace exposes its collapsed rails through the shared drawer",
  [studio, color, library, batch].every(
    (source) =>
      source.includes("useWorkspaceDrawer()") &&
      source.includes("DrawerControls") &&
      source.includes("DrawerToggle") &&
      source.includes("DrawerScrim") &&
      source.includes("DrawerCloseButton") &&
      source.includes("drawer-host") &&
      source.includes("drawer-rail") &&
      source.includes("drawer.toggleRail") &&
      source.includes("drawer.closeRail"),
  ),
);
check(
  "Drawer state owns Escape, viewport reset and aria associations",
  workspaceDrawer.includes('event.key !== "Escape"') &&
    workspaceDrawer.includes("matchMedia(WIDE_QUERY)") &&
    workspaceDrawer.includes("event.stopPropagation()") &&
    workspaceDrawer.includes("aria-expanded={open}") &&
    workspaceDrawer.includes("aria-controls={railId}") &&
    workspaceDrawer.includes('addEventListener("keydown", onKeyDown, true)'),
);
const drawerMedia =
  styles.split("@media (max-width: 1120px)")[1]?.split("@media (max-width: 900px)")[0] ?? "";
check(
  "The 1120px breakpoint collapses all four grids and their side rails",
  [".studio-grid", ".color-grid", ".library-grid-layout", ".batch-grid-layout"].every((name) =>
    drawerMedia.includes(name),
  ) &&
    [".rail-left", ".rail-right", ".color-rail", ".library-detail", ".batch-settings"].every(
      (name) => drawerMedia.includes(name),
    ) &&
    drawerMedia.includes(".drawer-rail.is-open") &&
    drawerMedia.includes(".drawer-scrim.is-open"),
);
check(
  "A 900px breakpoint keeps the compact layout usable",
  styles.includes("@media (max-width: 900px)") &&
    styles.includes("flex-wrap: wrap") &&
    styles.includes(".brand-name"),
);
check(
  "Forced-colors mode preserves boundaries, states and real image colors",
  styles.includes("@media (forced-colors: active)") &&
    styles.includes("CanvasText") &&
    styles.includes("forced-color-adjust: none") &&
    styles.includes("outline: 2px solid Highlight") &&
    styles.includes("canvas") &&
    styles.includes("img"),
);

// --- Engineering tooling. ---
check(
  "Lint, format, unit, E2E and icon-subset scripts are wired into package.json",
  ["lint", "format", "format:check", "test", "test:e2e", "subset:icons"].every(
    (name) => typeof pkgJson.scripts[name] === "string",
  ) &&
    pkgJson.devDependencies.eslint &&
    pkgJson.devDependencies.prettier &&
    pkgJson.devDependencies.vitest,
);
check(
  "ESLint and Prettier configs exist with TypeScript-aware rules",
  eslintConfig.includes("typescript-eslint") &&
    eslintConfig.includes("@typescript-eslint/no-unused-vars") &&
    prettierConfig.includes('"endOfLine": "auto"'),
);
check(
  "Vitest covers the shared contract with real unit tests",
  vitestConfig.includes("tests/**/*.test.ts") &&
    (unitTests.match(/\bit\(/g) ?? []).length >= 10 &&
    unitTests.includes("hashSamples") &&
    unitTests.includes("pipelineOrder"),
);
check(
  "CI runs lint, unit tests, parity, build, E2E smoke and cargo test",
  [
    "npm run lint",
    "npm run test",
    "npm run check:parity",
    "npm run build",
    "npm run test:e2e",
    "cargo test -p oc-core --lib",
  ].every((command) => ciWorkflow.includes(command)),
);
check(
  "E2E smoke drives the production build through its own preview server",
  smokeScript.includes('from "vite"') &&
    smokeScript.includes("preview(") &&
    smokeScript.includes("playwright-core") &&
    smokeScript.includes("document.fonts.check"),
);
check(
  "Material Symbols is a regenerable WOFF2 subset with no unresolved icons",
  styles.includes("material-symbols-outlined.woff2") &&
    styles.includes("font-display: swap") &&
    !styles.includes("material-symbols-outlined.ttf") &&
    subsetScript.includes("layout_closure = False") &&
    iconManifest.missingIcons.length === 0 &&
    iconManifest.subsetBytes < iconManifest.sourceBytes * 0.1,
);

// --- Dev CSP: the black-window regression guard. ---
// Tauri injects `csp` into dev when `devCsp` is absent. Vite's inline React
// Refresh preamble is then blocked and React never mounts, so the window is
// completely black. Dev must allow inline scripts; production must stay strict.
const devCsp = tauriConf.app?.security?.devCsp;
const devCspScript = read("scripts/check-dev-csp.mjs");
check(
  "Dev CSP allows Vite's inline preamble while production CSP stays strict",
  devCsp &&
    typeof devCsp === "object" &&
    devCsp["script-src"].includes("'unsafe-inline'") &&
    devCsp["connect-src"].includes("ws://127.0.0.1:1420") &&
    !csp["script-src"].includes("'unsafe-inline'") &&
    csp["default-src"].includes("ipc:"),
);
check(
  "A browser test reproduces and guards the dev CSP black-screen regression",
  devCspScript.includes("can't detect preamble") &&
    devCspScript.includes("CSP_STRICT") &&
    devCspScript.includes("createServer") &&
    typeof pkgJson.scripts["test:csp"] === "string" &&
    ciWorkflow.includes("npm run test:csp"),
);

// --- Startup window: fit and center inside the monitor work area. ---
// `center: true` alone uses the full screen, so on laptops the bottom edge can
// land under the taskbar. The setup hook clamps to the work area at runtime.
const mainWindow = (tauriConf.app?.windows ?? []).find((w) => w.label === "main");
const tauriLib = read("src-tauri/src/lib.rs");
check(
  "Startup window is sized and centered inside the monitor work area",
  mainWindow &&
    mainWindow.center === true &&
    mainWindow.width === 1280 &&
    mainWindow.height === 800 &&
    tauriLib.includes("center_main_window_in_work_area(app)") &&
    tauriLib.includes("monitor.work_area()") &&
    tauriLib.includes("startup_window_rect") &&
    tauriLib.includes("small_work_area_clamps_height_and_stays_inside"),
);

// --- Studio rail layout: no blank band, no squeezed/overlapping panels. ---
check(
  "Six quick presets and non-shrinking rails keep the studio layout intact",
  [
    "neon-night",
    "portra-400",
    "classic-neg",
    "cinestill-800t",
    "matte-nordic",
    "airy-daylight",
  ].every((id) => studio.includes(`"${id}"`)) &&
    styles.includes("grid-template-rows: repeat(3, minmax(0, 1fr))") &&
    styles.includes(".rail > * {") &&
    styles.includes("flex-shrink: 0") &&
    styles.includes("flex: 1 0 auto") &&
    smokeScript.includes("footer never overlaps inspector tab panels") &&
    smokeScript.includes("six quick presets fill the 2-column grid"),
);

// --- Recent-photos history: accumulate, persist, restore, clear. ---
const recentPhotos = read("src/lib/recentPhotos.ts");
check(
  "Recent-photos history accumulates and persists instead of being overwritten",
  recentPhotos.includes("MAX_RECENT_PHOTOS") &&
    recentPhotos.includes("readRecentPhotos") &&
    recentPhotos.includes("writeRecentPhotos") &&
    controller.includes("useState<GalleryPhoto[]>(readRecentPhotos)") &&
    controller.includes("mergeRecentPhotos(current, opened.gallery)") &&
    controller.includes("mergeRecentPhotos(current, result.photos)") &&
    controller.includes("clearRecentPhotos") &&
    studio.includes("最近打开") &&
    studio.includes("清空记录") &&
    smokeScript.includes("recent photos are restored after reload") &&
    smokeScript.includes("clearing the history removes persisted records"),
);

if (failures.length > 0) {
  console.error(`\n${failures.length} parity check(s) failed.`);
  process.exit(1);
}
console.log("\nAll parity checks passed.");
