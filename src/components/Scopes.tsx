import { useEffect, useRef } from "react";
import { analyzePixels } from "../lib/pixels";

interface ScopeProps {
  image: ImageData | null;
}

function setupCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.clientWidth || canvas.width;
  const height = canvas.clientHeight || canvas.height;
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  return context;
}

export function WaveformScope({ image }: ScopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysis = analyzePixels(image);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = setupCanvas(canvas);
    if (!context) return;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;

    context.clearRect(0, 0, width, height);
    context.fillStyle = "#0B0E13";
    context.fillRect(0, 0, width, height);

    context.strokeStyle = "#2E323A";
    context.lineWidth = 0.8;
    context.setLineDash([3, 3]);
    for (const fraction of [0.25, 0.5, 0.75]) {
      const y = height * fraction;
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(width, y);
      context.stroke();
    }
    context.setLineDash([]);

    if (!analysis) {
      context.fillStyle = "#75777D";
      context.font = "10px 'Spline Sans Mono', monospace";
      context.fillText("等待预览", 8, height / 2 + 3);
      return;
    }

    const columns = analysis.waveform.avg.length;
    const step = width / Math.max(1, columns - 1);
    const yOf = (value: number) => height - 3 - value * (height - 6);

    context.beginPath();
    for (let index = 0; index < columns; index += 1) {
      const x = index * step;
      const y = yOf(analysis.waveform.max[index]);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    for (let index = columns - 1; index >= 0; index -= 1) {
      context.lineTo(index * step, yOf(analysis.waveform.min[index]));
    }
    context.closePath();
    context.fillStyle = "rgba(79, 219, 204, 0.18)";
    context.fill();
    context.strokeStyle = "rgba(79, 219, 204, 0.55)";
    context.lineWidth = 1;
    context.stroke();

    context.beginPath();
    for (let index = 0; index < columns; index += 1) {
      const x = index * step;
      const y = yOf(analysis.waveform.avg[index]);
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.strokeStyle = "rgba(255, 180, 163, 0.82)";
    context.lineWidth = 1.3;
    context.stroke();
  }, [analysis]);

  return (
    <div className="scope-card">
      <div className="scope-head">
        <span className="label-sm muted">亮度波形示波器 (Waveform)</span>
        <span className="mono-sm secondary-text">
          {analysis ? `IRE ${analysis.waveform.ireMin} – ${analysis.waveform.ireMax}` : "IRE —"}
        </span>
      </div>
      <canvas ref={canvasRef} className="scope-canvas" aria-label="亮度波形示波器" />
    </div>
  );
}

export function Vectorscope({ image }: ScopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysis = analyzePixels(image);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = setupCanvas(canvas);
    if (!context) return;
    const size = canvas.clientWidth;
    const center = size / 2;
    const radius = size / 2 - 4;

    context.clearRect(0, 0, size, size);
    context.fillStyle = "#0B0E13";
    context.beginPath();
    context.arc(center, center, radius, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "#2E323A";
    context.lineWidth = 1;
    context.stroke();

    context.setLineDash([2, 2]);
    context.beginPath();
    context.arc(center, center, radius * 0.55, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);

    context.beginPath();
    context.moveTo(center, 4);
    context.lineTo(center, size - 4);
    context.moveTo(4, center);
    context.lineTo(size - 4, center);
    context.stroke();

    const skin = (123 * Math.PI) / 180;
    context.beginPath();
    context.moveTo(center, center);
    context.lineTo(
      center + Math.cos(-skin) * radius,
      center + Math.sin(-skin) * radius,
    );
    context.strokeStyle = "rgba(249, 188, 69, 0.7)";
    context.lineWidth = 1.2;
    context.stroke();

    if (analysis) {
      const bins = analysis.vectorscope.bins;
      const grid = analysis.vectorscope.size;
      let max = 1;
      bins.forEach((value) => {
        if (value > max) max = value;
      });
      for (let row = 0; row < grid; row += 1) {
        for (let column = 0; column < grid; column += 1) {
          const value = bins[row * grid + column];
          if (!value) continue;
          const x = (column / (grid - 1) - 0.5) * 2;
          const y = (row / (grid - 1) - 0.5) * 2;
          if (x * x + y * y > 1) continue;
          context.fillStyle = `rgba(79, 219, 204, ${0.08 + (value / max) * 0.34})`;
          context.fillRect(
            center + x * radius - 1,
            center + y * radius - 1,
            2,
            2,
          );
        }
      }
    }
  }, [analysis]);

  return (
    <div className="scope-card is-split">
      <div className="scope-info">
        <span className="label-sm muted">矢量示波器 (Vectorscope)</span>
        <span className="body-sm muted">肤色线锁定 123° 正常范围</span>
        <span className="mono-sm tertiary-text">
          {analysis
            ? `饱和峰值 ${Math.min(100, Math.round(analysis.vectorscope.peak * 100))}%`
            : "饱和峰值 —"}
        </span>
      </div>
      <canvas ref={canvasRef} className="vectorscope-canvas" aria-label="矢量示波器" />
    </div>
  );
}
