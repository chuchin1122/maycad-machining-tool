/**
 * Single self-contained pure-vector A4 SVG renderer for the workshop
 * cut-list & machining sheet (794 x 1123 logical px, zero foreignObject).
 *
 * v2.0.0-beta.4:
 * - True 4-face physical expansion (A 0° / B 90° / C 180° / D 270°) for multi-face parts
 * - Left-end cross-section flip indicator ("左端视") showing exact active edges & 90° direction
 * - Strict zero-drop per-face signed distance labels (multi-tier + clamped micro-fan leaders)
 * - Exact dynamic per-item height measurement for collision-free A4 pagination
 */

const PAGE_W = 794;
const PAGE_H = 1123;
const FONT_FAMILY = "'Noto Sans SC', 'Microsoft YaHei', 'SimHei', 'PingFang SC', sans-serif";
const FACE_ORDER = ['A', 'B', 'C', 'D'];

import {
  computeSignedDistMm,
  getProfileDisplaySpec,
  getProfileFaceMeta,
} from './core/compiler.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtLength(mm, unit = 'cm') {
  const val = Number(mm || 0);
  if (unit === 'mm') {
    const r = Math.round(val * 10) / 10;
    return `${r}mm`;
  }
  const cm = Math.round((val / 10) * 100) / 100;
  return `${cm}`;
}

function fmtHoleDist(sf, lengthMm) {
  const signed = computeSignedDistMm(sf.offset_mm, lengthMm);
  return Number.isInteger(signed) ? `${signed}mm` : `${signed.toFixed(1)}mm`;
}

function extractFinishColor(finish) {
  const s = String(finish || '').trim();
  if (!s) return '';
  const stripped = s.replace(/^(?:\d{4}|PROF[\w.-]+)\s*/i, '').trim();
  return stripped || '';
}

function buildCutGroupsBySpec(cutSummary, finish, profileNameOverrides = {}) {
  const colorSuffix = extractFinishColor(finish);
  const map = new Map();
  for (const row of cutSummary || []) {
    const ptype = String(row.profile_type || '未知型材');
    if (!map.has(ptype)) {
      map.set(ptype, {
        profile_type: ptype,
        section_w: row.section_w,
        section_h: row.section_h,
        series: getProfileDisplaySpec(row, profileNameOverrides),
        rows: [],
        totalQty: 0,
        totalMm: 0,
      });
    }
    const grp = map.get(ptype);
    grp.rows.push(row);
    const qty = Number(row.total_qty ?? row.per_set_qty ?? 0);
    grp.totalQty += qty;
    grp.totalMm += Number(row.length_mm || 0) * qty;
  }

  const groups = Array.from(map.values());
  for (const grp of groups) {
    grp.rows.sort((a, b) => Number(a.length_mm) - Number(b.length_mm));
    grp.totalMeters = grp.totalMm / 1000.0;
    grp.title = colorSuffix ? `${grp.series} ${colorSuffix}` : grp.series;
  }
  groups.sort((a, b) => a.series.localeCompare(b.series));
  return groups;
}

