/**
 * Zero-dependency pure JS GIF89a encoder with a fixed 256-color palette
 * tuned for aluminum extrusion renders (6×6×6 color cube + 40 fine grayscale steps).
 *
 * No DOM dependencies — works identically in browser and Node.js.
 */

const CLEAR_CODE = 256;
const EOI_CODE = 257;
const MAX_TABLE_SIZE = 4096;
const HASH_SIZE = 5003; // Prime > 4096 for fast open-addressing LZW dictionary

/**
 * Build fixed 256-color RGB global palette:
 * - Indices 0..215: standard 6×6×6 RGB cube (steps: 0,51,102,153,204,255)
 * - Indices 216..255: 40 evenly spaced pure grayscale shades (0..255)
 */
export function buildAluminumPalette256() {
  const palette = new Uint8Array(256 * 3);
  let p = 0;
  for (let r = 0; r < 6; r++) {
    for (let g = 0; g < 6; g++) {
      for (let b = 0; b < 6; b++) {
        palette[p++] = r * 51;
        palette[p++] = g * 51;
        palette[p++] = b * 51;
      }
    }
  }
  for (let i = 0; i < 40; i++) {
    const v = Math.round((i / 39) * 255);
    palette[p++] = v;
    palette[p++] = v;
    palette[p++] = v;
  }
  return palette;
}

/**
 * Quantize an RGBA pixel buffer (length = width * height * 4) into 8-bit palette indices.
 * Low-saturation pixels map directly to the 40-level fine grayscale ramp to eliminate
 * color banding and inter-frame flicker on metallic aluminum profiles and crisp edges.
 */
export function quantizeRgbaToPaletteIndices(rgba, pixelCount) {
  const out = new Uint8Array(pixelCount);
  for (let i = 0, o = 0; i < pixelCount; i++, o += 4) {
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    const maxC = r > g ? (r > b ? r : b) : (g > b ? g : b);
    const minC = r < g ? (r < b ? r : b) : (g < b ? g : b);
    if (maxC - minC <= 10) {
      const gray = (r * 299 + g * 587 + b * 114 + 500) / 1000;
      out[i] = 216 + Math.round((gray / 255) * 39);
    } else {
      const ri = Math.round((r / 255) * 5);
      const gi = Math.round((g / 255) * 5);
      const bi = Math.round((b / 255) * 5);
      out[i] = ri * 36 + gi * 6 + bi;
    }
  }
  return out;
}

/**
 * Compress an array of 8-bit palette indices using standard variable-width GIF LZW
 * (initial code size = 8, Clear = 256, EOI = 257, max code = 4095).
 */
function lzwEncode(indices) {
  const chunks = [];
  let bitBuf = 0;
  let bitCount = 0;
  let outBuf = new Uint8Array(4096);
  let outPos = 0;

  const pushByte = (byte) => {
    outBuf[outPos++] = byte & 0xff;
    if (outPos >= outBuf.length) {
      chunks.push(outBuf);
      outBuf = new Uint8Array(4096);
      outPos = 0;
    }
  };

  let codeSize = 9;
  let maxCode = (1 << codeSize) - 1;
  let nextCode = EOI_CODE + 1;

  const emit = (code) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      pushByte(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  const hashKeys = new Int32Array(HASH_SIZE);
  const hashVals = new Int32Array(HASH_SIZE);
  hashKeys.fill(-1);

  const resetTable = () => {
    hashKeys.fill(-1);
    nextCode = EOI_CODE + 1;
    codeSize = 9;
    maxCode = (1 << codeSize) - 1;
  };

  emit(CLEAR_CODE);
  if (!indices.length) {
    emit(EOI_CODE);
    if (bitCount > 0) pushByte(bitBuf & 0xff);
    chunks.push(outBuf.subarray(0, outPos));
    return concatUint8(chunks);
  }

  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    let slot = ((key * 2654435761) >>> 0) % HASH_SIZE;
    let found = -1;
    while (hashKeys[slot] !== -1) {
      if (hashKeys[slot] === key) {
        found = hashVals[slot];
        break;
      }
      slot += 1;
      if (slot >= HASH_SIZE) slot = 0;
    }

    if (found !== -1) {
      prefix = found;
    } else {
      emit(prefix);
      if (nextCode < MAX_TABLE_SIZE) {
        if (nextCode > maxCode && codeSize < 12) {
          codeSize += 1;
          maxCode = (1 << codeSize) - 1;
        }
        hashKeys[slot] = key;
        hashVals[slot] = nextCode++;
      } else {
        emit(CLEAR_CODE);
        resetTable();
      }
      prefix = k;
    }
  }

  emit(prefix);
  emit(EOI_CODE);
  if (bitCount > 0) pushByte(bitBuf & 0xff);
  if (outPos > 0) chunks.push(outBuf.subarray(0, outPos));
  return concatUint8(chunks);
}

