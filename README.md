<div align="center">
  <img src="docs/logo.png" width="112" alt="HueCopy logo" />
  <h1>HueCopy</h1>
  <p><strong>本地参考图追色工作室</strong> · Reference-driven color grading, fully offline</p>

  <p>
    <img src="https://img.shields.io/badge/Windows-10%2F11-0078D4?logo=windows11&logoColor=white" alt="Windows" />
    <img src="https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white" alt="Tauri 2" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/Rust-stable-000000?logo=rust&logoColor=white" alt="Rust" />
    <img src="https://img.shields.io/badge/version-v0.0.2-blue" alt="Version v0.0.2" />
    <img src="https://img.shields.io/badge/license-MIT-3DA639" alt="MIT" />
  </p>
</div>

> 版本号以 `package.json` 的 `version` 为唯一来源：Vite 通过 `__APP_VERSION__`
> 注入前端界面，`npm run sync:version` 同步到 Tauri 配置、Cargo workspace、上方
> 徽章与两个 lockfile，`npm run check:parity` 校验全仓版本一致。

HueCopy（仓库名 OpenColorby）是一款 Windows 桌面调色工具：从一张参考图提取色彩风格，实时预览并继续精修，最后把同一套配方批量应用到整组照片。所有计算都在本机完成，照片不会上传。

追色不是简单的滤镜叠加：它在 Oklab 空间统计参考图与目标图，生成 33³ 3D LUT，导出时保留原始分辨率并嵌入 ICC 色彩配置。

## 界面预览

![HueCopy 界面预览](docs/preview.png)

仿色工作台（Windows 11）：左侧「参考图色彩 DNA」、六个常用参考预设与「最近打开」照片历史，中间分屏对比预览与缩放控件，右侧 AI 调色建议、RGB 直方图与配方参数面板。

## 功能

### 仿色工作台

- 参考图匹配：亮度分位数 PCHIP 映射、a/b 均值与方差匹配、色相扇区迁移、高光/阴影冷暖修正、中性色保护
- WebGL2 实时预览，33³ LUT 三线性采样，强度可连续混合
- 分屏对比：拖拽分割线，或按住 `Space` 快速查看原图
- 手动微调：曝光、白平衡、对比度、高光/阴影、色温/色调、饱和度/自然饱和度、清晰度、胶片颗粒、影调
- 肤色保护、影调迁移、撤销/重做（含 LUT 与调色快照）

### 色轮与曲线精修

- 三路色轮（Lift / Gamma / Gain）
- 每通道 5 控制点的 PCHIP 平滑影调曲线（主 / R / G / B），控制点之间单调不过冲
- HSL 8 色带：红、橙、黄、绿、青、蓝、紫、洋红
- RGB 直方图、亮度波形、矢量示波器
- 线性 / S 曲线 / 柔胶预设，双击曲线重置

### 预设配方库

- SQLite 本地 Look 库，支持相册、搜索、重命名、设置封面、删除
- 保存当前 Look、一键应用到新照片、直接送入批量导出
- 导入 / 导出 `.cube` LUT；参数化配方可即时烘焙为 33³ LUT 再导出
- 项目图库：文件夹批量导入（单次最多 500 张）、360px 缩略图磁盘缓存、方向键切换
- **最近打开**（左栏底部）：每次打开照片或导入文件夹都会累积为历史记录，按路径去重、最多保留 24 张，写入本机 `localStorage` 并跨重启恢复；点击缩略图一键切回，可清空。失效路径会在读取失败时自动移除

### 批量导出

- 三种模式：自适应匹配（逐张计算 LUT）、固定 LUT、纯调色参数
- 输出格式：JPG / PNG / TIFF；JPEG 质量可调，TIFF 可写 16-bit 容器
- 命名模板（默认 `{name}_HueCopy`）、重名自动追加序号、自定义输出目录
- 导出前预估输出体积，显示进度并支持取消
- 可将当前固定 LUT 一并写成 `.cube` 随包输出
- 导出使用原图全分辨率，预览分辨率不影响成品

## 色彩管理与文件格式

