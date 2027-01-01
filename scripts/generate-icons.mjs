import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SIZES = [16, 32, 48, 96, 128];
const OUT_DIR = path.resolve(import.meta.dirname, '../public/icon');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function sdfRoundedRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function renderIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const scale = size / 128;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      // Sample in 128x128 coordinate space
      const x = (px + 0.5) / scale;
      const y = (py + 0.5) / scale;

      const bgSdf = sdfRoundedRect(x, y, 64, 64, 62, 62, 28);
      const aa = Math.max(0, Math.min(1, 0.5 - bgSdf * scale));

      if (aa <= 0) continue;

      // Gradient #2563EB -> #4F46E5
      const t = Math.max(0, Math.min(1, (x + y) / 256));
      let r = 37 + (79 - 37) * t;
      let g = 99 + (70 - 99) * t;
      let b = 235 + (229 - 235) * t;

      // Inner shield ring (soft rounded polygon approximation)
      const shieldRadius = y < 62 ? 34 : 34 * Math.max(0.05, 1 - Math.pow((y - 62) / 48, 1.65));
      const inShieldTop = y >= 24 && y <= 106;
      const dx = Math.abs(x - 64);
      const shieldTopY = 24 + (dx / 34) * 12;
      const insideShield = inShieldTop && y >= shieldTopY && dx <= shieldRadius;

      if (insideShield) {
        // subtle translucent fill
        r = r * 0.84 + 255 * 0.16;
        g = g * 0.84 + 255 * 0.16;
        b = b * 0.84 + 255 * 0.16;
      }

      // Shield border
      const distSide = Math.abs(dx - shieldRadius);
      const distTop = Math.abs(y - shieldTopY);
      const onBorder =
        (y >= shieldTopY - 3 && y <= 106 && distSide <= 3.4) ||
        (dx <= 35 && distTop <= 3.4);
      if (onBorder) {
        r = 255;
        g = 255;
        b = 255;
      }

      // Crisp checkmark
      const d1 = distToSegment(x, y, 49, 64, 60, 75);
      const d2 = distToSegment(x, y, 60, 75, 80, 53);
      const checkDist = Math.min(d1, d2);
      const checkAlpha = Math.max(0, Math.min(1, (5.2 - checkDist) * scale + 0.5));
      if (checkAlpha > 0) {
        r = r * (1 - checkAlpha) + 255 * checkAlpha;
        g = g * (1 - checkAlpha) + 255 * checkAlpha;
        b = b * (1 - checkAlpha) + 255 * checkAlpha;
      }

      const idx = (py * size + px) * 4;
      buf[idx] = Math.round(r);
      buf[idx + 1] = Math.round(g);
      buf[idx + 2] = Math.round(b);
      buf[idx + 3] = Math.round(aa * 255);
    }
  }

  return encodePng(size, size, buf);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = renderIcon(size);
  writeFileSync(path.join(OUT_DIR, `${size}.png`), png);
  console.log(`Generated ${size}.png (${png.length} bytes)`);
}
