---
name: MayCAD 铝型材加工标注工具
status: draft (extracted from source, read-only scan of frontend/)
sources:
  - frontend/style.css        # 主应用唯一样式表（1892 行，:root 仅 10 个变量）
  - frontend/index.html       # 主应用结构（工具栏 / 画笔栏 / 视口 / 检查器 / 7 个弹窗 / 移动端 sheet）
  - frontend/guide.html       # 说明书库独立页（内联 <style>，独立 :root）
  - frontend/app.js           # 运行时 innerHTML 模板 + Canvas 标注绘制
  - frontend/manual_renderer.js / sheet_renderer.js  # 打印/导出 SVG（白底纸面配色，不属于 UI 主题）
colors:
  # —— 主应用（style.css :root，已定义）——
  background: '#1e2228'            # --bg
  surface: '#252a32'               # --panel-bg：工具栏 / 检查器 / 弹窗卡片
  surface-container-low: '#1c2128' # 画笔栏
  surface-container: '#1f242b'     # stat-card / list-item / mach-item（近似 #1f242c 下拉菜单）
  surface-container-high: '#2f3640'# 输入框 / 按钮默认底
  surface-container-highest: '#3b4452' # 按钮 hover
  surface-sunken: '#14181e'        # 分段控件槽
  outline: '#363d48'               # --border
  outline-strong: '#475569'
  on-surface: '#e6ebf2'            # --text
  on-surface-variant: '#9aa5b4'    # --muted
  on-surface-soft: '#cbd5e1'
  on-surface-strong: '#f1f5f9'
  primary: '#2563eb'               # --accent
  primary-hover: '#1d4ed8'         # --accent-hover
  on-primary: '#ffffff'
  primary-light: '#3b82f6'         # 硬编码：边框 / 下划线 / 激活条（未入变量）
  primary-soft-text: '#93c5fd'     # 硬编码：链接 / 数值 / outline 按钮文字
  primary-container-text: '#dbeafe'
  toggle-active: '#38bdf8'         # toggle-btn 激活（天青，独立于 primary）
  success: '#22c55e'               # --ok
  warning: '#f59e0b'               # --warn
  error: '#ef4444'                 # --err
  explode-accent: '#d97706'        # 整架爆炸模式 / 说明书徽章
  export-green: '#059669'          # 导出视频 / 内空尺寸
  sub-assembly: '#6366f1'          # 子装配 pill
  merge: '#14b8a6'                 # 合并 pill
  viewport-canvas: '#edf1f6'       # 3D 视口底色（与 app.js:187 scene.background 0xedf1f6 强绑定）
  paper: '#ffffff'                 # 导出/预览纸面
  preview-host: '#334155'          # 加工单/说明书预览托盘
  # —— 已被引用但从未定义的变量（见 §7 冲突清单）——
  undefined-bg-panel: 'var(--bg-panel) → 未定义'
  undefined-text-muted: 'var(--text-muted) → 未定义'
  # —— 说明书库 guide.html 独立 :root（Tailwind slate 体系）——
  guide-background: '#0f172a'
  guide-surface: '#1e293b'
  guide-surface-hover: '#263449'
  guide-outline: '#334155'
  guide-on-surface: '#f8fafc'
  guide-muted: '#94a3b8'
  guide-primary: '#3b82f6'
typography:
  ui-body:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif'
    fontSize: 13px
    fontWeight: '400'
  ui-control:
    fontSize: 12px
    lineHeight: '1.2'
  ui-caption:
    fontSize: 11px
  ui-micro:
    fontSize: 10px
  section-title:
    fontSize: 11px
    fontWeight: '600'
    textTransform: uppercase
    letterSpacing: 0.04em
  card-title:
    fontSize: 12.5px
    fontWeight: '600'
  stat-number:
    fontSize: 15px
    fontWeight: '700'
  mono:
    fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace'
    fontSize: 11px
  guide-display:
    fontFamily: "'Microsoft YaHei', 'PingFang SC', 'SimHei', -apple-system, sans-serif"
    fontSize: 22px
    fontWeight: '800'
  canvas-label:
    fontFamily: "'Microsoft YaHei', 'SimHei', sans-serif"
    fontWeight: '700'
    note: 'app.js Canvas ctx.font 动态字号，属重构禁区'
rounded:
  xs: 3px
  sm: 4px
  DEFAULT: 5px     # 按钮 / 输入框 / 列表项
  md: 6px          # 卡片 / 下拉 / 提示条
  lg: 8px          # 弹窗 / step-card / 移动端按钮
  xl: 12px         # preview-bar / 移动端抽屉
  2xl: 14px        # 移动端 sheet / guide 卡片
  full: 999px      # badge / 胶囊 / 分段控件 / toast
spacing:
  unit: 2px        # 实际为非网格化的 2/3/4/5/6/7/8/9/10/12/14/16/18 混用
  control-padding: '5px 9px'
  panel-padding: '10px 12px'
  modal-padding: '14px 16px'
