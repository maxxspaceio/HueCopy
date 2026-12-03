import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CLARITY_BLUR_RATIO,
  DEFAULT_LUT_SIZE,
  GRAIN_AMPLITUDE,
  GRAIN_GRID,
  PIPELINE_ORDER,
  PIPELINE_VERSION,
  PREVIEW_MAX_EDGE,
} from "../src/gpu/contract";
import { grainCell, grainHash, grainNoise } from "../src/gpu/grain";
import { isNumericKey, NUMERIC_KEYS } from "../src/lib/adjustmentKeys";
import {
  ensureExtension,
  fileName,
  formatBytes,
  formatFps,
  formatMs,
  resolveExportBitDepth,
  suggestJpegPath,
} from "../src/lib/format";
import { BUILT_IN_PRESETS } from "../src/lib/presets";
import {
  MAX_RECENT_PHOTOS,
  RECENT_PHOTOS_KEY,
  mergeRecentPhotos,
  readRecentPhotos,
  writeRecentPhotos,
} from "../src/lib/recentPhotos";
import { SHORTCUTS } from "../src/lib/shortcuts";

interface Contract {
  version: number;
  pipelineOrder: string[];
  grain: {
    grid: number;
    amplitudeMilli: number;
    hashSamples: { gx: number; gy: number; hash: number }[];
  };
  clarity: { blurMaxEdge: number; blurRadiusCells: number };
  lut: { defaultSize: number };
  preview: { maxEdge: number; quality: number };
}

const contract = JSON.parse(
  readFileSync(new URL("../pipeline-contract.json", import.meta.url), "utf8"),
) as Contract;

describe("grain hash parity", () => {
  it("matches every golden sample in the shared contract", () => {
    for (const sample of contract.grain.hashSamples) {
      expect(grainHash(sample.gx, sample.gy)).toBe(sample.hash);
    }
  });

  it("maps normalized UV onto the export grid and clamps out-of-range input", () => {
    expect(grainCell(0, 0)).toEqual([0, 0]);
    expect(grainCell(0.5, 0.5)).toEqual([GRAIN_GRID / 2, GRAIN_GRID / 2]);
    expect(grainCell(1, 1)).toEqual([GRAIN_GRID, GRAIN_GRID]);
    expect(grainCell(-1, 2)).toEqual([0, GRAIN_GRID]);
  });

  it("keeps noise centered around zero", () => {
    for (const [gx, gy] of [
      [0, 0],
      [123, 456],
      [1023, 1023],
    ]) {
      expect(grainNoise(gx, gy)).toBeGreaterThanOrEqual(-0.5);
      expect(grainNoise(gx, gy)).toBeLessThanOrEqual(0.5);
    }
  });
});

describe("adjustment key whitelist", () => {
  it("accepts only whitelisted numeric keys", () => {
    for (const key of NUMERIC_KEYS) expect(isNumericKey(key)).toBe(true);
    expect(isNumericKey("lut")).toBe(false);
    expect(isNumericKey("grain ")).toBe(false);
    expect(isNumericKey(42)).toBe(false);
    expect(isNumericKey(null)).toBe(false);
  });

  it("contains no duplicates", () => {
    expect(new Set(NUMERIC_KEYS).size).toBe(NUMERIC_KEYS.length);
  });
});

describe("format helpers", () => {
  it("formats durations, sizes and frame rates", () => {
    expect(formatMs(null)).toBe("—");
    expect(formatMs(0.4)).toBe("<1 ms");
    expect(formatMs(12.6)).toBe("13 ms");
    expect(formatMs(2500)).toBe("2.50 s");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.00 MB");
    expect(formatFps(0)).toBe("—");
    expect(formatFps(59.6)).toBe("60 fps");
  });

  it("handles Windows and POSIX paths and export suffixes", () => {
    expect(fileName("C:\\photos\\a.jpg")).toBe("a.jpg");
    expect(fileName("/tmp/b.png")).toBe("b.png");
    expect(suggestJpegPath("demo://x")).toBe("huecopy-demo.jpg");
    expect(suggestJpegPath("/tmp/a.RAW")).toBe("/tmp/a_HueCopy.jpg");
    expect(ensureExtension("out", "png")).toBe("out.png");
    expect(ensureExtension("out.png", ".png")).toBe("out.png");
  });

  it("clamps 16-bit output to TIFF only", () => {
    expect(resolveExportBitDepth("tiff", 16)).toBe(16);
    expect(resolveExportBitDepth("tiff", 8)).toBe(8);
    expect(resolveExportBitDepth("jpg", 16)).toBe(8);
    expect(resolveExportBitDepth("png", 16)).toBe(8);
    expect(resolveExportBitDepth("jpg", 8)).toBe(8);
  });
});

