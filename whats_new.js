// "What's new" after an update (Phase 3): whats_new.json holds the version and
// 3 short lines. due() gives them once per version; a first start (nothing
// remembered yet) only remembers the version, because the welcome tour shows then.
//   node whats_new.js [--bridge <folder>]   prints { show, version, lines } and remembers it
const fs = require('fs');
const path = require('path');

const here = __dirname;
function read() { try { return JSON.parse(fs.readFileSync(path.join(here, 'whats_new.json'), 'utf8')); } catch { return null; } }
const seenFile = (bridge) => path.join(bridge || path.join(here, 'bridge'), 'whats_new_seen.txt');
// seen: the version last shown ('' = never). Gives what to show, or null.
function pick(info, seen) {
  if (!info || !info.version || !Array.isArray(info.lines)) return null;
  if (!seen || seen === info.version) return null;
  return { version: info.version, lines: info.lines.slice(0, 3) };
}
function due(bridge) {
  const info = read(); if (!info) return null;
  let seen = ''; try { seen = fs.readFileSync(seenFile(bridge), 'utf8').trim(); } catch {}
  const out = pick(info, seen);
  if (seen !== info.version) { try { fs.mkdirSync(path.dirname(seenFile(bridge)), { recursive: true }); fs.writeFileSync(seenFile(bridge), info.version); } catch {} }
  return out;
}

module.exports = { read, pick, due, seenFile };

if (require.main === module) {
  const i = process.argv.indexOf('--bridge');
  const r = due(i > 0 ? process.argv[i + 1] : '');
  process.stdout.write(JSON.stringify(r ? { show: true, ...r } : { show: false }) + '\n');
}
