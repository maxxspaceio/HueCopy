import { useEffect } from "react";
import type { GalleryPhoto } from "../lib/api";
import { XIcon } from "./Icons";

interface GalleryModalProps {
  photos: GalleryPhoto[];
  activePath: string | null;
  onSelect: (photo: GalleryPhoto) => void;
  onClose: () => void;
}

export default function GalleryModal({
  photos,
  activePath,
  onSelect,
  onClose,
}: GalleryModalProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      className="gallery-modal"
      role="dialog"
      aria-modal="true"
      aria-label="图库"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="gallery-modal-head">
        <div className="gallery-modal-title">
          <span className="eyebrow">GALLERY</span>
          <h2>图库 · {photos.length} 张</h2>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="关闭图库"
          title="关闭图库 (Esc)"
        >
          <XIcon size={18} />
        </button>
      </div>

      <div className="gallery-grid">
        {photos.map((photo) => (
          <button
            key={photo.path}
            type="button"
            className={`gallery-card ${photo.path === activePath ? "is-active" : ""}`}
            onClick={() => {
              onSelect(photo);
              onClose();
            }}
            title={photo.path}
          >
            <span className="gallery-thumb">
              <img src={photo.thumb} alt="" draggable={false} loading="lazy" />
            </span>
            <span className="gallery-name">{photo.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}