/**
 * Pure frontend machining compiler (1:1 port of backend/machining/compiler.py).
 */

import { PROFILE_FACES } from './constants.js';

export const OPPOSITE_FACE = { A: 'C', C: 'A', B: 'D', D: 'B' };
const ORTHOGONAL_GROUP = { A: 'AC', C: 'AC', B: 'BD', D: 'BD' };
export const FACE_ANGLE_DEG = { A: 0, B: 90, C: 180, D: 270 };

/**
 * Nearest-end signed distance rule (single source of truth for compiler & renderer):
 *   d_left  = offset_mm
 *   d_right = length_mm - offset_mm
 *   if d_left <= d_right (<= L/2): +d_left (e.g. +300, +500)
 *   else: -d_right (e.g. -300, -120)
 */
export function computeSignedDistMm(offsetMm, lengthMm) {
  const len = Math.max(0, Number(lengthMm || 0));
  const off = Number(offsetMm || 0);
  const dLeft = Math.round(off * 10) / 10;
  const dRight = Math.round((len - off) * 10) / 10;
  const val = dLeft <= dRight ? dLeft : -dRight;
  return Object.is(val, -0) ? 0 : val;
}

/**
 * Strictly map an outward 3D normal vector into profile local face code A/B/C/D.
 * Used when verifying/normalizing hole faces directly from 3D geometry.
 */
export function resolveFaceFromNormal(profile, normalXyz) {
  if (!profile || !Array.isArray(normalXyz) || normalXyz.length !== 3) return null;
  let bestFace = null;
  let bestDot = -Infinity;
  for (const [faceCode, axisKey, sign] of PROFILE_FACES) {
    const axis = profile[axisKey];
    if (!Array.isArray(axis) || axis.length !== 3) continue;
    const d = (axis[0] * sign) * normalXyz[0] + (axis[1] * sign) * normalXyz[1] + (axis[2] * sign) * normalXyz[2];
    if (d > bestDot) {
      bestDot = d;
      bestFace = faceCode;
    }
  }
  return bestDot > 0.5 ? bestFace : null;
}

/**
 * Describe each of the 4 physical faces (0°/90°/180°/270° looking from left end 0mm toward L).
 */
export function getProfileFaceMeta(sectionW, sectionH) {
  const w = Number(sectionW || 0);
  const h = Number(sectionH || 0);
  const isRect = Math.abs(w - h) > 0.5;
  const wideDim = Math.max(w, h);
  const narrowDim = Math.min(w, h);
  const makeMeta = (face, faceWidth) => ({
    face,
    angle_deg: FACE_ANGLE_DEG[face],
    width_mm: round2(faceWidth),
    is_rect: isRect,
    width_tag: !isRect ? '' : (Math.abs(faceWidth - wideDim) <= 0.5 ? '宽' : (Math.abs(faceWidth - narrowDim) <= 0.5 ? '窄' : '')),
  });
  return {
    A: makeMeta('A', h),
    B: makeMeta('B', w),
    C: makeMeta('C', h),
    D: makeMeta('D', w),
  };
}

export function getProfileDisplaySpec(profileOrGroup, profileNameOverrides = {}) {
  const key = String(profileOrGroup?.profile_type || '').trim();
  const custom = key && profileNameOverrides && typeof profileNameOverrides === 'object'
    ? String(profileNameOverrides[key] || '').trim()
    : '';
  if (custom) return custom;

  const m = key.match(/(4040|3030|2020)/);
  if (m) return m[1];
  if (key && key !== '未知型材') return key;

  const w = Math.round(Number(profileOrGroup?.section_w || 0));
  const h = Math.round(Number(profileOrGroup?.section_h || 0));
  if (w > 0 && h > 0) {
    return `${Math.min(w, h)}${Math.max(w, h)}`;
  }
  return '未知型材';
}

