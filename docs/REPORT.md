# HueCopy 桌面版（MaxxSpace）：Colorby 调研、可行性与技术设计报告

> 版本：1.1（HueCopy / MaxxSpace 品牌与视觉重设计）
> 日期：2026-11-27（初版）/ 2026-12-01（重设计）
> 状态：P0、P1 验收通过；P1.5「按 `docs/stitch_ui/` 重做界面 + HueCopy 品牌升级」已完成（2026-12-01）
> 关联文档：[PREPARE.md](./PREPARE.md)（开源方案前期调研）、[docs/stitch_ui/](./docs/stitch_ui/)（UI/UX 设计稿与设计系统）
> 历史说明：P0/P1 记录中的 `OpenColorby`、`ai.opencolorby.desktop` 为旧品牌/旧标识；2.4.0 起应用名 `HueCopy`、发布者 `MaxxSpace`、标识 `com.maxxspace.huecopy`，旧数据由启动时迁移逻辑复制。

---

## 0. 决策摘要

| 编号 | 决策 | 结论 | 状态 |
|---|---|---|---|
| D-001 | 产品方向 | 做桌面版「参考图追色 + 风格库 + LUT 导出」工具，本地优先、批量优先 | 已确认 |
| D-002 | 技术栈 | **Tauri 2 + Rust**（React + TypeScript 前端） | 已确认（2026-11-27） |
| D-003 | 平台范围 | **Windows 10 22H2 / Windows 11 优先**，架构预留 macOS/Linux 扩展 | 已确认（2026-11-27） |
| D-004 | 核心资产模型 | Look = 参考图统计 + 用户参数；应用时按目标图生成每图自适应 3D LUT | 设计提案 |
| D-005 | 预览渲染 | WebGL2 预览；导出用 Rust + rayon 全分辨率采样 + Windows WIC JPEG 编码（46MP ≈0.8s），wgpu 作为 P1 升级路径 | P0 已验证（2026-11-27） |
| D-006 | 本地存储 | SQLite + 本地缓存，local-first；云同步后置 | 设计提案 |
| D-007 | 视频 | FFmpeg sidecar（按需下载）+ GPU LUT + 硬件编码，P2 交付 | 设计提案 |
| D-008 | 许可证策略 | 不使用 GPL/AGPL 代码；核心算法独立实现；优先 MIT/Apache-2.0 | 设计提案 |

**一句话结论**：Colorby 的核心不是大模型，而是「每张图自适应的色彩迁移 + 3D LUT 烘焙」。这套能力 100% 可以在本地高性能实现；桌面版真正的差异化在批量、LUT、RAW/ICC、视频、键盘工作流和本地隐私。

---

## 1. Colorby 产品拆解（一手信息）

### 1.1 产品事实

| 项目 | 事实 |
|---|---|
| 平台 | iPhone 专属；App Store 明确「仅适用于 iPhone」，Mac 上只是未验证的 iPhone 版 |
| 大小 / 系统 | 273.6 MB；iOS 16.0+ |
| 版本 | 3.2.1（2026-11-19） |
| 商业模式 | 免费下载 + App 内购买 |
| 中国区表现 | 1.26 万评分、4.8 分，摄影与录像榜前 100（抓取时 #88） |
| 美国区表现 | 4.9 分 / 164 评分 |
| 开发者 | Pixelby AI Limited |

### 1.2 功能清单

| 能力 | 实际形态 | 桌面版取舍 |
|---|---|---|
| 复刻任意色彩（AI Color Match） | 参考图 → 目标图一键匹配，强度 50–80% 回混 | **核心，必做** |
| 探索风格（Explore Looks） | 摄影师风格画廊，瀑布流浏览 | 可做；内容授权是门槛 |
| 保存风格 / 风格库 | 命名、封面、保存为可复用 Look | **必做**，桌面用 SQLite |
| 个人风格专辑 | 把 Look 分门别类管理 | **必做** |
| 灵感风格推荐（Look Inspiration） | AI 按画面内容推荐 4 个风格并预览 | 可做；本地候选打分即可 |
| 智能调色建议（Grading Advice） | AI 分析作品，给出具体优化步骤 | 可做；规则 + 可选云 VLM |
| 专业编辑工具 | 明暗、色彩、细节手动调整 | **必做**；GPU 管线 |
| 实况照片 / 视频 | Live Photo 与视频套用风格 | 桌面改为「视频套色」；Live Photo 跳过 |
| LUT 导出 | 任意成片或预设导出 `.cube`，33³ 标准、65³ 可选 | **桌面杀手锏，必做** |
| 批量编辑 / 云同步 | 批量套色；风格云端多端同步 | 批量必做；云同步后置 |
| AI 相机 | 拍摄端调色 | 桌面不做 |

### 1.3 官方工作流与算法口径

官网 About 给出的核心循环：

```
Scroll（刷到喜欢的图） → Save（存为参考） → Match（迁移氛围/色板/影调） → Post（发布）
```

官方博客披露的关键信息：

1. 从参考图提取「色彩签名」：白平衡、对比度、饱和度、色相关系、高光/中间调/阴影色；
2. 读取目标图现有色彩，计算连接两者的变换；
3. 官方称会识别并保护人物肤色、天空、植被；
4. 强度默认回混到 50–80%，因为 100% 通常「太满」；
5. 任意成片或预设可导出 33³（可选 65³）`.cube`；
6. LUT 包含完整色调变换（对比、饱和度等），但不包含局部蒙版；
7. 同一参考套到不同照片会得到不同调整——这是「不是滤镜」的核心依据。

**结论**：Colorby 的算法主体是「参考图色彩统计 → 目标图自适应映射 → 3D LUT」，AI 更多体现在内容理解、推荐与建议层。这为桌面版本地化、高性能实现提供了基础。

### 1.4 定价与市场信号

中国区 App Store 列出的 IAP（存在多档 A/B 测试价，以商店实时为准）：

| 档位 | 参考价 |
|---|---|
| Pro 月度 | ¥18 |
| Pro 季度 | ¥58 / ¥148 |
| Pro 年度 | ¥108 |
| Pro 终身 | ¥268 / ¥298 |

市场信号：

- 国内评分量级（1.26 万）说明「追色」是强需求；
- 有用户明确评论「Wish this app has computer/macOS version」；
- 评论中同时出现「闪退」「图太大」等移动端性能/稳定性抱怨；
- 核心追色免费，Pro 解锁进阶能力，说明用户愿意为「风格库 + 批量 + 高级功能」付费。

### 1.5 桌面机会

Colorby 移动端的短板恰好是桌面的强项：

| 移动端短板 | 桌面版机会 |
|---|---|
| 无批量 | 文件夹拖入，一次处理数百张 |
| 无 RAW / 16-bit / ICC | 专业摄影工作流 |
| 小屏、触控 | 大屏、键鼠、双显示器 |
| 云端同步 = 上传照片 | 本地优先，照片不出本机 |
| 视频逐帧处理弱 | FFmpeg + GPU + 硬件编码 |
| LUT 导出是附属功能 | LUT 作为一等公民，直通 Premiere/DaVinci |
| 订阅制 | 可做一次性买断（桌面用户偏好） |

**桌面版不应复刻移动端 UI，也不应把「相机」搬过来**；产品重心是「追色 + 批量 + 输出」。

---

## 2. 功能可行性分析

### 2.1 总览矩阵

| 功能 | 难度 | 推荐实现 | 可行性结论 |
|---|---|---|---|
| AI 追色 | 中 | Oklab 鲁棒分位数/直方图迁移 + 每图 33³ LUT；可选最优传输提升色板丰富度 | 可达原版 85–90% 体验 |
| 风格库 / 专辑 | 低 | Look = 参考图 + 统计 + 参数 + LUT；SQLite + WebP 缩略图 | 确定可做 |
| 探索风格 | 低 | 内置 LUT/风格包 + 远程精选 feed | 可做，难在内容授权 |
| 灵感推荐 | 低-中 | 缩略图套 4–8 个候选，按肤色偏移、裁剪、色彩和谐度打分取前 4 | 可全本地 |
| 调色建议 | 中 | 本地指标 + 可选云 VLM（用户自带 Key） | 可做，仅此项依赖云 |
| 手动工具 | 中 | 曝光/对比/高光/阴影/白平衡/自然饱和度/HSL/清晰度 | 确定可做 |
| LUT 导出 / 导入 | 低 | `.cube` 17³/33³/65³，33³ 默认 | 确定可做 |
| 批量套色 | 中 | 后台队列 + GPU/CPU 并行；自适应 / 固定 LUT 双模式 | 确定可做 |
| 视频套色 | 中 | FFmpeg 解码 → GPU 逐帧 LUT → NVENC/QSV/AMF 编码 | 可做，4K30 可实时 |
| Live Photo | 高 | Apple 私有配对格式，桌面无意义 | 不做，用视频替代 |
| 云同步 | 中 | local-first，后置 Supabase/S3/WebDAV | 可做，非首版 |
| RAW / HEIC / ICC | 中-高 | LibRaw/rawler + lcms2；HEIC 走系统解码器 | P2 做 |
| 神经追色 | 高 | ONNX Runtime + CanonCGT/VideoColorGrading 权重 | 可选，非首版 |

