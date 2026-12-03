// Lines added and removed in one Claude chat, as the "+1.5k -343" counter in
// the header of Claude's panel in VS Code (extension 2.1.335): every file that
// Claude wrote with its own file tools (Edit, MultiEdit, Write, NotebookEdit)
// is compared as it is now on disk with how it was before the chat first
// touched it. Changes made only by shell commands are left out (VS Code says
// so in the counter's tooltip), and so are files outside the chat's folder.
//
// "Before" comes from Claude Code's own file history: every file a tool is
// about to write is backed up once per message as
// <Claude folder>/file-history/<chat id>/<hash>@v<n>, and the record lists
// them in its "file-history-snapshot" entries. <hash>@v1 is the file before
// the first change; a file with no v1 did not exist yet (made by the chat).
// Without that history (turned off, or an old chat) the counts come from the
// tool results in the record (their patches), summed.
//
// Plain Node; used by sessions_scan.js (Windows player) and mirror_web.js.
const fs = require('fs');
const path = require('path');

const cache = new Map();   // record -> { size, offset, files: Map(key -> info), patches: Map, result, stamp }

const norm = (p) => path.resolve(String(p || '')).replace(/[\\/]+$/, '');
const sameOrUnder = (file, folder) => {
  if (!folder) return true;
  const a = norm(file); const b = norm(folder);
  const win = process.platform === 'win32';
  const A = win ? a.toLowerCase() : a; const B = win ? b.toLowerCase() : b;
  return A === B || A.startsWith(B + path.sep);
};

// Lines of a text (a last line without a newline counts; an empty text has none).
function linesOf(text) {
  if (!text) return [];
  const l = String(text).split(/\r?\n/);
  if (l[l.length - 1] === '') l.pop();
  return l;
}

// How many lines were added and removed between two texts: Myers' shortest
// edit script (as git diff), after the common start and end are cut off.
// A very different pair stops early and counts every unmatched line.
function countDiff(before, after) {
  const a = linesOf(before); const b = linesOf(after);
  let s = 0; while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length; let eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  const n = ea - s; const m = eb - s;
  if (!n || !m) return { added: m, removed: n };
  const max = Math.min(n + m, 4000);
  const off = max + 1; const v = new Int32Array(2 * max + 3);
  for (let d = 0; d <= max; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[s + x] === b[s + y]) { x++; y++; }
      v[off + k] = x;
      // d edits in all: deletions + insertions = d, and deletions - insertions = n - m.
      if (x >= n && y >= m) return { added: (d - (n - m)) / 2, removed: (d + (n - m)) / 2 };
    }
  }
  // Too different to finish quickly: count the lines the other side lacks.
  const left = new Map(); for (let i = s; i < ea; i++) left.set(a[i], (left.get(a[i]) || 0) + 1);
  let common = 0; for (let j = s; j < eb; j++) { const c = left.get(b[j]); if (c) { common++; left.set(b[j], c - 1); } }
  return { added: m - common, removed: n - common };
}

function readText(file) { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } }

// The new part of a record since the last look (whole lines only).
function readFrom(file, from, size) {
  const fd = fs.openSync(file, 'r');
  try { const b = Buffer.alloc(size - from); fs.readSync(fd, b, 0, b.length, from); const text = b.toString('utf8'); const end = text.lastIndexOf('\n'); return end < 0 ? { text: '', used: 0 } : { text: text.slice(0, end + 1), used: Buffer.byteLength(text.slice(0, end + 1)) }; }
  finally { fs.closeSync(fd); }
}

