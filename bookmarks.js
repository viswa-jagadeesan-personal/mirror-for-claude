// Bookmarked replies of a Claude chat, the same ones Claude's panel in VS Code
// keeps (extension 2.1.335: the bookmark button under a reply, and the
// Bookmarks panel behind the bookmark in the panel's header). VS Code keeps
// them in its own storage, one file per chat:
//   <VS Code user folder>/globalStorage/anthropic.claude-code/session-bookmarks/<chat id>.json
//   { "updatedAt": <ms>, "bookmarks": [ { "uuid": "<reply's record id>", "addedAt": <ms>, "writtenAt": <ms> } ] }
// The players read and write that same file, so a reply bookmarked in a
// player shows as bookmarked in VS Code and the other way round (VS Code
// reads the file again before it shows the list). Written whole to a
// temporary file and renamed, as VS Code does.
// Plain Node; used by mirror_web.js (browser) and the Windows player (node bookmarks.js ...).
const fs = require('fs');
const path = require('path');
const os = require('os');

function storeDir() {
  if (process.env.MIRROR_BOOKMARKS_DIR) return process.env.MIRROR_BOOKMARKS_DIR;
  const user = process.platform === 'win32' ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), 'Code', 'User')
    : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Code', 'User')
      : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Code', 'User');
  return path.join(user, 'globalStorage', 'anthropic.claude-code', 'session-bookmarks');
}
// A chat id names a file only when it is a plain id (as VS Code: no slashes, at most 128 letters).
const okId = (id) => /^[A-Za-z0-9_-]{1,128}$/.test(String(id || ''));
const fileOf = (id) => path.join(storeDir(), `${id}.json`);

function list(id) {
  if (!okId(id)) return [];
  try {
    const j = JSON.parse(fs.readFileSync(fileOf(id), 'utf8'));
    const seen = new Set();
    return (Array.isArray(j.bookmarks) ? j.bookmarks : []).filter((b) => b && typeof b.uuid === 'string' && b.uuid && typeof b.addedAt === 'number' && !seen.has(b.uuid) && seen.add(b.uuid))
      .sort((a, b) => (a.writtenAt || a.addedAt) - (b.writtenAt || b.addedAt));
  } catch { return []; }
}

// Bookmark a reply (on: true), take the bookmark off (on: false) or switch it (on: undefined).
// writtenAt: when the reply was written (the record's time), shown in the list.
// record: the chat's record; with it a reply made of several record lines counts as one, so
// taking the bookmark off removes it from every line of that reply (VS Code may have put it on
// another line of the same reply than the one clicked in a player).
function set(id, uuid, on, writtenAt, record) {
  if (!okId(id)) throw new Error('Unknown chat');
  uuid = String(uuid || ''); if (!uuid || uuid.length > 128) throw new Error('Unknown reply');
  let j = {}; try { j = JSON.parse(fs.readFileSync(fileOf(id), 'utf8')) || {}; } catch {}
  const x = record ? indexOf(record) : null;
  const mid = (x && x.msgOf.get(uuid)) || uuid;
  const same = (b) => b.uuid === uuid || (!!x && (x.msgOf.get(b.uuid) || b.uuid) === mid);
  const now = list(id); const has = now.some(same);
  const want = on === undefined ? !has : !!on;
  let next = want ? now.filter((b) => b.uuid !== uuid) : now.filter((b) => !same(b));
  if (want) { const w = Date.parse(writtenAt || '') || 0; next.push({ uuid, addedAt: Date.now(), ...(w ? { writtenAt: w } : {}) }); }
  next = next.sort((a, b) => (a.writtenAt || a.addedAt) - (b.writtenAt || b.addedAt));
  const f = fileOf(id);
  if (!next.length) { try { fs.unlinkSync(f); } catch {} return { on: false, list: [] }; }
  fs.mkdirSync(storeDir(), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ updatedAt: Date.now(), ...(j.projects ? { projects: j.projects } : {}), bookmarks: next }));
  fs.renameSync(tmp, f);
  return { on: want, list: next };
}

