/**
 * Pure frontend Excel (.xlsx) exporter using localized SheetJS (window.XLSX).
 * Mirrors the 3-sheet structure of backend/export/excel_exporter.py.
 */

import { getProfileDisplaySpec } from './compiler.js';

function fmtCm(mm) {
  const cm = Math.round((Number(mm) / 10) * 100) / 100;
  return Number.isInteger(cm) ? String(cm) : `${cm}`;
}

function formatQtyExpr(perSet, sets, spare, multiply = true) {
  if (!multiply) {
    const total = perSet + spare;
    return spare > 0 ? `${perSet} + ${spare}备 = ${total}` : `${total}`;
  }
  const total = perSet * sets + spare;
  if (sets <= 1 && spare === 0) return `${total}`;
  if (sets <= 1 && spare > 0) return `${perSet} + ${spare}备 = ${total}`;
  if (spare === 0) return `${perSet} × ${sets} = ${total}`;
  return `${perSet} × ${sets} + ${spare}备 = ${total}`;
}

export function exportExcelWorkbook(compiled, boundsMm, baseName = 'cut_list') {
  const XLSX = window.XLSX;
  if (!XLSX) {
    alert('SheetJS (xlsx.full.min.js) 未加载，无法导出 Excel。');
    return;
  }

  const order = compiled.order_meta || {};
  const sets = Math.max(1, parseInt(order.sets, 10) || 1);
  const customer = String(order.customer_name || '');
  const orderDate = String(order.order_date || '');
  const finish = String(order.profile_finish || '');
  const nameOverrides = order.profile_name_overrides || {};

  let boundsStr = '';
  if (boundsMm && Array.isArray(boundsMm.size) && boundsMm.size.length === 3) {
    const [sx, sy, sz] = boundsMm.size;
    boundsStr = `${Math.round(sx)} × ${Math.round(sz)} × ${Math.round(sy)} mm`;
  }

  const wb = XLSX.utils.book_new();

  // Sheet 1: 开料汇总
  const cutRows = [
    [`MayCAD 开料与加工单 ${boundsStr}`.trim()],
    [`客户: ${customer}`, `日期: ${orderDate}`, `型材: ${finish}`, `套数: ${sets} 套`],
    [],
    ['序号', '型材型号', '下料长度 (cm)', '下料长度 (mm)', '单套数量', '套数', '总数量', '数量表达式'],
  ];
  (compiled.cut_summary || []).forEach((r, idx) => {
    const specLabel = getProfileDisplaySpec(r, nameOverrides);
    const fullSpec = finish ? `${specLabel} ${finish}` : specLabel;
    cutRows.push([
      idx + 1,
      fullSpec,
      fmtCm(r.length_mm),
      Math.round(Number(r.length_mm) * 10) / 10,
      r.per_set_qty,
      sets,
      r.total_qty,
      formatQtyExpr(r.per_set_qty, sets, 0, true),
    ]);
  });
  const wsCut = XLSX.utils.aoa_to_sheet(cutRows);
  wsCut['!cols'] = [{ wch: 8 }, { wch: 18 }, { wch: 15 }, { wch: 15 }, { wch: 10 }, { wch: 8 }, { wch: 10 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsCut, '开料汇总');

  // Sheet 2: 五金配件
  const hwRows = [['类别', '名称', '规格', '单位', '单套/基准数', '乘套数', '备用量', '总数', '表达式']];
  const bom = compiled.hardware_bom || {};
  for (const h of bom.derived || []) {
    const perSet = Number(h.per_set_qty ?? h.net_qty ?? 0);
    const spare = Number(h.spare_qty || 0);
    hwRows.push([
      '工艺派生',
      h.name || '',
      h.spec || '',
      h.unit || '个',
      perSet,
      '是',
      spare,
      h.total_qty ?? (perSet * sets + spare),
      formatQtyExpr(perSet, sets, spare, true),
    ]);
  }
  for (const it of bom.extras || []) {
    const perSet = Number(it.per_set_qty ?? it.qty ?? 0);
    const mult = Boolean(it.multiply_by_sets);
    const spare = Number(it.spare_qty || 0);
    hwRows.push([
      '自定义配件',
      it.name || '',
      it.spec || '',
      it.unit || '个',
      perSet,
      mult ? '是' : '否',
      spare,
      (mult ? perSet * sets : perSet) + spare,
      formatQtyExpr(perSet, sets, spare, mult),
    ]);
  }
  const wsHw = XLSX.utils.aoa_to_sheet(hwRows);
  wsHw['!cols'] = [{ wch: 12 }, { wch: 24 }, { wch: 18 }, { wch: 8 }, { wch: 12 }, { wch: 8 }, { wch: 8 }, { wch: 10 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsHw, '五金配件');

  // Sheet 3: 加工明细
  const machRows = [['件号', '长度 (cm)', '长度 (mm)', '单套数量', '总数量', '端面攻丝', '侧面加工摘要']];
  for (const grp of compiled.machining_groups || []) {
    const ef = grp.end_features || {};
    const sTap = (ef.start || []).length;
    const eTap = (ef.end || []).length;
    const totalTap = sTap + eTap;
    let tapDesc = '无';
    if (sTap && eTap) {
      tapDesc = totalTap === 2 ? '两头攻丝' : `两头攻丝(左×${sTap}/右×${eTap})`;
    } else if (sTap || eTap) {
      tapDesc = totalTap > 1 ? `单端攻丝(×${totalTap})` : '单端攻丝';
    }
    const sideDesc = (grp.side_features || []).map((sf) => `${sf.face}面:${sf.op_type}@${sf.offset_mm}mm`).join('; ');
    machRows.push([
      grp.group_index,
      fmtCm(grp.length_mm),
      Math.round(Number(grp.length_mm) * 10) / 10,
      grp.per_set_qty,
      grp.total_qty,
      tapDesc,
      sideDesc || '无',
    ]);
  }
  const wsMach = XLSX.utils.aoa_to_sheet(machRows);
  wsMach['!cols'] = [{ wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 10 }, { wch: 20 }, { wch: 60 }];
  XLSX.utils.book_append_sheet(wb, wsMach, '加工明细');

  XLSX.writeFile(wb, `${baseName}_开料加工单.xlsx`);
}
