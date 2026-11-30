import { useCallback, useEffect, useRef, useState } from "react";
import Header from "./components/Header";
import Inspector from "./components/Inspector";
import ReferencePanel from "./components/ReferencePanel";
import StatusBar from "./components/StatusBar";
import Viewer from "./components/Viewer";
import Filmstrip from "./components/Filmstrip";
import GalleryModal from "./components/GalleryModal";
import type { ViewerHandle } from "./components/Viewer";
import { AlertIcon, GridIcon, XIcon } from "./components/Icons";
import {
  batchExport,
  cancelBatch,
  checkUpdate,
  decodeLut,
  deleteLook,
  emptyAdjustments,
  encodeLut,
  errorMessage,
  exportCube,
  exportPhoto,
  importCube,
  importFolder,
  importImage,
  isTauri,
  listLooks,
  matchColors,
  matchWithStats,
  onBatchProgress,
  onGalleryProgress,
  pickCubePath,
  pickFolder,
  pickImagePath,
  pickSavePath,
  renameLook,
  saveLook,
  setLookAlbum,
  setLookCover,
  type Adjustments,
} from "./lib/api";
import type {
  BatchExportResult,
  BatchMode,
  BatchProgress,
  ExportPhotoResult,
  GalleryPhoto,
  GalleryProgress,
  ImportedImage,
  LookItem,
  MatchResult,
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
  formatMs,
  suggestCubePath,
  suggestJpegPath,
} from "./lib/format";

type BusyKind =
  | "import"
  | "gallery"
  | "reference"
  | "match"
  | "export"
  | "cube"
  | "look"
  | "batch"
  | "benchmark"
  | "update"
  | null;

const LUT_SIZE = 33;

