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

console.log("Pipeline parity check");

check("TS imports the shared JSON", ts.includes("../../pipeline-contract.json"));
check(
  "Rust embeds the shared JSON",
  rust.includes("../../../pipeline-contract.json"),
);
check(
  "TS exposes every contract constant",
  ["PIPELINE_ORDER", "GRAIN_GRID", "GRAIN_AMPLITUDE", "CLARITY_BLUR_MAX_EDGE", "DEFAULT_LUT_SIZE", "PREVIEW_MAX_EDGE", "PREVIEW_QUALITY"].every(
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
  ["version", "grid", "amplitudeMilli", "blurMaxEdge", "defaultSize", "maxEdge", "quality"].every(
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

if (failures.length > 0) {
  console.error(`\n${failures.length} parity check(s) failed.`);
  process.exit(1);
}
console.log("\nAll parity checks passed.");
