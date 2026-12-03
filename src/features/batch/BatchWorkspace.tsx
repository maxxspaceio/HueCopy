import { useEffect, useState } from "react";
import { useAppState } from "../../state/AppContext";
import MaterialIcon from "../../components/MaterialIcon";
import Slider from "../../components/Slider";
import { estimateBatchOutput } from "../../lib/api";
import { getBackend } from "../../lib/backend";
import {
  DrawerCloseButton,
  DrawerControls,
  DrawerScrim,
  DrawerToggle,
  useWorkspaceDrawer,
} from "../../components/WorkspaceDrawer";
import type {
  BatchExportResult,
  BatchMode,
  BatchProgress,
  ExportFormat,
  GalleryPhoto,
  ImportedImage,
  OutputColorSpace,
} from "../../lib/api";
import { formatBytes, fileName } from "../../lib/format";

export interface QueueStatus {
  ok: boolean;
  error: string | null;
}

interface BatchWorkspaceProps {
  photo: ImportedImage | null;
  gallery: GalleryPhoto[];
  queue: GalleryPhoto[];
  recipeName: string;
  recipeCover: string | null;
  recipeMode: BatchMode;
  strength: number;
  lutSize: number;
  hasLut: boolean;
  hasReferenceStats: boolean;
  format: ExportFormat;
  quality: number;
  colorSpace: OutputColorSpace;
  bitDepth: 8 | 16;
  naming: string;
  includeCube: boolean;
  outputDir: string | null;
  busy: boolean;
  progress: BatchProgress | null;
  result: BatchExportResult | null;
  statuses: Record<string, QueueStatus>;
  onAddCurrent: () => void;
  onAddAll: () => void;
  onImportFolder: () => void;
  onRemove: (path: string) => void;
  onClear: () => void;
  onFormatChange: (format: ExportFormat) => void;
  onQualityChange: (quality: number) => void;
  onColorSpaceChange: (colorSpace: OutputColorSpace) => void;
  onBitDepthChange: (bitDepth: 8 | 16) => void;
  onNamingChange: (naming: string) => void;
  onIncludeCubeChange: (include: boolean) => void;
  onPickOutput: () => void;
  onStart: () => void;
  onCancel: () => void;
  onOpenPhoto: () => void;
}

