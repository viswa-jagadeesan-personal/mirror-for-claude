// The Mirror for Claude logo, drawn in code so every size comes from one
// drawing: a play triangle facing its own reflection across a mirror line
// ("the player mirrors Claude"), cream #FAF9F5 on warm orange #D97757.
// Our own mark: it does not use Claude's or Anthropic's logo.
//   png(size)      full square, the mark in the middle 58% (phones cut their own shape)
//   maskPng(size)  white mark on see-through, Android status bar / notifications
//   roundPng(size) rounded square on see-through (windows, tray, add-on, pages)
//   ico()          Windows .ico (16, 20, 24, 32, 40, 48, 64, 256)
//   svg(opts)      the same drawing as SVG text
//   node app_icon.js --write   saves web_assets/logo.svg, logo.ico, logo-*.png,
//                              vscode_button/logo.png
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const NAME = 'Mirror for Claude';
const BG = [0xd9, 0x77, 0x57]; const MARK = [0xfa, 0xf9, 0xf5];
const HEX = { bg: '#D97757', mark: '#FAF9F5' };

// The mark in a 24 x 24 box. alpha: how strong the cream is (the reflection is fainter).
const LAYERS = [
  { alpha: 1, polys: [[[2.5, 5], [10.25, 12], [2.5, 19]]] },                       // the play triangle
  { alpha: 1, polys: [[[11.1, 2.5], [12.9, 2.5], [12.9, 21.5], [11.1, 21.5]]] },    // the mirror
  { alpha: 0.55, polys: [[[21.5, 5], [21.5, 19], [13.75, 12]]] },                  // its reflection
];

// SVG path text (M L Z only) -> polygons; kept for callers that draw other shapes.
function polygons(d) {
  const toks = d.match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:e-?\d+)?/g) || [];
  const polys = []; let cur = null; let x = 0; let y = 0; let cmd = ''; let i = 0;
  const num = () => Number(toks[i++]);
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    switch (cmd.toUpperCase()) {
      case 'M': { const a = num(); const b = num(); x = rel ? x + a : a; y = rel ? y + b : b; cur = [[x, y]]; polys.push(cur); cmd = rel ? 'l' : 'L'; break; }
      case 'L': { const a = num(); const b = num(); x = rel ? x + a : a; y = rel ? y + b : b; cur.push([x, y]); break; }
      case 'H': { const a = num(); x = rel ? x + a : a; cur.push([x, y]); break; }
      case 'V': { const b = num(); y = rel ? y + b : b; cur.push([x, y]); break; }
      case 'Z': { if (cur && cur.length) { x = cur[0][0]; y = cur[0][1]; } break; }
      default: throw new Error('app_icon: path command ' + cmd);
    }
  }
  return polys;
}

// A rounded square as one polygon, in pixels.
function roundRect(size, r) {
  const pts = []; const n = 10;
  const corners = [[size - r, r, -90], [size - r, size - r, 0], [r, size - r, 90], [r, r, 180]];
  for (const [cx, cy, a0] of corners) for (let k = 0; k <= n; k++) { const a = (a0 + 90 * k / n) * Math.PI / 180; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  return [pts];
}

const cache = new Map();
const crcTable = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}
function encode(size, raw, colorType) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = colorType;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// How much of each pixel the polygons cover (0..1), nonzero rule, S x S samples a pixel.
function coverage(size, polys, scale, off, S) {
  const cov = new Float32Array(size * size);
  const edges = [];
  for (const p of polys) for (let k = 0; k < p.length; k++) {
    const a = p[k]; const b = p[(k + 1) % p.length];
    const ax = a[0] * scale + off; const ay = a[1] * scale + off; const bx = b[0] * scale + off; const by = b[1] * scale + off;
    if (ay !== by) edges.push(ay < by ? [ax, ay, bx, by, 1] : [bx, by, ax, ay, -1]);
  }
  const w = 1 / (S * S);
  for (let row = 0; row < size * S; row++) {
    const sy = (row + 0.5) / S;
    const hits = [];
    for (const e of edges) if (sy >= e[1] && sy < e[3]) hits.push([e[0] + (sy - e[1]) * (e[2] - e[0]) / (e[3] - e[1]), e[4]]);
    if (!hits.length) continue;
    hits.sort((p, q) => p[0] - q[0]);
    let wind = 0; const py = Math.floor(sy) * size;
    for (let h = 0; h < hits.length - 1; h++) {
      wind += hits[h][1];
      if (!wind) continue;
      const c0 = Math.ceil(hits[h][0] * S - 0.5); const c1 = Math.ceil(hits[h + 1][0] * S - 0.5);
      for (let c = Math.max(0, c0); c < Math.min(size * S, c1); c++) cov[py + Math.floor(c / S)] += w;
    }
  }
  for (let i = 0; i < cov.length; i++) if (cov[i] > 1) cov[i] = 1;
  return cov;
}

// The mark's strength per pixel (0..1), its 24-box drawn over `span` pixels in the middle.
function markCover(size, spanPart) {
  const span = size * spanPart; const scale = span / 24; const off = (size - span) / 2;
  const S = size <= 48 ? 8 : 4;
  const out = new Float32Array(size * size);
  for (const l of LAYERS) {
    const cov = coverage(size, l.polys, scale, off, S);
    for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i], cov[i] * l.alpha);
  }
  return out;
}

function png(size) {
  size = Math.max(16, Math.min(1024, Math.round(size)));
  const key = 'sq' + size; if (cache.has(key)) return cache.get(key);
  const m = markCover(size, 0.58);
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    for (let x = 0; x < size; x++) { const a = m[y * size + x]; const o = row + 1 + x * 3; for (let k = 0; k < 3; k++) raw[o + k] = Math.round(BG[k] + (MARK[k] - BG[k]) * a); }
  }
  const out = encode(size, raw, 2); cache.set(key, out); return out;
}

