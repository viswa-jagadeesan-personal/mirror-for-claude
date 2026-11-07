// qr.js - small self-contained QR code encoder (ISO/IEC 18004), byte mode, UTF-8.
// Plain JavaScript: works in Node (require('./qr.js')) and in a browser (window.QR).
//   qr(text, { ecc: 'M' })                       -> { size, version, ecc, mask, modules }
//   qrSvg(text, { ecc, margin, dark, light })    -> '<svg ...>...</svg>'
// modules[y][x] is true for a dark module. No dependencies.
(function () {
  'use strict';

  // Error correction codewords per block, index = version (0 unused). Rows: L, M, Q, H.
  var ECC_PER_BLOCK = [
    [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]
  ];
  // Number of error correction blocks, index = version. Rows: L, M, Q, H.
  var NUM_BLOCKS = [
    [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
    [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
    [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]
  ];
  var ECC_INDEX = { L: 0, M: 1, Q: 2, H: 3 };
  var ECC_FORMAT = { L: 1, M: 0, Q: 3, H: 2 }; // the 2-bit value written in the format info

  // ---- GF(256) arithmetic, primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D) ----
  var EXP = new Array(512), LOG = new Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      EXP[i] = x; LOG[x] = i;
      x <<= 1; if (x & 0x100) x ^= 0x11D;
    }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();
  function gfMul(a, b) { return a && b ? EXP[LOG[a] + LOG[b]] : 0; }

  // Generator polynomial (x - a^0)(x - a^1)...(x - a^(n-1)), highest power first.
  function rsGenerator(n) {
    var g = [1];
    for (var i = 0; i < n; i++) {
      var next = new Array(g.length + 1).fill(0);
      for (var j = 0; j < g.length; j++) {
        next[j] ^= g[j];
        next[j + 1] ^= gfMul(g[j], EXP[i]);
      }
      g = next;
    }
    return g;
  }
  // Remainder of data * x^n divided by the generator = the error correction codewords.
  function rsRemainder(data, gen) {
    var n = gen.length - 1, rem = new Array(n).fill(0);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ rem[0];
      rem.shift(); rem.push(0);
      for (var j = 0; j < n; j++) rem[j] ^= gfMul(gen[j + 1], factor);
    }
    return rem;
  }

  // ---- Sizes and capacities ----
  // Modules left for data + error correction once all function patterns are placed.
  function rawDataModules(ver) {
    var r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      var na = Math.floor(ver / 7) + 2;
      r -= (25 * na - 10) * na - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  function dataCodewords(ver, e) {
    return Math.floor(rawDataModules(ver) / 8) - ECC_PER_BLOCK[e][ver] * NUM_BLOCKS[e][ver];
  }
  // Centre coordinates of alignment patterns along one axis.
  function alignmentPositions(ver) {
    if (ver === 1) return [];
    var na = Math.floor(ver / 7) + 2, size = ver * 4 + 17;
    var step = Math.floor((ver * 8 + na * 3 + 5) / (na * 4 - 4)) * 2;
    var out = [6];
    for (var pos = size - 7; out.length < na; pos -= step) out.splice(1, 0, pos);
    return out;
  }

  // Text -> UTF-8 bytes (no TextEncoder needed).
  function utf8(text) {
    var out = [];
    for (var i = 0; i < text.length; i++) {
      var c = text.codePointAt(i);
      if (c > 0xFFFF) i++; // skip the second half of a surrogate pair
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | c >> 6, 0x80 | c & 63);
      else if (c < 0x10000) out.push(0xE0 | c >> 12, 0x80 | c >> 6 & 63, 0x80 | c & 63);
      else out.push(0xF0 | c >> 18, 0x80 | c >> 12 & 63, 0x80 | c >> 6 & 63, 0x80 | c & 63);
    }
    return out;
  }

  // ---- Data codewords: mode, length, bytes, terminator, padding ----
  function buildData(bytes, ver, e) {
    var bits = [];
    function put(val, len) { for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    var cap = dataCodewords(ver, e) * 8;
    put(4, 4);                                  // byte mode indicator 0100
    put(bytes.length, ver <= 9 ? 8 : 16);       // character count
    for (var i = 0; i < bytes.length; i++) put(bytes[i], 8);
    put(0, Math.min(4, cap - bits.length));     // terminator
    put(0, (8 - bits.length % 8) % 8);          // fill to a whole byte
    for (var pad = 0xEC; bits.length < cap; pad ^= 0xEC ^ 0x11) put(pad, 8);
    var out = [];
    for (var b = 0; b < bits.length; b += 8) {
      var v = 0;
      for (var k = 0; k < 8; k++) v = v << 1 | bits[b + k];
      out.push(v);
    }
    return out;
  }

  // Split into blocks, add error correction, interleave.
  function addEcc(data, ver, e) {
    var nb = NUM_BLOCKS[e][ver], eccLen = ECC_PER_BLOCK[e][ver];
    var raw = Math.floor(rawDataModules(ver) / 8);
    var numShort = nb - raw % nb, shortLen = Math.floor(raw / nb);
    var gen = rsGenerator(eccLen), blocks = [], k = 0;
    for (var i = 0; i < nb; i++) {
      var dat = data.slice(k, k + shortLen - eccLen + (i < numShort ? 0 : 1));
      k += dat.length;
      var ecc = rsRemainder(dat, gen);
      if (i < numShort) dat.push(0); // placeholder so all blocks line up
      blocks.push(dat.concat(ecc));
    }
    var out = [];
    for (var c = 0; c < blocks[0].length; c++) {
      for (var j = 0; j < nb; j++) {
        if (c !== shortLen - eccLen || j >= numShort) out.push(blocks[j][c]);
      }
    }
    return out;
  }

  // ---- Matrix drawing ----
  function Matrix(ver) {
    this.ver = ver;
    this.size = ver * 4 + 17;
    this.mod = []; this.fn = [];
    for (var y = 0; y < this.size; y++) {
      this.mod.push(new Array(this.size).fill(false));
      this.fn.push(new Array(this.size).fill(false));
    }
  }
  Matrix.prototype.set = function (x, y, dark) { this.mod[y][x] = dark; this.fn[y][x] = true; };

  function drawFunctionPatterns(m) {
    var s = m.size, i, dx, dy;
    for (i = 0; i < s; i++) { m.set(6, i, i % 2 === 0); m.set(i, 6, i % 2 === 0); } // timing
    var finders = [[3, 3], [s - 4, 3], [3, s - 4]];
    finders.forEach(function (c) { // finder + white separator
      for (dy = -4; dy <= 4; dy++) for (dx = -4; dx <= 4; dx++) {
        var x = c[0] + dx, y = c[1] + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
        if (x >= 0 && x < s && y >= 0 && y < s) m.set(x, y, d !== 2 && d !== 4);
      }
    });
    var al = alignmentPositions(m.ver), n = al.length;
    for (var a = 0; a < n; a++) for (var b = 0; b < n; b++) {
      if ((a === 0 && b === 0) || (a === 0 && b === n - 1) || (a === n - 1 && b === 0)) continue;
      for (dy = -2; dy <= 2; dy++) for (dx = -2; dx <= 2; dx++) {
        m.set(al[a] + dx, al[b] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
    drawFormat(m, 0, 0); // reserve the format areas (real bits come later)
    if (m.ver >= 7) { // version information, 18 bits, BCH(18,6)
      var rem = m.ver;
      for (i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
      var bits = m.ver << 12 | rem;
      for (i = 0; i < 18; i++) {
        var dark = ((bits >>> i) & 1) === 1, p = s - 11 + i % 3, q = Math.floor(i / 3);
        m.set(p, q, dark); m.set(q, p, dark);
      }
    }
  }

  // Format information: 2 ECC bits + 3 mask bits, BCH(15,5), XOR 0x5412. Two copies.
  function formatBits(eccFmt, mask) {
    var data = eccFmt << 3 | mask, rem = data;
    for (var i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    return (data << 10 | rem) ^ 0x5412;
  }
  function drawFormat(m, eccFmt, mask) {
    var bits = formatBits(eccFmt, mask), s = m.size, i;
    function bit(k) { return ((bits >>> k) & 1) === 1; }
    for (i = 0; i <= 5; i++) m.set(8, i, bit(i));
    m.set(8, 7, bit(6)); m.set(8, 8, bit(7)); m.set(7, 8, bit(8));
    for (i = 9; i < 15; i++) m.set(14 - i, 8, bit(i));
    for (i = 0; i < 8; i++) m.set(s - 1 - i, 8, bit(i));
    for (i = 8; i < 15; i++) m.set(8, s - 15 + i, bit(i));
    m.set(8, s - 8, true); // the always-dark module
  }

  // Place codeword bits in the two-column zig-zag, from the bottom right corner.
  function drawCodewords(m, words) {
    var s = m.size, i = 0, total = words.length * 8;
    for (var right = s - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5; // skip the vertical timing column
      var upward = ((right + 1) & 2) === 0;
      for (var v = 0; v < s; v++) {
        var y = upward ? s - 1 - v : v;
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          if (m.fn[y][x]) continue;
          m.mod[y][x] = i < total && ((words[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
          i++;
        }
      }
    }
  }

  var MASKS = [
    function (x, y) { return (x + y) % 2 === 0; },
    function (x, y) { return y % 2 === 0; },
    function (x, y) { return x % 3 === 0; },
    function (x, y) { return (x + y) % 3 === 0; },
    function (x, y) { return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; },
    function (x, y) { return x * y % 2 + x * y % 3 === 0; },
    function (x, y) { return (x * y % 2 + x * y % 3) % 2 === 0; },
    function (x, y) { return ((x + y) % 2 + x * y % 3) % 2 === 0; }
  ];
  function applyMask(m, k) { // XOR, so applying twice undoes it
    for (var y = 0; y < m.size; y++) for (var x = 0; x < m.size; x++) {
      if (!m.fn[y][x] && MASKS[k](x, y)) m.mod[y][x] = !m.mod[y][x];
    }
  }

  // Standard penalty score (rules N1..N4); lower is better.
  function penalty(m) {
    var s = m.size, g = m.mod, score = 0, x, y, dark = 0;
    function lineScore(get) {
      var sc = 0, run = 1;
      for (var i = 1; i <= s; i++) {
        if (i < s && get(i) === get(i - 1)) { run++; continue; }
        if (run >= 5) sc += 3 + (run - 5);   // N1: five or more in a row
        run = 1;
      }
      // N3: 1011101 with four light modules on either side (outside counts as light)
      var line = [0, 0, 0, 0], q;
      for (q = 0; q < s; q++) line.push(get(q) ? 1 : 0);
      line.push(0, 0, 0, 0);
      for (var p = 0; p + 11 <= line.length; p++) {
        var w = 0;
        for (q = p; q < p + 11; q++) w = w << 1 | line[q];
        if (w === 0x5D0 || w === 0x5D) sc += 40; // 10111010000 or 00001011101
      }
      return sc;
    }
    for (y = 0; y < s; y++) score += lineScore(function (i) { return g[y][i]; });
    for (x = 0; x < s; x++) score += lineScore(function (i) { return g[i][x]; });
    for (y = 0; y < s - 1; y++) for (x = 0; x < s - 1; x++) { // N2: 2x2 blocks
      var c = g[y][x];
      if (c === g[y][x + 1] && c === g[y + 1][x] && c === g[y + 1][x + 1]) score += 3;
    }
    for (y = 0; y < s; y++) for (x = 0; x < s; x++) if (g[y][x]) dark++;
    var total = s * s; // N4: balance of dark and light
    score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
    return score;
  }

  // ---- Public API ----
  function qr(text, opts) {
    opts = opts || {};
    var ecc = String(opts.ecc || 'M').toUpperCase();
    if (!(ecc in ECC_INDEX)) throw new Error('qr: ecc must be L, M, Q or H');
    var e = ECC_INDEX[ecc], bytes = utf8(String(text == null ? '' : text)), ver;
    for (ver = 1; ver <= 40; ver++) {
      var need = 4 + (ver <= 9 ? 8 : 16) + bytes.length * 8;
      if (need <= dataCodewords(ver, e) * 8) break;
    }
    if (ver > 40) throw new Error('qr: text too long (' + bytes.length + ' bytes) for ecc ' + ecc);
    var words = addEcc(buildData(bytes, ver, e), ver, e);
    var m = new Matrix(ver);
    drawFunctionPatterns(m);
    drawCodewords(m, words);
    var best = 0, bestScore = Infinity;
    for (var k = 0; k < 8; k++) { // try every mask, keep the lowest penalty
      applyMask(m, k); drawFormat(m, ECC_FORMAT[ecc], k);
      var sc = penalty(m);
      if (sc < bestScore) { best = k; bestScore = sc; }
      applyMask(m, k);
    }
    applyMask(m, best); drawFormat(m, ECC_FORMAT[ecc], best);
    return { size: m.size, version: ver, ecc: ecc, mask: best, modules: m.mod };
  }

  function qrSvg(text, opts) {
    opts = opts || {};
    var code = qr(text, opts);
    var margin = opts.margin == null ? 4 : opts.margin;
    var dark = opts.dark || '#000', light = opts.light || '#fff';
    var full = code.size + margin * 2, d = '';
    for (var y = 0; y < code.size; y++) {
      for (var x = 0; x < code.size; x++) {
        if (!code.modules[y][x]) continue;
        var start = x;
        while (x + 1 < code.size && code.modules[y][x + 1]) x++;
        d += 'M' + (start + margin) + ',' + (y + margin) + 'h' + (x - start + 1) + 'v1h-' + (x - start + 1) + 'z';
      }
    }
    function esc(s) { return String(s).replace(/[<>&"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + full + ' ' + full +
      '" shape-rendering="crispEdges"><rect width="' + full + '" height="' + full + '" fill="' + esc(light) +
      '"/><path fill="' + esc(dark) + '" d="' + d + '"/></svg>';
  }

  var api = { qr: qr, qrSvg: qrSvg, _internal: { rawDataModules: rawDataModules, dataCodewords: dataCodewords, alignmentPositions: alignmentPositions, formatBits: formatBits, utf8: utf8, NUM_BLOCKS: NUM_BLOCKS, ECC_PER_BLOCK: ECC_PER_BLOCK } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else if (typeof window !== 'undefined') window.QR = api;
})();
