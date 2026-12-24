/**
 * Pure zero-DOM module for 3D step-by-step fly-in animation trajectories,
 * easing curves, and timeline scheduling.
 *
 * Strictly reuses v2.0 assembly engine step semantics:
 * - step_kind: 'subassembly' | 'merge'
 * - existing_profile_ids: stationary base profiles
 * - highlight_profile_ids: arriving profiles (new loose parts and/or pre-built subassemblies)
 * - loose_new_profile_ids: loose new parts only (not pre-built subassembly members)
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Number(v) || 0));
}

function cleanZero(v) {
  const r = Number(v) || 0;
  return Object.is(r, -0) ? 0 : r;
}

function add3(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale3(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function len3(a) {
  return Math.hypot(a[0], a[1], a[2]);
}

function norm3(a) {
  const l = len3(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}

function profileMid(p) {
  const s = p?.start_xyz || [0, 0, 0];
  const e = p?.end_xyz || s;
  return [
    (Number(s[0] || 0) + Number(e[0] || 0)) * 0.5,
    (Number(s[1] || 0) + Number(e[1] || 0)) * 0.5,
    (Number(s[2] || 0) + Number(e[2] || 0)) * 0.5,
  ];
}

function computePointsBounds(points) {
  if (!points.length) {
    return { min: [0, 0, 0], max: [0, 0, 0], center: [0, 0, 0], diag: 600 };
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const pt of points) {
    for (let i = 0; i < 3; i++) {
      if (pt[i] < min[i]) min[i] = pt[i];
      if (pt[i] > max[i]) max[i] = pt[i];
    }
  }
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  return {
    min,
    max,
    center: [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5],
    diag: Math.max(100, Math.hypot(size[0], size[1], size[2])),
  };
}

function computeProfilesCentroid(ids, profilesById) {
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (const pid of ids) {
    const p = profilesById.get(String(pid));
    if (!p) continue;
    const m = profileMid(p);
    sx += m[0];
    sy += m[1];
    sz += m[2];
    n += 1;
  }
  return n > 0 ? [sx / n, sy / n, sz / n] : [0, 0, 0];
}

function pickUpAxisIndex(model) {
  return String(model?.up_axis_hint || 'Y').toUpperCase() === 'Z' ? 2 : 1;
}

/**
 * Push direction vector outward along its dominant axis while preventing
 * underground entry (up-axis component is never negative).
 */
function sanitizeOutwardDirection(rawVec, upIdx) {
  const n = norm3(rawVec);
  if (len3(n) < 1e-4) {
    const up = [0, 0, 0];
    up[upIdx] = 1;
    return up;
  }

  // Dominant axis blend keeps trajectories clean, orthogonal, and unmistakable
  const abs = [Math.abs(n[0]), Math.abs(n[1]), Math.abs(n[2])];
  let dom = 0;
  if (abs[1] > abs[dom]) dom = 1;
  if (abs[2] > abs[dom]) dom = 2;

  const domVec = [0, 0, 0];
  domVec[dom] = n[dom] >= 0 ? 1 : -1;

  // Never allow flying up from below the floor
  if (dom === upIdx && domVec[upIdx] < 0) {
    domVec[upIdx] = 1;
  }

  const blended = [
    domVec[0] * 0.78 + n[0] * 0.22,
    domVec[1] * 0.78 + n[1] * 0.22,
    domVec[2] * 0.78 + n[2] * 0.22,
  ];
  if (blended[upIdx] < 0) {
    blended[upIdx] = Math.abs(blended[upIdx]) * 0.35;
  }
  const out = norm3(blended);
  if (out[upIdx] < 0) out[upIdx] = 0;
  return out.map((v) => cleanZero(Math.round(v * 1e6) / 1e6));
}

/**
 * Cubic ease-out curve in [0, 1].
 */
export function easeOutCubic(t) {
  const c = clamp(t, 0, 1);
  return 1 - (1 - c) ** 3;
}

/**
 * Interpolate fly-in displacement offset from start (progress=0)
 * to exact landing coordinate (progress=1 => strictly [0, 0, 0]).
 */
export function interpolateFlyIn(offset, progress) {
  const p = Number(progress);
  if (!Number.isFinite(p) || p >= 1) return [0, 0, 0];
  const inv = 1 - easeOutCubic(p);
  return [
    cleanZero((Number(offset?.[0]) || 0) * inv),
    cleanZero((Number(offset?.[1]) || 0) * inv),
    cleanZero((Number(offset?.[2]) || 0) * inv),
  ];
}

/**
 * Interpolate arriving profile opacity from soft fade-in (0.25) to solid (1.0).
 */
export function interpolateFlyOpacity(progress, minOpacity = 0.25) {
  const p = Number(progress);
  if (!Number.isFinite(p) || p >= 1) return 1.0;
  const lo = clamp(minOpacity, 0.05, 1.0);
  return lo + (1.0 - lo) * easeOutCubic(p);
}