function getBaseModule(sectionW, sectionH) {
  const rawBase = Math.min(sectionW, sectionH);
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

export function getValidWhistleFacePair(srcProfile, dstProfile) {
  if (!srcProfile || !dstProfile) return 'B+D';
  const ax = srcProfile.axis_x;
  const az = srcProfile.axis_z;
  const dstAxis = dstProfile.axis_y;
  if (!Array.isArray(ax) || !Array.isArray(az) || !Array.isArray(dstAxis)) return 'B+D';
  const scoreAC = Math.abs(ax[0] * dstAxis[0] + ax[1] * dstAxis[1] + ax[2] * dstAxis[2]);
  const scoreBD = Math.abs(az[0] * dstAxis[0] + az[1] * dstAxis[1] + az[2] * dstAxis[2]);
  return scoreAC >= scoreBD ? 'A+C' : 'B+D';
}

export function getDefaultWhistleFaceCount(srcProfile, facePair) {
  if (!srcProfile) return 2;
  const w = Number(srcProfile.section_w || 0);
  const h = Number(srcProfile.section_h || 0);
  const base = getBaseModule(w, h);
  if (base <= 0) return 2;
  const isAC = String(facePair || 'B+D').toUpperCase().startsWith('A');
  const thicknessAlongNormal = isAC ? w : h;
  const slotsAlongNormal = Math.max(1, Math.round(thicknessAlongNormal / base));
  return slotsAlongNormal === 1 ? 2 : 1;
}

function resolveWhistleAnnotation(ann, srcProfile, dstProfile) {
  const autoPair = getValidWhistleFacePair(srcProfile, dstProfile);
  const pairStr = String(ann?.whistle_face_pair || autoPair).toUpperCase();
  let faces = pairStr.split('+').map((s) => s.trim()).filter((f) => ['A', 'B', 'C', 'D'].includes(f));
  const fs = new Set(faces);
  const isAC = fs.size === 2 && fs.has('A') && fs.has('C');
  const isBD = fs.size === 2 && fs.has('B') && fs.has('D');
  if (!isAC && !isBD) {
    faces = autoPair.split('+');
  }
  const normalizedPair = faces.join('+');
  const defaultCount = getDefaultWhistleFaceCount(srcProfile, normalizedPair);
  const faceCount = ann?.whistle_face_count !== undefined
    ? (Number(ann.whistle_face_count) === 2 ? 2 : 1)
    : defaultCount;
  return { pair: normalizedPair, faces, faceCount };
}

function getFaceSlotCenters(dstProfile, dstFace) {
  const w = Number(dstProfile?.section_w || 0);
  const h = Number(dstProfile?.section_h || 0);
  const crossDim = (dstFace === 'A' || dstFace === 'C') ? h : w;
  const base = getBaseModule(w, h);
  if (base <= 0 || crossDim <= 0) return [0];
  const count = Math.max(1, Math.round(crossDim / base));
  const centers = [];
  for (let i = 0; i < count; i++) {
    centers.push(((i + 0.5) / count - 0.5) * crossDim);
  }
  return centers;
}

const ROT_Y90 = {
  A: ['D', 1.0],
  D: ['C', -1.0],
  C: ['B', 1.0],
  B: ['A', -1.0],
};

const FLIP_Z180 = {
  A: ['C', 1.0],
  C: ['A', 1.0],
  B: ['B', -1.0],
  D: ['D', -1.0],
};

function round2(v) {
  const r = Math.round(Number(v) * 100) / 100;
  return r === 0 ? 0.0 : r;
}

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function resolveProfileRules(profileType, rules) {
  const profilesCfg = rules.profiles || {};
  if (profilesCfg[profileType]) return profilesCfg[profileType];
  const m = String(profileType || '').match(/(4040|3030|2020)/);
  if (m && profilesCfg[m[1]]) return profilesCfg[m[1]];
  return profilesCfg.default || {};
}

function applyRotY(face, crossOffset, steps) {
  let f = face;
  let c = crossOffset;
  for (let i = 0; i < (steps % 4); i++) {
    const [nf, sign] = ROT_Y90[f];
    f = nf;
    c *= sign;
  }
  return [f, c];
}

function computeEndTapSignatureItems(list, flip, k) {
  return list
    .map((f) => {
      let u = Number(f.slot_u_mm || 0);
      let v = Number(f.slot_v_mm || 0);
      if (flip) u = -u;
      const steps = k % 4;
      for (let i = 0; i < steps; i++) {
        // Matches ROT_Y90: +X (A) -> -Z (D), +Z (B) -> +X (A)
        const nu = v;
        const nv = -u;
        u = nu;
        v = nv;
      }
      return `${f.op_type}@${round2(u)},${round2(v)}`;
    })
    .sort();
}

function transformSideFeature(sf, lengthMm, flip, k) {
  let face = sf.face;
  let offset = Number(sf.offset_mm);
  let cross = Number(sf.cross_offset_mm || 0);
  let toFace = sf.through_to_face || '';
  let slotU = sf.slot_u_mm !== undefined ? Number(sf.slot_u_mm) : 0;
  let slotV = sf.slot_v_mm !== undefined ? Number(sf.slot_v_mm) : 0;

  // Proper rigid-body 180° rotation about Z: (x, y, z) -> (-x, -y, +z), det = +1
  if (flip) {
    offset = lengthMm - offset;
    const [nf, s1] = FLIP_Z180[face];
    face = nf;
    cross *= s1;
    slotU = -slotU;
    if (FLIP_Z180[toFace]) toFace = FLIP_Z180[toFace][0];
  }
  // Proper rigid-body +90° rotation about Y: (x, y, z) -> (-z, +y, +x) -> wait: matches ROT_Y90:
  // A(+X)->D(-Z), D(-Z)->C(-X), C(-X)->B(+Z), B(+Z)->A(+X); det = +1
  const [rf, rc] = applyRotY(face, cross, k);
  face = rf;
  cross = rc;
  if (ROT_Y90[toFace]) toFace = applyRotY(toFace, 0, k)[0];
  const steps = k % 4;
  for (let i = 0; i < steps; i++) {
    const nu = slotV;
    const nv = -slotU;
    slotU = nu;
    slotV = nv;
  }

  return { face, offset: round2(offset), cross: round2(cross), toFace, slotU: round2(slotU), slotV: round2(slotV) };
}

function scoreCanonicalDisplayPose(transformedSide, endStartLen, endEndLen, flip = false, k = 0) {
  const faceOrder = ['A', 'B', 'C', 'D'];
  const counts = { A: 0, B: 0, C: 0, D: 0 };
  for (const sf of transformedSide) counts[sf.face] = (counts[sf.face] || 0) + 1;
  // Prefer maximum holes on A face (0°), then B (90°), then C (180°), then D (270°),
  // then start-end tap presence on left side, then preserve original orientation (flip=false, k=0).
  return [
    -counts.A,
    -counts.B,
    -counts.C,
    -counts.D,
    endStartLen > 0 ? 0 : 1,
    endEndLen > 0 ? 0 : 1,
    flip ? 1 : 0,
    k === 0 ? 0 : k,
    ...faceOrder.map((f) => -counts[f]),
  ];
}

function compareScoreArrays(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av - bv;
  }
  return 0;
}

