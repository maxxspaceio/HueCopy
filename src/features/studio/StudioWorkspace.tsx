import { useState } from "react";
import { useAppState } from "../../state/AppContext";
import { usePixelSample } from "../../state/SampleContext";
import type { RefObject } from "react";
import Histogram from "../../components/Histogram";
import MaterialIcon from "../../components/MaterialIcon";
import Slider from "../../components/Slider";
import Viewer from "../../components/Viewer";
import type { ViewerHandle } from "../../components/Viewer";
import { AdjustmentSliders } from "../../components/AdjustmentControls";
import type { NumericKey } from "../../lib/adjustmentKeys";
import {
  DrawerCloseButton,
  DrawerControls,
  DrawerScrim,
  DrawerToggle,
  useWorkspaceDrawer,
} from "../../components/WorkspaceDrawer";
import SuggestionPanel from "./SuggestionPanel";
import type {
  Adjustments,
  ColorSuggestion,
  ExportFormat,
  GalleryPhoto,
  ImportedImage,
  LookItem,
  OutputColorSpace,
} from "../../lib/api";
import { formatMs, fileName } from "../../lib/format";
import { usePalette } from "../../lib/palette";
import type { RecipePreset } from "../../lib/presets";

interface StudioWorkspaceProps {
  demo: boolean;
  photo: ImportedImage | null;
  reference: ImportedImage | null;
  gallery: GalleryPhoto[];
  lut: Uint8Array | null;
  lutSize: number;
  strength: number;
  adjustments: Adjustments;
  compare: boolean;
  split: number;
  busy: boolean;
  busyLabel: string | null;
  exportFormat: ExportFormat;
  exportQuality: number;
  exportColorSpace: OutputColorSpace;
  exportBitDepth: 8 | 16;
  matchMs: number | null;
  importMs: number | null;
  canUndo: boolean;
  canRedo: boolean;
  canSaveLook: boolean;
  activeLook: LookItem | null;
  activePreset: RecipePreset | null;
  presetList: RecipePreset[];
  viewerRef: RefObject<ViewerHandle | null>;
  onUndo: () => void;
  onRedo: () => void;
  onCompareChange: (value: boolean) => void;
  onSplitChange: (value: number) => void;
  onOpenPhoto: () => void;
  onOpenGallery: () => void;
  onClearRecent: () => void;
  onSelectPhoto: (entry: GalleryPhoto) => void;
  onPickReference: () => void;
  onMatch: () => void;
  onApplyPreset: (preset: RecipePreset) => void;
  onOpenColor: () => void;
  onStrengthChange: (value: number) => void;
  onBegin: () => void;
  onAdjust: (key: NumericKey, value: number) => void;
  onResetAdjustments: () => void;
  suggestions: ColorSuggestion[] | null;
  suggesting: boolean;
  onGenerateSuggestions: () => void;
  onApplySuggestion: (key: NumericKey, value: number) => void;
  onApplyAllSuggestions: () => void;
  onSaveLook: () => void;
  onExport: () => void;
  onExportCube: () => void;
  onImportCube: () => void;
  onExportFormatChange: (format: ExportFormat) => void;
  onExportQualityChange: (quality: number) => void;
  onExportColorSpaceChange: (colorSpace: OutputColorSpace) => void;
  onExportBitDepthChange: (bitDepth: 8 | 16) => void;
  onNavigateLibrary: () => void;
  onFitScale: (scale: number) => void;
  onError: (message: string) => void;
}

// Six quick presets fill the 2-column grid completely, so the left rail has
// no dead space between the palette and the recent-photos strip.
const QUICK_IDS = [
  "neon-night",
  "portra-400",
  "classic-neg",
  "cinestill-800t",
  "matte-nordic",
  "airy-daylight",
];

