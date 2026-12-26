/**
 * Multi-product joint auto-annotation solver for aluminum extrusion frames.
 * Pure offline ES Module — zero DOM dependencies, zero external CDNs.
 *
 * Priority hierarchy (hard -> soft):
 *   P0. Physical zero conflict (verified via buildAssemblyPlan() DAG rules + compiler checks)
 *   P1. Maximize countersunk long screw (A)
 *   P2. Minimize elastic fastener (B): prefer A + C2 on opposing pairs, C1 before B on wrench blocks
 *   P3. Symmetry (X/Y/Z mirror equivalence classes) & same-face consistency
 */

import { RULES_CONFIG } from './rules.js';
import {
  compileMachining,
  buildUnifiedPartIndex,
  getValidWhistleFacePair,
  getDefaultWhistleFaceCount,
} from './compiler.js';
import {
  buildAssemblyPlan,
  splitConnectedComponents,
  requiresWhistlePreloadNut,
  findEndBlockerProfile,
  segmentIntersectsProfileOBB,
  TOOL_CLEARANCE_FACTOR,
} from './assembly_engine.js';

const ORTHOGONAL_GROUP = { A: 'AC', C: 'AC', B: 'BD', D: 'BD' };
const VALID_PROCESSES = new Set([
  'countersunk_long_screw',
  'through_short_screw_fastener',
  'double_whistle_hole',
]);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lenVec = (a) => Math.hypot(a[0], a[1], a[2]);
function normVec(a) {
  const l = lenVec(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [1, 0, 0];
}

function getBaseModule(sectionW, sectionH) {
  const rawBase = Math.min(Number(sectionW || 0), Number(sectionH || 0));
  if (rawBase <= 0) return 40;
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

function deepClone(obj) {
  return obj === undefined ? undefined : JSON.parse(JSON.stringify(obj));
}

function classifyAnnCode(ann) {
  const proc = ann?.process;
  if (proc === 'countersunk_long_screw') return 'A';
  if (proc === 'through_short_screw_fastener') return 'B';
  if (proc === 'double_whistle_hole') {
    return Number(ann?.whistle_face_count) === 2 ? 'C2' : 'C1';
  }
  return null;
}

function makeAnnA() {
  return { process: 'countersunk_long_screw' };
}

function makeAnnB() {
  return { process: 'through_short_screw_fastener' };
}

function makeAnnC2(pair) {
  return {
    process: 'double_whistle_hole',
    whistle_face_pair: pair,
    whistle_face_count: 2,
  };
}

function makeAnnC1(pair, sideIdx = 0) {
  return {
    process: 'double_whistle_hole',
    whistle_face_pair: pair,
    whistle_face_count: 1,
    whistle_single_side: sideIdx === 1 ? 1 : 0,
  };
}

function isSlotAligned(joint, dstP) {
  if (!dstP) return false;
  const w = Number(dstP.section_w || 0);
  const h = Number(dstP.section_h || 0);
  const crossDim = (joint.dst_face === 'A' || joint.dst_face === 'C') ? h : w;
  const base = getBaseModule(w, h);
  if (base <= 0 || crossDim <= 0) return true;
  const count = Math.max(1, Math.round(crossDim / base));
  const crossOff = Number(joint.dst_cross_offset_mm || 0);
  let minDev = Infinity;
  for (let i = 0; i < count; i++) {
    const center = ((i + 0.5) / count - 0.5) * crossDim;
    minDev = Math.min(minDev, Math.abs(crossOff - center));
  }
  return minDev <= 1.2;
}

function getWhistlePairNormals(pair, srcP) {
  const thickness = pair === 'A+C' ? Number(srcP.section_w || 40) : Number(srcP.section_h || 40);
  const normals = pair === 'A+C'
    ? [srcP.axis_x, scale(srcP.axis_x, -1)]
    : [srcP.axis_z, scale(srcP.axis_z, -1)];
  return { normals, halfDist: thickness / 2 };
}

/**
 * Probe geometric clearance for screws and whistle connectors on a single joint.
 */
function probeJointGeometry(j, profiles, profilesById) {
  const srcP = profilesById.get(String(j.src_profile_id));
  const dstP = profilesById.get(String(j.dst_profile_id));
  const pair = getValidWhistleFacePair(srcP, dstP);
  const defaultWhistleCount = getDefaultWhistleFaceCount(srcP, pair);
  if (!srcP || !dstP) {
    return {
      joint: j,
      srcP,
      dstP,
      pair,
      defaultWhistleCount,
      slotAligned: false,
      srcDir: [1, 0, 0],
      primaryAxis: 'X',
      screwBlockersA: [],
      screwBlockersB: [],
      whistleSlideBlockers: [0, 0],
      whistleWrenchBlockers: [0, 0],
      preloadBothBlocked: false,
    };
  }

  const base = getBaseModule(dstP.section_w, dstP.section_h);
  const srcBase = getBaseModule(srcP.section_w, srcP.section_h);
  const exclude = new Set([String(srcP.id), String(dstP.id)]);
  const n = normVec(j.normal_xyz || [1, 0, 0]);
  const thickness = (j.dst_face === 'A' || j.dst_face === 'C') ? Number(dstP.section_w) : Number(dstP.section_h);
  const oppPoint = sub(j.contact_point_xyz, scale(n, thickness));

  const checkRay = (p0, p1) => {
    const hits = [];
    for (const other of profiles) {
      const oid = String(other.id);
      if (exclude.has(oid)) continue;
      if (segmentIntersectsProfileOBB(p0, p1, other, 0.4)) hits.push(oid);
    }
    return hits;
  };

  const p0A = sub(oppPoint, scale(n, 1.0));
  const p1A = sub(oppPoint, scale(n, base * TOOL_CLEARANCE_FACTOR.countersunk_long_screw));
  const p1B = sub(oppPoint, scale(n, base * TOOL_CLEARANCE_FACTOR.through_short_screw_fastener));
  const screwBlockersA = checkRay(p0A, p1A);
  const screwBlockersB = checkRay(p0A, p1B);

  // Whistle side-by-side slide & wrench probes
  const { normals, halfDist } = getWhistlePairNormals(pair, srcP);
  const awayDir = j.src_end === 'start' ? srcP.axis_y : scale(srcP.axis_y, -1);
  const srcEndPt = j.src_end === 'start' ? srcP.start_xyz : srcP.end_xyz;
  const relSlot = sub(j.contact_point_xyz, srcP.start_xyz);
  const slideLen = Math.max(35, base * 1.3);
  const slideOutClearance = Math.max(25, base * 0.85);
  const slidePlanePt = add(j.contact_point_xyz, scale(awayDir, Math.min(base * 0.3, srcP.length_mm * 0.15)));
  const distStart = Math.min(18, srcP.length_mm * 0.25);
  const distHole = Math.min(33, srcP.length_mm * 0.4);
  const wrenchOff = Math.max(2.0, srcBase * 0.15);
  const wClearLen = base * TOOL_CLEARANCE_FACTOR.double_whistle_hole;

  const whistleSlideBlockers = [[], []];
  const whistleWrenchBlockers = [[], []];
  for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
    const normal = normals[sideIdx];
    const align = dot(normal, dstP.axis_y);
    const slideDir = align >= 0 ? dstP.axis_y : scale(dstP.axis_y, -1);
    const distToSrcFace = Math.max(1.0, halfDist - dot(relSlot, normal));
    const sp0 = add(slidePlanePt, scale(slideDir, distToSrcFace + 1.0));
    const sp1 = add(slidePlanePt, scale(slideDir, Math.max(distToSrcFace + slideOutClearance, slideLen)));
    whistleSlideBlockers[sideIdx] = checkRay(sp0, sp1);

    const isX = Math.abs(dot(normal, srcP.axis_x)) > 0.9;
    const perpAxis = isX ? srcP.axis_z : srcP.axis_x;
    const perpCoord = dot(relSlot, perpAxis);
    const slotSurfacePt = add(add(srcEndPt, scale(perpAxis, perpCoord)), scale(normal, halfDist + wrenchOff));
    const wp0 = add(slotSurfacePt, scale(awayDir, distStart));
    const wp1 = add(slotSurfacePt, scale(awayDir, distHole + wClearLen));
    whistleWrenchBlockers[sideIdx] = checkRay(wp0, wp1);
  }

  let preloadBothBlocked = false;
  if (requiresWhistlePreloadNut(dstP)) {
    const startBlocker = findEndBlockerProfile(dstP, 'start', exclude, profiles);
    const endBlocker = findEndBlockerProfile(dstP, 'end', exclude, profiles);
    preloadBothBlocked = Boolean(startBlocker && endBlocker);
  }

  // Dominant world axis of the source bar
  const ax = Math.abs(srcP.axis_y ? srcP.axis_y[0] : 0);
  const ay = Math.abs(srcP.axis_y ? srcP.axis_y[1] : 0);
  const az = Math.abs(srcP.axis_y ? srcP.axis_y[2] : 0);
  const primaryAxis = ax >= ay && ax >= az ? 'X' : (az >= ay ? 'Z' : 'Y');

  return {
    joint: j,
    srcP,
    dstP,
    pair,
    defaultWhistleCount,
    slotAligned: isSlotAligned(j, dstP),
    srcDir: srcP.axis_y || [1, 0, 0],
    primaryAxis,
    screwBlockersA,
    screwBlockersB,
    whistleSlideBlockers,
    whistleWrenchBlockers,
    preloadBothBlocked,
  };
}

function getBestWhistleSide(probe) {
  const s0 = probe.whistleSlideBlockers[0].length + probe.whistleWrenchBlockers[0].length;
  const s1 = probe.whistleSlideBlockers[1].length + probe.whistleWrenchBlockers[1].length;
  return s1 < s0 ? 1 : 0;
}

function makeBestWhistle(probe, preferDouble = true) {
  if (!probe || !probe.slotAligned) return null;
  if (preferDouble) {
    // Always attempt C2 (double-face whistle) first; verifyAndRepair() degrades to C1
    // only if buildAssemblyPlan() detects a real single-side sequential obstruction.
    return makeAnnC2(probe.pair);
  }
  const bestSide = getBestWhistleSide(probe);
  return makeAnnC1(probe.pair, bestSide);
}

/**
 * Detect orthogonal same-cavity pairs and collinear opposing pairs on each destination bar.
 */
function buildConflictPairs(joints, profilesById) {
  const byDst = new Map();
  for (const j of joints) {
    const dId = String(j.dst_profile_id);
    if (!byDst.has(dId)) byDst.set(dId, []);
    byDst.get(dId).push(j);
  }
  const orthoPairs = [];
  const opposingPairs = [];
  for (const [dstId, list] of byDst.entries()) {
    const dstP = profilesById.get(dstId);
    const base = dstP ? getBaseModule(dstP.section_w, dstP.section_h) : 40;
    const windowMm = Math.max(15, base * 0.4);
    const crossWindowMm = Math.max(15, base * 0.45);
    for (let i = 0; i < list.length; i++) {
      for (let k = i + 1; k < list.length; k++) {
        const a = list[i];
        const b = list[k];
        if (Math.abs(Number(a.dst_offset_mm || 0) - Number(b.dst_offset_mm || 0)) >= windowMm) continue;
        if (ORTHOGONAL_GROUP[a.dst_face] !== ORTHOGONAL_GROUP[b.dst_face]) {
          orthoPairs.push([a.joint_id, b.joint_id]);
        } else if (a.dst_face !== b.dst_face) {
          const dCross = Math.abs(Number(a.dst_cross_offset_mm || 0) - Number(b.dst_cross_offset_mm || 0));
          if (dCross < crossWindowMm) {
            opposingPairs.push([a.joint_id, b.joint_id]);
          }
        }
      }
    }
  }
  return { orthoPairs, opposingPairs };
}

/**
 * Detect X / Y / Z geometric mirror planes (1mm tolerance) and group mirrored joints via Union-Find.
 */
function detectSymmetryGroups(profiles, joints, tolMm = 1.0) {
  if (!profiles.length || !joints.length) {
    return { symAxes: [], jointPairs: [], groupOfJoint: new Map(), groups: [] };
  }
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const p of profiles) {
    for (const pt of [p.start_xyz, p.end_xyz]) {
      if (!Array.isArray(pt) || pt.length < 3) continue;
      minX = Math.min(minX, pt[0]); maxX = Math.max(maxX, pt[0]);
      minY = Math.min(minY, pt[1]); maxY = Math.max(maxY, pt[1]);
      minZ = Math.min(minZ, pt[2]); maxZ = Math.max(maxZ, pt[2]);
    }
  }
  const center = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
  const mirrorPt = (pt, axIdx) => {
    const out = [pt[0], pt[1], pt[2]];
    out[axIdx] = 2 * center[axIdx] - pt[axIdx];
    return out;
  };
  const mirrorVec = (v, axIdx) => {
    const out = [v[0], v[1], v[2]];
    out[axIdx] = -out[axIdx];
    return out;
  };
  const ptDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  const symAxes = [];
  for (let axIdx = 0; axIdx < 3; axIdx++) {
    const axisName = axIdx === 0 ? 'X' : (axIdx === 1 ? 'Y' : 'Z');
    let allMatched = true;
    for (const p of profiles) {
      const ms = mirrorPt(p.start_xyz, axIdx);
      const me = mirrorPt(p.end_xyz, axIdx);
      const found = profiles.some((q) => {
        if (q.profile_type !== p.profile_type) return false;
        const dDirect = Math.max(ptDist(ms, q.start_xyz), ptDist(me, q.end_xyz));
        const dFlip = Math.max(ptDist(ms, q.end_xyz), ptDist(me, q.start_xyz));
        return Math.min(dDirect, dFlip) <= tolMm;
      });
      if (!found) {
        allMatched = false;
        break;
      }
    }
    if (allMatched) symAxes.push({ axIdx, name: axisName });
  }

  // Union-Find over mirrored joint pairs
  const parent = new Map(joints.map((j) => [j.joint_id, j.joint_id]));
  const find = (x) => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)));
      x = parent.get(x);
    }
    return x;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(rb, ra);
  };

  const pairSeen = new Set();
  const jointPairs = [];
  const jTol = Math.max(1.5, tolMm * 1.5);
  for (const { axIdx } of symAxes) {
    for (let i = 0; i < joints.length; i++) {
      const a = joints[i];
      const mp = mirrorPt(a.contact_point_xyz, axIdx);
      const mn = mirrorVec(normVec(a.normal_xyz || [1, 0, 0]), axIdx);
      for (let k = i + 1; k < joints.length; k++) {
        const b = joints[k];
        if (ptDist(mp, b.contact_point_xyz) <= jTol) {
          const bn = normVec(b.normal_xyz || [1, 0, 0]);
          if (dot(mn, bn) > 0.92) {
            const pk = `${a.joint_id}|${b.joint_id}`;
            if (!pairSeen.has(pk)) {
              pairSeen.add(pk);
              jointPairs.push([a.joint_id, b.joint_id]);
            }
            union(a.joint_id, b.joint_id);
          }
        }
      }
    }
  }

  const groupMap = new Map();
  const groupOfJoint = new Map();
  for (const j of joints) {
    const r = find(j.joint_id);
    if (!groupMap.has(r)) groupMap.set(r, []);
    groupMap.get(r).push(j.joint_id);
    groupOfJoint.set(j.joint_id, r);
  }
  return { symAxes: symAxes.map((x) => x.name), jointPairs, groupOfJoint, groups: Array.from(groupMap.values()) };
}