export default function BatchWorkspace() {
  const props: BatchWorkspaceProps = useAppState().batch;
  const {
    photo,
    gallery,
    queue,
    recipeName,
    recipeCover,
    recipeMode,
    strength,
    lutSize,
    hasLut,
    hasReferenceStats,
    format,
    quality,
    colorSpace,
    bitDepth,
    naming,
    includeCube,
    outputDir,
    busy,
    progress,
    result,
    statuses,
  } = props;

  const done = progress?.done ?? (result ? result.exported + result.failed : 0);
  const total = progress?.total ?? (result ? result.exported + result.failed : 0);
  const percent = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const cubeDisabled = recipeMode === "adaptive" || !hasLut;
  const drawer = useWorkspaceDrawer();
  const [estimate, setEstimate] = useState<Awaited<ReturnType<typeof estimateBatchOutput>> | null>(
    null,
  );
  const desktop = !getBackend().isDemo;

  useEffect(() => {
    if (queue.length === 0 || !desktop) {
      setEstimate(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void estimateBatchOutput({
        paths: queue.map((entry) => entry.path),
        format,
        quality,
        bitDepth,
      })
        .then((value) => {
          if (active) setEstimate(value);
        })
        .catch(() => {
          if (active) setEstimate(null);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [bitDepth, desktop, format, quality, queue]);

  return (
    <div className={`batch-grid-layout drawer-host${drawer.openRail ? " drawer-open" : ""}`}>
      <section className="batch-main">
        <DrawerControls>
          <DrawerToggle
            side="right"
            label="导出设置"
            icon="dynamic_feed"
            railId="batch-settings"
            open={drawer.openRail === "right"}
            onToggle={drawer.toggleRail}
          />
        </DrawerControls>
        <div className="batch-banner">
          <div className="batch-banner-left">
            {recipeCover ? (
              <img className="batch-cover" src={recipeCover} alt={recipeName} />
            ) : (
              <span
                className="batch-cover"
                style={{ display: "flex", alignItems: "center", justifyContent: "center" }}
              >
                <MaterialIcon name="tune" size={22} />
              </span>
            )}
            <div className="batch-banner-text">
              <div className="batch-banner-title-row">
                <h1>{recipeName}</h1>
                <span className="strength-badge">强度 {Math.round(strength * 100)}%</span>
              </div>
              <p>
                {recipeMode === "adaptive"
                  ? `自适应匹配 · 逐张计算 LUT ${lutSize}³ · 保留全部调色参数`
                  : hasLut
                    ? `固定 LUT ${lutSize}³ · 保留全部调色参数`
                    : "调色参数配方 · 无 LUT，逐张应用调色"}
              </p>
            </div>
          </div>
          <button type="button" className="btn btn-secondary" onClick={props.onOpenPhoto}>
            <MaterialIcon name="tune" size={16} />
            回到工作台
          </button>
        </div>

        <div className="queue-head">
          <div className="queue-title-row">
            <h2>待处理队列</h2>
            <span className="queue-summary">{queue.length} 张照片</span>
          </div>
          <div className="dock-actions">
            <button
              type="button"
              className="btn-link"
              onClick={props.onAddCurrent}
              disabled={!photo || busy}
            >
              添加当前照片
            </button>
            <button
              type="button"
              className="btn-link"
              onClick={props.onAddAll}
              disabled={gallery.length === 0 || busy}
            >
              全部加入
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={props.onImportFolder}
              disabled={busy}
            >
              <MaterialIcon name="folder_open" size={14} />
              导入文件夹
            </button>
            <button
              type="button"
              className="btn-link"
              onClick={props.onClear}
              disabled={queue.length === 0 || busy}
            >
              清空
            </button>
          </div>
        </div>

        <div className="queue-grid">
          {queue.map((entry) => {
            const status = statuses[entry.path];
            const state = status ? (status.ok ? "done" : "error") : busy ? "processing" : "queued";
            return (
              <div
                key={entry.path}
                className={`queue-card ${state === "processing" ? "is-processing" : ""} ${
                  state === "error" ? "is-error" : ""
                }`}
              >
                <img className="queue-thumb" src={entry.thumb} alt={entry.name} />
                <div className="queue-body">
                  <div className="queue-row">
                    <span className="queue-name" title={entry.path}>
                      {entry.name}
                    </span>
                    <span className={`queue-state is-${state}`}>
                      {state === "done" && <MaterialIcon name="check_circle" size={13} />}
                      {state === "error" && <MaterialIcon name="error" size={13} />}
                      {state === "processing" && <span className="spinner" />}
                      {state === "done"
                        ? "完成"
                        : state === "error"
                          ? "失败"
                          : state === "processing"
                            ? "处理中"
                            : "等待"}
                    </span>
                  </div>
                  <span className="queue-meta">
                    {status?.error
                      ? status.error
                      : `${format.toUpperCase()} · ${
                          format === "jpg"
                            ? `${quality}%`
                            : format === "tiff"
                              ? `${bitDepth}-bit 容器`
                              : "无损"
                        } · ${naming.replace("{name}", "…")}`}
                  </span>
                  <div className="queue-row">
                    <span className="queue-meta">
                      {entry.path.split(/[\\/]/).slice(-2, -1)[0] ?? "项目"}
                    </span>
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() => props.onRemove(entry.path)}
                      disabled={busy}
                    >
                      移除
                    </button>
                  </div>
                </div>
              </div>
            );
          })}

          {queue.length === 0 && (
            <div className="queue-empty">
              <MaterialIcon name="dynamic_feed" size={26} />
              <span className="body-md">队列还是空的</span>
              <span className="body-sm">导入一个文件夹，或把当前照片加入队列后开始批量导出。</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={props.onImportFolder}
              >
                选择照片文件夹
              </button>
            </div>
          )}
        </div>

        {(busy || result) && (
          <div className="panel">
            <div className="settings-row" style={{ marginBottom: 8 }}>
              <span className="label-sm muted">
                {busy ? "正在导出" : result?.canceled ? "已取消" : "导出完成"}
              </span>
              <span className="mono-sm">
                {done}/{total || queue.length} · {percent}%
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${percent}%` }} />
            </div>
          </div>
        )}

        {result && (
          <div className={`batch-result ${result.failed > 0 ? "is-error" : "is-success"}`}>
            <span className="body-sm">
              {result.canceled ? "任务已取消" : "批量导出完成"} · 成功 {result.exported} 张
              {result.failed > 0 ? ` · 失败 ${result.failed} 张` : ""}
            </span>
            <span className="mono-sm muted" title={result.outputDir}>
              {result.outputDir}
            </span>
            <span className="mono-sm muted">
              耗时 {(result.elapsedMs / 1000).toFixed(1)}s
              {result.failed > 0 ? ` · 首个错误：${result.errors[0]?.error ?? "未知"}` : ""}
            </span>
          </div>
        )}
      </section>

      <aside
        id="batch-settings"
        className={`batch-settings drawer-rail drawer-rail-right${drawer.openRail === "right" ? " is-open" : ""}`}
      >
        <DrawerCloseButton label="导出设置" onClose={drawer.closeRail} />
        <h2 className="settings-title">导出设置</h2>

        <div className="settings-group">
          <span className="settings-label">文件格式</span>
          <div className="segmented">
            <button
              type="button"
              className={format === "jpg" ? "is-active" : ""}
              onClick={() => props.onFormatChange("jpg")}
            >
              JPG
            </button>
            <button
              type="button"
              className={format === "png" ? "is-active" : ""}
              onClick={() => props.onFormatChange("png")}
            >
              PNG
            </button>
            <button
              type="button"
              className={format === "tiff" ? "is-active" : ""}
              onClick={() => props.onFormatChange("tiff")}
            >
              TIFF
            </button>
          </div>
          <span className="form-hint">
            {format === "jpg"
              ? "体积小，适合分享与交付；质量可在下方调整。"
              : format === "png"
                ? "无损 PNG，适合继续后期；不应用 JPEG 压缩。"
                : "TIFF 保留完整分辨率；8-bit 调色结果可写入 16-bit 容器。"}
          </span>
        </div>

        <Slider
          label="JPEG 质量"
          value={quality}
          min={40}
          max={100}
          step={1}
          tone="amber"
          format={(value) => `${Math.round(value)}%`}
          onChange={props.onQualityChange}
          disabled={format !== "jpg"}
        />

        {format === "tiff" && (
          <div className="settings-group">
            <span className="settings-label">TIFF 位深</span>
            <div className="segmented">
              <button
                type="button"
                className={bitDepth === 8 ? "is-active" : ""}
                onClick={() => props.onBitDepthChange(8)}
              >
                8-bit
              </button>
              <button
                type="button"
                className={bitDepth === 16 ? "is-active" : ""}
                onClick={() => props.onBitDepthChange(16)}
              >
                16-bit 容器
              </button>
            </div>
          </div>
        )}

        <div className="settings-group">
          <span className="settings-label">色彩空间</span>
          <div className="segmented">
            <button
              type="button"
              className={colorSpace === "srgb" ? "is-active" : ""}
              onClick={() => props.onColorSpaceChange("srgb")}
            >
              sRGB
            </button>
            <button
              type="button"
              className={colorSpace === "display-p3" ? "is-active" : ""}
              onClick={() => props.onColorSpaceChange("display-p3")}
            >
              Display P3
            </button>
          </div>
          <span className="form-hint">导出时转换到目标色彩空间，并嵌入对应 ICC 配置。</span>
        </div>

        <div className="settings-group">
          <span className="settings-label">文件命名</span>
          <input
            className="text-input"
            value={naming}
            spellCheck={false}
            placeholder="{name}_HueCopy"
            onChange={(event) => props.onNamingChange(event.target.value)}
          />
          <span className="form-hint">
            使用 {"{name}"} 代表原文件名，例如 photo_HueCopy.jpg；重名会自动追加序号。
          </span>
        </div>

        <div className="settings-group">
          <span className="settings-label">LUT 随包导出</span>
          <label className={`checkbox-row ${cubeDisabled ? "is-disabled" : ""}`}>
            <span className="body-sm">
              同时写出 .cube 配方
              <span className="form-hint" style={{ display: "block" }}>
                {recipeMode === "adaptive"
                  ? "自适应批量逐张生成 LUT，没有单一配方可导出。"
                  : hasLut
                    ? "将当前固定 LUT 写入输出目录。"
                    : "当前配方为纯调色参数，没有可导出的 LUT。"}
              </span>
            </span>
            <input
              type="checkbox"
              className="checkbox"
              checked={includeCube && !cubeDisabled}
              disabled={cubeDisabled || busy}
              onChange={(event) => props.onIncludeCubeChange(event.target.checked)}
            />
          </label>
        </div>

        <div className="settings-group">
          <span className="settings-label">输出目录</span>
          <button type="button" className="path-box" onClick={props.onPickOutput}>
            <MaterialIcon name="folder" size={15} />
            <span title={outputDir ?? undefined}>
              {outputDir ?? "与第一张照片同目录 / HueCopy-output"}
            </span>
            <MaterialIcon name="chevron_right" size={15} />
          </button>
        </div>

        <div className="batch-summary">
          <div className="summary-row">
            <span className="label-sm muted">任务摘要</span>
            <span className="mono-sm">
              {queue.length} 张 · {format.toUpperCase()} ·{" "}
              {recipeMode === "adaptive" ? "自适应" : "固定"}
            </span>
          </div>
          <div className="summary-row">
            <span className="label-sm muted">预计输出体积</span>
            <span className="mono-sm">
              {estimate
                ? estimate.minBytes === estimate.maxBytes
                  ? formatBytes(estimate.minBytes)
                  : `${formatBytes(estimate.minBytes)} – ${formatBytes(estimate.maxBytes)}`
                : "计算中 / 不可用"}
            </span>
          </div>
          <span className="form-hint">
            根据原图尺寸、格式和质量估算，并非编码后的精确大小
            {estimate?.failed ? `；${estimate.failed} 张无法读取尺寸` : ""}。
          </span>
          <div className="summary-row">
            <span className="label-sm muted">参考统计</span>
            <span className="mono-sm">{hasReferenceStats ? "就绪" : "无（参数模式）"}</span>
          </div>
          {busy ? (
            <button
              type="button"
              className="btn btn-secondary btn-block btn-lg"
              onClick={props.onCancel}
            >
              <MaterialIcon name="stop_circle" size={16} />
              取消任务
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary btn-block btn-lg"
              onClick={props.onStart}
              disabled={queue.length === 0}
            >
              <MaterialIcon name="play_arrow" size={16} />
              开始批量导出 · {queue.length} 张
            </button>
          )}
          <span className="mono-sm muted" style={{ textAlign: "center" }}>
            {queue[0] ? fileName(queue[0].path) : "等待添加照片"}
          </span>
        </div>
      </aside>
      <DrawerScrim open={drawer.openRail !== null} onClose={drawer.closeRail} />
    </div>
  );
}
