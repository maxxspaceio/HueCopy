import {
  batchExport as batchExportNative,
  cancelBatch as cancelBatchNative,
  checkUpdate as checkUpdateNative,
  encodeLut,
  exportCube as exportCubeNative,
  exportOclook as exportOclookNative,
  exportPhoto as exportPhotoNative,
  exportRecipeCube as exportRecipeCubeNative,
  importCube as importCubeNative,
  importFolder as importFolderNative,
  importImage,
  importOclook as importOclookNative,
  isTauri,
  listLooks as listLooksNative,
  matchColors as matchColorsNative,
  matchWithStats as matchWithStatsNative,
  onBatchProgress as onBatchProgressNative,
  onGalleryProgress as onGalleryProgressNative,
  pickCubePath,
  pickFolder,
  pickImagePath,
  pickOclookPaths,
  pickSaveOclookPath,
  pickSavePath,
  renameLook as renameLookNative,
  saveLook as saveLookNative,
  setLookAlbum as setLookAlbumNative,
  setLookCover as setLookCoverNative,
  suggestAdjustments as suggestAdjustmentsNative,
  deleteLook as deleteLookNative,
} from "./api";
import type {
  Adjustments,
  BatchExportResult,
  BatchProgress,
  ColorSuggestion,
  CubeImport,
  ExportFormat,
  GalleryImportResult,
  GalleryPhoto,
  GalleryProgress,
  ImportedImage,
  LookItem,
  MatchResult,
  OutputColorSpace,
  UpdateStatus,
} from "./api";
import type { UnlistenFn } from "@tauri-apps/api/event";
import {
  buildDemoLut,
  cubeFromLut,
  demoMatchDelay,
  downloadBlob,
  downloadText,
  makeDemoReference,
  makeDemoTarget,
} from "./demo";
import { makeCoverDataUrl } from "./cover";
import {
  ensureExtension,
  fileName,
  formatBytes,
  suggestCubePath,
  suggestJpegPath,
  suggestPngPath,
} from "./format";

/** A capability that only exists in the native app. */
export class DemoUnsupportedError extends Error {
  constructor(
    message: string,
    readonly asToast = true,
  ) {
    super(message);
    this.name = "DemoUnsupportedError";
  }
}

export interface OpenedPhoto {
  photo: ImportedImage;
  reference: ImportedImage | null;
  gallery: GalleryPhoto[];
}

/** `CubeImport` plus the source path, so the controller can name the toast. */
export interface ImportedCube extends CubeImport {
  path: string;
}

export interface ExportPhotoArgs {
  photoPath: string;
  format: ExportFormat;
  colorSpace: OutputColorSpace;
  bitDepth: 8 | 16;
  /** 0-100; also used as the WebGL preview JPEG quality in demo mode. */
  quality: number;
  lut: Uint8Array;
  lutSize: number;
  strength: number;
  adjustments: Adjustments;
  /** Only the demo backend needs the WebGL preview blob. */
  getPreviewBlob: (type: string, quality?: number) => Promise<Blob | null>;
}

export interface ExportCubeArgs {
  lut: Uint8Array;
  lutSize: number;
  basePath: string | null;
}

export interface RecipeCubeArgs {
  presetId: string;
  adjustments: Adjustments;
}

export interface StartBatchArgs {
  request: Parameters<typeof batchExportNative>[0];
  queue: GalleryPhoto[];
  outputDir: string | null;
  onProgress: (progress: BatchProgress) => void;
  isCanceled: () => boolean;
  wait: (ms: number) => Promise<void>;
}

/**
 * Every environment-dependent capability lives behind this interface. The
 * controller calls one implementation and never branches on `demo`.
 */
