/**
 * Minimalist IKEA-style multi-page A4 vertical SVG renderer for aluminum extrusion
 * frame assembly manual (strictly NO hardware, NO customer/date/order metadata).
 * 100% self-contained pure vector SVG + offscreen 3D frame snapshots.
 */

const PAGE_W = 794;
const PAGE_H = 1123;
const FONT_STACK = "'Microsoft YaHei', 'PingFang SC', 'SimHei', sans-serif";

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPartBadgeSvg(cx, cy, num, r = 9.5, strokeColor = '#2563eb', fillColor = '#ffffff', textColor = '#1e3a8a') {
  return (
    `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fillColor}" stroke="${strokeColor}" stroke-width="1.6"/>` +
    `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" dominant-baseline="central" ` +
    `font-size="${num >= 10 ? 10 : 11.5}" font-weight="800" fill="${textColor}">${esc(num)}</text>`
  );
}

/**
 * Deterministic 2D min-gap relaxation for callout badges inside [boxX, boxX + boxW] x [boxY, boxY + boxH].
 */
function relaxCalloutBadges(rawCallouts, boxX, boxY, boxW, boxH) {
  if (!rawCallouts.length) return [];
  const pad = 16;
  const minX = boxX + pad;
  const maxX = boxX + boxW - pad;
  const minY = boxY + pad;
  const maxY = boxY + boxH - pad;
  const minGap = 24;

  const nodes = rawCallouts.map((c) => {
    const ax = boxX + Math.max(0.03, Math.min(0.97, c.nx)) * boxW;
    const ay = boxY + Math.max(0.03, Math.min(0.97, c.ny)) * boxH;
    // Place badge slightly outward from anchor
    const dx = c.nx < 0.5 ? -18 : 18;
    const dy = c.ny < 0.5 ? -16 : 16;
    return {
      part_no: c.part_no,
      ax,
      ay,
      x: Math.max(minX, Math.min(maxX, ax + dx)),
      y: Math.max(minY, Math.min(maxY, ay + dy)),
    };
  });

  // Iterative pairwise repulsion so badges never overlap
  for (let iter = 0; iter < 36; iter++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d < 0.01) {
          dx = 1;
          dy = 0.2;
          d = Math.hypot(dx, dy);
        }
        if (d < minGap) {
          const push = (minGap - d) * 0.52;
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

function buildCoverPageSvg(boundsMm, partIndex, overviewImgUrl, totalPages, totalSteps) {
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" width="${PAGE_W}" height="${PAGE_H}" font-family="${FONT_STACK}">`;
  s += `<rect width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>`;

  // Minimal header (NO customer name, NO date, NO order number)
  s += `<text x="36" y="48" font-size="25" font-weight="800" fill="#0f172a">铝型材框架组装说明书</text>`;
  let boundsText = '';
  if (boundsMm && Array.isArray(boundsMm.size) && boundsMm.size.length === 3) {
    const [sx, sy, sz] = boundsMm.size;
    boundsText = `外廓尺寸：${Math.round(sx)} × ${Math.round(sz)} × ${Math.round(sy)} mm`;
  }
  const metaRight = [boundsText, `共 ${totalSteps} 步`].filter(Boolean).join('  ·  ');
  s += `<text x="${PAGE_W - 36}" y="46" text-anchor="end" font-size="12.5" font-weight="600" fill="#475569">${esc(metaRight)}</text>`;
  s += `<line x1="36" y1="68" x2="${PAGE_W - 36}" y2="68" stroke="#0f172a" stroke-width="2"/>`;

  // Upper half: clean 3D finished overview snapshot
  const imgX = 36;
  const imgY = 86;
  const imgW = PAGE_W - 72;
  const imgH = 420;
  s += `<rect x="${imgX}" y="${imgY}" width="${imgW}" height="${imgH}" rx="8" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1.2"/>`;
  if (overviewImgUrl) {
    s += `<image href="${overviewImgUrl}" x="${imgX + 10}" y="${imgY + 10}" width="${imgW - 20}" height="${imgH - 20}" preserveAspectRatio="xMidYMid meet"/>`;
  } else {
    s += `<text x="${imgX + imgW / 2}" y="${imgY + imgH / 2}" text-anchor="middle" font-size="14" fill="#94a3b8">整机完成态 3D 视图</text>`;
  }

  // Lower half: unified aluminum part index table (NO hardware rows!)
  const tblTop = 534;
  s += `<text x="36" y="${tblTop}" font-size="15" font-weight="700" fill="#0f172a">铝型材件号总表</text>`;
  s += `<text x="${PAGE_W - 36}" y="${tblTop}" text-anchor="end" font-size="11" fill="#64748b">件号与《开料加工单》保持一致</text>`;

  const parts = partIndex?.parts || [];
  const headY = tblTop + 14;
  const colX = {
    no: 68,
    spec: 120,
    len: 335,
    qty: 445,
    mach: 530,
  };
  s += `<rect x="36" y="${headY}" width="${PAGE_W - 72}" height="28" rx="4" fill="#f1f5f9" stroke="#cbd5e1" stroke-width="1"/>`;
  s += `<text x="${colX.no}" y="${headY + 14}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">件号</text>`;
  s += `<text x="${colX.spec}" y="${headY + 14}" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">型材规格</text>`;
  s += `<text x="${colX.len}" y="${headY + 14}" text-anchor="end" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">长度 (mm)</text>`;
  s += `<text x="${colX.qty}" y="${headY + 14}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">总数量</text>`;
  s += `<text x="${colX.mach}" y="${headY + 14}" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#334155">加工特征</text>`;

  const maxTableH = PAGE_H - 54 - (headY + 30);
  const rowH = parts.length > 0 ? Math.min(34, Math.max(20, Math.floor(maxTableH / parts.length))) : 30;
  let ry = headY + 28;
  parts.forEach((p, idx) => {
    if (ry + rowH > PAGE_H - 42) return;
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

  // Footer page indicator
  s += `<line x1="36" y1="${PAGE_H - 36}" x2="${PAGE_W - 36}" y2="${PAGE_H - 36}" stroke="#cbd5e1" stroke-width="0.9"/>`;
  s += `<text x="36" y="${PAGE_H - 18}" font-size="10.5" fill="#64748b">铝型材框架组装说明书 · 总览</text>`;
  s += `<text x="${PAGE_W - 36}" y="${PAGE_H - 18}" text-anchor="end" font-size="10.5" font-weight="600" fill="#475569">第 1 / ${totalPages} 页</text>`;
  s += `</svg>`;
  return s;
}

function buildStepCardSvg(step, totalSteps, partIndex, snapshot, cardX, cardY, cardW, cardH) {
  let s = `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="10" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.4"/>`;

  // Step title header
  s += `<rect x="${cardX}" y="${cardY}" width="${cardW}" height="40" rx="10" fill="#f8fafc"/>`;
  s += `<rect x="${cardX}" y="${cardY + 26}" width="${cardW}" height="14" fill="#f8fafc"/>`;
  s += `<line x1="${cardX}" y1="${cardY + 40}" x2="${cardX + cardW}" y2="${cardY + 40}" stroke="#cbd5e1" stroke-width="1"/>`;
  s += `<circle cx="${cardX + 26}" cy="${cardY + 20}" r="12" fill="#2563eb"/>`;
  s += `<text x="${cardX + 26}" y="${cardY + 20}" text-anchor="middle" dominant-baseline="central" font-size="12.5" font-weight="800" fill="#ffffff">${step.step_index}</text>`;
  s += `<text x="${cardX + 46}" y="${cardY + 20}" dominant-baseline="central" font-size="15.5" font-weight="700" fill="#0f172a">步骤 ${step.step_index} / ${totalSteps} · ${esc(step.title)}</text>`;
  s += `<text x="${cardX + cardW - 16}" y="${cardY + 20}" text-anchor="end" dominant-baseline="central" font-size="11.5" font-weight="600" fill="#2563eb">本步新增 ${step.profile_ids.length} 根</text>`;

  // Left/main zone: 3D step image + vector callout badges
  const imgX = cardX + 14;
  const imgY = cardY + 52;
  const imgW = 472;
  const imgH = cardH - 68;
  s += `<rect x="${imgX}" y="${imgY}" width="${imgW}" height="${imgH}" rx="6" fill="#ffffff" stroke="#e2e8f0" stroke-width="1"/>`;
  if (snapshot?.dataUrl) {
    s += `<image href="${snapshot.dataUrl}" x="${imgX + 4}" y="${imgY + 4}" width="${imgW - 8}" height="${imgH - 8}" preserveAspectRatio="xMidYMid meet"/>`;
  } else {
    s += `<text x="${imgX + imgW / 2}" y="${imgY + imgH / 2}" text-anchor="middle" font-size="13" fill="#94a3b8">步骤 ${step.step_index} 3D 示意图</text>`;
  }

  // Vector part-number callout badges with 2D min-gap relaxation
  if (snapshot?.callouts?.length) {
    const placed = relaxCalloutBadges(snapshot.callouts, imgX + 4, imgY + 4, imgW - 8, imgH - 8);
    for (const c of placed) {
      s += `<line x1="${c.ax.toFixed(1)}" y1="${c.ay.toFixed(1)}" x2="${c.x.toFixed(1)}" y2="${c.y.toFixed(1)}" stroke="#2563eb" stroke-width="1.15" opacity="0.85"/>`;
      s += `<circle cx="${c.ax.toFixed(1)}" cy="${c.ay.toFixed(1)}" r="2.6" fill="#2563eb"/>`;
    }
    for (const c of placed) {
      s += renderPartBadgeSvg(c.x, c.y, c.part_no, 9.5, '#2563eb', '#ffffff', '#1e3a8a');
    }
  }

  // Right zone: current-step aluminum parts ONLY (strictly NO hardware)
  const sideX = imgX + imgW + 14;
  const sideY = imgY;
  const sideW = cardW - 14 - imgW - 14 - 14;
  s += `<rect x="${sideX}" y="${sideY}" width="${sideW}" height="${imgH}" rx="6" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>`;
  s += `<text x="${sideX + 10}" y="${sideY + 18}" font-size="12" font-weight="700" fill="#0f172a">本步型材</text>`;
  s += `<line x1="${sideX + 8}" y1="${sideY + 28}" x2="${sideX + sideW - 8}" y2="${sideY + 28}" stroke="#cbd5e1" stroke-width="0.9"/>`;

  // Group this step's profiles by unified part_no
  const stepPartMap = new Map();
  for (const pid of step.profile_ids || []) {
    const info = partIndex?.byProfileId?.get(String(pid));
    if (!info) continue;
    if (!stepPartMap.has(info.part_no)) {
      stepPartMap.set(info.part_no, { ...info, step_qty: 0 });
    }
    stepPartMap.get(info.part_no).step_qty += 1;
  }
  const stepParts = Array.from(stepPartMap.values()).sort((a, b) => a.part_no - b.part_no);

  let py = sideY + 42;
  const maxPy = sideY + imgH - 46;
  const stepRowH = stepParts.length > 0 ? Math.min(44, Math.max(26, Math.floor((maxPy - py) / stepParts.length))) : 34;
  for (const sp of stepParts) {
    if (py + stepRowH > maxPy + 16) break;
    const midY = py + stepRowH * 0.35;
    s += renderPartBadgeSvg(sideX + 19, midY, sp.part_no, 9, '#2563eb', '#2563eb', '#ffffff');
    s += `<text x="${sideX + 34}" y="${midY}" dominant-baseline="central" font-size="11.5" font-weight="700" fill="#0f172a">${Math.round(sp.length_mm)} mm</text>`;
    s += `<text x="${sideX + sideW - 10}" y="${midY}" text-anchor="end" dominant-baseline="central" font-size="12" font-weight="800" fill="#1d4ed8">×${sp.step_qty}</text>`;
    s += `<text x="${sideX + 34}" y="${midY + 14}" dominant-baseline="central" font-size="9.5" fill="#64748b">${esc(sp.display_spec)} · ${esc(sp.machining_summary)}</text>`;
    s += `<line x1="${sideX + 10}" y1="${py + stepRowH - 2}" x2="${sideX + sideW - 10}" y2="${py + stepRowH - 2}" stroke="#e2e8f0" stroke-width="0.8"/>`;
    py += stepRowH;
  }

  // Mini color legend at bottom of right box
  const legY = sideY + imgH - 28;
  s += `<rect x="${sideX + 10}" y="${legY}" width="12" height="8" rx="2" fill="#2563eb"/>`;
  s += `<text x="${sideX + 27}" y="${legY + 4}" dominant-baseline="central" font-size="9.5" fill="#334155">本步新增</text>`;
  s += `<rect x="${sideX + 10}" y="${legY + 13}" width="12" height="8" rx="2" fill="#cbd5e1" stroke="#64748b" stroke-width="0.6"/>`;
  s += `<text x="${sideX + 27}" y="${legY + 17}" dominant-baseline="central" font-size="9.5" fill="#475569">已装框架</text>`;

  return s;
}

/**
 * Build multi-page A4 portrait SVG array:
 * - Page 1: Cover & unified aluminum part index table
 * - Page 2+: Strictly 2 steps per A4 page
 */
export function buildManualSvgPages({ boundsMm, assemblyPlan, partIndex, overviewImgUrl = '', stepSnapshots = {} }) {
  const steps = assemblyPlan?.steps || [];
  const stepPageCount = Math.ceil(steps.length / 2);
  const totalPages = 1 + stepPageCount;
  const pages = [];

  pages.push(buildCoverPageSvg(boundsMm, partIndex, overviewImgUrl, totalPages, steps.length));

  for (let p = 0; p < stepPageCount; p++) {
    const pageNum = p + 2;
    const s1 = steps[p * 2];
    const s2 = steps[p * 2 + 1];

    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PAGE_W} ${PAGE_H}" width="${PAGE_W}" height="${PAGE_H}" font-family="${FONT_STACK}">`;
    svg += `<rect width="${PAGE_W}" height="${PAGE_H}" fill="#ffffff"/>`;

    // Minimal running header
    svg += `<text x="36" y="34" font-size="15" font-weight="800" fill="#0f172a">铝型材框架组装说明书</text>`;
    svg += `<text x="${PAGE_W - 36}" y="34" text-anchor="end" font-size="11.5" font-weight="600" fill="#64748b">分步组装图解</text>`;
    svg += `<line x1="36" y1="48" x2="${PAGE_W - 36}" y2="48" stroke="#cbd5e1" stroke-width="1"/>`;

    const cardW = PAGE_W - 72;
    const cardH = 492;
    if (s1) {
      svg += buildStepCardSvg(s1, steps.length, partIndex, stepSnapshots[s1.id], 36, 66, cardW, cardH);
    }
    if (s2) {
      svg += buildStepCardSvg(s2, steps.length, partIndex, stepSnapshots[s2.id], 36, 578, cardW, cardH);
    }

    // Footer
    svg += `<line x1="36" y1="${PAGE_H - 36}" x2="${PAGE_W - 36}" y2="${PAGE_H - 36}" stroke="#cbd5e1" stroke-width="0.9"/>`;
    svg += `<text x="36" y="${PAGE_H - 18}" font-size="10.5" fill="#64748b">铝型材框架组装说明书</text>`;
    svg += `<text x="${PAGE_W - 36}" y="${PAGE_H - 18}" text-anchor="end" font-size="10.5" font-weight="600" fill="#475569">第 ${pageNum} / ${totalPages} 页</text>`;
    svg += `</svg>`;
    pages.push(svg);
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