export default function App() {
  const demo = !isTauri();
  const viewerRef = useRef<ViewerHandle | null>(null);

  const [photo, setPhoto] = useState<ImportedImage | null>(null);
  const [reference, setReference] = useState<ImportedImage | null>(null);
  const [lut, setLut] = useState<Uint8Array | null>(null);
  const [lutSize, setLutSize] = useState(LUT_SIZE);
  const [strength, setStrength] = useState(0.75);
  const [adjustments, setAdjustments] = useState<Adjustments>(emptyAdjustments);
  const [compare, setCompare] = useState(false);
  const [split, setSplit] = useState(0.5);
  const [busy, setBusy] = useState<BusyKind>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [importMs, setImportMs] = useState<number | null>(null);
  const [matchMs, setMatchMs] = useState<number | null>(null);
  const [exportResult, setExportResult] = useState<ExportPhotoResult | null>(
    null,
  );
  const [benchmarkFps, setBenchmarkFps] = useState<number | null>(null);
  const [gallery, setGallery] = useState<GalleryPhoto[]>([]);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryProgress, setGalleryProgress] = useState<GalleryProgress | null>(null);
  const [refStats, setRefStats] = useState<string | null>(null);
  const [looks, setLooks] = useState<LookItem[]>([]);
  const [activeLookId, setActiveLookId] = useState<string | null>(null);
  const [batchMode, setBatchMode] = useState<BatchMode>("adaptive");
  const [batchOutputDir, setBatchOutputDir] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<BatchProgress | null>(null);
  const [batchResult, setBatchResult] = useState<BatchExportResult | null>(null);

  const activeLook = looks.find((look) => look.id === activeLookId) ?? null;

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
        const unlistenBatch = await onBatchProgress(setBatchProgress);
        if (disposed) {
          unlistenGallery();
          unlistenBatch();
        } else {
          unlisteners.push(unlistenGallery, unlistenBatch);
        }
      } catch {
        // Event wiring is best-effort; commands still return their final results.
      }
    };
    void register();
    return () => {
      disposed = true;
      unlisteners.forEach((unlisten) => unlisten());
    };
  }, []);

  const applyMatchResult = useCallback((result: MatchResult) => {
    setLut(decodeLut(result.lutB64));
    setLutSize(result.lutSize);
    setMatchMs(result.elapsedMs);
    setRefStats(result.refStats);
    setExportResult(null);
    setBenchmarkFps(null);
  }, []);

  const loadPhotoPreview = useCallback(
    async (path: string, stats: string | null) => {
      setBusy("import");
      try {
        const imported = await importImage(path);
        setPhoto(imported);
        setImportMs(imported.elapsedMs);
        if (stats) {
          setLut(null);
          setMatchMs(null);
          applyMatchResult(await matchWithStats(path, stats, LUT_SIZE));
        } else {
          setLut(null);
          setMatchMs(null);
          setRefStats(null);
          setCompare(false);
        }
      } finally {
        setBusy(null);
      }
    },
    [applyMatchResult],
  );

  const handleOpenPhoto = useCallback(async () => {
    setError(null);
    try {
      if (demo) {
        setBusy("import");
        const target = await makeDemoTarget();
        setPhoto(target);
        setImportMs(target.elapsedMs);
        if (!reference) {
          setReference(await makeDemoReference());
        }
        setGallery([]);
        setLut(null);
        setMatchMs(null);
        setRefStats(null);
        setActiveLookId(null);
        setExportResult(null);
        setBenchmarkFps(null);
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
      if (refStats) {
        setLut(null);
        setMatchMs(null);
        applyMatchResult(await matchWithStats(path, refStats, LUT_SIZE));
      } else {
        setLut(null);
        setMatchMs(null);
        setCompare(false);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [applyMatchResult, demo, refStats, reference]);

  const handleImportFolder = useCallback(async () => {
    setError(null);
    const folder = await pickFolder("选择照片文件夹");
    if (!folder) return;

    setBusy("gallery");
    setGalleryProgress(null);
    setBatchResult(null);
    try {
      const result = await importFolder(folder);
      if (result.photos.length === 0) {
        throw new Error("没有可用的照片，请检查文件夹中的 JPG / PNG / WebP。");
      }
      setGallery(result.photos);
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
        setExportResult(null);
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
      setExportResult(null);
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
      setExportResult(null);
      setBenchmarkFps(null);
      setCompare(true);
      setSplit(0.5);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [applyMatchResult, demo, photo, reference]);

  const handleSaveLook = useCallback(
    async (name: string): Promise<boolean> => {
      if (!isTauri()) return false;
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
        setToast(`已保存 Look：${saved.name}`);
        return true;
      } catch (cause) {
        setError(errorMessage(cause));
        return false;
      } finally {
        setBusy(null);
      }
    },
    [adjustments, refStats, reference, refreshLooks, strength],
  );

  const handleApplyLook = useCallback(
    async (look: LookItem) => {
      if (!photo) {
        setError("请先打开一张照片，再应用 Look。");
        return;
      }
      setError(null);
      setBusy("match");
      try {
        const result = await matchWithStats(photo.path, look.refStats, LUT_SIZE);
        applyMatchResult(result);
        setStrength(look.strength);
        setAdjustments({ ...emptyAdjustments(), ...look.adjustments });
        setActiveLookId(look.id);
        setCompare(true);
        setSplit(0.5);
        setToast(`已应用 Look：${look.name}`);
      } catch (cause) {
        setError(errorMessage(cause));
      } finally {
        setBusy(null);
      }
    },
    [applyMatchResult, photo],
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
        await refreshLooks();
        setToast(`已删除 Look：${look.name}`);
      } catch (cause) {
        setError(errorMessage(cause));
      }
    },
    [activeLookId, refreshLooks],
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
        setToast(
          `发现新版本 ${status.latestVersion}（当前 ${status.currentVersion}）`,
        );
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

  const handleBatchExport = useCallback(async () => {
    if (!isTauri()) return;
    if (gallery.length === 0) {
      setError("请先导入照片文件夹。");
      return;
    }
    if (batchMode === "adaptive" && !refStats) {
      setError("先匹配色彩或应用 Look，才能进行自适应批量。");
      return;
    }
    if (batchMode === "fixed" && !lut) {
      setError("先匹配色彩生成 LUT，才能进行固定批量。");
      return;
    }

    setError(null);
    setBatchProgress(null);
    setBatchResult(null);
    setBusy("batch");
    try {
      const result = await batchExport({
        photoPaths: gallery.map((item) => item.path),
        outputDir: batchOutputDir,
        mode: batchMode,
        refStats: batchMode === "adaptive" ? refStats : null,
        lutB64: batchMode === "fixed" && lut ? encodeLut(lut) : null,
        lutSize,
        strength,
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
  }, [adjustments, batchMode, batchOutputDir, gallery, lut, lutSize, refStats, strength]);

  const handleCancelBatch = useCallback(async () => {
    try {
      await cancelBatch();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, []);

  const handleExport = useCallback(async () => {
    if (!photo || !lut) {
      setError("请先生成自适应 Look，再导出成片。");
      return;
    }

    setError(null);
    try {
      if (demo) {
        setBusy("export");
        const started = performance.now();
        const blob = await viewerRef.current?.toBlob("image/jpeg", 0.92);
        if (!blob) throw new Error("预览尚未就绪，无法导出。");
        downloadBlob(blob, "opencolorby-demo.jpg");
        setExportResult({
          outputPath: "浏览器下载 / opencolorby-demo.jpg",
          width: photo.width,
          height: photo.height,
          bytes: blob.size,
          elapsedMs: Math.round(performance.now() - started),
        });
        setToast("示例成片已下载。");
        return;
      }

      const outputPath = await pickSavePath(
        suggestJpegPath(photo.path),
        "JPEG 图片",
        "jpg",
      );
      if (!outputPath) return;

      setBusy("export");
      const result = await exportPhoto({
        photoPath: photo.path,
        outputPath: ensureExtension(outputPath, ".jpg"),
        lutB64: encodeLut(lut),
        lutSize,
        strength,
        adjustments,
      });
      setExportResult(result);
      setToast(`已导出：${fileName(result.outputPath)}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [adjustments, demo, lut, lutSize, photo, strength]);

  const handleImportCube = useCallback(async () => {
    if (demo) return;
    setError(null);
    const path = await pickCubePath();
    if (!path) return;
    setBusy("cube");
    try {
      const result = await importCube(path);
      setLut(decodeLut(result.lutB64));
      setLutSize(result.lutSize);
      setMatchMs(result.elapsedMs);
      setRefStats(null);
      setActiveLookId(null);
      setExportResult(null);
      setBenchmarkFps(null);
      setCompare(true);
      setToast(`已导入 LUT：${fileName(path)} · ${result.lutSize}³`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [demo]);

  const handleExportCube = useCallback(async () => {
    if (!lut) {
      setError("请先生成自适应 Look。");
      return;
    }

    setError(null);
    try {
      if (demo) {
        setBusy("cube");
        const contents = cubeFromLut(lut, lutSize);
        downloadText(contents, "opencolorby-look.cube");
        setToast("示例 .cube 已下载。");
        return;
      }

      const basePath = photo?.path ?? "opencolorby-look.jpg";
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

  const handleBenchmark = useCallback(async () => {
    if (!photo) {
      setError("请先打开一张照片。");
      return;
    }

    setError(null);
    setBusy("benchmark");
    try {
      const fps = (await viewerRef.current?.benchmark(120)) ?? 0;
      setBenchmarkFps(fps);
      if (fps <= 0) {
        setError("预览尚未就绪，无法运行基准。");
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }, [photo]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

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
      if (busy !== null) return;

      if (event.code === "Space" && photo) {
        event.preventDefault();
        setCompare((value) => !value);
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "o") {
        event.preventDefault();
        if (event.shiftKey) {
          if (!demo) void handleImportFolder();
        } else {
          void handleOpenPhoto();
        }
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (refStats && reference) void handleSaveLook("");
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "e") {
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
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        gallery.length > 0
      ) {
        setGalleryOpen(true);
      }
      if (event.key.toLowerCase() === "m" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (photo && reference) void handleMatch();
      }
      if (event.key.toLowerCase() === "a" && !event.ctrlKey && !event.metaKey && !event.altKey) {
        if (photo && activeLook) void handleApplyLook(activeLook);
      }
      if (event.key === "[") {
        setStrength((value) => Math.max(0, Number((value - 0.05).toFixed(2))));
      }
      if (event.key === "]") {
        setStrength((value) => Math.min(1, Number((value + 0.05).toFixed(2))));
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    activeLook,
    busy,
    demo,
    gallery,
    galleryOpen,
    handleApplyLook,
    handleExport,
    handleImportFolder,
    handleMatch,
    handleOpenPhoto,
    handleSaveLook,
    handleSelectGalleryPhoto,
    photo,
    refStats,
    reference,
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
                    ? `正在批量导出… ${batchProgress?.done ?? 0}/${batchProgress?.total ?? gallery.length}`
                    : busy === "benchmark"
                      ? "正在测量 120 帧预览…"
                      : null;

  const canMatch = Boolean(photo && reference);
  const canExport = Boolean(photo && lut);
  const canSaveLook = !demo && Boolean(refStats && reference);
  const viewerBusyLabel = busy === "batch" || busy === "look" ? null : busyLabel;

  return (
    <div className="app">
      <Header
        onOpenPhoto={() => void handleOpenPhoto()}
        onImportFolder={() => void handleImportFolder()}
        onPickReference={() => void handlePickReference()}
        onMatch={() => void handleMatch()}
        canMatch={canMatch}
        busy={busy}
        demo={demo}
      />

      <main className="workspace">
        <ReferencePanel
          reference={reference}
          match={
            lut && matchMs !== null
              ? { lutSize, elapsedMs: matchMs }
              : null
          }
          onPick={() => void handlePickReference()}
          busy={busy}
        />

        <section className="stage-column">
          <div className="stage-head">
            <div className="stage-title">
              <span className="eyebrow">PREVIEW</span>
              <h1 title={photo?.path}>
                {photo ? fileName(photo.path) : "未打开照片"}
              </h1>
            </div>
            <div className="stage-head-right">
              {gallery.length > 1 && (
                <span className="stage-metric">←/→ 切图</span>
              )}
              {importMs !== null && (
                <span className="stage-metric">导入 {formatMs(importMs)}</span>
              )}
              {gallery.length > 0 && (
                <button
                  type="button"
                  className="stage-action"
                  onClick={() => setGalleryOpen(true)}
                  title="打开图库 (G)"
                >
                  <GridIcon size={13} />
                  图库 {gallery.length}
                </button>
              )}
              <span className={`chip ${lut ? "chip-accent" : ""}`}>
                {lut
                  ? activeLook
                    ? `LOOK · ${lutSize}³`
                    : `自适应 LOOK · ${lutSize}³`
                  : "原始图像"}
              </span>
            </div>
          </div>

          <Viewer
            ref={viewerRef}
            image={photo}
            lut={lut}
            lutSize={lutSize}
            strength={strength}
            adjustments={adjustments}
            compare={compare}
            split={split}
            onSplitChange={setSplit}
            onOpenPhoto={() => void handleOpenPhoto()}
            onError={setError}
            busyLabel={viewerBusyLabel}
            demo={demo}
          />

          <Filmstrip
            photos={gallery}
            activePath={photo?.path ?? null}
            disabled={busy !== null}
            onSelect={(entry) => void handleSelectGalleryPhoto(entry)}
          />
        </section>

        <Inspector
          strength={strength}
          onStrengthChange={setStrength}
          adjustments={adjustments}
          onAdjustmentChange={(key, value) =>
            setAdjustments((current) => ({ ...current, [key]: value }))
          }
          onHslChange={(band, channel, value) =>
            setAdjustments((current) => {
              const hsl = current.hsl.map(
                (row) => [...row] as [number, number, number],
              );
              hsl[band][channel] = value;
              return { ...current, hsl };
            })
          }
          onResetAdjustments={() => setAdjustments(emptyAdjustments())}
          compare={compare}
          onCompareChange={setCompare}
          hasLut={Boolean(lut)}
          hasPhoto={Boolean(photo)}
          lutSize={lutSize}
          canExport={canExport}
          onExport={() => void handleExport()}
          onExportCube={() => void handleExportCube()}
          onImportCube={() => void handleImportCube()}
          onBenchmark={() => void handleBenchmark()}
          busy={busy}
          matchMs={matchMs}
          exportResult={exportResult}
          benchmarkFps={benchmarkFps}
          demo={demo}
          photosCount={gallery.length}
          looks={looks}
          activeLookId={activeLook?.id ?? null}
          canSaveLook={canSaveLook}
          onSaveLook={handleSaveLook}
          onApplyLook={(look) => void handleApplyLook(look)}
          onUpdateLook={(look, name, album, clearCover) =>
            void handleUpdateLook(look, name, album, clearCover)
          }
          onUsePhotoCover={(look) => void handleUsePhotoCover(look)}
          onDeleteLook={(look) => void handleDeleteLook(look)}
          batchMode={batchMode}
          onBatchModeChange={setBatchMode}
          canBatchAdaptive={Boolean(refStats)}
          batchOutputDir={batchOutputDir}
          onPickBatchOutput={() => void handlePickBatchOutput()}
          onBatchExport={() => void handleBatchExport()}
          onCancelBatch={() => void handleCancelBatch()}
          batchProgress={batchProgress}
          batchResult={batchResult}
        />
      </main>

      <StatusBar
        photo={photo}
        reference={reference}
        strength={strength}
        lutSize={lutSize}
        hasLut={Boolean(lut)}
        photoCount={gallery.length}
        demo={demo}
        updateBusy={busy === "update"}
        onCheckUpdate={() => void handleCheckUpdate()}
      />

      {galleryOpen && (
        <GalleryModal
          photos={gallery}
          activePath={photo?.path ?? null}
          onSelect={(entry) => void handleSelectGalleryPhoto(entry)}
          onClose={() => setGalleryOpen(false)}
        />
      )}

      {(error || toast) && (
        <div className="toast-layer">
          {error && (
            <div className="toast toast-error" role="alert">
              <span className="toast-icon">
                <AlertIcon size={16} />
              </span>
              <span className="toast-message">{error}</span>
              <button
                type="button"
                className="toast-close"
                onClick={() => setError(null)}
                aria-label="关闭错误提示"
              >
                <XIcon size={15} />
              </button>
            </div>
          )}
          {toast && (
            <div className="toast toast-success" role="status">
              <span className="toast-dot" />
              <span className="toast-message">{toast}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}