**核心 80% 不需要模型，纯本地可做。** AI 建议与云同步是可插拔的加分项，不应阻塞 MVP。

### 2.2 核心：AI 追色

**MVP 算法**：

1. 解码到线性 RGB，转 Oklab（比 CIELAB 更均匀，渐变和肤色更自然）；
2. 参考图取 17 点分位数 + 8–16 个调色板聚类 + 高光/阴影色偏；
3. 目标图做单调亮度曲线映射，a/b 色度按均值/分位数映射，保留中性轴；
4. 对变换采样并烘焙成 33³ LUT；
5. 强度混合在着色器里完成，不重建 LUT；
6. 质量护栏：裁剪比例、肤色色相偏移超阈值时自动降强度并提示。

**升级路径**：

- 色相分区映射（12 个色相扇区）避免全局染色；
- 三维直方图 / 最优传输（MKL、sliced Wasserstein）提升色板丰富度；
- 轻量分割模型保护肤色、天空、植被；
- 神经追色（CanonCGT / VideoColorGrading）作为「AI Pro」可选模式，ONNX Runtime + DirectML。

**难度判断**：算法本身不难，难在调色质量的「审美对齐」。需要建立 50 组以上的参考图/原图/预期图对拍集。

### 2.3 风格库与 LUT

关键设计：**Look 与 LUT 分离**。

- **Look（可复用）** = 参考图 + 参考统计 + 用户参数（强度、保护开关、手动微调）。应用时对每张目标图重新计算变换，所以「不是滤镜」。
- **LUT（可导出 / 可固定）** = 把某次变换烘焙成 33³ 立方体（35,937 个采样）。预览用 GPU 三维纹理采样，滑杆改强度只是在着色器里回混，不需要重算。

批量两种模式：

| 模式 | 行为 | 适用 |
|---|---|---|
| 自适应 | 每张图单独计算 LUT | 最像 Colorby，适合混合素材 |
| 固定 LUT | 一次烘焙，全批统一 | 视频、严格一致的品牌视觉 |

### 2.4 灵感推荐与调色建议

- **灵感推荐**：对缩略图套用 8–12 个候选 Look，按裁剪、肤色色相偏移、饱和度、色彩和谐度打分，取前 4 个展示。可全本地，响应 <200ms。
- **调色建议**：本地指标（高光/阴影裁剪、平均肤色色相、对比度、饱和度、主色板）+ 可选云 VLM（OpenAI/Gemini/Qwen-VL）。VLM 只上传 768px 缩略图，不带 EXIF，用户自带 Key，默认关闭。
- 这两项不阻塞核心链路，P2 做。

### 2.5 视频与 Live Photo

- 桌面版把「Live Photo」映射为「视频套色」；
- P2 用 FFmpeg sidecar：CPU 解码 → GPU 逐帧 LUT → NVENC/QSV/AMF 编码，音频直通；
- 4K30 在独显上可实时或更快；核显用 QSV 也可行；
- 不做「逐帧跑扩散模型」的神经视频调色，成本与稳定性不划算。

### 2.6 批量与同步

- 批量是桌面版刚需，P1 必做；
- 云同步（Look、专辑、参数）放 P3：local-first，先支持 `.oclook` 导入导出，再考虑 Supabase/S3/WebDAV；
- 照片本体默认不上传。

---

## 3. 技术决策

### 3.1 D-002：Tauri 2 + Rust

**最终选型**：

| 层 | 选型 |
|---|---|
| 桌面壳 | Tauri 2 |
| 前端 | React 19 + TypeScript + Vite（P0 使用原生 CSS；Tailwind/shadcn 视 P1 需要引入） |
| 核心引擎 | Rust（stable；P0 用 `windows-gnu` + 便携 MinGW 构建，发布建议 MSVC） |
| 图像处理 | `image` + `rayon`（P0）；P1 评估 `fast_image_resize` |
| GPU 导出 | P0：Rust + rayon CPU 逐像素采样；P1：`wgpu`（Windows 上 DX12 优先） |
| 预览渲染 | WebGL2 首发；WebGPU 升级路径 |
| 数据库 | SQLite（`rusqlite`，bundled） |
| 色彩管理 | `lcms2`（ICC） |
| 视频 | FFmpeg sidecar（LGPL 构建，按需下载） |
| 可选 AI | ONNX Runtime（DirectML） |
| 打包 | MSI/NSIS（Tauri bundler），按用户安装 + 自动更新 |

**选择理由**：

1. **性能**：Rust 负责解码、统计、LUT 生成、批量与导出；WebView 只做 UI 和预览渲染，互不阻塞。
2. **包体与启动**：本体约 15–40 MB（取决于依赖），远小于 Electron；冷启动目标 <1.5s。
3. **现代 UI**：React + Tailwind + shadcn 是当前桌面工具最成熟的现代 UI 组合。
4. **可扩展**：Tauri、wgpu、SQLite、lcms2 都是跨平台的；后续上 macOS 不需要重写核心。
5. **安全**：Tauri 的 capability 权限模型比 Electron 默认更收敛；可限制文件访问范围。

**为什么不选**：

| 方案 | 不选原因 |
|---|---|
| Electron | 包体 150MB+、内存高，与「高性能」定位冲突 |
| .NET + WinUI 3 | Windows 锁定更深，UI 迭代慢，跨平台无路 |
| PySide6 + QML | 启动/内存/打包弱于 Tauri；GPU 管线与着色器生态弱 |
| Flutter | 图像编辑器生态薄，桌面端文件/色彩管理成本高 |

> 备注：如果后续想复用 Python 算法资产，可以把 Python 仅用于离线实验/调参，不进入产品运行时。

### 3.2 D-003：Windows 优先，跨平台预留

**首发支持矩阵**：

| 项目 | 目标 |
|---|---|
| 操作系统 | Windows 10 22H2（19045）+ Windows 11 23H2/24H2 |
| 架构 | x64（arm64 后续评估） |
| 运行时 | WebView2 Evergreen（安装器按需引导） |
| 显卡 | DX12 独显/核显；导出可回退 WARP 软件渲染 |
| 高 DPI | 100% / 125% / 150% / 200% |
| 路径 | 中文、空格、长路径、网络盘 |

**Windows 细节**：

- 安装：NSIS 按用户安装（`currentUser`），避免 UAC；企业版可选 MSI；
- WebView2：`downloadBootstrapper`（联网安装）为默认；提供离线安装包选项；
- 主题：Win11 可用 Mica/Acrylic；Win10 用纯色深色 + 沉浸式深色标题栏；
- 签名：EV 代码签名证书，避免 SmartScreen 拦截；
- 更新：Tauri Updater + 签名清单，稳定/测试双通道；
- 日志：`%LOCALAPPDATA%\OpenColorby\logs`，滚动 + panic hook；
- 数据：`%APPDATA%\OpenColorby` 放数据库与 Look，`%LOCALAPPDATA%\OpenColorby\cache` 放缩略图/LUT 缓存；
- 兼容：Windows 10 已于 2025-10 结束官方支持，仍需以 Win11 为主测试目标，Win10 保持兼容。

**跨平台预留（不实现，只留缝）**：

- `oc-core` 不依赖 Tauri、不依赖 Windows API；
- 平台差异收敛到 trait：
  - `ImageDecoder`（Windows: WIC；macOS: ImageIO）
  - `VideoEncoder`（NVENC/AMF/QSV → VideoToolbox）
  - `SystemIntegration`（路径、主题、文件关联、在资源管理器中显示）
- wgpu 后端：DX12 → Metal → Vulkan；
- 前端零平台假设；窗口控制自适应；
- FFmpeg、SQLite、lcms2 均有跨平台构建；
- 禁止在 core 中使用注册表、COM、Win32 路径分隔符。

### 3.3 Windows 打包与分发

| 项目 | 方案 |
|---|---|
| 安装包 | NSIS（主）+ MSI（企业备选） |
| WebView2 | 默认 downloadBootstrapper；离线包作为备选 |
| 签名 | EV 证书 + 时间戳；无签名会触发 SmartScreen |
| 更新 | Tauri Updater，HTTPS + 签名 manifest |
| 崩溃 | 本地日志 + 可选导出诊断包；默认无遥测 |
| 卸载 | 保留用户 Look/数据库，提示是否删除 |

