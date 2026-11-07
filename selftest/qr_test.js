// qr_test.js - checks qr.js with its own small QR DECODER (written separately here):
// read format info, unmask, read the zig-zag, de-interleave blocks, check Reed-Solomon
// syndromes are zero, decode byte mode, compare with the input.
// Run: node selftest/qr_test.js   (prints "qr: N checks, M failed", exits 1 on failure)
'use strict';
const path = require('path');
const fs = require('fs');
const { qr, qrSvg, _internal: Q } = require(path.join(__dirname, '..', 'qr.js'));

let checks = 0, failed = 0;
function ok(cond, what) {
  checks++;
  if (!cond) { failed++; console.log('FAIL: ' + what); }
}

// ---- Independent GF(256) for the syndrome check ----
const EXP = [], LOG = [];
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = (x << 1) ^ (x & 0x80 ? 0x11D : 0); }
const mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

// The 32 format words of the standard (ECC level x mask), already XORed with 0x5412.
const FORMAT_TABLE = {
  L: [0x77C4, 0x72F3, 0x7DAA, 0x789D, 0x662F, 0x6318, 0x6C41, 0x6976],
  M: [0x5412, 0x5125, 0x5E7C, 0x5B4B, 0x45F9, 0x40CE, 0x4F97, 0x4AA0],
  Q: [0x355F, 0x3068, 0x3F31, 0x3A06, 0x24B4, 0x2183, 0x2EDA, 0x2BED],
  H: [0x1689, 0x13BE, 0x1CE7, 0x19D0, 0x0762, 0x0255, 0x0D0C, 0x083B]
};
// Version information words from the standard (versions 7..10 and 40).
const VERSION_TABLE = { 7: 0x07C94, 8: 0x085BC, 9: 0x09A99, 10: 0x0A4D3, 40: 0x28C69 };
// Alignment centres from the standard's table (a few versions).
const ALIGN_TABLE = { 1: [], 2: [6, 18], 7: [6, 22, 38], 14: [6, 26, 46, 66], 22: [6, 26, 50, 74, 98], 32: [6, 34, 60, 86, 112, 138], 40: [6, 30, 58, 86, 114, 142, 170] };
// Byte-mode capacities from the standard, [L, M, Q, H].
const CAPACITY = { 1: [17, 14, 11, 7], 2: [32, 26, 20, 14], 3: [53, 42, 32, 24], 4: [78, 62, 46, 34], 5: [106, 84, 60, 44], 6: [134, 106, 74, 58], 7: [154, 122, 86, 64], 8: [192, 152, 108, 84], 9: [230, 180, 130, 98], 10: [271, 213, 151, 119], 40: [2953, 2331, 1663, 1273] };
const TOTAL_CODEWORDS = { 1: 26, 2: 44, 3: 70, 4: 100, 5: 134, 6: 172, 7: 196, 10: 346, 40: 3706 };
const LEVELS = ['L', 'M', 'Q', 'H'];

// Alignment centres, derived a different way from qr.js (older formula with the v32 exception).
function alignCentres(ver) {
  if (ver === 1) return [];
  const n = Math.floor(ver / 7) + 2, size = 17 + 4 * ver;
  const step = ver === 32 ? 26 : Math.ceil((size - 13) / (n * 2 - 2)) * 2;
  const out = [6];
  for (let p = size - 7; out.length < n; p -= step) out.splice(1, 0, p);
  return out;
}

// Which modules are function patterns (not data), built from the layout rules.
function functionMap(ver) {
  const s = 17 + 4 * ver, f = [];
  for (let y = 0; y < s; y++) f.push(new Array(s).fill(false));
  const mark = (x0, y0, w, h) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) f[y][x] = true; };
  mark(0, 0, 9, 9); mark(s - 8, 0, 8, 9); mark(0, s - 8, 9, 8);   // finders, separators, format
  mark(6, 0, 1, s); mark(0, 6, s, 1);                               // timing
  if (ver >= 7) { mark(s - 11, 0, 3, 6); mark(0, s - 11, 6, 3); }   // version info
  const a = alignCentres(ver);
  const inFinder = (x, y) => (x < 9 && y < 9) || (x >= s - 8 && y < 9) || (x < 9 && y >= s - 8);
  for (const cy of a) for (const cx of a) {
    if (inFinder(cx, cy)) continue; // would overlap a finder
    mark(cx - 2, cy - 2, 5, 5);
  }
  return f;
}