elevation:
  dropdown: '0 10px 28px rgba(0,0,0,0.45)'
  floating-bar: '0 8px 24px rgba(0,0,0,0.30)'
  preview-bar: '0 8px 28px rgba(0,0,0,0.40)'
  paper: '0 8px 28px rgba(0,0,0,0.35)'
  mobile-drawer: '0 -8px 28px rgba(0,0,0,0.45)'
  mobile-sheet: '0 -10px 32px rgba(0,0,0,0.55)'
---

# Design System: MayCAD 铝型材加工标注工具

> **草稿状态**：本文件由源码只读扫描生成（无构建、无渲染、未调用任何 Stitch MCP / 云端接口）。所有数值均可追溯到 `frontend/style.css`、`index.html`、`guide.html`、`app.js` 的对应行。确认后方可进入单视图样式修改。

## 0. 已定稿硬约束（2026-12-25 用户确认）

> [!IMPORTANT]
> 以下 4 条为全局红线，所有后续切片必须遵守。

1. **全局唯一中性色阶（方向 A 定稿）**：主应用采用三层工业暗灰阶梯——凹槽底板 `#12151a`、主面板 `#1a1e25`、浮起控件/卡片 `#232933`（悬停 `#2c3442`），统一精密描边 `rgba(255, 255, 255, 0.08)`（悬停 `0.16`），主/次/弱文字 `#edf2f7 / #9aa5b4 / #6c7788`；取代所有混用的 Tailwind Slate 灰（`#0f172a / #1e293b / #334155 …`）。主按钮填充统一 `#2563eb`（hover `#1d4ed8`）；暗底上的文字链接、边框高亮、键盘焦点环使用 `#3b82f6` 或 `#60a5fa` 以保证可读性。（注：`guide.html` 在切片 1B 对齐的是早期 `#1e2228 / #252a32 / #363d48`，如需与方向 A 三层暗灰完全一致可后续单行微调 `:root`。）
2. **离线零 CDN 红线**：严禁引入 Google Fonts 或任何外部 CSS / 图标 / 字体 CDN；主应用本地内嵌开源可变字体 **Noto Sans SC** 精简子集 `frontend/vendor/fonts/NotoSansSC-VF-subset.woff2`（`wght 400–700`，**`976.0 KB`** / `999,464 bytes`，覆盖 18 个前端源码文件全部字符 + ASCII + 中文标点 + GB2312 一级 3,755 常用简体汉字，共 **4,196 字符**，`font-display: swap`），生僻字兜底栈为 `"Noto Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`（Windows 兜底优先 `Microsoft YaHei UI`；原生表单控件 `button / input / select / textarea` 强制 `font-family: inherit`），等宽 `ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`。
3. **业务语义色锁定**：保留 `A / B / C1 / C2` 工艺色（`core/rules.js`、`core/guide_catalog.js`）、数据驱动的节点 / 引导强调色（`accentColor`、`color-dot` 等内联注入色）、`#previewBar` 整架爆炸激活态琥珀色 `#d97706`，以及录制 / 取消的红色态（`#dc2626` 系）。
4. **执行边界**：样式美化阶段不改动 `app.js` / `core/assembly_animator.js` / `core/gif_encoder.js` / `core/project_bundle.js` / `sheet_renderer.js` / `samples/` / `sw.js` 与任何导出逻辑。

### 切片进度
| 切片 | 范围 | 状态 |
|:--|:--|:--|
| 1A | `style.css :root` 补 `--text-muted` / `--bg-panel` 别名（修复 §7.1） | 已合入方向 A |
| 1B | `guide.html` 对齐主应用暗灰令牌 + 移动端友好布局 + `:focus-visible` | 已发布 (`fa8cdde`) |
| 方向 A | `style.css` 全量增量精修 + 桌面两档工效比例（`1440px` 兜底 / `>=1800px` 宽屏） | 已发布 (`fa8cdde`) |
| 主题切换 | 浅色（默认）↔ 深色一键切换（`maycad-theme` 持久化 / 防闪烁 / 多标签同步 / `guide.html` 联动 / PWA 标题栏同色） | 已完成，待验收 |

