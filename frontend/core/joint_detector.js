/**
 * Pure geometric end-to-face joint detector (1:1 port of backend/geometry/joint_detector.py).
 */

import {
  DEFAULT_JOINT_TOL_MM,
  END_TO_END_AXIS_DOT_MIN,
  NORMAL_PARALLEL_DOT_MAX,
  PROFILE_FACES,
} from './constants.js';

function round(v, digits = 3) {
  const f = 10 ** digits;
  const r = Math.round(Number(v) * f) / f;
  return r === 0 ? 0.0 : r;
}

function roundVec(v, digits = 3) {
  return [round(v[0], digits), round(v[1], digits), round(v[2], digits)];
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

function dist(a, b) {
  const d = sub(a, b);
  return Math.sqrt(dot(d, d));
}

function pointInsideOBB(pt, profile, tol = 0.5) {
  const rel = sub(pt, profile.start_xyz);
  const u = dot(rel, profile.axis_x);
  const v = dot(rel, profile.axis_y);
  const w = dot(rel, profile.axis_z);
  const hw = profile.section_w / 2.0;
  const hh = profile.section_h / 2.0;
  return (
    Math.abs(u) < hw - tol &&
    v > tol &&
    v < profile.length_mm - tol &&
    Math.abs(w) < hh - tol
  );
}

function isBlockedByOtherProfile(srcPt, contactPt, srcId, dstId, profiles) {
  const gapVec = sub(contactPt, srcPt);
  const gapLen = Math.sqrt(dot(gapVec, gapVec));
  if (gapLen < 0.5) return false;
  for (const t of [0.25, 0.5, 0.75]) {
    const sample = add(srcPt, scale(gapVec, t));
    for (const other of profiles) {
      const oid = String(other.id);
      if (oid === srcId || oid === dstId) continue;
      if (pointInsideOBB(sample, other, 0.25)) return true;
    }
  }
  return false;
}

function findSrcEndBoreRef(srcProfile, srcEnd) {
  const lengthMm = Number(srcProfile.length_mm);
  const targetY = srcEnd === 'start' ? 0.0 : lengthMm;
  let bestEntry = null;
  let bestDist = Infinity;

  for (const mc of srcProfile.source_machining || []) {
    if (mc.mach_type !== 'MACH_TYPE_CONN_BORE') continue;
    const localXyz = mc.local_xyz_mm;
    if (!Array.isArray(localXyz) || localXyz.length !== 3) continue;
    const distFromEnd = Math.abs(Number(localXyz[1]) - targetY);
    if (distFromEnd <= Math.min(150.0, lengthMm * 0.5) && distFromEnd < bestDist) {
      bestDist = distFromEnd;
      const attrs = mc.attributes || {};
      bestEntry = {
        owner_profile_id: srcProfile.id,
        owner_end: srcEnd,
        mach_id: mc.id || '',
        side_code: attrs.side_code || '',
        standoff_mm: attrs.crossbushing_standoff ?? null,
        dist_from_src_end_mm: round(distFromEnd, 3),
        local_xyz_mm: localXyz,
      };
    }
  }
  return bestEntry;
}

function matchSourceConnectors(joints, profilesById, sourceConnectors) {
  const matchedIndices = new Set();
  const byPair = new Map();
  for (const conn of sourceConnectors) {
    const key = `${conn.src_id}|${conn.dst_id}`;
    if (!byPair.has(key)) byPair.set(key, []);
    byPair.get(key).push(conn);
  }

  for (const joint of joints) {
    const key = `${joint.src_profile_id}|${joint.dst_profile_id}`;
    const cands = (byPair.get(key) || []).filter((c) => !matchedIndices.has(c.index));
    if (!cands.length) {
      joint.matched_source_connector = null;
      continue;
    }
    const chosen = cands[0];
    matchedIndices.add(chosen.index);
    const srcP = profilesById.get(joint.src_profile_id);
    joint.matched_source_connector = {
      source_connector_index: chosen.index,
      connection_type: chosen.connection_type || '',
      connector_model: chosen.connector_model || '',
      rotation: chosen.rotation || '',
      end_flag: chosen.end_flag || '',
      src_end_bore_ref: srcP ? findSrcEndBoreRef(srcP, joint.src_end) : null,
    };
  }
  return matchedIndices;
}

function getBaseModule(sectionW, sectionH) {
  const rawBase = Math.min(sectionW, sectionH);
  // Align to standard 20 / 30 / 40 series within ±1mm tolerance
  for (const std of [20, 30, 40]) {
    if (Math.abs(rawBase - std) <= 1.0) return std;
  }
  // Square multi-slot extrusions (e.g. 6060 -> 30mm 2x2, 8080 -> 40mm 2x2)
  for (const std of [40, 30, 20]) {
    if (rawBase >= std * 2 - 1.0 && Math.abs(rawBase / std - Math.round(rawBase / std)) <= 0.05) {
      return std;
    }
  }
  return rawBase;
}

function computeEndSlotGrid(srcProfile) {
  const w = Number(srcProfile?.section_w || 0);
  const h = Number(srcProfile?.section_h || 0);
  const base = getBaseModule(w, h);
  if (base <= 0) {
    return { base: 40, countW: 1, countH: 1, slots: [{ index: 1, total: 1, ix: 0, iy: 0, du: 0, dv: 0 }] };
  }
  const countW = Math.max(1, Math.round(w / base));
  const countH = Math.max(1, Math.round(h / base));
  const total = countW * countH;
  const slots = [];
  let idx = 0;
  for (let iy = 0; iy < countH; iy++) {
    for (let ix = 0; ix < countW; ix++) {
      idx += 1;
      const du = ((ix + 0.5) / countW - 0.5) * w;
      const dv = ((iy + 0.5) / countH - 0.5) * h;
      slots.push({ index: idx, total, ix, iy, du, dv });
    }
  }
  return { base, countW, countH, slots };
}

function expandMultiSlotJoints(baseJoints, profilesById) {
  const faceMap = new Map(PROFILE_FACES.map((f) => [f[0], f]));
  const expanded = [];

  for (const j of baseJoints) {
    const src = profilesById.get(j.src_profile_id);
    const dst = profilesById.get(j.dst_profile_id);
    const grid = computeEndSlotGrid(src);

    if (!src || !dst || grid.slots.length <= 1) {
      expanded.push({
        ...j,
        slot_index: 1,
        slot_total: 1,
        slot_ix: 0,
        slot_iy: 0,
        slot_base_mm: round(grid.base, 3),
      });
      continue;
    }

    const faceDef = faceMap.get(j.dst_face);
    const [, normalAxisKey, normalSign, distDimKey, crossAxisKey] = faceDef;
    const dstFaceNormal = scale(dst[normalAxisKey], normalSign);
    const halfDist = dst[distDimKey] / 2.0;
    const faceOrigin = add(dst.start_xyz, scale(dstFaceNormal, halfDist));

    for (const slot of grid.slots) {
      const slotPt = add(
        add(j.contact_point_xyz, scale(src.axis_x, slot.du)),
        scale(src.axis_z, slot.dv)
      );
      const relToFace = sub(slotPt, faceOrigin);
      const slotDstOffset = dot(relToFace, dst.axis_y);
      const slotDstCrossOffset = dot(relToFace, dst[crossAxisKey]);
      expanded.push({
        ...j,
        joint_id: `${j.joint_id}-${slot.ix}-${slot.iy}`,
        dst_offset_mm: round(slotDstOffset, 3),
        dst_cross_offset_mm: round(slotDstCrossOffset, 3),
        contact_point_xyz: roundVec(slotPt, 3),
        slot_index: slot.index,
        slot_total: slot.total,
        slot_ix: slot.ix,
        slot_iy: slot.iy,
        slot_base_mm: round(grid.base, 3),
        matched_source_connector: slot.index === 1 ? j.matched_source_connector : null,
      });
    }
  }

  return expanded.sort((a, b) => a.joint_id.localeCompare(b.joint_id));
}

export function detectJoints(model, tolMm = DEFAULT_JOINT_TOL_MM) {
  const profiles = model.profiles || [];
  const sourceConnectors = model.source_connectors || [];
  const profilesById = new Map(profiles.map((p) => [String(p.id), p]));

  let joints = [];
  const endToEnd = [];
  const seenE2e = new Set();

  for (const src of profiles) {
    const srcId = String(src.id);
    const srcY = src.axis_y;
    const srcEnds = [
      ['start', src.start_xyz, scale(srcY, -1.0)],
      ['end', src.end_xyz, srcY],
    ];

    for (const dst of profiles) {
      const dstId = String(dst.id);
      if (srcId === dstId) continue;

      const dstStart = dst.start_xyz;
      const dstY = dst.axis_y;
      const dstLen = dst.length_mm;

      if (Math.abs(dot(srcY, dstY)) >= END_TO_END_AXIS_DOT_MIN) {
        const dstEnds = [
          ['start', dstStart, scale(dstY, -1.0)],
          ['end', dst.end_xyz, dstY],
        ];
        for (const [srcEnd, srcPt, srcOut] of srcEnds) {
          for (const [dstEnd, dstPt, dstOut] of dstEnds) {
            if (dot(srcOut, dstOut) > NORMAL_PARALLEL_DOT_MAX) continue;
            const pairKey = [`${srcId}:${srcEnd}`, `${dstId}:${dstEnd}`].sort().join('|');
            if (seenE2e.has(pairKey)) continue;
            const dCenters = dist(srcPt, dstPt);
            const gap = dot(sub(dstPt, srcPt), srcOut);
            if (Math.abs(gap) <= tolMm && dCenters <= Math.max(dst.section_w, dst.section_h) + tolMm) {
              seenE2e.add(pairKey);
              endToEnd.push({
                a_profile_id: srcId,
                a_end: srcEnd,
                b_profile_id: dstId,
                b_end: dstEnd,
                gap_mm: round(gap, 3),
                center_distance_mm: round(dCenters, 3),
              });
            }
          }
        }
        continue;
      }

      for (const [srcEnd, srcPt, srcOut] of srcEnds) {
        for (const [faceCode, normalAxisKey, normalSign, distDimKey, crossAxisKey, crossDimKey] of PROFILE_FACES) {
          const dstFaceNormal = scale(dst[normalAxisKey], normalSign);
          if (dot(srcOut, dstFaceNormal) > NORMAL_PARALLEL_DOT_MAX) continue;

          const halfDist = dst[distDimKey] / 2.0;
          const faceOrigin = add(dstStart, scale(dstFaceNormal, halfDist));
          const relToFace = sub(srcPt, faceOrigin);
          const gapMm = dot(relToFace, dstFaceNormal);
          if (Math.abs(gapMm) > tolMm) continue;

          const dstOffsetMm = dot(relToFace, dstY);
          if (dstOffsetMm < -tolMm || dstOffsetMm > dstLen + tolMm) continue;

          const halfCross = dst[crossDimKey] / 2.0;
          const dstCrossOffsetMm = dot(relToFace, dst[crossAxisKey]);
          if (Math.abs(dstCrossOffsetMm) > halfCross + tolMm) continue;

          const contactPt = sub(srcPt, scale(dstFaceNormal, gapMm));
          if (isBlockedByOtherProfile(srcPt, contactPt, srcId, dstId, profiles)) continue;

          joints.push({
            joint_id: `J_${srcId}_${srcEnd}_to_${dstId}_${faceCode}`,
            src_profile_id: srcId,
            src_end: srcEnd,
            dst_profile_id: dstId,
            dst_face: faceCode,
            dst_offset_mm: round(dstOffsetMm, 3),
            dst_cross_offset_mm: round(dstCrossOffsetMm, 3),
            contact_point_xyz: roundVec(contactPt, 3),
            normal_xyz: roundVec(dstFaceNormal, 6),
            gap_mm: round(gapMm, 3),
            matched_source_connector: null,
          });
        }
      }
    }
  }

  // Single-end uniqueness deduplication
  const bestBySrcEnd = new Map();
  for (const j of joints) {
    const key = `${j.src_profile_id}|${j.src_end}`;
    const prev = bestBySrcEnd.get(key);
    const better =
      !prev ||
      Math.abs(j.gap_mm) < Math.abs(prev.gap_mm) ||
      (Math.abs(j.gap_mm) === Math.abs(prev.gap_mm) && Math.abs(j.dst_cross_offset_mm) < Math.abs(prev.dst_cross_offset_mm)) ||
      (Math.abs(j.gap_mm) === Math.abs(prev.gap_mm) && Math.abs(j.dst_cross_offset_mm) === Math.abs(prev.dst_cross_offset_mm) && j.joint_id < prev.joint_id);
    if (better) bestBySrcEnd.set(key, j);
  }
  joints = Array.from(bestBySrcEnd.values()).sort((a, b) => a.joint_id.localeCompare(b.joint_id));

  const matchedIndices = matchSourceConnectors(joints, profilesById, sourceConnectors);
  const unmatchedSourceConnectors = sourceConnectors.filter((c) => !matchedIndices.has(c.index));
  const matchedJointsCount = joints.filter((j) => j.matched_source_connector !== null).length;

  // Expand rectangular/multi-slot profile ends (e.g. 2040/3060/4080/3090/40120/30120/8080)
  // into independent annotatable slot-center hole nodes.
  joints = expandMultiSlotJoints(joints, profilesById);
  const maxAbsGapMm = joints.reduce((m, j) => Math.max(m, Math.abs(j.gap_mm)), 0.0);

  return {
    joints,
    end_to_end: endToEnd,
    unmatched_source_connectors: unmatchedSourceConnectors,
    summary: {
      total_profiles: profiles.length,
      total_joints: joints.length,
      matched_source_connectors: matchedJointsCount,
      total_source_connectors: sourceConnectors.length,
      unmatched_source_connectors: unmatchedSourceConnectors.length,
      extra_unmatched_joints: Math.max(0, joints.length - matchedJointsCount),
      end_to_end_count: endToEnd.length,
      max_abs_gap_mm: round(maxAbsGapMm, 3),
      tol_mm: tolMm,
    },
  };
}
