import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import MaterialIcon from "./MaterialIcon";
import { getBackend } from "../lib/backend";
import type { Workspace } from "../lib/workspaces";

interface AppHeaderProps {
  workspace: Workspace;
  onWorkspaceChange: (workspace: Workspace) => void;
  busy: boolean;
  canExport: boolean;
  canSaveLook: boolean;
  hasGallery: boolean;
  showExport: boolean;
  onImportReference: () => void;
  onExport: () => void;
  onOpenPhoto: () => void;
  onImportFolder: () => void;
  onOpenGallery: () => void;
  onSaveLook: () => void;
  onCheckUpdate: () => void;
  onAbout: () => void;
}

const WORKSPACES: Array<{ id: Workspace; label: string; icon: string }> = [
  { id: "studio", label: "仿色工作台", icon: "tune" },
  { id: "library", label: "预设配方库", icon: "collections_bookmark" },
  { id: "batch", label: "批量导出", icon: "dynamic_feed" },
];

export default function AppHeader({
  workspace,
  onWorkspaceChange,
  busy,
  canExport,
  canSaveLook,
  hasGallery,
  showExport,
  onImportReference,
  onExport,
  onOpenPhoto,
  onImportFolder,
  onOpenGallery,
  onSaveLook,
  onCheckUpdate,
  onAbout,
}: AppHeaderProps) {
  const native = !getBackend().isDemo;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);
  const run = (action: () => void) => {
    closeMenu();
    action();
  };

  return (
    <header className="app-header">
      <div className="brand" data-tauri-drag-region>
        <img className="brand-logo" src="/logo.png" alt="HueCopy" />
        <div className="brand-text" data-tauri-drag-region>
          <span className="brand-name" data-tauri-drag-region>
            HueCopy
          </span>
          <span className="version-pill">Studio {__APP_VERSION__}</span>
        </div>
      </div>

      <nav aria-label="主工作区">
        <div role="tablist" className="workspace-tabs">
          {WORKSPACES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={workspace === item.id}
              aria-label={item.label}
              title={item.label}
              className={`workspace-tab ${workspace === item.id ? "is-active" : ""}`}
              onClick={() => onWorkspaceChange(item.id)}
            >
              <MaterialIcon name={item.icon} size={16} />
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </nav>

      <div className="header-actions" ref={menuRef}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onImportReference}
          disabled={busy}
        >
          <MaterialIcon name="add_photo_alternate" size={16} />
          <span className="btn-label-optional">导入参考图</span>
        </button>
        {showExport && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onExport}
            disabled={busy || !canExport}
          >
            <MaterialIcon name="ios_share" size={16} />
            <span>导出成片</span>
          </button>
        )}
        <button
          type="button"
          className="btn-icon"
          aria-label="更多操作"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((value) => !value)}
        >
          <MaterialIcon name="more_horiz" size={18} />
        </button>

        {native && (
          <>
            <div className="header-divider" />
            <div className="window-controls">
              <button
                type="button"
                className="window-control"
                aria-label="最小化"
                onClick={() => void getCurrentWindow().minimize()}
              >
                <MaterialIcon name="remove" size={16} />
              </button>
              <button
                type="button"
                className="window-control"
                aria-label="最大化"
                onClick={() => void getCurrentWindow().toggleMaximize()}
              >
                <MaterialIcon name="crop_square" size={13} />
              </button>
              <button
                type="button"
                className="window-control is-close"
                aria-label="关闭"
                onClick={() => void getCurrentWindow().close()}
              >
                <MaterialIcon name="close" size={16} />
              </button>
            </div>
          </>
        )}

        {menuOpen && (
          <div className="menu" role="menu">
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => run(onOpenPhoto)}
            >
              <MaterialIcon name="image" size={16} />
              打开照片
              <span className="mono-sm">Ctrl+O</span>
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => run(onImportFolder)}
            >
              <MaterialIcon name="folder_open" size={16} />
              导入照片文件夹
              <span className="mono-sm">Ctrl+Shift+O</span>
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              disabled={!hasGallery}
              onClick={() => run(onOpenGallery)}
            >
              <MaterialIcon name="photo_library" size={16} />
              打开项目图库
              <span className="mono-sm">G</span>
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              disabled={!canSaveLook}
              onClick={() => run(onSaveLook)}
            >
              <MaterialIcon name="bookmark_add" size={16} />
              保存当前 Look
              <span className="mono-sm">Ctrl+S</span>
            </button>
            <div className="menu-divider" />
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => run(onCheckUpdate)}
            >
              <MaterialIcon name="restart_alt" size={16} />
              检查更新
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              onClick={() => run(onAbout)}
            >
              <MaterialIcon name="info" size={16} />
              关于 HueCopy
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
