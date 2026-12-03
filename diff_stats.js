// Lines added and removed in one Claude chat, the same numbers as the "+1.5k -344"
// counter in the header of Claude's panel in VS Code (extension 2.1.335,
// "Review changes: N files, X lines added, Y lines removed"). Worked out from the
// extension's own rules (read in its extension.js, 2026-12-04):
//
//  1. Where each file started. Claude Code backs every file up before its first
//     change and lists the backups in the record ("file-history-snapshot" and
//     "file-history-delta" lines). Per file the FIRST listed backup counts:
//     backupFileName null = the file did not exist (all its lines are new); a
//     first listing with version > 1, or a backup name listed again with a later
//     time, = "its earlier version wasn't kept" (left out). A snapshot line with
//     as many backups as the one before it (and more than one) is not read again.
//     Claude Code also tells VS Code about every file its file tools write, with
//     the text before the first write, helper agents' writes included; VS Code
//     holds those texts in memory. Here they come from the records: a new file
//     (Write "File created"), the tool result's original text, or a helper's edits
//     undone one by one from the text after them. The earliest start per file wins.
//  2. Which files. Only files inside the chat's folder (and any other open
//     folders) count; Claude's plans folder and its projects folder never do.
//     At most 500 files are compared; files over 2 MB or 50,000 lines, files with
//     a 0 byte in their first 8,000 bytes (not text), links and hard links are
//     left out. A file in a removed .claude/worktrees/<name> counts as merged (same).
//  3. How lines are counted. Both texts: UTF-16 LE with its mark, else UTF-8;
//     the mark is dropped and CRLF read as LF. Equal texts = no change. One side
//     empty: every line of the other (a last empty piece after the final newline
//     is not a line). Otherwise the shortest line diff (Myers), where the last
//     line gets a newline added when it has none; when that search would cost more
//     than the extension allows (its 30 ms budget), lines are counted as a
//     multiset instead (each line of one side matched once on the other).
//  4. Files = changed + deleted ones; a file made by the chat and gone again is
//     unchanged. The counter hides itself at 0 files.
// Plain Node; used by sessions_scan.js (Windows player) and mirror_web.js.
const fs = require('fs');
const path = require('path');
const os = require('os');

const WIN = process.platform === 'win32' || process.platform === 'darwin';
const lc = (p) => { const t = String(p).normalize('NFC'); return WIN ? t.toLowerCase() : t; };
const under = (root, file) => { const r = path.relative(lc(root), lc(file)); return r === '' || (!path.isAbsolute(r) && r !== '..' && !r.startsWith('..' + path.sep)); };
const BACKUP_NAME = /^[0-9a-f]{16}(?:[0-9a-f]{48})?@v\d+$/;
const MAX_FILES = 5000; const MAX_COMPARED = 500; const MAX_BYTES = 2097152; const MAX_LINES = 50000;

// ------------------------------------------------------------------ line counts
// Lines as the extension counts them when one side is empty (split on LF, a last empty piece dropped).
function linesOf(text) { const l = String(text).split('\n'); if (l[l.length - 1] === '') l.pop(); return l; }
// Lines as its diff sees them: the last one gets a newline when it has none.
function tokensOf(text) { const l = String(text).split('\n'); const last = l.pop(); if (last) l.push(last + '\n'); return l; }

