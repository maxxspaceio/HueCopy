import { useEffect, useMemo, useState } from "react";
import { useAppState } from "../../state/AppContext";
import MaterialIcon from "../../components/MaterialIcon";
import type { GalleryPhoto, ImportedImage, LookItem } from "../../lib/api";
import { PRESET_CATEGORIES, type RecipePreset } from "../../lib/presets";
import { swatchesForAdjustments } from "../../lib/palette";
import {
  DrawerCloseButton,
  DrawerControls,
  DrawerScrim,
  DrawerToggle,
  useWorkspaceDrawer,
} from "../../components/WorkspaceDrawer";

export type LibrarySelection =
  | { kind: "preset"; id: string }
  | { kind: "look"; id: string }
  | null;

interface LibraryWorkspaceProps {
  presets: RecipePreset[];
  looks: LookItem[];
  selection: LibrarySelection;
  photo: ImportedImage | null;
  gallery: GalleryPhoto[];
  demo: boolean;
  busy: boolean;
  activePresetId: string | null;
  activeLookId: string | null;
  onSelect: (selection: LibrarySelection) => void;
  onApplyPreset: (preset: RecipePreset) => void;
  onApplyLook: (look: LookItem) => void;
  onImportCube: () => void;
  onImportOclook: () => void;
  onSendToBatch: (selection: Exclude<LibrarySelection, null>) => void;
  onDownloadCube: (selection: Exclude<LibrarySelection, null>) => void;
  onExportOclook: (look: LookItem) => void;
  onUpdateLook: (
    look: LookItem,
    name: string,
    album: string,
    clearCover: boolean,
  ) => Promise<void>;
  onUsePhotoCover: (look: LookItem) => Promise<void>;
  onDeleteLook: (look: LookItem) => Promise<void>;
  onOpenPhoto: () => void;
}

function CurvePreview({ curves }: { curves: number[][] }) {
  const points = curves[0] ?? [0, 0.25, 0.5, 0.75, 1];
  const path = points
    .map((value, index) => `${(index / 4) * 100},${100 - value * 100}`)
    .join(" L");
  return (
    <svg
      className="curve-preview"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-label="主曲线预览"
    >
      <line x1="0" y1="100" x2="100" y2="0" stroke="#2E323A" strokeDasharray="3 3" />
      <path d={`M${path}`} fill="none" stroke="#F9BC45" strokeWidth="1.4" />
    </svg>
  );
}

function formatDate(timestamp: number): string {
  if (!timestamp) return "—";
  return new Date(timestamp).toLocaleDateString("zh-CN");
}