### 浅色主题令牌与切换规范（`html[data-theme="light"]`）
- **持久化与同步**：`localStorage` 键名 `maycad-theme`（`'light'` 默认 / `'dark'`），读写包 `try/catch`；未存储或不为 `'dark'` 时默认应用浅色主题；`<head>` 顶部内联脚本防 FOUC 并同步唯一 `<meta name="theme-color">`（浅 `#f4f6f9`；深色主应用 `#1a1e25` / `guide.html` `#1e2228`）；`manifest.json` 同步 `theme_color` / `background_color` 为 `#f4f6f9`；监听 `window.storage` 事件实现多标签自动同步。
- **三层浅灰白阶梯**：凹槽/输入/表头 `#e6ebf1` → 面板/顶栏/侧栏/弹窗 `#f4f6f9` → 浮起控件/卡片 `#ffffff`（悬停 `#f1f5f9`，高位 `#e8edf3`），描边 `rgba(15, 23, 42, 0.10)`（悬停 `0.20`），文字 `#0f172a / #1e293b / #475569 / #64748b`。
- **交互与锁定项**：主按钮维持 `#2563eb` 白字；普通激活态改为 `rgba(37,99,235,0.10)` 底 + `#2563eb` 边 + `#1d4ed8` 字；`:focus-visible` 用 `#2563eb`；`.viewport #edf1f6`、`A/B/C1/C2` 工艺色、爆炸琥珀 `#d97706`、录制红态 `#dc2626` 及 `@media print` 保持锁定不变。
- **规则位置**：浅色覆写块必须位于 `style.css` 的 `@media print` 之前；`index.html` 与 `guide.html` 按钮内置太阳/月亮双内联 SVG，由 CSS 切换显隐，零外部 CDN。
- **PWA WCO 标题栏融合、视口暗灰 HUD 分段条与底部状态栏**：`manifest.json` 声明 `display: "standalone"` + `display_override: ["window-controls-overlay", "standalone"]`（不支持环境自动回退 `standalone`），应用与任务栏标题精简为 `MayCAD 加工标注`（`guide.html` 为 `MayCAD 说明书库`）。`style.css`（位于 `@media print` 之前）与 `guide.html` 在 `@media (display-mode: window-controls-overlay)` 内通过 `env(titlebar-area-x/y/width/height)` 避让系统窗口控件（Windows 右上 / macOS 左上），顶部栏空白处设 `app-region: drag`，全部按钮/下拉/输入框/链接/主题按钮设 `app-region: no-drag`；6 项业务功能按钮（`订单与配件 / 开料加工单 / 尺寸标识图 / 组装预演 / 组装说明书 / 说明书库`）全部平铺外露，3 个 3D 视图按钮（`重置视角 / 半透明 / 节点: 显示`）下沉至 `.viewport` **方正 CAD HUD 分段条** `.viewport-controls`（常驻画布左下角 `bottom: 12px; left: 12px; z-index: 15; border-radius: 6px; padding: 3px; gap: 2px;`，`4px` 圆角 `24px` 高扁平按钮 + `#btnResetView` 右侧 `1px` 分隔线；深色主题维持 `rgba(28,34,44,0.84)` 暗石板磨砂 + `rgba(255,255,255,0.18)` 激活块 + `#34d399` 发光指示灯，浅色主题切为 `rgba(255,255,255,0.90)` 白色磨砂 + `rgba(15,23,42,0.08)` 冷灰激活块 + `#10b981` 翡翠绿指示灯，彻底区别于上方蓝色圆药丸画笔栏；开启/关闭 `assembly-bar` 时不发生跳动；`>=1800px` 为 `26px / 12px`；`<=768px` 与打印隐藏）；桌面端 `.toolbar` 锁定 `flex-wrap: nowrap;`，所有按钮与 `#themeToggleBtn`（`margin-left: auto`）均设 `flex-shrink: 0`，仅 `#recentDropdown` 作为弹性缓冲位（常规 `flex: 0 1 210px; min-width: 110px`，中窄屏/WCO 收至 `flex: 0 1 145–170px; min-width: 96px`），严禁给 `.toolbar` 加 `overflow: hidden`；中窄屏与 WCO 下渐进隐藏 `.badge` 与 `.brand-sub`，确保 `1280px` WCO 严格单行不折行；状态提示 `#statusText` 与快捷键提示 `.hint-bar` 常驻底部 `<footer class="app-statusbar">`（`28px` / `>=1800px` 为 `30px`），`#statusText` 在全部桌面宽度（`>=769px`）常驻完整展示并同步全文 `title`（`<=1080px` 隐藏 `.hint-bar`；`<=768px` 与打印隐藏整个 `.app-statusbar`）；`<=768px` 同步保护 `.mobile-topbar`。
- **主顶栏按钮层级规范**：取消 `#btnSheetModal`（开料加工单）常驻实心蓝 Primary，使其与其余 5 项平级业务按钮保持一致中性工具层级（`border-radius: 6px`，`150ms ease` 五态过渡，浅色白底细边微投影 `#ffffff / #f1f5f9 / #e2e8f0`，深色面板细边提亮）；顶栏中蓝色严格收敛为「打开文件」轻蓝描边入口与 `.mode-btn.active` 当前模式激活态；弹窗内主确认按钮（如「打印 / 导出 PDF」）继续保留实心 `#2563eb` Primary。
- **弹窗右上角关闭按钮规范**：全站弹窗（`.modal-header`）与移动端底部弹层（`.sheet-header`）统一采用 `32px × 32px`、`border-radius: 6px` 的内联 SVG `×` 图标按钮 `.modal-close-btn`（带 `aria-label="关闭"` 与 `title="关闭"`），置于工具组右侧时保留 `10px` 间距与 `1px` 细竖分隔线；浅色主题 `border: rgba(15,23,42,0.12)` + `#475569`（悬停淡红 `#dc2626`），深色主题 `border: rgba(255,255,255,0.14)` + `#cbd5e1`（悬停淡红 `#fca5a5`）。
- **发版版本号同步约定**：当前版本 **`v2.4.0`**；每次递增 `frontend/sw.js` 的 `CACHE_NAME` 时，同步更新 `frontend/index.html` 中桌面/移动端两处 `.badge` 版本徽标（`core/project_bundle.js` 的 `MCTOOL_APP_VERSION` 仅在涉及工程格式变更或大版本发版时同步）。
- **v2.4.0 视觉与交互规范补充**：
  - **自动标注非阻塞预览面板（`.auto-ann-panel`）**：悬浮于 `.viewport` 左侧，支持深/浅双主题与实时旋转 3D 预览；画笔栏新增 `.brush-divider`、`.brush-auto-btn` 与显性 `.brush-auto-undo` 按钮；多成品模式默认聚焦成品 1 并开启「淡化其他成品」聚光灯（当前成品保持中性石墨色 CAD 边框，避免与蓝色长螺丝 `A` 撞色，其余成品淡化至 `0.12` 幽灵态）；默认等轴测与「重置视角」统一采用正面朝右前方视角。
  - **迭代边界**：`方案 D · 双端 C2` 的精准化准入过滤留作后续 `v2.4.1` 迭代。
