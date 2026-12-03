// Tests of the easy setup (setup.js and the double-click files) and of the
// brand (logo files, one product name everywhere), on a made-up Claude folder
// and a made-up editor, so the real settings and editors are never touched.
//   node selftest/setup_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const setup = path.join(root, 'setup.js');
let failed = 0; let count = 0;
function check(name, ok, detail) { count++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : `  -> ${String(detail).slice(0, 300)}`}`); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-setup-'));
require('./cleanup.js')(tmp);
const config = path.join(tmp, 'claude');
const extDir = path.join(tmp, 'editor', 'extensions');
fs.mkdirSync(extDir, { recursive: true });
const settingsFile = path.join(config, 'settings.json');
const env = { ...process.env, NO_COLOR: '1', MIRROR_EDITORS: `Test Editor==${extDir}`, MIRROR_NO_UPDATE_CHECK: '1' };
const run = (...a) => { const t = Date.now(); const r = spawnSync(process.execPath, [setup, '--config', config, ...a], { encoding: 'utf8', env, timeout: 180000, input: '' }); r.ms = Date.now() - t; return r; };

// ---- a brand-new computer: no Claude folder yet
fs.mkdirSync(config, { recursive: true });
let r = run('--json');
let j = null; try { j = JSON.parse(r.stdout); } catch {}
check('json: readable', !!j && Array.isArray(j.items), r.stdout.slice(0, 200));
const item = (id) => j && j.items.find((i) => i.id === id);
check('json: Node ticked', item('node') && item('node').ok === true);
check('json: not set up yet, with a Fix', item('setup') && item('setup').ok === false && item('setup').fix && item('setup').fix.setup);
check('json: no chats yet is only a hint (not a failure)', item('chats') && item('chats').ok === 'warn');
check('json: every non-ok line has a one-line reason', j && j.items.filter((i) => i.ok !== true).every((i) => i.why && !i.why.includes('\n') && i.why.length < 200));

r = run('--check', '--pretend-missing', 'claude,editor');
check('check: missing Claude Code is a cross with a reason and a Fix', /✗ Claude Code not found/.test(r.stdout) && /\[Fix: /.test(r.stdout), r.stdout);
check('check: missing VS Code is optional (dash, not cross)', /– No VS Code \(optional\)/.test(r.stdout), r.stdout);
check('check: exits 1 while something must be fixed', r.status === 1, r.status);
check('check: brand line at the top', /▶\|◁ Mirror for Claude/.test(r.stdout), r.stdout.slice(0, 80));

// ---- set up with no questions
fs.writeFileSync(settingsFile, JSON.stringify({ theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }, null, 2));
r = run('--yes');
check('setup: finishes', r.status === 0, r.stdout + r.stderr);
check('setup: plain words, no file paths or "hooks"', /Added to Claude Code/.test(r.stdout) && !/hook/i.test(r.stdout) && !/settings\.json/.test(r.stdout), r.stdout);
check('setup: says how to open it and the phone way', /Mirror/.test(r.stdout) && /Phone/.test(r.stdout), r.stdout);
check('setup: under 2 minutes (it took ' + Math.round(r.ms / 1000) + ' s)', r.ms < 120000);
check('setup: --yes never asks to open the player', !/Open Mirror for Claude now\?/.test(r.stdout));
let s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
check('setup: user settings kept', s.theme === 'dark' && JSON.stringify(s.hooks.Stop).includes('echo mine'));
check('setup: helpers added', Object.values(s.hooks).flat().some((g) => g.hooks.some((h) => /permission_hook\.js/.test(h.command))));
check('setup: add-on put in the editor', fs.readdirSync(extDir).some((n) => /claude-mini-player-/.test(n)), fs.readdirSync(extDir).join());
r = run('--check');
// A computer without Claude Code (a test container) honestly keeps that one cross.
if (/Claude Code not found/.test(r.stdout || '')) check('check after setup: set up (only Claude Code itself missing here)', /Mirror for Claude is set up/.test(r.stdout) && /1 thing\(s\) to fix/.test(r.stdout), r.stdout);
else check('check after setup: all good', r.status === 0 && /All good/.test(r.stdout), (r.stdout || '') + (r.stderr || ''));
r = run('--yes');
check('setup twice: still fine', r.status === 0, r.stdout + r.stderr);
s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
check('setup twice: helpers listed once', Object.values(s.hooks).flat().filter((g) => g.hooks.some((h) => /permission_hook\.js/.test(h.command))).length === 1);

// ---- remove
r = spawnSync(process.execPath, [setup, '--config', config, '--uninstall'], { encoding: 'utf8', env, input: '' });
check('uninstall without --yes and no answer: nothing changed', /Nothing changed/.test(r.stdout) && JSON.stringify(JSON.parse(fs.readFileSync(settingsFile, 'utf8'))).includes('permission_hook'), r.stdout);
// With a made-up home: the real ~/.claude (still set up) would rightly keep the add-on for itself.
const home = path.join(tmp, 'home'); fs.mkdirSync(home, { recursive: true });
r = spawnSync(process.execPath, [setup, '--config', config, '--uninstall', '--yes'], { encoding: 'utf8', env: { ...env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: '' }, timeout: 180000, input: '' });
check('uninstall: finishes', r.status === 0, r.stdout + r.stderr);
s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
check('uninstall: helpers gone, the user\'s own hook kept', !JSON.stringify(s).includes('permission_hook') && JSON.stringify(s).includes('echo mine'));
check('uninstall: add-on gone from the editor', !fs.readdirSync(extDir).some((n) => /claude-mini-player-/.test(n)), fs.readdirSync(extDir).join());

// ---- broken settings file: a clear way out, nothing overwritten
fs.writeFileSync(settingsFile, '{ broken');
r = run('--yes');
check('broken settings: stops with a reason and how to get help', r.status === 1 && /Setup stopped/.test(r.stdout) && /--report/.test(r.stdout), r.stdout);
check('broken settings: file left as it was', fs.readFileSync(settingsFile, 'utf8') === '{ broken');

// ---- double-click files
const exists = (f) => fs.existsSync(path.join(root, f));
check('files: Install.cmd, Uninstall.cmd, Install.command, Uninstall.command, install.sh', ['Install.cmd', 'Uninstall.cmd', 'Install.command', 'Uninstall.command', 'install.sh'].every(exists));
const cmd = fs.readFileSync(path.join(root, 'Install.cmd'), 'utf8');
check('Install.cmd: Windows line ends, runs setup.js, waits at the end', /\r\n/.test(cmd) && !/[^\r]\n/.test(cmd) && /setup\.js/.test(cmd) && /pause/.test(cmd));
check('Install.cmd: offers Node.js only after asking', /choice \/c YN/.test(cmd) && cmd.indexOf('choice') < cmd.indexOf('winget install'));
const mac = fs.readFileSync(path.join(root, 'Install.command'), 'utf8');
check('Install.command: Unix line ends, shell script, asks before brew', !/\r/.test(mac) && mac.startsWith('#!/bin/sh') && mac.indexOf('read -r') < mac.indexOf('brew install'));
const mode = spawnSync('git', ['ls-files', '-s', 'Install.command', 'Uninstall.command', 'install.sh'], { cwd: root, encoding: 'utf8' }).stdout;
if (!fs.existsSync(path.join(root, '.git'))) console.log('SKIP  executable bits: not a git copy (unpacked files)');
else check('Mac/Linux files are executable in git (double-click works)', mode.split('\n').filter(Boolean).length === 3 && mode.split('\n').filter(Boolean).every((l) => l.startsWith('100755')), mode);
if (process.platform === 'win32') {
  const w = spawnSync('cmd', ['/c', path.join(root, 'Install.cmd'), '--check', '--config', config], { encoding: 'utf8', input: '\r\n', env, timeout: 120000 });
  check('Install.cmd really runs (check mode)', /Mirror for Claude/.test(w.stdout) && /Node\.js/.test(w.stdout), w.stdout + w.stderr);
}
const sh = spawnSync('sh', [path.join(root, 'install.sh'), '--check', '--config', config], { encoding: 'utf8', env, timeout: 120000 });
if (!sh.error) check('install.sh really runs (check mode), from any folder', /Mirror for Claude/.test(sh.stdout), sh.stdout + sh.stderr);

// ---- best player per system
const { bestPlayer } = require(setup);
const bp = bestPlayer();
check('best player: Windows window on Windows, browser player elsewhere', process.platform === 'win32' ? /start\.ps1/.test(bp.args.join(' ')) : /mirror_web\.js/.test(bp.args.join(' ')), JSON.stringify(bp));

// ---- the logo
const icon = require('../app_icon.js');
const pngSize = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)];
check('logo: name is Mirror for Claude', icon.NAME === 'Mirror for Claude');
for (const s of [16, 32, 192, 512]) check(`logo: rounded PNG ${s} px`, pngSize(icon.roundPng(s)).join() === `${s},${s}`);
const raw = (b, w, ch) => { const d = zlib.inflateSync(b.subarray(b.indexOf('IDAT') + 4, b.length - 16)); return (x, y) => [...d.subarray(y * (w * ch + 1) + 1 + x * ch, y * (w * ch + 1) + 1 + x * ch + ch)]; };
const r192 = raw(icon.roundPng(192), 192, 4);
check('logo: corners see-through, middle cream (the mirror line)', r192(0, 0)[3] === 0 && r192(96, 96).slice(0, 3).join() === '250,249,245', `${r192(0, 0)} ${r192(96, 96)}`);
check('logo: brand orange around the mark', r192(96, 20).slice(0, 3).join() === '217,119,87' && r192(96, 20)[3] === 255, `${r192(96, 20)}`);
const left = r192(60, 96); const right = r192(132, 96);
check('logo: reflection fainter than the triangle (mirror look)', left[0] > right[0] || left[1] > right[1], `${left} ${right}`);
const sq = raw(icon.png(192), 192, 3);
check('logo: phone icon fills the square (phones cut their own shape)', sq(0, 0).join() === '217,119,87' && sq(191, 191).join() === '217,119,87');
check('logo: no Anthropic spark in the drawing', !/4\.709 15\.955/.test(fs.readFileSync(path.join(root, 'app_icon.js'), 'utf8')));
const ico = icon.ico();
check('logo: .ico with 8 sizes', ico.readUInt16LE(2) === 1 && ico.readUInt16LE(4) === 8);
check('logo: svg names itself', /<title>Mirror for Claude<\/title>/.test(icon.svg()) && /<svg/.test(icon.svg({ bare: true })));
const t0 = Date.now(); icon.roundPng(1024); check('logo: 1024 px drawn in time', Date.now() - t0 < 4000);
for (const f of ['web_assets/logo.svg', 'web_assets/logo.ico', 'web_assets/logo-32.png', 'web_assets/logo-64.png', 'web_assets/logo-256.png', 'vscode_button/logo.png']) {
  const want = f.endsWith('.svg') ? icon.svg() : f.endsWith('.ico') ? icon.ico() : icon.roundPng(Number((/(\d+)\.png$/.exec(f) || [0, 256])[1]));
  check(`logo file up to date: ${f}`, exists(f) && Buffer.compare(fs.readFileSync(path.join(root, f)), Buffer.from(want)) === 0, 'run node app_icon.js --write');
}
check('brand header for exported pages', /Mirror for Claude/.test(icon.brandHtml()) && /data:image\/svg\+xml;base64,/.test(icon.brandHtml()));

// ---- one name everywhere the user looks
const shown = ['mirror_web.html', 'mirror_web.js', 'mirror_web_more.js', 'mirror.js', 'mirror_menu.js', 'mirror_sw.js', 'mini_player.ps1', 'features.ps1', 'parity.ps1', 'chats.ps1', 'tray.ps1', 'phone.ps1', 'install.js', 'setup.js', 'notify.js', 'question_hook.js', 'permission_hook.js', 'web_i18n.json', 'catalog.json', 'vscode_button/package.json', 'vscode_button/extension.js', 'android/res/values/strings.xml', 'android/src/com/mirrorforclaude/remote/MainActivity.java', 'android/src/com/mirrorforclaude/remote/AlertService.java'];
const old = [];
for (const f of shown) {
  const text = fs.readFileSync(path.join(root, f), 'utf8');
  text.split('\n').forEach((l, i) => { if (/Claude Mini Player|Claude Remote(?!App)|Mini Player(?! everywhere)|Claude Player|\bpeek\b/i.test(l) && !/Figma|Mini player everywhere/.test(l) && !/^\s*"\^\(\\\\\(!\\\\\) \|/.test(l) && !/^\s*"keywords":/.test(l)) old.push(`${f}:${i + 1}`); });
}
check('name: no old product names left in what users see', old.length === 0, old.join(' '));
const page = fs.readFileSync(path.join(root, 'mirror_web.html'), 'utf8');
check('browser: tab title and icon are the brand', /<title>Mirror for Claude<\/title>/.test(page) && /rel="icon" type="image\/svg\+xml" href="\{\{asset:logo\.svg\}\}"/.test(page));
check('browser: logo in the top bar', /class="logo"[^>]*><img src="\{\{asset:logo\.svg\}\}"/.test(page));
const ps = fs.readFileSync(path.join(root, 'mini_player.ps1'), 'utf8');
check('Windows window: logo in the top bar and as window icon', /x:Name="LogoMark"/.test(ps) && /logo\.ico/.test(ps) && /\[MiniPlayer\.Brand\]::UseIcon/.test(ps) && /RegisterClassHandler\(typeof\(Window\), FrameworkElement\.SizeChangedEvent/.test(ps));
check('Windows tray: drawn from the logo', /logo-64\.png/.test(fs.readFileSync(path.join(root, 'tray.ps1'), 'utf8')));
const ext = JSON.parse(fs.readFileSync(path.join(root, 'vscode_button', 'package.json'), 'utf8'));
check('VS Code add-on: brand name and icon', /^Mirror for Claude\b.*\(Beta\)$/.test(ext.displayName) && ext.icon === 'logo.png');
check('VS Code button: mirror icon, short label, full name for screen readers', /\$\(mirror\) Mirror'/.test(fs.readFileSync(path.join(root, 'vscode_button', 'extension.js'), 'utf8')) && /label: 'Mirror for Claude'/.test(fs.readFileSync(path.join(root, 'vscode_button', 'extension.js'), 'utf8')));
check('phone app: brand name', /<string name="app_name">Mirror for Claude<\/string>/.test(fs.readFileSync(path.join(root, 'android', 'res', 'values', 'strings.xml'), 'utf8')));
check('terminal: brand mark', fs.readFileSync(path.join(root, 'mirror.js'), 'utf8').includes("const LOGO = '▶|◁'") && /fg\(C\.orange, LOGO\)/.test(fs.readFileSync(path.join(root, 'mirror.js'), 'utf8')));

console.log(`\n${count - failed} of ${count} passed`);
process.exit(failed ? 1 : 0);
