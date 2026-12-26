/**
 * Minimalist IKEA-style multi-page A4 vertical SVG renderer for aluminum extrusion
 * frame assembly manual (strictly NO hardware quantity tables, NO customer/date/order metadata).
 * 100% self-contained pure vector SVG + offscreen 3D frame snapshots + offline vector QR codes.
 */

import {
  GUIDE_PROCESS_META,
  GUIDE_PROCESS_ORDER,
  buildGuideUrl,
  renderQrSvgGroup,
} from './core/qrcode_svg.js';

const PAGE_W = 794;
const PAGE_H = 1123;
const FONT_STACK = "'Noto Sans SC', 'Microsoft YaHei', 'PingFang SC', 'SimHei', sans-serif";

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPartBadgeSvg(cx, cy, num, r = 9.5, strokeColor = '#1e3a8a', fillColor = '#ffffff', textColor = '#0f172a') {
  return (
    `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fillColor}" stroke="${strokeColor}" stroke-width="1.6"/>` +
    `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" dominant-baseline="central" ` +
    `font-size="${num >= 10 ? 10 : 11.5}" font-weight="800" fill="${textColor}">${esc(num)}</text>`
  );
}

/**
 * Render a rounded-square high-contrast process code badge (B&W print friendly & clickable).
 */
function renderProcessBadgeSvg(cx, cy, code, opts = {}) {
  const meta = GUIDE_PROCESS_META[code] || GUIDE_PROCESS_META.A;
  const h = opts.height || 18;
  const w = opts.width || (code.length >= 2 ? 26 : 20);
  const rx = opts.rx || 4.5;
  const fontSize = opts.fontSize || (code.length >= 2 ? 10 : 10.5);
  const x = cx - w / 2;
  const y = cy - h / 2;
  const interactive = opts.interactive !== false;
  const openTag = interactive
    ? `<g class="manual-guide-trigger" data-guide-code="${esc(meta.code)}" style="cursor:pointer">`
    : '<g>';
  return (
    openTag +
    `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w}" height="${h}" rx="${rx}" ` +
    `fill="${meta.bg}" stroke="${meta.border}" stroke-width="1.8"/>` +
    `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" dominant-baseline="central" ` +
    `font-size="${fontSize}" font-weight="800" fill="${meta.textColor}">${esc(meta.code)}</text>` +
    `</g>`
  );
}

/**
 * Sanitize internal constraint_notes for customer-facing assembly manual:
 * - Strip internal joint IDs (J_xx_...) and profile IDs (#12)
 * - Keep actionable instructions and process codes (A / B / C1 / C2)
 * - Deduplicate identical sanitized strings
 */
