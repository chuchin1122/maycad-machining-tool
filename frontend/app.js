import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import { buildSheetSvgPages, exportSvgStringToPng } from './sheet_renderer.js';
import { buildManualSvgPages, exportManualPagesToPng } from './manual_renderer.js';
import { PROJECT_SCHEMA_VERSION } from './core/constants.js';
import { RULES_CONFIG, BOM_EXTRAS_DEFAULT } from './core/rules.js';
import { parseSceneText, computeBounds } from './core/scene_parser.js';
import { detectJoints } from './core/joint_detector.js';
import { compileMachining, getDefaultWhistleFaceCount, getProfileDisplaySpec, buildUnifiedPartIndex } from './core/compiler.js';
import { buildAssemblyPlan } from './core/assembly_engine.js';
import { solveAutoAnnotations } from './core/auto_annotator.js';
import {
  computeStepFlyInOffsets,
  interpolateFlyIn,
  interpolateFlyOpacity,
  buildAnimationTimeline,
  easeOutCubic,
  layoutCalloutBadges2D,
  computeCalloutFadeAlpha,
  computeExplodedOffsets,
} from './core/assembly_animator.js';
import { encodeGif89a } from './core/gif_encoder.js';
import { computeDimensionBounds, formatDimensionValue } from './core/dimension_bounds.js';
import { GUIDE_PROCESS_META, GUIDE_PROCESS_ORDER, resolveGuideBaseInfo } from './core/qrcode_svg.js';
import {
  MCTOOL_APP_VERSION,
  decodeSceneBytes,
  encodeSceneBytes,
  deriveMctoolFilename,
  deriveSceneFilename,
  computeGeometryFingerprint,
  buildMctoolBundle,
  serializeMctoolBundle,
  parseMctoolText,
  isMctoolText,
  extractRawSceneFromCacheEntry,
  migrateProjectOnSceneUpdate,
} from './core/project_bundle.js';

// DOM elements
const viewportEl = document.getElementById('viewport');
const recentDropdownEl = document.getElementById('recentDropdown');
const recentDropdownBtnEl = document.getElementById('recentDropdownBtn');
const recentDropdownLabelEl = document.getElementById('recentDropdownLabel');
const recentDropdownMenuEl = document.getElementById('recentDropdownMenu');
const fileInputEl = document.getElementById('fileInput');
const btnResetView = document.getElementById('btnResetView');
const btnToggleXray = document.getElementById('btnToggleXray');
const btnToggleJoints = document.getElementById('btnToggleJoints');
const btnUndo = document.getElementById('btnUndo');
const btnRedo = document.getElementById('btnRedo');
const btnAutoAnnotate = document.getElementById('btnAutoAnnotate');
const btnUndoAutoAnnotate = document.getElementById('btnUndoAutoAnnotate');
const autoAnnotatePanelEl = document.getElementById('autoAnnotatePanel');
const autoAnnotateBodyEl = document.getElementById('autoAnnotateBody');
const btnCloseAutoAnnotate = document.getElementById('btnCloseAutoAnnotate');
const btnCancelAutoAnnotate = document.getElementById('btnCancelAutoAnnotate');
const btnApplyAutoAnnotate = document.getElementById('btnApplyAutoAnnotate');
const btnBomModal = document.getElementById('btnBomModal');
const btnExportProject = document.getElementById('btnExportProject');
const projectDropdownEl = document.getElementById('projectDropdown');
const projectDropdownBtnEl = document.getElementById('projectDropdownBtn');
const projectDropdownMenuEl = document.getElementById('projectDropdownMenu');
const pmOpenProject = document.getElementById('pmOpenProject');
const pmUpdateScene = document.getElementById('pmUpdateScene');
const pmExportRawScene = document.getElementById('pmExportRawScene');
const projectInputEl = document.getElementById('projectInput');
const updateSceneInputEl = document.getElementById('updateSceneInput');
const attachSourceSceneInputEl = document.getElementById('attachSourceSceneInput');
const saveMctoolModalEl = document.getElementById('saveMctoolModal');
const mctoolFilenameInputEl = document.getElementById('mctoolFilenameInput');
const chkMctoolSanitizeEl = document.getElementById('chkMctoolSanitize');
const btnConfirmExportMctool = document.getElementById('btnConfirmExportMctool');
const btnCloseSaveMctool = document.getElementById('btnCloseSaveMctool');
const sceneUpdateModalEl = document.getElementById('sceneUpdateModal');
const sceneUpdateReportBodyEl = document.getElementById('sceneUpdateReportBody');
const btnCloseSceneUpdate = document.getElementById('btnCloseSceneUpdate');
const btnConfirmSceneUpdate = document.getElementById('btnConfirmSceneUpdate');
const mBtnUpdateScene = document.getElementById('mBtnUpdateScene');
const mBtnExportRawScene = document.getElementById('mBtnExportRawScene');
const statusTextEl = document.getElementById('statusText');
const dropOverlayEl = document.getElementById('dropOverlay');
const hoverTooltipEl = document.getElementById('hoverTooltip');
const inspectorPanelEl = document.getElementById('inspectorPanel');
const inspectorHeaderEl = document.getElementById('inspectorHeader');
const inspectorTitleEl = document.getElementById('inspectorTitle');
const mobileDrawerMetaEl = document.getElementById('mobileDrawerMeta');
const btnToggleDrawerEl = document.getElementById('btnToggleDrawer');
const drawerBackdropEl = document.getElementById('drawerBackdrop');
const inspectorBodyEl = document.getElementById('inspectorBody');
const btnClearSelection = document.getElementById('btnClearSelection');
const bomModalEl = document.getElementById('bomModal');
const bomModalBodyEl = document.getElementById('bomModalBody');
const btnCloseBom = document.getElementById('btnCloseBom');
const btnBomDone = document.getElementById('btnBomDone');
const btnBomPreviewSheet = document.getElementById('btnBomPreviewSheet');
const btnSheetModal = document.getElementById('btnSheetModal');
const sheetModalEl = document.getElementById('sheetModal');
const sheetPreviewHostEl = document.getElementById('sheetPreviewHost');
const btnCloseSheet = document.getElementById('btnCloseSheet');
const btnToggleSheetUnit = document.getElementById('btnToggleSheetUnit');
const btnExportPng = document.getElementById('btnExportPng');
const btnPrintSheet = document.getElementById('btnPrintSheet');
const printMountEl = document.getElementById('printMount');
const btnAssemblyMode = document.getElementById('btnAssemblyMode');
const btnPreviewMode = document.getElementById('btnPreviewMode');
const btnManualModal = document.getElementById('btnManualModal');
const manualModalEl = document.getElementById('manualModal');
const manualQrNoticeEl = document.getElementById('manualQrNotice');
const manualPreviewHostEl = document.getElementById('manualPreviewHost');
const guideVideoModalEl = document.getElementById('guideVideoModal');
const guideModalBadgeEl = document.getElementById('guideModalBadge');
const guideModalTitleEl = document.getElementById('guideModalTitle');
const guideModalVideoEl = document.getElementById('guideModalVideo');
const guideModalMissingEl = document.getElementById('guideModalMissing');
const guideModalMissingPathEl = document.getElementById('guideModalMissingPath');
const guideModalStepsEl = document.getElementById('guideModalSteps');
const guideModalTabsEl = document.getElementById('guideModalTabs');
const btnCloseGuideVideo = document.getElementById('btnCloseGuideVideo');
const btnRefreshManual = document.getElementById('btnRefreshManual');
const btnExportManualPng = document.getElementById('btnExportManualPng');
const btnPrintManual = document.getElementById('btnPrintManual');
const btnCloseManual = document.getElementById('btnCloseManual');
const previewBarEl = document.getElementById('previewBar');
const btnStepPrev = document.getElementById('btnStepPrev');
const btnStepPlay = document.getElementById('btnStepPlay');
const btnStepReplay = document.getElementById('btnStepReplay');
const btnStepNext = document.getElementById('btnStepNext');
const btnExportAnimVideo = document.getElementById('btnExportAnimVideo');
const previewExplodeSliderEl = document.getElementById('previewExplodeSlider');
const previewExplodeValueEl = document.getElementById('previewExplodeValue');
const btnExportExplodedPng = document.getElementById('btnExportExplodedPng');
const btnExportExplodedGif = document.getElementById('btnExportExplodedGif');
const previewStepsPaneEl = document.getElementById('previewStepsPane');
const previewExplodePaneEl = document.getElementById('previewExplodePane');
const previewStepLabelEl = document.getElementById('previewStepLabel');
const previewStepSliderEl = document.getElementById('previewStepSlider');
const chkUpcomingWireframeEl = document.getElementById('chkUpcomingWireframe');
const btnExitPreviewMode = document.getElementById('btnExitPreviewMode');
const assemblyBarEl = document.getElementById('assemblyBar');
const asmBoundsTogglesEl = document.getElementById('asmBoundsToggles');
const assemblyLabelCanvas = document.getElementById('assemblyLabelCanvas');
const btnPreviewAssembly = document.getElementById('btnPreviewAssembly');
const btnDownloadAssemblyPng = document.getElementById('btnDownloadAssemblyPng');
const btnExitAssemblyMode = document.getElementById('btnExitAssemblyMode');
const assemblyPreviewModalEl = document.getElementById('assemblyPreviewModal');
const assemblyPreviewImgEl = document.getElementById('assemblyPreviewImg');
const btnCopyAssemblyImg = document.getElementById('btnCopyAssemblyImg');
const btnModalDownloadAssemblyPng = document.getElementById('btnModalDownloadAssemblyPng');
const btnModalPrintAssembly = document.getElementById('btnModalPrintAssembly');
const btnCloseAssemblyPreview = document.getElementById('btnCloseAssemblyPreview');
const toastBannerEl = document.getElementById('toastBanner');
const brushBarEl = document.getElementById('brushBar');
const processBrushSlotsEl = document.getElementById('processBrushSlots');
const brushHintEl = document.getElementById('brushHint');

// Mobile UI refs
const btnMobileMenu = document.getElementById('btnMobileMenu');
const mobileFileTitleBtn = document.getElementById('mobileFileTitleBtn');
const mobileFileTitleEl = document.getElementById('mobileFileTitle');
const btnMobileExportMenu = document.getElementById('btnMobileExportMenu');
const btnMobileBrushFab = document.getElementById('btnMobileBrushFab');
const mobileBrushDotEl = document.getElementById('mobileBrushDot');
const mobileBrushTextEl = document.getElementById('mobileBrushText');
const mobileBrushListEl = document.getElementById('mobileBrushList');
const mobileMenuSheetEl = document.getElementById('mobileMenuSheet');
const mobileExportSheetEl = document.getElementById('mobileExportSheet');
const mobileBrushSheetEl = document.getElementById('mobileBrushSheet');
const recentFilesModalEl = document.getElementById('recentFilesModal');
const recentFilesModalBodyEl = document.getElementById('recentFilesModalBody');
const mBtnOpenScene = document.getElementById('mBtnOpenScene');
const mBtnRecentFiles = document.getElementById('mBtnRecentFiles');
const mBtnExportProject = document.getElementById('mBtnExportProject');
const mBtnOpenProject = document.getElementById('mBtnOpenProject');
const mBtnResetView = document.getElementById('mBtnResetView');
const mBtnToggleXray = document.getElementById('mBtnToggleXray');
const mBtnToggleJoints = document.getElementById('mBtnToggleJoints');
const mBtnUndo = document.getElementById('mBtnUndo');
const mBtnRedo = document.getElementById('mBtnRedo');
const mBtnSheetModal = document.getElementById('mBtnSheetModal');
const mBtnAssemblyMode = document.getElementById('mBtnAssemblyMode');
const mBtnPreviewMode = document.getElementById('mBtnPreviewMode');
const mBtnManualModal = document.getElementById('mBtnManualModal');
const mBtnBomModal = document.getElementById('mBtnBomModal');
const mQuickSheet = document.getElementById('mQuickSheet');
const mQuickAssembly = document.getElementById('mQuickAssembly');
const mQuickPreview = document.getElementById('mQuickPreview');
const mQuickManual = document.getElementById('mQuickManual');
const mQuickBom = document.getElementById('mQuickBom');

// Three.js scene (Y-up, mm)
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xedf1f6);

const camera = new THREE.PerspectiveCamera(45, 1, 10, 50000);
// Default isometric camera direction (camera sits at left-front-above so main frame sits left and front faces right-forward)
const DEFAULT_ISO_VIEW_DIR = new THREE.Vector3(-0.95, 0.55, 1.15).normalize();
camera.position.set(-1800, 1600, 2200);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: false,
  powerPreference: 'default',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
viewportEl.appendChild(renderer.domElement);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.maxDistance = 20000;
// MayCAD mouse bindings: Right = Rotate, Wheel = Zoom, Middle = Pan, Left = Select/Annotate
controls.mouseButtons = {
  LEFT: null,
  MIDDLE: THREE.MOUSE.PAN,
  RIGHT: THREE.MOUSE.ROTATE,
};
renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

scene.add(new THREE.AmbientLight(0xffffff, 0.72));
const dirLight1 = new THREE.DirectionalLight(0xffffff, 0.72);
dirLight1.position.set(2000, 3500, 2500);
scene.add(dirLight1);
const dirLight2 = new THREE.DirectionalLight(0xe0ecff, 0.38);
dirLight2.position.set(-2000, 1200, -1800);
scene.add(dirLight2);

// Clean subtle horizontal ground cross-axes (no cluttered grid mesh)
const groundAxesGroup = new THREE.Group();
const refAxisLen = 3800;
const xAxisLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-refAxisLen, 0, 0),
    new THREE.Vector3(refAxisLen, 0, 0),
  ]),
  new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.45 })
);
const zAxisLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, -refAxisLen),
    new THREE.Vector3(0, 0, refAxisLen),
  ]),
  new THREE.LineBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.45 })
);
groundAxesGroup.add(xAxisLine, zAxisLine);
scene.add(groundAxesGroup);

const profilesGroup = new THREE.Group();
const jointsGroup = new THREE.Group();
const annotationsGroup = new THREE.Group();
const markerGroup = new THREE.Group();
scene.add(profilesGroup, jointsGroup, annotationsGroup, markerGroup);

// App state
let rulesConfig = null;
let bomExtrasConfig = null;
let currentPayload = null;
let compileResult = null;
let rawSceneText = '';
let rawSceneHasBom = false;
let rawSceneFileName = '';
let pendingAfterAttachSource = null; // 'save_mctool' | 'export_raw_scene' | null
function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function defaultOrderMeta() {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return {
    customer_name: '',
    order_date: `${yyyy}/${mm}/${dd}`,
    profile_finish: '银白',
    sets: 1,
    profile_name_overrides: {},
  };
}

let annotations = {}; // { joint_id: { process, whistle_face_pair? } }
let manualHoles = [];
let orderMeta = defaultOrderMeta();
let derivedOverrides = {}; // { key: { name?, spec?, spare_qty? } }
let spareOverrides = {};
let customItems = []; // [{ id, name, spec, unit, per_set_qty, multiply_by_sets, spare_qty }]
let assemblyOverrides = { span_axis_mode: 'auto', profile_step_map: {}, step_titles: {}, step_cameras: {} };
let lastManualPages = [];
let assemblyPlan = null;
let previewMode = false;
let previewStepIdx = 0;
let previewShowUpcomingWireframe = true;
let previewAnimSpeed = 1; // 0.5 | 1 | 2
let previewCameraMode = 'auto'; // 'auto' | 'fixed'
let previewAnimMode = 'idle'; // 'idle' | 'single' | 'playing' | 'recording'
let previewAnimTimeline = null;
let previewAnimStartMs = 0;
let previewAnimStepOffsets = new Map();
let previewAnimStepIdx = -1;
let previewAnimPhase = 'hold';
let previewAnimFlyProgress = 1;
let previewCalloutAlpha = 1;
let previewCalloutFadeStartMs = 0;
let previewSubMode = 'steps'; // 'steps' | 'explode'
let previewExplodeFactor = 0; // 0..1
let previewGifExporting = false;
let previewGifCancelRequested = false;
let previewCamAnim = null;
let previewActiveRecorder = null;
let previewRecordCancelRequested = false;
let previewRecordSaved = null;
let previewRecordChunks = [];
let previewRecordCanvas = null;
let previewRecordCtx = null;
let previewRecordFormat = null;
let previewRecordStream = null;
let previewRecordSessionId = 0;
let previewLastCamLabel = '';
let sheetUnit = 'cm';
let lastSheetPages = [];
let lastFrameSnapshotUrl = '';

/**
 * Exact 8-corner perspective framing fit so the entire Box3 stays inside the viewport
 * with margin for 2D callout badges, never clipping near corners or wide aspect frames.
 */
function fitCameraToBox3(cam, box, viewDir, fillRatio = 0.76) {
  if (!cam || !box || box.isEmpty()) return null;
  const target = box.getCenter(new THREE.Vector3());
  const dir = viewDir.clone().normalize();
  if (dir.lengthSq() < 1e-8) dir.copy(DEFAULT_ISO_VIEW_DIR);

  const worldUp = Math.abs(dir.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(worldUp, dir).normalize();
  const camUp = new THREE.Vector3().crossVectors(dir, right).normalize();

  const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5));
  const tanH = tanV * cam.aspect;
  const safeFill = Math.max(0.1, Math.min(0.95, fillRatio));

  const min = box.min;
  const max = box.max;
  const corners = [
    new THREE.Vector3(min.x, min.y, min.z),
    new THREE.Vector3(min.x, min.y, max.z),
    new THREE.Vector3(min.x, max.y, min.z),
    new THREE.Vector3(min.x, max.y, max.z),
    new THREE.Vector3(max.x, min.y, min.z),
    new THREE.Vector3(max.x, min.y, max.z),
    new THREE.Vector3(max.x, max.y, min.z),
    new THREE.Vector3(max.x, max.y, max.z),
  ];

  let fitDist = 0.1;
  let maxZ = -Infinity;
  let minZ = Infinity;
  for (const c of corners) {
    const v = c.clone().sub(target);
    const x = v.dot(right);
    const y = v.dot(camUp);
    const z = v.dot(dir);
    if (z > maxZ) maxZ = z;
    if (z < minZ) minZ = z;
    const dY = z + Math.abs(y) / (tanV * safeFill);
    const dX = z + Math.abs(x) / (tanH * safeFill);
    fitDist = Math.max(fitDist, dX, dY);
  }

  const baseNear = Math.max(1, cam.near || 10);
  fitDist = Math.max(fitDist, maxZ + baseNear * 2);
  const minCamZ = Math.max(1, fitDist - maxZ);
  const maxCamZ = Math.max(minCamZ + 100, fitDist - minZ);
  cam.near = Math.max(1, Math.min(baseNear, minCamZ * 0.25));
  cam.far = Math.max(cam.far || 50000, maxCamZ * 2.5);
  cam.updateProjectionMatrix();

  cam.position.copy(target).addScaledVector(dir, fitDist);
  cam.lookAt(target);
  cam.updateMatrixWorld(true);

  const ndcLimit = 0.84;
  let maxNdc = 0;
  for (const c of corners) {
    const p = c.clone().project(cam);
    maxNdc = Math.max(maxNdc, Math.abs(p.x), Math.abs(p.y));
  }
  if (maxNdc > ndcLimit) {
    const scale = maxNdc / ndcLimit;
    fitDist = Math.max(fitDist * scale, maxZ + (fitDist - maxZ) * scale, maxZ + cam.near * 2);
    const newMaxCamZ = Math.max(fitDist - minZ, 100);
    cam.far = Math.max(cam.far, newMaxCamZ * 2.5);
    cam.updateProjectionMatrix();
    cam.position.copy(target).addScaledVector(dir, fitDist);
    cam.lookAt(target);
    cam.updateMatrixWorld(true);
  }

  return { target, distance: fitDist, position: cam.position.clone() };
}

function captureCleanFrameSnapshot() {
  if (!currentPayload?.summary?.bounds_mm) return '';
  const bounds = currentPayload.summary.bounds_mm;
  const minV = new THREE.Vector3(...bounds.min);
  const maxV = new THREE.Vector3(...bounds.max);
  const coverBox = new THREE.Box3(minV, maxV);

  // Save state
  const prevBg = scene.background;
  const prevJointsVis = jointsGroup.visible;
  const prevAnnVis = annotationsGroup.visible;
  const prevMarkerVis = markerGroup.visible;
  const prevGridVis = groundAxesGroup.visible;
  const prevXray = xrayEnabled;
  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);
  const prevPixelRatio = renderer.getPixelRatio();
  const prevCamPos = camera.position.clone();
  const prevCamAspect = camera.aspect;
  const prevTarget = controls.target.clone();

  try {
    // Clean solid white-background frame shot
    jointsGroup.visible = false;
    annotationsGroup.visible = false;
    markerGroup.visible = false;
    groundAxesGroup.visible = false;
    scene.background = new THREE.Color(0xffffff);
    if (xrayEnabled) {
      xrayEnabled = false;
      updateProfileMaterials();
    }

    const snapW = 640;
    const snapH = 520;
    renderer.setPixelRatio(1);
    renderer.setSize(snapW, snapH, false);

    const snapCam = new THREE.PerspectiveCamera(40, snapW / snapH, 10, 50000);
    const dir = new THREE.Vector3(0.9, 0.58, 1.15).normalize();
    fitCameraToBox3(snapCam, coverBox, dir, 0.80);

    renderer.render(scene, snapCam);
    return renderer.domElement.toDataURL('image/png');
  } catch (err) {
    console.warn('captureCleanFrameSnapshot failed:', err);
    return '';
  } finally {
    scene.background = prevBg;
    jointsGroup.visible = prevJointsVis;
    annotationsGroup.visible = prevAnnVis;
    markerGroup.visible = prevMarkerVis;
    groundAxesGroup.visible = prevGridVis;
    if (prevXray !== xrayEnabled) {
      xrayEnabled = prevXray;
      updateProfileMaterials();
    }
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    camera.position.copy(prevCamPos);
    camera.aspect = prevCamAspect;
    camera.updateProjectionMatrix();
    controls.target.copy(prevTarget);
    controls.update();
    renderer.render(scene, camera);
  }
}

let undoStack = [];
let redoStack = [];

let activeBrush = 'inspect'; // 'inspect' | 'erase' | <process_key>
let activeListTab = 'joints'; // 'joints' | 'profiles'
let onlyUnannotated = false;

let xrayEnabled = false;
let jointsVisible = true;
let assemblyMode = false;
let asmLabelMode = 'length'; // 'length' | 'index' | 'bounds'
let asmBoundsOuter = true;
let asmBoundsInner = true;
let asmUnit = 'cm'; // 'cm' | 'mm'
let asmSize = 'md'; // 'xs' | 'sm' | 'md' | 'lg'
let asmSavedState = null;
let lastAssemblyBlob = null;
let lastAssemblyObjectUrl = '';
let toastTimer = null;

function showToast(msg, durationMs = 2600) {
  if (!toastBannerEl) return;
  toastBannerEl.textContent = msg;
  toastBannerEl.classList.remove('hidden');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastBannerEl.classList.add('hidden');
    toastTimer = null;
  }, durationMs);
}

const ASM_SIZE_CONFIGS = {
  xs: { fontSize: 6.8, subFontSize: 5.2, padX: 3.2, boxH: 12, dualBoxH: 17, lineWidth: 0.9, gapX: 2, gapY: 1.5, leaderThresh: 6, radius: 3.5 },
  sm: { fontSize: 10, subFontSize: 7.5, padX: 5, boxH: 17, dualBoxH: 24, lineWidth: 1.2, gapX: 4, gapY: 3, leaderThresh: 10, radius: 5 },
  md: { fontSize: 12.5, subFontSize: 9, padX: 6.5, boxH: 21, dualBoxH: 29, lineWidth: 1.4, gapX: 4, gapY: 3, leaderThresh: 10, radius: 6 },
  lg: { fontSize: 15, subFontSize: 10.5, padX: 8, boxH: 25, dualBoxH: 34, lineWidth: 1.6, gapX: 5, gapY: 4, leaderThresh: 12, radius: 6 },
};

const ASM_SPEC_STYLES = [
  { prefix: 'A', label: '实线白底', fill: 'rgba(255, 255, 255, 0.97)', dash: [], doubleBorder: false },
  { prefix: 'B', label: '虚线浅底', fill: 'rgba(241, 245, 249, 0.97)', dash: [4, 2.5], doubleBorder: false },
  { prefix: 'C', label: '双线淡黄', fill: 'rgba(254, 249, 195, 0.97)', dash: [], doubleBorder: true },
  { prefix: 'D', label: '点线淡蓝', fill: 'rgba(239, 246, 255, 0.97)', dash: [1.8, 2.2], doubleBorder: false },
];

const ASM_PALETTE = [
  '#dc2626', '#2563eb', '#059669', '#d97706', '#7c3aed',
  '#0891b2', '#be185d', '#4f46e5', '#65a30d', '#ea580c',
];
const CIRCLED_IDX = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '⑯', '⑰', '⑱', '⑲', '⑳'];
let profileMeshes = [];
let pickableJointObjects = []; // hit spheres + outer arrows
let visualByJointId = new Map(); // joint_id -> { dot, ring }
let occludedJointIds = new Set();
let hoveredJointId = null;
let hoveredProfileId = null;
let selectedProfileId = null;
let selectedJointIds = new Set();

const COLORS = {
  profileDefault: 0xdde3ea,
  profileHover: 0xbfdbfe,
  profileHoverSrc: 0x7dd3fc,
  profileHoverDst: 0xfde68a,
  profileSelected: 0x3b82f6,
  edgeDefault: 0x1f2937,
  jointUnannotated: 0x06b6d4, // Bright cyan so unannotated arrows pop clearly
  jointOutline: 0xffffff,
  jointHover: 0xfacc15,
  jointSelected: 0xef4444,
  manualHole: 0xd946ef,
};

function getProcessColor(processKey) {
  const hex = rulesConfig?.processes?.[processKey]?.color;
  if (typeof hex === 'string' && hex.startsWith('#')) {
    return parseInt(hex.slice(1), 16);
  }
  return COLORS.jointUnannotated;
}

function getProcessLabel(processKey) {
  return rulesConfig?.processes?.[processKey]?.label || processKey;
}

function snapshotState() {
  return JSON.stringify({ annotations, manualHoles, orderMeta, derivedOverrides, spareOverrides, customItems, assemblyOverrides });
}

function pushHistory() {
  undoStack.push(snapshotState());
  if (undoStack.length > 60) undoStack.shift();
  redoStack = [];
  updateUndoButtons();
}

function restoreSnapshot(snapStr) {
  const s = JSON.parse(snapStr);
  annotations = s.annotations || {};
  manualHoles = s.manualHoles || [];
  orderMeta = s.orderMeta || defaultOrderMeta();
  derivedOverrides = s.derivedOverrides || {};
  spareOverrides = s.spareOverrides || {};
  customItems = s.customItems || [];
  assemblyOverrides = s.assemblyOverrides || { span_axis_mode: 'auto', profile_step_map: {}, step_titles: {}, step_cameras: {} };
  updateUndoButtons();
  refreshCompiled();
}

function updateUndoButtons() {
  btnUndo.disabled = undoStack.length === 0;
  btnRedo.disabled = redoStack.length === 0;
  if (mBtnUndo) mBtnUndo.disabled = undoStack.length === 0;
  if (mBtnRedo) mBtnRedo.disabled = redoStack.length === 0;
}

function updateToggleButtons() {
  btnToggleXray.classList.toggle('active', xrayEnabled);
  btnToggleXray.textContent = xrayEnabled ? '半透明: 开' : '半透明: 关';
  btnToggleJoints.classList.toggle('active', jointsVisible);
  btnToggleJoints.textContent = jointsVisible ? '节点: 显示' : '节点: 隐藏';
  if (mBtnToggleXray) {
    mBtnToggleXray.classList.toggle('active', xrayEnabled);
    mBtnToggleXray.textContent = xrayEnabled ? '半透明: 开' : '半透明: 关';
  }
  if (mBtnToggleJoints) {
    mBtnToggleJoints.classList.toggle('active', jointsVisible);
    mBtnToggleJoints.textContent = jointsVisible ? '节点: 显示' : '节点: 隐藏';
  }
}

function getMobileBrushShortLabel(brush) {
  if (brush === 'inspect') return '查看';
  if (brush === 'erase') return '清除';
  const lbl = getProcessLabel(brush) || brush;
  return lbl.split('+')[0].slice(0, 6);
}

function getMobileBrushDotColor(brush) {
  if (brush === 'inspect') return '#60a5fa';
  if (brush === 'erase') return '#f87171';
  return rulesConfig?.processes?.[brush]?.color || '#60a5fa';
}

function setActiveBrush(brush) {
  activeBrush = brush;
  brushBarEl.querySelectorAll('.brush-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.brush === brush);
  });
  if (mobileBrushListEl) {
    mobileBrushListEl.querySelectorAll('.sheet-list-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.brush === brush);
    });
  }
  if (mobileBrushTextEl) {
    mobileBrushTextEl.textContent = `画笔：${getMobileBrushShortLabel(brush)}`;
  }
  if (mobileBrushDotEl) {
    mobileBrushDotEl.style.background = getMobileBrushDotColor(brush);
  }
  if (brush === 'inspect') {
    brushHintEl.textContent = '查看模式：点击节点或型材查看详情，或切换工艺画笔连续点击标注';
  } else if (brush === 'erase') {
    brushHintEl.textContent = '清除画笔：直接单击 3D 高亮节点或右侧清单行即可清除标注';
  } else {
    brushHintEl.textContent = `画笔 [${getProcessLabel(brush)}]：直接单击 3D 高亮节点或右侧清单行立即标注`;
  }
}

function renderBrushButtons() {
  processBrushSlotsEl.innerHTML = '';
  for (const [key, def] of Object.entries(rulesConfig?.processes || {})) {
    const btn = document.createElement('button');
    btn.className = 'brush-btn';
    btn.dataset.brush = key;
    btn.innerHTML = `<span class="color-dot" style="background:${def.color};margin-right:0"></span>${def.label}`;
    btn.addEventListener('click', () => setActiveBrush(key));
    processBrushSlotsEl.appendChild(btn);
  }
  brushBarEl.querySelectorAll('[data-brush="inspect"], [data-brush="erase"]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveBrush(btn.dataset.brush));
  });

  if (mobileBrushListEl) {
    mobileBrushListEl.innerHTML = '';
    const items = [
      { key: 'inspect', label: '查看 / 选择', color: '#60a5fa' },
      ...Object.entries(rulesConfig?.processes || {}).map(([key, def]) => ({
        key,
        label: def.label,
        color: def.color,
      })),
      { key: 'erase', label: '清除标注', color: '#f87171' },
    ];
    for (const item of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `sheet-list-btn${activeBrush === item.key ? ' active' : ''}`;
      btn.dataset.brush = item.key;
      btn.innerHTML = `<span class="color-dot" style="background:${item.color};margin-right:0"></span><span>${item.label}</span>`;
      btn.addEventListener('click', () => {
        setActiveBrush(item.key);
        closeSheet(mobileBrushSheetEl);
      });
      mobileBrushListEl.appendChild(btn);
    }
  }
}

const TEXTURE_MAP_KEYS = [
  'map', 'alphaMap', 'aoMap', 'bumpMap', 'displacementMap',
  'emissiveMap', 'envMap', 'lightMap', 'metalnessMap', 'normalMap', 'roughnessMap',
];

function clearGroup(group) {
  const geoms = new Set();
  const mats = new Set();
  const texs = new Set();
  while (group.children.length > 0) {
    const child = group.children.pop();
    child.traverse((node) => {
      if (node.geometry) geoms.add(node.geometry);
      if (node.material) {
        const list = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of list) {
          if (!m) continue;
          mats.add(m);
          for (const tk of TEXTURE_MAP_KEYS) {
            if (m[tk] && typeof m[tk].dispose === 'function') texs.add(m[tk]);
          }
        }
      }
    });
  }
  for (const t of texs) t.dispose();
  for (const m of mats) m.dispose();
  for (const g of geoms) g.dispose();
}

function getBaseModule(w, h) {
  const rawBase = Math.min(w, h);
  for (const std of [20, 30, 40]) {
    if (Math.abs(rawBase - std) <= 1.0) return std;
  }
  for (const std of [40, 30, 20]) {
    if (rawBase >= std * 2 - 1.0 && Math.abs(rawBase / std - Math.round(rawBase / std)) <= 0.05) {
      return std;
    }
  }
  return rawBase;
}

function buildSlotStripsGroup(w, len, h) {
  const group = new THREE.Group();
  group.userData = { isSlotStrips: true };
  const base = getBaseModule(w, h);
  const slotW = Math.max(2.4, base * 0.22);
  const countW = Math.max(1, Math.round(w / base));
  const countH = Math.max(1, Math.round(h / base));
  const eps = 0.12; // Slight outward offset prevents z-fighting

  const stripMat = new THREE.MeshBasicMaterial({
    color: 0x3f4652,
    transparent: true,
    opacity: xrayEnabled ? 0.22 : 0.92,
    depthWrite: !xrayEnabled,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // +X / -X faces (width = h along Z, countH strips)
  const geomX = new THREE.PlaneGeometry(slotW, Math.max(1, len - 0.4));
  for (const sign of [1, -1]) {
    for (let i = 0; i < countH; i++) {
      const zOff = ((i + 0.5) / countH - 0.5) * h;
      const m = new THREE.Mesh(geomX, stripMat);
      m.position.set(sign * (w / 2 + eps), 0, zOff);
      m.rotation.y = sign > 0 ? Math.PI / 2 : -Math.PI / 2;
      group.add(m);
    }
  }

  // +Z / -Z faces (width = w along X, countW strips)
  const geomZ = new THREE.PlaneGeometry(slotW, Math.max(1, len - 0.4));
  for (const sign of [1, -1]) {
    for (let i = 0; i < countW; i++) {
      const xOff = ((i + 0.5) / countW - 0.5) * w;
      const m = new THREE.Mesh(geomZ, stripMat);
      m.position.set(xOff, 0, sign * (h / 2 + eps));
      if (sign < 0) m.rotation.y = Math.PI;
      group.add(m);
    }
  }

  // ±Y end faces: dark circular core holes at every (ix, iy) slot center
  const holeR = Math.max(2.0, base * 0.15);
  const holeGeom = new THREE.CircleGeometry(holeR, 16);
  for (const sign of [1, -1]) {
    for (let iy = 0; iy < countH; iy++) {
      const zOff = ((iy + 0.5) / countH - 0.5) * h;
      for (let ix = 0; ix < countW; ix++) {
        const xOff = ((ix + 0.5) / countW - 0.5) * w;
        const hMesh = new THREE.Mesh(holeGeom, stripMat);
        hMesh.position.set(xOff, sign * (len / 2 + eps), zOff);
        hMesh.rotation.x = sign > 0 ? -Math.PI / 2 : Math.PI / 2;
        group.add(hMesh);
      }
    }
  }

  return group;
}

function makeStartZeroSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#16a34a';
  ctx.beginPath();
  ctx.arc(64, 64, 52, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 68px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('0', 64, 68);
  const tex = new THREE.CanvasTexture(canvas);
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sprite.scale.set(90, 90, 1);
  sprite.renderOrder = 999;
  return sprite;
}

function getProfileById(id) {
  return currentPayload?.model?.profiles?.find((p) => p.id === id) || null;
}

function getFaceInfoOnProfile(profile, face) {
  const ax = new THREE.Vector3(...profile.axis_x);
  const ay = new THREE.Vector3(...profile.axis_y);
  const az = new THREE.Vector3(...profile.axis_z);
  const start = new THREE.Vector3(...profile.start_xyz);
  if (face === 'A') return { normal: ax.clone(), halfDist: profile.section_w / 2, start, ay };
  if (face === 'C') return { normal: ax.clone().negate(), halfDist: profile.section_w / 2, start, ay };
  if (face === 'B') return { normal: az.clone(), halfDist: profile.section_h / 2, start, ay };
  return { normal: az.clone().negate(), halfDist: profile.section_h / 2, start, ay };
}

const OPP_FACE_MAP = { A: 'C', C: 'A', B: 'D', D: 'B' };

function isPointInsideProfileOBB(pt, profile, tol = 1.0) {
  const sx = pt.x - profile.start_xyz[0];
  const sy = pt.y - profile.start_xyz[1];
  const sz = pt.z - profile.start_xyz[2];
  const u = sx * profile.axis_x[0] + sy * profile.axis_x[1] + sz * profile.axis_x[2];
  const v = sx * profile.axis_y[0] + sy * profile.axis_y[1] + sz * profile.axis_y[2];
  const w = sx * profile.axis_z[0] + sy * profile.axis_z[1] + sz * profile.axis_z[2];
  return (
    Math.abs(u) <= profile.section_w / 2 + tol &&
    v >= -tol &&
    v <= profile.length_mm + tol &&
    Math.abs(w) <= profile.section_h / 2 + tol
  );
}

function inferPrimarySeries(model) {
  const counts = {};
  for (const p of model?.profiles || []) {
    const base = getBaseModule(p.section_w || 40, p.section_h || 40);
    const s = base <= 22 ? '20' : base <= 33 ? '30' : '40';
    counts[s] = (counts[s] || 0) + 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || '40';
}

function buildSeriesDefaultExtras(series = '40', surface = '银白') {
  const s = ['20', '30', '40'].includes(String(series)) ? String(series) : '40';
  const bolt = s === '20' ? 'M5' : s === '30' ? 'M6' : 'M8';
  const surf = String(surface || '银白').trim() || '银白';
  return [
    { id: `corner_bracket_${s}`, name: `${s}${surf}角码`, spec: `${s}×${s}`, unit: '个', per_set_qty: 0, multiply_by_sets: true, spare_qty: 0 },
    { id: `bracket_screw_${s}`, name: '角码配丝', spec: bolt, unit: '颗', per_set_qty: 0, multiply_by_sets: true, spare_qty: 0 },
    { id: `bracket_nut_${s}`, name: '角码配母', spec: `${s}系列 ${bolt}`, unit: '颗', per_set_qty: 0, multiply_by_sets: true, spare_qty: 0 },
    { id: `end_cap_${s}`, name: `${s}顶盖/堵头`, spec: `${s}×${s}`, unit: '个', per_set_qty: 0, multiply_by_sets: true, spare_qty: 0 },
    { id: `leveling_foot_${s}`, name: `${s}脚套`, spec: `${s}×${s}`, unit: '个', per_set_qty: 0, multiply_by_sets: true, spare_qty: 0 },
    { id: 'tool_hex', name: '随货工具', spec: '内六角扳手', unit: '把', per_set_qty: 0, multiply_by_sets: false, spare_qty: 0 },
  ];
}

function inferDefaultFinish() {
  return '银白';
}

function profileVisualScale(profile) {
  if (!profile) return 1.0;
  return Math.max(0.5, Math.min(profile.section_w, profile.section_h) / 40);
}

function isOuterEntryOccluded(joint, dstProfile) {
  const thickness = (joint.dst_face === 'A' || joint.dst_face === 'C')
    ? dstProfile.section_w
    : dstProfile.section_h;
  const normal = new THREE.Vector3(...joint.normal_xyz).normalize();
  const contact = new THREE.Vector3(...joint.contact_point_xyz);
  const oppPoint = contact.clone().addScaledVector(normal, -thickness);

  // Relative sampling distances so 2020 / 3030 / 4040 all detect occlusion accurately
  const sample1 = oppPoint.clone().addScaledVector(normal, -thickness * 0.6);
  const sample2 = oppPoint.clone().addScaledVector(normal, -thickness * 1.4);

  for (const p of currentPayload?.model?.profiles || []) {
    if (p.id === dstProfile.id) continue;
    if (isPointInsideProfileOBB(sample1, p) || isPointInsideProfileOBB(sample2, p)) {
      return true;
    }
  }

  // Also flag opposing cross-joint seated directly on dst_opposite_face
  const oppFace = OPP_FACE_MAP[joint.dst_face];
  for (const other of currentPayload?.joints || []) {
    if (other.joint_id === joint.joint_id) continue;
    // Sibling slot holes on the same profile end do not occlude each other
    if (other.src_profile_id === joint.src_profile_id && other.src_end === joint.src_end) continue;
    if (
      other.dst_profile_id === joint.dst_profile_id &&
      other.dst_face === oppFace &&
      Math.abs(other.dst_offset_mm - joint.dst_offset_mm) < thickness * 0.625
    ) {
      return true;
    }
  }
  return false;
}

function applyLocalXray(group, isOccluded) {
  if (!isOccluded) return;
  const clonedMap = new Map();
  group.traverse((node) => {
    if (node.isMesh && node.material && node.material.visible !== false) {
      const oldMat = node.material;
      let nextMat = clonedMap.get(oldMat);
      if (!nextMat) {
        nextMat = oldMat.clone();
        nextMat.depthTest = false;
        nextMat.transparent = true;
        nextMat.opacity = 0.88;
        clonedMap.set(oldMat, nextMat);
      }
      node.material = nextMat;
      node.renderOrder = 920;
    }
  });
  for (const oldMat of clonedMap.keys()) {
    oldMat.dispose();
  }
}

function buildRealisticScrew(joint, dstProfile, colorHex, isHighlighted, variant, isOccluded = false) {
  // Build realistic 3D socket screw positioned on dst_opposite_face,
  // head facing outward (-normal), threaded tip pointing inward (+normal) toward src end.
  // variant: 'long' (socket-cap cup head, ~126mm) | 'short' (button head + elastic clip, ~88mm)
  const thickness = (joint.dst_face === 'A' || joint.dst_face === 'C')
    ? dstProfile.section_w
    : dstProfile.section_h;
  const normal = new THREE.Vector3(...joint.normal_xyz).normalize();
  const contact = new THREE.Vector3(...joint.contact_point_xyz);
  const oppPoint = contact.clone().addScaledVector(normal, -thickness);

  const hoverGap = 6;
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: isHighlighted ? colorHex : 0x000000,
    emissiveIntensity: isHighlighted ? 0.35 : 0.0,
    metalness: 0.35,
    roughness: 0.32,
  });
  const threadMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: isHighlighted ? colorHex : 0x000000,
    emissiveIntensity: isHighlighted ? 0.25 : 0.0,
    metalness: 0.45,
    roughness: 0.45,
  });
  // Dark hex recess stays dark regardless of hover/selection highlight
  const hexMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78 });

  const pickables = [];
  const bind = (mesh) => {
    mesh.userData = { kind: 'joint', id: joint.joint_id, data: joint };
    group.add(mesh);
    pickables.push(mesh);
    return mesh;
  };

  let totalLen = 84;

  if (variant === 'long') {
    totalLen = 84;
    // Cup head (圆柱头): r=15.3 (18*0.85), h=24 (16*1.5), inner face flush with shaft at y=16 (y: -8..16)
    const headGeom = new THREE.CylinderGeometry(15.3, 15.3, 24, 24);
    const head = bind(new THREE.Mesh(headGeom, bodyMat));
    head.position.y = 4;
    head.add(new THREE.LineSegments(new THREE.EdgesGeometry(headGeom, 25), edgeMat));

    // Inner hex recess scaled by 0.85 (r=8.075) and shifted out to new end face (y=-8, protruding 0.8mm)
    const hex = new THREE.Mesh(new THREE.CylinderGeometry(8.075, 8.075, 2, 6), hexMat);
    hex.position.y = -7.8;
    group.add(hex);

    // Long threaded shaft: r=10, len=64 (y: 16..80)
    const shaft = bind(new THREE.Mesh(new THREE.CylinderGeometry(10, 10, 64, 18), bodyMat));
    shaft.position.y = 48;

    // 5 thread rings evenly spaced along shaft
    const ringGeom = new THREE.TorusGeometry(10.2, 1.2, 6, 18);
    ringGeom.rotateX(Math.PI / 2);
    for (let i = 0; i < 5; i++) {
      const y = 24 + (i * 48) / 4;
      const ring = new THREE.Mesh(ringGeom, threadMat);
      ring.position.y = y;
      group.add(ring);
    }

    // 4mm tip chamfer (y: 80..84)
    const tip = bind(new THREE.Mesh(new THREE.CylinderGeometry(7, 10, 4, 18), bodyMat));
    tip.position.y = 82;
  } else {
    totalLen = 58;
    // Button head (半圆头/蘑菇头): dome facing -Y outward, base at y=13
    const domeGeom = new THREE.SphereGeometry(20, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    const dome = bind(new THREE.Mesh(domeGeom, bodyMat));
    dome.rotation.x = Math.PI;
    dome.scale.set(1, 0.65, 1);
    dome.position.y = 13;

    // Dark hex recess protruding slightly at dome apex (y≈0)
    const hex = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 2.2, 6), hexMat);
    hex.position.y = 0.3;
    group.add(hex);

    // Elastic fastener clip anchored flush at button head base (y=13), uniformly scaled 1.5x
    const clipMat = new THREE.MeshStandardMaterial({
      color: isHighlighted ? 0xfbbf24 : 0x475569,
      metalness: 0.5,
      roughness: 0.4,
    });
    const clipGroup = new THREE.Group();
    clipGroup.position.y = 13;
    clipGroup.scale.setScalar(1.5);
    group.add(clipGroup);
    const bindClip = (mesh) => {
      mesh.userData = { kind: 'joint', id: joint.joint_id, data: joint };
      clipGroup.add(mesh);
      pickables.push(mesh);
      return mesh;
    };
    const plateGeom = new THREE.BoxGeometry(28, 3.5, 18);
    const plate = bindClip(new THREE.Mesh(plateGeom, clipMat));
    plate.position.y = 1.75;
    plate.add(new THREE.LineSegments(new THREE.EdgesGeometry(plateGeom), edgeMat));

    // Bent side tabs echoing the elastic fastener ears
    const tabGeom = new THREE.BoxGeometry(3.2, 8.5, 14);
    for (const sx of [-1, 1]) {
      const tab = bindClip(new THREE.Mesh(tabGeom, clipMat));
      tab.position.set(sx * 13.4, 6.6, 0);
      tab.rotation.z = sx * -0.14;
    }

    // Short threaded shaft: r=9.5, len=42 (y: 13..55)
    const shaft = bind(new THREE.Mesh(new THREE.CylinderGeometry(9.5, 9.5, 42, 18), bodyMat));
    shaft.position.y = 34;

    // 3 thread rings evenly spaced along shaft
    const ringGeom = new THREE.TorusGeometry(9.7, 1.2, 6, 18);
    ringGeom.rotateX(Math.PI / 2);
    for (let i = 0; i < 3; i++) {
      const y = 25 + (i * 22) / 2;
      const ring = new THREE.Mesh(ringGeom, threadMat);
      ring.position.y = y;
      group.add(ring);
    }

    // 3mm tip chamfer (y: 55..58)
    const tip = bind(new THREE.Mesh(new THREE.CylinderGeometry(6.5, 9.5, 3, 18), bodyMat));
    tip.position.y = 56.5;
  }

  // Transparent cylinder collider covering the entire screw assembly
  const headOut = variant === 'long' ? 8 : 0;
  const hitCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(26, 26, totalLen + 12 + headOut, 10),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitCyl.position.y = (totalLen - headOut) / 2;
  hitCyl.userData = { kind: 'joint', id: joint.joint_id, data: joint };
  group.add(hitCyl);
  pickables.unshift(hitCyl);

  const sc = profileVisualScale(dstProfile);
  const tailPos = oppPoint.clone().addScaledVector(normal, -(totalLen * sc + hoverGap * sc));
  group.scale.setScalar(sc);
  group.position.copy(tailPos);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  applyLocalXray(group, isOccluded);

  return { group, pickables };
}

function buildOuterArrow(joint, dstProfile, colorHex, isHighlighted, isOccluded = false) {
  // Subtle clickable outer stub arrow used for unannotated joints only
  const thickness = (joint.dst_face === 'A' || joint.dst_face === 'C')
    ? dstProfile.section_w
    : dstProfile.section_h;
  const normal = new THREE.Vector3(...joint.normal_xyz).normalize();
  const contact = new THREE.Vector3(...joint.contact_point_xyz);
  const oppPoint = contact.clone().addScaledVector(normal, -thickness);

  const arrowLen = 85;
  const hoverGap = 8;
  const shaftLen = 52;
  const coneLen = 33;
  const shaftRadius = isHighlighted ? 10 : 7.5;
  const coneRadius = isHighlighted ? 23 : 18;
  const hitRadius = 28;

  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: isHighlighted ? colorHex : 0x000000,
    emissiveIntensity: isHighlighted ? 0.35 : 0.0,
    roughness: 0.3,
    transparent: true,
    opacity: 0.9,
  });

  const pickables = [];

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(shaftRadius, shaftRadius, shaftLen, 12), mat);
  shaft.position.y = shaftLen / 2;
  shaft.userData = { kind: 'joint', id: joint.joint_id, data: joint };
  group.add(shaft);
  pickables.push(shaft);

  const cone = new THREE.Mesh(new THREE.ConeGeometry(coneRadius, coneLen, 14), mat);
  cone.position.y = shaftLen + coneLen / 2;
  cone.userData = { kind: 'joint', id: joint.joint_id, data: joint };
  group.add(cone);
  pickables.push(cone);

  const hitCyl = new THREE.Mesh(
    new THREE.CylinderGeometry(hitRadius, hitRadius, arrowLen + 18, 10),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitCyl.position.y = arrowLen / 2;
  hitCyl.userData = { kind: 'joint', id: joint.joint_id, data: joint };
  group.add(hitCyl);
  pickables.unshift(hitCyl);

  const sc = profileVisualScale(dstProfile);
  const tailPos = oppPoint.clone().addScaledVector(normal, -(arrowLen * sc + hoverGap * sc));
  group.scale.setScalar(sc);
  group.position.copy(tailPos);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
  applyLocalXray(group, isOccluded);

  return { group, pickables };
}

function buildWhistleMarkerAssembly(worldPos, normal, colorHex, isHighlighted, joint, sc = 1.0) {
  const group = new THREE.Group();
  const n = normal.clone().normalize();
  group.position.copy(worldPos);
  group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  group.scale.setScalar(sc);

  const radius = isHighlighted ? 17 : 15;
  const tube = isHighlighted ? 4.8 : 4.2;

  // Bold unlit torus ring
  const torus = new THREE.Mesh(
    new THREE.TorusGeometry(radius, tube, 12, 24),
    new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false })
  );
  torus.renderOrder = 912;
  torus.userData = { kind: 'joint', id: joint.joint_id, data: joint };
  group.add(torus);

  // Crisp white outer outline ring
  const outline = new THREE.Mesh(
    new THREE.TorusGeometry(radius + tube * 0.85, 1.5, 8, 24),
    new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false })
  );
  outline.renderOrder = 911;
  group.add(outline);

  // Translucent inner fill disc for high visibility from panoramic angles
  const disc = new THREE.Mesh(
    new THREE.CircleGeometry(radius - tube * 0.4, 24),
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: isHighlighted ? 0.55 : 0.35,
      side: THREE.DoubleSide,
      depthTest: false,
    })
  );
  disc.renderOrder = 910;
  group.add(disc);

  // Generous invisible click sphere
  const hitSphere = new THREE.Mesh(
    new THREE.SphereGeometry(26, 10, 8),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitSphere.userData = { kind: 'joint', id: joint.joint_id, data: joint };
  group.add(hitSphere);

  return { group, pickables: [hitSphere, torus] };
}

function buildSideMarkerRing(worldPos, normal, colorHex, radius = 14) {
  const geom = new THREE.TorusGeometry(radius, 3.6, 10, 20);
  const mat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.copy(worldPos);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());
  mesh.renderOrder = 910;
  return mesh;
}

function updateJointHoverScale() {
  for (const [jid, vis] of visualByJointId.entries()) {
    const isSel = selectedJointIds.has(jid);
    const isHov = hoveredJointId === jid;
    const s = isSel ? 1.45 : isHov ? 1.32 : 1.0;
    vis.dot.scale.set(s, s, s);
    vis.ring.scale.set(s, s, s);
    const color = isSel ? COLORS.jointSelected : isHov ? COLORS.jointHover : vis.baseColor;
    vis.dot.material.color.setHex(color);
  }
}

function rebuildJointAndAnnotationVisuals() {
  clearGroup(jointsGroup);
  clearGroup(annotationsGroup);
  pickableJointObjects = [];
  visualByJointId.clear();
  occludedJointIds.clear();
  if (!currentPayload) return;

  // Base locating pin geometries cached per scaled radius (prevents multi-slot overlap)
  const dotGeomCache = new Map();
  const ringGeomCache = new Map();
  const getScaledPinGeoms = (baseMm) => {
    const r = Math.min(5, Math.max(2.6, Number(baseMm || 40) * 0.22));
    const key = r.toFixed(2);
    if (!dotGeomCache.has(key)) {
      dotGeomCache.set(key, new THREE.SphereGeometry(r, 10, 8));
      ringGeomCache.set(key, new THREE.SphereGeometry(r + 1.8, 10, 8));
    }
    return { visDotGeom: dotGeomCache.get(key), ringGeom: ringGeomCache.get(key) };
  };

  const activeStepJointSet = (previewMode && assemblyPlan?.steps?.[previewStepIdx])
    ? new Set(assemblyPlan.steps[previewStepIdx].joint_ids)
    : null;

  for (const j of currentPayload.joints) {
    if (activeStepJointSet && !activeStepJointSet.has(j.joint_id)) continue;
    const { visDotGeom, ringGeom } = getScaledPinGeoms(j.slot_base_mm);
    const ann = annotations[j.joint_id];
    const isSel = selectedJointIds.has(j.joint_id);
    const isHov = hoveredJointId === j.joint_id;
    const processKey = ann?.process || null;
    const baseColor = processKey ? getProcessColor(processKey) : COLORS.jointUnannotated;
    const displayColor = isSel ? COLORS.jointSelected : isHov ? COLORS.jointHover : baseColor;

    // 1. Subtle white outline + tiny locating dot at seam center
    const ringMat = new THREE.MeshBasicMaterial({
      color: COLORS.jointOutline,
      depthTest: false,
      transparent: true,
      opacity: 0.75,
    });
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.position.set(...j.contact_point_xyz);
    ring.renderOrder = 899;
    ring.userData.jointId = j.joint_id;
    jointsGroup.add(ring);

    const dotMat = new THREE.MeshBasicMaterial({
      color: displayColor,
      depthTest: false,
      transparent: true,
      opacity: processKey ? 0.92 : 0.72,
    });
    const dot = new THREE.Mesh(visDotGeom, dotMat);
    dot.position.set(...j.contact_point_xyz);
    dot.renderOrder = 900;
    dot.userData.jointId = j.joint_id;
    jointsGroup.add(dot);

    visualByJointId.set(j.joint_id, { dot, ring, baseColor });

    // 2. Primary pickable target = realistic 3D screw (or paired whistle rings / unannotated stub arrow)
    const dstP = getProfileById(j.dst_profile_id);
    const isOccluded = dstP ? isOuterEntryOccluded(j, dstP) : false;
    if (isOccluded) occludedJointIds.add(j.joint_id);

    if (processKey === 'countersunk_long_screw') {
      if (dstP) {
        const { group, pickables } = buildRealisticScrew(j, dstP, baseColor, isSel || isHov, 'long', isOccluded);
        group.userData.jointId = j.joint_id;
        annotationsGroup.add(group);
        pickableJointObjects.push(...pickables);
      }
    } else if (processKey === 'through_short_screw_fastener') {
      if (dstP) {
        const { group, pickables } = buildRealisticScrew(j, dstP, baseColor, isSel || isHov, 'short', isOccluded);
        group.userData.jointId = j.joint_id;
        annotationsGroup.add(group);
        pickableJointObjects.push(...pickables);
      }
    } else if (processKey === 'double_whistle_hole') {
      const srcP = getProfileById(j.src_profile_id);
      if (srcP) {
        const pairStr = ann.whistle_face_pair || getValidWhistleFacePair(srcP, dstP);
        let faces = pairStr.split('+').map((s) => s.trim()).filter(Boolean);
        const defaultCount = getDefaultWhistleFaceCount(srcP, pairStr);
        const faceCount = ann.whistle_face_count !== undefined
          ? (Number(ann.whistle_face_count) === 2 ? 2 : 1)
          : defaultCount;
        const relSlot = new THREE.Vector3(...j.contact_point_xyz).sub(new THREE.Vector3(...srcP.start_xyz));
        if (faceCount === 1 && faces.length === 2) {
          let sideIdx = 0;
          if (ann.whistle_single_side !== undefined) {
            sideIdx = Number(ann.whistle_single_side) === 1 ? 1 : 0;
          } else {
            const fi0 = getFaceInfoOnProfile(srcP, faces[0]);
            const slotOff = relSlot.dot(fi0.normal);
            sideIdx = Math.abs(slotOff) > 0.5 ? (slotOff >= 0 ? 0 : 1) : (fi0.normal.y >= 0 ? 0 : 1);
          }
          faces = [faces[sideIdx]];
        }
        const distEnd = rulesConfig?.profiles?.[srcP.profile_type]?.double_whistle_hole?.whistle_hole?.dist_from_end_mm
          ?? rulesConfig?.profiles?.default?.double_whistle_hole?.whistle_hole?.dist_from_end_mm
          ?? 33.0;
        const off = j.src_end === 'start' ? distEnd : srcP.length_mm - distEnd;
        const ringColor = isSel ? 0xfacc15 : isHov ? 0x86efac : 0x22c55e;
        const wScale = profileVisualScale(srcP);
        const ringCenters = [];
        for (const f of faces) {
          const fi = getFaceInfoOnProfile(srcP, f);
          const crossAxis = fi.normal.clone().cross(fi.ay).normalize();
          const slotShift = relSlot.dot(crossAxis);
          const pos = fi.start
            .clone()
            .addScaledVector(fi.ay, off)
            .addScaledVector(crossAxis, slotShift)
            .addScaledVector(fi.normal, fi.halfDist + 3.0);
          ringCenters.push(pos);
          const { group, pickables } = buildWhistleMarkerAssembly(pos, fi.normal, ringColor, isSel || isHov, j, wScale);
          group.userData.jointId = j.joint_id;
          annotationsGroup.add(group);
          pickableJointObjects.push(...pickables);
        }
        // Thin bright green connector line between paired whistle holes (visible through profiles)
        if (ringCenters.length === 2) {
          const lineGeom = new THREE.BufferGeometry().setFromPoints(ringCenters);
          const lineMat = new THREE.LineBasicMaterial({
            color: ringColor,
            depthTest: false,
            transparent: true,
            opacity: 0.9,
          });
          const linkLine = new THREE.Line(lineGeom, lineMat);
          linkLine.renderOrder = 909;
          linkLine.userData.jointId = j.joint_id;
          annotationsGroup.add(linkLine);
        }
      }
    } else if (dstP) {
      // Subtle clickable outer stub arrow on dst_opposite_face for unannotated joints
      const { group, pickables } = buildOuterArrow(j, dstP, displayColor, isSel || isHov, isOccluded);
      group.userData.jointId = j.joint_id;
      jointsGroup.add(group);
      pickableJointObjects.push(...pickables);
    }
  }

  // Manual hole markers (magenta rings; whistle_hole automatically shows paired opposite face)
  for (const mh of manualHoles) {
    const p = getProfileById(mh.profile_id);
    if (!p) continue;
    const oppMap = { A: 'C', C: 'A', B: 'D', D: 'B' };
    const facesToDraw = mh.op_type === 'whistle_hole' ? [mh.face, oppMap[mh.face]] : [mh.face];
    for (const f of facesToDraw) {
      const fi = getFaceInfoOnProfile(p, f);
      const pos = fi.start.clone().addScaledVector(fi.ay, Number(mh.offset_mm)).addScaledVector(fi.normal, fi.halfDist + 2.5);
      annotationsGroup.add(buildSideMarkerRing(pos, fi.normal, COLORS.manualHole, 15));
    }
  }

  updateJointHoverScale();
  const showMarkers = jointsVisible && !assemblyMode;
  jointsGroup.visible = showMarkers;
  annotationsGroup.visible = showMarkers;
  if (typeof applyAutoAnnotateSpotlight === 'function') {
    applyAutoAnnotateSpotlight({ syncProfiles: false });
  }
}

function buildSceneFromPayload(payload, resetCamera = true) {
  currentPayload = payload;
  selectedProfileId = null;
  selectedJointIds.clear();
  hoveredJointId = null;
  hoveredProfileId = null;
  profileMeshes = [];
  clearGroup(profilesGroup);
  clearGroup(markerGroup);

  for (const p of payload.model.profiles) {
    const geom = new THREE.BoxGeometry(p.section_w, p.length_mm, p.section_h);
    const mat = new THREE.MeshStandardMaterial({
      color: COLORS.profileDefault,
      metalness: 0.15,
      roughness: 0.62,
      transparent: xrayEnabled,
      opacity: xrayEnabled ? 0.28 : 1.0,
      depthWrite: !xrayEnabled,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.userData = { kind: 'profile', id: p.id, data: p };

    mesh.add(
      new THREE.LineSegments(
        new THREE.EdgesGeometry(geom),
        new THREE.LineBasicMaterial({ color: COLORS.edgeDefault, transparent: true, opacity: xrayEnabled ? 0.55 : 0.95 })
      )
    );
    mesh.add(buildSlotStripsGroup(p.section_w, p.length_mm, p.section_h));

    const cx = (p.start_xyz[0] + p.end_xyz[0]) / 2;
    const cy = (p.start_xyz[1] + p.end_xyz[1]) / 2;
    const cz = (p.start_xyz[2] + p.end_xyz[2]) / 2;
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(...p.axis_x),
      new THREE.Vector3(...p.axis_y),
      new THREE.Vector3(...p.axis_z)
    );
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(basis);
    mesh.matrix.setPosition(cx, cy, cz);
    mesh.userData.basePos = new THREE.Vector3(cx, cy, cz);

    profilesGroup.add(mesh);
    profileMeshes.push(mesh);
  }

  if (resetCamera) fitCameraToBounds(payload.summary.bounds_mm);
  updateProfileMaterials();
  refreshCompiled();
}

function fitCameraToBounds(bounds) {
  if (!bounds) return;
  const minV = new THREE.Vector3(...bounds.min);
  const maxV = new THREE.Vector3(...bounds.max);
  const center = minV.clone().add(maxV).multiplyScalar(0.5);
  const size = maxV.clone().sub(minV);
  const maxDim = Math.max(size.x, size.y, size.z, 200);
  const fovRad = THREE.MathUtils.degToRad(camera.fov);
  const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.42;
  const dir = DEFAULT_ISO_VIEW_DIR.clone();
  camera.position.copy(center).addScaledVector(dir, dist);
  camera.near = 10;
  camera.far = 50000;
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
  groundAxesGroup.position.set(center.x, 0, center.z);
}

function focusOnPoint(xyz) {
  const target = new THREE.Vector3(...xyz);
  const offset = camera.position.clone().sub(controls.target).normalize().multiplyScalar(Math.min(1200, camera.position.distanceTo(controls.target)));
  controls.target.copy(target);
  camera.position.copy(target).add(offset);
  controls.update();
}

function updateStartMarker() {
  clearGroup(markerGroup);
  if (!selectedProfileId || !currentPayload) return;
  const p = getProfileById(selectedProfileId);
  if (!p) return;
  const dot = new THREE.Mesh(
    new THREE.SphereGeometry(20, 16, 12),
    new THREE.MeshBasicMaterial({ color: 0x16a34a, depthTest: false })
  );
  dot.position.set(...p.start_xyz);
  dot.renderOrder = 998;
  markerGroup.add(dot);
  const sprite = makeStartZeroSprite();
  sprite.position.set(p.start_xyz[0], p.start_xyz[1] + 55, p.start_xyz[2]);
  markerGroup.add(sprite);
}

function updateProfileMaterials() {
  if (previewMode && (previewSubMode === 'explode' || previewExplodeFactor > 0)) {
    // Exploded view: all profiles crisp solid natural aluminum (no highlight / no wireframe)
    for (const m of profileMeshes) {
      m.visible = true;
      m.material.visible = true;
      m.material.color.setHex(COLORS.profileDefault);
      m.material.transparent = false;
      m.material.opacity = 1.0;
      m.material.depthWrite = true;
      m.material.needsUpdate = true;
      m.children.forEach((child) => {
        if (child.userData?.isSlotStrips) {
          child.visible = true;
          child.children.forEach((strip) => {
            if (strip.material) {
              strip.material.transparent = false;
              strip.material.opacity = 1.0;
              strip.material.depthWrite = true;
            }
          });
        } else if (child.material) {
          child.visible = true;
          child.material.color.setHex(COLORS.edgeDefault);
          child.material.transparent = false;
          child.material.opacity = 0.95;
        }
      });
    }
    return;
  }
  if (previewMode && assemblyPlan?.steps?.length) {
    const steps = assemblyPlan.steps;
    const curStep = steps[Math.min(previewStepIdx, steps.length - 1)];
    if (curStep.is_overview) {
      for (const m of profileMeshes) {
        m.visible = true;
        m.material.visible = true;
        m.material.color.setHex(COLORS.profileDefault);
        m.material.transparent = false;
        m.material.opacity = 1.0;
        m.material.depthWrite = true;
        m.material.needsUpdate = true;
        m.children.forEach((child) => {
          if (child.userData?.isSlotStrips) {
            child.visible = true;
            child.children.forEach((strip) => {
              if (strip.material) {
                strip.material.transparent = true;
                strip.material.opacity = 0.85;
                strip.material.depthWrite = true;
              }
            });
          } else if (child.material) {
            child.visible = true;
            child.material.color.setHex(COLORS.edgeDefault);
            child.material.transparent = false;
            child.material.opacity = 0.95;
          }
        });
      }
      updateStartMarker();
      return;
    }
    const curSet = new Set(curStep.highlight_profile_ids || curStep.new_profile_ids || curStep.profile_ids || []);
    const doneSet = new Set(curStep.existing_profile_ids || []);
    const visSet = new Set(curStep.visible_profile_ids || [...doneSet, ...curSet]);
    const isMultiAsm = (assemblyPlan.assemblies?.length || 0) > 1;
    const curAsmSet = isMultiAsm && Array.isArray(curStep.assembly_profile_ids) && curStep.assembly_profile_ids.length
      ? new Set(curStep.assembly_profile_ids.map(String))
      : null;

    for (const m of profileMeshes) {
      const pid = String(m.userData.id);
      if (curAsmSet && !curAsmSet.has(pid)) {
        m.visible = false;
        continue;
      }
      const isCur = curSet.has(pid);
      const isDone = !isCur && doneSet.has(pid);
      const isVis = visSet.has(pid);
      if (isCur) {
        m.visible = true;
        m.material.visible = true;
        m.material.color.setHex(0x2563eb);
        m.material.transparent = false;
        m.material.opacity = 1.0;
        m.material.depthWrite = true;
        m.material.needsUpdate = true;
        m.children.forEach((child, idx) => {
          if (child.userData?.isSlotStrips) {
            child.visible = true;
            child.children.forEach((strip) => {
              if (strip.material) {
                strip.material.transparent = true;
                strip.material.opacity = 0.85;
                strip.material.depthWrite = true;
              }
            });
          } else if (child.material) {
            child.visible = true;
            child.material.color.setHex(0x93c5fd);
            child.material.transparent = false;
            child.material.opacity = 1.0;
          }
        });
      } else if (isDone) {
        // Solid muted aluminum (NOT transparent, prevents muddy overlap!)
        m.visible = true;
        m.material.visible = true;
        m.material.color.setHex(0xc4cbd4);
        m.material.transparent = false;
        m.material.opacity = 1.0;
        m.material.depthWrite = true;
        m.material.needsUpdate = true;
        m.children.forEach((child) => {
          if (child.userData?.isSlotStrips) {
            child.visible = true;
            child.children.forEach((strip) => {
              if (strip.material) {
                strip.material.transparent = true;
                strip.material.opacity = 0.72;
                strip.material.depthWrite = true;
              }
            });
          } else if (child.material) {
            child.visible = true;
            child.material.color.setHex(COLORS.edgeDefault);
            child.material.transparent = true;
            child.material.opacity = 0.85;
          }
        });
      } else if (!isVis && previewShowUpcomingWireframe) {
        m.visible = true;
        m.material.visible = false;
        m.children.forEach((child) => {
          if (child.userData?.isSlotStrips) {
            child.visible = false;
          } else if (child.material) {
            child.visible = true;
            child.material.color.setHex(0x94a3b8);
            child.material.transparent = true;
            child.material.opacity = 0.28;
          }
        });
      } else {
        m.visible = false;
      }
    }
    updateStartMarker();
    return;
  }

  for (const m of profileMeshes) {
    m.visible = true;
    m.material.visible = true;
    m.children.forEach((child, idx) => {
      child.visible = true;
      if (!child.userData?.isSlotStrips && child.material && idx === 0) {
        child.material.color.setHex(COLORS.edgeDefault);
      }
    });
  }

  const hoveredJoint = hoveredJointId && currentPayload
    ? currentPayload.joints.find((j) => j.joint_id === hoveredJointId)
    : null;

  for (const m of profileMeshes) {
    const pid = m.userData.id;
    const isSel = selectedProfileId === pid;
    const isHov = hoveredProfileId === pid;
    const isHovSrc = hoveredJoint && hoveredJoint.src_profile_id === pid;
    const isHovDst = hoveredJoint && hoveredJoint.dst_profile_id === pid;
    const color = isSel
      ? COLORS.profileSelected
      : isHovSrc
      ? COLORS.profileHoverSrc
      : isHovDst
      ? COLORS.profileHoverDst
      : isHov
      ? COLORS.profileHover
      : COLORS.profileDefault;
    m.material.color.setHex(color);
    m.material.transparent = xrayEnabled;
    m.material.opacity = xrayEnabled ? (isSel || isHovSrc || isHovDst ? 0.55 : 0.28) : 1.0;
    m.material.depthWrite = !xrayEnabled;
    m.material.needsUpdate = true;
    m.children.forEach((child, idx) => {
      if (child.userData?.isSlotStrips) {
        const seenMats = new Set();
        child.children.forEach((strip) => {
          if (strip.material && !seenMats.has(strip.material)) {
            seenMats.add(strip.material);
            strip.material.transparent = true;
            strip.material.opacity = xrayEnabled ? 0.22 : 0.92;
            strip.material.depthWrite = !xrayEnabled;
          }
        });
      } else if (child.material) {
        child.material.transparent = true;
        child.material.opacity = xrayEnabled ? (idx === 0 ? 0.55 : 0.3) : (idx === 0 ? 0.95 : 0.6);
      }
    });
  }
  if (typeof applyAutoAnnotateSpotlight === 'function' && isAutoAnnotateSpotlightActive()) {
    applyAutoAnnotateSpotlight({ syncProfiles: true, skipFallbackUpdate: true });
  }
  updateStartMarker();
}

function refreshCompiled() {
  if (!currentPayload) return;
  rebuildJointAndAnnotationVisuals();
  try {
    compileResult = compileMachining(
      currentPayload.model,
      currentPayload.joints,
      annotations,
      manualHoles,
      rulesConfig,
      {
        spare_defaults: bomExtrasConfig?.spare_defaults || {},
        spare_overrides: spareOverrides,
        derived_overrides: derivedOverrides,
        custom_items: customItems,
      },
      orderMeta
    );
    const st = compileResult.stats;
    statusTextEl.textContent = `${currentPayload.summary.source_file} | 已标 ${st.annotated_joints}/${st.total_joints} | ${orderMeta.sets}套 | 冲突 ${st.conflict_count}`;
  } catch (err) {
    showStatusError(`编译失败: ${err.message}`);
  }
  if (previewMode) {
    recomputeAssemblyPlan(true);
    updateProfileMaterials();
    rebuildJointAndAnnotationVisuals();
  }
  renderInspector();
  if (!bomModalEl.classList.contains('hidden')) renderBomModal();
  if (!sheetModalEl.classList.contains('hidden')) renderSheetPreview();
}

function getValidWhistleFacePair(srcProfile, dstProfile) {
  if (!srcProfile || !dstProfile) return 'B+D';
  const dstAxis = new THREE.Vector3(
    dstProfile.end_xyz[0] - dstProfile.start_xyz[0],
    dstProfile.end_xyz[1] - dstProfile.start_xyz[1],
    dstProfile.end_xyz[2] - dstProfile.start_xyz[2]
  ).normalize();
  const fiA = getFaceInfoOnProfile(srcProfile, 'A');
  const fiB = getFaceInfoOnProfile(srcProfile, 'B');
  const scoreAC = Math.abs(fiA.normal.dot(dstAxis));
  const scoreBD = Math.abs(fiB.normal.dot(dstAxis));
  return scoreAC >= scoreBD ? 'A+C' : 'B+D';
}

function applyProcessToJoints(jointIdList, processKey) {
  if (!jointIdList.length) return;
  pushHistory();
  for (const jid of jointIdList) {
    if (!processKey) {
      delete annotations[jid];
    } else if (processKey === 'double_whistle_hole') {
      const prev = annotations[jid];
      const jObj = currentPayload?.joints?.find((x) => x.joint_id === jid);
      const srcP = jObj ? getProfileById(jObj.src_profile_id) : null;
      const dstP = jObj ? getProfileById(jObj.dst_profile_id) : null;
      const autoPair = getValidWhistleFacePair(srcP, dstP);
      const effectivePair = prev?.whistle_face_pair || autoPair;
      const defaultCount = getDefaultWhistleFaceCount(srcP, effectivePair);

      if (!prev || prev.process !== 'double_whistle_hole') {
        if (defaultCount === 2) {
          // slotsAlongNormal === 1 (hole centered between opposite faces): default to 2-face double whistle
          annotations[jid] = {
            process: processKey,
            whistle_face_pair: autoPair,
            whistle_face_count: 2,
          };
        } else {
          // slotsAlongNormal >= 2 (offset toward one side): default to 1-face on the nearer side
          const firstFace = autoPair.split('+')[0];
          const fi0 = srcP ? getFaceInfoOnProfile(srcP, firstFace) : null;
          const relSlot = (srcP && jObj)
            ? new THREE.Vector3(...jObj.contact_point_xyz).sub(new THREE.Vector3(...srcP.start_xyz))
            : new THREE.Vector3();
          const slotOff = fi0 ? relSlot.dot(fi0.normal) : 0;
          let singleSide = 0;
          if (Math.abs(slotOff) > 0.5) {
            singleSide = slotOff >= 0 ? 0 : 1;
          } else if (fi0) {
            singleSide = fi0.normal.y >= 0 ? 0 : 1;
          }
          annotations[jid] = {
            process: processKey,
            whistle_face_pair: autoPair,
            whistle_face_count: 1,
            whistle_single_side: singleSide,
          };
        }
      } else if (defaultCount === 2) {
        // Default 2-face cycle: 2 -> 1 -> clear
        if (Number(prev.whistle_face_count) === 2) {
          annotations[jid] = {
            ...prev,
            whistle_face_count: 1,
            whistle_single_side: Number(prev.whistle_single_side) === 1 ? 1 : 0,
          };
        } else {
          delete annotations[jid];
        }
      } else {
        // Default 1-face cycle: 1 -> 2 -> clear
        if (Number(prev.whistle_face_count) !== 2) {
          annotations[jid] = {
            ...prev,
            whistle_face_count: 2,
          };
        } else {
          delete annotations[jid];
        }
      }
    } else {
      annotations[jid] = { process: processKey };
    }
  }
  refreshCompiled();
}

function kvRow(k, v) {
  return `<div class="kv-row"><span class="kv-key">${k}</span><span class="kv-val">${v}</span></div>`;
}

function buildJointConflictMap(conflicts = compileResult?.conflicts || []) {
  const map = new Map();
  for (const c of conflicts) {
    for (const src of c.sources || []) {
      const key = String(src || '');
      if (!key) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(c);
    }
  }
  return map;
}

function updateMobileDrawerMeta() {
  if (!mobileDrawerMetaEl) return;
  if (!currentPayload) {
    mobileDrawerMetaEl.textContent = '';
    return;
  }
  const st = compileResult?.stats || { annotated_joints: 0, total_joints: currentPayload.summary?.total_joints || 0, conflict_count: 0 };
  const totalMeters = (currentPayload.model?.profiles || []).reduce((acc, p) => acc + Number(p.length_mm || 0), 0) / 1000.0;
  const conflictPart = st.conflict_count > 0 ? ` · 冲突 ${st.conflict_count}` : '';
  mobileDrawerMetaEl.textContent = `${st.annotated_joints}/${st.total_joints} · ${totalMeters.toFixed(2)} m${conflictPart}`;
}

function renderInspector() {
  updateMobileDrawerMeta();
  if (!currentPayload) {
    inspectorTitleEl.textContent = '模型摘要';
    btnClearSelection.classList.add('hidden');
    inspectorBodyEl.innerHTML = '<p class="muted">请选择样本或上传 .scene 文件。</p>';
    return;
  }

  // Assembly step preview mode panel
  if (previewMode && assemblyPlan) {
    renderPreviewInspector();
    return;
  }

  // Joint(s) selected
  if (selectedJointIds.size > 0) {
    btnClearSelection.classList.remove('hidden');
    const ids = Array.from(selectedJointIds);
    inspectorTitleEl.textContent = ids.length === 1 ? '连接节点标注' : `批量标注 (${ids.length} 节点)`;

    const processBtns = Object.entries(rulesConfig?.processes || {})
      .map(([key, def]) => {
        const isCurrent = ids.length === 1 && annotations[ids[0]]?.process === key;
        return `<button class="btn btn-block ${isCurrent ? 'active' : ''}" data-proc="${escHtml(key)}">
          <span><span class="color-dot" style="background:${escHtml(def.color)}"></span>${escHtml(def.label)}</span>
          <span class="muted">${escHtml(def.short_code || '')}</span>
        </button>`;
      })
      .join('');

    let whistleSwitchHtml = '';
    if (ids.some((id) => annotations[id]?.process === 'double_whistle_hole')) {
      const sampleId = ids.find((id) => annotations[id]?.process === 'double_whistle_hole');
      const sampleAnn = annotations[sampleId] || {};
      const sampleJoint = currentPayload?.joints?.find((x) => x.joint_id === sampleId);
      const sampleSrc = sampleJoint ? getProfileById(sampleJoint.src_profile_id) : null;
      const sampleDst = sampleJoint ? getProfileById(sampleJoint.dst_profile_id) : null;
      const autoPair = getValidWhistleFacePair(sampleSrc, sampleDst);
      const curPair = sampleAnn.whistle_face_pair === 'A+C' ? 'A+C' : (sampleAnn.whistle_face_pair === 'B+D' ? 'B+D' : autoPair);
      const curCount = sampleAnn.whistle_face_count !== undefined
        ? (Number(sampleAnn.whistle_face_count) === 2 ? 2 : 1)
        : getDefaultWhistleFaceCount(sampleSrc, curPair);
      const curSide = Number(sampleAnn.whistle_single_side) === 1 ? 1 : 0;
      const pairFaces = curPair.split('+');
      const singleSideBtn = curCount === 1
        ? `<button id="btnFlipWhistleSingle" class="btn btn-block"><span>单面位置切换</span><span class="tag tag-ok">面 ${escHtml(pairFaces[curSide])}</span></button>`
        : '';
      whistleSwitchHtml = `
        <div class="kv-row" style="margin:6px 0 4px"><span class="muted">口哨孔面数</span>
          <div style="display:flex;gap:6px">
            <button class="btn btn-sm ${curCount === 1 ? 'btn-primary' : ''}" data-whistle-count="1">1 面</button>
            <button class="btn btn-sm ${curCount === 2 ? 'btn-primary' : ''}" data-whistle-count="2">2 面</button>
          </div>
        </div>
        <div class="kv-row" style="margin:4px 0 6px"><span class="muted">开孔方向</span>
          <div style="display:flex;gap:6px">
            <button class="btn btn-sm ${curPair === 'A+C' ? 'btn-primary' : ''}" data-whistle-pair="A+C">宽面(前后)</button>
            <button class="btn btn-sm ${curPair === 'B+D' ? 'btn-primary' : ''}" data-whistle-pair="B+D">窄面(顶底)</button>
          </div>
        </div>
        ${singleSideBtn}
      `;
    }

    let detailHtml = '';
    if (ids.length === 1) {
      const j = currentPayload.joints.find((x) => x.joint_id === ids[0]);
      if (j) {
        const mc = j.matched_source_connector;
        const srcP = getProfileById(j.src_profile_id);
        const dstP = getProfileById(j.dst_profile_id);
        const jConflicts = buildJointConflictMap().get(j.joint_id) || [];
        const jConflictsHtml = jConflicts.length
          ? `<div class="kv-section"><div class="kv-title">冲突预警</div>${jConflicts
              .map((c) => `<div class="conflict-item ${escHtml(c.severity)}">${escHtml(c.message)}</div>`)
              .join('')}</div>`
          : '';
        detailHtml = `
          <div class="kv-section">
            <div class="kv-title">节点详情</div>
            ${kvRow('ID', escHtml(j.joint_id))}
            ${j.slot_total > 1 ? kvRow('槽位', `孔 ${escHtml(j.slot_index)}/${escHtml(j.slot_total)}`) : ''}
            ${kvRow('源 (src)', `#${escHtml(j.src_profile_id)} (${srcP ? Math.round(srcP.length_mm) + 'mm ' : ''}${escHtml(j.src_end)})`)}
            ${kvRow('目标 (dst)', `#${escHtml(j.dst_profile_id)} (${dstP ? Math.round(dstP.length_mm) + 'mm ' : ''}面 ${escHtml(j.dst_face)})`)}
            ${kvRow('偏移 offset', `${j.dst_offset_mm.toFixed(2)} mm`)}
            ${kvRow('间隙 gap', `${j.gap_mm.toFixed(3)} mm`)}
            ${kvRow('源连接件', mc ? `<span class="tag tag-ok">${escHtml(mc.connector_model)}</span>` : '<span class="tag tag-warn">未命中</span>')}
          </div>${jConflictsHtml}`;
      }
    }

    inspectorBodyEl.innerHTML = `
      ${detailHtml}
      <div class="kv-section">
        <div class="kv-title">选择加工工艺</div>
        ${processBtns}
        ${whistleSwitchHtml}
        <button class="btn btn-block btn-danger" data-proc=""><span>取消标注</span><span>×</span></button>
      </div>
      <div class="kv-section">
        <div class="kv-title">快捷批量</div>
        <button id="btnApplyUnannotated" class="btn btn-block"><span>将当前工艺套用至所有未标注节点</span></button>
      </div>
    `;

    inspectorBodyEl.querySelectorAll('[data-proc]').forEach((btn) => {
      btn.addEventListener('click', () => applyProcessToJoints(ids, btn.dataset.proc));
    });
    inspectorBodyEl.querySelectorAll('[data-whistle-count]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cnt = Number(btn.dataset.whistleCount) === 1 ? 1 : 2;
        pushHistory();
        for (const jid of ids) {
          if (annotations[jid]?.process === 'double_whistle_hole') {
            annotations[jid].whistle_face_count = cnt;
          }
        }
        refreshCompiled();
      });
    });
    inspectorBodyEl.querySelectorAll('[data-whistle-pair]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pair = btn.dataset.whistlePair === 'B+D' ? 'B+D' : 'A+C';
        pushHistory();
        for (const jid of ids) {
          if (annotations[jid]?.process === 'double_whistle_hole') {
            annotations[jid].whistle_face_pair = pair;
          }
        }
        refreshCompiled();
      });
    });
    const flipSingleBtn = document.getElementById('btnFlipWhistleSingle');
    if (flipSingleBtn) {
      flipSingleBtn.addEventListener('click', () => {
        pushHistory();
        for (const jid of ids) {
          if (annotations[jid]?.process === 'double_whistle_hole') {
            annotations[jid].whistle_single_side = Number(annotations[jid].whistle_single_side) === 1 ? 0 : 1;
          }
        }
        refreshCompiled();
      });
    }
    const applyAllBtn = document.getElementById('btnApplyUnannotated');
    if (applyAllBtn) {
      applyAllBtn.addEventListener('click', () => {
        const proc = annotations[ids[0]]?.process;
        if (!proc) return;
        const unannotated = currentPayload.joints
          .map((j) => j.joint_id)
          .filter((id) => !annotations[id]?.process);
        if (unannotated.length > 0) applyProcessToJoints(unannotated, proc);
      });
    }
    return;
  }

  // Profile selected
  if (selectedProfileId) {
    btnClearSelection.classList.remove('hidden');
    const p = getProfileById(selectedProfileId);
    if (!p) return;
    const pm = compileResult?.profile_machining?.[p.id];
    const pConflicts = (compileResult?.conflicts || []).filter((c) => c.profile_id === p.id);
    inspectorTitleEl.textContent = `型材 #${p.id}${pConflicts.length ? ` (${pConflicts.length} 冲突)` : ''}`;

    const startTaps = pm?.end_features?.start?.length || 0;
    const endTaps = pm?.end_features?.end?.length || 0;
    const sidesHtml = (pm?.side_features || []).length
      ? pm.side_features
          .map((sf) => {
            const isManual = sf.source.startsWith('manual:');
            const delBtn = isManual
              ? `<button class="btn-link" data-del-manual="${escHtml(sf.source.slice(7))}">删除</button>`
              : '';
            const thru = sf.through_to_face ? ` → 贯穿至 ${escHtml(sf.through_to_face)}` : '';
            return `<div class="mach-item">
              <div class="mach-head"><span>面 ${escHtml(sf.face)} · ${escHtml(sf.op_type)}${thru}</span>${delBtn}</div>
              <div class="muted">距0端: ${escHtml(sf.offset_mm)} mm | 就近(${escHtml(sf.nearest_end)}): ${escHtml(sf.nearest_end_dist_mm)} mm</div>
              <div class="muted">来源: ${escHtml(sf.source)}${sf.note ? ` · ${escHtml(sf.note)}` : ''}</div>
            </div>`;
          })
          .join('')
      : '<div class="muted">暂无侧面加工</div>';

    const conflictsHtml = pConflicts.length
      ? `<div class="kv-section"><div class="kv-title">冲突预警</div>${pConflicts
          .map((c) => `<div class="conflict-item ${escHtml(c.severity)}">${escHtml(c.message)}</div>`)
          .join('')}</div>`
      : '';

    inspectorBodyEl.innerHTML = `
      ${conflictsHtml}
      <div class="kv-section">
        <div class="kv-title">基本属性</div>
        ${kvRow('型号', escHtml(p.profile_type))}
        ${kvRow('截面', `${escHtml(p.section_w)} × ${escHtml(p.section_h)} mm`)}
        ${kvRow('长度', `${p.length_mm.toFixed(1)} mm`)}
        ${kvRow('端面攻丝 (0端 / 远端)', `${startTaps} / ${endTaps}`)}
      </div>
      <div class="kv-section">
        <div class="kv-title">侧面加工列表</div>
        ${sidesHtml}
      </div>
      <div class="kv-section">
        <div class="kv-title">手动补孔</div>
        <div class="form-grid">
          <label>面<select id="mhFace"><option value="A">A (+X)</option><option value="B">B (+Z)</option><option value="C">C (-X)</option><option value="D">D (-Z)</option></select></label>
          <label>距0端 X (mm)<input id="mhOffset" type="number" step="0.5" value="100" /></label>
          <label class="full">孔型<select id="mhType"><option value="through_hole">通孔 (through_hole)</option><option value="countersunk_through">沉头贯穿孔 (countersunk_through)</option><option value="whistle_hole">口哨孔 (whistle_hole)</option></select></label>
          <label class="full">备注<input id="mhNote" type="text" placeholder="可选说明" /></label>
        </div>
        <button id="btnAddManualHole" class="btn btn-primary btn-block" style="justify-content:center">添加手动孔</button>
      </div>
    `;

    inspectorBodyEl.querySelectorAll('[data-del-manual]').forEach((btn) => {
      btn.addEventListener('click', () => {
        pushHistory();
        manualHoles = manualHoles.filter((h) => h.id !== btn.dataset.delManual);
        refreshCompiled();
      });
    });

    document.getElementById('btnAddManualHole').addEventListener('click', () => {
      pushHistory();
      manualHoles.push({
        id: `mh_${Date.now().toString(36)}`,
        profile_id: p.id,
        face: document.getElementById('mhFace').value,
        offset_mm: parseFloat(document.getElementById('mhOffset').value) || 0,
        op_type: document.getElementById('mhType').value,
        note: document.getElementById('mhNote').value.trim(),
      });
      refreshCompiled();
    });
    return;
  }

  // Default panel: compact stats + Joint List / Profile List tabs
  inspectorTitleEl.textContent = '模型与清单';
  btnClearSelection.classList.add('hidden');
  const s = currentPayload.summary;
  const st = compileResult?.stats || { total_joints: s.total_joints, annotated_joints: 0, unannotated_joints: s.total_joints, conflict_count: 0 };
  const conflicts = compileResult?.conflicts || [];

  let listContentHtml = '';
  const profilesList = currentPayload.model.profiles || [];
  const finishColor = String(orderMeta?.profile_finish || '')
    .replace(/^(?:\d{4}|PROF[\w.-]+)\s*/i, '')
    .trim();
  const matMap = new Map();
  let grandTotalMeters = 0;
  for (const p of profilesList) {
    const ptype = String(p.profile_type || '未知型材');
    const seriesMatch = ptype.match(/(4040|3030|2020)/);
    const shortName = seriesMatch ? seriesMatch[1] : ptype;
    if (!matMap.has(ptype)) {
      matMap.set(ptype, { profile_type: ptype, shortName, count: 0, totalMm: 0 });
    }
    const g = matMap.get(ptype);
    g.count += 1;
    g.totalMm += Number(p.length_mm || 0);
    grandTotalMeters += Number(p.length_mm || 0) / 1000.0;
  }
  const matGroups = Array.from(matMap.values()).sort((a, b) => b.count - a.count || a.shortName.localeCompare(b.shortName));
  const isMultiProfileType = matGroups.length > 1;
  const matRowsHtml = matGroups
    .map((g) => {
      const displayName = !isMultiProfileType && orderMeta?.profile_finish
        ? orderMeta.profile_finish
        : (finishColor ? `${g.shortName} ${finishColor}` : g.shortName);
      const meters = (g.totalMm / 1000.0).toFixed(2);
      return `<div class="mat-summary-row">
        <span class="mat-summary-name" title="${escHtml(displayName)}">${escHtml(displayName)}</span>
        <span class="mat-summary-val">${g.count} 根 · ${meters} m</span>
      </div>`;
    })
    .join('');

  const matSummaryHtml = matGroups.length
    ? `<div class="mat-summary-card">
        <div class="mat-summary-head">
          <strong>材料汇总</strong>
          <span>共 ${matGroups.length} 种 · 总计 ${grandTotalMeters.toFixed(2)} m</span>
        </div>
        <div class="mat-summary-list">${matRowsHtml}</div>
      </div>`
    : '';

  if (activeListTab === 'joints') {
    const jointConflictMap = buildJointConflictMap(conflicts);
    const filtered = currentPayload.joints.filter((j) => !onlyUnannotated || !annotations[j.joint_id]?.process);
    const itemsHtml = filtered.length
      ? filtered
          .map((j) => {
            const proc = annotations[j.joint_id]?.process;
            const color = proc ? rulesConfig?.processes?.[proc]?.color || '#06b6d4' : '#06b6d4';
            const srcP = getProfileById(j.src_profile_id);
            const dstP = getProfileById(j.dst_profile_id);
            const slotLabel = j.slot_total > 1 ? ` · 孔${j.slot_index}/${j.slot_total}` : '';
            const jConflicts = jointConflictMap.get(j.joint_id) || [];
            const conflictBadge = jConflicts.length
              ? ` <span class="tag tag-conflict">⚠ 冲突</span>`
              : '';
            const titleAttr = jConflicts.length ? ` title="${escHtml(jConflicts.map((c) => c.message).join('；'))}"` : '';
            const yStr = `Y=${Math.round(j.contact_point_xyz[1])}`;
            return `<div class="list-item${jConflicts.length ? ' list-item-conflict' : ''}" data-pick-joint="${escHtml(j.joint_id)}"${titleAttr}>
              <div class="list-item-main">
                <span class="color-dot" style="background:${escHtml(color)}"></span>
                <span class="list-item-title">#${escHtml(j.src_profile_id)}(${srcP ? Math.round(srcP.length_mm) : '?'}) → #${escHtml(j.dst_profile_id)}(${dstP ? Math.round(dstP.length_mm) : '?'}/${escHtml(j.dst_face)})${escHtml(slotLabel)}${conflictBadge}</span>
              </div>
              <span class="list-item-meta">${escHtml(yStr)}</span>
            </div>`;
          })
          .join('')
      : '<div class="muted" style="padding:8px 0">当前筛选下无节点</div>';

    listContentHtml = `
      <div class="filter-row">
        <label><input id="chkOnlyUnannotated" type="checkbox" ${onlyUnannotated ? 'checked' : ''} /> 仅看未标注</label>
        <span>${filtered.length} / ${currentPayload.joints.length}</span>
      </div>
      ${itemsHtml}
    `;
  } else {
    const sortedProfiles = [...profilesList].sort((a, b) => b.length_mm - a.length_mm || Number(a.id) - Number(b.id));
    listContentHtml = sortedProfiles
      .map((p) => {
        const pm = compileResult?.profile_machining?.[p.id];
        const sideCnt = pm?.side_features?.length || 0;
        const tapCnt = (pm?.end_features?.start?.length || 0) + (pm?.end_features?.end?.length || 0);
        const seriesMatch = String(p.profile_type || '').match(/(4040|3030|2020)/);
        const specTag = isMultiProfileType ? `${seriesMatch ? seriesMatch[1] : p.profile_type} · ` : '';
        return `<div class="list-item" data-pick-profile="${escHtml(p.id)}">
          <div class="list-item-main">
            <span class="list-item-title">型材 #${escHtml(p.id)} · ${escHtml(specTag)}${Math.round(p.length_mm)}mm</span>
          </div>
          <span class="list-item-meta">攻${tapCnt}/孔${sideCnt}</span>
        </div>`;
      })
      .join('');
  }

  const conflictsHtml = conflicts.length
    ? `<div class="kv-section"><div class="kv-title">冲突预警 (${conflicts.length})</div>${conflicts
        .map((c) => `<div class="conflict-item ${escHtml(c.severity)}" data-jump-profile="${escHtml(c.profile_id)}">${escHtml(c.message)}</div>`)
        .join('')}</div>`
    : '';

  inspectorBodyEl.innerHTML = `
    <div class="tip-banner">先选上方<strong>工艺画笔</strong>，再直接点击 3D 接缝处的<strong>亮青色圆点</strong>即可快速标注。</div>
    <div class="summary-grid">
      <div class="stat-card"><div class="stat-num">${s.total_profiles}</div><div class="stat-lbl">型材</div></div>
      <div class="stat-card"><div class="stat-num">${st.annotated_joints}/${st.total_joints}</div><div class="stat-lbl">已标注节点</div></div>
      <div class="stat-card"><div class="stat-num" style="color:${st.conflict_count ? '#fca5a5' : '#86efac'}">${st.conflict_count}</div><div class="stat-lbl">冲突</div></div>
    </div>
    ${matSummaryHtml}
    ${conflictsHtml}
    <div class="tab-bar">
      <button class="tab-btn ${activeListTab === 'joints' ? 'active' : ''}" data-tab="joints">节点清单 (${st.annotated_joints}/${st.total_joints})</button>
      <button class="tab-btn ${activeListTab === 'profiles' ? 'active' : ''}" data-tab="profiles">型材清单 (${s.total_profiles})</button>
    </div>
    <div>${listContentHtml}</div>
  `;

  inspectorBodyEl.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeListTab = btn.dataset.tab;
      renderInspector();
    });
  });

  const chk = document.getElementById('chkOnlyUnannotated');
  if (chk) {
    chk.addEventListener('change', () => {
      onlyUnannotated = chk.checked;
      renderInspector();
    });
  }

  inspectorBodyEl.querySelectorAll('[data-pick-joint]').forEach((el) => {
    el.addEventListener('click', () => {
      const jid = el.dataset.pickJoint;
      const j = currentPayload.joints.find((x) => x.joint_id === jid);
      if (j) focusOnPoint(j.contact_point_xyz);
      if (activeBrush === 'erase') {
        applyProcessToJoints([jid], '');
      } else if (activeBrush !== 'inspect') {
        applyProcessToJoints([jid], activeBrush);
      } else {
        selectedProfileId = null;
        selectedJointIds = new Set([jid]);
        updateProfileMaterials();
        rebuildJointAndAnnotationVisuals();
        renderInspector();
      }
    });
  });

  inspectorBodyEl.querySelectorAll('[data-pick-profile]').forEach((el) => {
    el.addEventListener('click', () => {
      selectedProfileId = el.dataset.pickProfile;
      selectedJointIds.clear();
      updateProfileMaterials();
      rebuildJointAndAnnotationVisuals();
      renderInspector();
    });
  });

  inspectorBodyEl.querySelectorAll('[data-jump-profile]').forEach((el) => {
    el.addEventListener('click', () => {
      selectedProfileId = el.dataset.jumpProfile;
      selectedJointIds.clear();
      updateProfileMaterials();
      rebuildJointAndAnnotationVisuals();
      renderInspector();
    });
  });
}

function normalizeExtraToCustom(list) {
  return (list || []).map((it, idx) => {
    const isTool = String(it.id || it.key || '').includes('tool') || String(it.name || '').includes('工具');
    return {
      id: it.id || it.key || `ext_${idx + 1}`,
      name: it.name || '',
      spec: it.spec || '',
      unit: it.unit || '个',
      per_set_qty: Number(it.per_set_qty ?? it.qty ?? 0),
      multiply_by_sets: it.multiply_by_sets !== undefined ? Boolean(it.multiply_by_sets) : !isTool,
      spare_qty: Number(it.spare_qty || 0),
    };
  });
}

function formatLocalDateYMD(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + (Number(offsetDays) || 0));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}/${m}/${day}`;
}

function normalizeDateToISO(str) {
  const m = String(str || '').trim().match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (!m) return '';
  const y = m[1];
  const mo = m[2].padStart(2, '0');
  const da = m[3].padStart(2, '0');
  const moNum = Number(mo), daNum = Number(da);
  if (moNum < 1 || moNum > 12 || daNum < 1 || daNum > 31) return '';
  return `${y}-${mo}-${da}`;
}

function renderBomModal() {
  const sets = Math.max(1, parseInt(orderMeta.sets, 10) || 1);
  const todayStr = formatLocalDateYMD(0);
  const tomorrowStr = formatLocalDateYMD(1);
  if (orderMeta.order_date === undefined || orderMeta.order_date === null || String(orderMeta.order_date).trim() === '') {
    orderMeta.order_date = todayStr;
    if (compileResult?.order_meta) compileResult.order_meta.order_date = todayStr;
  }
  const curDate = String(orderMeta.order_date).trim();
  const dateChipsHtml = [
    { offset: 0, label: '今天', val: todayStr },
    { offset: 1, label: '明天', val: tomorrowStr },
  ]
    .map((d) => `<button type="button" class="finish-chip${curDate === d.val ? ' active' : ''}" data-date-offset="${d.offset}">${d.label}</button>`)
    .join('');

  const curFinish = String(orderMeta.profile_finish || '').trim();
  const finishPresets = ['银白', '氧化黑'];
  const finishChipsHtml = finishPresets
    .map((p) => `<button type="button" class="finish-chip${curFinish === p ? ' active' : ''}" data-finish-preset="${p}">${p}</button>`)
    .join('');

  // Unique profile types in current model for custom display name overrides
  const distinctTypesMap = new Map();
  for (const p of currentPayload?.model?.profiles || []) {
    const pt = String(p.profile_type || '未知型材');
    if (!distinctTypesMap.has(pt)) {
      distinctTypesMap.set(pt, {
        profile_type: pt,
        section_w: p.section_w,
        section_h: p.section_h,
      });
    }
  }
  const overridesObj = orderMeta.profile_name_overrides || {};
  const overrideItemsHtml = Array.from(distinctTypesMap.values())
    .map((item) => {
      const autoSpec = getProfileDisplaySpec(item, {});
      const curVal = overridesObj[item.profile_type] !== undefined ? overridesObj[item.profile_type] : '';
      const dimTag = `${Math.round(item.section_w)}×${Math.round(item.section_h)}`;
      return `<label class="bom-override-item">
        <span class="bom-override-tag">${escHtml(dimTag)}</span>
        <input type="text" data-p-override="${escHtml(item.profile_type)}" value="${escHtml(curVal)}" placeholder="${escHtml(autoSpec)}" />
      </label>`;
    })
    .join('');
  const overridesBlockHtml = distinctTypesMap.size > 0
    ? `<div class="bom-override-block">
        <div class="bom-override-title">本图型材名称（可自定义，留空自动识别）</div>
        <div class="bom-override-grid">${overrideItemsHtml}</div>
      </div>`
    : '';

  const derived = compileResult?.hardware_bom?.derived || [];
  const derivedRows = derived.length
    ? derived
        .map(
          (h) => `<tr class="bom-row-active">
            <td class="bom-cell-name"><span class="bom-mobile-lbl">名称</span><input type="text" value="${escHtml(h.name)}" data-dov-key="${escHtml(h.key)}" data-dov-field="name" /></td>
            <td class="bom-cell-spec"><span class="bom-mobile-lbl">规格</span><input type="text" value="${escHtml(h.spec || '')}" data-dov-key="${escHtml(h.key)}" data-dov-field="spec" /></td>
            <td class="bom-col-center"><span class="bom-mobile-lbl">单套</span><strong>${escHtml(h.per_set_qty)}</strong></td>
            <td class="bom-col-center"><span class="bom-mobile-lbl">备用量</span><input type="number" min="0" value="${escHtml(h.spare_qty)}" data-dov-key="${escHtml(h.key)}" data-dov-field="spare_qty" /></td>
            <td class="bom-col-total"><span class="bom-mobile-lbl">汇总</span><strong>${escHtml(h.display_expr)}</strong></td>
          </tr>`
        )
        .join('')
    : '<tr><td colspan="5" class="muted bom-cell-empty">暂无已标注工艺派生的五金件</td></tr>';

  const extraRows = customItems
    .map((it, idx) => {
      const perSet = Number(it.per_set_qty || 0);
      const spare = Number(it.spare_qty || 0);
      const isActive = perSet > 0 || spare > 0;
      const total = perSet * (it.multiply_by_sets ? sets : 1) + spare;
      const unitStr = it.unit || '个';
      const summaryStr = isActive ? `= ${total} ${unitStr}` : '未计入';
      return `<tr class="${isActive ? 'bom-row-active' : 'bom-row-dim'}">
        <td class="bom-cell-name"><span class="bom-mobile-lbl">名称</span><input type="text" value="${escHtml(it.name)}" data-ci-idx="${idx}" data-ci-field="name" placeholder="配件名称" /></td>
        <td class="bom-cell-spec"><span class="bom-mobile-lbl">规格</span><input type="text" value="${escHtml(it.spec || '')}" data-ci-idx="${idx}" data-ci-field="spec" placeholder="规格" /></td>
        <td class="bom-col-center"><span class="bom-mobile-lbl">单位</span><input type="text" value="${escHtml(unitStr)}" style="width:46px;text-align:center" data-ci-idx="${idx}" data-ci-field="unit" /></td>
        <td class="bom-col-center"><span class="bom-mobile-lbl">数量</span><input type="number" min="0" value="${escHtml(perSet)}" data-ci-idx="${idx}" data-ci-field="per_set_qty" /></td>
        <td class="bom-col-center"><span class="bom-mobile-lbl">乘套数</span><input type="checkbox" class="bom-check" ${it.multiply_by_sets ? 'checked' : ''} data-ci-idx="${idx}" data-ci-field="multiply_by_sets" /></td>
        <td class="bom-col-center"><span class="bom-mobile-lbl">备用</span><input type="number" min="0" value="${escHtml(spare)}" data-ci-idx="${idx}" data-ci-field="spare_qty" /></td>
        <td class="bom-col-total"><span class="bom-mobile-lbl">汇总</span>${escHtml(summaryStr)}</td>
        <td class="bom-col-center bom-cell-del"><button type="button" class="bom-del-btn" title="删除此项" data-ci-del="${idx}">×</button></td>
      </tr>`;
    })
    .join('');

  const curSeries = inferPrimarySeries(currentPayload?.model);
  bomModalBodyEl.innerHTML = `
    <div class="bom-section-card">
      <div class="bom-section-title"><span>订单抬头信息</span></div>
      <div class="bom-order-grid">
        <label>客户名<input id="omCustomer" type="text" value="${escHtml(orderMeta.customer_name || '')}" placeholder="如：阙先生" /></label>
        <label>日期
          <div class="bom-date-wrap">
            <input id="omDate" type="text" value="${escHtml(curDate)}" placeholder="${escHtml(todayStr)}" />
            <button id="btnOmDatePicker" type="button" class="bom-date-btn" aria-label="打开日历选择日期" title="选择日期">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                <line x1="16" y1="2" x2="16" y2="6"></line>
                <line x1="8" y1="2" x2="8" y2="6"></line>
                <line x1="3" y1="10" x2="21" y2="10"></line>
              </svg>
            </button>
            <input id="omDatePicker" type="date" class="bom-date-native" tabindex="-1" aria-hidden="true" value="${escHtml(normalizeDateToISO(curDate))}" />
          </div>
          <div class="finish-chips">${dateChipsHtml}</div>
        </label>
        <label>型材颜色 / 表面
          <input id="omFinish" type="text" value="${escHtml(orderMeta.profile_finish || '')}" placeholder="银白" />
          <div class="finish-chips">${finishChipsHtml}</div>
        </label>
        <label>套数<input id="omSets" type="number" min="1" value="${escHtml(sets)}" /></label>
      </div>
      ${overridesBlockHtml}
    </div>

    <div class="bom-section-card">
      <div class="bom-section-title"><span>工艺派生五金（可改写名称 / 规格与备用量）</span></div>
      <table class="bom-table">
        <thead><tr><th>名称</th><th>规格</th><th class="bom-col-center">单套</th><th class="bom-col-center">备用量</th><th>汇总表达式</th></tr></thead>
        <tbody>${derivedRows}</tbody>
      </table>
    </div>

    <div class="bom-section-card">
      <div class="bom-section-title">
        <div class="bom-section-title-group">
          <span>自定义配件表（当前匹配 ${escHtml(curSeries)} 系列）</span>
          <span class="bom-section-sub">填数量后自动计入加工单</span>
        </div>
        <div class="bom-section-actions">
          <button id="btnResetSeriesExtras" type="button" class="btn" style="padding:3px 9px;font-size:11px">按当前型材重置默认</button>
          <button id="btnAddCustomItem" type="button" class="btn btn-primary" style="padding:3px 9px;font-size:11px">+ 新增配件</button>
        </div>
      </div>
      <table class="bom-table">
        <thead><tr><th>名称</th><th>规格</th><th class="bom-col-center">单位</th><th class="bom-col-center">数量</th><th class="bom-col-center">乘套数</th><th class="bom-col-center">备用</th><th>汇总</th><th></th></tr></thead>
        <tbody>${extraRows || '<tr><td colspan="8" class="muted bom-cell-empty">点击右上角“+ 新增配件”添加</td></tr>'}</tbody>
      </table>
    </div>
  `;

  const bindOm = (id, field, isNum = false) => {
    document.getElementById(id).addEventListener('change', (e) => {
      pushHistory();
      orderMeta[field] = isNum ? Math.max(1, parseInt(e.target.value, 10) || 1) : e.target.value.trim();
      refreshCompiled();
    });
  };
  bindOm('omCustomer', 'customer_name');
  bindOm('omDate', 'order_date');
  bindOm('omFinish', 'profile_finish');
  bindOm('omSets', 'sets', true);

  const omDateEl = document.getElementById('omDate');
  const omDatePickerEl = document.getElementById('omDatePicker');
  const btnOmDatePickerEl = document.getElementById('btnOmDatePicker');
  if (btnOmDatePickerEl && omDatePickerEl) {
    btnOmDatePickerEl.addEventListener('click', (e) => {
      e.preventDefault();
      const iso = normalizeDateToISO(omDateEl?.value || orderMeta.order_date);
      if (iso) omDatePickerEl.value = iso;
      if (typeof omDatePickerEl.showPicker === 'function') {
        try {
          omDatePickerEl.showPicker();
          return;
        } catch (_) {}
      }
      omDatePickerEl.focus();
      omDatePickerEl.click();
    });
  }
  if (omDatePickerEl) {
    omDatePickerEl.addEventListener('change', () => {
      const iso = String(omDatePickerEl.value || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
      pushHistory();
      orderMeta.order_date = iso.replace(/-/g, '/');
      refreshCompiled();
    });
  }

  bomModalBodyEl.querySelectorAll('[data-date-offset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const offset = parseInt(btn.dataset.dateOffset, 10) || 0;
      pushHistory();
      orderMeta.order_date = formatLocalDateYMD(offset);
      refreshCompiled();
    });
  });

  bomModalBodyEl.querySelectorAll('[data-finish-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pushHistory();
      orderMeta.profile_finish = btn.dataset.finishPreset;
      refreshCompiled();
    });
  });

  bomModalBodyEl.querySelectorAll('[data-p-override]').forEach((inp) => {
    inp.addEventListener('change', () => {
      pushHistory();
      const key = inp.dataset.pOverride;
      const val = inp.value.trim();
      orderMeta.profile_name_overrides = orderMeta.profile_name_overrides || {};
      if (val) orderMeta.profile_name_overrides[key] = val;
      else delete orderMeta.profile_name_overrides[key];
      refreshCompiled();
    });
  });

  bomModalBodyEl.querySelectorAll('[data-dov-key]').forEach((inp) => {
    inp.addEventListener('change', () => {
      pushHistory();
      const k = inp.dataset.dovKey;
      const f = inp.dataset.dovField;
      derivedOverrides[k] = derivedOverrides[k] || {};
      derivedOverrides[k][f] = f === 'spare_qty' ? Math.max(0, parseInt(inp.value, 10) || 0) : inp.value.trim();
      refreshCompiled();
    });
  });

  bomModalBodyEl.querySelectorAll('[data-ci-idx]').forEach((inp) => {
    const idx = parseInt(inp.dataset.ciIdx, 10);
    const f = inp.dataset.ciField;
    if (f === 'per_set_qty' || f === 'spare_qty') {
      inp.addEventListener('input', () => {
        const it = customItems[idx];
        const tr = inp.closest('tr');
        if (!it || !tr) return;
        const perSet = f === 'per_set_qty'
          ? Math.max(0, parseInt(inp.value, 10) || 0)
          : Number(it.per_set_qty || 0);
        const spare = f === 'spare_qty'
          ? Math.max(0, parseInt(inp.value, 10) || 0)
          : Number(it.spare_qty || 0);
        const active = perSet > 0 || spare > 0;
        const curSets = Math.max(1, parseInt(orderMeta.sets, 10) || 1);
        const total = perSet * (it.multiply_by_sets ? curSets : 1) + spare;
        const unitStr = it.unit || '个';
        tr.classList.toggle('bom-row-active', active);
        tr.classList.toggle('bom-row-dim', !active);
        const totalCell = tr.querySelector('.bom-col-total');
        if (totalCell) {
          totalCell.innerHTML = `<span class="bom-mobile-lbl">汇总</span>${escHtml(active ? `= ${total} ${unitStr}` : '未计入')}`;
        }
      });
    }
    inp.addEventListener('change', () => {
      pushHistory();
      if (f === 'multiply_by_sets') customItems[idx][f] = inp.checked;
      else if (f === 'per_set_qty' || f === 'spare_qty') customItems[idx][f] = Math.max(0, parseInt(inp.value, 10) || 0);
      else customItems[idx][f] = inp.value.trim();
      refreshCompiled();
    });
  });

  bomModalBodyEl.querySelectorAll('[data-ci-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pushHistory();
      customItems.splice(parseInt(btn.dataset.ciDel, 10), 1);
      refreshCompiled();
    });
  });

  document.getElementById('btnResetSeriesExtras').addEventListener('click', () => {
    const hasQty = customItems.some((it) => Number(it.per_set_qty || 0) > 0 || Number(it.spare_qty || 0) > 0);
    const series = inferPrimarySeries(currentPayload?.model);
    if (hasQty && !window.confirm(`确定重置为 ${series} 系列默认配件吗？当前已填写的自定义数量将被替换。`)) {
      return;
    }
    pushHistory();
    customItems = buildSeriesDefaultExtras(series, orderMeta.profile_finish || '银白');
    refreshCompiled();
    showToast(`已重置为 ${series} 系列默认配件`);
  });

  document.getElementById('btnAddCustomItem').addEventListener('click', () => {
    pushHistory();
    customItems.push({
      id: `ext_${Date.now().toString(36)}`,
      name: '',
      spec: '',
      unit: '个',
      per_set_qty: 1,
      multiply_by_sets: true,
      spare_qty: 0,
    });
    renderBomModal();
  });
}

function renderSheetPreview(refreshSnapshot = false) {
  if (!compileResult || !currentPayload) return;
  if (refreshSnapshot || !lastFrameSnapshotUrl) {
    lastFrameSnapshotUrl = captureCleanFrameSnapshot();
  }
  lastSheetPages = buildSheetSvgPages(compileResult, currentPayload.summary.bounds_mm, sheetUnit, lastFrameSnapshotUrl);
  const html = lastSheetPages.join('\n');
  sheetPreviewHostEl.innerHTML = html;
  printMountEl.innerHTML = html;
  btnToggleSheetUnit.textContent = `单位: ${sheetUnit}`;
}

// Raycasting: prioritize generous hidden joint hit spheres
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let pointerDownPos = { x: 0, y: 0 };

function getHitObject(clientX, clientY) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);

  if (jointsVisible) {
    const jHits = raycaster.intersectObjects(pickableJointObjects, false);
    if (jHits.length > 0) return jHits[0].object;
  }
  // In brush mode, ignore profile hits to prevent accidental mis-selection
  if (activeBrush === 'inspect') {
    const pHits = raycaster.intersectObjects(profileMeshes, false);
    if (pHits.length > 0) return pHits[0].object;
  }
  return null;
}

renderer.domElement.addEventListener('pointermove', (e) => {
  if (assemblyMode || previewMode) {
    hoverTooltipEl.classList.add('hidden');
    return;
  }
  const hit = getHitObject(e.clientX, e.clientY);
  const newJointId = hit?.userData?.kind === 'joint' ? hit.userData.id : null;
  const newProfileId = hit?.userData?.kind === 'profile' ? hit.userData.id : null;
  if (newJointId !== hoveredJointId || newProfileId !== hoveredProfileId) {
    hoveredJointId = newJointId;
    hoveredProfileId = newProfileId;
    renderer.domElement.style.cursor = hit ? 'pointer' : (activeBrush === 'inspect' ? 'grab' : 'crosshair');
    updateJointHoverScale();
    updateProfileMaterials();
  }
  if (hit) {
    const rect = viewportEl.getBoundingClientRect();
    hoverTooltipEl.style.left = `${e.clientX - rect.left}px`;
    hoverTooltipEl.style.top = `${e.clientY - rect.top}px`;
    if (hit.userData.kind === 'joint') {
      const j = hit.userData.data;
      const srcP = getProfileById(j.src_profile_id);
      const dstP = getProfileById(j.dst_profile_id);
      const proc = annotations[j.joint_id]?.process;
      const slotTag = j.slot_total > 1 ? ` [孔${j.slot_index}/${j.slot_total}]` : '';
      const occTag = occludedJointIds.has(j.joint_id) ? ' [内嵌/汇合位]' : '';
      const jConflicts = buildJointConflictMap().get(j.joint_id) || [];
      const conflictTag = jConflicts.length ? ` | ⚠ ${jConflicts[0].message}` : '';
      hoverTooltipEl.textContent = `${j.joint_id}: #${j.src_profile_id}(${srcP ? Math.round(srcP.length_mm) : '?'}mm) → #${j.dst_profile_id}(${dstP ? Math.round(dstP.length_mm) : '?'}mm 面${j.dst_face} @ ${j.dst_offset_mm.toFixed(1)}mm)${slotTag} [${proc ? getProcessLabel(proc) : '未标注'}]${occTag}${conflictTag}`;
    } else {
      const p = hit.userData.data;
      hoverTooltipEl.textContent = `型材 #${p.id}: ${p.profile_type} (${p.length_mm.toFixed(0)}mm)`;
    }
    hoverTooltipEl.classList.remove('hidden');
  } else {
    hoverTooltipEl.classList.add('hidden');
  }
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  pointerDownPos = { x: e.clientX, y: e.clientY };
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (assemblyMode || previewMode) return;
  if (e.button !== 0) return; // Only left-click selects/annotates; right-drag rotates
  if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) return;
  const hit = getHitObject(e.clientX, e.clientY);

  // Brush mode: single-click annotates or erases immediately
  if (activeBrush !== 'inspect') {
    if (hit?.userData?.kind === 'joint') {
      applyProcessToJoints([hit.userData.id], activeBrush === 'erase' ? '' : activeBrush);
    }
    return;
  }

  if (!hit) {
    selectedProfileId = null;
    selectedJointIds.clear();
  } else if (hit.userData.kind === 'joint') {
    selectedProfileId = null;
    if (e.shiftKey) {
      if (selectedJointIds.has(hit.userData.id)) selectedJointIds.delete(hit.userData.id);
      else selectedJointIds.add(hit.userData.id);
    } else {
      selectedJointIds = new Set([hit.userData.id]);
    }
  } else {
    selectedJointIds.clear();
    selectedProfileId = hit.userData.id;
  }
  updateProfileMaterials();
  rebuildJointAndAnnotationVisuals();
  renderInspector();
});

// Toolbar events
btnClearSelection.addEventListener('click', () => {
  selectedProfileId = null;
  selectedJointIds.clear();
  updateProfileMaterials();
  rebuildJointAndAnnotationVisuals();
  renderInspector();
});

btnResetView.addEventListener('click', () => {
  if (currentPayload) fitCameraToBounds(currentPayload.summary.bounds_mm);
});

btnToggleXray.addEventListener('click', () => {
  if (assemblyMode) {
    showToast('尺寸标识图模式下已关闭半透明以保证出图清晰');
    return;
  }
  if (previewMode) {
    showToast('组装预演模式下不支持半透明视图，退出预演后可切换');
    return;
  }
  xrayEnabled = !xrayEnabled;
  updateToggleButtons();
  updateProfileMaterials();
});

btnToggleJoints.addEventListener('click', () => {
  jointsVisible = !jointsVisible;
  updateToggleButtons();
  const show = jointsVisible && !assemblyMode;
  jointsGroup.visible = show && !previewMode;
  annotationsGroup.visible = show && !(previewMode && (previewSubMode === 'explode' || previewExplodeFactor > 0));
});

btnUndo.addEventListener('click', () => {
  if (!undoStack.length) return;
  if (autoAnnState.open) cancelAutoAnnotatePanel({ silent: true });
  redoStack.push(snapshotState());
  restoreSnapshot(undoStack.pop());
  if (autoAnnotateUndoEntry && undoStack.length < autoAnnotateUndoEntry.expectedUndoLen) {
    clearAutoAnnotateUndoEntry();
  }
});

btnRedo.addEventListener('click', () => {
  if (!redoStack.length) return;
  undoStack.push(snapshotState());
  restoreSnapshot(redoStack.pop());
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
    e.preventDefault();
    btnUndo.click();
  } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
    e.preventDefault();
    btnRedo.click();
  }
});

btnBomModal.addEventListener('click', () => {
  bomModalEl.classList.remove('hidden');
  renderBomModal();
});
btnCloseBom.addEventListener('click', () => bomModalEl.classList.add('hidden'));
if (btnBomDone) btnBomDone.addEventListener('click', () => bomModalEl.classList.add('hidden'));
if (btnBomPreviewSheet) {
  btnBomPreviewSheet.addEventListener('click', () => {
    bomModalEl.classList.add('hidden');
    btnSheetModal.click();
  });
}
bomModalEl.addEventListener('click', (e) => {
  if (e.target === bomModalEl) bomModalEl.classList.add('hidden');
});

btnSheetModal.addEventListener('click', () => {
  if (!currentPayload) return;
  sheetModalEl.classList.remove('hidden');
  renderSheetPreview(true);
});
btnCloseSheet.addEventListener('click', () => sheetModalEl.classList.add('hidden'));
sheetModalEl.addEventListener('click', (e) => {
  if (e.target === sheetModalEl) sheetModalEl.classList.add('hidden');
});
btnToggleSheetUnit.addEventListener('click', () => {
  sheetUnit = sheetUnit === 'cm' ? 'mm' : 'cm';
  renderSheetPreview();
});
btnPrintSheet.addEventListener('click', () => {
  renderSheetPreview();
  window.print();
});
btnExportPng.addEventListener('click', async () => {
  if (btnExportPng.disabled) return;
  btnExportPng.disabled = true;
  try {
    renderSheetPreview();
    const base = (currentPayload?.summary?.source_file || 'cut_list').replace(/\.(scene|mctool)$/i, '');
    if (lastSheetPages.length <= 1) {
      await exportSvgStringToPng(lastSheetPages[0], `${base}_开料加工单.png`, 2.5);
    } else {
      for (let i = 0; i < lastSheetPages.length; i++) {
        await exportSvgStringToPng(lastSheetPages[i], `${base}_开料加工单_P${i + 1}.png`, 2.5);
      }
    }
  } catch (err) {
    showToast(`导出加工单 PNG 失败：${err.message}`, 3800);
  } finally {
    btnExportPng.disabled = false;
  }
});

const RECENT_FILES_KEY = 'maycad_recent_files_v1';
const MAX_RECENT_FILES = 10;
let cachedSamplesList = [];

function loadRecentFiles() {
  try {
    const raw = localStorage.getItem(RECENT_FILES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveRecentFileEntry(entry) {
  const list = loadRecentFiles().filter((it) => it.filename !== entry.filename);
  list.unshift(entry);
  while (list.length > MAX_RECENT_FILES) list.pop();

  // If localStorage hits quota, evict oldest entries until it fits
  let saved = false;
  while (list.length > 0) {
    try {
      localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(list));
      saved = true;
      break;
    } catch {
      list.pop();
    }
  }
  if (!saved) {
    showToast('本地存储空间不足，未能写入最近打开记录（当前工程仍可正常保存为 .mctool）', 4000);
  }
  renderFileDropdown();
}

let currentDropdownValue = '';

function closeRecentDropdown() {
  recentDropdownMenuEl.classList.add('hidden');
}

function tryRecoverRawSceneFromRecent(targetName = '') {
  if (rawSceneText) return true;
  const recent = loadRecentFiles();
  const norm = (s) => String(s || '').trim().toLowerCase();
  const target = norm(targetName || currentPayload?.summary?.source_file || '');
  const baseTarget = norm(deriveSceneFilename(target));
  for (const it of recent) {
    const ext = extractRawSceneFromCacheEntry(it);
    if (!ext.rawSceneText) continue;
    const n1 = norm(it.filename);
    const n2 = norm(ext.rawSceneFileName);
    if (!target || n1 === target || n2 === target || norm(deriveSceneFilename(n1)) === baseTarget || norm(deriveSceneFilename(n2)) === baseTarget) {
      rawSceneText = ext.rawSceneText;
      rawSceneHasBom = ext.rawSceneHasBom;
      rawSceneFileName = ext.rawSceneFileName || currentPayload?.summary?.source_file || it.filename || '';
      return true;
    }
  }
  return false;
}

function promptAttachSourceScene(afterAction) {
  const targetName = deriveSceneFilename(rawSceneFileName || currentPayload?.summary?.source_file || 'frame.scene');
  const msg = `当前图纸来自早期缓存，缺少原始 .scene 源文件文本。\n请选择电脑上对应的「${targetName}」补齐源数据，补齐后将保留你当前的全部标注并立即继续。`;
  if (!confirm(msg)) return;
  pendingAfterAttachSource = afterAction;
  attachSourceSceneInputEl?.click();
}

function restoreRecentEntry(entry) {
  if (!entry || !entry.payload) return false;
  const ext = extractRawSceneFromCacheEntry(entry);
  rawSceneText = ext.rawSceneText;
  rawSceneHasBom = ext.rawSceneHasBom;
  rawSceneFileName = ext.rawSceneFileName || entry.filename || '';
  const ok = applyLoadedModel(entry.payload, entry.filename);
  if (ok && entry.project && typeof entry.project === 'object') {
    applyProjectState(entry.project);
    undoStack = [];
    redoStack = [];
    updateUndoButtons();
    refreshCompiled();
  }
  return ok;
}

if (attachSourceSceneInputEl) {
  attachSourceSceneInputEl.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const action = pendingAfterAttachSource;
    pendingAfterAttachSource = null;
    if (!file || !currentPayload) return;
    try {
      const buf = await file.arrayBuffer();
      const { content, has_bom: hasBom } = decodeSceneBytes(buf);
      const parsedModel = parseSceneText(content, file.name);
      const curCount = currentPayload.model?.profiles?.length || 0;
      const newCount = parsedModel.profiles?.length || 0;
      rawSceneText = content;
      rawSceneHasBom = hasBom;
      rawSceneFileName = file.name;
      // Persist recovered raw text back into recent cache without clearing current annotations
      saveRecentFileEntry({
        filename: currentPayload.summary?.source_file || file.name,
        size: file.size || content.length,
        openedAt: new Date().toISOString(),
        payload: currentPayload,
        rawSceneText: content,
        rawSceneHasBom: hasBom,
        rawSceneFileName: file.name,
        project: buildCurrentProjectPayload(),
      });
      if (newCount !== curCount) {
        alert(`已补齐源数据（但请注意：所选 .scene 型材数为 ${newCount} 根，当前画布为 ${curCount} 根），已保留当前全部标注。`);
      } else {
        showToast('已补齐原始 .scene，全部标注已保留');
      }
      if (action === 'save_mctool') openSaveMctoolModal();
      else if (action === 'export_raw_scene') exportRawSceneFile();
    } catch (err) {
      alert(`补齐源 .scene 失败：${err.message}`);
    }
  });
}

function populateRecentFilesContainer(containerEl, onClose, selectedValue = currentDropdownValue) {
  if (!containerEl) return;
  const recent = loadRecentFiles();
  containerEl.innerHTML = '';

  // Group 1: Recent opened files (editable: single delete & clear all)
  const recentHead = document.createElement('div');
  recentHead.className = 'dd-group-head';
  recentHead.innerHTML = `<span>最近打开 (${recent.length}/${MAX_RECENT_FILES})</span>`;
  if (recent.length > 0) {
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'dd-clear-btn';
    clearBtn.textContent = '清空';
    clearBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      try { localStorage.removeItem(RECENT_FILES_KEY); } catch {}
      renderFileDropdown(currentDropdownValue.startsWith('recent:') ? '' : currentDropdownValue);
    });
    recentHead.appendChild(clearBtn);
  }
  containerEl.appendChild(recentHead);

  if (recent.length === 0) {
    const emptyEl = document.createElement('div');
    emptyEl.className = 'dd-empty';
    emptyEl.textContent = '暂无最近打开记录';
    containerEl.appendChild(emptyEl);
  } else {
    recent.forEach((it, idx) => {
      const val = `recent:${idx}`;
      const row = document.createElement('div');
      row.className = `dd-item${selectedValue === val ? ' active' : ''}`;
      const kb = it.size ? `${(it.size / 1024).toFixed(1)} KB` : '';

      const nameEl = document.createElement('span');
      nameEl.className = 'dd-item-name';
      nameEl.textContent = it.filename;
      row.appendChild(nameEl);

      if (kb) {
        const sizeEl = document.createElement('span');
        sizeEl.className = 'dd-item-size';
        sizeEl.textContent = kb;
        row.appendChild(sizeEl);
      }

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'dd-del-btn';
      delBtn.title = '从最近记录中移除';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const next = loadRecentFiles().filter((_, i) => i !== idx);
        try { localStorage.setItem(RECENT_FILES_KEY, JSON.stringify(next)); } catch {}
        // Keep current canvas intact even if deleting the currently opened record
        renderFileDropdown(currentDropdownValue === val ? '' : currentDropdownValue);
      });
      row.appendChild(delBtn);

      row.addEventListener('click', () => {
        if (onClose) onClose();
        if (it.payload) {
          restoreRecentEntry(it);
          renderFileDropdown(val);
        }
      });
      containerEl.appendChild(row);
    });
  }

  // Group 2: Built-in samples (read-only)
  if (cachedSamplesList.length > 0) {
    const sampleHead = document.createElement('div');
    sampleHead.className = 'dd-group-head';
    sampleHead.textContent = '内置样本';
    containerEl.appendChild(sampleHead);

    for (const s of cachedSamplesList) {
      const val = `sample:${s.filename}`;
      const row = document.createElement('div');
      row.className = `dd-item${selectedValue === val ? ' active' : ''}`;
      const displayName = s.label || s.filename;
      row.innerHTML = `<span class="dd-item-name" title="${s.filename}">${displayName}</span><span class="dd-item-size">${(s.size_bytes / 1024).toFixed(1)} KB</span>`;
      row.addEventListener('click', () => {
        if (onClose) onClose();
        renderFileDropdown(val);
        loadSample(s.filename);
      });
      containerEl.appendChild(row);
    }
  }
}

function renderFileDropdown(selectedValue = currentDropdownValue) {
  currentDropdownValue = selectedValue || '';
  const recent = loadRecentFiles();
  populateRecentFilesContainer(recentDropdownMenuEl, closeRecentDropdown, currentDropdownValue);
  populateRecentFilesContainer(recentFilesModalBodyEl, () => closeSheet(recentFilesModalEl), currentDropdownValue);

  // Update trigger labels (desktop + mobile topbar)
  const activeName = currentPayload?.summary?.source_file;
  let labelText = '选择文件...';
  if (activeName) {
    labelText = activeName;
  } else if (selectedValue?.startsWith('recent:')) {
    const idx = parseInt(selectedValue.slice(7), 10);
    labelText = recent[idx]?.filename || '选择文件...';
  } else if (selectedValue?.startsWith('sample:')) {
    labelText = selectedValue.slice(7);
  }
  recentDropdownLabelEl.textContent = labelText;
  if (mobileFileTitleEl) mobileFileTitleEl.textContent = labelText === '选择文件...' ? '未加载文件' : labelText;
}

recentDropdownBtnEl.addEventListener('click', (e) => {
  e.stopPropagation();
  recentDropdownMenuEl.classList.toggle('hidden');
});
document.addEventListener('click', (e) => {
  if (!recentDropdownEl.contains(e.target)) closeRecentDropdown();
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeRecentDropdown();
});

function buildCurrentProjectPayload() {
  return {
    schema_version: PROJECT_SCHEMA_VERSION,
    rules_version: rulesConfig?.rules_version || '',
    source_file: rawSceneFileName || currentPayload?.summary?.source_file || '',
    order_meta: orderMeta,
    annotations,
    manual_holes: manualHoles,
    assembly_overrides: assemblyOverrides,
    bom_extras: {
      spare_overrides: spareOverrides,
      derived_overrides: derivedOverrides,
      custom_items: customItems,
      extra_items: customItems,
    },
  };
}

function exportRawSceneFile() {
  if (!currentPayload) {
    alert('请先打开一个 .scene 或 .mctool 文件。');
    return;
  }
  if (!rawSceneText && !tryRecoverRawSceneFromRecent()) {
    promptAttachSourceScene('export_raw_scene');
    return;
  }
  const bytes = encodeSceneBytes(rawSceneText, rawSceneHasBom);
  const outName = deriveSceneFilename(rawSceneFileName || currentPayload.summary.source_file);
  downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), outName);
  showToast(`已无损导出：${outName}`);
}

function openSaveMctoolModal() {
  if (!currentPayload) {
    alert('请先打开一个 .scene 或 .mctool 文件后再保存工程。');
    return;
  }
  if (!rawSceneText && !tryRecoverRawSceneFromRecent()) {
    promptAttachSourceScene('save_mctool');
    return;
  }
  if (mctoolFilenameInputEl) {
    mctoolFilenameInputEl.value = deriveMctoolFilename(rawSceneFileName || currentPayload.summary.source_file);
  }
  if (chkMctoolSanitizeEl) chkMctoolSanitizeEl.checked = false;
  saveMctoolModalEl?.classList.remove('hidden');
  setTimeout(() => mctoolFilenameInputEl?.focus(), 30);
}

function closeProjectDropdown() {
  projectDropdownMenuEl?.classList.add('hidden');
}

btnExportProject.addEventListener('click', openSaveMctoolModal);
if (projectDropdownBtnEl) {
  projectDropdownBtnEl.addEventListener('click', (e) => {
    e.stopPropagation();
    projectDropdownMenuEl?.classList.toggle('hidden');
  });
}
document.addEventListener('click', (e) => {
  if (projectDropdownEl && !projectDropdownEl.contains(e.target)) closeProjectDropdown();
});
let lastOpenedFileHandle = null;
let bypassNativeOpenPicker = false;

async function pickLocalFileWithHandle(fallbackInputEl) {
  if (typeof window.showOpenFilePicker !== 'function') {
    if (fallbackInputEl) {
      bypassNativeOpenPicker = true;
      fallbackInputEl.click();
      bypassNativeOpenPicker = false;
    }
    return;
  }
  try {
    const [handle] = await window.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'MayCAD 工程与场景',
          accept: { 'application/octet-stream': ['.scene', '.mctool', '.txt', '.json'] },
        },
      ],
    });
    if (!handle) return;
    const file = await handle.getFile();
    lastOpenedFileHandle = handle;
    await openAnyFile(file);
  } catch (err) {
    if (err?.name === 'AbortError') return;
    console.warn('showOpenFilePicker unavailable, falling back to input:', err);
    if (fallbackInputEl) {
      bypassNativeOpenPicker = true;
      fallbackInputEl.click();
      bypassNativeOpenPicker = false;
    }
  }
}

if (pmOpenProject) pmOpenProject.addEventListener('click', () => {
  closeProjectDropdown();
  pickLocalFileWithHandle(projectInputEl);
});
if (pmUpdateScene) pmUpdateScene.addEventListener('click', () => {
  closeProjectDropdown();
  if (!currentPayload) { alert('请先打开一个已标注的 .mctool 或 .scene 文件。'); return; }
  updateSceneInputEl?.click();
});
if (pmExportRawScene) pmExportRawScene.addEventListener('click', () => { closeProjectDropdown(); exportRawSceneFile(); });
if (btnCloseSaveMctool) btnCloseSaveMctool.addEventListener('click', () => saveMctoolModalEl?.classList.add('hidden'));
if (saveMctoolModalEl) saveMctoolModalEl.addEventListener('click', (e) => { if (e.target === saveMctoolModalEl) saveMctoolModalEl.classList.add('hidden'); });
if (btnConfirmExportMctool) {
  btnConfirmExportMctool.addEventListener('click', async () => {
    if (!currentPayload || !rawSceneText) return;
    try {
      const sanitize = Boolean(chkMctoolSanitizeEl?.checked);
      const outName = deriveMctoolFilename(mctoolFilenameInputEl?.value || rawSceneFileName || currentPayload.summary.source_file);
      const bundle = buildMctoolBundle({
        appVersion: MCTOOL_APP_VERSION,
        sceneFileName: rawSceneFileName || currentPayload.summary.source_file,
        sceneContent: rawSceneText,
        hasBom: rawSceneHasBom,
        model: currentPayload.model,
        project: buildCurrentProjectPayload(),
        sanitize,
      });
      const text = serializeMctoolBundle(bundle);
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' });

      if (typeof window.showSaveFilePicker === 'function') {
        try {
          const baseOpts = {
            suggestedName: outName,
            startIn: lastOpenedFileHandle || 'documents',
            types: [
              {
                description: 'MayCAD 加工工程 (.mctool)',
                accept: { 'application/octet-stream': ['.mctool'] },
              },
            ],
          };
          let handle;
          try {
            handle = await window.showSaveFilePicker(baseOpts);
          } catch (pickErr) {
            if (pickErr?.name === 'AbortError') return;
            if (baseOpts.startIn !== 'documents') {
              handle = await window.showSaveFilePicker({ ...baseOpts, startIn: 'documents' });
            } else {
              throw pickErr;
            }
          }
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
          lastOpenedFileHandle = handle;
          saveMctoolModalEl?.classList.add('hidden');
          showToast(sanitize ? `已脱敏保存：${handle.name || outName}` : `已保存工程：${handle.name || outName}`);
          return;
        } catch (fsErr) {
          if (fsErr?.name === 'AbortError') return;
          console.warn('showSaveFilePicker fallback to download:', fsErr);
        }
      }

      downloadBlob(blob, outName);
      saveMctoolModalEl?.classList.add('hidden');
      showToast(sanitize ? `已脱敏导出：${outName}` : `已导出单文件工程：${outName}`);
    } catch (err) {
      alert(`导出 .mctool 失败: ${err.message}`);
    }
  });
}
if (btnCloseSceneUpdate) btnCloseSceneUpdate.addEventListener('click', () => sceneUpdateModalEl?.classList.add('hidden'));
if (btnConfirmSceneUpdate) btnConfirmSceneUpdate.addEventListener('click', () => sceneUpdateModalEl?.classList.add('hidden'));
if (sceneUpdateModalEl) sceneUpdateModalEl.addEventListener('click', (e) => { if (e.target === sceneUpdateModalEl) sceneUpdateModalEl.classList.add('hidden'); });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeProjectDropdown();
    if (saveMctoolModalEl && !saveMctoolModalEl.classList.contains('hidden')) saveMctoolModalEl.classList.add('hidden');
    if (sceneUpdateModalEl && !sceneUpdateModalEl.classList.contains('hidden')) sceneUpdateModalEl.classList.add('hidden');
  }
});

function showStatusError(msg) {
  statusTextEl.textContent = msg;
  statusTextEl.style.color = '#fca5a5';
}

function showStatusOk(msg) {
  statusTextEl.textContent = msg;
  statusTextEl.style.color = '';
}

function applyLoadedModel(payload, filename = '') {
  const profiles = payload?.model?.profiles;
  if (!Array.isArray(profiles) || profiles.length === 0) {
    const label = filename || payload?.summary?.source_file || '未知文件';
    const errMsg = `加载失败 (${label})：未解析到任何有效型材数据`;
    showStatusError(errMsg);
    alert(errMsg);
    return false;
  }

  // Clear all previous state, active modes, modals & scene caches
  if (assemblyMode) exitAssemblyMode();
  if (previewMode) exitPreviewMode();
  closeAssemblyPreviewModal();
  if (guideVideoModalEl && !guideVideoModalEl.classList.contains('hidden')) closeGuideVideoModal();
  bomModalEl?.classList.add('hidden');
  sheetModalEl?.classList.add('hidden');
  manualModalEl?.classList.add('hidden');
  saveMctoolModalEl?.classList.add('hidden');
  sceneUpdateModalEl?.classList.add('hidden');
  annotations = {};
  manualHoles = [];
  orderMeta = { ...defaultOrderMeta(), profile_finish: inferDefaultFinish(payload.model) };
  derivedOverrides = {};
  spareOverrides = {};
  assemblyOverrides = { span_axis_mode: 'auto', profile_step_map: {}, step_titles: {}, step_cameras: {} };
  assemblyPlan = null;
  customItems = buildSeriesDefaultExtras(inferPrimarySeries(payload.model), orderMeta.profile_finish);
  lastFrameSnapshotUrl = '';
  lastSheetPages = [];
  if (typeof clearAutoAnnotateOnModelChange === 'function') {
    clearAutoAnnotateOnModelChange();
  }
  undoStack = [];
  redoStack = [];
  updateUndoButtons();

  // Clear 3D groups before rebuilding
  clearGroup(profilesGroup);
  clearGroup(jointsGroup);
  clearGroup(annotationsGroup);
  clearGroup(markerGroup);

  const label = filename || payload.summary?.source_file || '';
  showStatusOk(`已加载 ${label}`);
  buildSceneFromPayload(payload, true);
  if (label) {
    recentDropdownLabelEl.textContent = label;
    if (mobileFileTitleEl) mobileFileTitleEl.textContent = label;
  }
  return true;
}

function buildPayloadFromSceneText(xmlText, filename) {
  const model = parseSceneText(xmlText, filename);
  const detection = detectJoints(model);
  return {
    model,
    joints: detection.joints,
    end_to_end: detection.end_to_end,
    unmatched_source_connectors: detection.unmatched_source_connectors,
    summary: {
      ...detection.summary,
      source_file: model.source_file,
      bounds_mm: computeBounds(model.profiles),
      warnings_count: (model.warnings || []).length,
    },
  };
}

function applyProjectState(project) {
  orderMeta = { ...defaultOrderMeta(), ...(project.order_meta || {}) };
  annotations = project.annotations || {};
  manualHoles = project.manual_holes || [];
  assemblyOverrides = project.assembly_overrides && typeof project.assembly_overrides === 'object'
    ? {
        span_axis_mode: project.assembly_overrides.span_axis_mode === 'X' || project.assembly_overrides.span_axis_mode === 'Z'
          ? project.assembly_overrides.span_axis_mode
          : 'auto',
        profile_step_map: project.assembly_overrides.profile_step_map || {},
        step_titles: project.assembly_overrides.step_titles || {},
        step_cameras: project.assembly_overrides.step_cameras || {},
      }
    : { span_axis_mode: 'auto', profile_step_map: {}, step_titles: {}, step_cameras: {} };
  derivedOverrides = project.bom_extras?.derived_overrides || {};
  spareOverrides = project.bom_extras?.spare_overrides || {};
  const importedList = project.bom_extras?.custom_items?.length
    ? project.bom_extras.custom_items
    : project.bom_extras?.extra_items || bomExtrasConfig?.extra_items || [];
  customItems = normalizeExtraToCustom(importedList);
}

async function importMctoolFile(file, preReadText = null) {
  if (!file) return;
  showStatusOk(`正在打开工程 ${file.name}...`);
  try {
    const rawText = preReadText !== null ? preReadText : await file.text();
    const bundle = parseMctoolText(rawText);
    const sceneName = bundle.scene.file_name || bundle.project.source_file || deriveSceneFilename(file.name);
    const sceneContent = bundle.scene.content;
    const hasBom = Boolean(bundle.scene.has_bom);

    const data = buildPayloadFromSceneText(sceneContent, sceneName);
    rawSceneText = sceneContent;
    rawSceneHasBom = hasBom;
    rawSceneFileName = sceneName;

    const ok = applyLoadedModel(data, sceneName);
    if (!ok) return;

    applyProjectState(bundle.project);
    undoStack = [];
    redoStack = [];
    updateUndoButtons();
    refreshCompiled();

    const annCount = Object.keys(annotations || {}).length;
    saveRecentFileEntry({
      filename: file.name,
      size: file.size || rawText.length,
      openedAt: new Date().toISOString(),
      payload: data,
      rawSceneText: sceneContent,
      rawSceneHasBom: hasBom,
      rawSceneFileName: sceneName,
      project: bundle.project,
    });
    renderFileDropdown('recent:0');
    showStatusOk(`已加载工程 ${file.name}（${annCount} 处标注）`);
    showToast(`已加载工程：${file.name}（恢复 ${annCount} 处标注）`);
    if (recentDropdownLabelEl) recentDropdownLabelEl.textContent = file.name;
    if (mobileFileTitleEl) mobileFileTitleEl.textContent = file.name;
  } catch (err) {
    const msg = `打开 .mctool 失败 (${file.name}): ${err.message}`;
    showStatusError(msg);
    alert(msg);
  }
}

function renderSceneUpdateReport(report, newFileName) {
  if (!sceneUpdateReportBodyEl) return;
  const kept = report.keptAnnotations.length;
  const review = report.reviewAnnotations.length;
  const removed = report.removedAnnotations.length;
  const { added, removed: remP, changed } = report.diff;
  const lines = [];
  const escHtml = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  lines.push(`<div>已切换源图纸为 <strong>${escHtml(newFileName)}</strong></div>`);
  if (added.length) lines.push(`<div>新增型材 ID：${added.join(', ')}</div>`);
  if (remP.length) lines.push(`<div>删除型材 ID：${remP.join(', ')}</div>`);
  if (changed.length) lines.push(`<div>几何改动型材 ID：${changed.join(', ')}</div>`);
  if (review > 0) {
    const sample = report.reviewAnnotations.slice(0, 6).map((x) => `${x.joint_id}(#${x.profile_ids.join('/#')})`).join('、');
    lines.push(`<div style="color:#fbbf24;">待复核节点：${sample}${review > 6 ? ` 等共 ${review} 处` : ''}</div>`);
  }
  if (report.removedManualHoles.length || report.reviewManualHoles.length) {
    lines.push(`<div>手动补孔：保留 ${report.keptManualHoles.length}、待复核 ${report.reviewManualHoles.length}、已移除 ${report.removedManualHoles.length}</div>`);
  }
  if (report.removedStepMap.length) {
    lines.push(`<div>已清理失效步骤指定型材：${report.removedStepMap.join(', ')}</div>`);
  }
  if (!added.length && !remP.length && !changed.length && !removed) {
    lines.push(`<div style="color:#34d399;">所有型材几何未发生变动，全部标注已原样保留。</div>`);
  }
  sceneUpdateReportBodyEl.innerHTML =
    `<div class="mig-stats">` +
    `<div class="mig-stat-card"><div class="mig-stat-num ok">${kept}</div><div class="mig-stat-lbl">原标注已自动保留</div></div>` +
    `<div class="mig-stat-card"><div class="mig-stat-num warn">${review}</div><div class="mig-stat-lbl">关联型材已改动（建议复核）</div></div>` +
    `<div class="mig-stat-card"><div class="mig-stat-num del">${removed}</div><div class="mig-stat-lbl">对应结构已删除（已清理）</div></div>` +
    `</div>` +
    `<div class="mig-detail-box">${lines.join('')}</div>`;
  sceneUpdateModalEl?.classList.remove('hidden');
}

async function updateSourceSceneFile(file) {
  if (!file || !currentPayload) return;
  try {
    const buf = await file.arrayBuffer();
    const { content: newSceneText, has_bom: newHasBom } = decodeSceneBytes(buf);
    const newData = buildPayloadFromSceneText(newSceneText, file.name);
    if (!Array.isArray(newData?.model?.profiles) || newData.model.profiles.length === 0) {
      alert(`更新失败 (${file.name})：未解析到任何有效型材数据`);
      return;
    }

    const oldFp = computeGeometryFingerprint(currentPayload.model);
    const newFp = computeGeometryFingerprint(newData.model);
    const curProj = buildCurrentProjectPayload();
    const { project: migratedProj, report } = migrateProjectOnSceneUpdate({
      oldFingerprint: oldFp,
      newFingerprint: newFp,
      newJoints: newData.joints,
      newProfiles: newData.model.profiles,
      project: curProj,
    });

    rawSceneText = newSceneText;
    rawSceneHasBom = newHasBom;
    rawSceneFileName = file.name;
    migratedProj.source_file = file.name;

    applyLoadedModel(newData, file.name);
    applyProjectState(migratedProj);
    undoStack = [];
    redoStack = [];
    updateUndoButtons();
    refreshCompiled();

    saveRecentFileEntry({
      filename: file.name,
      size: file.size || newSceneText.length,
      openedAt: new Date().toISOString(),
      payload: newData,
      rawSceneText: newSceneText,
      rawSceneHasBom: newHasBom,
      rawSceneFileName: file.name,
      project: migratedProj,
    });
    renderFileDropdown('recent:0');
    renderSceneUpdateReport(report, file.name);
  } catch (err) {
    const msg = `更新源 .scene 失败 (${file.name}): ${err.message}`;
    showStatusError(msg);
    alert(msg);
  }
}

async function openAnyFile(file) {
  if (!file) return;
  const lower = String(file.name || '').toLowerCase();
  if (lower.endsWith('.mctool')) {
    await importMctoolFile(file);
    return;
  }
  if (lower.endsWith('.scene')) {
    await uploadSceneFile(file);
    return;
  }
  // Extension fallback (e.g. mobile browser strips extension): inspect content
  const txt = await file.text();
  if (isMctoolText(txt)) {
    await importMctoolFile(file, txt);
  } else if (txt.trimStart().startsWith('<?xml') || txt.includes('<scene>')) {
    await uploadSceneFile(file);
  } else {
    const msg = '仅支持打开 .mctool 工程文件或 MayCAD .scene 图纸';
    showStatusError(msg);
    alert(msg);
  }
}

projectInputEl.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) await openAnyFile(file);
});
if (updateSceneInputEl) {
  updateSceneInputEl.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) await updateSourceSceneFile(file);
  });
}

async function loadSample(filename) {
  lastOpenedFileHandle = null;
  const sampleMeta = cachedSamplesList.find((s) => s.filename === filename);
  const displayLabel = sampleMeta?.label || filename;
  showStatusOk(`正在加载 ${displayLabel}...`);
  try {
    const res = await fetch(`./samples/${encodeURIComponent(filename)}`);
    if (!res.ok) {
      const msg = `加载内置样本失败 (${filename}): HTTP ${res.status}`;
      showStatusError(msg);
      alert(msg);
      return;
    }
    const buf = await res.arrayBuffer();
    const { content: rawText, has_bom: hasBom } = decodeSceneBytes(buf);
    if (/\.mctool$/i.test(filename) || isMctoolText(rawText)) {
      const bundle = parseMctoolText(rawText);
      const sceneName = bundle.scene.file_name || bundle.project.source_file || deriveSceneFilename(filename);
      const sceneContent = bundle.scene.content;
      const sceneHasBom = Boolean(bundle.scene.has_bom);
      const data = buildPayloadFromSceneText(sceneContent, sceneName);
      rawSceneText = sceneContent;
      rawSceneHasBom = sceneHasBom;
      rawSceneFileName = sceneName;
      const ok = applyLoadedModel(data, sceneName);
      if (!ok) return;
      applyProjectState(bundle.project);
      undoStack = [];
      redoStack = [];
      updateUndoButtons();
      refreshCompiled();
      const annCount = Object.keys(annotations || {}).length;
      showStatusOk(`已加载样本 ${displayLabel}（${annCount} 处标注）`);
      if (recentDropdownLabelEl) recentDropdownLabelEl.textContent = displayLabel;
      if (mobileFileTitleEl) mobileFileTitleEl.textContent = displayLabel;
      return;
    }
    const data = buildPayloadFromSceneText(rawText, filename);
    rawSceneText = rawText;
    rawSceneHasBom = hasBom;
    rawSceneFileName = filename;
    applyLoadedModel(data, filename);
  } catch (err) {
    const msg = `加载内置样本异常 (${filename}): ${err.message}`;
    showStatusError(msg);
    alert(msg);
  }
}

async function uploadSceneFile(file) {
  showStatusOk(`正在打开 ${file.name}...`);
  try {
    const buf = await file.arrayBuffer();
    const { content: xmlText, has_bom: hasBom } = decodeSceneBytes(buf);
    const data = buildPayloadFromSceneText(xmlText, file.name);
    rawSceneText = xmlText;
    rawSceneHasBom = hasBom;
    rawSceneFileName = file.name;
    applyLoadedModel(data, file.name);
    saveRecentFileEntry({
      filename: file.name,
      size: file.size || xmlText.length,
      openedAt: new Date().toISOString(),
      payload: data,
      rawSceneText: xmlText,
      rawSceneHasBom: hasBom,
      rawSceneFileName: file.name,
    });
    renderFileDropdown('recent:0');
  } catch (err) {
    const msg = `打开 .scene 失败 (${file.name}): ${err.message}`;
    showStatusError(msg);
    alert(msg);
  }
}
fileInputEl.addEventListener('click', (e) => {
  if (bypassNativeOpenPicker) return;
  if (typeof window.showOpenFilePicker === 'function') {
    e.preventDefault();
    pickLocalFileWithHandle(fileInputEl);
  }
});
fileInputEl.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (file) openAnyFile(file);
});

viewportEl.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropOverlayEl.textContent = '松开以打开 .mctool 工程文件或 .scene 图纸';
  dropOverlayEl.classList.remove('hidden');
});
viewportEl.addEventListener('dragleave', (e) => { if (e.target === viewportEl) dropOverlayEl.classList.add('hidden'); });
viewportEl.addEventListener('drop', (e) => {
  e.preventDefault();
  dropOverlayEl.classList.add('hidden');
  const file = e.dataTransfer?.files?.[0];
  if (file) openAnyFile(file);
});

function resize() {
  const w = viewportEl.clientWidth;
  const h = viewportEl.clientHeight;
  if (w === 0 || h === 0) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  assemblyLabelCanvas.width = Math.round(w * dpr);
  assemblyLabelCanvas.height = Math.round(h * dpr);
}
window.addEventListener('resize', resize);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(resize).observe(viewportEl);
}
resize();

function getSectionSpecCode(profile) {
  const w = Math.round(Number(profile?.section_w || 0));
  const h = Math.round(Number(profile?.section_h || 0));
  if (w > 0 && h > 0) {
    const a = Math.min(w, h);
    const b = Math.max(w, h);
    return `${a}${b}`;
  }
  return String(profile?.profile_type || '未知');
}

function getAssemblyGroups() {
  const profiles = currentPayload?.model?.profiles || [];
  const specCounts = new Map();
  const groupMap = new Map();

  for (const p of profiles) {
    const spec = getSectionSpecCode(p);
    specCounts.set(spec, (specCounts.get(spec) || 0) + 1);
    const lenRounded = Math.round(p.length_mm * 10) / 10;
    const key = `${spec}|${lenRounded}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, { key, spec, profile_type: p.profile_type, length_mm: p.length_mm, count: 0 });
    }
    groupMap.get(key).count += 1;
  }

  // Rank specs by total count descending (primary spec gets 'A'), then spec code ascending
  const specsSorted = Array.from(specCounts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([spec, totalCount], sIdx) => {
      const baseStyle = ASM_SPEC_STYLES[sIdx % ASM_SPEC_STYLES.length];
      const prefix = sIdx < 26 ? String.fromCharCode(65 + sIdx) : `S${sIdx + 1}`;
      return { spec, totalCount, prefix, style: { ...baseStyle, prefix } };
    });
  const isMultiSpec = specsSorted.length >= 2;
  const specMetaByCode = new Map(specsSorted.map((s) => [s.spec, s]));

  const list = [];
  const byKey = new Map();
  let globalIdx = 0;

  for (const sm of specsSorted) {
    const specGroups = Array.from(groupMap.values())
      .filter((g) => g.spec === sm.spec)
      .sort((a, b) => b.length_mm - a.length_mm);
    specGroups.forEach((g, localIdx) => {
      globalIdx += 1;
      g.index = globalIdx;
      g.specPrefix = sm.prefix;
      g.localIndex = localIdx + 1;
      g.badgeText = isMultiSpec ? `${sm.prefix}${localIdx + 1}` : `${globalIdx}`;
      g.color = ASM_PALETTE[(globalIdx - 1) % ASM_PALETTE.length];
      g.specStyle = sm.style;
      list.push(g);
      byKey.set(g.key, g);
    });
  }

  return { list, byKey, specs: specsSorted, isMultiSpec, specMetaByCode };
}

function fmtAsmLength(mm, unit = asmUnit) {
  return formatDimensionValue(mm, unit);
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function computeProjectedLabels(viewW, viewH, cfg) {
  const profiles = currentPayload?.model?.profiles || [];
  const { byKey, isMultiSpec } = getAssemblyGroups();
  const labels = [];

  for (const p of profiles) {
    const mid = new THREE.Vector3(
      (p.start_xyz[0] + p.end_xyz[0]) / 2,
      (p.start_xyz[1] + p.end_xyz[1]) / 2,
      (p.start_xyz[2] + p.end_xyz[2]) / 2
    );
    const proj = mid.clone().project(camera);
    if (proj.z < -1 || proj.z > 1) continue;
    const ax = (proj.x * 0.5 + 0.5) * viewW;
    const ay = (-proj.y * 0.5 + 0.5) * viewH;
    const spec = getSectionSpecCode(p);
    const key = `${spec}|${Math.round(p.length_mm * 10) / 10}`;
    const grp = byKey.get(key);
    const lenText = fmtAsmLength(p.length_mm, asmUnit);
    const isDualLine = isMultiSpec && asmLabelMode === 'length';
    const text = asmLabelMode === 'index' ? grp.badgeText : lenText;
    const subText = isDualLine ? grp.spec : '';
    const boxH = isDualLine ? cfg.dualBoxH : cfg.boxH;
    const mainW = text.length * cfg.fontSize * 0.66;
    const subW = subText ? subText.length * cfg.subFontSize * 0.66 : 0;
    const estW = Math.max(boxH, Math.max(mainW, subW) + cfg.padX * 2);
    labels.push({
      ax,
      ay,
      x: ax,
      y: ay,
      w: estW,
      h: boxH,
      text,
      subText,
      color: grp.color,
      specStyle: grp.specStyle,
      isMultiSpec,
    });
  }

  // Lightweight iterative collision relaxation scaled to selected size tier
  const maxIter = asmSize === 'xs' ? 20 : 14;
  for (let iter = 0; iter < maxIter; iter++) {
    let moved = false;
    for (let i = 0; i < labels.length; i++) {
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i];
        const b = labels[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minX = (a.w + b.w) * 0.5 + cfg.gapX;
        const minY = (a.h + b.h) * 0.5 + cfg.gapY;
        if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
          const ox = (minX - Math.abs(dx)) * 0.5;
          const oy = (minY - Math.abs(dy)) * 0.5;
          if (oy <= ox) {
            const sy = dy >= 0 ? 1 : -1;
            a.y -= sy * oy;
            b.y += sy * oy;
          } else {
            const sx = dx >= 0 ? 1 : -1;
            a.x -= sx * ox;
            b.x += sx * ox;
          }
          moved = true;
        }
      }
    }
    if (!moved) break;
  }
  return labels;
}

function syncAsmBoundsUi() {
  if (!asmBoundsTogglesEl) return;
  asmBoundsTogglesEl.classList.toggle('hidden', asmLabelMode !== 'bounds');
  const outerBtn = asmBoundsTogglesEl.querySelector('[data-asm-bounds="outer"]');
  const innerBtn = asmBoundsTogglesEl.querySelector('[data-asm-bounds="inner"]');
  if (outerBtn) outerBtn.classList.toggle('active', asmBoundsOuter);
  if (innerBtn) innerBtn.classList.toggle('active', asmBoundsInner);
}

function projectWorldPoint(pt, viewW, viewH) {
  const v = new THREE.Vector3(pt[0], pt[1], pt[2]).project(camera);
  if (v.z < -1 || v.z > 1) return null;
  return { x: (v.x * 0.5 + 0.5) * viewW, y: (-v.y * 0.5 + 0.5) * viewH, z: v.z };
}

function drawCadArrowhead(ctx, tipX, tipY, dirX, dirY, len, halfW, color) {
  const nx = -dirY;
  const ny = dirX;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(tipX - dirX * len + nx * halfW, tipY - dirY * len + ny * halfW);
  ctx.lineTo(tipX - dirX * len - nx * halfW, tipY - dirY * len - ny * halfW);
  ctx.closePath();
  ctx.fill();
}

function drawCadDimPill(ctx, x, y, w, h, text, cfg, strokeColor, textColor, fillColor) {
  roundRectPath(ctx, x - w / 2, y - h / 2, w, h, cfg.radius);
  ctx.fillStyle = fillColor;
  ctx.fill();
  ctx.lineWidth = Math.max(1.0, cfg.lineWidth);
  ctx.strokeStyle = strokeColor;
  ctx.setLineDash([]);
  ctx.stroke();
  ctx.fillStyle = textColor;
  ctx.font = `700 ${cfg.fontSize}px 'Microsoft YaHei', 'SimHei', sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.4);
}

function getBoundsSummaryParts(dimData, unit = asmUnit) {
  const u = unit === 'mm' ? 'mm' : 'cm';
  const outerText = `宽 ${formatDimensionValue(dimData.outer.width_mm, unit)}${u}  ·  深 ${formatDimensionValue(dimData.outer.depth_mm, unit)}${u}  ·  高 ${formatDimensionValue(dimData.outer.height_mm, unit)}${u}`;
  const innerGroups = [];
  if (dimData.inner.widths.length) {
    innerGroups.push(`内宽：${dimData.inner.widths.map((w) => formatDimensionValue(w.value_mm, unit)).join(' / ')} ${u}`);
  }
  if (dimData.inner.heights.length) {
    innerGroups.push(`内高：${dimData.inner.heights.map((h) => formatDimensionValue(h.value_mm, unit)).join(' / ')} ${u}`);
  }
  if (dimData.inner.depths.length) {
    innerGroups.push(`内深：${dimData.inner.depths.map((d) => formatDimensionValue(d.value_mm, unit)).join(' / ')} ${u}`);
  }
  return { outerText, innerGroups, unitSuffix: u };
}

function drawCadDimensionBoundsOnCtx(ctx, viewW, viewH, scale = 1) {
  const profiles = currentPayload?.model?.profiles || [];
  if (!profiles.length) return;
  const cfg = ASM_SIZE_CONFIGS[asmSize] || ASM_SIZE_CONFIGS.md;
  const dimData = computeDimensionBounds(profiles);
  const { min: bMin, max: bMax } = dimData.bounds;
  const centerWorld = [
    (bMin[0] + bMax[0]) * 0.5,
    (bMin[1] + bMax[1]) * 0.5,
    (bMin[2] + bMax[2]) * 0.5,
  ];
  const centerPx = projectWorldPoint(centerWorld, viewW, viewH) || { x: viewW * 0.5, y: viewH * 0.5 };

  const arrowLen = Math.max(5.5, cfg.fontSize * 0.62);
  const arrowHalfW = Math.max(2.3, arrowLen * 0.36);
  const mainLw = Math.max(1.25, cfg.lineWidth * 1.1);
  const tickLen = Math.max(5, cfg.fontSize * 0.52);
  const outOffset = Math.max(26, cfg.boxH + 14);
  const marginPad = 8;

  ctx.save();
  ctx.scale(scale, scale);

  const clampPill = (lb) => {
    lb.x = Math.min(viewW - lb.w * 0.5 - marginPad, Math.max(lb.w * 0.5 + marginPad, lb.x));
    lb.y = Math.min(viewH - lb.h * 0.5 - marginPad, Math.max(lb.h * 0.5 + marginPad, lb.y));
  };

  // 1) Inner clear openings (emerald green)
  if (asmBoundsInner && dimData.inner.lines.length > 0) {
    const INNER_LINE = '#059669';
    const INNER_TEXT = '#047857';
    const INNER_FILL = 'rgba(255, 255, 255, 0.96)';
    const innerPills = [];

    for (const ln of dimData.inner.lines) {
      const s1 = projectWorldPoint(ln.p1, viewW, viewH);
      const s2 = projectWorldPoint(ln.p2, viewW, viewH);
      if (!s1 || !s2) continue;
      const dx = s2.x - s1.x;
      const dy = s2.y - s1.y;
      const len = Math.hypot(dx, dy);
      if (len < 10) continue;
      const ux = dx / len;
      const uy = dy / len;
      const nx = -uy;
      const ny = ux;

      // Subtle white halo under inner line so it remains legible over profiles
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
      ctx.lineWidth = mainLw + 2.2;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();

      // Main emerald line
      ctx.strokeStyle = INNER_LINE;
      ctx.lineWidth = mainLw;
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();

      // Face-to-face end ticks
      for (const sp of [s1, s2]) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.lineWidth = mainLw + 1.8;
        ctx.beginPath();
        ctx.moveTo(sp.x - nx * tickLen, sp.y - ny * tickLen);
        ctx.lineTo(sp.x + nx * tickLen, sp.y + ny * tickLen);
        ctx.stroke();

        ctx.strokeStyle = INNER_LINE;
        ctx.lineWidth = Math.max(1.1, mainLw * 0.9);
        ctx.beginPath();
        ctx.moveTo(sp.x - nx * tickLen, sp.y - ny * tickLen);
        ctx.lineTo(sp.x + nx * tickLen, sp.y + ny * tickLen);
        ctx.stroke();
      }

      if (len >= arrowLen * 2.4) {
        drawCadArrowhead(ctx, s1.x, s1.y, -ux, -uy, arrowLen * 0.92, arrowHalfW * 0.92, INNER_LINE);
        drawCadArrowhead(ctx, s2.x, s2.y, ux, uy, arrowLen * 0.92, arrowHalfW * 0.92, INNER_LINE);
      } else {
        ctx.fillStyle = INNER_LINE;
        ctx.beginPath();
        ctx.arc(s1.x, s1.y, 2.2, 0, Math.PI * 2);
        ctx.arc(s2.x, s2.y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }

      const text = formatDimensionValue(ln.value_mm, asmUnit);
      ctx.font = `700 ${cfg.fontSize}px 'Microsoft YaHei', 'SimHei', sans-serif`;
      const tw = ctx.measureText(text).width;
      const w = Math.max(cfg.boxH, tw + cfg.padX * 2);
      const ax = (s1.x + s2.x) * 0.5;
      const ay = (s1.y + s2.y) * 0.5;
      innerPills.push({ ax, ay, x: ax, y: ay, w, h: cfg.boxH, text });
    }

    // Relax inner pill collisions cleanly
    for (let iter = 0; iter < 16; iter++) {
      let moved = false;
      for (let i = 0; i < innerPills.length; i++) {
        for (let j = i + 1; j < innerPills.length; j++) {
          const a = innerPills[i];
          const b = innerPills[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minX = (a.w + b.w) * 0.5 + cfg.gapX + 2;
          const minY = (a.h + b.h) * 0.5 + cfg.gapY + 2;
          if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
            const ox = (minX - Math.abs(dx)) * 0.5;
            const oy = (minY - Math.abs(dy)) * 0.5;
            if (oy <= ox) {
              const sy = dy >= 0 ? 1 : -1;
              a.y -= sy * oy;
              b.y += sy * oy;
            } else {
              const sx = dx >= 0 ? 1 : -1;
              a.x -= sx * ox;
              b.x += sx * ox;
            }
            moved = true;
          }
        }
      }
      if (!moved) break;
    }

    for (const lb of innerPills) {
      clampPill(lb);
      if (Math.hypot(lb.x - lb.ax, lb.y - lb.ay) > cfg.leaderThresh) {
        ctx.strokeStyle = 'rgba(5, 150, 105, 0.72)';
        ctx.lineWidth = Math.max(0.75, cfg.lineWidth * 0.72);
        ctx.beginPath();
        ctx.moveTo(lb.ax, lb.ay);
        ctx.lineTo(lb.x, lb.y);
        ctx.stroke();
      }
      drawCadDimPill(ctx, lb.x, lb.y, lb.w, lb.h, lb.text, cfg, INNER_LINE, INNER_TEXT, INNER_FILL);
    }
  }

  // 2) Outer bounding box dimensions (deep blue CAD extension lines)
  if (asmBoundsOuter && dimData.outer.lines.length > 0) {
    const OUTER_LINE = '#1d4ed8';
    const OUTER_EXT = 'rgba(29, 78, 216, 0.62)';
    const OUTER_FILL = 'rgba(239, 246, 255, 0.97)';
    const outerPills = [];

    for (const ln of dimData.outer.lines) {
      // Pick the best visible silhouette candidate edge from the current orbit angle
      let best = null;
      for (const cand of ln.candidates) {
        const s1 = projectWorldPoint(cand.p1, viewW, viewH);
        const s2 = projectWorldPoint(cand.p2, viewW, viewH);
        if (!s1 || !s2) continue;
        const mx = (s1.x + s2.x) * 0.5;
        const my = (s1.y + s2.y) * 0.5;
        const score = ln.axis === 1 ? mx : my;
        if (!best || score > best.score) {
          best = { s1, s2, mx, my, score };
        }
      }
      if (!best) continue;
      const { s1, s2, mx, my } = best;
      const dx = s2.x - s1.x;
      const dy = s2.y - s1.y;
      const len = Math.hypot(dx, dy);
      if (len < 12) continue;

      const ux = dx / len;
      const uy = dy / len;
      let nx = -uy;
      let ny = ux;
      const toOutX = mx - centerPx.x;
      const toOutY = my - centerPx.y;
      const dotOut = nx * toOutX + ny * toOutY;
      if (Math.abs(dotOut) < 1e-2) {
        const fallbackX = ln.axis === 1 ? 1 : 0;
        const fallbackY = ln.axis === 1 ? 0 : 1;
        if (nx * fallbackX + ny * fallbackY < 0) {
          nx = -nx;
          ny = -ny;
        }
      } else if (dotOut < 0) {
        nx = -nx;
        ny = -ny;
      }

      // Reduce outward offset gently if near viewport borders so outer lines stay visible
      let effOffset = outOffset;
      const edgePad = 14;
      for (const sp of [s1, s2]) {
        if (nx > 0.15) effOffset = Math.min(effOffset, Math.max(12, (viewW - edgePad - sp.x) / nx));
        if (nx < -0.15) effOffset = Math.min(effOffset, Math.max(12, (sp.x - edgePad) / (-nx)));
        if (ny > 0.15) effOffset = Math.min(effOffset, Math.max(12, (viewH - edgePad - sp.y) / ny));
        if (ny < -0.15) effOffset = Math.min(effOffset, Math.max(12, (sp.y - edgePad) / (-ny)));
      }

      const q1 = { x: s1.x + nx * effOffset, y: s1.y + ny * effOffset };
      const q2 = { x: s2.x + nx * effOffset, y: s2.y + ny * effOffset };

      // CAD extension lines with small gap from anchor and slight overshoot
      ctx.strokeStyle = OUTER_EXT;
      ctx.lineWidth = Math.max(0.9, cfg.lineWidth * 0.78);
      ctx.setLineDash([]);
      const extGap = 4;
      const extOver = 7;
      for (const [sp, qp] of [[s1, q1], [s2, q2]]) {
        ctx.beginPath();
        ctx.moveTo(sp.x + nx * extGap, sp.y + ny * extGap);
        ctx.lineTo(qp.x + nx * extOver, qp.y + ny * extOver);
        ctx.stroke();
      }

      // Main deep-blue dimension line
      ctx.strokeStyle = OUTER_LINE;
      ctx.lineWidth = mainLw;
      ctx.beginPath();
      ctx.moveTo(q1.x, q1.y);
      ctx.lineTo(q2.x, q2.y);
      ctx.stroke();

      if (len >= arrowLen * 2.2) {
        drawCadArrowhead(ctx, q1.x, q1.y, -ux, -uy, arrowLen, arrowHalfW, OUTER_LINE);
        drawCadArrowhead(ctx, q2.x, q2.y, ux, uy, arrowLen, arrowHalfW, OUTER_LINE);
      }

      const text = `${ln.label} ${formatDimensionValue(ln.value_mm, asmUnit)}`;
      ctx.font = `700 ${cfg.fontSize}px 'Microsoft YaHei', 'SimHei', sans-serif`;
      const tw = ctx.measureText(text).width;
      const w = Math.max(cfg.boxH, tw + cfg.padX * 2 + 2);
      const pill = {
        ax: (q1.x + q2.x) * 0.5,
        ay: (q1.y + q2.y) * 0.5,
        x: (q1.x + q2.x) * 0.5,
        y: (q1.y + q2.y) * 0.5,
        w,
        h: cfg.boxH,
        text,
      };
      clampPill(pill);
      outerPills.push(pill);
    }

    for (const lb of outerPills) {
      drawCadDimPill(ctx, lb.x, lb.y, lb.w, lb.h, lb.text, cfg, OUTER_LINE, OUTER_LINE, OUTER_FILL);
    }
  }

  ctx.restore();
}

function drawAssemblyLabelsOnCtx(ctx, viewW, viewH, scale = 1) {
  if (asmLabelMode === 'bounds') {
    drawCadDimensionBoundsOnCtx(ctx, viewW, viewH, scale);
    return;
  }
  const cfg = ASM_SIZE_CONFIGS[asmSize] || ASM_SIZE_CONFIGS.md;
  const labels = computeProjectedLabels(viewW, viewH, cfg);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Leader lines for nudged badges
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.72)';
  ctx.lineWidth = Math.max(0.65, cfg.lineWidth * 0.7);
  ctx.setLineDash([]);
  for (const lb of labels) {
    if (Math.hypot(lb.x - lb.ax, lb.y - lb.ay) > cfg.leaderThresh) {
      ctx.beginPath();
      ctx.moveTo(lb.ax, lb.ay);
      ctx.lineTo(lb.x, lb.y);
      ctx.stroke();
    }
  }

  // Crisp rounded pill badges (with spec-specific border/fill in multi-spec mode)
  for (const lb of labels) {
    const rx = lb.x - lb.w / 2;
    const ry = lb.y - lb.h / 2;
    const style = lb.isMultiSpec ? lb.specStyle : ASM_SPEC_STYLES[0];

    roundRectPath(ctx, rx, ry, lb.w, lb.h, cfg.radius);
    ctx.fillStyle = style.fill;
    ctx.fill();

    ctx.lineWidth = cfg.lineWidth;
    ctx.strokeStyle = lb.color;
    ctx.setLineDash(style.dash.map((d) => d * Math.max(0.75, cfg.lineWidth / 1.2)));
    ctx.stroke();

    if (style.doubleBorder) {
      const inset = Math.max(1.4, cfg.lineWidth * 1.15);
      roundRectPath(ctx, rx + inset, ry + inset, lb.w - inset * 2, lb.h - inset * 2, Math.max(1, cfg.radius - inset));
      ctx.setLineDash([]);
      ctx.lineWidth = Math.max(0.6, cfg.lineWidth * 0.65);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    ctx.fillStyle = lb.color;
    if (lb.subText) {
      ctx.font = `700 ${cfg.subFontSize}px 'Microsoft YaHei', 'SimHei', sans-serif`;
      ctx.fillText(lb.subText, lb.x, lb.y - lb.h * 0.21);
      ctx.font = `700 ${cfg.fontSize}px 'Microsoft YaHei', 'SimHei', sans-serif`;
      ctx.fillText(lb.text, lb.x, lb.y + lb.h * 0.2);
    } else {
      ctx.font = `700 ${cfg.fontSize}px 'Microsoft YaHei', 'SimHei', sans-serif`;
      ctx.fillText(lb.text, lb.x, lb.y + 0.4);
    }
  }
  ctx.restore();
}

function renderAssemblyOverlay() {
  if (!assemblyMode || !currentPayload) return;
  const ctx = assemblyLabelCanvas.getContext('2d');
  const w = viewportEl.clientWidth;
  const h = viewportEl.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ctx.clearRect(0, 0, assemblyLabelCanvas.width, assemblyLabelCanvas.height);
  drawAssemblyLabelsOnCtx(ctx, w, h, dpr);
}

function enterAssemblyMode() {
  if (!currentPayload || assemblyMode) return;
  if (autoAnnState.open) cancelAutoAnnotatePanel({ silent: true });
  if (previewMode) exitPreviewMode();
  assemblyMode = true;
  asmSavedState = {
    bg: scene.background,
    jointsVis: jointsGroup.visible,
    annVis: annotationsGroup.visible,
    markerVis: markerGroup.visible,
    groundVis: groundAxesGroup.visible,
    xray: xrayEnabled,
  };
  scene.background = new THREE.Color(0xffffff);
  jointsGroup.visible = false;
  annotationsGroup.visible = false;
  markerGroup.visible = false;
  groundAxesGroup.visible = false;
  if (xrayEnabled) {
    xrayEnabled = false;
    updateProfileMaterials();
  }
  selectedProfileId = null;
  selectedJointIds.clear();
  updateProfileMaterials();
  assemblyBarEl.classList.remove('hidden');
  assemblyLabelCanvas.classList.remove('hidden');
  btnAssemblyMode.classList.add('active');
  if (btnMobileBrushFab) btnMobileBrushFab.classList.add('hidden');
  syncAsmBoundsUi();
  resize();
  renderAssemblyOverlay();
}

function exitAssemblyMode() {
  if (!assemblyMode) return;
  assemblyMode = false;
  if (asmSavedState) {
    scene.background = asmSavedState.bg;
    jointsGroup.visible = asmSavedState.jointsVis;
    annotationsGroup.visible = asmSavedState.annVis;
    markerGroup.visible = asmSavedState.markerVis;
    groundAxesGroup.visible = asmSavedState.groundVis;
    if (asmSavedState.xray !== xrayEnabled) {
      xrayEnabled = asmSavedState.xray;
      updateProfileMaterials();
    }
    asmSavedState = null;
  }
  assemblyBarEl.classList.add('hidden');
  assemblyLabelCanvas.classList.add('hidden');
  btnAssemblyMode.classList.remove('active');
  if (btnMobileBrushFab) btnMobileBrushFab.classList.remove('hidden');
}

function layoutTokenWrappedLines(measureCtx, items, maxWidth, sep = '  ·  ') {
  const lines = [];
  let cur = '';
  for (const item of items) {
    const candidate = cur ? `${cur}${sep}${item}` : item;
    if (cur && measureCtx.measureText(candidate).width > maxWidth) {
      lines.push(cur);
      cur = item;
    } else {
      cur = candidate;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function renderAssemblyCompositeCanvas() {
  if (!currentPayload) return null;
  const viewW = Math.max(1, viewportEl.clientWidth);
  const viewH = Math.max(1, viewportEl.clientHeight);

  // Decouple export sheet size from narrow mobile viewports so headers & legends never clip
  const canvasW = Math.max(1200, viewW);
  const frameH = viewW < 1200 ? Math.round(canvasW * 0.5625) : viewH;
  const scale = 2;
  const headerH = 74;
  const { list, specs, isMultiSpec } = getAssemblyGroups();
  const isBoundsMode = asmLabelMode === 'bounds';
  const dimData = isBoundsMode ? computeDimensionBounds(currentPayload?.model?.profiles || []) : null;
  const boundsParts = isBoundsMode ? getBoundsSummaryParts(dimData, asmUnit) : null;

  const colCount = Math.min(6, Math.max(3, Math.floor((canvasW - 48) / 150)));
  const colW = (canvasW - 48) / colCount;
  const unitSuffix = asmUnit === 'mm' ? 'mm' : 'cm';
  const summaryFont = "700 13px 'Microsoft YaHei', 'SimHei', sans-serif";
  const specDescFont = "600 12px 'Microsoft YaHei', 'SimHei', sans-serif";
  const summaryLineH = 21; // ~1.6 * 13px

  // Pre-measure wrapped lines so footerH expands dynamically without clipping or overlap
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  mctx.font = summaryFont;
  const summaryPrefix = '材料汇总：';
  const summaryPrefixW = mctx.measureText(summaryPrefix).width;
  const summaryStartX = 24 + summaryPrefixW;
  const summaryMaxW = Math.max(160, canvasW - 24 - summaryStartX);

  const singleSummaryItems = list.map((g) => `${fmtAsmLength(g.length_mm, asmUnit)}${unitSuffix}×${g.count}`);
  const singleSummaryLines = layoutTokenWrappedLines(mctx, singleSummaryItems, summaryMaxW);

  const boundsInnerLines = (isBoundsMode && asmBoundsInner && boundsParts.innerGroups.length)
    ? layoutTokenWrappedLines(mctx, boundsParts.innerGroups, Math.max(160, canvasW - 24 - 134))
    : [];

  // Pre-measure multi-spec swatch rows so they wrap cleanly inside canvasW
  const specRows = [];
  if (!isBoundsMode && isMultiSpec) {
    mctx.font = specDescFont;
    let curRow = [];
    let sx = 118;
    for (const sm of specs) {
      const desc = `${sm.prefix}组 ${sm.spec}（${sm.style.label}，共${sm.totalCount}根）`;
      const itemW = 28 + mctx.measureText(desc).width + 28;
      if (curRow.length > 0 && sx + itemW > canvasW - 24) {
        specRows.push(curRow);
        curRow = [];
        sx = 118;
      }
      curRow.push({ sm, desc, x: sx, itemW });
      sx += itemW;
    }
    if (curRow.length > 0) specRows.push(curRow);
  }

  let footerH = 74;
  if (isBoundsMode) {
    let rowsH = 0;
    if (asmBoundsOuter) rowsH += 26;
    if (asmBoundsInner) rowsH += Math.max(1, boundsInnerLines.length) * summaryLineH + 6;
    if (!asmBoundsOuter && !asmBoundsInner) rowsH = 24;
    footerH = 34 + rowsH;
  } else if (isMultiSpec) {
    const specRowH = Math.max(1, specRows.length) * 24;
    const totalRows = specs.reduce((acc, sm) => {
      const n = list.filter((g) => g.spec === sm.spec).length;
      if (asmLabelMode === 'index') return acc + Math.max(1, Math.ceil(n / colCount));
      const items = list
        .filter((g) => g.spec === sm.spec)
        .map((g) => `${fmtAsmLength(g.length_mm, asmUnit)}${unitSuffix}×${g.count}`);
      const maxW = Math.max(160, canvasW - 24 - 118);
      mctx.font = summaryFont;
      return acc + Math.max(1, layoutTokenWrappedLines(mctx, items, maxW).length);
    }, 0);
    footerH = 44 + specRowH + totalRows * 22 + 16;
  } else if (asmLabelMode === 'index') {
    const rows = Math.max(1, Math.ceil(list.length / colCount));
    footerH = 44 + rows * 25 + 14;
  } else {
    footerH = 44 + Math.max(1, singleSummaryLines.length) * summaryLineH + 16;
  }

  // Ensure clean frame right before compositing (no joint arrows, dots, screws, or axes)
  jointsGroup.visible = false;
  annotationsGroup.visible = false;
  markerGroup.visible = false;
  groundAxesGroup.visible = false;

  // Temporarily render Three.js at exact (canvasW, frameH) landscape resolution when viewport is narrower
  const needTempResize = canvasW !== viewW || frameH !== viewH;
  const savedAspect = camera.aspect;
  const out = document.createElement('canvas');
  out.width = canvasW * scale;
  out.height = (frameH + headerH + footerH) * scale;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);

  try {
    if (needTempResize) {
      camera.aspect = canvasW / frameH;
      camera.updateProjectionMatrix();
      renderer.setSize(canvasW, frameH, false);
    }
    renderer.render(scene, camera);

    // Header
    ctx.save();
    ctx.scale(scale, scale);
    const titleBase = (orderMeta.customer_name || '').trim() || currentPayload.summary.source_file.replace(/\.(scene|mctool)$/i, '');
    ctx.fillStyle = '#0f172a';
    ctx.font = "800 22px 'Microsoft YaHei', 'SimHei', sans-serif";
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      isBoundsMode ? `${titleBase} — 铝型材内外尺寸图` : `${titleBase} — 铝型材组装尺寸标识图`,
      24,
      30
    );

    const sz = currentPayload.summary.bounds_mm?.size || [0, 0, 0];
    const boundsText = isBoundsMode
      ? `${formatDimensionValue(dimData.outer.width_mm, asmUnit)}×${formatDimensionValue(dimData.outer.depth_mm, asmUnit)}×${formatDimensionValue(dimData.outer.height_mm, asmUnit)} ${unitSuffix}`
      : `${Math.round(sz[0] / 10)}×${Math.round(sz[2] / 10)}×${Math.round(sz[1] / 10)} cm`;
    const specLabel = isMultiSpec
      ? specs.map((s) => `${s.spec}×${s.totalCount}`).join(' + ')
      : (orderMeta.profile_finish || specs[0]?.spec || '');
    ctx.fillStyle = '#475569';
    ctx.font = "600 13px 'Microsoft YaHei', 'SimHei', sans-serif";
    ctx.fillText(`外框尺寸：${boundsText}    型材：${specLabel}    单位：${asmUnit}`, 24, 56);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(20, headerH - 1);
    ctx.lineTo(canvasW - 20, headerH - 1);
    ctx.stroke();
    ctx.restore();

    // Main 3D frame + projected 2D labels (exact matching coordinate space)
    ctx.drawImage(renderer.domElement, 0, headerH * scale, canvasW * scale, frameH * scale);
    ctx.save();
    ctx.translate(0, headerH * scale);
    drawAssemblyLabelsOnCtx(ctx, canvasW, frameH, scale);
    ctx.restore();
  } finally {
    // Restore viewport camera & renderer size immediately after compositing
    if (needTempResize) {
      camera.aspect = savedAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(viewW, viewH, false);
      renderer.render(scene, camera);
    }
  }

  // Footer legend & grouped summary
  ctx.save();
  ctx.scale(scale, scale);
  let fy = headerH + frameH;
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(20, fy + 1);
  ctx.lineTo(canvasW - 20, fy + 1);
  ctx.stroke();
  fy += 20;

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  if (isBoundsMode) {
    if (asmBoundsOuter) {
      roundRectPath(ctx, 24, fy - 7, 14, 14, 3);
      ctx.fillStyle = '#eff6ff';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#1d4ed8';
      ctx.stroke();
      ctx.fillStyle = '#1d4ed8';
      ctx.font = "700 13px 'Microsoft YaHei', 'SimHei', sans-serif";
      ctx.fillText('外框总尺寸：', 46, fy);
      ctx.fillStyle = '#0f172a';
      ctx.fillText(boundsParts.outerText, 134, fy);
      fy += 26;
    }
    if (asmBoundsInner) {
      roundRectPath(ctx, 24, fy - 7, 14, 14, 3);
      ctx.fillStyle = '#ecfdf5';
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#059669';
      ctx.stroke();
      ctx.fillStyle = '#047857';
      ctx.font = "700 13px 'Microsoft YaHei', 'SimHei', sans-serif";
      ctx.fillText('内框净空：', 46, fy);
      ctx.fillStyle = '#0f172a';
      if (boundsInnerLines.length > 0) {
        boundsInnerLines.forEach((line, lIdx) => {
          ctx.fillText(line, 134, fy + lIdx * summaryLineH);
        });
      } else {
        ctx.fillStyle = '#64748b';
        ctx.fillText('无可测封闭内空', 134, fy);
      }
    }
    if (!asmBoundsOuter && !asmBoundsInner) {
      ctx.fillStyle = '#64748b';
      ctx.font = "600 12.5px 'Microsoft YaHei', 'SimHei', sans-serif";
      ctx.fillText('提示：请在上方勾选「外框」或「内空」以显示对应尺寸', 24, fy);
    }
  } else if (isMultiSpec) {
    // Spec mapping header with wrapped border-style swatches
    ctx.fillStyle = '#0f172a';
    ctx.font = "700 12.5px 'Microsoft YaHei', 'SimHei', sans-serif";
    ctx.fillText('型材规格对照：', 24, fy);
    specRows.forEach((rowItems, rIdx) => {
      const ry = fy + rIdx * 24;
      for (const { sm, desc, x: sx } of rowItems) {
        roundRectPath(ctx, sx, ry - 8, 22, 16, 4);
        ctx.fillStyle = sm.style.fill;
        ctx.fill();
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = '#334155';
        ctx.setLineDash(sm.style.dash);
        ctx.stroke();
        if (sm.style.doubleBorder) {
          roundRectPath(ctx, sx + 2, ry - 6, 18, 12, 2.5);
          ctx.setLineDash([]);
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.fillStyle = '#0f172a';
        ctx.font = "700 11px 'Microsoft YaHei', 'SimHei', sans-serif";
        ctx.textAlign = 'center';
        ctx.fillText(sm.prefix, sx + 11, ry + 0.5);
        ctx.textAlign = 'left';
        ctx.font = specDescFont;
        ctx.fillText(desc, sx + 28, ry);
      }
    });
    fy += Math.max(1, specRows.length) * 24;

    for (const sm of specs) {
      const sGroups = list.filter((g) => g.spec === sm.spec);
      ctx.fillStyle = '#334155';
      ctx.font = "700 12px 'Microsoft YaHei', 'SimHei', sans-serif";
      ctx.fillText(`${sm.prefix}组 (${sm.spec})：`, 24, fy);
      if (asmLabelMode === 'index') {
        let rowOffset = 0;
        sGroups.forEach((g, idx) => {
          const col = idx % colCount;
          const row = Math.floor(idx / colCount);
          rowOffset = Math.max(rowOffset, row);
          const cx = 118 + col * ((canvasW - 140) / colCount);
          const cy = fy + row * 22;
          ctx.fillStyle = g.color;
          ctx.font = "700 12px 'Microsoft YaHei', 'SimHei', sans-serif";
          ctx.fillText(`${g.badgeText} ${fmtAsmLength(g.length_mm, asmUnit)}${unitSuffix} ×${g.count}`, cx, cy);
        });
        fy += (rowOffset + 1) * 22;
      } else {
        ctx.font = summaryFont;
        ctx.fillStyle = '#0f172a';
        const items = sGroups.map((g) => `${fmtAsmLength(g.length_mm, asmUnit)}${unitSuffix}×${g.count}`);
        const lines = layoutTokenWrappedLines(ctx, items, Math.max(160, canvasW - 24 - 118));
        lines.forEach((line, lIdx) => {
          ctx.fillText(line, 118, fy + lIdx * summaryLineH);
        });
        fy += Math.max(1, lines.length) * summaryLineH;
      }
    }
  } else {
    // Single spec: clean classic layout with spec noted once
    const singleSpec = specs[0]?.spec || '';
    ctx.fillStyle = '#475569';
    ctx.font = "600 12px 'Microsoft YaHei', 'SimHei', sans-serif";
    ctx.fillText(`型材规格：${singleSpec}（共 ${specs[0]?.totalCount || 0} 根）`, 24, fy);
    fy += 24;
    if (asmLabelMode === 'index') {
      ctx.font = "700 12.5px 'Microsoft YaHei', 'SimHei', sans-serif";
      list.forEach((g, idx) => {
        const col = idx % colCount;
        const row = Math.floor(idx / colCount);
        const cx = 24 + col * colW;
        const cy = fy + row * 25;
        const badge = CIRCLED_IDX[g.index - 1] || `(${g.index})`;
        ctx.fillStyle = g.color;
        ctx.fillText(`${badge} ${fmtAsmLength(g.length_mm, asmUnit)}${unitSuffix} ×${g.count}`, cx, cy);
      });
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.font = summaryFont;
      ctx.fillText(summaryPrefix, 24, fy);
      singleSummaryLines.forEach((line, lIdx) => {
        ctx.fillText(line, summaryStartX, fy + lIdx * summaryLineH);
      });
    }
  }
  ctx.restore();
  return out;
}

function getAssemblyPngFilename() {
  const baseName = (currentPayload?.summary?.source_file || 'assembly').replace(/\.(scene|mctool)$/i, '');
  const suffix = asmLabelMode === 'bounds' ? '内外尺寸图' : '尺寸标识图';
  return `${baseName}_${suffix}.png`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function canvasToBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

function closeAssemblyPreviewModal() {
  assemblyPreviewModalEl.classList.add('hidden');
  assemblyPreviewImgEl.removeAttribute('src');
  if (lastAssemblyObjectUrl) {
    URL.revokeObjectURL(lastAssemblyObjectUrl);
    lastAssemblyObjectUrl = '';
  }
  lastAssemblyBlob = null;
}

async function openAssemblyPreviewModal() {
  const canvas = renderAssemblyCompositeCanvas();
  if (!canvas) return;
  const blob = await canvasToBlob(canvas);
  if (!blob) return;
  if (lastAssemblyObjectUrl) URL.revokeObjectURL(lastAssemblyObjectUrl);
  lastAssemblyBlob = blob;
  lastAssemblyObjectUrl = URL.createObjectURL(blob);
  assemblyPreviewImgEl.src = lastAssemblyObjectUrl;
  assemblyPreviewModalEl.classList.remove('hidden');
}

async function downloadAssemblyPngDirect() {
  if (lastAssemblyBlob) {
    downloadBlob(lastAssemblyBlob, getAssemblyPngFilename());
    return;
  }
  const canvas = renderAssemblyCompositeCanvas();
  if (!canvas) return;
  const blob = await canvasToBlob(canvas);
  if (blob) downloadBlob(blob, getAssemblyPngFilename());
}

btnAssemblyMode.addEventListener('click', () => {
  if (assemblyMode) exitAssemblyMode();
  else enterAssemblyMode();
});
btnExitAssemblyMode.addEventListener('click', exitAssemblyMode);
btnPreviewAssembly.addEventListener('click', openAssemblyPreviewModal);
btnDownloadAssemblyPng.addEventListener('click', async () => {
  const canvas = renderAssemblyCompositeCanvas();
  if (!canvas) return;
  const blob = await canvasToBlob(canvas);
  if (blob) downloadBlob(blob, getAssemblyPngFilename());
});
btnCloseAssemblyPreview.addEventListener('click', closeAssemblyPreviewModal);
assemblyPreviewModalEl.addEventListener('click', (e) => {
  if (e.target === assemblyPreviewModalEl) closeAssemblyPreviewModal();
});
btnModalDownloadAssemblyPng.addEventListener('click', downloadAssemblyPngDirect);
btnModalPrintAssembly.addEventListener('click', () => {
  if (!lastAssemblyObjectUrl) return;
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8" />
<title>尺寸标识图</title>
<style>
  @page { size: landscape; margin: 8mm; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  img {
    display: block;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    margin: 0 auto;
  }
</style>
</head>
<body>
  <img id="printImg" src="${lastAssemblyObjectUrl}" alt="尺寸标识图" />
</body>
</html>`);
  doc.close();

  let iframeRemoved = false;
  const removeIframe = () => {
    if (iframeRemoved) return;
    iframeRemoved = true;
    iframe.remove();
  };
  const fallbackTimer = setTimeout(removeIframe, 15000);
  const img = doc.getElementById('printImg');
  if (!img) {
    clearTimeout(fallbackTimer);
    removeIframe();
    return;
  }
  img.onerror = () => {
    clearTimeout(fallbackTimer);
    removeIframe();
    showToast('打印图片加载失败，请重试或改为下载 PNG', 3600);
  };
  img.onload = () => {
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        showToast(`调起打印失败：${err.message}`, 3600);
      } finally {
        clearTimeout(fallbackTimer);
        setTimeout(removeIframe, 2000);
      }
    }, 60);
  };
});
btnCopyAssemblyImg.addEventListener('click', async () => {
  if (!lastAssemblyBlob) return;
  try {
    if (!navigator.clipboard || typeof window.ClipboardItem === 'undefined') {
      throw new Error('Clipboard API unsupported');
    }
    await navigator.clipboard.write([
      new window.ClipboardItem({ 'image/png': lastAssemblyBlob }),
    ]);
    showToast('已复制到剪贴板，可直接粘贴发送');
  } catch {
    showToast('当前环境不支持一键复制，请右键图片 → 复制图片，或点击下载 PNG', 3800);
  }
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !assemblyPreviewModalEl.classList.contains('hidden')) {
    closeAssemblyPreviewModal();
  }
});
assemblyBarEl.querySelectorAll('[data-asm-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    asmLabelMode = btn.dataset.asmMode;
    assemblyBarEl.querySelectorAll('[data-asm-mode]').forEach((b) => b.classList.toggle('active', b === btn));
    syncAsmBoundsUi();
    renderAssemblyOverlay();
  });
});
if (asmBoundsTogglesEl) {
  asmBoundsTogglesEl.querySelectorAll('[data-asm-bounds]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.asmBounds;
      if (kind === 'outer') asmBoundsOuter = !asmBoundsOuter;
      else if (kind === 'inner') asmBoundsInner = !asmBoundsInner;
      syncAsmBoundsUi();
      renderAssemblyOverlay();
    });
  });
}
assemblyBarEl.querySelectorAll('[data-asm-unit]').forEach((btn) => {
  btn.addEventListener('click', () => {
    asmUnit = btn.dataset.asmUnit;
    assemblyBarEl.querySelectorAll('[data-asm-unit]').forEach((b) => b.classList.toggle('active', b === btn));
    renderAssemblyOverlay();
  });
});
assemblyBarEl.querySelectorAll('[data-asm-size]').forEach((btn) => {
  btn.addEventListener('click', () => {
    asmSize = btn.dataset.asmSize;
    assemblyBarEl.querySelectorAll('[data-asm-size]').forEach((b) => b.classList.toggle('active', b === btn));
    renderAssemblyOverlay();
  });
});

function animate(nowMs = performance.now()) {
  requestAnimationFrame(animate);
  if (previewMode && previewAnimMode !== 'idle') {
    stepPreviewAnimationLoop(nowMs);
  } else if (previewMode && previewCamAnim) {
    updateCameraTransition(nowMs);
  }
  controls.update();
  renderer.render(scene, camera);
  if (previewMode && previewAnimMode === 'recording') {
    captureVideoFrame();
    renderPreviewCalloutOverlay(nowMs);
  } else if (previewMode) {
    renderPreviewCalloutOverlay(nowMs);
  }
  if (assemblyMode) renderAssemblyOverlay();
}
controls.addEventListener('start', () => {
  if (previewMode && previewAnimMode !== 'recording') {
    previewCamAnim = null;
  }
});
animate();

async function init() {
  updateToggleButtons();
  rulesConfig = RULES_CONFIG;
  bomExtrasConfig = BOM_EXTRAS_DEFAULT;
  customItems = normalizeExtraToCustom(bomExtrasConfig.extra_items || []);
  renderBrushButtons();

  // Built-in anonymized & pre-annotated samples (never customer .scene/.mctool files)
  cachedSamplesList = [
    { filename: 'demo_4040_3x3_rack.mctool', label: '4040 三层展示架（已全标注）', size_bytes: 77890 },
    { filename: 'sample-2020.mctool', label: '2020 小型置物框（已全标注）', size_bytes: 12601 },
    { filename: 'sample-3030.mctool', label: '3030 标准双层架（已全标注）', size_bytes: 16087 },
    { filename: 'sample-4040.mctool', label: '4040 重型实验台（已全标注）', size_bytes: 14359 },
    { filename: 'sample-3030-3060-mix.mctool', label: '3030+3060 混搭架（已全标注）', size_bytes: 15126 },
    { filename: 'sample-4040-4080-mix.mctool', label: '4040+4080 混搭架（已全标注）', size_bytes: 16883 },
  ];
  const recent = loadRecentFiles();
  renderFileDropdown(recent.length > 0 ? 'recent:0' : 'sample:demo_4040_3x3_rack.mctool');
  if (recent.length > 0 && recent[0].payload) {
    restoreRecentEntry(recent[0]);
  } else {
    await loadSample('demo_4040_3x3_rack.mctool');
  }
}

let mobileDrawerOpen = false;

function isMobileLayout() {
  return window.matchMedia('(max-width: 768px)').matches;
}

function setMobileDrawerOpen(open) {
  mobileDrawerOpen = Boolean(open);
  if (!inspectorPanelEl) return;
  inspectorPanelEl.classList.toggle('drawer-open', mobileDrawerOpen);
  if (btnToggleDrawerEl) {
    btnToggleDrawerEl.textContent = mobileDrawerOpen ? '收起 ▼' : '展开 ▲';
  }
  if (drawerBackdropEl) {
    drawerBackdropEl.classList.toggle('hidden', !mobileDrawerOpen || !isMobileLayout());
  }
}

if (btnToggleDrawerEl) {
  btnToggleDrawerEl.addEventListener('click', (e) => {
    e.stopPropagation();
    setMobileDrawerOpen(!mobileDrawerOpen);
  });
}
if (inspectorHeaderEl) {
  inspectorHeaderEl.addEventListener('click', (e) => {
    if (!isMobileLayout()) return;
    if (e.target.closest('button')) return;
    setMobileDrawerOpen(!mobileDrawerOpen);
  });
}
if (drawerBackdropEl) {
  drawerBackdropEl.addEventListener('click', () => setMobileDrawerOpen(false));
}
window.addEventListener('resize', () => {
  if (!isMobileLayout() && drawerBackdropEl) {
    drawerBackdropEl.classList.add('hidden');
  }
});

// Mobile bottom sheets helpers & handlers
function openSheet(el) {
  if (!el) return;
  el.classList.remove('hidden');
}
function closeSheet(el) {
  if (!el) return;
  el.classList.add('hidden');
}
function closeAllMobileSheets() {
  [mobileMenuSheetEl, mobileExportSheetEl, mobileBrushSheetEl, recentFilesModalEl].forEach(closeSheet);
}

document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
  btn.addEventListener('click', () => closeSheet(document.getElementById(btn.dataset.closeSheet)));
});
[mobileMenuSheetEl, mobileExportSheetEl, mobileBrushSheetEl, recentFilesModalEl].forEach((overlay) => {
  if (!overlay) return;
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeSheet(overlay);
  });
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAllMobileSheets();
});

if (btnMobileMenu) btnMobileMenu.addEventListener('click', () => openSheet(mobileMenuSheetEl));
if (mobileFileTitleBtn) mobileFileTitleBtn.addEventListener('click', () => openSheet(recentFilesModalEl));
if (btnMobileExportMenu) btnMobileExportMenu.addEventListener('click', () => openSheet(mobileExportSheetEl));
if (btnMobileBrushFab) btnMobileBrushFab.addEventListener('click', () => openSheet(mobileBrushSheetEl));

if (mBtnOpenScene) mBtnOpenScene.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); fileInputEl.click(); });
if (mBtnRecentFiles) mBtnRecentFiles.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); openSheet(recentFilesModalEl); });
if (mBtnExportProject) mBtnExportProject.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); openSaveMctoolModal(); });
if (mBtnOpenProject) mBtnOpenProject.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); projectInputEl.click(); });
if (mBtnUpdateScene) mBtnUpdateScene.addEventListener('click', () => {
  closeSheet(mobileMenuSheetEl);
  if (!currentPayload) { alert('请先打开一个已标注的 .mctool 或 .scene 文件。'); return; }
  updateSceneInputEl?.click();
});
if (mBtnExportRawScene) mBtnExportRawScene.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); exportRawSceneFile(); });
if (mBtnResetView) mBtnResetView.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); btnResetView.click(); });
if (mBtnToggleXray) mBtnToggleXray.addEventListener('click', () => btnToggleXray.click());
if (mBtnToggleJoints) mBtnToggleJoints.addEventListener('click', () => btnToggleJoints.click());
if (mBtnUndo) mBtnUndo.addEventListener('click', () => btnUndo.click());
if (mBtnRedo) mBtnRedo.addEventListener('click', () => btnRedo.click());
if (mBtnSheetModal) mBtnSheetModal.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); btnSheetModal.click(); });
if (mBtnAssemblyMode) mBtnAssemblyMode.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); btnAssemblyMode.click(); });
if (mBtnBomModal) mBtnBomModal.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); btnBomModal.click(); });

if (mQuickSheet) mQuickSheet.addEventListener('click', () => { closeSheet(mobileExportSheetEl); btnSheetModal.click(); });
if (mQuickAssembly) mQuickAssembly.addEventListener('click', () => { closeSheet(mobileExportSheetEl); btnAssemblyMode.click(); });
if (mQuickPreview) mQuickPreview.addEventListener('click', () => { closeSheet(mobileExportSheetEl); togglePreviewMode(); });
if (mQuickBom) mQuickBom.addEventListener('click', () => { closeSheet(mobileExportSheetEl); btnBomModal.click(); });

// ============================================================================
// v2.0 Phase 1: Assembly Logic Engine & 3D Step Preview Mode
// ============================================================================
let previewSavedState = null;

function applyMeshFlyOffset(mesh, dx, dy, dz) {
  const base = mesh.userData?.basePos;
  if (!base) return;
  mesh.matrix.setPosition(base.x + dx, base.y + dy, base.z + dz);
  mesh.matrixWorldNeedsUpdate = true;
}

function resetAllProfileTransforms() {
  for (const m of profileMeshes) {
    if (m.userData?.basePos) {
      m.matrix.setPosition(m.userData.basePos.x, m.userData.basePos.y, m.userData.basePos.z);
      m.matrixWorldNeedsUpdate = true;
    }
  }
}

function computeStepTargetCamera(step) {
  if (!step) return null;
  const locked = assemblyOverrides?.step_cameras?.[step.id];
  const lockedPos = locked?.pos || locked?.position;
  if (Array.isArray(lockedPos) && lockedPos.length === 3 && Array.isArray(locked?.target) && locked.target.length === 3) {
    return {
      position: new THREE.Vector3(lockedPos[0], lockedPos[1], lockedPos[2]),
      target: new THREE.Vector3(locked.target[0], locked.target[1], locked.target[2]),
    };
  }
  const stepVisIds = new Set((step.visible_profile_ids || step.new_profile_ids || step.profile_ids || []).map(String));
  const isMultiAsm = (assemblyPlan?.assemblies?.length || 0) > 1;
  const asmIds = isMultiAsm && Array.isArray(step.assembly_profile_ids) && step.assembly_profile_ids.length
    ? new Set(step.assembly_profile_ids.map(String))
    : null;
  // In multi-assembly models, focus tightly on current step's visible profiles within its own assembly
  const visIds = asmIds
    ? new Set([...stepVisIds].filter((id) => asmIds.has(id)))
    : stepVisIds;
  const targetIds = step.is_overview
    ? new Set(profileMeshes.map((m) => String(m.userData.id)))
    : (visIds.size > 0 ? visIds : (asmIds || stepVisIds));
  const box = new THREE.Box3();
  let count = 0;
  for (const m of profileMeshes) {
    if (!targetIds.has(String(m.userData.id))) continue;
    const p = m.userData.data;
    if (!p) continue;
    const base = m.userData.basePos || new THREE.Vector3(
      (p.start_xyz[0] + p.end_xyz[0]) * 0.5,
      (p.start_xyz[1] + p.end_xyz[1]) * 0.5,
      (p.start_xyz[2] + p.end_xyz[2]) * 0.5
    );
    const s = new THREE.Vector3(...p.start_xyz);
    const e = new THREE.Vector3(...p.end_xyz);
    box.expandByPoint(s);
    box.expandByPoint(e);
    box.expandByPoint(base);
    count += 1;
  }
  if (!count) return null;
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 260);
  const fovRad = THREE.MathUtils.degToRad(camera.fov);
  const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.52;
  const dir = new THREE.Vector3(0.85, 0.56, 1.12).normalize();
  return {
    position: center.clone().addScaledVector(dir, dist),
    target: center,
  };
}

function startStepCameraTransition(step, nowMs, durationMs = 450) {
  if (previewCameraMode !== 'auto') {
    previewCamAnim = null;
    return;
  }
  const dest = computeStepTargetCamera(step);
  if (!dest) return;
  previewCamAnim = {
    fromPos: camera.position.clone(),
    fromTarget: controls.target.clone(),
    toPos: dest.position,
    toTarget: dest.target,
    startMs: nowMs,
    durationMs: Math.max(180, durationMs),
  };
}

function applyFlyVisuals(stepOffsets, flyProgress, phase) {
  const arrivingOp = interpolateFlyOpacity(flyProgress, 0.25);
  const landed = phase !== 'fly' || flyProgress >= 1;
  const curStep = assemblyPlan?.steps?.[previewAnimStepIdx];
  const highlightSet = new Set(
    (curStep?.highlight_profile_ids || curStep?.new_profile_ids || curStep?.profile_ids || []).map(String)
  );
  for (const m of profileMeshes) {
    const pid = String(m.userData.id);
    if (!stepOffsets.has(pid)) continue;
    const off = stepOffsets.get(pid);
    const isZeroOff = off[0] === 0 && off[1] === 0 && off[2] === 0;
    const isNewHighlight = highlightSet.has(pid);
    if (landed || isZeroOff) {
      applyMeshFlyOffset(m, 0, 0, 0);
      m.material.transparent = false;
      m.material.opacity = 1.0;
      m.material.depthWrite = true;
    } else {
      const [dx, dy, dz] = interpolateFlyIn(off, flyProgress);
      applyMeshFlyOffset(m, dx, dy, dz);
      // Pre-assembled upper subassemblies descending in sandwich merges stay solid;
      // newly highlighted arriving profiles gently fade in (0.25 -> 1.0).
      if (isNewHighlight) {
        m.material.transparent = true;
        m.material.opacity = arrivingOp;
        m.material.depthWrite = false;
      } else {
        m.material.transparent = false;
        m.material.opacity = 1.0;
        m.material.depthWrite = true;
      }
    }
  }
  annotationsGroup.visible = landed;
}

function updateCameraTransition(nowMs) {
  if (!previewCamAnim) return;
  const rawT = (nowMs - previewCamAnim.startMs) / previewCamAnim.durationMs;
  if (rawT >= 1) {
    camera.position.copy(previewCamAnim.toPos);
    controls.target.copy(previewCamAnim.toTarget);
    previewCamAnim = null;
    return;
  }
  const e = easeOutCubic(Math.max(0, rawT));
  camera.position.lerpVectors(previewCamAnim.fromPos, previewCamAnim.toPos, e);
  controls.target.lerpVectors(previewCamAnim.fromTarget, previewCamAnim.toTarget, e);
}

function enterStepForAnim(stepIdx, nowMs, { instantCamera = false } = {}) {
  const step = assemblyPlan?.steps?.[stepIdx];
  if (!step) return;
  previewStepIdx = stepIdx;
  previewAnimStepIdx = stepIdx;
  previewAnimStepOffsets = step.is_overview
    ? new Map()
    : computeStepFlyInOffsets(step, currentPayload.model, {
        subassemblies: assemblyPlan.subassemblies,
        allSteps: assemblyPlan.steps,
        joints: currentPayload.joints || [],
        annotations,
      });
  resetAllProfileTransforms();
  syncPreviewBar();
  updateProfileMaterials();
  rebuildJointAndAnnotationVisuals();
  if (previewAnimMode !== 'recording') {
    renderPreviewInspector();
  }
  if (previewCameraMode === 'auto') {
    if (instantCamera) {
      const dest = computeStepTargetCamera(step);
      if (dest) {
        camera.position.copy(dest.position);
        controls.target.copy(dest.target);
        controls.update();
      }
      previewCamAnim = null;
    } else {
      startStepCameraTransition(step, nowMs, Math.min(500, Math.max(260, 450 / Math.max(1, previewAnimSpeed * 0.85))));
    }
  }
}

function stepPreviewAnimationLoop(nowMs) {
  updateCameraTransition(nowMs);
  if (!previewAnimTimeline || !assemblyPlan?.steps?.length) {
    stopPreviewPlayback();
    return;
  }
  if (previewAnimMode === 'recording' && previewRecordCancelRequested) {
    finishVideoRecording(true);
    return;
  }

  const elapsed = Math.max(0, nowMs - previewAnimStartMs);
  const sample = previewAnimTimeline.sample(elapsed);

  if (previewAnimMode === 'single') {
    const step = assemblyPlan.steps[previewAnimStepIdx];
    const seg = previewAnimTimeline.segments[0];
    const flyP = seg && seg.flyMs > 0 ? Math.min(1, elapsed / seg.flyMs) : 1;
    const phase = flyP >= 1 ? 'hold' : 'fly';
    applyFlyVisuals(previewAnimStepOffsets, flyP, phase);
    previewCalloutAlpha = phase === 'fly' ? 0 : computeCalloutFadeAlpha('hold', elapsed - (seg?.flyMs || 1050), 180);
    if (elapsed >= (seg?.flyMs || 1050)) {
      applyFlyVisuals(previewAnimStepOffsets, 1, 'hold');
      previewAnimMode = 'idle';
      previewAnimPhase = 'hold';
      previewAnimFlyProgress = 1;
      previewCalloutFadeStartMs = nowMs;
      previewCalloutAlpha = 0;
      resetAllProfileTransforms();
      updateProfileMaterials();
      annotationsGroup.visible = true;
      if (btnStepPlay) btnStepPlay.textContent = '▶ 播放动画';
    }
    if (!step) stopPreviewPlayback();
    return;
  }

  // Multi-step playback or recording
  if (sample.stepIndex !== previewAnimStepIdx) {
    enterStepForAnim(sample.stepIndex, nowMs);
  }
  previewAnimPhase = sample.phase;
  previewAnimFlyProgress = sample.flyProgress;
  previewCalloutAlpha = computeCalloutFadeAlpha(sample.phase, sample.holdElapsedMs, 180);
  applyFlyVisuals(previewAnimStepOffsets, sample.flyProgress, sample.phase);

  if (previewAnimMode === 'recording' && btnExportAnimVideo) {
    const label = `取消录制 ${sample.stepIndex + 1}/${assemblyPlan.steps.length}...`;
    if (label !== previewLastCamLabel) {
      btnExportAnimVideo.textContent = label;
      previewLastCamLabel = label;
    }
  }

  if (sample.phase === 'done') {
    applyFlyVisuals(previewAnimStepOffsets, 1, 'hold');
    previewCalloutAlpha = 1;
    if (previewAnimMode === 'recording') {
      captureVideoFrame();
      finishVideoRecording(false);
    } else {
      stopPreviewPlayback(true);
    }
  }
}

function syncPreviewSubModeUi() {
  const isExplode = previewSubMode === 'explode';
  if (previewStepsPaneEl) previewStepsPaneEl.classList.toggle('hidden', isExplode);
  if (previewExplodePaneEl) previewExplodePaneEl.classList.toggle('hidden', !isExplode);
  if (previewStepLabelEl) previewStepLabelEl.classList.toggle('hidden', isExplode);
  if (previewBarEl) {
    const rec = previewAnimMode === 'recording';
    previewBarEl.querySelectorAll('[data-preview-submode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.previewSubmode === previewSubMode);
      b.disabled = rec;
    });
  }
}

function computeFullModelTargetCamera() {
  const profiles = currentPayload?.model?.profiles || [];
  if (!profiles.length) return null;
  const box = new THREE.Box3();
  for (const p of profiles) {
    box.expandByPoint(new THREE.Vector3(...p.start_xyz));
    box.expandByPoint(new THREE.Vector3(...p.end_xyz));
  }
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 260);
  const fovRad = THREE.MathUtils.degToRad(camera.fov);
  const dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.56;
  const dir = new THREE.Vector3(0.85, 0.56, 1.12).normalize();
  return {
    position: center.clone().addScaledVector(dir, dist),
    target: center,
  };
}

function setPreviewSubMode(mode) {
  if (!previewMode || previewAnimMode === 'recording') return;
  const next = mode === 'explode' ? 'explode' : 'steps';
  if (next === previewSubMode) return;
  previewSubMode = next;
  syncPreviewSubModeUi();

  if (next === 'explode') {
    stopPreviewPlayback(false);
    previewExplodeFactor = 0;
    syncExplodeControlsUi();
    resetAllProfileTransforms();
    annotationsGroup.visible = false;
    jointsGroup.visible = false;
    markerGroup.visible = false;
    if (assemblyLabelCanvas) {
      const cctx = assemblyLabelCanvas.getContext('2d');
      cctx?.clearRect(0, 0, assemblyLabelCanvas.width, assemblyLabelCanvas.height);
    }
    updateProfileMaterials();
    // Smoothly pull camera back (~0.42s) to frame the entire intact model
    const dest = computeFullModelTargetCamera();
    if (dest) {
      previewCamAnim = {
        fromPos: camera.position.clone(),
        fromTarget: controls.target.clone(),
        toPos: dest.position,
        toTarget: dest.target,
        startMs: performance.now(),
        durationMs: 420,
      };
    }
  } else {
    previewExplodeFactor = 0;
    previewCamAnim = null;
    syncExplodeControlsUi();
    resetAllProfileTransforms();
    updateProfileMaterials();
    rebuildJointAndAnnotationVisuals();
    annotationsGroup.visible = true;
    previewCalloutFadeStartMs = performance.now();
    previewCalloutAlpha = 0;
  }
}

function syncExplodeControlsUi() {
  const pct = Math.round(previewExplodeFactor * 100);
  if (previewExplodeSliderEl) previewExplodeSliderEl.value = String(pct);
  if (previewExplodeValueEl) previewExplodeValueEl.textContent = `${pct}%`;
  const busy = previewAnimMode === 'recording' || previewGifExporting;
  if (previewExplodeSliderEl) previewExplodeSliderEl.disabled = busy;
  if (previewExplodeValueEl) previewExplodeValueEl.disabled = busy;
  if (btnExportExplodedPng) btnExportExplodedPng.disabled = busy;
  if (btnExportExplodedGif) btnExportExplodedGif.disabled = previewAnimMode === 'recording';
  if (previewBarEl) {
    previewBarEl.querySelectorAll('[data-preview-submode]').forEach((b) => {
      b.disabled = busy;
    });
  }
}

function resetExplodeFactor({ restoreVisuals = true } = {}) {
  const wasExploded = previewExplodeFactor > 0;
  previewExplodeFactor = 0;
  syncExplodeControlsUi();
  if (wasExploded) {
    resetAllProfileTransforms();
    if (restoreVisuals && previewMode && previewSubMode === 'steps') {
      updateProfileMaterials();
      rebuildJointAndAnnotationVisuals();
      annotationsGroup.visible = true;
      previewCalloutAlpha = 1;
      previewCalloutFadeStartMs = 0;
    }
  }
}

function applyExplodeFactor(rawFactor) {
  if (!previewMode || !assemblyPlan || !currentPayload || previewAnimMode === 'recording') return;
  const factor = Math.max(0, Math.min(1, Number(rawFactor) || 0));
  previewExplodeFactor = factor;
  syncExplodeControlsUi();

  // Keep full intact aluminum frame when dragging back to 0% inside explode tab
  if (factor <= 0) {
    resetAllProfileTransforms();
    if (previewSubMode === 'explode') {
      annotationsGroup.visible = false;
      jointsGroup.visible = false;
      markerGroup.visible = false;
      updateProfileMaterials();
      return;
    }
    updateProfileMaterials();
    rebuildJointAndAnnotationVisuals();
    annotationsGroup.visible = true;
    previewCalloutFadeStartMs = performance.now();
    previewCalloutAlpha = 0;
    return;
  }

  // Stop any running animation without overwriting our new explode state
  if (previewAnimMode !== 'idle') {
    previewAnimMode = 'idle';
    previewAnimTimeline = null;
    previewCamAnim = null;
    if (btnStepPlay) btnStepPlay.textContent = '▶ 播放动画';
  }

  // Full solid aluminum frame, no floating annotations or 2D callout badges
  annotationsGroup.visible = false;
  jointsGroup.visible = false;
  markerGroup.visible = false;
  if (assemblyLabelCanvas) {
    const cctx = assemblyLabelCanvas.getContext('2d');
    cctx?.clearRect(0, 0, assemblyLabelCanvas.width, assemblyLabelCanvas.height);
  }
  updateProfileMaterials();

  const offsets = computeExplodedOffsets(
    assemblyPlan,
    currentPayload.model,
    currentPayload.joints || [],
    annotations,
    factor
  );
  for (const m of profileMeshes) {
    const off = offsets.get(String(m.userData.id)) || [0, 0, 0];
    applyMeshFlyOffset(m, off[0], off[1], off[2]);
  }
}

function exportExplodedPng() {
  if (!currentPayload || !previewMode || previewAnimMode === 'recording') return;
  const viewW = Math.max(1, viewportEl.clientWidth);
  const viewH = Math.max(1, viewportEl.clientHeight);
  const targetW = Math.min(2560, Math.max(1280, Math.round(viewW * 1.5)));
  const targetH = Math.round(targetW * (viewH / viewW));

  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);
  const prevPixelRatio = renderer.getPixelRatio();
  const prevAspect = camera.aspect;
  const prevPos = camera.position.clone();
  const prevTgt = controls.target.clone();
  const prevBg = scene.background;
  const prevGridVis = groundAxesGroup.visible;
  const prevJointsVis = jointsGroup.visible;
  const prevAnnVis = annotationsGroup.visible;
  const prevMarkerVis = markerGroup.visible;

  // Auto-fit temporary camera to full current exploded bounds along user's view direction
  const curOffsets = computeExplodedOffsets(
    assemblyPlan,
    currentPayload.model,
    currentPayload.joints || [],
    annotations,
    previewExplodeFactor
  );
  const fitCam = computeAntiClipExplodeCamera(curOffsets, targetW / targetH);

  let dataUrl = '';
  try {
    groundAxesGroup.visible = false;
    jointsGroup.visible = false;
    annotationsGroup.visible = false;
    markerGroup.visible = false;
    scene.background = new THREE.Color(0xffffff);
    renderer.setPixelRatio(1);
    renderer.setSize(targetW, targetH, false);
    camera.aspect = targetW / targetH;
    camera.position.copy(fitCam.position);
    controls.target.copy(fitCam.target);
    camera.updateProjectionMatrix();
    controls.update();
    renderer.render(scene, camera);
    dataUrl = renderer.domElement.toDataURL('image/png');
  } catch (err) {
    showToast(`导出爆炸图失败: ${err.message}`, 3600);
    return;
  } finally {
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    camera.aspect = prevAspect;
    camera.position.copy(prevPos);
    controls.target.copy(prevTgt);
    camera.updateProjectionMatrix();
    controls.update();
    scene.background = prevBg;
    groundAxesGroup.visible = prevGridVis;
    jointsGroup.visible = prevJointsVis;
    annotationsGroup.visible = prevAnnVis;
    markerGroup.visible = prevMarkerVis;
    renderer.render(scene, camera);
  }

  if (!dataUrl) return;
  const baseName = (currentPayload?.summary?.source_file || 'assembly').replace(/\.(scene|mctool)$/i, '');
  const filename = `${baseName}_爆炸图.png`;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
  if (previewExplodeFactor <= 0) {
    showToast(`已导出：${filename}（提示：拖动「爆炸」滑块可展开半成品分层）`, 3600);
  } else {
    showToast(`已导出高清爆炸图：${filename}`);
  }
}

function easeInOutCubic(t) {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - ((-2 * c + 2) ** 3) / 2;
}

function buildExplodeGifSchedule() {
  const items = [];
  // Hold at 0% (0.5s)
  items.push({ factor: 0, delayCs: 50 });
  // Expand 0% -> 60% (20 frames, ~1.2s)
  for (let i = 1; i <= 20; i++) {
    items.push({ factor: 0.6 * easeInOutCubic(i / 20), delayCs: 6 });
  }
  // Hold at 60% (0.6s)
  items.push({ factor: 0.6, delayCs: 60 });
  // Expand 60% -> 100% (14 frames, ~0.84s)
  for (let i = 1; i <= 14; i++) {
    items.push({ factor: 0.6 + 0.4 * easeInOutCubic(i / 14), delayCs: 6 });
  }
  // Hold at 100% (0.6s)
  items.push({ factor: 1.0, delayCs: 60 });
  // Collapse 100% -> 0% (22 frames, ~1.32s)
  for (let i = 1; i <= 22; i++) {
    items.push({ factor: 1.0 - easeInOutCubic(i / 22), delayCs: 6 });
  }
  return items;
}

function computeAntiClipExplodeCamera(offsetsFull, targetAspect) {
  const profiles = currentPayload?.model?.profiles || [];
  if (!profiles.length) {
    return { position: camera.position.clone(), target: controls.target.clone() };
  }
  const viewDir = camera.position.clone().sub(controls.target);
  const curDist = Math.max(1, viewDir.length());
  viewDir.normalize();
  const upRef = Math.abs(viewDir.y) > 0.96 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
  const rightAxis = new THREE.Vector3().crossVectors(upRef, viewDir).normalize();
  const upAxis = new THREE.Vector3().crossVectors(viewDir, rightAxis).normalize();

  const pts = [];
  const box = new THREE.Box3();
  for (const p of profiles) {
    const off = offsetsFull.get(String(p.id)) || [0, 0, 0];
    const pad = Math.max(Number(p.section_w || 0), Number(p.section_h || 0)) * 0.5;
    for (const end of [p.start_xyz, p.end_xyz]) {
      const pt = new THREE.Vector3(end[0] + off[0], end[1] + off[1], end[2] + off[2]);
      pts.push(pt);
      box.expandByPoint(new THREE.Vector3(pt.x - pad, pt.y - pad, pt.z - pad));
      box.expandByPoint(new THREE.Vector3(pt.x + pad, pt.y + pad, pt.z + pad));
    }
  }
  const explodedCenter = box.getCenter(new THREE.Vector3());
  const tanHalfY = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
  const tanHalfX = tanHalfY * Math.max(0.2, targetAspect);

  let reqDist = 200;
  const margin = 1.14;
  for (const pt of pts) {
    const rel = pt.clone().sub(explodedCenter);
    const px = Math.abs(rel.dot(rightAxis)) * margin;
    const py = Math.abs(rel.dot(upAxis)) * margin;
    const pz = rel.dot(viewDir);
    reqDist = Math.max(reqDist, pz + px / tanHalfX, pz + py / tanHalfY);
  }
  const finalDist = Math.max(curDist, reqDist);
  return {
    position: explodedCenter.clone().addScaledVector(viewDir, finalDist),
    target: explodedCenter,
  };
}

async function exportExplodedGif() {
  if (!currentPayload || !previewMode || !assemblyPlan || previewAnimMode === 'recording') return;
  if (previewGifExporting) {
    previewGifCancelRequested = true;
    return;
  }

  previewGifExporting = true;
  previewGifCancelRequested = false;
  syncExplodeControlsUi();
  if (btnExportExplodedGif) {
    btnExportExplodedGif.classList.add('recording');
    btnExportExplodedGif.textContent = '生成 GIF 0%';
  }

  const startPayload = currentPayload;
  const savedFactor = previewExplodeFactor;
  const savedCamPos = camera.position.clone();
  const savedTarget = controls.target.clone();
  const viewW = Math.max(1, viewportEl.clientWidth);
  const viewH = Math.max(1, viewportEl.clientHeight);
  const scale = Math.min(1, 640 / Math.max(viewW, viewH));
  const gifW = Math.max(160, Math.round((viewW * scale) / 2) * 2);
  const gifH = Math.max(120, Math.round((viewH * scale) / 2) * 2);
  const targetAspect = gifW / gifH;

  const offsetsFull = computeExplodedOffsets(
    assemblyPlan,
    currentPayload.model,
    currentPayload.joints || [],
    annotations,
    1.0
  );
  const gifCam = computeAntiClipExplodeCamera(offsetsFull, targetAspect);
  const schedule = buildExplodeGifSchedule();

  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = gifW;
  frameCanvas.height = gifH;
  const frameCtx = frameCanvas.getContext('2d', { willReadFrequently: true });
  const frames = [];

  try {
    // Capture each frame cleanly with synchronous try/finally viewport restore (zero flicker/distortion)
    for (let i = 0; i < schedule.length; i++) {
      if (previewGifCancelRequested || currentPayload !== startPayload) break;
      const item = schedule[i];
      const offsets = computeExplodedOffsets(
        assemblyPlan,
        currentPayload.model,
        currentPayload.joints || [],
        annotations,
        item.factor
      );

      const prevSize = new THREE.Vector2();
      renderer.getSize(prevSize);
      const prevPixelRatio = renderer.getPixelRatio();
      const prevAspect = camera.aspect;
      const prevBg = scene.background;
      const prevGridVis = groundAxesGroup.visible;
      const prevJointsVis = jointsGroup.visible;
      const prevAnnVis = annotationsGroup.visible;
      const prevMarkerVis = markerGroup.visible;
      const prevPos = camera.position.clone();
      const prevTgt = controls.target.clone();
      const prevMatPos = profileMeshes.map((m) => [m.matrix.elements[12], m.matrix.elements[13], m.matrix.elements[14]]);

      try {
        for (const m of profileMeshes) {
          const off = offsets.get(String(m.userData.id)) || [0, 0, 0];
          applyMeshFlyOffset(m, off[0], off[1], off[2]);
        }
        groundAxesGroup.visible = false;
        jointsGroup.visible = false;
        annotationsGroup.visible = false;
        markerGroup.visible = false;
        scene.background = new THREE.Color(0xffffff);
        renderer.setPixelRatio(1);
        renderer.setSize(gifW, gifH, false);
        camera.aspect = targetAspect;
        camera.position.copy(gifCam.position);
        controls.target.copy(gifCam.target);
        camera.updateProjectionMatrix();
        controls.update();
        renderer.render(scene, camera);

        frameCtx.fillStyle = '#ffffff';
        frameCtx.fillRect(0, 0, gifW, gifH);
        frameCtx.drawImage(renderer.domElement, 0, 0, gifW, gifH);
        const imgData = frameCtx.getImageData(0, 0, gifW, gifH);
        frames.push({ rgba: imgData.data.slice(), delayCs: item.delayCs });
      } finally {
        for (let mi = 0; mi < profileMeshes.length; mi++) {
          const mp = prevMatPos[mi];
          profileMeshes[mi].matrix.setPosition(mp[0], mp[1], mp[2]);
          profileMeshes[mi].matrixWorldNeedsUpdate = true;
        }
        renderer.setPixelRatio(prevPixelRatio);
        renderer.setSize(prevSize.x, prevSize.y, false);
        camera.aspect = prevAspect;
        camera.position.copy(prevPos);
        controls.target.copy(prevTgt);
        camera.updateProjectionMatrix();
        controls.update();
        scene.background = prevBg;
        groundAxesGroup.visible = prevGridVis;
        jointsGroup.visible = prevJointsVis;
        annotationsGroup.visible = prevAnnVis;
        markerGroup.visible = prevMarkerVis;
        renderer.render(scene, camera);
      }

      if (btnExportExplodedGif) {
        const pct = Math.round(((i + 1) / schedule.length) * 85);
        btnExportExplodedGif.textContent = `生成 GIF ${pct}%`;
      }
      if (i % 2 === 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }

    if (previewGifCancelRequested || currentPayload !== startPayload) {
      if (currentPayload === startPayload) showToast('已取消生成爆炸 GIF');
      return;
    }

    if (btnExportExplodedGif) btnExportExplodedGif.textContent = '编码 GIF 92%';
    await new Promise((resolve) => setTimeout(resolve, 0));

    const gifBytes = encodeGif89a(frames, gifW, gifH, { defaultDelayCs: 6, loop: 0 });
    const blob = new Blob([gifBytes], { type: 'image/gif' });
    const baseName = (currentPayload?.summary?.source_file || 'assembly').replace(/\.(scene|mctool)$/i, '');
    const filename = `${baseName}_爆炸动画.gif`;
    downloadBlob(blob, filename);
    const kb = (gifBytes.length / 1024).toFixed(0);
    showToast(`已导出爆炸动图：${filename}（${kb} KB）`, 3600);
  } catch (err) {
    showToast(`生成爆炸 GIF 失败: ${err.message}`, 4000);
  } finally {
    previewGifExporting = false;
    previewGifCancelRequested = false;
    if (btnExportExplodedGif) {
      btnExportExplodedGif.classList.remove('recording');
      btnExportExplodedGif.textContent = '导出 GIF';
    }
    const isSameModel = currentPayload === startPayload;
    if (isSameModel) {
      camera.position.copy(savedCamPos);
      controls.target.copy(savedTarget);
      camera.updateProjectionMatrix();
      controls.update();
      if (previewMode) {
        previewExplodeFactor = savedFactor;
        const restoreOff = computeExplodedOffsets(
          assemblyPlan,
          currentPayload.model,
          currentPayload.joints || [],
          annotations,
          savedFactor
        );
        for (const m of profileMeshes) {
          const off = restoreOff.get(String(m.userData.id)) || [0, 0, 0];
          applyMeshFlyOffset(m, off[0], off[1], off[2]);
        }
        updateProfileMaterials();
        renderer.render(scene, camera);
      }
    }
    syncExplodeControlsUi();
  }
}

function startMultiStepAnimation() {
  if (!assemblyPlan?.steps?.length || previewAnimMode === 'recording') return;
  resetExplodeFactor({ restoreVisuals: false });
  const total = assemblyPlan.steps.length;
  const startIdx = previewStepIdx >= total - 1 ? 0 : previewStepIdx;
  previewAnimTimeline = buildAnimationTimeline(assemblyPlan.steps, { speed: previewAnimSpeed });
  const segStart = previewAnimTimeline.segments[startIdx]?.startMs || 0;
  const now = performance.now();
  previewAnimStartMs = now - segStart;
  previewAnimMode = 'playing';
  previewAnimStepIdx = -1;
  previewCalloutAlpha = 0;
  if (btnStepPlay) btnStepPlay.textContent = '⏸ 暂停';
  enterStepForAnim(startIdx, now);
  applyFlyVisuals(previewAnimStepOffsets, 0, 'fly');
}

function replayCurrentStepAnimation() {
  if (!assemblyPlan?.steps?.length || previewAnimMode === 'recording') return;
  resetExplodeFactor({ restoreVisuals: false });
  const step = assemblyPlan.steps[previewStepIdx];
  if (!step) return;
  previewAnimTimeline = buildAnimationTimeline([step], { speed: previewAnimSpeed });
  const now = performance.now();
  previewAnimStartMs = now;
  previewAnimMode = 'single';
  previewAnimStepIdx = -1;
  previewCalloutAlpha = 0;
  if (btnStepPlay) btnStepPlay.textContent = '⏸ 暂停';
  enterStepForAnim(previewStepIdx, now);
  applyFlyVisuals(previewAnimStepOffsets, 0, 'fly');
}

function pickSupportedVideoFormat() {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    { mimeType: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    try {
      if (typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(c.mimeType)) {
        return c;
      }
    } catch {
      // ignore unsupported probe error
    }
  }
  return null;
}

function collectStepCalloutsAndCodes(step, viewW, viewH) {
  const anchors = [];
  const codeSet = new Set();
  const jointIds = Array.isArray(step?.joint_ids) ? step.joint_ids : [];
  if (!jointIds.length || !currentPayload?.joints?.length) {
    return { anchors, usedCodes: [] };
  }
  const jointsById = new Map(currentPayload.joints.map((j) => [String(j.joint_id), j]));
  for (const jid of jointIds) {
    const jObj = jointsById.get(String(jid));
    if (!jObj || !Array.isArray(jObj.contact_point_xyz)) continue;
    const code = getJointGuideCode(jObj);
    if (!code) continue;
    codeSet.add(code);
    const sp = projectWorldPoint(jObj.contact_point_xyz, viewW, viewH);
    if (!sp) continue;
    if (sp.x < -10 || sp.x > viewW + 10 || sp.y < -10 || sp.y > viewH + 10) continue;
    anchors.push({
      id: String(jid),
      code,
      ax: sp.x,
      ay: sp.y,
    });
  }
  const usedCodes = GUIDE_PROCESS_ORDER.filter((c) => codeSet.has(c));
  return { anchors, usedCodes };
}

/**
 * Draw compact per-step process legend pill (code + process name ONLY — strictly NO quantities/customer/date).
 * Returns its bounding rect { x, y, w, h } for callout obstacle avoidance.
 */
function drawStepProcessLegendPill(ctx, x, y, usedCodes, { fontSize = 13, alignBottom = false, scale = 1 } = {}) {
  if (!usedCodes?.length) return null;
  const padX = 10 * scale;
  const itemGap = 12 * scale;
  const badgeH = 20 * scale;
  const pillH = 32 * scale;

  ctx.save();
  const chipLayouts = usedCodes.map((code) => {
    const meta = GUIDE_PROCESS_META[code] || GUIDE_PROCESS_META.A;
    ctx.font = `700 ${Math.round(fontSize * 0.88 * scale)}px 'Microsoft YaHei', 'SimHei', sans-serif`;
    const bw = Math.max(20 * scale, ctx.measureText(code).width + 10 * scale);
    ctx.font = `700 ${Math.round(fontSize * scale)}px 'Microsoft YaHei', 'SimHei', sans-serif`;
    const nw = ctx.measureText(meta.shortName).width;
    return { code, meta, bw, nw, totalW: bw + 5 * scale + nw };
  });

  const innerW = chipLayouts.reduce((s, c) => s + c.totalW, 0) + itemGap * Math.max(0, chipLayouts.length - 1);
  const pillW = padX * 2 + innerW;
  const topY = alignBottom ? y - pillH : y;

  roundRectPath(ctx, x, topY, pillW, pillH, 9 * scale);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.2 * scale);
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.stroke();

  let curX = x + padX;
  const cy = topY + pillH * 0.5;
  for (const item of chipLayouts) {
    roundRectPath(ctx, curX, cy - badgeH * 0.5, item.bw, badgeH, 5 * scale);
    ctx.fillStyle = item.meta.bg;
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1.3 * scale);
    ctx.strokeStyle = item.meta.color;
    ctx.stroke();

    ctx.fillStyle = item.meta.textColor;
    ctx.font = `800 ${Math.round(fontSize * 0.88 * scale)}px 'Microsoft YaHei', 'SimHei', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.code, curX + item.bw * 0.5, cy + 0.5);

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 ${Math.round(fontSize * scale)}px 'Microsoft YaHei', 'SimHei', sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(item.meta.shortName, curX + item.bw + 5 * scale, cy + 0.5);

    curX += item.totalW + itemGap;
  }
  ctx.restore();
  return { x, y: topY, w: pillW, h: pillH };
}

function drawPreviewCalloutsOnCtx(ctx, viewW, viewH, alpha, options = {}) {
  const step = assemblyPlan?.steps?.[previewStepIdx];
  if (!step) return;
  const { anchors, usedCodes } = collectStepCalloutsAndCodes(step, viewW, viewH);
  const blockedRects = Array.isArray(options.blockedRects) ? [...options.blockedRects] : [];
  const dpr = options.dpr || 1;
  const isVideo = Boolean(options.isVideo);

  ctx.save();
  ctx.scale(dpr, dpr);

  // Legend stays visible cleanly in step hold/preview state (strictly zero counts/customer/date)
  if (usedCodes.length > 0 && alpha > 0.02) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha);
    const legendRect = isVideo
      ? drawStepProcessLegendPill(ctx, 20, viewH - 18, usedCodes, { fontSize: 13.5, alignBottom: true, scale: 1 })
      : drawStepProcessLegendPill(ctx, 12, 12, usedCodes, { fontSize: 11.5, alignBottom: false, scale: 1 });
    ctx.restore();
    if (legendRect) blockedRects.push(legendRect);
  }

  if (!anchors.length || alpha <= 0.02) {
    ctx.restore();
    return;
  }

  const fontSize = isVideo ? 13 : 11.5;
  const badgeH = isVideo ? 23 : 20;
  const badgePadX = isVideo ? 7 : 6;
  const badgeItems = anchors.map((a) => {
    ctx.font = `800 ${fontSize}px 'Microsoft YaHei', 'SimHei', sans-serif`;
    const tw = ctx.measureText(a.code).width;
    return {
      ...a,
      w: Math.max(badgeH, tw + badgePadX * 2),
      h: badgeH,
    };
  });

  const laid = layoutCalloutBadges2D(badgeItems, {
    width: viewW,
    height: viewH,
    padLeft: isVideo ? 18 : 10,
    padRight: isVideo ? 18 : 10,
    padTop: isVideo ? 18 : 10,
    padBottom: isVideo ? 22 : (previewBarEl ? 135 : 24),
    blockedRects,
  }, {
    gapX: isVideo ? 7 : 6,
    gapY: isVideo ? 7 : 6,
    baseRadius: isVideo ? 28 : 23,
    maxIter: 44,
  });

  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

  // 1) Leader lines
  for (const lb of laid) {
    const meta = GUIDE_PROCESS_META[lb.code] || GUIDE_PROCESS_META.A;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = isVideo ? 3.2 : 2.6;
    ctx.beginPath();
    ctx.moveTo(lb.ax, lb.ay);
    ctx.lineTo(lb.x, lb.y);
    ctx.stroke();

    ctx.strokeStyle = meta.color;
    ctx.lineWidth = isVideo ? 1.6 : 1.35;
    ctx.beginPath();
    ctx.moveTo(lb.ax, lb.ay);
    ctx.lineTo(lb.x, lb.y);
    ctx.stroke();
  }

  // 2) Exact joint contact dots with white halo
  for (const lb of laid) {
    const meta = GUIDE_PROCESS_META[lb.code] || GUIDE_PROCESS_META.A;
    ctx.fillStyle = meta.color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = isVideo ? 2.0 : 1.6;
    ctx.beginPath();
    ctx.arc(lb.ax, lb.ay, isVideo ? 4.4 : 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // 3) Rounded white-filled, color-bordered callout badges (A / B / C1 / C2)
  for (const lb of laid) {
    const meta = GUIDE_PROCESS_META[lb.code] || GUIDE_PROCESS_META.A;
    roundRectPath(ctx, lb.x - lb.w * 0.5, lb.y - lb.h * 0.5, lb.w, lb.h, isVideo ? 6 : 5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.fill();
    ctx.lineWidth = isVideo ? 2.0 : 1.7;
    ctx.strokeStyle = meta.color;
    ctx.stroke();

    ctx.fillStyle = meta.textColor;
    ctx.font = `800 ${fontSize}px 'Microsoft YaHei', 'SimHei', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lb.code, lb.x, lb.y + 0.5);
  }

  ctx.restore();
}

function renderPreviewCalloutOverlay(nowMs = performance.now()) {
  if (!previewMode || !assemblyLabelCanvas) return;
  const ctx = assemblyLabelCanvas.getContext('2d');
  const w = viewportEl.clientWidth;
  const h = viewportEl.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  ctx.clearRect(0, 0, assemblyLabelCanvas.width, assemblyLabelCanvas.height);
  if (previewSubMode === 'explode' || previewExplodeFactor > 0) return;

  let alpha = previewCalloutAlpha;
  if (previewAnimMode === 'idle' && previewCalloutFadeStartMs > 0) {
    alpha = computeCalloutFadeAlpha('hold', nowMs - previewCalloutFadeStartMs, 180);
    previewCalloutAlpha = alpha;
  }
  drawPreviewCalloutsOnCtx(ctx, w, h, alpha, { dpr, isVideo: false, blockedRects: [] });
}

function drawVideoHudOverlay(ctx, w, h) {
  const steps = assemblyPlan?.steps || [];
  const total = steps.length;
  const idx = Math.max(0, Math.min(total - 1, previewStepIdx));
  const step = steps[idx];
  if (!step) return [];

  const isMerge = (step.step_kind || step.kind) === 'merge';
  const badgeText = isMerge ? '总装合拢' : '独立半成品';
  const badgeColor = isMerge ? '#059669' : '#2563eb';
  const titleText = `步骤 ${idx + 1}/${total} · ${step.title}`;

  ctx.save();
  // Top-left clean HUD pill (strictly NO customer name, date, or hardware counts)
  ctx.font = "700 16px 'Microsoft YaHei', 'SimHei', sans-serif";
  const badgeW = ctx.measureText(badgeText).width + 20;
  ctx.font = "700 19px 'Microsoft YaHei', 'SimHei', sans-serif";
  const titleW = ctx.measureText(titleText).width;
  const pillW = Math.min(w - 48, 14 + badgeW + 12 + titleW + 22);
  const pillH = 44;
  roundRectPath(ctx, 22, 20, pillW, pillH, 10);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.80)';
  ctx.fill();

  roundRectPath(ctx, 32, 28, badgeW, 28, 6);
  ctx.fillStyle = badgeColor;
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = "700 15px 'Microsoft YaHei', 'SimHei', sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, 32 + badgeW * 0.5, 42.5);

  ctx.fillStyle = '#f8fafc';
  ctx.font = "700 18px 'Microsoft YaHei', 'SimHei', sans-serif";
  ctx.textAlign = 'left';
  ctx.fillText(titleText, 32 + badgeW + 12, 42.5, Math.max(80, pillW - badgeW - 36));

  // Bottom progress bar + step counter
  const progress = previewAnimTimeline?.totalMs > 0
    ? Math.max(0, Math.min(1, (performance.now() - previewAnimStartMs) / previewAnimTimeline.totalMs))
    : (total > 0 ? (idx + 1) / total : 1);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
  ctx.fillRect(0, h - 8, w, 8);
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(0, h - 8, w * progress, 8);

  const counterText = `${idx + 1} / ${total}`;
  ctx.font = "700 15px 'Microsoft YaHei', 'SimHei', sans-serif";
  const cw = ctx.measureText(counterText).width + 24;
  const counterRect = { x: w - cw - 20, y: h - 48, w: cw, h: 30 };
  roundRectPath(ctx, counterRect.x, counterRect.y, counterRect.w, counterRect.h, 8);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(counterText, counterRect.x + counterRect.w * 0.5, counterRect.y + 15.5);
  ctx.restore();

  return [
    { x: 22, y: 20, w: pillW, h: pillH },
    counterRect,
  ];
}

function captureVideoFrame() {
  if (!previewRecordCtx || !previewRecordCanvas) return;
  const w = previewRecordCanvas.width;
  const h = previewRecordCanvas.height;

  // Save real live viewport state, render exact 1280x720 off-screen frame,
  // and immediately restore live viewport state in the exact same synchronous tick
  // so the browser screen never displays a stretched frame or flickers.
  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);
  const prevPixelRatio = renderer.getPixelRatio();
  const prevAspect = camera.aspect;
  const prevGroundVis = groundAxesGroup.visible;
  const prevBg = scene.background;

  try {
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    groundAxesGroup.visible = false;
    scene.background = new THREE.Color(0xedf1f6);
    renderer.render(scene, camera);

    previewRecordCtx.fillStyle = '#edf1f6';
    previewRecordCtx.fillRect(0, 0, w, h);
    previewRecordCtx.drawImage(renderer.domElement, 0, 0, w, h);
    const blockedRects = drawVideoHudOverlay(previewRecordCtx, w, h);
    drawPreviewCalloutsOnCtx(previewRecordCtx, w, h, previewCalloutAlpha, {
      dpr: 1,
      isVideo: true,
      blockedRects,
    });
  } finally {
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    camera.aspect = prevAspect;
    camera.updateProjectionMatrix();
    groundAxesGroup.visible = prevGroundVis;
    scene.background = prevBg;
    renderer.render(scene, camera);
  }
}

function cleanupVideoRecordingState({ restoreScene = true } = {}) {
  if (previewRecordStream) {
    previewRecordStream.getTracks().forEach((tr) => tr.stop());
    previewRecordStream = null;
  }
  if (restoreScene && previewRecordSaved) {
    renderer.setPixelRatio(previewRecordSaved.pixelRatio);
    renderer.setSize(previewRecordSaved.size.x, previewRecordSaved.size.y, false);
    camera.aspect = previewRecordSaved.aspect;
    camera.position.copy(previewRecordSaved.camPos);
    controls.target.copy(previewRecordSaved.target);
    camera.updateProjectionMatrix();
    controls.update();
    groundAxesGroup.visible = previewRecordSaved.groundVis;
    scene.background = previewRecordSaved.bg;
  }
  previewRecordSaved = null;
  previewActiveRecorder = null;
  previewRecordCanvas = null;
  previewRecordCtx = null;
  previewRecordChunks = [];
  previewRecordFormat = null;
  previewRecordCancelRequested = false;
  previewLastCamLabel = '';
  if (btnExportAnimVideo) {
    btnExportAnimVideo.textContent = '导出视频';
    btnExportAnimVideo.classList.remove('recording');
    btnExportAnimVideo.disabled = false;
  }
  if (btnStepPlay) btnStepPlay.disabled = false;
  if (btnStepReplay) btnStepReplay.disabled = false;
  if (btnStepPrev) btnStepPrev.disabled = previewStepIdx <= 0;
  if (btnStepNext) btnStepNext.disabled = !assemblyPlan || previewStepIdx >= assemblyPlan.steps.length - 1;
  if (previewStepSliderEl) previewStepSliderEl.disabled = false;
  if (chkUpcomingWireframeEl) chkUpcomingWireframeEl.disabled = false;
  syncExplodeControlsUi();
  if (restoreScene && previewMode) {
    previewCalloutAlpha = 1;
    previewCalloutFadeStartMs = 0;
    renderer.render(scene, camera);
    renderPreviewCalloutOverlay();
  }
}

function finishVideoRecording(cancelled = false) {
  const rec = previewActiveRecorder;
  previewAnimMode = 'idle';
  previewAnimTimeline = null;
  previewCamAnim = null;
  resetAllProfileTransforms();
  if (previewMode) {
    updateProfileMaterials();
    annotationsGroup.visible = true;
  }
  if (btnStepPlay) btnStepPlay.textContent = '▶ 播放动画';

  if (cancelled) {
    previewRecordCancelRequested = true;
    if (rec && rec.state !== 'inactive') {
      try { rec.stop(); } catch { /* ignore */ }
    } else {
      cleanupVideoRecordingState();
    }
    showToast('已取消视频录制');
    return;
  }
  if (rec && rec.state !== 'inactive') {
    try { rec.stop(); } catch { cleanupVideoRecordingState(); }
  } else {
    cleanupVideoRecordingState();
  }
}

function startVideoRecording() {
  if (!assemblyPlan?.steps?.length) return;
  if (previewAnimMode === 'recording') {
    finishVideoRecording(true);
    return;
  }
  const fmt = pickSupportedVideoFormat();
  if (!fmt) {
    showToast('当前浏览器不支持原生 MediaRecorder 视频录制，建议使用最新版 Chrome 或 Edge', 4200);
    return;
  }
  stopPreviewPlayback(true);
  resetExplodeFactor({ restoreVisuals: true });

  const recW = 1280;
  const recH = 720;
  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);
  previewRecordSaved = {
    size: prevSize,
    pixelRatio: renderer.getPixelRatio(),
    aspect: camera.aspect,
    camPos: camera.position.clone(),
    target: controls.target.clone(),
    groundVis: groundAxesGroup.visible,
    bg: scene.background,
  };
  previewRecordFormat = fmt;
  previewRecordChunks = [];
  previewRecordCancelRequested = false;

  previewRecordCanvas = document.createElement('canvas');
  previewRecordCanvas.width = recW;
  previewRecordCanvas.height = recH;
  previewRecordCtx = previewRecordCanvas.getContext('2d');

  if (typeof previewRecordCanvas.captureStream !== 'function') {
    cleanupVideoRecordingState();
    showToast('当前浏览器不支持 Canvas 录屏输出，建议使用最新版 Chrome 或 Edge', 4200);
    return;
  }

  // Immediately clear live 2D callout overlay so previous-step badges never linger
  if (assemblyLabelCanvas) {
    const cctx = assemblyLabelCanvas.getContext('2d');
    cctx?.clearRect(0, 0, assemblyLabelCanvas.width, assemblyLabelCanvas.height);
  }

  const sessionId = ++previewRecordSessionId;
  const startPayload = currentPayload;
  try {
    previewRecordStream = previewRecordCanvas.captureStream(30);
  } catch (err) {
    cleanupVideoRecordingState();
    showToast(`启动视频采集失败: ${err.message}`, 4000);
    return;
  }
  let recorder;
  try {
    recorder = new MediaRecorder(previewRecordStream, {
      mimeType: fmt.mimeType,
      videoBitsPerSecond: 4_500_000,
    });
  } catch (err) {
    cleanupVideoRecordingState();
    showToast(`视频编码初始化失败: ${err.message}`, 4000);
    return;
  }

  const baseName = (currentPayload?.summary?.source_file || 'assembly').replace(/\.(scene|mctool)$/i, '');
  const outFilename = `${baseName}_组装动画.${fmt.ext}`;

  const localStream = previewRecordStream;
  recorder.ondataavailable = (ev) => {
    if (sessionId !== previewRecordSessionId) return;
    if (ev.data && ev.data.size > 0) previewRecordChunks.push(ev.data);
  };
  recorder.onstop = () => {
    if (sessionId !== previewRecordSessionId) {
      localStream?.getTracks().forEach((tr) => tr.stop());
      return;
    }
    const isStale = currentPayload !== startPayload || !previewMode;
    const wasCancelled = previewRecordCancelRequested;
    const chunks = previewRecordChunks.slice();
    const mime = previewRecordFormat?.mimeType || 'video/webm';
    cleanupVideoRecordingState({ restoreScene: !isStale });
    if (!wasCancelled && !isStale && chunks.length > 0) {
      const blob = new Blob(chunks, { type: mime });
      downloadBlob(blob, outFilename);
      showToast(`已导出组装视频：${outFilename}`);
    }
  };
  recorder.onerror = () => {
    if (sessionId !== previewRecordSessionId) {
      localStream?.getTracks().forEach((tr) => tr.stop());
      return;
    }
    const isStale = currentPayload !== startPayload || !previewMode;
    previewRecordCancelRequested = true;
    cleanupVideoRecordingState({ restoreScene: !isStale });
    showToast('录制过程中发生错误，已自动恢复', 3800);
  };

  previewActiveRecorder = recorder;
  previewAnimTimeline = buildAnimationTimeline(assemblyPlan.steps, { speed: previewAnimSpeed });
  previewAnimMode = 'recording';
  previewAnimStepIdx = -1;
  previewLastCamLabel = `取消录制 1/${assemblyPlan.steps.length}...`;
  if (btnExportAnimVideo) {
    btnExportAnimVideo.textContent = previewLastCamLabel;
    btnExportAnimVideo.classList.add('recording');
  }
  if (btnStepPlay) btnStepPlay.disabled = true;
  if (btnStepReplay) btnStepReplay.disabled = true;
  if (btnStepPrev) btnStepPrev.disabled = true;
  if (btnStepNext) btnStepNext.disabled = true;
  if (previewStepSliderEl) previewStepSliderEl.disabled = true;
  if (chkUpcomingWireframeEl) chkUpcomingWireframeEl.disabled = true;
  syncExplodeControlsUi();

  enterStepForAnim(0, performance.now(), { instantCamera: true });
  previewCalloutAlpha = 0;
  applyFlyVisuals(previewAnimStepOffsets, 0, 'fly');
  captureVideoFrame();
  renderPreviewCalloutOverlay();
  previewAnimStartMs = performance.now();
  recorder.start(100);
}

function stopPreviewPlayback(resetTransforms = true) {
  if (previewAnimMode === 'recording') {
    finishVideoRecording(true);
    return;
  }
  previewAnimMode = 'idle';
  previewAnimTimeline = null;
  previewAnimPhase = 'hold';
  previewAnimFlyProgress = 1;
  previewCalloutFadeStartMs = 0;
  previewCalloutAlpha = 1;
  previewCamAnim = null;
  if (resetTransforms) {
    resetAllProfileTransforms();
    if (previewMode) {
      updateProfileMaterials();
      annotationsGroup.visible = true;
    }
  }
  if (btnStepPlay) btnStepPlay.textContent = '▶ 播放动画';
}

function recomputeAssemblyPlan(keepIndex = false) {
  if (!currentPayload) {
    assemblyPlan = null;
    return;
  }
  assemblyPlan = buildAssemblyPlan(
    currentPayload.model,
    currentPayload.joints,
    annotations,
    compileResult,
    assemblyOverrides
  );
  const total = assemblyPlan.steps.length;
  if (!keepIndex || previewStepIdx >= total) {
    previewStepIdx = Math.max(0, Math.min(previewStepIdx, total - 1));
  }
  syncPreviewBar();
}

function syncPreviewBar() {
  if (!previewBarEl || !assemblyPlan) return;
  const total = assemblyPlan.steps.length;
  const step = assemblyPlan.steps[previewStepIdx];
  if (previewStepSliderEl) {
    previewStepSliderEl.max = String(Math.max(0, total - 1));
    previewStepSliderEl.value = String(previewStepIdx);
  }
  if (previewStepLabelEl) {
    if (!step) {
      previewStepLabelEl.textContent = '无步骤';
    } else if (step.is_overview) {
      previewStepLabelEl.textContent = '全部成品 · 全景总览';
    } else if ((assemblyPlan.assemblies?.length || 0) > 1 && step.assembly_name) {
      const shortAsm = step.assembly_name.replace(/（.*）/, '');
      previewStepLabelEl.textContent = `${shortAsm} · 第 ${step.assembly_step_index}/${step.assembly_step_total} 步 · ${step.title}`;
    } else {
      previewStepLabelEl.textContent = `第 ${previewStepIdx + 1}/${total} 步 · ${step.title}`;
    }
  }
  if (btnStepPrev) btnStepPrev.disabled = previewStepIdx <= 0;
  if (btnStepNext) btnStepNext.disabled = previewStepIdx >= total - 1;
}

function gotoPreviewStep(idx) {
  if (!assemblyPlan || !assemblyPlan.steps.length) return;
  if (previewSubMode !== 'steps') {
    previewSubMode = 'steps';
    syncPreviewSubModeUi();
  }
  resetExplodeFactor({ restoreVisuals: false });
  resetAllProfileTransforms();
  previewStepIdx = Math.max(0, Math.min(assemblyPlan.steps.length - 1, idx));
  previewAnimStepIdx = previewStepIdx;
  previewCalloutFadeStartMs = performance.now();
  previewCalloutAlpha = 0;
  syncPreviewBar();
  updateProfileMaterials();
  rebuildJointAndAnnotationVisuals();
  annotationsGroup.visible = true;
  renderPreviewInspector();
  if (previewCameraMode === 'auto' && previewAnimMode === 'idle') {
    const step = assemblyPlan.steps[previewStepIdx];
    if (step) startStepCameraTransition(step, performance.now(), 420);
  }
}

function enterPreviewMode() {
  if (!currentPayload || previewMode) return;
  if (autoAnnState.open) cancelAutoAnnotatePanel({ silent: true });
  if (assemblyMode) exitAssemblyMode();
  previewMode = true;
  previewSavedState = {
    jointsVis: jointsGroup.visible,
    annVis: annotationsGroup.visible,
    markerVis: markerGroup.visible,
    groundVis: groundAxesGroup.visible,
    xray: xrayEnabled,
  };
  xrayEnabled = false;
  jointsGroup.visible = false;
  annotationsGroup.visible = true;
  markerGroup.visible = false;
  groundAxesGroup.visible = false;
  selectedProfileId = null;
  selectedJointIds.clear();
  recomputeAssemblyPlan(false);
  previewStepIdx = 0;
  previewAnimStepIdx = 0;
  previewSubMode = 'steps';
  previewExplodeFactor = 0;
  previewCalloutFadeStartMs = performance.now();
  previewCalloutAlpha = 0;
  syncPreviewBar();
  syncPreviewSubModeUi();
  syncExplodeControlsUi();
  if (chkUpcomingWireframeEl) chkUpcomingWireframeEl.checked = previewShowUpcomingWireframe;
  if (previewBarEl) previewBarEl.classList.remove('hidden');
  if (btnPreviewMode) btnPreviewMode.classList.add('active');
  if (btnMobileBrushFab) btnMobileBrushFab.classList.add('hidden');
  if (assemblyLabelCanvas) assemblyLabelCanvas.classList.remove('hidden');
  resize();
  updateProfileMaterials();
  rebuildJointAndAnnotationVisuals();
  renderInspector();
}

function exitPreviewMode() {
  if (!previewMode) return;
  if (previewGifExporting) previewGifCancelRequested = true;
  stopPreviewPlayback();
  previewSubMode = 'steps';
  resetExplodeFactor({ restoreVisuals: false });
  resetAllProfileTransforms();
  previewMode = false;
  previewCalloutFadeStartMs = 0;
  previewCalloutAlpha = 0;
  if (assemblyLabelCanvas) {
    assemblyLabelCanvas.classList.add('hidden');
    const cctx = assemblyLabelCanvas.getContext('2d');
    cctx?.clearRect(0, 0, assemblyLabelCanvas.width, assemblyLabelCanvas.height);
  }
  if (previewBarEl) previewBarEl.classList.add('hidden');
  if (btnPreviewMode) btnPreviewMode.classList.remove('active');
  if (btnMobileBrushFab) btnMobileBrushFab.classList.remove('hidden');
  if (previewSavedState) {
    jointsGroup.visible = previewSavedState.jointsVis;
    annotationsGroup.visible = previewSavedState.annVis;
    markerGroup.visible = previewSavedState.markerVis;
    groundAxesGroup.visible = previewSavedState.groundVis;
    xrayEnabled = previewSavedState.xray;
    previewSavedState = null;
  }
  updateToggleButtons();
  updateProfileMaterials();
  rebuildJointAndAnnotationVisuals();
  renderInspector();
}

function togglePreviewMode() {
  if (previewMode) exitPreviewMode();
  else enterPreviewMode();
}

function sanitizePreviewWarningText(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  // Preserve step order suffix if present (e.g. （当前第 3 步晚于第 5 步）)
  let stepSuffix = '';
  const stepMatch = s.match(/（当前第\s*\d+\s*步晚于第\s*\d+\s*步）/);
  if (stepMatch) {
    stepSuffix = stepMatch[0];
    s = s.replace(stepMatch[0], '');
  }
  const asmPrefixMatch = s.match(/^\[([^\]]+)\]\s*/);
  const asmPrefix = asmPrefixMatch ? `${asmPrefixMatch[1].replace(/（.*）/, '')} · ` : '';
  if (asmPrefixMatch) s = s.slice(asmPrefixMatch[0].length);

  let core = s;
  if (s.includes('同腔体正交穿插')) {
    core = '需先装短螺丝(B)，再装长螺丝(A)';
  } else if (s.includes('预埋螺母槽口封死')) {
    const sys = s.match(/（(\d+系[^）]*)）/);
    core = `封端前需先装入预埋螺母(C)${sys ? `（${sys[1]}）` : ''}`;
  } else if (s.includes('口哨顶丝扳手通道遮挡')) {
    core = '需先锁紧口哨顶丝(C)，再装后续遮挡件';
  } else if (s.includes('扳手通道遮挡')) {
    core = '需先锁紧本步螺丝，再装后续遮挡件';
  } else if (s.includes('挡住口哨连接件')) {
    core = '相邻型材会挡住口哨连接件(C)沿槽滑入';
  } else {
    core = s
      .replace(/[（(]\s*J_\d+_[A-Za-z0-9_]+\s*[)）]/g, '')
      .replace(/\bJ_\d+_[A-Za-z0-9_]+\b/g, '本处')
      .replace(/型材\s*#\d+/g, '相邻型材')
      .replace(/#\d+/g, '')
      .replace(/[（(]\s*[)）]/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
  return `${asmPrefix}${core}${stepSuffix}`;
}

function classifyWarningRule(sw) {
  if (sw && sw.rule) return { rule: sw.rule, label: sw.label || '物理约束' };
  const t = String(sw || '');
  if (t.includes('同腔体正交穿插')) return { rule: 'short_before_long', label: '同腔体正交穿插' };
  if (t.includes('口哨顶丝扳手通道遮挡') || t.includes('扳手通道遮挡')) return { rule: 'tool_clearance', label: '扳手通道遮挡' };
  if (t.includes('预埋螺母槽口封死')) return { rule: 'whistle_slot_entry', label: '预埋螺母槽口封死' };
  if (t.includes('挡住口哨连接件')) return { rule: 'whistle_slide_clearance', label: '口哨滑入通道遮挡' };
  if (t.includes('死锁环路')) return { rule: 'cycle', label: '装配死锁环路' };
  return { rule: 'axis_info', label: '拆解方向提示' };
}

function renderPreviewInspector() {
  if (!assemblyPlan) return;
  const isMultiAsm = (assemblyPlan.assemblies?.length || 0) > 1;
  inspectorTitleEl.textContent = isMultiAsm
    ? `组装预演 (${assemblyPlan.assemblies.length} 成品 · ${assemblyPlan.steps.length} 步)`
    : `组装预演 (${assemblyPlan.steps.length} 步)`;
  btnClearSelection.classList.add('hidden');

  // Conflict-minimization suggestion banner (shown when switching axis strictly lowers violations)
  const conflictSum = assemblyPlan.axisConflictSummary;
  const suggestAxis = conflictSum?.suggest_axis;
  const suggestAxisLabel = suggestAxis === 'Z' ? '前中后' : '左中右';
  const suggestBannerHtml = suggestAxis
    ? `<div class="axis-suggest-bar">
        <span>当前方向存在 <strong>${escHtml(conflictSum.current_conflicts)}</strong> 处冲突，切换至「${suggestAxisLabel}」可降至 <strong>${escHtml(conflictSum.other_conflicts)}</strong> 处</span>
        <button type="button" class="btn-link axis-suggest-btn" data-switch-axis="${suggestAxis}">切换</button>
      </div>`
    : '';

  // Grouped collapsible warnings (<details> collapsed by default, internal J_xx_ IDs stripped)
  const rawStructured = Array.isArray(assemblyPlan.structured_warnings) && assemblyPlan.structured_warnings.length
    ? assemblyPlan.structured_warnings
    : (assemblyPlan.warnings || []).map((text) => ({ text }));
  let warningsHtml = '';
  if (rawStructured.length > 0 || suggestBannerHtml) {
    const groups = new Map();
    for (const sw of rawStructured) {
      const { rule, label } = classifyWarningRule(sw);
      const cleanText = sanitizePreviewWarningText(typeof sw === 'string' ? sw : sw.text);
      if (!cleanText) continue;
      if (!groups.has(rule)) groups.set(rule, { label, items: [] });
      groups.get(rule).items.push(cleanText);
    }
    const groupsHtml = Array.from(groups.values())
      .map(
        (g) => `<details class="warn-group">
          <summary class="warn-group-summary">
            <span class="warn-group-title">${escHtml(g.label)}</span>
            <span class="warn-group-count">${g.items.length} 处</span>
          </summary>
          <div class="warn-group-list">${g.items.map((txt) => `<div class="warn-group-item">${escHtml(txt)}</div>`).join('')}</div>
        </details>`
      )
      .join('');
    warningsHtml = `<div class="kv-section">
      ${suggestBannerHtml}
      ${groupsHtml ? `<div class="kv-title">装配预警（${rawStructured.length}）</div>${groupsHtml}` : ''}
    </div>`;
  }

  const totalSteps = assemblyPlan.steps.length;
  let lastAsmId = null;
  const cardsHtml = assemblyPlan.steps
    .map((st, idx) => {
      const isCur = idx === previewStepIdx;
      const isDone = idx < previewStepIdx;
      if (st.is_overview) {
        const asmCount = (assemblyPlan.assemblies || []).length;
        const totalProfiles = (st.visible_profile_ids || st.assembly_profile_ids || []).length;
        const overviewDivider = `<div class="asm-group-divider"><span>全部成品</span><span class="muted">共 ${escHtml(asmCount)} 个成品 · ${escHtml(totalProfiles)} 根</span></div>`;
        return `${overviewDivider}<div class="step-card${isCur ? ' active' : isDone ? ' done' : ''}" data-goto-step="${idx}">
        <div class="step-card-head">
          <div class="step-card-title-wrap">
            <span class="step-badge">${escHtml(st.step_index)}</span>
            <span class="asm-step-pill">全景总览</span>
            <span class="step-card-title" title="${escHtml(st.title)}">${escHtml(st.title)}</span>
          </div>
        </div>
        <div class="step-card-meta">
          <span>完工展示态</span>
          <span>画面 ${escHtml(totalProfiles)} 根</span>
        </div>
      </div>`;
      }
      let asmDividerHtml = '';
      if (isMultiAsm && st.assembly_id && st.assembly_id !== lastAsmId) {
        lastAsmId = st.assembly_id;
        asmDividerHtml = `<div class="asm-group-divider"><span>${escHtml(st.assembly_name || st.assembly_id)}</span><span class="muted">${escHtml(st.assembly_step_total || 1)} 步 · ${escHtml((st.assembly_profile_ids || []).length)} 根</span></div>`;
      }
      const hwChips = (st.hardware || [])
        .map((h) => `<span class="step-hw-chip">${escHtml(h.name)} ×${escHtml(h.qty)}</span>`)
        .join('');
      const notesHtml = (st.constraint_notes || []).length
        ? `<div class="step-note">⚠ ${escHtml(st.constraint_notes.slice(0, 2).map((n) => sanitizePreviewWarningText(n)).join('；'))}</div>`
        : '';
      const looseIds = Array.isArray(st.loose_new_profile_ids) ? st.loose_new_profile_ids : (st.new_profile_ids || st.profile_ids);
      const lockedCam = assemblyOverrides?.step_cameras?.[st.id];
      const profListHtml = isCur
        ? `<div class="step-cam-row" style="margin-top:6px">
            <button type="button" class="step-mini-btn${lockedCam ? ' active' : ''}" data-lock-cam="${escHtml(st.id)}" style="width:100%;padding:4px 8px">
              ${lockedCam ? '已锁定说明书视角 · 点击重置' : '设为本步说明书视角'}
            </button>
          </div>
          <div class="step-profile-list">${looseIds.length === 0
            ? `<div class="step-profile-row"><span class="muted">无新增散件（直接使用已装半成品锁紧）</span></div>`
            : looseIds
                .map((pid) => {
                  const p = getProfileById(pid);
                  const lenStr = p ? `${Math.round(p.length_mm)}mm` : '';
                  return `<div class="step-profile-row">
                    <span>#${escHtml(pid)} (${escHtml(lenStr)})</span>
                    <span class="step-move-btns">
                      <button type="button" class="step-mini-btn" data-move-pid="${escHtml(pid)}" data-move-dir="-1" ${idx === 0 ? 'disabled' : ''}>↑</button>
                      <button type="button" class="step-mini-btn" data-move-pid="${escHtml(pid)}" data-move-dir="1" ${idx >= totalSteps - 1 || assemblyPlan.steps[idx + 1]?.is_overview ? 'disabled' : ''}>↓</button>
                    </span>
                  </div>`;
                })
                .join('')}</div>`
        : '';
      const kindTag = (st.step_kind || st.kind) === 'merge'
        ? '<span class="step-kind-pill merge">总装合拢</span>'
        : '<span class="step-kind-pill sub">独立半成品</span>';
      const mergeLine = (st.step_kind === 'merge' && st.merged_subassemblies?.length)
        ? `<div class="step-merge-info">合入：${escHtml(st.merged_subassemblies.join(' + '))}</div>`
        : '';
      const countText = (st.step_kind === 'merge' && st.merged_subassemblies?.length && looseIds.length === 0)
        ? '无新增散件'
        : `${looseIds.length} 根型材`;
      const asmStepBadge = isMultiAsm && st.assembly_step_total
        ? `<span class="asm-step-pill">${escHtml(st.assembly_step_index)}/${escHtml(st.assembly_step_total)}</span>`
        : '';
      return `${asmDividerHtml}<div class="step-card${isCur ? ' active' : isDone ? ' done' : ''}${st.has_cycle_warning ? ' has-cycle' : ''}" data-goto-step="${idx}">
        <div class="step-card-head">
          <div class="step-card-title-wrap">
            <span class="step-badge">${escHtml(st.step_index)}</span>
            ${kindTag}
            ${asmStepBadge}
            <span class="step-card-title" title="${escHtml(st.title)}">${escHtml(st.title)}</span>
          </div>
          <button type="button" class="step-mini-btn" data-rename-step="${escHtml(st.id)}" title="重命名此步骤">✎</button>
        </div>
        ${mergeLine}
        <div class="step-card-meta">
          <span>${countText}</span>
          <span>${st.joint_ids.length} 处连接</span>
          <span>画面 ${(st.visible_profile_ids || st.profile_ids).length} 根</span>
          ${st.has_cycle_warning ? '<span class="tag tag-conflict">死锁预警</span>' : ''}
        </div>
        ${hwChips ? `<div class="step-card-meta">${hwChips}</div>` : ''}
        ${notesHtml}
        ${profListHtml}
      </div>`;
    })
    .join('');

  const curAxisMode = assemblyPlan.span_axis_mode || 'auto';
  const autoAxisLabel = assemblyPlan.primary_span_axis === 'Z' ? '前中后' : '左中右';
  const axisLabelText = curAxisMode === 'auto' ? `自动 · ${autoAxisLabel}` : (curAxisMode === 'Z' ? '前中后' : '左中右');

  inspectorBodyEl.innerHTML = `
    <div class="axis-switch-row">
      <span class="axis-switch-label">拆解方向</span>
      <div class="axis-seg" role="group" aria-label="拆解方向">
        <button type="button" class="axis-seg-btn${curAxisMode === 'auto' ? ' active' : ''}" data-axis-mode="auto">自动</button>
        <button type="button" class="axis-seg-btn${curAxisMode === 'X' ? ' active' : ''}" data-axis-mode="X">左中右</button>
        <button type="button" class="axis-seg-btn${curAxisMode === 'Z' ? ' active' : ''}" data-axis-mode="Z">前中后</button>
      </div>
    </div>
    <div class="step-toolbar">
      <span class="muted">${axisLabelText} · DAG 边 ${assemblyPlan.dag.edges.length}</span>
      <button id="btnResetAssemblyOrder" type="button" class="btn" style="padding:3px 9px;font-size:11px">恢复自动排布</button>
    </div>
    ${warningsHtml}
    ${cardsHtml}
  `;

  inspectorBodyEl.querySelectorAll('[data-axis-mode], [data-switch-axis]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const rawAxis = btn.dataset.switchAxis || btn.dataset.axisMode;
      const nextMode = rawAxis === 'X' || rawAxis === 'Z' ? rawAxis : 'auto';
      if ((assemblyOverrides?.span_axis_mode || 'auto') === nextMode) return;
      pushHistory();
      // Atomic switch: clear stale profile_step_map & step_titles from previous axis
      assemblyOverrides = {
        span_axis_mode: nextMode,
        profile_step_map: {},
        step_titles: {},
        step_cameras: {},
      };
      previewStepIdx = 0;
      recomputeAssemblyPlan(false);
      updateProfileMaterials();
      rebuildJointAndAnnotationVisuals();
      renderPreviewInspector();
      showToast(nextMode === 'auto' ? '已切换为自动择优拆解' : `已切换为「${nextMode === 'Z' ? '前中后' : '左中右'}」拆解`);
    });
  });

  document.getElementById('btnResetAssemblyOrder')?.addEventListener('click', () => {
    pushHistory();
    assemblyOverrides = { span_axis_mode: 'auto', profile_step_map: {}, step_titles: {}, step_cameras: {} };
    previewStepIdx = 0;
    recomputeAssemblyPlan(false);
    updateProfileMaterials();
    rebuildJointAndAnnotationVisuals();
    renderPreviewInspector();
    showToast('已恢复自动装配顺序');
  });

  inspectorBodyEl.querySelectorAll('[data-goto-step]').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      gotoPreviewStep(Number(card.dataset.gotoStep));
    });
  });

  inspectorBodyEl.querySelectorAll('[data-rename-step]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const stepId = btn.dataset.renameStep;
      const st = assemblyPlan.steps.find((x) => x.id === stepId);
      const next = window.prompt('请输入新的步骤名称：', st?.title || '');
      if (next === null) return;
      const trimmed = next.trim();
      pushHistory();
      assemblyOverrides = assemblyOverrides || { span_axis_mode: 'auto', profile_step_map: {}, step_titles: {}, step_cameras: {} };
      assemblyOverrides.step_titles = assemblyOverrides.step_titles || {};
      if (trimmed) assemblyOverrides.step_titles[stepId] = trimmed;
      else delete assemblyOverrides.step_titles[stepId];
      recomputeAssemblyPlan(true);
      renderPreviewInspector();
    });
  });

  inspectorBodyEl.querySelectorAll('[data-move-pid]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const pid = btn.dataset.movePid;
      const dir = Number(btn.dataset.moveDir);
      const targetOneBased = previewStepIdx + 1 + dir;
      if (targetOneBased < 1 || targetOneBased > assemblyPlan.steps.length || assemblyPlan.steps[targetOneBased - 1]?.is_overview) return;
      pushHistory();
      assemblyOverrides = assemblyOverrides || { span_axis_mode: 'auto', profile_step_map: {}, step_titles: {}, step_cameras: {} };
      assemblyOverrides.profile_step_map = assemblyOverrides.profile_step_map || {};
      assemblyOverrides.profile_step_map[pid] = targetOneBased;
      recomputeAssemblyPlan(true);
      gotoPreviewStep(Math.max(0, Math.min(assemblyPlan.steps.length - 1, targetOneBased - 1)));
    });
  });

  inspectorBodyEl.querySelectorAll('[data-lock-cam]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const stepId = btn.dataset.lockCam;
      pushHistory();
      assemblyOverrides = assemblyOverrides || { span_axis_mode: 'auto', profile_step_map: {}, step_titles: {}, step_cameras: {} };
      assemblyOverrides.step_cameras = assemblyOverrides.step_cameras || {};
      if (assemblyOverrides.step_cameras[stepId]) {
        delete assemblyOverrides.step_cameras[stepId];
        showToast('已重置为自动说明书视角');
      } else {
        assemblyOverrides.step_cameras[stepId] = {
          pos: [camera.position.x, camera.position.y, camera.position.z],
          target: [controls.target.x, controls.target.y, controls.target.z],
        };
        showToast('已锁定当前视角为本步说明书配图视角');
      }
      renderPreviewInspector();
    });
  });
}

// ============================================================================
// v2.0 Phase 2: Minimalist Aluminum Frame Assembly Manual (SVG + 3D Snapshots)
// ============================================================================
function getJointGuideCode(jointObj) {
  if (!jointObj) return null;
  const ann = annotations?.[jointObj.joint_id];
  const proc = ann?.process;
  if (!proc) return null;
  if (proc === 'countersunk_long_screw') return 'A';
  if (proc === 'through_short_screw_fastener') return 'B';
  if (proc === 'double_whistle_hole') {
    const srcP = getProfileById(jointObj.src_profile_id);
    const dstP = getProfileById(jointObj.dst_profile_id);
    let count = 2;
    if (ann.whistle_face_count !== undefined) {
      count = Number(ann.whistle_face_count) === 2 ? 2 : 1;
    } else if (srcP) {
      const pair = ann.whistle_face_pair || getValidWhistleFacePair(srcP, dstP);
      count = getDefaultWhistleFaceCount(srcP, pair);
    }
    return count === 2 ? 'C2' : 'C1';
  }
  return null;
}

function captureManualStepSnapshot(step, allSteps, stepIdx, partIndex, lockedCam = null) {
  const prevBg = scene.background;
  const prevJointsVis = jointsGroup.visible;
  const prevAnnVis = annotationsGroup.visible;
  const prevMarkerVis = markerGroup.visible;
  const prevGridVis = groundAxesGroup.visible;
  const prevXray = xrayEnabled;
  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);
  const prevPixelRatio = renderer.getPixelRatio();
  const prevCamPos = camera.position.clone();
  const prevCamAspect = camera.aspect;
  const prevTarget = controls.target.clone();
  const prevMeshStates = profileMeshes.map((m) => ({
    m,
    vis: m.visible,
    matVis: m.material.visible,
    color: m.material.color.getHex(),
    trans: m.material.transparent,
    op: m.material.opacity,
    dw: m.material.depthWrite,
    children: m.children.map((ch) => ({
      ch,
      vis: ch.visible,
      color: ch.material?.color ? ch.material.color.getHex() : null,
      op: ch.material?.opacity ?? null,
      strips: ch.userData?.isSlotStrips
        ? ch.children.map((strip) => ({
            strip,
            trans: strip.material?.transparent ?? null,
            op: strip.material?.opacity ?? null,
            dw: strip.material?.depthWrite ?? null,
          }))
        : null,
    })),
  }));

  try {
    jointsGroup.visible = false;
    annotationsGroup.visible = false;
    markerGroup.visible = false;
    groundAxesGroup.visible = false;
    scene.background = new THREE.Color(0xffffff);

    const isMultiAsm = (assemblyPlan?.assemblies?.length || 0) > 1;
    const isOverviewStep = Boolean(step?.is_overview);
    const curAsmSet = isMultiAsm && !isOverviewStep && Array.isArray(step.assembly_profile_ids) && step.assembly_profile_ids.length
      ? new Set(step.assembly_profile_ids.map(String))
      : null;

    const curSet = new Set((step.highlight_profile_ids || step.new_profile_ids || step.profile_ids || []).map(String));
    const doneSet = new Set((step.existing_profile_ids || []).map(String));
    const visSet = new Set((step.visible_profile_ids || [...doneSet, ...curSet]).map(String));

    const box = new THREE.Box3();
    for (const m of profileMeshes) {
      const pidStr = String(m.userData.id);
      if (isOverviewStep) {
        // Panorama overview step: show ALL assemblies in normal finished aluminum solid color
        m.visible = true;
        m.material.visible = true;
        m.material.color.setHex(COLORS.profileDefault);
        m.material.transparent = false;
        m.material.opacity = 1.0;
        m.material.depthWrite = true;
        m.children.forEach((ch) => {
          if (ch.userData?.isSlotStrips) {
            ch.visible = true;
            ch.children.forEach((strip) => {
              if (strip.material) {
                strip.material.transparent = true;
                strip.material.opacity = 0.85;
                strip.material.depthWrite = true;
              }
            });
          } else if (ch.material) {
            ch.visible = true;
            ch.material.color.setHex(COLORS.edgeDefault);
            ch.material.opacity = 0.95;
          }
        });
        const p = m.userData.data;
        const halfSec = Math.max(Number(p.width_mm) || 0, Number(p.height_mm) || 0, Number(p.series) || 40) * 0.55;
        box.expandByPoint(new THREE.Vector3(p.start_xyz[0] - halfSec, p.start_xyz[1] - halfSec, p.start_xyz[2] - halfSec));
        box.expandByPoint(new THREE.Vector3(p.start_xyz[0] + halfSec, p.start_xyz[1] + halfSec, p.start_xyz[2] + halfSec));
        box.expandByPoint(new THREE.Vector3(p.end_xyz[0] - halfSec, p.end_xyz[1] - halfSec, p.end_xyz[2] - halfSec));
        box.expandByPoint(new THREE.Vector3(p.end_xyz[0] + halfSec, p.end_xyz[1] + halfSec, p.end_xyz[2] + halfSec));
        continue;
      }
      if (curAsmSet && !curAsmSet.has(pidStr)) {
        m.visible = false;
        continue;
      }
      const isCur = curSet.has(pidStr);
      const isDone = !isCur && doneSet.has(pidStr);
      if (visSet.has(pidStr) && (isCur || isDone)) {
        m.visible = true;
        m.material.visible = true;
        m.material.transparent = false;
        m.material.opacity = 1.0;
        m.material.depthWrite = true;
        // High-contrast B&W print palette synced 1:1 with manual_renderer.js legend:
        // - New parts: deep navy solid (#1e3a8a) + near-black edge (#0f172a)
        // - Existing frame: faint light gray (#eef2f6) + muted gray edge (#94a3b8)
        m.material.color.setHex(isCur ? 0x1e3a8a : 0xeef2f6);
        m.children.forEach((ch) => {
          if (ch.userData?.isSlotStrips) {
            ch.visible = false; // Crisp clean IKEA-style flat shading
          } else if (ch.material) {
            ch.visible = true;
            ch.material.color.setHex(isCur ? 0x0f172a : 0x94a3b8);
            ch.material.opacity = isCur ? 1.0 : 0.65;
          }
        });
        const p = m.userData.data;
        const halfSec = Math.max(Number(p.width_mm) || 0, Number(p.height_mm) || 0, Number(p.series) || 40) * 0.55;
        box.expandByPoint(new THREE.Vector3(p.start_xyz[0] - halfSec, p.start_xyz[1] - halfSec, p.start_xyz[2] - halfSec));
        box.expandByPoint(new THREE.Vector3(p.start_xyz[0] + halfSec, p.start_xyz[1] + halfSec, p.start_xyz[2] + halfSec));
        box.expandByPoint(new THREE.Vector3(p.end_xyz[0] - halfSec, p.end_xyz[1] - halfSec, p.end_xyz[2] - halfSec));
        box.expandByPoint(new THREE.Vector3(p.end_xyz[0] + halfSec, p.end_xyz[1] + halfSec, p.end_xyz[2] + halfSec));
      } else {
        m.visible = false;
      }
    }

    const snapW = 720;
    const snapH = 620;
    renderer.setPixelRatio(1);
    renderer.setSize(snapW, snapH, false);

    const lockedPos = lockedCam?.pos || lockedCam?.position;
    const hasLockedCam = Array.isArray(lockedPos) && lockedPos.length === 3 && Array.isArray(lockedCam?.target) && lockedCam.target.length === 3;
    const snapCam = new THREE.PerspectiveCamera(40, snapW / snapH, 10, 50000);
    if (hasLockedCam) {
      snapCam.position.set(...lockedPos);
      snapCam.lookAt(...lockedCam.target);
      snapCam.updateProjectionMatrix();
      snapCam.updateMatrixWorld(true);
    } else {
      const refCam = (isMultiAsm || isOverviewStep) ? computeStepTargetCamera(step) : null;
      const viewDir = refCam
        ? refCam.position.clone().sub(refCam.target).normalize()
        : new THREE.Vector3(0.92, 0.56, 1.12).normalize();
      fitCameraToBox3(snapCam, box, viewDir, 0.76);
    }

    renderer.render(scene, snapCam);
    const dataUrl = renderer.domElement.toDataURL('image/png');

    if (isOverviewStep) {
      return { dataUrl, callouts: [], processCallouts: [] };
    }

    // Project midpoint ONLY for first-time loose new profiles (avoid re-labeling pre-assembled subassemblies)
    const callouts = [];
    const calloutIds = Array.isArray(step.loose_new_profile_ids) ? step.loose_new_profile_ids : (step.profile_ids || []);
    for (const pid of calloutIds) {
      const pidStr = String(pid);
      if (curAsmSet && (!curAsmSet.has(pidStr) || !visSet.has(pidStr))) continue;
      const p = getProfileById(pid);
      const info = partIndex?.byProfileId?.get(pidStr);
      if (!p || !info) continue;
      const mid = new THREE.Vector3(
        (p.start_xyz[0] + p.end_xyz[0]) / 2,
        (p.start_xyz[1] + p.end_xyz[1]) / 2,
        (p.start_xyz[2] + p.end_xyz[2]) / 2
      );
      mid.project(snapCam);
      const nx = (mid.x + 1) * 0.5;
      const ny = (1 - mid.y) * 0.5;
      if (isMultiAsm && (mid.z > 1 || nx < -0.02 || nx > 1.02 || ny < -0.02 || ny > 1.02)) continue;
      callouts.push({
        part_no: info.part_no,
        nx,
        ny,
      });
    }

    // Project joint contact points for this step into rounded-square process badges [A]/[B]/[C1]/[C2]
    // Deduplicating nearby same-process points to prevent visual clutter on multi-slot joints.
    const processCallouts = [];
    const jointById = new Map((currentPayload?.joints || []).map((x) => [x.joint_id, x]));
    for (const jid of step.joint_ids || []) {
      const jObj = jointById.get(jid);
      if (!jObj) continue;
      if (curAsmSet) {
        const srcOk = jObj.src_profile_id == null || curAsmSet.has(String(jObj.src_profile_id));
        const dstOk = jObj.dst_profile_id == null || curAsmSet.has(String(jObj.dst_profile_id));
        if (!srcOk || !dstOk) continue;
      }
      const code = getJointGuideCode(jObj);
      if (!code || !Array.isArray(jObj.contact_point_xyz)) continue;
      const pt = new THREE.Vector3(...jObj.contact_point_xyz);
      pt.project(snapCam);
      const nx = (pt.x + 1) * 0.5;
      const ny = (1 - pt.y) * 0.5;
      if (isMultiAsm && (pt.z > 1 || nx < -0.02 || nx > 1.02 || ny < -0.02 || ny > 1.02)) continue;
      const isDup = processCallouts.some(
        (pc) => pc.code === code && Math.hypot(pc.nx - nx, pc.ny - ny) < 0.045
      );
      if (!isDup) {
        processCallouts.push({ code, nx, ny, joint_id: jid });
      }
    }

    return { dataUrl, callouts, processCallouts };
  } finally {
    scene.background = prevBg;
    jointsGroup.visible = prevJointsVis;
    annotationsGroup.visible = prevAnnVis;
    markerGroup.visible = prevMarkerVis;
    groundAxesGroup.visible = prevGridVis;
    xrayEnabled = prevXray;
    for (const st of prevMeshStates) {
      st.m.visible = st.vis;
      st.m.material.visible = st.matVis;
      st.m.material.color.setHex(st.color);
      st.m.material.transparent = st.trans;
      st.m.material.opacity = st.op;
      st.m.material.depthWrite = st.dw;
      for (const ch of st.children) {
        ch.ch.visible = ch.vis;
        if (ch.color !== null && ch.ch.material?.color) ch.ch.material.color.setHex(ch.color);
        if (ch.op !== null && ch.ch.material) ch.ch.material.opacity = ch.op;
        if (ch.strips) {
          for (const sp of ch.strips) {
            if (sp.strip.material) {
              if (sp.trans !== null) sp.strip.material.transparent = sp.trans;
              if (sp.op !== null) sp.strip.material.opacity = sp.op;
              if (sp.dw !== null) sp.strip.material.depthWrite = sp.dw;
            }
          }
        }
      }
    }
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    camera.position.copy(prevCamPos);
    camera.aspect = prevCamAspect;
    camera.updateProjectionMatrix();
    controls.target.copy(prevTarget);
    controls.update();
    renderer.render(scene, camera);
  }
}

function renderManualPreview() {
  if (!currentPayload || !compileResult) return;
  if (autoAnnState.open) cancelAutoAnnotatePanel({ silent: true });
  // Exit preview / assembly modes first so the manual cover snapshot captures the complete intact frame
  let exitedMode = false;
  if (previewMode) {
    exitPreviewMode();
    exitedMode = true;
  }
  if (assemblyMode) {
    exitAssemblyMode();
    exitedMode = true;
  }
  if (exitedMode) {
    renderer.render(scene, camera);
  }
  recomputeAssemblyPlan(true);
  const partIndex = buildUnifiedPartIndex(
    currentPayload.model,
    compileResult,
    orderMeta?.profile_name_overrides || {}
  );
  const overviewImgUrl = captureCleanFrameSnapshot();
  const stepSnapshots = {};
  const steps = assemblyPlan?.steps || [];
  steps.forEach((st, idx) => {
    const locked = assemblyOverrides?.step_cameras?.[st.id] || null;
    stepSnapshots[st.id] = captureManualStepSnapshot(st, steps, idx, partIndex, locked);
  });

  const usedCodeSet = new Set();
  for (const jObj of currentPayload.joints || []) {
    const code = getJointGuideCode(jObj);
    if (code) usedCodeSet.add(code);
  }
  const usedProcessCodes = GUIDE_PROCESS_ORDER.filter((c) => usedCodeSet.has(c));
  const { guideBaseUrl, isLocalPreview } = resolveGuideBaseInfo();

  if (manualQrNoticeEl) {
    manualQrNoticeEl.classList.toggle('hidden', !(isLocalPreview && usedProcessCodes.length > 0));
  }

  lastManualPages = buildManualSvgPages({
    boundsMm: currentPayload.summary?.bounds_mm,
    assemblyPlan,
    partIndex,
    overviewImgUrl,
    stepSnapshots,
    usedProcessCodes,
    guideBaseUrl,
  });
  if (manualPreviewHostEl) {
    manualPreviewHostEl.innerHTML = lastManualPages.join('');
  }
}

function renderGuideVideoModal(code) {
  const meta = GUIDE_PROCESS_META[code] || GUIDE_PROCESS_META.A;
  if (guideModalBadgeEl) {
    guideModalBadgeEl.textContent = meta.code;
    guideModalBadgeEl.style.background = meta.color;
  }
  if (guideModalTitleEl) guideModalTitleEl.textContent = meta.title;
  if (guideModalStepsEl) {
    guideModalStepsEl.innerHTML = meta.steps
      .map(
        (text, idx) =>
          `<li><span class="guide-modal-step-num" style="background:${meta.color}">${idx + 1}</span><span>${text}</span></li>`
      )
      .join('');
  }
  const relPath = `./assets/guides/${meta.file}`;
  if (guideModalMissingPathEl) guideModalMissingPathEl.textContent = relPath;
  if (guideModalMissingEl) guideModalMissingEl.classList.add('hidden');
  if (guideModalVideoEl) {
    guideModalVideoEl.style.visibility = 'visible';
    guideModalVideoEl.onerror = () => {
      guideModalVideoEl.style.visibility = 'hidden';
      guideModalMissingEl?.classList.remove('hidden');
    };
    guideModalVideoEl.onloadeddata = () => {
      guideModalMissingEl?.classList.add('hidden');
      guideModalVideoEl.style.visibility = 'visible';
    };
    guideModalVideoEl.src = relPath;
    guideModalVideoEl.load();
    guideModalVideoEl.play().catch(() => {});
  }
  if (guideModalTabsEl) {
    guideModalTabsEl.innerHTML = GUIDE_PROCESS_ORDER.map((c) => {
      const m = GUIDE_PROCESS_META[c];
      const active = c === meta.code;
      const style = active ? `style="background:${m.color};border-color:${m.color}"` : '';
      return `<button type="button" class="guide-tab-btn${active ? ' active' : ''}" data-guide-tab="${c}" ${style}><strong>${c}</strong><span>${m.shortName}</span></button>`;
    }).join('');
  }
}

function openGuideVideoModal(code) {
  if (!guideVideoModalEl) return;
  renderGuideVideoModal(code);
  guideVideoModalEl.classList.remove('hidden');
}

function closeGuideVideoModal() {
  if (!guideVideoModalEl) return;
  guideVideoModalEl.classList.add('hidden');
  if (guideModalVideoEl) {
    guideModalVideoEl.pause();
    guideModalVideoEl.removeAttribute('src');
    guideModalVideoEl.load();
  }
}

if (manualPreviewHostEl) {
  manualPreviewHostEl.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-guide-code]');
    if (!trigger) return;
    openGuideVideoModal(trigger.getAttribute('data-guide-code'));
  });
}
if (guideModalTabsEl) {
  guideModalTabsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-guide-tab]');
    if (!btn) return;
    renderGuideVideoModal(btn.getAttribute('data-guide-tab'));
  });
}
if (btnCloseGuideVideo) btnCloseGuideVideo.addEventListener('click', closeGuideVideoModal);
if (guideVideoModalEl) {
  guideVideoModalEl.addEventListener('click', (e) => {
    if (e.target === guideVideoModalEl) closeGuideVideoModal();
  });
}

function openManualModal() {
  if (!currentPayload) return;
  renderManualPreview();
  manualModalEl?.classList.remove('hidden');
}

if (btnManualModal) btnManualModal.addEventListener('click', openManualModal);
if (mBtnManualModal) mBtnManualModal.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); openManualModal(); });
if (mQuickManual) mQuickManual.addEventListener('click', () => { closeSheet(mobileExportSheetEl); openManualModal(); });
if (btnCloseManual) btnCloseManual.addEventListener('click', () => manualModalEl?.classList.add('hidden'));
if (btnRefreshManual) btnRefreshManual.addEventListener('click', () => {
  renderManualPreview();
  showToast('已刷新说明书视图');
});
if (btnExportManualPng) {
  btnExportManualPng.addEventListener('click', async () => {
    if (!lastManualPages.length || btnExportManualPng.disabled) return;
    btnExportManualPng.disabled = true;
    const baseName = (currentPayload?.summary?.source_file || 'assembly').replace(/\.(scene|mctool)$/i, '');
    try {
      await exportManualPagesToPng(lastManualPages, `${baseName}_组装说明书`, 2.0);
      showToast(`已导出 ${lastManualPages.length} 页高清 PNG`);
    } catch (err) {
      showToast(`导出说明书 PNG 失败: ${err.message}`, 3800);
    } finally {
      btnExportManualPng.disabled = false;
    }
  });
}
if (btnPrintManual) {
  btnPrintManual.addEventListener('click', () => {
    if (!lastManualPages.length || !printMountEl) return;
    printMountEl.innerHTML = lastManualPages.join('');
    setTimeout(() => window.print(), 60);
  });
}
if (manualModalEl) {
  manualModalEl.addEventListener('click', (e) => {
    if (e.target === manualModalEl) manualModalEl.classList.add('hidden');
  });
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (guideVideoModalEl && !guideVideoModalEl.classList.contains('hidden')) {
      closeGuideVideoModal();
      return;
    }
    if (manualModalEl && !manualModalEl.classList.contains('hidden')) {
      manualModalEl.classList.add('hidden');
    }
  }
});

if (btnPreviewMode) btnPreviewMode.addEventListener('click', togglePreviewMode);
if (mBtnPreviewMode) mBtnPreviewMode.addEventListener('click', () => { closeSheet(mobileMenuSheetEl); togglePreviewMode(); });
if (btnExitPreviewMode) btnExitPreviewMode.addEventListener('click', exitPreviewMode);
if (btnStepPrev) btnStepPrev.addEventListener('click', () => { stopPreviewPlayback(); gotoPreviewStep(previewStepIdx - 1); });
if (btnStepNext) btnStepNext.addEventListener('click', () => { stopPreviewPlayback(); gotoPreviewStep(previewStepIdx + 1); });
if (previewStepSliderEl) {
  previewStepSliderEl.addEventListener('input', () => {
    stopPreviewPlayback();
    gotoPreviewStep(Number(previewStepSliderEl.value));
  });
}
if (chkUpcomingWireframeEl) {
  chkUpcomingWireframeEl.addEventListener('change', () => {
    previewShowUpcomingWireframe = chkUpcomingWireframeEl.checked;
    updateProfileMaterials();
  });
}
if (btnStepPlay) {
  btnStepPlay.addEventListener('click', () => {
    if (previewAnimMode === 'playing' || previewAnimMode === 'single') {
      stopPreviewPlayback(true);
      return;
    }
    if (!assemblyPlan || assemblyPlan.steps.length === 0) return;
    startMultiStepAnimation();
  });
}
if (btnStepReplay) {
  btnStepReplay.addEventListener('click', () => {
    replayCurrentStepAnimation();
  });
}
if (btnExportAnimVideo) {
  btnExportAnimVideo.addEventListener('click', () => {
    startVideoRecording();
  });
}
if (previewExplodeSliderEl) {
  previewExplodeSliderEl.addEventListener('input', () => {
    applyExplodeFactor(Number(previewExplodeSliderEl.value) / 100);
  });
  previewExplodeSliderEl.addEventListener('dblclick', () => {
    applyExplodeFactor(0);
  });
}
if (previewExplodeValueEl) {
  previewExplodeValueEl.addEventListener('click', () => {
    applyExplodeFactor(0);
  });
}
if (btnExportExplodedPng) {
  btnExportExplodedPng.addEventListener('click', () => {
    exportExplodedPng();
  });
}
if (btnExportExplodedGif) {
  btnExportExplodedGif.addEventListener('click', () => {
    exportExplodedGif();
  });
}
if (previewBarEl) {
  previewBarEl.querySelectorAll('[data-preview-submode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setPreviewSubMode(btn.dataset.previewSubmode);
    });
  });
  previewBarEl.querySelectorAll('[data-anim-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (previewAnimMode === 'recording') return;
      previewAnimSpeed = Number(btn.dataset.animSpeed) || 1;
      previewBarEl.querySelectorAll('[data-anim-speed]').forEach((b) => b.classList.toggle('active', b === btn));
      if (previewAnimMode === 'playing') startMultiStepAnimation();
    });
  });
  previewBarEl.querySelectorAll('[data-anim-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (previewAnimMode === 'recording') return;
      previewCameraMode = btn.dataset.animCam === 'fixed' ? 'fixed' : 'auto';
      previewBarEl.querySelectorAll('[data-anim-cam]').forEach((b) => b.classList.toggle('active', b === btn));
      if (previewCameraMode === 'fixed') previewCamAnim = null;
    });
  });
}

/* ============================================================================
   自动标注：非阻塞实时 3D 预览、多成品分选、显性一键撤销与无解死角高亮
   ============================================================================ */
let autoAnnState = {
  open: false,
  mode: 'fill_empty',
  isolateActiveAssembly: true,
  beforeSnapshot: null,
  beforeAnnotations: {},
  result: null,
  activeAsmId: null,
  selectedByAsm: {},
};
let autoAnnotateUndoEntry = null; // { snapBefore, expectedUndoLen, count }

function isAutoAnnotateSpotlightActive() {
  return Boolean(
    autoAnnState.open &&
    autoAnnState.isolateActiveAssembly &&
    (autoAnnState.result?.assemblies?.length || 0) > 1
  );
}

function applyAutoAnnotateSpotlight({ syncProfiles = true, skipFallbackUpdate = false } = {}) {
  const active = isAutoAnnotateSpotlightActive();
  const assemblies = autoAnnState.result?.assemblies || [];
  const activeAsm = active
    ? (assemblies.find((a) => a.assembly_id === autoAnnState.activeAsmId) || assemblies[0])
    : null;
  const activeProfileIds = activeAsm ? new Set((activeAsm.profile_ids || []).map(String)) : null;
  const activeJointIds = activeAsm ? new Set((activeAsm.joint_ids || []).map(String)) : null;

  // Toggle visibility of joint dots, outer arrows, screws & whistle markers per assembly
  for (const grp of [jointsGroup, annotationsGroup]) {
    for (const child of grp.children) {
      if (child.userData?.jointId !== undefined) {
        child.visible = activeJointIds ? activeJointIds.has(String(child.userData.jointId)) : true;
      }
    }
  }

  if (!syncProfiles) return;

  if (active && activeProfileIds) {
    for (const m of profileMeshes) {
      const isCur = activeProfileIds.has(String(m.userData.id));
      m.visible = true;
      m.material.visible = true;
      m.material.color.setHex(COLORS.profileDefault);
      m.material.transparent = !isCur;
      m.material.opacity = isCur ? 1.0 : 0.12;
      m.material.depthWrite = isCur;
      m.material.needsUpdate = true;
      m.children.forEach((child, idx) => {
        if (child.userData?.isSlotStrips) {
          child.visible = true;
          const seenMats = new Set();
          child.children.forEach((strip) => {
            if (strip.material && !seenMats.has(strip.material)) {
              seenMats.add(strip.material);
              strip.material.transparent = true;
              strip.material.opacity = isCur ? 0.92 : 0.08;
              strip.material.depthWrite = isCur;
            }
          });
        } else if (child.material) {
          child.visible = true;
          if (idx === 0 && child.material.color) {
            child.material.color.setHex(COLORS.edgeDefault);
          }
          child.material.transparent = true;
          child.material.opacity = isCur ? 0.95 : 0.16;
        }
      });
    }
  } else if (!skipFallbackUpdate) {
    // Full clean restore respecting original xrayEnabled & selection colors
    updateProfileMaterials();
  }
}

function clearAutoAnnotateUndoEntry() {
  autoAnnotateUndoEntry = null;
  if (btnUndoAutoAnnotate) {
    btnUndoAutoAnnotate.classList.add('hidden');
    btnUndoAutoAnnotate.textContent = '撤销本次自动标注';
  }
}

function clearAutoAnnotateOnModelChange() {
  if (autoAnnState.open) {
    autoAnnState.open = false;
    if (autoAnnotatePanelEl) autoAnnotatePanelEl.classList.add('hidden');
    if (btnAutoAnnotate) btnAutoAnnotate.classList.remove('active');
  }
  autoAnnState = {
    open: false,
    mode: 'fill_empty',
    isolateActiveAssembly: true,
    beforeSnapshot: null,
    beforeAnnotations: {},
    result: null,
    activeAsmId: null,
    selectedByAsm: {},
  };
  applyAutoAnnotateSpotlight({ syncProfiles: true });
  clearAutoAnnotateUndoEntry();
}

function countAnnotationChanges(prevMap, nextMap) {
  const keys = new Set([...Object.keys(prevMap || {}), ...Object.keys(nextMap || {})]);
  let diff = 0;
  for (const k of keys) {
    if (JSON.stringify(prevMap?.[k] ?? null) !== JSON.stringify(nextMap?.[k] ?? null)) diff += 1;
  }
  return diff;
}

function getSelectedSolutionForAsm(asm) {
  if (!asm?.solutions?.length) return null;
  const pickId = autoAnnState.selectedByAsm[asm.assembly_id] || asm.recommended_solution_id;
  return asm.solutions.find((s) => s.id === pickId) || asm.solutions[0];
}

function buildMergedAutoAnnotations() {
  const merged = JSON.parse(JSON.stringify(autoAnnState.beforeAnnotations || {}));
  const assemblies = autoAnnState.result?.assemblies || [];
  if (autoAnnState.mode === 'overwrite_all') {
    for (const k of Object.keys(merged)) delete merged[k];
  }
  for (const asm of assemblies) {
    const sol = getSelectedSolutionForAsm(asm);
    if (!sol) continue;
    // Clear previous entries inside this assembly before applying selected solution in overwrite_all
    if (autoAnnState.mode === 'overwrite_all') {
      for (const jid of asm.joint_ids || []) delete merged[jid];
    }
    for (const [jid, ann] of Object.entries(sol.assignments || {})) {
      merged[jid] = JSON.parse(JSON.stringify(ann));
    }
  }
  return merged;
}

function applyAutoAnnotateLivePreview() {
  if (!autoAnnState.open || !currentPayload) return;
  annotations = buildMergedAutoAnnotations();
  refreshCompiled();
}

function focusOnAssemblyProfiles(profileIds) {
  if (!Array.isArray(profileIds) || !profileIds.length) return;
  const idSet = new Set(profileIds.map(String));
  const box = new THREE.Box3();
  let count = 0;
  for (const m of profileMeshes) {
    if (!idSet.has(String(m.userData.id))) continue;
    const p = m.userData.data;
    if (!p) continue;
    const halfSec = Math.max(Number(p.width_mm) || 0, Number(p.height_mm) || 0, Number(p.series) || 40) * 0.55;
    box.expandByPoint(new THREE.Vector3(p.start_xyz[0] - halfSec, p.start_xyz[1] - halfSec, p.start_xyz[2] - halfSec));
    box.expandByPoint(new THREE.Vector3(p.start_xyz[0] + halfSec, p.start_xyz[1] + halfSec, p.start_xyz[2] + halfSec));
    box.expandByPoint(new THREE.Vector3(p.end_xyz[0] - halfSec, p.end_xyz[1] - halfSec, p.end_xyz[2] - halfSec));
    box.expandByPoint(new THREE.Vector3(p.end_xyz[0] + halfSec, p.end_xyz[1] + halfSec, p.end_xyz[2] + halfSec));
    count += 1;
  }
  if (!count) return;
  const viewDir = DEFAULT_ISO_VIEW_DIR.clone();
  const prevNear = camera.near;
  const prevFar = camera.far;
  const fit = fitCameraToBox3(camera, box, viewDir, 0.72);
  if (fit) {
    controls.target.copy(fit.target);
    camera.position.copy(fit.position);
    camera.near = Math.min(prevNear, camera.near);
    camera.far = Math.max(prevFar, camera.far);
    camera.updateProjectionMatrix();
    controls.update();
  }
}

function runAutoAnnotateSolve(mode) {
  if (!currentPayload) return;
  autoAnnState.mode = mode === 'overwrite_all' ? 'overwrite_all' : 'fill_empty';
  const result = solveAutoAnnotations(
    { model: currentPayload.model, joints: currentPayload.joints || [] },
    autoAnnState.beforeAnnotations,
    { mode: autoAnnState.mode, maxIterations: 3 }
  );
  autoAnnState.result = result;
  autoAnnState.selectedByAsm = {};
  for (const asm of result.assemblies || []) {
    autoAnnState.selectedByAsm[asm.assembly_id] = asm.recommended_solution_id || asm.solutions?.[0]?.id || null;
  }
  if (!result.assemblies.some((a) => a.assembly_id === autoAnnState.activeAsmId)) {
    autoAnnState.activeAsmId = result.assemblies?.[0]?.assembly_id || null;
  }
  renderAutoAnnotatePanel();
  applyAutoAnnotateLivePreview();
  applyAutoAnnotateSpotlight({ syncProfiles: true });
}

function renderAutoAnnotatePanel() {
  if (!autoAnnotateBodyEl || !autoAnnState.result) return;
  const assemblies = autoAnnState.result.assemblies || [];
  const activeAsm = assemblies.find((a) => a.assembly_id === autoAnnState.activeAsmId) || assemblies[0];
  const isMultiAsm = assemblies.length > 1;

  // Aggregated summary across currently selected solution of each assembly
  let totConflicts = 0;
  let totCompileConflicts = 0;
  let totA = 0, totB = 0, totC1 = 0, totC2 = 0, totUnres = 0;
  for (const asm of assemblies) {
    const sol = getSelectedSolutionForAsm(asm);
    if (!sol) continue;
    totConflicts += Number(sol.conflict_count || 0);
    totCompileConflicts += Number(sol.compile_conflicts || 0);
    totA += Number(sol.counts?.A || 0);
    totB += Number(sol.counts?.B || 0);
    totC1 += Number(sol.counts?.C1 || 0);
    totC2 += Number(sol.counts?.C2 || 0);
    totUnres += Number(sol.unresolved_joint_ids?.length || 0);
  }

  const modeHtml = `<div class="auto-ann-mode-seg" role="group" aria-label="自动标注模式">
    <button type="button" class="auto-ann-mode-btn${autoAnnState.mode === 'fill_empty' ? ' active' : ''}" data-aa-mode="fill_empty">仅补全未标注</button>
    <button type="button" class="auto-ann-mode-btn${autoAnnState.mode === 'overwrite_all' ? ' active' : ''}" data-aa-mode="overwrite_all">清空并全量重标</button>
  </div>`;

  const sumBadgeCls = totConflicts === 0 ? 'ok' : 'warn';
  const sumBadgeTxt = totConflicts === 0
    ? '0 冲突'
    : (totCompileConflicts > 0 ? `${totConflicts} 冲突（孔距/编译 ${totCompileConflicts}）` : `${totConflicts} 冲突`);
  const summaryHtml = `<div class="auto-ann-summary">
    <div class="auto-ann-summary-top">
      <span class="auto-ann-pill ${sumBadgeCls}">${escHtml(sumBadgeTxt)}</span>
      <button type="button" class="auto-ann-reset-btn" data-aa-reset-rec="1">全部恢复推荐最优</button>
    </div>
    <div class="auto-ann-summary-counts">
      <span><i class="auto-ann-dot a"></i>A ${escHtml(totA)}</span>
      <span><i class="auto-ann-dot b"></i>B ${escHtml(totB)}</span>
      <span><i class="auto-ann-dot c"></i>C1 ${escHtml(totC1)} · C2 ${escHtml(totC2)}</span>
      ${totUnres > 0 ? `<span style="color:#f87171;font-weight:700">未解 ${escHtml(totUnres)}</span>` : ''}
    </div>
  </div>`;

  const asmTabsHtml = isMultiAsm
    ? `<div class="auto-ann-asm-row">
        <div class="auto-ann-asm-tabs" role="tablist" aria-label="选择独立成品">
          ${assemblies
            .map((asm) => {
              const isAct = asm.assembly_id === activeAsm?.assembly_id;
              const shortName = String(asm.assembly_name || asm.assembly_id).replace(/（.*）/, '');
              return `<button type="button" class="auto-ann-asm-tab${isAct ? ' active' : ''}" data-aa-asm="${escHtml(asm.assembly_id)}" title="${escHtml(asm.assembly_name)}（点击切换并聚焦 3D）">${escHtml(shortName)}</button>`;
            })
            .join('')}
        </div>
        <label class="auto-ann-isolate-toggle" title="仅高亮显示当前所选成品，将其余成品淡化为半透明参照">
          <input type="checkbox" class="bom-check" data-aa-isolate="1" ${autoAnnState.isolateActiveAssembly ? 'checked' : ''} />
          <span>淡化其他成品</span>
        </label>
      </div>`
    : '';

  const curSol = activeAsm ? getSelectedSolutionForAsm(activeAsm) : null;
  const cardsHtml = (activeAsm?.solutions || [])
    .map((sol) => {
      const isAct = sol.id === curSol?.id;
      const isRec = sol.id === activeAsm.recommended_solution_id;
      const axisLabel = sol.recommended_axis === 'Z' ? '前中后' : '左中右';
      const badgeCls = sol.conflict_count === 0 ? 'ok' : 'warn';
      const badgeTxt = sol.conflict_count === 0 ? '0 冲突' : `${sol.conflict_count} 冲突`;
      return `<button type="button" class="auto-ann-card${isAct ? ' active' : ''}" data-aa-sol="${escHtml(sol.id)}">
        <div class="auto-ann-card-head">
          <span class="auto-ann-card-title">
            <span>${escHtml(sol.label)}</span>
            ${isRec ? '<span class="auto-ann-pill rec">推荐</span>' : ''}
          </span>
          <span class="auto-ann-pill ${badgeCls}">${escHtml(badgeTxt)}</span>
        </div>
        <div class="auto-ann-card-counts">
          <span><i class="auto-ann-dot a"></i>A ${escHtml(sol.counts?.A ?? 0)}</span>
          <span><i class="auto-ann-dot b"></i>B ${escHtml(sol.counts?.B ?? 0)}</span>
          <span><i class="auto-ann-dot c"></i>C1 ${escHtml(sol.counts?.C1 ?? 0)}</span>
          <span><i class="auto-ann-dot c"></i>C2 ${escHtml(sol.counts?.C2 ?? 0)}</span>
        </div>
        <div class="auto-ann-card-meta">件号 ${escHtml(sol.unique_part_types ?? 0)} 种 · 对称 ${escHtml(Math.round((sol.symmetry_score ?? 0) * 100))}% · 方向 ${escHtml(axisLabel)}${sol.compile_conflicts > 0 ? ` · 孔距/编译 ${escHtml(sol.compile_conflicts)}` : ''}</div>
        <div class="auto-ann-card-desc">${escHtml(sol.description || '')}</div>
      </button>`;
    })
    .join('');

  const deadEnds = curSol?.unresolved_joint_ids || [];
  const deadEndHtml = deadEnds.length > 0
    ? `<div class="auto-ann-deadend">
        <div class="auto-ann-deadend-title">⚠ 发现 ${escHtml(deadEnds.length)} 处无解死角（点击定位人工处理）</div>
        ${deadEnds
          .map(
            (item) => `<button type="button" class="auto-ann-deadend-item" data-aa-focus-joint="${escHtml(item.joint_id)}"><strong>${escHtml(item.joint_id)}</strong>：${escHtml(item.reason)}</button>`
          )
          .join('')}
      </div>`
    : '';

  autoAnnotateBodyEl.innerHTML = `${modeHtml}${summaryHtml}${asmTabsHtml}<div class="auto-ann-cards">${cardsHtml}</div>${deadEndHtml}`;

  autoAnnotateBodyEl.querySelectorAll('[data-aa-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.aaMode;
      if (nextMode === autoAnnState.mode) return;
      runAutoAnnotateSolve(nextMode);
    });
  });

  const resetRecBtn = autoAnnotateBodyEl.querySelector('[data-aa-reset-rec]');
  if (resetRecBtn) {
    resetRecBtn.addEventListener('click', () => {
      for (const asm of autoAnnState.result?.assemblies || []) {
        autoAnnState.selectedByAsm[asm.assembly_id] = asm.recommended_solution_id || asm.solutions?.[0]?.id || null;
      }
      renderAutoAnnotatePanel();
      applyAutoAnnotateLivePreview();
      showToast('已全部恢复推荐最优方案');
    });
  }

  autoAnnotateBodyEl.querySelectorAll('[data-aa-asm]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const asmId = btn.dataset.aaAsm;
      autoAnnState.activeAsmId = asmId;
      renderAutoAnnotatePanel();
      applyAutoAnnotateSpotlight({ syncProfiles: true });
      const targetAsm = (autoAnnState.result?.assemblies || []).find((a) => a.assembly_id === asmId);
      if (targetAsm) focusOnAssemblyProfiles(targetAsm.profile_ids);
    });
  });

  const isolateChk = autoAnnotateBodyEl.querySelector('[data-aa-isolate]');
  if (isolateChk) {
    isolateChk.addEventListener('change', () => {
      autoAnnState.isolateActiveAssembly = Boolean(isolateChk.checked);
      applyAutoAnnotateSpotlight({ syncProfiles: true });
    });
  }

  autoAnnotateBodyEl.querySelectorAll('[data-aa-sol]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activeAsm) return;
      autoAnnState.selectedByAsm[activeAsm.assembly_id] = btn.dataset.aaSol;
      renderAutoAnnotatePanel();
      applyAutoAnnotateLivePreview();
    });
  });

  autoAnnotateBodyEl.querySelectorAll('[data-aa-focus-joint]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const jid = btn.dataset.aaFocusJoint;
      const jObj = (currentPayload?.joints || []).find((x) => x.joint_id === jid);
      if (!jObj) return;
      selectedProfileId = null;
      selectedJointIds = new Set([jid]);
      jointsVisible = true;
      jointsGroup.visible = true;
      annotationsGroup.visible = true;
      updateToggleButtons();
      rebuildJointAndAnnotationVisuals();
      if (Array.isArray(jObj.contact_point_xyz)) focusOnPoint(jObj.contact_point_xyz);
      showToast(`已定位死角节点 ${jid}`);
    });
  });
}

function openAutoAnnotatePanel() {
  if (!currentPayload) {
    showToast('请先打开 .scene 或 .mctool 文件');
    return;
  }
  if (autoAnnState.open) {
    cancelAutoAnnotatePanel();
    return;
  }
  if (previewMode) exitPreviewMode();
  if (assemblyMode) exitAssemblyMode();
  if (!jointsVisible) {
    jointsVisible = true;
    jointsGroup.visible = true;
    annotationsGroup.visible = true;
    updateToggleButtons();
  }
  autoAnnState.open = true;
  autoAnnState.beforeSnapshot = snapshotState();
  autoAnnState.beforeAnnotations = JSON.parse(JSON.stringify(annotations || {}));
  autoAnnState.activeAsmId = null;
  if (autoAnnotatePanelEl) autoAnnotatePanelEl.classList.remove('hidden');
  if (btnAutoAnnotate) btnAutoAnnotate.classList.add('active');
  runAutoAnnotateSolve('fill_empty');
  applyAutoAnnotateSpotlight({ syncProfiles: true });
  const initAsms = autoAnnState.result?.assemblies || [];
  if (initAsms.length > 1) {
    const activeAsm = initAsms.find((a) => a.assembly_id === autoAnnState.activeAsmId) || initAsms[0];
    if (activeAsm?.profile_ids?.length) focusOnAssemblyProfiles(activeAsm.profile_ids);
  }
}

function cancelAutoAnnotatePanel({ silent = false } = {}) {
  if (!autoAnnState.open) return;
  const snap = autoAnnState.beforeSnapshot;
  autoAnnState.open = false;
  if (autoAnnotatePanelEl) autoAnnotatePanelEl.classList.add('hidden');
  if (btnAutoAnnotate) btnAutoAnnotate.classList.remove('active');
  autoAnnState.beforeSnapshot = null;
  autoAnnState.beforeAnnotations = {};
  autoAnnState.result = null;
  autoAnnState.selectedByAsm = {};
  if (snap) restoreSnapshot(snap);
  applyAutoAnnotateSpotlight({ syncProfiles: true });
  if (!silent) showToast('已取消自动标注，恢复原状态');
}

function applyAutoAnnotatePanel() {
  if (!autoAnnState.open || !currentPayload) return;
  const beforeSnap = autoAnnState.beforeSnapshot;
  const beforeAnns = autoAnnState.beforeAnnotations || {};
  const merged = buildMergedAutoAnnotations();
  const changedCount = countAnnotationChanges(beforeAnns, merged);

  autoAnnState.open = false;
  if (autoAnnotatePanelEl) autoAnnotatePanelEl.classList.add('hidden');
  if (btnAutoAnnotate) btnAutoAnnotate.classList.remove('active');
  autoAnnState.beforeSnapshot = null;
  autoAnnState.beforeAnnotations = {};
  autoAnnState.result = null;
  autoAnnState.selectedByAsm = {};

  if (changedCount === 0) {
    if (beforeSnap) restoreSnapshot(beforeSnap);
    applyAutoAnnotateSpotlight({ syncProfiles: true });
    showToast('当前标注无需变更');
    return;
  }

  // Push single atomic undo step so Ctrl+Z or the explicit undo button reverts the entire batch
  undoStack.push(beforeSnap);
  if (undoStack.length > 60) undoStack.shift();
  redoStack = [];
  annotations = merged;
  autoAnnotateUndoEntry = {
    snapBefore: beforeSnap,
    expectedUndoLen: undoStack.length,
    count: changedCount,
  };
  if (btnUndoAutoAnnotate) {
    btnUndoAutoAnnotate.textContent = `撤销本次自动标注（${changedCount} 处）`;
    btnUndoAutoAnnotate.classList.remove('hidden');
  }
  updateUndoButtons();
  refreshCompiled();
  applyAutoAnnotateSpotlight({ syncProfiles: true });
  const finalConflicts = compileResult?.stats?.conflict_count ?? 0;
  showToast(`已应用自动标注（${changedCount} 处变更，编译冲突 ${finalConflicts} 处，可点撤销或按 Ctrl+Z）`, 4000);
}

function undoLastAutoAnnotate() {
  if (!autoAnnotateUndoEntry) return;
  const { snapBefore, expectedUndoLen } = autoAnnotateUndoEntry;
  if (autoAnnState.open) cancelAutoAnnotatePanel({ silent: true });
  if (undoStack.length === expectedUndoLen && undoStack[undoStack.length - 1] === snapBefore) {
    undoStack.pop();
  }
  redoStack = [];
  clearAutoAnnotateUndoEntry();
  restoreSnapshot(snapBefore);
  showToast('已撤销本次自动标注');
}

if (btnAutoAnnotate) btnAutoAnnotate.addEventListener('click', openAutoAnnotatePanel);
if (btnCloseAutoAnnotate) btnCloseAutoAnnotate.addEventListener('click', () => cancelAutoAnnotatePanel());
if (btnCancelAutoAnnotate) btnCancelAutoAnnotate.addEventListener('click', () => cancelAutoAnnotatePanel());
if (btnApplyAutoAnnotate) btnApplyAutoAnnotate.addEventListener('click', applyAutoAnnotatePanel);
if (btnUndoAutoAnnotate) btnUndoAutoAnnotate.addEventListener('click', undoLastAutoAnnotate);

init().catch((err) => {
  statusTextEl.textContent = `初始化失败: ${err.message}`;
});

// Register Service Worker for PWA install & offline usage
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
