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

  // --- Rail layout regressions -------------------------------------------
  // Six quick presets must fill the left rail: a fixed 4-card grid left a
  // large blank band above the project strip.
  const leftLayout = await page.evaluate(() => {
    const rect = (el) => el.getBoundingClientRect();
    const left = document.querySelector(".rail-left");
    const cards = [...document.querySelectorAll(".quick-card")];
    const strip = document.querySelector(".project-strip");
    const last = cards.at(-1);
    return {
      cardCount: cards.length,
      gap: last ? Math.round(rect(strip).top - rect(last).bottom) : 9999,
      overflow: left.scrollHeight - left.clientHeight,
      minCardHeight: Math.min(...cards.map((card) => rect(card).height)),
    };
  });
  assert(leftLayout.cardCount === 6, "six quick presets fill the 2-column grid");
  assert(leftLayout.gap < 40, "no blank band above the project strip");
  assert(leftLayout.overflow <= 4, "left rail does not overflow vertically");
  assert(leftLayout.minCardHeight > 60, "preset cards keep a usable height");

  // The real suggestion generator is disabled in demo mode, so inject the
  // same chip DOM the generated state renders. A long list used to squeeze
  // `.inspector-tabs` to 0px and paint its panels over the footer.
  const rightLayout = await page.evaluate(() => {
    const panel = document.querySelector(".suggestion-panel");
    const list = document.createElement("div");
    list.className = "suggestion-list";
    for (let i = 0; i < 6; i++) {
      const chip = document.createElement("div");
      chip.className = "suggestion-chip";
      chip.innerHTML =
        '<div class="suggestion-chip-main"><span class="suggestion-key">曝光 +0.12</span></div>' +
        '<div class="suggestion-reason">整体亮度偏暗，建议适度提升曝光并保留高光细节。</div>';
      list.appendChild(chip);
    }
    panel.appendChild(list);
    const apply = document.createElement("button");
    apply.className = "btn btn-secondary btn-block";
    apply.textContent = "全部应用";
    panel.appendChild(apply);

    const rect = (el) => el.getBoundingClientRect();
    const tabs = document.querySelector(".inspector-tabs");
    const footer = document.querySelector(".inspector-footer");
    const tabPanel = document.querySelector(".tab-panel");
    const lastPanel = [...tabPanel.children].at(-1);
    const suggestion = document.querySelector(".suggestion-panel");
    const histogram = document.querySelector(".histogram-card");
    return {
      squeezed: tabs.scrollHeight > tabs.clientHeight + 2,
      footerOverlaps: rect(footer).top < rect(lastPanel).bottom - 1,
      suggestionOverlapsHistogram: rect(suggestion).bottom > rect(histogram).top + 1,
    };
  });
  assert(!rightLayout.squeezed, "a long suggestion list does not squeeze inspector tabs");
  assert(!rightLayout.footerOverlaps, "footer never overlaps inspector tab panels");
  assert(!rightLayout.suggestionOverlapsHistogram, "suggestion list never overlaps the histogram");

  // --- Recent-photos history ---------------------------------------------
  // Opening a photo must persist it, and the history must survive a reload.
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("huecopy.recent-photos.v1") ?? "[]"),
  );
  assert(stored.length >= 1, "opening a photo persists a recent-photos entry");

  await page.evaluate(() => {
    const key = "huecopy.recent-photos.v1";
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    list.unshift({
      path: "demo://second-photo.jpg",
      name: "second-photo.jpg",
      thumb: "data:image/gif;base64,R0lGODlhAQABAAAAACw=",
    });
    localStorage.setItem(key, JSON.stringify(list));
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector(".project-strip");
  const thumbs = await page.locator(".project-thumb:not(.project-add)").count();
  assert(thumbs === 2, `recent photos are restored after reload (${thumbs} thumbs)`);
  assert(
    (await page.locator(".project-strip .rail-heading .mono-sm").textContent())?.trim() === "2 张",
    "recent counter reflects the restored history",
  );
  await page.getByRole("button", { name: "清空记录" }).click();
  const cleared = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("huecopy.recent-photos.v1") ?? "[]"),
  );
  assert(cleared.length === 0, "clearing the history removes persisted records");
  assert(
    (await page.locator(".project-thumb:not(.project-add)").count()) === 0,
    "clearing the history empties the strip",
  );
  assert(
    (await page.locator(".project-empty").count()) === 1,
    "empty state explains the recent-photos module",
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
