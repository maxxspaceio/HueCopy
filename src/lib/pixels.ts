export interface PixelAnalysis {
  histogram: {
    r: number[];
    g: number[];
    b: number[];
    luma: number[];
    max: number;
  };
  waveform: {
    avg: number[];
    min: number[];
    max: number[];
    ireMin: number;
    ireMax: number;
  };
  vectorscope: {
    size: number;
    bins: Uint16Array;
    peak: number;
    skinAngle: number;
  };
}

const BINS = 64;
const WAVE_COLUMNS = 96;
const VECTOR_SIZE = 33;

export function analyzePixels(image: ImageData | null): PixelAnalysis | null {
  if (!image) return null;
  const { data, width, height } = image;
  const r = new Array<number>(BINS).fill(0);
  const g = new Array<number>(BINS).fill(0);
  const b = new Array<number>(BINS).fill(0);
  const luma = new Array<number>(BINS).fill(0);
  const avg = new Array<number>(WAVE_COLUMNS).fill(0);
  const min = new Array<number>(WAVE_COLUMNS).fill(1);
  const max = new Array<number>(WAVE_COLUMNS).fill(0);
  const counts = new Array<number>(WAVE_COLUMNS).fill(0);
  const bins = new Uint16Array(VECTOR_SIZE * VECTOR_SIZE);

  let globalMin = 1;
  let globalMax = 0;
  let peak = 0;
  let skin = 0;
  let skinHits = 0;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const red = data[index] / 255;
      const green = data[index + 1] / 255;
      const blue = data[index + 2] / 255;
      const l = 0.2126 * red + 0.7152 * green + 0.0722 * blue;

      r[Math.min(BINS - 1, Math.floor(red * BINS))] += 1;
      g[Math.min(BINS - 1, Math.floor(green * BINS))] += 1;
      b[Math.min(BINS - 1, Math.floor(blue * BINS))] += 1;
      luma[Math.min(BINS - 1, Math.floor(l * BINS))] += 1;

      const column = Math.min(
        WAVE_COLUMNS - 1,
        Math.floor((x / Math.max(1, width)) * WAVE_COLUMNS),
      );
      avg[column] += l;
      counts[column] += 1;
      if (l < min[column]) min[column] = l;
      if (l > max[column]) max[column] = l;
      if (l < globalMin) globalMin = l;
      if (l > globalMax) globalMax = l;

      if (x % 2 === 0 && y % 2 === 0) {
        const cb = (blue - l) * 0.564;
        const cr = (red - l) * 0.713;
        const saturation = Math.sqrt(cb * cb + cr * cr);
        if (saturation > peak) peak = saturation;
        const bx = Math.min(
          VECTOR_SIZE - 1,
          Math.max(0, Math.floor(((cr + 0.5) / 1) * VECTOR_SIZE)),
        );
        const by = Math.min(
          VECTOR_SIZE - 1,
          Math.max(0, Math.floor(((cb + 0.5) / 1) * VECTOR_SIZE)),
        );
        bins[by * VECTOR_SIZE + bx] += 1;
        if (saturation > 0.04) {
          const angle = (Math.atan2(cb, cr) * 180) / Math.PI;
          const normalized = (angle + 360) % 360;
          if (Math.abs(normalized - 123) < 16) {
            skin += 1;
            skinHits += 1;
          }
        }
      }
    }
  }

  for (let column = 0; column < WAVE_COLUMNS; column += 1) {
    if (counts[column] > 0) {
      avg[column] /= counts[column];
    } else {
      min[column] = 0.5;
      max[column] = 0.5;
    }
  }

  const globalMaxBin = Math.max(
    1,
    ...r,
    ...g,
    ...b,
    ...luma,
  );

  return {
    histogram: { r, g, b, luma, max: globalMaxBin },
    waveform: {
      avg,
      min,
      max,
      ireMin: Math.round(globalMin * 100),
      ireMax: Math.round(globalMax * 100),
    },
    vectorscope: {
      size: VECTOR_SIZE,
      bins,
      peak: Math.min(1, peak),
      skinAngle: skinHits > 0 ? Math.round(skin / skinHits) : 0,
    },
  };
}

export function lumaOfPixel(data: Uint8ClampedArray, index: number): number {
  return (
    (0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2]) /
    255
  );
}
