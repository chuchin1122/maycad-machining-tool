/**
 * Zero-dependency pure JS QR Code SVG generator (ISO/IEC 18004, Byte mode, ECC Level M)
 * + shared process video guide metadata and URL builder.
 * Zero external CDNs, works 100% offline.
 */

// Public production origin used for QR links when previewing on localhost / 127.0.0.1 / file:.
// Matches Cloudflare Pages deployment root (where `frontend/` is served at `/`).
export const PUBLIC_GUIDE_ORIGIN = 'https://maycad-machining-tool.pages.dev';

export const GUIDE_PROCESS_ORDER = ['A', 'B', 'C1', 'C2'];

export const GUIDE_PROCESS_META = {
  A: {
    code: 'A',
    process: 'countersunk_long_screw',
    file: 'long-screw.mp4',
    shortName: '长螺丝沉头',
    title: '长螺丝沉头孔',
    color: '#d97706',
    bg: '#fffbeb',
    border: '#b45309',
    textColor: '#92400e',
    steps: [
      '确认母材外侧已加工沉头通孔，被接件端面中心孔已攻丝。',
      '将长螺丝从母材外侧通孔穿入，贯穿腔体对准被接件端面螺孔。',
      '用内六角扳手顺时针拧紧锁固，确保接头贴合无间隙。',
    ],
  },
  B: {
    code: 'B',
    process: 'through_short_screw_fastener',
    file: 'short-screw.mp4',
    shortName: '短螺丝弹扣',
    title: '短螺丝通孔弹扣',
    color: '#059669',
    bg: '#ecfdf5',
    border: '#047857',
    textColor: '#065f46',
    steps: [
      '将弹性扣件从接缝内侧 T 型槽口卡入定位（无需从端头滑入）。',
      '将短螺丝从母材背面工艺通孔穿入，穿过腔体对准内侧弹性扣件。',
      '用内六角扳手拉紧锁死，确认两根型材贴合无间隙。',
    ],
  },
  C1: {
    code: 'C1',
    process: 'double_whistle_hole',
    file: 'whistle-single.mp4',
    shortName: '口哨·单面',
    title: '口哨连接件·单面',
    color: '#4f46e5',
    bg: '#eef2ff',
    border: '#4338ca',
    textColor: '#3730a3',
    steps: [
      '滑块螺母由母材端头滑入 T 型槽并移至接缝处，被接型材落位。',
      '将锁紧螺丝虚拧在口哨本体上，连同本体落入槽口并横向单侧滑入口哨孔。',
      '沿开孔型材轴向槽口伸入内六角扳手，向下拧紧锁紧螺丝。',
    ],
  },
  C2: {
    code: 'C2',
    process: 'double_whistle_hole',
    file: 'whistle-double.mp4',
    shortName: '口哨·双面',
    title: '口哨连接件·双面',
    color: '#e11d48',
    bg: '#fff1f2',
    border: '#be123c',
    textColor: '#9f1239',
    steps: [
      '将 2 颗滑块螺母由母材端头滑入 T 型槽，分别移至接缝两侧；被接型材落位。',
      '将 2 个口哨本体分别从两侧落入槽口，对向横向滑入两侧口哨孔内。',
      '从上方沿两侧轴向槽口分别放入锁紧螺丝，依次向下拧紧锁固。',
    ],
  },
};

function normalizeGuideBaseUrl(rawUrl) {
  return String(rawUrl || '').replace(/([^:]\/)\/+/g, '$1').replace(/\/+$/, '');
}

export function resolveGuideBaseInfo() {
  const pubOrigin = PUBLIC_GUIDE_ORIGIN.replace(/\/+$/, '');
  if (typeof window === 'undefined') {
    return {
      guideBaseUrl: normalizeGuideBaseUrl(`${pubOrigin || 'https://example.invalid'}/guide.html`),
      isLocalPreview: !pubOrigin,
    };
  }
  const loc = window.location;
  const host = String(loc.hostname || '').toLowerCase();
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '' || loc.protocol === 'file:';
  if (isLocal && pubOrigin) {
    // Always point QR codes to the production root URL (avoids /frontend/ mismatch on Live Server)
    return {
      guideBaseUrl: normalizeGuideBaseUrl(`${pubOrigin}/guide.html`),
      isLocalPreview: false,
    };
  }
  const basePath = loc.pathname.replace(/\/[^/]*$/, '/');
  const origin = loc.origin && loc.origin !== 'null' ? loc.origin.replace(/\/+$/, '') : '';
  return {
    guideBaseUrl: normalizeGuideBaseUrl(`${origin}${basePath}guide.html`),
    isLocalPreview: isLocal,
  };
}

export function buildGuideUrl(code, guideBaseUrl = null) {
  const safeCode = GUIDE_PROCESS_META[code] ? code : 'A';
  const base = normalizeGuideBaseUrl(guideBaseUrl || resolveGuideBaseInfo().guideBaseUrl);
  return `${base}?v=${encodeURIComponent(safeCode)}`;
}

