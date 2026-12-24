/**
 * Pure zero-DOM module for 3D step-by-step fly-in animation trajectories,
 * easing curves, and timeline scheduling.
 *
 * Strictly aligns fly-in motion with physical screw/connector installation axes:
 * 1. Standalone subassembly frame: clamped crossbars (joint.src) stay stationary [0,0,0];
 *    clamping rails (joint.dst) slide straight inward along the screw axis (pure single-axis).
 * 2. Sandwich merge (two existing frames linked by bridge columns):
 *    bottom frame stays [0,0,0], bridge columns drop [0,+D,0], upper frame drops [0,+1.8*D,0]
 *    (pure single-axis along the connecting column / A-screw axis, zero horizontal piercing).
 * 3. End-cap side merge (single pre-assembled subassembly entering from one side):
 *    moves strictly as one rigid block along the pure A-screw installation axis (zero oblique drift).
 * 4. Generic fallback: snaps strictly to the connected joint's screw/slide axis (pure single-axis, up >= 0).
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, Number(v) || 0));
}

function cleanZero(v) {
  const r = Number(v) || 0;
  return Object.is(r, -0) ? 0 : r;
}

function round2(v) {
  return cleanZero(Math.round((Number(v) || 0) * 100) / 100);
}

function sub3(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale3(a, s) {
  return [cleanZero(a[0] * s), cleanZero(a[1] * s), cleanZero(a[2] * s)];
}

function len3(a) {
  return Math.hypot(a[0], a[1], a[2]);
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
 * Dominant axis index (0=X, 1=Y, 2=Z) of a vector.
 */
function dominantAxisIndex(vec, fallback = 1) {
  const ax = Math.abs(Number(vec?.[0]) || 0);
  const ay = Math.abs(Number(vec?.[1]) || 0);
  const az = Math.abs(Number(vec?.[2]) || 0);
  if (Math.max(ax, ay, az) < 1e-5) return fallback;
  if (ay > ax && ay >= az) return 1;
  if (az > ax && az > ay) return 2;
  return 0;
}

/**
 * Snap any vector strictly to a single cardinal axis [±1,0,0] | [0,±1,0] | [0,0,±1].
 * Never allows flying upward from underground along the up axis.
 */
function snapToPureAxis(vec, upIdx, { allowNegUp = false } = {}) {
  const dom = dominantAxisIndex(vec, upIdx);
  const out = [0, 0, 0];
  out[dom] = (Number(vec?.[dom]) || 0) >= 0 ? 1 : -1;
  if (dom === upIdx && !allowNegUp && out[dom] < 0) out[dom] = 1;
  return out;
}

function makePureAxisVec(axisIdx, sign = 1) {
  const out = [0, 0, 0];
  out[axisIdx] = sign >= 0 ? 1 : -1;
  return out;
}

function processWeight(proc) {
  if (proc === 'countersunk_long_screw') return 4; // A
  if (proc === 'through_short_screw_fastener') return 3; // B
  if (proc === 'double_whistle_hole') return 2; // C1/C2
  return 1; // geometric unannotated joint
}

/**
 * Build a weighted axis vote [wx, wy, wz] from joints, returning the dominant axis index.
 */
