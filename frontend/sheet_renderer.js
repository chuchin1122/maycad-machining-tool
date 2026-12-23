/**
 * Single self-contained pure-vector A4 SVG renderer for the one-page
 * workshop cut-list & machining sheet (794 x 1123 logical px, zero foreignObject).
 */

const PAGE_W = 794;
const PAGE_H = 1123;
const FONT_FAMILY = "'Microsoft YaHei', 'SimHei', 'PingFang SC', sans-serif";

import { getProfileDisplaySpec } from './core/compiler.js';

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
    return Number.isInteger(r) ? `${r}mm` : `${r}mm`;
  }
  const cm = Math.round((val / 10) * 100) / 100;
  return Number.isInteger(cm) ? `${cm}` : `${cm}`;
}

function fmtHoleDist(sf, lengthMm) {
  const off = Number(sf.offset_mm || 0);
  const half = Number(lengthMm || 0) / 2;
  const distLeft = Math.round(off * 10) / 10;
  const distRight = Math.round((lengthMm - off) * 10) / 10;
  if (distLeft <= half) {
    return Number.isInteger(distLeft) ? `${distLeft}mm` : `${distLeft}mm`;
  }
  return Number.isInteger(distRight) ? `-${distRight}mm` : `-${distRight}mm`;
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
    // Unified title for both single-profile and mixed sheets: always include display spec + surface finish
    grp.title = colorSuffix ? `${grp.series} ${colorSuffix}` : grp.series;
  }
  groups.sort((a, b) => a.series.localeCompare(b.series));
  return groups;
}