function chooseOpposingPrimary(ja, jb, probeMap, preferredAxis) {
  const pa = probeMap.get(ja.joint_id);
  const pb = probeMap.get(jb.joint_id);
  const aBlocked = pa.screwBlockersA.length;
  const bBlocked = pb.screwBlockersA.length;
  if (aBlocked !== bBlocked) return aBlocked < bBlocked ? ja.joint_id : jb.joint_id;

  // Deterministic tie-break favoring consistent side along preferred axis
  const axIdx = preferredAxis === 'Z' ? 2 : 0;
  const ca = Number(ja.contact_point_xyz?.[axIdx] ?? 0);
  const cb = Number(jb.contact_point_xyz?.[axIdx] ?? 0);
  if (Math.abs(ca - cb) > 0.5) return ca < cb ? ja.joint_id : jb.joint_id;
  return ja.joint_id < jb.joint_id ? ja.joint_id : jb.joint_id;
}

function chooseOrthogonalPrimary(ja, jb, probeMap, preferredAxis) {
  const pa = probeMap.get(ja.joint_id);
  const pb = probeMap.get(jb.joint_id);
  // In Scheme X (left-mid-right frames in YZ plane), X-axis crossbars clamp frames LAST -> get A.
  // In Scheme Z (front-mid-back frames in XY plane), Z-axis crossbars clamp frames LAST -> get A.
  const aPref = pa.primaryAxis === preferredAxis ? 2 : (pa.primaryAxis === 'Y' ? 1 : 0);
  const bPref = pb.primaryAxis === preferredAxis ? 2 : (pb.primaryAxis === 'Y' ? 1 : 0);
  if (aPref !== bPref) return aPref > bPref ? ja.joint_id : jb.joint_id;

  const aBlocked = pa.screwBlockersA.length;
  const bBlocked = pb.screwBlockersA.length;
  if (aBlocked !== bBlocked) return aBlocked < bBlocked ? ja.joint_id : jb.joint_id;
  return ja.joint_id < jb.joint_id ? ja.joint_id : jb.joint_id;
}