const MASK = [
  (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
  (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
];

// ---- The decoder. Returns { text, bytes, ver, ecc, mask } or throws. ----
function decode(grid) {
  const s = grid.length, ver = (s - 17) / 4;
  if (!Number.isInteger(ver) || ver < 1 || ver > 40) throw new Error('bad size ' + s);
  const g = (x, y) => (grid[y][x] ? 1 : 0);
  // Format info, both copies (bit 0 = least significant).
  let f1 = 0, f2 = 0;
  const p1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  p1.forEach(([x, y], i) => { f1 |= g(x, y) << i; });
  for (let i = 0; i < 8; i++) f2 |= g(s - 1 - i, 8) << i;
  for (let i = 8; i < 15; i++) f2 |= g(8, s - 15 + i) << i;
  if (f1 !== f2) throw new Error('format copies differ');
  if (!g(8, s - 8)) throw new Error('dark module is light');
  let ecc = null, mask = -1;
  for (const L of LEVELS) { const k = FORMAT_TABLE[L].indexOf(f1); if (k >= 0) { ecc = L; mask = k; } }
  if (!ecc) throw new Error('format word not in table: ' + f1.toString(16));
  if (ver >= 7) {
    let v1 = 0, v2 = 0;
    for (let i = 0; i < 18; i++) {
      v1 |= g(s - 11 + (i % 3), Math.floor(i / 3)) << i;
      v2 |= g(Math.floor(i / 3), s - 11 + (i % 3)) << i;
    }
    if (v1 !== v2 || (v1 >>> 12) !== ver) throw new Error('version info wrong');
    if (VERSION_TABLE[ver] !== undefined && v1 !== VERSION_TABLE[ver]) throw new Error('version word not standard');
  }
  // Read data bits up and down the column pairs.
  const fn = functionMap(ver), bits = [];
  let col = s - 1, up = true;
  while (col > 0) {
    if (col === 6) col--;
    for (let k = 0; k < s; k++) {
      const y = up ? s - 1 - k : k;
      for (const x of [col, col - 1]) {
        if (fn[y][x]) continue;
        bits.push(g(x, y) ^ (MASK[mask](x, y) ? 1 : 0));
      }
    }
    col -= 2; up = !up;
  }
  const total = Math.floor(bits.length / 8), words = [];
  for (let i = 0; i < total; i++) { let v = 0; for (let k = 0; k < 8; k++) v = (v << 1) | bits[i * 8 + k]; words.push(v); }
  // De-interleave: data bytes column by column, then ECC bytes column by column.
  const e = LEVELS.indexOf(ecc), nb = Q.NUM_BLOCKS[e][ver], eccLen = Q.ECC_PER_BLOCK[e][ver];
  const dataTotal = total - nb * eccLen, shortData = Math.floor(dataTotal / nb), numLong = dataTotal % nb;
  const blocks = [];
  for (let j = 0; j < nb; j++) blocks.push({ data: [], ecc: [], len: shortData + (j >= nb - numLong ? 1 : 0) });
  let w = 0;
  for (let c = 0; c < shortData + 1; c++) for (const b of blocks) if (c < b.len) b.data.push(words[w++]);
  for (let c = 0; c < eccLen; c++) for (const b of blocks) b.ecc.push(words[w++]);
  if (w !== total) throw new Error('codeword count mismatch');
  // Every block must have zero syndromes: c(a^i) = 0 for i = 0..eccLen-1.
  for (const b of blocks) {
    const cw = b.data.concat(b.ecc);
    for (let i = 0; i < eccLen; i++) {
      let acc = 0;
      for (const v of cw) acc = mul(acc, EXP[i]) ^ v;
      if (acc !== 0) throw new Error('RS syndrome ' + i + ' not zero');
    }
  }
  // Decode the bit stream: byte mode, count, bytes, terminator, pad bytes.
  const data = [].concat(...blocks.map((b) => b.data)), ds = [];
  for (const v of data) for (let k = 7; k >= 0; k--) ds.push((v >> k) & 1);
  let pos = 0;
  const read = (n) => { let v = 0; for (let k = 0; k < n; k++) v = (v << 1) | ds[pos++]; return v; };
  if (read(4) !== 4) throw new Error('not byte mode');
  const count = read(ver <= 9 ? 8 : 16), bytes = [];
  for (let i = 0; i < count; i++) bytes.push(read(8));
  const term = Math.min(4, ds.length - pos);
  if (read(term) !== 0) throw new Error('terminator not zero');
  while (pos % 8) if (ds[pos++]) throw new Error('fill bits not zero');
  for (let pad = 0xEC; pos < ds.length; pad ^= 0xEC ^ 0x11) if (read(8) !== pad) throw new Error('bad pad byte');
  return { text: Buffer.from(bytes).toString('utf8'), bytes, ver, ecc, mask, rawBits: bits.length };
}

function roundTrip(text, ecc, label) {
  let code, out;
  try { code = qr(text, { ecc }); } catch (err) { ok(false, label + ' encode threw ' + err.message); return null; }
  ok(code.size === 17 + 4 * code.version, label + ' size = 17 + 4*version');
  ok(code.modules.length === code.size && code.modules.every((r) => r.length === code.size && r.every((v) => typeof v === 'boolean')), label + ' modules are a square of booleans');
  try { out = decode(code.modules); } catch (err) { ok(false, label + ' decode: ' + err.message); return code; }
  ok(out.text === text, label + ' decoded text matches');
  ok(Buffer.from(out.bytes).equals(Buffer.from(text, 'utf8')), label + ' decoded bytes are the UTF-8 bytes');
  ok(out.ecc === ecc && out.ver === code.version && out.mask === code.mask, label + ' format info matches');
  return code;
}

// ---- 1. Tables and layout against the standard ----
for (const L of LEVELS) for (let m = 0; m < 8; m++) {
  ok(Q.formatBits({ L: 1, M: 0, Q: 3, H: 2 }[L], m) === FORMAT_TABLE[L][m], 'format word ' + L + m);
}
for (const v of Object.keys(ALIGN_TABLE)) {
  ok(JSON.stringify(Q.alignmentPositions(+v)) === JSON.stringify(ALIGN_TABLE[v]), 'alignment v' + v + ' (qr.js)');
  ok(JSON.stringify(alignCentres(+v)) === JSON.stringify(ALIGN_TABLE[v]), 'alignment v' + v + ' (test)');
}
for (let v = 1; v <= 40; v++) {
  ok(JSON.stringify(Q.alignmentPositions(v)) === JSON.stringify(alignCentres(v)), 'alignment formulas agree v' + v);
  const fn = functionMap(v);
  const free = fn.reduce((n, r) => n + r.filter((b) => !b).length, 0);
  ok(free === Q.rawDataModules(v), 'data modules v' + v + ' = ' + free);
  for (let e = 0; e < 4; e++) {
    ok(Q.dataCodewords(v, e) > 0 && Q.NUM_BLOCKS[e][v] > 0 && Q.dataCodewords(v, e) >= Q.NUM_BLOCKS[e][v], 'block table sane v' + v + LEVELS[e]);
  }
}
for (const v of Object.keys(TOTAL_CODEWORDS)) ok(Math.floor(Q.rawDataModules(+v) / 8) === TOTAL_CODEWORDS[v], 'total codewords v' + v);
for (const v of Object.keys(CAPACITY)) for (let e = 0; e < 4; e++) {
  const cap = Math.floor((Q.dataCodewords(+v, e) * 8 - 4 - (+v <= 9 ? 8 : 16)) / 8);
  ok(cap === CAPACITY[v][e], 'byte capacity v' + v + LEVELS[e] + ' = ' + cap + ' (standard ' + CAPACITY[v][e] + ')');
  // The largest text that fits must use exactly this version; one byte more must not.
  const fits = qr('a'.repeat(cap), { ecc: LEVELS[e] }).version;
  ok(fits === +v, 'capacity text v' + v + LEVELS[e] + ' picks v' + fits);
  if (+v < 40) ok(qr('a'.repeat(cap + 1), { ecc: LEVELS[e] }).version > +v, 'one byte more grows past v' + v + LEVELS[e]);
}

// ---- 2. Fixed patterns in a real code ----
{
  const c = qr('http://example.com/', { ecc: 'M' }).modules, s = c.length;
  const finderOk = (x0, y0) => { for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) { const d = Math.max(Math.abs(x - 3), Math.abs(y - 3)); if (c[y0 + y][x0 + x] !== (d !== 2)) return false; } return true; };
  ok(finderOk(0, 0) && finderOk(s - 7, 0) && finderOk(0, s - 7), 'three finder patterns');
  let timing = true;
  for (let i = 8; i < s - 8; i++) if (c[6][i] !== (i % 2 === 0) || c[i][6] !== (i % 2 === 0)) timing = false;
  ok(timing, 'timing patterns alternate');
}

// ---- 3. Round trips ----
const url = 'http://192.168.1.23:52814/?t=abcdef0123456789abcdef0123456789';
const samples = [
  ['', 'empty'], ['a', 'one char'], ['hello', 'hello'], [url, 'player URL'],
  ['café crème brûlée', 'accents'], ['日本語のテキスト', 'Japanese'],
  ['emoji \u{1F600}\u{1F680}\u{1F44D}\u{1F3FD}', 'emoji'], ['line1\nline2\ttab\u0000nul', 'control chars'],
  ['x'.repeat(100), '100 chars'], ['The quick brown fox jumps over the lazy dog. '.repeat(12).slice(0, 500), '500 chars'],
  [Array.from({ length: 1500 }, (_, i) => String.fromCharCode(33 + (i * 7) % 94)).join(''), '1500 chars']
];
for (const [text, name] of samples) for (const L of LEVELS) {
  if (Buffer.byteLength(text) > CAPACITY[40][LEVELS.indexOf(L)]) continue;
  roundTrip(text, L, name + ' / ' + L);
}
// Random strings of many lengths (fixed seed, so a failure can be repeated).
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
for (let i = 0; i < 60; i++) {
  const len = Math.floor(rnd() * rnd() * 1200);
  let t = '';
  for (let k = 0; k < len; k++) t += String.fromCharCode(rnd() < 0.9 ? 32 + Math.floor(rnd() * 95) : 0xA0 + Math.floor(rnd() * 0x2000));
  roundTrip(t, LEVELS[i % 4], 'random #' + i + ' len ' + len);
}
// The decoder must be strict: a code with one flipped data module must fail.
{
  const code = qr(url, { ecc: 'M' }), fn = functionMap(code.version);
  let flips = 0, caught = 0;
  for (let y = 0; y < code.size; y += 3) for (let x = 0; x < code.size; x += 5) {
    if (fn[y][x]) continue;
    const g = code.modules.map((r) => r.slice());
    g[y][x] = !g[y][x];
    flips++;
    try { decode(g); } catch (e) { caught++; }
  }
  // Remainder bits (unused modules) may flip without harm; v4 has 7 of them.
  ok(flips > 30 && caught >= flips - 7, 'flipped modules are detected (' + caught + ' of ' + flips + ')');
  const g = code.modules.map((r) => r.slice()); g[8][1] = !g[8][1];
  let threw = false; try { decode(g); } catch (e) { threw = true; }
  ok(threw, 'damaged format info is detected');
}
// Every mask gets chosen somewhere? (not required, but shows all 8 are usable)
{
  const seen = new Set();
  for (let i = 0; i < 200 && seen.size < 8; i++) seen.add(qr('mask test ' + i, { ecc: LEVELS[i % 4] }).mask);
  ok(seen.size === 8, 'all 8 masks get chosen for some input (' + seen.size + ')');
}

// ---- 4. Version selection grows with length; too long throws ----
for (const L of LEVELS) {
  let prev = 0, mono = true;
  for (let n = 0; n <= 2953; n += 37) {
    if (n > CAPACITY[40][LEVELS.indexOf(L)]) break;
    const v = qr('z'.repeat(n), { ecc: L }).version;
    if (v < prev) mono = false;
    prev = v;
  }
  ok(mono, 'version never shrinks as text grows (' + L + ')');
  let threw = false;
  try { qr('z'.repeat(CAPACITY[40][LEVELS.indexOf(L)] + 1), { ecc: L }); } catch (e) { threw = true; }
  ok(threw, 'too long text throws (' + L + ')');
}
ok(qr(url, { ecc: 'M' }).version === 4, 'player URL at M is version 4 (61 bytes)');
ok(qr('hello').ecc === 'M', 'default ecc is M');
ok(qr('hello', { ecc: 'h' }).ecc === 'H', 'ecc letter is case-insensitive');

// ---- 5. Known matrices (snapshots of outputs proven by the decoder above) ----
// Printed with --print after the decoder proved them; a change here means the output changed.
const KNOWN = {
  'hello|M': [
    '111111100110001111111',
    '100000101100001000001',
    '101110100101101011101',
    '101110100011001011101',
    '101110101100101011101',
    '100000100000101000001',
    '111111101010101111111',
    '000000000011100000000',
    '101010100101000010010',
    '001011000010001000011',
    '010100101110100011111',
    '110010000000001000010',
    '011010110010101010000',
    '000000001111010100111',
    '111111100011011100111',
    '100000100011110110000',
    '101110101011011100011',
    '101110100100001100110',
    '101110101110100010101',
    '100000100100001010010',
    '111111101110101100011'
  ],
  'url|M': [
    '111111100001110010010011101111111',
    '100000100101000110101100101000001',
    '101110101010001110001111001011101',
    '101110101111100011101010001011101',
    '101110101001000000010001101011101',
    '100000101111000101100100101000001',
    '111111101010101010101010101111111',
    '000000001011001100100100100000000',
    '101111100000011011101001001111100',
    '101010011110010000010101111101101',
    '000100100101111101100100000010110',
    '000000011101110110110110111011100',
    '000101100100101111111010000011010',
    '101100001101110001010001111101111',
    '001010100111101110100010000111110',
    '111010011011110010111101010101100',
    '101010101000011111101000000110001',
    '110100010111000010010111111101101',
    '001000110100111111101000110010110',
    '111101011100101010010101000011111',
    '001111111100101011100011000011000',
    '110101001101111000011101111101101',
    '101010101100101100101100101000010',
    '101001000000111010001111010100110',
    '101111111010110111101000111111011',
    '000000001110011000010100100010101',
    '111111100010110110000001101010110',
    '100000101101100010110110100010101',
    '101110101001000011100010111111000',
    '101110101000111000011000000110111',
    '101110101011011110000010111100100',
    '100000100101001110101101010110100',
    '111111101001011101101000110111010'
  ]
};
function rows(code) { return code.modules.map((r) => r.map((b) => (b ? '1' : '0')).join('')); }
if (process.argv.includes('--print')) {
  console.log(JSON.stringify(rows(qr('hello', { ecc: 'M' }))));
  console.log(JSON.stringify(rows(qr(url, { ecc: 'M' }))));
}
for (const [key, want] of Object.entries(KNOWN)) {
  if (!want) continue;
  const text = key.startsWith('url') ? url : key.split('|')[0];
  const got = rows(qr(text, { ecc: key.split('|')[1] }));
  ok(JSON.stringify(got) === JSON.stringify(want), 'known matrix ' + key);
  let dec = null; try { dec = decode(want.map((r) => [...r].map((c) => c === '1'))); } catch (e) { /* counted below */ }
  ok(dec && dec.text === text, 'known matrix ' + key + ' decodes');
}

// ---- 6. SVG ----
{
  const svg = qrSvg(url, { ecc: 'M', margin: 4, dark: '#112233', light: '#fefefe' });
  const size = qr(url, { ecc: 'M' }).size, full = size + 8;
  ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), 'svg starts with <svg and ends with </svg>');
  ok(svg.includes('viewBox="0 0 ' + full + ' ' + full + '"'), 'svg viewBox in modules incl. margin');
  ok((svg.match(/<path/g) || []).length === 1, 'svg has exactly one path');
  ok(svg.includes('shape-rendering="crispEdges"'), 'svg crispEdges');
  ok(svg.includes('#112233') && svg.includes('#fefefe'), 'svg colours used');
  ok(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"[^>]*>(<rect [^>]*\/>)?<path [^>]*\/><\/svg>$/.test(svg), 'svg well-formed');
  // Rebuild the grid from the path and decode it: proves the path draws exactly the modules.
  const grid = Array.from({ length: size }, () => new Array(size).fill(false));
  const d = svg.match(/ d="([^"]*)"/)[1];
  for (const m of d.matchAll(/M(\d+),(\d+)h(\d+)v1h-(\d+)z/g)) {
    for (let k = 0; k < +m[3]; k++) grid[+m[2] - 4][+m[1] - 4 + k] = true;
  }
  ok(d.replace(/M\d+,\d+h\d+v1h-\d+z/g, '') === '', 'svg path holds only run rectangles');
  let dec = null; try { dec = decode(grid); } catch (e) { /* counted below */ }
  ok(dec && dec.text === url, 'svg path decodes back to the URL');
  const svg0 = qrSvg('a', { margin: 0 });
  ok(svg0.includes('viewBox="0 0 21 21"'), 'margin 0 viewBox');
}

// ---- 7. Browser use: the file sets window.QR when there is no module ----
{
  const vm = require('vm');
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'qr.js'), 'utf8'), ctx);
  ok(ctx.window.QR && typeof ctx.window.QR.qr === 'function' && typeof ctx.window.QR.qrSvg === 'function', 'browser global window.QR');
  ok(ctx.window.QR && JSON.stringify(ctx.window.QR.qr(url).modules) === JSON.stringify(qr(url).modules), 'browser copy gives the same code');
}

console.log('qr: ' + checks + ' checks, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