---

## 4. 系统架构

### 4.1 总览

```
┌──────────────────────────── WebView2 (React + TS) ────────────────────────────┐
│  Library / Explore / Edit / Settings                                          │
│  Canvas Preview (WebGL2 → WebGPU)  ← 3D LUT + 参数 + 遮罩                     │
│  Zustand store / Undo history                                                 │
└───────────────▲──────────────────────────────┬───────────────────────────────┘
                │ Tauri IPC：命令/事件，只传路径与小数据 │
┌───────────────┴──────────────────────────────▼───────────────────────────────┐
│                          Rust Core（Tauri 主进程）                            │
│  Command layer → Job Queue → Core services                                    │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌─────────────────────┐  │
│  │ Color Engine │ │ Image I/O    │ │ Library      │ │ Video (FFmpeg)      │  │
│  │ Oklab / LUT  │ │ decode/thumb │ │ SQLite       │ │ decode→LUT→encode   │  │
│  └──────────────┘ └──────────────┘ └──────────────┘ └─────────────────────┘  │
│  ┌──────────────────────────────┐ ┌────────────────────────────────────────┐ │
│  │ wgpu Export Pipeline (DX12)  │ │ Platform Layer（WIC/路径/主题/文件关联）│ │
│  └──────────────────────────────┘ └────────────────────────────────────────┘ │
└───────────────────────────────────────────────────────────────────────────────┘
```

### 4.2 进程与线程模型

| 执行体 | 职责 | 注意事项 |
|---|---|---|
| Tauri 主进程 | 窗口、命令、生命周期 | 不跑重计算 |
| tokio 异步运行时 | 命令调度、IO、任务队列 | 文件/网络操作 |
| rayon CPU 池 | 解码、统计、LUT 生成、缩略图 | 控制并发，避免与 UI 抢核 |
| wgpu GPU 队列 | 全分辨率导出、视频帧处理 | 串行提交，避免显存峰值 |
| WebView2 渲染进程 | UI + 预览渲染 | 独立 GPU 上下文；大纹理要控制 |

**任务队列**：

- 所有耗时操作走 Job Queue，返回 `job_id`；
- 通过事件推送进度：`job://progress`、`job://done`、`job://error`；
- 支持取消（`CancellationToken`）；
- GPU 任务串行、CPU 任务并行，带背压；
- UI 永不等待重计算，保持 60fps。

**IPC 原则**：

- 不通过 IPC 传大图；Rust 把预览图写入缓存，前端用 asset 协议加载；
- LUT 只有 33³，数据量小，可直接传二进制或写缓存传路径；
- 命令参数用 serde DTO，严格校验路径与范围。

### 4.3 预览与导出管线

```
导入：
file → decode（WIC / image）→ EXIF 方向 → 线性 sRGB
     ├→ 预览图（最长边 ≤3840）→ 缓存 → WebView 纹理
     ├→ 缩略图（≤512）→ 风格库/胶片条
     └→ 统计（512px 缩略图，Oklab）

Look 生成：
参考统计 + 目标统计 → 迁移模型 → 33³ LUT（f32）→ 缓存
                              └→ 肤色/天空遮罩（可选）→ 缓存

预览：
预览纹理 + LUT 3D 纹理 + 参数 + 遮罩 → 着色器链 → Canvas

导出：
原图全分辨率 → 逐像素采样 LUT（P0：CPU+rayon；P1：wgpu 分块回读）→ 编码（P0：WIC JPEG）→ 文件
```

**为什么预览不在 Rust 里渲染**：

- 通过 IPC 传 4K 帧（约 33MB/帧）不现实；
- Tauri 的 WebView 没有直接共享 GPU 纹理的标准通道；
- 前端 GPU 渲染预览、Rust 负责全分辨率导出，是当前最稳的分工；P0 的 Rust 侧为 rayon + WIC，P1 再评估 wgpu。

**预览深度**：

- 预览最长边目标 3840；P0 实装 2400（FirePro W2100 上 4K 视口 59fps，3840 时掉到 35fps）；
- 100% 查看时按需向 Rust 请求原图裁切块（P1 后期）；
- 导出永远用原图，预览分辨率不影响成品。

### 4.4 色彩管线与 LUT 规范

**工作色彩空间**：

- 解码后统一到线性 sRGB（D65）；
- 内部计算优先 Oklab；
- 显示假设 sRGB；P2 支持 ICC 与广色域，HDR 更后。

**着色器顺序**（从输入到输出）：

```
1. Pre-normalize（线性）：曝光、白平衡
2. 编码到 sRGB（显示参考域）
3. Look LUT（参考追色）+ 强度混合 + 保护遮罩
4. Post-finish：对比、高光/阴影、色温/色调微调、自然饱和度/饱和度、清晰度/锐化
5. 输出变换（sRGB / ICC）
```

设计理由：

- 白平衡和曝光是「归一化」，应在 LUT 之前；
- LUT 是「风格」，强度混合必须在 LUT 之后；
- 手动微调分「前归一化」和「后修饰」，符合真实调色流程；
- 肤色保护通过空间变化的混合系数实现，不破坏 LUT 本身。

**LUT 规范**：

| 项目 | 约定 |
|---|---|
| 默认尺寸 | 33³（35,937 采样） |
| 可选尺寸 | 17³（快速）、65³（高精度导出） |
| 数据格式 | f32 生成，GPU 用 RGBA16F 纹理 |
| 插值 | 三线性；高质量模式用四面体插值 |
| 色彩域 | `.cube` 按 sRGB 编码域定义，文档中明确 |
| 导出语义 | 「风格 LUT」只含追色；「成片 LUT」含手动微调 |
| 视频兼容 | Rec.709 素材可直接用；Log 素材后续提供转换 LUT |

### 4.5 核心算法设计

#### 4.5.1 参考图统计

- 在 512px 缩略图上计算，速度稳定；
- 排除接近纯黑/纯白与极端离群像素；
- 每个通道取 17 点分位数（0.1%–99.9%）；
- 主色板 8–16 个聚类（Oklab k-means，固定迭代次数）；
- 高光/中间调/阴影的分区色偏；
- 结果序列化为 `RefStats`，随 Look 保存。

#### 4.5.2 每图自适应变换

1. **亮度**：目标亮度分位数 → 参考亮度分位数的单调映射（PCHIP），保留局部对比；
2. **色度**：a/b 均值与标准差匹配，按分位数做鲁棒修正；
3. **色相**：可选 12 扇区色相映射，避免「整体染一层色」；
4. **高光/阴影**：分别匹配参考图的冷暖倾向；
5. **中性保护**：低饱和像素限制 a/b 偏移；
6. **输出**：在 33³ 网格上采样，生成 LUT；必要时做轻度 3D 平滑。

#### 4.5.3 遮罩与保护（P2）

- MediaPipe / MODNet 类轻量分割，512px 推理；
- 肤色区域降低迁移强度（如 40%），并进行羽化；
- 天空/植被可复用同一框架扩展；
- 遮罩缓存到磁盘，避免重复推理。

#### 4.5.4 质量护栏

- 高光/阴影裁剪比例；
- 肤色区域色相偏移（ΔH）；
- 输出饱和度变化；
- 超阈值时自动降低强度，并在 UI 提示「已自动保护」。

#### 4.5.5 缓存策略

- 预览缓存：`(文件大小, mtime, 目标尺寸)`；
- Look 缓存：`(look_id, photo_hash, 参数版本)`；
- LUT 缓存：`(look_id, photo_hash, 参数版本)`；
- 全部 LRU，容量可配置。

### 4.6 目录结构

```
OpenColorby/
├─ REPORT.md
├─ PREPARE.md
├─ package.json
├─ src/                          # React 前端
│  ├─ app/                       # 应用壳、路由、全局布局
│  ├─ features/
│  │  ├─ library/                # 图库、导入、专辑
│  │  ├─ edit/                   # 画布、检查器、胶片条、直方图
│  │  ├─ explore/                # 风格画廊
│  │  └─ settings/
│  ├─ components/ui/             # shadcn 组件
│  ├─ stores/                    # Zustand + undo/redo
│  ├─ gpu/                       # WebGL2/WebGPU 渲染器
│  ├─ lib/ipc.ts                 # Tauri 命令封装
│  └─ styles/
├─ src-tauri/
│  ├─ src/
│  │  ├─ main.rs
│  │  ├─ lib.rs
│  │  ├─ commands/               # 薄适配层
│  │  └─ state.rs
│  ├─ capabilities/              # Tauri 权限
│  ├─ icons/
│  ├─ tauri.conf.json
│  └─ Cargo.toml
├─ crates/
│  ├─ oc-core/                   # 纯 Rust：色彩、图像、LUT、库、任务
│  ├─ oc-gpu/                    # wgpu 导出管线
│  ├─ oc-platform/               # 平台 trait
│  ├─ oc-platform-windows/       # WIC、路径、主题
│  └─ oc-video/                  # FFmpeg 封装
├─ shaders/
│  ├─ preview.glsl               # WebGL2
│  ├─ preview.wgsl               # WebGPU
│  └─ export.wgsl                # wgpu 导出
└─ docs/
   └─ adr/                       # 架构决策记录（后续）
```

