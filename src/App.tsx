import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AppHeader from "./components/AppHeader";
import GalleryModal from "./components/GalleryModal";
import MaterialIcon from "./components/MaterialIcon";
import SaveLookDialog from "./components/SaveLookDialog";
import WindowResizers from "./components/WindowResizers";
import type { ViewerHandle } from "./components/Viewer";
import type { NumericKey } from "./lib/adjustmentKeys";
import StudioWorkspace from "./features/studio/StudioWorkspace";
import ColorWorkspace from "./features/color/ColorWorkspace";
import LibraryWorkspace from "./features/library/LibraryWorkspace";
import type { LibrarySelection } from "./features/library/LibraryWorkspace";
import BatchWorkspace from "./features/batch/BatchWorkspace";
import type { QueueStatus } from "./features/batch/BatchWorkspace";
import {
  batchExport,
  cancelBatch,
  checkUpdate,
  decodeLut,
  DEFAULT_ADJUSTMENTS,
  deleteLook,
  emptyAdjustments,
  encodeLut,
  errorMessage,
  exportCube,
  exportOclook,
  exportPhoto,
  exportRecipeCube,
  importCube,
  importFolder,
  importImage,
  importOclook,
  isTauri,
  listLooks,
  matchColors,
  matchWithStats,
  onBatchProgress,
  onGalleryProgress,
  pickCubePath,
  pickFolder,
  pickImagePath,
  pickOclookPaths,
  pickSaveOclookPath,
  pickSavePath,
  renameLook,
  saveLook,
  setLookAlbum,
  setLookCover,
  suggestAdjustments,
  type Adjustments,
  type BatchExportResult,
  type BatchMode,
  type BatchProgress,
  type ColorSuggestion,
  type ExportFormat,
  type GalleryPhoto,
  type GalleryProgress,
  type ImportedImage,
  type LookItem,
  type MatchResult,
  type OutputColorSpace,
} from "./lib/api";
import { makeCoverDataUrl } from "./lib/cover";
import {
  buildDemoLut,
  cubeFromLut,
  demoMatchDelay,
  downloadBlob,
  downloadText,
  makeDemoReference,
  makeDemoTarget,
} from "./lib/demo";
import {
  ensureExtension,
  fileName,
  formatBytes,
  suggestCubePath,
  suggestJpegPath,
  suggestPngPath,
} from "./lib/format";
import { identityLut } from "./lib/lut";
import { BUILT_IN_PRESETS, type RecipePreset } from "./lib/presets";
import type { Workspace } from "./lib/workspaces";

type BusyKind =
  | "import"
  | "gallery"
  | "reference"
  | "match"
  | "export"
  | "cube"
  | "look"
  | "batch"
  | "update"
  | null;

interface EditorSnapshot {
  adjustments: Adjustments;
  strength: number;
  lut: Uint8Array | null;
  lutSize: number;
  refStats: string | null;
  activeLookId: string | null;
  activePresetId: string | null;
}

const LUT_SIZE = 33;
const MAX_HISTORY = 60;

function neutralAdjustments(): Adjustments {
  return emptyAdjustments();
}