function isScrewCode(code) {
  return code === 'A' || code === 'B';
}

/**
 * Hard P0 check: find collinear opposing pairs where BOTH sides use through-face
 * screw processes (A+A, A+B, B+A, B+B). Physically mutually exclusive on a single beam.
 */
function findOpposingInterlocks(opposingPairs, assignments) {
  const bad = [];
  for (const [idA, idB] of opposingPairs || []) {
    const ca = classifyAnnCode(assignments?.[idA]);
    const cb = classifyAnnCode(assignments?.[idB]);
    if (isScrewCode(ca) && isScrewCode(cb)) {
      bad.push([idA, idB]);
    }
  }
  return bad;
}

/**
 * Generate an initial candidate assignment using P1/P2/P3 priorities and locked manual constraints.
 */
function buildInitialAssignments({
  joints,
  probeMap,
  orthoPairs,
  opposingPairs,
  lockedMap,
  symmetry,
  preferredAxis,
  preferWhistleOverB,
}) {
  const jointById = new Map(joints.map((j) => [j.joint_id, j]));
  const assignments = {};
  const roleById = new Map(); // 'primary' (want A) | 'secondary_opposing' (want C2->C1) | 'secondary_ortho' (want B or C2->C1)

  // Seed locked manual annotations verbatim
  for (const [jid, ann] of lockedMap.entries()) {
    assignments[jid] = deepClone(ann);
  }

  // Step 1: Resolve collinear opposing pairs first (P0 hard rule: NEVER A+A, A+B, B+A, or B+B!)
  const opposingPartnerMap = new Map();
  for (const [idA, idB] of opposingPairs) {
    if (!opposingPartnerMap.has(idA)) opposingPartnerMap.set(idA, new Set());
    if (!opposingPartnerMap.has(idB)) opposingPartnerMap.set(idB, new Set());
    opposingPartnerMap.get(idA).add(idB);
    opposingPartnerMap.get(idB).add(idA);

    const la = lockedMap.has(idA);
    const lb = lockedMap.has(idB);
    if (la && lb) continue;
    if (la) {
      const codeA = classifyAnnCode(lockedMap.get(idA));
      // If locked side uses ANY screw (A or B), unlocked opposite side MUST use whistle (C2->C1)
      roleById.set(idB, isScrewCode(codeA) ? 'secondary_opposing' : 'primary');
      continue;
    }
    if (lb) {
      const codeB = classifyAnnCode(lockedMap.get(idB));
      roleById.set(idA, isScrewCode(codeB) ? 'secondary_opposing' : 'primary');
      continue;
    }
    const primaryId = chooseOpposingPrimary(jointById.get(idA), jointById.get(idB), probeMap, preferredAxis);
    const secondaryId = primaryId === idA ? idB : idA;
    if (roleById.get(primaryId) !== 'secondary_opposing' && roleById.get(primaryId) !== 'secondary_ortho') {
      roleById.set(primaryId, 'primary');
    }
    roleById.set(secondaryId, 'secondary_opposing');
  }

  // Step 2: Resolve orthogonal same-cavity pairs (never A+A, and NEVER turn an opposing pair into A+B or B+B!)
  for (const [idA, idB] of orthoPairs) {
    const la = lockedMap.has(idA);
    const lb = lockedMap.has(idB);
    if (la && lb) continue;
    if (la) {
      const codeA = classifyAnnCode(lockedMap.get(idA));
      if (codeA === 'A' && !roleById.get(idB)?.startsWith('secondary')) {
        roleById.set(idB, opposingPartnerMap.has(idB) ? 'secondary_opposing' : 'secondary_ortho');
      } else if (codeA !== 'A' && !roleById.has(idB)) {
        roleById.set(idB, 'primary');
      }
      continue;
    }
    if (lb) {
      const codeB = classifyAnnCode(lockedMap.get(idB));
      if (codeB === 'A' && !roleById.get(idA)?.startsWith('secondary')) {
        roleById.set(idA, opposingPartnerMap.has(idA) ? 'secondary_opposing' : 'secondary_ortho');
      } else if (codeB !== 'A' && !roleById.has(idA)) {
        roleById.set(idA, 'primary');
      }
      continue;
    }
    const ra = roleById.get(idA);
    const rb = roleById.get(idB);
    if (ra?.startsWith('secondary') && !rb?.startsWith('secondary')) {
      roleById.set(idB, 'primary');
      continue;
    }
    if (rb?.startsWith('secondary') && !ra?.startsWith('secondary')) {
      roleById.set(idA, 'primary');
      continue;
    }
    if (ra?.startsWith('secondary') && rb?.startsWith('secondary')) {
      continue;
    }
    const primaryId = chooseOrthogonalPrimary(jointById.get(idA), jointById.get(idB), probeMap, preferredAxis);
    const secondaryId = primaryId === idA ? idB : idA;

    // Low-whistle mixed T-junction optimization (matches human best practice A + B + C2):
    // When one member is already an opposing pair's `primary` (A) and the other is a plain
    // non-opposing orthogonal tie, keep the opposing `primary` as A and downgrade the plain tie to B
    // instead of turning both opposing ends into C2+C2 (halves whistle count with zero interlocks!).
    const secIsOppPrimary =
      !preferWhistleOverB &&
      roleById.get(secondaryId) === 'primary' &&
      opposingPartnerMap.has(secondaryId);
    const priIsNonOpposing = !opposingPartnerMap.has(primaryId);
    if (secIsOppPrimary && priIsNonOpposing) {
      roleById.set(secondaryId, 'primary');
      roleById.set(primaryId, 'secondary_ortho');
      continue;
    }

    roleById.set(primaryId, 'primary');
    // Crucial P0 guard: if secondaryId participates in a collinear opposing pair,
    // use whistle C2 ('secondary_opposing') instead of 'secondary_ortho' (B) to avoid A+B opposing interlock!
    roleById.set(secondaryId, opposingPartnerMap.has(secondaryId) ? 'secondary_opposing' : 'secondary_ortho');
  }

  // Step 3: Materialize initial annotations WITHOUT static finished-state wrench rejection.
  // Real sequential tool_clearance & whistle obstructions are verified by buildAssemblyPlan()
  // inside verifyAndRepair(), so bars installed before nearby parallel beams keep long screw A.
  const assignForRole = (jid, role) => {
    const probe = probeMap.get(jid);
    if (!probe) return makeAnnA();

    if (role === 'secondary_opposing') {
      // Opposing collinear pairs: prefer A + C2 (double-face whistle); C1 only if sequential check blocks one side
      return makeBestWhistle(probe, true) || makeAnnB();
    }

    if (role === 'secondary_ortho') {
      if (preferWhistleOverB) {
        // Whistle-first alternative (Scheme C): always try C2 before C1
        return makeBestWhistle(probe, true) || makeAnnB();
      }
      // Classic A+B mainstay: always start with B; whistle C2/C1 only as sequential fallback
      return makeAnnB();
    }

    // Default / primary role: P1 -> always start with long screw A and let sequential verification judge
    return makeAnnA();
  };

  for (const j of joints) {
    if (lockedMap.has(j.joint_id)) continue;
    assignments[j.joint_id] = assignForRole(j.joint_id, roleById.get(j.joint_id) || 'primary');
  }

  // Step 4: P3 Symmetry alignment (only harmonize unlocked members without reducing A or increasing B)
  for (const grpIds of symmetry.groups) {
    if (grpIds.length <= 1) continue;
    const codeCounts = new Map();
    let sampleByCode = new Map();
    for (const jid of grpIds) {
      const code = classifyAnnCode(assignments[jid]);
      if (!code) continue;
      codeCounts.set(code, (codeCounts.get(code) || 0) + 1);
      if (!sampleByCode.has(code)) sampleByCode.set(code, assignments[jid]);
    }
    // Only harmonize between C1/C2 variants or locked hint when no pair conflict is violated
    const lockedHint = grpIds.find((jid) => lockedMap.has(jid));
    if (lockedHint) {
      const hintAnn = lockedMap.get(lockedHint);
      const hintCode = classifyAnnCode(hintAnn);
      if (hintCode === 'C1' || hintCode === 'C2') {
        for (const jid of grpIds) {
          if (lockedMap.has(jid)) continue;
          const curCode = classifyAnnCode(assignments[jid]);
          if (curCode === 'C1' || curCode === 'C2') {
            const p = probeMap.get(jid);
            if (p.slotAligned) {
              assignments[jid] = hintCode === 'C2' ? makeAnnC2(p.pair) : makeAnnC1(p.pair, getBestWhistleSide(p));
            }
          }
        }
      }
    }
  }

  return assignments;
}