export interface HueCopyBackend {
  readonly isDemo: boolean;
  openPhoto(hasReference: boolean): Promise<OpenedPhoto | null>;
  loadPhoto(path: string): Promise<ImportedImage>;
  pickReference(): Promise<ImportedImage | null>;
  pickOutputDir(defaultPath?: string): Promise<string | null>;
  importFolder(): Promise<GalleryImportResult | null>;
  match(referencePath: string, targetPath: string, lutSize: number): Promise<MatchResult>;
  matchWithStats(targetPath: string, refStats: string, lutSize: number): Promise<MatchResult>;
  suggestAdjustments(imagePath: string): Promise<ColorSuggestion[]>;
  listLooks(): Promise<LookItem[]>;
  saveLook(request: Parameters<typeof saveLookNative>[0]): Promise<LookItem>;
  renameLook(id: string, name: string): Promise<LookItem>;
  setLookAlbum(id: string, album: string): Promise<LookItem>;
  setLookCover(id: string, cover: string | null): Promise<LookItem>;
  deleteLook(id: string): Promise<void>;
  importCube(): Promise<ImportedCube | null>;
  exportCube(args: ExportCubeArgs): Promise<string>;
  exportRecipeCube(args: RecipeCubeArgs): Promise<string>;
  exportPhoto(args: ExportPhotoArgs): Promise<string>;
  importOclook(): Promise<number>;
  exportOclook(look: LookItem): Promise<string>;
  startBatch(args: StartBatchArgs): Promise<BatchExportResult>;
  cancelBatch(): Promise<void>;
  checkUpdate(): Promise<UpdateStatus>;
  onGalleryProgress(handler: (p: GalleryProgress) => void): Promise<UnlistenFn>;
  onBatchProgress(handler: (p: BatchProgress) => void): Promise<UnlistenFn>;
}

function unsupported(message: string, asToast = true): never {
  throw new DemoUnsupportedError(message, asToast);
}

class TauriBackend implements HueCopyBackend {
  readonly isDemo = false;

  async openPhoto(): Promise<OpenedPhoto | null> {
    const path = await pickImagePath();
    if (!path) return null;
    const photo = await importImage(path);
    const thumb = (await makeCoverDataUrl(photo.preview, 360)) ?? photo.preview;
    return {
      photo,
      reference: null,
      gallery: [{ path, name: fileName(path), thumb }],
    };
  }

  loadPhoto(path: string): Promise<ImportedImage> {
    return importImage(path);
  }

  async pickReference(): Promise<ImportedImage | null> {
    const path = await pickImagePath();
    return path ? importImage(path) : null;
  }

  pickOutputDir(defaultPath?: string): Promise<string | null> {
    return pickFolder("选择批量输出文件夹", defaultPath);
  }

  async importFolder(): Promise<GalleryImportResult | null> {
    const folder = await pickFolder("选择照片文件夹");
    return folder ? importFolderNative(folder) : null;
  }

  match(referencePath: string, targetPath: string, lutSize: number) {
    return matchColorsNative(referencePath, targetPath, lutSize);
  }

  matchWithStats(targetPath: string, refStats: string, lutSize: number) {
    return matchWithStatsNative(targetPath, refStats, lutSize);
  }

  suggestAdjustments(imagePath: string) {
    return suggestAdjustmentsNative(imagePath);
  }

  listLooks() {
    return listLooksNative();
  }
  saveLook(request: Parameters<typeof saveLookNative>[0]) {
    return saveLookNative(request);
  }
  renameLook(id: string, name: string) {
    return renameLookNative(id, name);
  }
  setLookAlbum(id: string, album: string) {
    return setLookAlbumNative(id, album);
  }
  setLookCover(id: string, cover: string | null) {
    return setLookCoverNative(id, cover);
  }
  deleteLook(id: string) {
    return deleteLookNative(id);
  }

  async importCube(): Promise<ImportedCube | null> {
    const path = await pickCubePath();
    if (!path) return null;
    return { ...(await importCubeNative(path)), path };
  }

  async exportCube(args: ExportCubeArgs): Promise<string> {
    const basePath = args.basePath ?? "huecopy-look.jpg";
    const outputPath = await pickSavePath(suggestCubePath(basePath), "3D LUT", "cube");
    if (!outputPath) return "";
    const result = await exportCubeNative({
      outputPath: ensureExtension(outputPath, ".cube"),
      lutB64: encodeLut(args.lut),
      lutSize: args.lutSize,
    });
    return `已导出 LUT：${fileName(result.outputPath)} · ${formatBytes(result.bytes)}`;
  }