// RGBA pixels of the rounded-square logo (corners see-through).
function roundRgba(size) {
  const key = 'rgba' + size; if (cache.has(key)) return cache.get(key);
  const bg = coverage(size, roundRect(size, size * 0.22), 1, 0, size <= 48 ? 8 : 4);
  const m = markCover(size, size <= 24 ? 0.74 : 0.64);
  const px = Buffer.alloc(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const a = m[i];
    for (let k = 0; k < 3; k++) px[i * 4 + k] = Math.round(BG[k] + (MARK[k] - BG[k]) * a);
    px[i * 4 + 3] = Math.round(255 * bg[i]);
  }
  cache.set(key, px); return px;
}
function roundPng(size) {
  size = Math.max(16, Math.min(1024, Math.round(size)));
  const key = 'round' + size; if (cache.has(key)) return cache.get(key);
  const px = roundRgba(size); const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) px.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const out = encode(size, raw, 6); cache.set(key, out); return out;
}

// The mark alone, white on see-through, for Android's status bar (only alpha counts).
function maskPng(size) {
  size = Math.max(16, Math.min(512, Math.round(size)));
  const key = 'mask' + size; if (cache.has(key)) return cache.get(key);
  const m = markCover(size, 0.92);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    for (let x = 0; x < size; x++) { const o = row + 1 + x * 4; raw[o] = raw[o + 1] = raw[o + 2] = 255; raw[o + 3] = Math.round(255 * m[y * size + x]); }
  }
  const out = encode(size, raw, 6); cache.set(key, out); return out;
}

// Windows icon: classic 32-bit bitmaps (System.Drawing and every Windows read them),
// 256 as PNG (the usual way for that size).
function ico(sizes = [16, 20, 24, 32, 40, 48, 64, 256]) {
  const imgs = sizes.map((s) => {
    if (s >= 256) return roundPng(s);
    const px = roundRgba(s); const maskRow = Math.ceil(s / 32) * 4;
    const head = Buffer.alloc(40); head.writeUInt32LE(40, 0); head.writeInt32LE(s, 4); head.writeInt32LE(s * 2, 8); head.writeUInt16LE(1, 12); head.writeUInt16LE(32, 14); head.writeUInt32LE(s * s * 4 + maskRow * s, 20);
    const bits = Buffer.alloc(s * s * 4);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4; const o = ((s - 1 - y) * s + x) * 4;
      bits[o] = px[i + 2]; bits[o + 1] = px[i + 1]; bits[o + 2] = px[i]; bits[o + 3] = px[i + 3];
    }
    return Buffer.concat([head, bits, Buffer.alloc(maskRow * s)]);
  });
  const dir = Buffer.alloc(6 + 16 * sizes.length); dir.writeUInt16LE(1, 2); dir.writeUInt16LE(sizes.length, 4);
  let off = dir.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i; dir[e] = s >= 256 ? 0 : s; dir[e + 1] = s >= 256 ? 0 : s; dir.writeUInt16LE(1, e + 4); dir.writeUInt16LE(32, e + 6);
    dir.writeUInt32LE(imgs[i].length, e + 8); dir.writeUInt32LE(off, e + 12); off += imgs[i].length;
  });
  return Buffer.concat([dir, ...imgs]);
}

// opts.round (default true): rounded square; false = full square; opts.bare: the mark only, in currentColor.
function svg(opts = {}) {
  const pts = (p) => p.map((q) => q.join(',')).join(' ');
  const mark = LAYERS.map((l) => l.polys.map((p) => `<polygon points="${pts(p)}"${l.alpha < 1 ? ` opacity="${l.alpha}"` : ''}/>`).join('')).join('');
  if (opts.bare) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${mark}</svg>`;
  const round = opts.round !== false;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><title>${NAME}</title>`
    + `<rect width="24" height="24"${round ? ' rx="5.3"' : ''} fill="${HEX.bg}"/>`
    + `<g fill="${HEX.mark}" transform="translate(${12 - 12 * 0.64} ${12 - 12 * 0.64}) scale(0.64)">${mark}</g></svg>`;
}

// Writes the logo files the players load (they are kept in git; run again after a change).
function writeAll(root = __dirname) {
  const files = {
    'web_assets/logo.svg': svg(),
    'web_assets/logo-mark.svg': svg({ bare: true }),
    'web_assets/logo.ico': ico(),
    'web_assets/logo-32.png': roundPng(32),
    'web_assets/logo-64.png': roundPng(64),
    'web_assets/logo-256.png': roundPng(256),
    'vscode_button/logo.png': roundPng(256),
  };
  for (const [rel, data] of Object.entries(files)) { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); }
  return Object.keys(files);
}

// The brand line at the top of pages the product writes (exports, reports): logo + name.
function brandHtml() {
  const src = 'data:image/svg+xml;base64,' + Buffer.from(svg()).toString('base64');
  return `<div class="mfc-brand" style="display:flex;align-items:center;gap:8px;font:600 13px 'Segoe UI',system-ui,sans-serif;color:${HEX.bg};margin:0 0 14px"><img src="${src}" width="20" height="20" alt="">${NAME}</div>`;
}
function faviconHtml() { return `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${Buffer.from(svg()).toString('base64')}">`; }

module.exports = { NAME, HEX, png, roundPng, maskPng, ico, svg, polygons, writeAll, brandHtml, faviconHtml };

if (require.main === module && process.argv.includes('--write')) console.log(writeAll().join('\n'));