/**
 * Extract active physical DAG violations from a plan returned by buildAssemblyPlan().
 */
function findActiveViolations(plan, jointsById) {
  const nonEmpty = (plan?.steps || []).filter((st) => (st.new_profile_ids || []).length > 0 && !st.is_overview);
  const profileToStepIdx = new Map();
  const mergeArrivalStep = new Map();
  const jointToStepIdx = new Map();

  nonEmpty.forEach((st, idx) => {
    const newIds = (st.new_profile_ids || []).map(String);
    const visIds = new Set((st.visible_profile_ids || [...(st.existing_profile_ids || []), ...newIds]).map(String));
    const isMerge = (st.step_kind || st.kind) === 'merge';
    for (const pid of newIds) {
      if (!profileToStepIdx.has(pid)) profileToStepIdx.set(pid, idx);
      if (isMerge) mergeArrivalStep.set(pid, idx);
    }
    for (const jid of st.joint_ids || []) {
      const j = jointsById.get(String(jid));
      if (j && visIds.has(String(j.src_profile_id)) && visIds.has(String(j.dst_profile_id))) {
        jointToStepIdx.set(String(jid), idx);
      }
    }
  });
  const checkBlockerStep = (pid) => {
    const k = String(pid);
    return mergeArrivalStep.has(k) ? mergeArrivalStep.get(k) : profileToStepIdx.get(k);
  };

  const violations = [];
  const sequenceHints = [];
  for (const e of plan?.dag?.edges || []) {
    if (e.rule === 'short_before_long') {
      const jFrom = e.from.slice(2);
      const jTo = e.to.slice(2);
      const a = jointToStepIdx.get(jFrom);
      const b = jointToStepIdx.get(jTo);
      if (a !== undefined && b !== undefined && a > b) {
        violations.push({ rule: e.rule, joint_id: jFrom, other_joint_id: jTo, reason: e.reason });
      }
    } else if (e.rule === 'tool_clearance' || e.rule === 'whistle_slide_clearance' || e.rule === 'whistle_slot_entry') {
      const jFrom = e.from.slice(2);
      const pTo = e.to.slice(2);
      const a = jointToStepIdx.get(jFrom);
      const b = checkBlockerStep(pTo);
      if (a !== undefined && b !== undefined) {
        const reasonStr = String(e.reason || '');
        const isOrderingHint =
          e.rule === 'tool_clearance' &&
          reasonStr.includes('先完成') &&
          reasonStr.includes('再安装型材');
        if (a === b && isOrderingHint) {
          // Same-step sibling bar: truly reorderable inside the step (lock screw first, then place bar).
          sequenceHints.push({ rule: e.rule, joint_id: jFrom, blocker_profile_id: pTo, reason: e.reason });
        } else if (a > b) {
          // Blocker is ALREADY installed in a strictly earlier step: real hard wrench/clearance conflict!
          violations.push({ rule: e.rule, joint_id: jFrom, blocker_profile_id: pTo, reason: e.reason });
        }
      }
    }
  }
  const cycleJointIds = new Set();
  for (const cyc of plan?.dag?.cycles || []) {
    for (const n of cyc || []) {
      if (String(n).startsWith('j:')) cycleJointIds.add(String(n).slice(2));
    }
  }
  return { violations, sequenceHints, cycleJointIds };
}

function getRepairAlternatives(curAnn, rule, probe, hasPairConflict) {
  const code = classifyAnnCode(curAnn);
  const alts = [];
  if (!probe) return alts;

  if (rule === 'short_before_long') {
    if (code === 'B') {
      if (probe.slotAligned) {
        alts.push(makeAnnC2(probe.pair));
        alts.push(makeAnnC1(probe.pair, getBestWhistleSide(probe)));
      }
    }
    return alts;
  }

  if (rule === 'tool_clearance') {
    if (code === 'A') {
      alts.push(makeAnnB());
      if (probe.slotAligned) {
        const best = getBestWhistleSide(probe);
        alts.push(makeAnnC2(probe.pair));
        alts.push(makeAnnC1(probe.pair, best));
        alts.push(makeAnnC1(probe.pair, 1 - best));
      }
    } else if (code === 'B') {
      if (probe.slotAligned) {
        const best = getBestWhistleSide(probe);
        alts.push(makeAnnC2(probe.pair));
        alts.push(makeAnnC1(probe.pair, best));
        alts.push(makeAnnC1(probe.pair, 1 - best));
      }
    } else if (code === 'C2') {
      const best = getBestWhistleSide(probe);
      alts.push(makeAnnC1(probe.pair, best));
      alts.push(makeAnnC1(probe.pair, 1 - best));
      alts.push(makeAnnB());
    } else if (code === 'C1') {
      const curSide = Number(curAnn?.whistle_single_side) === 1 ? 1 : 0;
      alts.push(makeAnnC1(probe.pair, 1 - curSide));
      alts.push(makeAnnB());
    }
    return alts;
  }

  if (rule === 'whistle_slide_clearance') {
    if (code === 'C2') {
      const best = getBestWhistleSide(probe);
      alts.push(makeAnnC1(probe.pair, best));
      alts.push(makeAnnC1(probe.pair, 1 - best));
      alts.push(makeAnnB());
      if (!hasPairConflict) alts.push(makeAnnA());
    } else if (code === 'C1') {
      const curSide = Number(curAnn?.whistle_single_side) === 1 ? 1 : 0;
      alts.push(makeAnnC1(probe.pair, 1 - curSide));
      alts.push(makeAnnB());
      if (!hasPairConflict) alts.push(makeAnnA());
    }
    return alts;
  }

  if (rule === 'whistle_slot_entry') {
    if (!hasPairConflict) alts.push(makeAnnA());
    alts.push(makeAnnB());
    return alts;
  }

  // Fallback for compiler slot_misaligned or cycle breaking
  if (code === 'C2' || code === 'C1') {
    alts.push(makeAnnB());
    if (!hasPairConflict) alts.push(makeAnnA());
  } else if (code === 'A') {
    alts.push(makeAnnB());
    if (probe.slotAligned) {
      const best = getBestWhistleSide(probe);
      alts.push(makeAnnC2(probe.pair));
      alts.push(makeAnnC1(probe.pair, best));
    }
  }
  return alts;
}