function pickDominantJointAxis(joints, profilesById, annotations, { mode = 'screw', fallback = 1 } = {}) {
  const votes = [0, 0, 0];
  for (const j of joints) {
    const proc = annotations?.[j.joint_id]?.process || '';
    const w = processWeight(proc);
    let vec = null;
    if (mode === 'whistle_slot' && proc === 'double_whistle_hole') {
      const dstP = profilesById.get(String(j.dst_profile_id));
      vec = dstP?.axis_y;
    } else if (j.normal_xyz && len3(j.normal_xyz) > 0.5) {
      vec = j.normal_xyz;
    } else {
      const srcP = profilesById.get(String(j.src_profile_id));
      vec = srcP?.axis_y;
    }
    if (!vec) continue;
    const dom = dominantAxisIndex(vec, -1);
    if (dom >= 0) votes[dom] += w;
  }
  if (Math.max(...votes) <= 0) return fallback;
  return dominantAxisIndex(votes, fallback);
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
 * Build membership map: profileId -> earlier subassembly key.
 */
function buildSubassemblyMembership(step, options = {}) {
  const memberToKey = new Map();
  const subList = Array.isArray(options.subassemblies) ? options.subassemblies : [];
  subList.forEach((sub, idx) => {
    const key = sub.id || `sub_${idx}`;
    for (const pid of sub.profile_ids || []) {
      const k = String(pid);
      if (!memberToKey.has(k)) memberToKey.set(k, key);
    }
  });
  const allSteps = Array.isArray(options.allSteps) ? options.allSteps : [];
  for (const st of allSteps) {
    if (st === step || st?.id === step?.id) break;
    if (st?.step_kind === 'subassembly') {
      const key = st.subassembly_id || st.id;
      for (const pid of st.new_profile_ids || st.profile_ids || []) {
        const k = String(pid);
        if (!memberToKey.has(k)) memberToKey.set(k, key);
      }
    }
  }
  return memberToKey;
}

/**
 * Partition existing profile IDs into connected subassembly components using joints
 * AND earlier subassembly step grouping.
 */
function findExistingComponents(existingIds, allJoints, memberToKey) {
  const idSet = new Set(existingIds);
  const adj = new Map();
  for (const id of existingIds) adj.set(id, new Set());

  // Link profiles sharing any joint inside existingIds
  for (const j of allJoints) {
    const a = String(j.src_profile_id);
    const b = String(j.dst_profile_id);
    if (idSet.has(a) && idSet.has(b) && a !== b) {
      adj.get(a).add(b);
      adj.get(b).add(a);
    }
  }

  // Also link profiles that belonged to the exact same earlier subassembly step
  const bySubKey = new Map();
  for (const id of existingIds) {
    const key = memberToKey.get(id);
    if (!key) continue;
    if (!bySubKey.has(key)) bySubKey.set(key, []);
    bySubKey.get(key).push(id);
  }
  for (const ids of bySubKey.values()) {
    for (let i = 1; i < ids.length; i++) {
      adj.get(ids[0]).add(ids[i]);
      adj.get(ids[i]).add(ids[0]);
    }
  }

  const visited = new Set();
  const comps = [];
  for (const startId of existingIds) {
    if (visited.has(startId)) continue;
    const comp = [];
    const queue = [startId];
    visited.add(startId);
    while (queue.length) {
      const cur = queue.shift();
      comp.push(cur);
      for (const nxt of adj.get(cur) || []) {
        if (!visited.has(nxt)) {
          visited.add(nxt);
          queue.push(nxt);
        }
      }
    }
    comps.push(comp);
  }
  return comps;
}

/**
 * Determine pure single-axis outward direction for a generic loose/supplement profile.
 */
function computeLooseProfilePureDir(pid, p, stepJoints, profilesById, annotations, refCentroid, upIdx) {
  const relJoints = stepJoints.filter(
    (j) => String(j.src_profile_id) === pid || String(j.dst_profile_id) === pid
  );
  const mid = profileMid(p);
  const outward = sub3(mid, refCentroid);

  if (relJoints.length > 0) {
    relJoints.sort((a, b) => processWeight(annotations?.[b.joint_id]?.process) - processWeight(annotations?.[a.joint_id]?.process));
    const best = relJoints[0];
    const proc = annotations?.[best.joint_id]?.process || '';
    let axisIdx = -1;
    if (proc === 'double_whistle_hole') {
      const dstP = profilesById.get(String(best.dst_profile_id));
      axisIdx = dstP ? dominantAxisIndex(dstP.axis_y, upIdx) : upIdx;
    } else if (best.normal_xyz && len3(best.normal_xyz) > 0.5) {
      axisIdx = dominantAxisIndex(best.normal_xyz, upIdx);
    } else {
      const srcP = profilesById.get(String(best.src_profile_id));
      axisIdx = srcP ? dominantAxisIndex(srcP.axis_y, upIdx) : upIdx;
    }
    let sign = outward[axisIdx] >= 0 ? 1 : -1;
    if (Math.abs(outward[axisIdx]) < 5) {
      if (axisIdx === upIdx) sign = 1;
      else if (best.normal_xyz) sign = best.normal_xyz[axisIdx] >= 0 ? 1 : -1;
    }
    if (axisIdx === upIdx && sign < 0) sign = 1;
    return makePureAxisVec(axisIdx, sign);
  }

  return snapToPureAxis(outward, upIdx);
}

/**
 * Compute per-profile starting fly-in offset vectors [dx, dy, dz] (mm).
 * Every returned vector is strictly single-axis (other two axes are exactly 0).
 *
 * Note: For sandwich merge steps, upper pre-assembled frame profiles from
 * `existing_profile_ids` ARE intentionally included with [0, +1.8*D, 0]
 * so the whole stack drops cleanly onto the bridge columns.
 */
export function computeStepFlyInOffsets(step, model, options = {}) {
  const offsets = new Map();
  if (!step || !model?.profiles?.length) return offsets;

  const profilesById = new Map(model.profiles.map((p) => [String(p.id), p]));
  const highlightIds = (step.highlight_profile_ids || step.new_profile_ids || step.profile_ids || []).map(String);
  const existingIds = (step.existing_profile_ids || []).map(String);
  if (!highlightIds.length && !existingIds.length) return offsets;

  const allJoints = Array.isArray(options.joints) ? options.joints : [];
  const annotations = options.annotations || {};
  const stepJointIdSet = new Set((step.joint_ids || []).map(String));
  const stepJoints = stepJointIdSet.size > 0
    ? allJoints.filter((j) => stepJointIdSet.has(String(j.joint_id)))
    : (() => {
        const visSet = new Set([...existingIds, ...highlightIds]);
        return allJoints.filter(
          (j) => visSet.has(String(j.src_profile_id)) && visSet.has(String(j.dst_profile_id))
        );
      })();

  const upIdx = pickUpAxisIndex(model);
  const modelPoints = [];
  for (const p of model.profiles) {
    if (Array.isArray(p.start_xyz)) modelPoints.push(p.start_xyz);
    if (Array.isArray(p.end_xyz)) modelPoints.push(p.end_xyz);
  }
  const modelBounds = computePointsBounds(modelPoints);
  const minDist = Number.isFinite(options.minDistMm) ? options.minDistMm : 180;
  const maxDist = Number.isFinite(options.maxDistMm) ? options.maxDistMm : 520;
  const diagFactor = Number.isFinite(options.diagFactor) ? options.diagFactor : 0.28;
  const baseDist = round2(clamp(modelBounds.diag * diagFactor, minDist, maxDist));

  const memberToKey = buildSubassemblyMembership(step, options);
  const looseSet = new Set(
    (Array.isArray(step.loose_new_profile_ids) ? step.loose_new_profile_ids : highlightIds).map(String)
  );
  const isMerge = step.step_kind === 'merge' || step.kind === 'merge';

  // --------------------------------------------------------------------------
  // Case 1 & 2: MERGE step (sandwich stack vs side end-cap vs loose bridge)
  // --------------------------------------------------------------------------
  if (isMerge && existingIds.length > 0) {
    const looseIds = highlightIds.filter((id) => looseSet.has(id));
    const preassembledIds = highlightIds.filter((id) => !looseSet.has(id));
    const existingComps = findExistingComponents(existingIds, allJoints, memberToKey);

    // Case 2A: SANDWICH MERGE — 2+ disconnected existing frames bridged by loose columns/bars
    if (existingComps.length >= 2 && looseIds.length > 0) {
      // Determine bridge axis: prefer dominant axis of loose connecting profiles (e.g. vertical posts => Y)
      const bridgeAxisVotes = [0, 0, 0];
      for (const lid of looseIds) {
        const p = profilesById.get(lid);
        if (p?.axis_y) {
          const d = dominantAxisIndex(p.axis_y, upIdx);
          bridgeAxisVotes[d] += 2;
        }
      }
      // Also reinforce with step A/B screw normal votes
      for (const j of stepJoints) {
        const proc = annotations?.[j.joint_id]?.process || '';
        const w = processWeight(proc);
        if (j.normal_xyz && len3(j.normal_xyz) > 0.5) {
          bridgeAxisVotes[dominantAxisIndex(j.normal_xyz, upIdx)] += w;
        }
      }
      const bridgeAxis = dominantAxisIndex(bridgeAxisVotes, upIdx);

      const compInfos = existingComps.map((ids) => {
        const c = computeProfilesCentroid(ids, profilesById);
        return { ids, centroid: c, coord: c[bridgeAxis] };
      });
      compInfos.sort((a, b) => a.coord - b.coord);

      const span = compInfos[compInfos.length - 1].coord - compInfos[0].coord;
      if (span > 50) {
        const axisDir = makePureAxisVec(bridgeAxis, 1);
        const midDist = round2(baseDist);
        const midOffset = scale3(axisDir, midDist).map(round2);

        // Lowest / base component stays strictly stationary [0, 0, 0]
        // Loose bridge columns drop strictly along +bridgeAxis by D
        for (const lid of looseIds) {
          offsets.set(lid, [...midOffset]);
        }

        // Upper pre-assembled frame(s) drop strictly along +bridgeAxis by 1.8 * D (2nd tier = 2.6 * D)
        for (let k = 1; k < compInfos.length; k++) {
          const mult = 1 + 0.8 * k;
          const upperOffset = scale3(axisDir, round2(midDist * mult)).map(round2);
          for (const pid of compInfos[k].ids) {
            offsets.set(pid, [...upperOffset]);
          }
        }
        return offsets;
      }
    }

    // Case 2B: END-CAP / SIDE MERGE — one or more pre-assembled subassemblies pushed in along screw axis
    const existingCentroid = computeProfilesCentroid(existingIds, profilesById);
    const existingSet = new Set(existingIds);

    if (preassembledIds.length > 0) {
      const buckets = new Map();
      for (const pid of preassembledIds) {
        const key = memberToKey.get(pid) || '__merged_unit__';
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(pid);
      }

      for (const grpIds of buckets.values()) {
        const grpSet = new Set(grpIds);
        const grpCentroid = computeProfilesCentroid(grpIds, profilesById);
        const outward = sub3(grpCentroid, existingCentroid);

        // Joints strictly connecting this incoming subassembly to the existing frame
        const connJoints = stepJoints.filter((j) => {
          const s = String(j.src_profile_id);
          const d = String(j.dst_profile_id);
          return (grpSet.has(s) && existingSet.has(d)) || (existingSet.has(s) && grpSet.has(d));
        });

        let dir;
        if (connJoints.length > 0) {
          const screwAxis = pickDominantJointAxis(connJoints, profilesById, annotations, {
            mode: 'screw',
            fallback: dominantAxisIndex(outward, upIdx),
          });
          let sign = outward[screwAxis] >= 0 ? 1 : -1;
          if (screwAxis === upIdx && sign < 0) sign = 1;
          dir = makePureAxisVec(screwAxis, sign);
        } else {
          dir = snapToPureAxis(outward, upIdx);
        }

        const sharedOffset = scale3(dir, baseDist).map(round2);
        for (const pid of grpIds) {
          offsets.set(pid, [...sharedOffset]);
        }
      }
    }

    // Case 2C: Loose bridge/supplement parts in a non-sandwich merge step
    const looseCentroid = looseIds.length > 1
      ? computeProfilesCentroid(looseIds, profilesById)
      : existingCentroid;
    const singleDist = round2(clamp(baseDist * 0.88, minDist, maxDist));
    for (const pid of looseIds) {
      const p = profilesById.get(pid);
      if (!p) continue;
      const ref = len3(sub3(profileMid(p), existingCentroid)) >= 20 ? existingCentroid : looseCentroid;
      const dir = computeLooseProfilePureDir(pid, p, stepJoints, profilesById, annotations, ref, upIdx);
      offsets.set(pid, scale3(dir, singleDist).map(round2));
    }
    return offsets;
  }

  // --------------------------------------------------------------------------
  // Case 3: STANDALONE SUBASSEMBLY FRAME
  // Clamped crossbars (joint.src) stay stationary [0, 0, 0].
  // Clamping rails/posts (joint.dst) slide straight inward along the screw axis.
  // --------------------------------------------------------------------------
  const stepCentroid = computeProfilesCentroid(highlightIds, profilesById);
  const subDist = round2(clamp(baseDist * 0.72, minDist, maxDist));

  if (highlightIds.length === 1) {
    offsets.set(highlightIds[0], scale3(makePureAxisVec(upIdx, 1), subDist).map(round2));
    return offsets;
  }

  const hlSet = new Set(highlightIds);
  const internalJoints = stepJoints.filter(
    (j) => hlSet.has(String(j.src_profile_id)) && hlSet.has(String(j.dst_profile_id))
  );

  if (internalJoints.length > 0) {
    const dstJointsMap = new Map();
    const srcRoleSet = new Set();
    for (const j of internalJoints) {
      const s = String(j.src_profile_id);
      const d = String(j.dst_profile_id);
      srcRoleSet.add(s);
      if (!dstJointsMap.has(d)) dstJointsMap.set(d, []);
      dstJointsMap.get(d).push(j);
    }

    // Pure clamping rails: profiles that act as `dst` (receive screws from crossbars)
    const dstIds = Array.from(dstJointsMap.keys()).filter((id) => !srcRoleSet.has(id));
    const effectiveDstIds = dstIds.length > 0 ? dstIds : Array.from(dstJointsMap.keys());

    // Clamped crossbars stay strictly stationary [0, 0, 0] (explicitly stored as [0,0,0] for clarity)
    const dstSet = new Set(effectiveDstIds);
    for (const pid of highlightIds) {
      if (!dstSet.has(pid)) {
        offsets.set(pid, [0, 0, 0]);
      }
    }

    // Each clamping rail slides straight inward along the screw axis (pure single-axis opposing push)
    for (const pid of effectiveDstIds) {
      const p = profilesById.get(pid);
      if (!p) continue;
      const myJoints = dstJointsMap.get(pid) || [];
      const outward = sub3(profileMid(p), stepCentroid);
      const screwAxis = pickDominantJointAxis(myJoints, profilesById, annotations, {
        mode: 'screw',
        fallback: dominantAxisIndex(outward, upIdx),
      });
      let sign = outward[screwAxis] >= 0 ? 1 : -1;
      if (Math.abs(outward[screwAxis]) < 5) {
        if (screwAxis === upIdx) sign = 1;
        else if (myJoints[0]?.normal_xyz) sign = myJoints[0].normal_xyz[screwAxis] >= 0 ? -1 : 1;
      }
      if (screwAxis === upIdx && sign < 0) sign = 1;
      offsets.set(pid, scale3(makePureAxisVec(screwAxis, sign), subDist).map(round2));
    }
    return offsets;
  }

  // Fallback when no internal joints exist in the step
  for (const pid of highlightIds) {
    const p = profilesById.get(pid);
    if (!p) continue;
    const dir = computeLooseProfilePureDir(pid, p, stepJoints, profilesById, annotations, stepCentroid, upIdx);
    offsets.set(pid, scale3(dir, subDist).map(round2));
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
          holdElapsedMs: 0,
          overallProgress: totalMs > 0 ? clamp(t / totalMs, 0, 1) : 1,
          elapsedMs: t,
          totalMs,
        };
      }
      return {
        stepIndex: seg.stepIndex,
        phase: 'hold',
        flyProgress: 1,
        holdElapsedMs: Math.max(0, localMs - seg.flyMs),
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
    holdElapsedMs: timeline.holdMs || 0,
    overallProgress: 1,
    elapsedMs: totalMs,
    totalMs,
  };
}

