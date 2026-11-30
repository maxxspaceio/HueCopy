import type { BatchExportResult, BatchMode, BatchProgress } from "../lib/api";
import { formatMs } from "../lib/format";
import { DownloadIcon, GridIcon } from "./Icons";

interface BatchPanelProps {
  photoCount: number;
  mode: BatchMode;
  onModeChange: (mode: BatchMode) => void;
  canAdaptive: boolean;
  canFixed: boolean;
  outputDir: string | null;
  onPickOutput: () => void;
  onExport: () => void;
  onCancel: () => void;
  running: boolean;
  progress: BatchProgress | null;
  result: BatchExportResult | null;
  disabled: boolean;
}

export default function BatchPanel({
  photoCount,
  mode,
  onModeChange,
  canAdaptive,
  canFixed,
  outputDir,
  onPickOutput,
  onExport,
  onCancel,
  running,
  progress,
  result,
  disabled,
}: BatchPanelProps) {
  const canRun =
    photoCount > 0 && (mode === "adaptive" ? canAdaptive : canFixed) && !disabled;
  const percent =
    progress && progress.total > 0
      ? Math.round((progress.done / progress.total) * 100)
      : 0;

  return (
    <div className="panel-section batch-section">
      <div className="section-title">
        <span>BATCH</span>
        <span className="section-rule" />
        <span className="section-count">{photoCount} 张</span>
      </div>

      <div className="segmented" role="group" aria-label="批量匹配模式">
        <button
          type="button"
          className={mode === "adaptive" ? "is-on" : ""}
          onClick={() => onModeChange("adaptive")}
          disabled={disabled || running}
          title="每张照片按自身分布重新匹配参考图"
        >
          自适应
        </button>
        <button
          type="button"
          className={mode === "fixed" ? "is-on" : ""}
          onClick={() => onModeChange("fixed")}
          disabled={disabled || running}
          title="所有照片套用当前照片的 LUT"
        >
          固定 LUT
        </button>
      </div>

      <p className="control-note">
        {mode === "adaptive"
          ? "每张照片独立匹配参考分布，适合混合光线的整组照片。"
          : "所有照片复用当前 LUT，结果一致，速度更快。"}
      </p>

      <div className="batch-output">
        <span>输出</span>
        <strong title={outputDir ?? undefined}>
          {outputDir ?? "照片目录 / OpenColorby-output"}
        </strong>
        <button
          type="button"
          className="link-button"
          onClick={onPickOutput}
          disabled={disabled || running}
        >
          更改
        </button>
      </div>

      {running ? (
        <div className="batch-progress">
          <div className="batch-progress-head">
            <span>
              导出中 {progress?.done ?? 0} / {progress?.total ?? photoCount}
            </span>
            <button type="button" className="link-button link-danger" onClick={onCancel}>
              取消
            </button>
          </div>
          <div className="progress-track" aria-hidden="true">
            <span style={{ width: `${percent}%` }} />
          </div>
          <span className="batch-current" title={progress?.name}>
            {progress?.name ?? "准备中…"}
          </span>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-primary btn-block"
          onClick={onExport}
          disabled={!canRun}
          title="按原始分辨率批量导出 JPEG"
        >
          {mode === "adaptive" ? <GridIcon size={16} /> : <DownloadIcon size={16} />}
          批量导出 {photoCount} 张
        </button>
      )}

      {!canAdaptive && mode === "adaptive" && photoCount > 0 && (
        <p className="control-note control-warn">
          先匹配色彩或应用一个 Look，才能进行自适应批量。
        </p>
      )}
      {!canFixed && mode === "fixed" && photoCount > 0 && (
        <p className="control-note control-warn">
          先匹配色彩生成 LUT，才能使用固定批量。
        </p>
      )}

      {result && !running && (
        <div className={`batch-receipt ${result.failed > 0 ? "has-failures" : ""}`}>
          <div className="batch-receipt-head">
            <strong>
              {result.canceled
                ? "批量已取消"
                : result.failed > 0
                  ? "批量完成（含失败）"
                  : "批量完成"}
            </strong>
            <span>
              {result.exported} 成功
              {result.failed > 0 ? ` · ${result.failed} 失败` : ""} ·{" "}
              {formatMs(result.elapsedMs)}
            </span>
          </div>
          <span className="batch-receipt-path" title={result.outputDir}>
            {result.outputDir}
          </span>
          {result.errors.slice(0, 2).map((failure) => (
            <span className="batch-error" key={failure.path} title={failure.error}>
              {failure.path.split(/[\\/]/).pop()}: {failure.error}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}