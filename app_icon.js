// The player app's icon as PNG, drawn in code: Claude's spark (the exact path
// of claude-logo.svg in the Claude Code add-on) in cream #FAF9F5 on Claude's
// orange #D97757, the look of the add-on's claude-logo.png. The spark sits in
// the middle 58%, so phones may cut the square to a circle, squircle or
// rounded square ("maskable") without touching it. png(size) -> Buffer.
const zlib = require('zlib');

// viewBox 0 0 24 24, fill-rule nonzero.
const SPARK = 'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z';
const BG = [0xd9, 0x77, 0x57]; const MARK = [0xfa, 0xf9, 0xf5];

// The path as closed polygons (only M L H V A Z and lower case occur; the one
// tiny arc, 0.7 units long, is drawn as its chord).
function polygons(d) {
  const toks = d.match(/[a-zA-Z]|-?(?:\d*\.\d+|\d+\.?)(?:e-?\d+)?/g);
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
      case 'A': {
        i += 3;   // rx ry rotation
        // The two flags may come as one token ("01"), or glued to the next number ("011.5").
        const f = toks[i++];
        if (f.length === 1) i++; else if (f.length > 2) { i--; toks[i] = f.slice(2); }
        const a = num(); const b = num(); x = rel ? x + a : a; y = rel ? y + b : b; cur.push([x, y]); break;
      }
      case 'Z': { if (cur && cur.length) { x = cur[0][0]; y = cur[0][1]; } break; }
      default: throw new Error('app_icon: path command ' + cmd);
    }
  }
  return polys;
}
const SHAPE = polygons(SPARK);

const cache = new Map();
const crcTable = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}

// How much of each pixel the spark covers (0..1), nonzero rule, S x S samples a pixel.
function coverage(size, scale, off, S) {
  const cov = new Float32Array(size * size);
  const edges = [];
  for (const p of SHAPE) for (let k = 0; k < p.length; k++) {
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
      // samples at x = (col + 0.5) / S inside [hits[h], hits[h+1])
      const c0 = Math.ceil(hits[h][0] * S - 0.5); const c1 = Math.ceil(hits[h + 1][0] * S - 0.5);
      for (let c = Math.max(0, c0); c < Math.min(size * S, c1); c++) cov[py + Math.floor(c / S)] += w;
    }
  }
  return cov;
}

function png(size) {
  size = Math.max(16, Math.min(1024, Math.round(size)));
  if (cache.has(size)) return cache.get(size);
  const span = size * 0.58; const scale = span / 24; const off = (size - span) / 2;
  const cov = coverage(size, scale, off, 4);
  const raw = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1); raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const a = Math.min(1, cov[y * size + x]); const o = row + 1 + x * 3;
      for (let k = 0; k < 3; k++) raw[o + k] = Math.round(BG[k] + (MARK[k] - BG[k]) * a);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const out = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  cache.set(size, out);
  return out;
}

// The spark alone, white on see-through (RGBA), for Android's status bar and
// notification icon (Android uses only the shape's alpha). Fills 92% of the square.
function maskPng(size) {
  size = Math.max(16, Math.min(512, Math.round(size)));
  const key = 'mask' + size; if (cache.has(key)) return cache.get(key);
  const span = size * 0.92; const cov = coverage(size, span / 24, (size - span) / 2, 4);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1); raw[row] = 0;
    for (let x = 0; x < size; x++) { const o = row + 1 + x * 4; raw[o] = raw[o + 1] = raw[o + 2] = 255; raw[o + 3] = Math.round(255 * Math.min(1, cov[y * size + x])); }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  const out = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  cache.set(key, out);
  return out;
}

module.exports = { png, maskPng, polygons };
