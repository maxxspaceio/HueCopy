import type { ImportedImage } from "./api";

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function makeCanvas(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("当前环境不支持 Canvas 2D");
  return ctx;
}

function toDemoImage(
  ctx: CanvasRenderingContext2D,
  path: string,
  elapsedMs: number,
): ImportedImage {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;
  return {
    path,
    width,
    height,
    preview: ctx.canvas.toDataURL("image/jpeg", 0.92),
    previewWidth: width,
    previewHeight: height,
    elapsedMs,
  };
}

function drawMountain(
  ctx: CanvasRenderingContext2D,
  points: Array<[number, number]>,
  fill: string,
): void {
  ctx.beginPath();
  points.forEach(([x, y], index) => {
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawTargetScene(ctx: CanvasRenderingContext2D): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const horizon = h * 0.66;

  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#101f33");
  sky.addColorStop(0.45, "#33546c");
  sky.addColorStop(0.78, "#8f9f9c");
  sky.addColorStop(1, "#d8ad7c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon + 2);

  const glow = ctx.createRadialGradient(w * 0.7, h * 0.47, 5, w * 0.7, h * 0.47, w * 0.34);
  glow.addColorStop(0, "rgba(255, 212, 154, 0.95)");
  glow.addColorStop(0.22, "rgba(255, 178, 112, 0.55)");
  glow.addColorStop(1, "rgba(255, 160, 90, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, horizon);

  ctx.fillStyle = "rgba(255, 220, 175, 0.9)";
  ctx.beginPath();
  ctx.arc(w * 0.7, h * 0.47, w * 0.045, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(225, 196, 178, 0.22)";
  ctx.beginPath();
  ctx.ellipse(w * 0.28, h * 0.23, w * 0.22, h * 0.035, -0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "rgba(240, 208, 186, 0.16)";
  ctx.beginPath();
  ctx.ellipse(w * 0.62, h * 0.32, w * 0.28, h * 0.026, 0.04, 0, Math.PI * 2);
  ctx.fill();

  drawMountain(
    ctx,
    [
      [0, horizon],
      [w * 0.12, h * 0.5],
      [w * 0.22, h * 0.58],
      [w * 0.34, h * 0.44],
      [w * 0.47, h * 0.59],
      [w * 0.6, h * 0.48],
      [w * 0.72, h * 0.6],
      [w * 0.88, h * 0.52],
      [w, h * 0.61],
      [w, horizon],
    ],
    "#26343a",
  );

  const water = ctx.createLinearGradient(0, horizon, 0, h);
  water.addColorStop(0, "#667a75");
  water.addColorStop(0.42, "#405752");
  water.addColorStop(1, "#15211f");
  ctx.fillStyle = water;
  ctx.fillRect(0, horizon, w, h - horizon);

  const reflection = ctx.createLinearGradient(0, horizon, 0, h * 0.92);
  reflection.addColorStop(0, "rgba(255, 190, 130, 0.5)");
  reflection.addColorStop(0.55, "rgba(220, 150, 100, 0.16)");
  reflection.addColorStop(1, "rgba(220, 150, 100, 0)");
  ctx.fillStyle = reflection;
  ctx.beginPath();
  ctx.moveTo(w * 0.62, horizon);
  ctx.lineTo(w * 0.78, horizon);
  ctx.lineTo(w * 0.86, h);
  ctx.lineTo(w * 0.53, h);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(235, 210, 180, 0.15)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i += 1) {
    const y = horizon + 14 + i * ((h - horizon) / 18);
    const inset = i * 7;
    ctx.beginPath();
    ctx.moveTo(inset + w * 0.03, y);
    ctx.lineTo(w - inset - w * 0.03, y + 1);
    ctx.stroke();
  }

  drawMountain(
    ctx,
    [
      [0, h],
      [0, h * 0.78],
      [w * 0.08, h * 0.73],
      [w * 0.18, h * 0.8],
      [w * 0.27, h * 0.75],
      [w * 0.36, h * 0.86],
      [w * 0.42, h],
    ],
    "#101817",
  );
  drawMountain(
    ctx,
    [
      [w, h],
      [w, h * 0.76],
      [w * 0.91, h * 0.71],
      [w * 0.82, h * 0.8],
      [w * 0.74, h * 0.76],
      [w * 0.66, h * 0.9],
      [w * 0.6, h],
    ],
    "#111a18",
  );

  ctx.fillStyle = "#c08a6c";
  ctx.beginPath();
  ctx.arc(w * 0.185, h * 0.735, w * 0.016, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#1d2424";
  ctx.beginPath();
  ctx.moveTo(w * 0.163, h * 0.95);
  ctx.quadraticCurveTo(w * 0.17, h * 0.76, w * 0.19, h * 0.755);
  ctx.quadraticCurveTo(w * 0.215, h * 0.78, w * 0.22, h * 0.95);
  ctx.closePath();
  ctx.fill();

  const vignette = ctx.createRadialGradient(
    w * 0.5,
    h * 0.45,
    h * 0.15,
    w * 0.5,
    h * 0.5,
    w * 0.72,
  );
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,0.4)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}

function drawReferenceScene(ctx: CanvasRenderingContext2D): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const horizon = h * 0.62;

  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#8e3d55");
  sky.addColorStop(0.36, "#d86b5f");
  sky.addColorStop(0.68, "#f4a568");
  sky.addColorStop(1, "#ffd99a");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, horizon + 2);

  const glow = ctx.createRadialGradient(w * 0.42, h * 0.47, 4, w * 0.42, h * 0.47, w * 0.4);
  glow.addColorStop(0, "rgba(255, 247, 206, 0.98)");
  glow.addColorStop(0.2, "rgba(255, 212, 140, 0.72)");
  glow.addColorStop(1, "rgba(255, 170, 90, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, horizon);

  ctx.fillStyle = "#fff0c8";
  ctx.beginPath();
  ctx.arc(w * 0.42, h * 0.47, w * 0.055, 0, Math.PI * 2);
  ctx.fill();

  drawMountain(
    ctx,
    [
      [0, horizon],
      [w * 0.18, h * 0.45],
      [w * 0.3, h * 0.55],
      [w * 0.45, h * 0.38],
      [w * 0.58, h * 0.57],
      [w * 0.72, h * 0.42],
      [w * 0.88, h * 0.56],
      [w, h * 0.48],
      [w, horizon],
    ],
    "#4b2432",
  );

  const water = ctx.createLinearGradient(0, horizon, 0, h);
  water.addColorStop(0, "#a45c55");
  water.addColorStop(0.35, "#6b3d48");
  water.addColorStop(1, "#241923");
  ctx.fillStyle = water;
  ctx.fillRect(0, horizon, w, h - horizon);

  const reflection = ctx.createLinearGradient(0, horizon, 0, h);
  reflection.addColorStop(0, "rgba(255, 213, 142, 0.7)");
  reflection.addColorStop(0.5, "rgba(238, 139, 102, 0.25)");
  reflection.addColorStop(1, "rgba(238, 139, 102, 0)");
  ctx.fillStyle = reflection;
  ctx.beginPath();
  ctx.moveTo(w * 0.35, horizon);
  ctx.lineTo(w * 0.5, horizon);
  ctx.lineTo(w * 0.62, h);
  ctx.lineTo(w * 0.24, h);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(255, 220, 172, 0.22)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 10; i += 1) {
    const y = horizon + 18 + i * ((h - horizon) / 12);
    ctx.beginPath();
    ctx.moveTo(w * 0.2, y);
    ctx.lineTo(w * 0.8, y + 2);
    ctx.stroke();
  }

  drawMountain(
    ctx,
    [
      [0, h],
      [0, h * 0.8],
      [w * 0.12, h * 0.72],
      [w * 0.24, h * 0.84],
      [w * 0.34, h],
    ],
    "#2d1720",
  );
  drawMountain(
    ctx,
    [
      [w, h],
      [w, h * 0.75],
      [w * 0.87, h * 0.69],
      [w * 0.76, h * 0.82],
      [w * 0.68, h],
    ],
    "#2b1520",
  );

  const vignette = ctx.createRadialGradient(
    w * 0.5,
    h * 0.45,
    h * 0.12,
    w * 0.5,
    h * 0.5,
    w * 0.72,
  );
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(30,0,10,0.32)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}

export async function makeDemoTarget(): Promise<ImportedImage> {
  const started = performance.now();
  const ctx = makeCanvas(2400, 1500);
  drawTargetScene(ctx);
  return toDemoImage(ctx, "demo://coastal-evening.jpg", Math.round(performance.now() - started));
}

export async function makeDemoReference(): Promise<ImportedImage> {
  const started = performance.now();
  const ctx = makeCanvas(1200, 850);
  drawReferenceScene(ctx);
  return toDemoImage(
    ctx,
    "demo://warm-sunset-reference.jpg",
    Math.round(performance.now() - started),
  );
}

function gradeDemoChannel(r: number, g: number, b: number): [number, number, number] {
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrast = (value: number) => value + (value * value * (3 - 2 * value) - value) * 0.32;

  let rr = contrast(r);
  let gg = contrast(g);
  let bb = contrast(b);

  const highlights = smoothstep(0.34, 1, luma);
  const shadows = 1 - highlights;

  rr = rr * 1.055 + 0.016 + highlights * 0.034;
  gg = gg * 1.005 + 0.007 + highlights * 0.012;
  bb = bb * 0.935 + 0.006 - highlights * 0.01 + shadows * 0.02;

  const outLuma = 0.2126 * rr + 0.7152 * gg + 0.0722 * bb;
  const saturation = 1.06;
  rr = outLuma + (rr - outLuma) * saturation;
  gg = outLuma + (gg - outLuma) * saturation;
  bb = outLuma + (bb - outLuma) * saturation;

  return [clamp01(rr), clamp01(gg), clamp01(bb)];
}

export function buildDemoLut(size = 33): Uint8Array {
  const n = size;
  const lut = new Uint8Array(n * n * n * 3);
  let index = 0;
  for (let b = 0; b < n; b += 1) {
    for (let g = 0; g < n; g += 1) {
      for (let r = 0; r < n; r += 1) {
        const [rr, gg, bb] = gradeDemoChannel(r / (n - 1), g / (n - 1), b / (n - 1));
        lut[index] = Math.round(rr * 255);
        lut[index + 1] = Math.round(gg * 255);
        lut[index + 2] = Math.round(bb * 255);
        index += 3;
      }
    }
  }
  return lut;
}

export function cubeFromLut(lut: Uint8Array, size: number): string {
  const n = size;
  const lines: string[] = [
    'TITLE "HueCopy Demo Look"',
    `LUT_3D_SIZE ${n}`,
    "DOMAIN_MIN 0.000000 0.000000 0.000000",
    "DOMAIN_MAX 1.000000 1.000000 1.000000",
  ];
  for (let b = 0; b < n; b += 1) {
    for (let g = 0; g < n; g += 1) {
      for (let r = 0; r < n; r += 1) {
        const i = ((b * n + g) * n + r) * 3;
        lines.push(
          `${(lut[i] / 255).toFixed(6)} ${(lut[i + 1] / 255).toFixed(6)} ${(lut[i + 2] / 255).toFixed(6)}`,
        );
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

export async function demoMatchDelay(ms = 160): Promise<number> {
  const started = performance.now();
  await new Promise((resolve) => setTimeout(resolve, ms));
  return Math.round(performance.now() - started);
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadText(text: string, filename: string): void {
  downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), filename);
}
