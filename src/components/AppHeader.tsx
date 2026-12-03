import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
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
  onShowShortcutHelp: () => void;
}

const WORKSPACES: Array<{ id: Workspace; label: string; icon: string }> = [
  { id: "studio", label: "仿色工作台", icon: "tune" },
  { id: "library", label: "预设配方库", icon: "collections_bookmark" },
  { id: "batch", label: "批量导出", icon: "dynamic_feed" },
  { id: "color", label: "色轮与曲线", icon: "palette" },
];

const MENU_ITEM_SELECTOR = '[role="menuitem"]:not(:disabled)';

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
  onShowShortcutHelp,
}: AppHeaderProps) {
  const native = !getBackend().isDemo;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuPanelRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const focusTriggerOnCloseRef = useRef(false);

  const closeMenu = useCallback((restoreFocus = true) => {
    focusTriggerOnCloseRef.current = restoreFocus;
    setMenuOpen(false);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        // The user clicked elsewhere; leave focus wherever it went.
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu();
      }
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, closeMenu]);

  // Opening the menu moves focus to the first item; closing after a keyboard
  // action returns focus to the trigger (WAI-ARIA menu pattern).
  useEffect(() => {
    if (menuOpen) {
      const frame = window.requestAnimationFrame(() => {
        menuPanelRef.current
          ?.querySelector<HTMLButtonElement>(MENU_ITEM_SELECTOR)
          ?.focus();
      });
      return () => window.cancelAnimationFrame(frame);
    }
    if (focusTriggerOnCloseRef.current) {
      focusTriggerOnCloseRef.current = false;
      menuTriggerRef.current?.focus();
    }
  }, [menuOpen]);

  const menuItems = () =>
    Array.from(
      menuPanelRef.current?.querySelectorAll<HTMLButtonElement>(MENU_ITEM_SELECTOR) ?? [],
    );

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = menuItems();
    if (items.length === 0) return;
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const focusAt = (index: number) => {
      event.preventDefault();
      items[((index % items.length) + items.length) % items.length].focus();
    };
    switch (event.key) {
      case "ArrowDown":
        focusAt(current < 0 ? 0 : current + 1);
        break;
      case "ArrowUp":
        focusAt(current < 0 ? items.length - 1 : current - 1);
        break;
      case "Home":
        focusAt(0);
        break;
      case "End":
        focusAt(items.length - 1);
        break;
      case "Tab":
        // Focus trap: Tab and Shift+Tab cycle within the open menu.
        focusAt(current < 0 ? 0 : current + (event.shiftKey ? -1 : 1));
        break;
      case "Escape":
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        break;
      default:
        break;
    }
  };

  // Roving tabindex + arrow-key navigation for the workspace tablist.
  const onTablistKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(
      tablistRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [],
    );
    if (tabs.length === 0) return;
    const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
    let next = current;
    if (event.key === "ArrowRight") next = current + 1;
    else if (event.key === "ArrowLeft") next = current - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    const index = ((next % tabs.length) + tabs.length) % tabs.length;
    onWorkspaceChange(WORKSPACES[index].id);
    tabs[index].focus();
  };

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
        <div
          role="tablist"
          aria-label="工作区切换"
          className="workspace-tabs"
          ref={tablistRef}
          onKeyDown={onTablistKeyDown}
        >
          {WORKSPACES.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              id={`workspace-tab-${item.id}`}
              aria-controls="workspace-panel"
              aria-selected={workspace === item.id}
              aria-label={item.label}
              title={item.label}
              tabIndex={workspace === item.id ? 0 : -1}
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
          ref={menuTriggerRef}
          id="header-menu-trigger"
          aria-label="更多操作"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? "header-menu" : undefined}
          onClick={() => (menuOpen ? closeMenu() : setMenuOpen(true))}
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
          <div
            className="menu"
            role="menu"
            id="header-menu"
            aria-labelledby="header-menu-trigger"
            ref={menuPanelRef}
            onKeyDown={onMenuKeyDown}
          >
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              tabIndex={-1}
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
              tabIndex={-1}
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
              tabIndex={-1}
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
              tabIndex={-1}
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
              tabIndex={-1}
              onClick={() => run(onCheckUpdate)}
            >
              <MaterialIcon name="restart_alt" size={16} />
              检查更新
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              tabIndex={-1}
              onClick={() => run(onShowShortcutHelp)}
            >
              <MaterialIcon name="keyboard" size={16} />
              快捷键帮助
              <span className="mono-sm">?</span>
            </button>
            <button
              type="button"
              className="menu-item"
              role="menuitem"
              tabIndex={-1}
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
