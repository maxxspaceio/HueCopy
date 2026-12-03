import MaterialIcon from "../../components/MaterialIcon";
import type { ColorSuggestion } from "../../lib/api";
import type { NumericKey } from "../../lib/adjustmentKeys";

interface SuggestionPanelProps {
  suggestions: ColorSuggestion[] | null;
  busy: boolean;
  disabled: boolean;
  onGenerate: () => void;
  onApplyOne: (key: NumericKey, value: number) => void;
  onApplyAll: () => void;
}

export default function SuggestionPanel({
  suggestions,
  busy,
  disabled,
  onGenerate,
  onApplyOne,
  onApplyAll,
}: SuggestionPanelProps) {
  const hasSuggestions = suggestions !== null && suggestions.length > 0;

  return (
    <div className="panel suggestion-panel">
      <div className="rail-heading" style={{ marginBottom: 8 }}>
        <span className="rail-title">
          <MaterialIcon name="auto_fix_high" size={16} /> AI 调色建议
        </span>
        <span className="mono-sm muted">本地 · 不上传</span>
      </div>

      <button
        type="button"
        className="btn btn-secondary btn-block"
        onClick={onGenerate}
        disabled={disabled || busy}
      >
        <MaterialIcon name={busy ? "progress_activity" : "auto_fix_high"} size={16} />
        {busy ? "正在分析…" : suggestions === null ? "生成建议" : "重新分析"}
      </button>

      {suggestions === null && !busy && (
        <p className="body-sm muted" style={{ margin: "10px 0 0" }}>
          基于当前照片的亮度与白平衡统计，给出曝光、对比、色温等温和建议。
        </p>
      )}

      {suggestions !== null && suggestions.length === 0 && !busy && (
        <p className="body-sm" style={{ margin: "10px 0 0", color: "var(--secondary)" }}>
          照片已平衡，未检测到显著建议。
        </p>
      )}

      {hasSuggestions && (
        <>
          <div className="suggestion-list">
            {suggestions.map((item) => (
              <div key={item.key} className="suggestion-chip">
                <div className="suggestion-chip-main">
                  <span className="suggestion-key">{item.direction}</span>
                  <span className="mono-sm tone-coral-text">{item.label}</span>
                </div>
                <div className="suggestion-reason">{item.reason}</div>
                <button
                  type="button"
                  className="btn-link suggestion-apply"
                  onClick={() => onApplyOne(item.key, item.value)}
                >
                  应用
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-block"
            style={{ marginTop: 10 }}
            onClick={onApplyAll}
          >
            <MaterialIcon name="done_all" size={16} /> 全部应用
          </button>
        </>
      )}
    </div>
  );
}
