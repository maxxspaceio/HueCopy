import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { PreviewRenderer } from "../gpu/PreviewRenderer";
import { errorMessage } from "../lib/api";
import type { Adjustments, ImportedImage } from "../lib/api";
import { identityLut } from "../lib/lut";
import MaterialIcon from "./MaterialIcon";

export interface ViewerHandle {
  toBlob: (type?: string, quality?: number) => Promise<Blob | null>;
  benchmark: (frames?: number) => Promise<number>;
  samplePixels: (maxEdge?: number, forceGraded?: boolean) => ImageData | null;
}

interface ViewerProps {
  image: ImportedImage | null;
  lut: Uint8Array | null;
  lutSize: number;
  strength: number;
  adjustments: Adjustments;
  compare: boolean;
  split: number;
  onSplitChange: (value: number) => void;
  onOpenPhoto: () => void;
  onError: (message: string) => void;
  busyLabel: string | null;
  demo: boolean;
  maxWidth?: number;
  onFitScale?: (scale: number) => void;
}

const Viewer = forwardRef<ViewerHandle, ViewerProps>(function Viewer(
  {
    image,
    lut,
    lutSize,
    strength,
    adjustments,
    compare,
    split,
    onSplitChange,
    onOpenPhoto,
    onError,
    busyLabel,
    demo,
    maxWidth,
    onFitScale,
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<PreviewRenderer | null>(null);
  const draggingRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdingRef = useRef(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const onFitScaleRef = useRef(onFitScale);
  onFitScaleRef.current = onFitScale;
  const [epoch, setEpoch] = useState(0);
  const [holdingCompare, setHoldingCompare] = useState(false);
  const isComparing = compare || holdingCompare;
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => {
      const styles = window.getComputedStyle(stage);
      setStageSize({
        width: Math.max(
          0,
          stage.clientWidth -
            parseFloat(styles.paddingLeft) -
            parseFloat(styles.paddingRight),
        ),
        height: Math.max(
          0,
          stage.clientHeight -
            parseFloat(styles.paddingTop) -
            parseFloat(styles.paddingBottom),
        ),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const scale =
    image && image.previewWidth > 0 && image.previewHeight > 0 && stageSize.width > 0 && stageSize.height > 0
      ? Math.min(
          Math.min(stageSize.width, maxWidth ?? stageSize.width) / image.previewWidth,
          stageSize.height / image.previewHeight,
          1,
        )
      : null;

  const fit =
    image && scale !== null
      ? {
          width: Math.max(1, image.previewWidth * scale),
          height: Math.max(1, image.previewHeight * scale),
        }
      : null;

  useEffect(() => {
    if (scale === null) return;
    onFitScaleRef.current?.(scale);
  }, [scale]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      rendererRef.current = new PreviewRenderer(canvas);
      setEpoch((value) => value + 1);
    } catch (error) {
      onErrorRef.current(errorMessage(error));
    }

    return () => {
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !image) return;
    renderer.setImage(image.preview).catch((error: unknown) => {
      onErrorRef.current(errorMessage(error));
    });
  }, [image, epoch]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    try {
      renderer.setLut(lut ?? identityLut(lutSize), lutSize);
    } catch (error) {
      onErrorRef.current(errorMessage(error));
    }
  }, [lut, lutSize, epoch]);

  useEffect(() => {
    rendererRef.current?.setStrength(strength);
  }, [strength, epoch]);

  useEffect(() => {
    rendererRef.current?.setAdjustments(adjustments);
  }, [adjustments, epoch]);

  useEffect(() => {
    rendererRef.current?.setSplit(isComparing ? split : -1);
  }, [isComparing, split, epoch]);

  useImperativeHandle(
    ref,
    () => ({
      toBlob: async (type = "image/jpeg", quality = 0.92) =>
        rendererRef.current?.toBlob(type, quality) ?? null,
      benchmark: async (frames = 120) =>
        rendererRef.current?.benchmark(frames) ?? 0,
      samplePixels: (maxEdge = 180, forceGraded = true) =>
        rendererRef.current?.samplePixels(maxEdge, forceGraded) ?? null,
    }),
    [],
  );

  const updateSplit = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    const value = (clientX - rect.left) / rect.width;
    onSplitChange(Math.min(0.98, Math.max(0.02, value)));
  };

  const stopHold = () => {
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
    if (holdingRef.current) {
      holdingRef.current = false;
      setHoldingCompare(false);
    }
  };

  useEffect(() => stopHold, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!image || event.button !== 0) return;
    stopHold();
    if (!isComparing) {
      holdTimerRef.current = window.setTimeout(() => {
        holdingRef.current = true;
        setHoldingCompare(true);
      }, 220);
    }
    if (isComparing) {
      draggingRef.current = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      updateSplit(event.clientX);
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateSplit(event.clientX);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    stopHold();
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <section className="viewer">
      <div className="viewer-stage" ref={stageRef}>
        <div
          className={`canvas-shell ${image ? "" : "is-empty"} ${
            isComparing && image ? "is-comparing" : ""
          }`}
          style={
            fit
              ? { width: `${fit.width}px`, height: `${fit.height}px` }
              : { display: image ? undefined : "none" }
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={() => {
            if (!draggingRef.current) stopHold();
          }}
        >
          <canvas ref={canvasRef} aria-label="调色预览" />
          {isComparing && image && (
            <>
              <span className="viewer-label viewer-label-before">原图</span>
              <span className="viewer-label viewer-label-after">HueCopy 仿色</span>
              <div
                className="split-line"
                style={{ left: `${Math.min(100, Math.max(0, split * 100))}%` }}
              >
                <span className="split-handle">
                  <MaterialIcon name="code" size={16} />
                </span>
              </div>
            </>
          )}
        </div>

        {!image && (
          <div className="viewer-empty">
            <span className="empty-orbit">
              <MaterialIcon name="image" size={30} />
            </span>
            <span className="eyebrow">START HERE</span>
            <h2>打开一张照片</h2>
            <p>
              选择 JPEG / PNG / WebP / TIFF，或由 Windows 编解码器支持的 HEIC / RAW，再给一张参考图。生成 Look 后可分屏对比，并以原始分辨率导出成片或 3D LUT。
            </p>
            <div className="empty-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={onOpenPhoto}
                disabled={busyLabel !== null}
              >
                <MaterialIcon name="folder_open" size={17} />
                {demo ? "加载示例照片" : "打开照片"}
              </button>
              {demo && (
                <span className="empty-hint">
                  <MaterialIcon name="auto_awesome" size={14} />
                  示例会同时准备参考图
                </span>
              )}
            </div>
          </div>
        )}

        {busyLabel && (
          <div className="viewer-busy">
            <span className="spinner" />
            <span>{busyLabel}</span>
          </div>
        )}
      </div>
    </section>
  );
});

export default Viewer;
