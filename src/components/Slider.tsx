import type { CSSProperties } from "react";

type SliderTone = "coral" | "teal" | "amber" | "light";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  onBegin?: () => void;
  format?: (value: number) => string;
  tone?: SliderTone;
  muted?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

function defaultFormat(value: number): string {
  if (Math.abs(value) < 0.0005) return "0";
  const rounded = Math.round(value * 100) / 100;
  return `${rounded > 0 ? "+" : ""}${rounded}`;
}

export default function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  onChange,
  onBegin,
  format = defaultFormat,
  tone = "coral",
  muted = true,
  disabled = false,
  ariaLabel,
}: SliderProps) {
  const clamped = Math.min(max, Math.max(min, value));
  const fill = max === min ? 0 : ((clamped - min) / (max - min)) * 100;
  const style = { "--fill": `${fill}%` } as CSSProperties;

  return (
    <label className="slider">
      <span className="slider-head">
        <span className={`slider-label ${muted ? "is-muted" : ""}`}>{label}</span>
        <span className={`slider-value tone-${tone}-text`}>{format(clamped)}</span>
      </span>
      <input
        className={`range tone-${tone}`}
        type="range"
        min={min}
        max={max}
        step={step}
        value={clamped}
        style={style}
        disabled={disabled}
        aria-label={ariaLabel ?? label}
        onPointerDown={onBegin}
        onKeyDown={(event) => {
          // Keyboard scrubbing must open a history transaction too; ignore
          // auto-repeat so holding an arrow key records a single undo step.
          if (!event.repeat) onBegin?.();
        }}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}