// The extension's search budget: (30 ms + 1) * 1e6 cost units, a round of the search costing
// 80 + 115 per diagonal in its first half + 30 per other diagonal + 3 per matched line.
const BUDGET = 31e6;
function roundCost(round, matched) {
  const o = round; const s = Math.max(0, Math.min(o, round >> 1));
  return (s > 0 ? 80 : 0) + s * 115 + (o - s) * 30 + matched * 3;
}
// Edit distance (insertions + deletions) of two token lists, or -1 when over the budget.
function editDistance(a, b) {
  const ids = new Map(); const id = (x) => { let v = ids.get(x); if (v === undefined) { v = ids.size; ids.set(x, v); } return v; };
  let A = Int32Array.from(a, id); let B = Int32Array.from(b, id);
  let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length; let eb = B.length; while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
  A = A.subarray(s, ea); B = B.subarray(s, eb);
  const n = A.length; const m = B.length;
  if (!n || !m) return n + m;
  const max = n + m; const off = max + 1; const v = new Int32Array(2 * max + 3);
  let budget = BUDGET;
  for (let d = 0; d <= max; d++) {
    let matched = 0;
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k; const x0 = x;
      while (x < n && y < m && A[x] === B[y]) { x++; y++; }
      matched += x - x0;
      v[off + k] = x;
      if (x >= n && y >= m) return d;
    }
    budget -= roundCost(d + 1, matched);
    if (budget < 0) return -1;
  }
  return -1;
}
// { added, removed } between two texts (already decoded), or null when they are equal.
function countDiff(before, after) {
  if (before === after) return null;
  const r = before == null ? '' : before; const o = after == null ? '' : after;
  if (r === '' || o === '') return { added: linesOf(o).length, removed: linesOf(r).length };
  const a = tokensOf(r); const b = tokensOf(o);
  const d = editDistance(a, b);
  if (d >= 0) return { added: (d + (b.length - a.length)) / 2, removed: (d - (b.length - a.length)) / 2 };
  const L = linesOf(r); const R = linesOf(o); const left = new Map();
  for (const x of L) left.set(x, (left.get(x) || 0) + 1);
  let added = 0; for (const x of R) { const c = left.get(x); if (c) left.set(x, c - 1); else added++; }
  return { added, removed: L.length - (R.length - added) };
}
// A file's bytes as text the way the extension reads it; null when it is not text or too big.
function textOf(buf) {
  if (!buf) return undefined;
  const u16 = buf[0] === 255 && buf[1] === 254;
  if (!u16 && buf.subarray(0, 8000).includes(0)) return null;
  const s = buf.toString(u16 ? 'utf16le' : 'utf8');
  let nl = 0; for (let i = s.indexOf('\n'); i !== -1; i = s.indexOf('\n', i + 1)) if (++nl > MAX_LINES) return null;
  return s.replace(/^﻿/, '').replaceAll('\r\n', '\n');
}

// ------------------------------------------------------------------ reading records
function readFrom(file, from, size) {
  const fd = fs.openSync(file, 'r');
  try {
    const b = Buffer.alloc(size - from); fs.readSync(fd, b, 0, b.length, from);
    const end = b.lastIndexOf(10); if (end < 0) return { text: '', used: 0 };
    return { text: b.subarray(0, end + 1).toString('utf8'), used: end + 1 };
  } finally { fs.closeSync(fd); }
}
const HISTORY = '{"type":"file-history-';
const countOf = (s, w) => { let n = 0; for (let i = s.indexOf(w); i !== -1; i = s.indexOf(w, i + 1)) n++; return n; };

// The backups listed in the record, as the extension keeps them (first per path).
function noteBackupLine(c, line, folder) {
  if (!line.startsWith(HISTORY) || line.length > 4194304) return;
  const n = countOf(line, '"backupFileName":');
  if (n > 1 && n === c.inSnapshot) return;
  let e; try { e = JSON.parse(line); } catch { return; }
  if (!e || typeof e !== 'object') return;
  if (e.type === 'file-history-delta') { if (keepBackup(c, e.trackingPath, e.backup, folder)) c.inSnapshot++; }
  else if (e.snapshot && typeof e.snapshot === 'object' && e.snapshot.trackedFileBackups && typeof e.snapshot.trackedFileBackups === 'object') {
    c.inSnapshot = n;
    for (const [name, b] of Object.entries(e.snapshot.trackedFileBackups)) keepBackup(c, name, b, folder);
  }
}
function keepBackup(c, name, b, folder) {
  if (typeof name !== 'string' || !b || typeof b !== 'object' || Array.isArray(b)) return false;
  const { backupFileName: r, backupTime, realParentDir: dir, version } = b;
  if ((r !== null && typeof r !== 'string') || [name, r, dir].some((p) => typeof p === 'string' && p.length > 1024)) return false;
  const at = (typeof backupTime === 'string' && Date.parse(backupTime)) || 0;
  const same = c.byName.get(r == null ? '' : r);
  if (same && at > same.at) same.late = true;
  const full = typeof dir === 'string' && path.isAbsolute(dir) ? path.join(dir, path.basename(name)) : path.resolve(folder || '', name);
  if (c.byPath.has(full) || c.byPath.size >= MAX_FILES || countOf(full, path.sep) > 64) return false;
  const late = version !== 1 && !c.tracked.has(name);
  const u = { path: full, backup: r, at, late };
  c.tracked.add(name); c.byPath.set(full, u); if (r !== null) c.byName.set(r, u);
  return true;
}