/**
 * Normalize a profile entry's machining geometry into its canonical rigid-body pose
 * (strictly proper 3D rotations det = +1: 8 poses for square, 4 poses for rectangular; NO mirror!).
 * Returns { signature, pose: { flip, k }, end_features, side_features }.
 */
export function normalizeProfileMachining(profileEntry) {
  const sectionW = Number(profileEntry.section_w);
  const sectionH = Number(profileEntry.section_h);
  const lengthMm = Number(profileEntry.length_mm);
  const isSquare = Math.abs(sectionW - sectionH) < 1e-3;
  const rotSteps = isSquare ? [0, 1, 2, 3] : [0, 2];

  const endStart = profileEntry.end_features.start || [];
  const endEnd = profileEntry.end_features.end || [];
  const sideFeatures = profileEntry.side_features || [];

  let bestSig = null;
  let bestDisplay = null;

  for (const flip of [false, true]) {
    for (const k of rotSteps) {
      const sFeats = computeEndTapSignatureItems(flip ? endEnd : endStart, flip, k);
      const eFeats = computeEndTapSignatureItems(flip ? endStart : endEnd, flip, k);

      const transformed = sideFeatures.map((sf) => {
        const t = transformSideFeature(sf, lengthMm, flip, k);
        return [t.face, t.offset, t.cross, sf.op_type, t.toFace];
      });

      transformed.sort((a, b) => {
        for (let i = 0; i < 5; i++) {
          if (a[i] < b[i]) return -1;
          if (a[i] > b[i]) return 1;
        }
        return 0;
      });

      // Match canonical key order: e, f, h, l, s, t, w
      const payload = {
        e: eFeats,
        f: transformed,
        h: round2(sectionH),
        l: round2(lengthMm),
        s: sFeats,
        t: profileEntry.profile_type,
        w: round2(sectionW),
      };
      const sigStr = JSON.stringify(payload);
      if (bestSig === null || sigStr < bestSig) bestSig = sigStr;

      // Best human-readable display pose for shop-floor diagrams:
      // most holes on A面 (0°), then B面 (90°), keeping full rigid-body consistency!
      const dispScore = scoreCanonicalDisplayPose(
        transformed.map((t) => ({ face: t[0] })),
        sFeats.length,
        eFeats.length,
        flip,
        k
      );
      if (
        bestDisplay === null ||
        compareScoreArrays(dispScore, bestDisplay.score) < 0 ||
        (compareScoreArrays(dispScore, bestDisplay.score) === 0 && sigStr < bestDisplay.sig)
      ) {
        bestDisplay = { flip, k, score: dispScore, sig: sigStr };
      }
    }
  }

  const { flip, k } = bestDisplay;
  const mapEndTap = (tap) => {
    let u = Number(tap.slot_u_mm || 0);
    let v = Number(tap.slot_v_mm || 0);
    if (flip) u = -u;
    const steps = k % 4;
    for (let i = 0; i < steps; i++) {
      const nu = v;
      const nv = -u;
      u = nu;
      v = nv;
    }
    const majorCross = sectionH >= sectionW ? v : u;
    return {
      ...deepClone(tap),
      slot_u_mm: round2(u),
      slot_v_mm: round2(v),
      cross_offset_mm: round2(majorCross),
    };
  };

  const normStart = (flip ? endEnd : endStart).map(mapEndTap);
  const normEnd = (flip ? endStart : endEnd).map(mapEndTap);
  const normSide = sideFeatures.map((sf) => {
    const t = transformSideFeature(sf, lengthMm, flip, k);
    const [nearestEnd, nearestDist] = nearestEndInfo(t.offset, lengthMm);
    const clone = deepClone(sf);
    clone.face = t.face;
    clone.angle_deg = FACE_ANGLE_DEG[t.face];
    clone.offset_mm = t.offset;
    clone.cross_offset_mm = t.cross;
    clone.through_to_face = t.toFace || null;
    clone.nearest_end = nearestEnd;
    clone.nearest_end_dist_mm = nearestDist;
    clone.signed_dist_mm = computeSignedDistMm(t.offset, lengthMm);
    if (clone.slot_u_mm !== undefined) clone.slot_u_mm = t.slotU;
    if (clone.slot_v_mm !== undefined) clone.slot_v_mm = t.slotV;
    return clone;
  });
  normSide.sort((a, b) => {
    if (a.face !== b.face) return a.face.localeCompare(b.face);
    if (a.offset_mm !== b.offset_mm) return a.offset_mm - b.offset_mm;
    return String(a.source || '').localeCompare(String(b.source || ''));
  });

  return {
    signature: bestSig,
    pose: { flip, rot_y_steps: k },
    end_features: { start: normStart, end: normEnd },
    side_features: normSide,
  };
}

export function computeCanonicalSignature(profileEntry) {
  return normalizeProfileMachining(profileEntry).signature;
}

function nearestEndInfo(offsetMm, lengthMm) {
  const dStart = offsetMm;
  const dEnd = lengthMm - offsetMm;
  if (dStart <= dEnd) return ['start', round2(dStart)];
  return ['end', round2(dEnd)];
}

function makeSideFeature({ face, offsetMm, lengthMm, crossOffsetMm, opType, params, source, throughToFace = null, throughDirection = null, note = '' }) {
  const off = round2(offsetMm);
  const [nearestEnd, nearestDist] = nearestEndInfo(off, lengthMm);
  return {
    face,
    angle_deg: FACE_ANGLE_DEG[face] ?? 0,
    offset_mm: off,
    nearest_end: nearestEnd,
    nearest_end_dist_mm: nearestDist,
    signed_dist_mm: computeSignedDistMm(off, lengthMm),
    cross_offset_mm: round2(crossOffsetMm),
    op_type: opType,
    through_to_face: throughToFace,
    through_direction: throughDirection,
    params: deepClone(params || {}),
    source,
    note,
  };
}

