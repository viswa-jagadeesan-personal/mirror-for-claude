// Your own names for chats (Phase 9, organise many projects): a name, a colour,
// a short note and a pin, per chat, in bridge/chat_names.json on this computer.
// The chat scanner (sessions_scan.js) puts them on every chat it lists, so all
// three players show "Login fix" instead of a long title, the colour as a small
// mark, the note under it, and pinned chats first.
//   node chat_names.js set <chat path> <json {name,color,note,pinned}> [--bridge <folder>]
//   node chat_names.js get [--bridge <folder>]
const fs = require('fs');
const path = require('path');

const COLORS = ['', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'grey'];
const HEX = { red: '#F14C4C', orange: '#E8957D', yellow: '#F2C14E', green: '#89D185', blue: '#3794FF', purple: '#C9A7E8', grey: '#9A9A9A' };
const fileOf = (bridge) => path.join(bridge || process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge'), 'chat_names.json');
const key = (p) => String(p || '').replace(/\\/g, '/').toLowerCase();

function all(bridge) { try { const j = JSON.parse(fs.readFileSync(fileOf(bridge), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } }
// Checks and saves one chat's labels; empty values remove them. Returns { ok, error? }.
function set(bridge, chatPath, v) {
  if (!chatPath) return { ok: false, error: 'No chat chosen.' };
  const name = String(v.name || '').replace(/\s+/g, ' ').trim();
  const note = String(v.note || '').replace(/\s+/g, ' ').trim();
  const color = String(v.color || '');
  if (name.length > 60) return { ok: false, error: 'The name is too long (at most 60 letters).' };
  if (note.length > 140) return { ok: false, error: 'The note is too long (at most 140 letters).' };
  if (!COLORS.includes(color)) return { ok: false, error: 'Unknown colour.' };
  const a = all(bridge); const k = key(chatPath);
  const now = { ...(a[k] || {}), name, note, color, pinned: v.pinned === undefined ? !!(a[k] && a[k].pinned) : !!v.pinned };
  if (!now.name && !now.note && !now.color && !now.pinned) delete a[k]; else a[k] = now;
  const keys = Object.keys(a); while (keys.length > 500) delete a[keys.shift()];
  const f = fileOf(bridge);
  try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify(a, null, 1)); fs.renameSync(`${f}.tmp`, f); } catch (e) { return { ok: false, error: e.message }; }
  return { ok: true, label: a[k] || null };
}
// Puts the labels on a list of chats (from the scanner) and moves pinned ones first.
function apply(chats, bridge) {
  const a = all(bridge);
  const out = (chats || []).map((c) => {
    const l = a[key(c.path)];
    if (!l) return c;
    return { ...c, ...(l.name ? { title: l.name, ownName: true, autoTitle: c.title } : {}), note: l.note || '', color: l.color || '', colorHex: HEX[l.color] || '', pinned: !!l.pinned };
  });
  return out.map((c, i) => [c, i]).sort((x, y) => (y[0].pinned ? 1 : 0) - (x[0].pinned ? 1 : 0) || x[1] - y[1]).map(([c]) => c);
}

// Grouped by project (setting chatGroups): pinned chats first, then each project's
// chats together, projects in the order of their most urgent chat (the list's own
// order stays inside a group). Every player draws a heading where the group changes.
const groupOf = (c) => (c.pinned ? '\u0001pinned' : String(c.project || ''));
function group(chats) {
  const rank = new Map();
  (chats || []).forEach((c) => { const g = groupOf(c); if (!rank.has(g)) rank.set(g, g === '\u0001pinned' ? -1 : rank.size); });
  return (chats || []).map((c, i) => [c, i]).sort((x, y) => rank.get(groupOf(x[0])) - rank.get(groupOf(y[0])) || x[1] - y[1]).map(([c]) => c);
}

module.exports = { all, set, apply, group, groupOf, COLORS, HEX, key };

if (require.main === module) {
  const args = process.argv.slice(2); const bi = args.indexOf('--bridge'); const bridge = bi >= 0 ? args[bi + 1] : '';
  const print = (x) => process.stdout.write(JSON.stringify(x) + '\n');
  if (args[0] === 'set') { let v = {}; try { v = JSON.parse(args[2] || '{}'); } catch { return print({ ok: false, error: 'Not readable.' }); } print(set(bridge, args[1], v)); }
  else if (args[0] === 'get') print(all(bridge));
  else { print({ error: 'usage: node chat_names.js set <chat path> <json> | get' }); process.exitCode = 2; }
}