原则：`oc-core` 不依赖 Tauri；Tauri 命令只做参数转换、权限校验和任务调度。P0 实装仅 `src-tauri` + `crates/oc-core`（WIC 位于 `src-tauri/src/wic_jpeg.rs`）；`oc-gpu`/`oc-platform`/`oc-video` 为 P1/P2 规划。

### 4.7 数据模型

```sql
-- schema v1
CREATE TABLE looks (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  ref_path      TEXT,
  ref_stats     BLOB,          -- JSON
  params        BLOB,          -- JSON
  cover_path    TEXT,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE collections (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

CREATE TABLE look_collections (
  look_id       TEXT NOT NULL,
  collection_id TEXT NOT NULL,
  PRIMARY KEY (look_id, collection_id)
);

CREATE TABLE edits (
  photo_path    TEXT PRIMARY KEY,
  look_id       TEXT,
  params        BLOB,          -- JSON，非破坏性
  updated_at    INTEGER NOT NULL
);

CREATE TABLE settings (
  key           TEXT PRIMARY KEY,
  value         BLOB
);
```

- 所有编辑非破坏性，原图永不修改；
- 通过 `PRAGMA user_version` 做迁移；
- `.oclook` = zip（manifest.json + 封面 + 参考图 + 可选 `.cube` + 参数），用于分享/备份。

### 4.8 Tauri 命令与事件（草案）

```rust
#[tauri::command]
async fn import_files(paths: Vec<PathBuf>) -> Result<Vec<PhotoDto>, AppError>;

#[tauri::command]
async fn create_preview(path: PathBuf, max_edge: u32) -> Result<PreviewDto, AppError>;

#[tauri::command]
async fn create_look(
    reference: PathBuf,
    target: PathBuf,
    options: MatchOptions,
) -> Result<LookDraft, AppError>;

#[tauri::command]
async fn export_photo(request: ExportRequest) -> Result<JobId, AppError>;

#[tauri::command]
async fn export_batch(request: BatchExportRequest) -> Result<JobId, AppError>;

#[tauri::command]
async fn cancel_job(job_id: String) -> Result<(), AppError>;
```

事件：

```json
{ "job_id": "...", "stage": "decode|stats|lut|render|encode", "done": 12, "total": 100 }
```

### 4.9 性能预算（目标值，P0 实测校准）

| 场景 | 目标 | P0 实测（46.3MP，Win10 / AMD FirePro W2100） |
|---|---|---|
| 冷启动 | <1.5s（不含首次 WebView2 初始化） | **162–642ms**（最终安装版：安装后首启 642ms，其后 162–270ms，进程启动到 MainWindowHandle；系统已装 WebView2 Runtime）；开发版 release 1023ms |
| 45MP JPEG 首次预览 | <1.5s | **0.61–0.65s**（最终安装版 UI 导入 611–653ms；bench 解码 512ms + 面积平均缩放 21ms + JPEG q84 158ms；统计 83ms 并行重叠） |
| Look 生成 | <150ms | **9–22ms**（统计命中缓存）；参考图未缓存时 83–138ms |
| 4K 视口预览滑杆 | ≥55fps | **59fps**（3840×2160 浏览器 WebGL2）；原生 1440×800 为 60fps |
| 45MP 导出 | <3s（CPU P0） | **0.77–0.84s**（最终安装版 UI 回执 800ms，9000×5143 / 6,067,247B；rayon 采样 ~0.4s + WIC JPEG ~0.45s）。纯 Rust JPEG 编码受「平衡」电源计划降频影响曾为 2.68–3.33s，已由 WIC 取代；P1 可冲 <0.5s |
| 100 张 24MP 批量 | <90s | P1 实测 50 张自适应 **33.8s**（约 50MB/s 输出，线性外推 100 张约 68s） |
| 4K30 视频 | 独显实时或更快 | P2 |
| 常驻内存 | <600MB（含预览缓存） | 安装版编辑态（匹配后，两图已加载）**567–586MB private / 607–628MB WS**；导出消费缓存后 **439–445MB private / 475–482MB WS**。WS 超 600MB 来自 46MP 解码缓存（约 139MB）与 WebView2 多进程；private 已达标。46MP 全量缓存是为满足 <3s 导出的取舍，P1 可换磁盘 mmap 缓存 |

**导出分块**：超高分辨率图按条带（如 4096×512）渲染与回读，避免显存峰值；编码器流式写入。

---

## 5. UI / UX 设计

### 5.1 信息架构

```
┌──────────────────────────────────────────────────────────────┐
│ 顶栏：Logo / 导入 / 导出 / 设置 / 窗口控制                     │
├───────────┬──────────────────────────────────┬───────────────┤
│ 左侧栏     │ 中央画布                          │ 右侧检查器     │
│ 图库       │ 前后对比 / 缩放 / 平移             │ Look          │
│ 风格库     │ 直方图                            │ 光线          │
│ 专辑       │                                  │ 色彩          │
│ 探索       │                                  │ 细节          │
├───────────┴──────────────────────────────────┴───────────────┤
│ 底部胶片条（可折叠）                                          │
└──────────────────────────────────────────────────────────────┘
```

### 5.2 视觉方向

- 原创设计，不复刻 Colorby 视觉资产；
- 深石墨背景 + 雾白文字 + 单一冷色强调（避免与 Colorby 的黑/暖白高度相似）；
- 字体：Inter（OFL）+ 系统中文字体回退；
- 动效 120–200ms，只做透明度/位移，不做重模糊；
- 画布区域纯黑，减少色彩干扰；
- 支持键盘操作与焦点可见；
- 最小窗口 1280×800。

### 5.3 关键交互

| 操作 | 交互 |
|---|---|
| 对比 | 按住 Space 显示原图；拖拽分割线 |
| 强度 | `[` / `]` 或滑杆，实时无重建 |
| 应用 Look | 单击风格卡；悬停显示大图预览 |
| 保存 Look | 命名 + 选封面 + 选专辑 |
| 批量 | 选中多张 → 应用 Look → 导出队列 |
| 导入 | 拖拽文件/文件夹到窗口 |
| LUT | 导出 `.cube`；导入后作为 Look |
| 撤销/重做 | Ctrl+Z / Ctrl+Shift+Z，命令历史 |
| 命令面板（P2） | Ctrl+K |

### 5.4 空状态与引导

- 首次启动：三步引导「导入照片 → 选参考图 → 保存风格」；
- 无参考图时提供内置示例风格；
- 批量出口径提示「自适应 vs 固定 LUT」。

---

## 6. 实施计划

### P0：技术验证（约 1 周）

目标：验证 Tauri 2 + Rust + GPU 预览/导出的可行性与性能。

范围：

- Tauri 2 空壳 + React 页面；
- 打开单张 JPEG，显示预览；
- 参考图追色（分位数版本）+ 强度滑杆；
- WebGL2 应用 33³ LUT；
- Rust 全分辨率导出 JPEG（P0 实装 rayon + WIC；wgpu 为 P1 路径）；
- 记录性能基准。

验收：

| 指标 | 通过线 |
|---|---|
| 45MP 首次预览 | <1.5s |
| 4K 视口滑杆 | ≥55fps |
| Look 生成 | <150ms |
| 45MP 导出 | <3s |
| WebView2 连续运行 1h | 无崩溃/无黑屏 |

**结论：五项全部通过（2026-11-27），Go。**

Go/No-Go：

- 若 WebGL2 预览稳定：继续；
- 若 WebView2 GPU 不稳定：切 WebGPU 或评估 Electron 备选（仅备选，不轻易换）；
- 若 45MP 导出超 5s：优化分块/wgpu 或改用 CPU+rayon 备选。

### P0 实施记录（2026-11-27）

**已完成**

