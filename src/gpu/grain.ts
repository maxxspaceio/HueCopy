import { GRAIN_GRID } from "./contract";

/**
 * JavaScript mirror of the integer hash used by `grain_cell_noise` in GLSL and
 * `grain_noise_cell` in Rust. `scripts/check-parity.mjs` asserts all three
 * implementations agree on the golden samples in `pipeline-contract.json`.
 */
export function grainHash(gx: number, gy: number): number {
  let hash =
    (Math.imul(gx, 374761393) + Math.imul(gy, 668265263) + 0x9e3779b9) >>> 0;
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177) >>> 0;
  hash = (hash ^ (hash >>> 16)) >>> 0;
  return hash & 0xffff;
}

export function grainNoise(gx: number, gy: number): number {
  return grainHash(gx, gy) / 65535 - 0.5;
}

/** Maps normalized UV to the same grid cell the full-resolution export uses. */
export function grainCell(u: number, v: number): [number, number] {
  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  return [
    Math.floor(clamp(u) * GRAIN_GRID),
    Math.floor(clamp(v) * GRAIN_GRID),
  ];
}