  async exportRecipeCube(args: RecipeCubeArgs): Promise<string> {
    const outputPath = await pickSavePath(
      suggestCubePath(`${args.presetId}.jpg`),
      "3D LUT（配方近似）",
      "cube",
    );
    if (!outputPath) return "";
    const result = await exportRecipeCubeNative({
      outputPath: ensureExtension(outputPath, ".cube"),
      adjustments: args.adjustments,
    });
    return `已导出 33³ 配方 LUT：${fileName(result.outputPath)} · 不含清晰度、颗粒与皮肤保护`;
  }

  async exportPhoto(args: ExportPhotoArgs): Promise<string> {
    const extension = args.format === "png" ? ".png" : args.format === "tiff" ? ".tiff" : ".jpg";
    const defaultPath =
      args.format === "png"
        ? suggestPngPath(args.photoPath)
        : args.format === "tiff"
          ? suggestPngPath(args.photoPath).replace(/\.png$/i, ".tiff")
          : suggestJpegPath(args.photoPath);
    const outputPath = await pickSavePath(
      defaultPath,
      args.format === "png" ? "PNG 图片" : args.format === "tiff" ? "TIFF 图片" : "JPEG 图片",
      extension,
    );
    if (!outputPath) return "";
    const result = await exportPhotoNative({
      photoPath: args.photoPath,
      outputPath: ensureExtension(outputPath, extension),
      lutB64: encodeLut(args.lut),
      lutSize: args.lutSize,
      strength: args.strength,
      quality: args.format === "jpg" ? args.quality : undefined,
      format: args.format,
      colorSpace: args.colorSpace,
      bitDepth: args.bitDepth,
      adjustments: args.adjustments,
    });
    return `已导出：${fileName(result.outputPath)} · ${formatBytes(result.bytes)}`;
  }

  async importOclook(): Promise<number> {
    const paths = await pickOclookPaths();
    for (const path of paths) await importOclookNative(path);
    return paths.length;
  }

  async exportOclook(look: LookItem): Promise<string> {
    const stem = (look.name || "look").replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").trim() || "look";
    const chosen = await pickSaveOclookPath(ensureExtension(stem, ".oclook"));
    if (!chosen) return "";
    const outputPath = ensureExtension(chosen, ".oclook");
    await exportOclookNative(look.id, outputPath);
    return `已导出 .oclook：${fileName(outputPath)}`;
  }

  startBatch(args: StartBatchArgs) {
    return batchExportNative(args.request);
  }
  async cancelBatch(): Promise<void> {
    await cancelBatchNative();
  }
  checkUpdate() {
    return checkUpdateNative();
  }
  onGalleryProgress(handler: (p: GalleryProgress) => void) {
    return onGalleryProgressNative(handler);
  }
  onBatchProgress(handler: (p: BatchProgress) => void) {
    return onBatchProgressNative(handler);
  }
}

class DemoBackend implements HueCopyBackend {
  readonly isDemo = true;
  private opened = 0;

  async openPhoto(hasReference: boolean): Promise<OpenedPhoto> {
    const base = await makeDemoTarget();
    // Give each open its own path so the recent-photos history can actually
    // accumulate more than one entry in browser demo mode.
    this.opened += 1;
    const path = this.opened === 1 ? base.path : `demo://sample-photo-${this.opened}.jpg`;
    const photo = { ...base, path };
    const thumb = (await makeCoverDataUrl(photo.preview, 360)) ?? photo.preview;
    return {
      photo,
      reference: hasReference ? null : await makeDemoReference(),
      gallery: [{ path, name: fileName(path), thumb }],
    };
  }

  async loadPhoto(path: string): Promise<ImportedImage> {
    if (!path.startsWith("demo://")) {
      return unsupported("示例模式无法读取本地照片。", false);
    }
    // History entries point at demo paths; resolve them back to the sample
    // image so clicking a thumbnail really switches the preview.
    const base = await makeDemoTarget();
    return { ...base, path };
  }

  async pickReference() {
    return makeDemoReference();
  }

  async pickOutputDir(): Promise<string | null> {
    return null;
  }

  importFolder(): Promise<GalleryImportResult | null> {
    return unsupported("示例模式不支持文件夹导入，请在桌面应用中操作。");
  }