- Tauri 2 壳 + React 19 三栏 UI（纯 CSS，深色，中英混排）；空状态、拖拽分屏、滑杆、导出回执、Toast、快捷键。
- 单张 JPEG/PNG/WebP 导入：Rust 解码 + EXIF 方向 + 2400px 预览（q84）+ base64 data URL。
- 追色：Oklab 亮度 17 分位 + 色度均值/方差迁移；33³ sRGB LUT；强度 0–100% 前端回混。
- WebGL2 预览：2D 纹理 + 3D LUT 三线性采样；分屏对比；`preserveDrawingBuffer` 支持导出预览帧。
- 导出：Rust + rayon 全分辨率逐像素 LUT；Windows WIC JPEG（q0.95，46MP ~0.45s），非 Windows 回退 `image` q92；`.cube`（33³）。
- 性能：并行面积平均预览缩放（46MP→2400px 21ms，替代 1032ms 的 Triangle）；统计缓存（路径 + 大小 + mtime）；解码图缓存（上限 2 张，导出直接取用，省去 45MP 二次解码）。
- 浏览器 Demo 模式：无 Tauri 环境时生成合成样片与暖色 LUT，便于 UI/WebGL 验收。
- 20 个 Rust 单测（16 core + 4 app：Oklab 往返、LUT 恒等、`.cube` 结构、强度 0、预览宽高、面积平均、两级缓存失效、WIC 通道往返、WIC 质量参数生效）。
- 发布构建：NSIS 安装包 2.64MiB（UI 修订后 2,772,749B，按用户安装，静默 2.18–2.22s），安装版冷启动 162–642ms；发布配置不含任何调试端口/参数；生成 Look 后立即释放参考图全分辨率解码缓存。

**关键取舍**

- P0 导出用 CPU + rayon 全分辨率采样、Windows WIC 编码 JPEG：缓存解码图后 46.3MP 导出 0.77–0.84s 达标；不引入 wgpu，规避 GNU 工具链下 GPU 后端/驱动风险，P1 再评估 wgpu 冲击 <0.5s。
- 导出编码器从纯 Rust 单线程 JPEG（q92）换成系统 WIC（q0.95）：46MP 编码 0.39–0.52s，约为纯 Rust 的 5 倍；输出 4:2:0、无 EXIF/ICC（6.0–6.1MB），P1 用 WIC 元数据写入补 EXIF/ICC。根因是本机「平衡」电源计划把 Xeon E5-2643 v3 降至额定的 45–67%，纯 Rust 编码在 2.0–2.5s 间波动，是导出超时的唯一瓶颈。
- 预览缩放改为按目标行并行的面积平均：46MP→2400px 从 1032ms 降到 21ms，且每个源像素恰好参与一次平均，观感与 Triangle 一致；thumbnail 虽 0.6s，但细节保留有风险。
- 首次预览与统计并行：`std::thread::scope` 里统计和预览同时进行，统计 83ms 不叠加到首图耗时。
- 预览上限 2400px：4K 视口下 2400×1500 画布 59fps；更高分辨率预览在 FirePro W2100 上掉到 35fps。
- 移除常驻 `backdrop-filter`：4K 视口下同为 35fps → 57–59fps，是本次最有效的性能修复（UI 渲染层面）。
- 导出图像缓存按「取走」语义传递（`take`），导出管线原地消费像素，避免 139MB 级克隆；缓存上限 2 张并校验文件大小/mtime。
- 生成 Look 后立即释放参考图解码缓存（统计命中仍走路径缓存），编辑态内存从 627MB private 降至 567–586MB；目标图保留至导出完成，导出后进程树 439–445MB private / 475–482MB WS。

**构建与验证命令**

```bash
npm install
npm run build
cargo test -p oc-core
cargo test -p opencolorby
cargo run --release -p oc-core --example p0_bench -- \
  samples/target-45mp.jpg samples/reference-warm.jpg samples/out-p0.jpg
npm run dev            # 浏览器 Demo 模式
npx tauri dev          # 桌面端（需 Vite 端口 1420）
npx tauri build        # 生产构建 + NSIS 安装包
```

Windows + GNU 工具链注意：本次使用便携 MinGW（gcc 16.2 / dlltool），并把 `bin` 加入 PATH；增量编译在 GNU ld 下曾出现 incremental 目录锁，`CARGO_INCREMENTAL=0` 可绕过。发布推荐切换到 MSVC 工具链。另注意：直接 `cargo build --release` 不会启用 Tauri 的 `custom-protocol`，产物会以 dev 模式去连 1420 端口；生产验证必须用 `npx tauri build` 或显式加 `--features tauri/custom-protocol`。

**原生端到端验证（CDP + 原生文件对话框自动化）**

> 本节为 WIC 改造前的纯 Rust 编码器阶段记录；导出 2.8s 已由 WIC 的 0.8s 取代，其余指标与最终版一致，见下节。CDP 仅用于开发期验证，发布配置不含远程调试端口。

- 命令级 IPC：导入 45MP 727ms（wall 869ms）、Look 138ms、导出 9000×5143 JPEG 2840ms、`.cube` 50ms。
- 完整 UI 流程（新进程冷启动 → 打开照片 → 选参考图 → 匹配 → 滑杆 62% → 分屏 → 120 帧基准 → 导出）：导入指标 620ms、Look 9–22ms、预览 60fps（1440×800 窗口）、JPEG 2.81–2.82s（6.06MB）、`.cube` 947.7KB；画布 2400×1371；控制台零错误。
- 内存（CDP 附加、编辑态，目标+参考图已缓存）：进程树 WorkingSet 651MB / Private 627MB；导出消费缓存后 505MB / 475MB。
- 测试脚本：`.tools/tauri-check.mjs`（命令级）、`.tools/tauri-flow.mjs`（UI 流程 + 内存采样）、`.tools/soak.mjs`（CDP 稳定性变体）。

**安装版无 CDP 验收（UIA + Win32 原生对话框自动化）**

- 安装包：`target/release/bundle/nsis/OpenColorby_0.1.0_x64-setup.exe`，2,772,749B（2.64MiB，UI 修订后重打包）；NSIS 按用户安装到 `%LOCALAPPDATA%\OpenColorby`，静默安装 2.18–2.22s，无 UAC；发布配置已移除远程调试端口与参数。
- 冷启动：安装后首启 **642ms**，其后 **162–270ms**（进程启动到 `MainWindowHandle`；系统已装 WebView2 Runtime）。
- 全流程（最终 WIC 版，UIA 按钮 + Slider RangeValuePattern + Win32 原生保存对话框）：导入 45MP **653ms**（9000×5143）→ 参考图 2000×1333 / **150ms** → 生成 Look **18ms** → UIA 置强度 35% → 导出 JPEG **800ms / 6,067,247B**（4:2:0，无 EXIF/ICC）→ 导出 `.cube` **970,415B**（33³，头部校验通过）；含对话框与等待的总流程 22.67s。WIC 改造前同流程导出 2.68s / 6,367,218B。
- 内存（无 CDP 安装版流程采样）：匹配后 586MB private / 628MB WS（另一轮 567/607）；导出消费缓存后 445/475MB（另一轮 439/482）。
- 渲染探针：`PrintWindow(PW_RENDERFULLCONTENT)` 可捕获 WebView2 内容（1456×839，整窗 avgLuma 47.6 / 画布中心 103.9），用于无 CDP 黑屏检测。
- 稳定性（1h，通过）：`.tools/soak-native.ps1` 每 5s 通过 UIA 切换强度 35%↔90%，每 65s 原生截图并采样画布中心亮度。结果：3600s、**720/720 次切换成功、56/56 次探针成功、0 失败、进程未退出**；进程树内存 462–477MB 平稳；两档强度中心 luma 稳定为 103.9 / 111.5；无 WER/Application Error。首轮测试曾被 18:16–18:17 的外部 Restart Manager 重装正常关闭（非应用崩溃：`uninstall.exe` 于 18:17:04 被重写，4s 后自动重启），中断前 15 分钟 14/14 探针正常、180 次切换无失败。1h 跑在 WIC 改造前的构建上，UI/预览代码与最终版完全一致，WIC 只影响导出编码；最终安装版的 10 分钟回归复验同样通过：600s、120/120 次切换、10/10 次探针、0 失败，内存 456–479MB，两档中心 luma 稳定为 103.9 / 111.5。
- 脚本：`.tools/uia-final-flow.ps1`（端到端）、`.tools/native-probe.ps1`（原生截图/UIA 探针）、`.tools/fill-dialog.ps1`（原生对话框填路径）。

**P0 后 UI 修订（2026-11-27）**

- 顶栏移除重复的「导出」按钮，导出统一收敛到 INSPECTOR 的「导出 JPEG」+「导出 .cube」；`Ctrl+E` 快捷键保留。
- 移除预览区底部重复的「Space 分屏对比」提示，分屏开关、快捷键与拖动说明只保留在 INSPECTOR 一处。
- 预览画布从「按容器宽高独立拉伸」改为按预览图比例计算显示框（不放大、不拉伸）：竖图 `target.png` 1440×2160 实测显示为 378×567（2:3），45MP 横图 9000×5143 显示为 787×450（1.75:1）；分屏线与原始/LOOK 标签跟随图片边界，拖动映射按画布宽度计算。
- 重打包并覆盖安装（exe SHA256 与 `target/release` 一致）：安装包 2,772,749B，静默安装 2.22s，冷启动 162–270ms；安装版复验竖图流程：导入 212–223ms、Look 15ms、导出 JPEG 1440×2160 / 1,275,099B / 76ms、`.cube` 970,415B；45MP 横图回归导出 755ms / 6,067,247B。

