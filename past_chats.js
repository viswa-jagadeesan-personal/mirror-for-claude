// Past chats (asked by the user on 2026-11-13): EVERY chat on this computer, not only
// the last day's, for every player: a list (newest first) with title, project and
// date, a search box, open any to read it (the players follow its record).
// Titles as in the live chat list (sessions_scan.js): your own name, Claude's
// title, else the first message. A small index (bridge/past_index.json) keeps
// what was read per record (by size and time), so only new or changed records
// are read again: the first look reads the start and end of each record once.
//   const past = require('./past_chats.js');
//   past.list({ projects, bridge, q, offset, limit })  -> { total, items: [...], ms }
//   node past_chats.js [search words] --projects <folder> --bridge <folder>
const fs = require('fs');
const path = require('path');

const HEAD = 96 * 1024; const TAIL = 64 * 1024;

function typed(content) {
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) for (const b of content) if (b && b.type === 'text') text += `${b.text} `;
  return text.replace(/<(ide_[a-z_]+|system-reminder|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g, ' ').replace(/\s+/g, ' ').trim();
}
const short = (t, max) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 3)}...` : t; };

function readPart(file, start, len) {
  let fd; try { fd = fs.openSync(file, 'r'); const b = Buffer.alloc(len); const n = fs.readSync(fd, b, 0, len, start); return b.toString('utf8', 0, n); } catch { return ''; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}

// One record: first message, cwd, titles (from the start and the end), last time.
function look(file, size) {
  const out = { first: '', cwd: '', aiTitle: '', customTitle: '', last: '' };
  const scan = (text, fromTail) => {
    const lines = text.split('\n'); if (fromTail) lines.shift();   // the first tail line may be cut
    for (const l of lines) {
      if (!l || l[0] !== '{') continue;
      let e; try { e = JSON.parse(l); } catch { continue; }
      if (e.type === 'ai-title' && e.aiTitle) out.aiTitle = String(e.aiTitle);
      if (e.type === 'custom-title' && e.customTitle) out.customTitle = String(e.customTitle);
      if (e.timestamp) out.last = e.timestamp;
      if (!out.cwd && e.cwd) out.cwd = String(e.cwd);
      if (!out.first && e.type === 'user' && !e.isMeta && !e.isSidechain && !e.isCompactSummary) {
        const tx = typed(e.message && e.message.content);
        if (tx && !tx.startsWith('<') && !/^\[Request interrupted/.test(tx)) out.first = short(tx, 80);
      }
    }
  };
  scan(readPart(file, 0, Math.min(HEAD, size)), false);
  if (size > HEAD) scan(readPart(file, Math.max(HEAD, size - TAIL), Math.min(TAIL, size - HEAD)), true);
  return out;
}

// Every record with its size and time: [{ folder, file, st }].
function records(projects) {
  const out = [];
  let folders = []; try { folders = fs.readdirSync(projects, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch {}
  for (const d of folders) {
    const dir = path.join(projects, d.name);
    let files = []; try { files = fs.readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile() && /\.jsonl$/i.test(f.name)); } catch {}
    for (const f of files) { const file = path.join(dir, f.name); try { out.push({ folder: d.name, file, st: fs.statSync(file) }); } catch {} }
  }
  return out;
}
// The same without waiting (the browser player's server, 2026-12-03): ~660 records took 66 to
// 92 ms of a frozen server at each Past chats look or search key; the looks now run side by side.
async function recordsAsync(projects) {
  const fsp = fs.promises;
  let folders = []; try { folders = (await fsp.readdir(projects, { withFileTypes: true })).filter((d) => d.isDirectory()); } catch {}
  const lists = await Promise.all(folders.map(async (d) => {
    const dir = path.join(projects, d.name);
    let files = []; try { files = (await fsp.readdir(dir, { withFileTypes: true })).filter((f) => f.isFile() && /\.jsonl$/i.test(f.name)); } catch {}
    return Promise.all(files.map(async (f) => { const file = path.join(dir, f.name); try { return { folder: d.name, file, st: await fsp.stat(file) }; } catch { return null; } }));
  }));
  return lists.flat().filter(Boolean);
}
// The index, kept in memory while its file is unchanged (it was parsed again at every look).
let indexMemo = { file: '', mtime: 0, data: null };
function readIndex(indexFile) {
  let mtime = 0; try { mtime = fs.statSync(indexFile).mtimeMs; } catch { return {}; }
  if (indexMemo.file === indexFile && indexMemo.mtime === mtime && indexMemo.data) return indexMemo.data;
  let data = {}; try { data = JSON.parse(fs.readFileSync(indexFile, 'utf8')) || {}; } catch {}
  indexMemo = { file: indexFile, mtime, data };
  return data;
}

function list(opts = {}) { return build(opts, records(opts.projects)); }
async function listAsync(opts = {}) { return build(opts, await recordsAsync(opts.projects), Date.now()); }
function build({ projects, bridge, q = '', offset = 0, limit = 50, names } = {}, recs, started) {
  const t0 = started || Date.now();
  const indexFile = bridge ? path.join(bridge, 'past_index.json') : '';
  const index = indexFile ? readIndex(indexFile) : {};
  const next = {}; const items = []; let changed = false;
  {
    for (const { folder, file, st } of recs) {
      const d = { name: folder };
      if (!st.size) continue;
      const k = file; let rec = index[k];
      if (!rec || rec.size !== st.size || rec.mtime !== st.mtimeMs) { rec = { size: st.size, mtime: st.mtimeMs, ...look(file, st.size) }; changed = true; }
      next[k] = rec;
      const project = rec.cwd ? rec.cwd.split(/[\\/]/).filter(Boolean).pop() : d.name;
      items.push({ path: file, title: rec.customTitle || rec.aiTitle || rec.first || project || 'Claude Code', first: rec.first, project, cwd: rec.cwd, changed: new Date(st.mtimeMs).toISOString(), size: st.size });
    }
  }
  if (Object.keys(index).length !== Object.keys(next).length) changed = true;
  if (changed && indexFile) { try { fs.mkdirSync(bridge, { recursive: true }); fs.writeFileSync(`${indexFile}.tmp`, JSON.stringify(next)); fs.renameSync(`${indexFile}.tmp`, indexFile); indexMemo = { file: indexFile, mtime: fs.statSync(indexFile).mtimeMs, data: next }; } catch {} }
  // Your own names (chat_names.js) win, as in the live list.
  let own = names; if (!own && bridge) { try { own = require('./chat_names.js').all(bridge); } catch { own = {}; } }
  if (own) for (const it of items) { const l = own[String(it.path).replace(/\\/g, '/').toLowerCase()]; if (l && l.name) it.title = l.name; if (l) { it.pinned = !!l.pinned; it.color = l.color || ''; it.note = l.note || ''; } }
  items.sort((a, b) => (a.changed < b.changed ? 1 : a.changed > b.changed ? -1 : 0));
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
  const hits = words.length ? items.filter((it) => { const hay = `${it.title} ${it.first} ${it.project} ${it.note || ''}`.toLowerCase(); return words.every((w) => hay.includes(w)); }) : items;
  return { total: items.length, found: hits.length, items: hits.slice(Number(offset) || 0, (Number(offset) || 0) + Math.min(200, Number(limit) || 50)), ms: Date.now() - t0 };
}

module.exports = { list, listAsync, look };

if (require.main === module) {
  const a = process.argv.slice(2); const opt = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : ''; };
  const q = a.filter((x, i) => !x.startsWith('--') && !(i > 0 && a[i - 1].startsWith('--'))).join(' ');
  const r = list({ projects: opt('--projects'), bridge: opt('--bridge'), q, limit: Number(opt('--limit')) || 50, offset: Number(opt('--offset')) || 0 });
  process.stdout.write(JSON.stringify(r) + '\n');
}