function formatQtyExpr(perSet, sets, spare, multiply = true) {
  if (!multiply) {
    const total = perSet + spare;
    return spare > 0 ? `${perSet} + ${spare}备 = ${total}` : `${total}`;
  }
  const total = perSet * sets + spare;
  if (sets <= 1 && spare === 0) return `${total}`;
  if (sets <= 1 && spare > 0) return `${perSet} + ${spare}备 = ${total}`;
  if (spare === 0) return `${perSet} × ${sets} = ${total}`;
  return `${perSet} × ${sets} + ${spare}备 = ${total}`;
}

function detectConflicts(profileMachining, minSpacingMm) {
  const conflicts = [];
  for (const [pid, pdata] of Object.entries(profileMachining)) {
    const lengthMm = pdata.length_mm;
    const sideFeats = pdata.side_features;

    for (const sf of sideFeats) {
      if (sf.offset_mm < 0 || sf.offset_mm > lengthMm) {
        conflicts.push({
          type: 'out_of_bounds',
          severity: 'error',
          profile_id: pid,
          face: sf.face,
          offset_mm: sf.offset_mm,
          sources: [sf.source],
          message: `型材 #${pid} 面 ${sf.face} 孔位 ${sf.offset_mm.toFixed(2)}mm 超出长度范围 [0, ${lengthMm.toFixed(2)}]mm`,
        });
      }
    }

    const perFace = { A: [], B: [], C: [], D: [] };
    for (const sf of sideFeats) {
      perFace[sf.face].push(sf);
      if (sf.through_to_face && perFace[sf.through_to_face]) {
        perFace[sf.through_to_face].push(sf);
      }
    }

    const seenPairs = new Set();
    for (const [face, hits] of Object.entries(perFace)) {
      hits.sort((a, b) => a.offset_mm - b.offset_mm);
      for (let i = 0; i < hits.length; i++) {
        for (let j = i + 1; j < hits.length; j++) {
          const a = hits[i];
          const b = hits[j];
          if (a.source === b.source && a.face === b.face) continue;
          const dx = b.offset_mm - a.offset_mm;
          const dy = Number(b.cross_offset_mm ?? 0) - Number(a.cross_offset_mm ?? 0);
          const dist = Math.hypot(dx, dy);
          if (dist < minSpacingMm) {
            const pairKey = `${face}|${[a.source, b.source].sort().join('|')}`;
            if (seenPairs.has(pairKey)) continue;
            seenPairs.add(pairKey);
            conflicts.push({
              type: 'hole_spacing',
              severity: 'warning',
              profile_id: pid,
              face,
              offset_mm: round2(a.offset_mm),
              spacing_mm: round2(dist),
              sources: [a.source, b.source],
              message: `型材 #${pid} 面 ${face} 两孔间距过近: ${a.offset_mm.toFixed(2)}mm 与 ${b.offset_mm.toFixed(2)}mm (间距 ${dist.toFixed(2)}mm < ${minSpacingMm.toFixed(1)}mm)`,
            });
          }
        }
      }
    }

    // Orthogonal collision ONLY when BOTH features are countersunk_through (two long screws crossing)
    const minDim = Math.min(Number(pdata.section_w || 40), Number(pdata.section_h || 40));
    const orthoClearanceMm = Math.max(minSpacingMm, Math.max(8, minDim * 0.4));
    const acThrough = sideFeats.filter((sf) => sf.op_type === 'countersunk_through' && sf.through_to_face && ORTHOGONAL_GROUP[sf.face] === 'AC');
    const bdThrough = sideFeats.filter((sf) => sf.op_type === 'countersunk_through' && sf.through_to_face && ORTHOGONAL_GROUP[sf.face] === 'BD');
    for (const a of acThrough) {
      for (const b of bdThrough) {
        const dist = Math.abs(a.offset_mm - b.offset_mm);
        if (dist < orthoClearanceMm) {
          const srcA = String(a.source || '');
          const srcB = String(b.source || '');
          conflicts.push({
            type: 'orthogonal_overlap',
            severity: 'error',
            profile_id: pid,
            face: `${a.face}/${b.face}`,
            offset_mm: round2(a.offset_mm),
            spacing_mm: round2(dist),
            sources: [srcA, srcB],
            message: `型材 #${pid} 正交穿孔冲突：与 #${srcB} / #${srcA} 节点在同一高度交叉 (面 ${a.face} ${a.offset_mm.toFixed(1)}mm 与面 ${b.face} ${b.offset_mm.toFixed(1)}mm，间距 ${dist.toFixed(1)}mm < ${orthoClearanceMm.toFixed(1)}mm)`,
          });
        }
      }
    }
  }
  return conflicts;
}