function buildExhaustiveCandidates(probe, hasPairConflict) {
  const list = [];
  if (!hasPairConflict) list.push(makeAnnA());
  list.push(makeAnnB());
  if (probe?.slotAligned) {
    const primaryPair = probe.pair;
    const altPair = primaryPair === 'A+C' ? 'B+D' : 'A+C';
    const best = getBestWhistleSide(probe);
    list.push(makeAnnC2(primaryPair));
    list.push(makeAnnC2(altPair));
    list.push(makeAnnC1(primaryPair, best));
    list.push(makeAnnC1(primaryPair, 1 - best));
    list.push(makeAnnC1(altPair, 0));
    list.push(makeAnnC1(altPair, 1));
  }
  return list;
}

/**
 * Backward verify & iteratively repair physical conflicts using buildAssemblyPlan().
 */
function verifyAndRepair({
  subModel,
  compJoints,
  assignments,
  lockedMap,
  probeMap,
  pairConflictJoints,
  opposingPairs = [],
  spanAxisMode,
  maxIterations,
}) {
  const jointsById = new Map(compJoints.map((j) => [j.joint_id, j]));
  const working = deepClone(assignments);
  const unresolvedMap = new Map();

  // P0: Immediately eliminate any opposing A+A / A+B / B+A / B+B interlock on unlocked sides
  const fixOpposingInterlocks = (annMap) => {
    let fixed = false;
    for (const [idA, idB] of findOpposingInterlocks(opposingPairs, annMap)) {
      const target = !lockedMap.has(idB) ? idB : (!lockedMap.has(idA) ? idA : null);
      if (!target) continue;
      const probe = probeMap.get(target);
      if (probe?.slotAligned) {
        annMap[target] = makeAnnC2(probe.pair);
        fixed = true;
      }
    }
    return fixed;
  };
  fixOpposingInterlocks(working);

  const evalState = (annMap) => {
    const plan = buildAssemblyPlan(subModel, compJoints, annMap, null, { span_axis_mode: spanAxisMode });
    const { violations, cycleJointIds } = findActiveViolations(plan, jointsById);
    const compileRes = compileMachining(subModel, compJoints, annMap, [], RULES_CONFIG);
    const slotErrors = (compileRes.conflicts || []).filter((c) => c.type === 'slot_misaligned');
    const interlocks = findOpposingInterlocks(opposingPairs, annMap);
    const score = violations.length + (plan.dag?.cycles?.length || 0) * 5 + slotErrors.length + interlocks.length * 10;
    return { plan, violations, cycleJointIds, compileRes, slotErrors, interlocks, score };
  };

  let state = evalState(working);
  const maxSweepRounds = Math.max(maxIterations, 4);

  for (let iter = 0; iter < maxSweepRounds; iter++) {
    if (state.score === 0) break;
    let changedAny = false;

    // 1. Repair compiler slot_misaligned errors first
    for (const err of state.slotErrors) {
      for (const jid of err.sources || []) {
        if (lockedMap.has(jid) || !working[jid]) continue;
        const probe = probeMap.get(jid);
        const curCode = classifyAnnCode(working[jid]);
        if (curCode === 'C1' || curCode === 'C2') {
          const next = (!pairConflictJoints.has(jid) && probe?.screwBlockersA.length === 0) ? makeAnnA() : makeAnnB();
          working[jid] = next;
          changedAny = true;
        }
      }
    }

    // 2. Repair active DAG physical violations greedily
    for (const v of state.violations) {
      const targetId = v.joint_id;
      if (lockedMap.has(targetId) || !working[targetId]) continue;
      const probe = probeMap.get(targetId);
      const alts = getRepairAlternatives(working[targetId], v.rule, probe, pairConflictJoints.has(targetId));
      let bestAnn = null;
      let bestEval = state;

      for (const alt of alts) {
        const prev = working[targetId];
        working[targetId] = alt;
        const candEval = evalState(working);
        working[targetId] = prev;
        if (candEval.score < bestEval.score) {
          bestEval = candEval;
          bestAnn = alt;
        }
      }

      // Special case for short_before_long: try swapping B <-> A roles if both unlocked
      if (!bestAnn && v.rule === 'short_before_long' && v.other_joint_id && !lockedMap.has(v.other_joint_id)) {
        const prevA = working[v.joint_id];
        const prevB = working[v.other_joint_id];
        if (classifyAnnCode(prevA) === 'B' && classifyAnnCode(prevB) === 'A') {
          working[v.joint_id] = prevB;
          working[v.other_joint_id] = prevA;
          const swapEval = evalState(working);
          if (swapEval.score < state.score) {
            state = swapEval;
            changedAny = true;
            continue;
          }
          working[v.joint_id] = prevA;
          working[v.other_joint_id] = prevB;
        }
      }

      if (bestAnn) {
        working[targetId] = bestAnn;
        state = bestEval;
        changedAny = true;
      }
    }

    // 3. Break deadlock cycles if any remain
    if (state.cycleJointIds.size > 0) {
      for (const jid of state.cycleJointIds) {
        if (lockedMap.has(jid) || !working[jid]) continue;
        const alts = getRepairAlternatives(working[jid], 'cycle', probeMap.get(jid), pairConflictJoints.has(jid));
        for (const alt of alts) {
          const prev = working[jid];
          working[jid] = alt;
          const candEval = evalState(working);
          if (candEval.score < state.score) {
            state = candEval;
            changedAny = true;
            break;
          }
          working[jid] = prev;
        }
      }
    }

    if (!changedAny) {
      state = evalState(working);
      break;
    }
  }

  // 4. Exhaustive per-joint fallback sweep before declaring any joint unresolved!
  // Tries full ordered list A -> B -> C2(A+C/B+D) -> C1(both sides/pairs) against BOTH the candidate
  // axis and conflict-minimizing `auto` assembly order so no pseudo dead-end slips through.
  if (state.violations.length > 0 || state.cycleJointIds.size > 0) {
    const candidateIds = new Set();
    for (const v of state.violations) {
      if (!lockedMap.has(v.joint_id) && working[v.joint_id]) candidateIds.add(v.joint_id);
    }
    for (const jid of state.cycleJointIds) {
      if (!lockedMap.has(jid) && working[jid]) candidateIds.add(jid);
    }
    const evalAxis = (annMap, axisMode) => {
      const plan = buildAssemblyPlan(subModel, compJoints, annMap, null, { span_axis_mode: axisMode });
      const { violations, cycleJointIds } = findActiveViolations(plan, jointsById);
      const compileRes = compileMachining(subModel, compJoints, annMap, [], RULES_CONFIG);
      const slotErrors = (compileRes.conflicts || []).filter((c) => c.type === 'slot_misaligned');
      const score = violations.length + (plan.dag?.cycles?.length || 0) * 5 + slotErrors.length;
      return { plan, violations, cycleJointIds, compileRes, slotErrors, score };
    };
    for (const jid of candidateIds) {
      const probe = probeMap.get(jid);
      const exList = buildExhaustiveCandidates(probe, pairConflictJoints.has(jid));
      const prev = working[jid];
      const prevHasSelfBad =
        state.violations.some((vv) => vv.joint_id === jid) || state.cycleJointIds.has(jid);
      if (!prevHasSelfBad) continue;

      let chosenAnn = null;
      let chosenEval = null;
      // Pass 4a: try under candidate's own spanAxisMode
      for (const alt of exList) {
        working[jid] = alt;
        const candEval = evalState(working);
        const selfSlotErr = candEval.slotErrors.some((e) => (e.sources || []).includes(jid));
        const selfViol = candEval.violations.some((vv) => vv.joint_id === jid);
        const selfCycle = candEval.cycleJointIds.has(jid);
        if (!selfSlotErr && !selfViol && !selfCycle && candEval.score <= state.score) {
          chosenAnn = alt;
          chosenEval = candEval;
          break; // preserves strict priority A -> B -> C2 -> C1
        }
      }
      // Pass 4b: if still blocked under rigid spanAxisMode, check conflict-minimizing `auto` order
      if (!chosenAnn && spanAxisMode !== 'auto') {
        const baseAuto = evalAxis({ ...working, [jid]: prev }, 'auto');
        for (const alt of exList) {
          working[jid] = alt;
          const candAuto = evalAxis(working, 'auto');
          const selfSlotErr = candAuto.slotErrors.some((e) => (e.sources || []).includes(jid));
          const selfViol = candAuto.violations.some((vv) => vv.joint_id === jid);
          const selfCycle = candAuto.cycleJointIds.has(jid);
          if (!selfSlotErr && !selfViol && !selfCycle && candAuto.score <= baseAuto.score) {
            chosenAnn = alt;
            chosenEval = candAuto;
            break; // preserves strict priority A -> B -> C2 -> C1
          }
        }
      }
      if (chosenAnn && chosenEval) {
        working[jid] = chosenAnn;
        state = chosenEval;
      } else {
        working[jid] = prev;
      }
    }
  }

  // 5. Coupled batch fallback: if multiple violating joints lock each other into a local minimum
  // (e.g. tightly spaced double parallel beams + middle mullions under a single axis),
  // test upgrading the entire violating batch together to C2 (then B) under `auto` assembly order.
  if (state.violations.length > 0 || state.cycleJointIds.size > 0) {
    const badIds = Array.from(
      new Set([
        ...state.violations.map((v) => v.joint_id),
        ...Array.from(state.cycleJointIds),
      ])
    ).filter((jid) => !lockedMap.has(jid) && working[jid]);

    if (badIds.length >= 2) {
      const evalAxis = (annMap, axisMode) => {
        const plan = buildAssemblyPlan(subModel, compJoints, annMap, null, { span_axis_mode: axisMode });
        const { violations, cycleJointIds } = findActiveViolations(plan, jointsById);
        const compileRes = compileMachining(subModel, compJoints, annMap, [], RULES_CONFIG);
        const slotErrors = (compileRes.conflicts || []).filter((c) => c.type === 'slot_misaligned');
        const score = violations.length + (plan.dag?.cycles?.length || 0) * 5 + slotErrors.length;
        return { plan, violations, cycleJointIds, compileRes, slotErrors, score };
      };
      for (const batchMode of ['B', 'C2']) {
        const candidate = deepClone(working);
        let modified = false;
        for (const jid of badIds) {
          const probe = probeMap.get(jid);
          if (batchMode === 'B') {
            // Never set B if it would create an opposing screw interlock
            const oppBad = opposingPairs.some(([a, b]) => {
              const other = a === jid ? b : (b === jid ? a : null);
              return other ? isScrewCode(classifyAnnCode(candidate[other])) : false;
            });
            if (oppBad) continue;
            candidate[jid] = makeAnnB();
            modified = true;
          } else if (probe?.slotAligned) {
            candidate[jid] = makeAnnC2(probe.pair);
            modified = true;
          }
        }
        if (!modified) continue;
        const candEval = evalAxis(candidate, 'auto');
        if (candEval.score < state.score) {
          Object.assign(working, candidate);
          state = candEval;
          if (state.score === 0) break;
        }
      }
    }
  }

  // Final dead-end check: cross-verify with conflict-minimizing `auto` assembly order first
  // so joints that are 100% buildable under another step order aren't falsely marked unresolved.
  if (state.violations.length > 0 || state.cycleJointIds.size > 0) {
    const autoPlan = buildAssemblyPlan(subModel, compJoints, working, null, { span_axis_mode: 'auto' });
    const autoCheck = findActiveViolations(autoPlan, jointsById);
    const autoScore = autoCheck.violations.length + (autoPlan.dag?.cycles?.length || 0) * 5;
    if (autoScore < state.score) {
      state = {
        ...state,
        plan: autoPlan,
        violations: autoCheck.violations,
        cycleJointIds: autoCheck.cycleJointIds,
        score: autoScore,
      };
    }
  }

  // Only unassign joints that truly fail A, B, C2, and C1 even under optimal assembly order
  if (state.violations.length > 0 || state.cycleJointIds.size > 0) {
    const stillBad = new Map();
    for (const v of state.violations) {
      if (!lockedMap.has(v.joint_id) && working[v.joint_id]) {
        stillBad.set(v.joint_id, v.reason || '存在无法自动消解的物理约束冲突');
      }
    }
    for (const jid of state.cycleJointIds) {
      if (!lockedMap.has(jid) && working[jid] && !stillBad.has(jid)) {
        stillBad.set(jid, '参与装配死锁环路，建议人工指定工艺');
      }
    }
    if (stillBad.size > 0) {
      for (const [jid, reason] of stillBad.entries()) {
        delete working[jid];
        unresolvedMap.set(jid, reason);
      }
      state = evalState(working);
    }
  }

  const unresolved_joint_ids = Array.from(unresolvedMap.entries()).map(([joint_id, reason]) => ({
    joint_id,
    reason,
  }));

  return { assignments: working, unresolved_joint_ids, state };
}