| 能力 | 说明 |
|---|---|
| 工作色彩空间 | 解码后统一到 sRGB；Display P3 输出时转换并嵌入 P3 ICC |
| 源 ICC | 读取源文件 ICC 并转换到 sRGB 工作空间 |
| 输出 ICC | PNG / JPEG / TIFF 均写入目标 ICC（sRGB 或 Display P3） |
| EXIF | 读取相机、镜头、拍摄时间、ISO、光圈、快门、焦距，并应用方向标记 |
| 输入格式 | JPEG、PNG、WebP、TIFF（8/16-bit）；HEIC / HEIF / RAW（DNG、CR2、CR3、NEF、ARW、RAF、ORF、RW2）通过 Windows 编解码器解码 |
| 输出格式 | JPG、PNG、TIFF（16-bit 为容器，不改变 8-bit 调色管线）、`.cube` |

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面壳 | Tauri 2（无边框窗口、自绘控件、NSIS 安装包） |
| 前端 | React 19、TypeScript 5.9、Vite 7、WebGL2 / GLSL |
| 图像核心 | Rust：`image`、`moxcms`（ICC）、`kamadak-exif`、`rayon` |
| 平台能力 | Windows Imaging Component（HEIC/RAW 解码）、WebView2 |
| 本地数据 | SQLite（`rusqlite`，bundled） |

## 架构

```
React + WebGL2 预览                 Rust / Tauri
┌──────────────────────┐   invoke   ┌─────────────────────────────┐
│ 参数面板 / 曲线 / 色轮 │ ─────────> │ commands：导入、匹配、导出     │
│ LUT 3D 纹理 + 着色器   │ <───────── │ oc-core：统计 / 调整 / LUT    │
│ 直方图 / 波形 / 矢量   │  base64    │ image_io：ICC / EXIF / 编解码 │
└──────────────────────┘   预览图     │ batch：批量导出与进度事件      │
                                     │ SQLite：Look / 相册 / 图库     │
                                     └─────────────────────────────┘
```

- 预览在 WebView 内用 GPU 完成，避免 4K 帧经 IPC 传输
- 导出在 Rust 侧用 `rayon` 全分辨率逐像素应用，与预览共享同一套参数与 LUT
- `oc-core` 不依赖 Tauri，可独立测试；平台相关代码（WIC）按 `cfg(windows)` 隔离

## 目录结构

```
.
├─ src/                        # React 前端
│  ├─ App.tsx / AppShell.tsx   # 薄入口与视图外壳
│  ├─ state/                   # useAppController、editorReducer、Context
│  ├─ features/
│  │  ├─ studio/               # 仿色工作台
│  │  ├─ color/                # 色轮与曲线精修
│  │  ├─ library/              # 预设配方库
│  │  └─ batch/                # 批量导出
│  ├─ components/              # Viewer、CurveEditor、ColorWheel、Scopes、响应式抽屉等
│  ├─ gpu/                     # WebGL2 预览渲染器、GLSL 与共享管线契约
│  ├─ lib/                     # Tauri API、后端适配器、演示模式、预设与 LUT 工具
│  └─ styles.css               # 设计令牌、响应式与高对比度样式
├─ crates/oc-core/src/         # 纯 Rust 图像核心
│  ├─ adjust.rs                # 调色管线与曲线插值
│  ├─ color.rs                 # Oklab / sRGB 转换
│  ├─ stats.rs                 # 参考图统计
│  ├─ lut.rs                   # .cube 读写与 LUT 采样
│  ├─ image_io.rs              # 编解码、ICC、EXIF、尺寸预估
│  ├─ export.rs                # 全分辨率导出与编码
│  └─ wic_decode.rs            # Windows HEIC/RAW 解码
├─ src-tauri/src/              # Tauri 命令、SQLite 图库、批量任务、更新
├─ scripts/                    # parity 校验、版本同步、图标子集化、E2E 冒烟
├─ tests/                      # Vitest 单元测试
├─ .github/workflows/          # CI：lint / 单测 / parity / 构建 / E2E / cargo test
├─ docs/                       # 调研报告、设计系统与四屏设计稿
└─ samples/                    # 开发样例与验收产物
```

## 快速开始

