/**
 * Single source of truth for the aluminum extrusion & accessory installation guide library.
 * Consumed by: guide.html (library & detail views), qrcode_svg.js, manual_renderer.js, and app.js.
 * Zero external dependencies, zero CDNs.
 */

export const PUBLIC_GUIDE_ORIGIN = 'https://maycad-machining-tool.pages.dev';

export const GUIDE_CATEGORIES = [
  { id: 'core', label: '核心连接工艺' },
  { id: 'accessory', label: '常用配件安装' },
];

export const GUIDE_CATALOG = [
  {
    code: 'A',
    category: 'core',
    isCoreProcess: true,
    process: 'countersunk_long_screw',
    title: '长螺丝沉头孔',
    shortTitle: '长螺丝沉头',
    subtitle: '外侧通孔穿入，拧入端面攻丝孔锁固',
    accentColor: '#d97706',
    bgColor: '#fffbeb',
    borderColor: '#b45309',
    textColor: '#92400e',
    video: 'long-screw.mp4',
    tags: ['长螺丝', '沉头孔', '端面攻丝', '主框架'],
    steps: [
      '确认母材外侧已加工沉头通孔，被接件端面中心孔已攻丝。',
      '将长螺丝从母材外侧通孔穿入，贯穿腔体对准被接件端面螺孔。',
      '用内六角扳手顺时针拧紧锁固，确保接头贴合无间隙。',
    ],
  },
  {
    code: 'B',
    category: 'core',
    isCoreProcess: true,
    process: 'through_short_screw_fastener',
    title: '短螺丝通孔弹扣',
    shortTitle: '短螺丝弹扣',
    subtitle: '弹性扣件槽口卡入，背面通孔拉紧锁死',
    accentColor: '#059669',
    bgColor: '#ecfdf5',
    borderColor: '#047857',
    textColor: '#065f46',
    video: 'short-screw.mp4',
    tags: ['短螺丝', '弹性扣件', '通孔', '弹扣'],
    steps: [
      '将弹性扣件从接缝内侧 T 型槽口卡入定位（无需从端头滑入）。',
      '将短螺丝从母材背面工艺通孔穿入，穿过腔体对准内侧弹性扣件。',
      '用内六角扳手拉紧锁死，确认两根型材贴合无间隙。',
    ],
  },
  {
    code: 'C1',
    category: 'core',
    isCoreProcess: true,
    process: 'double_whistle_hole',
    title: '口哨连接件·单面',
    shortTitle: '口哨·单面',
    subtitle: '30系后置/20·40系预埋螺母，单侧滑入锁紧',
    accentColor: '#4f46e5',
    bgColor: '#eef2ff',
    borderColor: '#4338ca',
    textColor: '#3730a3',
    video: 'whistle-single.mp4',
    tags: ['口哨连接件', '单面口哨', '后置螺母', '预埋螺母', '内置连接'],
    steps: [
      '放置螺母：30 系（3030/3060）使用后置螺母，可直接从母材槽口卡入定位；20 系（2020）与 40 系（4040/4080）使用预埋螺母，须在封端前从母材端头滑入槽内。',
      '将锁紧螺丝虚拧在口哨本体上，连同本体落入槽口并横向单侧滑入口哨孔。',
      '沿开孔型材轴向槽口伸入内六角扳手，向下拧紧锁紧螺丝。',
    ],
  },
  {
    code: 'C2',
    category: 'core',
    isCoreProcess: true,
    process: 'double_whistle_hole',
    title: '口哨连接件·双面',
    shortTitle: '口哨·双面',
    subtitle: '30系后置/20·40系预埋，双本体对向锁固',
    accentColor: '#e11d48',
    bgColor: '#fff1f2',
    borderColor: '#be123c',
    textColor: '#9f1239',
    video: 'whistle-double.mp4',
    tags: ['口哨连接件', '双面口哨', '后置螺母', '预埋螺母', '双向锁固'],
    steps: [
      '放置 2 颗螺母：30 系（3030/3060）使用后置螺母，可直接从接缝两侧槽口卡入定位；20 系（2020）与 40 系（4040/4080）使用预埋螺母，须在封端前从母材端头滑入分置接缝两侧；随后被接型材落位。',
      '将 2 个口哨本体分别从两侧落入槽口，对向横向滑入两侧口哨孔内。',
      '从上方沿两侧轴向槽口分别放入锁紧螺丝，依次向下拧紧锁固。',
    ],
  },

  // ---------------------------------------------------------------------------
  // 后续新增配件安装说明模板（将 .mp4 放入 frontend/assets/guides/ 后取消注释并修改即可生效）：
  // {
  //   code: 'P1',
  //   category: 'accessory',
  //   isCoreProcess: false,
  //   title: '直角角码安装',
  //   shortTitle: '角码',
  //   subtitle: '外置角码配 T 型螺栓与法兰螺母加固',
  //   accentColor: '#0284c7',
  //   bgColor: '#f0f9ff',
  //   borderColor: '#0369a1',
  //   textColor: '#075985',
  //   video: 'corner-bracket.mp4',
  //   tags: ['角码', '角件', '配件', '加固'],
  //   steps: [
  //     '将 T 型螺母提前放入对应铝型材槽内并移至拐角位置。',
  //     '贴紧两根型材后放上直角角码，对齐螺孔拧入螺栓。',
  //     '确认垂直度后对角拧紧，扣上角码装饰盖。',
  //   ],
  // },
  // ---------------------------------------------------------------------------
];

