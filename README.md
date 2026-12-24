# MayCAD 铝型材加工标注、开料与组装工具（v2.0.0）

[English](./README_EN.md)

基于 MayCAD `.scene` 文件的铝型材框架 **3D 加工工艺标注**、**四面展开开料加工单**、**物理约束驱动的半成品《组装说明书》** 与 **独立可扩展《安装说明书库》**。

- **线上访问**：https://maycad-machining-tool.pages.dev/
- **安装说明书库**：https://maycad-machining-tool.pages.dev/guide.html
- **100% 纯前端静态运行 + PWA 离线可用**：零后端依赖，支持桌面/手机安装为独立应用，断网亦可离线打开核心功能。
- **隐私安全**：所有 `.scene` 图纸与 `.mctool` 工程文件均在本地浏览器内存处理，绝不上传至任何服务器。
- **零海外 CDN 依赖**：`Three.js`、`OrbitControls`、`SheetJS (xlsx)` 已全部本地化至 `frontend/vendor/`，离线可用、国内秒开。

---

## 核心功能（v2.0.0）

- **全系列型材解析与物理防呆**
  - 支持 `2020 / 2040 / 3030 / 3060 / 4040 / 4080` 等多系列铝型材，自动过滤面板/钢丝网（`PANL_*`）、门框薄压条（`PROF_FR_*`）、槽盖、合页、门锁等非结构型材件。
  - 多系列混用严格隔离（下料、加工分组、五金规格互不合并）；矩形多槽型材按实际槽心拆分为独立孔位节点。
  - 纯几何端-侧连接检测（接触容差 `0.5mm`），禁止隔空、禁止隔铝材穿孔，单端面唯一去重。
- **3D 交互式工艺标注**
  - 三种核心工艺：**长螺丝沉头孔（`A`）**（蓝，杯头内六角 3D 造型）、**短螺丝通孔弹扣（`B`）**（橙，半圆头 + 扣件 3D 造型）、**口哨连接件（`C1` 单面 / `C2` 双面）**（绿，立体圆环并支持 `A+C / B+D` 与单/双面切换）。
  - 十字/内嵌汇合位自动检测遮挡并启用局部 X-Ray 透视。
  - MayCAD 鼠标操作习惯（右键旋转 / 滚轮缩放 / 中键平移 / 左键选中与画笔连续标注），支持撤销/恢复（`Ctrl+Z` / `Ctrl+Y`）与手动补孔。
- **专属单文件工程格式 `.mctool`**
  - 将原始 `.scene`（无损保留 UTF-8 BOM 与 LF/CRLF 换行符）与全部标注、补孔、组装设置、BOM 扩展打包为单个 `.mctool` 文件，彻底告别双文件管理。
  - 兼容历史 `v2.0.0-beta.6 ~ beta.10` 保存的 `.mctool` 工程文件；支持 **`外发脱敏`**（去除客户名、日期及内部备用量）。
  - **`导出原始 .scene`**：字节级无损还原下载，可直接回流桌面版 MayCAD 继续修改。
  - **`改图同步（保留标注）`**：在 MayCAD 改图后导入新 `.scene`，基于型材几何指纹自动保留未变动位置的标注、标记改动型材关联节点供复核、清理失效结构并输出直观同步报告。
- **A4 开料与加工单（四面展开视图 + 智能孔距标注）**
  - 整张 A4 采用**单张自包含纯矢量 SVG** 渲染，支持 `cm / mm` 切换、多规格严格分组小计、左下角自动嵌入纯白底 3D 立体图。
  - 多面打孔件按 `A / B / C / D` 物理面竖直展开并附 `左端视 ↻` 截面翻向小标；严守**零丢标**与**就近端正负孔距**规则（正=距左端，负=距右端），多层阶梯防重叠、动态高度精确分页。
  - 一键导出 **A4 打印/PDF**、**高清 PNG（2.5×）** 与 **Excel (`.xlsx`)**。
- **物理约束驱动的半成品组装引擎 & 乐高/宜家式《组装说明书》**
  - 严格遵循物理装配顺序：**`B` 短螺丝 → `A` 长螺丝**、**`A` 长螺丝 → `C1/C2` 口哨**（单向顺序不误报死锁），并按母材系列精确区分口哨螺母：**`30` 系（`3030/3060`）后置螺母槽口卡入（免端头预埋）**，**`20 / 40` 系预埋螺母（封端前须留敞口滑入）**。
  - 自动剥离封口侧框与中层桥接件，将复杂多格架拆解为**独立半成品（`subassembly`）**与**总装合拢（`merge`）**：零空步、零悬空、零兜底爆仓，合拢步骤**仅列首次新增散件（零重复计数）**。
  - 独立子装视角紧凑居中构图、双层矢量标注（圆形件号 + 圆角工艺徽标 `[A]/[B]/[C1]/[C2]`），封面底部按需生成离线矢量二维码直达实拍工艺演示视频。
  - **纯铝材交付红线**：与《开料加工单》件号 100% 同步，严禁包含五金数量表、客户名、日期、订单号、套数、价格、备注。
- **独立可扩展《安装说明书库》（`guide.html`）**
  - 顶栏与移动端菜单新增 **`说明书库`** 入口（新标签页打开，不打断当前 3D 画布与标注）。
  - 双模式单页（目录检索 + 分类筛选 / 详情播放 + 可滚动切换栏），内置 `A / B / C1 / C2` 4 段轻量实拍演示视频（合计 ~216 KB，按需加载不拖慢 PWA 预缓存），支持一键复制线上正式分享链接（兼容微信 WebView）。
  - 后续新增任何配件（如角码、合页、脚轮等），只需将 `.mp4` 放入 `frontend/assets/guides/` 并在 `frontend/core/guide_catalog.js` 的 `GUIDE_CATALOG` 追加 1 个对象即可自动生效。
