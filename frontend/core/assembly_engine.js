/**
 * Pure frontend assembly sequence engine with physical hard-constraint DAG,
 * cycle detection, and topology-driven subassembly decomposition.
 * Supports arbitrary multi-tier / multi-bay / mixed-series aluminum frames
 * with zero hardcoded dimensions or profile IDs.
 * Zero DOM dependencies, zero external CDNs.
 */

const ORTHOGONAL_GROUP = { A: 'AC', C: 'AC', B: 'BD', D: 'BD' };

// Parameterized wrench/screw clearance lengths relative to profile base module (20/30/40mm)
export const TOOL_CLEARANCE_FACTOR = {
  countersunk_long_screw: 4.0,       // e.g. 20->80mm, 30->120mm, 40->160mm
  through_short_screw_fastener: 3.0, // e.g. 20->60mm, 30->90mm, 40->120mm
  double_whistle_hole: 2.5,          // e.g. 20->50mm, 30->75mm, 40->100mm
};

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

/**
 * Determine whether a whistle connector mounted into `dstProfile`'s T-slot
 * requires a preloaded (end-slide-in) nut before both ends of `dstProfile` are closed.
 * - 30-series (3030 / 3060 / etc., base === 30): post-insert nut -> false (no end-entry lock)
 * - 20-series (2020 / etc., base === 20), 40-series (4040 / 4080 / etc., base === 40),
 *   or unknown profiles: preloaded nut -> true (conservative)
 */
export function requiresWhistlePreloadNut(dstProfile) {
  if (!dstProfile) return true;
  const w = Number(dstProfile.section_w ?? dstProfile.width_mm ?? 0);
  const h = Number(dstProfile.section_h ?? dstProfile.height_mm ?? 0);
  const rawBase = Math.min(w, h);
  if (rawBase <= 0) return true;
  const base = getBaseModule(w, h);
  if (Math.abs(base - 30) <= 1.0) return false;
  return true;
}

function sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function scale(v, s) { return [v[0] * s, v[1] * s, v[2] * s]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function lenVec(v) { return Math.sqrt(dot(v, v)); }
function normVec(v) {
  const l = lenVec(v);
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 1, 0];
}

function profileCenter(p) {
  return [
    (p.start_xyz[0] + p.end_xyz[0]) * 0.5,
    (p.start_xyz[1] + p.end_xyz[1]) * 0.5,
    (p.start_xyz[2] + p.end_xyz[2]) * 0.5,
  ];
}

function principalAxisOf(p) {
  const ax = Math.abs(p.axis_y[0]);
  const ay = Math.abs(p.axis_y[1]);
  const az = Math.abs(p.axis_y[2]);
  if (ax >= ay && ax >= az) return 'X';
  if (ay >= ax && ay >= az) return 'Y';
  return 'Z';
}

function groupCentroid(pids, profilesById) {
  if (!pids.length) return [0, 0, 0];
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (const pid of pids) {
    const p = profilesById.get(String(pid));
    if (!p) continue;
    const c = profileCenter(p);
    sx += c[0]; sy += c[1]; sz += c[2]; n += 1;
  }
  return n > 0 ? [sx / n, sy / n, sz / n] : [0, 0, 0];
}

function letterLabel(idx) {
  if (idx < 26) return `半成品 ${String.fromCharCode(65 + idx)}`;
  return `半成品 ${idx + 1}`;
}

/**
 * Exact slab-method 3D segment vs oriented bounding box (OBB) intersection.
 * Returns true if segment [p0, p1] penetrates inside profile OBB (shrunk by tol).
 */
export function segmentIntersectsProfileOBB(p0, p1, profile, tol = 0.5) {
  const dir = sub(p1, p0);
  const o = sub(p0, profile.start_xyz);

  const axes = [
    { axis: profile.axis_x, min: -profile.section_w / 2 + tol, max: profile.section_w / 2 - tol },
    { axis: profile.axis_y, min: tol, max: profile.length_mm - tol },
    { axis: profile.axis_z, min: -profile.section_h / 2 + tol, max: profile.section_h / 2 - tol },
  ];

  let tMin = 0.0;
  let tMax = 1.0;

  for (const { axis, min, max } of axes) {
    if (min >= max) return false;
    const oProj = dot(o, axis);
    const dProj = dot(dir, axis);
    if (Math.abs(dProj) < 1e-9) {
      if (oProj < min || oProj > max) return false;
    } else {
      let t1 = (min - oProj) / dProj;
      let t2 = (max - oProj) / dProj;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }
  }
  return tMax >= tMin;
}

function pointInExpandedOBB(pt, profile, tol = 1.0) {
  const rel = sub(pt, profile.start_xyz);
  const u = dot(rel, profile.axis_x);
  const v = dot(rel, profile.axis_y);
  const w = dot(rel, profile.axis_z);
  return (
    Math.abs(u) <= profile.section_w / 2 + tol &&
    v >= -tol &&
    v <= profile.length_mm + tol &&
    Math.abs(w) <= profile.section_h / 2 + tol
  );
}

export function findEndBlockerProfile(dstProfile, endName, excludeIds, profiles) {
  const endPt = endName === 'start' ? dstProfile.start_xyz : dstProfile.end_xyz;
  const outDir = endName === 'start' ? scale(dstProfile.axis_y, -1) : dstProfile.axis_y;
  const probe = add(endPt, scale(outDir, 2.0));
  for (const p of profiles) {
    const pid = String(p.id);
    if (excludeIds.has(pid)) continue;
    if (pointInExpandedOBB(probe, p, 1.0)) return p;
  }
  return null;
}

function getWhistlePairForJoint(ann, srcP, dstP) {
  const raw = String(ann?.whistle_face_pair || '').toUpperCase();
  if (raw === 'A+C' || raw === 'B+D') return raw;
  const dstAxis = dstP?.axis_y || [0, 1, 0];
  const scoreAC = Math.abs(dot(srcP.axis_x, dstAxis));
  const scoreBD = Math.abs(dot(srcP.axis_z, dstAxis));
  return scoreAC >= scoreBD ? 'A+C' : 'B+D';
}

function getWhistleActiveNormals(ann, srcP, dstP) {
  const pair = getWhistlePairForJoint(ann, srcP, dstP);
  const base = getBaseModule(srcP.section_w, srcP.section_h);
  const thickness = pair === 'A+C' ? srcP.section_w : srcP.section_h;
  const slotsAlongNormal = Math.max(1, Math.round(thickness / base));
  const defaultCount = slotsAlongNormal === 1 ? 2 : 1;
  const faceCount = ann?.whistle_face_count !== undefined
    ? (Number(ann.whistle_face_count) === 2 ? 2 : 1)
    : defaultCount;
  const normals = pair === 'A+C'
    ? [srcP.axis_x, scale(srcP.axis_x, -1)]
    : [srcP.axis_z, scale(srcP.axis_z, -1)];
  const halfDist = thickness / 2;
  if (faceCount === 2) return normals.map((n) => ({ normal: n, halfDist }));
  const sideIdx = Number(ann?.whistle_single_side) === 1 ? 1 : 0;
  return [{ normal: normals[sideIdx], halfDist }];
}

function clusterValues(items, tol) {
  if (!items.length) return [];
  const sorted = [...items].sort((a, b) => a.coord - b.coord);
  const clusters = [];
  for (const it of sorted) {
    const last = clusters[clusters.length - 1];
    if (!last || Math.abs(it.coord - last.center) > tol) {
      clusters.push({ center: it.coord, sum: it.coord, count: 1, items: [it] });
    } else {
      last.sum += it.coord;
      last.count += 1;
      last.center = last.sum / last.count;
      last.items.push(it);
    }
  }
  return clusters;
}

function getConnectedComponents(profileIds, joints) {
  const memberSet = new Set(profileIds.map(String));
  const adj = new Map();
  for (const pid of memberSet) adj.set(pid, new Set());
  let intraJointCount = 0;

  for (const j of joints || []) {
    const s = String(j.src_profile_id);
    const d = String(j.dst_profile_id);
    if (memberSet.has(s) && memberSet.has(d)) {
      intraJointCount += 1;
      if (s !== d) {
        adj.get(s).add(d);
        adj.get(d).add(s);
      }
    }
  }

  const visited = new Set();
  const components = [];
  for (const pid of memberSet) {
    if (visited.has(pid)) continue;
    const comp = [];
    const queue = [pid];
    visited.add(pid);
    while (queue.length > 0) {
      const cur = queue.shift();
      comp.push(cur);
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    comp.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    components.push(comp);
  }
  components.sort((a, b) => b.length - a.length);
  return { components, intraJointCount, adj };
}

function buildUndirectedAdj(joints) {
  const adj = new Map();
  for (const j of joints || []) {
    const s = String(j.src_profile_id);
    const d = String(j.dst_profile_id);
    if (s === d) continue;
    if (!adj.has(s)) adj.set(s, new Set());
    if (!adj.has(d)) adj.set(d, new Set());
    adj.get(s).add(d);
    adj.get(d).add(s);
  }
  return adj;
}

function findCycles(nodes, edges) {
  const adj = new Map();
  for (const n of nodes) adj.set(n, []);
  for (const e of edges) {
    if (adj.has(e.from) && adj.has(e.to)) adj.get(e.from).push(e.to);
  }
  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of adj.get(v) || []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }
    if (lowlink.get(v) === indices.get(v)) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length >= 2) cycles.push(comp);
    }
  }

  for (const n of nodes) {
    if (!indices.has(n)) strongConnect(n);
  }
  return cycles;
}

function kahnSort(nodes, edges, rankFn) {
  const adj = new Map();
  const indeg = new Map();
  for (const n of nodes) { adj.set(n, []); indeg.set(n, 0); }
  for (const e of edges) {
    if (!adj.has(e.from) || !adj.has(e.to)) continue;
    adj.get(e.from).push(e.to);
    indeg.set(e.to, indeg.get(e.to) + 1);
  }
  const available = [];
  for (const n of nodes) if (indeg.get(n) === 0) available.push(n);
  const order = [];
  while (available.length > 0) {
    available.sort((a, b) => rankFn(a) - rankFn(b) || a.localeCompare(b));
    const cur = available.shift();
    order.push(cur);
    for (const nxt of adj.get(cur) || []) {
      const d = indeg.get(nxt) - 1;
      indeg.set(nxt, d);
      if (d === 0) available.push(nxt);
    }
  }
  const hasCycle = order.length < nodes.length;
  const cycles = hasCycle ? findCycles(nodes, edges) : [];
  return { order, hasCycle, cycles };
}

