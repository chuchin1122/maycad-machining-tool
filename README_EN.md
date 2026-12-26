# MayCAD Aluminum Extrusion Machining, Cut-List & Assembly Tool (v2.4.0)

[简体中文](./README.md)

A **100% pure-frontend static web app (offline-ready PWA)** for importing MayCAD `.scene` files, annotating 3D machining processes, generating 4-face-expanded A4 cut-list & machining sheets, creating IKEA/LEGO-style subassembly manuals, and sharing an extensible installation guide video library.

- **Live App**: https://maycad-machining-tool.pages.dev/
- **Guide Library**: https://maycad-machining-tool.pages.dev/guide.html
- **Zero Backend Required**: Parses XML/JSON, detects joints, compiles machining features, plans assemblies, and exports files entirely in the browser.
- **Privacy First**: All `.scene` drawings and `.mctool` project files stay strictly local in browser memory—nothing is ever uploaded to any server.
- **Zero External CDN Dependencies**: `Three.js`, `OrbitControls`, and the local subsetted variable Chinese font **`Noto Sans SC`** (`wght 400–700`, `976.0 KB`, 4,196 glyphs) are vendored inside `frontend/vendor/` and precached for instant offline loading.

---

## Key Features (v2.4.0)

- **Multi-Series Parsing & Physics Guards**
  - Supports `2020 / 2040 / 3030 / 3060 / 4040 / 4080` extrusions; filters out panels/wire meshes (`PANL_*`), thin door-frame trims (`PROF_FR_*`), slot covers, hinges, and locks.
  - Strict isolation for mixed-series frames; multi-slot rectangular profiles split end contacts into independent per-slot joint nodes.
  - Pure geometric end-to-face joint detection (`0.5mm` tolerance) with anti-occlusion checks and single-end deduplication.
- **Interactive 3D Process Annotation**
  - Three core processes: **Countersunk Long Screw (`A`)**, **Through Short Screw + Elastic Fastener (`B`)**, and **Whistle Connector (`C1` single-face / `C2` double-face)** with `A+C / B+D` and face-count toggles.
  - Automatic occlusion detection with local X-Ray rendering for inner/cross joints.
  - MayCAD-style mouse bindings (Right-drag: Rotate, Wheel: Zoom, Middle-drag: Pan, Left-click: Select/Paint), Undo/Redo (`Ctrl+Z` / `Ctrl+Y`), and manual holes.
- **Dedicated Single-File Project Format (`.mctool`)**
  - Bundles the raw `.scene` (byte-lossless UTF-8 BOM & LF/CRLF preservation) together with all annotations, manual holes, assembly overrides, and BOM settings into a single `.mctool` file.
  - Fully backward compatible with `v2.0.0-beta.6 ~ beta.10` `.mctool` bundles; includes an optional **sanitization** checkbox to strip customer name, date, and internal spare quantities before external sharing.
  - **Export Raw `.scene` (`导出原始 .scene`)**: Byte-exact restoration for round-tripping back to desktop MayCAD.
  - **Sync Modified `.scene` (`改图同步（保留标注）`)**: Re-imports a revised `.scene` from MayCAD and uses per-profile geometry fingerprints to keep unchanged annotations, flag modified profiles for review, clean removed joints, and display a clear migration summary.
- **A4 Cut-List & Machining Sheet (4-Face Expansion + Smart Distances)**
  - Self-contained pure-vector A4 SVG with `cm / mm` switching, per-spec grouped subtotals, and an embedded clean 3D frame snapshot.
  - Multi-face machined parts expand vertically per physical face (`A / B / C / D`) with a proportional left-end cross-section flip icon (`左端视 ↻`). Strict **zero-drop** nearest-end signed distance labels (positive = from left end, negative = from right end) with multi-tier anti-overlap leaders and dynamic exact-height A4 pagination.
  - Exports **Print/PDF** and **high-res PNG (2.5×)**.
- **Physics-Driven Subassembly Engine & Minimalist Assembly Manual**
  - Enforces physical DAG ordering: **`B` short → `A` long**, **`A` long → `C1/C2` whistle** (one-way, zero false cycles), and series-specific whistle nuts: **`30`-series (`3030/3060`) post-insert nuts (no end-entry lock)** vs **`20 / 40`-series preloaded nuts (must slide in before both ends close)**.
  - Automatically peels end-cap side frames and bridge mullions into standalone **`subassembly`** and **`merge`** steps with zero empty steps, zero floating parts, and zero duplicate part counting on pre-assembled merges (`loose_new_profile_ids` vs `highlight_profile_ids`).
  - Tight local camera framing for standalone subassemblies, dual-layer vector callouts (part circles + rounded-square `[A]/[B]/[C1]/[C2]` badges), and dynamic offline vector QR codes linking directly to process videos.
  - Strictly aluminum-only manual (part numbers 100% synced with the cut-list sheet; zero hardware quantities, customer names, dates, or order metadata).
