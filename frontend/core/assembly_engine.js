/**
 * Pure frontend assembly sequence engine with physical hard-constraint DAG,
 * cycle detection, and "Left -> Mid -> Right -> Merge -> Internal" decomposition.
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

function sub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function add(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function scale(v, s) {
  return [v[0] * s, v[1] * s, v[2] * s];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function lenVec(v) {
  return Math.sqrt(dot(v, v));
}

function normVec(v) {
  const l = lenVec(v);
  return l > 1e-12 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 1, 0];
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
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return false;
    }
  }
  return tMax >= tMin;
}

/**
 * Test if a point sits inside profile OBB (expanded by tol).
 */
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

/**
 * Find a profile blocking an end ('start' or 'end') of `dstProfile`.
 */
function findEndBlockerProfile(dstProfile, endName, excludeIds, profiles) {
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
  const memberSet = new Set(profileIds);
  const adj = new Map();
  for (const pid of profileIds) adj.set(pid, new Set());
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
  for (const pid of profileIds) {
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
    components.push(comp);
  }
  components.sort((a, b) => b.length - a.length);
  return { components, intraJointCount };
}

function evaluateAxisDecomposition(profiles, joints, spanAxis) {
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

  const planeBuckets = clusters.map((c) => ({
    coord: Math.round(c.center * 10) / 10,
    profile_ids: [],
  }));
  const mergeIds = [];
  const internalIds = [];

  for (const p of profiles) {
    const pid = String(p.id);
    const sCoord = p.start_xyz[axisIdx];
    const eCoord = p.end_xyz[axisIdx];
    const sMatches = clusters
      .map((c, idx) => ({ idx, d: Math.abs(sCoord - c.center) }))
      .filter((x) => x.d <= planeTol)
      .sort((a, b) => a.d - b.d);
    const eMatches = clusters
      .map((c, idx) => ({ idx, d: Math.abs(eCoord - c.center) }))
      .filter((x) => x.d <= planeTol)
      .sort((a, b) => a.d - b.d);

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
  let fragmentCount = 0;
  let disconnectedPlanes = 0;
  let totalIntraJoints = 0;
  let totalSubProfiles = 0;
  let rankCounter = 0;

  planeBuckets.forEach((bucket, idx) => {
    if (bucket.profile_ids.length === 0) return;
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

    // Hard floor: ONLY connected components with >= 3 profiles become subassemblies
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
        activeSubs.push({
          id,
          kind: 'subassembly',
          name: `${baseName}${suffix}`,
          plane_axis: spanAxis,
          plane_coord_mm: bucket.coord,
          profile_ids: vc,
        });
        groupRankMap.set(id, rankCounter++);
        for (const pid of vc) {
          profileGroupMap.set(pid, id);
          totalSubProfiles += 1;
        }
      });
    }
  });

  if (mergeIds.length > 0) {
    const mergeName = spanAxis === 'Z' ? '深度横档合拢' : '跨框横梁合拢';
    activeSubs.push({
      id: 'merge_beams',
      kind: 'merge',
      name: mergeName,
      plane_axis: spanAxis,
      plane_coord_mm: null,
      profile_ids: mergeIds,
    });
    groupRankMap.set('merge_beams', rankCounter++);
    for (const pid of mergeIds) profileGroupMap.set(pid, 'merge_beams');
  }

  if (internalIds.length > 0) {
    activeSubs.push({
      id: 'internal_parts',
      kind: 'internal',
      name: '内部层板与补强',
      plane_axis: spanAxis,
      plane_coord_mm: null,
      profile_ids: internalIds,
    });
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
    return {
      spanAxis: mode === 'Z' ? 'Z' : 'X',
      spanAxisMode: mode,
      subassemblies: [],
      profileGroupMap: new Map(),
      groupRankMap: new Map(),
      axisMetrics: null,
      axisWarnings: [],
    };
  }

  const candX = evaluateAxisDecomposition(profiles, joints, 'X');
  const candZ = evaluateAxisDecomposition(profiles, joints, 'Z');
  const axisWarnings = [];

  let chosen = candX;
  if (mode === 'X') {
    chosen = candX;
    if (candX.metrics.fragmentCount > 0 || candX.metrics.disconnectedPlanes > 0) {
      axisWarnings.push(
        `已按「左中右」强制拆解：该方向有 ${candX.metrics.fragmentCount} 根未连通碎片，已自动归入「内部层板与补强」步骤（避免悬空散件）`
      );
    }
  } else if (mode === 'Z') {
    chosen = candZ;
    if (candZ.metrics.fragmentCount > 0 || candZ.metrics.disconnectedPlanes > 0) {
      axisWarnings.push(
        `已按「前中后」强制拆解：该方向有 ${candZ.metrics.fragmentCount} 根未连通碎片，已自动归入「内部层板与补强」步骤（避免悬空散件）`
      );
    }
  } else {
    // Auto: choose axis with highest physical connectivity; tie-break in favor of X (Left-Mid-Right)
    if (candZ.valid && !candX.valid) {
      chosen = candZ;
    } else if (candZ.valid && candX.valid) {
      const mx = candX.metrics;
      const mz = candZ.metrics;
      if (mz.fragmentCount !== mx.fragmentCount) {
        chosen = mz.fragmentCount < mx.fragmentCount ? candZ : candX;
      } else if (mz.disconnectedPlanes !== mx.disconnectedPlanes) {
        chosen = mz.disconnectedPlanes < mx.disconnectedPlanes ? candZ : candX;
      } else if (Math.abs(mz.intraJointCoverage - mx.intraJointCoverage) > 0.08) {
        chosen = mz.intraJointCoverage > mx.intraJointCoverage ? candZ : candX;
      } else if (mz.totalSubProfiles > mx.totalSubProfiles && Math.abs(mz.intraJointCoverage - mx.intraJointCoverage) > 0.02) {
        chosen = candZ;
      } else {
        // Tie-breaker: prefer Left-Mid-Right (X axis)
        chosen = candX;
      }
    }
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
 * Extract strongly connected components (size >= 2) using Tarjan's algorithm
 * to pinpoint minimal physical deadlock cycles.
 */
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
  for (const n of nodes) {
    adj.set(n, []);
    indeg.set(n, 0);
  }
  for (const e of edges) {
    if (!adj.has(e.from) || !adj.has(e.to)) continue;
    adj.get(e.from).push(e.to);
    indeg.set(e.to, indeg.get(e.to) + 1);
  }

  const available = [];
  for (const n of nodes) {
    if (indeg.get(n) === 0) available.push(n);
  }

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
  for (const h of compileResult?.hardware_bom?.derived || []) {
    derivedByKey.set(h.key, h);
  }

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
 * Build full AssemblyPlan with physical DAG, deadlock warnings, soft subassemblies,
 * hard-constraint sub-step splitting, and optional user manual overrides.
 */
export function buildAssemblyPlan(model, joints = [], annotations = {}, compileResult = null, assemblyOverrides = null) {
  const profiles = model?.profiles || [];
  const profilesById = new Map(profiles.map((p) => [String(p.id), p]));
  const jointsById = new Map((joints || []).map((j) => [String(j.joint_id), j]));
  const overrides = assemblyOverrides && typeof assemblyOverrides === 'object' ? assemblyOverrides : {};
  const stepTitleOverrides = overrides.step_titles && typeof overrides.step_titles === 'object' ? overrides.step_titles : {};
  const profileStepOverrides = overrides.profile_step_map && typeof overrides.profile_step_map === 'object' ? overrides.profile_step_map : {};
  const requestedMode = overrides.span_axis_mode === 'X' || overrides.span_axis_mode === 'Z' ? overrides.span_axis_mode : 'auto';

  // 1. Soft decomposition (dual-axis connectivity scoring or forced X/Z mode)
  const { spanAxis, spanAxisMode, subassemblies, profileGroupMap, groupRankMap, axisWarnings } =
    computeSoftDecomposition(profiles, joints, requestedMode);

  // 2. Build Hard-Constraint DAG
  const dagNodes = [];
  const dagEdges = [];
  const edgeSeen = new Set();
  const warnings = [...(axisWarnings || [])];

  const addEdge = (from, to, rule, reason) => {
    if (from === to) return;
    const key = `${from}->${to}|${rule}`;
    if (edgeSeen.has(key)) return;
    edgeSeen.add(key);
    dagEdges.push({ from, to, rule, reason });
  };

  for (const p of profiles) {
    dagNodes.push(`p:${String(p.id)}`);
  }

  const annotatedJoints = (joints || []).filter((j) => {
    const proc = annotations?.[j.joint_id]?.process;
    return proc === 'countersunk_long_screw' || proc === 'through_short_screw_fastener' || proc === 'double_whistle_hole';
  });

  for (const j of annotatedJoints) {
    dagNodes.push(`j:${j.joint_id}`);
  }

  // Rule 1: Same-cavity orthogonal interference (short_before_long)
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
        const a = list[i];
        const b = list[k];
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

  // Rule 2: 3D screw / wrench clearance channel obstruction (tool_clearance)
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
      const awayDir = j.src_end === 'start' ? srcP.axis_y : scale(srcP.axis_y, -1);
      const srcEndPt = j.src_end === 'start' ? srcP.start_xyz : srcP.end_xyz;
      const activeFaces = getWhistleActiveNormals(annotations[j.joint_id], srcP, dstP);
      const relSlot = sub(j.contact_point_xyz, srcP.start_xyz);

      // Rule 2a: Whistle connector body lateral slide-in clearance along dst T-slot (whistle_slide_clearance)
      // Verified against whistle-single.mp4 & whistle-double.mp4: reserve lateral space outside src's actual
      // opened face (distToSrcFace + max(25, base * 0.85)) so the whistle body (+ pre-threaded screw in C1)
      // can drop into dst's T-slot and slide horizontally into the whistle hole without collision.
      const slideOutClearance = Math.max(25, base * 0.85);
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

      // Rule 2b: Hex wrench clearance along src axis away from dst above the opened slot(s) (tool_clearance)
      const distStart = Math.min(18, srcP.length_mm * 0.25);
      const distHole = Math.min(33, srcP.length_mm * 0.4);
      const wrenchOff = Math.max(2.0, srcBase * 0.15);
      for (const { normal, halfDist } of activeFaces) {
        const isX = Math.abs(dot(normal, srcP.axis_x)) > 0.9;
        const perpAxis = isX ? srcP.axis_z : srcP.axis_x;
        const perpCoord = dot(relSlot, perpAxis);
        const slotSurfacePt = add(
          add(srcEndPt, scale(perpAxis, perpCoord)),
          scale(normal, halfDist + wrenchOff)
        );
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

  // Rule 3: Whistle slot end-entry rule
  // - Only applies when dstProfile uses preloaded nuts (20/40-series or unknown; 30-series uses post-insert nuts).
  // - Only blocks when BOTH ends of dst are eventually closed.
  const getSoftRank = (profileId) => groupRankMap.get(profileGroupMap.get(String(profileId))) ?? 999;
  for (const j of annotatedJoints) {
    if (annotations[j.joint_id]?.process !== 'double_whistle_hole') continue;
    const dstP = profilesById.get(String(j.dst_profile_id));
    if (!dstP || !requiresWhistlePreloadNut(dstP)) continue;
    const dstBase = getBaseModule(dstP.section_w, dstP.section_h);
    const exclude = new Set([String(j.src_profile_id), String(dstP.id)]);
    const startBlocker = findEndBlockerProfile(dstP, 'start', exclude, profiles);
    const endBlocker = findEndBlockerProfile(dstP, 'end', exclude, profiles);
    if (startBlocker && endBlocker) {
      // Only constrain against the blocker installed later so open-first side stays flexible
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
      warnings.push(`检测到物理装配死锁环路（请调整工艺或人工调整步骤）：${labels.join(' ↔ ')}`);
    }
  }

  // 4. Build executable steps from soft groups, splitting subassemblies if internal hard edges exist!
  const rawSteps = [];
  const profileToStepIdx = new Map();
  const jointToStepIdx = new Map();

  const assignedSoFar = new Set();
  for (const subGrp of subassemblies) {
    const memberSet = new Set(subGrp.profile_ids);
    const availableSet = new Set([...assignedSoFar, ...memberSet]);
    // Include joints whose endpoints are both present by the time this group runs
    const groupJoints = annotatedJoints.filter(
      (j) =>
        availableSet.has(String(j.src_profile_id)) &&
        availableSet.has(String(j.dst_profile_id)) &&
        (memberSet.has(String(j.src_profile_id)) || memberSet.has(String(j.dst_profile_id)))
    );
    const groupJointSet = new Set(groupJoints.map((j) => `j:${j.joint_id}`));

    // Build profile-level precedence inside this group derived from hard edges
    const internalProfEdges = [];
    for (const e of dagEdges) {
      if (e.rule === 'short_before_long' && groupJointSet.has(e.from) && groupJointSet.has(e.to)) {
        const jFrom = jointsById.get(e.from.slice(2));
        const jTo = jointsById.get(e.to.slice(2));
        if (jFrom && jTo) {
          const fromPid = memberSet.has(String(jFrom.src_profile_id)) ? String(jFrom.src_profile_id) : null;
          const toPid = memberSet.has(String(jTo.src_profile_id)) ? String(jTo.src_profile_id) : null;
          if (fromPid && toPid && fromPid !== toPid) {
            internalProfEdges.push({ from: fromPid, to: toPid, edge: e });
          }
        }
      } else if ((e.rule === 'tool_clearance' || e.rule === 'whistle_slide_clearance' || e.rule === 'whistle_slot_entry') && groupJointSet.has(e.from) && e.to.startsWith('p:')) {
        const jFrom = jointsById.get(e.from.slice(2));
        const toPid = e.to.slice(2);
        if (jFrom && memberSet.has(toPid)) {
          const fromPid = memberSet.has(String(jFrom.src_profile_id))
            ? String(jFrom.src_profile_id)
            : (memberSet.has(String(jFrom.dst_profile_id)) ? String(jFrom.dst_profile_id) : null);
          if (fromPid && fromPid !== toPid) {
            internalProfEdges.push({ from: fromPid, to: toPid, edge: e });
          }
        }
      }
    }

    // Compute longest topological level per profile inside this group
    const levelMap = new Map();
    for (const pid of subGrp.profile_ids) levelMap.set(pid, 0);
    for (let iter = 0; iter < subGrp.profile_ids.length + 1; iter++) {
      let changed = false;
      for (const pe of internalProfEdges) {
        const nf = (levelMap.get(pe.from) || 0) + 1;
        if (nf > (levelMap.get(pe.to) || 0)) {
          levelMap.set(pe.to, nf);
          changed = true;
        }
      }
      if (!changed) break;
    }

    const maxLevel = Math.max(0, ...levelMap.values());
    if (maxLevel === 0) {
      rawSteps.push({
        id: subGrp.id,
        kind: subGrp.kind,
        base_name: subGrp.name,
        profile_ids: [...subGrp.profile_ids],
        joint_ids: groupJoints.map((j) => j.joint_id),
        constraint_notes: [],
      });
    } else {
      const buckets = [];
      for (let lv = 0; lv <= maxLevel; lv++) {
        buckets.push({
          id: `${subGrp.id}_part_${lv + 1}`,
          kind: subGrp.kind,
          base_name: `${subGrp.name} (${lv + 1}/${maxLevel + 1})`,
          profile_ids: [],
          joint_ids: [],
          constraint_notes: internalProfEdges
            .filter((pe) => (levelMap.get(pe.to) || 0) === lv)
            .map((pe) => pe.edge.reason),
        });
      }
      for (const pid of subGrp.profile_ids) {
        const lv = Math.min(maxLevel, levelMap.get(pid) || 0);
        buckets[lv].profile_ids.push(pid);
      }
      for (const j of groupJoints) {
        const lv = Math.max(levelMap.get(String(j.src_profile_id)) || 0, levelMap.get(String(j.dst_profile_id)) || 0);
        buckets[Math.min(maxLevel, lv)].joint_ids.push(j.joint_id);
      }
      for (const b of buckets) {
        if (b.profile_ids.length > 0 || b.joint_ids.length > 0) rawSteps.push(b);
      }
    }
    for (const pid of subGrp.profile_ids) assignedSoFar.add(pid);
  }

  // Apply global hard-constraint enforcement across soft groups (only when DAG is acyclic)
  if (!hasCycle && rawSteps.length > 0 && dagEdges.length > 0) {
    const getStepIdxMap = () => {
      const pMap = new Map();
      rawSteps.forEach((st, idx) => {
        for (const pid of st.profile_ids) pMap.set(pid, idx);
      });
      return pMap;
    };
    const moveProfileToStep = (pid, targetIdx) => {
      const pMap = getStepIdxMap();
      const curIdx = pMap.get(pid);
      if (curIdx === undefined) return false;
      if (targetIdx === curIdx) return false;
      rawSteps[curIdx].profile_ids = rawSteps[curIdx].profile_ids.filter((x) => x !== pid);
      while (rawSteps.length <= targetIdx) {
        rawSteps.push({
          id: `auto_split_${rawSteps.length + 1}`,
          kind: rawSteps[Math.min(curIdx, rawSteps.length - 1)]?.kind || 'merge',
          base_name: `后续锁紧步骤 ${rawSteps.length + 1}`,
          profile_ids: [],
          joint_ids: [],
          constraint_notes: [],
        });
      }
      rawSteps[targetIdx].profile_ids.push(pid);
      return true;
    };

    for (let iter = 0; iter < 24; iter++) {
      let changed = false;
      const pMap = getStepIdxMap();
      for (const e of dagEdges) {
        if (e.rule === 'short_before_long') {
          const jA = jointsById.get(e.from.slice(2));
          const jB = jointsById.get(e.to.slice(2));
          if (!jA || !jB) continue;
          const sA = Math.max(pMap.get(String(jA.src_profile_id)) ?? 0, pMap.get(String(jA.dst_profile_id)) ?? 0);
          const sB = Math.max(pMap.get(String(jB.src_profile_id)) ?? 0, pMap.get(String(jB.dst_profile_id)) ?? 0);
          if (sA >= sB) {
            // Delay the long-screw src beam until strictly after the short-screw joint's step
            const longSrc = String(jB.src_profile_id);
            const target = sA + 1;
            if (longSrc !== String(jA.src_profile_id) && longSrc !== String(jA.dst_profile_id)) {
              if (moveProfileToStep(longSrc, target)) {
                rawSteps[target].constraint_notes = rawSteps[target].constraint_notes || [];
                rawSteps[target].constraint_notes.push(e.reason);
                changed = true;
              }
            }
          }
        } else if (e.rule === 'tool_clearance' || e.rule === 'whistle_slide_clearance' || e.rule === 'whistle_slot_entry') {
          const jA = jointsById.get(e.from.slice(2));
          const blockerPid = e.to.slice(2);
          if (!jA || !pMap.has(blockerPid)) continue;
          const sA = Math.max(pMap.get(String(jA.src_profile_id)) ?? 0, pMap.get(String(jA.dst_profile_id)) ?? 0);
          const sB = pMap.get(blockerPid);
          if (sA >= sB && blockerPid !== String(jA.src_profile_id) && blockerPid !== String(jA.dst_profile_id)) {
            const target = sA + 1;
            if (moveProfileToStep(blockerPid, target)) {
              rawSteps[target].constraint_notes = rawSteps[target].constraint_notes || [];
              rawSteps[target].constraint_notes.push(e.reason);
              changed = true;
            }
          }
        }
      }
      if (!changed) break;
    }
  }

  // Apply manual profile-to-step overrides if any
  if (Object.keys(profileStepOverrides).length > 0 && rawSteps.length > 0) {
    const stepByPid = new Map();
    rawSteps.forEach((st, idx) => {
      for (const pid of st.profile_ids) stepByPid.set(pid, idx);
    });
    for (const [pid, targetOneBased] of Object.entries(profileStepOverrides)) {
      if (!profilesById.has(String(pid))) continue;
      const curIdx = stepByPid.get(String(pid));
      const targetIdx = Math.max(0, Math.min(rawSteps.length - 1, Number(targetOneBased) - 1));
      if (curIdx === undefined || curIdx === targetIdx) continue;
      rawSteps[curIdx].profile_ids = rawSteps[curIdx].profile_ids.filter((x) => x !== String(pid));
      rawSteps[targetIdx].profile_ids.push(String(pid));
      stepByPid.set(String(pid), targetIdx);
    }
  }

  // Remove empty steps & assign final profileToStepIdx
  const nonEmptySteps = rawSteps.filter((st) => st.profile_ids.length > 0 || st.joint_ids.length > 0);
  nonEmptySteps.forEach((st, idx) => {
    st.joint_ids = [];
    for (const pid of st.profile_ids) profileToStepIdx.set(pid, idx);
  });

  // Assign every annotated joint to max(step(src), step(dst))
  for (const j of annotatedJoints) {
    const sIdx = profileToStepIdx.get(String(j.src_profile_id)) ?? 0;
    const dIdx = profileToStepIdx.get(String(j.dst_profile_id)) ?? 0;
    const targetIdx = Math.max(sIdx, dIdx);
    if (nonEmptySteps[targetIdx]) {
      nonEmptySteps[targetIdx].joint_ids.push(j.joint_id);
      jointToStepIdx.set(j.joint_id, targetIdx);
    }
  }

  // Final pass: build rich step objects with cumulative profiles, hardware, and constraint notes
  const cumulative = [];
  const finalSteps = nonEmptySteps.map((st, idx) => {
    for (const pid of st.profile_ids) cumulative.push(pid);
    const title = stepTitleOverrides[st.id] || st.base_name;
    const activeNotes = [...new Set(st.constraint_notes || [])];
    for (const e of dagEdges) {
      if (e.rule === 'short_before_long' && st.joint_ids.includes(e.to.slice(2))) {
        activeNotes.push(e.reason);
      } else if ((e.rule === 'tool_clearance' || e.rule === 'whistle_slide_clearance' || e.rule === 'whistle_slot_entry') && st.joint_ids.includes(e.from.slice(2))) {
        activeNotes.push(e.reason);
      }
    }
    return {
      step_index: idx + 1,
      id: st.id,
      kind: st.kind,
      title,
      profile_ids: st.profile_ids,
      cumulative_profile_ids: [...cumulative],
      joint_ids: st.joint_ids,
      hardware: summarizeHardwareForJoints(st.joint_ids, jointsById, annotations, profilesById, compileResult),
      constraint_notes: [...new Set(activeNotes)],
      has_cycle_warning: hasCycle && cycles.some((cyc) => cyc.some((n) => (n.startsWith('p:') ? st.profile_ids.includes(n.slice(2)) : st.joint_ids.includes(n.slice(2))))),
    };
  });

  // Check if any hard constraint is violated in final step indices (e.g. due to manual override)
  for (const e of dagEdges) {
    if (e.rule === 'short_before_long') {
      const a = jointToStepIdx.get(e.from.slice(2));
      const b = jointToStepIdx.get(e.to.slice(2));
      if (a !== undefined && b !== undefined && a > b) {
        warnings.push(`步骤顺序违反物理约束：${e.reason}（当前第 ${a + 1} 步晚于第 ${b + 1} 步）`);
      }
    } else if (e.rule === 'tool_clearance' || e.rule === 'whistle_slide_clearance' || e.rule === 'whistle_slot_entry') {
      const a = jointToStepIdx.get(e.from.slice(2));
      const b = profileToStepIdx.get(e.to.slice(2));
      if (a !== undefined && b !== undefined && a > b) {
        warnings.push(`步骤顺序违反物理约束：${e.reason}（当前第 ${a + 1} 步晚于第 ${b + 1} 步）`);
      }
    }
  }

  return {
    schema_version: '1.0',
    span_axis_mode: spanAxisMode,
    primary_span_axis: spanAxis,
    subassemblies,
    steps: finalSteps,
    dag: {
      nodes: dagNodes,
      edges: dagEdges,
      cycles,
    },
    warnings: [...new Set(warnings)],
  };
}
