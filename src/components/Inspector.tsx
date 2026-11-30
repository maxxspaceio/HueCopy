import { useState } from "react";
import type { CSSProperties } from "react";
import type {
  Adjustments,
  BatchExportResult,
  BatchMode,
  BatchProgress,
  ExportPhotoResult,
  LookItem,
} from "../lib/api";
import { fileName, formatBytes, formatFps, formatMs } from "../lib/format";
import BatchPanel from "./BatchPanel";
import LookPanel from "./LookPanel";
import {
  CompareIcon,
  CubeIcon,
  DownloadIcon,
  GaugeIcon,
  RefreshIcon,
  SlidersIcon,
  ZapIcon,
} from "./Icons";

type NumericAdjustKey =
  | "exposure"
  | "contrast"
  | "highlights"
  | "shadows"
  | "temperature"
  | "tint"
  | "vibrance"
  | "saturation"
  | "clarity";

const ADJUST_CONTROLS: Array<{
  key: NumericAdjustKey;
  label: string;
  min: number;
  max: number;
  step: number;
}> = [
  { key: "exposure", label: "曝光", min: -2, max: 2, step: 0.05 },
  { key: "contrast", label: "对比度", min: -1, max: 1, step: 0.01 },
  { key: "highlights", label: "高光", min: -1, max: 1, step: 0.01 },
  { key: "shadows", label: "阴影", min: -1, max: 1, step: 0.01 },
  { key: "temperature", label: "色温", min: -1, max: 1, step: 0.01 },
  { key: "tint", label: "色调", min: -1, max: 1, step: 0.01 },
  { key: "vibrance", label: "自然饱和度", min: -1, max: 1, step: 0.01 },
  { key: "saturation", label: "饱和度", min: -1, max: 1, step: 0.01 },
  { key: "clarity", label: "清晰度", min: -1, max: 1, step: 0.01 },
];

const HSL_BANDS = ["红", "橙", "黄", "绿", "青", "蓝", "紫", "洋红"];
const HSL_CHANNELS: Array<{ label: string; index: 0 | 1 | 2 }> = [
  { label: "色相", index: 0 },
  { label: "饱和度", index: 1 },
  { label: "明度", index: 2 },
];

function adjustmentLabel(key: NumericAdjustKey, value: number): string {
  if (key === "exposure") {
    return `${value > 0 ? "+" : ""}${value.toFixed(2)} EV`;
  }
  return `${value > 0 ? "+" : ""}${Math.round(value * 100)}`;
}

interface InspectorProps {
  strength: number;
  onStrengthChange: (value: number) => void;
  adjustments: Adjustments;
  onAdjustmentChange: (key: NumericAdjustKey, value: number) => void;
  onHslChange: (band: number, channel: 0 | 1 | 2, value: number) => void;
  onResetAdjustments: () => void;
  compare: boolean;
  onCompareChange: (value: boolean) => void;
  hasLut: boolean;
  hasPhoto: boolean;
  lutSize: number;
  canExport: boolean;
  onExport: () => void;
  onExportCube: () => void;
  onImportCube: () => void;
  onBenchmark: () => void;
  busy: string | null;
  matchMs: number | null;
  exportResult: ExportPhotoResult | null;
  benchmarkFps: number | null;
  demo: boolean;
  photosCount: number;
  looks: LookItem[];
  activeLookId: string | null;
  canSaveLook: boolean;
  onSaveLook: (name: string) => Promise<boolean>;
  onApplyLook: (look: LookItem) => void;
  onUpdateLook: (
    look: LookItem,
    name: string,
    album: string,
    clearCover: boolean,
  ) => void;
  onUsePhotoCover: (look: LookItem) => void;
  onDeleteLook: (look: LookItem) => void;
  batchMode: BatchMode;
  onBatchModeChange: (mode: BatchMode) => void;
  canBatchAdaptive: boolean;
  batchOutputDir: string | null;
  onPickBatchOutput: () => void;
  onBatchExport: () => void;
  onCancelBatch: () => void;
  batchProgress: BatchProgress | null;
  batchResult: BatchExportResult | null;
}

