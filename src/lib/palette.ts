import { useEffect, useState } from "react";

export interface Swatch {
  hex: string;
  weight: number;
}

interface Bucket {
  r: number;
  g: number;
  b: number;
  count: number;
}

function channel(value: number) {
  return value.toString(16).padStart(2, "0");
}

function hexOf(r: number, g: number, b: number) {
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

function distance(a: Bucket, b: Bucket) {
  const dr = (a.r - b.r) / 255;
  const dg = (a.g - b.g) / 255;
  const db = (a.b - b.b) / 255;
  return dr * dr + dg * dg + db * db;
}

/** Extracts a small, visually distinct palette from a preview data URL. */
export async function extractPalette(source: string, count = 5): Promise<Swatch[]> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const element = new Image();
    element.onload = () => resolve(element);
    element.onerror = () => reject(new Error("无法读取预览图"));
    element.src = source;
  });

  const canvas = document.createElement("canvas");
  canvas.width = 72;
  canvas.height = 72;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return [];
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);

  const buckets = new Map<number, Bucket>();
  for (let index = 0; index < data.length; index += 4) {
    const alpha = data[index + 3];
    if (alpha < 128) continue;
    const r = data[index];
    const g = data[index + 1];
    const b = data[index + 2];
    // 4 bits per channel keeps similar tones together without posterising.
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      bucket.count += 1;
    } else {
      buckets.set(key, { r, g, b, count: 1 });
    }
  }

  const merged = Array.from(buckets.values())
    .map((bucket) => ({
      r: Math.round(bucket.r / bucket.count),
      g: Math.round(bucket.g / bucket.count),
      b: Math.round(bucket.b / bucket.count),
      count: bucket.count,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 24);

  const total = merged.reduce((sum, bucket) => sum + bucket.count, 0) || 1;
  const chosen: Bucket[] = [];
  for (const bucket of merged) {
    if (chosen.length >= count) break;
    const apart = chosen.every((other) => distance(other, bucket) > 0.018);
    if (apart) chosen.push(bucket);
  }
  if (chosen.length < count) {
    for (const bucket of merged) {
      if (chosen.length >= count) break;
      if (!chosen.includes(bucket)) chosen.push(bucket);
    }
  }
  if (chosen.length === 0) {
    return [
      { hex: "#FF6B4A", weight: 0.2 },
      { hex: "#F9BC45", weight: 0.2 },
      { hex: "#4FDBCC", weight: 0.2 },
      { hex: "#005049", weight: 0.2 },
      { hex: "#32353A", weight: 0.2 },
    ];
  }
  return chosen
    .map((bucket) => ({
      hex: hexOf(bucket.r, bucket.g, bucket.b),
      weight: bucket.count / total,
    }))
    .sort((a, b) => b.weight - a.weight);
}

export function usePalette(source: string | null | undefined, count = 5): Swatch[] {
  const [palette, setPalette] = useState<Swatch[]>([]);
  useEffect(() => {
    let cancelled = false;
    if (!source) {
      setPalette([]);
      return;
    }
    extractPalette(source, count)
      .then((next) => {
        if (!cancelled) setPalette(next);
      })
      .catch(() => {
        if (!cancelled) setPalette([]);
      });
    return () => {
      cancelled = true;
    };
  }, [source, count]);
  return palette;
}

export function swatchesForAdjustments(adjustments: {
  temperature: number;
  tint: number;
  saturation: number;
  vibrance: number;
  exposure: number;
}): string[] {
  const warm = adjustments.temperature * 28;
  const tint = adjustments.tint * 16;
  const saturation = Math.max(
    12,
    Math.min(86, 52 + adjustments.saturation * 26 + adjustments.vibrance * 18),
  );
  const lift = Math.max(-8, Math.min(10, adjustments.exposure * 12));
  return [
    `hsl(${16 + warm - tint} ${saturation}% ${62 + lift}%)`,
    `hsl(${40 + warm} ${Math.min(92, saturation + 18)}% ${58 + lift}%)`,
    `hsl(${186 - warm + tint} ${saturation}% ${54 + lift}%)`,
    `hsl(${204 - warm} ${Math.max(18, saturation - 16)}% ${28 + lift * 0.5}%)`,
    `hsl(${222 + tint} 9% ${38 + lift * 0.6}%)`,
  ];
}
