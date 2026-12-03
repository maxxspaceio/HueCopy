import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type { ViewerHandle } from "../components/Viewer";
import type { Adjustments, ImportedImage } from "../lib/api";
import type { Workspace } from "../lib/workspaces";

/**
 * Pixel samples live in their own context. A rising sample used to update the
 * top-level controller state, which changed the AppContext value and re-rendered
 * the entire shell on every scope tick. Consumers of this context are the only
 * components that re-render now.
 */
const SampleContext = createContext<ImageData | null>(null);

export function usePixelSample(): ImageData | null {
  return useContext(SampleContext);
}

interface SampleProviderProps {
  viewerRef: RefObject<ViewerHandle | null>;
  adjustments: Adjustments;
  lut: Uint8Array | null;
  photo: ImportedImage | null;
  split: number;
  strength: number;
  workspace: Workspace;
  children: ReactNode;
}

/**
 * WebGL uploads and the graded render can land a few frames after React commits.
 * A short, bounded frame tail replaces the old 900 ms polling interval: one
 * debounced capture, then at most FOLLOW_FRAMES extra captures. There is no
 * periodic setState any more.
 */
const FOLLOW_FRAMES = 4;
const SETTLE_MS = 180;

function signatureOf(image: ImageData): string {
  // Sparse checksum: cheap enough for per-frame use, strong enough to suppress
  // duplicate captures of an unchanged preview.
  const data = image.data;
  let sum = 0;
  for (let i = 0; i < data.length; i += 997) sum = (sum + data[i]) >>> 0;
  return `${image.width}x${image.height}:${sum}`;
}

export function SampleProvider({
  viewerRef,
  adjustments,
  lut,
  photo,
  split,
  strength,
  workspace,
  children,
}: SampleProviderProps) {
  const [sample, setSample] = useState<ImageData | null>(null);
  const active = Boolean(photo);

  useEffect(() => {
    if (!active) {
      setSample(null);
      return;
    }

    let disposed = false;
    let raf = 0;
    let lastSignature = "";

    const capture = () => {
      const next = viewerRef.current?.samplePixels(180, true) ?? null;
      if (!next) return;
      const signature = signatureOf(next);
      if (signature === lastSignature) return;
      lastSignature = signature;
      setSample(next);
    };

    const timer = window.setTimeout(() => {
      if (disposed) return;
      capture();
      let frames = 0;
      const follow = () => {
        if (disposed || frames >= FOLLOW_FRAMES) return;
        frames += 1;
        capture();
        raf = window.requestAnimationFrame(follow);
      };
      raf = window.requestAnimationFrame(follow);
    }, SETTLE_MS);

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.cancelAnimationFrame(raf);
    };
  }, [active, adjustments, lut, photo, split, strength, workspace, viewerRef]);

  return <SampleContext.Provider value={sample}>{children}</SampleContext.Provider>;
}