// ============================================================================
// ISO/IEC 18004 QR Code Encoder (Byte Mode, ECC Level M, Versions 1..10)
// ============================================================================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGf() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(dataBytes, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < dataBytes.length; i++) {
    const factor = dataBytes[i] ^ rem[0];
    for (let j = 0; j < ecLen - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecLen - 1] = gfMul(gen[ecLen], factor);
  }
  return rem;
}

// Version 1..10 specs for ECC Level M
// [dataCapBytes, ecPerBlock, b1Count, b1DataLen, b2Count, b2DataLen, alignCenters]
const QR_SPECS_M = [
  null,
  [14, 10, 1, 16, 0, 0, []],
  [26, 16, 1, 28, 0, 0, [6, 18]],
  [42, 26, 1, 44, 0, 0, [6, 22]],
  [62, 18, 2, 32, 0, 0, [6, 26]],
  [84, 24, 2, 43, 0, 0, [6, 30]],
  [106, 16, 4, 27, 0, 0, [6, 34]],
  [122, 18, 4, 31, 0, 0, [6, 22, 38]],
  [152, 22, 2, 38, 2, 39, [6, 24, 42]],
  [180, 22, 3, 36, 2, 37, [6, 26, 46]],
  [213, 26, 4, 43, 1, 44, [6, 28, 50]],
];

function utf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') {
    return Array.from(new TextEncoder().encode(String(str)));
  }
  const s = unescape(encodeURIComponent(String(str)));
  const out = [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  return out;
}

function bchFormatInfo(maskId) {
  // ECC Level M = 00 (bits 4..3), maskId = bits 2..0
  const data = (0b00 << 3) | (maskId & 0x7);
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionInfo(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i--) {
    if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function encodeDataCodewords(bytes, version, spec) {
  const [, , b1Cnt, b1Len, b2Cnt, b2Len] = spec;
  const totalDataCw = b1Cnt * b1Len + b2Cnt * b2Len;
  const totalDataBits = totalDataCw * 8;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  // Mode indicator: Byte (0100)
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for v1..9, 16 bits for v10+
  pushBits(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) pushBits(b, 8);

  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, totalDataBits - bits.length);
  for (let i = 0; i < termLen; i++) bits.push(0);

  // Byte alignment
  while (bits.length % 8 !== 0) bits.push(0);

  const cw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    cw.push(v);
  }

  // Pad codewords 0xEC, 0x11
  let toggle = true;
  while (cw.length < totalDataCw) {
    cw.push(toggle ? 0xec : 0x11);
    toggle = !toggle;
  }
  return cw;
}

function buildFinalBitStream(dataCw, spec) {
  const [, ecPerBlock, b1Cnt, b1Len, b2Cnt, b2Len] = spec;
  const blocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (let i = 0; i < b1Cnt; i++) {
    const blk = dataCw.slice(offset, offset + b1Len);
    offset += b1Len;
    blocks.push(blk);
    ecBlocks.push(rsComputeEc(blk, ecPerBlock));
  }
  for (let i = 0; i < b2Cnt; i++) {
    const blk = dataCw.slice(offset, offset + b2Len);
    offset += b2Len;
    blocks.push(blk);
    ecBlocks.push(rsComputeEc(blk, ecPerBlock));
  }

  const interleaved = [];
  const maxDataLen = Math.max(b1Len, b2Len);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of blocks) {
      if (i < blk.length) interleaved.push(blk[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      interleaved.push(ec[i]);
    }
  }

  const bits = [];
  for (const byte of interleaved) {
    for (let i = 7; i >= 0; i--) bits.push((byte >> i) & 1);
  }
  return bits;
}

function maskBit(maskId, r, c) {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function computePenalty(mat) {
  const n = mat.length;
  let score = 0;

  // N1: 5+ consecutive same color in row or col
  for (let r = 0; r < n; r++) {
    let run = 1;
    for (let c = 1; c < n; c++) {
      if (mat[r][c] === mat[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }
  for (let c = 0; c < n; c++) {
    let run = 1;
    for (let r = 1; r < n; r++) {
      if (mat[r][c] === mat[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) score += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) score += 3 + (run - 5);
  }

  // N2: 2x2 same-color blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // N3: finder-like patterns 10111010000 or 00001011101
  const matchP = (arr, i) => {
    const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    let m1 = true;
    let m2 = true;
    for (let k = 0; k < 11; k++) {
      if (arr[i + k] !== p1[k]) m1 = false;
      if (arr[i + k] !== p2[k]) m2 = false;
    }
    return m1 || m2;
  };
  for (let r = 0; r < n; r++) {
    for (let c = 0; c <= n - 11; c++) {
      if (matchP(mat[r], c)) score += 40;
    }
  }
  const colArr = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    for (let r = 0; r < n; r++) colArr[r] = mat[r][c];
    for (let r = 0; r <= n - 11; r++) {
      if (matchP(colArr, r)) score += 40;
    }
  }

  // N4: dark module balance
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) dark += mat[r][c];
  }
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

function createBaseMatrix(version, alignCenters) {
  const n = 17 + 4 * version;
  const mat = Array.from({ length: n }, () => new Uint8Array(n));
  const reserved = Array.from({ length: n }, () => new Uint8Array(n));

  const setFn = (r, c, v) => {
    if (r < 0 || r >= n || c < 0 || c >= n) return;
    mat[r][c] = v ? 1 : 0;
    reserved[r][c] = 1;
  };

  // Finder patterns + 1-module white separator
  const drawFinder = (r0, c0) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        );
        setFn(r, c, dark ? 1 : 0);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    if (!reserved[6][i]) setFn(6, i, i % 2 === 0 ? 1 : 0);
    if (!reserved[i][6]) setFn(i, 6, i % 2 === 0 ? 1 : 0);
  }

  // Alignment patterns
  for (const r0 of alignCenters) {
    for (const c0 of alignCenters) {
      if (reserved[r0][c0]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFn(r0 + dr, c0 + dc, dark ? 1 : 0);
        }
      }
    }
  }

  // Dark module
  setFn(n - 8, 8, 1);

  // Reserve format info areas
  for (let i = 0; i <= 8; i++) {
    if (!reserved[8][i]) reserved[8][i] = 1;
    if (!reserved[i][8]) reserved[i][8] = 1;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][n - 1 - i] = 1;
  }
  for (let i = 0; i < 7; i++) {
    reserved[n - 1 - i][8] = 1;
  }

  // Version info for version >= 7
  if (version >= 7) {
    const vInfo = bchVersionInfo(version);
    for (let i = 0; i < 18; i++) {
      const bit = (vInfo >> i) & 1;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFn(b, a, bit);
      setFn(a, b, bit);
    }
  }

  return { n, mat, reserved };
}

