# MayCAD Aluminum Extrusion Machining & Cut-List Tool

[简体中文](./README.md)

A **100% pure-frontend static web app** for importing MayCAD `.scene` files, annotating 3D machining processes, generating A4 cut-list & machining sheets, and exporting customer-facing assembly dimension diagrams.

- **Zero Backend Required**: Parses XML/JSON, detects joints, compiles machining features, and exports files directly in the browser.
- **Privacy First**: Customer `.scene` drawings and `.project.json` files stay strictly local in browser memory—nothing is ever uploaded to a server.
- **Zero External CDN Dependencies**: `Three.js`, `OrbitControls`, and `SheetJS (xlsx)` are vendored locally inside `frontend/vendor/` for instant offline/domestic loading.

---

## Key Features

- **Multi-Series Parsing & Physics Guards**
  - Supports `2020 / 3030 / 4040` series extrusions; filters out panels/wire meshes (`PANL_*`), thin door-frame trims (`PROF_FR_*`), slot covers, hinges, and locks.
  - Strict isolation for mixed-series frames (cut list, machining groups, and hardware specs never merge across different profile types); clean prefix-free display for single-series frames.
  - Pure geometric end-to-face joint detection (`0.5mm` tolerance), anti-occlusion ray checking (prevents drilling through an intervening profile), and single-end uniqueness deduplication.
- **Interactive 3D Process Annotation**
  - Three machining processes: **Countersunk Long Screw** (blue 3D socket-cap bolt), **Through Short Screw + Elastic Fastener** (orange 3D button-head bolt + clip), and **Double Whistle Hole + Connector** (paired green torus rings with one-click `A+C / B+D` rotation toggle).
  - Automatic occlusion detection with local X-Ray rendering for inner/cross joints.
  - MayCAD-style mouse bindings (Right-drag: Rotate, Wheel: Zoom, Middle-drag: Pan, Left-click: Select/Paint), Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), manual holes, and timestamped `.project.json` save/load.
- **A4 Cut-List & Machining Sheet (PDF / PNG / Excel)**
  - Rendered as a **self-contained pure-vector A4 SVG** with `cm / mm` toggle and an embedded clean 3D frame snapshot.
  - Automatic compact layout & multi-page A4 continuation for large orders (zero blank trailing pages).
  - One-click export to **Print/PDF**, **high-res PNG (2.5×)**, and **Excel (`.xlsx`)**.
- **Customer Assembly Dimension Diagram**
  - Clean white-background frame mode with free camera orbiting, **`Length / Index`** label modes, `cm / mm` units, and `S / M / L` badge sizes.
  - Real-time 2D projection with lightweight collision avoidance and leader lines; one-click PNG export.
- **Local-First Workflow**
  - Open or drag-and-drop `.scene` / `.project.json` files directly onto the viewport.
  - Browser `localStorage` caches the **10 most recently opened files** with per-item deletion and clear-all support.

---

## Installation & Local Usage

### 1. Prerequisites (Zero Dependencies)
This is a **100% pure-frontend static web app**: **no `npm install`, no `pip install`, no database, and no backend required**. Just serve `frontend/` over any local HTTP static server.

> **Important**: Do **not** double-click `frontend/index.html` directly (`file://` protocol blocks ES Modules due to browser CORS policy).

### 2. Get the Code
```bash
git clone https://github.com/chuchin1122/maycad-machining-tool.git
cd maycad-machining-tool
```
Or download the repository as a ZIP archive and extract it locally.

### 3. Start Locally (Choose One)
- **Windows One-Click (Recommended)**: Double-click **`preview.bat`** in the project root to start the server and open your browser automatically.
- **Python**:
  ```bash
  python -m http.server -d frontend 8251
  ```
- **Node.js**:
  ```bash
  npx serve frontend -p 8251
  ```
- **VS Code**: Install the `Live Server` extension, right-click `frontend/index.html`, and choose **`Open with Live Server`**.

### 4. Access & Troubleshooting
- Open **`http://127.0.0.1:8251`** in your browser (Live Server opens its own assigned URL automatically).
- If port `8251` is already in use, replace `8251` with any free port (e.g. `8252`) in the command or `preview.bat`.

---

## Static Deployment

Deploy directly to **Tencent Cloud EdgeOne Pages**, **Cloudflare Pages**, or **GitHub Pages**:

- **Build Command**: *(leave empty)*
- **Output Directory**: `frontend`

---

## Project Structure

```text
maycad-machining-tool/
├── .gitignore
├── preview.bat            # Windows one-click local preview launcher
├── README.md
├── README_EN.md
└── frontend/
    ├── index.html             # App entry (local importmap)
    ├── style.css              # UI & @media print styles
    ├── app.js                 # 3D viewer, brush tools, assembly mode & state
    ├── sheet_renderer.js      # Pure-vector A4 SVG renderer & pagination
    ├── core/
    │   ├── constants.js       # Coordinate system, face codes & tolerances
    │   ├── rules.js           # Inlined machining rules & default hardware
    │   ├── scene_parser.js    # MayCAD .scene parser (DOMParser + JSON)
    │   ├── joint_detector.js  # Pure geometric joint detection & dedup
    │   ├── compiler.js        # Machining compiler, SO(3) grouping & conflicts
    │   └── excel_exporter.js  # Client-side Excel (.xlsx) exporter
    ├── samples/
    │   └── sample-*.scene     # 5 built-in demo scenes (2020/3030/4040 & mixed)
    └── vendor/
        ├── three.module.js    # Three.js (0.188.0)
        ├── three.core.js
        ├── OrbitControls.js
        └── xlsx.full.min.js   # SheetJS (0.18.5)
```
