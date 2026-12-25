/**
 * Pure frontend MayCAD .scene (XML + embedded JSON) parser.
 * 1:1 port of backend/parser/scene_parser.py.
 */

const SCHEMA_VERSION = '1.0';
const PROFILE_TEMPLATE_RE = /^1\.(?:0\d|1\d|2\d)\.\d{6}\b/;
const NON_PROFILE_PREFIXES = ['PANL_', 'PROF_FR_', 'SLOTCOVER_', 'CAP', 'HINGE_', 'ACC_', 'CAST'];
const MIN_EXTRUSION_SIDE_MM = 10.0;
const TOL_MM = 0.05;

function roundNum(value, digits = 6) {
  const f = 10 ** digits;
  const r = Math.round(Number(value) * f) / f;
  return r === 0 ? 0.0 : r;
}

function vecLen(v) {
  return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
}

function normalize(v) {
  const len = vecLen(v);
  if (len <= 1e-12) throw new Error(`Cannot normalize near-zero vector: ${v}`);
  return [v[0] / len, v[1] / len, v[2] / len];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function roundVec(v, digits = 6) {
  return [roundNum(v[0], digits), roundNum(v[1], digits), roundNum(v[2], digits)];
}

function stripStrings(obj) {
  if (typeof obj === 'string') return obj.trim();
  if (Array.isArray(obj)) return obj.map(stripStrings);
  if (obj && typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) out[k] = stripStrings(v);
    return out;
  }
  return obj;
}

function isProfileTemplate(template) {
  return PROFILE_TEMPLATE_RE.test(template);
}

function isStructuralProfile(xmlObj, sectionW, sectionH) {
  if (xmlObj) {
    if (xmlObj.type.toLowerCase() !== 'profile') return false;
    const ptype = xmlObj.profile_type.toUpperCase();
    if (NON_PROFILE_PREFIXES.some((p) => ptype.startsWith(p))) return false;
  }
  if (Math.min(sectionW, sectionH) < MIN_EXTRUSION_SIDE_MM) return false;
  return true;
}

function parseSectionFromTemplate(template) {
  const parts = template.split('.');
  if (parts.length >= 3 && parts[2].length === 6 && /^\d{6}$/.test(parts[2])) {
    return [parseFloat(parts[2].slice(0, 3)), parseFloat(parts[2].slice(3))];
  }
  return null;
}

function childText(el, tagName) {
  if (!el) return '';
  for (const ch of el.children) {
    if (ch.tagName === tagName) return (ch.textContent || '').trim();
  }
  return '';
}

function firstChild(el, tagName) {
  if (!el) return null;
  for (const ch of el.children) {
    if (ch.tagName === tagName) return ch;
  }
  return null;
}

function allChildren(el, tagName) {
  if (!el) return [];
  const res = [];
  for (const ch of el.children) {
    if (ch.tagName === tagName) res.push(ch);
  }
  return res;
}

function parseXmlObjects(root, warnings) {
  const xmlObjects = {};
  const objectsEl = firstChild(root, 'objects');
  if (!objectsEl) {
    warnings.push('Missing <objects> element in XML.');
    return xmlObjects;
  }

  for (const obj of allChildren(objectsEl, 'object')) {
    const objId = childText(obj, 'id');
    if (!objId) {
      warnings.push('Encountered <object> without <id>.');
      continue;
    }
    const objType = childText(obj, 'type');
    const widthCm = parseFloat(childText(obj, 'width') || '0') || 0;
    const lengthCm = parseFloat(childText(obj, 'length') || '0') || 0;
    const heightCm = parseFloat(childText(obj, 'height') || '0') || 0;
    const profileType = childText(obj, 'profile');
    const bomExclude = childText(obj, 'bom_exclude') === '1';

    const rotText = childText(obj, 'rotation');
    const rotMatrix = rotText
      ? rotText.split(',').map((s) => s.trim()).filter(Boolean).map(Number)
      : [];

    xmlObjects[objId] = {
      id: objId,
      type: objType,
      profile_type: profileType,
      section_w_mm: widthCm * 10.0,
      section_h_mm: lengthCm * 10.0,
      length_mm: heightCm * 10.0,
      bom_exclude: bomExclude,
      rotation_row_major_cm: rotMatrix,
    };
  }
  return xmlObjects;
}

