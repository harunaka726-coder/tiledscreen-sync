// Renders the four-tile logo into the PWA icon PNGs (no dependencies). Run: node scripts/make-icons.mjs
import { writeFileSync, mkdirSync } from 'fs';
import { deflateSync } from 'zlib';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '../public/icons');

const BG = [0xf7, 0xf5, 0xf0];
const INK = [0x1f, 0x1f, 0x1f];
const ACCENT = [0x2b, 0x5b, 0x84];
const WHITE = [0xff, 0xff, 0xff];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, rgb) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    rgb.copy(raw, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Signed distance from (px, py) to a rounded rect centred at (cx, cy). */
function roundRectDist(px, py, cx, cy, half, r) {
  const qx = Math.abs(px - cx) - (half - r);
  const qy = Math.abs(py - cy) - (half - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Signed distance from (px, py) to a polygon given as [[x, y], ...]. */
function polyDist(px, py, v) {
  let d = Infinity;
  let inside = false;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    const [ax, ay] = v[i];
    const [bx, by] = v[j];
    const ex = bx - ax;
    const ey = by - ay;
    const wx = px - ax;
    const wy = py - ay;
    const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t));
    if (ay > py !== by > py && px < ax + ((py - ay) * ex) / ey) inside = !inside;
  }
  return inside ? -d : d;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** logoScale: logo width as a fraction of the icon (smaller for maskable safe zone). */
function render(size, logoScale) {
  const rgb = Buffer.alloc(size * size * 3);
  const logo = size * logoScale;
  const gap = (logo * 8) / 88;
  const tile = (logo - gap) / 2;
  const radius = (tile * 14) / 40;
  const x0 = (size - logo) / 2;
  const centres = [
    [x0 + tile / 2, x0 + tile / 2],
    [x0 + tile * 1.5 + gap, x0 + tile / 2],
    [x0 + tile / 2, x0 + tile * 1.5 + gap],
    [x0 + tile * 1.5 + gap, x0 + tile * 1.5 + gap],
  ];
  const tiles = [
    { c: centres[0], color: INK, r: radius },
    { c: centres[1], color: ACCENT, r: tile / 2 },
    { c: centres[2], color: mix(BG, INK, 0.55), r: radius },
    { c: centres[3], color: mix(BG, INK, 0.3), r: radius },
  ];
  // Play triangle inside the accent circle, nudged right so it looks optically centred.
  const [pcx, pcy] = centres[1];
  const R = tile / 2;
  const play = [
    [pcx - 0.3 * R, pcy - 0.42 * R],
    [pcx - 0.3 * R, pcy + 0.42 * R],
    [pcx + 0.46 * R, pcy],
  ];
  const playRound = 0.06 * R;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let color = BG;
      for (const t of tiles) {
        const d = roundRectDist(x + 0.5, y + 0.5, t.c[0], t.c[1], tile / 2, t.r);
        const cover = Math.min(1, Math.max(0, 0.5 - d));
        if (cover > 0) color = mix(color, t.color, cover);
      }
      const dPlay = polyDist(x + 0.5, y + 0.5, play) - playRound;
      const playCover = Math.min(1, Math.max(0, 0.5 - dPlay));
      if (playCover > 0) color = mix(color, WHITE, playCover);
      const i = (y * size + x) * 3;
      rgb[i] = Math.round(color[0]);
      rgb[i + 1] = Math.round(color[1]);
      rgb[i + 2] = Math.round(color[2]);
    }
  }
  return png(size, rgb);
}

mkdirSync(OUT, { recursive: true });
const files = {
  'icon-192.png': render(192, 0.6),
  'icon-512.png': render(512, 0.6),
  'maskable-512.png': render(512, 0.46),
  'apple-touch-icon.png': render(180, 0.56),
  'favicon-32.png': render(32, 0.82),
};
for (const [name, data] of Object.entries(files)) writeFileSync(join(OUT, name), data);
console.log(`wrote ${Object.keys(files).join(', ')} to ${OUT}`);