export default function StudioWorkspace() {
  const props: StudioWorkspaceProps = useAppState().studio;
  // Subscribe to the pixel sample here, not through the app-wide context: a
  // scope tick must not re-render the shell or the other workspaces.
  const sample = usePixelSample();
  const {
    demo,
    photo,
    reference,
    gallery,
    lut,
    lutSize,
    strength,
    adjustments,
    compare,
    split,
    busy,
    busyLabel,
    exportFormat,
    exportQuality,
    exportColorSpace,
    exportBitDepth,
    matchMs,
    importMs,
    canUndo,
    canRedo,
    canSaveLook,
    activeLook,
    activePreset,
    presetList,
    viewerRef,
  } = props;
  const drawer = useWorkspaceDrawer();
  const [tab, setTab] = useState(0);
  const [zoomLabel, setZoomLabel] = useState("适应");
  const palette = usePalette(reference?.preview, 5);
  const quickPresets = QUICK_IDS.map((id) => presetList.find((item) => item.id === id)).filter(
    (item): item is RecipePreset => Boolean(item),
  );

  const activeName =
    activePreset?.name ??
    activeLook?.name ??
    (lut ? (reference ? "参考图匹配" : "导入 LUT") : "原始图像");
  const extension = photo ? fileName(photo.path).split(".").pop()?.toUpperCase() : null;

  return (
    <div className={`studio-grid drawer-host${drawer.openRail ? " drawer-open" : ""}`}>
      <aside
        id="studio-rail-left"
        className={`rail rail-left drawer-rail drawer-rail-left${drawer.openRail === "left" ? " is-open" : ""}`}
      >
        <DrawerCloseButton label="参考图 / 素材" onClose={drawer.closeRail} />
        <div className="rail-heading">
          <span className="rail-title">参考图色彩 DNA</span>
          <button
            type="button"
            className="btn-link"
            onClick={props.onPickReference}
            disabled={busy}
          >
            更换
          </button>
        </div>

        {reference ? (
          <div className="dna-card">
            <div className="dna-thumb">
              <img src={reference.preview} alt={fileName(reference.path)} />
              <span className="ref-tag">REFERENCE</span>
            </div>
            <div className="dna-name-row">
              <span className="dna-name" title={reference.path}>
                {fileName(reference.path)}
              </span>
              <span className="dna-match">{matchMs !== null ? formatMs(matchMs) : "待匹配"}</span>
            </div>
            <p className="dna-desc">
              {reference.width} × {reference.height} · 提取 Oklab 色彩分布
            </p>
          </div>
        ) : (
          <div className="dna-empty">
            <MaterialIcon name="add_photo_alternate" size={26} />
            <span className="body-sm">导入一张参考图，提取它的色彩 DNA</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={props.onPickReference}
              disabled={busy}
            >
              选择参考图
            </button>
          </div>
        )}

        <div className="palette-block">
          <span className="palette-label">色彩指纹</span>
          <div className="palette-row">
            {(palette.length > 0
              ? palette
              : Array.from({ length: 5 }, (_, index) => ({
                  hex: ["#272A2F", "#32353A", "#1D2025", "#16191F", "#0B0E13"][index],
                  weight: 0,
                }))
            ).map((swatch, index) => (
              <span
                key={`${swatch.hex}-${index}`}
                className="palette-chip"
                style={{ background: swatch.hex }}
                title={swatch.hex}
              />
            ))}
          </div>
        </div>

        <div className="quick-presets">
          <div className="rail-heading">
            <span className="palette-label">常用参考预设</span>
            <button type="button" className="btn-link" onClick={props.onNavigateLibrary}>
              全部
            </button>
          </div>
          <div className="quick-grid">
            {quickPresets.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`quick-card ${activePreset?.id === preset.id ? "is-active" : ""}`}
                onClick={() => props.onApplyPreset(preset)}
                disabled={!photo}
              >
                <img src={preset.cover} alt={preset.name} />
                <span>{preset.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="project-strip">
          <div className="rail-heading">
            <span className="palette-label">最近打开</span>
            <span className="mono-sm muted">{gallery.length} 张</span>
          </div>
          <div className="project-grid">
            {gallery.slice(0, 3).map((entry) => (
              <button
                key={entry.path}
                type="button"
                className={`project-thumb ${photo?.path === entry.path ? "is-active" : ""}`}
                title={`${entry.name} · 点击切换`}
                onClick={() => props.onSelectPhoto(entry)}
                disabled={busy}
              >
                <img src={entry.thumb} alt={entry.name} />
              </button>
            ))}
            <button
              type="button"
              className="project-thumb project-add"
              title="打开照片"
              onClick={props.onOpenPhoto}
              disabled={busy}
            >
              <MaterialIcon name="add" size={18} />
            </button>
          </div>
          {gallery.length > 0 ? (
            <div className="project-actions">
              <button type="button" className="btn-link" onClick={props.onOpenGallery}>
                打开项目图库 (G)
              </button>
              <button type="button" className="btn-link" onClick={props.onClearRecent}>
                清空记录
              </button>
            </div>
          ) : (
            <p className="body-sm muted project-empty">
              最近打开的照片会保存在这里，重启应用后仍可一键切换。
            </p>
          )}
        </div>
      </aside>

      <section className="studio-center">
        <DrawerControls>
          <DrawerToggle
            side="left"
            label="参考图 / 素材"
            icon="photo_library"
            railId="studio-rail-left"
            open={drawer.openRail === "left"}
            onToggle={drawer.toggleRail}
          />
          <DrawerToggle
            side="right"
            label="调色参数 / 建议"
            icon="tune"
            railId="studio-rail-right"
            open={drawer.openRail === "right"}
            onToggle={drawer.toggleRail}
          />
        </DrawerControls>
        <div className="canvas-toolbar">
          <div className="canvas-file">
            <MaterialIcon name="image" size={16} />
            <span className="canvas-file-name" title={photo?.path}>
              {photo ? fileName(photo.path) : "未打开照片"}
            </span>
            {photo && (
              <span className="canvas-file-meta">
                {photo.width}×{photo.height}
                {extension ? ` · ${extension}` : ""}
              </span>
            )}
          </div>
          <div className="toolbar-cluster">
            <button
              type="button"
              className="btn-icon"
              aria-label="撤销 (Ctrl+Z)"
              title="撤销 (Ctrl+Z)"
              onClick={props.onUndo}
              disabled={!canUndo || busy}
            >
              <MaterialIcon name="undo" size={16} />
            </button>
            <button
              type="button"
              className="btn-icon"
              aria-label="重做 (Ctrl+Shift+Z)"
              title="重做 (Ctrl+Shift+Z)"
              onClick={props.onRedo}
              disabled={!canRedo || busy}
            >
              <MaterialIcon name="redo" size={16} />
            </button>
            <span className="toolbar-divider" />
            <button
              type="button"
              className={`btn-pill ${compare ? "is-active" : ""}`}
              onClick={() => props.onCompareChange(!compare)}
              disabled={!photo}
            >
              <MaterialIcon name="compare" size={15} />
              分屏对比
            </button>
            <span className="toolbar-divider" />
            <button
              type="button"
              className="btn-pill"
              aria-label="色轮/曲线"
              title="色轮/曲线"
              onClick={props.onOpenColor}
              disabled={!photo || busy}
            >
              <MaterialIcon name="palette" size={15} />
              色轮/曲线
            </button>
            <span className="zoom-pill" aria-live="polite">
              {zoomLabel}
            </span>
          </div>
        </div>

        <div className="canvas-stage">
          <Viewer
            ref={viewerRef}
            image={photo}
            lut={lut}
            lutSize={lutSize}
            strength={strength}
            adjustments={adjustments}
            compare={compare}
            split={split}
            onSplitChange={props.onSplitChange}
            onOpenPhoto={props.onOpenPhoto}
            onError={props.onError}
            busyLabel={busyLabel}
            demo={demo}
            onFitScale={props.onFitScale}
            onZoomChange={({ scale, mode }) =>
              setZoomLabel(mode === "fit" ? `适应 ${Math.round(scale * 100)}%` : `${mode}%`)
            }
          />
        </div>

        <div className="studio-dock">
          <span className="dock-status">
            <span className="status-dot" />
            {photo
              ? `${activeName}${lut ? ` · LUT ${lutSize}³` : ""} · 强度 ${Math.round(strength * 100)}%`
              : "等待照片"}
            {importMs !== null && photo ? ` · 导入 ${formatMs(importMs)}` : ""}
          </span>
          <div className="dock-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={props.onSaveLook}
              disabled={!canSaveLook || busy}
              title={canSaveLook ? "保存当前 Look (Ctrl+S)" : "先匹配参考图才能保存 Look"}
            >
              <MaterialIcon name="bookmark_add" size={16} />
              保存 Look
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={props.onExport}
              disabled={!photo || busy}
            >
              <MaterialIcon name="ios_share" size={16} />
              导出成片
            </button>
          </div>
        </div>
      </section>

      <aside
        id="studio-rail-right"
        className={`rail rail-right drawer-rail drawer-rail-right${drawer.openRail === "right" ? " is-open" : ""}`}
      >
        <DrawerCloseButton label="调色参数 / 建议" onClose={drawer.closeRail} />
        <SuggestionPanel
          suggestions={props.suggestions}
          busy={props.suggesting}
          disabled={!photo || demo}
          onGenerate={props.onGenerateSuggestions}
          onApplyOne={props.onApplySuggestion}
          onApplyAll={props.onApplyAllSuggestions}
        />

        <Histogram image={sample} meta={lut ? "LUT 预览 · sRGB" : "sRGB · 实时"} />

        <div className="inspector-tabs">
          <div className="tab-bar" role="tablist">
            {["仿色引擎", "光影微调", "LUT 配方"].map((label, index) => (
              <button
                key={label}
                type="button"
                role="tab"
                aria-selected={tab === index}
                className={`tab-button ${tab === index ? "is-active" : ""}`}
                onClick={() => setTab(index)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 0 && (
            <div className="tab-panel">
              <div className="panel">
                <div className="rail-heading" style={{ marginBottom: 8 }}>
                  <span className="label-sm muted">仿色强度</span>
                  <span className="mono-md tone-coral-text">{Math.round(strength * 100)}%</span>
                </div>
                <Slider
                  label="强度"
                  value={strength}
                  min={0}
                  max={1}
                  format={(value) => `${Math.round(value * 100)}%`}
                  onBegin={props.onBegin}
                  onChange={(value) => props.onStrengthChange(value)}
                />
                <div style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-block"
                    onClick={props.onMatch}
                    disabled={!photo || !reference || busy}
                  >
                    <MaterialIcon name="auto_fix" size={16} />
                    {lut ? "重新匹配参考图" : "匹配参考图色彩"}
                  </button>
                </div>
              </div>

              <div className="panel">
                <div className="detail-params">
                  <div className="detail-row">
                    <span>分析引擎</span>
                    <span className="mono-sm">Oklab 分布映射</span>
                  </div>
                  <div className="detail-row">
                    <span>LUT 尺寸</span>
                    <span className="mono-sm">{lut ? `${lutSize}³` : "—"}</span>
                  </div>
                  <div className="detail-row">
                    <span>匹配耗时</span>
                    <span className="mono-sm">{matchMs !== null ? formatMs(matchMs) : "—"}</span>
                  </div>
                  <div className="detail-row">
                    <span>参考统计</span>
                    <span className="mono-sm">
                      {activeLook ? "Look 已加载" : reference ? "就绪" : "未选择"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="panel">
                <p className="body-sm muted" style={{ margin: 0 }}>
                  匹配会从参考图提取 Oklab 分布并生成 {lutSize}³ LUT，
                  可继续在「光影微调」中叠加手动调整。
                </p>
              </div>

              {photo && (
                <div className="panel">
                  <span className="settings-label">原图信息</span>
                  <div className="detail-row">
                    <span>源色彩空间</span>
                    <span className="mono-sm">
                      {photo.sourceColorSpace ?? "sRGB"}
                      {photo.hasIccProfile ? " · ICC" : ""}
                    </span>
                  </div>
                  {photo.exif?.cameraModel && (
                    <div className="detail-row">
                      <span>相机</span>
                      <span className="mono-sm">
                        {[photo.exif.cameraMake, photo.exif.cameraModel].filter(Boolean).join(" ")}
                      </span>
                    </div>
                  )}
                  {photo.exif?.lensModel && (
                    <div className="detail-row">
                      <span>镜头</span>
                      <span className="mono-sm">{photo.exif.lensModel}</span>
                    </div>
                  )}
                  {photo.exif?.capturedAt && (
                    <div className="detail-row">
                      <span>拍摄时间</span>
                      <span className="mono-sm">{photo.exif.capturedAt}</span>
                    </div>
                  )}
                  <div className="detail-row">
                    <span>拍摄参数</span>
                    <span className="mono-sm">
                      {[
                        photo.exif?.iso ? `ISO ${photo.exif.iso}` : null,
                        photo.exif?.aperture ? `f/${photo.exif.aperture}` : null,
                        photo.exif?.shutterSpeed ? `${photo.exif.shutterSpeed}s` : null,
                        photo.exif?.focalLength ? `${photo.exif.focalLength}mm` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "无 EXIF 数据"}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 1 && (
            <div className="tab-panel is-tight">
              <AdjustmentSliders
                adjustments={adjustments}
                onBegin={props.onBegin}
                onAdjust={(key, value) => props.onAdjust(key, value)}
              />
              <button
                type="button"
                className="btn-link"
                onClick={props.onResetAdjustments}
                disabled={!photo}
              >
                重置全部参数
              </button>
            </div>
          )}

          {tab === 2 && (
            <div className="tab-panel">
              <div className="settings-group">
                <span className="settings-label">导出格式</span>
                <div className="segmented">
                  <button
                    type="button"
                    className={exportFormat === "jpg" ? "is-active" : ""}
                    onClick={() => props.onExportFormatChange("jpg")}
                  >
                    JPG
                  </button>
                  <button
                    type="button"
                    className={exportFormat === "png" ? "is-active" : ""}
                    onClick={() => props.onExportFormatChange("png")}
                  >
                    PNG
                  </button>
                  <button
                    type="button"
                    className={exportFormat === "tiff" ? "is-active" : ""}
                    onClick={() => props.onExportFormatChange("tiff")}
                  >
                    TIFF
                  </button>
                </div>
              </div>

              <div className="settings-group">
                <span className="settings-label">输出色彩空间</span>
                <div className="segmented">
                  <button
                    type="button"
                    className={exportColorSpace === "srgb" ? "is-active" : ""}
                    onClick={() => props.onExportColorSpaceChange("srgb")}
                  >
                    sRGB
                  </button>
                  <button
                    type="button"
                    className={exportColorSpace === "display-p3" ? "is-active" : ""}
                    onClick={() => props.onExportColorSpaceChange("display-p3")}
                  >
                    Display P3
                  </button>
                </div>
              </div>

              {exportFormat === "tiff" && (
                <div className="settings-group">
                  <span className="settings-label">TIFF 位深</span>
                  <div className="segmented">
                    <button
                      type="button"
                      className={exportBitDepth === 8 ? "is-active" : ""}
                      onClick={() => props.onExportBitDepthChange(8)}
                    >
                      8-bit
                    </button>
                    <button
                      type="button"
                      className={exportBitDepth === 16 ? "is-active" : ""}
                      onClick={() => props.onExportBitDepthChange(16)}
                    >
                      16-bit
                    </button>
                  </div>
                  <span className="body-sm muted">
                    16-bit TIFF 使用 8-bit 调色结果写入 16-bit 容器。
                  </span>
                </div>
              )}

              <Slider
                label="JPEG 质量"
                value={exportQuality}
                min={40}
                max={100}
                step={1}
                tone="amber"
                format={(value) => `${Math.round(value)}`}
                onChange={(value) => props.onExportQualityChange(value)}
                disabled={exportFormat !== "jpg"}
              />

              <div className="lut-card">
                <span className="settings-label">LUT 配方</span>
                <p>
                  {lut
                    ? `当前 ${lutSize}³ LUT 可导出为 .cube，兼容 DaVinci Resolve、Premiere 与 Final Cut Pro。`
                    : "匹配参考图或导入 .cube 后，可导出 LUT 配方。"}
                </p>
                <div className="lut-meta">
                  <span className="mono-sm muted">
                    {lut ? `${lutSize}³ · 33 点采样` : "尚未生成"}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={props.onImportCube}
                    disabled={busy}
                  >
                    <MaterialIcon name="file_open" size={14} />
                    导入 .cube
                  </button>
                </div>
              </div>

              <div className="panel">
                <p className="body-sm muted" style={{ margin: 0 }}>
                  导出成片使用当前主预览分辨率与全部参数；单张导出会在保存对话框中选择位置。
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="inspector-footer">
          <button
            type="button"
            className="btn btn-secondary btn-block"
            onClick={props.onExportCube}
            disabled={!lut || busy}
          >
            <MaterialIcon name="movie" size={16} />
            保存 .cube 配方
          </button>
          <span className="mono-sm muted" style={{ textAlign: "center" }}>
            {activeLook
              ? `当前 Look · ${activeLook.name}`
              : lut
                ? "当前 LUT · 未保存"
                : "sRGB · 本地处理"}
          </span>
        </div>
      </aside>
      <DrawerScrim open={drawer.openRail !== null} onClose={drawer.closeRail} />
    </div>
  );
}
