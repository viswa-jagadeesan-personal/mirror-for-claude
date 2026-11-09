// Languages for the terminal player (mirror.js); the browser page and the
// Windows window read the same word list, web_i18n.json (English is the key,
// one table per language). {name} in a key is filled in by t(key, { name }).
// Which language: --lang xx, else settings.json "language" (not "auto"), else
// LC_ALL / LC_MESSAGES / LANG, else the system's own (Intl), else English.
//
// Terminal columns: Japanese / Chinese / Korean letters and most emoji take
// TWO columns, Hindi vowel signs and other combining marks take NONE, so
// lines are measured with cols(), never with .length.
const fs = require('fs');
const path = require('path');

const LANGS = { en: 'English', es: 'Español', pt: 'Português', fr: 'Français', de: 'Deutsch', ja: '日本語', zh: '中文', hi: 'हिन्दी', ar: 'العربية' };
let table = null;
function words() {
  if (!table) { try { table = JSON.parse(fs.readFileSync(path.join(__dirname, 'web_i18n.json'), 'utf8')); } catch { table = {}; } }
  return table;
}
function base(code) { const b = String(code || '').toLowerCase().replace(/[.@].*$/, '').split(/[-_]/)[0]; return b === 'en' || words()[b] ? b : ''; }
function choose({ arg, setting, env = process.env } = {}) {
  for (const c of [arg, setting && setting !== 'auto' ? setting : '']) { const b = base(c); if (b) return b; }
  for (const v of [env.LC_ALL, env.LC_MESSAGES, env.LANG]) { if (v && !/^(C|POSIX)([.].*)?$/i.test(v)) { const b = base(v); if (b) return b; if (v) break; } }
  try { const b = base(Intl.DateTimeFormat().resolvedOptions().locale); if (b) return b; } catch {}
  return 'en';
}
function translator(lang) {
  const tab = lang === 'en' ? null : words()[lang];
  return (s, vars) => {
    let r = (tab && tab[s]) || s;
    if (vars) r = r.replace(/\{(\w+)\}/g, (all, k) => (k in vars ? String(vars[k]) : all));
    return r;
  };
}

// ---------------------------------------------------------------- terminal columns
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
function charCols(cp) {
  if (cp === 0x200d || (cp >= 0xfe00 && cp <= 0xfe0f) || cp === 0x200b || cp === 0x200c || cp === 0x200e || cp === 0x200f) return 0;
  if (/\p{M}/u.test(String.fromCodePoint(cp))) return 0;
  // Emoji shown as pictures (⏳ ❓ ✅ ...) take two columns in terminals.
  if (/\p{Emoji_Presentation}/u.test(String.fromCodePoint(cp))) return 2;
  if ((cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0x303e) || (cp >= 0x3041 && cp <= 0x33ff) || (cp >= 0x3400 && cp <= 0x4dbf) ||
      (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0xa000 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1f64f) ||
      (cp >= 0x1f900 && cp <= 0x1f9ff) || (cp >= 0x20000 && cp <= 0x3fffd)) return 2;
  return 1;
}
// A sign followed by U+FE0F (⚠️ ✏️ ▶️) is drawn as a two-column picture too.
const cols = (s) => { let n = 0; let prev = 0; for (const ch of String(s).replace(ANSI, '')) { const cp = ch.codePointAt(0); if (cp === 0xfe0f && prev === 1) n += 1; prev = charCols(cp); n += prev; } return n; };
// Cuts plain text (no colour codes) to n columns, with "..." when cut.
function cutCols(s, n) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  if (cols(s) <= n) return s;
  let out = ''; let w = 0; const room = Math.max(0, n - 3);
  for (const ch of s) { const c = charCols(ch.codePointAt(0)); if (w + c > room) break; out += ch; w += c; }
  return out + (n >= 3 ? '...' : '');
}
// Splits plain text into lines of at most n columns (words kept whole when they fit;
// languages without spaces, such as Japanese, are split anywhere).
function wrapCols(text, n, maxLines) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      const tryLine = line ? line + ' ' + word : word;
      if (cols(tryLine) <= n) { line = tryLine; continue; }
      if (line) { out.push(line); line = ''; }
      let rest = word;
      while (cols(rest) > n) { let piece = ''; let w = 0; for (const ch of rest) { const c = charCols(ch.codePointAt(0)); if (w + c > n) break; piece += ch; w += c; } out.push(piece); rest = rest.slice(piece.length); }
      line = rest;
    }
    out.push(line);
    if (out.length >= maxLines) break;
  }
  while (out.length && !out[out.length - 1]) out.pop();
  if (out.length > maxLines) out.length = maxLines;
  return out;
}

module.exports = { LANGS, choose, translator, words, cols, cutCols, wrapCols };