function parseXmlConnectors(root, warnings) {
  const connectors = [];
  const connDataEl = firstChild(root, 'connection_data');
  if (!connDataEl) return connectors;

  allChildren(connDataEl, 'connectorset').forEach((cs, idx) => {
    const srcId = childText(cs, 'src_id');
    const dstId = childText(cs, 'dst_id');
    const rawData = childText(cs, 'data');
    const parts = rawData.split(',').map((p) => p.trim());
    if (parts.length < 6) {
      warnings.push(`connectorset[${idx}] has unexpected data format: ${JSON.stringify(rawData)}`);
    }
    connectors.push({
      index: idx,
      src_id: srcId,
      dst_id: dstId,
      connection_type: parts[0] || '',
      connector_model: parts[1] || '',
      rotation: parts[2] || '',
      end_flag: parts[5] || '',
      raw_data: rawData,
    });
  });
  return connectors;
}

function detectUpAxis(profiles) {
  if (!profiles.length) return 'Y';
  let yMin = Infinity;
  let zMin = Infinity;
  let yVert = 0;
  let zVert = 0;
  for (const p of profiles) {
    const pyMin = Math.min(p.start_xyz[1], p.end_xyz[1]);
    const pzMin = Math.min(p.start_xyz[2], p.end_xyz[2]);
    if (pyMin < yMin) yMin = pyMin;
    if (pzMin < zMin) zMin = pzMin;
    if (Math.abs(p.axis_y[1]) > 0.9) yVert += 1;
    if (Math.abs(p.axis_y[2]) > 0.9) zVert += 1;
  }
  if (zVert > yVert && Math.abs(zMin) < Math.abs(yMin)) return 'Z';
  return 'Y';
}

function parseMachiningList(rawMachining) {
  if (!Array.isArray(rawMachining)) return [];
  const result = [];
  for (const entry of rawMachining) {
    if (!entry || typeof entry !== 'object') continue;
    const matrix = Array.isArray(entry.matrix) ? entry.matrix.map(Number) : [];
    const localXyz = matrix.length === 16 ? roundVec([matrix[12], matrix[13], matrix[14]]) : null;
    result.push({
      id: String(entry.id || '').trim(),
      mach_type: String(entry.mach_type || '').trim(),
      local_xyz_mm: localXyz,
      matrix,
      attributes: stripStrings(entry.attributes || {}),
    });
  }
  return result;
}

/**
 * Parse raw XML text of a MayCAD `.scene` file into canonical `model.json`.
 */
