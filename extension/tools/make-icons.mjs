/* Generates the extension icons without any image library.
   Run: node extension/tools/make-icons.mjs
   Draws a rounded amber tile with a dark downward "drop" arrow — the same
   amber used across sikandar.in. */

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "icons");

const AMBER = [255, 177, 0];
const INK = [20, 16, 10];
const TRANSPARENT = [0, 0, 0, 0];

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

function encodePng(size, pixelAt) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixelAt(x, y);
      const offset = y * (size * 4 + 1) + 1 + x * 4;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function draw(size) {
  const radius = size * 0.22;
  const inset = size * 0.06;
  const centre = size / 2;
  return (x, y) => {
    // rounded-square mask
    const px = x + 0.5;
    const py = y + 0.5;
    const dx = Math.max(inset + radius - px, 0, px - (size - inset - radius));
    const dy = Math.max(inset + radius - py, 0, py - (size - inset - radius));
    if (Math.hypot(dx, dy) > radius) return TRANSPARENT;

    // downward arrow: shaft + head
    const shaftHalf = size * 0.075;
    const shaftTop = size * 0.24;
    const shaftBottom = size * 0.52;
    const headHalf = size * 0.24;
    const headTop = size * 0.5;
    const headBottom = size * 0.78;
    const onShaft = Math.abs(px - centre) <= shaftHalf && py >= shaftTop && py <= shaftBottom;
    let onHead = false;
    if (py >= headTop && py <= headBottom) {
      const t = (py - headTop) / (headBottom - headTop);
      onHead = Math.abs(px - centre) <= headHalf * (1 - t);
    }
    // basin line under the arrow
    const onBase =
      Math.abs(py - size * 0.86) <= Math.max(1, size * 0.035) &&
      Math.abs(px - centre) <= size * 0.28;

    return onShaft || onHead || onBase ? [...INK, 255] : [...AMBER, 255];
  };
}

mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const file = join(outDir, `icon${size}.png`);
  writeFileSync(file, encodePng(size, draw(size)));
  console.log("wrote", file);
}
