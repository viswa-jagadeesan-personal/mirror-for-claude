// Updates for copies that are already installed: is a newer version out, and
// one way to get it that fits how this copy was installed.
//   git copy     -> git pull --ff-only, then node install.js (hooks + editor add-on)
//   npm / zip    -> npx mirror-for-claude@latest setup (copies the new version to
//                   ~/mirror-for-claude and points Claude Code at it)
//   plugin       -> Claude Code updates plugins itself: say the command
// The answer about the newest version is kept for 6 h (1 h after a failure) in
// bridge/update_check.json, shared with install.js --check, so every player
// can ask often without going to the network.
//
//   node update.js            { current, latest, newer, kind, how }  (asks at most every 6 h)
//   node update.js --fresh    the same, asking now
//   node update.js --run      updates (git and npm kinds); prints what it did
//   node update.js --notice   asks (at most every 6 h) and writes bridge/update.json for the
//                             players' "Mirror for Claude <v> is out" line
//   node update.js --check-words   asks now, writes bridge/update.json, prints one plain sentence
//                             (the "Check for updates" button in every player)
// Players: tick(bridge) every second (it asks in a child process at most every 6 h, never
// with MIRROR_NO_UPDATE_CHECK / MINI_PLAYER_NO_LIMITS (tests) or the setting
// internetLookups off), read(bridge) for the line, dismiss(v) / dismissed() for its x.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const which = (() => { try { return require('./which.js'); } catch { return null; } })();

const here = __dirname;
const product = require('./package.json');
const bridge = () => process.env.MINI_PLAYER_BRIDGE || path.join(here, 'bridge');
const configDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const settingsFile = () => process.env.MINI_PLAYER_SETTINGS || path.join(here, 'settings.json');
// Tests never reach the network or update this copy.
const offline = () => !!(process.env.MIRROR_NO_UPDATE_CHECK || process.env.MINI_PLAYER_NO_LIMITS);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
// The version on disk now (after an update it differs from the one this process started with).
const verMemo = { at: 0, v: '' };
function diskVersion() {
  if (Date.now() - verMemo.at < 3000 && verMemo.v) return verMemo.v;
  const p = readJson(path.join(here, 'package.json'));
  verMemo.at = Date.now(); verMemo.v = (p && p.version) || product.version;
  return verMemo.v;
}
const repo = String((product.repository && product.repository.url) || '').replace(/^git\+/, '').replace(/\.git$/, '');