// The words of bookmarked replies, read from the chat's record: uuid -> text (null = not found).
// A reply made of several record lines (one message id) is put together, as the panel shows it.
// Index of a record's replies, read on from where the last look stopped:
// record line id -> reply (message id), reply -> its words and time.
const indexes = new Map(); const KEEP = 30;
function indexOf(record) {
  let st; try { st = fs.statSync(record); } catch { return null; }
  let x = indexes.get(record);
  if (!x || st.size < x.offset) x = { offset: 0, msgOf: new Map(), words: new Map(), at: new Map() };
  // Only the records looked at most recently are kept (each holds the words of its replies).
  indexes.delete(record); indexes.set(record, x); while (indexes.size > KEEP) indexes.delete(indexes.keys().next().value);
  if (st.size > x.offset) {
    const fd = fs.openSync(record, 'r'); let text = '';
    try { const b = Buffer.alloc(st.size - x.offset); fs.readSync(fd, b, 0, b.length, x.offset); text = b.toString('utf8'); } finally { fs.closeSync(fd); }
    const end = text.lastIndexOf('\n'); text = end < 0 ? '' : text.slice(0, end + 1);
    x.offset += Buffer.byteLength(text);
    for (const line of text.split('\n')) {
      if (!line.includes('"assistant"')) continue;
      let e; try { e = JSON.parse(line); } catch { continue; }
      if (e.type !== 'assistant' || !e.message || !e.uuid || e.isSidechain) continue;
      const mid = e.message.id || e.uuid;
      x.msgOf.set(e.uuid, mid);
      const words = (Array.isArray(e.message.content) ? e.message.content : []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (words) { x.words.set(mid, ((x.words.get(mid) || '') + '\n\n' + words).trim()); x.at.set(mid, e.timestamp || ''); }
    }
  }
  return x;
}
function texts(record, uuids) {
  const out = {}; for (const u of uuids || []) out[u] = null;
  const x = indexOf(record); if (!x) return out;
  for (const u of Object.keys(out)) { const mid = x.msgOf.get(u); if (mid && x.words.has(mid)) out[u] = x.words.get(mid); }
  return out;
}
// The reply (message id) a record line belongs to.
function midOf(record, uuid) { const x = indexOf(record); return (x && x.msgOf.get(uuid)) || ''; }
// The replies (message ids) of a chat that carry a bookmark, for the bookmark under each reply.
function marked(id, record) {
  const x = indexOf(record); const out = new Set(); if (!x) return out;
  for (const b of list(id)) out.add(x.msgOf.get(b.uuid) || b.uuid);
  return out;
}

// The first line worth showing of a reply (as the panel's list: no heading marks, bullets, ** or `).
function firstLine(text) {
  let fence = false; let code = null;
  for (const raw of String(text || '').split('\n')) {
    const l = raw.trim();
    if (l.startsWith('```')) { fence = !fence; continue; }
    if (!l) continue;
    if (fence) { code = code || l; continue; }
    const a = l.slice(0, 300).replace(/^#+\s+|^[-*>]\s+|^\d+\.\s+/, '').replace(/(\*\*|\*)(\S(?:.*?\S)?)\1/g, '$2').replace(/`([^`]*)`/g, '$1').trim();
    if (a && !/^[-*_=\s]+$/.test(a)) return a;
  }
  return code || String(text || '').trim();
}

module.exports = { indexSize: () => indexes.size, storeDir, list, set, texts, marked, midOf, firstLine };

// node bookmarks.js list <chat id> | set <chat id> <uuid> on|off|switch [writtenAt] | marks <chat id> <record> | texts <record> <uuid>...
if (require.main === module) {
  const [cmd, a, b, c, d] = process.argv.slice(2);
  try {
    if (cmd === 'list') console.log(JSON.stringify(list(a)));
    else if (cmd === 'set') console.log(JSON.stringify(set(a, b, c === 'on' ? true : c === 'off' ? false : undefined, d, process.argv[7])));
    else if (cmd === 'marks') { const x = indexOf(b); const out = {}; for (const m of list(a)) out[m.uuid] = (x && x.msgOf.get(m.uuid)) || m.uuid; console.log(JSON.stringify(out)); }
    else if (cmd === 'texts') { const t = texts(a, process.argv.slice(4)); for (const k of Object.keys(t)) t[k] = t[k] === null ? null : { text: t[k], first: firstLine(t[k]) }; console.log(JSON.stringify(t)); }
    else { console.log('node bookmarks.js list <chat id> | set <chat id> <uuid> on|off|switch [time] [record] | marks <chat id> <record> | texts <record> <uuid>...'); process.exitCode = 1; }
  } catch (e) { console.log(JSON.stringify({ error: e.message })); process.exitCode = 1; }
}
