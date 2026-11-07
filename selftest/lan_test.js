// Tests of "Phone over Wi-Fi" in the browser player (mirror_web.js): off by
// default, turned on and off only from this computer, its own key, the QR
// code, and what a phone may and may not do. The "home network" is the second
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
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_LAN_ADDRESSES: '127.0.0.2', MINI_PLAYER_SETTINGS: path.join(work, 's.json') } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await new Promise((r) => setTimeout(r, 100));
  const u = new URL((/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1]); const port = Number(u.port); const key = u.searchParams.get('t');
  try {
    // ---- off by default
    let r = await ask('127.0.0.1', port, `/lan?t=${key}`);
    check('off by default', r.status === 200 && json(r).on === false, r.body);
    r = await ask('127.0.0.2', port, `/?t=${key}`);
    check('off: nothing listens on the home network', r.status === 0, JSON.stringify(r));
    // ---- turned on from this computer
    r = await ask('127.0.0.1', port, `/lan?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key, 'Content-Type': 'application/json' }, body: { on: true } });
    check('turned on from this computer', json(r).ok === true, r.body);
    r = await ask('127.0.0.1', port, `/lan?t=${key}`);
    const info = json(r); const phoneUrl = info.urls && info.urls[0];
    const lanKey = phoneUrl ? new URL(phoneUrl).searchParams.get('t') : '';
    check('the phone address is on the home network with its own key', /^http:\/\/127\.0\.0\.2:\d+\/\?t=[0-9a-f]{48}$/.test(phoneUrl || '') && lanKey !== key, phoneUrl);
    // The QR holds /open (a scan goes straight into the Claude Remote app on Android); the text shows the plain address.
    check('the QR code holds that address\'s /open link', info.svg && info.svg === qrSvg(phoneUrl.replace('/?t=', '/open?t='), { ecc: 'M', margin: 4 }) && info.svg.startsWith('<svg'));
    // ---- what the phone can do
    r = await ask('127.0.0.2', port, `/?t=${lanKey}`);
    check('phone: the page opens with its key', r.status === 200 && /Claude Mini Player/.test(r.body), r.status);
    r = await ask('127.0.0.2', port, `/state?t=${lanKey}`);
    check('phone: sees the chats', r.status === 200 && json(r).chats.length >= 1, r.status);
    r = await ask('127.0.0.2', port, `/?t=${key}`);
    check("phone: the computer's own key does not work on the home network", r.status === 403, r.status);
    r = await ask('127.0.0.2', port, `/?t=${lanKey.slice(0, -1)}0`);
    check('phone: a wrong key is refused', r.status === 403, r.status);
    r = await ask('127.0.0.2', port, `/?t=${lanKey}`, { host: `evil.example:${port}` });
    check('phone: another Host name is refused (renamed-address attack)', r.status === 403, r.status);
    r = await ask('127.0.0.1', port, `/?t=${lanKey}`);
    check("computer: the phone's key does not work on the computer's own address", r.status === 403, r.status);
    r = await ask('127.0.0.2', port, `/lan?t=${lanKey}`);
    check('phone: cannot see the Wi-Fi switch', r.status === 404, r.status);
    r = await ask('127.0.0.2', port, `/lan?t=${lanKey}`, { method: 'POST', headers: { 'X-Mirror-Key': lanKey }, body: { on: false } });
    check('phone: cannot turn Wi-Fi mode off or on', r.status === 404, r.status);
    r = await ask('127.0.0.2', port, `/smart?t=${lanKey}`, { method: 'POST', headers: { 'X-Mirror-Key': lanKey }, body: { action: 'undo', id: 'x' } });
    check('phone: cannot undo a task (files are put back only on the computer)', json(r).ok === false && /only on the computer/.test(json(r).error), r.body);
    r = await ask('127.0.0.2', port, `/follow?t=${lanKey}`, { method: 'POST', body: { path: '' } });
    check('phone: a POST without the key header is refused', r.status === 403, r.status);
    r = await ask('127.0.0.2', port, `/follow?t=${lanKey}`, { method: 'POST', headers: { 'X-Mirror-Key': lanKey }, body: { path: '' } });
    check('phone: can follow a chat', json(r).ok === true, r.body);
    // ---- turned off: the phone's key dies, a new one each time
    await ask('127.0.0.1', port, `/lan?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key }, body: { on: false } });
    await new Promise((res) => setTimeout(res, 300));
    r = await ask('127.0.0.2', port, `/?t=${lanKey}`);
    check('off again: the home network address is closed', r.status === 0 || r.status === 403, JSON.stringify(r));
    await ask('127.0.0.1', port, `/lan?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key }, body: { on: true } });
    const again = json(await ask('127.0.0.1', port, `/lan?t=${key}`));
    const key2 = again.urls && new URL(again.urls[0]).searchParams.get('t');
    check('on again: a new key', key2 && key2 !== lanKey);
    r = await ask('127.0.0.2', port, `/?t=${lanKey}`);
    check('on again: the old key no longer works', r.status === 403, r.status);
    // ---- the page offers the switch only on the computer
    const page = (await ask('127.0.0.1', port, `/?t=${key}`)).body;
    check('page: Phone over Wi-Fi item and QR panel are in the page, only for this computer', /Phone over Wi-Fi \(QR code\)/.test(page) && /onThisComputer \? \[/.test(page) && /qrbox/.test(page));
    // ---- the firewall verdict and the phone seen are reported to the page
    const st = json(await ask('127.0.0.1', port, `/lan?t=${key}`));
    check('on: the firewall check is reported', st.firewall && typeof st.firewall.verdict === 'string', JSON.stringify(st.firewall));
    await ask('127.0.0.2', port, `/state?t=${key2}`);
    const st2 = json(await ask('127.0.0.1', port, `/lan?t=${key}`));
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
  server.kill();
  setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 500);
  console.log(`lan: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