function summarizeHardwareForJoints(jointIds, jointsById, annotations, profilesById, compileResult) {
  const totals = new Map();
  const derivedByKey = new Map();
  for (const h of compileResult?.hardware_bom?.derived || []) derivedByKey.set(h.key, h);

  const addHw = (key, fallbackName, qty) => {
    const ref = derivedByKey.get(key);
    const name = ref?.name || fallbackName;
    const spec = ref?.spec || '';
    const mapKey = `${key}|${name}|${spec}`;
    const prev = totals.get(mapKey) || { key, name, spec, qty: 0 };
    prev.qty += qty;
    totals.set(mapKey, prev);
  };

  for (const jid of jointIds) {
    const ann = annotations?.[jid];
    const proc = ann?.process;
    if (!proc) continue;
    if (proc === 'countersunk_long_screw') {
      addHw('long_screw', '长螺丝', 1);
    } else if (proc === 'through_short_screw_fastener') {
      addHw('short_screw', '短螺丝', 1);
      addHw('elastic_fastener', '弹性扣件', 1);
    } else if (proc === 'double_whistle_hole') {
      const j = jointsById.get(jid);
      const srcP = j ? profilesById.get(String(j.src_profile_id)) : null;
      const dstP = j ? profilesById.get(String(j.dst_profile_id)) : null;
      let count = 2;
      if (ann.whistle_face_count !== undefined) {
        count = Number(ann.whistle_face_count) === 2 ? 2 : 1;
      } else if (srcP) {
        const pair = getWhistlePairForJoint(ann, srcP, dstP);
        const base = getBaseModule(srcP.section_w, srcP.section_h);
        const thick = pair === 'A+C' ? srcP.section_w : srcP.section_h;
        count = Math.max(1, Math.round(thick / base)) === 1 ? 2 : 1;
      }
      addHw('whistle_connector', '口哨连接件', count);
    }
  }
  return Array.from(totals.values());
}

/**
 * Evaluate how well a candidate step list satisfies all hard physical DAG constraints.
 */
function countConstraintViolations(rawSteps, dagEdges, jointsById, whistleBarriers) {
  // Use actual joint step indices from step.joint_ids and profile arrival indices:
  // - first appearance for subassembly building
  // - merge arrival index when a pre-built closing subassembly later seals the core!
  const pFirstStep = new Map();
  const pMergeStep = new Map();
  const jStep = new Map();
  rawSteps.forEach((st, idx) => {
    for (const pid of st.new_profile_ids || []) {
      const k = String(pid);
      if (!pFirstStep.has(k)) pFirstStep.set(k, idx);
      else pMergeStep.set(k, idx);
    }
    for (const jid of st.joint_ids || []) {
      jStep.set(jid, idx);
    }
  });
  const blockerArrival = (pid) => {
    const k = String(pid);
    return pMergeStep.has(k) ? pMergeStep.get(k) : pFirstStep.get(k);
  };

  let violations = 0;
  for (const e of dagEdges) {
    if (e.rule === 'short_before_long') {
      const a = jStep.get(e.from.slice(2));
      const b = jStep.get(e.to.slice(2));
      if (a !== undefined && b !== undefined && a >= b) violations += 1;
    } else if (e.rule === 'tool_clearance' || e.rule === 'whistle_slide_clearance') {
      const a = jStep.get(e.from.slice(2));
      const b = blockerArrival(e.to.slice(2));
      if (a !== undefined && b !== undefined && a >= b) violations += 1;
    }
  }
  for (const wb of whistleBarriers) {
    const js = jStep.get(wb.joint_id);
    const sBlk = blockerArrival(wb.start_blocker_id);
    const eBlk = blockerArrival(wb.end_blocker_id);
    if (js !== undefined && sBlk !== undefined && eBlk !== undefined && js >= Math.max(sBlk, eBlk)) {
      violations += 1;
    }
  }
  return violations;
}

/**
 * Check whether any new profile component is floating (unconnected to existing visible
 * frame when existing is non-empty, or >1 disconnected component when starting fresh).
 */
function countFloatingProfiles(rawSteps, allJoints) {
  let floating = 0;
  for (const st of rawSteps) {
    const newIds = st.new_profile_ids || [];
    const existingSet = new Set(st.existing_profile_ids || []);
    if (!newIds.length) continue;
    const { components } = getConnectedComponents(newIds, allJoints);
    if (existingSet.size === 0) {
      if (components.length > 1) {
        floating += components.slice(1).reduce((s, c) => s + c.length, 0);
      }
      continue;
    }
    for (const comp of components) {
      const compSet = new Set(comp);
      let attached = false;
      for (const j of allJoints || []) {
        const s = String(j.src_profile_id);
        const d = String(j.dst_profile_id);
        if ((compSet.has(s) && existingSet.has(d)) || (compSet.has(d) && existingSet.has(s))) {
          attached = true;
          break;
        }
      }
      if (!attached) floating += comp.length;
    }
  }
  return floating;
}

function assignJointsToSteps(rawSteps, annotatedJoints) {
  rawSteps.forEach((st) => { st.joint_ids = []; });
  // Assign each joint to the FIRST step where both src and dst are visible AND at least
  // one endpoint is newly added/merged in that step.
  for (const j of annotatedJoints) {
    const s = String(j.src_profile_id);
    const d = String(j.dst_profile_id);
    let assigned = false;
    for (let i = 0; i < rawSteps.length; i++) {
      const visSet = new Set(rawSteps[i].visible_profile_ids.map(String));
      if (visSet.has(s) && visSet.has(d)) {
        rawSteps[i].joint_ids.push(j.joint_id);
        assigned = true;
        break;
      }
    }
    if (!assigned && rawSteps.length > 0) {
      for (let i = rawSteps.length - 1; i >= 0; i--) {
        const visSet = new Set(rawSteps[i].visible_profile_ids.map(String));
        if (visSet.has(s) && visSet.has(d)) {
          rawSteps[i].joint_ids.push(j.joint_id);
          break;
        }
      }
    }
  }
}

/**
 * Pure graph-theory hierarchical subassembly planner driven by physical constraints:
 * 1. Peel end-cap closing side frames (identified from `whistle_slot_entry` barriers).
 * 2. Peel `A -> C` bridge profiles (identified from `tool_clearance` edges onto whistle `src`).
 * 3. Split remaining core into connected macro-groups (e.g. lower/upper frames).
 * 4. Inside each macro-group, split `short_before_long` levels so `B` sub-frames build
 *    independently first, then join with `A` mullions.
 * 5. Merge macro-groups via `C1/C2` bridge profiles while ends are still open!
 * 6. Merge closing side frames last (external `A` lock-up).
 */