export function compileMachining(model, joints, annotations, manualHoles, rules, bomExtras = {}, orderMeta = {}) {
  annotations = annotations || {};
  manualHoles = manualHoles || [];
  bomExtras = bomExtras || {};
  const sets = Math.max(1, parseInt(orderMeta?.sets, 10) || 1);
  const normalizedOrderMeta = {
    customer_name: String(orderMeta?.customer_name || ''),
    order_date: String(orderMeta?.order_date || ''),
    profile_finish: String(orderMeta?.profile_finish || ''),
    sets,
    profile_name_overrides:
      orderMeta?.profile_name_overrides && typeof orderMeta.profile_name_overrides === 'object'
        ? { ...orderMeta.profile_name_overrides }
        : {},
  };

  const processesCfg = rules.processes || {};
  const minSpacingMm = Number(rules.safety?.min_hole_spacing_mm ?? 15.0);

  const profiles = model.profiles || [];
  const profilesById = new Map(profiles.map((p) => [String(p.id), p]));
  const jointsById = new Map((joints || []).map((j) => [String(j.joint_id), j]));

  const profileMachining = {};
  for (const p of profiles) {
    const pid = String(p.id);
    profileMachining[pid] = {
      profile_id: pid,
      profile_type: p.profile_type,
      section_w: Number(p.section_w),
      section_h: Number(p.section_h),
      length_mm: Number(p.length_mm),
      bom_exclude: Boolean(p.bom_exclude),
      end_features: { start: [], end: [] },
      side_features: [],
      canonical_signature: '',
    };
  }

  const hwTotals = new Map();
  const byProcess = {};
  for (const k of Object.keys(processesCfg)) byProcess[k] = 0;
  let annotatedCount = 0;

  const conflicts = [];
  const srcPCheckWarnings = [];
  for (const [jid, ann] of Object.entries(annotations)) {
    const joint = jointsById.get(String(jid));
    if (!joint || !ann || typeof ann !== 'object') continue;
    const processKey = String(ann.process || '').trim();
    const procDef = processesCfg[processKey];
    if (!procDef) continue;

    const srcId = String(joint.src_profile_id);
    const dstId = String(joint.dst_profile_id);
    const srcP = profilesById.get(srcId);
    const dstP = profilesById.get(dstId);
    if (!srcP || !dstP) {
      srcPCheckWarnings.push(`跳过异常连接节点 ${jid}：缺少关联型材 #${srcId} 或 #${dstId}`);
      continue;
    }

    annotatedCount += 1;
    byProcess[processKey] = (byProcess[processKey] || 0) + 1;

    const srcRules = resolveProfileRules(srcP.profile_type, rules)[processKey] || {};
    const dstRules = resolveProfileRules(dstP.profile_type, rules)[processKey] || {};

    for (const fdef of procDef.features || []) {
      const targetKind = fdef.target;
      const faceSelector = fdef.face_selector;
      const opType = String(fdef.op_type);

      if (targetKind === 'src') {
        const entry = profileMachining[srcId];
        const params = deepClone(srcRules[opType] || {});
        const srcEnd = joint.src_end;
        const srcLen = Number(srcP.length_mm);

        // Compute exact slot offset relative to src centerline (u along axis_x / w, v along axis_z / h)
        let slotU = 0.0;
        let slotV = 0.0;
        if (
          Array.isArray(joint.contact_point_xyz) &&
          Array.isArray(srcP.start_xyz) &&
          Array.isArray(srcP.axis_x) &&
          Array.isArray(srcP.axis_z)
        ) {
          const rx = joint.contact_point_xyz[0] - srcP.start_xyz[0];
          const ry = joint.contact_point_xyz[1] - srcP.start_xyz[1];
          const rz = joint.contact_point_xyz[2] - srcP.start_xyz[2];
          slotU = rx * srcP.axis_x[0] + ry * srcP.axis_x[1] + rz * srcP.axis_x[2];
          slotV = rx * srcP.axis_z[0] + ry * srcP.axis_z[1] + rz * srcP.axis_z[2];
        }
        const majorSlotCross = Number(srcP.section_h) >= Number(srcP.section_w) ? slotV : slotU;

        if (faceSelector === 'src_contact_end') {
          entry.end_features[srcEnd].push({
            op_type: opType,
            params,
            source: joint.joint_id,
            slot_index: Number(joint.slot_index || 1),
            slot_total: Number(joint.slot_total || 1),
            slot_ix: Number(joint.slot_ix || 0),
            slot_iy: Number(joint.slot_iy || 0),
            slot_u_mm: round2(slotU),
            slot_v_mm: round2(slotV),
            cross_offset_mm: round2(majorSlotCross),
          });
        } else if (faceSelector === 'src_pair_configurable') {
          const { faces: resolvedFaces, faceCount } = resolveWhistleAnnotation(ann, srcP, dstP);
          let faces = resolvedFaces;
          if (faceCount === 1) {
            const sideIdx = Number(ann.whistle_single_side) === 1 ? 1 : 0;
            faces = [faces[sideIdx]];
          }
          const distFromEnd = Number(params.dist_from_end_mm ?? 33.0);
          const offsetMm = srcEnd === 'start' ? distFromEnd : srcLen - distFromEnd;
          for (const face of faces) {
            // Preserve exact per-slot cross offset on that face (A/C cross = slotV, B/D cross = slotU)
            const faceCross = (face === 'A' || face === 'C') ? slotV : slotU;
            const sf = makeSideFeature({
              face,
              offsetMm,
              lengthMm: srcLen,
              crossOffsetMm: faceCross,
              opType,
              params,
              source: joint.joint_id,
            });
            sf.slot_index = Number(joint.slot_index || 1);
            sf.slot_total = Number(joint.slot_total || 1);
            sf.slot_u_mm = round2(slotU);
            sf.slot_v_mm = round2(slotV);
            entry.side_features.push(sf);
          }
        }
      } else if (targetKind === 'dst') {
        const entry = profileMachining[dstId];
        const params = deepClone(dstRules[opType] || {});
        const dstLen = Number(dstP.length_mm);
        let dstFace = resolveFaceFromNormal(dstP, joint.normal_xyz) || String(joint.dst_face);
        const dstOffset = Number(joint.dst_offset_mm);
        const dstCross = Number(joint.dst_cross_offset_mm || 0);

        let entryFace = dstFace;
        let throughToFace = null;
        let throughDirection = null;
        if (faceSelector === 'dst_opposite_face') {
          const oppFace = OPPOSITE_FACE[dstFace];
          if (!oppFace) {
            srcPCheckWarnings.push(`跳过异常连接节点 ${joint.joint_id}：非法目标面 "${dstFace}"`);
            continue;
          }
          entryFace = oppFace;
          throughToFace = dstFace;
          throughDirection = Array.isArray(joint.normal_xyz) ? [...joint.normal_xyz] : null;
        }
        if (!['A', 'B', 'C', 'D'].includes(entryFace)) {
          srcPCheckWarnings.push(`跳过异常连接节点 ${joint.joint_id}：非法加工面 "${entryFace}"`);
          continue;
        }
        entry.side_features.push(makeSideFeature({
          face: entryFace,
          offsetMm: dstOffset,
          lengthMm: dstLen,
          crossOffsetMm: dstCross,
          opType,
          params,
          source: joint.joint_id,
          throughToFace,
          throughDirection,
        }));
      }
    }

    for (const hdef of procDef.hardware || []) {
      const hkey = String(hdef.key || '');
      const hname = String(hdef.name || hkey);
      let qty = parseInt(hdef.qty, 10) || 1;
      if (processKey === 'double_whistle_hole' && hkey === 'whistle_connector') {
        qty = resolveWhistleAnnotation(ann, srcP, dstP).faceCount;
      }
      const hspecCfg = srcRules[hkey] || dstRules[hkey] || {};
      const spec = String(hspecCfg.spec || '');
      const mapKey = `${hkey}|${hname}|${spec}`;
      const prev = hwTotals.get(mapKey) || { key: hkey, name: hname, spec, qty: 0 };
      prev.qty += qty;
      hwTotals.set(mapKey, prev);
    }
  }

  for (const mh of manualHoles) {
    if (!mh || typeof mh !== 'object') continue;
    const pid = String(mh.profile_id || '');
    if (!profileMachining[pid]) continue;
    const face = String(mh.face || 'A').toUpperCase();
    if (!['A', 'B', 'C', 'D'].includes(face)) continue;
    const entry = profileMachining[pid];
    const opType = String(mh.op_type || 'through_hole');
    const throughToFace = opType === 'countersunk_through' ? OPPOSITE_FACE[face] : null;
    const targetFaces = opType === 'whistle_hole' ? [face, OPPOSITE_FACE[face]] : [face];
    for (const tf of targetFaces) {
      entry.side_features.push(makeSideFeature({
        face: tf,
        offsetMm: Number(mh.offset_mm || 0),
        lengthMm: entry.length_mm,
        crossOffsetMm: Number(mh.cross_offset_mm || 0),
        opType,
        params: mh.params || {},
        source: `manual:${mh.id || 'unknown'}`,
        throughToFace,
        note: String(mh.note || ''),
      }));
    }
  }

  for (const pdata of Object.values(profileMachining)) {
    pdata.side_features.sort((a, b) => {
      if (a.face !== b.face) return a.face.localeCompare(b.face);
      if (a.offset_mm !== b.offset_mm) return a.offset_mm - b.offset_mm;
      return a.source.localeCompare(b.source);
    });
    pdata.canonical_signature = computeCanonicalSignature(pdata);
  }

  const spareDefaults = bomExtras.spare_defaults || {};
  const spareOverrides = bomExtras.spare_overrides || {};
  const derivedOverrides = bomExtras.derived_overrides || {};

  const derivedList = Array.from(hwTotals.values())
    .sort((a, b) => a.key.localeCompare(b.key) || a.name.localeCompare(b.name) || a.spec.localeCompare(b.spec))
    .map((item) => {
      const ov = derivedOverrides[item.key] || {};
      const finalName = String(ov.name || item.name);
      const finalSpec = String(ov.spec !== undefined && ov.spec !== null ? ov.spec : item.spec);
      let spareQty = 0;
      if (ov.spare_qty !== undefined && ov.spare_qty !== null) {
        spareQty = Math.max(0, parseInt(ov.spare_qty, 10) || 0);
      } else if (spareOverrides[item.key] !== undefined) {
        spareQty = Math.max(0, parseInt(spareOverrides[item.key], 10) || 0);
      } else if (item.qty > 0) {
        spareQty = Math.max(0, parseInt(spareDefaults[item.key], 10) || 0);
      }
      const netTotal = item.qty * sets;
      return {
        key: item.key,
        name: finalName,
        spec: finalSpec,
        unit: String(ov.unit || '个'),
        per_set_qty: item.qty,
        net_qty: netTotal,
        spare_qty: spareQty,
        total_qty: netTotal + spareQty,
        multiply_by_sets: true,
        display_expr: formatQtyExpr(item.qty, sets, spareQty, true),
      };
    });

  const rawCustom = Array.isArray(bomExtras.custom_items)
    ? bomExtras.custom_items
    : (Array.isArray(bomExtras.extra_items) ? bomExtras.extra_items : []);
  const extraItems = rawCustom.map((it, idx) => {
    const perSet = Math.max(0, parseInt(it.per_set_qty ?? it.qty ?? 0, 10) || 0);
    const mult = Boolean(it.multiply_by_sets);
    const spare = Math.max(0, parseInt(it.spare_qty || 0, 10) || 0);
    const total = (mult ? perSet * sets : perSet) + spare;
    return {
      id: String(it.id || it.key || `ext_${idx + 1}`),
      key: String(it.key || it.id || `ext_${idx + 1}`),
      name: String(it.name || ''),
      spec: String(it.spec || ''),
      unit: String(it.unit || '个'),
      per_set_qty: perSet,
      qty: perSet,
      multiply_by_sets: mult,
      spare_qty: spare,
      total_qty: total,
      display_expr: formatQtyExpr(perSet, sets, spare, mult),
    };
  });

  const cutMap = new Map();
  for (const pdata of Object.values(profileMachining)) {
    if (pdata.bom_exclude) continue;
    const lenR = round2(pdata.length_mm);
    const key = `${pdata.profile_type}|${lenR}`;
    const prev = cutMap.get(key) || { profile_type: pdata.profile_type, length_mm: lenR, cnt: 0 };
    prev.cnt += 1;
    cutMap.set(key, prev);
  }
  const cutSummary = Array.from(cutMap.values())
    .sort((a, b) => a.length_mm - b.length_mm || a.profile_type.localeCompare(b.profile_type))
    .map((r) => ({
      profile_type: r.profile_type,
      length_mm: r.length_mm,
      per_set_qty: r.cnt,
      total_qty: r.cnt * sets,
      display_expr: formatQtyExpr(r.cnt, sets, 0, true),
    }));

  const machMap = new Map();
  for (const [pid, pdata] of Object.entries(profileMachining)) {
    const hasTap = pdata.end_features.start.length > 0 || pdata.end_features.end.length > 0;
    const hasSide = pdata.side_features.length > 0;
    if (!hasTap && !hasSide) continue;
    const sig = pdata.canonical_signature;
    if (!machMap.has(sig)) {
      const normalized = normalizeProfileMachining(pdata);
      machMap.set(sig, {
        canonical_signature: sig,
        canonical_pose: normalized.pose,
        face_meta: getProfileFaceMeta(pdata.section_w, pdata.section_h),
        profile_type: pdata.profile_type,
        section_w: pdata.section_w,
        section_h: pdata.section_h,
        length_mm: pdata.length_mm,
        per_set_qty: 0,
        sample_profile_id: pid,
        profile_ids: [],
        end_features: normalized.end_features,
        side_features: normalized.side_features,
      });
    }
    machMap.get(sig).per_set_qty += 1;
    machMap.get(sig).profile_ids.push(pid);
  }

  const machiningGroups = Array.from(machMap.values())
    .sort((a, b) => {
      if (a.length_mm !== b.length_mm) return a.length_mm - b.length_mm;
      const aw = a.side_features.some((sf) => sf.op_type === 'whistle_hole') ? 0 : 1;
      const bw = b.side_features.some((sf) => sf.op_type === 'whistle_hole') ? 0 : 1;
      if (aw !== bw) return aw - bw;
      return a.sample_profile_id.localeCompare(b.sample_profile_id);
    })
    .map((grp, idx) => ({
      ...grp,
      group_index: idx + 1,
      total_qty: grp.per_set_qty * sets,
      display_expr: formatQtyExpr(grp.per_set_qty, sets, 0, true),
    }));

  conflicts.push(...detectConflicts(profileMachining, minSpacingMm));
  for (const wMsg of srcPCheckWarnings) {
    conflicts.push({
      type: 'invalid_joint',
      severity: 'warning',
      profile_id: '',
      face: '',
      offset_mm: 0,
      sources: [],
      message: wMsg,
    });
  }

  // Whistle connector slot-alignment & slot-parallel direction checks
  const SLOT_ALIGN_TOL_MM = 3.0;
  for (const joint of joints) {
    const ann = annotations[joint.joint_id];
    if (!ann || ann.process !== 'double_whistle_hole') continue;
    const srcProfile = profilesById.get(String(joint.src_profile_id));
    const dstProfile = profilesById.get(String(joint.dst_profile_id));
    if (!dstProfile) continue;

    // 1. Slot-parallel check: selected whistle face normal must be parallel to dst axis
    if (srcProfile && Array.isArray(dstProfile.axis_y)) {
      const { pair } = resolveWhistleAnnotation(ann, srcProfile, dstProfile);
      const firstFace = pair.startsWith('A') ? 'A' : 'B';
      const selNormal = firstFace === 'A' ? srcProfile.axis_x : srcProfile.axis_z;
      const dstAxis = dstProfile.axis_y;
      if (Array.isArray(selNormal) && selNormal.length === 3 && dstAxis.length === 3) {
        const alignDot = Math.abs(
          selNormal[0] * dstAxis[0] + selNormal[1] * dstAxis[1] + selNormal[2] * dstAxis[2]
        );
        if (alignDot < 0.5) {
          conflicts.push({
            type: 'slot_direction_mismatch',
            severity: 'error',
            profile_id: String(joint.dst_profile_id),
            face: joint.dst_face,
            offset_mm: round2(Number(joint.dst_offset_mm || 0)),
            sources: [joint.joint_id],
            message: `槽位不通：当前口哨孔面与目标型材 #${joint.dst_profile_id} 的槽方向不平行，螺丝无法紧固过去`,
          });
        }
      }
    }

    // 2. Slot-center alignment check: contact must sit on an actual dst face slot center
    const centers = getFaceSlotCenters(dstProfile, joint.dst_face);
    const crossOff = Number(joint.dst_cross_offset_mm || 0);
    const minDev = Math.min(...centers.map((c) => Math.abs(crossOff - c)));
    if (minDev > SLOT_ALIGN_TOL_MM) {
      conflicts.push({
        type: 'slot_misaligned',
        severity: 'error',
        profile_id: String(joint.dst_profile_id),
        face: joint.dst_face,
        offset_mm: round2(Number(joint.dst_offset_mm || 0)),
        deviation_mm: round2(minDev),
        sources: [joint.joint_id],
        message: `槽位未对齐：目标型材 #${joint.dst_profile_id} 该面无对应槽位（偏离槽心 ${minDev.toFixed(1)}mm），无法安装口哨连接件`,
      });
    }
  }

  return {
    rules_version: rules.rules_version || '',
    order_meta: normalizedOrderMeta,
    profile_machining: profileMachining,
    cut_summary: cutSummary,
    machining_groups: machiningGroups,
    hardware_bom: {
      derived: derivedList,
      extras: extraItems,
    },
    conflicts,
    stats: {
      total_joints: (joints || []).length,
      annotated_joints: annotatedCount,
      unannotated_joints: (joints || []).length - annotatedCount,
      by_process: byProcess,
      manual_holes_count: manualHoles.length,
      conflict_count: conflicts.length,
    },
  };
}