/**
 * Compute smooth fade-in opacity (0 -> 1 over fadeDurationMs) for connector callout badges.
 * Always returns 0 during fly-in so badges never float mid-air.
 */
export function computeCalloutFadeAlpha(phase, holdElapsedMs = 0, fadeDurationMs = 180) {
  if (phase === 'fly') return 0;
  if (phase === 'done') return 1;
  const dur = Math.max(1, Number(fadeDurationMs) || 180);
  return easeOutCubic(clamp((Number(holdElapsedMs) || 0) / dur, 0, 1));
}

function rectsOverlap(a, b, gapX = 0, gapY = 0) {
  return (
    Math.abs(a.x - b.x) < (a.w + b.w) * 0.5 + gapX &&
    Math.abs(a.y - b.y) < (a.h + b.h) * 0.5 + gapY
  );
}

/**
 * Deterministic 2D anti-overlap layout for connector callout badges.
 * Spreads coincident anchors radially, pushes badges away from each other and
 * from HUD obstacle rects, and keeps every badge strictly inside the safe area.
 *
 * @param {Array<{id:string, ax:number, ay:number, w:number, h:number}>} items
 * @param {Object} bounds - { width, height, padLeft, padRight, padTop, padBottom, blockedRects? }
 * @param {Object} [options] - { gapX=6, gapY=6, baseRadius=26, maxIter=44 }
 * @returns {Array<Object>} cloned items with resolved { x, y }
 */