// Every write by a file tool (the chat's own and its helper agents'), in order: what the
// extension is told. Kept per path: the first write's start when the record says it, else
// the steps needed to work it out (edits to undo, up to a write whose start is known).
const WRITERS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
function noteWriteLine(c, line) {
  if (!line.includes('"tool_use"') && !line.includes('"tool_result"')) return;
  let e; try { e = JSON.parse(line); } catch { return; }
  const content = e && e.message && Array.isArray(e.message.content) ? e.message.content : [];
  const at = Date.parse(e.timestamp || '') || 0;
  for (const b of content) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'tool_use' && WRITERS.has(b.name) && b.input) {
      const p = b.input.file_path || b.input.notebook_path;
      if (typeof p === 'string' && path.isAbsolute(p)) c.uses.set(b.id, { path: p, at, name: b.name, input: b.input });
    } else if (b.type === 'tool_result' && c.uses.has(b.tool_use_id)) {
      const u = c.uses.get(b.tool_use_id); c.uses.delete(b.tool_use_id);
      const words = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map((x) => (x && x.text) || '').join('') : '';
      if (b.is_error || /^<tool_use_error>|^Error/i.test(words.trim())) continue;
      const r = e.toolUseResult && typeof e.toolUseResult === 'object' ? e.toolUseResult : null;
      const w = { at: u.at, name: u.name };
      if ((r && r.type === 'create') || /^File created successfully/.test(words.trim())) w.start = { kind: 'none' };
      else if (r && typeof r.originalFile === 'string') w.start = { kind: 'held', text: r.originalFile };
      else if (u.name === 'Edit') w.edits = [{ old: String(u.input.old_string ?? ''), new: String(u.input.new_string ?? ''), all: !!u.input.replace_all }];
      else if (u.name === 'MultiEdit' && Array.isArray(u.input.edits)) w.edits = u.input.edits.map((x) => ({ old: String(x.old_string ?? ''), new: String(x.new_string ?? ''), all: !!x.replace_all }));
      const list = c.writes.get(u.path) || []; if (!c.writes.has(u.path)) c.writes.set(u.path, list);
      // Once a start is known, later writes are not needed to work out the first one.
      if (!list.some((x) => x.start)) list.push(w);
    }
  }
}
// The text a file had before its first write, worked out from the writes after it.
function firstStart(list, file) {
  if (!list.length) return null;
  if (list[0].start) return list[0].start;
  let k = list.findIndex((x) => x.start);
  let text;
  if (k >= 0) { if (list[k].start.kind !== 'held') return { kind: 'unknown' }; text = list[k].start.text; } else {
    k = list.length;
    let buf; try { buf = fs.readFileSync(file); } catch { return { kind: 'unknown' }; }
    text = textOf(buf); if (typeof text !== 'string') return { kind: 'unknown' };
  }
  text = text.replace(/^﻿/, '').replaceAll('\r\n', '\n');
  for (let i = k - 1; i >= 0; i--) {
    const w = list[i]; if (!w.edits) return { kind: 'unknown' };
    for (let j = w.edits.length - 1; j >= 0; j--) {
      const x = w.edits[j]; const nw = x.new.replaceAll('\r\n', '\n'); const old = x.old.replaceAll('\r\n', '\n');
      if (!nw) return { kind: 'unknown' };
      if (x.all) text = text.split(nw).join(old);
      else { const at = text.indexOf(nw); if (at < 0 || text.indexOf(nw, at + 1) >= 0) return { kind: 'unknown' }; text = text.slice(0, at) + old + text.slice(at + nw.length); }
    }
  }
  return { kind: 'held', text };
}

