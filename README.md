# MayCAD 铝型材加工标注与开料工具

[English](./README_EN.md)

基于 MayCAD `.scene` 文件的铝型材框架 **3D 加工工艺标注**、**一页式开料加工单**与**客户组装尺寸标识图**工具。

- **100% 纯前端静态运行**：零后端依赖，浏览器原生解析 XML/JSON 并完成几何计算与导出。
- **隐私安全**：所有 `.scene` 图纸、`.project.json` 工程文件均在本地浏览器内存处理，不上传任何服务器。
- **零海外 CDN 依赖**：`Three.js`、`OrbitControls`、`SheetJS (xlsx)` 已全部本地化至 `frontend/vendor/`，离线可用、国内秒开。

---

## 核心功能

- **全系列型材解析与物理防呆**
  - 支持 `2020 / 3030 / 4040` 等多系列铝型材，自动过滤钢丝网/亚克力面板（`PANL_*`）、门框薄压条（`PROF_FR_*`）、槽盖、合页、门锁等非结构型材件。
  - 多系列混用严格隔离（下料、加工分组、五金规格互不合并）；单一系列时保持简洁排版。
  - 纯几何端-侧连接检测（接触容差 `0.5mm`），禁止隔空、禁止隔铝材穿孔（防“穿糖葫芦”），单端面唯一去重。
- **3D 交互式工艺标注**
  - 支持三种工艺：**沉头孔长螺丝**（蓝，杯头内六角 3D 造型）、**通孔短螺丝 + 弹性扣件**（橙，半圆头 + 扣件 3D 造型）、**双面口哨孔 + 连接件**（绿，成对立体圆环并支持 `A+C / B+D` 一键旋转切换）。
  - 十字/内嵌汇合位自动检测遮挡并启用局部 X-Ray 透视。
  - MayCAD 鼠标操作习惯（右键旋转 / 滚轮缩放 / 中键平移 / 左键选中与画笔连续标注），支持撤销/重做（`Ctrl+Z` / `Ctrl+Y`）、手动补孔、以及 `.project.json` 时间戳防重命名保存。
- **A4 开料与加工单（PDF / PNG / Excel）**
  - 整张 A4 采用**单张自包含纯矢量 SVG** 渲染，支持 `cm / mm` 一键切换，左下角自动嵌入无标注纯白底 3D 立体图。
  - 复杂订单自动紧凑排布 / 多页 A4 续页（无空白尾页）。
  - 一键导出 **A4 打印/PDF**、**高清 PNG（2.5×）** 与 **Excel (`.xlsx`：开料汇总 / 五金配件 / 加工明细)**。
- **客户组装尺寸标识图**
  - 独立纯框架白底视角，自由旋转调整角度，支持 **`直标长度 / 序号对照`**、`cm / mm` 与 `小 / 中 / 大` 标签尺寸切换。
  - 实时 2D 投影防重叠徽章与引线，一键导出高清组装图 PNG。
- **便捷本地工作流**
  - 支持按钮打开或直接拖拽 `.scene` / `.project.json` 至视口。
  - 浏览器 `localStorage` 自动缓存**最近 10 条**打开记录（支持单条删除与一键清空）。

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
- 若提示端口 `8251` 已被占用，将命令或 `preview.bat` 中的 `8251` 改为其他端口（如 `8252`）即可。

---

## 静态托管部署

支持直接托管至 **腾讯云 EdgeOne Pages**、**Cloudflare Pages** 或 **GitHub Pages**：

- **构建命令（Build Command）**：留空（无需构建）
- **发布/输出目录（Output Directory）**：`frontend`

---

## 目录结构

```text
maycad-machining-tool/
├── .gitignore
├── preview.bat            # Windows 一键本地预览脚本
├── README.md
├── README_EN.md
└── frontend/
    ├── index.html             # 页面入口（importmap 本地化引用）
    ├── style.css              # 界面与 @media print 打印样式
    ├── app.js                 # 3D 视图、标注画笔、组装尺寸图与交互逻辑
    ├── sheet_renderer.js      # 纯矢量 A4 开料加工单 SVG 渲染与分页
    ├── core/
    │   ├── constants.js       # 坐标系、四面编号与几何容差常量
    │   ├── rules.js           # 内联工艺规则与默认五金配置
    │   ├── scene_parser.js    # MayCAD .scene 解析器（DOMParser + JSON）
    │   ├── joint_detector.js  # 纯几何连接节点识别与去重
    │   ├── compiler.js        # 加工特征编译、SO(3) 签名合并与冲突检查
    │   └── excel_exporter.js  # 纯前端 Excel (.xlsx) 导出
    ├── samples/
    │   └── sample-*.scene     # 5 个内置演示样本（2020/3030/4040 及混搭）
    └── vendor/
        ├── three.module.js    # Three.js (0.188.0)
        ├── three.core.js
        ├── OrbitControls.js
        └── xlsx.full.min.js   # SheetJS (0.18.5)
```