describe("recent-photos history", () => {
  const photo = (path: string) => ({
    path,
    name: path.split("/").at(-1) ?? path,
    thumb: "data:image/jpeg;base64,AAAA",
  });

  const fakeStorage = (initial: Record<string, string> = {}) => {
    const data = new Map(Object.entries(initial));
    return {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
      clear: () => data.clear(),
      key: (index: number) => [...data.keys()][index] ?? null,
      get length() {
        return data.size;
      },
    } as Storage;
  };

  it("prepends new photos, de-duplicates by path and bounds the list", () => {
    const merged = mergeRecentPhotos([photo("a"), photo("b")], [photo("b"), photo("c")]);
    expect(merged.map((item) => item.path)).toEqual(["b", "c", "a"]);
    const many = Array.from({ length: MAX_RECENT_PHOTOS + 10 }, (_, i) => photo(`p${i}`));
    expect(mergeRecentPhotos([], many)).toHaveLength(MAX_RECENT_PHOTOS);
    expect(mergeRecentPhotos([], many)[0].path).toBe("p0");
  });

  it("restores only well-formed records and ignores corrupt JSON", () => {
    const storage = fakeStorage({
      [RECENT_PHOTOS_KEY]: JSON.stringify([
        photo("ok"),
        { path: "bad", name: 42, thumb: "not-a-data-url" },
        null,
      ]),
    });
    expect(readRecentPhotos(storage).map((item) => item.path)).toEqual(["ok"]);
    expect(readRecentPhotos(fakeStorage({ [RECENT_PHOTOS_KEY]: "{broken" }))).toEqual([]);
  });

  it("persists and clears the history", () => {
    const storage = fakeStorage();
    writeRecentPhotos([photo("a"), photo("b")], storage);
    expect(readRecentPhotos(storage).map((item) => item.path)).toEqual(["a", "b"]);
    writeRecentPhotos([], storage);
    expect(readRecentPhotos(storage)).toEqual([]);
  });
});

describe("shortcut catalog", () => {
  it("mirrors the documented 14 shortcuts", () => {
    expect(SHORTCUTS).toHaveLength(14);
    for (const item of SHORTCUTS) {
      expect(item.keys.length).toBeGreaterThan(0);
      expect(item.action.length).toBeGreaterThan(0);
    }
    expect(new Set(SHORTCUTS.map((item) => item.action)).size).toBe(SHORTCUTS.length);
  });
});

describe("pipeline contract", () => {
  it("exposes the same constants as the JSON", () => {
    expect(PIPELINE_VERSION).toBe(contract.version);
    expect(PIPELINE_ORDER).toEqual(contract.pipelineOrder);
    expect(GRAIN_GRID).toBe(contract.grain.grid);
    expect(GRAIN_AMPLITUDE).toBe(contract.grain.amplitudeMilli / 1000);
    expect(CLARITY_BLUR_RATIO).toBe(
      contract.clarity.blurRadiusCells / contract.clarity.blurMaxEdge,
    );
    expect(DEFAULT_LUT_SIZE).toBe(contract.lut.defaultSize);
    expect(PREVIEW_MAX_EDGE).toBe(contract.preview.maxEdge);
  });

  it("applies grain last in every renderer", () => {
    expect(PIPELINE_ORDER[PIPELINE_ORDER.length - 1]).toBe("grain");
  });
});

describe("built-in presets", () => {
  it("has unique, fully described presets", () => {
    expect(BUILT_IN_PRESETS.length).toBeGreaterThan(0);
    expect(new Set(BUILT_IN_PRESETS.map((preset) => preset.id)).size).toBe(BUILT_IN_PRESETS.length);
    for (const preset of BUILT_IN_PRESETS) {
      expect(preset.name.length).toBeGreaterThan(0);
      expect(preset.category.length).toBeGreaterThan(0);
      expect(preset.swatches.length).toBeGreaterThan(0);
    }
  });
});
