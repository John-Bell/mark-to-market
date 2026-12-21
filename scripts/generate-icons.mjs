#!/usr/bin/env node
/**
 * Repeatable zero-dependency PNG icon generator for Mark to Market.
 * Generates opaque dark-terminal (#0B0D12) icons with the geometric
 * emerald-long / violet-short crossing mark matching public/icon.svg.
 *
 * Outputs:
 *   - public/apple-touch-icon.png (180x180, fully opaque #0B0D12 background)
 *   - public/icon-192.png (192x192)
 *   - public/icon-512.png (512x512)
 */
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, '..', 'public');

const COLORS = {
  bg: [11, 13, 18],        // #0B0D12
  card: [20, 24, 33],      // #141821
  border: [35, 42, 56],    // #232A38
  long: [16, 185, 129],    // #10B981
  short: [139, 92, 246],   // #8B5CF6
};

// Polyline coordinates in 0..128 viewBox space matching public/icon.svg
const LONG_PATH = [
  [32, 82],
  [54, 58],
  [70, 72],
  [96, 42],
];

const SHORT_PATH = [
  [32, 46],
  [54, 68],
  [70, 54],
  [96, 86],
];

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distToPolyline(px, py, pts) {
  let minD = Infinity;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const d = distToSegment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < minD) minD = d;
  }
  return minD;
}

function sdfRoundedRect(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - (halfW - r);
  const qy = Math.abs(py - cy) - (halfH - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function mixColor(dst, src, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    dst[0] * (1 - a) + src[0] * a,
    dst[1] * (1 - a) + src[1] * a,
    dst[2] * (1 - a) + src[2] * a,
  ];
}

function renderIconRGBA(size) {
  const buf = Buffer.alloc(size * size * 4);
  const scale = 128 / size;
  // 2x2 supersampling for crisp edges
  const offsets = [0.25, 0.75];
  const strokeHalfWidth = 3.2;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;

      for (const oy of offsets) {
        for (const ox of offsets) {
          const vx = (x + ox) * scale;
          const vy = (y + oy) * scale;

          // Base opaque #0B0D12 canvas
          let color = COLORS.bg;

          // Inner dark slate card: x=10..118, y=10..118, rx=16
          const cardSdf = sdfRoundedRect(vx, vy, 64, 64, 54, 54, 16);
          if (cardSdf <= 1.2) {
            const fillAlpha = Math.max(0, Math.min(1, 0.5 - cardSdf));
            color = mixColor(color, COLORS.card, fillAlpha);
            // 2px border stroke along perimeter
            const borderDist = Math.abs(cardSdf);
            if (borderDist < 1.3) {
              const borderAlpha = Math.max(0, Math.min(1, 1.15 - borderDist));
              color = mixColor(color, COLORS.border, borderAlpha);
            }
          }

          // Subtle horizontal reference hairline at y=64 inside card
          if (vx >= 24 && vx <= 104) {
            const gridDist = Math.abs(vy - 64);
            if (gridDist < 0.8) {
              color = mixColor(color, COLORS.border, 0.55 * (1 - gridDist / 0.8));
            }
          }

          // Emerald LONG rising trajectory
          const dLong = distToPolyline(vx, vy, LONG_PATH);
          if (dLong < strokeHalfWidth + 1.0) {
            const alpha = Math.max(0, Math.min(1, strokeHalfWidth + 0.5 - dLong));
            color = mixColor(color, COLORS.long, alpha);
          }

          // Electric Violet SHORT crossing trajectory
          const dShort = distToPolyline(vx, vy, SHORT_PATH);
          if (dShort < strokeHalfWidth + 1.0) {
            const alpha = Math.max(0, Math.min(1, strokeHalfWidth + 0.5 - dShort));
            color = mixColor(color, COLORS.short, alpha);
          }

          rAcc += color[0];
          gAcc += color[1];
          bAcc += color[2];
        }
      }

      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(rAcc / 4);
      buf[idx + 1] = Math.round(gAcc / 4);
      buf[idx + 2] = Math.round(bAcc / 4);
      buf[idx + 3] = 255; // Fully opaque
    }
  }

  return buf;
}

// CRC32 table for PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: Truecolor RGB (opaque, smaller & iOS-friendly)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < width; x += 1) {
      const srcIdx = (y * width + x) * 4;
      const dstIdx = rowStart + 1 + x * 3;
      raw[dstIdx] = rgba[srcIdx];
      raw[dstIdx + 1] = rgba[srcIdx + 1];
      raw[dstIdx + 2] = rgba[srcIdx + 2];
    }
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

const TARGETS = [
  { file: 'apple-touch-icon.png', size: 180 },
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
];

for (const { file, size } of TARGETS) {
  const rgba = renderIconRGBA(size);
  const png = encodePNG(size, size, rgba);
  const outPath = resolve(PUBLIC_DIR, file);
  writeFileSync(outPath, png);
  console.log(`Generated ${file} (${size}x${size}, ${png.length} bytes)`);
}