function getBaseModule(w, h) {
  const rawBase = Math.min(Number(w || 0), Number(h || 0));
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

function getFaceSlotInfo(grp, faceCode) {
  const w = Number(grp?.section_w || 0);
  const h = Number(grp?.section_h || 0);
  const crossDim = (faceCode === 'A' || faceCode === 'C') ? h : w;
  const base = getBaseModule(w, h);
  const slotCount = (base > 0 && crossDim > 0) ? Math.max(1, Math.round(crossDim / base)) : 1;
  return { crossDim, slotCount };
}

function mergeDimEntries(rawEntries) {
  const sorted = [...rawEntries].sort((a, b) => a.offsetMm - b.offsetMm);
  const merged = [];
  for (const item of sorted) {
    // Only merge identical (color, offset) on the SAME face (e.g. multi-slot 500mm x2).
    // Different colors or different offsets are NEVER dropped or merged!
    const prev = merged.find(
      (g) => g.color === item.color && Math.abs(g.offsetMm - item.offsetMm) <= 0.5
    );
    if (prev) {
      prev.count += 1;
    } else {
      merged.push({ ...item, count: 1 });
    }
  }
  return merged;
}

/**
 * Assign non-overlapping multi-tier positions and edge-clamped X coords to EVERY label.
 * Guaranteed 0 dropped labels and 0 left/right SVG boundary clipping.
 */
function layoutDimLabels(mergedEntries, minTextX, maxTextX, barBottomY, fontSize = 10) {
  const sorted = [...mergedEntries].sort((a, b) => a.cx - b.cx);
  const tierEnds = []; // last occupied right edge per tier
  const padGap = 7;
  const tierH = 12.5;
  const baseOffsetY = 17;

  const placed = sorted.map((dim) => {
    const text = dim.count > 1 ? `${dim.label} ×${dim.count}` : dim.label;
    // Conservative width estimate for digits/minus/mm/× under sans-serif fonts
    const estW = Math.max(24, text.length * (fontSize * 0.58) + 6);
    const halfW = estW / 2;
    const minCenter = minTextX + halfW;
    const maxCenter = maxTextX - halfW;
    const lx = minCenter <= maxCenter
      ? Math.max(minCenter, Math.min(maxCenter, dim.cx))
      : (minTextX + maxTextX) / 2;

    // Find lowest tier where [lx - halfW, lx + halfW] doesn't overlap
    let tier = 0;
    while (tier < tierEnds.length && (lx - halfW) < tierEnds[tier] + padGap) {
      tier += 1;
    }
    tierEnds[tier] = lx + halfW;
    const ly = barBottomY + baseOffsetY + tier * tierH;
    return {
      ...dim,
      text,
      lx,
      ly,
      tier,
    };
  });

  const maxTier = tierEnds.length;
  const reservedH = maxTier > 0 ? baseOffsetY + (maxTier - 1) * tierH + 9 : 12;
  return { placed, reservedH, maxTier };
}

/**
 * Shared layout calculator for both exact height measurement (pagination) and SVG rendering.
 */
function analyzePartDiagramLayout(grp, x, width, compact = false) {
  const ef = grp.end_features || {};
  const startTaps = ef.start || [];
  const endTaps = ef.end || [];
  const hasStartTap = startTaps.length > 0;
  const hasEndTap = endTaps.length > 0;
  const sideFeatures = grp.side_features || [];

  const secW = Number(grp.section_w || 0);
  const secH = Number(grp.section_h || 0);
  const baseMod = getBaseModule(secW, secH);
  const majorDim = Math.max(secW, secH);
  const profileSlotCount = (baseMod > 0 && majorDim > 0) ? Math.max(1, Math.round(majorDim / baseMod)) : 1;
  const faceMeta = grp.face_meta || getProfileFaceMeta(secW, secH);
  const lengthMm = Math.max(1, Number(grp.length_mm || 1));

  // Group side features strictly by physical face A / B / C / D
  const faceBuckets = new Map();
  for (const sf of sideFeatures) {
    const f = FACE_ORDER.includes(sf.face) ? sf.face : 'A';
    if (!faceBuckets.has(f)) faceBuckets.set(f, []);
    faceBuckets.get(f).push(sf);
  }
  const activeFaces = FACE_ORDER.filter((f) => faceBuckets.has(f));
  const isMultiFace = activeFaces.length >= 2;

  // Header height (badge + title + inline tags)
  const badgeR = compact ? 9.5 : 10.5;
  const headerH = compact ? 25 : 29;

  // Horizontal bar geometry (shared across ALL expanded rows for strict vertical alignment!)
  let barX;
  let barW;
  const rightPad = hasEndTap ? 28 : 16;
  if (isMultiFace) {
    // Space for left end-view cross-section icon + face label + optional start tap arrow
    const leftChrome = compact ? 74 : 82;
    const arrowPad = hasStartTap ? 22 : 6;
    barX = x + leftChrome + arrowPad;
    barW = Math.max(130, width - (leftChrome + arrowPad) - rightPad);
  } else {
    const leftPad = hasStartTap ? 32 : 24;
    barX = x + leftPad;
    barW = Math.max(150, width - leftPad - (hasEndTap ? 32 : 24));
  }

  // Shared 1D relaxed X map across ALL side features on this part so identical axial offsets
  // on different faces remain strictly aligned vertically!
  const minX = barX + 12;
  const maxX = barX + barW - 12;
  const availW = Math.max(0, maxX - minX);
  const uniqueOffMap = new Map();
  for (const sf of sideFeatures) {
    const num = Number(sf.offset_mm || 0);
    const key = num.toFixed(2);
    if (!uniqueOffMap.has(key)) uniqueOffMap.set(key, num);
  }
  const sortedEntries = Array.from(uniqueOffMap.entries()).sort((a, b) => a[1] - b[1]);
  const relaxedXMap = new Map();
  if (sortedEntries.length > 0) {
    const minGap = sortedEntries.length > 1 ? Math.min(18, availW / (sortedEntries.length - 1)) : 18;
    const xs = sortedEntries.map(([, off]) => {
      const ratio = Math.max(0, Math.min(1, off / lengthMm));
      return Math.max(minX, Math.min(maxX, barX + ratio * barW));
    });
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] - xs[i - 1] < minGap) xs[i] = xs[i - 1] + minGap;
    }
    if (xs[xs.length - 1] > maxX) {
      xs[xs.length - 1] = maxX;
      for (let i = xs.length - 1; i > 0; i--) {
        if (xs[i] - xs[i - 1] < minGap) xs[i - 1] = xs[i] - minGap;
      }
    }
    for (let i = 0; i < sortedEntries.length; i++) {
      relaxedXMap.set(sortedEntries[i][0], Math.max(minX, Math.min(maxX, xs[i])));
    }
  }

  const mapX = (offsetMm) => {
    const num = Number(offsetMm || 0);
    const key = num.toFixed(2);
    if (relaxedXMap.has(key)) return relaxedXMap.get(key);
    const ratio = Math.max(0.04, Math.min(0.96, num / lengthMm));
    return Math.max(minX, Math.min(maxX, barX + ratio * barW));
  };

  // Build rows: either 1 row (for pure-tap or single-face) or 1 row per active face (2..4 rows)
  const rowKeys = isMultiFace ? activeFaces : (activeFaces.length === 1 ? activeFaces : ['A']);
  const baseBarH = compact ? 18 : 21;
  const labelFontSize = compact ? 9.5 : 10;
  const minTextX = isMultiFace ? x + (compact ? 70 : 78) : x + 6;
  const maxTextX = x + width - 6;

  const rows = [];
  let curTop = headerH + (compact ? 4 : 6);
  for (let rIdx = 0; rIdx < rowKeys.length; rIdx++) {
    const face = rowKeys[rIdx];
    const feats = isMultiFace ? (faceBuckets.get(face) || []) : sideFeatures;
    const whistleFeats = feats.filter((sf) => sf.op_type === 'whistle_hole');
    const csFeats = feats.filter((sf) => sf.op_type === 'countersunk_through');
    const thruFeats = feats.filter((sf) => sf.op_type === 'through_hole');

    const { crossDim, slotCount: faceSlotCount } = getFaceSlotInfo(grp, face);
    const rowSlotCount = isMultiFace
      ? Math.min(4, faceSlotCount)
      : Math.min(4, Math.max(profileSlotCount, faceSlotCount));
    const barH = rowSlotCount >= 2 ? baseBarH + (rowSlotCount - 1) * 9 : baseBarH;

    // Check if single-face narrow/square whistle holes sit outside top/bottom of bar
    let hasTopWhistle = false;
    let hasBotWhistle = false;
    if (!isMultiFace && whistleFeats.length > 0) {
      const wgMap = new Map();
      for (const sf of whistleFeats) {
        const sc = secH >= secW ? Number(sf.slot_v_mm ?? sf.cross_offset_mm ?? 0) : Number(sf.slot_u_mm ?? sf.cross_offset_mm ?? 0);
        const k = `${Number(sf.offset_mm).toFixed(1)}|${sc.toFixed(1)}`;
        if (!wgMap.has(k)) wgMap.set(k, { sc, cnt: 0, slotOnFace: getFaceSlotInfo(grp, sf.face).slotCount });
        wgMap.get(k).cnt += 1;
      }
      for (const wg of wgMap.values()) {
        if (wg.slotOnFace < 2) {
          if (wg.cnt >= 2) {
            hasTopWhistle = true;
            hasBotWhistle = true;
          } else if (wg.sc < -0.5) {
            hasBotWhistle = true;
          } else {
            hasTopWhistle = true;
          }
        }
      }
    }

    const topPad = hasTopWhistle ? 14 : (compact ? 4 : 6);
    const relBarY = curTop + topPad;

    // Collect EVERY countersunk_through and through_hole on this face for MANDATORY labeling!
    const rawDimEntries = [];
    for (const sf of csFeats) {
      rawDimEntries.push({
        offsetMm: Number(sf.offset_mm),
        cx: mapX(sf.offset_mm),
        label: fmtHoleDist(sf, lengthMm),
        color: '#1e293b',
      });
    }
    for (const sf of thruFeats) {
      rawDimEntries.push({
        offsetMm: Number(sf.offset_mm),
        cx: mapX(sf.offset_mm),
        label: fmtHoleDist(sf, lengthMm),
        color: '#c2410c',
      });
    }

    const mergedDims = mergeDimEntries(rawDimEntries);
    const dimLayout = layoutDimLabels(mergedDims, minTextX, maxTextX, relBarY + barH, labelFontSize);
    const bottomPad = Math.max(hasBotWhistle ? 16 : 0, dimLayout.reservedH);

    rows.push({
      face,
      meta: faceMeta[face],
      feats,
      whistleFeats,
      csFeats,
      thruFeats,
      rowSlotCount,
      crossDim,
      relBarY,
      barH,
      dimPlaced: dimLayout.placed,
      hasTopWhistle,
      hasBotWhistle,
    });

    curTop = relBarY + barH + bottomPad + (rIdx < rowKeys.length - 1 ? (compact ? 5 : 7) : 0);
  }

  const totalHeight = Math.max(compact ? 74 : 84, curTop + (compact ? 8 : 11));
  return {
    isMultiFace,
    activeFaces,
    faceMeta,
    barX,
    barW,
    badgeR,
    startTaps,
    endTaps,
    sideFeatures,
    secW,
    secH,
    majorDim,
    profileSlotCount,
    lengthMm,
    labelFontSize,
    mapX,
    rows,
    totalHeight,
  };
}