function concatUint8(parts) {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function writeAscii(bytes, str) {
  for (let i = 0; i < str.length; i++) bytes.push(str.charCodeAt(i));
}

function writeU16LE(bytes, v) {
  const n = v & 0xffff;
  bytes.push(n & 0xff, (n >>> 8) & 0xff);
}

function writeSubBlocks(chunks, data) {
  let off = 0;
  while (off < data.length) {
    const size = Math.min(255, data.length - off);
    const blk = new Uint8Array(size + 1);
    blk[0] = size;
    blk.set(data.subarray(off, off + size), 1);
    chunks.push(blk);
    off += size;
  }
  chunks.push(new Uint8Array([0x00]));
}

/**
 * Encode RGBA frames into a looping GIF89a binary Uint8Array.
 *
 * @param {Array<{rgba: Uint8ClampedArray|Uint8Array, delayCs?: number}>} frames
 * @param {number} width
 * @param {number} height
 * @param {Object} [options]
 * @param {number} [options.defaultDelayCs=6] - delay in 1/100s units
 * @param {number} [options.loop=0] - 0 = infinite loop
 * @returns {Uint8Array}
 */
export function encodeGif89a(frames, width, height, options = {}) {
  const w = Math.max(1, Math.round(Number(width) || 0));
  const h = Math.max(1, Math.round(Number(height) || 0));
  const pixelCount = w * h;
  if (!Array.isArray(frames) || !frames.length) {
    throw new Error('encodeGif89a requires at least 1 frame');
  }
  const defaultDelayCs = Math.max(2, Math.round(Number(options.defaultDelayCs) || 6));
  const loop = Number.isFinite(options.loop) ? Math.max(0, Math.round(options.loop)) : 0;

  const palette = buildAluminumPalette256();
  const chunks = [];

  // Header + Logical Screen Descriptor (256-color Global Color Table, bg index 255 = #ffffff)
  const head = [];
  writeAscii(head, 'GIF89a');
  writeU16LE(head, w);
  writeU16LE(head, h);
  head.push(0xf7, 255, 0x00);
  chunks.push(new Uint8Array(head));
  chunks.push(palette);

  // NETSCAPE2.0 Application Extension (infinite loop when loop=0)
  const ns = [];
  ns.push(0x21, 0xff, 0x0b);
  writeAscii(ns, 'NETSCAPE2.0');
  ns.push(0x03, 0x01);
  writeU16LE(ns, loop);
  ns.push(0x00);
  chunks.push(new Uint8Array(ns));

  // Encode each frame
  for (const frame of frames) {
    const rgba = frame?.rgba;
    if (!rgba || rgba.length < pixelCount * 4) {
      throw new Error(`Invalid RGBA buffer length (expected >= ${pixelCount * 4})`);
    }
    const delayCs = Math.max(2, Math.round(Number(frame?.delayCs ?? defaultDelayCs)));
    const indices = quantizeRgbaToPaletteIndices(rgba, pixelCount);
    const lzw = lzwEncode(indices);

    // Graphic Control Extension (disposal=1 keep previous frame) + Image Descriptor + LZW min code size (8)
    const hdr = [];
    hdr.push(0x21, 0xf9, 0x04, 0x04);
    writeU16LE(hdr, delayCs);
    hdr.push(0x00, 0x00);
    hdr.push(0x2c);
    writeU16LE(hdr, 0);
    writeU16LE(hdr, 0);
    writeU16LE(hdr, w);
    writeU16LE(hdr, h);
    hdr.push(0x00, 0x08);
    chunks.push(new Uint8Array(hdr));
    writeSubBlocks(chunks, lzw);
  }

  // GIF trailer
  chunks.push(new Uint8Array([0x3b]));
  return concatUint8(chunks);
}