- **v2.3.0 视觉与出图规范补充**：
  - **组装预演与订单弹窗**：多成品模式下按 `.asm-group-divider` / `.asm-step-pill` 分组展示（末尾附独立「全部成品全景总览」步），预警采用 `<details class="warn-group">` 折叠清洗并在有更优方向时提供 `.axis-suggest-bar` 一键切换；订单日期配备内联 SVG 日历按钮与「今天 / 明天」快捷胶囊，自定义配件表取消 0 数量行降透改用 `.bom-row-active` 浅蓝底高亮与「未计入」空态。
  - **《开料与加工单》与《组装说明书》**：加工单抬头「N 套」移除蓝框，与日期统一为深色纯文字；说明书多成品步骤卡顶栏第二行去框化避免双胶囊叠压，右栏「涉及工艺（首页扫码看演示）」直出 `[徽标] + 工艺简称` 双列排布适配 PDF/纸质打印，抓拍统一接入 `fitCameraToBox3()` 8 角点透视精确拟合零裁切。

## 1. Visual Theme & Atmosphere

MayCAD 是一个**深色、工程向、信息高密度**的桌面级 CAD 辅助工具。外壳采用偏冷的炭灰蓝（`#1e2228` 底 / `#252a32` 面板），中央却刻意保留一块**明亮的雾灰蓝 3D 视口**（`#edf1f6`），让铝型材模型像放在灯箱上一样被"托起"——这是全站最重要的视觉对比关系：暗色框架只负责收纳工具，亮色视口承载内容。

整体密度极高：基础字号 13px、控件字号 12px、大量 10–11.5px 的辅助信息，内边距多为 4–10px，几乎没有装饰性留白。交互语言以"钴蓝主操作 + 半透明蓝描边次操作 + 胶囊分段控件"为核心，再用琥珀（爆炸/警告）、翡翠绿（导出/内空）、红（冲突/删除）这些功能色对工程状态做强编码。说明书库 `guide.html` 是一个独立的移动优先页面，使用更深的 Tailwind slate 底色、更大的圆角（9–14px）和更大的字号，气质更"消费级"，与主工具存在明显的风格分叉。

## 2. Color Palette & Roles

### Primary Foundation（主应用中性色）
| 名称 | 值 | 来源 | 角色 |
|:--|:--|:--|:--|
| **Graphite Night（石墨夜）** | `#1e2228` | `--bg` | 应用底色 |
| **Slate Panel（板岩面板）** | `#252a32` | `--panel-bg` | 工具栏 / 检查器 / 弹窗卡片 |
| **Brush Rail（画笔轨）** | `#1c2128` | 硬编码 | 画笔栏底 |
| **Card Well（卡片井）** | `#1f242b` ≈ `#1f242c` | 硬编码 ×5 | stat / list / mach 卡片、下拉菜单 |
| **Control Fill（控件填充）** | `#2f3640` | 硬编码 ×6 | 按钮 / 输入框 / 移动端按钮 |
| **Control Hover** | `#3b4452`（另有 `#37404e`、`#2c333e`、`#2d3748`、`#263040` 近似值） | 硬编码 | hover 态 |
| **Segment Trough（分段槽）** | `#14181e` | 硬编码 ×2 | 分段控件底槽 |
| **Hairline（细线）** | `#363d48` | `--border` | 全局边框 |
| **Lamp-box Canvas（灯箱视口）** | `#edf1f6` | `.viewport` + `app.js:187` | 3D 视口背景（**禁区**） |