export default function LibraryWorkspace() {
  const props: LibraryWorkspaceProps = useAppState().library;
  const {
  presets,
  looks,
  selection,
  photo,
  gallery,
  demo,
  busy,
  activePresetId,
  activeLookId,
  onSelect,
  onApplyPreset,
  onApplyLook,
  onImportCube,
  onImportOclook,
  onSendToBatch,
  onDownloadCube,
  onExportOclook,
  onUpdateLook,
  onUsePhotoCover,
  onDeleteLook,
  onOpenPhoto,
} = props;
  const drawer = useWorkspaceDrawer();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("全部配方");
  const [editName, setEditName] = useState("");
  const [editAlbum, setEditAlbum] = useState("");

  const categories = useMemo(
    () => ["全部配方", ...PRESET_CATEGORIES.filter((item) => item !== "全部配方"), "我的 Look"],
    [],
  );

  const selectedPreset =
    selection?.kind === "preset"
      ? presets.find((item) => item.id === selection.id) ?? null
      : null;
  const selectedLook =
    selection?.kind === "look"
      ? looks.find((item) => item.id === selection.id) ?? null
      : null;
  const selected = selectedPreset
    ? { kind: "preset" as const, preset: selectedPreset }
    : selectedLook
      ? { kind: "look" as const, look: selectedLook }
      : null;

  useEffect(() => {
    if (selectedLook) {
      setEditName(selectedLook.name);
      setEditAlbum(selectedLook.album);
    }
  }, [selectedLook?.id, selectedLook?.name, selectedLook?.album, selectedLook]);

  const normalized = query.trim().toLowerCase();
  const filteredPresets = presets.filter((preset) => {
    if (category === "我的 Look") return false;
    if (category !== "全部配方" && preset.category !== category) return false;
    if (!normalized) return true;
    return [preset.name, preset.tag, preset.category, preset.description]
      .join(" ")
      .toLowerCase()
      .includes(normalized);
  });
  const filteredLooks = looks.filter((look) => {
    if (category !== "全部配方" && category !== "我的 Look") return false;
    if (!normalized) return true;
    return [look.name, look.album].join(" ").toLowerCase().includes(normalized);
  });

  const total = filteredPresets.length + filteredLooks.length;
  const selectionKey = selected
    ? `${selected.kind}-${selected.kind === "preset" ? selected.preset.id : selected.look.id}`
    : null;

  return (
    <div className={`library-grid-layout drawer-host${drawer.openRail ? " drawer-open" : ""}`}>
      <section className="library-main">
        <DrawerControls>
          <DrawerToggle
            side="right"
            label="配方详情"
            icon="bookmark"
            railId="library-detail"
            open={drawer.openRail === "right"}
            onToggle={drawer.toggleRail}
          />
        </DrawerControls>
        <div className="library-head">
          <div className="library-title-row">
            <div>
              <h1>预设与仿色配方库</h1>
              <p>
                {presets.length} 个内置色彩配方，{looks.length} 个已保存 Look；可发送到工作台或批量队列。
                每一个配方都可在工作台继续微调后导出。
              </p>
            </div>
            <div className="library-tools">
              <label className="search-box">
                <MaterialIcon name="search" size={16} />
                <input
                  className="search-input"
                  value={query}
                  placeholder="搜索配方、风格或 Look…"
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onImportCube}
                disabled={demo || busy}
              >
                <MaterialIcon name="upload_file" size={16} />
                导入 .cube
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onImportOclook}
                disabled={demo || busy}
                title="导入 HueCopy .oclook 分享包"
              >
                <MaterialIcon name="download_for_offline" size={16} />
                导入 .oclook
              </button>
            </div>
          </div>
          <div className="chip-row">
            {categories.map((item) => (
              <button
                key={item}
                type="button"
                className={`chip ${category === item ? "is-active" : ""}`}
                onClick={() => setCategory(item)}
              >
                {item}
              </button>
            ))}
          </div>
        </div>

        <div className="preset-cards">
          {filteredPresets.map((preset) => {
            const active = activePresetId === preset.id;
            const picked = selectedPreset?.id === preset.id;
            return (
              <div
                key={preset.id}
                role="button"
                tabIndex={0}
                className={`preset-card ${picked ? "is-active" : ""}`}
                onClick={() => onSelect({ kind: "preset", id: preset.id })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect({ kind: "preset", id: preset.id });
                  }
                }}
              >
                <div className="preset-cover">
                  <img src={preset.cover} alt={preset.name} loading="lazy" />
                  {active && <span className="selected-badge">当前</span>}
                </div>
                <div className="preset-card-body">
                  <div className="preset-title-row">
                    <h3>{preset.name}</h3>
                    <span className="preset-type" style={{ color: "var(--secondary)" }}>
                      {preset.tag}
                    </span>
                  </div>
                  <p className="preset-desc">{preset.description}</p>
                  <div className="preset-swatches">
                    {preset.swatches.map((swatch, index) => (
                      <span key={`${swatch}-${index}`} style={{ background: swatch }} />
                    ))}
                  </div>
                </div>
                <div className="preset-card-footer">
                  <span className="preset-meta">
                    {preset.category} · 强度 {Math.round(preset.strength * 100)}%
                  </span>
                  <button
                    type="button"
                    className="apply-btn"
                    disabled={!photo}
                    onClick={(event) => {
                      event.stopPropagation();
                      onApplyPreset(preset);
                    }}
                  >
                    {active ? "已应用" : "应用"}
                  </button>
                </div>
              </div>
            );
          })}

          {filteredLooks.map((look) => {
            const active = activeLookId === look.id;
            const picked = selectedLook?.id === look.id;
            const swatches = swatchesForAdjustments(look.adjustments);
            return (
              <div
                key={look.id}
                role="button"
                tabIndex={0}
                className={`preset-card ${picked ? "is-active" : ""}`}
                onClick={() => onSelect({ kind: "look", id: look.id })}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect({ kind: "look", id: look.id });
                  }
                }}
              >
                <div className="preset-cover">
                  {look.cover ? (
                    <img src={look.cover} alt={look.name} loading="lazy" />
                  ) : (
                    <div className="preset-cover-fallback">
                      <MaterialIcon name="bookmark" size={26} />
                    </div>
                  )}
                  {active && <span className="selected-badge">当前</span>}
                </div>
                <div className="preset-card-body">
                  <div className="preset-title-row">
                    <h3>{look.name}</h3>
                    <span className="preset-type" style={{ color: "var(--tertiary)" }}>
                      LOOK
                    </span>
                  </div>
                  <p className="preset-desc">
                    {look.album || "未分组"} · 参考图统计 + 手动调色参数
                  </p>
                  <div className="preset-swatches">
                    {swatches.map((swatch, index) => (
                      <span key={`${swatch}-${index}`} style={{ background: swatch }} />
                    ))}
                  </div>
                </div>
                <div className="preset-card-footer">
                  <span className="preset-meta">
                    强度 {Math.round(look.strength * 100)}% · {formatDate(look.updatedAt)}
                  </span>
                  <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                    <button
                      type="button"
                      className="card-icon-btn"
                      title="导出 .oclook"
                      disabled={demo || busy}
                      onClick={(event) => {
                        event.stopPropagation();
                        onExportOclook(look);
                      }}
                    >
                      <MaterialIcon name="ios_share" size={14} />
                    </button>
                    <button
                      type="button"
                      className="apply-btn"
                      disabled={!photo}
                      onClick={(event) => {
                        event.stopPropagation();
                        onApplyLook(look);
                      }}
                    >
                      {active ? "已应用" : "应用"}
                    </button>
                  </span>
                </div>
              </div>
            );
          })}

          {total === 0 && (
            <div className="library-empty">
              <MaterialIcon name="search_off" size={28} />
              <span className="body-md">没有找到匹配的配方</span>
              <span className="body-sm">尝试更换关键词或分类。</span>
            </div>
          )}
        </div>

        {!photo && (
          <div className="library-empty">
            <MaterialIcon name="image" size={26} />
            <span className="body-md">先打开一张照片，才能应用配方</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenPhoto}>
              打开照片
            </button>
          </div>
        )}
      </section>

      <aside
        id="library-detail"
        className={`library-detail drawer-rail drawer-rail-right${drawer.openRail === "right" ? " is-open" : ""}`}
      >
        <DrawerCloseButton label="配方详情" onClose={drawer.closeRail} />
        {selected ? (
          <>
            <div className="detail-title-row">
              <div>
                <h2>{selected.kind === "preset" ? selected.preset.name : selected.look.name}</h2>
                <p className="body-sm muted" style={{ margin: "2px 0 0" }}>
                  {selected.kind === "preset"
                    ? `${selected.preset.category} · ${selected.preset.tag}`
                    : selected.look.album || "未分组 Look"}
                </p>
              </div>
              <span className="lut-badge">
                {selected.kind === "preset"
                  ? "33³ LUT"
                  : activeLookId === selected.look.id
                    ? "ACTIVE"
                    : "LOOK"}
              </span>
            </div>

            <div className="preset-cover" style={{ height: 150 }}>
              {selected.kind === "preset" ? (
                <img src={selected.preset.cover} alt={selected.preset.name} />
              ) : selected.look.cover ? (
                <img src={selected.look.cover} alt={selected.look.name} />
              ) : (
                <div className="preset-cover-fallback">
                  <MaterialIcon name="bookmark" size={28} />
                </div>
              )}
            </div>

            <CurvePreview
              curves={
                selected.kind === "preset"
                  ? selected.preset.adjustments.curves
                  : selected.look.adjustments.curves
              }
            />

            <p className="body-sm muted" style={{ margin: 0 }}>
              {selected.kind === "preset"
                ? selected.preset.description
                : `由 ${selected.look.refPath ? selected.look.refPath.split(/[\\/]/).pop() : "参考图"} 的色彩统计生成，可继续在工作台微调。`}
            </p>

            <div className="detail-params">
              <div className="detail-row">
                <span>配方强度</span>
                <span className="mono-sm">
                  {Math.round(
                    (selected.kind === "preset"
                      ? selected.preset.strength
                      : selected.look.strength) * 100,
                  )}
                  %
                </span>
              </div>
              <div className="detail-row">
                <span>类型</span>
                <span className="mono-sm">
                  {selected.kind === "preset" ? "调色参数 · 33³ LUT" : "LUT + 调色参数"}
                </span>
              </div>
              <div className="detail-row">
                <span>{selected.kind === "preset" ? "适用场景" : "更新时间"}</span>
                <span className="mono-sm">
                  {selected.kind === "preset"
                    ? selected.preset.tag
                    : formatDate(selected.look.updatedAt)}
                </span>
              </div>
              <div className="detail-row">
                <span>项目照片</span>
                <span className="mono-sm">{gallery.length} 张</span>
              </div>
            </div>

            {selected.kind === "look" && (
              <div className="settings-card">
                <div className="form-field">
                  <span className="form-label">Look 名称</span>
                  <input
                    className="text-input"
                    value={editName}
                    onChange={(event) => setEditName(event.target.value)}
                  />
                </div>
                <div className="form-field">
                  <span className="form-label">相册</span>
                  <input
                    className="text-input"
                    value={editAlbum}
                    placeholder="未分组"
                    onChange={(event) => setEditAlbum(event.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={busy || !editName.trim()}
                  onClick={() =>
                    void onUpdateLook(selected.look, editName, editAlbum, false)
                  }
                >
                  保存修改
                </button>
              </div>
            )}

            <div className="detail-actions">
              <button
                type="button"
                className="btn btn-primary btn-block"
                disabled={!photo || busy}
                onClick={() =>
                  selected.kind === "preset"
                    ? onApplyPreset(selected.preset)
                    : onApplyLook(selected.look)
                }
              >
                <MaterialIcon name="auto_fix_high" size={16} />
                应用到当前照片
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-block"
                disabled={!photo || busy}
                onClick={() =>
                  onSendToBatch({
                    kind: selected.kind,
                    id: selected.kind === "preset" ? selected.preset.id : selected.look.id,
                  })
                }
              >
                <MaterialIcon name="dynamic_feed" size={16} />
                送入批量队列
              </button>
              <button
                type="button"
                className="btn btn-quiet btn-block"
                disabled={demo || busy}
                onClick={() =>
                  onDownloadCube({
                    kind: selected.kind,
                    id: selected.kind === "preset" ? selected.preset.id : selected.look.id,
                  })
                }
              >
                <MaterialIcon name="movie" size={16} />
                导出 .cube 配方
                {selected.kind === "preset" && (
                  <span className="body-sm muted" style={{ marginTop: 8 }}>
                    LUT 包含颜色与曲线变换，不包含清晰度、颗粒和皮肤保护。
                  </span>
                )}
              </button>
              {selected.kind === "look" && (
                <button
                  type="button"
                  className="btn btn-quiet btn-block"
                  disabled={demo || busy}
                  onClick={() => onExportOclook(selected.look)}
                >
                  <MaterialIcon name="ios_share" size={16} />
                  导出 .oclook 分享包
                  <span className="body-sm muted" style={{ marginTop: 8 }}>
                    包含参考图统计、全部调色参数、封面与烘焙 33³ LUT，可跨设备导入。
                  </span>
                </button>
              )}
              {selected.kind === "look" && (
                <>
                  <button
                    type="button"
                    className="btn btn-quiet btn-block"
                    disabled={!photo || busy}
                    onClick={() => void onUsePhotoCover(selected.look)}
                  >
                    <MaterialIcon name="image" size={16} />
                    用当前照片设为封面
                  </button>
                  <button
                    type="button"
                    className="btn-link"
                    disabled={busy}
                    onClick={() => void onDeleteLook(selected.look)}
                  >
                    删除这个 Look
                  </button>
                </>
              )}
            </div>
            <span className="mono-sm muted" style={{ textAlign: "center" }}>
              {selectionKey ? `配方 ID · ${selectionKey.split("-").slice(1).join("-")}` : ""}
            </span>
          </>
        ) : (
          <div className="library-empty" style={{ border: 0 }}>
            <MaterialIcon name="tune" size={26} />
            <span className="body-md">选择一个配方</span>
            <span className="body-sm">在右侧查看参数并应用到当前照片。</span>
          </div>
        )}
      </aside>
      <DrawerScrim open={drawer.openRail !== null} onClose={drawer.closeRail} />
    </div>
  );
}