function buildPhysicsDrivenSteps(profiles, allJoints, annotatedJoints, annotations, dagEdges, whistleBarriers, jointsById, profilesById) {
  if (profiles.length < 10 || (whistleBarriers.length === 0 && !dagEdges.some((e) => e.rule === 'tool_clearance'))) {
    return null;
  }

  const allIds = profiles.map((p) => String(p.id));
  const fullAdj = buildUndirectedAdj(allJoints);

  // Stage 1: Identify closing end-cap subassemblies from whistle_slot_entry barriers
  const blockerIdSet = new Set();
  const cappedDstIds = new Set();
  const axisVotes = { X: 0, Y: 0, Z: 0 };
  for (const wb of whistleBarriers) {
    blockerIdSet.add(String(wb.start_blocker_id));
    blockerIdSet.add(String(wb.end_blocker_id));
    const dstP = profilesById.get(String(wb.dst_profile_id));
    if (dstP) {
      cappedDstIds.add(String(dstP.id));
      axisVotes[principalAxisOf(dstP)] += 1;
    }
  }

  const closingSubs = [];
  const closingIdSet = new Set();
  if (blockerIdSet.size >= 2 && cappedDstIds.size > 0) {
    let capAxis = 'X';
    if (axisVotes.Y >= axisVotes.X && axisVotes.Y >= axisVotes.Z) capAxis = 'Y';
    else if (axisVotes.Z >= axisVotes.X && axisVotes.Z >= axisVotes.Y) capAxis = 'Z';
    const capAxisIdx = capAxis === 'X' ? 0 : (capAxis === 'Y' ? 1 : 2);

    // Cut every beam running along capAxis that touches a blocker profile
    const cutBeams = new Set(cappedDstIds);
    for (const p of profiles) {
      const pid = String(p.id);
      if (principalAxisOf(p) !== capAxis) continue;
      for (const nb of fullAdj.get(pid) || []) {
        if (blockerIdSet.has(nb)) { cutBeams.add(pid); break; }
      }
    }

    const remainForClosing = allIds.filter((id) => !cutBeams.has(id));
    const { components: candClosing } = getConnectedComponents(remainForClosing, allJoints);
    const validClosing = candClosing.filter(
      (comp) => comp.length >= 2 && comp.some((id) => blockerIdSet.has(id))
    );

    if (validClosing.length >= 2) {
      validClosing.sort((a, b) => groupCentroid(a, profilesById)[capAxisIdx] - groupCentroid(b, profilesById)[capAxisIdx]);
      validClosing.forEach((comp, idx) => {
        const centroid = groupCentroid(comp, profilesById);
        let sideName = `封口侧框 ${idx + 1}`;
        if (validClosing.length === 2) {
          if (capAxis === 'X') sideName = idx === 0 ? '左侧框' : '右侧框';
          else if (capAxis === 'Z') sideName = idx === 0 ? '后侧框' : '前侧框';
          else sideName = idx === 0 ? '下端框' : '上端框';
        }
        closingSubs.push({
          sub_id: '',
          label: '',
          title_suffix: sideName,
          profile_ids: comp,
          centroid,
          capAxis,
        });
        for (const id of comp) closingIdSet.add(id);
      });
    }
  }

  // Stage 2: Identify A -> C bridge profiles (tool_clearance blockers that are whistle src profiles)
  const bridgeIdSet = new Set();
  for (const e of dagEdges) {
    if (e.rule !== 'tool_clearance' || !e.to.startsWith('p:')) continue;
    const blkPid = e.to.slice(2);
    if (closingIdSet.has(blkPid)) continue;
    const isWhistleSrc = annotatedJoints.some(
      (j) => String(j.src_profile_id) === blkPid && annotations[j.joint_id]?.process === 'double_whistle_hole'
    );
    if (isWhistleSrc) bridgeIdSet.add(blkPid);
  }

  const coreAllIds = allIds.filter((id) => !closingIdSet.has(id));
  const coreNonBridgeIds = coreAllIds.filter((id) => !bridgeIdSet.has(id));
  if (coreNonBridgeIds.length === 0) return null;

  const { components: coreMacros } = getConnectedComponents(coreNonBridgeIds, allJoints);
  const validMacros = coreMacros.filter((c) => c.length >= 2);
  if (validMacros.length === 0) return null;

  // Need at least 2 meaningful top-level subassemblies (closing frames or split core macros)
  if (closingSubs.length === 0 && validMacros.length < 2) return null;

  // Sort core macro-groups bottom-to-top (Y), then X, then Z
  validMacros.sort((a, b) => {
    const ca = groupCentroid(a, profilesById);
    const cb = groupCentroid(b, profilesById);
    if (Math.abs(ca[1] - cb[1]) > 40) return ca[1] - cb[1];
    if (Math.abs(ca[0] - cb[0]) > 40) return ca[0] - cb[0];
    return ca[2] - cb[2];
  });

  // Collect short_before_long profile edges (within core)
  const sblPairs = [];
  for (const e of dagEdges) {
    if (e.rule !== 'short_before_long') continue;
    const jA = jointsById.get(e.from.slice(2));
    const jB = jointsById.get(e.to.slice(2));
    if (!jA || !jB) continue;
    sblPairs.push({
      shortIds: [String(jA.src_profile_id), String(jA.dst_profile_id)],
      longSrcId: String(jB.src_profile_id),
    });
  }

  const steps = [];
  let subCounter = 0;
  let mergeCounter = 0;
  const assignSubMeta = (titleSuffix) => {
    const id = `SUB_${String.fromCharCode(65 + (subCounter % 26))}${subCounter >= 26 ? subCounter : ''}`;
    const label = letterLabel(subCounter);
    subCounter += 1;
    return { id, label, title: `${label} · ${titleSuffix}` };
  };

  // Emit closing side frame standalone subassemblies first (built independently flat on table!)
  for (const cs of closingSubs) {
    const meta = assignSubMeta(cs.title_suffix);
    cs.sub_id = meta.id;
    cs.label = meta.label;
    steps.push({
      id: `step_${meta.id.toLowerCase()}`,
      step_kind: 'subassembly',
      kind: 'subassembly',
      subassembly_id: meta.id,
      subassembly_label: meta.label,
      merged_subassemblies: [],
      base_name: meta.title,
      visible_profile_ids: [...cs.profile_ids],
      existing_profile_ids: [],
      new_profile_ids: [...cs.profile_ids],
      constraint_notes: [],
    });
  }

  // Emit each core macro-group (splitting B frames -> A joiners internally when short_before_long applies)
  const coreMacroMeta = [];
  const tierName = (idx, total, prefix) => {
    if (total === 1) return prefix;
    if (total === 2) return idx === 0 ? `下层${prefix}` : `上层${prefix}`;
    if (idx === 0) return `底层${prefix}`;
    if (idx === total - 1) return `顶层${prefix}`;
    return `${idx + 1}层${prefix}`;
  };

  validMacros.forEach((macroIds, mIdx) => {
    const macroSet = new Set(macroIds);
    const lateInMacro = new Set();
    for (const pair of sblPairs) {
      if (macroSet.has(pair.longSrcId) && pair.shortIds.some((id) => macroSet.has(id))) {
        lateInMacro.add(pair.longSrcId);
      }
    }
    const baseIds = macroIds.filter((id) => !lateInMacro.has(id));
    const lateIds = macroIds.filter((id) => lateInMacro.has(id));

    if (lateIds.length > 0 && baseIds.length > 0) {
      const { components: baseFrames } = getConnectedComponents(baseIds, allJoints);
      const validFrames = baseFrames.filter((c) => c.length >= 2);
      const looseBase = baseFrames.filter((c) => c.length < 2).flat();

      if (validFrames.length >= 2) {
        validFrames.sort((a, b) => groupCentroid(a, profilesById)[1] - groupCentroid(b, profilesById)[1]);
        const childLabels = [];
        const baseUnion = [];
        validFrames.forEach((frame, fIdx) => {
          const fy = groupCentroid(frame, profilesById)[1];
          const frameLabelSuffix = (() => {
            if (validMacros.length === 2 && mIdx === 0) return fIdx === 0 ? '底层横框' : '二层横框';
            if (validMacros.length === 2 && mIdx === 1) return fIdx === 0 ? '三层横框' : '顶层横框';
            return `横框 ${mIdx + 1}-${fIdx + 1}`;
          })();
          const meta = assignSubMeta(frameLabelSuffix);
          childLabels.push(meta.label);
          baseUnion.push(...frame);
          steps.push({
            id: `step_${meta.id.toLowerCase()}`,
            step_kind: 'subassembly',
            kind: 'subassembly',
            subassembly_id: meta.id,
            subassembly_label: meta.label,
            merged_subassemblies: [],
            base_name: meta.title,
            visible_profile_ids: [...frame],
            existing_profile_ids: [],
            new_profile_ids: [...frame],
            constraint_notes: ['先用短螺丝（B）平装横框，避免与后续长螺丝（A）干涉'],
          });
          void fy;
        });

        const joinNew = [...lateIds, ...looseBase];
        const macroTitle = tierName(mIdx, validMacros.length, '主框');
        mergeCounter += 1;
        steps.push({
          id: `step_merge_${mergeCounter}`,
          step_kind: 'merge',
          kind: 'merge',
          subassembly_id: `CORE_${mIdx + 1}`,
          subassembly_label: macroTitle,
          merged_subassemblies: childLabels,
          base_name: `合拢 ${mergeCounter} · ${macroTitle}`,
          visible_profile_ids: [...baseUnion, ...joinNew],
          existing_profile_ids: [...baseUnion],
          new_profile_ids: [...joinNew],
          constraint_notes: ['在横框短螺丝完成后，从外侧拧紧长螺丝（A）立柱'],
        });
        coreMacroMeta.push({ label: macroTitle, profile_ids: [...macroIds] });
        return;
      }
    }

    // Single connected subassembly step for this macro-group
    const meta = assignSubMeta(tierName(mIdx, validMacros.length, '主框'));
    steps.push({
      id: `step_${meta.id.toLowerCase()}`,
      step_kind: 'subassembly',
      kind: 'subassembly',
      subassembly_id: meta.id,
      subassembly_label: meta.label,
      merged_subassemblies: [],
      base_name: meta.title,
      visible_profile_ids: [...macroIds],
      existing_profile_ids: [],
      new_profile_ids: [...macroIds],
      constraint_notes: [],
    });
    coreMacroMeta.push({ label: meta.label, profile_ids: [...macroIds] });
  });

  // Track globally merged central core profiles
  const mergedCoreSet = new Set();
  for (const m of coreMacroMeta) for (const pid of m.profile_ids) mergedCoreSet.add(pid);

  // Stage 4: Bridge merge step (C1/C2 middle mullions connecting core macro-groups)
  const bridgeList = Array.from(bridgeIdSet).filter((id) => !mergedCoreSet.has(id));
  if (bridgeList.length > 0) {
    const existing = Array.from(mergedCoreSet);
    mergeCounter += 1;
    const bridgeTitle = coreMacroMeta.length >= 2 ? '上下主框中层合体' : '中层口哨件合拢';
    const hasPreload = bridgeList.some((bid) =>
      annotatedJoints.some(
        (j) =>
          String(j.src_profile_id) === bid &&
          annotations[j.joint_id]?.process === 'double_whistle_hole' &&
          requiresWhistlePreloadNut(profilesById.get(String(j.dst_profile_id)))
      )
    );
    steps.push({
      id: `step_merge_${mergeCounter}`,
      step_kind: 'merge',
      kind: 'merge',
      subassembly_id: `MERGE_${mergeCounter}`,
      subassembly_label: bridgeTitle,
      merged_subassemblies: coreMacroMeta.map((m) => m.label),
      base_name: `合拢 ${mergeCounter} · ${bridgeTitle}`,
      visible_profile_ids: [...existing, ...bridgeList],
      existing_profile_ids: [...existing],
      new_profile_ids: [...bridgeList],
      constraint_notes: [
        hasPreload
          ? '趁两侧框架尚未封口，滑入预埋螺母并锁紧中层口哨件（C1/C2）；此时内侧长螺丝（A）应已全部拧紧'
          : '先确认内侧长螺丝（A）已拧紧，再装入中层口哨件（C1/C2）合体主框',
      ],
    });
    for (const bid of bridgeList) mergedCoreSet.add(bid);
  }

  // Ensure any leftover non-closing profiles attach cleanly to the core
  const remainingUnplaced = allIds.filter((id) => !closingIdSet.has(id) && !mergedCoreSet.has(id));
  while (remainingUnplaced.length > 0) {
    const attachable = [];
    for (let i = remainingUnplaced.length - 1; i >= 0; i--) {
      const pid = remainingUnplaced[i];
      const touches = Array.from(fullAdj.get(pid) || []).some((nb) => mergedCoreSet.has(nb));
      if (touches) {
        attachable.push(pid);
        remainingUnplaced.splice(i, 1);
      }
    }
    if (!attachable.length) return null; // Unexpected detached fragment -> fallback
    const existing = Array.from(mergedCoreSet);
    mergeCounter += 1;
    steps.push({
      id: `step_merge_${mergeCounter}`,
      step_kind: 'merge',
      kind: 'merge',
      subassembly_id: `MERGE_${mergeCounter}`,
      subassembly_label: '主框补充件合入',
      merged_subassemblies: ['已合体主框'],
      base_name: `合拢 ${mergeCounter} · 主框补充件合入`,
      visible_profile_ids: [...existing, ...attachable],
      existing_profile_ids: [...existing],
      new_profile_ids: [...attachable],
      constraint_notes: [],
    });
    for (const pid of attachable) mergedCoreSet.add(pid);
  }

  // Stage 5: Attach closing end-cap side frames one by one (clean, clear external A lock-up!)
  for (const cs of closingSubs) {
    const existing = Array.from(mergedCoreSet);
    mergeCounter += 1;
    steps.push({
      id: `step_merge_${mergeCounter}`,
      step_kind: 'merge',
      kind: 'merge',
      subassembly_id: `MERGE_${mergeCounter}`,
      subassembly_label: `${cs.title_suffix}封口`,
      merged_subassemblies: [cs.label],
      base_name: `合拢 ${mergeCounter} · ${cs.title_suffix}封口`,
      visible_profile_ids: [...existing, ...cs.profile_ids],
      existing_profile_ids: [...existing],
      new_profile_ids: [...cs.profile_ids],
      constraint_notes: ['最后合入封口侧框，从外侧锁紧端头长螺丝（A）完成整架闭环'],
    });
    for (const pid of cs.profile_ids) mergedCoreSet.add(pid);
  }

  // Assign joints: internal joints belong to standalone subassembly steps, cross-joints to merge steps!
  assignJointsToSteps(steps, annotatedJoints);

  // Strict zero-tolerance verification!
  const violations = countConstraintViolations(steps, dagEdges, jointsById, whistleBarriers);
  const floating = countFloatingProfiles(steps, allJoints);
  const placedCount = new Set(steps.flatMap((s) => s.new_profile_ids)).size;
  if (violations > 0 || floating > 0 || placedCount !== profiles.length) {
    return null;
  }

  const subassemblies = closingSubs.map((cs) => ({
    id: cs.sub_id,
    kind: 'subassembly',
    name: `${cs.label} · ${cs.title_suffix}`,
    plane_axis: cs.capAxis,
    plane_coord_mm: Math.round(cs.centroid[cs.capAxis === 'X' ? 0 : (cs.capAxis === 'Y' ? 1 : 2)] * 10) / 10,
    profile_ids: [...cs.profile_ids],
  }));

  return { steps, subassemblies, spanAxis: closingSubs[0]?.capAxis || 'X' };
}

