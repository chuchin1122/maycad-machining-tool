/**
 * Zero-dependency pure JS container module for `.mctool` single-file project bundles.
 * Packs raw `.scene` text (byte-lossless incl. UTF-8 BOM & LF/CRLF preservation)
 * together with the complete project payload, integrity hash, and geometry fingerprint.
 * No DOM dependencies — works identically in browser and Node.js.
 */

export const MCTOOL_FORMAT = 'mctool';
export const MCTOOL_FORMAT_VERSION = 1;
export const MCTOOL_APP_VERSION = 'v2.0.0-beta.10';

const UTF8_BOM_BYTES = new Uint8Array([0xef, 0xbb, 0xbf]);

function deepClone(obj) {
  return obj === undefined ? undefined : JSON.parse(JSON.stringify(obj));
}

function roundNum(v, digits = 2) {
  const f = 10 ** digits;
  const r = Math.round(Number(v || 0) * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

function fmtVec(vec, digits = 2) {
  if (!Array.isArray(vec) || vec.length !== 3) return '0,0,0';
  return `${roundNum(vec[0], digits)},${roundNum(vec[1], digits)},${roundNum(vec[2], digits)}`;
}

/**
 * Detect whether raw bytes start with UTF-8 BOM (0xEF 0xBB 0xBF).
 */
export function hasUtf8Bom(input) {
  const bytes = input instanceof Uint8Array
    ? input
    : (input instanceof ArrayBuffer ? new Uint8Array(input) : null);
  if (!bytes || bytes.length < 3) return false;
  return bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
}

/**
 * Decode raw `.scene` bytes WITHOUT trimming or normalizing LF/CRLF.
 * Strips leading BOM only from `content` while recording `has_bom: true`
 * so `encodeSceneBytes(content, has_bom)` reproduces the exact original bytes.
 */
export function decodeSceneBytes(input) {
  const bytes = input instanceof Uint8Array
    ? input
    : new Uint8Array(input);
  const bom = hasUtf8Bom(bytes);
  const slice = bom ? bytes.subarray(3) : bytes;
  const content = new TextDecoder('utf-8', { fatal: false, ignoreBOM: true }).decode(slice);
  return { content, has_bom: bom };
}

/**
 * Re-encode `.scene` text to exact UTF-8 bytes, restoring UTF-8 BOM when `hasBom === true`.
 */
export function encodeSceneBytes(content, hasBom = false) {
  const body = new TextEncoder().encode(String(content ?? ''));
  if (!hasBom) return body;
  const out = new Uint8Array(UTF8_BOM_BYTES.length + body.length);
  out.set(UTF8_BOM_BYTES, 0);
  out.set(body, UTF8_BOM_BYTES.length);
  return out;
}

/**
 * Fast synchronous deterministic 64-bit integrity hash (two independent FNV-1a lanes).
 * Returns 16 lowercase hex chars prefixed with `fnv64:`.
 */
export function computeContentHash(text) {
  const s = String(text ?? '');
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x01000193 >>> 0;
  const bytes = new TextEncoder().encode(s);
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (b + (i & 0xff)) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `fnv64:${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function stripKnownProjectExtensions(name) {
  let base = String(name || '').trim();
  if (!base) return 'project';
  // Iteratively strip any stacked suffixes like `.scene.mctool`, `.mctool.mctool`, `.json`
  let prev;
  do {
    prev = base;
    base = base
      .replace(/\.mctool$/i, '')
      .replace(/\.(?:project\.)?json$/i, '')
      .replace(/\.scene$/i, '');
  } while (base !== prev);
  base = base.replace(/[\\/:*?"<>|]+/g, '_').trim();
  return base || 'project';
}

export function deriveMctoolFilename(name) {
  const base = stripKnownProjectExtensions(name);
  return `${base}.mctool`;
}

export function deriveSceneFilename(name) {
  const base = stripKnownProjectExtensions(name);
  return `${base}.scene`;
}

/**
 * Build per-profile geometry fingerprint:
 *   `<profile_id>: "<length_mm>|<w>|<h>|<start_xyz>|<end_xyz>|<rot_sig>"`
 */
export function computeGeometryFingerprint(model) {
  const fp = {};
  for (const p of model?.profiles || []) {
    const pid = String(p.id);
    const len = roundNum(p.length_mm, 2);
    const w = roundNum(p.section_w, 2);
    const h = roundNum(p.section_h, 2);
    const start = fmtVec(p.start_xyz, 2);
    const end = fmtVec(p.end_xyz, 2);
    const rotSig = `${fmtVec(p.axis_x, 3)}/${fmtVec(p.axis_z, 3)}`;
    fp[pid] = `${len}|${w}|${h}|${start}|${end}|${rotSig}`;
  }
  return fp;
}

/**
 * Compare two geometry fingerprints and return sorted profile_id buckets.
 */
export function diffGeometryFingerprints(oldFp = {}, newFp = {}) {
  const oldKeys = Object.keys(oldFp || {});
  const newKeys = Object.keys(newFp || {});
  const oldSet = new Set(oldKeys);
  const newSet = new Set(newKeys);

  const added = [];
  const removed = [];
  const changed = [];
  const unchanged = [];

  for (const id of newKeys) {
    if (!oldSet.has(id)) {
      added.push(id);
    } else if (oldFp[id] !== newFp[id]) {
      changed.push(id);
    } else {
      unchanged.push(id);
    }
  }
  for (const id of oldKeys) {
    if (!newSet.has(id)) {
      removed.push(id);
    }
  }

  const cmp = (a, b) => a.localeCompare(b, undefined, { numeric: true });
  added.sort(cmp);
  removed.sort(cmp);
  changed.sort(cmp);
  unchanged.sort(cmp);

  return { added, removed, changed, unchanged };
}

/**
 * Strip sensitive commercial/order fields for safe external sharing while preserving
 * all technical machining & assembly data (profile_name_overrides, annotations,
 * manual_holes, assembly_overrides).
 */
export function buildSanitizedProjectPayload(project) {
  const cloned = deepClone(project || {});
  const meta = cloned.order_meta && typeof cloned.order_meta === 'object' ? cloned.order_meta : {};
  cloned.order_meta = {
    ...meta,
    customer_name: '',
    order_date: '',
  };
  const bom = cloned.bom_extras && typeof cloned.bom_extras === 'object' ? cloned.bom_extras : {};
  cloned.bom_extras = {
    ...bom,
    spare_overrides: {},
    derived_overrides: {},
    custom_items: [],
    extra_items: [],
  };
  return cloned;
}

/**
 * Construct a complete `.mctool` bundle object.
 */
export function buildMctoolBundle({
  appVersion = MCTOOL_APP_VERSION,
  sceneFileName,
  sceneContent,
  hasBom = false,
  model = null,
  geometryFingerprint = null,
  project,
  sanitize = false,
  savedAt = null,
}) {
  if (typeof sceneContent !== 'string' || sceneContent.length === 0) {
    throw new Error('无法导出 .mctool：缺少原始 .scene 内容');
  }
  const cleanSceneName = deriveSceneFilename(sceneFileName || project?.source_file || 'frame.scene');
  const finalProject = sanitize ? buildSanitizedProjectPayload(project) : deepClone(project || {});
  finalProject.source_file = cleanSceneName;
  const fp = geometryFingerprint || (model ? computeGeometryFingerprint(model) : {});

  const bundle = {
    format: MCTOOL_FORMAT,
    format_version: MCTOOL_FORMAT_VERSION,
    app_version: String(appVersion || MCTOOL_APP_VERSION),
    saved_at: sanitize ? '' : (savedAt || new Date().toISOString()),
    scene: {
      file_name: cleanSceneName,
      content: sceneContent,
      has_bom: Boolean(hasBom),
      content_hash: computeContentHash(sceneContent),
      geometry_fingerprint: fp,
    },
    project: finalProject,
  };
  return bundle;
}

export function serializeMctoolBundle(bundle) {
  return JSON.stringify(bundle);
}

/**
 * Strictly parse and validate a `.mctool` JSON text string.
 * Rejects malformed JSON, wrong format, newer format_version, empty scene.content,
 * or corrupted content_hash.
 */
export function parseMctoolText(rawText) {
  let obj;
  try {
    obj = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`.mctool 文件不是有效的 JSON：${err.message}`);
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('.mctool 文件顶层结构无效');
  }
  if (obj.format !== MCTOOL_FORMAT) {
    throw new Error(`不是有效的 .mctool 工程文件（format="${obj.format ?? ''}"）`);
  }
  const ver = Number(obj.format_version);
  if (!Number.isInteger(ver) || ver < 1) {
    throw new Error(`.mctool 格式版本无效（format_version=${obj.format_version}）`);
  }
  if (ver > MCTOOL_FORMAT_VERSION) {
    throw new Error(`此 .mctool 格式版本 (v${ver}) 高于当前应用支持版本 (v${MCTOOL_FORMAT_VERSION})，请刷新到最新版后再打开`);
  }
  const scene = obj.scene;
  if (!scene || typeof scene !== 'object') {
    throw new Error('.mctool 缺少 scene 字段');
  }
  if (typeof scene.content !== 'string' || scene.content.length === 0) {
    throw new Error('.mctool 缺少有效的原始 .scene 内容');
  }
  if (scene.content_hash) {
    const actualHash = computeContentHash(scene.content);
    if (actualHash !== scene.content_hash) {
      throw new Error(`.mctool 内容校验失败（文件可能已损坏或被截断：期望 ${scene.content_hash}，实际 ${actualHash}）`);
    }
  }
  if (!obj.project || typeof obj.project !== 'object') {
    throw new Error('.mctool 缺少 project 字段');
  }
  return obj;
}

/**
 * Backward-compatible raw `.scene` text extractor for recent-file cache entries.
 * Never trims or normalizes LF/CRLF. Supports legacy field aliases from pre-beta.6 caches.
 */
export function extractRawSceneFromCacheEntry(entry) {
  if (!entry || typeof entry !== 'object') {
    return { rawSceneText: '', rawSceneHasBom: false, rawSceneFileName: '' };
  }
  const candidates = [
    entry.rawSceneText,
    entry.raw_scene_text,
    entry.sceneContent,
    entry.scene_content,
    entry.sceneText,
    entry.xml,
    entry.content,
    entry.text,
  ];
  let rawSceneText = '';
  for (const c of candidates) {
    if (typeof c === 'string' && c.length > 0) {
      rawSceneText = c;
      break;
    }
  }
  const hasBom = Boolean(entry.rawSceneHasBom ?? entry.has_bom ?? entry.hasBom);
  const fileName = String(entry.rawSceneFileName || entry.sceneFileName || entry.scene_file_name || entry.filename || '');
  return { rawSceneText, rawSceneHasBom: hasBom, rawSceneFileName: fileName };
}

/**
 * Quick detection helper for JSON text that represents a `.mctool` bundle.
 */
export function isMctoolText(rawText) {
  const s = String(rawText || '').trimStart();
  if (!s.startsWith('{')) return false;
  try {
    const obj = JSON.parse(s);
    return Boolean(obj && typeof obj === 'object' && obj.format === MCTOOL_FORMAT);
  } catch {
    return false;
  }
}

/**
 * Smart annotation & override migration when replacing the source `.scene` after MayCAD edits.
 * - Annotations whose joint exists in new model AND both src/dst are unchanged -> kept directly
 * - Annotations whose joint exists in new model BUT src or dst changed -> kept & flagged for review
 * - Annotations whose joint no longer exists -> removed & counted
 * - Manual holes on removed profiles -> removed; on changed profiles -> kept & flagged for review
 * - assembly_overrides.profile_step_map entries for removed profiles -> cleaned up
 */
export function migrateProjectOnSceneUpdate({
  oldFingerprint = {},
  newFingerprint = {},
  newJoints = [],
  newProfiles = [],
  project = {},
}) {
  const diff = diffGeometryFingerprints(oldFingerprint, newFingerprint);
  const changedSet = new Set(diff.changed);
  const newProfileSet = new Set((newProfiles || []).map((p) => String(p.id)));
  const newJointById = new Map((newJoints || []).map((j) => [String(j.joint_id), j]));

  const nextAnnotations = {};
  const keptAnnotations = [];
  const reviewAnnotations = [];
  const removedAnnotations = [];

  for (const [jid, ann] of Object.entries(project.annotations || {})) {
    const jObj = newJointById.get(String(jid));
    if (!jObj) {
      removedAnnotations.push(jid);
      continue;
    }
    const srcId = String(jObj.src_profile_id);
    const dstId = String(jObj.dst_profile_id);
    nextAnnotations[jid] = deepClone(ann);
    if (changedSet.has(srcId) || changedSet.has(dstId)) {
      const affectedProfiles = [];
      if (changedSet.has(srcId)) affectedProfiles.push(srcId);
      if (changedSet.has(dstId) && dstId !== srcId) affectedProfiles.push(dstId);
      reviewAnnotations.push({ joint_id: jid, profile_ids: affectedProfiles });
    } else {
      keptAnnotations.push(jid);
    }
  }

  const nextManualHoles = [];
  const keptManualHoles = [];
  const reviewManualHoles = [];
  const removedManualHoles = [];

  for (const mh of project.manual_holes || []) {
    if (!mh || typeof mh !== 'object') continue;
    const pid = String(mh.profile_id || '');
    if (!newProfileSet.has(pid)) {
      removedManualHoles.push(mh.id || pid);
      continue;
    }
    nextManualHoles.push(deepClone(mh));
    if (changedSet.has(pid)) {
      reviewManualHoles.push({ id: mh.id || '', profile_id: pid });
    } else {
      keptManualHoles.push(mh.id || '');
    }
  }

  const prevAsm = project.assembly_overrides && typeof project.assembly_overrides === 'object'
    ? project.assembly_overrides
    : {};
  const nextStepMap = {};
  const removedStepMap = [];
  for (const [pid, stepNum] of Object.entries(prevAsm.profile_step_map || {})) {
    if (newProfileSet.has(String(pid))) {
      nextStepMap[pid] = stepNum;
    } else {
      removedStepMap.push(pid);
    }
  }

  const nextProject = {
    ...deepClone(project),
    annotations: nextAnnotations,
    manual_holes: nextManualHoles,
    assembly_overrides: {
      span_axis_mode: prevAsm.span_axis_mode === 'X' || prevAsm.span_axis_mode === 'Z'
        ? prevAsm.span_axis_mode
        : 'auto',
      profile_step_map: nextStepMap,
      step_titles: deepClone(prevAsm.step_titles || {}),
      step_cameras: deepClone(prevAsm.step_cameras || {}),
    },
  };

  return {
    project: nextProject,
    report: {
      diff,
      keptAnnotations,
      reviewAnnotations,
      removedAnnotations,
      keptManualHoles,
      reviewManualHoles,
      removedManualHoles,
      removedStepMap,
    },
  };
}