function shortSeries(profileType) {
  const s = String(profileType || '');
  const m = s.match(/(4040|3030|2020)/);
  return m ? m[1] : s;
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

function getFeatureSlotInfo(grp, sf) {
  const w = Number(grp?.section_w || 0);
  const h = Number(grp?.section_h || 0);
  const crossDim = (sf.face === 'A' || sf.face === 'C') ? h : w;
  const base = getBaseModule(w, h);
  const slotCount = (base > 0 && crossDim > 0) ? Math.max(1, Math.round(crossDim / base)) : 1;
  return { crossDim, slotCount };
}

function mergeDimEntries(rawEntries) {
  const sorted = [...rawEntries].sort((a, b) => a.offsetMm - b.offsetMm);
  const merged = [];
  for (const item of sorted) {
    const prev = merged.find(
      (g) => g.color === item.color && Math.abs(g.offsetMm - item.offsetMm) <= 1.0
    );
    if (prev) {
      prev.count += 1;
    } else {
      merged.push({ ...item, count: 1 });
    }
  }
  return merged;
}

function renderPartDiagramSvg(grp, x, y, width, unit, compact = false, showSeriesTag = false, profileNameOverrides = {}) {
  const lenText = fmtLength(grp.length_mm, unit);
  const seriesPrefix = showSeriesTag ? `[${getProfileDisplaySpec(grp, profileNameOverrides)}] ` : '';
  const titleText = `${seriesPrefix}${lenText} = ${grp.display_expr}`;

  const ef = grp.end_features || {};
  const startTaps = ef.start || [];
  const endTaps = ef.end || [];
  const hasStartTap = startTaps.length > 0;
  const hasEndTap = endTaps.length > 0;
  const sideFeatures = grp.side_features || [];

  const whistleFeats = sideFeatures.filter((sf) => sf.op_type === 'whistle_hole');
  const csFeats = sideFeatures.filter((sf) => sf.op_type === 'countersunk_through');
  const thruFeats = sideFeatures.filter((sf) => sf.op_type === 'through_hole');

  const secW = Number(grp.section_w || 0);
  const secH = Number(grp.section_h || 0);
  const baseMod = getBaseModule(secW, secH);
  const majorDim = Math.max(secW, secH);
  const profileSlotCount = (baseMod > 0 && majorDim > 0) ? Math.max(1, Math.round(majorDim / baseMod)) : 1;

  const barX = x + 36;
  const barW = Math.max(160, width - 72);
  const barY = y + (compact ? 37 : 44);
  const hasCs = csFeats.length > 0;
  const trackFeats = hasCs ? csFeats : thruFeats;
  // Always show multi-slot tracks for multi-slot profiles even when only end_tap / whistle_hole exists
  const maxSlots = Math.min(
    4,
    Math.max(profileSlotCount, ...trackFeats.map((sf) => getFeatureSlotInfo(grp, sf).slotCount))
  );
  const baseBarH = compact ? 18 : 22;
  const barH = maxSlots >= 2 ? baseBarH + (maxSlots - 1) * 10 : baseBarH;
  const lengthMm = Math.max(1, Number(grp.length_mm || 1));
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
    // Forward pass: push overlapping neighbors right
    for (let i = 1; i < xs.length; i++) {
      if (xs[i] - xs[i - 1] < minGap) xs[i] = xs[i - 1] + minGap;
    }
    // Backward pass: pull back if rightmost exceeds maxX
    if (xs[xs.length - 1] > maxX) {
      xs[xs.length - 1] = maxX;
      for (let i = xs.length - 1; i > 0; i--) {
        if (xs[i] - xs[i - 1] < minGap) xs[i - 1] = xs[i] - minGap;
      }
    }
    for (let i = 0; i < sortedEntries.length; i++) {
      const clamped = Math.max(minX, Math.min(maxX, xs[i]));
      relaxedXMap.set(sortedEntries[i][0], clamped);
    }
  }
  const mapX = (offsetMm) => {
    const num = Number(offsetMm || 0);
    const key = num.toFixed(2);
    if (relaxedXMap.has(key)) return relaxedXMap.get(key);
    const ratio = Math.max(0.04, Math.min(0.96, num / lengthMm));
    return Math.max(minX, Math.min(maxX, barX + ratio * barW));
  };
  const mapSlotY = (sf) => {
    const { crossDim, slotCount } = getFeatureSlotInfo(grp, sf);
    if (slotCount < 2 || crossDim <= 0) return barY + barH / 2;
    const ratioY = Math.max(0.18, Math.min(0.82, 0.5 - Number(sf.cross_offset_mm || 0) / crossDim));
    return barY + ratioY * barH;
  };
  const mapEndTapY = (tap) => {
    if (maxSlots < 2 || majorDim <= 0) return barY + barH / 2;
    const cross = tap.cross_offset_mm !== undefined
      ? Number(tap.cross_offset_mm)
      : (secH >= secW ? Number(tap.slot_v_mm || 0) : Number(tap.slot_u_mm || 0));
    const ratioY = Math.max(0.18, Math.min(0.82, 0.5 - cross / majorDim));
    return barY + ratioY * barH;
  };

  // Collect inline process tags to show on the title row (prevents directional confusion & overlap)
  const titleTags = [];
  const totalTaps = startTaps.length + endTaps.length;
  if (hasStartTap && hasEndTap) {
    if (totalTaps === 2) {
      titleTags.push({ text: '两头攻丝', color: '#1d4ed8', weight: '600' });
    } else {
      titleTags.push({ text: `两头攻丝(左×${startTaps.length}/右×${endTaps.length})`, color: '#1d4ed8', weight: '600' });
    }
  } else if (hasStartTap || hasEndTap) {
    titleTags.push({
      text: totalTaps > 1 ? `单端攻丝(×${totalTaps})` : '单端攻丝',
      color: '#1d4ed8',
      weight: '600',
    });
  }

  // Group whistle holes by exact (offset, slot-cross) so multi-slot singles aren't misread as paired
  const whistleGroups = new Map();
  if (whistleFeats.length > 0) {
    for (const sf of whistleFeats) {
      const slotCross = secH >= secW
        ? Number(sf.slot_v_mm ?? sf.cross_offset_mm ?? 0)
        : Number(sf.slot_u_mm ?? sf.cross_offset_mm ?? 0);
      const key = `${Number(sf.offset_mm).toFixed(1)}|${slotCross.toFixed(1)}`;
      const { slotCount: slotCountOnFace } = getFeatureSlotInfo(grp, sf);
      if (!whistleGroups.has(key)) {
        whistleGroups.set(key, { offset: Number(sf.offset_mm), slotCross, slotCountOnFace, count: 0, faces: [] });
      }
      const wg = whistleGroups.get(key);
      wg.slotCountOnFace = Math.max(wg.slotCountOnFace, slotCountOnFace);
      wg.count += 1;
      wg.faces.push(sf.face);
    }
    let singleSlots = 0;
    let pairedSlots = 0;
    for (const wg of whistleGroups.values()) {
      if (wg.count >= 2) pairedSlots += 1;
      else singleSlots += 1;
    }
    let whistleText = '';
    if (pairedSlots > 0 && singleSlots === 0) {
      whistleText = pairedSlots > 1 ? `正反口哨×${pairedSlots}` : '正反口哨';
    } else if (singleSlots > 0 && pairedSlots === 0) {
      whistleText = singleSlots > 1 ? `单面口哨×${singleSlots}` : '单面口哨';
    } else {
      whistleText = `口哨孔(共${whistleFeats.length}孔)`;
    }
    titleTags.push({ text: whistleText, color: '#15803d', weight: '600' });
  }

  let s = '';
  // Vector circle badge strictly aligned with part title + inline process tags
  const badgeR = compact ? 9.5 : 11;
  const badgeCx = x + badgeR;
  const badgeCy = y + badgeR;
  s += `<circle cx="${badgeCx}" cy="${badgeCy}" r="${badgeR}" fill="#1e293b"/>`;
  s += `<text x="${badgeCx}" y="${badgeCy}" text-anchor="middle" dominant-baseline="central" font-size="${compact ? 11.5 : 13.5}" font-weight="700" fill="#ffffff">${esc(grp.group_index)}</text>`;
  const tagsSvg = titleTags.length
    ? titleTags.map((tg, i) => (
        i === 0
          ? `<tspan dx="12" font-size="${compact ? 10.5 : 11.5}" font-weight="${tg.weight}" fill="${tg.color}">${esc(tg.text)}</tspan>`
          : `<tspan dx="5" font-size="${compact ? 10.5 : 11.5}" font-weight="500" fill="#94a3b8">·</tspan><tspan dx="5" font-size="${compact ? 10.5 : 11.5}" font-weight="${tg.weight}" fill="${tg.color}">${esc(tg.text)}</tspan>`
      )).join('')
    : '';
  s += `<text x="${x + badgeR * 2 + 9}" y="${badgeCy}" dominant-baseline="central" font-size="${compact ? 13.5 : 15.5}" font-weight="700" fill="#0f172a">${esc(titleText)}${tagsSvg}</text>`;

  // Profile bar rectangle + subtle dashed slot track centerlines for multi-slot profiles
  s += `<rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" fill="#f8fafc" stroke="#1e293b" stroke-width="1.6" rx="1"/>`;
  if (maxSlots >= 2) {
    for (let i = 0; i < maxSlots; i++) {
      const sy = barY + ((i + 0.5) / maxSlots) * barH;
      s += `<line x1="${barX + 2}" y1="${sy}" x2="${barX + barW - 2}" y2="${sy}" stroke="#cbd5e1" stroke-width="0.9" stroke-dasharray="3,2"/>`;
    }
  }

  // End tap arrows stratified by exact slot Y coordinate (1 arrow per tapped slot)
  for (const tap of startTaps) {
    const ax1 = barX - 24;
    const ax2 = barX - 5;
    const ay = mapEndTapY(tap);
    s += `<line x1="${ax1}" y1="${ay}" x2="${ax2}" y2="${ay}" stroke="#1d4ed8" stroke-width="1.9"/>`;
    s += `<polygon points="${ax2},${ay} ${ax2 - 6},${ay - 3.6} ${ax2 - 6},${ay + 3.6}" fill="#1d4ed8"/>`;
  }
  for (const tap of endTaps) {
    const ax1 = barX + barW + 24;
    const ax2 = barX + barW + 5;
    const ay = mapEndTapY(tap);
    s += `<line x1="${ax1}" y1="${ay}" x2="${ax2}" y2="${ay}" stroke="#1d4ed8" stroke-width="1.9"/>`;
    s += `<polygon points="${ax2},${ay} ${ax2 + 6},${ay - 3.6} ${ax2 + 6},${ay + 3.6}" fill="#1d4ed8"/>`;
  }

  // Whistle holes (⊗):
  // - Case A (multi-slot wide face, slotCountOnFace >= 2): draw inside bar on dashed slot track line
  //   (double ring when front+back paired, zero horizontal side-by-side clutter).
  // - Case B (narrow / square face, slotCountOnFace === 1): draw outside top/bottom edges.
  if (whistleGroups.size > 0) {
    const drawCrossCircle = (cx, cy, isPairedDouble = false, r = 5.4) => {
      if (isPairedDouble) {
        s += `<circle cx="${cx}" cy="${cy}" r="${(r + 2.2).toFixed(1)}" fill="none" stroke="#15803d" stroke-width="1.0" opacity="0.8"/>`;
      }
      s += `<circle cx="${cx}" cy="${cy}" r="${r.toFixed(1)}" fill="#ffffff" stroke="#15803d" stroke-width="${isPairedDouble ? '1.7' : '1.5'}"/>`;
      const cr = r * 0.66;
      s += `<line x1="${(cx - cr).toFixed(1)}" y1="${(cy - cr).toFixed(1)}" x2="${(cx + cr).toFixed(1)}" y2="${(cy + cr).toFixed(1)}" stroke="#15803d" stroke-width="1.3"/>`;
      s += `<line x1="${(cx + cr).toFixed(1)}" y1="${(cy - cr).toFixed(1)}" x2="${(cx - cr).toFixed(1)}" y2="${(cy + cr).toFixed(1)}" stroke="#15803d" stroke-width="1.3"/>`;
    };

    for (const wg of whistleGroups.values()) {
      const cx = mapX(wg.offset);
      if (wg.slotCountOnFace >= 2 && majorDim > 0) {
        // Case A: wide multi-slot face -> inside bar on exact slot track Y coordinate
        const ratioY = Math.max(0.18, Math.min(0.82, 0.5 - wg.slotCross / majorDim));
        const cy = barY + ratioY * barH;
        drawCrossCircle(cx, cy, wg.count >= 2, 4.8);
      } else {
        // Case B: narrow / square face -> outside top/bottom edges
        if (wg.count >= 2) {
          drawCrossCircle(cx, barY - 9, false, 5.8);
          drawCrossCircle(cx, barY + barH + 9, false, 5.8);
        } else {
          drawCrossCircle(cx, wg.slotCross < -0.5 ? barY + barH + 9 : barY - 9, false, 5.8);
        }
      }
    }
  }

  // Main face countersunk holes (◎) stratified by slot track + deduplicated dimension leaders
  const rawDimEntries = [];
  for (const sf of csFeats) {
    const cx = mapX(sf.offset_mm);
    const cy = mapSlotY(sf);
    const rOuter = maxSlots >= 2 ? 5.2 : 6.5;
    const rInner = maxSlots >= 2 ? 2.2 : 2.8;
    s += `<circle cx="${cx}" cy="${cy}" r="${rOuter}" fill="#ffffff" stroke="#1d4ed8" stroke-width="1.5"/>`;
    s += `<circle cx="${cx}" cy="${cy}" r="${rInner}" fill="#1d4ed8"/>`;
    rawDimEntries.push({ offsetMm: Number(sf.offset_mm), cx, label: fmtHoleDist(sf, lengthMm), color: '#1e293b' });
  }

  // Through-holes (○): inside bar on slot lines when standalone, or stacked above bar when orthogonal to ◎
  const thruTopCountByOffset = new Map();
  for (const sf of thruFeats) {
    const cx = mapX(sf.offset_mm);
    if (!hasCs) {
      const cy = mapSlotY(sf);
      s += `<circle cx="${cx}" cy="${cy}" r="${maxSlots >= 2 ? 4.2 : 4.6}" fill="#ffffff" stroke="#c2410c" stroke-width="1.5"/>`;
      rawDimEntries.push({ offsetMm: Number(sf.offset_mm), cx, label: fmtHoleDist(sf, lengthMm), color: '#c2410c' });
    } else {
      const offKey = Number(sf.offset_mm).toFixed(1);
      const stackIdx = thruTopCountByOffset.get(offKey) || 0;
      thruTopCountByOffset.set(offKey, stackIdx + 1);
      const cy = barY - 8 - stackIdx * 9;
      s += `<circle cx="${cx}" cy="${cy}" r="4" fill="#ffffff" stroke="#c2410c" stroke-width="1.5"/>`;
    }
  }

  // Merge duplicate offsets (e.g. two slots at 500mm -> single leader "500mm ×2")
  const drawnDimOffsets = mergeDimEntries(rawDimEntries).sort((a, b) => a.cx - b.cx);
  let lastLabelX = -999;
  for (const dim of drawnDimOffsets) {
    const stagger = dim.cx - lastLabelX < 46 ? 12 : 0;
    const ly = barY + barH + 18 + stagger;
    lastLabelX = dim.cx;
    const text = dim.count > 1 ? `${dim.label} ×${dim.count}` : dim.label;
    s += `<line x1="${dim.cx}" y1="${barY + barH}" x2="${dim.cx}" y2="${ly - 9}" stroke="#64748b" stroke-width="1" stroke-dasharray="2.5,2.5"/>`;
    s += `<text x="${dim.cx}" y="${ly}" text-anchor="middle" font-size="10.5" font-weight="600" fill="${dim.color}">${esc(text)}</text>`;
  }

  return s;
}

