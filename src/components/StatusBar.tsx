import type { ImportedImage } from "../lib/api";
import { fileName } from "../lib/format";

interface StatusBarProps {
  photo: ImportedImage | null;
  reference: ImportedImage | null;
  strength: number;
  lutSize: number;
  hasLut: boolean;
  photoCount: number;
  demo: boolean;
  updateBusy: boolean;
  onCheckUpdate: () => void;
}

export default function StatusBar({
  photo,
  reference,
  strength,
  lutSize,
  hasLut,
  photoCount,
  demo,
  updateBusy,
  onCheckUpdate,
}: StatusBarProps) {
  return (
    <footer className="statusbar">
      <div className="statusbar-left">
        <span className="status-dot" />
        <span className="statusbar-state">LOCAL</span>
        {photo ? (
          <>
            <span className="statusbar-divider" />
            <span className="statusbar-file" title={photo.path}>
              {fileName(photo.path)}
            </span>
            <span className="statusbar-muted">
              {photo.width} × {photo.height}
            </span>
          </>
        ) : (
          <span className="statusbar-muted">未打开照片</span>
        )}
        {reference && (
          <>
            <span className="statusbar-divider" />
            <span className="statusbar-muted">
              REF {fileName(reference.path)}
            </span>
          </>
        )}
      </div>
      <div className="statusbar-right">
        {demo && <span className="statusbar-chip statusbar-chip-warn">DEMO</span>}
        {photoCount > 1 && (
          <span className="statusbar-chip">图库 {photoCount}</span>
        )}
        <span className="statusbar-chip">WebGL2</span>
        <span className="statusbar-chip">sRGB</span>
        <span className="statusbar-chip">{hasLut ? `${lutSize}³ LUT` : "NO LUT"}</span>
        <span className="statusbar-chip">强度 {Math.round(strength * 100)}%</span>
        {!demo && (
          <button
            type="button"
            className="statusbar-chip statusbar-chip-button"
            onClick={onCheckUpdate}
            disabled={updateBusy}
            title="检查更新（在 %APPDATA%\\ai.opencolorby.desktop\\update.json 配置更新源）"
          >
            {updateBusy ? "检查中…" : "检查更新"}
          </button>
        )}
      </div>
    </footer>
  );
}