function summarizeMachiningForManual(endFeatures, sideFeatures) {
  const tags = [];
  const sCount = (endFeatures?.start || []).length;
  const eCount = (endFeatures?.end || []).length;
  const tapTotal = sCount + eCount;
  if (sCount > 0 && eCount > 0) {
    tags.push(tapTotal === 2 ? '两头攻丝' : `两头攻丝(${sCount}+${eCount})`);
  } else if (tapTotal > 0) {
    tags.push(tapTotal > 1 ? `单端攻丝×${tapTotal}` : '单端攻丝');
  }
  const sideList = sideFeatures || [];
  const whistleCount = sideList.filter((sf) => sf.op_type === 'whistle_hole').length;
  if (whistleCount > 0) {
    tags.push(whistleCount > 1 ? `口哨孔×${whistleCount}` : '口哨孔×1');
  }
  const holeCount = sideList.filter((sf) => sf.op_type === 'countersunk_through' || sf.op_type === 'through_hole').length;
  if (holeCount > 0) {
    tags.push(`侧面孔×${holeCount}`);
  }
  return tags.length > 0 ? tags.join(' / ') : '纯下料';
}

/**
 * Unified part numbering shared between 《开料加工单》 and 《组装说明书》.
 * Machined groups retain their exact `group_index`; pure-cut profiles continue sequentially.
 */