/**
 * Render one or more self-contained A4 SVG pages:
 * - <= 7 groups: standard single page
 * - 8..9 groups: compact single page (still fits cleanly above footer)
 * - >= 10 groups: automatic multi-page continuation (2-column diagrams from page 2+)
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
  const rightAvail = fy - 24 - rightTop;

  // Determine how many groups fit on Page 1
  const isCompactP1 = machGroups.length >= 8 && machGroups.length <= 9;
  const p1SlotH = machGroups.length === 0
    ? 120
    : isCompactP1
    ? Math.floor(rightAvail / machGroups.length)
    : machGroups.length <= 7
    ? Math.min(122, Math.max(116, Math.floor(rightAvail / machGroups.length)))
    : 100; // Multi-page: comfortable 9 items on page 1

  const p1Capacity = machGroups.length <= 9 ? machGroups.length : Math.max(1, Math.floor(rightAvail / p1SlotH));
  const p1Groups = machGroups.slice(0, p1Capacity);
  const remaining = machGroups.slice(p1Capacity);

  // Split remaining groups into continuation pages (2 columns × 8 rows = 16 per page)
  const contPerCol = 8;
  const contPerPage = contPerCol * 2;
  const contPages = [];
  for (let i = 0; i < remaining.length; i += contPerPage) {
    contPages.push(remaining.slice(i, i + contPerPage));
  }
  const totalPages = 1 + contPages.length;

  const renderFooter = (pageNum) => {
    let f = `<line x1="32" y1="${fy - 14}" x2="${PAGE_W - 32}" y2="${fy - 14}" stroke="#cbd5e1" stroke-width="1"/>`;
    f += `<text x="34" y="${fy}" font-size="10.5" fill="#475569">图例：→/← 端面攻丝   ⊗ 正反双面口哨孔   ◎ 沉头贯穿孔(长螺丝)   o 正交面通孔(短螺丝+弹扣)</text>`;
    const rightNote = totalPages > 1
      ? `孔距为距最近端距离，负号表示距右端  |  第 ${pageNum}/${totalPages} 页`
      : '孔距为距最近端距离，负号表示距右端';
    f += `<text x="${PAGE_W - 34}" y="${fy}" text-anchor="end" font-size="10.5" fill="#64748b">${esc(rightNote)}</text>`;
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

  // Left Column: Cut List (strictly grouped by profile_type, clean left-aligned headers)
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

    cutGroups.forEach((cg, cgIdx) => {
      if (cgIdx > 0) ly += compactCut ? 8 : 12;
      // Clean left-aligned subtitle with subtle 2px left accent bar + right-aligned subtotal
      svg += `<rect x="34" y="${ly - 11}" width="2.5" height="14" fill="#334155"/>`;
      svg += `<text x="41" y="${ly}" font-size="${rowFontSize + 1.5}" font-weight="700" fill="#0f172a">${esc(cg.title)}</text>`;
      svg += `<text x="${splitX - 18}" y="${ly}" text-anchor="end" font-size="10.5" fill="#475569">共 ${cg.totalQty} 根 · ${cg.totalMeters.toFixed(2)} m</text>`;
      ly += 5;
      svg += `<line x1="34" y1="${ly}" x2="${splitX - 18}" y2="${ly}" stroke="#e2e8f0" stroke-width="0.9"/>`;
      ly += rowStep - 2;

      for (const row of cg.rows) {
        // No redundant [4040] / [PROF40-4080L] prefix inside each group!
        svg += `<text x="41" y="${ly}" font-size="${rowFontSize}" font-weight="600" fill="#0f172a">${esc(fmtLength(row.length_mm, unit))} = ${esc(row.display_expr)}</text>`;
        ly += rowStep;
      }
    });

    // Clean single-row grand total (no duplicate per-spec card)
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

  const allHw = [
    ...derivedHw.map((h) => ({ name: h.name, spec: h.spec, expr: h.display_expr, unit: h.unit || '个' })),
    ...extraHw
      .filter((it) => Number(it.total_qty || 0) > 0 || Number(it.per_set_qty || it.qty || 0) > 0)
      .map((it) => ({ name: it.name, spec: it.spec, expr: it.display_expr, unit: it.unit || '个' })),
  ];
  const maxHwY = frameImageDataUrl ? fy - 180 : fy - 30;
  if (allHw.length === 0) {
    svg += `<text x="36" y="${ly}" font-size="12" fill="#64748b">暂无配件记录</text>`;
    ly += 20;
  } else {
    for (const h of allHw) {
      if (ly > maxHwY) break;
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

  // Right Column: Machining Diagrams
  let ry = 116;
  svg += `<text x="${rx}" y="${ry}" font-size="14" font-weight="700" fill="#0f172a">三、加工简图（仅列有加工件号，单位：${unit} / 孔距 mm）</text>`;
  ry += 10;
  svg += `<line x1="${rx}" y1="${ry}" x2="${PAGE_W - 32}" y2="${ry}" stroke="#94a3b8" stroke-width="1"/>`;
  ry += 16;

  if (p1Groups.length === 0) {
    svg += `<text x="${rx}" y="${ry + 20}" font-size="12.5" fill="#64748b">当前暂无已标注加工件号，请先在 3D 视图中标注工艺。</text>`;
  } else {
    for (const grp of p1Groups) {
      svg += renderPartDiagramSvg(grp, rx, ry, rw, unit, isCompactP1, isMixedTypes, nameOverrides);
      ry += p1SlotH;
      svg += `<line x1="${rx}" y1="${ry - (isCompactP1 ? 8 : 12)}" x2="${PAGE_W - 32}" y2="${ry - (isCompactP1 ? 8 : 12)}" stroke="#e2e8f0" stroke-width="1"/>`;
    }
  }

  svg += renderFooter(1);
  svg += `</svg>`;

  const pages = [svg];

  // --- Continuation Pages (2..N): Two-column diagrams ---
  contPages.forEach((pageGroups, pIdx) => {
    const pageNum = pIdx + 2;
    let psvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}" height="${PAGE_H}" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="${FONT_FAMILY}">`;
    psvg += `<rect x="0" y="0" width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>`;

    // Concise continuation header
    const custText = customer || '未填客户';
    psvg += `<text x="34" y="46" dominant-baseline="central" font-size="22" font-weight="800" fill="#0f172a">${esc(custText)}</text>`;
    if (dateStr) {
      psvg += `<text x="610" y="46" text-anchor="end" dominant-baseline="central" font-size="18" font-weight="700" fill="#334155">${esc(dateStr)}</text>`;
    }
    psvg += `<text x="${PAGE_W - 34}" y="46" text-anchor="end" dominant-baseline="central" font-size="14" font-weight="700" fill="#1d4ed8">续页 ${pageNum}/${totalPages}</text>`;
    psvg += `<line x1="32" y1="70" x2="${PAGE_W - 32}" y2="70" stroke="#1e293b" stroke-width="1.6"/>`;

    const midX = PAGE_W / 2;
    psvg += `<line x1="${midX}" y1="84" x2="${midX}" y2="${fy - 22}" stroke="#e2e8f0" stroke-width="1"/>`;

    const colW = midX - 48;
    const slotH = 114;
    pageGroups.forEach((grp, idx) => {
      const col = idx < contPerCol ? 0 : 1;
      const row = col === 0 ? idx : idx - contPerCol;
      const gx = col === 0 ? 34 : midX + 16;
      const gy = 88 + row * slotH;
      psvg += renderPartDiagramSvg(grp, gx, gy, colW, unit, true, isMixedTypes, nameOverrides);
      psvg += `<line x1="${gx}" y1="${gy + slotH - 12}" x2="${gx + colW}" y2="${gy + slotH - 12}" stroke="#e2e8f0" stroke-width="1"/>`;
    });

    psvg += renderFooter(pageNum);
    psvg += `</svg>`;
    pages.push(psvg);
  });

  return pages;
}

export function buildSheetSvgString(compiled, boundsMm, unit = 'cm', frameImageDataUrl = '') {
  return buildSheetSvgPages(compiled, boundsMm, unit, frameImageDataUrl)[0];
}

/**
 * Export the pure SVG string directly to a crisp 2x/3x PNG download via offscreen canvas.
 */
export async function exportSvgStringToPng(svgString, filename = '开料加工单.png', scale = 2.5) {
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('SVG 渲染到图片失败'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(PAGE_W * scale);
    canvas.height = Math.round(PAGE_H * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = pngUrl;
    a.download = filename;
    a.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}
