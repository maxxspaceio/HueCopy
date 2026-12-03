/**
 * Single source of truth for the app version: `package.json`.
 *
 * Vite injects it as `__APP_VERSION__` at build time (see vite.config.ts).
 * This script mirrors it into the native/Rust/doc files that cannot read a
 * JavaScript constant, and refreshes both lockfiles. Run after bumping the
 * version: `npm run sync:version`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative) => readFileSync(join(root, relative), "utf8");
const write = (relative, text) => writeFileSync(join(root, relative), text);

const pkg = JSON.parse(read("package.json"));
const version = pkg.version;
if (!/^\d+\.\d+\.\d+(?:[-+][\w.]+)?$/.test(version)) {
  throw new Error(`package.json version is not semver: ${version}`);
}

const crlf = (text) => (text.includes("\r\n") ? "\r\n" : "\n");
const normalize = (text, newline) => (newline === "\r\n" ? text.replace(/\r?\n/g, "\r\n") : text);

function patch(relative, transform, label) {
  const before = read(relative);
  const newline = crlf(before);
  const after = normalize(transform(before.replace(/\r\n/g, "\n")), newline);
  if (after === before) {
    console.log(`  --   ${label} (already ${version})`);
    return;
  }
  write(relative, after);
  console.log(`  ok   ${label}`);
}

// Native shell config.
patch(
  "src-tauri/tauri.conf.json",
  (text) => text.replace(/("version"\s*:\s*")[^"]+(")/, `$1${version}$2`),
  "tauri.conf.json",
);

// Rust workspace package version (both crates use `version.workspace = true`).
patch(
  "Cargo.toml",
  (text) => text.replace(/(version\s*=\s*")[^"]+(")/, `$1${version}$2`),
  "Cargo.toml",
);

// README shields.io badge.
patch(
  "README.md",
  (text) =>
    text
      .replace(/badge\/version-v[\d.]+(-blue)/g, `badge/version-v${version}$1`)
      .replace(/alt="Version v[\d.]+"/g, `alt="Version v${version}"`),
  "README.md badge",
);

// npm lockfile: only the two root-package entries carry our version.
patch(
  "package-lock.json",
  (text) => {
    const lock = JSON.parse(text);
    lock.version = version;
    if (lock.packages?.[""]?.version) lock.packages[""].version = version;
    return `${JSON.stringify(lock, null, 2)}\n`;
  },
  "package-lock.json",
);

// Cargo lockfile: rewrite only our own crates' version lines.
patch(
  "Cargo.lock",
  (text) =>
    text.replace(
      /(\[\[package\]\]\r?\nname = "(?:huecopy|oc-core)"\r?\nversion = ")[^"]+(")/g,
      `$1${version}$2`,
    ),
  "Cargo.lock",
);

console.log(`\nVersion ${version} synced from package.json.`);
console.log("UI reads it via __APP_VERSION__; run `npm run check:parity` to verify.");