### Accent & Interactive
| 名称 | 值 | 角色 |
|:--|:--|:--|
| **Cobalt Command（钴蓝指令）** | `#2563eb` / hover `#1d4ed8` | `--accent`：`.btn-primary`、分段激活、复选框、画笔激活 |
| **Signal Blue（信号蓝）** | `#3b82f6`（硬编码 ≈20 处） | 标签页下划线、激活卡片左侧条、chip 激活边框、BOM 标题竖条 |
| **Sky Link（天际链接）** | `#93c5fd` | `.btn-link`、数值、outline 按钮文字 |
| **Ice Text（冰蓝文字）** | `#dbeafe` / `#bfdbfe` | 激活态文字 |
| **Cyan Toggle（青色开关）** | `#38bdf8` | `.toggle-btn.active`（半透明 / 节点显示） |
| **Amber Explode（琥珀爆炸）** | `#d97706` / `#f59e0b` / `#fde68a` | 整架爆炸模式、爆炸滑块、说明书视频徽章 |
| **Emerald Export（翡翠导出）** | `#059669` / `#a7f3d0` | 导出视频按钮、内空尺寸分段 |
| **Indigo Sub / Teal Merge** | `#6366f1` / `#14b8a6` | 子装配 / 合并步骤 pill |

### Typography & Text Hierarchy
- **Primary Text** `#e6ebf2`（`--text`），实际大量硬编码为 Tailwind 的 `#e2e8f0` / `#f1f5f9` / `#f8fafc`
- **Secondary Text** `#cbd5e1`（硬编码 ≈15 处）
- **Muted Text** `#9aa5b4`（`--muted`），另有硬编码 `#94a3b8`、`#64748b`

### Functional States
- **OK** `#22c55e` → 浅色 `#86efac` / `#34d399`
- **Warn** `#f59e0b` → 浅色 `#fcd34d` / `#fbbf24`
- **Error / Conflict** `#ef4444`（`#dc2626` 录制/擦除）→ 浅色 `#fca5a5` / `#fecaca` / `#f87171`
- 统一模式：`rgba(color, 0.14–0.25)` 底 + `rgba(color, 0.4–0.55)` 边 + 浅色字（`.tag-*`、`.conflict-item`、`.step-card.has-cycle`）

## 3. Typography Rules

### Hierarchy & Weights
- **字体栈（3 套，未统一）**
  1. 主应用 UI：`-apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif`
  2. 说明书库：`'Microsoft YaHei', 'PingFang SC', 'SimHei', -apple-system, sans-serif`
  3. Canvas 标注/导出：`'Microsoft YaHei', 'SimHei', sans-serif`（`app.js` 动态 `ctx.font`）
  4. 等宽：`ui-monospace, SFMono-Regular, (Menlo,) Consolas, monospace`（两处略有差异）
- **字阶（实际出现 13 档）**：9.5 / 10 / 10.5 / 11 / 11.5 / 12 / 12.5 / 13 / 13.5 / 14 / 15 / 18 / 22 px
- **权重**：400 正文、500 tag/表头、600 激活与标题（最常用）、700 数值/步骤徽章、800 guide 标题与迁移统计

### Spacing Principles
- `.kv-title` 是唯一使用 `uppercase + 0.04em` 字距的分区标题
- 行高：控件 `1.2`，提示/描述 `1.4–1.55`
- 数值类使用 `font-variant-numeric: tabular-nums`（BOM 合计、爆炸百分比）

## 4. Component Stylings

### Buttons
- **基础 `.btn`**：`#2f3640` 底、`1px #363d48` 边、5px 圆角、`5px 9px` 内距、12px 字；disabled `opacity .45`
- **`.btn-primary`**：钴蓝实底白字 600
- **`.btn-accent-outline`**：`rgba(37,99,235,.16)` 底 + `#3b82f6` 边 + `#93c5fd` 字（"打开文件"）
- **`.btn-guide-link`**：slate 半透明底（"说明书库"）
- **`.btn-danger`**、**`.btn-link`**、**`.btn-block`**
- **激活态（6 套并存）**：`.toggle-btn.active`（青 + 圆点）/ `.mode-btn.active`（蓝半透明）/ `.btn.active`（蓝 .25）/ `.brush-btn.active`（钴蓝实底胶囊）/ `.seg-btn.active`（钴蓝实底）/ `.tab-btn.active`（下划线）
- 预演栏导出按钮：`.preview-export-btn`（绿）、`.preview-explode-btn`（琥珀）、`.preview-explode-gif-btn`（蓝），`.recording` 统一变红
- 过渡：主应用按钮**无 transition**；仅 step-card / bom-check / 移动端抽屉有 0.12–0.24s 过渡（guide.html 按钮有 0.14s + `scale(.97)`）

### Cards & Containers
- **stat-card / list-item / mach-item**：`#1f242b` 底、细边、5–6px 圆角、6–8px 内距，扁平无阴影
- **step-card**：8px 圆角、`rgba(255,255,255,.025)` 底；激活时蓝边 + `inset 3px 0 0 #3b82f6` 左侧条
- **bom-section-card**：8px 圆角 + 标题左侧 3px 蓝竖条
- **tip-banner**：蓝 .14 底、6px 圆角
- **空态**：主应用仅 `.muted` 文本（"暂无侧面加工"、"当前筛选下无节点"）与 `.dd-empty`、`.bom-cell-empty`；guide.html 有完整 `.empty-state`（虚线框 14px 圆角 36px 内距）