export function measurePartDiagramHeight(grp, width, compact = false) {
  return analyzePartDiagramLayout(grp, 0, width, compact).totalHeight;
}

/**
 * Draw minimalist end-view cross-section flip indicator ("左端视", looking from 0mm toward +L).
 * Highlights every active face edge (A right 0° / B bottom 90° / C left 180° / D top 270°).
 */
function renderEndSectionIconSvg(cx, cy, secW, secH, activeFaces, faceBuckets, compact = false) {
  const maxSide = compact ? 22 : 26;
  const wRatio = secW > 0 && secH > 0 ? secW / Math.max(secW, secH) : 1;
  const hRatio = secW > 0 && secH > 0 ? secH / Math.max(secW, secH) : 1;
  const rw = Math.max(12, maxSide * wRatio);
  const rh = Math.max(12, maxSide * hRatio);
  const rx = cx - rw / 2;
  const ry = cy - rh / 2;

  const edgeColor = (face) => {
    if (!activeFaces.includes(face)) return '#cbd5e1';
    const list = faceBuckets.get(face) || [];
    const hasCs = list.some((s) => s.op_type === 'countersunk_through');
    const hasTh = list.some((s) => s.op_type === 'through_hole');
    const hasWh = list.some((s) => s.op_type === 'whistle_hole');
    if (hasCs && hasTh) return '#0f172a';
    if (hasCs) return '#1d4ed8';
    if (hasTh) return '#c2410c';
    if (hasWh) return '#15803d';
    return '#1d4ed8';
  };
  const edgeW = (face) => (activeFaces.includes(face) ? '2.8' : '1.0');

  let s = '';
  // Subtle square interior + center hole cross
  s += `<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="#f8fafc" stroke="none"/>`;
  s += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="2.2" fill="none" stroke="#94a3b8" stroke-width="0.9"/>`;
  // 4 distinct physical edges: A=+X (right, 0°), B=+Z (bottom, 90°), C=-X (left, 180°), D=-Z (top, 270°)
  s += `<line x1="${(rx + rw).toFixed(1)}" y1="${ry.toFixed(1)}" x2="${(rx + rw).toFixed(1)}" y2="${(ry + rh).toFixed(1)}" stroke="${edgeColor('A')}" stroke-width="${edgeW('A')}" stroke-linecap="round"/>`;
  s += `<line x1="${rx.toFixed(1)}" y1="${(ry + rh).toFixed(1)}" x2="${(rx + rw).toFixed(1)}" y2="${(ry + rh).toFixed(1)}" stroke="${edgeColor('B')}" stroke-width="${edgeW('B')}" stroke-linecap="round"/>`;
  s += `<line x1="${rx.toFixed(1)}" y1="${ry.toFixed(1)}" x2="${rx.toFixed(1)}" y2="${(ry + rh).toFixed(1)}" stroke="${edgeColor('C')}" stroke-width="${edgeW('C')}" stroke-linecap="round"/>`;
  s += `<line x1="${rx.toFixed(1)}" y1="${ry.toFixed(1)}" x2="${(rx + rw).toFixed(1)}" y2="${ry.toFixed(1)}" stroke="${edgeColor('D')}" stroke-width="${edgeW('D')}" stroke-linecap="round"/>`;

  // Crisp labels strictly for active faces (with muted tiny letters for inactive reference if needed)
  const fs = compact ? 7.5 : 8;
  const lbl = (lx, ly, face) => {
    const active = activeFaces.includes(face);
    if (!active) return '';
    return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="${fs}" font-weight="800" fill="${edgeColor(face)}">${face}</text>`;
  };
  s += lbl(rx + rw + 6.5, cy, 'A');
  s += lbl(cx, ry + rh + 6.8, 'B');
  s += lbl(rx - 6.5, cy, 'C');
  s += lbl(cx, ry - 6.5, 'D');

  // Tiny caption explaining viewing direction ("左端视 ↻")
  s += `<text x="${cx.toFixed(1)}" y="${(ry + rh + (activeFaces.includes('B') ? 16.5 : 10.5)).toFixed(1)}" text-anchor="middle" font-size="7.5" fill="#64748b">左端视 ↻</text>`;
  return s;
}