// ------------------------------------------------------------------ the count
// Kept for the chats looked at most recently only (each holds texts from the record): the
// scanner lists at most 20 chats, so a server running for days does not keep every chat ever seen.
const cache = new Map(); const KEEP = 30;
function remember(map, key, value, keep) { map.delete(key); map.set(key, value); while (map.size > keep) map.delete(map.keys().next().value); }
function configOf(rec) { return path.dirname(path.dirname(path.dirname(rec))); }
const realOr = (p) => { try { return fs.realpathSync.native(p); } catch { return p; } };

// rec: the chat record (.jsonl). cwd: the chat's folder, or a list of open folders.
// opts.configDir: Claude's folder (default: the one holding the record's projects folder).
function of(rec, cwd, opts = {}) {
  let st; try { st = fs.statSync(rec); } catch { return null; }
  const folders = (Array.isArray(cwd) ? cwd : [cwd]).filter(Boolean).map(String);
  const config = opts.configDir || (typeof opts === 'string' ? opts : configOf(rec));
  let c = cache.get(rec);
  if (!c || st.size < (c.offsets.get(rec) || 0) || c.folder !== (folders[0] || '')) {
    c = { folder: folders[0] || '', offsets: new Map(), byPath: new Map(), byName: new Map(), tracked: new Set(), inSnapshot: 0, uses: new Map(), writes: new Map(), starts: new Map(), compared: new Map(), result: null, stamp: '' };
  }
  remember(cache, rec, c, KEEP);
  const records = [rec];
  try { const sub = path.join(rec.replace(/\.jsonl$/i, ''), 'subagents'); for (const f of fs.readdirSync(sub)) if (/\.jsonl$/i.test(f)) records.push(path.join(sub, f)); } catch {}
  for (const r of records) {
    let size = 0; try { size = fs.statSync(r).size; } catch { continue; }
    const from = c.offsets.get(r) || 0; if (size <= from) continue;
    const { text, used } = readFrom(r, from, size);
    c.offsets.set(r, from + used);
    for (const line of text.split('\n')) {
      if (r === rec) noteBackupLine(c, line, c.folder);
      noteWriteLine(c, line);
    }
  }
  // Counted again only when the record grew or a file of the chat changed on disk.
  const paths = new Set([...c.byPath.keys(), ...c.writes.keys()]);
  const stamp = [...c.offsets.values()].join(',') + '|' + [...paths].map((k) => { try { const s = fs.statSync(k); return s.size + ':' + s.mtimeMs; } catch { return 'x'; } }).join(',');
  if (c.result && c.stamp === stamp) return c.result;
  c.result = count(c, folders, config, path.basename(rec, '.jsonl'));
  c.stamp = stamp;
  return c.result;
}

function count(c, folders, config, sessionId) {
  // Starts: backups first, then what VS Code is told; per file the earliest wins.
  const starts = [];
  for (const b of c.byPath.values()) starts.push({ path: b.path, at: b.at, before: b.late ? { kind: 'unknown' } : b.backup === null ? { kind: 'none' } : { kind: 'backup', name: b.backup } });
  // A start worked out from the file's text now (edits undone) is kept until the file or its writes change.
  for (const [p, list] of c.writes) {
    if (!list.length) continue;
    const key = list.length + '|' + (list.some((x) => x.start) ? '' : statKey(p));
    let k = c.starts.get(p); if (!k || k.key !== key) { k = { key, start: firstStart(list, p) || { kind: 'unknown' } }; c.starts.set(p, k); }
    starts.push({ path: p, at: list[0].at, before: k.start });
  }
  const roots = [];
  for (const f of folders) { const real = realOr(f); roots.push({ shown: f, real, root: real }); if (process.platform === 'win32') roots.push({ shown: f, real, root: f }); }
  const leftOut = [path.join(config, 'plans'), path.join(config, 'projects')].map(realOr);
  const places = new Map();
  for (const s of starts) {
    const d = roots.find((x) => under(x.root, s.path));
    if (!d) continue; // outside the open folders: never counted
    const rel = path.relative(lc(d.root), lc(s.path)).split(path.sep).length;
    const tail = path.resolve(s.path).split(path.sep).slice(-rel);
    const real = path.join(d.real, ...tail); const shown = path.join(d.shown, ...tail);
    if (leftOut.some((x) => under(x, real))) continue;
    const key = lc(shown); const was = places.get(key);
    if (was && was.at <= s.at) continue;
    places.set(key, { path: shown, at: s.at, before: s.before });
  }
  let files = 0; let added = 0; let removed = 0; let n = 0;
  const list = []; const seen = new Set();
  for (const p of places.values()) {
    if (n++ >= MAX_COMPARED || p.before.kind === 'unknown') continue;
    // Each file is compared again only when it changed on disk or its start did (one edited file
    // used to recompare every file of the chat: ~100-300 ms on the server's thread, 2026-12-04).
    const was = c.compared.get(p.path);
    const now = statKey(p.path);
    let r;
    if (was && now && was.now === now && sameStart(was.before, p.before)) r = was.r;   // a missing file: always again (a removed worktree counts as merged)
    else { r = compareFile(p, config, sessionId); c.compared.set(p.path, { now, before: p.before, r }); }
    seen.add(p.path);
    if (!r) continue;
    list.push({ path: p.path, before: p.before, ...r });
    if (r.state === 'changed' || r.state === 'deleted') files++;
    added += r.added; removed += r.removed;
  }
  for (const k of c.compared.keys()) if (!seen.has(k)) c.compared.delete(k);
  const out = { files, added, removed };
  Object.defineProperty(out, 'list', { value: list }); // per file, for checks; not sent to the players
  return out;
}

