import { useState } from "react";
import { useAppState } from "../../state/AppContext";
import { usePixelSample } from "../../state/SampleContext";
import type { RefObject } from "react";
import ColorWheel from "../../components/ColorWheel";
import CurveEditor from "../../components/CurveEditor";
import MaterialIcon from "../../components/MaterialIcon";
import Viewer from "../../components/Viewer";
import type { ViewerHandle } from "../../components/Viewer";
import { HslMixer } from "../../components/AdjustmentControls";
import type { NumericKey } from "../../lib/adjustmentKeys";
import { WaveformScope, Vectorscope } from "../../components/Scopes";
import {
  DrawerCloseButton,
  DrawerControls,
  DrawerScrim,
  DrawerToggle,
  useWorkspaceDrawer,
} from "../../components/WorkspaceDrawer";
import type { Adjustments, ImportedImage } from "../../lib/api";
import { fileName } from "../../lib/format";

interface ColorWorkspaceProps {
  demo: boolean;
  photo: ImportedImage | null;
  lut: Uint8Array | null;
  lutSize: number;
  strength: number;
  adjustments: Adjustments;
  compare: boolean;
  split: number;
  busyLabel: string | null;
  viewerRef: RefObject<ViewerHandle | null>;
  onBack: () => void;
  onReset: () => void;
  onCompareChange: (value: boolean) => void;
  onSplitChange: (value: number) => void;
  onOpenPhoto: () => void;
  onError: (message: string) => void;
  onBegin: () => void;
  onAdjust: (key: NumericKey, value: number) => void;
  onHslChange: (band: number, channel: number, value: number) => void;
  onWheelChange: (index: number, value: [number, number, number]) => void;
  onCurvesChange: (curves: number[][]) => void;
  onApply: () => void;
}

export default function ColorWorkspace() {
  const props: ColorWorkspaceProps = useAppState().color;
  // Scopes subscribe to the pixel sample directly; see SampleContext.
  const sample = usePixelSample();
  const {
  demo,
  photo,
  lut,
  lutSize,
  strength,
  adjustments,
  compare,
  split,
  busyLabel,
  viewerRef,
  onBack,
  onReset,
  onCompareChange,
  onSplitChange,
  onOpenPhoto,
  onError,
  onBegin,
  onAdjust,
  onHslChange,
  onWheelChange,
  onCurvesChange,
  onApply,
} = props;
  const drawer = useWorkspaceDrawer();
  const [band, setBand] = useState(0);

  return (
    <div className={`color-grid drawer-host${drawer.openRail ? " drawer-open" : ""}`}>
      <section className="color-main">
        <DrawerControls>
          <DrawerToggle
            side="right"
            label="色轮 / 曲线参数"
            icon="palette"
            railId="color-rail"
            open={drawer.openRail === "right"}
            onToggle={drawer.toggleRail}
          />
        </DrawerControls>
        <div className="color-toolbar">
          <div className="color-context">
            <button
              type="button"
              className="btn btn-secondary btn-back"
              aria-label="返回工作台"
              title="返回工作台 (Esc)"
              onClick={onBack}
            >
              <MaterialIcon name="arrow_back" size={16} />
              <span className="btn-label-optional">返回工作台</span>
            </button>
            <div>
              <div className="color-mode">COLOR ROOM · 专业调色</div>
              <div className="canvas-file">
                <span className="canvas-file-name" title={photo?.path}>
                  {photo ? fileName(photo.path) : "未打开照片"}
                </span>
                {photo && (
                  <span className="canvas-file-meta">
                    {photo.width}×{photo.height}
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="toolbar-cluster">
            <button type="button" className="btn-link" onClick={onReset}>
              重置
            </button>
            <button
              type="button"
              className={`btn-pill ${compare ? "is-active" : ""}`}
              onClick={() => onCompareChange(!compare)}
              disabled={!photo}
            >
              <MaterialIcon name="compare" size={15} />
              分屏对比
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenPhoto}
            >
              <MaterialIcon name="image" size={15} />
              打开照片
            </button>
          </div>
        </div>

        <div className="color-stage">
          <Viewer
            ref={viewerRef}
            image={photo}
            lut={lut}
            lutSize={lutSize}
            strength={strength}
            adjustments={adjustments}
            compare={compare}
            split={split}
            onSplitChange={onSplitChange}
            onOpenPhoto={onOpenPhoto}
            onError={onError}
            busyLabel={busyLabel}
            demo={demo}
            maxWidth={720}
          />
        </div>

        <div className="scopes-grid">
          <WaveformScope image={sample} />
          <Vectorscope image={sample} />
        </div>
      </section>

      <aside
        id="color-rail"
        className={`color-rail drawer-rail drawer-rail-right${drawer.openRail === "right" ? " is-open" : ""}`}
      >
        <DrawerCloseButton label="色轮 / 曲线参数" onClose={drawer.closeRail} />
        <div className="rail-heading">
          <span className="rail-title">三路色轮 Color Wheels</span>
          <button type="button" className="btn-link" onClick={onReset}>
            全部复位
          </button>
        </div>

        <div className="wheel-grid">
          {["阴影 Lift", "中间调 Gamma", "高光 Gain"].map((label, index) => (
            <ColorWheel
              key={label}
              label={label}
              tone={index === 0 ? "coral" : index === 1 ? "teal" : "amber"}
              value={
                (adjustments.wheels[index] ?? [0, 0, 0]) as [number, number, number]
              }
              onBegin={onBegin}
              onChange={(value) => onWheelChange(index, value)}
            />
          ))}
        </div>

        <CurveEditor
          curves={adjustments.curves}
          onBegin={onBegin}
          onChange={(curves) => onCurvesChange(curves)}
        />

        <HslMixer
          hsl={adjustments.hsl}
          band={band}
          onBandChange={setBand}
          onBegin={onBegin}
          onChange={onHslChange}
        />

        <div className="panel">
          <div className="slider-list is-compact">
            {(
              [
                ["temperature", "色温"],
                ["tint", "色调"],
                ["vibrance", "自然饱和度"],
                ["saturation", "饱和度"],
              ] as Array<[NumericKey, string]>
            ).map(([key, label]) => (
              <label key={key} className="settings-row">
                <span className="slider-label is-muted">{label}</span>
                <input
                  className="range tone-teal"
                  type="range"
                  min={-1}
                  max={1}
                  step={0.01}
                  value={adjustments[key]}
                  aria-label={label}
                  style={{
                    ["--fill" as string]: `${((adjustments[key] + 1) / 2) * 100}%`,
                    width: "180px",
                  }}
                  onPointerDown={onBegin}
                  onChange={(event) => onAdjust(key, Number(event.target.value))}
                />
              </label>
            ))}
          </div>
        </div>

        <div className="color-rail-footer">
          <button type="button" className="btn btn-primary btn-block btn-lg" onClick={onApply}>
            <MaterialIcon name="check" size={16} />
            应用并返回工作台
          </button>
          <p className="mono-sm muted" style={{ textAlign: "center", marginTop: 8 }}>
            所有调整实时预览 · 按住空格或图片对比
          </p>
        </div>
      </aside>
      <DrawerScrim open={drawer.openRail !== null} onClose={drawer.closeRail} />
    </div>
  );
}