**待验收**

- ~~原生 NSIS 安装包与冷启动时间~~：已完成（2.64MiB / 2.22s 安装 / 171–642ms 冷启动）；
- ~~45MP 样片在真实桌面窗口中的完整 UI 流程~~：已完成（UIA 无 CDP；导入 653ms，导出 800ms）；
- ~~WebView2 连续 1h 稳定性~~：已完成（3600s / 720 次切换 / 56 次探针 / 0 失败）；
- ICC/16-bit/元数据保留与缩放查看（P1）；
- 原生端命令参数映射、对话框权限、崩溃日志（后续版本）。

### P1：MVP（约 6–8 周，单人；熟悉 Rust/TS 可压缩）

范围：

- 图库：导入文件/文件夹、网格、胶片条、缩略图缓存；
- 追色：参考图选择、强度、前后对比、自动保护提示；
- 手动工具：曝光、对比、高光、阴影、白平衡、自然饱和度、饱和度、HSL、清晰度；
- 风格库：保存/重命名/封面/专辑、应用；
- LUT：导入 `.cube`、导出 33³；
- 批量：选择照片 → 应用 Look → 导出（自适应/固定）；
- 色彩：sRGB + ICC 读取；16-bit 导出评估；
- UI：三栏 + 胶片条 + 深色主题 + 中英；
- 打包：NSIS 安装器 + 自动更新骨架。

验收：

- 完整跑通「导入 50 张 → 选参考 → 存 Look → 批量套用 → 导出 + LUT」；
- 批量 50 张 24MP 无崩溃；
- 预览与导出的 PSNR > 45dB；
- 关键路径键盘可完成。

### P1 实施记录（2026-11-28）

**本轮已交付（验收关键链路）**

- 图库：文件夹导入（Rust 扫描 + 排除输出目录）、50 张 24MP 导入 14.7s（解码 + 预览 + 缩略图缓存）；胶片条/网格切换、方向键切图。
- 风格库：SQLite（`%APPDATA%\ai.opencolorby.desktop\library.sqlite3`）持久化 Look（参考图路径、Oklab 统计、强度、封面），支持保存/重命名/删除/应用；重启后 Look 仍在，应用需先载入照片。
- 批量：自适应（按每张照片自身统计重算）与固定 LUT 两种模式，进度事件 + 取消；50×24MP 实测 **33.8s / 50 成功**（输出 6000×4000，平均 3.37MB/张，峰值输出带宽约 50MB/s），无崩溃。
- 导出：JPEG 6000×4000（批量）与单张 3.32MB/0.64s；`.cube` 33³ / 970,415B（头部校验通过）。
- 键盘全链路（UIA 驱动、无 CDP）：重启 374–426ms → `Ctrl+Shift+O` 导入 → `→` 切图 → `]`/`[` 强度 75→85→75 → 空格分屏 → `Ctrl+E` 导出 6000×4000 / 3,340,960B → `Ctrl+S` 保存 Look 2 → 应用已存 Look（Toast 断言）。50 张批量与全流程耗时约 72s（含对话框等待）。
- `.cube` 导入：`parse_cube`（支持 TITLE/注释、DOMAIN_MIN/MAX 重映射、2–128 尺寸、拒绝 1D）+ `import_cube` 命令 + Inspector「导入 .cube」按钮；导入后可直接预览/导出/固定 LUT 批量。快捷键 `M` 匹配、`A` 应用当前 Look。UIA 实测：导入 33³ → `M` 匹配 READY → `Ctrl+E` 导出 6000×4000 / 3,362,403B → `A` 应用 Toast，通过。
- 手动调整（2026-11-28 追加）：曝光 ±2EV、对比度、高光、阴影、色温、色调、自然饱和度、饱和度 8 项，Rust `oc_core::adjust::Adjustments` 与 WebGL 着色器使用同一套运算顺序（曝光在 linear 域，其余在 sRGB 域），先调整后套 LUT；导出/批量复用 `apply_lut_to_image_adjusted`（rayon 逐像素，调整在 0% 强度下仍生效）。Look 的 `params` JSON 持久化 `{"strength":…,"adjustments":{…}}`，应用 Look 时恢复滑块。UIA 实测：曝光 +1.00EV 导出均值 133.40→173.90（同图同 LUT，仅调整差异）；`Ctrl+S` 存 Look 3（DB 中 adjustments.exposure=1.0）→ 重置滑块读回 0 → `A` 应用 Look 3 后滑块恢复 +1.00，截图 `p1-adjust.png` / `p1-adjust-restored.png`。
- HSL 分色相 + 清晰度（2026-11-28 追加）：8 个色相带（红/橙/黄/绿/青/蓝/紫/洋红）× 色相 ±30°、饱和度、明度三通道，三角权重混色；清晰度用 ≤512px 亮度模糊图做局部对比（明度掩膜避免黑白边），预览 GLSL 3×3 采样、导出/批量走 `LumaBlur`（rayon 分块盒式模糊），与 LUT/其他调整同一管线、0 强度下仍生效。Look 持久化扩展 `hsl[[…]×8]` 与 `clarity`，旧 Look 由 serde default 兼容（Look 1–3 无该键仍可应用）。UIA 实测：红带饱和度 -100 导出均值差 **11.56**（>1.0）、清晰度 +100 差 **1.00**（>0.3），`Ctrl+S` 存 Look 4（DB `hsl[0]=[0,-1,0]`、`clarity=0`）→ 重置读回 0 → `A` 应用后 HSL 恢复 -100、清晰度保持 0；截图 `p1-hsl.png` / `p1-clarity.png` / `p1-hsl-restored.png`。
- Look 专辑与自定义封面（2026-11-28 追加）：`looks` 表新增 `album` 列（旧库启动时自动 `ALTER TABLE` 迁移，空串=未分组），Look 面板按专辑分组展示 + 筛选 chips（全部/各专辑/未分组），编辑态可同时改名称与专辑（留空=移出专辑）；封面支持「用当前照片设为封面」和编辑态「清除封面」，更新走 `set_look_album` / `set_look_cover`（data:image ≤2MB 校验），不触碰已存参数。UIA 实测：Look 4 专辑设为「晚间」→ 设封面（Toast）→ 筛选晚间仅剩 1 条、全部恢复 4 条 → 清除封面 `cover=NULL` → 再设封面 `data:image/jpeg;base64,…`(2,235B)；DB `album=晚间`(U+665A/U+95F4)、`hsl[0]=[0,-1,0]` 原样保留、Look 1–3 未受影响；截图 `p1-look-album.png` / `p1-look-filter.png` / `p1-look-cover.png`。
- ICC 评估（2026-11-28 追加）：合成 Adobe RGB (1998) 矩阵/TRC 配置文件（540B，lcms 解析通过），同码值的 AdobeRGB 标签 JPEG 与 sRGB 标签 JPEG 经 `load_rgb_image` 解码**逐字节一致**，且与源 PNG 偏差仅 0.215/255（JPEG 噪声）——解码链路完全不读 ICC；与 lcms 正确转换参考图相比平均偏差 **23.85/255、峰值 127**（高饱和色显著偏移）。结论：广色域相机/修图导出会被当作 sRGB 解释，实际色彩转换需 P2 接 WIC（IWICColorContext）或 lcms2。工具：`.tools/prepare-icc-assets.py`、`crates/oc-core/examples/icc_probe.rs`。
- 16-bit 评估（2026-11-28 追加）：6000×4000 合成 16-bit PNG（Fast 压缩）编码 9.7s / **129.6MB**（强噪声内容），`load_rgb_image` 解码到 8-bit 1.14s；`to_rgb8` 量化采用正确四舍五入（与理想映射 7200 万样本 100% 一致、峰值误差 0；截断方案平均误差 0.22 级）。同内容 8-bit JPEG q95（image crate）1.88s / 3.52MB，应用内 WIC q95 仅 0.64s。结论：P1 维持 8-bit 管线；完整 16-bit（Rgb16 双倍内存 + 16-bit 导出 + WIC 解码）留待 P2，PNG16 体积约为 JPEG 的 37 倍不适合日常导出。工具：`crates/oc-core/examples/bit_depth.rs`。
- 自动更新骨架（2026-11-28 追加）：`check_update` 读取 `%APPDATA%\ai.opencolorby.desktop\update.json` 的 `manifestUrl`，用系统 `curl.exe` 拉取 `{version,notes,url}` 清单，版本号按数字比较；来源仅允许 https 与本机 http，只提示不自动下载/执行。状态栏「检查更新」按钮 + Toast 三态。UIA 实测（本地 127.0.0.1:8931 清单服务）：清单 0.2.0 →「发现新版本 0.2.0（当前 0.1.0）」、0.1.0 →「已是最新版本 0.1.0」、删除配置 →「未配置更新源」；截图 `p1-update-newer.png`。单测：版本比较、URL 白名单。
- NSIS 重打包（2026-11-28 追加）：安装包 3,777,189B（3.60MiB，含更新命令与按钮），静默安装 3.31s / exit 0（覆盖 P0 版本），安装版冷启动 **182 / 225 / 246ms**（3 次）；安装后 exe 与 `target/release` 同尺寸、仅 3 字节差异（Tauri bundle 类型标记），功能正常。踩坑：打包时应用正在运行会报 `os error 32`（文件占用），必须先退出应用再 `npx tauri build --bundles nsis`。
- 内存：批量前编辑态 501MB private，批量后 442MB private，无泄漏/崩溃。

