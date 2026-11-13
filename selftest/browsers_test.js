// The browser player's browser (browsers.js) and the two browser settings:
// every browser is found on Windows, macOS and Linux (pretend installs, no window
// opens), the chosen one wins, a missing one falls back, how each is started, the
// Settings list offers every browser, and "Keep the browser player running" really
// keeps the server (a real server, in a Temp folder).
//   node selftest/browsers_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'browsers-'));
require('./cleanup.js')(work);
const B = require('../browsers.js');
const catalog = require('../catalog.json');

let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const env = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', LOCALAPPDATA: 'C:\\Users\\ann\\AppData\\Local' };
const systems = { win32: { env, home: 'C:\\Users\\ann' }, darwin: { env: {}, home: '/Users/ann' }, linux: { env: {}, home: '/home/ann' } };

(async () => {
  for (const [platform, s] of Object.entries(systems)) {
    const all = B.places(platform, s.env, s.home);
    for (const kind of B.KINDS) {
      const mine = all.filter(([k]) => k === kind).map(([, p]) => p);
      check(`${platform}: knows where ${kind} is installed`, mine.length > 0);
      // Only this browser installed (its first usual place).
      const only = new Set([mine[0]]);
      const opts = { platform, env: s.env, home: s.home, exists: (p) => only.has(p), which: (n) => (only.has(n) ? '/usr/bin/' + n : '') };
      const found = B.installed(opts);
      check(`${platform}: finds ${kind} when it is the only browser`, found.length === 1 && found[0].kind === kind, JSON.stringify(found));
      check(`${platform}: automatic picks ${kind} then`, B.pick('auto', opts).kind === kind);
      check(`${platform}: choosing ${kind} gives ${kind}`, B.pick(kind, opts).kind === kind);
    }
    // Everything installed: the chosen one wins over the automatic order.
    const every = new Set(all.map(([, p]) => p));
    const opts = { platform, env: s.env, home: s.home, exists: (p) => every.has(p), which: (n) => (every.has(n) ? '/usr/bin/' + n : '') };
    check(`${platform}: automatic order starts with Chrome`, B.pick('auto', opts).kind === 'chrome');
    for (const kind of B.KINDS) check(`${platform}: all installed, choosing ${kind} gives ${kind}`, B.pick(kind, opts).kind === kind);
    // The chosen one is missing: the first installed one, never nothing.
    const edgeOnly = new Set(all.filter(([k]) => k === 'edge').map(([, p]) => p));
    const eo = { platform, env: s.env, home: s.home, exists: (p) => edgeOnly.has(p), which: (n) => (edgeOnly.has(n) ? '/usr/bin/' + n : '') };
    check(`${platform}: Firefox chosen but missing -> Edge (installed)`, B.pick('firefox', eo).kind === 'edge');
    const none = { platform, env: s.env, home: s.home, exists: () => false, which: () => '' };
    check(`${platform}: no browser found -> the default browser`, B.pick('chrome', none).kind === 'system');
    check(`${platform}: "My default browser" -> the default browser`, B.pick('system', opts).kind === 'system');
    const sys = B.launch({ kind: 'system', path: '' }, 'http://127.0.0.1:1/?t=k', 'P', platform);
    check(`${platform}: default browser opened with ${sys[0]}`, sys[0] === { win32: 'cmd', darwin: 'open', linux: 'xdg-open' }[platform] && sys[1].includes('http://127.0.0.1:1/?t=k'), JSON.stringify(sys));
  }

  // How each one starts.
  for (const kind of B.KINDS) {
    const [cmd, args] = B.launch({ kind, path: '/x/' + kind }, 'http://127.0.0.1:5/?t=k', '/prof');
    if (B.APP_WINDOW.has(kind)) check(`${kind}: its own app window with its own profile`, cmd === '/x/' + kind && args.includes('--app=http://127.0.0.1:5/?t=k') && args.includes('--user-data-dir=/prof'), args.join(' '));
    else check(`${kind}: a new window of that browser`, cmd === '/x/' + kind && /new-window/.test(args[0]) && args[1] === 'http://127.0.0.1:5/?t=k', args.join(' '));
  }
  check('Edge: its sign-in popup is turned off', B.launch({ kind: 'edge', path: 'e' }, 'u', 'p')[1].some((a) => /msImplicitSignin/.test(a)));
  check('a typed browser path is used as it is', B.pick('C:\\Tools\\Firefox Dev\\firefox.exe').kind === 'firefox' && B.pick('/opt/brave/brave').kind === 'brave');
  if (B.installed().length || process.platform === 'win32' || process.platform === 'darwin') check('this computer: at least one browser found', B.installed().length > 0, 'none found');
  else console.log('SKIP  this computer: no browser installed (a server or container)');

  // Settings: every browser is a choice, and both settings are buttons in every player.
  const set = catalog.settings.find((x) => x.key === 'browser');
  const vals = set ? set.choices.map((c) => c.v) : [];
  check('Settings: Browser offers automatic, every browser and the default browser', set && ['auto', ...B.KINDS, 'system'].every((v) => vals.includes(v)), vals.join(','));
  check('Settings: Keep the browser player running is a switch', !!catalog.settings.find((x) => x.key === 'browserStay' && x.type === 'bool'));
  const btn = catalog.actions.find((a) => a.id === 'browserPlayer');
  check('Smart menu: Open the browser player is a button', btn && btn.place === 'smart' && btn.tool === 'openBrowserPlayer');
  const words = require('../web_i18n.json');
  const labels = [set.label, ...set.choices.map((c) => c.label), 'Keep the browser player running after its window closes', btn.label];
  for (const lang of Object.keys(words)) check(`words in ${lang}: every new browser label`, labels.every((l) => words[lang][l]), labels.filter((l) => !words[lang][l]).join(' | '));
  check('no Tools row shows a command line', !/desc mono|a\.cmd/.test(fs.readFileSync(path.join(root, 'mirror_web_more.js'), 'utf8')) && !/\$a\.cmd/.test(fs.readFileSync(path.join(root, 'parity.ps1'), 'utf8')));

  // "Keep the browser player running": a real server with no window and no --stay.
  const run = async (stay) => {
    const dir = path.join(work, stay ? 'stay' : 'go'); const bridge = path.join(dir, 'bridge'); const projects = path.join(dir, 'projects');
    fs.mkdirSync(bridge, { recursive: true }); fs.mkdirSync(projects, { recursive: true });
    const settings = path.join(dir, 'settings.json'); fs.writeFileSync(settings, JSON.stringify({ browserStay: stay, lan: false, remote: false }));
    const child = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--linger-ms', '800', '--bridge', bridge, '--projects', projects], { stdio: 'ignore', windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1', MINI_PLAYER_NO_WSL: '1', MINI_PLAYER_SETTINGS: settings } });
    let ended = false; child.on('exit', () => { ended = true; });
    for (let i = 0; i < 40 && !ended; i++) await sleep(250);   // up to 10 s
    if (!ended) child.kill();
    return ended;
  };
  check('switch off: the server ends by itself when no window is open', await run(false) === true);
  check('switch on: the server keeps running with no window', await run(true) === false);

  console.log(`browsers: ${checks} checks, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