function writeFormatInfo(mat, maskId) {
  const n = mat.length;
  const fmt = bchFormatInfo(maskId);
  // Bit 14 (MSB) placed first according to ISO/IEC 18004
  const getBit = (idx) => (fmt >> idx) & 1;

  // Top-left around finder
  const tlCoords = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = tlCoords[i];
    mat[r][c] = getBit(14 - i);
  }

  // Bottom-left vertical (bits 14..8) & top-right horizontal (bits 7..0)
  for (let i = 0; i < 7; i++) {
    mat[n - 1 - i][8] = getBit(14 - i);
  }
  for (let i = 0; i < 8; i++) {
    mat[8][n - 8 + i] = getBit(7 - i);
  }
}

/**
 * Build boolean 2D matrix (0/1 Uint8Array rows) for a QR code encoding `text`.
 */
export function buildQrMatrix(text) {
  const bytes = utf8Bytes(text);
  let version = 0;
  for (let v = 1; v < QR_SPECS_M.length; v++) {
    if (bytes.length <= QR_SPECS_M[v][0]) {
      version = v;
      break;
    }
  }
  if (!version) {
    throw new Error(`QR 内容过长 (${bytes.length} bytes > 213 bytes)`);
  }

  const spec = QR_SPECS_M[version];
  const dataCw = encodeDataCodewords(bytes, version, spec);
  const bits = buildFinalBitStream(dataCw, spec);
  const { n, mat: baseMat, reserved } = createBaseMatrix(version, spec[6]);

  // Place data bits in upward/downward 2-column zig-zag
  let bitIdx = 0;
  let upward = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col--; // Skip vertical timing column
    for (let step = 0; step < n; step++) {
      const r = upward ? n - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = col - dx;
        if (!reserved[r][c]) {
          baseMat[r][c] = bitIdx < bits.length ? bits[bitIdx++] : 0;
        }
      }
    }
    upward = !upward;
  }

  // Choose best mask by penalty score
  let bestMat = null;
  let bestScore = Infinity;
  let bestMask = 0;
  for (let m = 0; m < 8; m++) {
    const candidate = baseMat.map((row) => new Uint8Array(row));
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        if (!reserved[r][c] && maskBit(m, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatInfo(candidate, m);
    const score = computePenalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMat = candidate;
      bestMask = m;
    }
  }

  return {
    version,
    size: n,
    mask: bestMask,
    modules: bestMat,
  };
}

/**
 * Render a pure vector SVG <g> containing a crisp QR code with a 4-module quiet zone.
 */
export function renderQrSvgGroup(url, x, y, size, fg = '#0f172a', bg = '#ffffff') {
  const { size: n, modules } = buildQrMatrix(url);
  const quiet = 4;
  const totalMods = n + quiet * 2;
  const cell = size / totalMods;

  let d = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (modules[r][c] === 1) {
        const start = c;
        while (c < n && modules[r][c] === 1) c++;
        const len = c - start;
        const px = (x + (start + quiet) * cell).toFixed(2);
        const py = (y + (r + quiet) * cell).toFixed(2);
        const pw = (len * cell).toFixed(2);
        const ph = cell.toFixed(2);
        d += `M${px} ${py}h${pw}v${ph}h-${pw}z`;
      } else {
        c++;
      }
    }
  }

  return (
    `<g>` +
    `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${size.toFixed(2)}" height="${size.toFixed(2)}" fill="${bg}"/>` +
    `<path d="${d}" fill="${fg}" shape-rendering="crispEdges"/>` +
    `</g>`
  );
}
