/**
 * Regression test for the black-window bug introduced by an over-strict CSP.
 *
 *   npm run test:csp
 *
 * Vite injects an inline React Refresh preamble into the dev HTML. Tauri
 * injects `csp` into dev as well unless `devCsp` is set, so a `script-src`
 * without 'unsafe-inline' blocks that preamble and React never mounts —
 * the window renders completely black.
 *
 * This test starts a real Vite dev server, injects the configured `devCsp`
 * as a CSP response header exactly like Tauri does, and asserts the app mounts.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const conf = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8"));
const security = conf.app?.security ?? {};
// CSP_STRICT=1 intentionally injects the *production* CSP into dev. This
// reproduces the original black-screen bug and is used to prove the check
// actually catches a regression (it must fail).
const devCsp = process.env.CSP_STRICT ? security.csp : (security.devCsp ?? security.csp);

if (!devCsp || typeof devCsp !== "object") {
  throw new Error("tauri.conf.json is missing app.security.devCsp");
}

const cspHeader = Object.entries(devCsp)
  .map(([directive, value]) => `${directive} ${value}`)
  .join("; ");

const server = await createServer({
  root,
  configFile: join(root, "vite.config.ts"),
  server: { host: "127.0.0.1", port: 0, strictPort: false },
});
await server.listen();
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

let browser;
let page;
let failures = 0;
const assert = (condition, message) => {
  if (condition) {
    console.log(`  ok   ${message}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${message}`);
  }
};

try {
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--no-sandbox",
    ],
  });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  let cspSeen = false;

  // Tauri injects its CSP as a <meta> tag into the HTML document. Fetch the
  // dev HTML once up-front and serve it with the CSP, letting every other
  // request hit the real Vite dev server directly (no route.fetch deadlock).
  const devHtml = await (await fetch(url)).text();
  const htmlWithCsp = devHtml.replace(
    "<head>",
    `<head>\n    <meta http-equiv="Content-Security-Policy" content="${cspHeader}" />`,
  );

  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") {
      return route.continue();
    }
    cspSeen = true;
    return route.fulfill({
      status: 200,
      contentType: "text/html; charset=utf-8",
      body: htmlWithCsp,
    });
  });

  // A cold Vite dev server must transform the whole module graph on first
  // request, which delays DOMContentLoaded. Wait for React to actually mount.
  await page.goto(url, { waitUntil: "commit", timeout: 30000 });
  await page.waitForSelector(".workspace-body", { timeout: 90000 }).catch(() => {});
  await page.waitForTimeout(800);

  const state = await page.evaluate(() => {
    const rootEl = document.getElementById("root");
    return {
      children: rootEl ? rootEl.childElementCount : -1,
      hasWorkspace: Boolean(document.querySelector(".workspace-body")),
      textLength: (document.body.innerText || "").trim().length,
    };
  });

  assert(cspSeen, "devCsp is injected as a CSP meta tag on the document");
  assert(state.children > 0, "React mounts under devCsp (#root has children)");
  assert(state.hasWorkspace, "the workspace shell renders instead of a black window");
  assert(state.textLength > 100, "the UI has visible text content");
  assert(
    !pageErrors.some((message) => message.includes("can't detect preamble")),
    "Vite's inline React Refresh preamble is not blocked",
  );
  assert(pageErrors.length === 0, `no uncaught page errors (${pageErrors.length})`);
  if (pageErrors.length) pageErrors.forEach((message) => console.log(`    ${message}`));
} finally {
  await page?.unrouteAll({ behavior: "ignoreErrors" });
  await browser?.close();
  await server.close();
}

if (failures > 0) {
  console.error(`\n${failures} dev CSP check(s) failed.`);
  process.exit(1);
}
console.log("\nDev CSP regression check passed.");
