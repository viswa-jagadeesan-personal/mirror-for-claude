// Tests of "Phone over Wi-Fi" in the browser player (mirror_web.js): off by
// default, its own key and door kept across restarts (scan once), New key,
// the QR code (SVG and PNG), and what a phone may and may not do. The "home network" is the second
// loopback address 127.0.0.2, so no firewall question pops up and nothing
// leaves this computer.   node selftest/lan_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { qrSvg } = require('../qr.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lan-test-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true }); fs.mkdirSync(bridge);
fs.writeFileSync(path.join(projects, 'C--demo', 'one.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: 'C:\\demo', message: { role: 'user', content: 'Hello' } }) + '\n');
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); } };
// A raw request, so the Host header and the address can be chosen freely.
const ask = (address, port, pathAndQuery, { method = 'GET', host, headers = {}, body } = {}) => new Promise((resolve) => {
  const req = http.request({ host: address, port, path: pathAndQuery, method, headers: { Host: host || `${address}:${port}`, ...headers } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b })); });
  req.on('error', (e) => resolve({ status: 0, error: e.code }));
  req.setTimeout(4000, () => req.destroy());
  if (body) req.end(JSON.stringify(body)); else req.end();
});
const json = (r) => { try { return JSON.parse(r.body); } catch { return {}; } };

