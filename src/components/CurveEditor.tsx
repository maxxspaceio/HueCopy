import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

type CurveTuple = [number, number, number, number, number];

interface CurveEditorProps {
  curves: number[][];
  onChange: (curves: number[][], commit: boolean) => void;
  onBegin?: () => void;
}

const CHANNELS = ["RGB", "R", "G", "B"] as const;
const STROKES = ["#E1E2E9", "#FF8A70", "#4FDBCC", "#F9BC45"];

const PRESETS: Array<{ name: string; values: CurveTuple }> = [
  { name: "线性", values: [0, 0.25, 0.5, 0.75, 1] },
  { name: "S 曲线", values: [0, 0.18, 0.5, 0.82, 1] },
  { name: "柔胶", values: [0.02, 0.22, 0.52, 0.79, 0.98] },
];

function sampleCurve(values: number[], position: number) {
  const slopes = values.slice(0, -1).map((value, index) => values[index + 1] - value);
  const tangents = values.map((_, index) => {
    if (index === 0) return slopes[0];
    if (index === 4) return slopes[3];
    const before = slopes[index - 1];
    const after = slopes[index];
    if (before * after <= 0) return 0;
    return (2 * before * after) / (before + after);
  });
  const scaled = Math.max(0, Math.min(1, position)) * 4;
  const segment = Math.min(3, Math.floor(scaled));
  const t = scaled - segment;
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * values[segment] +
    (t3 - 2 * t2 + t) * tangents[segment] +
    (-2 * t3 + 3 * t2) * values[segment + 1] +
    (t3 - t2) * tangents[segment + 1]
  );
}

export default function CurveEditor({ curves, onChange, onBegin }: CurveEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activePoint = useRef(0);
  const dragging = useRef(false);
  const [channel, setChannel] = useState(0);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);

    context.strokeStyle = "#2E323A";
    context.lineWidth = 0.8;
    for (let index = 1; index < 4; index += 1) {
      const x = (index / 4) * width;
      const y = (index / 4) * height;
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x, height);
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }

    context.strokeStyle = "rgba(117, 119, 125, 0.55)";
    context.setLineDash([3, 4]);
    context.beginPath();
    context.moveTo(0, height);
    context.lineTo(width, 0);
    context.stroke();
    context.setLineDash([]);

    const draw = (values: number[], stroke: string, opacity: number, bold: boolean) => {
      context.globalAlpha = opacity;
      context.strokeStyle = stroke;
      context.lineWidth = bold ? 1.8 : 1;
      context.beginPath();
      for (let step = 0; step <= 96; step += 1) {
        const x = (step / 96) * width;
        const y = height - sampleCurve(values, step / 96) * height;
        if (step === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.stroke();
      if (bold) {
        values.forEach((value, index) => {
          context.fillStyle = stroke;
          context.beginPath();
          context.arc((index / 4) * width, height - value * height, 3, 0, Math.PI * 2);
          context.fill();
        });
      }
      context.globalAlpha = 1;
    };

    curves.forEach((values, index) => {
      if (index !== channel) draw(values, STROKES[index] ?? STROKES[0], 0.28, false);
    });
    const active = curves[channel] ?? PRESETS[0].values;
    draw(active, STROKES[channel] ?? STROKES[0], 1, true);
  }, [curves, channel]);

  const update = (event: ReactPointerEvent<HTMLCanvasElement>, commit: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (!dragging.current) {
      const ratio = (event.clientX - rect.left) / rect.width;
      activePoint.current = Math.max(0, Math.min(4, Math.round(ratio * 4)));
    }
    dragging.current = true;
    const y = Math.max(0, Math.min(1, 1 - (event.clientY - rect.top) / rect.height));
    const next = curves.map((values) => [...values]);
    next[channel][activePoint.current] = Number(y.toFixed(3));
    onChange(next, commit);
  };

  return (
    <div className="curve-card">
      <div className="curve-head">
        <span className="label-sm muted">影调曲线 (Tone Curve)</span>
        <div className="channel-tabs">
          {CHANNELS.map((name, index) => (
            <button
              key={name}
              type="button"
              className={`channel-tab ${index === channel ? "is-active" : ""} ch-${name.toLowerCase()}`}
              onClick={() => setChannel(index)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <canvas
        ref={canvasRef}
        className="curve-canvas"
        aria-label="色调曲线编辑器"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          onBegin?.();
          dragging.current = false;
          update(event, false);
        }}
        onPointerMove={(event) => {
          if (dragging.current) update(event, false);
        }}
        onPointerUp={(event) => {
          if (!dragging.current) return;
          update(event, true);
          dragging.current = false;
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
        onDoubleClick={() => {
          const next = curves.map((values) => [...values]);
          next[channel] = [...PRESETS[0].values];
          onChange(next, true);
        }}
      />
      <div className="curve-footer">
        <div className="curve-presets">
          {PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              className="preset-chip"
              onClick={() => {
                const next = curves.map((values) => [...values]);
                next[channel] = [...preset.values];
                onChange(next, true);
              }}
            >
              {preset.name}
            </button>
          ))}
        </div>
        <span className="mono-sm muted">双击重置</span>
      </div>
    </div>
  );
}