export function evaluateAxisDecomposition(profiles, joints, spanAxis) {
  const axisIdx = spanAxis === 'X' ? 0 : 2;
  const maxSec = profiles.reduce((m, p) => Math.max(m, Number(p.section_w || 0), Number(p.section_h || 0)), 30);
  const planeTol = Math.max(20, maxSec * 1.1);

  const verticalPosts = profiles.filter((p) => Math.abs(p.axis_y[1]) > 0.9);
  const clusters = clusterValues(
    verticalPosts.map((p) => ({ id: String(p.id), coord: (p.start_xyz[axisIdx] + p.end_xyz[axisIdx]) / 2 })),
    planeTol
  );

  if (clusters.length === 0) {
    const allIds = profiles.map((p) => String(p.id));
    const { components, intraJointCount } = getConnectedComponents(allIds, joints);
    return {
      spanAxis,
      valid: false,
      subassemblies: [{
        id: 'sub_main',
        kind: 'subassembly',
        name: '主框架总装',
        plane_axis: spanAxis,
        plane_coord_mm: 0,
        profile_ids: allIds,
      }],
      profileGroupMap: new Map(allIds.map((pid) => [pid, 'sub_main'])),
      groupRankMap: new Map([['sub_main', 0]]),
      metrics: {
        fragmentCount: 0,
        disconnectedPlanes: components.length > 1 ? 1 : 0,
        intraJointCoverage: intraJointCount / Math.max(1, (joints || []).length),
        totalSubProfiles: allIds.length,
        clusterCount: 0,
      },
    };
  }

  const planeBuckets = clusters.map((c) => ({ coord: Math.round(c.center * 10) / 10, profile_ids: [] }));
  const mergeIds = [];
  const internalIds = [];

  for (const p of profiles) {
    const pid = String(p.id);
    const sCoord = p.start_xyz[axisIdx];
    const eCoord = p.end_xyz[axisIdx];
    const sMatches = clusters.map((c, idx) => ({ idx, d: Math.abs(sCoord - c.center) })).filter((x) => x.d <= planeTol).sort((a, b) => a.d - b.d);
    const eMatches = clusters.map((c, idx) => ({ idx, d: Math.abs(eCoord - c.center) })).filter((x) => x.d <= planeTol).sort((a, b) => a.d - b.d);
    if (sMatches.length && eMatches.length && sMatches[0].idx === eMatches[0].idx) {
      planeBuckets[sMatches[0].idx].profile_ids.push(pid);
    } else if (Math.abs(eCoord - sCoord) > planeTol) {
      mergeIds.push(pid);
    } else {
      internalIds.push(pid);
    }
  }

  const activeSubs = [];
  const profileGroupMap = new Map();
  const groupRankMap = new Map();
  let fragmentCount = 0, disconnectedPlanes = 0, totalIntraJoints = 0, totalSubProfiles = 0, rankCounter = 0;

  planeBuckets.forEach((bucket, idx) => {
    if (!bucket.profile_ids.length) return;
    const { components, intraJointCount } = getConnectedComponents(bucket.profile_ids, joints);
    if (components.length > 1) disconnectedPlanes += 1;

    let baseName = `中隔框 ${idx}`;
    if (clusters.length === 1) baseName = '主立面框';
    else if (spanAxis === 'X') {
      if (idx === 0) baseName = '左立面框';
      else if (idx === clusters.length - 1) baseName = '右立面框';
    } else {
      if (idx === 0) baseName = '后立面框';
      else if (idx === clusters.length - 1) baseName = '前立面框';
    }

    const validComps = components.filter((c) => c.length >= 3);
    const fragComps = components.filter((c) => c.length < 3);
    for (const fc of fragComps) {
      fragmentCount += fc.length;
      for (const pid of fc) internalIds.push(pid);
    }
    if (validComps.length > 0) {
      totalIntraJoints += intraJointCount;
      validComps.forEach((vc, cIdx) => {
        const suffix = validComps.length > 1 ? ` ${String.fromCharCode(65 + cIdx)}` : '';
        const id = `sub_${spanAxis.toLowerCase()}_${idx}${validComps.length > 1 ? `_${cIdx}` : ''}`;
        activeSubs.push({ id, kind: 'subassembly', name: `${baseName}${suffix}`, plane_axis: spanAxis, plane_coord_mm: bucket.coord, profile_ids: vc });
        groupRankMap.set(id, rankCounter++);
        for (const pid of vc) { profileGroupMap.set(pid, id); totalSubProfiles += 1; }
      });
    }
  });

  if (mergeIds.length > 0) {
    activeSubs.push({ id: 'merge_beams', kind: 'merge', name: spanAxis === 'Z' ? '深度横档合拢' : '跨框横梁合拢', plane_axis: spanAxis, plane_coord_mm: null, profile_ids: mergeIds });
    groupRankMap.set('merge_beams', rankCounter++);
    for (const pid of mergeIds) profileGroupMap.set(pid, 'merge_beams');
  }
  if (internalIds.length > 0) {
    activeSubs.push({ id: 'internal_parts', kind: 'internal', name: '内部层板与补强', plane_axis: spanAxis, plane_coord_mm: null, profile_ids: internalIds });
    groupRankMap.set('internal_parts', rankCounter++);
    for (const pid of internalIds) profileGroupMap.set(pid, 'internal_parts');
  }

  return {
    spanAxis,
    valid: activeSubs.some((s) => s.kind === 'subassembly'),
    subassemblies: activeSubs,
    profileGroupMap,
    groupRankMap,
    metrics: {
      fragmentCount,
      disconnectedPlanes,
      intraJointCoverage: totalIntraJoints / Math.max(1, (joints || []).length),
      totalSubProfiles,
      clusterCount: clusters.length,
    },
  };
}

function computeSoftDecomposition(profiles, joints = [], spanAxisMode = 'auto') {
  const mode = spanAxisMode === 'X' || spanAxisMode === 'Z' ? spanAxisMode : 'auto';
  if (!profiles.length) {
    return { spanAxis: mode === 'Z' ? 'Z' : 'X', spanAxisMode: mode, subassemblies: [], profileGroupMap: new Map(), groupRankMap: new Map(), axisMetrics: null, axisWarnings: [] };
  }
  const candX = evaluateAxisDecomposition(profiles, joints, 'X');
  const candZ = evaluateAxisDecomposition(profiles, joints, 'Z');
  const axisWarnings = [];

  let chosen = candX;
  if (mode === 'X') {
    chosen = candX;
    if (candX.metrics.fragmentCount > 0 || candX.metrics.disconnectedPlanes > 0) {
      axisWarnings.push(`已按「左中右」强制拆解：该方向有 ${candX.metrics.fragmentCount} 根未连通碎片，已自动归入「内部层板与补强」步骤`);
    }
  } else if (mode === 'Z') {
    chosen = candZ;
    if (candZ.metrics.fragmentCount > 0 || candZ.metrics.disconnectedPlanes > 0) {
      axisWarnings.push(`已按「前中后」强制拆解：该方向有 ${candZ.metrics.fragmentCount} 根未连通碎片，已自动归入「内部层板与补强」步骤`);
    }
  } else if (candZ.valid && !candX.valid) {
    chosen = candZ;
  } else if (candZ.valid && candX.valid) {
    const mx = candX.metrics, mz = candZ.metrics;
    if (mz.fragmentCount !== mx.fragmentCount) chosen = mz.fragmentCount < mx.fragmentCount ? candZ : candX;
    else if (mz.disconnectedPlanes !== mx.disconnectedPlanes) chosen = mz.disconnectedPlanes < mx.disconnectedPlanes ? candZ : candX;
    else if (Math.abs(mz.intraJointCoverage - mx.intraJointCoverage) > 0.08) chosen = mz.intraJointCoverage > mx.intraJointCoverage ? candZ : candX;
    else if (mz.totalSubProfiles > mx.totalSubProfiles && Math.abs(mz.intraJointCoverage - mx.intraJointCoverage) > 0.02) chosen = candZ;
    else chosen = candX;
  }
  return {
    spanAxis: chosen.spanAxis,
    spanAxisMode: mode,
    subassemblies: chosen.subassemblies,
    profileGroupMap: chosen.profileGroupMap,
    groupRankMap: chosen.groupRankMap,
    axisMetrics: { X: candX.metrics, Z: candZ.metrics },
    axisWarnings,
  };
}

