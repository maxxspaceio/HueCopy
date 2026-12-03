/**
 * End-to-end smoke test against the production build.
 *
 *   npm run build && npm run test:e2e
 *
 * Starts its own Vite preview server, so no background process is needed.
 * Browser resolution: CHROME_PATH env var, then a locally installed Edge /
 * Chrome, then Playwright's bundled Chromium (`npx playwright install chromium`).
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (!existsSync(join(root, "dist", "index.html"))) {
  throw new Error("dist/index.html is missing — run `npm run build` first.");
}

const server = await preview({
  root,
  preview: { host: "127.0.0.1", port: 4183, strictPort: false },
});
const url = server.resolvedUrls.local[0];

const candidates = [
  process.env.CHROME_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];
const executablePath = candidates.find((path) => path && existsSync(path));
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  headless: true,
  args: [
    "--use-gl=angle",
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--no-sandbox",
  ],
});

let failures = 0;
const assert = (condition, message) => {
  if (condition) {
    console.log(`  ok   ${message}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${message}`);
  }
};
const css = (page, selector, prop) =>
  page.$eval(selector, (el, key) => getComputedStyle(el)[key], prop);
// `visibility` is a discrete property with a 180ms fade-out transition.
const settle = (page) => page.waitForTimeout(260);
const toggle = (railId) => `.drawer-controls .drawer-toggle[aria-controls="${railId}"]`;

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".workspace-body", { timeout: 20000 });
  await page.evaluate(() => document.fonts.ready);

  // --- Icon subset -------------------------------------------------------
  assert(
    await page.evaluate(() => document.fonts.check('16px "Material Symbols Outlined"')),
    "icon subset font loads",
  );
  const brokenIcons = await page.$$eval(
    ".material-symbols-outlined",
    (elements) =>
      elements.filter((el) => {
        const size = parseFloat(getComputedStyle(el).fontSize) || 16;
        return el.getBoundingClientRect().width > size * 2.2;
      }).length,
  );
  assert(brokenIcons === 0, `icon ligatures render as glyphs (${brokenIcons} broken)`);

  // --- Viewer zoom -------------------------------------------------------
  // The app starts with no photo; load the built-in demo sample through the
  // same menu entry a user would click.
  await page.click("#header-menu-trigger");
  await page.getByRole("menuitem", { name: /打开照片/ }).click();
  await page.waitForSelector(".viewer-zoom-controls", { timeout: 20000 });
  const width = () => page.$eval(".canvas-shell", (el) => el.getBoundingClientRect().width);
  const zoomButtons = page.locator(".viewer-zoom-controls .zoom-btn");
  const fitWidth = await width();
  await zoomButtons.nth(1).click();
  const w100 = await width();
  await zoomButtons.nth(2).click();
  const w200 = await width();
  assert(fitWidth > 0 && w100 > 0, "zoom controls render a measurable canvas");
  assert(Math.abs(w200 / w100 - 2) < 0.02, "200% zoom is exactly twice 100%");
  assert(
    (await page.$eval(".zoom-readout", (el) => el.textContent)).includes("200"),
    "zoom readout reflects the active scale",
  );
  await zoomButtons.nth(0).click();
  assert(
    await page.$eval(".viewer-zoom-controls .zoom-btn", (el) => el.classList.contains("is-active")),
    "fit mode can be restored",
  );

  // --- Responsive drawers ------------------------------------------------
  await page.setViewportSize({ width: 1000, height: 720 });
  await settle(page);
  assert(
    (await css(page, ".drawer-controls", "display")) === "flex",
    "1120px: drawer controls visible",
  );
  assert(
    (await css(page, "#studio-rail-left", "visibility")) === "hidden",
    "1120px: left rail collapsed",
  );
  assert(
    (await css(page, "#studio-rail-right", "visibility")) === "hidden",
    "1120px: right rail collapsed",
  );

  await page.click(toggle("studio-rail-left"));
  assert((await css(page, "#studio-rail-left", "visibility")) === "visible", "left drawer opens");
  assert(
    (await page.getAttribute(toggle("studio-rail-left"), "aria-expanded")) === "true",
    "toggle reports aria-expanded=true",
  );
  await page.keyboard.press("Escape");
  await settle(page);
  assert(
    (await css(page, "#studio-rail-left", "visibility")) === "hidden",
    "Escape closes the drawer",
  );

  await page.click(toggle("studio-rail-right"));
  assert((await css(page, "#studio-rail-right", "visibility")) === "visible", "right drawer opens");
  await page.click(".drawer-scrim");
  await settle(page);
  assert(
    (await css(page, "#studio-rail-right", "visibility")) === "hidden",
    "scrim click closes the drawer",
  );

  await page.click(toggle("studio-rail-left"));
  await page.click("#studio-rail-left .drawer-close");
  await settle(page);
  assert(
    (await css(page, "#studio-rail-left", "visibility")) === "hidden",
    "in-rail close button works",
  );

  for (const [tab, rail] of [
    ["color", "color-rail"],
    ["library", "library-detail"],
    ["batch", "batch-settings"],
  ]) {
    await page.click(`#workspace-tab-${tab}`);
    await page.waitForSelector(`#${rail}`, { state: "attached" });
    assert((await css(page, `#${rail}`, "visibility")) === "hidden", `${tab}: rail collapsed`);
    await page.click(toggle(rail));
    assert((await css(page, `#${rail}`, "visibility")) === "visible", `${tab}: drawer opens`);
    await page.keyboard.press("Escape");
    await settle(page);
    assert((await css(page, `#${rail}`, "visibility")) === "hidden", `${tab}: Escape closes`);
  }

  // Escape must be consumed by the drawer, not the global shortcuts.
  await page.click("#workspace-tab-color");
  await page.click(toggle("color-rail"));
  await page.keyboard.press("Escape");
  assert(
    await page.$eval("#workspace-tab-color", (el) => el.classList.contains("is-active")),
    "Escape does not leak into the global shortcuts",
  );
  await page.click("#workspace-tab-studio");

  // --- Forced colors -----------------------------------------------------
  await page.emulateMedia({ forcedColors: "active" });
  const outlineToken = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--outline-variant").trim(),
  );
  assert(outlineToken === "CanvasText", "forced-colors tokens switch to system colors");
  await page.emulateMedia({ forcedColors: "none" });

  // --- Widening restores the static layout -------------------------------
  await page.click(toggle("studio-rail-left"));
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.waitForTimeout(250);
  assert(
    (await css(page, ".drawer-controls", "display")) === "none",
    "wide: drawer controls hidden",
  );
  assert((await css(page, "#studio-rail-left", "visibility")) === "visible", "wide: rails visible");
  assert(
    !(await page.$eval("#studio-rail-left", (el) => el.classList.contains("is-open"))),
    "wide: resize clears stale drawer state",
  );
  assert(
    (await css(page, "#studio-rail-left", "position")) === "static",
    "wide: rails are static again",
  );

  if (failures > 0) {
    console.error(`\n${failures} smoke assertion(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log("\nE2E SMOKE OK");
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
