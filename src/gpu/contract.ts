import contract from "../../pipeline-contract.json";

/**
 * Shared color-pipeline constants for the WebGL2 preview.
 * The repository-root JSON is the single source of truth; the Rust export
 * reads the same file through `crates/oc-core/src/contract.rs`.
 */
export const PIPELINE_ORDER: readonly string[] = contract.pipelineOrder;
export const PIPELINE_VERSION: number = contract.version;

export const GRAIN_GRID: number = contract.grain.grid;
export const GRAIN_AMPLITUDE: number = contract.grain.amplitudeMilli / 1000;

export const CLARITY_BLUR_MAX_EDGE: number = contract.clarity.blurMaxEdge;
export const CLARITY_BLUR_RADIUS_CELLS: number = contract.clarity.blurRadiusCells;
export const CLARITY_BLUR_RATIO: number =
  CLARITY_BLUR_RADIUS_CELLS / CLARITY_BLUR_MAX_EDGE;
export const DEFAULT_LUT_SIZE: number = contract.lut.defaultSize;

export const PREVIEW_MAX_EDGE: number = contract.preview.maxEdge;
export const PREVIEW_QUALITY: number = contract.preview.quality;