export function layoutCalloutBadges2D(items, bounds, options = {}) {
  if (!Array.isArray(items) || !items.length) return [];
  const width = Math.max(64, Number(bounds?.width) || 1280);
  const height = Math.max(64, Number(bounds?.height) || 720);
  const padL = Number.isFinite(bounds?.padLeft) ? bounds.padLeft : 14;
  const padR = Number.isFinite(bounds?.padRight) ? bounds.padRight : 14;
  const padT = Number.isFinite(bounds?.padTop) ? bounds.padTop : 14;
  const padB = Number.isFinite(bounds?.padBottom) ? bounds.padBottom : 14;
  const blocked = Array.isArray(bounds?.blockedRects)
    ? bounds.blockedRects.map((r) => ({ x: r.x + r.w * 0.5, y: r.y + r.h * 0.5, w: r.w, h: r.h }))
    : [];

  const gapX = Number.isFinite(options.gapX) ? options.gapX : 6;
  const gapY = Number.isFinite(options.gapY) ? options.gapY : 6;
  const baseRadius = Number.isFinite(options.baseRadius) ? options.baseRadius : 26;
  const maxIter = Number.isFinite(options.maxIter) ? options.maxIter : 44;

  // Group coincident anchors (within 2px) so they fan out cleanly around the exact same point
  const sumX = items.reduce((s, it) => s + Number(it.ax || 0), 0);
  const sumY = items.reduce((s, it) => s + Number(it.ay || 0), 0);
  const cx = sumX / items.length;
  const cy = sumY / items.length;

  const nodes = items.map((it, idx) => {
    const ax = Number(it.ax) || 0;
    const ay = Number(it.ay) || 0;
    const w = Math.max(18, Number(it.w) || 28);
    const h = Math.max(16, Number(it.h) || 22);
    // Outward unit vector from cluster centroid, with deterministic angle fallback
    const vx = ax - cx;
    const vy = ay - cy;
    const vl = Math.hypot(vx, vy);
    const angle = vl > 4
      ? Math.atan2(vy, vx)
      : ((idx / Math.max(1, items.length)) * Math.PI * 2 - Math.PI * 0.75);
    return {
      ...it,
      ax,
      ay,
      w,
      h,
      x: ax + Math.cos(angle) * baseRadius,
      y: ay + Math.sin(angle) * baseRadius,
    };
  });

  const clampNode = (n) => {
    const minX = Math.min(width * 0.5, padL + n.w * 0.5);
    const maxX = Math.max(width * 0.5, width - padR - n.w * 0.5);
    const minY = Math.min(height * 0.5, padT + n.h * 0.5);
    const maxY = Math.max(height * 0.5, height - padB - n.h * 0.5);
    n.x = clamp(n.x, minX, maxX);
    n.y = clamp(n.y, minY, maxY);
  };

  for (const n of nodes) clampNode(n);

  // Iterative pairwise AABB repulsion + obstacle avoidance + soft anchor pull
  for (let iter = 0; iter < maxIter; iter++) {
    let moved = false;

    // Gentle attraction keeps leaders compact when space allows
    for (const n of nodes) {
      const dx = n.ax - n.x;
      const dy = n.ay - n.y;
      const d = Math.hypot(dx, dy);
      if (d > baseRadius + 10) {
        n.x += (dx / d) * 0.8;
        n.y += (dy / d) * 0.8;
      }
    }

    // Pairwise badge-badge separation
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const minX = (a.w + b.w) * 0.5 + gapX;
        const minY = (a.h + b.h) * 0.5 + gapY;
        if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
          if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) {
            const ang = ((i + j + 1) * 1.6180339) % (Math.PI * 2);
            dx = Math.cos(ang) * 0.5;
            dy = Math.sin(ang) * 0.5;
          }
          const ox = minX - Math.abs(dx);
          const oy = minY - Math.abs(dy);
          if (ox <= oy) {
            const sx = dx >= 0 ? 1 : -1;
            a.x -= sx * (ox * 0.52);
            b.x += sx * (ox * 0.52);
          } else {
            const sy = dy >= 0 ? 1 : -1;
            a.y -= sy * (oy * 0.52);
            b.y += sy * (oy * 0.52);
          }
          moved = true;
        }
      }
    }

    // Push badges away from HUD blocked rects
    for (const n of nodes) {
      for (const blk of blocked) {
        if (rectsOverlap(n, blk, 6, 6)) {
          const dx = n.x - blk.x;
          const dy = n.y - blk.y;
          const minX = (n.w + blk.w) * 0.5 + 8;
          const minY = (n.h + blk.h) * 0.5 + 8;
          const ox = minX - Math.abs(dx);
          const oy = minY - Math.abs(dy);
          if (oy <= ox) {
            const sy = dy >= 0 ? 1 : -1;
            n.y += sy * oy;
          } else {
            const sx = dx >= 0 ? 1 : -1;
            n.x += sx * ox;
          }
          moved = true;
        }
      }
      clampNode(n);
    }

    if (!moved && iter > 6) break;
  }

  return nodes;
}

