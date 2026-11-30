import type { CSSProperties } from "react";

interface MaterialIconProps {
  name: string;
  size?: number;
  className?: string;
  filled?: boolean;
  title?: string;
}

export default function MaterialIcon({
  name,
  size = 18,
  className = "",
  filled = false,
  title,
}: MaterialIconProps) {
  const style: CSSProperties = { fontSize: `${size}px` };
  if (filled) {
    style.fontVariationSettings = "'FILL' 1, 'wght' 400, 'GRAD' 0, 'opsz' 24";
  }
  return (
    <span
      className={`material-symbols-outlined ${className}`}
      style={style}
      aria-hidden={title ? undefined : true}
      title={title}
    >
      {name}
    </span>
  );
}
