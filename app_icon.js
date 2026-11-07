// The player app's icon as PNG, drawn in code: dark square (#252526, the
// player's background), orange disc (#D97758, the usage bar's colour) with a
// white play mark. Everything important sits inside the middle 80%, so phones
// may cut it to a circle or rounded square ("maskable"). png(size) -> Buffer.
const zlib = require('zlib');

const cache = new Map();
const crcTable = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
function crc(buf) { let c = -1; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}

function png(size) {
  size = Math.max(16, Math.min(1024, Math.round(size)));
  if (cache.has(size)) return cache.get(size);
  const bg = [0x25, 0x25, 0x26]; const disc = [0xd9, 0x77, 0x58]; const mark = [0xff, 0xff, 0xff];
  const cx = size / 2; const cy = size / 2; const R = size * 0.34;
  // play triangle, a little right of centre so it looks centred
  const tri = [[cx - R * 0.36, cy - R * 0.5], [cx - R * 0.36, cy + R * 0.5], [cx + R * 0.52, cy]];
  const side = (p, a, b) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const inTri = (p) => { const s1 = side(p, tri[0], tri[1]); const s2 = side(p, tri[1], tri[2]); const s3 = side(p, tri[2], tri[0]); return (s1 <= 0 && s2 <= 0 && s3 <= 0) || (s1 >= 0 && s2 >= 0 && s3 >= 0); };
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const S = 4; // 4 x 4 samples a pixel: smooth edges
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1); raw[row] = 0;
    for (let x = 0; x < size; x++) {
      let r = 0; let g = 0; let b = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const p = [x + (sx + 0.5) / S, y + (sy + 0.5) / S];
        const c = inTri(p) ? mark : (p[0] - cx) ** 2 + (p[1] - cy) ** 2 <= R * R ? disc : bg;
        r += c[0]; g += c[1]; b += c[2];
      }
      const o = row + 1 + x * 3; raw[o] = r / (S * S); raw[o + 1] = g / (S * S); raw[o + 2] = b / (S * S);
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const out = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
  cache.set(size, out);
  return out;
}

module.exports = { png };