/**
 * Group arriving profiles of a merge step into rigid pre-assembled subassembly units
 * (plus any remaining loose bridge profiles).
 */
function partitionMergeGroups(step, highlightIds, looseSet, options = {}) {
  const preassembledIds = highlightIds.filter((id) => !looseSet.has(id));
  const looseIds = highlightIds.filter((id) => looseSet.has(id));
  const rigidGroups = [];

  // Map each profile id to the earliest subassembly step/group it belongs to
  const memberToGroupKey = new Map();
  const subList = Array.isArray(options.subassemblies) ? options.subassemblies : [];
  subList.forEach((sub, idx) => {
    const key = sub.id || `sub_${idx}`;
    for (const pid of sub.profile_ids || []) {
      const k = String(pid);
      if (!memberToGroupKey.has(k)) memberToGroupKey.set(k, key);
    }
  });
  const allSteps = Array.isArray(options.allSteps) ? options.allSteps : [];
  for (const st of allSteps) {
    if (st === step) break;
    if (st?.step_kind === 'subassembly') {
      const key = st.subassembly_id || st.id;
      for (const pid of st.new_profile_ids || st.profile_ids || []) {
        const k = String(pid);
        if (!memberToGroupKey.has(k)) memberToGroupKey.set(k, key);
      }
    }
  }

  if (preassembledIds.length > 0) {
    const bucketMap = new Map();
    for (const pid of preassembledIds) {
      const gKey = memberToGroupKey.get(pid) || '__merged_unit__';
      if (!bucketMap.has(gKey)) bucketMap.set(gKey, []);
      bucketMap.get(gKey).push(pid);
    }
    for (const ids of bucketMap.values()) {
      rigidGroups.push(ids);
    }
  }

  return { rigidGroups, looseIds };
}

/**
 * Compute per-profile starting fly-in offset vectors [dx, dy, dz] (mm)
 * for all arriving/highlighted profiles in a single assembly step.
 * Stationary existing profiles are NOT included (implicitly [0, 0, 0]).
 *
 * @param {Object} step - assembly step from buildAssemblyPlan()
 * @param {Object} model - canonical model from parseSceneText()
 * @param {Object} [options]
 * @param {Array} [options.subassemblies] - assemblyPlan.subassemblies
 * @param {Array} [options.allSteps] - assemblyPlan.steps
 * @param {number} [options.minDistMm=180]
 * @param {number} [options.maxDistMm=600]
 * @param {number} [options.diagFactor=0.35]
 * @returns {Map<string, number[]>} map of profileId -> [dx, dy, dz] starting offset
 */
export function computeStepFlyInOffsets(step, model, options = {}) {
  const offsets = new Map();
  if (!step || !model?.profiles?.length) return offsets;

  const profilesById = new Map(model.profiles.map((p) => [String(p.id), p]));
  const highlightIds = (step.highlight_profile_ids || step.new_profile_ids || step.profile_ids || []).map(String);
  if (!highlightIds.length) return offsets;

  const existingIds = (step.existing_profile_ids || []).map(String);
  const looseSet = new Set(
    (Array.isArray(step.loose_new_profile_ids) ? step.loose_new_profile_ids : highlightIds).map(String)
  );
  const upIdx = pickUpAxisIndex(model);

  const modelPoints = [];
  for (const p of model.profiles) {
    if (Array.isArray(p.start_xyz)) modelPoints.push(p.start_xyz);
    if (Array.isArray(p.end_xyz)) modelPoints.push(p.end_xyz);
  }
  const modelBounds = computePointsBounds(modelPoints);
  const minDist = Number.isFinite(options.minDistMm) ? options.minDistMm : 180;
  const maxDist = Number.isFinite(options.maxDistMm) ? options.maxDistMm : 600;
  const diagFactor = Number.isFinite(options.diagFactor) ? options.diagFactor : 0.35;
  const baseDist = clamp(modelBounds.diag * diagFactor, minDist, maxDist);

  const isMerge = step.step_kind === 'merge' || step.kind === 'merge';
  if (isMerge && existingIds.length > 0) {
    const existingCentroid = computeProfilesCentroid(existingIds, profilesById);
    const { rigidGroups, looseIds } = partitionMergeGroups(step, highlightIds, looseSet, options);

    // 1) Pre-assembled subassemblies move together as a single rigid block (100% shared vector)
    for (const grpIds of rigidGroups) {
      const grpCentroid = computeProfilesCentroid(grpIds, profilesById);
      const rawDir = sub3(grpCentroid, existingCentroid);
      const dir = sanitizeOutwardDirection(rawDir, upIdx);
      const sharedOffset = scale3(dir, baseDist).map((v) => cleanZero(Math.round(v * 100) / 100));
      for (const pid of grpIds) {
        offsets.set(pid, [...sharedOffset]);
      }
    }

    // 2) Loose bridge/supplement parts fly in from their outward side relative to base frame
    const looseCentroid = looseIds.length > 1
      ? computeProfilesCentroid(looseIds, profilesById)
      : existingCentroid;
    const singleLooseDist = clamp(baseDist * 0.85, minDist, maxDist);
    for (const pid of looseIds) {
      const p = profilesById.get(pid);
      if (!p) continue;
      const mid = profileMid(p);
      let rawDir = sub3(mid, existingCentroid);
      if (len3(rawDir) < 20) rawDir = sub3(mid, looseCentroid);
      const dir = sanitizeOutwardDirection(rawDir, upIdx);
      const off = scale3(dir, singleLooseDist).map((v) => cleanZero(Math.round(v * 100) / 100));
      offsets.set(pid, off);
    }

    return offsets;
  }

  // Subassembly build step: parts fly in smoothly from outward directions around step centroid
  const stepCentroid = computeProfilesCentroid(highlightIds, profilesById);
  const stepDist = clamp(baseDist * 0.78, minDist, maxDist);
  if (highlightIds.length === 1) {
    const up = [0, 0, 0];
    up[upIdx] = 1;
    offsets.set(highlightIds[0], scale3(up, stepDist));
    return offsets;
  }

  for (const pid of highlightIds) {
    const p = profilesById.get(pid);
    if (!p) continue;
    const mid = profileMid(p);
    const rawDir = sub3(mid, stepCentroid);
    const dir = sanitizeOutwardDirection(rawDir, upIdx);
    const off = scale3(dir, stepDist).map((v) => cleanZero(Math.round(v * 100) / 100));
    offsets.set(pid, off);
  }
  return offsets;
}

