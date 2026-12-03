import AppHeader from "./components/AppHeader";
import GalleryModal from "./components/GalleryModal";
import MaterialIcon from "./components/MaterialIcon";
import SaveLookDialog from "./components/SaveLookDialog";
import ShortcutHelpDialog from "./components/ShortcutHelpDialog";
import WindowResizers from "./components/WindowResizers";
import ColorWorkspace from "./features/color/ColorWorkspace";
import StudioWorkspace from "./features/studio/StudioWorkspace";
import LibraryWorkspace from "./features/library/LibraryWorkspace";
import BatchWorkspace from "./features/batch/BatchWorkspace";
import { useAppState } from "./state/AppContext";
import { SampleProvider } from "./state/SampleContext";

export default function AppShell() {
  const s = useAppState();
  const {
    demo,
    workspace,
    setWorkspace,
    photo,
    error,
    setError,
    toast,
    setToast,
    gallery,
    galleryOpen,
    setGalleryOpen,
    saveLookOpen,
    setSaveLookOpen,
    helpOpen,
    setHelpOpen,
    activeLook,
    handleOpenPhoto,
    handleImportFolder,
    handleSelectGalleryPhoto,
    handlePickReference,
    handleSaveLook,
    handleCheckUpdate,
    handleExport,
    canSaveLook,
    canExport,
    busyBool,
  } = s;

  return (
    <SampleProvider
      viewerRef={s.viewerRef}
      adjustments={s.adjustments}
      lut={s.lut}
      photo={photo}
      split={s.split}
      strength={s.strength}
      workspace={workspace}
    >
      <div className={`app-shell ${demo ? "" : "is-tauri"}`}>
        <AppHeader
          workspace={workspace}
          onWorkspaceChange={setWorkspace}
          busy={busyBool}
          canExport={canExport}
          canSaveLook={canSaveLook}
          hasGallery={gallery.length > 0}
          showExport={workspace !== "studio"}
          onImportReference={() => void handlePickReference()}
          onExport={() => void handleExport()}
          onOpenPhoto={() => void handleOpenPhoto()}
          onImportFolder={() => void handleImportFolder()}
          onOpenGallery={() => setGalleryOpen(true)}
          onSaveLook={() => setSaveLookOpen(true)}
          onCheckUpdate={() => void handleCheckUpdate()}
          onShowShortcutHelp={() => setHelpOpen(true)}
          onAbout={() =>
            setToast(`HueCopy ${__APP_VERSION__} · MaxxSpace · 照片仅在本机处理，不上传云端。`)
          }
        />

        <main
          className="workspace-body"
          id="workspace-panel"
          role="tabpanel"
          aria-labelledby={`workspace-tab-${workspace}`}
          tabIndex={0}
        >
          {workspace === "studio" && <StudioWorkspace />}
          {workspace === "color" && <ColorWorkspace />}
          {workspace === "library" && <LibraryWorkspace />}
          {workspace === "batch" && <BatchWorkspace />}
        </main>

        {galleryOpen && (
          <GalleryModal
            photos={gallery}
            activePath={photo?.path ?? null}
            onSelect={(entry) => void handleSelectGalleryPhoto(entry)}
            onClose={() => setGalleryOpen(false)}
          />
        )}

        <SaveLookDialog
          open={saveLookOpen}
          initialName={activeLook?.name ?? "我的 Look"}
          onClose={() => setSaveLookOpen(false)}
          onSubmit={handleSaveLook}
        />

        <ShortcutHelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

        {(error || toast) && (
          <div className="toast-layer">
            {error && (
              <div className="toast toast-error" role="alert">
                <span className="toast-icon">
                  <MaterialIcon name="error" size={16} />
                </span>
                <span className="toast-message">{error}</span>
                <button
                  type="button"
                  className="toast-close"
                  onClick={() => setError(null)}
                  aria-label="关闭错误提示"
                >
                  <MaterialIcon name="close" size={15} />
                </button>
              </div>
            )}
            {toast && (
              <div className="toast" role="status">
                <span className="toast-dot" />
                <span className="toast-message">{toast}</span>
              </div>
            )}
          </div>
        )}

        {!demo && <WindowResizers />}
      </div>
    </SampleProvider>
  );
}
