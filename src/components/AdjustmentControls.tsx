import Slider from "./Slider";
import type { Adjustments } from "../lib/api";

type NumericKey =
  | "exposure"
  | "contrast"
  | "highlights"
  | "shadows"
  | "temperature"
  | "tint"
  | "vibrance"
  | "saturation"
  | "clarity"
  | "grain"
  | "skinProtection"
  | "tone";

interface AdjustmentSlidersProps {
  adjustments: Adjustments;
  onAdjust: (key: NumericKey, value: number, begin?: boolean) => void;
  onBegin: () => void;
  compact?: boolean;
}

const signed = (value: number) => {
  if (Math.abs(value) < 0.005) return "0";
  const fixed = value.toFixed(2);
  return value > 0 ? `+${fixed}` : fixed;
};

const ev = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(2)} EV`;
const percent = (value: number) => `${Math.round(value * 100)}%`;

const GROUPS: Array<{
  title: string;
  rows: Array<{
    key: NumericKey;
    label: string;
    min: number;
    max: number;
    tone: "coral" | "teal" | "amber" | "light";
    format?: (value: number) => string;
  }>;
}> = [
  {
    title: "光影",
    rows: [
      { key: "exposure", label: "曝光", min: -2, max: 2, tone: "coral", format: ev },
      { key: "contrast", label: "对比度", min: -1, max: 1, tone: "coral", format: signed },
      { key: "highlights", label: "高光", min: -1, max: 1, tone: "amber", format: signed },
      { key: "shadows", label: "阴影", min: -1, max: 1, tone: "amber", format: signed },
    ],
  },
  {
    title: "色彩",
    rows: [
      { key: "temperature", label: "色温", min: -1, max: 1, tone: "coral", format: signed },
      { key: "tint", label: "色调", min: -1, max: 1, tone: "teal", format: signed },
      { key: "vibrance", label: "自然饱和度", min: -1, max: 1, tone: "teal", format: signed },
      { key: "saturation", label: "饱和度", min: -1, max: 1, tone: "teal", format: signed },
    ],
  },
  {
    title: "质感",
    rows: [
      { key: "clarity", label: "清晰度", min: -1, max: 1, tone: "light", format: signed },
      { key: "grain", label: "胶片颗粒", min: 0, max: 1, tone: "light", format: percent },
      { key: "skinProtection", label: "肤色保护", min: 0, max: 1, tone: "amber", format: percent },
      { key: "tone", label: "色调迁移", min: -1, max: 1, tone: "teal", format: signed },
    ],
  },
];

export function AdjustmentSliders({
  adjustments,
  onAdjust,
  onBegin,
  compact = false,
}: AdjustmentSlidersProps) {
  return (
    <>
      {GROUPS.map((group) => (
        <div key={group.title} className="slider-group">
          <span className="settings-label">{group.title}</span>
          <div className={compact ? "slider-list is-compact" : "slider-list"}>
            {group.rows.map((row) => (
              <Slider
                key={row.key}
                label={row.label}
                value={adjustments[row.key]}
                min={row.min}
                max={row.max}
                tone={row.tone}
                format={row.format}
                onBegin={onBegin}
                onChange={(value) => onAdjust(row.key, value)}
              />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

const HSL_BANDS = [
  { name: "红", color: "#FF5F5F" },
  { name: "橙", color: "#FF9A4A" },
  { name: "黄", color: "#F9D45A" },
  { name: "绿", color: "#6BD47A" },
  { name: "青", color: "#4FDBCC" },
  { name: "蓝", color: "#4F8DF0" },
  { name: "紫", color: "#9B6CF0" },
  { name: "洋红", color: "#FF5F9E" },
];

interface HslMixerProps {
  hsl: Array<[number, number, number]>;
  band: number;
  onBandChange: (band: number) => void;
  onChange: (band: number, channel: number, value: number) => void;
  onBegin: () => void;
}

export function HslMixer({ hsl, band, onBandChange, onChange, onBegin }: HslMixerProps) {
  const values = hsl[band] ?? [0, 0, 0];
  const labels = ["色相", "饱和度", "明度"];
  const tones: Array<"coral" | "teal" | "amber"> = ["coral", "teal", "amber"];
  return (
    <div className="hsl-card">
      <div className="rail-heading">
        <span className="label-sm muted">HSL 分色微调</span>
        <span className="mono-sm muted">{HSL_BANDS[band].name}</span>
      </div>
      <div className="hsl-swatches">
        {HSL_BANDS.map((item, index) => (
          <button
            key={item.name}
            type="button"
            aria-label={`${item.name}色带`}
            className={`hsl-swatch ${index === band ? "is-active" : ""}`}
            style={{ background: item.color }}
            onClick={() => onBandChange(index)}
          />
        ))}
      </div>
      <div className="hsl-sliders">
        {labels.map((label, channel) => (
          <Slider
            key={label}
            label={label}
            value={values[channel]}
            min={-1}
            max={1}
            tone={tones[channel]}
            format={signed}
            onBegin={onBegin}
            onChange={(value) => onChange(band, channel, value)}
          />
        ))}
      </div>
    </div>
  );
}

export type { NumericKey };
export { signed, ev, percent };
