import { useEffect, useRef } from "react";
import type { GalleryPhoto } from "../lib/api";

interface FilmstripProps {
  photos: GalleryPhoto[];
  activePath: string | null;
  disabled: boolean;
  onSelect: (photo: GalleryPhoto) => void;
}

export default function Filmstrip({
  photos,
  activePath,
  disabled,
  onSelect,
}: FilmstripProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const active = trackRef.current?.querySelector<HTMLElement>(".is-active");
    active?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [activePath]);

  if (photos.length === 0) return null;

  return (
    <div className="filmstrip" aria-label="照片胶片条">
      <div className="filmstrip-track" ref={trackRef}>
        {photos.map((photo) => (
          <button
            key={photo.path}
            type="button"
            className={`filmstrip-item ${photo.path === activePath ? "is-active" : ""}`}
            onClick={() => onSelect(photo)}
            disabled={disabled}
            title={photo.path}
            aria-current={photo.path === activePath}
          >
            <img src={photo.thumb} alt="" draggable={false} />
            <span>{photo.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}