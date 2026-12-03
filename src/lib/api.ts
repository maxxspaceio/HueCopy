import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";
import { isNumericKey } from "./adjustmentKeys";
import type { NumericKey } from "./adjustmentKeys";

export interface Adjustments {
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  temperature: number;
  tint: number;
  vibrance: number;
  saturation: number;
  /** Eight bands (red, orange, yellow, green, cyan, blue, purple, magenta). */
  hsl: Array<[number, number, number]>;
  clarity: number;
  grain: number;
  skinProtection: number;
  tone: number;
  /** Lift / Gamma / Gain, each `[x, y, luma]`. */
  wheels: Array<[number, number, number]>;
  /** Master, red, green, blue; five y values each. */
  curves: Array<[number, number, number, number, number]>;
}

/** One local-rule adjustment suggestion from `suggest_adjustments`. */
export interface ColorSuggestion {
  /** A numeric slider key, validated at the IPC boundary. */
  key: NumericKey;
  value: number;
  /** Display value, e.g. `+0.35 EV` or `+18%`. */
  label: string;
  /** Short direction, e.g. `提亮` / `偏暖`. */
  direction: string;
  /** One-line explanation grounded in the measured statistic. */
  reason: string;
}

export const LINEAR_CURVE: [number, number, number, number, number] = [0, 0.25, 0.5, 0.75, 1];

export function emptyAdjustments(): Adjustments {
  return {
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    temperature: 0,
    tint: 0,
    vibrance: 0,
    saturation: 0,
    hsl: Array.from({ length: 8 }, () => [0, 0, 0] as [number, number, number]),
    clarity: 0,
    grain: 0,
    skinProtection: 0,
    tone: 0,
    wheels: Array.from({ length: 3 }, () => [0, 0, 0] as [number, number, number]),
    curves: Array.from(
      { length: 4 },
      () => [...LINEAR_CURVE] as [number, number, number, number, number],
    ),
  };
}

export const DEFAULT_ADJUSTMENTS: Adjustments = emptyAdjustments();

export interface ExifMetadata {
  cameraMake?: string;
  cameraModel?: string;
  lensModel?: string;
  capturedAt?: string;
  iso?: number;
  aperture?: number;
  shutterSpeed?: number;
  focalLength?: number;
  orientation?: number;
}

export interface ImportedImage {
  path: string;
  width: number;
  height: number;
  preview: string;
  previewWidth: number;
  previewHeight: number;
  elapsedMs: number;
  sourceColorSpace?: string;
  hasIccProfile?: boolean;
  exif?: ExifMetadata;
}

export interface MatchResult {
  lutB64: string;
  lutSize: number;
  elapsedMs: number;
  refStats: string;
}

export interface ExportPhotoResult {
  outputPath: string;
  width: number;
  height: number;
  bytes: number;
  elapsedMs: number;
}

export interface ExportCubeResult {
  outputPath: string;
  bytes: number;
  elapsedMs: number;
}

export interface GalleryPhoto {
  path: string;
  name: string;
  thumb: string;
}

export interface GalleryImportResult {
  photos: GalleryPhoto[];
  failed: number;
}

export interface GalleryProgress {
  done: number;
  total: number;
  name: string;
}

export interface LookItem {
  id: string;
  name: string;
  refPath: string;
  refStats: string;
  cover: string | null;
  album: string;
  strength: number;
  adjustments: Adjustments;
  createdAt: number;
  updatedAt: number;
}

export type BatchMode = "adaptive" | "fixed";

export type ExportFormat = "jpg" | "png" | "tiff";
export type OutputColorSpace = "srgb" | "display-p3";

export interface BatchProgress {
  done: number;
  total: number;
  path: string;
  name: string;
  ok: boolean;
  error: string | null;
}

export interface BatchFailure {
  path: string;
  error: string;
}

export interface BatchExportResult {
  exported: number;
  failed: number;
  canceled: boolean;
  outputDir: string;
  elapsedMs: number;
  errors: BatchFailure[];
}

export interface CubeImport {
  lutB64: string;
  lutSize: number;
  elapsedMs: number;
}

export interface UpdateStatus {
  configured: boolean;
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  notes: string | null;
  url: string | null;
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function decodeLut(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function encodeLut(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function pickImagePath(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: false,
    title: "选择图片",
    filters: [
      {
        name: "图片",
        extensions: [
          "jpg",
          "jpeg",
          "png",
          "webp",
          "tif",
          "tiff",
          "heic",
          "heif",
          "raw",
          "dng",
          "cr2",
          "cr3",
          "nef",
          "arw",
          "raf",
          "orf",
          "rw2",
        ],
      },
    ],
  });
  if (Array.isArray(selected)) return selected[0] ?? null;
  return selected;
}

export async function pickFolder(title: string, defaultPath?: string): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: true,
    title,
    defaultPath,
  });
  if (Array.isArray(selected)) return selected[0] ?? null;
  return selected;
}

export async function pickSavePath(
  defaultPath: string,
  filterName: string,
  extension: string,
): Promise<string | null> {
  return save({
    defaultPath,
    title: "导出",
    filters: [{ name: filterName, extensions: [extension] }],
  });
}

export async function pickCubePath(): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: false,
    title: "导入 3D LUT",
    filters: [{ name: "3D LUT", extensions: ["cube"] }],
  });
  if (Array.isArray(selected)) return selected[0] ?? null;
  return selected;
}