/**
 * Build a deterministic multi-step animation timeline scaled by speed (0.5x | 1x | 2x).
 * Default 1x timing: 1050ms fly-in + 1250ms hold = 2300ms per step.
 */
export function buildAnimationTimeline(steps, options = {}) {
  const list = Array.isArray(steps) ? steps : [];
  const rawSpeed = Number(options.speed);
  const speed = Number.isFinite(rawSpeed) && rawSpeed > 0 ? rawSpeed : 1;
  const baseFlyMs = Number.isFinite(options.flyDurationMs) ? options.flyDurationMs : 1050;
  const baseHoldMs = Number.isFinite(options.holdDurationMs) ? options.holdDurationMs : 1250;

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

/**
 * Compute continuous two-stage hierarchical exploded offsets [dx, dy, dz] (mm)
 * for every profile in the frame.
 *
 * - factor <= 0: strictly [0, 0, 0] for every profile.
 * - Stage 1 (0 < factor <= 0.6): rigid subassembly layer expansion driven by merge steps.
 *   All members of each independent subassembly share 100% identical displacement vectors.
 *   Stacked sandwich merges accumulate monotonically without crossing/colliding layers.
 * - Stage 2 (0.6 < factor <= 1.0): subtle internal single-bar separation within each
 *   subassembly (factor 0.45) strictly along screw installation axes.
 * - Single-frame models with no merge steps smoothly expand bars across [0, 1].
 * - Ground anti-penetration: applies minimal uniform +upAxis lift if any offset is negative.
 */
export function computeExplodedOffsets(plan, model, joints = [], annotations = {}, factor = 0) {
  const result = new Map();
  const profiles = model?.profiles || [];
  for (const p of profiles) {
    result.set(String(p.id), [0, 0, 0]);
  }
  const f = clamp(factor, 0, 1);
  if (!profiles.length || !plan?.steps?.length || f <= 0) {
    return result;
  }

  const profilesById = new Map(profiles.map((p) => [String(p.id), p]));
  const upIdx = pickUpAxisIndex(model);
  const steps = plan.steps;
  const mergeSteps = steps.filter((s) => (s.step_kind || s.kind) === 'merge');
  const subSteps = steps.filter((s) => (s.step_kind || s.kind) !== 'merge');

  const explodeOpts = {
    subassemblies: plan.subassemblies,
    allSteps: steps,
    joints: Array.isArray(joints) ? joints : [],
    annotations: annotations || {},
    diagFactor: 0.22,
    minDistMm: 140,
    maxDistMm: 360,
  };

  const addVec = (map, pid, delta) => {
    const k = String(pid);
    const prev = map.get(k) || [0, 0, 0];
    map.set(k, [
      cleanZero(prev[0] + (delta[0] || 0)),
      cleanZero(prev[1] + (delta[1] || 0)),
      cleanZero(prev[2] + (delta[2] || 0)),
    ]);
  };

  const stage1Full = new Map();
  const stage2Full = new Map();
  for (const p of profiles) {
    stage1Full.set(String(p.id), [0, 0, 0]);
    stage2Full.set(String(p.id), [0, 0, 0]);
  }

  if (mergeSteps.length > 0) {
    // Stage 1: accumulate merge layers in topological order so stacked sandwich tiers
    // preserve strict monotonic spacing and 100% rigid subassembly consistency.
    for (const st of mergeSteps) {
      const stepOff = computeStepFlyInOffsets(st, model, explodeOpts);
      if (stepOff.size === 0) continue;

      const existingIds = (st.existing_profile_ids || []).map(String);
      const highlightIds = (st.highlight_profile_ids || st.new_profile_ids || st.profile_ids || []).map(String);
      const looseSet = new Set(
        (Array.isArray(st.loose_new_profile_ids) ? st.loose_new_profile_ids : highlightIds).map(String)
      );
      const looseIds = highlightIds.filter((id) => looseSet.has(id));
      const allZeroExisting = existingIds.filter((id) => {
        const v = stepOff.get(id);
        return !v || (v[0] === 0 && v[1] === 0 && v[2] === 0);
      });

      // Detect whether this merge step is a positive-axis sandwich stack
      let stackAxis = -1;
      let sampleLooseVal = 0;
      if (looseIds.length > 0 && allZeroExisting.length > 0) {
        const firstLooseVec = stepOff.get(looseIds[0]);
        if (firstLooseVec) {
          const dom = dominantAxisIndex(firstLooseVec, -1);
          if (dom >= 0 && firstLooseVec[dom] > 0) {
            const allSamePositive = Array.from(stepOff.values()).every(
              (v) => v[dom] > 0 && v[(dom + 1) % 3] === 0 && v[(dom + 2) % 3] === 0
            );
            if (allSamePositive) {
              stackAxis = dom;
              sampleLooseVal = firstLooseVec[dom];
            }
          }
        }
      }

      if (stackAxis >= 0) {
        const baseMaxShift = allZeroExisting.reduce(
          (mx, id) => Math.max(mx, (stage1Full.get(id)?.[stackAxis]) || 0),
          0
        );
        if (baseMaxShift > 0) {
          // Shift bridge columns and upper core uniformly above the already-expanded base tier
          const looseDelta = [0, 0, 0];
          looseDelta[stackAxis] = baseMaxShift + sampleLooseVal * 0.8;
          const upperDelta = [0, 0, 0];
          upperDelta[stackAxis] = baseMaxShift + sampleLooseVal * 1.6;
          for (const [pid, v] of stepOff.entries()) {
            if (looseSet.has(pid)) addVec(stage1Full, pid, looseDelta);
            else if (v[stackAxis] > 0) addVec(stage1Full, pid, upperDelta);
          }
          continue;
        }
      }

      for (const [pid, v] of stepOff.entries()) {
        addVec(stage1Full, pid, v);
      }
    }

    // Center-symmetric explode along upAxis for vertical-stack components ONLY:
    // Purely horizontal side/end-cap subassemblies (e.g. left/right frames with horiz != 0
    // and up == 0) stay strictly at dy = 0 (vertically centered on the rack midpoint).
    const h1 = (upIdx + 1) % 3;
    const h2 = (upIdx + 2) % 3;
    const isPureHorizSide = (v) =>
      Math.abs(v[upIdx]) <= 0.5 && (Math.abs(v[h1]) > 0.5 || Math.abs(v[h2]) > 0.5);

    let minUp = Infinity;
    let maxUp = -Infinity;
    for (const v of stage1Full.values()) {
      if (isPureHorizSide(v)) continue;
      if (v[upIdx] < minUp) minUp = v[upIdx];
      if (v[upIdx] > maxUp) maxUp = v[upIdx];
    }
    if (Number.isFinite(minUp) && Number.isFinite(maxUp) && (maxUp - minUp) > 0.5) {
      const midUp = (minUp + maxUp) * 0.5;
      for (const [k, v] of stage1Full.entries()) {
        if (isPureHorizSide(v)) continue;
        v[upIdx] = cleanZero(v[upIdx] - midUp);
        stage1Full.set(k, v);
      }
    }

    // Stage 2: subtle internal single-bar separation within each standalone subassembly
    const internalScale = 0.45;
    for (const st of subSteps) {
      const subOff = computeStepFlyInOffsets(st, model, explodeOpts);
      for (const [pid, v] of subOff.entries()) {
        addVec(stage2Full, pid, scale3(v, internalScale));
      }
    }

    const p1 = clamp(f / 0.6, 0, 1);
    const p2 = clamp((f - 0.6) / 0.4, 0, 1);
    for (const p of profiles) {
      const k = String(p.id);
      const v1 = stage1Full.get(k) || [0, 0, 0];
      const v2 = stage2Full.get(k) || [0, 0, 0];
      result.set(k, [
        round2(v1[0] * p1 + v2[0] * p2),
        round2(v1[1] * p1 + v2[1] * p2),
        round2(v1[2] * p1 + v2[2] * p2),
      ]);
    }
  } else {
    // Simple single-frame model with no merge steps: expand smoothly across [0, 1]
    for (const st of subSteps) {
      const subOff = computeStepFlyInOffsets(st, model, explodeOpts);
      for (const [pid, v] of subOff.entries()) {
        addVec(stage1Full, pid, v);
      }
    }
    const pAll = clamp(f, 0, 1);
    for (const p of profiles) {
      const k = String(p.id);
      const v1 = stage1Full.get(k) || [0, 0, 0];
      result.set(k, [round2(v1[0] * pAll), round2(v1[1] * pAll), round2(v1[2] * pAll)]);
    }
  }

  // Keep reference clean (unused helper avoided if profilesById not needed)
  void profilesById;
  return result;
}