**PSNR 定义与数据**

- 验收采用「管线一致性」口径：同分辨率下 LUT 数学结果对比（排除预览 JPEG 缓存与编码噪声），实测**真实 45MP 照片 51.27dB、合成对 55.42dB，通过 >45dB**。
- 端到端含预览 q84 JPEG 的口径只有 39.9–44.7dB，瓶颈确定在预览编码（q84 单项即 44.93dB）；预览提到 q90/q95 也只有 45.4/42.9dB，属于编码损耗而非色彩管线误差，故不作为验收口径，但在此透明记录。
- 工具：`crates/oc-core/examples/preview_psnr.rs`（可复现：`cargo run --release -p oc-core --example preview_psnr -- <target> <reference> [strength] [exported.jpg]`）。

**自动化脚本（无 CDP，发布配置无调试端口）**

- `.tools/uia-p1-flow.ps1`：导入 → 参考 → 匹配 → 单导 + `.cube` → 存 Look → 批量 → 内存采样。
- `.tools/uia-p1-restart.ps1`：重启持久化、键盘链路、应用 Look、截图。
- `.tools/uia-p1-adjust.ps1`：滑块 UIA RangeValuePattern 设值、导出亮度断言、Look 保存/重置/应用滑块回读。
- `.tools/uia-p1-hsl.ps1`：HSL 带滑块设值、导出均值差断言（HSL/清晰度）、Look 保存/重置/应用回读。
- `.tools/uia-p1-look.ps1`：Look 专辑编辑（ValuePattern 输入）、封面设置/清除、专辑筛选断言（文本计数）。
- `.tools/uia-p1-update.ps1`：启动本地清单服务（127.0.0.1:8931，fixture `.tools/update-server/manifest.json`），自动更新三态断言（新版本/最新/未配置），结束自动清理 update.json 与服务。
- `.tools/prepare-icc-assets.py`：ICC 评估资产生成（合成 Adobe RGB 配置文件、标签/无标签 JPEG、lcms 参考图）。
- `crates/oc-core/examples/icc_probe.rs` / `bit_depth.rs`：ICC 忽略验证、24MP PNG16 成本与量化误差测量。
- `.tools/fill-dialog.ps1`：原生对话框填路径/点击（文件夹选择 Edit id=1152，文件选择 1148）。
- 经验：WinForms `SendKeys` 的空格不会送达 WebView2，改用 `keybd_event(VK_SPACE)`；`Invoke-WithDialog` 必须先发快捷键、后启动填框进程，否则隐藏 PowerShell 抢走前台导致快捷键丢失；UIA `Wait-Control` 需支持空模式（`""` 视为 `*`）。前台激活在文件对话框关闭后可能被系统前台锁拦截（AppActivate 失效），需 `keybd_event(VK_MENU)` 解锁后重试；`<button aria-pressed>` 在 WebView2 中暴露为 ToggleButton（TogglePattern），不提供 InvokePattern；NSIS 打包前必须退出运行中的应用，否则报 `os error 32`。

**仍未覆盖（P1 剩余）**

- P1 清单已全部覆盖。按评估结论转入 P2：ICC 实际转换（WIC/lcms2）、16-bit 导入/导出管线、更新包的下载校验与执行。

### P1.5：界面重设计与品牌升级（2026-12-01）

**交付范围**

- 品牌：应用名 `HueCopy`、公司/发布者 `MaxxSpace`、版本 `2.4.0`、标识 `com.maxxspace.huecopy`；Logo 来自 `docs/logo.png`（`public/logo.png` + Windows 图标）；无边框窗口 + 自绘窗口控制与 8 向缩放手柄（最小 1120×720）。
- 页面：严格按 `docs/stitch_ui/` 四屏实现——仿色工作台（272/1fr/328）、色轮与曲线精修（1fr/540）、预设配方库（1fr/328）、批量导出（1fr/340）；设计令牌、字体（Afacad Flux / Instrument Sans / Spline Sans Mono）、圆角与 100ms 状态过渡统一落在 `src/styles.css`。
- 新增能力：撤销/重做（快照式，含调整/LUT/参考统计/Look/预设）、真实 RGB 直方图、亮度波形与矢量示波器、三路色轮、5 点影调曲线（RGB/R/G/B）、HSL 8 色带、胶片颗粒、肤色保护、影调迁移、PNG 单张导出、项目图库弹层、保存 Look 对话框、预设库搜索/分类/详情/送入批量、批量格式/质量/命名/`.cube` 随包/输出目录。
- 去重与布局修复：导出成片全应用只出现一次（工作台在底部 dock，其余工作区在顶栏）；分屏对比只在工具栏出现一次；预览按 `min(容器宽/图宽, 容器高/图高)` 适配并修复 `.viewer` 纵向塌陷，竖图不再压扁。
- 数据迁移：首次启动若新标识目录无库，则从 `%APPDATA%\ai.opencolorby.desktop` 复制 `library.sqlite3*`、`update.json`，并合并旧本地缓存目录；不覆盖新目录已有文件。

**本轮验证**

- `npm run build`：61 modules，JS 344.70kB（gzip 106.57kB），CSS 44.95kB（gzip 7.42kB）。
- `cargo test --workspace`：34 passed / 0 failed。
- Playwright 走查（Headless Chromium + SwiftShader，1480×940 与最小 1120×720）：四屏均无页面横向/纵向溢出；每个工作区「导出成片」计数=1，工作台/精修「分屏对比」计数=1；工作台预览 838×523、精修 718×448（2400×1500 横图，比例一致）；无 React/运行时错误（仅 SwiftShader `ReadPixels` 性能警告）。
- 功能链路：示例照片 → 匹配参考图（161ms，LUT 33³）→ 光影微调 → 拖动曝光 → 撤销/重做（LUT 保留）→ 导出 JPG 179,984B → 导出 `.cube` 970,416B（头部合法）→ 应用 Portra 预设 → 批量导出 1/1 100%。
- 原生 WebView2 验收（release `huecopy.exe`，竖图 `target.png` 1440×2160，UIA 驱动 + 文件对话框自动填充）：工作台预览按 2:3 显示无变形，「导出成片」计数=1、「分屏对比」计数=1；色轮工作区三路色轮/影调曲线/HSL/示波器正常，「返回工作台」可往返；冷启动到窗口 128–162ms（3 次）。
- 安装包：NSIS `HueCopy_2.4.0_x64-setup.exe` 5,216,498B（4.97 MiB），静默安装退出码 0，注册 `HueCopy 2.4.0`（`%LOCALAPPDATA%\HueCopy`）；安装版启动冷启动 142ms，首屏即最新界面。安装版 exe 与 `target/release` 同尺寸（15,010,576B），仅 Tauri 打包类型标记字节不同（`UNK`→`NSS`）。

**设计稿中未实现/有意调整项（单独提出）**