(async () => {
  const settingsFile = path.join(work, 's.json');
  // Starts the player's server; resolves with its process, port and the computer's key.
  const startServer = async (extraEnv = {}) => {
    const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_LAN_ADDRESSES: '127.0.0.2', MINI_PLAYER_SETTINGS: settingsFile, ...extraEnv } });
    let said = ''; server.stdout.on('data', (d) => { said += d; });
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await new Promise((r) => setTimeout(r, 100));
    const u = new URL((/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1]);
    return { server, port: Number(u.port), key: u.searchParams.get('t') };
  };
  const stopServer = (s) => new Promise((res) => { if (s.server.exitCode !== null) return res(); s.server.once('exit', res); s.server.kill(); setTimeout(res, 3000); });
  const waitFor = async (fn, ms = 6000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t0 > ms) return v; await new Promise((r) => setTimeout(r, 100)); } };
  let s = await startServer(); let { port, key } = s;
  const withKey = (p, k) => (/[?&]t=/.test(p) ? p : `${p}${p.includes('?') ? '&' : '?'}t=${k}`);
  const C = (p, opt) => ask('127.0.0.1', port, withKey(p, key), opt);
  const CP = (p, body) => C(p, { method: 'POST', headers: { 'X-Mirror-Key': key, 'Content-Type': 'application/json' }, body });
  try {
    // ---- off by default
    let r = await C('/lan');
    check('off by default', r.status === 200 && json(r).on === false, r.body);
    check('off: nobody is listening on the home network yet', !fs.existsSync(path.join(bridge, 'lan.json')) || !JSON.parse(fs.readFileSync(path.join(bridge, 'lan.json'), 'utf8')).port);
    // ---- turned on from this computer
    r = await CP('/lan', { on: true });
    check('turned on from this computer', json(r).ok === true, r.body);
    const info = json(await C('/lan')); const phoneUrl = info.urls && info.urls[0];
    const lanKey = phoneUrl ? new URL(phoneUrl).searchParams.get('t') : '';
    const lanPort = phoneUrl ? Number(new URL(phoneUrl).port) : 0;
    const PH = (p, opt = {}) => ask('127.0.0.2', lanPort, withKey(p, lanKey), opt);
    const PP = (p, body, k = lanKey) => ask('127.0.0.2', lanPort, `${p}?t=${k}`, { method: 'POST', headers: { 'X-Mirror-Key': k }, body });
    check('the phone address is on the home network with its own key and its own door', /^http:\/\/127\.0\.0\.2:\d+\/\?t=[0-9a-f]{48}$/.test(phoneUrl || '') && lanKey !== key && lanPort !== port, phoneUrl);
    check('the QR code holds that address\'s /open link', info.svg && info.svg === qrSvg(phoneUrl.replace('/?t=', '/open?t='), { ecc: 'M', margin: 4 }) && info.svg.startsWith('<svg'));
    check('turning it on is remembered (setting lan)', JSON.parse(fs.readFileSync(settingsFile, 'utf8')).lan === true);
    const saved = JSON.parse(fs.readFileSync(path.join(bridge, 'lan.json'), 'utf8'));
    check('key and door are kept in bridge/lan.json', saved.token === lanKey && saved.port === lanPort, JSON.stringify(saved));
    // ---- what the phone can do
    r = await PH('/');
    check('phone: the page opens with its key', r.status === 200 && /Mirror for Claude/.test(r.body), r.status);
    r = await PH('/state');
    check('phone: sees the chats', r.status === 200 && json(r).chats.length >= 1, r.status);
    r = await PH(`/?t=${key}`);
    check("phone: the computer's own key does not work on the home network", r.status === 403, r.status);
    r = await PH(`/?t=${lanKey.slice(0, -1)}${lanKey.endsWith('0') ? '1' : '0'}`);
    check('phone: a wrong key is refused', r.status === 403, r.status);
    r = await PH('/', { host: `evil.example:${lanPort}` });
    check('phone: another Host name is refused (renamed-address attack)', r.status === 403, r.status);
    r = await ask('127.0.0.1', port, `/?t=${lanKey}`);
    check("computer: the phone's key does not work on the computer's own address", r.status === 403, r.status);
    r = await PH('/lan');
    check('phone: sees the Wi-Fi switch (and is told it came through Wi-Fi)', r.status === 200 && json(r).on === true && json(r).via === 'lan', r.body);
    r = await PH('/remote');
    check('phone: sees the Phone anywhere switch', r.status === 200 && json(r).on === false && json(r).via === 'lan', r.body);
    r = await PH('/qr.png?for=lan');
    check('phone: the PNG QR picture is only for this computer', r.status === 404, r.status);
    r = await PH('/links');
    check('phone: gets every address of the computer (for the app)', r.status === 200 && JSON.stringify(json(r).links) === JSON.stringify([phoneUrl]), r.body);
    r = await PH('/smart', { method: 'POST', headers: { 'X-Mirror-Key': lanKey }, body: { action: 'undo', id: 'x' } });
    check('phone: still cannot undo a task (files are put back only on the computer)', json(r).ok === false && /only on the computer/.test(json(r).error), r.body);
    r = await PH('/follow', { method: 'POST', body: { path: '' } });
    check('phone: a POST without the key header is refused', r.status === 403, r.status);
    r = await PP('/lan', { on: true }, lanKey.slice(0, -1) + (lanKey.endsWith('0') ? '1' : '0'));
    check('phone: a wrong key cannot touch the switch', r.status === 403, r.status);
    r = await PP('/follow', { path: '' });
    check('phone: can follow a chat', json(r).ok === true, r.body);
    // The app's light stream carries the addresses too.
    const alerts = await new Promise((res) => {
      const q = http.get({ host: '127.0.0.2', port: lanPort, path: `/alerts?t=${lanKey}`, headers: { Host: `127.0.0.2:${lanPort}` } }, (rs) => { let b = ''; rs.on('data', (d) => { b += d; const m = /data: (.*)\n/.exec(b); if (m) { q.destroy(); res(JSON.parse(m[1])); } }); });
      q.on('error', () => res(null)); setTimeout(() => { q.destroy(); res(null); }, 4000);
    });
    check('app stream (/alerts): lists every address', alerts && Array.isArray(alerts.links) && alerts.links[0] === phoneUrl, JSON.stringify(alerts && alerts.links));
    // ---- the computer's QR picture for the Windows window
    const png = await new Promise((res) => http.get({ host: '127.0.0.1', port, path: `/qr.png?for=lan&scale=4&t=${key}`, headers: { Host: `127.0.0.1:${port}` } }, (rs) => { const parts = []; rs.on('data', (d) => parts.push(d)); rs.on('end', () => res({ status: rs.statusCode, type: rs.headers['content-type'], body: Buffer.concat(parts) })); }).on('error', () => res({})));
    const pngOk = png.status === 200 && png.type === 'image/png' && png.body.slice(1, 4).toString() === 'PNG';
    check('computer: /qr.png gives a PNG', pngOk, png.status + ' ' + png.type);
    if (pngOk) {
      const w = png.body.readUInt32BE(16); const code = require('../qr.js').qr(phoneUrl.replace('/?t=', '/open?t='), { ecc: 'M' });
      check('computer: the PNG is the QR of the /open link (size = (modules + 8) x scale)', w === (code.size + 8) * 4, `${w} vs ${(code.size + 8) * 4}`);
      // Decode the pixels and compare every module with the QR code itself.
      const zlib = require('zlib'); let at = 8; const idat = [];
      while (at < png.body.length) { const len = png.body.readUInt32BE(at); const type = png.body.slice(at + 4, at + 8).toString(); if (type === 'IDAT') idat.push(png.body.slice(at + 8, at + 8 + len)); at += 12 + len; }
      const raw = zlib.inflateSync(Buffer.concat(idat)); let wrong = 0;
      for (let y = 0; y < code.size; y++) for (let x = 0; x < code.size; x++) { const px = raw[((y + 4) * 4 + 2) * (w + 1) + 1 + (x + 4) * 4 + 2]; if ((px === 0) !== !!code.modules[y][x]) wrong++; }
      check('computer: every square of the PNG matches the QR code', wrong === 0, `${wrong} wrong`);
    }
    r = await C('/qr.png?for=remote');
    check('computer: no anywhere QR while Phone anywhere is off', r.status === 404, r.status);

    // ---- RESTART: the same link keeps working (the user's "scan once" wish)
    await stopServer(s);
    r = await PH('/state');
    check('player stopped: the phone cannot reach it', r.status === 0, JSON.stringify(r));
    s = await startServer(); port = s.port; key = s.key;
    const back = await waitFor(async () => { const x = await PH('/state'); return x.status === 200 ? x : null; });
    check('player restarted: Wi-Fi is on again by itself', json(await C('/lan')).on === true);
    check('player restarted: the phone\'s OLD link works again (same door, same key, no new scan)', !!back && json(back).chats.length >= 1, back && back.status);
    // ---- the door taken by another program: a new door, the key stays
    await stopServer(s);
    const squatter = http.createServer(() => {}); await new Promise((res) => squatter.listen(lanPort, '127.0.0.2', res));
    s = await startServer(); port = s.port; key = s.key;
    const moved = await waitFor(async () => { const x = json(await C('/lan')); return x.on ? x : null; });
    const newPort = moved ? Number(new URL(moved.urls[0]).port) : 0;
    check('door taken: Wi-Fi still comes on, on another door, with the SAME key', moved && newPort !== lanPort && new URL(moved.urls[0]).searchParams.get('t') === lanKey, moved && moved.urls[0]);
    squatter.close();
    // ---- a phone switches things (allowed now: its key gives it the player anyway)
    const P2 = (p, body) => ask('127.0.0.2', newPort, `${p}?t=${lanKey}`, { method: 'POST', headers: { 'X-Mirror-Key': lanKey }, body });
    r = await P2('/remote', { keep: false });
    check('phone: may change Phone anywhere options', json(r).ok === true, r.body);
    // ---- New key: every phone is logged out
    r = await P2('/lan', { newKey: true });
    check('New key (from the phone itself): answered ok', json(r).ok === true, r.body);
    const fresh = json(await C('/lan')); const key3 = fresh.urls && new URL(fresh.urls[0]).searchParams.get('t');
    check('New key: the link has a new key', key3 && key3 !== lanKey && /^[0-9a-f]{48}$/.test(key3), key3);
    r = await ask('127.0.0.2', newPort, `/state?t=${lanKey}`);
    check('New key: the old key no longer works', r.status === 403, r.status);
    r = await ask('127.0.0.2', newPort, `/state?t=${key3}`);
    check('New key: the new key works at once, Wi-Fi stays on', r.status === 200, r.status);
    // ---- turned off: stays off after a restart
    r = await CP('/lan', { on: false });
    check('turned off', json(r).ok === true && JSON.parse(fs.readFileSync(settingsFile, 'utf8')).lan === false, r.body);
    r = await ask('127.0.0.2', newPort, `/state?t=${key3}`);
    check('off: the home network address is closed', r.status === 0 || r.status === 403, JSON.stringify(r));
    await stopServer(s); s = await startServer(); port = s.port; key = s.key;
    await new Promise((res) => setTimeout(res, 500));
    check('off: stays off after a restart', json(await C('/lan')).on === false);
    r = await CP('/lan', { on: true });
    const again = json(await C('/lan'));
    check('on again: the key from before is kept (phones need no new scan)', again.urls && new URL(again.urls[0]).searchParams.get('t') === key3, again.urls && again.urls[0]);
    // ---- the page offers both switches everywhere now, and warns a phone before it cuts itself off
    const page = (await C('/')).body;
    check('page: Phone over Wi-Fi and Phone anywhere items are not limited to this computer', /id: 'phone', label: t\('   Phone over Wi-Fi \(QR code\)…'\)/.test(page) && !/onThisComputer \? \[\{ id: 'phone'/.test(page) && /qrbox/.test(page));
    check('page: a phone is asked before turning off its own connection', /cutsMeOff\(phoneSheet\.last \|\| \{\}, 'lan'\)/.test(page) && /cutsMeOff\(remoteSheet\.last \|\| \{\}, 'remote'\)/.test(page));
    check('page: Log out item only inside the Mirror for Claude app', /inApp && window\.ClaudeRemoteApp\.logout \?/.test(page));
    // ---- the firewall verdict and the phone seen are reported to the page
    const st = json(await C('/lan'));
    check('on: the firewall check is reported', st.firewall && typeof st.firewall.verdict === 'string', JSON.stringify(st.firewall));
    await ask('127.0.0.2', Number(new URL(again.urls[0]).port), `/state?t=${key3}`);
    const st2 = json(await C('/lan'));
    check('on: the phone that connected is listed with its address', Array.isArray(st2.phones) && st2.phones.includes('127.0.0.1'), JSON.stringify(st2.phones));
  } catch (e) { check('ran to the end', false, e.stack); }
  // ---- lan.js: address choice (no server needed)
  const { pickAddresses, judge } = require('../lan.js');
  const v4 = (address) => [{ family: 'IPv4', internal: false, address }];
  let pick = pickAddresses({ 'vEthernet (WSL (Hyper-V firewall))': v4('172.21.96.1'), 'Wi-Fi': v4('192.168.1.8') });
  check('addresses: WSL\'s virtual adapter is left out, the Wi-Fi is used (the real laptop\'s case)', pick.length === 1 && pick[0].ip === '192.168.1.8', JSON.stringify(pick));
  pick = pickAddresses({ 'vEthernet (Default Switch)': v4('172.30.0.1'), 'VirtualBox Host-Only Network': v4('192.168.56.1'), 'VMware Network Adapter VMnet8': v4('192.168.40.1'), docker0: v4('172.17.0.1'), Ethernet: v4('10.0.0.5'), 'Wi-Fi 2': v4('192.168.0.20') });
  check('addresses: Hyper-V, VirtualBox, VMware and Docker left out; Wi-Fi before the cable', pick.map((a) => a.ip).join() === '192.168.0.20,10.0.0.5', JSON.stringify(pick));
  pick = pickAddresses({ en0: v4('192.168.1.30'), utun3: v4('100.64.0.2'), bridge100: v4('192.168.64.1') });
  check('addresses (Mac): en0 first', pick[0].ip === '192.168.1.30', JSON.stringify(pick));
  pick = pickAddresses({ 'vEthernet (WSL)': v4('172.21.96.1') });
  check('addresses: only a virtual adapter left -> still offered (better than nothing)', pick.length === 1, JSON.stringify(pick));
  pick = pickAddresses({ 'Wi-Fi': [{ family: 'IPv4', internal: false, address: '169.254.3.4' }, { family: 'IPv6', internal: false, address: 'fe80::1' }] });
  check('addresses: no address from a Wi-Fi without a network (169.254) or IPv6', pick.length === 0, JSON.stringify(pick));
  const J = (category, rules, firewallOn = true) => judge({ category, rules, firewallOn }).verdict;
  check('firewall: an Allow rule for Public on a Public Wi-Fi -> allowed', J('Public', [{ profile: 'Public', action: 'Allow' }]) === 'allowed');
  check('firewall: only Private allowed on a Public Wi-Fi -> Windows will ask', J('Public', [{ profile: 'Private', action: 'Allow' }]) === 'ask');
  check('firewall: a Block rule (Cancel pressed earlier) wins over Allow', J('Private', [{ profile: 'Private', action: 'Allow' }, { profile: 'Private, Public', action: 'Block' }]) === 'blocked');
  check('firewall: Any covers every network type', J('Domain', [{ profile: 'Any', action: 'Allow' }]) === 'allowed');
  check('firewall: no rule -> ask', J('Private', []) === 'ask' && J('Private', null) === 'ask');
  check('firewall: firewall switched off -> off', J('Public', [{ profile: 'Public', action: 'Block' }], false) === 'off');
  check('firewall: one rule comes as an object, not a list', judge({ category: 'Public', rules: { profile: 'Public', action: 'Allow' }, firewallOn: true }).verdict === 'allowed');
  s.server.kill();
  setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 500);
  console.log(`lan: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