// How this copy was installed.
function kind(folder = here) {
  if (process.env.MIRROR_UPDATE_KIND) return process.env.MIRROR_UPDATE_KIND;   // tests
  if (fs.existsSync(path.join(folder, '.git'))) return 'git';
  const rel = path.relative(path.join(configDir(), 'plugins'), folder);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) return 'plugin';
  return 'npm';
}
// Where the newest version is read: GitHub for git copies (that is what a pull brings),
// npm's registry otherwise (that is what npx brings; GitHub may be ahead of it).
function source(k = kind()) {
  if (process.env.MIRROR_UPDATE_URL) return process.env.MIRROR_UPDATE_URL;      // tests
  if (k === 'git') return repo ? repo.replace('https://github.com/', 'https://raw.githubusercontent.com/') + '/main/package.json' : '';
  return `https://registry.npmjs.org/${product.name}/latest`;
}
function newer(a, b) {
  const x = String(a || '').split('-')[0].split('.').map(Number); const y = String(b || '').split('-')[0].split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
function how(k) {
  if (k === 'git') return 'git pull, then node install.js';
  if (k === 'plugin') return 'in Claude Code: /plugin marketplace update mirror-for-claude';
  return 'npx mirror-for-claude@latest setup';
}
function ask(url) {
  if (!url) return '';
  const code = `fetch(${JSON.stringify(url)}, { signal: AbortSignal.timeout(5000) }).then((x) => x.ok ? x.json() : null).then((p) => console.log(p && p.version || '')).catch(() => console.log(''))`;
  const r = spawnSync(process.execPath, ['-e', code], { encoding: 'utf8', timeout: 8000, windowsHide: true });
  return String(r.stdout || '').trim();
}
function check(fresh) {
  const k = kind(); const url = source(k);
  const memo = path.join(bridge(), 'update_check.json');
  let kept = null; try { kept = JSON.parse(fs.readFileSync(memo, 'utf8')); } catch {}
  let latest;
  if (!fresh && kept && kept.repo === url && Date.now() >= kept.at && Date.now() - kept.at < (kept.latest ? 6 : 1) * 3600e3) latest = kept.latest;
  else {
    latest = process.env.MIRROR_NO_UPDATE_CHECK ? '' : ask(url);
    try { fs.mkdirSync(path.dirname(memo), { recursive: true }); fs.writeFileSync(memo, JSON.stringify({ repo: url, at: Date.now(), latest })); } catch {}
  }
  const current = diskVersion();
  return { current, latest: latest || '', newer: !!latest && newer(latest, current), kind: k, how: how(k) };
}
// What to type for a plugin copy (Claude Code updates plugins itself).
const command = (k) => (k === 'plugin' ? how(k).replace(/^in Claude Code: /, '') : '');
function writeNotice(b, o) {
  const f = path.join(b, 'update.json');
  try { fs.mkdirSync(b, { recursive: true }); fs.writeFileSync(`${f}.${process.pid}.tmp`, JSON.stringify(o)); fs.renameSync(`${f}.${process.pid}.tmp`, f); } catch {}
  return o;
}
// Asks (the kept answer makes this cheap) and writes bridge/update.json.
function notice(fresh, b = bridge()) {
  const r = check(fresh);
  return writeNotice(b, { ...r, command: command(r.kind), at: Date.now() });
}
// The players' line: bridge/update.json, only while it speaks of the version on disk
// (an update done meanwhile, by this button or by hand, makes it old).
function read(b = bridge()) {
  const d = readJson(path.join(b, 'update.json'));
  if (!d || !d.current || d.current !== diskVersion()) return null;
  return { current: d.current, latest: d.latest || '', newer: !!d.latest && newer(d.latest, d.current), kind: d.kind || '', how: d.how || '', command: d.command || '', at: d.at || 0 };
}
// The line's x: hidden until the next version (settings.json "updateDismissed", every other key kept).
function dismissed() { const s = readJson(settingsFile()); return String((s && s.updateDismissed) || ''); }
function dismiss(version) {
  const f = settingsFile(); const s = readJson(f) || {};
  s.updateDismissed = String(version || '');
  try { fs.writeFileSync(`${f}.${process.pid}.tmp`, JSON.stringify(s, null, 2)); fs.renameSync(`${f}.${process.pid}.tmp`, f); return true; } catch { return false; }
}
// Every second from the players and the chat scanner: asks in a child process when the
// last look is 6 h old (bridge/update_try.txt, shared by all players) or speaks of another version.
const tickMemo = { at: 0, child: null };
function tick(b = bridge()) {
  if (offline() || tickMemo.child || Date.now() - tickMemo.at < 60000) return false;
  tickMemo.at = Date.now();
  try { if (require('./catalog.js').view().internetLookups === false) return false; } catch {}
  const tryFile = path.join(b, 'update_try.txt');
  let due = true;
  try { const at = fs.statSync(tryFile).mtimeMs; due = Date.now() - at > 6 * 3600e3 || at > Date.now() + 60000; } catch {}
  const cur = readJson(path.join(b, 'update.json'));
  if (!cur || cur.current !== diskVersion()) due = true;
  if (!due) return false;
  try { fs.mkdirSync(b, { recursive: true }); fs.writeFileSync(tryFile, String(Date.now())); } catch {}
  try {
    const c = require('child_process').spawn(process.execPath, [path.join(here, 'update.js'), '--notice'], { env: { ...process.env, MINI_PLAYER_BRIDGE: b }, windowsHide: true, stdio: 'ignore' });
    tickMemo.child = c;
    c.on('error', () => { tickMemo.child = null; }); c.on('exit', () => { tickMemo.child = null; });
    c.unref();
  } catch { tickMemo.child = null; }
  return true;
}
// One plain sentence for the "Check for updates" button; a newer version shows the line again
// even after its x.
function checkWords(b = bridge()) {
  const r = notice(true, b);
  if (r.newer) { if (dismissed() === r.latest) dismiss(''); return { ok: true, words: `Mirror for Claude ${r.latest} is out (you have ${r.current}). Press Update in the line at the top.` }; }
  if (r.latest) return { ok: true, words: `You have the newest version (${r.current}).` };
  return { ok: false, words: `Could not check for updates now (no internet?). You have ${r.current}.` };
}
function run() {
  const k = kind();
  // Tests: a made-up answer (MIRROR_UPDATE_FAKE, JSON), never a real update; a test run
  // without it is refused, so no test can pull or reinstall this copy.
  if (process.env.MIRROR_UPDATE_FAKE) {
    const until = Date.now() + Number(process.env.MIRROR_UPDATE_FAKE_MS || 0); while (Date.now() < until) { /* "Updating..." shows meanwhile */ }
    let o = {}; try { o = JSON.parse(process.env.MIRROR_UPDATE_FAKE); } catch {}
    return { kind: k, words: o.ok === false ? 'Not updated.' : 'Updated.', ...o };
  }
  if (offline() && k !== 'plugin') return { ok: false, kind: k, words: 'Updates are turned off here (test run).' };
  const r = run2(k);
  if (r.ok) {
    // The players' line: no longer "is out"; the version now on disk (a git pull changed it).
    verMemo.at = 0;
    const was = readJson(path.join(bridge(), 'update.json')) || {};
    r.version = diskVersion() !== product.version ? diskVersion() : (was.latest || diskVersion());
    writeNotice(bridge(), { current: diskVersion(), latest: was.latest || r.version, newer: false, kind: k, how: how(k), command: command(k), at: Date.now(), updated: r.version });
  }
  return r;
}
function run2(k) {
  const say = [];
  const step = (cmd, args, opts = {}) => {
    const r = spawnSync(cmd, args, { cwd: here, encoding: 'utf8', timeout: 180000, windowsHide: true, shell: false, ...opts });
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    if (r.error || r.status !== 0) throw new Error(`${path.basename(cmd)} ${args.join(' ')} failed${out ? ': ' + out.split('\n').slice(-3).join(' ') : ''}`);
    return out;
  };
  if (k === 'plugin') return { ok: false, kind: k, words: `Update it in Claude Code: ${how(k)}` };
  if (k === 'git') {
    const git = (which && which('git')[0]) || 'git';
    if (step(git, ['status', '--porcelain', '--untracked-files=no'])) return { ok: false, kind: k, words: 'This copy has changes of its own, so it was not updated. Save or undo them, then try again.' };
    say.push(step(git, ['pull', '--ff-only']).split('\n').slice(-1)[0]);
    say.push(step(process.execPath, [path.join(here, 'install.js')]).split('\n').slice(-1)[0]);
    return { ok: true, kind: k, words: say.filter(Boolean).join(' / ') || 'Updated.' };
  }
  // npm or a downloaded copy: npx brings the newest version and sets it up in ~/mirror-for-claude.
  const npx = (which && which('npx')[0]) || '';
  if (!npx) return { ok: false, kind: k, words: `npx was not found. Run this yourself: ${how(k)}` };
  // npx.cmd on Windows is a batch file: it must run through the shell (fixed words only, nothing from outside).
  say.push(step(npx, ['-y', `${product.name}@latest`, 'setup', '--yes', '--no-open'], { shell: process.platform === 'win32' }).split('\n').slice(-1)[0]);
  return { ok: true, kind: k, words: say.filter(Boolean).join(' / ') || 'Updated.' };
}

module.exports = { check, run, kind, newer, source, notice, read, tick, dismiss, dismissed, checkWords, diskVersion, _resetTick: () => { tickMemo.at = 0; } };

if (require.main === module) {
  const arg = process.argv[2] || '';
  try {
    if (arg === '--check-words') { const r = checkWords(); process.stdout.write(r.words + '\n'); process.exitCode = r.ok ? 0 : 1; return; }
    const out = arg === '--run' ? run() : arg === '--notice' ? notice(process.argv.includes('--fresh')) : check(arg === '--fresh');
    process.stdout.write(JSON.stringify(out) + '\n');
  } catch (e) { process.stdout.write(JSON.stringify({ ok: false, words: String(e.message || e) }) + '\n'); process.exitCode = 1; }
}
