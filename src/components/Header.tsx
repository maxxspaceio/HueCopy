import { FolderOpenIcon, FolderPlusIcon, ImageIcon, SparklesIcon } from "./Icons";

interface HeaderProps {
  onOpenPhoto: () => void;
  onImportFolder: () => void;
  onPickReference: () => void;
  onMatch: () => void;
  canMatch: boolean;
  busy: string | null;
  demo: boolean;
}

export default function Header({
  onOpenPhoto,
  onImportFolder,
  onPickReference,
  onMatch,
  canMatch,
  busy,
  demo,
}: HeaderProps) {
  const disabled = busy !== null;

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <span />
          <span />
        </span>
        <div className="brand-text">
          <div className="brand-line">
            <strong>OpenColorby</strong>
            <span className="brand-version">P1</span>
            {demo && <span className="badge badge-demo">DEMO</span>}
          </div>
          <span className="brand-sub">LOCAL COLOR TRANSFER · 参考图追色</span>
        </div>
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onOpenPhoto}
          disabled={disabled}
          title="打开照片 (Ctrl+O)"
        >
          <FolderOpenIcon size={17} />
          打开照片
        </button>
        {!demo && (
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onImportFolder}
            disabled={disabled}
            title="导入整个文件夹并生成胶片条 (Ctrl+Shift+O)"
          >
            <FolderPlusIcon size={17} />
            导入文件夹
          </button>
        )}
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onPickReference}
          disabled={disabled}
          title="选择参考图"
        >
          <ImageIcon size={17} />
          参考图
        </button>
        <span className="topbar-sep" />
        <button
          type="button"
          className="btn btn-primary"
          onClick={onMatch}
          disabled={!canMatch || disabled}
          title="提取参考图色彩并生成 LUT"
        >
          <SparklesIcon size={17} />
          {busy === "match" ? "匹配中…" : "匹配色彩"}
        </button>
      </div>
    </header>
  );
}