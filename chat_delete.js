// Delete a chat for good (asked by the user on 2026-11-13), for every player: the
// chat's record (<projects>/<project folder>/<session id>.jsonl) and its own side
// folder of the same name (tool-results ...), if there is one.
// Safety: only a .jsonl lying directly in a project folder of Claude's projects
// folder (no other file, nothing outside it, no links followed out of it); never
// while Claude is working in that chat or waits on its Allow box / question; the
// players ask "cannot be undone" first. The chat's name, colour and pin go too.
//   const r = require('./chat_delete.js').remove({ projects, bridge, path, state })
//   node chat_delete.js <chat path> --projects <folder> --bridge <folder> [--state working]
const fs = require('fs');
const path = require('path');

const BUSY = new Set(['working', 'approval', 'compacting']);
const norm = (p) => { let s = path.resolve(String(p || '')); try { s = fs.realpathSync.native(s); } catch {} return process.platform === 'linux' ? s : s.toLowerCase(); };

function remove({ projects, bridge, path: chat, state } = {}) {
  const t0 = Date.now();
  if (!chat || !projects) return { ok: false, error: 'No chat given.' };
  if (BUSY.has(String(state || ''))) return { ok: false, error: 'Claude is working in this chat or waiting for your answer. Stop it first, then delete it.' };
  const file = path.resolve(String(chat));
  if (!/\.jsonl$/i.test(file)) return { ok: false, error: 'That is not a chat record.' };
  let st;
  try { st = fs.lstatSync(file); } catch { return { ok: false, error: 'That chat is not on this computer any more.' }; }
  if (!st.isFile()) return { ok: false, error: 'That is not a chat record.' };
  // Directly inside <projects>/<one folder>/, by REAL paths: the chat's own folder, after
  // following any junction or link, must lie directly in the real projects folder (a
  // project folder that is a junction to somewhere else is refused: test found it).
  const root = norm(projects); const parent = norm(path.dirname(file));
  if (parent === root || norm(path.dirname(parent)) !== root || norm(path.dirname(path.dirname(file))) !== root) return { ok: false, error: "Only Claude's own chat records can be deleted here." };
  const side = file.replace(/\.jsonl$/i, '');
  try { fs.unlinkSync(file); } catch (e) { return { ok: false, error: `Could not delete it (${e.code || e.message}).` }; }
  let sideGone = false;
  try { const s = fs.lstatSync(side); if (s.isDirectory() && !s.isSymbolicLink()) { fs.rmSync(side, { recursive: true, force: true }); sideGone = true; } } catch {}
  // Its name, colour, note and pin (chat_names.js) go with it.
  if (bridge) { try { require('./chat_names.js').set(bridge, file, { name: '', color: '', note: '', pinned: false }); } catch {} }
  return { ok: true, deleted: path.basename(file), sideFolder: sideGone, ms: Date.now() - t0 };
}

module.exports = { remove, BUSY };

if (require.main === module) {
  const a = process.argv.slice(2); const opt = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : ''; };
  process.stdout.write(JSON.stringify(remove({ path: a[0], projects: opt('--projects'), bridge: opt('--bridge'), state: opt('--state') })) + '\n');
}