### Navigation
- **顶部工具栏 `.toolbar`**：单行 flex-wrap，`6px 12px` 内距，`.toolbar-group` + 18px 竖分隔线，右侧 `status-text` 自动推开
- **画笔栏 `.brush-bar`**：胶囊按钮组 + 右侧提示
- **视口浮条**：`.assembly-bar`（顶部居中胶囊，尺寸标识图）、`.preview-bar`（底部居中 12px 圆角毛玻璃卡，分步组装 / 整架爆炸双标签）
- **检查器 `.inspector`**：右侧 350px；内含 `.tab-bar` 下划线标签页
- **移动端（≤768px）**：隐藏工具栏/画笔栏 → 48px `.mobile-topbar` + 底部抽屉检查器（`translateY(calc(100% - 48px))`）+ `.mobile-brush-fab` + `.sheet-overlay` 底部 sheet

### Inputs & Forms
- `select / input[number|text]` 与 `.btn` 共用一条规则（同底同边同圆角）
- **无 focus 样式**（主应用未定义 `:focus` / `:focus-visible`）；guide.html 搜索框有 `border-color: accent`
- 自定义复选框 `.bom-check`（17px、4px 圆角、钴蓝勾选 SVG）
- 滑块使用 `accent-color`（蓝 / 爆炸琥珀）

### Modals
- `.modal-backdrop`（`rgba(0,0,0,.6)`，z 50）+ `.modal-card`（680px / 8px 圆角 / 无阴影）
- 尺寸变体：`.modal-compact` 460 / `.modal-card` 680 / `.modal-wide` 880 / `.modal-sheet` 900 / `.guide-video-card` 560
- 7 个弹窗：订单与配件、开料加工单、组装说明书、安装视频、保存工程、改图同步、标识图预览
- 弹窗内部分区：`.modal-header` / `.modal-body` / `.modal-footer`，预览托盘 `#334155` + 白纸 `paper` 阴影

### Domain-Specific Components
- **分段控件**：`.assembly-seg` 与 `.preview-seg` 规则完全重复；`.axis-seg` 为 6px 方角另一套
- **步骤徽章** `.step-badge`（20px 圆）、**步骤类型 pill**（sub/merge）、**五金 chip** `.step-hw-chip`
- **爆炸值胶囊** `.preview-explode-val`（琥珀，点击归零）
- **迁移报告** `.mig-stat-card` / `.mig-detail-box`（使用 `#0f172a` slate 深底）

## 5. Layout Principles

### Grid & Structure
- 全屏应用壳：`.app-shell`（100vh flex column）→ toolbar / brush-bar / `.main-area`（viewport flex:1 + inspector 350px）
- 无 max-width 容器；guide.html 为 960px（详情 600px）居中
- 网格用法：`summary-grid` 3 列、`form-grid` 2 列、`bom-order-grid` 4 列不等分、`bom-override-grid` auto-fill 180px

### Whitespace Strategy
- 非网格化间距：2 / 3 / 4 / 5 / 6 / 7 / 8 / 9 / 10 / 12 / 14 / 16 / 18 px 混用，最高频为 **4 / 6 / 8 / 10**
- 面板 `10px 12px`，弹窗 `14px 16px`，浮条 `6–8px 12px`

### Alignment & Visual Balance
- 视口浮层全部水平居中（assembly-bar 顶部 / preview-bar 底部 / toast 底部），hint-bar 左下

### Responsive Behavior & Touch
- **桌面优先**，单断点 `max-width: 768px`（三处 `@media` 块分散在 1106 / 1861 行）+ `@media print`
- 移动端触控目标：36px 图标按钮、44–46px sheet 按钮、48px 顶栏/抽屉头
- 使用 `dvh` 与 `env(safe-area-inset-bottom)`

### Z-index 层级（实测，未令牌化）
| z | 元素 |
|:--|:--|
| 2 | 移动端 sticky 弹窗头/尾 |
| 5 | hint-bar |
| 8 | assembly-label-canvas（标注画布） |
| 15 | hover-tooltip |
| 16 | assembly-bar |
| 20 | drop-overlay |
| 25 | preview-bar |
| 30 | mobile-brush-fab |
| 35 / 40 | drawer-backdrop / inspector 抽屉 |
| 50 | modal-backdrop |
| 60 | dropdown-menu |
| 90 | sheet-overlay |
| 120 | toast-banner |
| 1200 | guide-video-backdrop |

> 注意：dropdown(60) 高于 modal(50)，toast(120) 低于 guide-video(1200)——层级是"补丁式"增长的。

## 6. Design System Notes for Stitch Generation

