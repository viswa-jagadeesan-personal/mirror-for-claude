// The friction log (Phase 6, "learns from you, on your laptop only"): moments that
// suggest something was hard to find or a step was not wanted - a search in the
// palette or in Settings that found nothing, an Undo pressed in time. It stays in
// bridge/friction.log on this computer (never sent anywhere) and can be turned
// off (setting frictionLog). Tools > "What was hard to find" shows a summary.
//   node friction.js [--bridge <folder>]   prints the summary
const fs = require('fs');
const path = require('path');

const settingsFile = () => process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
const on = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8').replace(/^﻿/, '')).frictionLog !== false; } catch { return true; } };
const fileOf = (bridge) => path.join(bridge || path.join(__dirname, 'bridge'), 'friction.log');
const KINDS = new Set(['noMatch', 'settingNoMatch', 'undo']);

function note(bridge, kind, text, player) {
  if (!KINDS.has(kind) || !on()) return false;
  const line = JSON.stringify({ time: new Date().toISOString(), kind, text: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120), player: String(player || '').slice(0, 10) });
  const f = fileOf(bridge);
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.appendFileSync(f, line + '\n');
    const all = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
    if (all.length > 500) fs.writeFileSync(f, all.slice(-400).join('\n') + '\n');
    return true;
  } catch { return false; }
}
function summary(bridge) {
  let rows = [];
  try { rows = fs.readFileSync(fileOf(bridge), 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch {}
  const count = (kind) => { const m = new Map(); for (const r of rows.filter((x) => x.kind === kind && x.text)) m.set(r.text.toLowerCase(), (m.get(r.text.toLowerCase()) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 8); };
  const lines = [on() ? 'Kept on this computer only (setting: note what was hard to find).' : 'Turned off in Settings.', ''];
  const words = count('noMatch'); const sets = count('settingNoMatch'); const undos = rows.filter((r) => r.kind === 'undo').length;
  lines.push(words.length ? 'Searched for, found nothing:' : 'Every search found something.');
  for (const [w, n] of words) lines.push(`  "${w}"${n > 1 ? `  (${n} times)` : ''}`);
  if (sets.length) { lines.push('', 'Settings searched for, found nothing:'); for (const [w, n] of sets) lines.push(`  "${w}"${n > 1 ? `  (${n} times)` : ''}`); }
  lines.push('', `Undo pressed in time: ${undos}`);
  return { rows: rows.length, text: lines.join('\n') };
}

module.exports = { note, summary, fileOf, KINDS };

if (require.main === module) {
  const i = process.argv.indexOf('--bridge');
  process.stdout.write(summary(i > 0 ? process.argv[i + 1] : '').text + '\n');
}