function evaluateCandidateMetrics({
  id,
  label,
  description,
  strategy = 'X',
  isWhistlePreset = false,
  preferredAxis,
  subModel,
  compJoints,
  assignments,
  unresolved_joint_ids,
  symmetry,
}) {
  // Check both X and Z axes to report best recommended_axis (counting hard conflicts only, excluding sequence hints)
  const jointsById = new Map(compJoints.map((j) => [j.joint_id, j]));
  const planX = buildAssemblyPlan(subModel, compJoints, assignments, null, { span_axis_mode: 'X' });
  const planZ = buildAssemblyPlan(subModel, compJoints, assignments, null, { span_axis_mode: 'Z' });
  const checkX = findActiveViolations(planX, jointsById);
  const checkZ = findActiveViolations(planZ, jointsById);
  const cx = checkX.violations.length + (planX.dag?.cycles?.length || 0);
  const cz = checkZ.violations.length + (planZ.dag?.cycles?.length || 0);

  let recommendedAxis = preferredAxis;
  let bestPlan = preferredAxis === 'Z' ? planZ : planX;
  let bestCheck = preferredAxis === 'Z' ? checkZ : checkX;
  if (cx < cz) {
    recommendedAxis = 'X';
    bestPlan = planX;
    bestCheck = checkX;
  } else if (cz < cx) {
    recommendedAxis = 'Z';
    bestPlan = planZ;
    bestCheck = checkZ;
  }

  const compileRes = compileMachining(subModel, compJoints, assignments, [], RULES_CONFIG);
  const partIndex = buildUnifiedPartIndex(subModel, compileRes);

  const counts = { A: 0, B: 0, C1: 0, C2: 0, unresolved: unresolved_joint_ids.length };
  for (const j of compJoints) {
    const code = classifyAnnCode(assignments[j.joint_id]);
    if (code && counts[code] !== undefined) counts[code] += 1;
  }

  const totalJoints = compJoints.length;
  const a_ratio = totalJoints > 0 ? Number((counts.A / totalJoints).toFixed(4)) : 0;

  // Symmetry score: fraction of mirrored joint pairs with matching code
  let symMatched = 0;
  for (const [idA, idB] of symmetry.jointPairs) {
    const ca = classifyAnnCode(assignments[idA]);
    const cb = classifyAnnCode(assignments[idB]);
    if (ca && ca === cb) symMatched += 1;
  }
  const symmetry_score = symmetry.jointPairs.length > 0
    ? Number((symMatched / symmetry.jointPairs.length).toFixed(4))
    : 1.0;

  // Same-face consistency ratio across (dst_profile_id, dst_face) groups
  const faceGroups = new Map();
  for (const j of compJoints) {
    const code = classifyAnnCode(assignments[j.joint_id]);
    if (!code) continue;
    const fk = `${j.dst_profile_id}|${j.dst_face}`;
    if (!faceGroups.has(fk)) faceGroups.set(fk, []);
    faceGroups.get(fk).push(code);
  }
  let consistentFaces = 0;
  for (const list of faceGroups.values()) {
    if (new Set(list).size === 1) consistentFaces += 1;
  }
  const same_face_ratio = faceGroups.size > 0
    ? Number((consistentFaces / faceGroups.size).toFixed(4))
    : 1.0;

  const assembly_conflicts = bestCheck.violations.length + (bestPlan.dag?.cycles?.length || 0);
  const compile_conflicts = (compileRes.conflicts || []).length;
  const conflict_count = assembly_conflicts + compile_conflicts;

  return {
    id,
    label,
    description,
    strategy,
    is_whistle_preset: Boolean(isWhistlePreset),
    recommended_axis: recommendedAxis,
    conflict_count,
    assembly_conflicts,
    compile_conflicts,
    sequence_hints: bestCheck.sequenceHints.length,
    counts,
    a_ratio,
    symmetry_score,
    same_face_ratio,
    unique_part_types: partIndex.parts.length,
    assignments,
    unresolved_joint_ids,
    symmetry_axes: symmetry.symAxes,
  };
}