### Language to Use
"深色工程工作台、炭灰蓝外壳、亮雾灰灯箱视口、高密度 12–13px 控件、钴蓝主操作、半透明描边次操作、胶囊分段控件、扁平卡片细线分隔、琥珀/翡翠/红作为工程状态编码"。

### Color References
Graphite Night `#1e2228` · Slate Panel `#252a32` · Hairline `#363d48` · Cobalt Command `#2563eb` · Signal Blue `#3b82f6` · Sky Link `#93c5fd` · Lamp-box Canvas `#edf1f6` · Amber Explode `#d97706` · Emerald Export `#059669` · Error `#ef4444`

### Component Prompts
1. "一个深色 CAD 工具的右侧检查器：350px 宽，石墨板岩底，顶部下划线标签页，内部为 3 列小统计卡与细线分隔的键值行，等宽数值右对齐。"
2. "视口底部居中的毛玻璃浮动控制卡：12px 圆角，顶部是'分步组装 / 整架爆炸'胶囊分段切换，下方为上一步/播放/下一步按钮与蓝色进度滑块，爆炸模式切换为琥珀色强调。"
3. "紧凑型深色弹窗：460px，8px 圆角，标题栏 + 堆叠表单字段 + 右对齐操作按钮行，主按钮钴蓝实底。"

### Incremental Iteration
每次只改一个视图，先在本文件登记要引入的令牌，再落地到 CSS；不改动任何 Canvas 绘制与导出路径。

---

## 7. 样式冲突与硬编码重灾区清单

### 7.1 未定义 CSS 变量（实际 Bug 级）
| 变量 | 引用次数 | 位置示例 | 后果 |
|:--|:--|:--|:--|
| `var(--text-muted)` | 10 | `.modal-footer-hint`、`.bom-table th`、`.bom-order-grid label`、`.step-card-meta`、`.modal-desc`、`.mig-stat-lbl`、`.sheet-group-title`、`.bom-mobile-lbl` 等 | 回退为继承色，"弱化文字"实际未弱化 |
| `var(--bg-panel)` | 3 | `.modal-footer`、移动端 `.mobile-topbar`、移动端 sticky `.modal-header` | 背景透明；移动端 sticky 弹窗头滚动时内容透出 |

→ 推测为 `--muted` / `--panel-bg` 的命名漂移。修复方式：在 `:root` 增加别名，**不要**全局替换。

### 7.2 两套中性色体系并存
- 主体系：`#1e2228 / #252a32 / #363d48`（自定义冷灰）
- Tailwind slate 体系：`#0f172a / #1e293b / #334155 / #475569 / #64748b / #94a3b8 / #cbd5e1 / #e2e8f0 / #f8fafc`
  - 出现在：guide.html 全页、`.mig-*`、`.manual-qr-notice`、`.guide-video-*`、`.guide-tab-btn`、`.preview-host`、`.step-badge`、大量文字色
- `--text #e6ebf2` 与硬编码 `#e2e8f0` 混用；`--muted #9aa5b4` 与 `#94a3b8` 混用

### 7.3 主色分裂
- 主应用 `--accent = #2563eb`，guide.html `--accent = #3b82f6`
- 主应用内 `#3b82f6` 硬编码约 20 处，`#60a5fa` 约 6 处，均未入变量
- `rgba(59,130,246,α)` 与 `rgba(37,99,235,α)` 两种蓝色半透明底混用（α 取值 .08/.12/.14/.16/.18/.20/.22/.25/.28/.36）

### 7.4 规模统计
- `style.css`：hex 硬编码 **193 行**、`rgba()` **97 行**，`:root` 仅 **10 个**变量
- `!important`：`.sheet-action-primary`（4 处）、`.field-input`（2 处）、`.list-item-conflict`、移动端 `.bom-table td`、所有 `.hidden`
- 重复规则：`.assembly-seg` ≡ `.preview-seg`；`.btn-accent-outline` ≈ `.sheet-action-accent`；hover 灰色 5 个近似值
- 圆角 8 档 + guide 额外 7 / 9 / 10px；字号 13 档；z-index 15 档

### 7.5 内联样式重灾区
- **app.js**（运行时模板）：`1757–1764`（口哨孔 flex）、`1922`、`2026`、`2065`（冲突数颜色 `#fca5a5/#86efac`）、`2211`、`2249–2250`、`3070 / 3079`（`#fbbf24` / `#34d399`）、`5983–5984`、`6051`、`6389 / 6414`（视频 tab 动态色）；`color-dot` 动态背景（560 / 584 / 1733 / 2019）属**数据驱动色，保留**
- **index.html**：`321`（`.modal-actions-row` 内距）
- **guide.html**：`457 / 480 / 488` 布局内联；`640 / 642 / 714 / 750` 为 `accentColor` 数据驱动色（保留）

### 7.6 缺失项
- 无 `:focus-visible` 样式（键盘可达性缺失）
- 主应用按钮无 transition，与 guide.html 交互手感不一致
- 主应用无统一空态组件
- `.modal-card` 无阴影，与 dropdown / preview-bar 的强阴影层级不协调