function sanitizeConstraintNoteForCustomer(raw, partIndex = null) {
  let s = String(raw ?? '').trim();
  if (!s) return '';

  const fmtPart = (pid) => {
    const info = partIndex?.byProfileId?.get(String(pid));
    return info ? `件号${info.part_no}` : '相邻型材';
  };

  // Rule 1: same-cavity orthogonal interference
  if (s.includes('同腔体正交穿插')) {
    return '正交穿插：请先装短螺丝(B)，再装长螺丝(A)';
  }
  // Rule 3: whistle preload nut slot blocked
  if (s.includes('预埋螺母槽口封死')) {
    const sysMatch = s.match(/（(\d+系[^）]*)）/);
    const sysTxt = sysMatch ? `（${sysMatch[1]}）` : '';
    return `槽口预埋${sysTxt}：两端封堵前需先装入预埋螺母(C)`;
  }
  // Rule 2b: whistle top-screw wrench clearance
  if (s.includes('口哨顶丝扳手通道遮挡')) {
    const m = s.match(/型材\s*#(\w+)/);
    const tgt = m ? fmtPart(m[1]) : '后续型材';
    return `扳手通道：先锁紧口哨顶丝(C)，再装${tgt}`;
  }
  // Rule 2a: regular screw wrench clearance
  if (s.includes('扳手通道遮挡')) {
    const m = s.match(/型材\s*#(\w+)/);
    const tgt = m ? fmtPart(m[1]) : '后续型材';
    return `扳手通道：先锁紧本步螺丝，再装${tgt}`;
  }
  // Rule 2c: whistle slide-in obstruction
  if (s.includes('挡住口哨连接件')) {
    const m = s.match(/型材\s*#(\w+)/);
    const tgt = m ? fmtPart(m[1]) : '相邻型材';
    return `${tgt}会挡住口哨连接件(C)沿槽滑入`;
  }

  // Fallback scrub: remove any internal J_xx_... IDs, empty parens, and raw #pid
  s = s
    .replace(/[（(]\s*J_\d+_[A-Za-z0-9_]+\s*[)）]/g, '')
    .replace(/\bJ_\d+_[A-Za-z0-9_]+\b/g, '本处')
    .replace(/型材\s*#(\d+)/g, (_, pid) => fmtPart(pid))
    .replace(/#\d+/g, '')
    .replace(/[（(]\s*[)）]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s;
}

function getSanitizedStepNotes(step, partIndex = null) {
  const rawList = Array.isArray(step?.constraint_notes) ? step.constraint_notes : [];
  const seen = new Set();
  const out = [];
  for (const raw of rawList) {
    const clean = sanitizeConstraintNoteForCustomer(raw, partIndex);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 2) break;
  }
  return out;
}

function measureTextUnits(text) {
  let units = 0;
  for (const ch of String(text ?? '')) {
    units += ch.charCodeAt(0) > 127 ? 1.0 : 0.56;
  }
  return units;
}

function truncateTextByUnits(text, maxUnits) {
  const s = String(text ?? '');
  if (measureTextUnits(s) <= maxUnits) return s;
  let cur = '';
  let units = 0;
  const limit = Math.max(2, maxUnits - 1.0);
  for (const ch of s) {
    const u = ch.charCodeAt(0) > 127 ? 1.0 : 0.56;
    if (units + u > limit) break;
    cur += ch;
    units += u;
  }
  return cur + '…';
}

function formatAssembliesSummaryLine(assemblies, maxUnits = 56) {
  if (!Array.isArray(assemblies) || assemblies.length <= 1) return '';
  const prefix = `本工程含 ${assemblies.length} 个独立成品：`;
  let cur = prefix;
  let curUnits = measureTextUnits(prefix);
  const sep = '、';
  const sepUnits = measureTextUnits(sep);
  for (let i = 0; i < assemblies.length; i++) {
    const name = String(assemblies[i]?.assembly_name || assemblies[i]?.assembly_id || `成品 ${i + 1}`).trim();
    const needSep = i > 0 ? sepUnits : 0;
    const u = needSep + measureTextUnits(name);
    const hasMore = i < assemblies.length - 1;
    const reserve = hasMore ? 1.2 : 0;
    if (i > 0 && curUnits + u + reserve > maxUnits) {
      cur += '…';
      break;
    }
    cur += (i > 0 ? sep : '') + name;
    curUnits += u;
  }
  return cur;
}

function wrapTextByWidth(text, maxUnits = 15.5) {
  const noLineStart = /^[，。；：、）】》),.;:!?！？]/;
  const lines = [];
  let cur = '';
  let units = 0;
  for (const ch of String(text || '')) {
    const u = ch.charCodeAt(0) > 127 ? 1.0 : 0.56;
    if (units + u > maxUnits && cur && !noLineStart.test(ch)) {
      lines.push(cur);
      cur = ch;
      units = u;
    } else {
      cur += ch;
      units += u;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Deterministic 2D min-gap relaxation for BOTH circular part badges and rounded-square
 * process badges inside [boxX, boxX + boxW] x [boxY, boxY + boxH] so neither layer overlaps.
 */
function relaxCalloutBadges(partCallouts, processCallouts, boxX, boxY, boxW, boxH) {
  const pad = 16;
  const minX = boxX + pad;
  const maxX = boxX + boxW - pad;
  const minY = boxY + pad;
  const maxY = boxY + boxH - pad;

  const nodes = [];
  for (const c of partCallouts || []) {
    const ax = boxX + Math.max(0.03, Math.min(0.97, c.nx)) * boxW;
    const ay = boxY + Math.max(0.03, Math.min(0.97, c.ny)) * boxH;
    const dx = c.nx < 0.5 ? -18 : 18;
    const dy = c.ny < 0.5 ? -16 : 16;
    nodes.push({
      kind: 'part',
      part_no: c.part_no,
      halfW: 11,
      halfH: 11,
      ax,
      ay,
      x: Math.max(minX, Math.min(maxX, ax + dx)),
      y: Math.max(minY, Math.min(maxY, ay + dy)),
    });
  }

  for (const pc of processCallouts || []) {
    const ax = boxX + Math.max(0.03, Math.min(0.97, pc.nx)) * boxW;
    const ay = boxY + Math.max(0.03, Math.min(0.97, pc.ny)) * boxH;
    const code = GUIDE_PROCESS_META[pc.code] ? pc.code : 'A';
    // Push process badges slightly further opposite center so they read cleanly beside part circles
    const dx = pc.nx < 0.5 ? -26 : 26;
    const dy = pc.ny < 0.5 ? 20 : -20;
    nodes.push({
      kind: 'process',
      code,
      halfW: code.length >= 2 ? 15 : 12,
      halfH: 10.5,
      ax,
      ay,
      x: Math.max(minX, Math.min(maxX, ax + dx)),
      y: Math.max(minY, Math.min(maxY, ay + dy)),
    });
  }

  if (!nodes.length) return [];

  for (let iter = 0; iter < 48; iter++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const reqGap = Math.max(a.halfW + b.halfW, a.halfH + b.halfH) + 3.5;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) {
          dx = 1;
          dy = 0.25;
          d = Math.hypot(dx, dy);
        }
        if (d < reqGap) {
          const push = (reqGap - d) * 0.54;
          const ux = dx / d;
          const uy = dy / d;
          a.x = Math.max(minX, Math.min(maxX, a.x - ux * push));
          a.y = Math.max(minY, Math.min(maxY, a.y - uy * push));
          b.x = Math.max(minX, Math.min(maxX, b.x + ux * push));
          b.y = Math.max(minY, Math.min(maxY, b.y + uy * push));
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  return nodes;
}

function renderPartTableHeader(headY, colX) {
  let s = '';
  s += `<rect x="36" y="${headY}" width="${PAGE_W - 72}" height="28" rx="4" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1"/>`;
  s += `<text x="${colX.no}" y="${headY + 14}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">件号</text>`;
  s += `<text x="${colX.spec}" y="${headY + 14}" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">型材规格</text>`;
  s += `<text x="${colX.len}" y="${headY + 14}" text-anchor="end" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">长度 (mm)</text>`;
  s += `<text x="${colX.qty}" y="${headY + 14}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">总数量</text>`;
  s += `<text x="${colX.mach}" y="${headY + 14}" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">加工特征</text>`;
  return s;
}

function renderPartTableRows(rows, startY, rowH, colX) {
  let s = '';
  let ry = startY;
  rows.forEach((p, idx) => {
    if (idx % 2 === 1) {
      s += `<rect x="36" y="${ry}" width="${PAGE_W - 72}" height="${rowH}" fill="#f8fafc"/>`;
    }
    s += `<line x1="36" y1="${ry + rowH}" x2="${PAGE_W - 36}" y2="${ry + rowH}" stroke="#e2e8f0" stroke-width="0.9"/>`;
    const cy = ry + rowH / 2;
    const badgeR = Math.min(10, Math.max(7.5, rowH * 0.34));
    s += renderPartBadgeSvg(colX.no, cy, p.part_no, badgeR, '#1e293b', '#1e293b', '#ffffff');
    s += `<text x="${colX.spec}" y="${cy}" dominant-baseline="central" font-size="${rowH < 24 ? 10.5 : 12}" font-weight="600" fill="#0f172a">${esc(p.display_spec)}</text>`;
    s += `<text x="${colX.len}" y="${cy}" text-anchor="end" dominant-baseline="central" font-size="${rowH < 24 ? 10.5 : 12}" font-weight="600" fill="#0f172a">${Math.round(p.length_mm)}</text>`;
    s += `<text x="${colX.qty}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="${rowH < 24 ? 10.5 : 12}" font-weight="700" fill="#1d4ed8">${p.total_qty}</text>`;
    s += `<text x="${colX.mach}" y="${cy}" dominant-baseline="central" font-size="${rowH < 24 ? 10 : 11}" fill="${p.machining_summary === '纯下料' ? '#64748b' : '#1e293b'}">${esc(p.machining_summary)}</text>`;
    ry += rowH;
  });
  return s;
}

function renderGuideQrSectionSvg(usedCodes, guideBaseUrl, topY) {
  if (!usedCodes || usedCodes.length === 0) return '';
  const ordered = GUIDE_PROCESS_ORDER.filter((c) => usedCodes.includes(c));
  if (!ordered.length) return '';

  const x0 = 36;
  const totalW = PAGE_W - 72;
  let s = '';
  s += `<line x1="${x0}" y1="${topY}" x2="${PAGE_W - 36}" y2="${topY}" stroke="#cbd5e1" stroke-width="1"/>`;
  s += `<text x="${x0}" y="${topY + 20}" font-size="13.5" font-weight="700" fill="#0f172a">连接工艺扫码指引</text>`;
  s += `<text x="${PAGE_W - 36}" y="${topY + 20}" text-anchor="end" font-size="10.5" fill="#64748b">手机扫码查看对应连接工艺演示 · 预览内点击卡片亦可播放</text>`;

  const cardsTop = topY + 30;
  const cardH = 92;
  const gap = 10;
  const count = ordered.length;
  const cardW = (totalW - gap * (count - 1)) / count;
  const qrSize = count === 4 ? 70 : 76;

  ordered.forEach((code, idx) => {
    const meta = GUIDE_PROCESS_META[code];
    const cx = x0 + idx * (cardW + gap);
    const cy = cardsTop;
    const qrX = cx + 8;
    const qrY = cy + (cardH - qrSize) / 2;
    const url = buildGuideUrl(code, guideBaseUrl);

    s += `<g class="manual-guide-trigger" data-guide-code="${esc(code)}" style="cursor:pointer">`;
    s += `<rect x="${cx.toFixed(1)}" y="${cy}" width="${cardW.toFixed(1)}" height="${cardH}" rx="8" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.2"/>`;
    s += `<rect x="${cx.toFixed(1)}" y="${cy}" width="4" height="${cardH}" rx="2" fill="${meta.color}"/>`;
    s += renderQrSvgGroup(url, qrX, qrY, qrSize, '#0f172a', '#ffffff');

    const tx = qrX + qrSize + (count === 4 ? 7 : 10);
    const badgeW = code.length >= 2 ? 28 : 22;
    s += renderProcessBadgeSvg(tx + badgeW / 2, cy + 28, code, {
      width: badgeW,
      height: 20,
      fontSize: code.length >= 2 ? 10.5 : 11,
      interactive: false,
    });
    const nameSize = count === 4 ? 11 : 12.5;
    s += `<text x="${tx}" y="${cy + 54}" dominant-baseline="central" font-size="${nameSize}" font-weight="700" fill="#0f172a">${esc(meta.shortName)}</text>`;
    const hintSize = count === 4 ? 9.5 : 10;
    s += `<text x="${tx}" y="${cy + 72}" dominant-baseline="central" font-size="${hintSize}" fill="#64748b">扫码看安装演示</text>`;
    s += `</g>`;
  });

  return s;
}

function buildCoverPages(boundsMm, partIndex, overviewImgUrl, usedCodes, guideBaseUrl, totalSteps, assemblies = []) {
  const parts = partIndex?.parts || [];
  const hasQr = usedCodes.length > 0;
  const isMultiAsm = Array.isArray(assemblies) && assemblies.length > 1;
  const colX = {
    no: 68,
    spec: 120,
    len: 335,
    qty: 445,
    mach: 530,
  };

  // Reserve room at bottom of Page 1 for QR guide zone if any annotated joints exist
  const qrTopY = PAGE_H - 36 - 134; // 953
  const imgH = (hasQr ? 360 : 418) - (isMultiAsm ? 16 : 0);
  const tblTop = 86 + imgH + (isMultiAsm ? 42 : 26);
  const headY = tblTop + 14;
  const rowsStartY = headY + 28;
  const tableBottomLimit = hasQr ? qrTopY - 18 : PAGE_H - 52;
  const availTableH = tableBottomLimit - rowsStartY;

  const minRowH = 22;
  const maxPage1Rows = Math.max(1, Math.floor(availTableH / minRowH));
  const page1Parts = parts.slice(0, maxPage1Rows);
  const overflowParts = parts.slice(maxPage1Rows);
  const rowH = page1Parts.length > 0
    ? Math.min(34, Math.max(minRowH, Math.floor(availTableH / page1Parts.length)))
    : 30;

  const coverPages = [];

  // Build Page 1 (meta placeholders filled later once totalPages is known)
  let p1 = '';
  p1 += `<text x="36" y="48" font-size="25" font-weight="800" fill="#0f172a">铝型材框架组装说明书</text>`;
  let boundsText = '';
  if (boundsMm && Array.isArray(boundsMm.size) && boundsMm.size.length === 3) {
    const [sx, sy, sz] = boundsMm.size;
    boundsText = `外廓尺寸：${Math.round(sx)} × ${Math.round(sz)} × ${Math.round(sy)} mm`;
  }
  const metaRight = [boundsText, `共 ${totalSteps} 步`].filter(Boolean).join('  ·  ');
  p1 += `<text x="${PAGE_W - 36}" y="46" text-anchor="end" font-size="12.5" font-weight="600" fill="#475569">${esc(metaRight)}</text>`;
  p1 += `<line x1="36" y1="68" x2="${PAGE_W - 36}" y2="68" stroke="#0f172a" stroke-width="2"/>`;

  const imgX = 36;
  const imgY = 86;
  const imgW = PAGE_W - 72;
  p1 += `<rect x="${imgX}" y="${imgY}" width="${imgW}" height="${imgH}" rx="8" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.2"/>`;
  if (overviewImgUrl) {
    p1 += `<image href="${esc(overviewImgUrl)}" x="${imgX + 10}" y="${imgY + 10}" width="${imgW - 20}" height="${imgH - 20}" preserveAspectRatio="xMidYMid meet"/>`;
  } else {
    p1 += `<text x="${imgX + imgW / 2}" y="${imgY + imgH / 2}" text-anchor="middle" font-size="14" fill="#94a3b8">整机完成态 3D 视图</text>`;
  }

  if (isMultiAsm) {
    const asmLine = formatAssembliesSummaryLine(assemblies, 56);
    const asmLineY = imgY + imgH + 17;
    p1 += `<text x="36" y="${asmLineY}" font-size="10.8" font-weight="600" fill="#1e3a8a">${esc(asmLine)}</text>`;
  }

  p1 += `<text x="36" y="${tblTop}" font-size="15" font-weight="700" fill="#0f172a">铝型材件号总表</text>`;
  const tableHint = overflowParts.length > 0
    ? `件号与《开料加工单》保持一致（下页续）`
    : `件号与《开料加工单》保持一致`;
  p1 += `<text x="${PAGE_W - 36}" y="${tblTop}" text-anchor="end" font-size="11" fill="#64748b">${esc(tableHint)}</text>`;
  p1 += renderPartTableHeader(headY, colX);
  p1 += renderPartTableRows(page1Parts, rowsStartY, rowH, colX);

  if (hasQr) {
    p1 += renderGuideQrSectionSvg(usedCodes, guideBaseUrl, qrTopY);
  }
  coverPages.push({ body: p1, footerLeft: '铝型材框架组装说明书 · 总览' });

  // Overflow part table continuation pages (if a very large frame has > maxPage1Rows part types)
  const contRowH = 26;
  const contRowsPerPage = Math.floor((PAGE_H - 128) / contRowH);
  for (let i = 0; i < overflowParts.length; i += contRowsPerPage) {
    const chunk = overflowParts.slice(i, i + contRowsPerPage);
    let body = '';
    body += `<text x="36" y="34" font-size="15" font-weight="800" fill="#0f172a">铝型材框架组装说明书</text>`;
    body += `<text x="${PAGE_W - 36}" y="34" text-anchor="end" font-size="11.5" font-weight="600" fill="#64748b">铝型材件号总表（续）</text>`;
    body += `<line x1="36" y1="48" x2="${PAGE_W - 36}" y2="48" stroke="#cbd5e1" stroke-width="1"/>`;
    body += renderPartTableHeader(64, colX);
    body += renderPartTableRows(chunk, 92, contRowH, colX);
    coverPages.push({ body, footerLeft: '铝型材框架组装说明书 · 件号总表（续）' });
  }

  return coverPages;
}

function buildOverviewCardSvg(step, assemblies, partIndex, snapshot, cardX, cardY, cardW, cardH) {
  let s = `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.4"/>`;
  const headerH = 44;
  const titleY = cardY + 22;

  const asmList = Array.isArray(assemblies) ? assemblies : [];
  const totalProfiles = Array.isArray(step.visible_profile_ids) && step.visible_profile_ids.length
    ? step.visible_profile_ids.length
    : asmList.reduce((acc, a) => acc + (Number(a.profile_count) || (a.profile_ids || []).length), 0);

  s += `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${headerH}" rx="10" fill="#eef2f6"/>`;
  s += `<rect x="${cardX}" y="${cardY + headerH - 14}" width="${cardW}" height="14" fill="#eef2f6"/>`;
  s += `<line x1="${cardX}" y1="${cardY + headerH}" x2="${cardX + cardW}" y2="${cardY + headerH}" stroke="#94a3b8" stroke-width="1"/>`;
  s += `<circle cx="${cardX + 26}" cy="${titleY}" r="12" fill="#1e3a8a"/>`;
  s += `<text x="${cardX + 26}" y="${titleY}" text-anchor="middle" dominant-baseline="central" font-size="12.5" font-weight="800" fill="#ffffff">${esc(step.step_index)}</text>`;

  const pillX = cardX + 46;
  const pillW = 56;
  s += `<rect x="${pillX}" y="${titleY - 9.5}" width="${pillW}" height="19" rx="5" fill="#ffffff" stroke="#1e3a8a" stroke-width="1.1"/>`;
  s += `<text x="${pillX + pillW / 2}" y="${titleY}" text-anchor="middle" dominant-baseline="central" font-size="10.5" font-weight="700" fill="#1e3a8a">全景总览</text>`;
  s += `<text x="${pillX + pillW + 8}" y="${titleY}" dominant-baseline="central" font-size="14.5" font-weight="800" fill="#0f172a">全部成品 · 全景总览</text>`;
  s += `<text x="${cardX + cardW - 16}" y="${titleY}" text-anchor="end" dominant-baseline="central" font-size="11" font-weight="600" fill="#475569">共 ${esc(asmList.length)} 个独立成品 · ${esc(totalProfiles)} 根型材</text>`;

  // Left: finished-state full panorama 3D image (no callout clutter)
  const imgX = cardX + 14;
  const imgY = cardY + headerH + 10;
  const imgW = 472;
  const imgH = cardH - headerH - 24;
  s += `<rect x="${imgX}" y="${imgY}" width="${imgW}" height="${imgH}" rx="6" fill="#ffffff" stroke="#e2e8f0" stroke-width="1"/>`;
  if (snapshot?.dataUrl) {
    s += `<image href="${esc(snapshot.dataUrl)}" x="${imgX + 4}" y="${imgY + 4}" width="${imgW - 8}" height="${imgH - 8}" preserveAspectRatio="xMidYMid meet"/>`;
  } else {
    s += `<text x="${imgX + imgW / 2}" y="${imgY + imgH / 2}" text-anchor="middle" font-size="13" fill="#94a3b8">全部成品完工全景图</text>`;
  }

  // Right: clean assembly summary list
  const sideX = imgX + imgW + 14;
  const sideY = imgY;
  const sideW = cardW - 14 - imgW - 14 - 14;
  s += `<rect x="${sideX}" y="${sideY}" width="${sideW}" height="${imgH}" rx="6" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>`;

  let py = sideY + 18;
  s += `<text x="${sideX + 10}" y="${py}" font-size="12" font-weight="700" fill="#0f172a">成品清单汇总</text>`;
  py += 10;
  s += `<line x1="${sideX + 8}" y1="${py}" x2="${sideX + sideW - 8}" y2="${py}" stroke="#cbd5e1" stroke-width="0.9"/>`;
  py += 10;

  const listBottomLimit = sideY + imgH - 42;
  const availH = Math.max(40, listBottomLimit - py);
  const rowH = asmList.length > 0 ? Math.min(30, Math.max(22, Math.floor(availH / asmList.length))) : 26;
  for (let i = 0; i < asmList.length; i++) {
    const asm = asmList[i];
    const hasMoreAfter = i < asmList.length - 1;
    if (py + rowH > listBottomLimit || (hasMoreAfter && py + rowH + 18 > listBottomLimit)) {
      const restCount = asmList.length - i;
      s += `<text x="${sideX + 10}" y="${py + 12}" font-size="9.5" font-weight="600" fill="#64748b">…… 其余 ${esc(restCount)} 项</text>`;
      break;
    }
    const midY = py + rowH * 0.5;
    const rawName = String(asm?.assembly_name || asm?.assembly_id || `成品 ${i + 1}`).trim();
    const dispName = truncateTextByUnits(rawName, 11.2);
    const cnt = Number(asm?.profile_count ?? (asm?.profile_ids || []).length);
    s += `<circle cx="${sideX + 18}" cy="${midY}" r="8" fill="#eef2f6" stroke="#1e3a8a" stroke-width="1.2"/>`;
    s += `<text x="${sideX + 18}" y="${midY}" text-anchor="middle" dominant-baseline="central" font-size="9.5" font-weight="800" fill="#1e3a8a">${esc(i + 1)}</text>`;
    s += `<text x="${sideX + 31}" y="${midY}" dominant-baseline="central" font-size="10.2" font-weight="600" fill="#0f172a">${esc(dispName)}</text>`;
    s += `<text x="${sideX + sideW - 10}" y="${midY}" text-anchor="end" dominant-baseline="central" font-size="10.5" font-weight="800" fill="#1e3a8a">${esc(cnt)} 根</text>`;
    s += `<line x1="${sideX + 10}" y1="${py + rowH - 1}" x2="${sideX + sideW - 10}" y2="${py + rowH - 1}" stroke="#e2e8f0" stroke-width="0.8"/>`;
    py += rowH;
  }

  // Clean bottom note
  const footLineY = sideY + imgH - 34;
  s += `<line x1="${sideX + 8}" y1="${footLineY}" x2="${sideX + sideW - 8}" y2="${footLineY}" stroke="#cbd5e1" stroke-width="0.8"/>`;
  s += `<text x="${sideX + sideW / 2}" y="${footLineY + 13}" text-anchor="middle" dominant-baseline="central" font-size="9.8" font-weight="700" fill="#1e3a8a">完工展示态</text>`;
  s += `<text x="${sideX + sideW / 2}" y="${footLineY + 25}" text-anchor="middle" dominant-baseline="central" font-size="8.8" fill="#64748b">全工程型材已全部就位</text>`;
  return s;
}

function buildStepCardSvg(step, totalSteps, partIndex, snapshot, cardX, cardY, cardW, cardH, options = {}) {
  const isMultiAsm = Boolean(options?.isMultiAsm);
  if (step?.is_overview) {
    return buildOverviewCardSvg(step, options?.assemblies || [], partIndex, snapshot, cardX, cardY, cardW, cardH);
  }

  let s = `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.4"/>`;

  const stepKind = step.step_kind || step.kind || 'subassembly';
  const isMerge = stepKind === 'merge';
  const isStandaloneSub = stepKind === 'subassembly';
  const mergedList = Array.isArray(step.merged_subassemblies) ? step.merged_subassemblies.filter(Boolean) : [];
  const showSecondHeaderLine = isMultiAsm || (isMerge && mergedList.length > 0);
  const headerH = isMultiAsm ? 52 : (showSecondHeaderLine ? 48 : 40);
  const titleY = isMultiAsm ? cardY + 18.5 : (showSecondHeaderLine ? cardY + 18 : cardY + 20);

  // Step title header
  s += `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${headerH}" rx="10" fill="#f8fafc"/>`;
  s += `<rect x="${cardX}" y="${cardY + headerH - 14}" width="${cardW}" height="14" fill="#f8fafc"/>`;
  s += `<line x1="${cardX}" y1="${cardY + headerH}" x2="${cardX + cardW}" y2="${cardY + headerH}" stroke="#cbd5e1" stroke-width="1"/>`;
  s += `<circle cx="${cardX + 26}" cy="${titleY}" r="12" fill="${isMerge ? '#0f766e' : '#2563eb'}"/>`;
  s += `<text x="${cardX + 26}" y="${titleY}" text-anchor="middle" dominant-baseline="central" font-size="12.5" font-weight="800" fill="#ffffff">${step.step_index}</text>`;

  // Step kind pill badge (独立半成品 / 总装合拢)
  const pillText = isMerge ? '总装合拢' : (isStandaloneSub ? '独立半成品' : '步骤');
  const pillBg = isMerge ? '#ccfbf1' : '#eef2ff';
  const pillStroke = isMerge ? '#0f766e' : '#4f46e5';
  const pillFg = isMerge ? '#115e59' : '#3730a3';
  const pillW = isMerge ? 56 : 64;
  const pillX = cardX + 46;
  const pillY = titleY - 9.5;
  s += `<rect x="${pillX}" y="${pillY}" width="${pillW}" height="19" rx="5" fill="${pillBg}" stroke="${pillStroke}" stroke-width="1"/>`;
  s += `<text x="${pillX + pillW / 2}" y="${titleY}" text-anchor="middle" dominant-baseline="central" font-size="10.5" font-weight="700" fill="${pillFg}">${pillText}</text>`;

  const looseNewIds = Array.isArray(step.loose_new_profile_ids)
    ? step.loose_new_profile_ids
    : (step.new_profile_ids || step.profile_ids || []);

  s += `<text x="${pillX + pillW + 8}" y="${titleY}" dominant-baseline="central" font-size="14.5" font-weight="700" fill="#0f172a">步骤 ${step.step_index} / ${totalSteps} · ${esc(step.title)}</text>`;
  const rightCountLabel = isMerge
    ? (mergedList.length && looseNewIds.length === 0
      ? '合入已装半成品 · 无新增散件'
      : mergedList.length
        ? `合入半成品 · 新增 ${looseNewIds.length} 根`
        : `本步新增 ${looseNewIds.length} 根`)
    : `本步 ${looseNewIds.length} 根`;
  s += `<text x="${cardX + cardW - 16}" y="${titleY}" text-anchor="end" dominant-baseline="central" font-size="11" font-weight="600" fill="${isMerge ? '#0f766e' : '#2563eb'}">${rightCountLabel}</text>`;

  if (isMultiAsm) {
    const asmName = String(step.assembly_name || step.assembly_id || '').trim();
    const asmStepSuffix = step.assembly_step_total ? ` · 第 ${step.assembly_step_index}/${step.assembly_step_total} 步` : '';
    const asmTagText = `${asmName}${asmStepSuffix}`;
    const subY = cardY + 41;
    const maxLineUnits = Math.floor((cardX + cardW - 16 - pillX) / 10.2);
    if (isMerge && mergedList.length) {
      const mergePart = `合入：${mergedList.join(' + ')}`;
      const fullLine = `${asmTagText}  ·  ${mergePart}`;
      if (measureTextUnits(fullLine) <= maxLineUnits) {
        s += `<text x="${pillX}" y="${subY}" dominant-baseline="central" font-size="10.2" font-weight="600" fill="#1e3a8a">${esc(asmTagText)}<tspan fill="#475569">  ·  ${esc(mergePart)}</tspan></text>`;
      } else {
        s += `<text x="${pillX}" y="${subY}" dominant-baseline="central" font-size="10.2" font-weight="600" fill="#1e3a8a">${esc(truncateTextByUnits(fullLine, maxLineUnits))}</text>`;
      }
    } else {
      s += `<text x="${pillX}" y="${subY}" dominant-baseline="central" font-size="10.2" font-weight="600" fill="#1e3a8a">${esc(truncateTextByUnits(asmTagText, maxLineUnits))}</text>`;
    }
  } else if (isMerge && mergedList.length) {
    s += `<text x="${pillX}" y="${cardY + 38}" dominant-baseline="central" font-size="10.5" font-weight="600" fill="#475569">合入：${esc(mergedList.join(' + '))}</text>`;
  }

  // Left/main zone: 3D step image + dual-layer vector callouts
  const imgX = cardX + 14;
  const imgY = cardY + headerH + 10;
  const imgW = 472;
  const imgH = cardH - headerH - 24;
  s += `<rect x="${imgX}" y="${imgY}" width="${imgW}" height="${imgH}" rx="6" fill="#ffffff" stroke="#e2e8f0" stroke-width="1"/>`;
  if (snapshot?.dataUrl) {
    s += `<image href="${esc(snapshot.dataUrl)}" x="${imgX + 4}" y="${imgY + 4}" width="${imgW - 8}" height="${imgH - 8}" preserveAspectRatio="xMidYMid meet"/>`;
  } else {
    s += `<text x="${imgX + imgW / 2}" y="${imgY + imgH / 2}" text-anchor="middle" font-size="13" fill="#94a3b8">步骤 ${step.step_index} 3D 示意图</text>`;
  }

  // Dual-layer callouts: part circles + rounded-square process badges relaxed together
  const partCallouts = snapshot?.callouts || [];
  const processCallouts = snapshot?.processCallouts || [];
  if (partCallouts.length || processCallouts.length) {
    const placed = relaxCalloutBadges(partCallouts, processCallouts, imgX + 4, imgY + 4, imgW - 8, imgH - 8);
    // Leader lines underneath badges
    for (const c of placed) {
      if (c.kind === 'part') {
        s += `<line x1="${c.ax.toFixed(1)}" y1="${c.ay.toFixed(1)}" x2="${c.x.toFixed(1)}" y2="${c.y.toFixed(1)}" stroke="#1e3a8a" stroke-width="1.2" opacity="0.9"/>`;
        s += `<circle cx="${c.ax.toFixed(1)}" cy="${c.ay.toFixed(1)}" r="2.5" fill="#1e3a8a"/>`;
      } else {
        const meta = GUIDE_PROCESS_META[c.code] || GUIDE_PROCESS_META.A;
        s += `<line x1="${c.ax.toFixed(1)}" y1="${c.ay.toFixed(1)}" x2="${c.x.toFixed(1)}" y2="${c.y.toFixed(1)}" stroke="${meta.border}" stroke-width="1.2" stroke-dasharray="3.5 2.5" opacity="0.9"/>`;
        s += `<circle cx="${c.ax.toFixed(1)}" cy="${c.ay.toFixed(1)}" r="2.8" fill="${meta.color}" stroke="#ffffff" stroke-width="0.9"/>`;
      }
    }
    // Badges on top
    for (const c of placed) {
      if (c.kind === 'part') {
        s += renderPartBadgeSvg(c.x, c.y, c.part_no, 9.5, '#1e3a8a', '#ffffff', '#0f172a');
      } else {
        s += renderProcessBadgeSvg(c.x, c.y, c.code);
      }
    }
  }

  // Right zone: optional merged subassembly chips + first-time loose aluminum parts ONLY (zero duplicates, zero hardware!)
  const sideX = imgX + imgW + 14;
  const sideY = imgY;
  const sideW = cardW - 14 - imgW - 14 - 14;
  s += `<rect x="${sideX}" y="${sideY}" width="${sideW}" height="${imgH}" rx="6" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>`;

  let py = sideY + 18;
  if (isMerge && mergedList.length > 0) {
    s += `<text x="${sideX + 10}" y="${py}" font-size="11.5" font-weight="700" fill="#0f766e">本步合入半成品</text>`;
    py += 10;
    s += `<line x1="${sideX + 8}" y1="${py}" x2="${sideX + sideW - 8}" y2="${py}" stroke="#99f6e4" stroke-width="1"/>`;
    py += 10;
    for (const label of mergedList) {
      s += `<rect x="${sideX + 10}" y="${py}" width="${sideW - 20}" height="21" rx="5" fill="#ccfbf1" stroke="#0f766e" stroke-width="0.9"/>`;
      s += `<text x="${sideX + 18}" y="${py + 10.5}" dominant-baseline="central" font-size="10.5" font-weight="700" fill="#115e59">${esc(label)}</text>`;
      py += 26;
    }
    py += 17; // +9px breathing gap so '本步型材' heading (alphabetic baseline) sits ~9.3px below the last chip
  }

  s += `<text x="${sideX + 10}" y="${py}" font-size="12" font-weight="700" fill="#0f172a">本步型材</text>`;
  py += 10;
  s += `<line x1="${sideX + 8}" y1="${py}" x2="${sideX + sideW - 8}" y2="${py}" stroke="#cbd5e1" stroke-width="0.9"/>`;

  const stepPartMap = new Map();
  for (const pid of looseNewIds) {
    const info = partIndex?.byProfileId?.get(String(pid));
    if (!info) continue;
    if (!stepPartMap.has(info.part_no)) {
      stepPartMap.set(info.part_no, { ...info, step_qty: 0 });
    }
    stepPartMap.get(info.part_no).step_qty += 1;
  }
  const stepParts = Array.from(stepPartMap.values()).sort((a, b) => a.part_no - b.part_no);

  const stepProcCodes = GUIDE_PROCESS_ORDER.filter((code) =>
    processCallouts.some((pc) => pc.code === code)
  );
  const procRows = Math.ceil(stepProcCodes.length / 2);
  const procLegendH = procRows > 0 ? 20 + procRows * 20 : 0;

  // Customer-facing sanitized amber assembly reminders (internal J_xx_ IDs stripped)
  const sanitizedNotes = getSanitizedStepNotes(step, partIndex);
  const wrappedNoteItems = sanitizedNotes.map((txt) => wrapTextByWidth(txt, 14.5));
  const totalNoteLines = wrappedNoteItems.reduce((sum, arr) => sum + arr.length, 0);
  const noteBoxH = totalNoteLines > 0 ? 22 + totalNoteLines * 13 + (wrappedNoteItems.length - 1) * 4 + 8 : 0;
  const noteBottomGap = noteBoxH > 0 ? 8 : 0;

  const plTop = sideY + imgH - 36 - procLegendH;
  const nbY = sideY + imgH - 36 - procLegendH - noteBoxH - (procLegendH > 0 ? 6 : 0);
  const listBottomLimit = (noteBoxH > 0 ? nbY : (procLegendH > 0 ? plTop : sideY + imgH - 36)) - 6;

  py += 12;
  const maxPy = listBottomLimit;
  if (stepParts.length === 0) {
    s += `<text x="${sideX + sideW / 2}" y="${py + 22}" text-anchor="middle" font-size="11" font-weight="600" fill="#475569">无新增散件</text>`;
    s += `<text x="${sideX + sideW / 2}" y="${py + 39}" text-anchor="middle" font-size="9.5" fill="#64748b">直接使用已装半成品锁紧</text>`;
  } else {
    const stepRowH = Math.min(44, Math.max(26, Math.floor((maxPy - py) / stepParts.length)));
    for (let si = 0; si < stepParts.length; si++) {
      const sp = stepParts[si];
      const hasMoreAfter = si < stepParts.length - 1;
      if (py + stepRowH > maxPy || (hasMoreAfter && py + stepRowH + 14 > maxPy)) {
        const restCount = stepParts.length - si;
        s += `<text x="${sideX + 10}" y="${py + 10}" font-size="9.5" font-weight="600" fill="#64748b">…… 其余 ${restCount} 项请见封面总表</text>`;
        break;
      }
      const midY = py + stepRowH * 0.35;
      s += renderPartBadgeSvg(sideX + 19, midY, sp.part_no, 9, '#1e3a8a', '#1e3a8a', '#ffffff');
      s += `<text x="${sideX + 34}" y="${midY}" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#0f172a">${Math.round(sp.length_mm)} mm</text>`;
      s += `<text x="${sideX + sideW - 10}" y="${midY}" text-anchor="end" dominant-baseline="central" font-size="12" font-weight="800" fill="#1e3a8a">×${sp.step_qty}</text>`;
      s += `<text x="${sideX + 34}" y="${midY + 14}" dominant-baseline="central" font-size="9.5" fill="#64748b">${esc(sp.display_spec)} · ${esc(sp.machining_summary)}</text>`;
      s += `<line x1="${sideX + 10}" y1="${py + stepRowH - 2}" x2="${sideX + sideW - 10}" y2="${py + stepRowH - 2}" stroke="#e2e8f0" stroke-width="0.8"/>`;
      py += stepRowH;
    }
  }

  // Amber assembly reminders box in right-panel blank space
  if (noteBoxH > 0) {
    s += `<rect x="${sideX + 8}" y="${nbY}" width="${sideW - 16}" height="${noteBoxH}" rx="5" fill="#fffbeb" stroke="#d97706" stroke-width="1"/>`;
    s += `<rect x="${sideX + 8}" y="${nbY}" width="3.5" height="${noteBoxH}" rx="1.5" fill="#d97706"/>`;
    s += `<text x="${sideX + 17}" y="${nbY + 13}" font-size="9.5" font-weight="800" fill="#92400e">装法提醒</text>`;
    let ty = nbY + 26;
    wrappedNoteItems.forEach((lines, ni) => {
      lines.forEach((line, li) => {
        const prefix = li === 0 && wrappedNoteItems.length > 1 ? '· ' : '';
        s += `<text x="${sideX + 17}" y="${ty}" font-size="9.2" font-weight="600" fill="#78350f">${esc(prefix + line)}</text>`;
        ty += 13;
      });
      if (ni < wrappedNoteItems.length - 1) ty += 4;
    });
  }

  // Print-friendly process legend: [code badge] + process short name (interactive in web preview)
  if (stepProcCodes.length > 0) {
    s += `<line x1="${sideX + 8}" y1="${plTop}" x2="${sideX + sideW - 8}" y2="${plTop}" stroke="#e2e8f0" stroke-width="0.8"/>`;
    s += `<text x="${sideX + 10}" y="${plTop + 12}" font-size="9.3" font-weight="700" fill="#475569">涉及工艺（首页扫码看演示）</text>`;
    const cols = stepProcCodes.length <= 1 ? 1 : 2;
    const innerW = sideW - 20;
    const colGap = 6;
    const colW = cols === 1 ? innerW : (innerW - colGap) / 2;
    stepProcCodes.forEach((code, idx) => {
      const meta = GUIDE_PROCESS_META[code] || GUIDE_PROCESS_META.A;
      const col = cols === 1 ? 0 : idx % 2;
      const row = cols === 1 ? 0 : Math.floor(idx / 2);
      const cellX = sideX + 10 + col * (colW + colGap);
      const cy = plTop + 26.5 + row * 20;
      const bw = code.length >= 2 ? 24 : 20;
      s += `<g class="manual-guide-trigger" data-guide-code="${esc(meta.code)}" style="cursor:pointer">`;
      s += renderProcessBadgeSvg(cellX + bw / 2, cy, code, {
        width: bw,
        height: 16,
        rx: 4,
        fontSize: code.length >= 2 ? 9 : 9.5,
        interactive: false,
      });
      s += `<text x="${cellX + bw + 4}" y="${cy}" dominant-baseline="central" font-size="9.2" font-weight="600" fill="#1e293b">${esc(meta.shortName)}</text>`;
      s += `</g>`;
    });
  }

  // High-contrast B&W print-friendly color legend synced 1:1 with captureManualStepSnapshot
  const legY = sideY + imgH - 28;
  s += `<rect x="${sideX + 10}" y="${legY}" width="12" height="8" rx="2" fill="#1e3a8a" stroke="#0f172a" stroke-width="0.7"/>`;
  s += `<text x="${sideX + 27}" y="${legY + 4}" dominant-baseline="central" font-size="9.5" font-weight="700" fill="#0f172a">本步新增</text>`;
  s += `<rect x="${sideX + 10}" y="${legY + 13}" width="12" height="8" rx="2" fill="#eef2f6" stroke="#94a3b8" stroke-width="0.8"/>`;
  s += `<text x="${sideX + 27}" y="${legY + 17}" dominant-baseline="central" font-size="9.5" fill="#475569">已装框架</text>`;

  return s;
}

function wrapPageSvg(body, footerLeft, pageNum, totalPages) {
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" width="${PAGE_W}" height="${PAGE_H}" font-family="${FONT_STACK}">`;
  svg += `<rect width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>`;
  svg += body;
  svg += `<line x1="36" y1="${PAGE_H - 36}" x2="${PAGE_W - 36}" y2="${PAGE_H - 36}" stroke="#cbd5e1" stroke-width="0.9"/>`;
  svg += `<text x="36" y="${PAGE_H - 18}" font-size="10.5" fill="#64748b">${esc(footerLeft)}</text>`;
  svg += `<text x="${PAGE_W - 36}" y="${PAGE_H - 18}" text-anchor="end" font-size="10.5" font-weight="600" fill="#475569">第 ${pageNum} / ${totalPages} 页</text>`;
  svg += `</svg>`;
  return svg;
}

/**
 * Build multi-page A4 portrait SVG array:
 * - Page 1: Cover, unified aluminum part index table, & dynamic process QR guides (only used codes)
 * - Optional Page 1b: Part table continuation when a large frame exceeds Page 1 row budget
 * - Following pages: Strictly 2 steps per A4 page with dual-layer part + process callouts
 */
export function buildManualSvgPages({
  boundsMm,
  assemblyPlan,
  partIndex,
  overviewImgUrl = '',
  stepSnapshots = {},
  usedProcessCodes = [],
  guideBaseUrl = null,
}) {
  const steps = assemblyPlan?.steps || [];
  const assemblies = assemblyPlan?.assemblies || [];
  const isMultiAsm = Array.isArray(assemblies) && assemblies.length > 1;
  const orderedUsedCodes = GUIDE_PROCESS_ORDER.filter((c) => (usedProcessCodes || []).includes(c));
  const coverPageDefs = buildCoverPages(
    boundsMm,
    partIndex,
    overviewImgUrl,
    orderedUsedCodes,
    guideBaseUrl,
    steps.length,
    assemblies
  );
  const stepPageCount = Math.ceil(steps.length / 2);
  const totalPages = coverPageDefs.length + stepPageCount;
  const pages = [];

  coverPageDefs.forEach((def, idx) => {
    pages.push(wrapPageSvg(def.body, def.footerLeft, idx + 1, totalPages));
  });

  for (let p = 0; p < stepPageCount; p++) {
    const pageNum = coverPageDefs.length + p + 1;
    const s1 = steps[p * 2];
    const s2 = steps[p * 2 + 1];

    let body = '';
    body += `<text x="36" y="34" font-size="15" font-weight="800" fill="#0f172a">铝型材框架组装说明书</text>`;
    body += `<text x="${PAGE_W - 36}" y="34" text-anchor="end" font-size="11.5" font-weight="600" fill="#64748b">分步组装图解</text>`;
    body += `<line x1="36" y1="48" x2="${PAGE_W - 36}" y2="48" stroke="#cbd5e1" stroke-width="1"/>`;

    const cardW = PAGE_W - 72;
    const cardH = 492;
    const cardOpts = { isMultiAsm, assemblies };
    if (s1) {
      body += buildStepCardSvg(s1, steps.length, partIndex, stepSnapshots[s1.id], 36, 66, cardW, cardH, cardOpts);
    }
    if (s2) {
      body += buildStepCardSvg(s2, steps.length, partIndex, stepSnapshots[s2.id], 36, 578, cardW, cardH, cardOpts);
    }

    pages.push(wrapPageSvg(body, '铝型材框架组装说明书', pageNum, totalPages));
  }

  return pages;
}

/**
 * Export all manual SVG pages sequentially as high-res PNG downloads,
 * immediately releasing offscreen canvases & object URLs to protect mobile memory.
 */
export async function exportManualPagesToPng(pages, baseName = '组装说明书', scale = 2.0) {
  for (let i = 0; i < pages.length; i++) {
    const svgString = pages[i];
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    let canvas = null;
    try {
      const img = new Image();
      img.decoding = 'async';
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error(`第 ${i + 1} 页 SVG 转图片失败`));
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
        a.download = pages.length > 1 ? `${baseName}_P${i + 1}.png` : `${baseName}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(pngUrl), 1200);
      }
      await new Promise((r) => setTimeout(r, 140));
    } finally {
      URL.revokeObjectURL(url);
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  }
}
