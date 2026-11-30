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
import { CompareIcon, FolderOpenIcon, ImageIcon, SparklesIcon } from "./Icons";

export interface ViewerHandle {
  toBlob: (type?: string, quality?: number) => Promise<Blob | null>;
  benchmark: (frames?: number) => Promise<number>;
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
  },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<PreviewRenderer | null>(null);
  const draggingRef = useRef(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const [epoch, setEpoch] = useState(0);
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

  const fit =
    image &&
    image.previewWidth > 0 &&
    image.previewHeight > 0 &&
    stageSize.width > 0 &&
    stageSize.height > 0
      ? (() => {
          const scale = Math.min(
            stageSize.width / image.previewWidth,
            stageSize.height / image.previewHeight,
            1,
          );
          return {
            width: Math.max(1, image.previewWidth * scale),
            height: Math.max(1, image.previewHeight * scale),
          };
        })()
      : null;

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
    if (!renderer || !lut) return;
    try {
      renderer.setLut(lut, lutSize);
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
    rendererRef.current?.setSplit(compare ? split : -1);
  }, [compare, split, epoch]);

  useImperativeHandle(
    ref,
    () => ({
      toBlob: async (type = "image/jpeg", quality = 0.92) =>
        rendererRef.current?.toBlob(type, quality) ?? null,
      benchmark: async (frames = 120) =>
        rendererRef.current?.benchmark(frames) ?? 0,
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

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!compare || !image) return;
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    updateSplit(event.clientX);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateSplit(event.clientX);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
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
            compare && image ? "is-comparing" : ""
          }`}
          style={fit ? { width: fit.width, height: fit.height } : undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <canvas ref={canvasRef} aria-label="调色预览" />
          {compare && image && (
            <>
              <span className="viewer-label viewer-label-before">原始</span>
              <span className="viewer-label viewer-label-after">LOOK</span>
              <div
                className="split-line"
                style={{
                  left: `${Math.min(100, Math.max(0, split * 100))}%`,
                }}
              >
                <span className="split-handle">
                  <CompareIcon size={15} />
                </span>
              </div>
            </>
          )}
        </div>
        {!image && (
          <div className="viewer-empty">
            <span className="empty-orbit">
              <ImageIcon size={30} />
            </span>
            <span className="eyebrow">START HERE</span>
            <h2>打开一张照片</h2>
            <p>
              选择 JPEG / PNG，再给一张参考图。生成 Look 后可分屏对比，并以原始分辨率导出成片或 3D LUT。
            </p>
            <div className="empty-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={onOpenPhoto}
                disabled={busyLabel !== null}
              >
                <FolderOpenIcon size={17} />
                {demo ? "加载示例照片" : "打开照片"}
              </button>
              {demo && (
                <span className="empty-hint">
                  <SparklesIcon size={14} />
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

      <div className="viewer-hint">
        <span className="viewer-hint-right">
          WebGL2 · sRGB · 本地渲染
        </span>
      </div>
    </section>
  );
});

export default Viewer;