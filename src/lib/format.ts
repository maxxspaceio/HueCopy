import type { ExportFormat } from "./api";

export function fileName(path: string): string {
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  if (ms < 1) return "<1 ms";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${Math.round(ms)} ms`;
}

export function formatFps(fps: number | null): string {
  if (fps === null || fps <= 0) return "—";
  return `${Math.round(fps)} fps`;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function suggestJpegPath(path: string): string {
  if (path.startsWith("demo://")) return "huecopy-demo.jpg";
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const dot = path.lastIndexOf(".");
  const stem = dot > slash ? path.slice(0, dot) : path;
  return `${stem}_HueCopy.jpg`;
}

export function suggestPngPath(path: string): string {
  if (path.startsWith("demo://")) return "huecopy-demo.png";
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const dot = path.lastIndexOf(".");
  const stem = dot > slash ? path.slice(0, dot) : path;
  return `${stem}_HueCopy.png`;
}

export function suggestCubePath(path: string): string {
  if (path.startsWith("demo://")) return "huecopy-look.cube";
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const dot = path.lastIndexOf(".");
  const stem = dot > slash ? path.slice(0, dot) : path;
  return `${stem}_HueCopy.cube`;
}
export function ensureExtension(path: string, extension: string): string {
  const normalized = extension.startsWith(".") ? extension : `.${extension}`;
  return /\.[^/.]+$/.test(path) ? path : `${path}${normalized}`;
}

/**
 * 16-bit output is a TIFF-only capability. Any other format must be written as
 * 8-bit, otherwise `save_color_managed_image` rejects the whole export with
 * "只有 TIFF 支持 16-bit 输出". Keep the user's TIFF preference so switching
 * back to TIFF restores it.
 */
export function resolveExportBitDepth(format: ExportFormat, preferred: 8 | 16): 8 | 16 {
  return format === "tiff" ? preferred : 8;
}