export function buildUnifiedPartIndex(model, compileResult, profileNameOverrides = {}) {
  const profiles = model?.profiles || [];
  const profilesById = new Map(profiles.map((p) => [String(p.id), p]));
  const overrides = profileNameOverrides && typeof profileNameOverrides === 'object' ? profileNameOverrides : {};
  const parts = [];
  const byProfileId = new Map();
  const coveredIds = new Set();
  let maxNo = 0;

  // 1. Machined parts keep exact group_index from 《开料加工单》
  for (const grp of compileResult?.machining_groups || []) {
    const partNo = Number(grp.group_index);
    if (partNo > maxNo) maxNo = partNo;
    const pids = Array.isArray(grp.profile_ids) && grp.profile_ids.length
      ? grp.profile_ids.map(String)
      : (grp.sample_profile_id ? [String(grp.sample_profile_id)] : []);
    const info = {
      part_no: partNo,
      profile_type: grp.profile_type,
      display_spec: getProfileDisplaySpec(grp, overrides),
      section_w: Number(grp.section_w || 0),
      section_h: Number(grp.section_h || 0),
      length_mm: Number(grp.length_mm || 0),
      total_qty: pids.length || Number(grp.per_set_qty || 1),
      machining_summary: summarizeMachiningForManual(grp.end_features, grp.side_features),
      profile_ids: pids,
    };
    parts.push(info);
    for (const pid of pids) {
      coveredIds.add(pid);
      byProfileId.set(pid, info);
    }
  }

  // 2. Unmachined (pure-cut) profiles numbered consecutively after machined groups
  const plainGroups = new Map();
  for (const p of profiles) {
    const pid = String(p.id);
    if (coveredIds.has(pid)) continue;
    const lenR = round2(Number(p.length_mm || 0));
    const key = `${p.profile_type}|${round2(p.section_w)}|${round2(p.section_h)}|${lenR}`;
    if (!plainGroups.has(key)) {
      plainGroups.set(key, {
        profile_type: p.profile_type,
        section_w: Number(p.section_w || 0),
        section_h: Number(p.section_h || 0),
        length_mm: lenR,
        profile_ids: [],
      });
    }
    plainGroups.get(key).profile_ids.push(pid);
  }

  const sortedPlain = Array.from(plainGroups.values()).sort(
    (a, b) => a.length_mm - b.length_mm || a.profile_type.localeCompare(b.profile_type)
  );
  let nextNo = maxNo + 1;
  for (const pg of sortedPlain) {
    const info = {
      part_no: nextNo++,
      profile_type: pg.profile_type,
      display_spec: getProfileDisplaySpec(pg, overrides),
      section_w: pg.section_w,
      section_h: pg.section_h,
      length_mm: pg.length_mm,
      total_qty: pg.profile_ids.length,
      machining_summary: '纯下料',
      profile_ids: pg.profile_ids,
    };
    parts.push(info);
    for (const pid of pg.profile_ids) {
      byProfileId.set(pid, info);
    }
  }

  parts.sort((a, b) => a.part_no - b.part_no);
  return { parts, byProfileId };
}