function renderPartDiagramSvg(grp, x, y, width, unit, compact = false, showSeriesTag = false, profileNameOverrides = {}) {
  const layout = analyzePartDiagramLayout(grp, x, width, compact);
  const {
    isMultiFace,
    activeFaces,
    barX,
    barW,
    badgeR,
    startTaps,
    endTaps,
    sideFeatures,
    secW,
    secH,
    majorDim,
    mapX,
    rows,
    labelFontSize,
  } = layout;

  const lenText = fmtLength(grp.length_mm, unit);
  const seriesPrefix = showSeriesTag ? `[${getProfileDisplaySpec(grp, profileNameOverrides)}] ` : '';
  const titleText = `${seriesPrefix}${lenText} = ${grp.display_expr}`;

  const hasStartTap = startTaps.length > 0;
  const hasEndTap = endTaps.length > 0;
  const whistleAll = sideFeatures.filter((sf) => sf.op_type === 'whistle_hole');

  // Title-row inline process tags
  const titleTags = [];
  const totalTaps = startTaps.length + endTaps.length;
  if (hasStartTap && hasEndTap) {
    titleTags.push({
      text: totalTaps === 2 ? '两头攻丝' : `两头攻丝(左×${startTaps.length}/右×${endTaps.length})`,
      color: '#1d4ed8',
      weight: '600',
    });
  } else if (hasStartTap || hasEndTap) {
    titleTags.push({
      text: totalTaps > 1 ? `单端攻丝(×${totalTaps})` : '单端攻丝',
      color: '#1d4ed8',
      weight: '600',
    });
  }

  if (whistleAll.length > 0) {
    const wgMap = new Map();
    for (const sf of whistleAll) {
      const sc = secH >= secW ? Number(sf.slot_v_mm ?? sf.cross_offset_mm ?? 0) : Number(sf.slot_u_mm ?? sf.cross_offset_mm ?? 0);
      const key = `${Number(sf.offset_mm).toFixed(1)}|${sc.toFixed(1)}`;
      if (!wgMap.has(key)) wgMap.set(key, 0);
      wgMap.set(key, wgMap.get(key) + 1);
    }
    let singleSlots = 0;
    let pairedSlots = 0;
    for (const cnt of wgMap.values()) {
      if (cnt >= 2) pairedSlots += 1;
      else singleSlots += 1;
    }
    let whistleText = '';
    if (pairedSlots > 0 && singleSlots === 0) {
      whistleText = pairedSlots > 1 ? `正反口哨×${pairedSlots}` : '正反口哨';
    } else if (singleSlots > 0 && pairedSlots === 0) {
      whistleText = singleSlots > 1 ? `单面口哨×${singleSlots}` : '单面口哨';
    } else {
      whistleText = `口哨孔(共${whistleAll.length}孔)`;
    }
    titleTags.push({ text: whistleText, color: '#15803d', weight: '600' });
  }

  if (isMultiFace) {
    titleTags.push({
      text: `${activeFaces.length}面展开(${activeFaces.join('/')})`,
      color: '#334155',
      weight: '700',
    });
  }

  let s = '';
  const badgeCx = x + badgeR;
  const badgeCy = y + badgeR;
  s += `<circle cx="${badgeCx}" cy="${badgeCy}" r="${badgeR}" fill="#1e293b"/>`;
  s += `<text x="${badgeCx}" y="${badgeCy}" text-anchor="middle" dominant-baseline="central" font-size="${compact ? 11.5 : 13}" font-weight="700" fill="#ffffff">${esc(grp.group_index)}</text>`;
  const tagsSvg = titleTags.length
    ? titleTags.map((tg, i) => (
        i === 0
          ? `<tspan dx="10" font-size="${compact ? 10 : 11}" font-weight="${tg.weight}" fill="${tg.color}">${esc(tg.text)}</tspan>`
          : `<tspan dx="4" font-size="${compact ? 10 : 11}" font-weight="500" fill="#94a3b8">·</tspan><tspan dx="4" font-size="${compact ? 10 : 11}" font-weight="${tg.weight}" fill="${tg.color}">${esc(tg.text)}</tspan>`
      )).join('')
    : '';
  s += `<text x="${x + badgeR * 2 + 8}" y="${badgeCy}" dominant-baseline="central" font-size="${compact ? 13 : 15}" font-weight="700" fill="#0f172a">${esc(titleText)}${tagsSvg}</text>`;

  // Multi-face left end-section icon centered vertically across expanded bars
  const faceBuckets = new Map();
  for (const sf of sideFeatures) {
    const f = FACE_ORDER.includes(sf.face) ? sf.face : 'A';
    if (!faceBuckets.has(f)) faceBuckets.set(f, []);
    faceBuckets.get(f).push(sf);
  }
  if (isMultiFace && rows.length >= 2) {
    const topBarY = y + rows[0].relBarY;
    const botBarBottom = y + rows[rows.length - 1].relBarY + rows[rows.length - 1].barH;
    const secCx = x + (compact ? 20 : 23);
    const secCy = (topBarY + botBarBottom) / 2 - 4;
    s += renderEndSectionIconSvg(secCx, secCy, secW, secH, activeFaces, faceBuckets, compact);
  }

  const drawCrossCircle = (cx, cy, isPairedDouble = false, r = 5.0) => {
    if (isPairedDouble) {
      s += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r + 2.1).toFixed(1)}" fill="none" stroke="#15803d" stroke-width="1.0" opacity="0.8"/>`;
    }
    s += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="#ffffff" stroke="#15803d" stroke-width="${isPairedDouble ? '1.7' : '1.5'}"/>`;
    const cr = r * 0.66;
    s += `<line x1="${(cx - cr).toFixed(1)}" y1="${(cy - cr).toFixed(1)}" x2="${(cx + cr).toFixed(1)}" y2="${(cy + cr).toFixed(1)}" stroke="#15803d" stroke-width="1.3"/>`;
    s += `<line x1="${(cx + cr).toFixed(1)}" y1="${(cy - cr).toFixed(1)}" x2="${(cx - cr).toFixed(1)}" y2="${(cy + cr).toFixed(1)}" stroke="#15803d" stroke-width="1.3"/>`;
  };

  rows.forEach((row, rIdx) => {
    const barY = y + row.relBarY;
    const barH = row.barH;
    const mapSlotY = (sf) => {
      if (row.rowSlotCount < 2 || row.crossDim <= 0) return barY + barH / 2;
      const ratioY = Math.max(0.18, Math.min(0.82, 0.5 - Number(sf.cross_offset_mm || 0) / row.crossDim));
      return barY + ratioY * barH;
    };

    // Multi-face row label on left of bar (e.g. "A面" / "B面 窄")
    if (isMultiFace) {
      const lblX = x + (compact ? 69 : 77);
      const midY = barY + barH / 2;
      const widthTag = row.meta?.width_tag || '';
      if (widthTag) {
        s += `<text x="${lblX}" y="${(midY - 4.5).toFixed(1)}" text-anchor="end" dominant-baseline="central" font-size="${compact ? 9.5 : 10.5}" font-weight="700" fill="#0f172a">${row.face}面</text>`;
        s += `<text x="${lblX}" y="${(midY + 6.5).toFixed(1)}" text-anchor="end" dominant-baseline="central" font-size="8.5" fill="#64748b">${widthTag}面</text>`;
      } else {
        s += `<text x="${lblX}" y="${midY.toFixed(1)}" text-anchor="end" dominant-baseline="central" font-size="${compact ? 9.5 : 10.5}" font-weight="700" fill="#0f172a">${row.face}面</text>`;
      }
    }

    // Profile bar rectangle + dashed slot centerlines
    s += `<rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" fill="#f8fafc" stroke="#1e293b" stroke-width="1.5" rx="1"/>`;
    if (row.rowSlotCount >= 2) {
      for (let i = 0; i < row.rowSlotCount; i++) {
        const sy = barY + ((i + 0.5) / row.rowSlotCount) * barH;
        s += `<line x1="${barX + 2}" y1="${sy.toFixed(1)}" x2="${barX + barW - 2}" y2="${sy.toFixed(1)}" stroke="#cbd5e1" stroke-width="0.9" stroke-dasharray="3,2"/>`;
      }
    }

    // End tap arrows rendered once on primary row (Row 0)
    if (rIdx === 0) {
      const mapEndTapY = (tap) => {
        if (row.rowSlotCount < 2 || majorDim <= 0) return barY + barH / 2;
        const cross = tap.cross_offset_mm !== undefined
          ? Number(tap.cross_offset_mm)
          : (secH >= secW ? Number(tap.slot_v_mm || 0) : Number(tap.slot_u_mm || 0));
        const ratioY = Math.max(0.18, Math.min(0.82, 0.5 - cross / majorDim));
        return barY + ratioY * barH;
      };
      for (const tap of startTaps) {
        const ax1 = barX - 20;
        const ax2 = barX - 4;
        const ay = mapEndTapY(tap);
        s += `<line x1="${ax1}" y1="${ay.toFixed(1)}" x2="${ax2}" y2="${ay.toFixed(1)}" stroke="#1d4ed8" stroke-width="1.8"/>`;
        s += `<polygon points="${ax2},${ay.toFixed(1)} ${ax2 - 5.5},${(ay - 3.3).toFixed(1)} ${ax2 - 5.5},${(ay + 3.3).toFixed(1)}" fill="#1d4ed8"/>`;
      }
      for (const tap of endTaps) {
        const ax1 = barX + barW + 20;
        const ax2 = barX + barW + 4;
        const ay = mapEndTapY(tap);
        s += `<line x1="${ax1}" y1="${ay.toFixed(1)}" x2="${ax2}" y2="${ay.toFixed(1)}" stroke="#1d4ed8" stroke-width="1.8"/>`;
        s += `<polygon points="${ax2},${ay.toFixed(1)} ${ax2 + 5.5},${(ay - 3.3).toFixed(1)} ${ax2 + 5.5},${(ay + 3.3).toFixed(1)}" fill="#1d4ed8"/>`;
      }
    }

    // Whistle holes (⊗) on this face row
    if (row.whistleFeats.length > 0) {
      const wgMap = new Map();
      for (const sf of row.whistleFeats) {
        const sc = secH >= secW ? Number(sf.slot_v_mm ?? sf.cross_offset_mm ?? 0) : Number(sf.slot_u_mm ?? sf.cross_offset_mm ?? 0);
        const key = `${Number(sf.offset_mm).toFixed(1)}|${sc.toFixed(1)}`;
        if (!wgMap.has(key)) wgMap.set(key, { offset: Number(sf.offset_mm), slotCross: sc, count: 0, slotOnFace: getFaceSlotInfo(grp, sf.face).slotCount });
        wgMap.get(key).count += 1;
      }
      for (const wg of wgMap.values()) {
        const cx = mapX(wg.offset);
        if (isMultiFace || wg.slotOnFace >= 2) {
          // Inside THIS face's bar (zero ambiguous floating circles!)
          const cy = (row.rowSlotCount >= 2 && row.crossDim > 0)
            ? barY + Math.max(0.18, Math.min(0.82, 0.5 - wg.slotCross / row.crossDim)) * barH
            : barY + barH / 2;
          drawCrossCircle(cx, cy, wg.count >= 2, 4.7);
        } else {
          // Single-face narrow / square profile keeps classic outside top/bottom ⊗
          if (wg.count >= 2) {
            drawCrossCircle(cx, barY - 8.5, false, 5.4);
            drawCrossCircle(cx, barY + barH + 8.5, false, 5.4);
          } else {
            drawCrossCircle(cx, wg.slotCross < -0.5 ? barY + barH + 8.5 : barY - 8.5, false, 5.4);
          }
        }
      }
    }

    // Countersunk through-holes (◎) strictly on this face row
    for (const sf of row.csFeats) {
      const cx = mapX(sf.offset_mm);
      const cy = mapSlotY(sf);
      const rOuter = row.rowSlotCount >= 2 ? 4.9 : 5.8;
      const rInner = row.rowSlotCount >= 2 ? 2.1 : 2.5;
      s += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rOuter}" fill="#ffffff" stroke="#1d4ed8" stroke-width="1.5"/>`;
      s += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rInner}" fill="#1d4ed8"/>`;
    }

    // Through-holes (○) strictly INSIDE this face's own bar (NEVER floating outside!)
    for (const sf of row.thruFeats) {
      const cx = mapX(sf.offset_mm);
      const cy = mapSlotY(sf);
      const rThru = row.rowSlotCount >= 2 ? 4.2 : 4.8;
      s += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${rThru}" fill="#ffffff" stroke="#c2410c" stroke-width="1.6"/>`;
    }

    // Mandatory per-face distance labels with micro-fan angled dashed leaders (ZERO DROPPED LABELS!)
    for (const dim of row.dimPlaced) {
      const ly = y + dim.ly;
      const leaderEndY = ly - 8.5;
      s += `<line x1="${dim.cx.toFixed(1)}" y1="${barY + barH}" x2="${dim.lx.toFixed(1)}" y2="${leaderEndY.toFixed(1)}" stroke="${dim.color === '#c2410c' ? '#ea580c' : '#64748b'}" stroke-width="0.95" stroke-dasharray="2.4,2.2"/>`;
      s += `<text x="${dim.lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-size="${labelFontSize}" font-weight="600" fill="${dim.color}">${esc(dim.text)}</text>`;
    }
  });

  return { svg: s, height: layout.totalHeight };
}

