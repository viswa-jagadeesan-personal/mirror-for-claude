// Checks diff_stats.js's line counts against Claude's own VS Code extension (read only).
// It loads the extension's line-count function (Cat, with the diff behind it) straight
// from the installed extension.js, runs it on the same before / after texts diff_stats.js
// picked for each file, and prints both totals per chat. Nothing is written anywhere.
//   node selftest/diff_stats_vscode_check.js [record.jsonl ...]   (default: newest chats with file history)
// Exit 1 when any chat differs; exit 0 with a note when the extension is not installed.
const fs = require('fs');
const path = require('path');
const os = require('os');
const vm = require('vm');
const ds = require('../diff_stats.js');

function extensionJs() {
  const dir = path.join(os.homedir(), '.vscode', 'extensions');
  let best = null;
  try { for (const d of fs.readdirSync(dir)) if (/^anthropic\.claude-code-/.test(d) && fs.existsSync(path.join(dir, d, 'extension.js'))) best = !best || d > best ? d : best; } catch {}
  return best && path.join(dir, best, 'extension.js');
}
// The source of `function NAME(...) {...}` (or function*) in minified code.
function grab(src, name) {
  const want = name.replace(/\$/g, '\\$');
  const m = new RegExp(`(?<![\\w$])function\\*?\\s*${want}\\(`).exec(src);
  const at = m ? m.index : -1;
  if (at < 0) throw new Error(`${name} not found`);
  let i = src.indexOf('(', at); for (let p = 0; i < src.length; i++) { if (src[i] === '(') p++; else if (src[i] === ')' && --p === 0) break; }
  i = src.indexOf('{', i); let depth = 0; const stack = [];
  for (; i < src.length; i++) {
    const ch = src[i];
    if (stack.length && stack[stack.length - 1] === '`') {
      if (ch === '\\') { i++; continue; }
      if (ch === '`') { stack.pop(); continue; }
      if (ch === '$' && src[i + 1] === '{') { stack.push('${'); depth++; i++; }
      continue;
    }
    if (ch === '"' || ch === "'") { const q = ch; for (i++; i < src.length && src[i] !== q; i++) if (src[i] === '\\') i++; continue; }
    if (ch === '`') { stack.push('`'); continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (stack.length && stack[stack.length - 1] === '${') { stack.pop(); continue; } if (depth === 0) return src.slice(at, i + 1); }
  }
  throw new Error(`${name} has no end`);
}
function loadCat(file) {
  const src = fs.readFileSync(file, 'utf8');
  const names = ['Cat', 'GG', 'qOe', 'LV', 'ZOe', 'KOe', 'NV', 'BZt', 'HOe', 'WOe', 'UOe', 'FOe', 'NZt', 'SM', '$Oe', 'BOe', 'MZt', 'UZt', 'jOe', 'xV', '$Zt', 'zh', 'We', 'GOe', 'NOe'];
  const code = names.map((n) => grab(src, n)).join('\n') + '\nvar PV=65536,VOe=128,PZt=1e4,LZt=30000,IV=134217728,LOe=0;\nthis.Cat=Cat;';
  const box = { Bun: undefined, Date, Map, Set, Math, Int32Array, Uint8Array, TypeError, Error }; vm.createContext(box);
  vm.runInContext(code, box);
  return box.Cat;
}
// The extension's text reading (xat), written out the same way.
function xat(buf) { const u = buf[0] === 255 && buf[1] === 254; if (!u && buf.subarray(0, 8000).includes(0)) return null; const s = buf.toString(u ? 'utf16le' : 'utf8'); if (s.split('\n').length - 1 > 50000) return null; return s.replace(/^﻿/, '').replaceAll('\r\n', '\n'); }

function cwdOf(rec) {
  const fd = fs.openSync(rec, 'r'); const b = Buffer.alloc(Math.min(fs.fstatSync(fd).size, 262144)); fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd);
  const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(b.toString('utf8')); return m ? JSON.parse(`"${m[1]}"`) : null;
}
function newestWithHistory(n) {
  const root = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'); const all = [];
  for (const d of fs.readdirSync(root)) { let fl = []; try { fl = fs.readdirSync(path.join(root, d)); } catch {} for (const f of fl) if (f.endsWith('.jsonl')) { const p = path.join(root, d, f); all.push({ p, t: fs.statSync(p).mtimeMs }); } }
  all.sort((a, b) => b.t - a.t);
  const out = [];
  for (const { p } of all) {
    if (out.length >= n) break;
    const cwd = cwdOf(p); if (!cwd || !fs.existsSync(cwd)) continue;
    const r = ds.of(p, cwd); if (r && r.files > 0) out.push(p);
  }
  return out;
}

const file = extensionJs();
if (!file) { console.log('Claude Code for VS Code is not installed here: nothing to compare.'); process.exit(0); }
const Cat = loadCat(file);
const many = process.argv.find((a) => a.startsWith('--n=')); const given = process.argv.slice(2).filter((a) => !a.startsWith('--n='));
const recs = given.length ? given : newestWithHistory(many ? Number(many.slice(4)) : 8);
let bad = 0;
console.log(`extension: ${path.basename(path.dirname(file))}`);
for (const rec of recs) {
  const cwd = cwdOf(rec); const mine = ds.of(rec, cwd);
  const config = path.dirname(path.dirname(path.dirname(rec))); const id = path.basename(rec, '.jsonl');
  // Their count on the same files and the same before-texts.
  let files = 0; let added = 0; let removed = 0; let fileBad = 0;
  for (const x of mine.list) {
    const now = fs.existsSync(x.path) ? fs.readFileSync(x.path) : undefined;
    const b = x.before;
    let before = b && b.kind === 'backup' ? fs.readFileSync(path.join(config, 'file-history', id, b.name)) : b && b.kind === 'held' ? Buffer.from('﻿' + b.text) : undefined;
    const a = before && now && before.equals(now) ? undefined : Cat(before && xat(before), now && xat(now), { timeout: 30 });
    const st = !a ? 'same' : now ? 'changed' : 'deleted';
    if (st !== 'same') files++;
    added += a ? a.insertions : 0; removed += a ? a.deletions : 0;
    if ((a ? a.insertions : 0) !== x.added || (a ? a.deletions : 0) !== x.removed || st !== x.state) { fileBad++; console.log(`   differs: ${x.path} mine +${x.added} -${x.removed} ${x.state}, extension +${a ? a.insertions : 0} -${a ? a.deletions : 0} ${st}`); }
  }
  const same = files === mine.files && added === mine.added && removed === mine.removed && !fileBad;
  if (!same) bad++;
  console.log(`${same ? 'same ' : 'DIFF '} ${id.slice(0, 8)}  ${path.basename(cwd)}  extension: ${files} files +${added} -${removed}  (+${ds.short(added)} -${ds.short(removed)})  mine: ${mine.files} files +${mine.added} -${mine.removed}`);
}
process.exit(bad ? 1 : 0);