- **客户组装尺寸标识图**
  - 独立纯框架白底视角，自由旋转调整角度，支持 **`直标长度 / 序号对照`**、`cm / mm` 与 `微 / 小 / 中 / 大` 标签大小，提供预览、复制图片、下载 PNG 与横向打印/导出 PDF。
- **便捷本地工作流**
  - 支持按钮打开（`打开工程 (.mctool)` / `打开文件`）或直接拖拽 `.mctool` / `.scene` 至视口；浏览器 `localStorage` 自动缓存最近 10 条打开记录（支持刷新自动恢复原始源文本、旧缓存补源兜底保标注）。

---

## 路线图（Roadmap）

- **Phase 1（已完成）**：物理约束 DAG 组装引擎与 3D 分步预演。
- **Phase 2（已完成，v2.0.0）**：独立半成品《组装说明书》、实拍工艺视频与《安装说明书库》、四面展开加工简图、`.mctool` 单文件工程与改图同步。
- **Phase 3（规划中 / 暂缓）**：3D 爆炸飞入动画与动图/视频导出。

---

## 安装与本地运行

### 1. 环境说明（免安装依赖）
本项目为 **100% 纯前端静态应用**：**无需 `npm install`、无需 `pip install`、无需配置数据库或后端**，只需任意本地静态文件服务器托管 `frontend/` 目录即可。

> **注意**：请**不要**直接双击打开 `frontend/index.html`（`file://` 协议会被浏览器 CORS 策略拦截 ES Modules）。

### 2. 获取代码
```bash
git clone https://github.com/chuchin1122/maycad-machining-tool.git
cd maycad-machining-tool
```
或直接下载仓库 ZIP 压缩包并解压到本地。

### 3. 本地启动（任选一种）
- **Windows 一键启动（推荐）**：双击根目录 **`preview.bat`**，自动启动本地静态服务并打开浏览器。
- **Python 启动**：
  ```bash
  python -m http.server -d frontend 8251
  ```
- **Node.js 启动**：
  ```bash
  npx serve frontend -p 8251
  ```
- **VS Code 启动**：安装 `Live Server` 插件，右键 `frontend/index.html` 选择 **`Open with Live Server`**。

### 4. 访问地址与常见问题
- 浏览器访问：**`http://127.0.0.1:8251`**（VS Code Live Server 会自动打开其分配的地址）。
- 说明书库本地访问：**`http://127.0.0.1:8251/guide.html`**（复制链接与二维码会自动指向线上正式域名 `https://maycad-machining-tool.pages.dev/guide.html`）。
- 若提示端口 `8251` 已被占用，将命令或 `preview.bat` 中的 `8251` 改为其他端口（如 `8252`）即可。

---

## 静态托管部署

支持直接托管至 **Cloudflare Pages**、**腾讯云 EdgeOne Pages** 或 **GitHub Pages**：

- **构建命令（Build Command）**：留空（无需构建）
- **发布/输出目录（Output Directory）**：`frontend`

---

## 目录结构

```text
maycad-machining-tool/
├── .gitignore
├── preview.bat                # Windows 一键本地预览脚本
├── README.md
├── README_EN.md
└── frontend/
    ├── index.html             # 主应用入口（v2.0.0，本地 importmap）
    ├── guide.html             # 独立可扩展《安装说明书库》（目录 + 详情播放）
    ├── style.css              # 界面、移动端底部菜单与 @media print 打印样式
    ├── manifest.json          # PWA 清单
    ├── sw.js                  # Service Worker 离线缓存（.mp4 按需加载不预缓存）
    ├── app.js                 # 3D 视图、标注画笔、.mctool 工程与组装预演
    ├── sheet_renderer.js      # 四面展开纯矢量 A4 开料加工单 SVG 渲染与动态分页
    ├── manual_renderer.js     # 极简《组装说明书》A4 SVG 渲染（独立半成品 + 二维码）
    ├── assets/guides/         # 实拍连接工艺演示视频（A/B/C1/C2 .mp4 + 说明）
    ├── core/
    │   ├── constants.js       # 坐标系、四面编号与几何容差常量
    │   ├── rules.js           # 内联工艺规则与默认五金配置
    │   ├── scene_parser.js    # MayCAD .scene 解析器（DOMParser + JSON）
    │   ├── joint_detector.js  # 纯几何连接节点识别与多槽独立拆孔
    │   ├── compiler.js        # 四面归类、SO(3) 刚体归一化、就近端正负孔距与件号总表
    │   ├── assembly_engine.js # 物理约束 DAG、30/20·40 口哨分系与半成品规划引擎
    │   ├── project_bundle.js  # .mctool 单文件容器、无损 BOM/换行、指纹与改图同步迁移
    │   ├── guide_catalog.js   # 《安装说明书库》唯一配置数据源（扩展新配件入口）
    │   ├── qrcode_svg.js      # 零依赖离线纯矢量 QR Code SVG 编码器（ECC M）
    │   └── excel_exporter.js  # 纯前端 Excel (.xlsx) 导出
    ├── icons/                 # PWA 应用图标（192×192 / 512×512）
    ├── samples/               # 5 个内置演示样本（2020/3030/4040 及混搭）
    └── vendor/                # 本地化依赖（Three.js / OrbitControls / SheetJS）
```