export const CORE_PROCESS_CODES = GUIDE_CATALOG.filter((it) => it.isCoreProcess).map((it) => it.code);

export function normalizeGuideBaseUrl(rawUrl) {
  return String(rawUrl || '').replace(/([^:]\/)\/+/g, '$1').replace(/\/+$/, '');
}

/**
 * Always returns the normalized public production URL for sharing or QR encoding.
 * - buildPublicGuideUrl()     -> 'https://maycad-machining-tool.pages.dev/guide.html'
 * - buildPublicGuideUrl('C2') -> 'https://maycad-machining-tool.pages.dev/guide.html?v=C2'
 */
export function buildPublicGuideUrl(code = null) {
  const base = normalizeGuideBaseUrl(`${PUBLIC_GUIDE_ORIGIN}/guide.html`);
  if (code === null || code === undefined || String(code).trim() === '') {
    return base;
  }
  const cleanCode = String(code).trim().toUpperCase();
  return `${base}?v=${encodeURIComponent(cleanCode)}`;
}

export function getGuideByCode(code, catalog = GUIDE_CATALOG) {
  const target = String(code || '').trim().toUpperCase();
  if (!target) return null;
  return (catalog || []).find((it) => String(it.code || '').toUpperCase() === target) || null;
}

/**
 * Return only categories that actually have at least 1 entry in `catalog`, preserving order.
 */
export function getAvailableCategories(catalog = GUIDE_CATALOG, categories = GUIDE_CATEGORIES) {
  const usedIds = new Set((catalog || []).map((it) => it.category));
  return (categories || []).filter((cat) => usedIds.has(cat.id));
}

/**
 * Filter guide catalog entries by category id ('all' or specific id) and keyword query
 * (matches title, shortTitle, subtitle, code, and tags case-insensitively).
 */
export function filterGuideCatalog({ category = 'all', query = '' } = {}, catalog = GUIDE_CATALOG) {
  const cat = String(category || 'all').trim();
  const q = String(query || '').trim().toLowerCase();
  return (catalog || []).filter((it) => {
    if (cat && cat !== 'all' && it.category !== cat) return false;
    if (!q) return true;
    const haystack = [
      it.code,
      it.title,
      it.shortTitle,
      it.subtitle,
      ...(Array.isArray(it.tags) ? it.tags : []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}
