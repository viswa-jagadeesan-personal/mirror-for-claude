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
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const which = (() => { try { return require('./which.js'); } catch { return null; } })();

const here = __dirname;
const product = require('./package.json');
const bridge = () => process.env.MINI_PLAYER_BRIDGE || path.join(here, 'bridge');
const configDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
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
  return { current: product.version, latest: latest || '', newer: !!latest && newer(latest, product.version), kind: k, how: how(k) };
}
function run() {
  const k = kind();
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

module.exports = { check, run, kind, newer, source };

if (require.main === module) {
  const arg = process.argv[2] || '';
  try {
    const out = arg === '--run' ? run() : check(arg === '--fresh');
    process.stdout.write(JSON.stringify(out) + '\n');
  } catch (e) { process.stdout.write(JSON.stringify({ ok: false, words: String(e.message || e) }) + '\n'); process.exitCode = 1; }
}
