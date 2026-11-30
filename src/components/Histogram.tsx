import { useMemo } from "react";
import { analyzePixels } from "../lib/pixels";

interface HistogramProps {
  image: ImageData | null;
  meta?: string;
}

function buildAreaPath(values: number[], max: number): string {
  const width = 260;
  const height = 64;
  const usable = height - 4;
  const points = values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * width;
      const y = height - 2 - (value / max) * usable;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" L");
  return `M0,${height - 2} L${points} L${width},${height - 2} Z`;
}

export default function Histogram({ image, meta = "sRGB · 实时" }: HistogramProps) {
  const analysis = useMemo(() => analyzePixels(image), [image]);

  return (
    <div className="histogram-card">
      <div className="histogram-head">
        <span className="label-sm muted">RGB 直方图</span>
        <span className="mono-sm muted">{meta}</span>
      </div>
      {analysis ? (
        <svg className="histogram-svg" viewBox="0 0 260 64" aria-label="RGB 直方图">
          <path
            d={buildAreaPath(analysis.histogram.r, analysis.histogram.max)}
            fill="#FF6B4A"
            fillOpacity="0.28"
            stroke="#FF6B4A"
            strokeWidth="1.1"
          />
          <path
            d={buildAreaPath(analysis.histogram.g, analysis.histogram.max)}
            fill="#4FDBCC"
            fillOpacity="0.24"
            stroke="#4FDBCC"
            strokeWidth="1.1"
          />
          <path
            d={buildAreaPath(analysis.histogram.b, analysis.histogram.max)}
            fill="#F9BC45"
            fillOpacity="0.2"
            stroke="#F9BC45"
            strokeWidth="1.1"
          />
        </svg>
      ) : (
        <div className="histogram-svg histogram-empty">
          <span className="mono-sm muted">等待照片预览…</span>
        </div>
      )}
    </div>
  );
}