// A file as it is on disk now (link / size / time / links), '' when missing.
function statKey(file) { try { const s = fs.lstatSync(file); return [s.isSymbolicLink() ? 'l' : s.isFile() ? 'f' : 'o', s.size, s.mtimeMs, s.nlink, s.ino].join(':'); } catch { return ''; } }
// The same start: backups never change (their name carries the version); a held text is the same string.
function sameStart(a, b) { return !!a && !!b && a.kind === b.kind && (a.kind === 'backup' ? a.name === b.name : a.kind === 'held' ? a.text === b.text : true); }

function compareFile(p, config, sessionId) {
  try {
    let now;
    let ls = null; try { ls = fs.lstatSync(p.path); } catch {}
    if (ls) {
      if (ls.isSymbolicLink() || (ls.isFile() && ls.nlink > 1) || !ls.isFile()) return null;
      if (ls.size > MAX_BYTES) return null;
      now = fs.readFileSync(p.path);
    } else {
      const wt = /^.*[\\/]\.claude[\\/]worktrees[\\/][^\\/]+(?=[\\/])/.exec(p.path);
      if (wt && !fs.existsSync(wt[0])) return { state: 'same', added: 0, removed: 0 };
    }
    let before;
    if (p.before.kind === 'backup') {
      if (!BACKUP_NAME.test(p.before.name)) return null;
      const f = path.join(config, 'file-history', sessionId, p.before.name);
      const s = fs.lstatSync(f); if (!s.isFile()) return null; if (s.size > MAX_BYTES) return null;
      before = fs.readFileSync(f);
    } else if (p.before.kind === 'held') before = Buffer.from('﻿' + p.before.text.replace(/^﻿/, ''));
    if (before && now && before.equals(now)) return { state: 'same', added: 0, removed: 0 };
    const a = before ? textOf(before) : undefined; const b = now ? textOf(now) : undefined;
    if (a === null || b === null) return null;
    const d = countDiff(a, b);
    if (!d) return { state: 'same', added: 0, removed: 0 };
    return { state: now ? 'changed' : 'deleted', added: d.added, removed: d.removed };
  } catch { return null; }
}

// "1.5k" as Claude's panel writes it: one decimal under 10,000, none above; plain under 1,000.
function short(n) { return n >= 1000 ? `${Number((n / 1000).toFixed(n < 1e4 ? 1 : 0))}k` : String(n); }

module.exports = { of, cacheSize: () => cache.size, short, countDiff, textOf, linesOf, tokensOf, editDistance };

if (require.main === module) {
  const [rec, ...dirs] = process.argv.slice(2).filter((a) => a !== '--list');
  const r = of(rec, dirs.length ? dirs : undefined);
  if (r && process.argv.includes('--list')) for (const x of r.list) if (x.state !== 'same') console.log(x.state, `+${x.added} -${x.removed}`, x.path);
  console.log(JSON.stringify(r), r ? `+${short(r.added)} -${short(r.removed)}` : '');
}
