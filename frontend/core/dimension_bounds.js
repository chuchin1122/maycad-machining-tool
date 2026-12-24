/**
 * Pure zero-DOM calculation module for aluminum extrusion frame outer bounds
 * and real interior clear openings (subtracting actual profile cross-sections).
 *
 * Coordinate convention (MayCAD / Three.js):
 * - Axis 0 (X): width  (水平宽)
 * - Axis 1 (Y): height (竖直高 / Up)
 * - Axis 2 (Z): depth  (水平深)
 */

function roundNum(v, digits = 2) {
  const f = 10 ** digits;
  const r = Math.round(Number(v || 0) * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

/**
 * Format millimeter dimension value according to unit ('cm' | 'mm').
 * Avoids trailing '.0' while preserving necessary decimals (e.g. 625mm -> '62.5').
 */
export function formatDimensionValue(mm, unit = 'cm') {
  const num = Number(mm || 0);
  if (unit === 'mm') {
    const r = Math.round(num * 10) / 10;
    return String(Object.is(r, -0) ? 0 : r);
  }
  const cm = Math.round((num / 10) * 100) / 100;
  return String(Object.is(cm, -0) ? 0 : cm);
}

/**
 * Compute exact world-space axis-aligned bounding box of a single profile
 * using its real cross-section (section_w, section_h) and orientation axes.
 */
export function getProfileWorldAabb(p) {
  const hx = Number(p?.section_w || 0) / 2;
  const hz = Number(p?.section_h || 0) / 2;
  const ax = Array.isArray(p?.axis_x) ? p.axis_x : [1, 0, 0];
  const az = Array.isArray(p?.axis_z) ? p.axis_z : [0, 0, 1];
  const starts = [p?.start_xyz || [0, 0, 0], p?.end_xyz || [0, 0, 0]];

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const base of starts) {
    for (const sx of [-hx, hx]) {
      for (const sz of [-hz, hz]) {
        for (let i = 0; i < 3; i++) {
          const val = Number(base[i] || 0) + sx * Number(ax[i] || 0) + sz * Number(az[i] || 0);
          if (val < min[i]) min[i] = val;
          if (val > max[i]) max[i] = val;
        }
      }
    }
  }
  return { min, max };
}

/**
 * Determine primary world axis index (0=X, 1=Y, 2=Z) of a profile,
 * or -1 if it is angled/diagonal.
 */
export function getProfilePrimaryAxis(p, threshold = 0.7) {
  const ay = Array.isArray(p?.axis_y) ? p.axis_y : null;
  if (!ay) return -1;
  let bestAxis = -1;
  let bestAbs = threshold;
  for (let i = 0; i < 3; i++) {
    const a = Math.abs(Number(ay[i] || 0));
    if (a >= bestAbs) {
      bestAbs = a;
      bestAxis = i;
    }
  }
  return bestAxis;
}

/**
 * Merge 1D intervals [min, max] when their separation is <= tol.
 * Preserves member references for downstream anchor positioning.
 */
function mergeIntervals(items, tol = 2) {
  if (!items.length) return [];
  const sorted = items
    .map((it) => ({ min: it.min, max: it.max, members: it.members ? [...it.members] : [] }))
    .sort((a, b) => a.min - b.min || a.max - b.max);

  const merged = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const prev = merged[merged.length - 1];
    if (cur.min <= prev.max + tol) {
      prev.max = Math.max(prev.max, cur.max);
      if (cur.members.length) prev.members.push(...cur.members);
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

/**
 * Expand existing primary barrier intervals using non-parallel overlapping profiles
 * (e.g. a flat 4080 front beam mounted flush with a 4040 post widens the front Z barrier
 * from 40mm to 80mm without falsely introducing isolated shelf-deck center ribs as bays).
 */
function expandBarriersWithOverlapping(baseIntervals, candidateItems, tol = 2) {
  if (!baseIntervals.length || !candidateItems.length) return baseIntervals;
  let changed = true;
  while (changed) {
    changed = false;
    for (const cand of candidateItems) {
      for (const bi of baseIntervals) {
        const overlaps = cand.min <= bi.max + tol && cand.max >= bi.min - tol;
        if (!overlaps) continue;
        const nextMin = Math.min(bi.min, cand.min);
        const nextMax = Math.max(bi.max, cand.max);
        if (nextMin < bi.min - 0.01 || nextMax > bi.max + 0.01) {
          bi.min = nextMin;
          bi.max = nextMax;
          changed = true;
        }
      }
    }
  }
  return mergeIntervals(baseIntervals, tol);
}

/**
 * Extract clear gaps between consecutive merged intervals.
 */
function extractGaps(merged, minGapMm = 5) {
  const gaps = [];
  for (let i = 0; i < merged.length - 1; i++) {
    const start = merged[i].max;
    const end = merged[i + 1].min;
    const value = end - start;
    if (value > minGapMm) {
      gaps.push({
        min: roundNum(start, 2),
        max: roundNum(end, 2),
        mid: roundNum((start + end) / 2, 2),
        value_mm: roundNum(value, 2),
        prevInterval: merged[i],
        nextInterval: merged[i + 1],
      });
    }
  }
  return gaps;
}

/**
 * Compute overall outer dimensions and deduplicated representative inner clear openings.
 *
 * @param {Array} profiles - canonical profile objects from parseSceneText()
 * @param {Object} [options]
 * @param {number} [options.mergeTolMm=2] - coplanar/aligned member merge tolerance
 * @param {number} [options.minGapMm=5] - filter out negligible clearances <= minGapMm
 * @returns {Object} outer bounds + outer CAD lines + inner clear openings
 */
export function computeDimensionBounds(profiles, options = {}) {
  const mergeTolMm = Number.isFinite(options.mergeTolMm) ? options.mergeTolMm : 2;
  const minGapMm = Number.isFinite(options.minGapMm) ? options.minGapMm : 5;

  if (!Array.isArray(profiles) || !profiles.length) {
    return {
      bounds: { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] },
      outer: { width_mm: 0, depth_mm: 0, height_mm: 0, lines: [] },
      inner: { widths: [], heights: [], depths: [], lines: [] },
      summary: { outer_mm: [0, 0, 0], inner_widths_mm: [], inner_heights_mm: [], inner_depths_mm: [] },
    };
  }

  const enriched = profiles.map((p) => ({
    profile: p,
    aabb: getProfileWorldAabb(p),
    axis: getProfilePrimaryAxis(p),
  }));

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const item of enriched) {
    for (let i = 0; i < 3; i++) {
      if (item.aabb.min[i] < min[i]) min[i] = item.aabb.min[i];
      if (item.aabb.max[i] > max[i]) max[i] = item.aabb.max[i];
    }
  }
  const bMin = min.map((v) => roundNum(v, 3));
  const bMax = max.map((v) => roundNum(v, 3));
  const size = [
    roundNum(bMax[0] - bMin[0], 3),
    roundNum(bMax[1] - bMin[1], 3),
    roundNum(bMax[2] - bMin[2], 3),
  ];

  // Candidate edges for each outer axis so the renderer can dynamically attach
  // dimension lines to visible front/outer silhouette edges from any orbit angle.
  const outerLines = [
    {
      id: 'outer-x',
      axis: 0,
      key: 'width',
      label: '宽',
      value_mm: roundNum(size[0], 2),
      p1: [bMin[0], bMin[1], bMax[2]],
      p2: [bMax[0], bMin[1], bMax[2]],
      candidates: [
        { p1: [bMin[0], bMin[1], bMax[2]], p2: [bMax[0], bMin[1], bMax[2]] },
        { p1: [bMin[0], bMin[1], bMin[2]], p2: [bMax[0], bMin[1], bMin[2]] },
      ],
    },
    {
      id: 'outer-z',
      axis: 2,
      key: 'depth',
      label: '深',
      value_mm: roundNum(size[2], 2),
      p1: [bMax[0], bMin[1], bMin[2]],
      p2: [bMax[0], bMin[1], bMax[2]],
      candidates: [
        { p1: [bMax[0], bMin[1], bMin[2]], p2: [bMax[0], bMin[1], bMax[2]] },
        { p1: [bMin[0], bMin[1], bMin[2]], p2: [bMin[0], bMin[1], bMax[2]] },
      ],
    },
    {
      id: 'outer-y',
      axis: 1,
      key: 'height',
      label: '高',
      value_mm: roundNum(size[1], 2),
      p1: [bMax[0], bMin[1], bMax[2]],
      p2: [bMax[0], bMax[1], bMax[2]],
      candidates: [
        { p1: [bMax[0], bMin[1], bMax[2]], p2: [bMax[0], bMax[1], bMax[2]] },
        { p1: [bMax[0], bMin[1], bMin[2]], p2: [bMax[0], bMax[1], bMin[2]] },
        { p1: [bMin[0], bMin[1], bMax[2]], p2: [bMin[0], bMax[1], bMax[2]] },
        { p1: [bMin[0], bMin[1], bMin[2]], p2: [bMin[0], bMax[1], bMin[2]] },
      ],
    },
  ].filter((ln) => ln.value_mm > 0.5);

  // Partition axis-aligned members
  const xBeams = enriched.filter((e) => e.axis === 0);
  const yPosts = enriched.filter((e) => e.axis === 1);
  const zBeams = enriched.filter((e) => e.axis === 2);

  // 1) X clear widths: vertical posts define column dividers; expand with overlapping Z beams
  //    (so wider beams like flat 4080 mounted flush with posts subtract accurately,
  //    while flat shelf-deck center ribs do NOT falsely split clear bay width).
  let xIntervals = [];
  if (yPosts.length > 0) {
    const base = mergeIntervals(
      yPosts.map((e) => ({ min: e.aabb.min[0], max: e.aabb.max[0], members: [e] })),
      mergeTolMm
    );
    xIntervals = expandBarriersWithOverlapping(
      base,
      zBeams.map((e) => ({ min: e.aabb.min[0], max: e.aabb.max[0] })),
      mergeTolMm
    );
  } else {
    xIntervals = mergeIntervals(
      zBeams.map((e) => ({ min: e.aabb.min[0], max: e.aabb.max[0], members: [e] })),
      mergeTolMm
    );
  }
  const widthGaps = extractGaps(xIntervals, minGapMm);

  // 2) Z clear depths: vertical posts define depth bays; expand with overlapping X beams
  let zIntervals = [];
  if (yPosts.length > 0) {
    const base = mergeIntervals(
      yPosts.map((e) => ({ min: e.aabb.min[2], max: e.aabb.max[2], members: [e] })),
      mergeTolMm
    );
    zIntervals = expandBarriersWithOverlapping(
      base,
      xBeams.map((e) => ({ min: e.aabb.min[2], max: e.aabb.max[2] })),
      mergeTolMm
    );
  } else {
    zIntervals = mergeIntervals(
      xBeams.map((e) => ({ min: e.aabb.min[2], max: e.aabb.max[2], members: [e] })),
      mergeTolMm
    );
  }
  const depthGaps = extractGaps(zIntervals, minGapMm);

  // 3) Y clear heights: all horizontal beams (X and Z) define shelf/tier levels
  const horiz = [...xBeams, ...zBeams];
  const yIntervals = mergeIntervals(
    horiz.map((e) => ({ min: e.aabb.min[1], max: e.aabb.max[1], members: [e] })),
    mergeTolMm
  );
  const heightGaps = extractGaps(yIntervals, minGapMm);

  // Choose clean, front/outer-side anchor planes so multi-column × multi-tier racks
  // render aligned chains without repeating identical openings across every cell.
  const frontZInterval = zIntervals.length ? zIntervals[zIntervals.length - 1] : null;
  const frontZ = frontZInterval ? roundNum((frontZInterval.min + frontZInterval.max) / 2, 2) : bMax[2];

  const rightXInterval = xIntervals.length ? xIntervals[xIntervals.length - 1] : null;
  const rightX = rightXInterval ? roundNum((rightXInterval.min + rightXInterval.max) / 2, 2) : bMax[0];

  // Primary vertical band for placing horizontal width & depth inner chains cleanly inside open bays
  const primaryYGap = heightGaps.length > 0 ? heightGaps[0] : null;
  const topYGap = heightGaps.length > 0 ? heightGaps[heightGaps.length - 1] : null;
  const singleHeightBand = heightGaps.length === 1;

  const widthY = primaryYGap
    ? roundNum(primaryYGap.min + primaryYGap.value_mm * (singleHeightBand ? 0.42 : 0.5), 2)
    : roundNum((bMin[1] + bMax[1]) * 0.5, 2);

  const depthY = topYGap
    ? roundNum(topYGap.min + topYGap.value_mm * (singleHeightBand ? 0.62 : 0.5), 2)
    : roundNum((bMin[1] + bMax[1]) * 0.5, 2);

  // Vertical height chain sits cleanly in the leftmost open bay; if only 1 column exists,
  // place it slightly off-center (28%) so it does not collide with the centered width pill.
  const firstXGap = widthGaps.length > 0 ? widthGaps[0] : null;
  const heightX = firstXGap
    ? roundNum(firstXGap.min + firstXGap.value_mm * (widthGaps.length === 1 ? 0.28 : 0.5), 2)
    : roundNum((bMin[0] + bMax[0]) * 0.5, 2);

  const widths = widthGaps.map((g, idx) => ({
    id: `inner-x-${idx}`,
    axis: 0,
    key: 'width',
    label: '内宽',
    index: idx + 1,
    value_mm: g.value_mm,
    min: g.min,
    max: g.max,
    p1: [g.min, widthY, frontZ],
    p2: [g.max, widthY, frontZ],
  }));

  const heights = heightGaps.map((g, idx) => ({
    id: `inner-y-${idx}`,
    axis: 1,
    key: 'height',
    label: '内高',
    index: idx + 1,
    value_mm: g.value_mm,
    min: g.min,
    max: g.max,
    p1: [heightX, g.min, frontZ],
    p2: [heightX, g.max, frontZ],
  }));

  const depths = depthGaps.map((g, idx) => ({
    id: `inner-z-${idx}`,
    axis: 2,
    key: 'depth',
    label: '内深',
    index: idx + 1,
    value_mm: g.value_mm,
    min: g.min,
    max: g.max,
    p1: [rightX, depthY, g.min],
    p2: [rightX, depthY, g.max],
  }));

  return {
    bounds: { min: bMin, max: bMax, size },
    outer: {
      width_mm: roundNum(size[0], 2),
      depth_mm: roundNum(size[2], 2),
      height_mm: roundNum(size[1], 2),
      lines: outerLines,
    },
    inner: {
      widths,
      heights,
      depths,
      lines: [...widths, ...heights, ...depths],
    },
    summary: {
      outer_mm: [roundNum(size[0], 2), roundNum(size[2], 2), roundNum(size[1], 2)],
      inner_widths_mm: widths.map((w) => w.value_mm),
      inner_heights_mm: heights.map((h) => h.value_mm),
      inner_depths_mm: depths.map((d) => d.value_mm),
    },
  };
}
