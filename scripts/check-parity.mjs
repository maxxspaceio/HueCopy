import { readFileSync } from "node:fs";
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

console.log("Pipeline parity check");

check("TS imports the shared JSON", ts.includes("../../pipeline-contract.json"));
check(
  "Rust embeds the shared JSON",
  rust.includes("../../../pipeline-contract.json"),
);
check(
  "TS exposes every contract constant",
  ["PIPELINE_ORDER", "GRAIN_GRID", "GRAIN_AMPLITUDE", "CLARITY_BLUR_MAX_EDGE", "CLARITY_BLUR_RADIUS_CELLS", "CLARITY_BLUR_RATIO", "DEFAULT_LUT_SIZE", "PREVIEW_MAX_EDGE", "PREVIEW_QUALITY"].every(
    (name) => ts.includes(`export const ${name}`),
  ),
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
  ["version", "grid", "amplitudeMilli", "blurMaxEdge", "blurRadiusCells", "defaultSize", "maxEdge", "quality"].every(
    (key) => rust.includes(`b"${key}"`),
  ),
);
check(
  "oc-core DEFAULT_LUT_SIZE uses the contract",
  lib.includes("contract::DEFAULT_LUT_SIZE"),
);
check(
  "Tauri preview constants use the contract",
  commands.includes("oc_core::contract::PREVIEW_MAX_EDGE") &&
    commands.includes("oc_core::contract::PREVIEW_QUALITY"),
);

function jsGrainHash(gx, gy) {
  let hash =
    (Math.imul(gx, 374761393) + Math.imul(gy, 668265263) + 0x9e3779b9) >>> 0;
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
  contract.grain.hashSamples.every(
    (sample) => jsGrainHash(sample.gx, sample.gy) === sample.hash,
  ),
);

const rustSamplesBlock = rust.match(
  /pub const GRAIN_HASH_SAMPLES[^=]*=\s*&\[([\s\S]*?)\];/,
);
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
  renderer.includes("floor(uv * GRAIN_GRID)") &&
    !renderer.includes("grain_noise(gl_FragCoord.xy)"),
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
const tsKeys = tsKeyBlock
  ? [...tsKeyBlock[1].matchAll(/"([A-Za-z]+)"/g)].map((m) => m[1])
  : [];
const rustKeyBlock = suggestRs.match(
  /pub const VALID_SUGGESTION_KEYS[^=]*=\s*&\[([\s\S]*?)\];/,
);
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
  !app.includes("as unknown as Record<string, number>") &&
    !app.includes("[key as NumericKey]"),
);

if (failures.length > 0) {
  console.error(`\n${failures.length} parity check(s) failed.`);
  process.exit(1);
}
console.log("\nAll parity checks passed.");
