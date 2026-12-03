import type { ViewerHandle } from "../components/Viewer";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { NumericKey } from "../lib/adjustmentKeys";
import type { LibrarySelection } from "../features/library/LibraryWorkspace";
import type { QueueStatus } from "../features/batch/BatchWorkspace";
import {
  decodeLut,
  DEFAULT_ADJUSTMENTS,
  encodeLut,
  errorMessage,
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
} from "../lib/api";
import { DemoUnsupportedError, getBackend } from "../lib/backend";
import { makeCoverDataUrl } from "../lib/cover";
import { fileName, resolveExportBitDepth } from "../lib/format";
import { identityLut } from "../lib/lut";
import { BUILT_IN_PRESETS, type RecipePreset } from "../lib/presets";
import { mergeRecentPhotos, readRecentPhotos, writeRecentPhotos } from "../lib/recentPhotos";
import type { Workspace } from "../lib/workspaces";
import { DEFAULT_LUT_SIZE } from "../gpu/contract";
import {
  cloneAdjustments,
  createInitialEditorState,
  editorReducer,
  neutralAdjustments,
} from "./editorReducer";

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

const LUT_SIZE = DEFAULT_LUT_SIZE;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function useAppController() {
  // `getBackend()` is the only place in the app that detects the runtime.
  // Every handler below talks to one interface, so there are no `if (demo)` branches.
  const backend = useMemo(() => getBackend(), []);
  const demo = backend.isDemo;
  const viewerRef = useRef<ViewerHandle | null>(null);

  const [workspace, setWorkspace] = useState<Workspace>("studio");
  const [photo, setPhoto] = useState<ImportedImage | null>(null);
  const [reference, setReference] = useState<ImportedImage | null>(null);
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
  // "Recent photos" history: accumulated across imports and persisted across
  // sessions. It also feeds the gallery modal, arrow-key navigation and the
  // batch-queue candidates.
  const [gallery, setGallery] = useState<GalleryPhoto[]>(readRecentPhotos);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryProgress, setGalleryProgress] = useState<GalleryProgress | null>(null);
  const [looks, setLooks] = useState<LookItem[]>([]);
  const [librarySelection, setLibrarySelection] = useState<LibrarySelection>({
    kind: "preset",
    id: BUILT_IN_PRESETS[0]?.id ?? "neon-night",
  });
  const [saveLookOpen, setSaveLookOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("jpg");
  const [exportColorSpace, setExportColorSpace] = useState<OutputColorSpace>("srgb");
  // 16-bit is only meaningful for TIFF. Default to 8-bit so exporting the
  // default JPG never reaches Rust's "only TIFF supports 16-bit" guard.
  const [exportBitDepth, setExportBitDepth] = useState<8 | 16>(8);
  const [batchColorSpace, setBatchColorSpace] = useState<OutputColorSpace>("srgb");
  const [batchBitDepth, setBatchBitDepth] = useState<8 | 16>(8);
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
  const [helpOpen, setHelpOpen] = useState(false);
  // One reducer owns every editable value plus the undo/redo stacks.
  const [editor, dispatch] = useReducer(editorReducer, undefined, createInitialEditorState);
  const { adjustments, strength, lut, lutSize, refStats, activeLookId, activePresetId } = editor;

  // Persist the recent-photos history whenever it changes (also covers the
  // initial restore, which simply writes the same records back).
  useEffect(() => {
    writeRecentPhotos(gallery);
  }, [gallery]);

  const clearRecentPhotos = useCallback(() => {
    writeRecentPhotos([]);
    setGallery([]);
    setGalleryOpen(false);
  }, []);

  // Stable setters keep every existing handler unchanged while routing writes
  // through the reducer; function updates avoid stale closures.
  const setAdjustments = useCallback(
    (value: Adjustments | ((current: Adjustments) => Adjustments)) =>
      dispatch({
        type: "update",
        patch: (current) => ({
          adjustments: typeof value === "function" ? value(current.adjustments) : value,
        }),
      }),
    [],
  );
  const setStrength = useCallback(
    (value: number | ((current: number) => number)) =>
      dispatch({
        type: "update",
        patch: (current) => ({
          strength: typeof value === "function" ? value(current.strength) : value,
        }),
      }),
    [],
  );
  const setLut = useCallback(
    (value: Uint8Array | null) => dispatch({ type: "update", patch: { lut: value } }),
    [],
  );
  const setLutSize = useCallback(
    (value: number) => dispatch({ type: "update", patch: { lutSize: value } }),
    [],
  );
  const setRefStats = useCallback(
    (value: string | null) => dispatch({ type: "update", patch: { refStats: value } }),
    [],
  );
  const setActiveLookId = useCallback(
    (value: string | null) => dispatch({ type: "update", patch: { activeLookId: value } }),
    [],
  );
  const setActivePresetId = useCallback(
    (value: string | null) => dispatch({ type: "update", patch: { activePresetId: value } }),
    [],
  );

  const batchCancelRef = useRef(false);

  // Demo-only capabilities throw DemoUnsupportedError. Decide once here whether
  // the message is a transient toast or a persistent error banner. Declared
  // before every handler that uses it.
  const reportError = useCallback((cause: unknown) => {
    if (cause instanceof DemoUnsupportedError && cause.asToast) {
      setToast(cause.message);
    } else {
      setError(errorMessage(cause));
    }
  }, []);

  const activeLook = looks.find((look) => look.id === activeLookId) ?? null;
  const activePreset = BUILT_IN_PRESETS.find((preset) => preset.id === activePresetId) ?? null;

  const refreshLooks = useCallback(async () => {
    try {
      setLooks(await backend.listLooks());
    } catch (cause) {
      reportError(cause);
    }
  }, [backend, reportError]);

  useEffect(() => {
    void refreshLooks();
  }, [refreshLooks]);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const register = async () => {
      try {
        const unlistenGallery = await backend.onGalleryProgress(setGalleryProgress);
        const unlistenBatch = await backend.onBatchProgress((progress) => {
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
  }, [backend]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const beginHistory = useCallback(() => dispatch({ type: "begin" }), []);
  const clearHistory = useCallback(() => dispatch({ type: "clearHistory" }), []);
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);

  const applyMatchResult = useCallback((result: MatchResult) => {
    setLut(decodeLut(result.lutB64));
    setLutSize(result.lutSize);
    setMatchMs(result.elapsedMs);
    setRefStats(result.refStats || null);
  }, []);

  const loadPhotoPreview = useCallback(
    async (path: string, stats: string | null) => {
      setBusy("import");
      try {
        const imported = await backend.loadPhoto(path);
        setPhoto(imported);
        setImportMs(imported.elapsedMs);
        setBatchResult(null);
        setBatchProgress(null);
        setBatchStatuses({});
        clearHistory();
        if (stats) {
          setLut(null);
          setMatchMs(null);
          applyMatchResult(await backend.matchWithStats(path, stats, LUT_SIZE));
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
    [applyMatchResult, backend, clearHistory],
  );

  const handleOpenPhoto = useCallback(async () => {
    setError(null);
    try {
      const opened = await backend.openPhoto(Boolean(reference));
      if (!opened) return;

      setBusy("import");
      setPhoto(opened.photo);
      setImportMs(opened.photo.elapsedMs);
      if (opened.reference) setReference(opened.reference);
      // Opening a single photo must not wipe the history: prepend it instead.
      setGallery((current) => mergeRecentPhotos(current, opened.gallery));
      setGalleryOpen(false);
      setBatchResult(null);
      setBatchProgress(null);
      setBatchStatuses({});
      clearHistory();
      setWorkspace("studio");
      setActivePresetId(null);
      if (refStats) {
        setLut(null);
        setMatchMs(null);
        applyMatchResult(await backend.matchWithStats(opened.photo.path, refStats, LUT_SIZE));
      } else {
        setLut(null);
        setMatchMs(null);
        setRefStats(null);
        setCompare(false);
        setActiveLookId(null);
      }
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(null);
    }
  }, [applyMatchResult, backend, clearHistory, refStats, reference, reportError]);

  const handleImportFolder = useCallback(async () => {
    setError(null);
    setBusy("gallery");
    setGalleryProgress(null);
    setBatchResult(null);
    try {
      const result = await backend.importFolder();
      if (!result) return;
      if (result.photos.length === 0) {
        throw new Error("没有可用的照片，请检查文件夹中的 JPG / PNG / WebP / TIFF / HEIC / RAW。");
      }
      // A folder import joins the history (bounded), while the batch queue
      // still receives the full 500-photo result.
      setGallery((current) => mergeRecentPhotos(current, result.photos));
      setBatchQueue(result.photos);
      setGalleryOpen(false);
      if (result.failed > 0) {
        setToast(`已导入 ${result.photos.length} 张，${result.failed} 张读取失败`);
      }
      await loadPhotoPreview(result.photos[0].path, refStats);
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(null);
      setGalleryProgress(null);
    }
  }, [backend, loadPhotoPreview, refStats, reportError]);

  const handleSelectGalleryPhoto = useCallback(
    async (entry: GalleryPhoto) => {
      if (busy !== null || photo?.path === entry.path) return;
      setError(null);
      try {
        await loadPhotoPreview(entry.path, refStats);
      } catch (cause) {
        // A restored history entry may point to a file that was moved or
        // deleted: drop it instead of leaving a dead thumbnail behind.
        setGallery((current) => current.filter((item) => item.path !== entry.path));
        setToast("照片无法读取（可能已被移动或删除），已从最近打开中移除。");
        reportError(cause);
      }
    },
    [busy, loadPhotoPreview, photo?.path, refStats, reportError],
  );

  const handlePickReference = useCallback(async () => {
    setError(null);
    try {
      const nextReference = await backend.pickReference();
      if (!nextReference) return;
      setBusy("reference");
      setReference(nextReference);
      setLut(null);
      setMatchMs(null);
      setRefStats(null);
      setActiveLookId(null);
      setActivePresetId(null);
      setCompare(false);
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(null);
    }
  }, [backend, reportError]);

  const handleMatch = useCallback(async () => {
    if (!photo || !reference) {
      setError("请先打开一张照片，并选择参考图。");
      return;
    }

    setError(null);
    beginHistory();
    setBusy("match");
    try {
      applyMatchResult(await backend.match(reference.path, photo.path, LUT_SIZE));
      setActiveLookId(null);
      setActivePresetId(null);
      setCompare(true);
      setSplit(0.5);
      setWorkspace("studio");
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(null);
    }
  }, [applyMatchResult, backend, beginHistory, photo, reference, reportError]);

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
      beginHistory();
      setBusy("match");
      try {
        const result = await backend.matchWithStats(photo.path, look.refStats, LUT_SIZE);
        applyMatchResult(result);
        setStrength(look.strength);
        setAdjustments(cloneAdjustments({ ...neutralAdjustments(), ...look.adjustments }));
        setActiveLookId(look.id);
        setActivePresetId(null);
        setCompare(true);
        setSplit(0.5);
        return true;
      } catch (cause) {
        reportError(cause);
        return false;
      } finally {
        setBusy(null);
      }
    },
    [applyMatchResult, backend, beginHistory, photo, reportError],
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
      if (!refStats || !reference) {
        setError("请先匹配色彩，再保存 Look。");
        return false;
      }
      setError(null);
      setBusy("look");
      try {
        const cover = await makeCoverDataUrl(reference.preview, 168);
        const saved = await backend.saveLook({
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
        reportError(cause);
        return false;
      } finally {
        setBusy(null);
      }
    },
    [adjustments, backend, refStats, reference, refreshLooks, reportError, strength],
  );

  const handleUpdateLook = useCallback(
    async (look: LookItem, name: string, album: string, clearCover: boolean) => {
      try {
        const trimmedName = name.trim();
        const trimmedAlbum = album.trim();
        if (trimmedName && trimmedName !== look.name) {
          await backend.renameLook(look.id, trimmedName);
        }
        if (trimmedAlbum !== look.album) {
          await backend.setLookAlbum(look.id, trimmedAlbum);
        }
        if (clearCover && look.cover) {
          await backend.setLookCover(look.id, null);
        }
        await refreshLooks();
        setToast(`已更新 Look：${trimmedName || look.name}`);
      } catch (cause) {
        reportError(cause);
      }
    },
    [backend, refreshLooks, reportError],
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
        await backend.setLookCover(look.id, cover);
        await refreshLooks();
        setToast(`已更新封面：${look.name}`);
      } catch (cause) {
        reportError(cause);
      }
    },
    [backend, photo, refreshLooks, reportError],
  );

  const handleDeleteLook = useCallback(
    async (look: LookItem) => {
      try {
        await backend.deleteLook(look.id);
        if (activeLookId === look.id) setActiveLookId(null);
        if (librarySelection?.kind === "look" && librarySelection.id === look.id) {
          setLibrarySelection({ kind: "preset", id: BUILT_IN_PRESETS[0]?.id ?? "neon-night" });
        }
        await refreshLooks();
        setToast(`已删除 Look：${look.name}`);
      } catch (cause) {
        reportError(cause);
      }
    },
    [activeLookId, backend, librarySelection, refreshLooks, reportError],
  );

  const handleCheckUpdate = useCallback(async () => {
    if (busy !== null) return;
    setError(null);
    setBusy("update");
    try {
      const status = await backend.checkUpdate();
      if (!status.configured) {
        setToast("未配置更新源：在 update.json 中填写 manifestUrl");
      } else if (status.updateAvailable) {
        setToast(`发现新版本 ${status.latestVersion}（当前 ${status.currentVersion}）`);
      } else {
        setToast(`已是最新版本 ${status.currentVersion}`);
      }
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(null);
    }
  }, [backend, busy, reportError]);

  const handlePickBatchOutput = useCallback(async () => {
    const dir = await backend.pickOutputDir(batchOutputDir ?? undefined);
    if (dir) setBatchOutputDir(dir);
  }, [backend, batchOutputDir]);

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
    batchCancelRef.current = false;

    const mode: BatchMode = refStats ? "adaptive" : "fixed";
    const fixedLut = mode === "fixed" ? (lut ?? identityLut(lutSize)) : null;
    const cube = mode === "fixed" && batchIncludeCube && Boolean(lut);

    setBusy("batch");
    try {
      const result = await backend.startBatch({
        request: {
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
          bitDepth: resolveExportBitDepth(batchFormat, batchBitDepth),
          naming: batchNaming,
          includeCube: cube,
          adjustments,
        },
        queue: batchQueue,
        outputDir: batchOutputDir,
        onProgress: (progress: BatchProgress) => {
          setBatchProgress(progress);
          setBatchStatuses((current) => ({
            ...current,
            [progress.path]: { ok: progress.ok, error: progress.error },
          }));
        },
        isCanceled: () => batchCancelRef.current,
        wait: delay,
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
      reportError(cause);
    } finally {
      setBusy(null);
      setBatchProgress(null);
    }
  }, [
    adjustments,
    backend,
    batchBitDepth,
    batchColorSpace,
    batchFormat,
    batchIncludeCube,
    batchNaming,
    batchOutputDir,
    batchQuality,
    batchQueue,
    lut,
    lutSize,
    refStats,
    reportError,
    strength,
  ]);

  const handleCancelBatch = useCallback(async () => {
    batchCancelRef.current = true;
    try {
      await backend.cancelBatch();
    } catch (cause) {
      reportError(cause);
    }
  }, [backend, reportError]);

  const handleExport = useCallback(async () => {
    if (!photo) {
      setError("请先打开一张照片。");
      return;
    }

    setError(null);
    setBusy("export");
    try {
      const message = await backend.exportPhoto({
        photoPath: photo.path,
        format: exportFormat,
        colorSpace: exportColorSpace,
        bitDepth: resolveExportBitDepth(exportFormat, exportBitDepth),
        quality: exportQuality,
        lut: lut ?? identityLut(lutSize),
        lutSize,
        strength,
        adjustments,
        getPreviewBlob: (type, quality) =>
          viewerRef.current?.toBlob(type, quality) ?? Promise.resolve(null),
      });
      if (message) setToast(message);
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(null);
    }
  }, [
    adjustments,
    backend,
    exportBitDepth,
    exportColorSpace,
    exportFormat,
    exportQuality,
    lut,
    lutSize,
    photo,
    reportError,
    strength,
  ]);

  const handleImportCube = useCallback(async () => {
    setError(null);
    setBusy("cube");
    try {
      const result = await backend.importCube();
      if (!result) return;
      beginHistory();
      setLut(decodeLut(result.lutB64));
      setLutSize(result.lutSize);
      setMatchMs(result.elapsedMs);
      setRefStats(null);
      setActiveLookId(null);
      setActivePresetId(null);
      setCompare(true);
      setToast(`已导入 LUT：${fileName(result.path)} · ${result.lutSize}³`);
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(null);
    }
  }, [backend, beginHistory, reportError]);

  const handleExportCube = useCallback(async () => {
    if (!lut) {
      setError("请先生成或导入 LUT。");
      return;
    }

    setError(null);
    setBusy("cube");
    try {
      const message = await backend.exportCube({
        lut,
        lutSize,
        basePath: photo?.path ?? null,
      });
      if (message) setToast(message);
    } catch (cause) {
      reportError(cause);
    } finally {
      setBusy(null);
    }
  }, [backend, lut, lutSize, photo, reportError]);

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
        setError(null);
        setBusy("cube");
        try {
          const message = await backend.exportRecipeCube({
            presetId: preset.id,
            adjustments: preset.adjustments,
          });
          if (message) setToast(message);
        } catch (cause) {
          reportError(cause);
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
    [activeLookId, backend, handleExportCube, lut, reportError],
  );

  const handleExportOclook = useCallback(
    async (look: LookItem) => {
      setError(null);
      setBusy("look");
      try {
        const message = await backend.exportOclook(look);
        if (message) setToast(message);
      } catch (cause) {
        reportError(cause);
      } finally {
        setBusy(null);
      }
    },
    [backend, reportError],
  );

  const handleImportOclook = useCallback(async () => {
    setError(null);
    setBusy("look");
    try {
      const imported = await backend.importOclook();
      await refreshLooks();
      setToast(
        imported === 1 ? "已导入 1 个 Look 到配方库" : `已导入 ${imported} 个 Look 到配方库`,
      );
    } catch (cause) {
      reportError(cause);
      // A partially completed import may still have written some looks.
      void refreshLooks();
    } finally {
      setBusy(null);
    }
  }, [backend, refreshLooks, reportError]);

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

  const handleWheelChange = useCallback((index: number, value: [number, number, number]) => {
    setAdjustments((current) => {
      const wheels = current.wheels.map((row) => [...row] as [number, number, number]);
      wheels[index] = value;
      return { ...current, wheels };
    });
    setActiveLookId(null);
    setActivePresetId(null);
  }, []);

  const handleCurvesChange = useCallback((curves: number[][]) => {
    setAdjustments((current) => ({
      ...current,
      curves: curves.map((row) => [...row] as [number, number, number, number, number]),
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
    setSuggesting(true);
    try {
      setSuggestions(await backend.suggestAdjustments(photo.path));
    } catch (err) {
      reportError(err);
    } finally {
      setSuggesting(false);
    }
  }, [backend, photo, reportError]);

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

  // Pixel sampling now lives in SampleProvider (src/state/SampleContext.tsx),
  // so scope ticks no longer change this controller's state or context value.

  // The listener is registered exactly once. A ref carries the latest state
  // and callbacks, so a slider drag or dialog toggle never re-attaches three
  // window listeners and never reads a stale closure.
  const shortcuts = {
    workspace,
    busy: busy !== null,
    photo,
    gallery,
    galleryOpen,
    helpOpen,
    activeLook,
    refStats,
    reference,
    spaceCompareRef,
    undo,
    redo,
    setWorkspace,
    setCompare,
    setStrength,
    setGalleryOpen,
    setSaveLookOpen,
    setHelpOpen,
    beginHistory,
    handleImportFolder,
    handleOpenPhoto,
    handleExport,
    handleSelectGalleryPhoto,
    handleMatch,
    handleApplyLook,
  };
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const s = shortcutsRef.current;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }

      // While the shortcut help is open the dialog owns Escape / ?, and all
      // other shortcuts stay inert so a keypress cannot change the photo.
      if (s.helpOpen) return;
      if (event.key === "?" || (event.key === "/" && event.shiftKey)) {
        event.preventDefault();
        s.setHelpOpen(true);
        return;
      }

      const modifier = event.ctrlKey || event.metaKey;
      if (modifier && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (modifier && event.key.toLowerCase() === "y") {
        event.preventDefault();
        s.redo();
        return;
      }

      if (event.key === "Escape" && s.workspace === "color") {
        event.preventDefault();
        s.setWorkspace("studio");
        return;
      }

      if (s.busy) return;

      if (event.code === "Space" && s.photo && !s.galleryOpen) {
        if (target?.matches("input, textarea, select, [contenteditable='true']")) return;
        event.preventDefault();
        if (!event.repeat) {
          s.spaceCompareRef.current = true;
          s.setCompare(true);
        }
      }
      if (event.key.toLowerCase() === "c" && s.photo && !modifier && !event.altKey) {
        s.setWorkspace("color");
      }
      if (modifier && event.key.toLowerCase() === "o") {
        event.preventDefault();
        if (event.shiftKey) void s.handleImportFolder();
        else void s.handleOpenPhoto();
      }
      if (modifier && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (s.activeLook) s.setSaveLookOpen(true);
        else if (s.refStats && s.reference) s.setSaveLookOpen(true);
      }
      if (modifier && event.key.toLowerCase() === "e") {
        event.preventDefault();
        void s.handleExport();
      }
      if (
        (event.key === "ArrowLeft" || event.key === "ArrowRight") &&
        !s.galleryOpen &&
        s.gallery.length > 1 &&
        s.photo
      ) {
        const index = s.gallery.findIndex((item) => item.path === s.photo?.path);
        const next = s.gallery[index + (event.key === "ArrowRight" ? 1 : -1)];
        if (next) {
          event.preventDefault();
          void s.handleSelectGalleryPhoto(next);
        }
      }
      if (event.key.toLowerCase() === "g" && !modifier && !event.altKey && s.gallery.length > 0) {
        s.setGalleryOpen(true);
      }
      if (event.key.toLowerCase() === "m" && !modifier && !event.altKey) {
        if (s.photo && s.reference) void s.handleMatch();
      }
      if (event.key.toLowerCase() === "a" && !modifier && !event.altKey) {
        if (s.photo && s.activeLook) void s.handleApplyLook(s.activeLook);
      }
      if (event.key === "[") {
        s.beginHistory();
        s.setStrength((value) => Math.max(0, Number((value - 0.05).toFixed(2))));
      }
      if (event.key === "]") {
        s.beginHistory();
        s.setStrength((value) => Math.min(1, Number((value + 0.05).toFixed(2))));
      }
    };

    const releaseSpaceCompare = () => {
      const s = shortcutsRef.current;
      if (!s.spaceCompareRef.current) return;
      s.spaceCompareRef.current = false;
      s.setCompare(false);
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
  }, []);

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
    activeLook?.cover ?? reference?.preview ?? activePreset?.cover ?? photo?.preview ?? null;
  const canSaveLook = !demo && Boolean(refStats && reference);
  const canExport = Boolean(photo);
  const busyBool = busy !== null;

  const historyState = {
    undo: editor.past.length > 0,
    redo: editor.future.length > 0,
  };

  return {
    demo,
    viewerRef,
    workspace,
    setWorkspace,
    photo,
    setPhoto,
    reference,
    setReference,
    suggestions,
    setSuggestions,
    suggesting,
    setSuggesting,
    compare,
    setCompare,
    spaceCompareRef,
    split,
    setSplit,
    busy,
    setBusy,
    error,
    setError,
    toast,
    setToast,
    importMs,
    setImportMs,
    matchMs,
    setMatchMs,
    gallery,
    setGallery,
    galleryOpen,
    setGalleryOpen,
    galleryProgress,
    setGalleryProgress,
    looks,
    setLooks,
    librarySelection,
    setLibrarySelection,
    saveLookOpen,
    setSaveLookOpen,
    helpOpen,
    setHelpOpen,
    exportFormat,
    setExportFormat,
    exportColorSpace,
    setExportColorSpace,
    exportBitDepth,
    setExportBitDepth,
    batchColorSpace,
    setBatchColorSpace,
    batchBitDepth,
    setBatchBitDepth,
    exportQuality,
    setExportQuality,
    batchQueue,
    setBatchQueue,
    batchOutputDir,
    setBatchOutputDir,
    batchFormat,
    setBatchFormat,
    batchQuality,
    setBatchQuality,
    batchNaming,
    setBatchNaming,
    batchIncludeCube,
    setBatchIncludeCube,
    batchProgress,
    setBatchProgress,
    batchResult,
    setBatchResult,
    batchStatuses,
    setBatchStatuses,
    editor,
    dispatch,
    adjustments,
    strength,
    lut,
    lutSize,
    refStats,
    activeLookId,
    activePresetId,
    setAdjustments,
    setStrength,
    setLut,
    setLutSize,
    setRefStats,
    setActiveLookId,
    setActivePresetId,
    batchCancelRef,
    activeLook,
    refreshLooks,
    beginHistory,
    clearHistory,
    undo,
    redo,
    applyMatchResult,
    loadPhotoPreview,
    handleOpenPhoto,
    handleImportFolder,
    handleSelectGalleryPhoto,
    handlePickReference,
    handleMatch,
    applyPresetState,
    handleApplyPreset,
    applyLookState,
    handleApplyLook,
    handleSaveLook,
    handleUpdateLook,
    handleUsePhotoCover,
    handleDeleteLook,
    handleCheckUpdate,
    handlePickBatchOutput,
    currentQueueEntry,
    addQueueEntry,
    handleAddCurrentToQueue,
    handleAddAllToQueue,
    handleBatchStart,
    handleCancelBatch,
    handleExport,
    handleImportCube,
    handleExportCube,
    handleSendToBatch,
    handleDownloadCube,
    handleExportOclook,
    handleImportOclook,
    handleAdjust,
    handleHslChange,
    handleWheelChange,
    handleCurvesChange,
    handleStrengthChange,
    handleResetAdjustments,
    handleGenerateSuggestions,
    handleApplySuggestion,
    handleApplyAllSuggestions,
    adjustmentsDirty,
    recipeMode,
    canSaveLook,
    canExport,
    busyBool,
    historyState,
    studio: {
      demo,
      photo,
      reference,
      gallery,
      lut,
      lutSize,
      strength,
      adjustments,
      compare,
      split,
      busy: busyBool,
      busyLabel: viewerBusyLabel,
      exportFormat,
      exportQuality,
      exportColorSpace,
      exportBitDepth,
      matchMs,
      importMs,
      canUndo: historyState.undo,
      canRedo: historyState.redo,
      canSaveLook,
      activeLook,
      activePreset,
      presetList: BUILT_IN_PRESETS,
      viewerRef,
      onUndo: undo,
      onRedo: redo,
      onCompareChange: setCompare,
      onSplitChange: setSplit,
      onOpenPhoto: () => void handleOpenPhoto(),
      onOpenGallery: () => setGalleryOpen(true),
      onClearRecent: clearRecentPhotos,
      onSelectPhoto: (entry: GalleryPhoto) => void handleSelectGalleryPhoto(entry),
      onPickReference: () => void handlePickReference(),
      onMatch: () => void handleMatch(),
      onApplyPreset: handleApplyPreset,
      onOpenColor: () => setWorkspace("color"),
      onStrengthChange: handleStrengthChange,
      onBegin: beginHistory,
      onAdjust: handleAdjust,
      onResetAdjustments: handleResetAdjustments,
      suggestions,
      suggesting,
      onGenerateSuggestions: () => void handleGenerateSuggestions(),
      onApplySuggestion: handleApplySuggestion,
      onApplyAllSuggestions: handleApplyAllSuggestions,
      onSaveLook: () => setSaveLookOpen(true),
      onExport: () => void handleExport(),
      onExportCube: () => void handleExportCube(),
      onImportCube: () => void handleImportCube(),
      onExportFormatChange: setExportFormat,
      onExportQualityChange: setExportQuality,
      onExportColorSpaceChange: setExportColorSpace,
      onExportBitDepthChange: setExportBitDepth,
      onNavigateLibrary: () => setWorkspace("library"),
      onFitScale: () => undefined,
      onError: setError,
    },
    color: {
      demo,
      photo,
      lut,
      lutSize,
      strength,
      adjustments,
      compare,
      split,
      busyLabel: viewerBusyLabel,
      viewerRef,
      onBack: () => setWorkspace("studio"),
      onReset: handleResetAdjustments,
      onCompareChange: setCompare,
      onSplitChange: setSplit,
      onOpenPhoto: () => void handleOpenPhoto(),
      onError: setError,
      onBegin: beginHistory,
      onAdjust: handleAdjust,
      onHslChange: handleHslChange,
      onWheelChange: handleWheelChange,
      onCurvesChange: handleCurvesChange,
      onApply: () => {
        setWorkspace("studio");
        setToast("调色已应用。");
      },
    },
    library: {
      presets: BUILT_IN_PRESETS,
      looks,
      selection: librarySelection,
      photo,
      gallery,
      demo,
      busy: busyBool,
      activePresetId,
      activeLookId,
      onSelect: setLibrarySelection,
      onApplyPreset: handleApplyPreset,
      onApplyLook: (look: LookItem) => void handleApplyLook(look),
      onImportCube: () => void handleImportCube(),
      onSendToBatch: (selection: Exclude<LibrarySelection, null>) =>
        void handleSendToBatch(selection),
      onDownloadCube: handleDownloadCube,
      onImportOclook: () => void handleImportOclook(),
      onExportOclook: (look: LookItem) => void handleExportOclook(look),
      onUpdateLook: handleUpdateLook,
      onUsePhotoCover: handleUsePhotoCover,
      onDeleteLook: handleDeleteLook,
      onOpenPhoto: () => void handleOpenPhoto(),
    },
    batch: {
      photo,
      gallery,
      queue: batchQueue,
      recipeName,
      recipeCover,
      recipeMode,
      strength,
      lutSize,
      hasLut: Boolean(lut),
      hasReferenceStats: Boolean(refStats),
      format: batchFormat,
      quality: batchQuality,
      colorSpace: batchColorSpace,
      bitDepth: resolveExportBitDepth(batchFormat, batchBitDepth),
      naming: batchNaming,
      includeCube: batchIncludeCube,
      outputDir: batchOutputDir,
      busy: busy === "batch",
      progress: batchProgress,
      result: batchResult,
      statuses: batchStatuses,
      onAddCurrent: handleAddCurrentToQueue,
      onAddAll: handleAddAllToQueue,
      onImportFolder: () => void handleImportFolder(),
      onRemove: (path: string) =>
        setBatchQueue((current) => current.filter((entry) => entry.path !== path)),
      onClear: () => {
        setBatchQueue([]);
        setBatchStatuses({});
        setBatchResult(null);
        setBatchProgress(null);
      },
      onFormatChange: setBatchFormat,
      onQualityChange: setBatchQuality,
      onColorSpaceChange: setBatchColorSpace,
      onBitDepthChange: setBatchBitDepth,
      onNamingChange: setBatchNaming,
      onIncludeCubeChange: setBatchIncludeCube,
      onPickOutput: () => void handlePickBatchOutput(),
      onStart: () => void handleBatchStart(),
      onCancel: () => void handleCancelBatch(),
      onOpenPhoto: () => setWorkspace("studio"),
    },
  };
}
