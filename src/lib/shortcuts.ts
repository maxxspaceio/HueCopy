/**
 * Single source for the in-app shortcut help. The action labels intentionally
 * mirror the README 快捷键 table; `npm run check:parity` verifies the two stay
 * in sync.
 */
export interface Shortcut {
  keys: string[];
  action: string;
}

export const SHORTCUTS: readonly Shortcut[] = [
  { keys: ["Space"], action: "按住查看原图对比" },
  { keys: ["M"], action: "匹配当前参考图" },
  { keys: ["A"], action: "应用当前 Look" },
  { keys: ["C"], action: "进入色轮与曲线精修（也可点击第 4 个标签）" },
  { keys: ["G"], action: "打开项目图库" },
  { keys: ["←", "→"], action: "切换图库中的照片" },
  { keys: ["[", "]"], action: "强度 -5% / +5%" },
  { keys: ["Ctrl+O"], action: "打开照片" },
  { keys: ["Ctrl+Shift+O"], action: "导入照片文件夹" },
  { keys: ["Ctrl+S"], action: "保存当前 Look" },
  { keys: ["Ctrl+E"], action: "导出成片" },
  { keys: ["Ctrl+Z", "Ctrl+Shift+Z"], action: "撤销 / 重做" },
  { keys: ["Esc"], action: "从精修返回工作台" },
  { keys: ["?"], action: "打开 / 关闭快捷键帮助" },
];
