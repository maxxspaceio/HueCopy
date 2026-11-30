import { useCallback, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

type WheelTone = "coral" | "teal" | "amber" | "light";

interface ColorWheelProps {
  label: string;
  tone: WheelTone;
  value: [number, number, number];
  onChange: (value: [number, number, number], commit: boolean) => void;
  onBegin?: () => void;
}

const RING: Record<WheelTone, string> = {
  coral: "#FF6B4A",
  teal: "#4FDBCC",
  amber: "#F9BC45",
  light: "#E1E2E9",
};

function signed(value: number): string {
  const fixed = value.toFixed(2);
  return value > 0 ? `+${fixed}` : fixed;
}

export default function ColorWheel({
  label,
  tone,
  value,
  onChange,
  onBegin,
}: ColorWheelProps) {
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);
  const [x, y, luma] = value;

  const updateFromEvent = useCallback(
    (event: ReactPointerEvent, commit: boolean) => {
      const element = wheelRef.current;
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const nx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      const length = Math.hypot(nx, ny);
      const scale = length > 1 ? 1 / length : 1;
      onChange(
        [Number((nx * scale).toFixed(3)), Number((ny * scale).toFixed(3)), luma],
        commit,
      );
    },
    [luma, onChange],
  );

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    onBegin?.();
    updateFromEvent(event, false);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    updateFromEvent(event, false);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    dragging.current = false;
    updateFromEvent(event, true);
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const hue = ((Math.atan2(-y, x) * 180) / Math.PI + 360) % 360;

  return (
    <div className="wheel-card">
      <span className="wheel-label muted">{label}</span>
      <div
        ref={wheelRef}
        className="color-wheel"
        style={{ ["--wheel-ring" as string]: RING[tone] }}
        role="slider"
        aria-label={`${label} 色轮`}
        aria-valuetext={`X ${signed(x)} Y ${signed(y)}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={() => onChange([0, 0, luma], true)}
      >
        <span
          className="wheel-marker"
          style={{
            left: `${50 + x * 46}%`,
            top: `${50 + y * 46}%`,
            background: `hsl(${hue} 82% 66%)`,
          }}
        />
      </div>
      <input
        className="range tone-light"
        type="range"
        min={-1}
        max={1}
        step={0.01}
        value={luma}
        aria-label={`${label} 亮度`}
        style={{ ["--fill" as string]: `${((luma + 1) / 2) * 100}%` }}
        onPointerDown={onBegin}
        onChange={(event) =>
          onChange([x, y, Number(event.target.value)], false)
        }
        onPointerUp={(event) =>
          onChange([x, y, Number(event.currentTarget.value)], true)
        }
      />
      <span className="wheel-readout">
        X {signed(x)} · Y {signed(y)}
      </span>
    </div>
  );
}