### 环境要求

- Windows 10 / 11（Windows 优先；核心库为跨平台 Rust）
- Node.js 20.19+ 或 22.12+（Vite 7）
- Rust stable（MSVC 或 GNU 工具链）与 Tauri 2 构建依赖；WebView2 运行时
- 使用 GNU 工具链时还需 MinGW-w64（提供 `gcc`、`windres`、`dlltool`），安装方法见 [Windows：下载与配置 MinGW-w64](#windows下载与配置-mingw-w64)

### 开发

```bash
npm install
npm run tauri dev        # 原生窗口开发
```

启动时窗口默认 1280×800，并按当前显示器的**工作区**（排除任务栏）钳制尺寸、
精确居中：小屏或高 DPI 下不会出现底边被任务栏遮挡的情况。`center: true` 作为
显示器信息不可用时的后备；这段逻辑在 `src-tauri/src/lib.rs` 的
`center_main_window_in_work_area`，由 `startup_window_rect` 的单元测试覆盖。

仅调试界面时可直接启动浏览器演示模式（使用内置示例图，系统能力降级）：

```bash
npm run dev
```

### 构建安装包

```bash
npm run tauri build
```

生成的 NSIS 安装包位于 `target/release/bundle/nsis/`。

### 测试与检查

```bash
npm run lint             # ESLint（TypeScript flat config）
npm run format           # Prettier 全仓格式化
npm run format:check     # 只检查格式、不写入
npm run test             # Vitest 单测：共享契约、grain 黄金样本、格式化工具等
npm run check:parity     # GLSL / Rust / TS 管线与架构防回归校验
npm run build            # TypeScript 类型检查 + 前端生产构建
npm run test:e2e         # Playwright 冒烟（需先 build）
npm run test:csp         # Tauri dev CSP 黑屏回归测试（自行启动 Vite dev）
cargo test --workspace   # oc-core 与 src-tauri 单元测试
```

`npm run test:e2e` 会自行启动 Vite preview，验证图标字体、缩放、响应式抽屉与
`forced-colors`。浏览器优先读取 `CHROME_PATH`，其次使用系统 Edge / Chrome；也可先执行
`npx playwright install chromium` 使用 Playwright 自带浏览器。

`npm run test:csp` 会启动真实的 Vite dev server，并把 `app.security.devCsp` 像 Tauri
一样注入到 HTML，确认 React 能正常挂载。这个测试用于防止「黑屏」回归：Vite 的 React
Refresh preamble 是内联脚本，若把不含 `'unsafe-inline'` 的生产 `csp` 注入 dev，该脚本会被
拦下并抛出 `@vitejs/plugin-react can't detect preamble`，React 完全不挂载、窗口全黑。
因此 `tauri.conf.json` 必须为 dev 单独配置 `devCsp`，而生产 `csp` 保持严格。
`CSP_STRICT=1 npm run test:csp` 可主动复现该故障（预期失败）。

GitHub Actions（`.github/workflows/ci.yml`）在每次 push / PR 依次运行 lint、单测、
parity、构建与 E2E 冒烟，并对 `oc-core` 执行 `cargo test`。

### 图标字体子集化

界面只引用 `material-symbols-outlined.woff2`（约 6 KiB，原 TTF 约 953 KiB），由
`scripts/subset-icons.py` 生成：脚本扫描前端源码里的图标名，解析 GSUB 连字表，
只保留实际用到的字形，并校验不存在无法解析的图标名（否则浏览器会退化成显示文字）。
清单与体积记录在 `src/assets/fonts/icon-subset.json`。新增图标后重新生成：

```bash
python -m pip install fonttools brotli
npm run subset:icons
```

### Windows：下载与配置 MinGW-w64

仅当 Rust 使用 GNU 工具链时需要（`rustup show` 显示 `stable-x86_64-pc-windows-gnu`）。`gcc` 负责链接，`windres` 编译 Windows 图标/版本资源，`dlltool` 生成 Windows 导入库。

#### 方式一：MSYS2（推荐，便于更新）

1. 安装 MSYS2（也可从 <https://www.msys2.org/> 下载安装包）：

```powershell
winget install -e --id MSYS2.MSYS2
```

2. 打开「MSYS2 UCRT64」终端，安装工具链：

```bash
pacman -Syu
pacman -S --needed mingw-w64-ucrt-x86_64-toolchain
```

若 `pacman -Syu` 提示关闭终端，重新打开「MSYS2 UCRT64」后再执行第二条命令。

3. 把 `C:\msys64\ucrt64\bin` 加入用户 `Path`（见下方配置方法）。

#### 方式二：独立压缩包（无需 MSYS2）

1. 从 WinLibs 下载 GCC + MinGW-w64 的 UCRT 压缩包：<https://winlibs.com/>
2. 解压到固定目录，例如 `C:\mingw64`（路径不要含空格或中文）。
3. 把 `C:\mingw64\bin` 加入用户 `Path`。

#### 配置 PATH

图形界面：设置 → 系统 → 系统信息 → 高级系统设置 → 环境变量 → 用户变量 `Path` → 新建上述 `bin` 路径。

也可以用 PowerShell 做用户级持久配置（把 `$mingw` 换成实际路径）：

```powershell
$mingw = 'C:\msys64\ucrt64\bin'   # 独立压缩包则改为 'C:\mingw64\bin'
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($userPath -notlike "*$mingw*") {
  [Environment]::SetEnvironmentVariable('Path', "$($userPath.TrimEnd(';'));$mingw", 'User')
}
```

**关闭并重新打开终端**，确认工具可被找到：

```powershell
gcc --version
windres --version
dlltool --version
```

验证通过后再运行 `npm run tauri dev` 或 `npm run tauri build`。

### 常见问题

**构建报 `NotAttempted("windres")`，或测试提示找不到 `dlltool`**

说明 MinGW-w64 的 binutils 不在 `PATH`。按 [Windows：下载与配置 MinGW-w64](#windows下载与配置-mingw-w64) 安装并配置后重新打开终端；临时生效可在当前终端执行：

```powershell
$env:Path += ';C:\path\to\mingw64\bin'
```

构建时若出现 `.rsrc merge failure: multiple non-default manifests`，这是 GNU 工具链合并 Tauri 资源段的已知告警，不影响产物；`npm run tauri build` 仍会正常生成安装包。

## 快捷键

| 快捷键 | 操作 |
|---|---|
| `Space` | 按住查看原图对比 |
| `M` | 匹配当前参考图 |
| `A` | 应用当前 Look |
| `C` | 进入色轮与曲线精修（也可点击第 4 个标签） |
| `G` | 打开项目图库 |
| `←` / `→` | 切换图库中的照片 |
| `[` / `]` | 强度 -5% / +5% |
| `Ctrl+O` | 打开照片 |
| `Ctrl+Shift+O` | 导入照片文件夹 |
| `Ctrl+S` | 保存当前 Look |
| `Ctrl+E` | 导出成片 |
| `Ctrl+Z` / `Ctrl+Shift+Z` | 撤销 / 重做 |
| `Esc` | 从精修返回工作台 |
| `?` | 打开 / 关闭快捷键帮助 |

色轮与曲线精修现在是 header 的第 4 个标签，工作区内也有「返回工作台」按钮。
按 `?` 或从「更多操作」菜单可随时打开应用内的快捷键帮助面板；
面板数据与 `src/lib/shortcuts.ts` 保持同步，由 `npm run check:parity` 校验。

## 已知限制

- TIFF 16-bit 是「16-bit 容器 + 8-bit 调色管线」，不提供真正的 16-bit 处理精度
- HEIC / RAW 解码依赖系统已安装的 Windows 相机编解码器，失败时会给出明确提示；源 ICC 未校验时按 sRGB 处理
- 视频套色、HDR、云同步、`.oclook` 分享包尚未实现
- 当前发布目标为 Windows（NSIS），macOS 适配在规划中

## 文档

- [可行性、技术设计与路线图](docs/REPORT.md)
- [项目实施准备](docs/PREPARE.md)
- [设计系统与四屏设计稿](docs/stitch_ui/huecopy_design_system.md)

## 许可证

MIT © 2026 MaxxSpace
