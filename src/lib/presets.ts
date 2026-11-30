import { emptyAdjustments } from "./api";
import type { Adjustments } from "./api";

export interface RecipePreset {
  id: string;
  name: string;
  category: string;
  tag: string;
  description: string;
  strength: number;
  cover: string;
  swatches: string[];
  adjustments: Adjustments;
}

function curve(...values: [number, number, number, number, number]) {
  return values;
}

function recipe(
  id: string,
  name: string,
  category: string,
  tag: string,
  description: string,
  swatches: string[],
  changes: Partial<Adjustments>,
): RecipePreset {
  const adjustments = emptyAdjustments();
  return {
    id,
    name,
    category,
    tag,
    description,
    strength: 1,
    cover: `/recipes/${id}.jpg`,
    swatches,
    adjustments: {
      ...adjustments,
      ...changes,
      hsl: changes.hsl ?? adjustments.hsl,
      wheels: changes.wheels ?? adjustments.wheels,
      curves: changes.curves ?? adjustments.curves,
    },
  };
}

export const BUILT_IN_PRESETS: RecipePreset[] = [
  recipe(
    "neon-night",
    "王家卫暖青调",
    "电影胶片",
    "电影",
    "暖琥珀高光与冷青暗部碰撞，适合夜街与人像。",
    ["#FF8F70", "#F9BC45", "#4FDBCC", "#005049", "#2B3038"],
    {
      exposure: 0.08,
      contrast: 0.12,
      highlights: 0.2,
      shadows: 0.12,
      temperature: 0.1,
      tint: -0.03,
      vibrance: 0.12,
      saturation: -0.04,
      grain: 0.12,
      skinProtection: 0.55,
      tone: 0.28,
      wheels: [
        [-0.04, -0.02, -0.02],
        [0.02, 0.01, 0.01],
        [0.06, -0.03, 0.04],
      ],
      curves: [
        curve(0.02, 0.23, 0.5, 0.79, 0.99),
        curve(0.03, 0.26, 0.53, 0.8, 1),
        curve(0, 0.24, 0.5, 0.77, 0.98),
        curve(0.04, 0.25, 0.51, 0.8, 1),
      ],
    },
  ),
  recipe(
    "portra-400",
    "Kodak Portra 400",
    "电影胶片",
    "胶片",
    "通透肤色还原与日落金橙高光，经典旅行人像。",
    ["#F9BC45", "#FFB4A3", "#FF6B4A", "#32353A", "#005049"],
    {
      exposure: 0.14,
      contrast: -0.05,
      highlights: 0.16,
      shadows: 0.16,
      temperature: 0.08,
      tint: 0.03,
      vibrance: 0.16,
      saturation: -0.06,
      grain: 0.16,
      skinProtection: 0.7,
      tone: 0.12,
      wheels: [
        [0.02, 0, 0],
        [0.01, 0.02, 0.01],
        [0.04, 0.01, 0.03],
      ],
      curves: [
        curve(0.03, 0.27, 0.52, 0.78, 0.98),
        curve(0.04, 0.29, 0.54, 0.8, 1),
        curve(0.02, 0.26, 0.51, 0.77, 0.98),
        curve(0.05, 0.25, 0.49, 0.76, 0.99),
      ],
    },
  ),
  recipe(
    "classic-neg",
    "富士经典负片",
    "日系清透",
    "日系",
    "低饱和青绿与硬朗对比度，呈现安静街头感。",
    ["#4FDBCC", "#005049", "#32353A", "#5E4200", "#FFB4A3"],
    {
      exposure: 0.06,
      contrast: 0.18,
      highlights: 0.22,
      shadows: 0.08,
      temperature: -0.06,
      tint: 0.02,
      vibrance: 0.04,
      saturation: -0.22,
      grain: 0.2,
      skinProtection: 0.4,
      tone: 0.32,
      wheels: [
        [-0.03, 0, 0.01],
        [0, 0.02, 0],
        [0.02, 0.01, 0.02],
      ],
      curves: [
        curve(0.02, 0.2, 0.48, 0.8, 0.98),
        curve(0.03, 0.23, 0.5, 0.82, 1),
        curve(0.01, 0.22, 0.48, 0.8, 0.98),
        curve(0.04, 0.22, 0.46, 0.78, 0.98),
      ],
    },
  ),
  recipe(
    "cinestill-800t",
    "Cinestill 800T",
    "街拍暗调",
    "夜景",
    "标志性红晕高光与冷钨丝平衡，雨夜街拍首选。",
    ["#FF6B4A", "#4FDBCC", "#005049", "#272A2F", "#F9BC45"],
    {
      exposure: -0.08,
      contrast: 0.16,
      highlights: 0.18,
      shadows: -0.06,
      temperature: -0.14,
      tint: 0.04,
      vibrance: 0.14,
      saturation: 0.06,
      grain: 0.24,
      skinProtection: 0.45,
      tone: 0.3,
      wheels: [
        [-0.04, -0.03, -0.03],
        [0.03, 0, 0.01],
        [0.08, -0.05, 0.05],
      ],
      curves: [
        curve(0.03, 0.21, 0.5, 0.82, 1),
        curve(0.04, 0.24, 0.53, 0.85, 1),
        curve(0.02, 0.22, 0.5, 0.82, 0.99),
        curve(0.05, 0.2, 0.49, 0.84, 1),
      ],
    },
  ),
  recipe(
    "matte-nordic",
    "北欧极简灰",
    "建筑灰调",
    "建筑",
    "克制饱和度与柔和灰阶过渡，突出空间纹理。",
    ["#32353A", "#75777D", "#005049", "#272A2F", "#FFB4A3"],
    {
      exposure: 0.1,
      contrast: -0.08,
      highlights: 0.24,
      shadows: 0.2,
      temperature: -0.1,
      tint: -0.02,
      vibrance: -0.08,
      saturation: -0.42,
      grain: 0.06,
      skinProtection: 0.35,
      tone: 0.08,
      curves: [
        curve(0.07, 0.28, 0.5, 0.71, 0.92),
        curve(0.06, 0.28, 0.5, 0.72, 0.93),
        curve(0.08, 0.29, 0.51, 0.72, 0.93),
        curve(0.07, 0.27, 0.49, 0.7, 0.92),
      ],
    },
  ),
  recipe(
    "walnut-still",
    "静物黑金 Walnut",
    "静物",
    "静物",
    "压暗背景杂色，强化焦糖与木质温润质感。",
    ["#5E4200", "#F9BC45", "#32353A", "#FF6B4A", "#32353A"],
    {
      exposure: -0.04,
      contrast: 0.22,
      highlights: -0.08,
      shadows: -0.18,
      temperature: 0.18,
      tint: 0.03,
      vibrance: 0.06,
      saturation: 0.08,
      grain: 0.08,
      skinProtection: 0.3,
      tone: 0.26,
      wheels: [
        [-0.03, 0.02, -0.03],
        [0.02, 0.01, 0.01],
        [0.05, 0.02, 0.03],
      ],
      curves: [
        curve(0, 0.19, 0.46, 0.76, 1),
        curve(0.01, 0.22, 0.49, 0.79, 1),
        curve(0, 0.2, 0.47, 0.77, 0.99),
        curve(0.02, 0.18, 0.45, 0.75, 0.99),
      ],
    },
  ),
  recipe(
    "airy-daylight",
    "清透日系",
    "日系清透",
    "清透",
    "抬亮暗部、压低高光，让日常画面更轻更透气。",
    ["#FFB4A3", "#F9BC45", "#4FDBCC", "#A9ABB2", "#E1E2E9"],
    {
      exposure: 0.2,
      contrast: -0.12,
      highlights: 0.24,
      shadows: 0.24,
      temperature: -0.02,
      tint: 0.04,
      vibrance: 0.14,
      saturation: -0.08,
      grain: 0.04,
      skinProtection: 0.6,
      tone: 0.06,
      curves: [
        curve(0.03, 0.29, 0.55, 0.76, 0.96),
        curve(0.04, 0.3, 0.56, 0.78, 0.97),
        curve(0.02, 0.29, 0.55, 0.76, 0.96),
        curve(0.05, 0.28, 0.54, 0.75, 0.96),
      ],
    },
  ),
];

export const PRESET_CATEGORIES = [
  "全部配方",
  ...Array.from(new Set(BUILT_IN_PRESETS.map((preset) => preset.category))),
];