/**
 * Fallback clean step builder for simple 4-leg frames or manual X/Z axis override.
 * Strictly guarantees 0 empty steps and independent subassembly visibility.
 */
function buildAxisSteps(subassemblies, annotatedJoints, dagEdges, jointsById, allJoints, hasCycle) {
  const rawSteps = [];
  let subCounter = 0;
  let mergeCounter = 0;
  const subLabels = [];
  const cumulative = [];

  for (const subGrp of subassemblies) {
    if (!subGrp.profile_ids.length) continue;
    const isSub = subGrp.kind === 'subassembly';
    if (isSub) {
      const subId = `SUB_${String.fromCharCode(65 + (subCounter % 26))}`;
      const subLabel = letterLabel(subCounter);
      subCounter += 1;
      subLabels.push(subLabel);
      rawSteps.push({
        id: subGrp.id,
        step_kind: 'subassembly',
        kind: 'subassembly',
        subassembly_id: subId,
        subassembly_label: subLabel,
        merged_subassemblies: [],
        base_name: `${subLabel} · ${subGrp.name}`,
        visible_profile_ids: [...subGrp.profile_ids],
        existing_profile_ids: [],
        new_profile_ids: [...subGrp.profile_ids],
        constraint_notes: [],
      });
    } else {
      mergeCounter += 1;
      rawSteps.push({
        id: subGrp.id,
        step_kind: 'merge',
        kind: subGrp.kind,
        subassembly_id: `MERGE_${mergeCounter}`,
        subassembly_label: subGrp.name,
        merged_subassemblies: mergeCounter === 1 ? [...subLabels] : [],
        base_name: subGrp.name,
        visible_profile_ids: [...cumulative, ...subGrp.profile_ids],
        existing_profile_ids: [...cumulative],
        new_profile_ids: [...subGrp.profile_ids],
        constraint_notes: [],
      });
    }
    for (const pid of subGrp.profile_ids) cumulative.push(pid);
  }

  // Defer any floating profiles to a step where they physically attach to visible existing profiles
  const placedSoFar = new Set();
  const fullAdj = buildUndirectedAdj(allJoints);
  const cleanSteps = [];
  for (let i = 0; i < rawSteps.length; i++) {
    const st = rawSteps[i];
    if (st.step_kind === 'subassembly') {
      const { components } = getConnectedComponents(st.new_profile_ids, allJoints);
      if (components.length > 1) {
        st.new_profile_ids = [...components[0]];
        st.visible_profile_ids = [...components[0]];
        const rest = components.slice(1).flat();
        if (i + 1 < rawSteps.length) rawSteps[i + 1].new_profile_ids.push(...rest);
        else rawSteps.push({ ...st, id: `${st.id}_rest`, step_kind: 'merge', kind: 'merge', base_name: '补充连接件合拢', new_profile_ids: rest, existing_profile_ids: [], visible_profile_ids: [] });
      }
    } else {
      const attached = [];
      const deferred = [];
      const avail = new Set(placedSoFar);
      const pending = new Set(st.new_profile_ids);
      let progressed = true;
      while (progressed) {
        progressed = false;
        for (const pid of Array.from(pending)) {
          const ok = Array.from(fullAdj.get(pid) || []).some((nb) => avail.has(nb));
          if (ok) {
            attached.push(pid);
            avail.add(pid);
            pending.delete(pid);
            progressed = true;
          }
        }
      }
      for (const pid of pending) deferred.push(pid);
      if (deferred.length > 0 && i + 1 < rawSteps.length) {
        rawSteps[i + 1].new_profile_ids.push(...deferred);
      } else if (deferred.length > 0) {
        attached.push(...deferred);
      }
      st.new_profile_ids = attached;
      st.existing_profile_ids = Array.from(placedSoFar);
      st.visible_profile_ids = [...st.existing_profile_ids, ...st.new_profile_ids];
    }
    if (st.new_profile_ids.length > 0) {
      cleanSteps.push(st);
      for (const pid of st.new_profile_ids) placedSoFar.add(pid);
    }
  }

  void dagEdges;
  void jointsById;
  void hasCycle;
  assignJointsToSteps(cleanSteps, annotatedJoints);
  return cleanSteps;
}

/**
 * Split profiles into connected components using undirected BFS over rigid joints.
 * Sorted by profile count DESC, then bounding-box volume DESC.
 */
export function splitConnectedComponents(profiles, joints = []) {
  if (!profiles.length) return [];
  const byId = new Map(profiles.map((p) => [String(p.id), p]));
  const adj = new Map();
  for (const p of profiles) adj.set(String(p.id), new Set());
  for (const j of joints || []) {
    const a = String(j.src_profile_id);
    const b = String(j.dst_profile_id);
    if (!byId.has(a) || !byId.has(b) || a === b) continue;
    adj.get(a).add(b);
    adj.get(b).add(a);
  }

  const visited = new Set();
  const comps = [];
  for (const p of profiles) {
    const startId = String(p.id);
    if (visited.has(startId)) continue;
    const queue = [startId];
    visited.add(startId);
    const compIds = [];
    while (queue.length > 0) {
      const cur = queue.shift();
      compIds.push(cur);
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    const compProfiles = compIds.map((id) => byId.get(id)).filter(Boolean);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const cp of compProfiles) {
      const pad = Math.max(Number(cp.section_w || 0), Number(cp.section_h || 0), 20) * 0.5;
      for (const pt of [cp.start_xyz, cp.end_xyz]) {
        if (!Array.isArray(pt) || pt.length < 3) continue;
        minX = Math.min(minX, pt[0] - pad); maxX = Math.max(maxX, pt[0] + pad);
        minY = Math.min(minY, pt[1] - pad); maxY = Math.max(maxY, pt[1] + pad);
        minZ = Math.min(minZ, pt[2] - pad); maxZ = Math.max(maxZ, pt[2] + pad);
      }
    }
    const volume = Number.isFinite(minX)
      ? Math.max(0, maxX - minX) * Math.max(0, maxY - minY) * Math.max(0, maxZ - minZ)
      : 0;
    const compIdSet = new Set(compIds);
    const compJoints = (joints || []).filter(
      (j) => compIdSet.has(String(j.src_profile_id)) && compIdSet.has(String(j.dst_profile_id))
    );
    comps.push({
      profileIds: compIds,
      profiles: compProfiles,
      joints: compJoints,
      volume,
    });
  }

  comps.sort((a, b) => {
    if (b.profiles.length !== a.profiles.length) return b.profiles.length - a.profiles.length;
    if (b.volume !== a.volume) return b.volume - a.volume;
    return String(a.profileIds[0] || '').localeCompare(String(b.profileIds[0] || ''));
  });
  return comps;
}

/**
 * Evaluate exact physical DAG violation count for a candidate step list.
 * Used to pick the lowest-conflict axis in `auto` mode and surface switch suggestions.
 */
function countPlanAxisViolations(candidateSteps, dagEdges, jointsById) {
  const nonEmpty = (candidateSteps || []).filter((st) => (st.new_profile_ids || []).length > 0);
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
      const j = jointsById.get(jid);
      if (j && visIds.has(String(j.src_profile_id)) && visIds.has(String(j.dst_profile_id))) {
        jointToStepIdx.set(jid, idx);
      }
    }
  });
  const checkBlockerStep = (pid) => {
    const k = String(pid);
    return mergeArrivalStep.has(k) ? mergeArrivalStep.get(k) : profileToStepIdx.get(k);
  };
  const byRule = {
    short_before_long: 0,
    tool_clearance: 0,
    whistle_slide_clearance: 0,
    whistle_slot_entry: 0,
  };
  let total = 0;
  for (const e of dagEdges || []) {
    if (e.rule === 'short_before_long') {
      const a = jointToStepIdx.get(e.from.slice(2));
      const b = jointToStepIdx.get(e.to.slice(2));
      if (a !== undefined && b !== undefined && a > b) {
        byRule.short_before_long += 1;
        total += 1;
      }
    } else if (e.rule === 'tool_clearance' || e.rule === 'whistle_slide_clearance' || e.rule === 'whistle_slot_entry') {
      const a = jointToStepIdx.get(e.from.slice(2));
      const b = checkBlockerStep(e.to.slice(2));
      if (a !== undefined && b !== undefined && a > b) {
        byRule[e.rule] = (byRule[e.rule] || 0) + 1;
        total += 1;
      }
    }
  }
  return { total, byRule };
}

/**
 * Build an assembly plan scoped to a single connected component (or full single-frame model).
 */
