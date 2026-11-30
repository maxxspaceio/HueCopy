import type { ImportedImage } from "../lib/api";
import { fileName, formatMs } from "../lib/format";
import {
  ArrowLeftRightIcon,
  CheckIcon,
  CubeIcon,
  ImageIcon,
  InfoIcon,
  RefreshIcon,
} from "./Icons";

interface ReferencePanelProps {
  reference: ImportedImage | null;
  match: { lutSize: number; elapsedMs: number } | null;
  onPick: () => void;
  busy: string | null;
}

export default function ReferencePanel({
  reference,
  match,
  onPick,
  busy,
}: ReferencePanelProps) {
  const disabled = busy !== null;

  return (
    <aside className="panel reference-panel">
      <div className="panel-heading">
        <span className="eyebrow">LOOK SOURCE</span>
        <h2>参考图</h2>
      </div>

      {reference ? (
        <div className="reference-card">
          <div className="reference-image">
            <img src={reference.preview} alt="参考图预览" />
            <span className="reference-tag">REFERENCE</span>
            <button
              type="button"
              className="icon-button reference-replace"
              onClick={onPick}
              disabled={disabled}
              title="更换参考图"
            >
              <RefreshIcon size={15} />
            </button>
          </div>
          <div className="reference-meta">
            <strong title={reference.path}>{fileName(reference.path)}</strong>
            <span>
              {reference.width} × {reference.height} ·{" "}
              {formatMs(reference.elapsedMs)}
            </span>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="reference-empty"
          onClick={onPick}
          disabled={disabled}
        >
          <span className="reference-empty-icon">
            <ImageIcon size={22} />
          </span>
          <strong>选择一张参考图</strong>
          <span>它的明暗、白平衡与色彩关系会成为 Look 的来源。</span>
        </button>
      )}

      <div className={`look-status ${match ? "is-ready" : ""}`}>
        <span className="look-status-icon">
          {match ? <CheckIcon size={15} /> : <CubeIcon size={16} />}
        </span>
        <div className="look-status-copy">
          <strong>{match ? "自适应 LUT 已就绪" : "尚未生成 Look"}</strong>
          <span>
            {match
              ? `${match.lutSize}³ 网格 · ${formatMs(match.elapsedMs)}`
              : "匹配后会生成 sRGB 显示域 3D LUT"}
          </span>
        </div>
        <span className="chip chip-accent">{match ? "READY" : "IDLE"}</span>
      </div>

      <div className="panel-section">
        <div className="section-title">
          <span>COLOR ENGINE</span>
          <span className="section-rule" />
        </div>
        <div className="feature-list">
          <div className="feature-row">
            <span className="feature-icon">
              <ArrowLeftRightIcon size={15} />
            </span>
            <div>
              <strong>Oklab 分布迁移</strong>
              <span>亮度分位数 + 色度矩，保留原始细节</span>
            </div>
          </div>
          <div className="feature-row">
            <span className="feature-icon">
              <CubeIcon size={15} />
            </span>
            <div>
              <strong>每张图独立生成 LUT</strong>
              <span>不是固定滤镜；适配目标图本身的色彩</span>
            </div>
          </div>
          <div className="feature-row">
            <span className="feature-icon">
              <InfoIcon size={15} />
            </span>
            <div>
              <strong>强度实时回混</strong>
              <span>预览与导出共用同一个 LUT，结果一致</span>
            </div>
          </div>
        </div>
      </div>

      <p className="panel-footnote">
        参考图只提供色彩关系，不复制内容。所有处理都在本机完成。
      </p>
    </aside>
  );
}