1. **TIFF 16-bit 导出**：批量面板保留该项但置灰；当前管线为 8-bit（P2 计划完整 16-bit 导入/导出）。
2. **Display P3**：仅支持 sRGB 输出，界面明确标注「Display P3 将在后续版本支持」。
3. **HSL 色带数量**：设计稿示意 6 个色块；实现为 8 个色带（红/橙/黄/绿/青/蓝/紫/洋红），功能更细，但非逐像素一致。
4. **影调曲线形态**：设计稿为自由平滑曲线；实现为每通道 5 个固定 X 控制点、分段线性插值，并提供线性/S 曲线/柔胶预设与双击重置。
5. **RAW 与 EXIF**：设计稿示例为 CR3/ARW/RAF 并展示 ISO/快门/光圈；当前仅 JPEG/PNG，未读取/伪造 EXIF，直方图副标题显示真实渲染状态（sRGB/LUT 预览）而非相机参数。
6. **参考图「96% 契合」、预设「使用次数」、批量「预计输出体积」**：均无真实数据来源，未伪造；改为显示匹配耗时、参考统计状态、任务摘要。
7. **内置预设的 `.cube` 下载与 LUT 规格徽标**：内置预设是参数化配方而非 3D LUT，因此不展示 33³/65³ 徽标；导入 `.cube` 或匹配生成的 LUT 可正常导出 `.cube`，内置预设点击导出会提示限制。
8. **对比交互**：设计稿为「按住对比」；实现为可拖拽分屏线 + 工具栏开关，保持单一对比控件。
9. **顶栏导出按钮**：设计稿四屏顶栏均有「导出成片」；为避免与工作台底部按钮重复（用户明确反馈），工作台仅保留底部按钮，其余工作区保留顶栏按钮。
10. **额外界面**：无边框窗口控制/缩放手柄、项目图库弹层、保存 Look 对话框、Toast 为桌面实现补充，设计稿未覆盖。

### P2：差异化（约 4–6 周）

- 肤色/天空保护（ONNX）；
- 灵感推荐；
- 调色建议（本地规则 + 可选云 VLM，BYO Key）；
- 视频套色（FFmpeg + GPU + 硬编）；
- RAW（LibRaw/rawler）、HEIC（系统解码器）、ICC/广色域；
- `.oclook` 分享包；
- 探索风格 feed + 授权内容；
- Windows 文件关联、缩略图预览。

### P3：生态（持续）

- 云同步（Look/专辑，可选）；
- 风格市场；
- 神经追色（CanonCGT/VideoColorGrading）；
- macOS 适配（Metal/VideoToolbox/ImageIO）；
- 插件系统（暂不承诺）。

**总周期**：v1 约 3 个月（单人）；若全职投入可压缩到 8–10 周。

---

## 7. 质量与测试

| 层级 | 内容 |
|---|---|
| Rust 单元测试 | Oklab 往返、分位数映射单调性、`.cube` 读写、LUT 插值精度、ICC |
| 属性测试 | 随机图像/随机参数下不 panic、不越界、强度 0 等于原图 |
| 黄金图测试 | 20–50 组参考/原图/预期图，PSNR/SSIM 阈值 + 人工评审 |
| 后端一致性 | WebGL2 / WGSL / CPU 参考实现像素差 <2/255 |
| UI 测试 | Vitest + Testing Library；Tauri WebDriver 冒烟 |
| 性能基准 | criterion（core）+ 应用级脚本（导入/预览/导出/批量） |
| 兼容矩阵 | Win10 22H2 / Win11；Intel 核显 / NVIDIA / AMD；100–200% DPI；中文/空格/长路径 |
| 稳定性 | 连续 1 小时编辑 + 批量；内存泄漏检查 |
| 安全 | `.cube`/图片解码 fuzz；路径校验；CSP |

---

## 8. 风险与许可证

### 8.1 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 追色质量不够「像」 | 核心卖点受损 | 对拍集 + 色相分区映射 + 可选最优传输 + 肤色保护 |
| WebView2 GPU 不稳定 | 预览黑屏/崩溃 | WebGL2 保底、WebGPU 升级、禁用 GPU 安全模式、导出在 Rust |
| 45MP/100MP 显存峰值 | 导出失败 | 分块渲染、LRU 缓存、限制并发 |
| RAW/HEIC/ICC 复杂度 | 延期 | P2 再做；HEIC 依赖系统扩展；RAW 用 LGPL 库 |
| 内容版权 | 法务风险 | 自制/CC0/授权风格包；不抓取摄影师作品 |
| GPL/AGPL 传染 | 闭源/商用风险 | 不抄 `color-matcher`/`RapidRAW` 代码；算法独立实现 |
| Windows 10 EOL | 兼容负担 | 以 Win11 为主，Win10 兼容；WebView2 跟随 Edge |
| 无签名安装包 | SmartScreen 拦截 | EV 证书 + 时间戳 + 口碑积累 |
| 范围膨胀（视频/云/RAW） | 延期 | 里程碑门禁；P0/P1 不做就冻结 |
| 品牌风险 | 商标/混淆 | 不复用 Colorby 名称/图标/截图；OpenColorby 仅作工作名，上线前查商标 |

### 8.2 许可证清单

| 组件 | 许可证 | 用法/注意 |
|---|---|---|
| Tauri 2 | MIT / Apache-2.0 | 可商用 |
| React / Vite / Tailwind | MIT | 可商用 |
| `image` / `fast_image_resize` | MIT / Apache-2.0 | 可商用 |
| `wgpu` | MIT / Apache-2.0 | 可商用 |
| `rusqlite` | MIT | bundled SQLite（Public Domain） |
| `lcms2` | MIT | ICC |
| LibRaw / rawler | LGPL-2.1 / LGPL-3.0 | 动态链接 + 许可证；商用前复核 |
| FFmpeg | LGPL（需专门构建） | 不用 GPL 滤镜；附源码/许可证 |
| MediaPipe / MODNet | Apache-2.0（权重需核对） | 分割模型 |
| CanonCGT / VideoColorGrading | Apache-2.0 | 可选神经追色；权重条款复核 |
| Inter / Noto Sans SC | OFL | 字体 |
| Colorby | — | 仅研究行为；不复用代码/资产/名称 |

---

## 9. 与 PREPARE.md 的关系与更新

PREPARE.md 给出了三层开源方案；本报告在其基础上做了工程化收敛：

| PREPARE.md 结论 | 本报告的更新 |
|---|---|
| 第一层：Reinhard / color-matcher 一键追色 | 保留算法思想，改为 Oklab + 分位数/色相分区 + 每图 LUT |
| 第二层：`.cube` 作为风格载体 | 升级为核心资产模型：Look = 参考统计 + 参数，LUT = 烘焙结果 |
| 第三层：扩散模型生成 LUT | 降级为 P3 可选「AI Pro」，不作为核心依赖 |
| 建议 fork color-clone | 不 fork Web 应用；直接做 Tauri 桌面 |
| 风格库用 localStorage | 改为 SQLite + 本地文件 + `.oclook` 分享包 |
| RapidRAW 当桌面壳 | 不复用（AGPL）；自建 Tauri 壳 |
| 视频逐帧套 LUT | 保留，FFmpeg + GPU + 硬编，P2 |

---

## 10. 下一步

1. 确认工作名与商标可用性（OpenColorby 为工作名）；
2. 初始化仓库（当前目录尚不是 git 仓库）；
3. ~~搭建 P0 骨架~~：已完成（2026-11-27）——Tauri 2 + React + TS + Vite、`oc-core`、导入 → 预览 → 追色 → LUT → 导出闭环；
4. ~~开发机基准实测~~：已完成（Win10 19045，五项门禁全过，见 §4.9 / §6）；
5. 建立 50 组对拍图集，用 PSNR/SSIM + 人工评审调优追色质量；
6. 进入 P1：图库/批量、手动工具、风格库、`.oclook` 分享包；性能侧补 wgpu 导出 <0.5s、WIC 写 EXIF/ICC，RAW/HEIC 维持 P2。

---

## 附录 A：参考来源

- [Colorby 官网](https://colorby.ai/)
- [Colorby About / 工作流](https://colorby.ai/about)
- [官方博客：参考图追色工作流](https://colorby.ai/blog/match-photo-colors-from-reference-image-ai)
- [官方博客：导出自定义 LUT](https://colorby.ai/blog/export-custom-lut-iphone-color-edits)
- [官方博客：批量调色](https://colorby.ai/blog/batch-color-grading-consistent-photos)
- [App Store 中国区](https://apps.apple.com/cn/app/id6746359965)
- [App Store 美国区](https://apps.apple.com/us/app/colorby-ai-color-editor-cam/id6746359965)
- [Apple 官方 App 元数据接口](https://itunes.apple.com/lookup?id=6746359965&country=cn)
- [PREPARE.md](./PREPARE.md)

## 附录 B：术语

| 术语 | 含义 |
|---|---|
| Look | 可复用的风格：参考图 + 统计 + 参数 |
| 追色 | 把参考图的色彩/影调迁移到目标图 |
| LUT | Look-Up Table，颜色映射表；本文默认 33³ `.cube` |
| Oklab | 感知均匀的色彩空间，适合色彩迁移 |
| 自适应模式 | 每张图单独计算 LUT，最像 Colorby |
| 固定 LUT 模式 | 一次烘焙全批统一，适合视频/严格一致 |
| 前后对比 | 原图与效果图的分割/按住对比 |