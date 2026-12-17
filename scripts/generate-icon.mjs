import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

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

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crc = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crc, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    for (let x = 0; x < width * 4; x++) {
      raw[y * stride + 1 + x] = rgba[y * width * 4 + x];
    }
  }

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pointInPolygon(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function renderIcon(size) {
  const k = size / 256;
  const rgba = new Uint8Array(size * size * 4);

  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || x >= size || y < 0 || y >= size) return;
    const idx = (y * size + x) * 4;
    rgba[idx] = r;
    rgba[idx + 1] = g;
    rgba[idx + 2] = b;
    rgba[idx + 3] = a;
  };

  const rad = 46 * k;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cx = Math.max(rad, Math.min(size - 1 - rad, x));
      const cy = Math.max(rad, Math.min(size - 1 - rad, y));
      const d = Math.hypot(x - cx, y - cy);
      if (d <= rad) {
        setPx(x, y, 22, 24, 29, 255);
      }
    }
  }

  const cx = 128 * k;
  const cy = 128 * k;
  const scale = 28 * k;
  const proj = (u, v, w) => [
    cx + (u - w) * scale * 0.866,
    cy + (u + w) * scale * 0.5 - v * scale,
  ];

  const faces = [];
  const gap = 0.08;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const a0 = -1.5 + i + gap;
      const a1 = -1.5 + i + 1 - gap;
      const b0 = -1.5 + j + gap;
      const b1 = -1.5 + j + 1 - gap;
      const parity = (i + j) % 2 === 0;

      faces.push({
        pts: [proj(a0, 1.5, b0), proj(a1, 1.5, b0), proj(a1, 1.5, b1), proj(a0, 1.5, b1)],
        fill: parity ? [236, 238, 242] : [48, 52, 60],
      });
      faces.push({
        pts: [proj(a0, b0, 1.5), proj(a1, b0, 1.5), proj(a1, b1, 1.5), proj(a0, b1, 1.5)],
        fill: parity ? [28, 31, 36] : [196, 200, 208],
      });
      faces.push({
        pts: [proj(1.5, a0, b0), proj(1.5, a1, b0), proj(1.5, a1, b1), proj(1.5, a0, b1)],
        fill: parity ? [168, 174, 184] : [18, 20, 24],
      });
    }
  }

  for (const face of faces) {
    const xs = face.pts.map((p) => p[0]);
    const ys = face.pts.map((p) => p[1]);
    const minX = Math.max(0, Math.floor(Math.min(...xs)));
    const maxX = Math.min(size - 1, Math.ceil(Math.max(...xs)));
    const minY = Math.max(0, Math.floor(Math.min(...ys)));
    const maxY = Math.min(size - 1, Math.ceil(Math.max(...ys)));
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        if (pointInPolygon(x + 0.5, y + 0.5, face.pts)) {
          setPx(x, y, face.fill[0], face.fill[1], face.fill[2], 255);
        }
      }
    }
  }

  return encodePng(size, size, rgba);
}

export async function generateRubiksIcon() {
  const outDir = path.join(rootDir, 'build');
  await fs.mkdir(outDir, { recursive: true });
  // 512px for macOS/Linux packaging (electron-builder requires >= 512x512 on macOS).
  await fs.writeFile(path.join(outDir, 'icon-512.png'), renderIcon(512));
  const pngBuf = renderIcon(256);
  await fs.writeFile(path.join(outDir, 'icon.png'), pngBuf);

  // Wrap 256x256 PNG inside a standard Windows ICO container (6-byte ICONDIR + 16-byte ICONDIRENTRY + PNG)
  const icoHeader = Buffer.alloc(22);
  icoHeader.writeUInt16LE(0, 0); // Reserved
  icoHeader.writeUInt16LE(1, 2); // Type: 1 = ICO
  icoHeader.writeUInt16LE(1, 4); // Image count: 1
  icoHeader.writeUInt8(0, 6); // Width: 0 means 256
  icoHeader.writeUInt8(0, 7); // Height: 0 means 256
  icoHeader.writeUInt8(0, 8); // Color count
  icoHeader.writeUInt8(0, 9); // Reserved
  icoHeader.writeUInt16LE(1, 10); // Color planes
  icoHeader.writeUInt16LE(32, 12); // Bits per pixel
  icoHeader.writeUInt32LE(pngBuf.length, 14); // Image data size
  icoHeader.writeUInt32LE(22, 18); // Offset of image data
  await fs.writeFile(path.join(outDir, 'icon.ico'), Buffer.concat([icoHeader, pngBuf]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  generateRubiksIcon().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