export function parseSceneText(xmlText, sourceFile = 'scene.scene') {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'text/xml');
  const parseErr = doc.querySelector('parsererror');
  if (parseErr) {
    throw new Error(`XML parse error: ${parseErr.textContent?.slice(0, 200) || 'invalid XML'}`);
  }
  const root = doc.documentElement;
  if (!root || root.tagName !== 'scene') {
    throw new Error(`Expected <scene> root tag, got <${root?.tagName || 'none'}>`);
  }

  const warnings = [];
  const sceneVersion = childText(root, 'version');
  const softwareVersion = childText(root, 'software_version');

  const xmlObjects = parseXmlObjects(root, warnings);
  const sourceConnectors = parseXmlConnectors(root, warnings);

  const jsonText = childText(root, 'JSON');
  if (!jsonText) {
    throw new Error('Missing embedded <JSON> payload in .scene file.');
  }
  const embedded = JSON.parse(jsonText);
  if (!embedded || typeof embedded !== 'object' || Array.isArray(embedded)) {
    throw new Error('Embedded <JSON> payload must be a JSON object.');
  }
  const entities = Array.isArray(embedded.entities) ? embedded.entities : [];

  const xmlProfileIds = new Set(
    Object.entries(xmlObjects)
      .filter(([, o]) => o.type.toLowerCase() === 'profile')
      .map(([id]) => id)
  );

  const profiles = [];
  const seenJsonIds = new Set();
  let nonProfileJsonCount = 0;

  for (const entity of entities) {
    if (!entity || typeof entity !== 'object' || Array.isArray(entity)) {
      warnings.push('Skipped non-object entry in embedded <JSON> entities.');
      continue;
    }
    const template = String(entity.template || '').trim();
    const pid = String(entity.id ?? '').trim();
    const xmlObj = pid && pid !== '0' ? xmlObjects[pid] || null : null;

    let isProfile = false;
    if (xmlObj) {
      isProfile = isStructuralProfile(xmlObj, xmlObj.section_w_mm, xmlObj.section_h_mm);
    } else {
      isProfile = xmlProfileIds.has(pid) && pid !== '0';
      if (!isProfile && pid === '0' && isProfileTemplate(template)) {
        const dims = parseSectionFromTemplate(template);
        isProfile = dims !== null && Math.min(dims[0], dims[1]) >= MIN_EXTRUSION_SIDE_MM;
      }
    }

    if (!isProfile) {
      nonProfileJsonCount += 1;
      continue;
    }

    seenJsonIds.add(pid);
    const matrix = Array.isArray(entity.matrix) ? entity.matrix.map(Number) : [];
    if (matrix.length !== 16 || !matrix.every(Number.isFinite)) {
      warnings.push(`Profile id=${pid} has invalid or non-finite matrix (len=${matrix.length}); skipped.`);
      continue;
    }

    const rawX = [matrix[0], matrix[1], matrix[2]];
    const rawY = [matrix[4], matrix[5], matrix[6]];
    const rawZ = [matrix[8], matrix[9], matrix[10]];
    const start = [matrix[12], matrix[13], matrix[14]];

    const lengthMm = vecLen(rawY);
    let axisX;
    let axisY;
    let axisZ;
    try {
      axisX = normalize(rawX);
      axisY = normalize(rawY);
      axisZ = normalize(rawZ);
    } catch (err) {
      warnings.push(`Profile id=${pid} has degenerate basis vector; skipped (${err.message}).`);
      continue;
    }
    const end = [start[0] + rawY[0], start[1] + rawY[1], start[2] + rawY[2]];

    if (
      Math.abs(dot(axisX, axisY)) > 1e-4 ||
      Math.abs(dot(axisY, axisZ)) > 1e-4 ||
      Math.abs(dot(axisX, axisZ)) > 1e-4
    ) {
      warnings.push(`Profile id=${pid} basis axes are not strictly orthogonal.`);
    }

    const bomExclude = Boolean(entity.excludeFromBOM);
    const parsedTplDims = parseSectionFromTemplate(template);

    let profileType = template;
    let sectionW = parsedTplDims ? parsedTplDims[0] : 0.0;
    let sectionH = parsedTplDims ? parsedTplDims[1] : 0.0;

    if (!xmlObj) {
      warnings.push(`Profile id=${pid} present in <JSON> but missing in XML <objects>.`);
    } else {
      profileType = xmlObj.profile_type || template;
      sectionW = xmlObj.section_w_mm;
      sectionH = xmlObj.section_h_mm;

      if (parsedTplDims) {
        if (
          Math.abs(parsedTplDims[0] - sectionW) > TOL_MM ||
          Math.abs(parsedTplDims[1] - sectionH) > TOL_MM
        ) {
          warnings.push(
            `Profile id=${pid} section mismatch: template=${JSON.stringify(parsedTplDims)} vs XML=(${sectionW}, ${sectionH}).`
          );
        }
      }
      if (Math.abs(xmlObj.length_mm - lengthMm) > TOL_MM) {
        warnings.push(
          `Profile id=${pid} length mismatch: JSON=${lengthMm.toFixed(3)}mm vs XML=${xmlObj.length_mm.toFixed(3)}mm.`
        );
      }
      if (xmlObj.bom_exclude !== bomExclude) {
        warnings.push(
          `Profile id=${pid} bom_exclude mismatch: JSON=${bomExclude} vs XML=${xmlObj.bom_exclude}.`
        );
      }
      const rm = xmlObj.rotation_row_major_cm;
      if (rm.length === 16) {
        const xmlT = [rm[3] * 10.0, rm[7] * 10.0, rm[11] * 10.0];
        const tDiff = vecLen([start[0] - xmlT[0], start[1] - xmlT[1], start[2] - xmlT[2]]);
        if (tDiff > TOL_MM) {
          warnings.push(
            `Profile id=${pid} translation mismatch: JSON=${JSON.stringify(roundVec(start))} vs XML=${JSON.stringify(roundVec(xmlT))} (diff=${tDiff.toFixed(3)}mm).`
          );
        }
      }
    }

    const sourceMachining = parseMachiningList(entity.data?.machining);
    profiles.push({
      id: pid,
      profile_type: profileType,
      template,
      section_w: roundNum(sectionW, 3),
      section_h: roundNum(sectionH, 3),
      length_mm: roundNum(lengthMm, 4),
      start_xyz: roundVec(start, 4),
      end_xyz: roundVec(end, 4),
      axis_x: roundVec(axisX, 6),
      axis_y: roundVec(axisY, 6),
      axis_z: roundVec(axisZ, 6),
      bom_exclude: bomExclude,
      source_machining: sourceMachining,
    });
  }

  // Fallback recovery from XML matrix if structural profile is missing in JSON
  for (const [xmlId, xmlObj] of Object.entries(xmlObjects)) {
    if (seenJsonIds.has(xmlId)) continue;
    if (!isStructuralProfile(xmlObj, xmlObj.section_w_mm, xmlObj.section_h_mm)) continue;
    warnings.push(`Profile id=${xmlId} present in XML <objects> but missing in <JSON>; recovered from XML.`);
    const rm = xmlObj.rotation_row_major_cm;
    if (rm.length !== 16 || !rm.every(Number.isFinite)) {
      warnings.push(`Profile id=${xmlId} XML rotation matrix invalid or non-finite (len=${rm.length}); skipped.`);
      continue;
    }
    let axisX;
    let axisY;
    let axisZ;
    try {
      axisX = normalize([rm[0], rm[4], rm[8]]);
      axisY = normalize([rm[1], rm[5], rm[9]]);
      axisZ = normalize([rm[2], rm[6], rm[10]]);
    } catch (err) {
      warnings.push(`Profile id=${xmlId} XML basis vector degenerate; skipped (${err.message}).`);
      continue;
    }
    const lengthMm = xmlObj.length_mm;
    const start = [rm[3] * 10.0, rm[7] * 10.0, rm[11] * 10.0];
    const end = [
      start[0] + axisY[0] * lengthMm,
      start[1] + axisY[1] * lengthMm,
      start[2] + axisY[2] * lengthMm,
    ];
    profiles.push({
      id: xmlId,
      profile_type: xmlObj.profile_type || `PROF-${Math.round(xmlObj.section_w_mm)}${Math.round(xmlObj.section_h_mm)}`,
      template: '',
      section_w: roundNum(xmlObj.section_w_mm, 3),
      section_h: roundNum(xmlObj.section_h_mm, 3),
      length_mm: roundNum(lengthMm, 4),
      start_xyz: roundVec(start, 4),
      end_xyz: roundVec(end, 4),
      axis_x: roundVec(axisX, 6),
      axis_y: roundVec(axisY, 6),
      axis_z: roundVec(axisZ, 6),
      bom_exclude: Boolean(xmlObj.bom_exclude),
      source_machining: [],
    });
  }

  const keptIds = new Set(profiles.map((p) => p.id));
  const filteredConnectors = sourceConnectors.filter(
    (c) => keptIds.has(c.src_id) && keptIds.has(c.dst_id)
  );
  if (nonProfileJsonCount < filteredConnectors.length) {
    warnings.push(
      `Connector count mismatch: JSON non-profile entities=${nonProfileJsonCount} vs structural XML connectorsets=${filteredConnectors.length}.`
    );
  }

  return {
    schema_version: SCHEMA_VERSION,
    source_file: sourceFile,
    scene_version: sceneVersion,
    software_version: softwareVersion,
    up_axis_hint: detectUpAxis(profiles),
    profiles,
    source_connectors: filteredConnectors,
    warnings,
  };
}

export function computeBounds(profiles) {
  if (!profiles || !profiles.length) {
    return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] };
  }
  const mins = [Infinity, Infinity, Infinity];
  const maxs = [-Infinity, -Infinity, -Infinity];
  for (const p of profiles) {
    const hx = p.section_w / 2.0;
    const hz = p.section_h / 2.0;
    for (const base of [p.start_xyz, p.end_xyz]) {
      for (const sx of [-hx, hx]) {
        for (const sz of [-hz, hz]) {
          for (let i = 0; i < 3; i++) {
            const val = base[i] + sx * p.axis_x[i] + sz * p.axis_z[i];
            if (val < mins[i]) mins[i] = val;
            if (val > maxs[i]) maxs[i] = val;
          }
        }
      }
    }
  }
  return {
    min: mins.map((x) => roundNum(x, 3)),
    max: maxs.map((x) => roundNum(x, 3)),
    size: [roundNum(maxs[0] - mins[0], 3), roundNum(maxs[1] - mins[1], 3), roundNum(maxs[2] - mins[2], 3)],
  };
}
