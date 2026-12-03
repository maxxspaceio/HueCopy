import type { GalleryPhoto } from "./api";

/** localStorage key for the "recently opened" photo history. */
export const RECENT_PHOTOS_KEY = "huecopy.recent-photos.v1";
/** Keep the history bounded: thumbnails are data URLs, so this caps storage. */
export const MAX_RECENT_PHOTOS = 24;

/**
 * Merge freshly opened photos into the history. New entries go to the front,
 * duplicates (by path) keep the newest copy, and the list is bounded so the
 * persisted data URLs never grow without limit.
 */
export function mergeRecentPhotos(
  current: GalleryPhoto[],
  incoming: GalleryPhoto[],
): GalleryPhoto[] {
  const seen = new Set<string>();
  return [...incoming, ...current]
    .filter((entry) => {
      if (!entry || typeof entry.path !== "string" || seen.has(entry.path)) return false;
      seen.add(entry.path);
      return true;
    })
    .slice(0, MAX_RECENT_PHOTOS);
}

function isGalleryPhoto(value: unknown): value is GalleryPhoto {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<GalleryPhoto>;
  return (
    typeof entry.path === "string" &&
    typeof entry.name === "string" &&
    typeof entry.thumb === "string" &&
    entry.thumb.startsWith("data:")
  );
}

/** Restore the history from localStorage, ignoring malformed/stale records. */
export function readRecentPhotos(storage?: Storage | null): GalleryPhoto[] {
  const target = storage ?? (typeof window === "undefined" ? null : window.localStorage);
  if (!target) return [];
  try {
    const raw = target.getItem(RECENT_PHOTOS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isGalleryPhoto).slice(0, MAX_RECENT_PHOTOS);
  } catch {
    return [];
  }
}

/** Persist the history. Best-effort: private mode / quota errors must not break the app. */
export function writeRecentPhotos(photos: GalleryPhoto[], storage?: Storage | null): void {
  const target = storage ?? (typeof window === "undefined" ? null : window.localStorage);
  if (!target) return;
  const payload = photos.slice(0, MAX_RECENT_PHOTOS);
  try {
    target.setItem(RECENT_PHOTOS_KEY, JSON.stringify(payload));
  } catch {
    // Quota exceeded: retry with a smaller history, then give up silently.
    try {
      target.setItem(RECENT_PHOTOS_KEY, JSON.stringify(payload.slice(0, 8)));
    } catch {
      /* history is best-effort */
    }
  }
}