function cloneAdjustments(adjustments: Adjustments): Adjustments {
  return {
    ...adjustments,
    hsl: adjustments.hsl.map((row) => [...row] as [number, number, number]),
    wheels: adjustments.wheels.map((row) => [...row] as [number, number, number]),
    curves: adjustments.curves.map(
      (row) => [...row] as [number, number, number, number, number],
    ),
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export default function App() {
  const demo = !isTauri();
  const viewerRef = useRef<ViewerHandle | null>(null);

  const [workspace, setWorkspace] = useState<Workspace>("studio");
  const [photo, setPhoto] = useState<ImportedImage | null>(null);
  const [reference, setReference] = useState<ImportedImage | null>(null);
  const [lut, setLut] = useState<Uint8Array | null>(null);
  const [lutSize, setLutSize] = useState(LUT_SIZE);
  const [strength, setStrength] = useState(0.75);
  const [adjustments, setAdjustments] = useState<Adjustments>(neutralAdjustments);
  const [suggestions, setSuggestions] = useState<ColorSuggestion[] | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [compare, setCompare] = useState(false);
  const spaceCompareRef = useRef(false);
  const [split, setSplit] = useState(0.5);
  const [busy, setBusy] = useState<BusyKind>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [importMs, setImportMs] = useState<number | null>(null);
  const [matchMs, setMatchMs] = useState<number | null>(null);
  const [gallery, setGallery] = useState<GalleryPhoto[]>([]);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryProgress, setGalleryProgress] = useState<GalleryProgress | null>(null);
  const [refStats, setRefStats] = useState<string | null>(null);
  const [looks, setLooks] = useState<LookItem[]>([]);
  const [activeLookId, setActiveLookId] = useState<string | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [librarySelection, setLibrarySelection] = useState<LibrarySelection>({
    kind: "preset",
    id: BUILT_IN_PRESETS[0]?.id ?? "neon-night",
  });
  const [saveLookOpen, setSaveLookOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("jpg");
  const [exportColorSpace, setExportColorSpace] = useState<OutputColorSpace>("srgb");
  const [exportBitDepth, setExportBitDepth] = useState<8 | 16>(16);
  const [batchColorSpace, setBatchColorSpace] = useState<OutputColorSpace>("srgb");
  const [batchBitDepth, setBatchBitDepth] = useState<8 | 16>(16);
  const [exportQuality, setExportQuality] = useState(92);
  const [batchQueue, setBatchQueue] = useState<GalleryPhoto[]>([]);
  const [batchOutputDir, setBatchOutputDir] = useState<string | null>(null);
  const [batchFormat, setBatchFormat] = useState<ExportFormat>("jpg");
  const [batchQuality, setBatchQuality] = useState(92);
  const [batchNaming, setBatchNaming] = useState("{name}_HueCopy");
  const [batchIncludeCube, setBatchIncludeCube] = useState(false);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const [batchResult, setBatchResult] = useState<BatchExportResult | null>(null);
  const [batchStatuses, setBatchStatuses] = useState<Record<string, QueueStatus>>({});
  const [sample, setSample] = useState<ImageData | null>(null);
  const [historyState, setHistoryState] = useState({ undo: false, redo: false });

  const editorRef = useRef<EditorSnapshot>({
    adjustments,
    strength,
    lut,
    lutSize,
    refStats,
    activeLookId,
    activePresetId,
  });
  const pastRef = useRef<EditorSnapshot[]>([]);
  const futureRef = useRef<EditorSnapshot[]>([]);
  const demoCancelRef = useRef(false);

  editorRef.current = {
    adjustments,
    strength,
    lut,
    lutSize,
    refStats,
    activeLookId,
    activePresetId,
  };

  const activeLook = looks.find((look) => look.id === activeLookId) ?? null;
  const activePreset =
    BUILT_IN_PRESETS.find((preset) => preset.id === activePresetId) ?? null;

  const refreshLooks = useCallback(async () => {
    try {
      setLooks(await listLooks());
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    void refreshLooks();
  }, [refreshLooks]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const register = async () => {
      try {
        const unlistenGallery = await onGalleryProgress(setGalleryProgress);
        const unlistenBatch = await onBatchProgress((progress) => {
          setBatchProgress(progress);
          setBatchStatuses((current) => ({
            ...current,
            [progress.path]: { ok: progress.ok, error: progress.error },
          }));
        });
        if (disposed) {
          unlistenGallery();
          unlistenBatch();
        } else {
          unlisteners.push(unlistenGallery, unlistenBatch);
        }
      } catch {
        // Event wiring is best-effort; commands still return final results.
      }
    };
    void register();
    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const syncHistory = useCallback(() => {
    setHistoryState({
      undo: pastRef.current.length > 0,
      redo: futureRef.current.length > 0,
    });
  }, []);

  const captureSnapshot = useCallback((): EditorSnapshot => {
    const current = editorRef.current;
    return {
      adjustments: cloneAdjustments(current.adjustments),
      strength: current.strength,
      lut: current.lut ? new Uint8Array(current.lut) : null,
      lutSize: current.lutSize,
      refStats: current.refStats,
      activeLookId: current.activeLookId,
      activePresetId: current.activePresetId,
    };
  }, []);

  const beginHistory = useCallback(() => {
    pastRef.current.push(captureSnapshot());
    if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift();
    futureRef.current = [];
    syncHistory();
  }, [captureSnapshot, syncHistory]);

  const restoreSnapshot = useCallback((snapshot: EditorSnapshot) => {
    setAdjustments(cloneAdjustments(snapshot.adjustments));
    setStrength(snapshot.strength);
    setLut(snapshot.lut ? new Uint8Array(snapshot.lut) : null);
    setLutSize(snapshot.lutSize);
    setRefStats(snapshot.refStats);
    setActiveLookId(snapshot.activeLookId);
    setActivePresetId(snapshot.activePresetId);
  }, []);

  const clearHistory = useCallback(() => {
    pastRef.current = [];
    futureRef.current = [];
    syncHistory();
  }, [syncHistory]);

  const undo = useCallback(() => {
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push(captureSnapshot());
    restoreSnapshot(previous);
    syncHistory();
  }, [captureSnapshot, restoreSnapshot, syncHistory]);

  const redo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(captureSnapshot());
    restoreSnapshot(next);
    syncHistory();
  }, [captureSnapshot, restoreSnapshot, syncHistory]);

  const applyMatchResult = useCallback((result: MatchResult) => {
    setLut(decodeLut(result.lutB64));
    setLutSize(result.lutSize);
    setMatchMs(result.elapsedMs);
    setRefStats(result.refStats);
  }, []);

  const loadPhotoPreview = useCallback(
    async (path: string, stats: string | null) => {
      setBusy("import");
      try {
        const imported = await importImage(path);
        setPhoto(imported);
        setImportMs(imported.elapsedMs);
        setBatchResult(null);
        setBatchProgress(null);
        setBatchStatuses({});
        clearHistory();
        if (stats) {
          setLut(null);
          setMatchMs(null);
          applyMatchResult(await matchWithStats(path, stats, LUT_SIZE));
        } else {
          setLut(null);
          setMatchMs(null);
          setRefStats(null);
          setCompare(false);
          setActiveLookId(null);
        }
      } finally {
        setBusy(null);
      }
    },
    [applyMatchResult, clearHistory],
  );

  const handleOpenPhoto = useCallback(async () => {
    setError(null);
    try {
      if (demo) {
        setBusy("import");
        const target = await makeDemoTarget();
        setPhoto(target);
        setImportMs(target.elapsedMs);
        if (!reference) setReference(await makeDemoReference());
        setGallery([]);
        setLut(null);
        setMatchMs(null);
        setRefStats(null);
        setActiveLookId(null);
        setActivePresetId(null);
        setCompare(false);
        clearHistory();
        setWorkspace("studio");
        return;
      }

      const path = await pickImagePath();
      if (!path) return;

      setBusy("import");
      const imported = await importImage(path);
      setPhoto(imported);
      setImportMs(imported.elapsedMs);
      const thumb = (await makeCoverDataUrl(imported.preview, 360)) ?? imported.preview;
      setGallery([{ path, name: fileName(path), thumb }]);
      setGalleryOpen(false);
      setBatchResult(null);
      setBatchProgress(null);
      setBatchStatuses({});
      clearHistory();
      setWorkspace("studio");
      if (refStats) {
        setLut(null);
        setMatchMs(null);
        applyMatchResult(await matchWithStats(path, refStats, LUT_SIZE));
      } else {
        setLut(null);
        setMatchMs(null);
        setCompare(false);
        setActiveLookId(null);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [applyMatchResult, clearHistory, demo, refStats, reference]);

  const handleImportFolder = useCallback(async () => {
    setError(null);
    if (demo) {
      setToast("示例模式不支持文件夹导入，请在桌面应用中操作。");
      return;
    }
    const folder = await pickFolder("选择照片文件夹");
    if (!folder) return;

    setBusy("gallery");
    setGalleryProgress(null);
    setBatchResult(null);
    try {
      const result = await importFolder(folder);
      if (result.photos.length === 0) {
        throw new Error("没有可用的照片，请检查文件夹中的 JPG / PNG / WebP / TIFF / HEIC / RAW。");
      }
      setGallery(result.photos);
      setBatchQueue(result.photos);
      setGalleryOpen(false);
      if (result.failed > 0) {
        setToast(`已导入 ${result.photos.length} 张，${result.failed} 张读取失败`);
      }
      await loadPhotoPreview(result.photos[0].path, refStats);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
      setGalleryProgress(null);
    }
  }, [loadPhotoPreview, refStats]);

  const handleSelectGalleryPhoto = useCallback(
    async (entry: GalleryPhoto) => {
      if (busy !== null || photo?.path === entry.path) return;
      setError(null);
      try {
        await loadPhotoPreview(entry.path, refStats);
      } catch (cause) {
        setError(errorMessage(cause));
      }
    },
    [busy, loadPhotoPreview, photo?.path, refStats],
  );

  const handlePickReference = useCallback(async () => {
    setError(null);
    try {
      if (demo) {
        setBusy("reference");
        const nextReference = await makeDemoReference();
        setReference(nextReference);
        setLut(null);
        setMatchMs(null);
        setRefStats(null);
        setActiveLookId(null);
        setActivePresetId(null);
        setCompare(false);
        return;
      }

      const path = await pickImagePath();
      if (!path) return;

      setBusy("reference");
      const nextReference = await importImage(path);
      setReference(nextReference);
      setLut(null);
      setMatchMs(null);
      setRefStats(null);
      setActiveLookId(null);
      setActivePresetId(null);
      setCompare(false);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [demo]);

  const handleMatch = useCallback(async () => {
    if (!photo || !reference) {
      setError("请先打开一张照片，并选择参考图。");
      return;
    }

    setError(null);
    beginHistory();
    setBusy("match");
    try {
      if (demo) {
        const elapsed = await demoMatchDelay();
        setLut(buildDemoLut(LUT_SIZE));
        setLutSize(LUT_SIZE);
        setMatchMs(elapsed);
        setRefStats(null);
      } else {
        const result = await matchColors(reference.path, photo.path, LUT_SIZE);
        applyMatchResult(result);
      }
      setActiveLookId(null);
      setActivePresetId(null);
      setCompare(true);
      setSplit(0.5);
      setWorkspace("studio");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [applyMatchResult, beginHistory, demo, photo, reference]);

  const applyPresetState = useCallback(
    (preset: RecipePreset) => {
      if (!photo) {
        setError("请先打开一张照片，再应用配方。");
        return;
      }
      beginHistory();
      setAdjustments(cloneAdjustments(preset.adjustments));
      setStrength(preset.strength);
      setLut(null);
      setMatchMs(null);
      setRefStats(null);
      setActiveLookId(null);
      setActivePresetId(preset.id);
      setCompare(true);
      setSplit(0.5);
    },
    [beginHistory, photo],
  );

  const handleApplyPreset = useCallback(
    (preset: RecipePreset) => {
      if (!photo) return;
      applyPresetState(preset);
      setWorkspace("studio");
      setToast(`已应用配方：${preset.name}`);
    },
    [applyPresetState, photo],
  );

  const applyLookState = useCallback(
    async (look: LookItem): Promise<boolean> => {
      if (!photo) {
        setError("请先打开一张照片，再应用 Look。");
        return false;
      }
      setError(null);
      if (demo) {
        setError("示例模式无法读取本地 Look。");
        return false;
      }
      beginHistory();
      setBusy("match");
      try {
        const result = await matchWithStats(photo.path, look.refStats, LUT_SIZE);
        applyMatchResult(result);
        setStrength(look.strength);
        setAdjustments(cloneAdjustments({ ...neutralAdjustments(), ...look.adjustments }));
        setActiveLookId(look.id);
        setActivePresetId(null);
        setCompare(true);
        setSplit(0.5);
        return true;
      } catch (cause) {
        setError(errorMessage(cause));
        return false;
      } finally {
        setBusy(null);
      }
    },
    [applyMatchResult, beginHistory, demo, photo],
  );

  const handleApplyLook = useCallback(
    async (look: LookItem) => {
      const ok = await applyLookState(look);
      if (ok) {
        setWorkspace("studio");
        setToast(`已应用 Look：${look.name}`);
      }
    },
    [applyLookState],
  );

  const handleSaveLook = useCallback(
    async (name: string): Promise<boolean> => {
      if (demo) {
        setToast("示例模式无法写入本地 Look 库。");
        return false;
      }
      if (!refStats || !reference) {
        setError("请先匹配色彩，再保存 Look。");
        return false;
      }
      setError(null);
      setBusy("look");
      try {
        const cover = await makeCoverDataUrl(reference.preview, 168);
        const saved = await saveLook({
          name,
          refPath: reference.path,
          refStats,
          cover,
          album: "",
          strength,
          adjustments,
        });
        await refreshLooks();
        setActiveLookId(saved.id);
        setActivePresetId(null);
        setLibrarySelection({ kind: "look", id: saved.id });
        setToast(`已保存 Look：${saved.name}`);
        return true;
      } catch (cause) {
        setError(errorMessage(cause));
        return false;
      } finally {
        setBusy(null);
      }
    },
    [adjustments, demo, refStats, reference, refreshLooks, strength],
  );

  const handleUpdateLook = useCallback(
    async (look: LookItem, name: string, album: string, clearCover: boolean) => {
      try {
        const trimmedName = name.trim();
        const trimmedAlbum = album.trim();
        if (trimmedName && trimmedName !== look.name) {
          await renameLook(look.id, trimmedName);
        }
        if (trimmedAlbum !== look.album) {
          await setLookAlbum(look.id, trimmedAlbum);
        }
        if (clearCover && look.cover) {
          await setLookCover(look.id, null);
        }
        await refreshLooks();
        setToast(`已更新 Look：${trimmedName || look.name}`);
      } catch (cause) {
        setError(errorMessage(cause));
      }
    },
    [refreshLooks],
  );

  const handleUsePhotoCover = useCallback(
    async (look: LookItem) => {
      if (!photo) {
        setError("请先打开一张照片，再用它设置封面。");
        return;
      }
      try {
        const cover = await makeCoverDataUrl(photo.preview, 168);
        if (!cover) throw new Error("无法读取当前照片预览");
        await setLookCover(look.id, cover);
        await refreshLooks();
        setToast(`已更新封面：${look.name}`);
      } catch (cause) {
        setError(errorMessage(cause));
      }
    },
    [photo, refreshLooks],
  );

  const handleDeleteLook = useCallback(
    async (look: LookItem) => {
      try {
        await deleteLook(look.id);
        if (activeLookId === look.id) setActiveLookId(null);
        if (librarySelection?.kind === "look" && librarySelection.id === look.id) {
          setLibrarySelection({ kind: "preset", id: BUILT_IN_PRESETS[0]?.id ?? "neon-night" });
        }
        await refreshLooks();
        setToast(`已删除 Look：${look.name}`);
      } catch (cause) {
        setError(errorMessage(cause));
      }
    },
    [activeLookId, librarySelection, refreshLooks],
  );

  const handleCheckUpdate = useCallback(async () => {
    if (!isTauri() || busy !== null) return;
    setError(null);
    setBusy("update");
    try {
      const status = await checkUpdate();
      if (!status.configured) {
        setToast("未配置更新源：在 update.json 中填写 manifestUrl");
      } else if (status.updateAvailable) {
        setToast(`发现新版本 ${status.latestVersion}（当前 ${status.currentVersion}）`);
      } else {
        setToast(`已是最新版本 ${status.currentVersion}`);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [busy]);

  const handlePickBatchOutput = useCallback(async () => {
    const dir = await pickFolder("选择批量输出文件夹", batchOutputDir ?? undefined);
    if (dir) setBatchOutputDir(dir);
  }, [batchOutputDir]);

  const currentQueueEntry = useMemo((): GalleryPhoto | null => {
    if (!photo) return null;
    return (
      gallery.find((entry) => entry.path === photo.path) ?? {
        path: photo.path,
        name: fileName(photo.path),
        thumb: photo.preview,
      }
    );
  }, [gallery, photo]);

  const addQueueEntry = useCallback((entry: GalleryPhoto | null) => {
    if (!entry) return;
    setBatchQueue((current) =>
      current.some((item) => item.path === entry.path) ? current : [...current, entry],
    );
  }, []);

  const handleAddCurrentToQueue = useCallback(() => {
    addQueueEntry(currentQueueEntry);
  }, [addQueueEntry, currentQueueEntry]);

  const handleAddAllToQueue = useCallback(() => {
    setBatchQueue((current) => {
      const known = new Set(current.map((entry) => entry.path));
      return [...current, ...gallery.filter((entry) => !known.has(entry.path))];
    });
  }, [gallery]);

  const handleBatchStart = useCallback(async () => {
    if (batchQueue.length === 0) {
      setError("请先导出一组照片。");
      return;
    }
    setError(null);
    setBatchProgress(null);
    setBatchResult(null);
    setBatchStatuses({});
    demoCancelRef.current = false;

    const mode: BatchMode = refStats ? "adaptive" : "fixed";
    const fixedLut = mode === "fixed" ? (lut ?? identityLut(lutSize)) : null;
    const cube = mode === "fixed" && batchIncludeCube && Boolean(lut);

    if (demo) {
      setBusy("batch");
      const total = batchQueue.length;
      const started = performance.now();
      let exported = 0;
      let canceled = false;
      for (let index = 0; index < batchQueue.length; index += 1) {
        if (demoCancelRef.current) {
          canceled = true;
          break;
        }
        await delay(140);
        const entry = batchQueue[index];
        exported += 1;
        setBatchStatuses((current) => ({
          ...current,
          [entry.path]: { ok: true, error: null },
        }));
        setBatchProgress({
          done: index + 1,
          total,
          path: entry.path,
          name: entry.name,
          ok: true,
          error: null,
        });
      }
      setBatchResult({
        exported,
        failed: 0,
        canceled,
        outputDir: batchOutputDir ?? "浏览器下载 / HueCopy-output",
        elapsedMs: Math.round(performance.now() - started),
        errors: [],
      });
      setBusy(null);
      setBatchProgress(null);
      setToast(canceled ? `示例批量已取消：${exported} 张` : `示例批量完成：${exported} 张`);
      return;
    }

    setBusy("batch");
    try {
      const result = await batchExport({
        photoPaths: batchQueue.map((entry) => entry.path),
        outputDir: batchOutputDir,
        mode,
        refStats: mode === "adaptive" ? refStats : null,
        lutB64: mode === "fixed" && fixedLut ? encodeLut(fixedLut) : null,
        lutSize,
        strength,
        format: batchFormat,
        quality: batchQuality,
        colorSpace: batchColorSpace,
        bitDepth: batchBitDepth,
        naming: batchNaming,
        includeCube: cube,
        adjustments,
      });
      setBatchResult(result);
      setToast(
        result.canceled
          ? `批量已取消：已导出 ${result.exported} 张`
          : `批量完成：${result.exported} 张${
              result.failed > 0 ? `，${result.failed} 张失败` : ""
            }`,
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
      setBatchProgress(null);
    }
  }, [
    adjustments,
    batchColorSpace,
    batchBitDepth,
    batchFormat,
    batchIncludeCube,
    batchNaming,
    batchOutputDir,
    batchQuality,
    batchQueue,
    lut,
    lutSize,
    refStats,
    strength,
  ]);

  const handleCancelBatch = useCallback(async () => {
    demoCancelRef.current = true;
    if (demo) return;
    try {
      await cancelBatch();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [demo]);

  const handleExport = useCallback(async () => {
    if (!photo) {
      setError("请先打开一张照片。");
      return;
    }

    setError(null);
    const mime = exportFormat === "png" ? "image/png" : "image/jpeg";
    const extension = exportFormat === "png" ? ".png" : exportFormat === "tiff" ? ".tiff" : ".jpg";
    try {
      if (demo) {
        if (exportFormat === "tiff" || exportColorSpace !== "srgb") {
          setError("TIFF 与 Display P3 导出请在桌面应用中使用。");
          return;
        }
        setBusy("export");
        const blob = await viewerRef.current?.toBlob(
          mime,
          exportFormat === "png" ? undefined : exportQuality / 100,
        );
        if (!blob) throw new Error("预览尚未就绪，无法导出。");
        const name = `huecopy-demo${extension}`;
        downloadBlob(blob, name);
        setToast(`示例成片已下载：${name}`);
        return;
      }

      const defaultPath =
        exportFormat === "png"
          ? suggestPngPath(photo.path)
          : exportFormat === "tiff"
            ? suggestPngPath(photo.path).replace(/\.png$/i, ".tiff")
            : suggestJpegPath(photo.path);
      const outputPath = await pickSavePath(
        defaultPath,
        exportFormat === "png" ? "PNG 图片" : exportFormat === "tiff" ? "TIFF 图片" : "JPEG 图片",
        extension,
      );
      if (!outputPath) return;

      const finalPath = ensureExtension(
        outputPath,
        extension,
      );
      const activeLut = lut ?? identityLut(lutSize);
      setBusy("export");
      const result = await exportPhoto({
        photoPath: photo.path,
        outputPath: finalPath,
        lutB64: encodeLut(activeLut),
        lutSize,
        strength,
        quality: exportFormat === "jpg" ? exportQuality : undefined,
        format: exportFormat,
        colorSpace: exportColorSpace,
        bitDepth: exportBitDepth,
        adjustments,
      });
      setToast(
        `已导出：${fileName(result.outputPath)} · ${formatBytes(result.bytes)}`,
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [
    adjustments,
    demo,
    exportColorSpace,
    exportBitDepth,
    exportFormat,
    exportQuality,
    lut,
    lutSize,
    photo,
    strength,
  ]);

  const handleImportCube = useCallback(async () => {
    if (demo) {
      setToast("示例模式不支持导入 .cube，请在桌面应用中操作。");
      return;
    }
    setError(null);
    const path = await pickCubePath();
    if (!path) return;
    setBusy("cube");
    try {
      const result = await importCube(path);
      beginHistory();
      setLut(decodeLut(result.lutB64));
      setLutSize(result.lutSize);
      setMatchMs(result.elapsedMs);
      setRefStats(null);
      setActiveLookId(null);
      setActivePresetId(null);
      setCompare(true);
      setToast(`已导入 LUT：${fileName(path)} · ${result.lutSize}³`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [beginHistory, demo]);

  const handleExportCube = useCallback(async () => {
    if (!lut) {
      setError("请先生成或导入 LUT。");
      return;
    }

    setError(null);
    try {
      if (demo) {
        setBusy("cube");
        downloadText(cubeFromLut(lut, lutSize), "huecopy-look.cube");
        setToast("示例 .cube 已下载。");
        return;
      }

      const basePath = photo?.path ?? "huecopy-look.jpg";
      const outputPath = await pickSavePath(
        suggestCubePath(basePath),
        "3D LUT",
        "cube",
      );
      if (!outputPath) return;

      setBusy("cube");
      const finalPath = ensureExtension(outputPath, ".cube");
      const result = await exportCube({
        outputPath: finalPath,
        lutB64: encodeLut(lut),
        lutSize,
      });
      setToast(
        `已导出 LUT：${fileName(result.outputPath)} · ${formatBytes(result.bytes)}`,
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [demo, lut, lutSize, photo]);

  const handleSendToBatch = useCallback(
    async (selection: Exclude<LibrarySelection, null>) => {
      if (!photo) {
        setError("请先打开一张照片。");
        return;
      }
      if (selection.kind === "preset") {
        const preset = BUILT_IN_PRESETS.find((item) => item.id === selection.id);
        if (!preset) return;
        applyPresetState(preset);
      } else {
        const look = looks.find((item) => item.id === selection.id);
        if (!look) return;
        const ok = await applyLookState(look);
        if (!ok) return;
      }
      addQueueEntry(currentQueueEntry);
      setWorkspace("batch");
      setToast("配方已送入批量队列。");
    },
    [addQueueEntry, applyLookState, applyPresetState, currentQueueEntry, looks, photo],
  );

  const handleDownloadCube = useCallback(
    async (selection: Exclude<LibrarySelection, null>) => {
      if (selection.kind === "preset") {
        const preset = BUILT_IN_PRESETS.find((item) => item.id === selection.id);
        if (!preset) return;
        if (demo) {
          setToast("请在桌面应用中导出配方 LUT。");
          return;
        }
        setError(null);
        try {
          const outputPath = await pickSavePath(
            suggestCubePath(`${preset.id}.jpg`),
            "3D LUT（配方近似）",
            "cube",
          );
          if (!outputPath) return;
          setBusy("cube");
          const result = await exportRecipeCube({
            outputPath: ensureExtension(outputPath, ".cube"),
            adjustments: preset.adjustments,
          });
          setToast(
            `已导出 33³ 配方 LUT：${fileName(result.outputPath)} · 不含清晰度、颗粒与皮肤保护`,
          );
        } catch (cause) {
          setError(errorMessage(cause));
        } finally {
          setBusy(null);
        }
        return;
      }
      if (activeLookId !== selection.id || !lut) {
        setToast("请先应用该 Look 并等待匹配完成，再导出 .cube。");
        return;
      }
      await handleExportCube();
    },
    [activeLookId, demo, handleExportCube, lut],
  );

  const handleExportOclook = useCallback(
    async (look: LookItem) => {
      if (demo) {
        setToast("示例模式不支持导出 .oclook，请在桌面应用中操作。");
        return;
      }
      setError(null);
      try {
        const stem =
          (look.name || "look").replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").trim() || "look";
        const chosen = await pickSaveOclookPath(ensureExtension(stem, ".oclook"));
        if (!chosen) return;
        const outputPath = ensureExtension(chosen, ".oclook");
        setBusy("look");
        await exportOclook(look.id, outputPath);
        setToast(`已导出 .oclook：${fileName(outputPath)}`);
      } catch (cause) {
        setError(errorMessage(cause));
      } finally {
        setBusy(null);
      }
    },
    [demo],
  );

  const handleImportOclook = useCallback(async () => {
    if (demo) {
      setToast("示例模式不支持导入 .oclook，请在桌面应用中操作。");
      return;
    }
    setError(null);
    const paths = await pickOclookPaths();
    if (paths.length === 0) return;
    setBusy("look");
    let imported = 0;
    try {
      for (const path of paths) {
        await importOclook(path);
        imported += 1;
      }
      await refreshLooks();
      setToast(
        imported === 1 ? "已导入 1 个 Look 到配方库" : `已导入 ${imported} 个 Look 到配方库`,
      );
    } catch (cause) {
      setError(errorMessage(cause));
      if (imported > 0) void refreshLooks();
    } finally {
      setBusy(null);
    }
  }, [demo, refreshLooks]);

  const handleAdjust = useCallback((key: NumericKey, value: number) => {
    setAdjustments((current) => ({ ...current, [key]: value }));
    setActiveLookId(null);
    setActivePresetId(null);
  }, []);

  const handleHslChange = useCallback((band: number, channel: number, value: number) => {
    setAdjustments((current) => {
      const hsl = current.hsl.map((row) => [...row] as [number, number, number]);
      hsl[band][channel] = value;
      return { ...current, hsl };
    });
    setActiveLookId(null);
    setActivePresetId(null);
  }, []);

  const handleWheelChange = useCallback(
    (index: number, value: [number, number, number]) => {
      setAdjustments((current) => {
        const wheels = current.wheels.map(
          (row) => [...row] as [number, number, number],
        );
        wheels[index] = value;
        return { ...current, wheels };
      });
      setActiveLookId(null);
      setActivePresetId(null);
    },
    [],
  );

  const handleCurvesChange = useCallback((curves: number[][]) => {
    setAdjustments((current) => ({
      ...current,
      curves: curves.map(
        (row) => [...row] as [number, number, number, number, number],
      ),
    }));
    setActiveLookId(null);
    setActivePresetId(null);
  }, []);

  const handleStrengthChange = useCallback((value: number) => {
    setStrength(value);
    setActiveLookId(null);
    setActivePresetId(null);
  }, []);

  const handleResetAdjustments = useCallback(() => {
    beginHistory();
    setAdjustments(neutralAdjustments());
    setStrength(0.75);
    setActiveLookId(null);
    setActivePresetId(null);
  }, [beginHistory]);

  const handleGenerateSuggestions = useCallback(async () => {
    if (!photo) return;
    if (demo) {
      setError("AI 调色建议仅桌面版可用。");
      return;
    }
    setSuggesting(true);
    try {
      const result = await suggestAdjustments(photo.path);
      setSuggestions(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSuggesting(false);
    }
  }, [demo, photo]);

  const handleApplySuggestion = useCallback(
    (key: NumericKey, value: number) => {
      beginHistory();
      setAdjustments((current) => ({ ...current, [key]: value }));
      setActiveLookId(null);
      setActivePresetId(null);
    },
    [beginHistory],
  );

  const handleApplyAllSuggestions = useCallback(() => {
    beginHistory();
    setAdjustments((current) => {
      const next = cloneAdjustments(current);
      for (const item of suggestions ?? []) {
        // Validated as a NumericKey at the IPC boundary: a type-safe field write.
        next[item.key] = item.value;
      }
      return next;
    });
    setActiveLookId(null);
    setActivePresetId(null);
  }, [beginHistory, suggestions]);

  // Suggestions are computed for the current photo; drop them on switch.
  useEffect(() => {
    setSuggestions(null);
  }, [photo?.path]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = viewerRef.current?.samplePixels(180, true) ?? null;
      if (next) setSample(next);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [adjustments, lut, photo, split, strength, workspace]);

  useEffect(() => {
    if (!photo) {
      setSample(null);
      return;
    }
    const timer = window.setInterval(() => {
      const next = viewerRef.current?.samplePixels(180, true) ?? null;
      if (next) setSample(next);
    }, 900);
    return () => window.clearInterval(timer);
  }, [photo, workspace]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (modifier && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }

      if (event.key === "Escape" && workspace === "color") {
        event.preventDefault();
        setWorkspace("studio");
        return;
      }

      if (busy !== null) return;

      if (event.code === "Space" && photo && !galleryOpen) {
        const target = event.target as HTMLElement | null;
        if (target?.matches("input, textarea, select, [contenteditable='true']")) return;
        event.preventDefault();
        if (!event.repeat) {
          spaceCompareRef.current = true;
          setCompare(true);
        }
      }
      if (event.key.toLowerCase() === "c" && photo && !modifier && !event.altKey) {
        setWorkspace("color");
      }
      if (modifier && event.key.toLowerCase() === "o") {
        event.preventDefault();
        if (event.shiftKey) void handleImportFolder();
        else void handleOpenPhoto();
      }
      if (modifier && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (activeLook) setSaveLookOpen(true);
        else if (refStats && reference) setSaveLookOpen(true);
      }
      if (modifier && event.key.toLowerCase() === "e") {
        event.preventDefault();
        void handleExport();
      }
      if (
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !galleryOpen &&
        gallery.length > 1 &&
        photo
      ) {
        const index = gallery.findIndex((item) => item.path === photo.path);
        const next = gallery[index + (event.key === "ArrowRight" ? 1 : -1)];
        if (next) {
          event.preventDefault();
          void handleSelectGalleryPhoto(next);
        }
      }
      if (
        event.key.toLowerCase() === "g" &&
        !modifier &&
        !event.altKey &&
        gallery.length > 0
      ) {
        setGalleryOpen(true);
      }
      if (event.key.toLowerCase() === "m" && !modifier && !event.altKey) {
        if (photo && reference) void handleMatch();
      }
      if (event.key.toLowerCase() === "a" && !modifier && !event.altKey) {
        if (photo && activeLook) void handleApplyLook(activeLook);
      }
      if (event.key === "[") {
        beginHistory();
        setStrength((value) => Math.max(0, Number((value - 0.05).toFixed(2))));
      }
      if (event.key === "]") {
        beginHistory();
        setStrength((value) => Math.min(1, Number((value + 0.05).toFixed(2))));
      }
    };

    const releaseSpaceCompare = () => {
      if (!spaceCompareRef.current) return;
      spaceCompareRef.current = false;
      setCompare(false);
    };
    const handleBlur = () => releaseSpaceCompare();
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", releaseSpaceCompare);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", releaseSpaceCompare);
      window.removeEventListener("blur", handleBlur);
    };
  }, [
    activeLook,
    beginHistory,
    busy,
    gallery,
    galleryOpen,
    handleApplyLook,
    handleExport,
    handleImportFolder,
    handleMatch,
    handleOpenPhoto,
    handleSelectGalleryPhoto,
    photo,
    refStats,
    reference,
    redo,
    undo,
    workspace,
  ]);

  const busyLabel =
    busy === "import"
      ? "正在解码并生成预览…"
      : busy === "gallery"
        ? `正在生成缩略图… ${galleryProgress?.done ?? 0}/${galleryProgress?.total ?? "…"}`
        : busy === "reference"
          ? "正在读取参考图…"
          : busy === "match"
            ? "正在计算 Oklab 分布与 LUT…"
            : busy === "export"
              ? "正在以原始分辨率导出…"
              : busy === "cube"
                ? "正在写入 .cube 文件…"
                : busy === "look"
                  ? "正在保存 Look…"
                  : busy === "batch"
                    ? `正在批量导出… ${batchProgress?.done ?? 0}/${batchProgress?.total ?? batchQueue.length}`
                    : null;
  const viewerBusyLabel =
    busy === "batch" || busy === "look" || busy === "update" ? null : busyLabel;

  const adjustmentsDirty = useMemo(
    () => JSON.stringify(adjustments) !== JSON.stringify(DEFAULT_ADJUSTMENTS),
    [adjustments],
  );
  const recipeMode: BatchMode = refStats ? "adaptive" : "fixed";
  const recipeName =
    activePreset?.name ??
    activeLook?.name ??
    (lut && refStats
      ? "参考图匹配"
      : lut
        ? "导入 LUT"
        : adjustmentsDirty
          ? "当前调色配方"
          : "原始成片");
  const recipeCover =
    activeLook?.cover ??
    reference?.preview ??
    activePreset?.cover ??
    photo?.preview ??
    null;
  const canSaveLook = !demo && Boolean(refStats && reference);
  const canExport = Boolean(photo);
  const busyBool = busy !== null;

  return (
    <div className={`app-shell ${demo ? "" : "is-tauri"}`}>
      <AppHeader
        workspace={workspace}
        onWorkspaceChange={setWorkspace}
        busy={busyBool}
        canExport={canExport}
        canSaveLook={canSaveLook}
        hasGallery={gallery.length > 0}
        showExport={workspace !== "studio"}
        onImportReference={() => void handlePickReference()}
        onExport={() => void handleExport()}
        onOpenPhoto={() => void handleOpenPhoto()}
        onImportFolder={() => void handleImportFolder()}
        onOpenGallery={() => setGalleryOpen(true)}
        onSaveLook={() => setSaveLookOpen(true)}
        onCheckUpdate={() => void handleCheckUpdate()}
        onAbout={() =>
          setToast("HueCopy 0.0.1 · MaxxSpace · 照片仅在本机处理，不上传云端。")
        }
      />

      <main className="workspace-body">
        {workspace === "studio" && (
          <StudioWorkspace
            demo={demo}
            photo={photo}
            reference={reference}
            gallery={gallery}
            lut={lut}
            lutSize={lutSize}
            strength={strength}
            adjustments={adjustments}
            compare={compare}
            split={split}
            busy={busyBool}
            busyLabel={viewerBusyLabel}
            exportFormat={exportFormat}
            exportQuality={exportQuality}
            exportColorSpace={exportColorSpace}
            exportBitDepth={exportBitDepth}
            sample={sample}
            matchMs={matchMs}
            importMs={importMs}
            canUndo={historyState.undo}
            canRedo={historyState.redo}
            canSaveLook={canSaveLook}
            activeLook={activeLook}
            activePreset={activePreset}
            presetList={BUILT_IN_PRESETS}
            viewerRef={viewerRef}
            onUndo={undo}
            onRedo={redo}
            onCompareChange={setCompare}
            onSplitChange={setSplit}
            onOpenPhoto={() => void handleOpenPhoto()}
            onOpenGallery={() => setGalleryOpen(true)}
            onSelectPhoto={(entry) => void handleSelectGalleryPhoto(entry)}
            onPickReference={() => void handlePickReference()}
            onMatch={() => void handleMatch()}
            onApplyPreset={handleApplyPreset}
            onOpenColor={() => setWorkspace("color")}
            onStrengthChange={handleStrengthChange}
            onBegin={beginHistory}
            onAdjust={handleAdjust}
            onResetAdjustments={handleResetAdjustments}
            suggestions={suggestions}
            suggesting={suggesting}
            onGenerateSuggestions={() => void handleGenerateSuggestions()}
            onApplySuggestion={handleApplySuggestion}
            onApplyAllSuggestions={handleApplyAllSuggestions}
            onSaveLook={() => setSaveLookOpen(true)}
            onExport={() => void handleExport()}
            onExportCube={() => void handleExportCube()}
            onImportCube={() => void handleImportCube()}
            onExportFormatChange={setExportFormat}
            onExportQualityChange={setExportQuality}
            onExportColorSpaceChange={setExportColorSpace}
            onExportBitDepthChange={setExportBitDepth}
            onNavigateLibrary={() => setWorkspace("library")}
            onFitScale={() => undefined}
            onError={setError}
          />
        )}

        {workspace === "color" && (
          <ColorWorkspace
            demo={demo}
            photo={photo}
            lut={lut}
            lutSize={lutSize}
            strength={strength}
            adjustments={adjustments}
            compare={compare}
            split={split}
            sample={sample}
            busyLabel={viewerBusyLabel}
            viewerRef={viewerRef}
            onBack={() => setWorkspace("studio")}
            onReset={handleResetAdjustments}
            onCompareChange={setCompare}
            onSplitChange={setSplit}
            onOpenPhoto={() => void handleOpenPhoto()}
            onError={setError}
            onBegin={beginHistory}
            onAdjust={handleAdjust}
            onHslChange={handleHslChange}
            onWheelChange={handleWheelChange}
            onCurvesChange={handleCurvesChange}
            onApply={() => {
              setWorkspace("studio");
              setToast("调色已应用。");
            }}
          />
        )}

        {workspace === "library" && (
          <LibraryWorkspace
            presets={BUILT_IN_PRESETS}
            looks={looks}
            selection={librarySelection}
            photo={photo}
            gallery={gallery}
            demo={demo}
            busy={busyBool}
            activePresetId={activePresetId}
            activeLookId={activeLookId}
            onSelect={setLibrarySelection}
            onApplyPreset={handleApplyPreset}
            onApplyLook={(look) => void handleApplyLook(look)}
            onImportCube={() => void handleImportCube()}
            onSendToBatch={(selection) => void handleSendToBatch(selection)}
            onDownloadCube={handleDownloadCube}
            onImportOclook={() => void handleImportOclook()}
            onExportOclook={(look) => void handleExportOclook(look)}
            onUpdateLook={handleUpdateLook}
            onUsePhotoCover={handleUsePhotoCover}
            onDeleteLook={handleDeleteLook}
            onOpenPhoto={() => void handleOpenPhoto()}
          />
        )}

        {workspace === "batch" && (
          <BatchWorkspace
            photo={photo}
            gallery={gallery}
            queue={batchQueue}
            recipeName={recipeName}
            recipeCover={recipeCover}
            recipeMode={recipeMode}
            strength={strength}
            lutSize={lutSize}
            hasLut={Boolean(lut)}
            hasReferenceStats={Boolean(refStats)}
            format={batchFormat}
            quality={batchQuality}
            colorSpace={batchColorSpace}
            bitDepth={batchBitDepth}
            naming={batchNaming}
            includeCube={batchIncludeCube}
            outputDir={batchOutputDir}
            busy={busy === "batch"}
            progress={batchProgress}
            result={batchResult}
            statuses={batchStatuses}
            onAddCurrent={handleAddCurrentToQueue}
            onAddAll={handleAddAllToQueue}
            onImportFolder={() => void handleImportFolder()}
            onRemove={(path) =>
              setBatchQueue((current) => current.filter((entry) => entry.path !== path))
            }
            onClear={() => {
              setBatchQueue([]);
              setBatchStatuses({});
              setBatchResult(null);
              setBatchProgress(null);
            }}
            onFormatChange={setBatchFormat}
            onQualityChange={setBatchQuality}
            onColorSpaceChange={setBatchColorSpace}
            onBitDepthChange={setBatchBitDepth}
            onNamingChange={setBatchNaming}
            onIncludeCubeChange={setBatchIncludeCube}
            onPickOutput={() => void handlePickBatchOutput()}
            onStart={() => void handleBatchStart()}
            onCancel={() => void handleCancelBatch()}
            onOpenPhoto={() => setWorkspace("studio")}
          />
        )}
      </main>

      {galleryOpen && (
        <GalleryModal
          photos={gallery}
          activePath={photo?.path ?? null}
          onSelect={(entry) => void handleSelectGalleryPhoto(entry)}
          onClose={() => setGalleryOpen(false)}
        />
      )}

      <SaveLookDialog
        open={saveLookOpen}
        initialName={activeLook?.name ?? "我的 Look"}
        onClose={() => setSaveLookOpen(false)}
        onSubmit={handleSaveLook}
      />

      {(error || toast) && (
        <div className="toast-layer">
          {error && (
            <div className="toast toast-error" role="alert">
              <span className="toast-icon">
                <MaterialIcon name="error" size={16} />
              </span>
              <span className="toast-message">{error}</span>
              <button
                type="button"
                className="toast-close"
                onClick={() => setError(null)}
                aria-label="关闭错误提示"
              >
                <MaterialIcon name="close" size={15} />
              </button>
            </div>
          )}
          {toast && (
            <div className="toast" role="status">
              <span className="toast-dot" />
              <span className="toast-message">{toast}</span>
            </div>
          )}
        </div>
      )}

      {!demo && <WindowResizers />}
    </div>
  );
}