export async function importCube(path: string): Promise<CubeImport> {
  return invoke<CubeImport>("import_cube", { path });
}

export async function importImage(path: string): Promise<ImportedImage> {
  return invoke<ImportedImage>("import_image", { path });
}

export async function matchColors(
  referencePath: string,
  targetPath: string,
  lutSize = 33,
): Promise<MatchResult> {
  return invoke<MatchResult>("match_colors", {
    referencePath,
    targetPath,
    lutSize,
  });
}

export async function exportPhoto(request: {
  photoPath: string;
  outputPath: string;
  lutB64: string;
  lutSize: number;
  strength: number;
  quality?: number;
  format?: ExportFormat;
  colorSpace?: OutputColorSpace;
  bitDepth?: 8 | 16;
  adjustments: Adjustments;
}): Promise<ExportPhotoResult> {
  return invoke<ExportPhotoResult>("export_photo", { request });
}

export async function exportCube(request: {
  outputPath: string;
  lutB64: string;
  lutSize: number;
}): Promise<ExportCubeResult> {
  return invoke<ExportCubeResult>("export_cube", { request });
}

export async function exportRecipeCube(request: {
  outputPath: string;
  adjustments: Adjustments;
}): Promise<{ outputPath: string; bytes: number }> {
  return invoke("export_recipe_cube", request);
}

export async function importFolder(folder: string): Promise<GalleryImportResult> {
  return invoke<GalleryImportResult>("import_folder", { folder });
}

export async function matchWithStats(
  targetPath: string,
  refStats: string,
  lutSize = 33,
): Promise<MatchResult> {
  return invoke<MatchResult>("match_with_stats", {
    targetPath,
    refStats,
    lutSize,
  });
}

export async function suggestAdjustments(imagePath: string): Promise<ColorSuggestion[]> {
  const result = await invoke<ColorSuggestion[]>("suggest_adjustments", { imagePath });
  // IPC payloads are untyped at runtime. Drop unknown keys before they can be
  // written into the adjustments object.
  return result.filter((item) => isNumericKey(item.key));
}

export async function listLooks(): Promise<LookItem[]> {
  return invoke<LookItem[]>("list_looks");
}

export async function saveLook(request: {
  name: string;
  refPath: string;
  refStats: string;
  cover: string | null;
  album?: string;
  strength: number;
  adjustments: Adjustments;
}): Promise<LookItem> {
  return invoke<LookItem>("save_look", { request });
}

export async function setLookAlbum(id: string, album: string): Promise<LookItem> {
  return invoke<LookItem>("set_look_album", { id, album });
}

export async function setLookCover(id: string, cover: string | null): Promise<LookItem> {
  return invoke<LookItem>("set_look_cover", { id, cover });
}

export async function renameLook(id: string, name: string): Promise<LookItem> {
  return invoke<LookItem>("rename_look", { id, name });
}

export async function deleteLook(id: string): Promise<void> {
  return invoke<void>("delete_look", { id });
}

export async function pickOclookPaths(): Promise<string[]> {
  const selected = await open({
    multiple: true,
    directory: false,
    title: "导入 .oclook",
    filters: [{ name: "HueCopy Look", extensions: ["oclook"] }],
  });
  if (Array.isArray(selected)) {
    return selected.filter((path): path is string => typeof path === "string");
  }
  return selected ? [selected] : [];
}

export async function pickSaveOclookPath(defaultName: string): Promise<string | null> {
  return save({
    defaultPath: defaultName,
    title: "导出 .oclook",
    filters: [{ name: "HueCopy Look", extensions: ["oclook"] }],
  });
}

export async function exportOclook(lookId: string, outputPath: string): Promise<void> {
  return invoke<void>("export_oclook", { lookId, outputPath });
}

export async function importOclook(path: string): Promise<LookItem> {
  return invoke<LookItem>("import_oclook", { path });
}

export async function batchExport(request: {
  photoPaths: string[];
  outputDir: string | null;
  mode: BatchMode;
  refStats: string | null;
  lutB64: string | null;
  lutSize: number;
  strength: number;
  format: ExportFormat;
  quality: number;
  colorSpace: OutputColorSpace;
  bitDepth: 8 | 16;
  naming: string;
  includeCube: boolean;
  adjustments: Adjustments;
}): Promise<BatchExportResult> {
  return invoke<BatchExportResult>("batch_export", { request });
}

export async function estimateBatchOutput(request: {
  paths: string[];
  format: ExportFormat;
  quality: number;
  bitDepth: 8 | 16;
}): Promise<{ minBytes: number; maxBytes: number; measured: number; failed: number }> {
  return invoke("estimate_batch_output", {
    paths: request.paths,
    format: request.format,
    quality: request.quality,
    bitDepth: request.bitDepth,
  });
}

export async function cancelBatch(): Promise<boolean> {
  return invoke<boolean>("cancel_batch");
}

export async function checkUpdate(): Promise<UpdateStatus> {
  return invoke<UpdateStatus>("check_update");
}

export function onGalleryProgress(
  handler: (progress: GalleryProgress) => void,
): Promise<UnlistenFn> {
  return listen<GalleryProgress>("gallery-progress", (event) => handler(event.payload));
}

export function onBatchProgress(handler: (progress: BatchProgress) => void): Promise<UnlistenFn> {
  return listen<BatchProgress>("batch-progress", (event) => handler(event.payload));
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return String(error);
}