/**
 * Sample an animation timeline at elapsed timestamp (ms).
 */
export function sampleTimelineAt(timeline, elapsedMs) {
  const segments = timeline?.segments || [];
  if (!segments.length) {
    return {
      stepIndex: 0,
      phase: 'done',
      flyProgress: 1,
      overallProgress: 1,
      elapsedMs: 0,
      totalMs: 0,
    };
  }
  const totalMs = timeline.totalMs;
  const t = clamp(elapsedMs, 0, totalMs);
  if (t >= totalMs) {
    return {
      stepIndex: segments.length - 1,
      phase: 'done',
      flyProgress: 1,
      overallProgress: 1,
      elapsedMs: totalMs,
      totalMs,
    };
  }
  for (const seg of segments) {
    if (t < seg.endMs || seg === segments[segments.length - 1]) {
      const localMs = t - seg.startMs;
      if (localMs < seg.flyMs) {
        return {
          stepIndex: seg.stepIndex,
          phase: 'fly',
          flyProgress: seg.flyMs > 0 ? clamp(localMs / seg.flyMs, 0, 1) : 1,
          overallProgress: totalMs > 0 ? clamp(t / totalMs, 0, 1) : 1,
          elapsedMs: t,
          totalMs,
        };
      }
      return {
        stepIndex: seg.stepIndex,
        phase: 'hold',
        flyProgress: 1,
        overallProgress: totalMs > 0 ? clamp(t / totalMs, 0, 1) : 1,
        elapsedMs: t,
        totalMs,
      };
    }
  }
  return {
    stepIndex: segments.length - 1,
    phase: 'done',
    flyProgress: 1,
    overallProgress: 1,
    elapsedMs: totalMs,
    totalMs,
  };
}

/**
 * Build a deterministic multi-step animation timeline scaled by speed (0.5x | 1x | 2x).
 * Default 1x timing: 1100ms fly-in + 900ms hold = 2000ms per step.
 */
export function buildAnimationTimeline(steps, options = {}) {
  const list = Array.isArray(steps) ? steps : [];
  const rawSpeed = Number(options.speed);
  const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : 1;
  const baseFlyMs = Number.isFinite(options.flyDurationMs) ? options.flyDurationMs : 1100;
  const baseHoldMs = Number.isFinite(options.holdDurationMs) ? options.holdDurationMs : 900;

  const flyMs = baseFlyMs / speed;
  const holdMs = baseHoldMs / speed;
  const stepMs = flyMs + holdMs;

  let cursor = 0;
  const segments = list.map((st, idx) => {
    const startMs = cursor;
    const endMs = cursor + stepMs;
    cursor = endMs;
    return {
      stepIndex: idx,
      stepId: st?.id || `step_${idx + 1}`,
      startMs,
      flyMs,
      holdMs,
      endMs,
    };
  });

  const timeline = {
    speed,
    flyMs,
    holdMs,
    stepMs,
    totalMs: cursor,
    segments,
    sample(elapsedMs) {
      return sampleTimelineAt(timeline, elapsedMs);
    },
  };
  return timeline;
}

export { add3 };
