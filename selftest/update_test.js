// update.js: newer-version check (stand-in server, kept answer, offline), install kinds, plugin answer.
//   node selftest/update_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const root = path.join(__dirname, '..');
const cleanup = (() => { try { return require('./cleanup.js'); } catch { return null; } })();

let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-update-'));
const bridge = path.join(tmp, 'bridge');
const ours = require(path.join(root, 'package.json')).version;
const bump = ours.split('.').map(Number); bump[2]++;
let serve = bump.join('.'); let hits = 0;
const server = http.createServer((q, s) => { hits++; s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ name: 'mirror-for-claude', version: serve })); });

// Not spawnSync: the stand-in server runs in this process and must answer meanwhile.
const node = (args, env) => new Promise((done) => {
  const c = spawn(process.execPath, [path.join(root, 'update.js'), ...args], { env: { ...process.env, MINI_PLAYER_BRIDGE: bridge, MIRROR_NO_UPDATE_CHECK: '', MINI_PLAYER_NO_LIMITS: '', ...env }, windowsHide: true });
  let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  c.on('close', () => { try { done(JSON.parse(out)); } catch { done({ raw: out }); } });
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// The "is out" line in every player: bridge/update.json, the x, Check for updates, the guards
// that keep tests off the network, the browser player's /update (made-up update, restart on
// the same door and key) and the terminal player's line and keys.
async function noticeChecks(url, env, U) {
  const settingsFile = path.join(tmp, 'settings.json');
  fs.writeFileSync(settingsFile, JSON.stringify({ theme: 'light' }));
  const senv = { ...env, MINI_PLAYER_SETTINGS: settingsFile };
  const noticeFile = path.join(bridge, 'update.json');
  serve = bump.join('.');
  let r = await node(['--notice', '--fresh'], senv);
  let n = readJson(noticeFile);
  check('--notice writes bridge/update.json with the newer version', n && n.newer === true && n.latest === serve && n.current === ours && n.kind === 'npm' && n.command === '' && typeof n.at === 'number', n);
  check('read(): the line shows while the file speaks of this version', (() => { const x = U.read(bridge); return x && x.newer && x.latest === serve; })(), U.read(bridge));
  r = await node(['--notice', '--fresh'], { ...senv, MIRROR_UPDATE_KIND: 'plugin' });
  check('plugin copy: the line carries the command to type', readJson(noticeFile).command === '/plugin marketplace update mirror-for-claude', readJson(noticeFile));
  fs.writeFileSync(noticeFile, JSON.stringify({ ...readJson(noticeFile), current: '0.0.1' }));
  check('read(): a file about another version (updated meanwhile) shows nothing', U.read(bridge) === null);
  // The x: settings.json "updateDismissed", every other setting kept.
  const savedSettings = process.env.MINI_PLAYER_SETTINGS; process.env.MINI_PLAYER_SETTINGS = settingsFile;
  U.dismiss(serve);
  check('x: the version is remembered and the other settings are kept', U.dismissed() === serve && readJson(settingsFile).theme === 'light', readJson(settingsFile));
  r = await new Promise((done) => { const c = spawn(process.execPath, [path.join(root, 'update.js'), '--check-words'], { env: { ...process.env, ...senv, MINI_PLAYER_BRIDGE: bridge, MIRROR_NO_UPDATE_CHECK: '', MINI_PLAYER_NO_LIMITS: '' }, windowsHide: true }); let o = ''; c.stdout.on('data', (d) => { o += d; }); c.on('close', (code) => done({ code, o })); });
  check('Check for updates: says the new version and shows the line again after its x', r.code === 0 && new RegExp(`Mirror for Claude ${serve.replace(/\./g, '\\.')} is out \\(you have ${ours.replace(/\./g, '\\.')}\\)`).test(r.o) && U.dismissed() === '' && readJson(settingsFile).theme === 'light', { r, s: readJson(settingsFile) });
  serve = ours;
  r = await new Promise((done) => { const c = spawn(process.execPath, [path.join(root, 'update.js'), '--check-words'], { env: { ...process.env, ...senv, MINI_PLAYER_BRIDGE: bridge, MIRROR_NO_UPDATE_CHECK: '', MINI_PLAYER_NO_LIMITS: '' }, windowsHide: true }); let o = ''; c.stdout.on('data', (d) => { o += d; }); c.on('close', (code) => done({ code, o })); });
  check('Check for updates: the newest version is said so', r.code === 0 && /You have the newest version/.test(r.o) && readJson(noticeFile).newer === false, r);
  serve = bump.join('.');
  // Tests never update this copy: a run with the test guards is refused; a made-up answer is used instead.
  r = await node(['--run'], { ...senv, MIRROR_NO_UPDATE_CHECK: '1' });
  check('--run in a test run (MIRROR_NO_UPDATE_CHECK) is refused: nothing pulled', r.ok === false && /turned off here/.test(r.words), r);
  r = await node(['--run'], { ...senv, MINI_PLAYER_NO_LIMITS: '1' });
  check('--run in a test run (MINI_PLAYER_NO_LIMITS) is refused too', r.ok === false && /turned off here/.test(r.words), r);
  r = await node(['--run'], { ...senv, MIRROR_UPDATE_FAKE: '{"ok":true,"version":"9.9.9"}' });
  check('--run with a made-up answer gives it back (the players\' stand-in)', r.ok === true && r.version === '9.9.9', r);
  // tick(): never in tests, never with internetLookups off, otherwise once a 6 h in a child process.
  const keep = { ...process.env };
  try {
    fs.rmSync(noticeFile, { force: true }); fs.rmSync(path.join(bridge, 'update_try.txt'), { force: true }); fs.rmSync(path.join(bridge, 'update_check.json'), { force: true });
    Object.assign(process.env, env, { MIRROR_NO_UPDATE_CHECK: '1' }); delete process.env.MINI_PLAYER_NO_LIMITS;
    U._resetTick();
    check('tick(): nothing with MIRROR_NO_UPDATE_CHECK (tests)', U.tick(bridge) === false && !fs.existsSync(path.join(bridge, 'update_try.txt')));
    delete process.env.MIRROR_NO_UPDATE_CHECK; process.env.MINI_PLAYER_NO_LIMITS = '1';
    check('tick(): nothing with MINI_PLAYER_NO_LIMITS (tests)', U.tick(bridge) === false && !fs.existsSync(path.join(bridge, 'update_try.txt')));
    delete process.env.MINI_PLAYER_NO_LIMITS;
    fs.writeFileSync(settingsFile, JSON.stringify({ theme: 'light', internetLookups: false }));
    check('tick(): nothing with the setting "Look things up on the internet" off', U.tick(bridge) === false && !fs.existsSync(path.join(bridge, 'update_try.txt')));
    fs.writeFileSync(settingsFile, JSON.stringify({ theme: 'light' }));
    U._resetTick();
    const hitsBefore = hits;
    check('tick(): asks when nothing was asked yet', U.tick(bridge) === true && fs.existsSync(path.join(bridge, 'update_try.txt')));
    for (let i = 0; i < 80 && !readJson(noticeFile); i++) await wait(100);
    n = readJson(noticeFile);
    check('tick(): its child process wrote bridge/update.json', n && n.newer === true && n.latest === serve && hits >= hitsBefore, n);
    check('tick(): not again within a minute', U.tick(bridge) === false);
    U._resetTick();
    check('tick(): not again within 6 h while the file speaks of this version', U.tick(bridge) === false);
    fs.utimesSync(path.join(bridge, 'update_try.txt'), new Date(Date.now() - 7 * 3600e3), new Date(Date.now() - 7 * 3600e3));
    U._resetTick(); fs.rmSync(noticeFile, { force: true });
    check('tick(): again after 6 h', U.tick(bridge) === true);
    for (let i = 0; i < 80 && !readJson(noticeFile); i++) await wait(100);
  } finally { for (const k of Object.keys(process.env)) if (!(k in keep)) delete process.env[k]; Object.assign(process.env, keep); if (savedSettings === undefined) delete process.env.MINI_PLAYER_SETTINGS; }
  await wait(1500);   // the last child process ends
  check('the chat scanner asks too and restarts when update.js changes', /require\('\.\/update\.js'\)/.test(fs.readFileSync(path.join(root, 'sessions_scan.js'), 'utf8')) && /'update\.js'\]\.map/.test(fs.readFileSync(path.join(root, 'sessions_scan.js'), 'utf8')));
  check('catalog: Check for updates in the Smart menu runs the updateCheck tool', (() => { const C = require(path.join(root, 'catalog.js')); return C.catalog.actions.some((a) => a.id === 'checkUpdates' && a.place === 'smart' && a.tool === 'updateCheck') && C.tools.has('updateCheck'); })());

  // ---- browser player: /state carries the line; /update runs (made-up) and restarts on the same door and key
  n = { current: ours, latest: serve, newer: true, kind: 'npm', how: 'npx mirror-for-claude@latest setup', command: '', at: Date.now() };
  fs.writeFileSync(noticeFile, JSON.stringify(n));
  const projects = path.join(tmp, 'projects'); fs.mkdirSync(projects, { recursive: true });
  const webEnv = { ...process.env, MINI_PLAYER_SETTINGS: settingsFile, MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_UPDATE_CHECK: '1', MIRROR_UPDATE_FAKE: '{"ok":true,"version":"9.9.9"}', MIRROR_UPDATE_FAKE_MS: '300', MIRROR_NET_HOST: '127.0.0.1', MIRROR_NET_PORT: '1', MIRROR_TEST_QUIET: '1', MIRROR_DOWNLOADS: path.join(tmp, 'downloads') };
  const web = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--bridge', bridge, '--projects', projects], { env: webEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const at = await new Promise((done) => { let o = ''; const to = setTimeout(() => done(''), 20000); web.stdout.on('data', (d) => { o += d; const m = /MIRROR_WEB_URL (\S+)/.exec(o); if (m) { clearTimeout(to); done(m[1]); } }); });
  check('browser player started', !!at);
  if (at) {
    const u = new URL(at); const key = u.searchParams.get('t'); const base = `${u.protocol}//${u.host}`;
    const ask = (p, body) => fetch(`${base}${p}?t=${key}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mirror-Key': key }, body: JSON.stringify(body) } : {}).then((x) => x.json()).catch((e) => ({ fetchError: e.message }));
    const page = await fetch(`${base}/?t=${key}`).then((x) => x.text()).catch(() => '');
    check('browser page: has the update line and its x / Update / Restart', /id="upd"/.test(page) && /data-upd="x"/.test(page) && /'restart'/.test(page) && /mirror\.updateDismissed/.test(page), page.length);
    let s = await ask('/state');
    check('browser /state: the newer version and the running version', s.update && s.update.newer === true && s.update.latest === serve && s.version === ours, { update: s.update, version: s.version });
    r = await ask('/update', { run: true });
    check('browser /update run: the update.js answer (made-up: 9.9.9)', r.ok === true && r.version === '9.9.9', r);
    r = await ask('/update', {});
    check('browser /update with nothing asked: refused in plain words', r.ok === false && !!r.error, r);
    const before = await ask('/ping');
    r = await ask('/update', { restart: true });
    check('browser /update restart: answered', r.ok === true, r);
    let after = null;
    for (let i = 0; i < 60; i++) { await wait(250); const p = await ask('/ping'); if (p && p.ok && p.pid && p.pid !== before.pid) { after = p; break; } }
    check('browser restart: a new server on the same door with the same key (the page reconnects)', !!after, { before, after });
    s = await ask('/state');
    check('browser restart: the new server answers /state', !!(s && s.version === ours), s && s.version);
    if (after) { try { process.kill(after.pid); } catch {} }
  }
  try { web.kill(); } catch {}

  // ---- terminal player: the line, x hides it (setting), U for a plugin copy says the command
  n = { current: ours, latest: serve, newer: true, kind: 'npm', how: 'x', command: '', at: Date.now() };
  fs.writeFileSync(noticeFile, JSON.stringify(n));
  fs.writeFileSync(settingsFile, JSON.stringify({ theme: 'dark' }));
  const term = (keys) => new Promise((done) => {
    const c = spawn(process.execPath, [path.join(root, 'mirror.js'), '--once', '--bridge', bridge, '--projects', projects, '--width', '80', ...(keys ? ['--keys', keys] : [])], { env: { ...process.env, MINI_PLAYER_SETTINGS: settingsFile, MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_UPDATE_CHECK: '1', MIRROR_TEST_QUIET: '1', NO_COLOR: '1', MIRROR_NET_ASSUME: 'on', LANG: 'en_US.UTF-8', LC_ALL: '' }, windowsHide: true });
    let o = ''; c.stdout.on('data', (d) => { o += d; }); c.on('close', () => done(o));
  });
  let pic = await term('');
  check('terminal: the line under the top bar with its keys', new RegExp(`Mirror for Claude ${serve.replace(/\./g, '\\.')} is out\\s+U update  x hide`).test(pic), pic.split('\n').slice(0, 4).join('\n'));
  pic = await term('x');
  check('terminal: x hides it until the next version (setting updateDismissed)', !/is out/.test(pic) && readJson(settingsFile).updateDismissed === serve && readJson(settingsFile).theme === 'dark', readJson(settingsFile));
  fs.writeFileSync(settingsFile, JSON.stringify({ theme: 'dark' }));
  fs.writeFileSync(noticeFile, JSON.stringify({ ...n, kind: 'plugin', command: '/plugin marketplace update mirror-for-claude' }));
  pic = await term('U');
  check('terminal: U on a plugin copy only shows the command to type', /Type this in Claude Code: \/plugin marketplace update mirror-for-claude/.test(pic), pic.split('\n').slice(0, 4).join('\n'));
  fs.writeFileSync(noticeFile, JSON.stringify(n));
  pic = await term('U');
  check('terminal: U starts the update (Updating...)', /Updating\.\.\./.test(pic), pic.split('\n').slice(0, 4).join('\n'));
}

server.listen(0, '127.0.0.1', async () => {
  try {
    const url = `http://127.0.0.1:${server.address().port}/latest`;
    const env = { MIRROR_UPDATE_URL: url, MIRROR_UPDATE_KIND: 'npm' };
    let r = await node(['--fresh'], env);
    check('a newer version on the server is found', r.newer === true && r.latest === serve && r.current === ours, r);
    check('npm copy: the way to update is npx', r.kind === 'npm' && /npx mirror-for-claude@latest setup/.test(r.how), r);
    const before = hits;
    r = await node([], env);
    check('the answer is kept (no second request within 6 h)', hits === before && r.newer === true, { hits, before, r });
    serve = ours;
    r = await node(['--fresh'], env);
    check('the same version is not newer', r.newer === false && r.latest === ours, r);
    serve = '0.0.1';
    r = await node(['--fresh'], env);
    check('an older version on the server is not newer', r.newer === false, r);
    r = await node(['--fresh'], { ...env, MIRROR_UPDATE_URL: 'http://127.0.0.1:1/none' });
    check('offline: no version, not newer, no crash', r.newer === false && r.latest === '', r);
    const memo = JSON.parse(fs.readFileSync(path.join(bridge, 'update_check.json'), 'utf8'));
    check('the kept answer has the address and the time', memo.repo && typeof memo.at === 'number', memo);

    const U = require(path.join(root, 'update.js'));
    check('version order: 1.5.10 is newer than 1.5.9', U.newer('1.5.10', '1.5.9') && !U.newer('1.5.9', '1.5.10'));
    check('version order: a -beta suffix counts as the same numbers', !U.newer('1.5.0', '1.5.0-beta') && U.newer('1.5.1', '1.5.0-beta'));
    const plug = path.join(tmp, 'claude', 'plugins', 'cache', 'mirror-for-claude');
    fs.mkdirSync(plug, { recursive: true });
    const saved = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'claude');
    const savedKind = process.env.MIRROR_UPDATE_KIND; delete process.env.MIRROR_UPDATE_KIND;
    check('a copy inside Claude\'s plugins folder is a plugin', U.kind(plug) === 'plugin', U.kind(plug));
    const gitCopy = path.join(tmp, 'gitcopy'); fs.mkdirSync(path.join(gitCopy, '.git'), { recursive: true });
    check('a copy with .git is a git copy', U.kind(gitCopy) === 'git', U.kind(gitCopy));
    check('any other copy is updated through npm', U.kind(path.join(tmp, 'zip')) === 'npm');
    check('git copies read GitHub, others npm\'s registry', /raw\.githubusercontent\.com\/.+\/main\/package\.json$/.test(U.source('git')) && /registry\.npmjs\.org\/mirror-for-claude\/latest$/.test(U.source('npm')), [U.source('git'), U.source('npm')]);
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved;
    if (savedKind !== undefined) process.env.MIRROR_UPDATE_KIND = savedKind;
    r = await node(['--run'], { MIRROR_UPDATE_KIND: 'plugin' });
    check('plugin copy: --run only says the Claude Code command', r.ok === false && /\/plugin marketplace update mirror-for-claude/.test(r.words), r);
    await noticeChecks(url, env, U);
  } catch (e) { check('crashed', false, e.stack); }
  server.close();
  if (cleanup) cleanup(tmp); else try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.log(`update: ${checks} checks, ${fails} failed`);
  process.exit(fails ? 1 : 0);
});