export default function Inspector({
  strength,
  onStrengthChange,
  adjustments,
  onAdjustmentChange,
  onHslChange,
  onResetAdjustments,
  compare,
  onCompareChange,
  hasLut,
  hasPhoto,
  lutSize,
  canExport,
  onExport,
  onExportCube,
  onImportCube,
  onBenchmark,
  busy,
  matchMs,
  exportResult,
  benchmarkFps,
  demo,
  photosCount,
  looks,
  activeLookId,
  canSaveLook,
  onSaveLook,
  onApplyLook,
  onUpdateLook,
  onUsePhotoCover,
  onDeleteLook,
  batchMode,
  onBatchModeChange,
  canBatchAdaptive,
  batchOutputDir,
  onPickBatchOutput,
  onBatchExport,
  onCancelBatch,
  batchProgress,
  batchResult,
}: InspectorProps) {
  const disabled = busy !== null;
  const percent = Math.round(strength * 100);
  const [band, setBand] = useState(0);
  const hslValues = adjustments.hsl[band] ?? [0, 0, 0];

  return (
    <aside className="panel inspector-panel">
      <div className="panel-heading">
        <span className="eyebrow">INSPECTOR</span>
        <h2>调整与导出</h2>
      </div>

      <div className="control-block">
        <div className="control-label">
          <span>
            <SlidersIcon size={15} />
            风格强度
          </span>
          <strong>{percent}%</strong>
        </div>
        <input
          className="range"
          type="range"
          min="0"
          max="100"
          step="1"
          value={percent}
          aria-label="风格强度"
          onChange={(event) => onStrengthChange(Number(event.target.value) / 100)}
          style={{ "--progress": `${percent}%` } as CSSProperties}
        />
        <div className="range-scale">
          <span>原始</span>
          <span>匹配</span>
        </div>
      </div>

      <button
        type="button"
        className={`compare-row ${compare ? "is-on" : ""}`}
        onClick={() => onCompareChange(!compare)}
        disabled={!canExport || disabled}
        aria-pressed={compare}
      >
        <span className="compare-row-icon">
          <CompareIcon size={17} />
        </span>
        <span className="compare-row-copy">
          <strong>分屏对比</strong>
          <span>拖动中线 · 空格切换</span>
        </span>
        <span className="switch" aria-hidden="true">
          <span />
        </span>
      </button>

      <div className="panel-section">
        <div className="section-title">
          <span>ADJUST</span>
          <span className="section-rule" />
          <button
            type="button"
            className="icon-button"
            onClick={onResetAdjustments}
            disabled={disabled}
            title="重置手动调整"
            aria-label="重置手动调整"
          >
            <RefreshIcon size={15} />
          </button>
        </div>
        <div className="adjust-grid">
          {ADJUST_CONTROLS.map(({ key, label, min, max, step }) => {
            const value = adjustments[key];
            const progress = ((value - min) / (max - min)) * 100;
            return (
              <label key={key} className="adjust-row">
                <span className="adjust-label">{label}</span>
                <input
                  className="range range-compact"
                  type="range"
                  min={min}
                  max={max}
                  step={step}
                  value={value}
                  aria-label={label}
                  onChange={(event) =>
                    onAdjustmentChange(key, Number(event.target.value))
                  }
                  style={{ "--progress": `${progress}%` } as CSSProperties}
                />
                <span className="adjust-value">
                  {adjustmentLabel(key, value)}
                </span>
              </label>
            );
          })}
        </div>
        <div className="hsl-editor">
          <div className="hsl-bands" aria-label="HSL 色相带">
            {HSL_BANDS.map((name, index) => (
              <button
                type="button"
                key={name}
                aria-pressed={band === index}
                aria-label={`HSL ${name}`}
                className={`hsl-chip ${band === index ? "is-active" : ""}`}
                onClick={() => setBand(index)}
              >
                {name}
              </button>
            ))}
          </div>
          {HSL_CHANNELS.map(({ label, index }) => {
            const value = hslValues[index];
            const progress = ((value + 1) / 2) * 100;
            const sliderName = `${HSL_BANDS[band]} ${label}`;
            return (
              <label key={label} className="adjust-row hsl-row">
                <span className="adjust-label">{label}</span>
                <input
                  className="range range-compact"
                  type="range"
                  min="-1"
                  max="1"
                  step="0.01"
                  value={value}
                  aria-label={sliderName}
                  onChange={(event) =>
                    onHslChange(band, index, Number(event.target.value))
                  }
                  style={{ "--progress": `${progress}%` } as CSSProperties}
                />
                <span className="adjust-value">
                  {adjustmentLabel("contrast", value)}
                </span>
              </label>
            );
          })}
        </div>
        <p className="control-note">
          手动调整在 Look 之前生效，并随 Look 一起保存、导出与批量应用；HSL 按色相带混色，清晰度作用于明度细节。
        </p>
      </div>

      {!demo && (
        <LookPanel
          looks={looks}
          activeLookId={activeLookId}
          canSave={canSaveLook}
          canApply={hasPhoto}
          canCover={hasPhoto}
          disabled={disabled}
          onSave={onSaveLook}
          onApply={onApplyLook}
          onUpdate={onUpdateLook}
          onUsePhotoCover={onUsePhotoCover}
          onDelete={onDeleteLook}
        />
      )}

      <div className="panel-section">
        <div className="section-title">
          <span>EXPORT</span>
          <span className="section-rule" />
        </div>
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={onExport}
          disabled={!canExport || disabled}
          title="导出全分辨率 JPEG (Ctrl+E)"
        >
          <DownloadIcon size={17} />
          {busy === "export" ? "正在导出全分辨率…" : "导出 JPEG"}
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-block"
          onClick={onExportCube}
          disabled={!hasLut || disabled}
        >
          <CubeIcon size={17} />
          {busy === "cube" ? "正在写入 .cube…" : `导出 .cube · ${lutSize}³`}
        </button>
        <button
          type="button"
          className="btn btn-small btn-ghost btn-block"
          onClick={onImportCube}
          disabled={demo || disabled}
          title="导入第三方 3D LUT（.cube）"
        >
          <CubeIcon size={14} />
          导入 .cube
        </button>
        <p className="control-note">
          导出使用 Rust 多线程逐像素采样，始终基于原始分辨率；预览不会被放大。
        </p>
      </div>

      {!demo && (
        <BatchPanel
          photoCount={photosCount}
          mode={batchMode}
          onModeChange={onBatchModeChange}
          canAdaptive={canBatchAdaptive}
          canFixed={hasLut}
          outputDir={batchOutputDir}
          onPickOutput={onPickBatchOutput}
          onExport={onBatchExport}
          onCancel={onCancelBatch}
          running={busy === "batch"}
          progress={batchProgress}
          result={batchResult}
          disabled={disabled && busy !== "batch"}
        />
      )}

      <div className="panel-section">
        <div className="section-title">
          <span>BENCHMARK</span>
          <span className="section-rule" />
          <button
            type="button"
            className="icon-button"
            onClick={onBenchmark}
            disabled={!canExport || disabled}
            title="运行 120 帧预览基准"
          >
            <GaugeIcon size={16} />
          </button>
        </div>
        <div className="benchmark-grid">
          <div className="benchmark-item">
            <span>匹配</span>
            <strong>{formatMs(matchMs)}</strong>
          </div>
          <div className="benchmark-item">
            <span>导出</span>
            <strong>{formatMs(exportResult?.elapsedMs)}</strong>
          </div>
          <div className="benchmark-item">
            <span>预览</span>
            <strong>{formatFps(benchmarkFps)}</strong>
          </div>
        </div>
        <button
          type="button"
          className="btn btn-small btn-ghost btn-block"
          onClick={onBenchmark}
          disabled={!canExport || disabled}
        >
          <ZapIcon size={14} />
          {busy === "benchmark" ? "测量中…" : "运行 120 帧预览基准"}
        </button>
      </div>

      {exportResult && (
        <div className="export-receipt">
          <span className="eyebrow">LAST EXPORT</span>
          <strong title={exportResult.outputPath}>
            {fileName(exportResult.outputPath)}
          </strong>
          <span>
            {exportResult.width} × {exportResult.height} ·{" "}
            {formatBytes(exportResult.bytes)} ·{" "}
            {formatMs(exportResult.elapsedMs)}
          </span>
        </div>
      )}

      {demo && (
        <p className="panel-footnote">
          浏览器 Demo：匹配使用内置暖色 LUT；图库、Look 库与批量导出在桌面版可用。
        </p>
      )}
    </aside>
  );
}