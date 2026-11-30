import { useEffect } from "react";
import type { GalleryPhoto } from "../lib/api";
import MaterialIcon from "./MaterialIcon";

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
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="项目图库"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal">
        <div className="modal-head">
          <div>
            <h2>项目图库 · {photos.length} 张</h2>
            <span className="mono-sm muted">方向键切换 · Esc 关闭</span>
          </div>
          <button
            type="button"
            className="icon-close"
            onClick={onClose}
            aria-label="关闭图库"
            title="关闭图库 (Esc)"
          >
            <MaterialIcon name="close" size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="gallery-grid">
            {photos.map((photo) => (
              <button
                key={photo.path}
                type="button"
                className={`gallery-item ${photo.path === activePath ? "is-active" : ""}`}
                onClick={() => {
                  onSelect(photo);
                  onClose();
                }}
                title={photo.path}
              >
                <img src={photo.thumb} alt="" draggable={false} loading="lazy" />
                <span className="gallery-name">{photo.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