/**
 * Dynamic A4 multi-page layout measuring the exact expanded height of EVERY part diagram.
 * Strictly prevents footer overlap, diagram clipping, or lost items on 2..4-face parts.
 */
export function buildSheetSvgPages(compiled, boundsMm, unit = 'cm', frameImageDataUrl = '') {
  const order = compiled.order_meta || {};
  const sets = Math.max(1, Number(order.sets || 1));
  const customer = String(order.customer_name || '').trim();
  const dateStr = order.order_date || '';
  const finish = String(order.profile_finish || '').trim() || '银白';
  const nameOverrides = order.profile_name_overrides || {};

  const cutSummary = compiled.cut_summary || [];
  const derivedHw = compiled.hardware_bom?.derived || [];
  const extraHw = compiled.hardware_bom?.extras || [];
  const machGroups = compiled.machining_groups || [];
  const isMixedTypes = new Set(cutSummary.map((r) => r.profile_type)).size > 1;

  const splitX = 334;
  const fy = PAGE_H - 36;
  const rx = splitX + 18;
  const rw = PAGE_W - 32 - rx;
  const rightTop = 142;
  const rightBottom = fy - 20;
  const rightAvail = rightBottom - rightTop;

  // Measure Page 1 capacity accurately (try standard mode first; if all fit compactly, keep 1 page)
  const sepGap = 12;
  const packPage1 = (compact) => {
    const packed = [];
    let used = 0;
    for (const grp of machGroups) {
      const h = measurePartDiagramHeight(grp, rw, compact) + sepGap;
      if (packed.length > 0 && used + h > rightAvail) break;
      packed.push({ grp, h });
      used += h;
    }
    return { packed, used };
  };

  let p1Compact = false;
  let p1Pack = packPage1(false);
  if (p1Pack.packed.length < machGroups.length) {
    const compactTry = packPage1(true);
    if (compactTry.packed.length === machGroups.length) {
      p1Compact = true;
      p1Pack = compactTry;
    } else if (compactTry.packed.length > p1Pack.packed.length) {
      p1Compact = true;
      p1Pack = compactTry;
    }
  }
  const p1Items = p1Pack.packed;
  const remaining = machGroups.slice(p1Items.length);

  // Dynamically pack remaining groups into 2-column continuation pages (exact height-aware!)
  const midX = PAGE_W / 2;
  const colW = midX - 48;
  const contTop = 88;
  const contBottom = fy - 20;
  const contPages = [];
  let remIdx = 0;
  while (remIdx < remaining.length) {
    const cols = [[], []];
    for (let c = 0; c < 2 && remIdx < remaining.length; c++) {
      let colUsed = 0;
      while (remIdx < remaining.length) {
        const grp = remaining[remIdx];
        const h = measurePartDiagramHeight(grp, colW, true) + 12;
        if (cols[c].length > 0 && contTop + colUsed + h > contBottom) break;
        cols[c].push({ grp, h });
        colUsed += h;
        remIdx += 1;
      }
    }
    contPages.push(cols);
  }
  const totalPages = 1 + contPages.length;

  const renderFooter = (pageNum) => {
    let f = `<line x1="32" y1="${fy - 14}" x2="${PAGE_W - 32}" y2="${fy - 14}" stroke="#cbd5e1" stroke-width="1"/>`;
    f += `<text x="34" y="${fy}" font-size="10.2" fill="#475569">图例：→/← 端面攻丝  ⊗ 口哨孔  ◎ 沉头贯穿孔(长螺丝)  ○ 工艺通孔(短螺丝+弹扣)  多面件按 A/B/C/D 展开</text>`;
    const rightNote = totalPages > 1
      ? `正=距左端 负=距右端  |  第 ${pageNum}/${totalPages} 页`
      : '正=距左端 负=距右端';
    f += `<text x="${PAGE_W - 34}" y="${fy}" text-anchor="end" font-size="10.2" fill="#64748b">${esc(rightNote)}</text>`;
    return f;
  };

  // --- Page 1 ---
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}" height="${PAGE_H}" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="${FONT_FAMILY}">`;
  svg += `<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>`;

  // Header
  if (customer) {
    svg += `<text x="34" y="52" dominant-baseline="central" font-size="31" font-weight="800" fill="#0f172a">${esc(customer)}</text>`;
  } else {
    svg += `<text x="34" y="52" dominant-baseline="central" font-size="24" font-weight="700" fill="#94a3b8">未填客户</text>`;
  }
  if (dateStr) {
    svg += `<text x="594" y="52" text-anchor="end" dominant-baseline="central" font-size="${dateStr.length > 6 ? 21 : 25}" font-weight="700" fill="#0f172a">${esc(dateStr)}</text>`;
  }
  svg += `<rect x="618" y="30" width="142" height="44" rx="6" fill="#eff6ff" stroke="#2563eb" stroke-width="1.6"/>`;
  svg += `<text x="689" y="52" text-anchor="middle" dominant-baseline="central" font-size="23" font-weight="800" fill="#1d4ed8">${sets} 套</text>`;
  svg += `<line x1="32" y1="88" x2="${PAGE_W - 32}" y2="88" stroke="#1e293b" stroke-width="1.8"/>`;
  svg += `<line x1="${splitX}" y1="88" x2="${splitX}" y2="${PAGE_H - 52}" stroke="#cbd5e1" stroke-width="1.2"/>`;

  // Left Column: Cut List
  const allHw = [
    ...derivedHw.map((h) => ({ name: h.name, spec: h.spec, expr: h.display_expr, unit: h.unit || '个' })),
    ...extraHw
      .filter((it) => Number(it.total_qty || 0) > 0 || Number(it.per_set_qty || it.qty || 0) > 0)
      .map((it) => ({ name: it.name, spec: it.spec, expr: it.display_expr, unit: it.unit || '个' })),
  ];
  const maxHwY = frameImageDataUrl ? fy - 180 : fy - 30;
  const minHwReserve = allHw.length > 0 ? Math.min(allHw.length, 3) * 21 + 58 : 74;
  const maxCutY = Math.max(220, maxHwY - minHwReserve);

  const cutGroups = buildCutGroupsBySpec(cutSummary, finish, nameOverrides);
  let ly = 116;
  svg += `<text x="34" y="${ly}" font-size="14" font-weight="700" fill="#0f172a">一、型材下料（单位：${unit}）</text>`;
  ly += 10;
  svg += `<line x1="34" y1="${ly}" x2="${splitX - 18}" y2="${ly}" stroke="#94a3b8" stroke-width="1"/>`;
  ly += 18;

  if (cutGroups.length === 0) {
    svg += `<text x="36" y="${ly}" font-size="12" fill="#64748b">无型材数据</text>`;
    ly += 20;
  } else {
    const compactCut = cutSummary.length >= 10 || cutGroups.length >= 3;
    const rowStep = compactCut ? 18 : 21;
    const rowFontSize = compactCut ? 12.5 : 13.5;

    let cutTruncatedCount = 0;
    let totalRenderedCutRows = 0;
    for (let cgIdx = 0; cgIdx < cutGroups.length; cgIdx++) {
      const cg = cutGroups[cgIdx];
      if (ly + 42 > maxCutY) {
        cutTruncatedCount = cutSummary.length - totalRenderedCutRows;
        break;
      }
      if (cgIdx > 0) ly += compactCut ? 8 : 12;
      svg += `<rect x="34" y="${ly - 11}" width="2.5" height="14" fill="#334155"/>`;
      svg += `<text x="41" y="${ly}" font-size="${rowFontSize + 1.5}" font-weight="700" fill="#0f172a">${esc(cg.title)}</text>`;
      svg += `<text x="${splitX - 18}" y="${ly}" text-anchor="end" font-size="10.5" fill="#475569">共 ${cg.totalQty} 根 · ${cg.totalMeters.toFixed(2)} m</text>`;
      ly += 5;
      svg += `<line x1="34" y1="${ly}" x2="${splitX - 18}" y2="${ly}" stroke="#e2e8f0" stroke-width="0.9"/>`;
      ly += rowStep - 2;

      let groupCutStop = false;
      for (const row of cg.rows) {
        if (ly > maxCutY) {
          cutTruncatedCount = cutSummary.length - totalRenderedCutRows;
          groupCutStop = true;
          break;
        }
        svg += `<text x="41" y="${ly}" font-size="${rowFontSize}" font-weight="600" fill="#0f172a">${esc(fmtLength(row.length_mm, unit))} = ${esc(row.display_expr)}</text>`;
        ly += rowStep;
        totalRenderedCutRows += 1;
      }
      if (groupCutStop) break;
    }

    if (cutTruncatedCount > 0) {
      svg += `<text x="41" y="${ly}" font-size="11" font-weight="600" fill="#64748b">…… 其余 ${cutTruncatedCount} 项规格已省略</text>`;
      ly += 16;
    }

    let grandQty = 0;
    let grandMeters = 0;
    for (const cg of cutGroups) {
      grandQty += cg.totalQty;
      grandMeters += cg.totalMeters;
    }
    ly += 2;
    svg += `<line x1="34" y1="${ly}" x2="${splitX - 18}" y2="${ly}" stroke="#cbd5e1" stroke-width="0.9"/>`;
    ly += 17;
    svg += `<text x="41" y="${ly}" font-size="11.5" font-weight="700" fill="#0f172a">合计${sets > 1 ? `（${sets}套）` : ''}</text>`;
    svg += `<text x="${splitX - 18}" y="${ly}" text-anchor="end" font-size="11.5" font-weight="800" fill="#1d4ed8">${grandQty} 根 / ${grandMeters.toFixed(2)} m</text>`;
    ly += 8;
  }

  // Left Column: Hardware BOM
  ly += 18;
  svg += `<text x="34" y="${ly}" font-size="14" font-weight="700" fill="#0f172a">二、五金与配件清单</text>`;
  ly += 10;
  svg += `<line x1="34" y1="${ly}" x2="${splitX - 18}" y2="${ly}" stroke="#94a3b8" stroke-width="1"/>`;
  ly += 22;

  if (allHw.length === 0) {
    svg += `<text x="36" y="${ly}" font-size="12" fill="#64748b">暂无配件记录</text>`;
    ly += 20;
  } else {
    for (let hi = 0; hi < allHw.length; hi++) {
      const h = allHw[hi];
      const hasMoreAfter = hi < allHw.length - 1;
      if (ly > maxHwY || (hasMoreAfter && ly + 21 > maxHwY)) {
        const restCount = allHw.length - hi;
        svg += `<text x="36" y="${ly}" font-size="11.5" font-weight="600" fill="#64748b">…… 其余 ${restCount} 项请见订单与配件清单</text>`;
        ly += 18;
        break;
      }
      const label = h.spec ? `${h.name}(${h.spec})` : h.name;
      svg += `<text x="36" y="${ly}" font-size="12.5" fill="#1e293b">${esc(label)}</text>`;
      svg += `<text x="${splitX - 18}" y="${ly}" text-anchor="end" font-size="12.5" font-weight="700" fill="#0f172a">${esc(h.expr)} ${esc(h.unit)}</text>`;
      ly += 21;
    }
  }

  // Bottom-left embedded clean 3D frame snapshot
  if (frameImageDataUrl) {
    const imgTop = ly + 10;
    const imgBottom = fy - 24;
    const availH = imgBottom - imgTop;
    const availW = splitX - 52;
    if (availH >= 110 && availW >= 120) {
      const boxH = Math.min(availH, 320);
      const boxY = imgBottom - boxH;
      svg += `<image href="${esc(frameImageDataUrl)}" x="34" y="${boxY}" width="${availW}" height="${boxH}" preserveAspectRatio="xMidYMid meet"/>`;
    }
  }

  // Right Column: Machining Diagrams (exact dynamic vertical placement)
  let ry = 116;
  svg += `<text x="${rx}" y="${ry}" font-size="14" font-weight="700" fill="#0f172a">三、加工简图（仅列有加工件号，单位：${unit} / 孔距 mm）</text>`;
  ry += 10;
  svg += `<line x1="${rx}" y1="${ry}" x2="${PAGE_W - 32}" y2="${ry}" stroke="#94a3b8" stroke-width="1"/>`;
  ry = rightTop;

  if (p1Items.length === 0) {
    svg += `<text x="${rx}" y="${ry + 20}" font-size="12.5" fill="#64748b">当前暂无已标注加工件号，请先在 3D 视图中标注工艺。</text>`;
  } else {
    p1Items.forEach((it, idx) => {
      const rendered = renderPartDiagramSvg(it.grp, rx, ry, rw, unit, p1Compact, isMixedTypes, nameOverrides);
      svg += rendered.svg;
      ry += it.h;
      if (idx < p1Items.length - 1) {
        svg += `<line x1="${rx}" y1="${(ry - sepGap / 2).toFixed(1)}" x2="${PAGE_W - 32}" y2="${(ry - sepGap / 2).toFixed(1)}" stroke="#e2e8f0" stroke-width="1"/>`;
      }
    });
  }

  svg += renderFooter(1);
  svg += `</svg>`;

  const pages = [svg];

  // --- Continuation Pages (2..N): Exact height-packed two-column diagrams ---
  contPages.forEach((cols, pIdx) => {
    const pageNum = pIdx + 2;
    let psvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}" height="${PAGE_H}" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="${FONT_FAMILY}">`;
    psvg += `<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>`;

    const custText = customer || '未填客户';
    psvg += `<text x="34" y="46" dominant-baseline="central" font-size="22" font-weight="800" fill="#0f172a">${esc(custText)}</text>`;
    if (dateStr) {
      psvg += `<text x="610" y="46" text-anchor="end" dominant-baseline="central" font-size="18" font-weight="700" fill="#334155">${esc(dateStr)}</text>`;
    }
    psvg += `<text x="${PAGE_W - 34}" y="46" text-anchor="end" dominant-baseline="central" font-size="14" font-weight="700" fill="#1d4ed8">续页 ${pageNum}/${totalPages}</text>`;
    psvg += `<line x1="32" y1="70" x2="${PAGE_W - 32}" y2="70" stroke="#1e293b" stroke-width="1.6"/>`;
    psvg += `<line x1="${midX}" y1="84" x2="${midX}" y2="${fy - 22}" stroke="#e2e8f0" stroke-width="1"/>`;

    cols.forEach((colItems, cIdx) => {
      const gx = cIdx === 0 ? 34 : midX + 16;
      let gy = contTop;
      colItems.forEach((it, i) => {
        const rendered = renderPartDiagramSvg(it.grp, gx, gy, colW, unit, true, isMixedTypes, nameOverrides);
        psvg += rendered.svg;
        gy += it.h;
        if (i < colItems.length - 1) {
          psvg += `<line x1="${gx}" y1="${(gy - 6).toFixed(1)}" x2="${gx + colW}" y2="${(gy - 6).toFixed(1)}" stroke="#e2e8f0" stroke-width="1"/>`;
        }
      });
    });

    psvg += renderFooter(pageNum);
    psvg += `</svg>`;
    pages.push(psvg);
  });

  return pages;
}

/**
 * Export the pure SVG string directly to a crisp 2x/3x PNG download via offscreen canvas.
 */
export async function exportSvgStringToPng(svgString, filename = '开料加工单.png', scale = 2.5) {
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  let canvas = null;
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('SVG 渲染到图片失败'));
      img.src = url;
    });
    canvas = document.createElement('canvas');
    canvas.width = Math.round(PAGE_W * scale);
    canvas.height = Math.round(PAGE_H * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const outBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (outBlob) {
      const pngUrl = URL.createObjectURL(outBlob);
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(pngUrl), 1200);
    }
  } finally {
    URL.revokeObjectURL(url);
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