// rec: the chat record (.jsonl). cwd: the chat's folder (files outside it are left out).
// historyRoot: <Claude folder>/file-history (default: next to the record's projects folder).
function of(rec, cwd, historyRoot) {
  let st; try { st = fs.statSync(rec); } catch { return null; }
  let c = cache.get(rec);
  if (!c || st.size < (c.offsets.get(rec) || 0)) { c = { offsets: new Map(), files: new Map(), patches: new Map(), result: null, stamp: '' }; cache.set(rec, c); }
  // The chat's own record, then its helper agents' records (<chat>/subagents/*.jsonl): VS Code
  // counts the files they write too. Each is read only from where the last look stopped.
  const records = [rec];
  try { const sub = path.join(rec.replace(/\.jsonl$/i, ''), 'subagents'); for (const f of fs.readdirSync(sub)) if (/\.jsonl$/i.test(f)) records.push(path.join(sub, f)); } catch {}
  for (const r of records) {
    let size = 0; try { size = fs.statSync(r).size; } catch { continue; }
    const from = c.offsets.get(r) || 0;
    if (size <= from) continue;
    const { text, used } = readFrom(r, from, size);
    c.offsets.set(r, from + used);
    for (const line of text.split('\n')) {
      if (line.includes('"file-history-snapshot"')) {
        let e; try { e = JSON.parse(line); } catch { continue; }
        const b = e.snapshot && e.snapshot.trackedFileBackups;
        for (const [name, info] of Object.entries(b || {})) {
          const full = path.isAbsolute(name) ? name : (info.realParentDir ? path.join(info.realParentDir, path.basename(name)) : path.join(cwd || '', name));
          const key = norm(full);
          const was = c.files.get(key) || { full, hash: '' };
          if (!was.hash && info.backupFileName) was.hash = String(info.backupFileName).replace(/@v\d+$/, '');
          c.files.set(key, was);
        }
      } else if (line.includes('"toolUseResult"') && /"(structuredPatch|filePath)"/.test(line)) {
        let e; try { e = JSON.parse(line); } catch { continue; }
        const r = e.toolUseResult; if (!r || typeof r !== 'object' || !r.filePath) continue;
        const key = norm(r.filePath);
        const p = c.patches.get(key) || { full: r.filePath, added: 0, removed: 0 };
        // How the file was before its first write, when the result says (a new file: empty).
        if (p.orig === undefined) { if (r.type === 'create') p.orig = ''; else if (typeof r.originalFile === 'string') p.orig = r.originalFile; }
        if (r.type === 'create' && (!r.structuredPatch || !r.structuredPatch.length)) p.added += linesOf(r.content).length;
        for (const h of Array.isArray(r.structuredPatch) ? r.structuredPatch : []) for (const l of h.lines || []) { if (l[0] === '+') p.added++; else if (l[0] === '-') p.removed++; }
        c.patches.set(key, p);
      }
    }
  }
  const dir = path.join(historyRoot || path.join(path.dirname(path.dirname(path.dirname(rec))), 'file-history'), path.basename(rec, '.jsonl'));
  // Counted again only when a tracked file changed on disk (or the record grew).
  const keys = new Set([...c.files.keys(), ...c.patches.keys()].filter((k) => sameOrUnder(k, cwd)));
  const stamp = [...c.offsets.values()].join(',') + '|' + [...keys].map((k) => { try { const s = fs.statSync(k); return s.size + ':' + s.mtimeMs; } catch { return 'x'; } }).join(',');
  if (c.result && c.stamp === stamp) return c.result;
  let files = 0; let added = 0; let removed = 0;
  for (const k of keys) {
    let d = null;
    const f = c.files.get(k);
    if (f && fs.existsSync(dir)) {
      const now = readText(k);
      const before = f.hash ? readText(path.join(dir, f.hash + '@v1')) : null;
      // No v1 backup: the chat made the file (it did not exist before).
      d = countDiff(before === null ? '' : before, now === null ? '' : now);
    } else if (c.patches.has(k)) { const p = c.patches.get(k); if (typeof p.orig === 'string') { const now = readText(k); d = countDiff(p.orig, now === null ? '' : now); } else d = p; }
    if (!d || (!d.added && !d.removed)) continue;
    files++; added += d.added; removed += d.removed;
  }
  c.result = { files, added, removed };
  c.stamp = stamp;
  return c.result;
}

// "1.5k" as Claude's panel writes it: one decimal under 10,000, none above; plain under 1,000.
function short(n) { return n >= 1000 ? `${Number((n / 1000).toFixed(n < 1e4 ? 1 : 0))}k` : String(n); }

module.exports = { of, short, countDiff };

if (require.main === module) {
  const [rec, cwd] = process.argv.slice(2);
  const r = of(rec, cwd);
  console.log(JSON.stringify(r), r ? `+${short(r.added)} -${short(r.removed)}` : '');
}