function buildSingleAssemblyPlan(model, joints = [], annotations = {}, compileResult = null, assemblyOverrides = null, meta = {}) {
  const assemblyId = meta.assembly_id || 'A1';
  const assemblyIndex = meta.assembly_index || 1;
  const assemblyName = meta.assembly_name || '主框架';
  const idPrefix = meta.idPrefix || '';
  const isStandaloneSmall = Boolean(meta.forceSingleFrameStep);

  const profiles = model?.profiles || [];
  const allCompProfileIds = profiles.map((p) => String(p.id));
  const profilesById = new Map(profiles.map((p) => [String(p.id), p]));
  const jointsById = new Map((joints || []).map((j) => [String(j.joint_id), j]));
  const overrides = assemblyOverrides && typeof assemblyOverrides === 'object' ? assemblyOverrides : {};
  const stepTitleOverrides = overrides.step_titles && typeof overrides.step_titles === 'object' ? overrides.step_titles : {};
  const profileStepOverrides = overrides.profile_step_map && typeof overrides.profile_step_map === 'object' ? overrides.profile_step_map : {};
  const requestedMode = overrides.span_axis_mode === 'X' || overrides.span_axis_mode === 'Z' ? overrides.span_axis_mode : 'auto';

  // 1. Soft decomposition (both X & Z evaluated for fallback and conflict comparison)
  const soft = computeSoftDecomposition(profiles, joints, requestedMode);
  const warnings = [...(soft.axisWarnings || [])];
  const structuredWarnings = (soft.axisWarnings || []).map((msg) => ({
    rule: 'axis_info',
    label: '拆解方向提示',
    text: msg,
    assembly_id: assemblyId,
  }));

  // 2. Build Hard-Constraint DAG (all physical rules, zero false C -> A reversals!)
  const dagNodes = profiles.map((p) => `p:${String(p.id)}`);
  const dagEdges = [];
  const edgeSeen = new Set();
  const addEdge = (from, to, rule, reason) => {
    if (from === to) return;
    const key = `${from}->${to}|${rule}`;
    if (edgeSeen.has(key)) return;
    edgeSeen.add(key);
    dagEdges.push({ from, to, rule, reason });
  };

  const annotatedJoints = (joints || []).filter((j) => {
    const proc = annotations?.[j.joint_id]?.process;
    return proc === 'countersunk_long_screw' || proc === 'through_short_screw_fastener' || proc === 'double_whistle_hole';
  });
  for (const j of annotatedJoints) dagNodes.push(`j:${j.joint_id}`);

  // Rule 1: Same-cavity orthogonal interference (short_before_long: B before A)
  const byDst = new Map();
  for (const j of annotatedJoints) {
    const proc = annotations[j.joint_id]?.process;
    if (proc !== 'countersunk_long_screw' && proc !== 'through_short_screw_fastener') continue;
    const dId = String(j.dst_profile_id);
    if (!byDst.has(dId)) byDst.set(dId, []);
    byDst.get(dId).push(j);
  }
  for (const [dstId, list] of byDst.entries()) {
    const dstP = profilesById.get(dstId);
    const base = dstP ? getBaseModule(dstP.section_w, dstP.section_h) : 40;
    const windowMm = Math.max(15, base * 0.4);
    for (let i = 0; i < list.length; i++) {
      for (let k = i + 1; k < list.length; k++) {
        const a = list[i], b = list[k];
        if (ORTHOGONAL_GROUP[a.dst_face] === ORTHOGONAL_GROUP[b.dst_face]) continue;
        if (Math.abs(Number(a.dst_offset_mm) - Number(b.dst_offset_mm)) >= windowMm) continue;
        const pa = annotations[a.joint_id].process;
        const pb = annotations[b.joint_id].process;
        if (pa === 'through_short_screw_fastener' && pb === 'countersunk_long_screw') {
          addEdge(`j:${a.joint_id}`, `j:${b.joint_id}`, 'short_before_long', `同腔体正交穿插：需先装短螺丝 (${a.joint_id}) 再装长螺丝 (${b.joint_id})`);
        } else if (pb === 'through_short_screw_fastener' && pa === 'countersunk_long_screw') {
          addEdge(`j:${b.joint_id}`, `j:${a.joint_id}`, 'short_before_long', `同腔体正交穿插：需先装短螺丝 (${b.joint_id}) 再装长螺丝 (${a.joint_id})`);
        }
      }
    }
  }

  // Rule 2: 3D screw / wrench clearance & whistle slide-in clearance
  // Note: tightened countersunk screw (A) sits recessed inside profile cavity and NEVER blocks C1/C2.
  // Only a profile body obstructing the wrench channel / lateral slide path creates a hard edge (A -> C).
  for (const j of annotatedJoints) {
    const proc = annotations[j.joint_id]?.process;
    const srcP = profilesById.get(String(j.src_profile_id));
    const dstP = profilesById.get(String(j.dst_profile_id));
    if (!srcP || !dstP) continue;
    const base = getBaseModule(dstP.section_w, dstP.section_h);
    const factor = TOOL_CLEARANCE_FACTOR[proc] || 3.0;
    const clearanceLen = base * factor;
    const exclude = new Set([String(srcP.id), String(dstP.id)]);

    if (proc === 'countersunk_long_screw' || proc === 'through_short_screw_fastener') {
      const n = normVec(j.normal_xyz || [1, 0, 0]);
      const thickness = (j.dst_face === 'A' || j.dst_face === 'C') ? dstP.section_w : dstP.section_h;
      const oppPoint = sub(j.contact_point_xyz, scale(n, thickness));
      const p0 = sub(oppPoint, scale(n, 1.0));
      const p1 = sub(oppPoint, scale(n, clearanceLen));
      for (const other of profiles) {
        const oid = String(other.id);
        if (exclude.has(oid)) continue;
        if (segmentIntersectsProfileOBB(p0, p1, other, 0.4)) {
          addEdge(`j:${j.joint_id}`, `p:${oid}`, 'tool_clearance', `扳手通道遮挡：先完成 ${j.joint_id} 锁紧，再安装型材 #${oid}`);
        }
      }
    } else if (proc === 'double_whistle_hole') {
      const srcBase = getBaseModule(srcP.section_w, srcP.section_h);
      const slideLen = Math.max(35, base * 1.3);
      const slideOutClearance = Math.max(25, base * 0.85);
      const awayDir = j.src_end === 'start' ? srcP.axis_y : scale(srcP.axis_y, -1);
      const srcEndPt = j.src_end === 'start' ? srcP.start_xyz : srcP.end_xyz;
      const activeFaces = getWhistleActiveNormals(annotations[j.joint_id], srcP, dstP);
      const relSlot = sub(j.contact_point_xyz, srcP.start_xyz);

      const slidePlanePt = add(j.contact_point_xyz, scale(awayDir, Math.min(base * 0.3, srcP.length_mm * 0.15)));
      for (const { normal, halfDist } of activeFaces) {
        const align = dot(normal, dstP.axis_y);
        const slideDir = align >= 0 ? dstP.axis_y : scale(dstP.axis_y, -1);
        const distToSrcFace = Math.max(1.0, halfDist - dot(relSlot, normal));
        const sp0 = add(slidePlanePt, scale(slideDir, distToSrcFace + 1.0));
        const sp1 = add(slidePlanePt, scale(slideDir, Math.max(distToSrcFace + slideOutClearance, slideLen)));
        for (const other of profiles) {
          const oid = String(other.id);
          if (exclude.has(oid)) continue;
          if (segmentIntersectsProfileOBB(sp0, sp1, other, 0.4)) {
            addEdge(`j:${j.joint_id}`, `p:${oid}`, 'whistle_slide_clearance', `型材 #${oid} 会挡住口哨连接件本体沿槽滑入`);
          }
        }
      }

      const distStart = Math.min(18, srcP.length_mm * 0.25);
      const distHole = Math.min(33, srcP.length_mm * 0.4);
      const wrenchOff = Math.max(2.0, srcBase * 0.15);
      for (const { normal, halfDist } of activeFaces) {
        const isX = Math.abs(dot(normal, srcP.axis_x)) > 0.9;
        const perpAxis = isX ? srcP.axis_z : srcP.axis_x;
        const perpCoord = dot(relSlot, perpAxis);
        const slotSurfacePt = add(add(srcEndPt, scale(perpAxis, perpCoord)), scale(normal, halfDist + wrenchOff));
        const p0 = add(slotSurfacePt, scale(awayDir, distStart));
        const p1 = add(slotSurfacePt, scale(awayDir, distHole + clearanceLen));
        for (const other of profiles) {
          const oid = String(other.id);
          if (exclude.has(oid)) continue;
          if (segmentIntersectsProfileOBB(p0, p1, other, 0.4)) {
            addEdge(`j:${j.joint_id}`, `p:${oid}`, 'tool_clearance', `口哨顶丝扳手通道遮挡：先完成 ${j.joint_id} 锁紧，再安装型材 #${oid}`);
          }
        }
      }
    }
  }

  // Rule 3: Whistle slot end-entry rule (30-series post-insert exempt; 20/40-series preload enforced)
  const getSoftRank = (pid) => soft.groupRankMap.get(soft.profileGroupMap.get(String(pid))) ?? 999;
  const whistleBarriers = [];
  for (const j of annotatedJoints) {
    if (annotations[j.joint_id]?.process !== 'double_whistle_hole') continue;
    const dstP = profilesById.get(String(j.dst_profile_id));
    if (!dstP || !requiresWhistlePreloadNut(dstP)) continue;
    const dstBase = getBaseModule(dstP.section_w, dstP.section_h);
    const exclude = new Set([String(j.src_profile_id), String(dstP.id)]);
    const startBlocker = findEndBlockerProfile(dstP, 'start', exclude, profiles);
    const endBlocker = findEndBlockerProfile(dstP, 'end', exclude, profiles);
    if (startBlocker && endBlocker) {
      whistleBarriers.push({
        joint_id: j.joint_id,
        dst_profile_id: String(dstP.id),
        start_blocker_id: String(startBlocker.id),
        end_blocker_id: String(endBlocker.id),
      });
      const rStart = getSoftRank(startBlocker.id);
      const rEnd = getSoftRank(endBlocker.id);
      const laterBlocker = rStart >= rEnd ? startBlocker : endBlocker;
      addEdge(
        `j:${j.joint_id}`,
        `p:${String(laterBlocker.id)}`,
        'whistle_slot_entry',
        `预埋螺母槽口封死：母材 #${dstP.id}（${Math.round(dstBase)}系预埋）两端均会被封堵，需在安装封端件 #${laterBlocker.id} 前先装入预埋螺母 (${j.joint_id})`
      );
    }
  }

  // 3. Sort DAG & detect cycles
  const rankOfNode = (nid) => {
    if (nid.startsWith('p:')) return getSoftRank(nid.slice(2)) * 10;
    const j = jointsById.get(nid.slice(2));
    if (!j) return 9990;
    return Math.max(getSoftRank(j.src_profile_id), getSoftRank(j.dst_profile_id)) * 10 + 5;
  };
  const { hasCycle, cycles } = kahnSort(dagNodes, dagEdges, rankOfNode);
  if (hasCycle) {
    for (const cyc of cycles) {
      const labels = cyc.map((n) => (n.startsWith('p:') ? `型材#${n.slice(2)}` : n.slice(2)));
      const msg = `检测到物理装配死锁环路（请调整工艺或人工调整步骤）：${labels.join(' ↔ ')}`;
      warnings.push(msg);
      structuredWarnings.push({ rule: 'cycle', label: '装配死锁环路', text: msg, assembly_id: assemblyId });
    }
  }

  // 4. Plan steps:
  //    - Small independent frame component (<=6 profiles in multi-assembly model): 1 standalone frame step
  //    - Otherwise compare X / Z physical conflicts; in `auto` mode pick fewest-conflict plan
  //      (keeping physics-driven plan when it ties or beats X/Z for 100% single-assembly compatibility).
  let plannedSteps = null;
  let finalSubassemblies = soft.subassemblies;
  let finalSpanAxis = soft.spanAxis;

  const candXDecomp = evaluateAxisDecomposition(profiles, joints, 'X');
  const candZDecomp = evaluateAxisDecomposition(profiles, joints, 'Z');
  const stepsX = buildAxisSteps(candXDecomp.subassemblies, annotatedJoints, dagEdges, jointsById, joints, hasCycle);
  const stepsZ = buildAxisSteps(candZDecomp.subassemblies, annotatedJoints, dagEdges, jointsById, joints, hasCycle);
  const violX = countPlanAxisViolations(stepsX, dagEdges, jointsById);
  const violZ = countPlanAxisViolations(stepsZ, dagEdges, jointsById);

  if (isStandaloneSmall) {
    const compIds = [...allCompProfileIds];
    const singleStep = {
      id: `${assemblyId}_frame`,
      step_kind: 'subassembly',
      kind: 'subassembly',
      subassembly_id: `${assemblyId}_FRAME`,
      subassembly_label: assemblyName,
      merged_subassemblies: [],
      base_name: assemblyName,
      new_profile_ids: compIds,
      highlight_profile_ids: compIds,
      existing_profile_ids: [],
      visible_profile_ids: compIds,
      joint_ids: [],
      constraint_notes: [],
    };
    assignJointsToSteps([singleStep], annotatedJoints);
    plannedSteps = [singleStep];
    finalSubassemblies = [{
      id: `${assemblyId}_frame`,
      kind: 'subassembly',
      name: assemblyName,
      plane_axis: soft.spanAxis,
      plane_coord_mm: 0,
      profile_ids: compIds,
    }];
    finalSpanAxis = soft.spanAxis;
  } else if (requestedMode === 'auto') {
    let physPlan = null;
    let violPhys = null;
    if (!hasCycle) {
      const candidate = buildPhysicsDrivenSteps(
        profiles, joints, annotatedJoints, annotations, dagEdges, whistleBarriers, jointsById, profilesById
      );
      if (candidate && candidate.steps.length > 0) {
        physPlan = candidate;
        violPhys = countPlanAxisViolations(candidate.steps, dagEdges, jointsById);
      }
    }
    // Axis winner strictly minimizes physical conflicts; tie falls back to geometric heuristic (`soft.spanAxis`)
    let bestAxis = soft.spanAxis;
    let bestAxisSteps = soft.spanAxis === 'Z' ? stepsZ : stepsX;
    let bestAxisSub = soft.spanAxis === 'Z' ? candZDecomp.subassemblies : candXDecomp.subassemblies;
    let bestAxisViol = soft.spanAxis === 'Z' ? violZ : violX;
    if (violZ.total < violX.total) {
      bestAxis = 'Z';
      bestAxisSteps = stepsZ;
      bestAxisSub = candZDecomp.subassemblies;
      bestAxisViol = violZ;
    } else if (violX.total < violZ.total) {
      bestAxis = 'X';
      bestAxisSteps = stepsX;
      bestAxisSub = candXDecomp.subassemblies;
      bestAxisViol = violX;
    }

    if (physPlan && violPhys.total <= bestAxisViol.total) {
      plannedSteps = physPlan.steps;
      finalSubassemblies = physPlan.subassemblies;
      finalSpanAxis = physPlan.spanAxis;
    } else {
      plannedSteps = bestAxisSteps;
      finalSubassemblies = bestAxisSub;
      finalSpanAxis = bestAxis;
    }
  } else if (requestedMode === 'Z') {
    plannedSteps = stepsZ;
    finalSubassemblies = candZDecomp.subassemblies;
    finalSpanAxis = 'Z';
  } else {
    plannedSteps = stepsX;
    finalSubassemblies = candXDecomp.subassemblies;
    finalSpanAxis = 'X';
  }
  if (!plannedSteps) {
    plannedSteps = buildAxisSteps(soft.subassemblies, annotatedJoints, dagEdges, jointsById, joints, hasCycle);
  }

  // Namespace step IDs for secondary assemblies so manual overrides / locked cameras never collide
  if (idPrefix) {
    plannedSteps = plannedSteps.map((st) => ({
      ...st,
      id: st.id.startsWith(idPrefix) ? st.id : `${idPrefix}${st.id}`,
      subassembly_id: st.subassembly_id && !st.subassembly_id.startsWith(idPrefix)
        ? `${idPrefix}${st.subassembly_id}`
        : st.subassembly_id,
    }));
  }

  // 5. Apply optional user manual profile-to-step overrides safely (keep zero empty steps!)
  if (Object.keys(profileStepOverrides).length > 0 && plannedSteps.length > 0) {
    const stepByPid = new Map();
    plannedSteps.forEach((st, idx) => {
      for (const pid of st.new_profile_ids) stepByPid.set(String(pid), idx);
    });
    for (const [pid, targetOneBased] of Object.entries(profileStepOverrides)) {
      if (!profilesById.has(String(pid))) continue;
      const curIdx = stepByPid.get(String(pid));
      const targetIdx = Math.max(0, Math.min(plannedSteps.length - 1, Number(targetOneBased) - 1));
      if (curIdx === undefined || curIdx === targetIdx) continue;
      plannedSteps[curIdx].new_profile_ids = plannedSteps[curIdx].new_profile_ids.filter((x) => x !== String(pid));
      plannedSteps[curIdx].visible_profile_ids = plannedSteps[curIdx].visible_profile_ids.filter((x) => x !== String(pid));
      plannedSteps[targetIdx].new_profile_ids.push(String(pid));
      if (!plannedSteps[targetIdx].visible_profile_ids.includes(String(pid))) {
        plannedSteps[targetIdx].visible_profile_ids.push(String(pid));
      }
      stepByPid.set(String(pid), targetIdx);
    }
    plannedSteps = plannedSteps.filter((st) => st.new_profile_ids.length > 0);
    // Recalculate cumulative existing/visible profile lists after manual reordering
    // so moved-earlier parts never vanish and moved-later parts never appear prematurely.
    const seenBefore = new Set();
    for (const st of plannedSteps) {
      const curNew = st.new_profile_ids.map(String);
      const curNewSet = new Set(curNew);
      if ((st.step_kind || st.kind) === 'merge') {
        const existing = Array.from(seenBefore).filter((id) => !curNewSet.has(id));
        st.existing_profile_ids = existing;
        st.visible_profile_ids = Array.from(new Set([...existing, ...curNew]));
      } else {
        st.existing_profile_ids = [];
        st.visible_profile_ids = Array.from(new Set(curNew));
      }
      for (const id of curNew) seenBefore.add(id);
    }
    assignJointsToSteps(plannedSteps, annotatedJoints);
  }

  // 6. Final step objects with unified metadata (zero empty steps guaranteed!)
  const profileToStepIdx = new Map();
  const jointToStepIdx = new Map();
  const cumulative = [];
  const looseSeen = new Set();

  const nonEmpty = plannedSteps.filter((st) => (st.new_profile_ids || []).length > 0);
  const finalSteps = nonEmpty.map((st, idx) => {
    const newIds = st.new_profile_ids.map(String);
    const existingIds = (st.existing_profile_ids || []).map(String);
    const visibleIds = Array.from(new Set((st.visible_profile_ids || [...existingIds, ...newIds]).map(String)));
    const highlightIds = Array.from(new Set((st.highlight_profile_ids || newIds).map(String)));
    const looseNewIds = highlightIds.filter((pid) => {
      if (looseSeen.has(pid)) return false;
      looseSeen.add(pid);
      return true;
    });
    for (const pid of newIds) {
      if (!cumulative.includes(pid)) cumulative.push(pid);
      if (!profileToStepIdx.has(pid)) profileToStepIdx.set(pid, idx);
    }
    const jids = (st.joint_ids || []).filter((jid) => {
      const j = jointsById.get(jid);
      return j && visibleIds.includes(String(j.src_profile_id)) && visibleIds.includes(String(j.dst_profile_id));
    });
    for (const jid of jids) jointToStepIdx.set(jid, idx);

    const activeNotes = [...new Set(st.constraint_notes || [])];
    for (const e of dagEdges) {
      if (e.rule === 'short_before_long' && jids.includes(e.to.slice(2))) activeNotes.push(e.reason);
      else if ((e.rule === 'tool_clearance' || e.rule === 'whistle_slide_clearance' || e.rule === 'whistle_slot_entry') && jids.includes(e.from.slice(2))) {
        activeNotes.push(e.reason);
      }
    }

    const title = stepTitleOverrides[st.id] || st.base_name;
    return {
      step_index: idx + 1,
      id: st.id,
      kind: st.kind || st.step_kind || 'subassembly',
      step_kind: st.step_kind || 'subassembly',
      subassembly_id: st.subassembly_id || st.id,
      subassembly_label: st.subassembly_label || title,
      merged_subassemblies: Array.isArray(st.merged_subassemblies) ? [...st.merged_subassemblies] : [],
      title,
      profile_ids: newIds,
      new_profile_ids: newIds,
      highlight_profile_ids: highlightIds,
      loose_new_profile_ids: looseNewIds,
      existing_profile_ids: existingIds,
      visible_profile_ids: visibleIds,
      cumulative_profile_ids: [...cumulative],
      joint_ids: jids,
      hardware: summarizeHardwareForJoints(jids, jointsById, annotations, profilesById, compileResult),
      constraint_notes: [...new Set(activeNotes)],
      has_cycle_warning: hasCycle && cycles.some((cyc) => cyc.some((n) => (n.startsWith('p:') ? newIds.includes(n.slice(2)) : jids.includes(n.slice(2))))),
      assembly_id: assemblyId,
      assembly_name: assemblyName,
      assembly_step_index: idx + 1,
      assembly_step_total: nonEmpty.length,
      assembly_profile_ids: allCompProfileIds,
    };
  });

  // Final violation check (e.g. if user overrode manual step ordering)
  // Use arrival step for end-cap profiles that are pre-built independently and merged later
  const mergeArrivalStep = new Map();
  finalSteps.forEach((st, idx) => {
    if (st.step_kind === 'merge') {
      for (const pid of st.new_profile_ids) mergeArrivalStep.set(String(pid), idx);
    }
  });
  const checkBlockerStep = (pid) => {
    const k = String(pid);
    return mergeArrivalStep.has(k) ? mergeArrivalStep.get(k) : profileToStepIdx.get(k);
  };
  const RULE_LABELS = {
    short_before_long: '同腔体正交穿插',
    tool_clearance: '扳手通道遮挡',
    whistle_slide_clearance: '口哨滑入通道遮挡',
    whistle_slot_entry: '预埋螺母槽口封死',
  };
  for (const e of dagEdges) {
    if (e.rule === 'short_before_long') {
      const a = jointToStepIdx.get(e.from.slice(2));
      const b = jointToStepIdx.get(e.to.slice(2));
      if (a !== undefined && b !== undefined && a > b) {
        const msg = `步骤顺序违反物理约束：${e.reason}（当前第 ${a + 1} 步晚于第 ${b + 1} 步）`;
        warnings.push(msg);
        structuredWarnings.push({ rule: e.rule, label: RULE_LABELS[e.rule] || '物理约束', text: msg, step_a: a + 1, step_b: b + 1, assembly_id: assemblyId });
      }
    } else if (e.rule === 'tool_clearance' || e.rule === 'whistle_slide_clearance' || e.rule === 'whistle_slot_entry') {
      const a = jointToStepIdx.get(e.from.slice(2));
      const b = checkBlockerStep(e.to.slice(2));
      if (a !== undefined && b !== undefined && a > b) {
        const msg = `步骤顺序违反物理约束：${e.reason}（当前第 ${a + 1} 步晚于第 ${b + 1} 步）`;
        warnings.push(msg);
        structuredWarnings.push({ rule: e.rule, label: RULE_LABELS[e.rule] || '物理约束', text: msg, step_a: a + 1, step_b: b + 1, assembly_id: assemblyId });
      }
    }
  }

  const finalViol = countPlanAxisViolations(finalSteps, dagEdges, jointsById);
  const otherAxis = finalSpanAxis === 'X' ? 'Z' : 'X';
  const otherViol = otherAxis === 'Z' ? violZ.total : violX.total;
  const axisConflictSummary = {
    current_axis: finalSpanAxis,
    other_axis: otherAxis,
    current_conflicts: finalViol.total,
    other_conflicts: otherViol,
    X: violX.total,
    Z: violZ.total,
    suggest_axis: (!isStandaloneSmall && otherViol < finalViol.total) ? otherAxis : null,
  };

  const assemblies = [{
    assembly_id: assemblyId,
    assembly_index: assemblyIndex,
    assembly_name: assemblyName,
    profile_ids: allCompProfileIds,
    profile_count: allCompProfileIds.length,
    step_count: finalSteps.length,
    span_axis: finalSpanAxis,
    is_small_frame: isStandaloneSmall,
    conflict_count: finalViol.total,
  }];

  return {
    schema_version: '2.0',
    span_axis_mode: soft.spanAxisMode,
    primary_span_axis: finalSpanAxis,
    subassemblies: finalSubassemblies,
    assemblies,
    steps: finalSteps,
    dag: { nodes: dagNodes, edges: dagEdges, cycles },
    warnings: [...new Set(warnings)],
    structured_warnings: structuredWarnings,
    axisConflictSummary,
  };
}

