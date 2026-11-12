// "Fix problems" (Phase 4, never stuck): one look at everything Mirror for Claude
// needs, in plain words, with a fix for each problem that can be fixed from here.
// Every player shows it (Smart menu > Fix problems; it runs as a Tool, so the
// Windows window, the browser / phone page and the terminal all get the same words).
//   node doctor.js            prints the list (exit 0 = nothing wrong)
//   node doctor.js --fix      also runs every safe fix, then looks again
//   node doctor.js --json     the list as JSON (each: id, ok, what, why, fix, fixed)
// Fixes are fixed steps (no shell, nothing from a page): set up again, start the
// chat scanner, start the phone link server. Programs start hidden (windowsHide).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const here = __dirname;
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : ''; };
const bridge = arg('--bridge') || process.env.MINI_PLAYER_BRIDGE || path.join(here, 'bridge');
const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const ageOf = (f) => { try { return Date.now() - fs.statSync(f).mtimeMs; } catch { return Infinity; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const runs = (pid) => { try { return !!pid && (process.kill(pid, 0), true); } catch { return false; } };
const settings = () => readJson(process.env.MINI_PLAYER_SETTINGS || path.join(here, 'settings.json')) || {};

function startHidden(file, args) {
  try { const p = spawn(process.execPath, [path.join(here, file), ...args], { cwd: here, detached: true, stdio: 'ignore', windowsHide: true }); p.on('error', () => {}); p.unref(); return true; } catch { return false; }
}

// Each check: { id, ok, what, why, fix: { label, run() } | null }
function look() {
  const out = [];
  // The installer's own checks (Node, Claude Code, editor, chats, set up).
  let base = [];
  try { base = require('./setup.js').look(); } catch {}
  for (const b of base) out.push({ id: b.id, ok: b.ok, what: b.what, why: b.why, fix: b.ok || !b.fix ? null : b.fix.setup ? { label: 'Set it up again (connects Claude Code and the editor button)', run: () => spawnSync(process.execPath, [path.join(here, 'install.js')], { cwd: here, windowsHide: true, timeout: 300000 }).status === 0 } : { label: b.fix.label, manual: b.fix.url || '' } });

  // The hooks Claude Code calls (questions, Allow / Deny, compacting) point at this folder.
  const cs = readJson(path.join(claudeDir, 'settings.json')) || {};
  const hooks = JSON.stringify(cs.hooks || {});
  const want = ['question_hook.js', 'permission_hook.js'];
  const missing = want.filter((h) => !hooks.includes(h));
  const wrongPlace = want.filter((h) => hooks.includes(h)).some(() => !hooks.replace(/\\\\/g, '/').toLowerCase().includes(here.replace(/\\/g, '/').toLowerCase()));
  out.push({ id: 'hooks', ok: !missing.length && !wrongPlace, what: missing.length ? 'Claude Code does not ask the player yet' : wrongPlace ? 'Claude Code asks an old copy of the player' : 'Claude Code asks the player (questions, Allow / Deny)',
    why: 'Without this, questions and Allow / Deny only show in VS Code, not in the player or on the phone.', fix: missing.length || wrongPlace ? { label: 'Connect them again', run: () => spawnSync(process.execPath, [path.join(here, 'install.js')], { cwd: here, windowsHide: true, timeout: 300000 }).status === 0 } : null });

  // The VS Code add-on (sending from the player).
  let addon = Infinity;
  try { for (const n of fs.readdirSync(bridge)) if (/^alive\.\d+\.json$/.test(n)) { const j = readJson(path.join(bridge, n)); if (j && j.time) addon = Math.min(addon, Date.now() - Number(j.time)); } } catch {}
  out.push({ id: 'addon', ok: addon < 10000, what: addon < 10000 ? 'VS Code answers the player (you can send from it)' : 'VS Code does not answer the player',
    why: 'Open VS Code. If it is open, run "Developer: Reload Window" once; the Mirror button in the status bar must be there.', fix: null });

  // A player is open: then the chat scanner must run too.
  const playerOpen = ageOf(path.join(bridge, 'player_alive.txt')) < 10000;
  const scanAge = ageOf(path.join(bridge, 'sessions_alive.txt'));
  out.push({ id: 'scanner', ok: !playerOpen || scanAge < 20000, what: !playerOpen ? 'Chat list (starts with a player)' : scanAge < 20000 ? 'Chat list is up to date' : 'Chat list stopped updating',
    why: 'The chat list comes from a small helper that reads your Claude chats.', fix: playerOpen && scanAge >= 20000 ? { label: 'Start it again', run: () => { try { fs.unlinkSync(path.join(bridge, 'sessions_scan.pid')); } catch {} return startHidden('sessions_scan.js', []); } } : null });

  // Phone link: when Wi-Fi or Phone anywhere is on, its server must run.
  const s = settings();
  if (s.lan || s.remote) {
    const inst = readJson(path.join(bridge, 'mirror_web.json'));
    const up = !!(inst && runs(inst.pid));
    out.push({ id: 'phone', ok: up, what: up ? 'Phone link is running' : 'Phone link is off, so the phone cannot reach this computer',
      why: 'The phone opens the player through a small server on this computer.', fix: up ? null : { label: 'Start the phone link', run: () => startHidden('mirror_web.js', ['--no-open', '--stay', ...(s.remote ? ['--remote'] : [])]) } });
  }
  // Phone alerts: a topic name that cannot work.
  if (s.ntfy && !/^[A-Za-z0-9_-]{1,64}$/.test(s.ntfy)) out.push({ id: 'ntfy', ok: false, what: 'Phone alerts topic has letters it cannot use', why: 'Use only letters, digits, - and _ (Settings > Phone and chat apps).', fix: null });

  // Disk space for undo snapshots and pictures.
  try { const st = fs.statfsSync(here); const free = st.bavail * st.bsize; out.push({ id: 'disk', ok: free > 500e6, what: free > 500e6 ? 'Enough free disk space' : 'Almost no free disk space', why: 'Undo snapshots, pictures and reports need some room.', fix: null }); } catch {}
  return out;
}

function fixAll(list) {
  for (const it of list) if (!it.ok && it.fix && it.fix.run) { let ok = false; try { ok = !!it.fix.run(); } catch {} it.fixed = ok; }
  return list;
}
function text(list) {
  const bad = list.filter((x) => !x.ok);
  const lines = [bad.length ? `${bad.length} thing${bad.length > 1 ? 's' : ''} to fix:` : 'Everything works.', ''];
  for (const x of list) {
    lines.push(`${x.ok ? '✓' : '✗'} ${x.what}`);
    if (!x.ok) { lines.push(`    ${x.why}`); if (x.fix) lines.push(`    ${x.fixed === true ? 'Fixed: ' : x.fixed === false ? 'Could not fix: ' : 'Fix: '}${x.fix.label}${x.fix.manual ? ' (' + x.fix.manual + ')' : ''}`); }
  }
  return lines.join('\n');
}

module.exports = { look, fixAll, text };

if (require.main === module) {
  let list = look();
  if (process.argv.includes('--fix') && list.some((x) => !x.ok && x.fix && x.fix.run)) {
    const before = fixAll(list);
    list = look();
    for (const x of list) { const b = before.find((y) => y.id === x.id); if (b && b.fixed !== undefined && !x.ok) x.fixed = b.fixed; }
    const nowOk = before.filter((b) => b.fixed && list.find((x) => x.id === b.id && x.ok)).map((b) => b.fix.label);
    if (nowOk.length) process.stdout.write(`Fixed: ${nowOk.join('; ')}\n\n`);
  }
  if (process.argv.includes('--json')) process.stdout.write(JSON.stringify(list.map(({ fix, ...x }) => ({ ...x, fix: fix ? { label: fix.label, manual: fix.manual || '' } : null }))) + '\n');
  else process.stdout.write(text(list) + '\n');
  process.exitCode = list.some((x) => !x.ok) ? 1 : 0;
}
