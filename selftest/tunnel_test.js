// tunnel.js and autostart.js on their own (Phone anywhere). No real tunnel:
// the stand-in cloudflared (tunnel_standin.js) and a pretend download server.
// The Windows part adds and removes a TEST value under HKCU\...\Run and runs
// its hidden .vbs once against a test folder.   node selftest/tunnel_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tunnel-test-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
process.env.MIRROR_TOOLS_DIR = path.join(work, 'tools');
process.env.MIRROR_AUTOSTART_NAME = 'MirrorForClaudeRemoteTEST';
process.env.MIRROR_AUTOSTART_HOME = path.join(work, 'home');
const tunnel = require('../tunnel.js');
const autostart = require('../autostart.js');
const standin = path.join(__dirname, 'tunnel_standin.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); };
const waitFor = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(50); } return null; };
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

(async () => {
  // ---- release names
  check('release: Windows 64-bit', tunnel.releaseName('win32', 'x64') === 'cloudflared-windows-amd64.exe');
  check('release: Windows 32-bit', tunnel.releaseName('win32', 'ia32') === 'cloudflared-windows-386.exe');
  check('release: Windows ARM has no build (none is published)', tunnel.releaseName('win32', 'arm64') === null);
  check('release: Mac Apple chip', tunnel.releaseName('darwin', 'arm64') === 'cloudflared-darwin-arm64.tgz');
  check('release: Mac Intel', tunnel.releaseName('darwin', 'x64') === 'cloudflared-darwin-amd64.tgz');
  check('release: Linux 64-bit / ARM / Raspberry Pi', tunnel.releaseName('linux', 'x64') === 'cloudflared-linux-amd64' && tunnel.releaseName('linux', 'arm64') === 'cloudflared-linux-arm64' && tunnel.releaseName('linux', 'arm') === 'cloudflared-linux-arm');
  check('release: unknown system -> null', tunnel.releaseName('aix', 'ppc64') === null && tunnel.releaseName('linux', 'mips') === null);

  // ---- plans
  const q = tunnel.plan({ port: 4567 });
  check('plan: quick tunnel points at the remote door only', q.args.join(' ') === 'tunnel --no-autoupdate --url http://127.0.0.1:4567' && !q.fixed, q.args.join(' '));
  const n = tunnel.plan({ tunnelToken: 'SECRET-TOKEN-xyz', hostname: 'https://claude.example.com/x' });
  check('plan: fixed tunnel keeps the token OUT of the command line', !n.args.join(' ').includes('SECRET') && n.env.TUNNEL_TOKEN === 'SECRET-TOKEN-xyz', JSON.stringify(n));
  check('plan: fixed address cleaned to https://host', n.fixed === 'https://claude.example.com', n.fixed);
  check('address pattern: api.trycloudflare.com is ignored by start()', tunnel.QUICK_URL.test('https://api.trycloudflare.com'));

  // ---- find
  process.env.MIRROR_CLOUDFLARED = standin;
  check('find: a given path wins', tunnel.find({}) === standin);
  process.env.MIRROR_CLOUDFLARED = path.join(work, 'nothing.exe');
  check('find: a given missing path = not installed (no guessing)', tunnel.find({}) === '');
  delete process.env.MIRROR_CLOUDFLARED;
  const real = tunnel.find({});
  if (real) check('find: this laptop\'s installed cloudflared is found', /cloudflared(\.exe)?$/i.test(real), real);
  else console.log('SKIP  find: no cloudflared on this computer (not downloaded yet)');

  // ---- start: url, connected, restart after a drop, stop
  const origin = http.createServer((req, res) => res.end('origin ok')).listen(0, '127.0.0.1');
  await new Promise((r) => origin.once('listening', r));
  process.env.MIRROR_TUNNEL_RETRY_MS = '200';
  const states = []; const urls = [];
  let h = tunnel.start({ bin: standin, port: origin.address().port, onState: (s) => states.push(s.state), onUrl: (u) => urls.push(u) });
  await waitFor(() => states.includes('connected') && urls.length, 8000);
  check('start: the quick address is read from cloudflared\'s output', /^https:\/\/[0-9a-f]{8}-test-words\.trycloudflare\.com$/.test(urls[0] || ''), urls.join(' '));
  check('start: "connected" after the connection is registered', states.includes('connected'), states.join(','));
  const pid1 = h.pid();
  check('start: runs a process', pid1 > 0 && pidAlive(pid1));
  process.kill(pid1);
  await waitFor(() => urls.length >= 2 && h.state().state === 'connected', 8000);
  check('drop: started again by itself', states.includes('reconnecting') && h.pid() && h.pid() !== pid1, states.join(','));
  check('drop: a quick tunnel gets a NEW address', urls.length >= 2 && urls[1] !== urls[0], urls.join(' '));
  const pid2 = h.pid(); h.stop();
  await waitFor(() => !pidAlive(pid2), 4000);
  check('stop: process ended, not started again', !pidAlive(pid2) && h.state().state === 'off');
  await sleep(600);
  check('stop: still off a moment later', h.pid() === 0 && h.state().state === 'off');

  // ---- broken tunnel: keeps trying, with growing waits
  process.env.STANDIN_FAIL = '1'; const st2 = [];
  h = tunnel.start({ bin: standin, port: 1, onState: (s) => st2.push(s) });
  await waitFor(() => st2.filter((s) => s.state === 'reconnecting').length >= 2, 6000);
  check('failure: the error is kept for the page', st2.some((s) => /429|failed to request/i.test(s.error)), JSON.stringify(st2.slice(-1)));
  check('failure: retries with growing waits (2 s, 5 s ... 60 s)', st2.filter((s) => s.state === 'reconnecting').map((s) => s.retryIn).slice(0, 2).join(',') === '2000,5000', st2.map((s) => s.retryIn).join(','));
  h.stop(); delete process.env.STANDIN_FAIL;

  // ---- fixed address: hostname given, url comes when connected
  process.env.STANDIN_ORIGIN = `http://127.0.0.1:${origin.address().port}`; process.env.STANDIN_FIXED_HOST = 'claude.example.com';
  const fu = [];
  h = tunnel.start({ bin: standin, port: 9, tunnelToken: 'tok', hostname: 'claude.example.com', onUrl: (u) => fu.push(u) });
  await waitFor(() => fu.length, 6000);
  check('fixed: the address is the given hostname', fu[0] === 'https://claude.example.com', fu.join(' '));
  h.stop();
  h = tunnel.start({ bin: standin, port: 9, tunnelToken: '', hostname: '' }); await sleep(300); h.stop();

  // ---- download: a fake file is refused, a real cloudflared is kept
  const fakeDl = http.createServer((req, res) => {
    if (req.url.endsWith('/redirect/' + tunnel.releaseName())) { res.writeHead(302, { Location: '/good/' + tunnel.releaseName() }); return res.end(); }
    if (req.url.startsWith('/good/') && real) return fs.createReadStream(real).pipe(res);
    if (req.url.startsWith('/bad/')) return res.end('<html>not a program</html>');
    res.writeHead(404); res.end();
  }).listen(0, '127.0.0.1');
  await new Promise((r) => fakeDl.once('listening', r));
  const base = `http://127.0.0.1:${fakeDl.address().port}`;
  const dl = (p) => new Promise((r) => { process.env.MIRROR_CLOUDFLARED_URL = base + p; tunnel.download(process.env.MIRROR_TOOLS_DIR, (e, f) => r({ e, f })); });
  let d = await dl('/bad');
  check('download: a file that is not cloudflared is thrown away', d.e && /not cloudflared/.test(d.e.message) && !fs.existsSync(path.join(process.env.MIRROR_TOOLS_DIR, 'cloudflared.exe')), d.e && d.e.message);
  d = await dl('/missing');
  check('download: a missing file is reported (404)', d.e && /404/.test(d.e.message), d.e && d.e.message);
  if (real) {
    d = await dl('/redirect');
    check('download: follows GitHub\'s redirect and keeps a real cloudflared', !d.e && fs.existsSync(d.f) && fs.statSync(d.f).size > 1e6, d.e && d.e.message);
    process.env.MIRROR_CLOUDFLARED = '';
    check('find: the downloaded copy (tools folder) is found', tunnel.find({}) === d.f, tunnel.find({}));
    delete process.env.MIRROR_CLOUDFLARED;
    check('download: no .part left behind', !fs.readdirSync(process.env.MIRROR_TOOLS_DIR).some((f) => f.endsWith('.part')));
  }
  fakeDl.close(); origin.close();

  // ---- autostart: Mac and Linux files (written into a pretend home folder)
  const folder = 'C:\\Users\\Ann O\'Neil & Co\\mini player';   // Windows names cannot hold "
  const mac = autostart.content('darwin', '/Users/ann o/mini <player>', '/usr/local/bin/node', '/b');
  check('autostart Mac: LaunchAgent runs at load with no window', /<key>RunAtLoad<\/key><true\/>/.test(mac) && /<string>--no-open<\/string><string>--stay<\/string>/.test(mac));
  check('autostart Mac: odd folder names escaped for XML', mac.includes('mini &lt;player&gt;') && !mac.includes('<player>'));
  const lin = autostart.content('linux', '/home/ann/my "mini" $player', '/usr/bin/node', '/b');
  check('autostart Linux: .desktop with quoted, escaped paths (freedesktop rule)', lin.split('\n').includes(String.raw`Exec="/usr/bin/node" "/home/ann/my \\"mini\\" \\$player/mirror_web.js" --no-open --stay`) && /Terminal=false/.test(lin), lin);
  const lin2 = autostart.content('linux', '/home/a\\b', '/usr/bin/node', '/b');
  check('autostart Linux: a backslash becomes four', lin2.includes(String.raw`"/home/a\\\\b/mirror_web.js"`), lin2);
  for (const plat of ['darwin', 'linux']) {
    autostart.enable('/x', '/b', '/node', plat);
    check(`autostart ${plat}: on`, autostart.isOn(plat) && fs.existsSync(autostart.files(plat).file));
    autostart.disable('/b', plat);
    check(`autostart ${plat}: off (file removed)`, !autostart.isOn(plat));
  }
  const win = autostart.content('win32', folder, 'C:\\Program Files\\nodejs\\node.exe', 'C:\\b');
  check('autostart Windows: .vbs runs hidden (window style 0)', /Run ".*", 0, False/.test(win.vbs), win.vbs);
  check('autostart Windows: each path in doubled quotes inside the VBScript string', win.vbs.includes(String.raw`.Run """C:\Program Files\nodejs\node.exe"" ""C:\Users\Ann O'Neil & Co\mini player\mirror_web.js"" --no-open --stay", 0, False`), win.vbs);

  // ---- autostart on THIS Windows: real Run value (test name), real hidden start
  if (process.platform === 'win32') {
    const bridge = path.join(work, 'bridge'); fs.mkdirSync(bridge, { recursive: true });
    try {
      check('Windows: test value not there before', !autostart.isOn());
      const r = autostart.enable(root, bridge);
      check('Windows: Run value added', r.ok && autostart.isOn(), JSON.stringify(r));
      const q2 = spawnSync('reg', ['query', autostart.RUN_KEY, '/v', autostart.NAME()], { encoding: 'utf8', windowsHide: true });
      check('Windows: the value starts wscript //B with the .vbs (no console window)', /wscript\.exe" \/\/B \/\/Nologo ".*MirrorForClaudeRemoteTEST\.vbs"/i.test(q2.stdout), q2.stdout);
      // Run the .vbs as sign-in would, pointed at a test folder through the environment.
      const proj = path.join(work, 'projects'); fs.mkdirSync(proj, { recursive: true });
      // As "Start when this computer starts" leaves it: remote kept on (the command line no longer says --remote).
      const sf = path.join(work, 'settings.json'); fs.writeFileSync(sf, '{"remote":true}');
      const env = { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_PROJECTS: proj, MINI_PLAYER_SETTINGS: sf, MINI_PLAYER_NO_LIMITS: '1', MIRROR_CLOUDFLARED: standin, MIRROR_REMOTE_REACH_MS: '200' };
      env.MIRROR_REMOTE_REACH_BASE = 'http://127.0.0.1:9';   // never asks the real internet
      spawnSync(path.join(process.env.SystemRoot, 'System32', 'wscript.exe'), ['//B', '//Nologo', path.join(bridge, 'MirrorForClaudeRemoteTEST.vbs')], { env, windowsHide: true, timeout: 20000 });
      const inst = await waitFor(() => { try { return JSON.parse(fs.readFileSync(path.join(bridge, 'mirror_web.json'), 'utf8')); } catch { return null; } }, 15000);
      check('Windows: the hidden start ran the server', inst && pidAlive(inst.pid), inst);
      const log = await waitFor(() => { try { const t = fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8'); return /remote on/.test(t) && t; } catch { return null; } }, 10000);
      check('Windows: ... with the remote on, by itself', !!log, log);
      const saved = await waitFor(() => { try { return JSON.parse(fs.readFileSync(path.join(bridge, 'remote.json'), 'utf8')).pid; } catch { return 0; } }, 5000);
      if (inst) { try { process.kill(inst.pid); } catch {} }
      if (saved) { await sleep(300); try { process.kill(saved); } catch {} }
    } finally {
      const r = autostart.disable(bridge);
      check('Windows: Run value removed again', r.ok && !autostart.isOn());
      check('Windows: .vbs removed', !fs.existsSync(path.join(bridge, 'MirrorForClaudeRemoteTEST.vbs')));
    }
  }

  console.log(`tunnel: ${checks} checks, ${fails} failed`);
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL  ' + e.stack); try { autostart.disable(path.join(work, 'bridge')); } catch {} console.log(`tunnel: ${checks} checks, ${fails + 1} failed`); process.exit(1); });