---

## 8. 重构禁区（本阶段严禁修改）

> [!CAUTION]
> 以下区域的样式与几何直接参与 3D 渲染、像素级导出或坐标计算，任何改动都可能导致导出图错位、标注漂移或文件数据损坏。

| 禁区 | 涉及代码 | 原因 |
|:--|:--|:--|
| **3D 画布视口** | `.viewport`、`.viewport canvas`、`app.js:187 scene.background = 0xedf1f6`、`resize()`（3273）、OrbitControls | 视口尺寸由 `resize()` 驱动渲染器/相机宽高比；背景色 CSS 与 Three.js 双写，必须同步 |
| **标注画布与定位** | `.assembly-label-canvas`（inset:0 / z 8）、`computeProjectedLabels`（3367）、`drawCad*`（3456–3755）、`drawAssemblyLabelsOnCtx`（3756）、`renderAssemblyOverlay`（3819） | 2D 画布与 WebGL 画布 1:1 叠加，任何 padding/border/transform 都会让标注偏移 |
| **图例与预演标注** | `drawStepProcessLegendPill`（5326）、`drawPreviewCalloutsOnCtx`（5381）、`renderPreviewCalloutOverlay`、`drawVideoHudOverlay`（5505）、`assembly_animator.js` 的 `layoutCalloutBadges2D` | 字号/位置在 Canvas 内硬编码并参与导出 |
| **导出逻辑** | `captureCleanFrameSnapshot`、`renderAssemblyCompositeCanvas`、`downloadAssemblyPngDirect`、`exportExplodedPng / Gif`、`startVideoRecording` 等、`core/gif_encoder.js`、`sheet_renderer.js`、`manual_renderer.js` | 纸面色（`#ffffff` 等 ~150 处 SVG/Canvas 色值）是打印规范，不属于 UI 主题 |
| **打印** | `@page`、`@media print`、`.print-mount` | A4 210×297mm 精确分页 |
| **数据格式** | `.mctool` / `.scene` 解析与 `project_bundle.js`、`scene_parser.js`、`compiler.js`、`rules.js`（工艺颜色定义） | 工艺色为数据语义，非装饰色 |
| **视口浮条的几何** | `.assembly-bar` / `.preview-bar` 的 `position/top/bottom/transform/z-index` | 与视频 HUD、标注避让区域关联；只允许改颜色/字体/圆角 |

---

## 9. 后续单视图美化建议顺序

> 原则：**先外围、后核心；先令牌、后组件；每步可独立回滚**。每个阶段只动一个视图，完成后人工比对导出 PNG / 加工单 / 说明书无变化。

| 阶段 | 范围 | 主要动作 | 风险 |
|:--|:--|:--|:--|
| **0. 令牌底座**（1A 已补别名） | `style.css :root` | 补别名 `--text-muted: var(--muted)`、`--bg-panel: var(--panel-bg)`；新增 `--accent-light #3b82f6`、`--text-soft #cbd5e1`、`--surface-2 #1f242b`、`--control #2f3640`、`--radius-*`、`--z-*`（仅定义，不替换） | 极低（修复 7.1 Bug） |
| **1. 说明书库页** | `guide.html` | 与主应用令牌对齐或明确声明为独立皮肤；收敛内联布局样式 | 低（独立页面） |
| **2. 弹窗体系** | `.modal-*`、保存工程 / 改图同步 / 视频弹窗、`.mig-*` | 统一头/体/尾、补卡片阴影、统一 slate→主中性色、补 `:focus-visible` | 低（不碰预览托盘内的 SVG） |
| **3. 订单与配件 / BOM** | `.bom-*`、`renderBomModal` 模板内联样式 | 内联 `style=` 迁移为类；表格/卡片配色令牌化 | 中低 |
| **4. 检查器列表与空态** | `.inspector`、`.list-item`、`.stat-card`、`.kv-*`、`.step-card` | 引入统一 `.empty-state`；统一激活态（蓝边 + 左侧条） | 中（`renderInspector` / `renderPreviewInspector` 模板） |
| **5. 下拉 / Toast / 移动端 sheet** | `.dropdown-*`、`.toast-banner`、`.sheet-*` | 去除 `!important`、合并重复按钮规则 | 中 |
| **6. 视口浮条（仅皮肤）** | `.assembly-bar`、`.preview-bar`、分段控件 | 合并 `.assembly-seg/.preview-seg`；只改色/字/圆角，**不改定位** | 中高 |
| **7. 主工具栏与画笔栏** | `.toolbar`、`.brush-bar`、6 套激活态 | 收敛激活态语义（开关 / 模式 / 选中 三类）；最后进行 | 高（高频入口 + 移动端联动） |

---

*生成方式：`stitch::extract-design-md` 源码模式，只读扫描。按用户要求输出至仓库根目录 `DESIGN.md`（而非技能默认的 `.stitch/DESIGN.md`）。*