function assignmentsFingerprint(joints, assignments) {
  return joints
    .map((j) => {
      const a = assignments[j.joint_id];
      if (!a) return `${j.joint_id}:-`;
      const code = classifyAnnCode(a);
      const extra = a.process === 'double_whistle_hole'
        ? `|${a.whistle_face_pair || ''}|${a.whistle_single_side ?? ''}`
        : '';
      return `${j.joint_id}:${code}${extra}`;
    })
    .join(';');
}

function compareSolutions(a, b) {
  // 1. Whistle preset ("方案 C · 口哨备选") ALWAYS pinned at the very bottom
  const presetA = a.is_whistle_preset || a.strategy === 'C' ? 1 : 0;
  const presetB = b.is_whistle_preset || b.strategy === 'C' ? 1 : 0;
  if (presetA !== presetB) return presetA - presetB;

  // 2. Zero-whistle solutions ALWAYS strictly above solutions containing any whistle (C1/C2 > 0)
  const whistleA = (a.counts?.C1 || 0) + (a.counts?.C2 || 0);
  const whistleB = (b.counts?.C1 || 0) + (b.counts?.C2 || 0);
  const hasWhistleA = whistleA > 0 ? 1 : 0;
  const hasWhistleB = whistleB > 0 ? 1 : 0;
  if (hasWhistleA !== hasWhistleB) return hasWhistleA - hasWhistleB;

  // 3. Tie-break within same whistle tier
  if (a.conflict_count !== b.conflict_count) return a.conflict_count - b.conflict_count;
  if (a.unresolved_joint_ids.length !== b.unresolved_joint_ids.length) {
    return a.unresolved_joint_ids.length - b.unresolved_joint_ids.length;
  }
  if (whistleA !== whistleB) return whistleA - whistleB;
  if (b.counts.A !== a.counts.A) return b.counts.A - a.counts.A;
  if (b.a_ratio !== a.a_ratio) return b.a_ratio - a.a_ratio;
  if (a.counts.B !== b.counts.B) return a.counts.B - b.counts.B;
  if (a.unique_part_types !== b.unique_part_types) return a.unique_part_types - b.unique_part_types;
  if (b.symmetry_score !== a.symmetry_score) return b.symmetry_score - a.symmetry_score;
  return b.same_face_ratio - a.same_face_ratio;
}

function compareWhistleAlternatives(a, b) {
  if (a.conflict_count !== b.conflict_count) return a.conflict_count - b.conflict_count;
  if (a.unresolved_joint_ids.length !== b.unresolved_joint_ids.length) {
    return a.unresolved_joint_ids.length - b.unresolved_joint_ids.length;
  }
  if (b.counts.A !== a.counts.A) return b.counts.A - a.counts.A;
  if (a.counts.B !== b.counts.B) return a.counts.B - b.counts.B;
  if (a.unique_part_types !== b.unique_part_types) return a.unique_part_types - b.unique_part_types;
  if (b.symmetry_score !== a.symmetry_score) return b.symmetry_score - a.symmetry_score;
  return b.same_face_ratio - a.same_face_ratio;
}

/**
 * Solve auto-annotations for a single connected component.
 */