- **Extensible Installation Guide Library (`guide.html`)**
  - Accessible directly from the topbar and mobile menu (`说明书库`, opens in a new tab without disturbing the active 3D scene).
  - Dual-mode page (searchable/filterable catalog + video detail view with scrollable capsule switcher), preloaded with 4 compact MP4 guides (`A / B / C1 / C2`, ~216 KB total, precached in the Service Worker for full offline playback), plus one-click public URL sharing.
  - Add future accessories (brackets, hinges, casters, etc.) simply by placing an `.mp4` in `frontend/assets/guides/` and adding one entry to `frontend/core/guide_catalog.js`.
- **3D Step Fly-In Animation, Connector Callouts & Video Export**
  - Inside **Assembly Preview → Step-by-Step (`分步组装`)**, parts animate strictly along physical screw/connector axes (clamping rails push inward on standalone frames, three-tier vertical drop on sandwich merges, pure horizontal close on side end-caps) with **`0.5x / 1x / 2x`** speed and **`Auto-Follow / Fixed`** camera modes.
  - Once landed, color-matched **`A / B / C1 / C2`** leader callouts (matching the assembly manual with 2D anti-overlap layout) and a compact per-step process legend fade in smoothly.
  - One-click client-side `MediaRecorder` export to **`1280×720`** video (`.mp4` preferred with automatic `.webm` fallback), strictly free of customer names, dates, or hardware counts.
- **Hierarchical Symmetric Exploded View & PNG / GIF Export**
  - Clean **`Step-by-Step / Exploded (`分步组装 / 整架爆炸`)`** mode toggle with a **`0% ~ 100%`** two-stage center-symmetric explode (`0% ~ 60%` rigid subassembly layering with side frames kept vertically centered; `60% ~ 100%` subtle internal single-bar separation).
  - Auto-framed anti-clipping **`_爆炸图.png`** export and zero-dependency pure-JS GIF89a looping **`_爆炸动画.gif`** export.
- **Customer Assembly Dimension Diagram (incl. Outer / Inner Bounds Mode)**
  - Clean white-background frame view with free orbiting, **`Length / Index / Outer & Inner Bounds`** modes, `cm / mm` units, `XS / S / M / L` badge sizes, preview modal, copy image, PNG download, and landscape Print/PDF.
  - **Outer / Inner Bounds Mode (`内外尺寸`)**: Displays **overall outer bounds** (deep-blue CAD extension lines & arrowheads attached dynamically to visible outer silhouette edges) and **real interior clear openings** (emerald face-to-face clearances subtracting actual `2020/3030/3060/4040/4080` cross-sections, cleanly deduplicated across multi-bay/multi-tier racks), with independent **`Outer / Inner`** toggles and wrapped PNG legend export.
- **Local-First Caching**
  - Open (`打开工程 (.mctool)` / `打开文件`) or drag-and-drop `.mctool` / `.scene` files onto the viewport. `localStorage` caches the 10 most recent files with automatic raw-source restoration and zero-loss source re-attach fallback if an older cache lacks raw `.scene` text.

---

- **v2.4.0**:
  - **Multi-Product Auto-Annotation Solver (`frontend/core/auto_annotator.js`)**: Adds a non-blocking live-preview panel, per-assembly switching, and explicit one-click undo (synced with `Ctrl+Z`). Enforces a **P0 opposing-screw interlock hard gate** (rejects unbuildable `A+A / A+B / B+A / B+B` deadlocks), separates same-step parallel-beam ordering hints from true `tool_clearance` blockers, achieves low-whistle `A+B+C2` mixed T-junctions, pins whistle-containing & whistle-backup schemes to the bottom of the candidate list, and aligns panel conflict counts with compile-level hole-spacing conflicts (`assembly_conflicts + compile_conflicts`). (*Note: refined `Scheme D · Dual-end C2` admission filtering is deferred to `v2.4.1`.*)
  - **Multi-Product Spotlight Focus**: Opening Auto-Annotate on multi-product projects automatically focuses Assembly 1 and dims unrelated assemblies to `0.12` ghost opacity while keeping neutral graphite borders on the active assembly (avoiding color clashes with blue `A` screws).
  - **Right-Forward Isometric Reset View & Native File Access**: Unifies initial load, reset view, and assembly focus to a right-forward isometric angle; integrates the native File System Access API for remembering the source directory and letting users pick custom save locations with graceful fallback.
  - **Offline Precache Update**: Bumps `sw.js` `CACHE_NAME` to `maycad-machining-v2.4.0` and adds `./core/auto_annotator.js` to `PRECACHE_ASSETS`.