  async match(_referencePath: string, _targetPath: string, lutSize: number): Promise<MatchResult> {
    const elapsedMs = await demoMatchDelay();
    return {
      lutB64: encodeLut(buildDemoLut(lutSize)),
      lutSize,
      elapsedMs,
      refStats: "",
    };
  }

  matchWithStats(): Promise<MatchResult> {
    return unsupported("示例模式无法读取本地 Look。", false);
  }

  suggestAdjustments(): Promise<ColorSuggestion[]> {
    return unsupported("AI 调色建议仅桌面版可用。", false);
  }

  async listLooks(): Promise<LookItem[]> {
    return [];
  }

  saveLook(): Promise<LookItem> {
    return unsupported("示例模式无法写入本地 Look 库。");
  }
  renameLook(): Promise<LookItem> {
    return unsupported("示例模式无法写入本地 Look 库。");
  }
  setLookAlbum(): Promise<LookItem> {
    return unsupported("示例模式无法写入本地 Look 库。");
  }
  setLookCover(): Promise<LookItem> {
    return unsupported("示例模式无法写入本地 Look 库。");
  }
  deleteLook(): Promise<void> {
    return unsupported("示例模式无法写入本地 Look 库。");
  }

  importCube(): Promise<ImportedCube | null> {
    return unsupported("示例模式不支持导入 .cube，请在桌面应用中操作。");
  }

  async exportCube(args: ExportCubeArgs): Promise<string> {
    downloadText(cubeFromLut(args.lut, args.lutSize), "huecopy-look.cube");
    return "示例 .cube 已下载。";
  }

  exportRecipeCube(): Promise<string> {
    return unsupported("请在桌面应用中导出配方 LUT。");
  }

  async exportPhoto(args: ExportPhotoArgs): Promise<string> {
    if (args.format === "tiff" || args.colorSpace !== "srgb") {
      return unsupported("TIFF 与 Display P3 导出请在桌面应用中使用。", false);
    }
    const mime = args.format === "png" ? "image/png" : "image/jpeg";
    const blob = await args.getPreviewBlob(
      mime,
      args.format === "png" ? undefined : args.quality / 100,
    );
    if (!blob) throw new Error("预览尚未就绪，无法导出。");
    const name = `huecopy-demo${args.format === "png" ? ".png" : ".jpg"}`;
    downloadBlob(blob, name);
    return `示例成片已下载：${name}`;
  }

  importOclook(): Promise<number> {
    return unsupported("示例模式不支持导入 .oclook，请在桌面应用中操作。");
  }

  exportOclook(): Promise<string> {
    return unsupported("示例模式不支持导出 .oclook，请在桌面应用中操作。");
  }

  async startBatch(args: StartBatchArgs): Promise<BatchExportResult> {
    const started = performance.now();
    let exported = 0;
    let canceled = false;
    for (let index = 0; index < args.queue.length; index += 1) {
      if (args.isCanceled()) {
        canceled = true;
        break;
      }
      await args.wait(140);
      const entry = args.queue[index];
      exported += 1;
      args.onProgress({
        done: index + 1,
        total: args.queue.length,
        path: entry.path,
        name: entry.name,
        ok: true,
        error: null,
      });
    }
    return {
      exported,
      failed: 0,
      canceled,
      outputDir: args.outputDir ?? "浏览器下载 / HueCopy-output",
      elapsedMs: Math.round(performance.now() - started),
      errors: [],
    };
  }

  async cancelBatch(): Promise<void> {
    /* demo cancellation is handled by isCanceled */
  }

  checkUpdate(): Promise<UpdateStatus> {
    return unsupported("检查更新仅桌面版可用。");
  }

  async onGalleryProgress(): Promise<UnlistenFn> {
    return () => {};
  }
  async onBatchProgress(): Promise<UnlistenFn> {
    return () => {};
  }
}

let instance: HueCopyBackend | null = null;

/** The only place in the app that decides which environment it runs in. */
export function getBackend(): HueCopyBackend {
  if (!instance) {
    instance = isTauri() ? new TauriBackend() : new DemoBackend();
  }
  return instance;
}