function solveComponent({
  assemblyId,
  assemblyName,
  comp,
  baseModel,
  currentAnnotations,
  mode,
  maxIterations,
}) {
  const compProfiles = comp.profiles;
  const compJoints = [...comp.joints].sort((a, b) => a.joint_id.localeCompare(b.joint_id));
  const subModel = { ...baseModel, profiles: compProfiles };
  const profilesById = new Map(compProfiles.map((p) => [String(p.id), p]));

  // Lock existing manual annotations in fill_empty mode
  const lockedMap = new Map();
  if (mode !== 'overwrite_all') {
    for (const j of compJoints) {
      const ann = currentAnnotations?.[j.joint_id];
      if (ann && VALID_PROCESSES.has(ann.process)) {
        lockedMap.set(j.joint_id, deepClone(ann));
      }
    }
  }

  // Empty-joint fast return
  if (compJoints.length === 0) {
    return {
      assembly_id: assemblyId,
      assembly_name: assemblyName,
      profile_ids: comp.profileIds,
      joint_ids: [],
      solutions: [{
        id: `${assemblyId}_empty`,
        label: '无待标注节点',
        description: '该独立成品未检测到连接节点。',
        recommended_axis: 'X',
        conflict_count: 0,
        counts: { A: 0, B: 0, C1: 0, C2: 0, unresolved: 0 },
        a_ratio: 0,
        symmetry_score: 1,
        same_face_ratio: 1,
        unique_part_types: compProfiles.length,
        assignments: {},
        unresolved_joint_ids: [],
        symmetry_axes: [],
      }],
      recommended_solution_id: `${assemblyId}_empty`,
    };
  }

  const probeMap = new Map(compJoints.map((j) => [j.joint_id, probeJointGeometry(j, compProfiles, profilesById)]));
  const { orthoPairs, opposingPairs } = buildConflictPairs(compJoints, profilesById);
  const pairConflictJoints = new Set();
  for (const [a, b] of orthoPairs) { pairConflictJoints.add(a); pairConflictJoints.add(b); }
  for (const [a, b] of opposingPairs) { pairConflictJoints.add(a); pairConflictJoints.add(b); }
  const symmetry = detectSymmetryGroups(compProfiles, compJoints, 1.0);

  const runSpec = (spec) => {
    const initial = buildInitialAssignments({
      joints: compJoints,
      probeMap,
      orthoPairs,
      opposingPairs,
      lockedMap,
      symmetry,
      preferredAxis: spec.preferredAxis,
      preferWhistleOverB: spec.preferWhistleOverB,
    });
    const repaired = verifyAndRepair({
      subModel,
      compJoints,
      assignments: initial,
      lockedMap,
      probeMap,
      pairConflictJoints,
      opposingPairs,
      spanAxisMode: spec.preferredAxis,
      maxIterations,
    });
    const metric = evaluateCandidateMetrics({
      id: spec.id,
      label: spec.label,
      description: spec.description,
      strategy: spec.preferWhistleOverB ? 'C' : spec.preferredAxis,
      isWhistlePreset: Boolean(spec.preferWhistleOverB),
      preferredAxis: spec.preferredAxis,
      subModel,
      compJoints,
      assignments: repaired.assignments,
      unresolved_joint_ids: repaired.unresolved_joint_ids,
      symmetry,
    });
    metric.opposing_interlocks = findOpposingInterlocks(opposingPairs, metric.assignments).length;
    return metric;
  };

  const baseSpecs = [
    {
      id: `${assemblyId}_plan_x`,
      label: '方案 X（左中右 · A+B 主力）',
      description: '经典 A+B 搭配：先拼左右立面框（短螺丝 B），后合拢跨 X 方向长螺丝（A），仅对顶/遮挡处兜底口哨。',
      preferredAxis: 'X',
      preferWhistleOverB: false,
    },
    {
      id: `${assemblyId}_plan_z`,
      label: '方案 Z（前中后 · A+B 主力）',
      description: '经典 A+B 搭配：先拼前后立面框（短螺丝 B），后合拢跨 Z 方向长螺丝（A），仅对顶/遮挡处兜底口哨。',
      preferredAxis: 'Z',
      preferWhistleOverB: false,
    },
  ];

  const baseResults = baseSpecs.map(runSpec);

  // Scheme D: Dual-end double-face whistle (C2 on BOTH ends of tight/sandwiched/blocked bars)
  const dualC2Candidates = [];
  const jointsBySrc = new Map();
  for (const j of compJoints) {
    const sid = String(j.src_profile_id);
    if (!jointsBySrc.has(sid)) jointsBySrc.set(sid, []);
    jointsBySrc.get(sid).push(j);
  }
  const tightSrcIds = [];
  for (const [sid, jList] of jointsBySrc.entries()) {
    const ends = new Set(jList.map((j) => j.src_end));
    if (!ends.has('start') || !ends.has('end')) continue;
    const allEligible = jList.every((j) => {
      if (lockedMap.has(j.joint_id)) return classifyAnnCode(lockedMap.get(j.joint_id)) === 'C2';
      return Boolean(probeMap.get(j.joint_id)?.slotAligned);
    });
    if (!allEligible) continue;
    const hasTightOrConflict = jList.some((j) => {
      const p = probeMap.get(j.joint_id);
      return Boolean(
        (p && (p.screwBlockersA.length > 0 || p.screwBlockersB.length > 0)) ||
        pairConflictJoints.has(j.joint_id)
      );
    });
    if (hasTightOrConflict) tightSrcIds.push(sid);
  }
  if (tightSrcIds.length > 0) {
    const seedMetric = baseResults[0];
    const dualSeed = deepClone(seedMetric.assignments || {});
    let appliedAny = false;
    for (const sid of tightSrcIds) {
      for (const j of jointsBySrc.get(sid) || []) {
        if (lockedMap.has(j.joint_id)) continue;
        const p = probeMap.get(j.joint_id);
        if (p?.slotAligned) {
          dualSeed[j.joint_id] = makeAnnC2(p.pair);
          appliedAny = true;
        }
      }
    }
    if (appliedAny) {
      const dualRepaired = verifyAndRepair({
        subModel,
        compJoints,
        assignments: dualSeed,
        lockedMap,
        probeMap,
        pairConflictJoints,
        opposingPairs,
        spanAxisMode: 'auto',
        maxIterations,
      });
      const dualMetric = evaluateCandidateMetrics({
        id: `${assemblyId}_plan_dual_c2`,
        label: '方案 D · 双端 C2（夹层紧贴）',
        description: '针对双侧紧贴/夹层型材，两端同步采用双面口哨（C2），彻底避开扳手空间遮挡。',
        strategy: 'D',
        isWhistlePreset: true,
        preferredAxis: seedMetric.recommended_axis || 'X',
        subModel,
        compJoints,
        assignments: dualRepaired.assignments,
        unresolved_joint_ids: dualRepaired.unresolved_joint_ids,
        symmetry,
      });
      dualMetric.opposing_interlocks = findOpposingInterlocks(opposingPairs, dualMetric.assignments).length;
      // Keep only if both-ends C2 actually landed without introducing new hard conflicts or interlocks
      if (dualMetric.conflict_count === 0 && dualMetric.unresolved_joint_ids.length === 0 && dualMetric.opposing_interlocks === 0) {
        dualC2Candidates.push(dualMetric);
      }
    }
  }

  // Scheme C: optional hidden-appearance whistle alternative (manual switch)
  const cCandX = runSpec({
    id: `${assemblyId}_plan_c`,
    label: '方案 C · 口哨备选（隐藏外观）',
    description: '适合需隐藏外露螺丝的外观场景：保留长螺丝（A），冲突与对顶位优先改用口哨（C2/C1）。',
    preferredAxis: 'X',
    preferWhistleOverB: true,
  });
  const cCandZ = runSpec({
    id: `${assemblyId}_plan_c`,
    label: '方案 C · 口哨备选（隐藏外观）',
    description: '适合需隐藏外露螺丝的外观场景：保留长螺丝（A），冲突与对顶位优先改用口哨（C2/C1）。',
    preferredAxis: 'Z',
    preferWhistleOverB: true,
  });
  const bestC = compareWhistleAlternatives(cCandZ, cCandX) < 0 ? cCandZ : cCandX;

  const deduped = new Map();
  for (const metric of [...baseResults, ...dualC2Candidates, bestC]) {
    const fp = assignmentsFingerprint(compJoints, metric.assignments);
    const prev = deduped.get(fp);
    if (!prev || compareSolutions(metric, prev) < 0) {
      deduped.set(fp, metric);
    }
  }

  // P0 Hard Gate: eliminate ANY candidate containing collinear opposing screw interlocks (A+A / A+B / B+B)
  const allDeduped = Array.from(deduped.values());
  const legalOnly = allDeduped.filter((s) => (s.opposing_interlocks || 0) === 0);
  const pool = legalOnly.length > 0 ? legalOnly : allDeduped;

  // Final sort strictly enforces: non-preset -> 0-whistle -> conflict ↑ -> unresolved ↑ -> whistle ↑ -> A ↓ -> B ↑ -> parts ↑ -> sym ↓ -> face ↓
  const solutions = pool.sort(compareSolutions);
  const recommendedId = solutions[0]?.id || null;
  return {
    assembly_id: assemblyId,
    assembly_name: assemblyName,
    profile_ids: comp.profileIds,
    joint_ids: compJoints.map((j) => j.joint_id),
    solutions,
    recommended_solution_id: recommendedId,
  };
}

/**
 * Main entry point: solve multi-product auto-annotations with P0-P3 constraints.
 *
 * @param {{ model?: object, profiles?: Array, joints?: Array }} sceneData
 * @param {Record<string, object>} currentAnnotations
 * @param {{ mode?: 'fill_empty'|'overwrite_all', maxIterations?: number }} options
 */
export function solveAutoAnnotations(sceneData, currentAnnotations = {}, options = {}) {
  const startMs = Date.now();
  const mode = options?.mode === 'overwrite_all' ? 'overwrite_all' : 'fill_empty';
  const maxIterations = Math.max(1, Math.min(8, parseInt(options?.maxIterations, 10) || 3));

  const baseModel = sceneData?.model || { profiles: sceneData?.profiles || [] };
  const profiles = baseModel.profiles || [];
  const joints = sceneData?.joints || [];
  const comps = splitConnectedComponents(profiles, joints);

  const assemblies = [];
  const aggCounts = { A: 0, B: 0, C1: 0, C2: 0, unresolved: 0 };
  let totalJoints = 0;
  let lockedJoints = 0;
  let totalConflicts = 0;

  comps.forEach((comp, cIdx) => {
    const assemblyId = `A${cIdx + 1}`;
    const assemblyIndex = cIdx + 1;
    const isSmallStandalone = comps.length > 1 && cIdx > 0 && comp.profiles.length <= 6;
    const assemblyName = comps.length <= 1
      ? '主框架'
      : (cIdx === 0
        ? '成品 1（主框架）'
        : (isSmallStandalone ? `成品 ${assemblyIndex}（独立小框）` : `成品 ${assemblyIndex}（独立框体）`));

    const solved = solveComponent({
      assemblyId,
      assemblyName,
      comp,
      baseModel,
      currentAnnotations,
      mode,
      maxIterations,
    });
    assemblies.push(solved);

    const best = solved.solutions[0];
    totalJoints += solved.joint_ids.length;
    if (mode !== 'overwrite_all') {
      for (const jid of solved.joint_ids) {
        if (currentAnnotations?.[jid] && VALID_PROCESSES.has(currentAnnotations[jid].process)) {
          lockedJoints += 1;
        }
      }
    }
    if (best) {
      aggCounts.A += best.counts.A;
      aggCounts.B += best.counts.B;
      aggCounts.C1 += best.counts.C1;
      aggCounts.C2 += best.counts.C2;
      aggCounts.unresolved += best.counts.unresolved;
      totalConflicts += best.conflict_count;
    }
  });

  return {
    assemblies,
    summary: {
      total_assemblies: assemblies.length,
      total_joints: totalJoints,
      locked_joints: lockedJoints,
      solved_joints: Math.max(0, totalJoints - aggCounts.unresolved),
      unresolved_joints: aggCounts.unresolved,
      conflict_count: totalConflicts,
      counts: aggCounts,
      mode,
      elapsed_ms: Date.now() - startMs,
    },
  };
}