/**
 * Build full AssemblyPlan with automatic connected-component splitting (multi-product support),
 * conflict-minimizing `auto` axis selection, physical DAG, deadlock warnings, and manual overrides.
 * Single-component models remain 100% backward compatible in step structure and naming.
 */
export function buildAssemblyPlan(model, joints = [], annotations = {}, compileResult = null, assemblyOverrides = null) {
  const profiles = model?.profiles || [];
  const components = splitConnectedComponents(profiles, joints);

  // Single-component (or empty) fast path: 100% backward compatible naming & step structure
  if (components.length <= 1) {
    return buildSingleAssemblyPlan(model, joints, annotations, compileResult, assemblyOverrides, {
      assembly_id: 'A1',
      assembly_index: 1,
      assembly_name: '主框架',
      idPrefix: '',
    });
  }

  // Multi-component path: plan each connected component independently and concatenate serially
  const overrides = assemblyOverrides && typeof assemblyOverrides === 'object' ? assemblyOverrides : {};
  const requestedMode = overrides.span_axis_mode === 'X' || overrides.span_axis_mode === 'Z' ? overrides.span_axis_mode : 'auto';
  const allAssemblies = [];
  const allSteps = [];
  const allSubassemblies = [];
  const allNodes = [];
  const allEdges = [];
  const allCycles = [];
  const allWarnings = [];
  const allStructuredWarnings = [];
  const cumulativeGlobal = [];
  let sumCurConflicts = 0;
  let sumXConflicts = 0;
  let sumZConflicts = 0;
  let primaryAxis = 'X';
  let mainSummary = null;

  components.forEach((comp, cIdx) => {
    const assemblyId = `A${cIdx + 1}`;
    const assemblyIndex = cIdx + 1;
    const isSmallStandalone = cIdx > 0 && comp.profiles.length <= 6;
    const assemblyName = cIdx === 0
      ? '成品 1（主框架）'
      : (isSmallStandalone ? `成品 ${assemblyIndex}（独立小框）` : `成品 ${assemblyIndex}（独立框体）`);

    const subModel = { ...model, profiles: comp.profiles };
    const subPlan = buildSingleAssemblyPlan(subModel, comp.joints, annotations, compileResult, overrides, {
      assembly_id: assemblyId,
      assembly_index: assemblyIndex,
      assembly_name: assemblyName,
      idPrefix: cIdx === 0 ? '' : `${assemblyId}_`,
      forceSingleFrameStep: isSmallStandalone,
    });

    if (cIdx === 0) {
      primaryAxis = subPlan.primary_span_axis;
      mainSummary = subPlan.axisConflictSummary;
    }
    sumCurConflicts += subPlan.axisConflictSummary.current_conflicts;
    sumXConflicts += subPlan.axisConflictSummary.X;
    sumZConflicts += subPlan.axisConflictSummary.Z;

    allAssemblies.push(...subPlan.assemblies);
    allSubassemblies.push(...subPlan.subassemblies);
    allNodes.push(...subPlan.dag.nodes);
    allEdges.push(...subPlan.dag.edges);
    allCycles.push(...subPlan.dag.cycles);

    const stepTotalInComp = subPlan.steps.length;
    const stepOffset = allSteps.length;
    subPlan.steps.forEach((st, sIdx) => {
      for (const pid of st.new_profile_ids || []) {
        if (!cumulativeGlobal.includes(pid)) cumulativeGlobal.push(pid);
      }
      allSteps.push({
        ...st,
        step_index: stepOffset + sIdx + 1,
        assembly_id: assemblyId,
        assembly_name: assemblyName,
        assembly_step_index: sIdx + 1,
        assembly_step_total: stepTotalInComp,
        assembly_profile_ids: comp.profileIds,
        cumulative_profile_ids: [...cumulativeGlobal],
      });
    });

    // Offset step numbers inside warning text so they match global step_index
    for (const sw of subPlan.structured_warnings || []) {
      const remapped = { ...sw, assembly_name: assemblyName };
      if (sw.step_a !== undefined) remapped.step_a = sw.step_a + stepOffset;
      if (sw.step_b !== undefined) remapped.step_b = sw.step_b + stepOffset;
      if (stepOffset > 0 && sw.step_a !== undefined && sw.step_b !== undefined) {
        remapped.text = sw.text.replace(
          /（当前第 \d+ 步晚于第 \d+ 步）/,
          `（当前第 ${remapped.step_a} 步晚于第 ${remapped.step_b} 步）`
        );
      }
      allStructuredWarnings.push(remapped);
      allWarnings.push(`[${assemblyName}] ${remapped.text}`);
    }
  });

  // Append a clean finished-state panorama overview step for multi-product projects only
  const allProjectProfileIds = profiles.map((p) => String(p.id));
  allSteps.push({
    step_index: allSteps.length + 1,
    id: 'ALL_overview',
    kind: 'overview',
    step_kind: 'overview',
    step_type: 'overview',
    is_overview: true,
    subassembly_id: 'ALL_OVERVIEW',
    subassembly_label: '全部成品',
    merged_subassemblies: [],
    title: '全部成品全景总览',
    profile_ids: [],
    new_profile_ids: [],
    highlight_profile_ids: [],
    loose_new_profile_ids: [],
    existing_profile_ids: [...allProjectProfileIds],
    visible_profile_ids: [...allProjectProfileIds],
    cumulative_profile_ids: [...allProjectProfileIds],
    joint_ids: [],
    joints: [],
    step_joints: [],
    hardware: [],
    constraint_notes: [],
    has_cycle_warning: false,
    assembly_id: 'ALL',
    assembly_name: '全部成品',
    assembly_step_index: 1,
    assembly_step_total: 1,
    assembly_profile_ids: [...allProjectProfileIds],
  });

  const altAxis = primaryAxis === 'X' ? 'Z' : 'X';
  const altTotal = altAxis === 'Z' ? sumZConflicts : sumXConflicts;
  const axisConflictSummary = {
    current_axis: primaryAxis,
    other_axis: altAxis,
    current_conflicts: sumCurConflicts,
    other_conflicts: altTotal,
    X: sumXConflicts,
    Z: sumZConflicts,
    suggest_axis: altTotal < sumCurConflicts ? altAxis : (mainSummary?.suggest_axis || null),
  };

  return {
    schema_version: '2.1',
    span_axis_mode: requestedMode,
    primary_span_axis: primaryAxis,
    subassemblies: allSubassemblies,
    assemblies: allAssemblies,
    steps: allSteps,
    dag: { nodes: allNodes, edges: allEdges, cycles: allCycles },
    warnings: [...new Set(allWarnings)],
    structured_warnings: allStructuredWarnings,
    axisConflictSummary,
  };
}
