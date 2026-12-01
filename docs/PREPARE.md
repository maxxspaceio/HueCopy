# Colorby 开源替代方案调研（PREPARE）

> 调研日期：2026-11-27
> 目标：在 GitHub 上寻找能实现 colorby.ai 核心能力的开源项目

## 0. 先对齐需求：Colorby 到底是什么

Colorby 不是「生成配色板」的工具，它的核心是 **AI Color Match**：丢一张参考图，把里面的色调、光影氛围一键迁移到你的照片上，风格还能存进风格库反复用，官方明确说「不是滤镜、不是预设」；中文资料里还提到实况照片、视频、AI 调色建议和云端同步。

所以 GitHub 上一堆「AI 色板生成器」（ColorMagic、ChromaCheck AI、PaletteAI 等）其实不对口，它们是从文字/图片**出几个 HEX 色值**，不是把照片**调成那个调子**。

真正对口的开源项目，按「离 Colorby 多近 / 落地成本」分三层。

## 1. 第一层：一键追色（最像，CPU 就能跑，不用模型）

| 项目 | 形态 | 对标 Colorby 的能力 | 备注 |
|---|---|---|---|
| [418from0310/color-clone](https://github.com/418from0310/color-clone) | 纯前端 Web（Next.js） | 上传「目标图 + 参考图」→ Reinhard 色彩迁移 → 强度滑块实时预览 → 下载结果，交互几乎就是简化版 Colorby | README 标 MIT（未附 LICENSE 文件），0★，适合直接 fork |
| [hahnec/color-matcher](https://github.com/hahnec/color-matcher) | CLI + Python API | 自动调色/色彩分级，含 Reinhard、MKL、MVGD、直方图及 `hm-mkl-hm` 组合，支持整目录批量 | 715★，**GPL-3.0**，最成熟活跃 |
| [pengbo-learn/python-color-transfer](https://github.com/pengbo-learn/python-color-transfer) | Python 包 | mean/std、Lab 均值迁移、PDF 传输 + Regrain，`pip install` 直接用 | 120★，MIT，2022 年后没更新 |
| [rajawski/gradia](https://github.com/rajawski/gradia) | Python CLI | Reinhard / Kantorovich / Forgy(K-means 色板) / Wasserstein 四种匹配，专门做「把参考片调子套到另一张」 | MIT，轻量 |
| [45uee/ComfyUI-Color_Transfer](https://github.com/45uee/ComfyUI-Color_Transfer) + [Stibo/comfyui-nifty-nodes](https://github.com/Stibo/comfyui-nifty-nodes) | ComfyUI 节点 | 参考图追色；后者有 10 种算法、强度混合、可只迁色相或只迁亮度，适合批量/视频帧 | MIT，纯 CPU、不下载模型 |

**共同短板**：都是全局统计迁移，能保住构图和细节，但做不到「天空压冷、人脸留暖」这种分区调色；参考图亮度差太大时容易出断层，需要强度回混。

## 2. 第二层：把风格变成可复用的 `.cube` LUT（最像 Colorby 的「风格库」）

- **[skystmm/lut-generator](https://github.com/skystmm/lut-generator)**：中文项目，从单张/多张参考图甚至视频里提取风格，生成 17³/33³/65³ 标准 `.cube`，带 Reinhard 迁移、前后图 LUT 拟合、风格反向解析、HTML 对比报告，还有 `match-look / transfer / video-generate` 等子命令；`.cube` 可直接进 DaVinci、Premiere、PS、OBS。README 标 MIT，6★，功能密度最高。
- **[profmitchell/myLUT](https://github.com/profmitchell/myLUT)**：纯前端网页，从一张已调色成片反推 17³/33³ LUT，实时预览、导出 `.cube` 和预览图，零后端。
- **[bjzhou/3dlut-creator](https://github.com/bjzhou/3dlut-creator)**：用「原片 ↔ 成片」成对图片拟合 64³ LUT，导出 `.cube/.3dl/.dat`，支持 GPU 加速。
- **[CyberTimon/RapidRAW](https://github.com/CyberTimon/RapidRAW)**：11.3k★ 的 GPU 加速非破坏性 RAW 编辑器，AGPL-3.0，适合当「套 LUT + 手动调明暗/色彩/细节」的桌面壳，但它本身不做 AI 追色。

这一层是关键：把「风格」落成一个 `.cube` 文件，Colorby 的风格库、跨设备复用、批量套用就都有了载体。

## 3. 第三层：AI / 论文级参考调色（上限高，要显卡和权重）

- **[seunghyuns98/VideoColorGrading](https://github.com/seunghyuns98/VideoColorGrading)**（ICCV 2025，Apache-2.0）：参考图 + 视频帧 → 扩散模型生成 16³ 3D LUT → 逐帧套用，避免逐帧跑模型导致的闪烁，需下载预训练权重。ComfyUI 版 [kijai/ComfyUI-VideoColorGrading](https://github.com/kijai/ComfyUI-VideoColorGrading) 封成 3 个节点，checkpoint 约 4.1GB、要 GPU。
- **[Jinwon-Ko/CanonCGT](https://github.com/Jinwon-Ko/CanonCGT)**（CVPR 2026，Apache-2.0）：先把图「去风格化」到中性域，再按参考图调色，稳定性比直接迁移好，提供 `demo.py` 和预训练模型。
- 更研究向：[AceTone](https://github.com/martian422/AceTone)（文本 + 参考图统一，VLM 直接生成 LUT token）、[SCTNet](https://github.com/PlanktonQAQ/SCTNet)（显著性引导 + 亮度优化）、[WCT2](https://github.com/clovaai/WCT2)（写实风格迁移，1024² 约 4.7 秒，可选分割图）。
- 避个坑：Deep Analog 描述上最像「胶片扫描 → 神经 3D LUT + 颗粒/光晕」，但仓库明确不附带训练权重，本地只能看源码，实际要用只能走托管 Demo。

> Star 数、许可证为 2026-11-27 查 GitHub API 的结果；标注「README 标 MIT」的仓库未附 LICENSE 文件，商用前建议确认。

## 4. Colorby 里目前没被开源完整复刻的部分

AI 理解光、情绪和色彩理论后给**具体调色建议**、流行风格浏览、风格库云端多端同步、iOS/实况照片/视频一键出片、手动参数微调——这些是产品层，不是算法层，开源项目基本都要自己拼。

## 5. 自己做一个的搭建建议

1. **最小可用版**：fork `color-clone`，保留「双图上传 + 强度滑块 + 下载」，后端把 Reinhard 换成 `color-matcher` 的 `mkl` 或 `hm-mkl-hm`，风格库先用 localStorage 存参考图缩略图和统计参数。半天能跑。
2. **最贴近 Colorby 商业逻辑**：参考图 → `lut-generator` / `myLUT` 生成 `.cube` → 风格库直接存 `.cube` → 前端 WebGL 或 RapidRAW 套用；视频逐帧套同一个 LUT 天然一致。
3. **效果上限**：用 `ComfyUI-VideoColorGrading` 或 `CanonCGT` 做「AI 生成 LUT」，把产出的 `.cube` 回灌进第 2 步的风格库。

**许可证提醒**：闭源/商用优先挑 MIT、Apache-2.0 的（gradia、python-color-transfer、ComfyUI-Color_Transfer、CanonCGT、VideoColorGrading）；`color-matcher` 是 GPL-3.0、`RapidRAW` 是 AGPL-3.0，有传染性，要么做进程隔离，要么换成 MIT 实现。

## 6. 结论

- 想要「上传两张图就出效果」：直接用 `color-clone` 或 ComfyUI 的 Color Transfer 节点。
- 想要「风格能存下来反复用」：走 `lut-generator` + `.cube`。
- 想要「AI 真懂参考图」：上 `VideoColorGrading` / `CanonCGT`。

完整平替不存在，但把第 1 层 + 第 2 层拼起来，已经覆盖 Colorby 八成核心体验。

## 附：已排除的方向（仅作备忘）

- **文本/图片 → 色板 HEX**：[ColorMagic](https://github.com/geektao1024/colormagic)、ChromaCheck AI、[PaletteAI](https://github.com/elbse/PaletteAI)、ColorRAG、[neural-color-palette-generator](https://github.com/valpekar/neural-color-palette-generator)、Chromatica、[Text2Colors](https://github.com/hjbahng/Text2Colors)、Qualpal、Lumiqe。
- **黑白照片/漫画上色**：DDColor、[ColorComic](https://github.com/vikast908/ColorComic)、AnimeColoring 等，与「参考图调色」不是同一任务。