- **v2.3.0**:
  - **Multi-Product Connected-Component Split & Panorama Overview**: Automatically splits disconnected frames into independent assemblies (main frame / standalone frame / compact frame, ordered serially; single-product models remain 100% backward compatible) and appends a final **All Assemblies Overview** step for multi-product projects.
  - **Conflict-Minimizing Auto Axis & Grouped Warnings**: The `Auto` split mode evaluates both `X` and `Z` axes and selects the layout with fewer physical constraint violations; warnings are sanitized, grouped inside collapsible `<details>` sections, and paired with one-click axis-switch suggestions.
  - **Assembly Preview Polish**: Focuses tightly on the active assembly in multi-product mode and enables **Show Upcoming Wireframe** by default.
  - **Multi-Product Assembly Manual & Exact 8-Corner Framing**: Adds a compact multi-product composition line on the cover, borderless assembly-ownership subtitle on step cards, dedicated **All Assemblies · Panorama Overview** closing card with summary list, and print-friendly Chinese process short names under `涉及工艺（首页扫码看演示）`. Introduces `fitCameraToBox3()` (exact 8-corner perspective framing + cross-section padding + near/far safety) so cover, step, and panorama snapshots never crop.
  - **Order & Cut-Sheet UX Refinements**: Auto-prefills blank order date with today plus `Today / Tomorrow` quick chips and an inline native date picker; replaces dimmed zero-quantity custom-item rows with active-row highlighting and clear empty labels; renames default leveling-foot extra to `脚套`; removes the blue box around `N 套` in the cut-sheet header to match the date text style.

- **v2.2.10**: Hardened XSS escaping (`escHtml()`), parser (`NaN`/`Infinity`/degenerate matrices & iterative `detectUpAxis`), and compiler null/face guards; fixed locked step-camera mismatch (`pos` vs `position`) and manual reorder cumulative visibility; tightened mode mutual exclusion, `MediaRecorder` session isolation, and recent-file project persistence; fixed Three.js texture/cloned-material & PNG canvas leaks, added sheet/manual truncation notices, precached `A/B/C1/C2` guide videos in `sw.js`, removed the unused `excel_exporter.js` / `861 KB` `xlsx.full.min.js` bundle, and unified the local `Noto Sans SC` font stack across `guide.html` and SVG renderers.

## Roadmap

- **Phase 1 (Completed)**: Physical DAG assembly engine & 3D step-by-step preview.
- **Phase 2 (Completed, v2.0.0)**: Standalone subassembly manual, real video guides & extensible guide library, 4-face machining diagrams, single-file `.mctool` format & modified-scene sync.
- **Phase 3 (Completed, v2.2.0)**: Screw-axis 3D fly-in animation, `A/B/C1/C2` connector callouts, native `1280×720` video export, center-symmetric two-stage exploded view, and auto-framed PNG / zero-dependency GIF89a export.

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
- Main app: **`http://127.0.0.1:8251`** (Live Server opens its own assigned URL automatically).
- Guide library: **`http://127.0.0.1:8251/guide.html`** (share links and QR codes automatically point to `https://maycad-machining-tool.pages.dev/guide.html`).
- If port `8251` is already in use, replace `8251` with any free port (e.g. `8252`) in the command or `preview.bat`.

---

## Static Deployment

Deploy directly to **Cloudflare Pages**, **Tencent Cloud EdgeOne Pages**, or **GitHub Pages**:

- **Build Command**: *(leave empty)*
- **Output Directory**: `frontend`

---

## Project Structure

```text
maycad-machining-tool/
├── .gitignore
├── preview.bat                # Windows one-click local preview launcher
├── README.md
├── README_EN.md
└── frontend/
    ├── index.html             # Main app entry (v2.4.0, local importmap)
    ├── guide.html             # Extensible installation guide library
    ├── style.css              # UI, mobile bottom sheets & @media print styles
    ├── manifest.json          # PWA manifest
    ├── sw.js                  # Service Worker (MP4s loaded on demand)
    ├── app.js                 # 3D viewer, annotations, .mctool & preview
    ├── sheet_renderer.js      # 4-face A4 cut-list/machining SVG renderer
    ├── manual_renderer.js     # Minimalist subassembly manual SVG + QR codes
    ├── assets/guides/         # 4 process demo videos (A/B/C1/C2 .mp4 + README)
    ├── core/
    │   ├── constants.js       # Coordinate system, face codes & tolerances
    │   ├── rules.js           # Inlined machining rules & default hardware
    │   ├── scene_parser.js    # MayCAD .scene parser (DOMParser + JSON)
    │   ├── joint_detector.js  # Pure geometric joint detection & slot splitting
    │   ├── compiler.js        # 4-face mapping, SO(3) rigid grouping & distances
    │   ├── assembly_engine.js # Physics DAG, 30/20·40 nut rule & subassemblies
    │   ├── auto_annotator.js  # Multi-product auto-annotation solver (P0 interlock gate & A+B+C2)
    │   ├── assembly_animator.js# Screw-axis fly-in, symmetric explode & 2D callout layout
    │   ├── gif_encoder.js     # Zero-dependency 256-color GIF89a encoder
    │   ├── dimension_bounds.js# Pure outer bounds & inner clear-opening calculator
    │   ├── project_bundle.js  # .mctool container, BOM/EOL lossless & sync
    │   ├── guide_catalog.js   # Single source of truth for guide library
    │   └── qrcode_svg.js      # Offline pure-vector QR Code SVG encoder (ECC M)
    ├── icons/                 # PWA icons (192×192 / 512×512)
    ├── samples/               # 5 built-in demo scenes (2020/3030/4040 & mixed)
    └── vendor/                # Vendored libs (Three.js / OrbitControls / fonts/NotoSansSC-VF-subset.woff2)
```
