// Phone over Wi-Fi follows a new computer address (2026-11-12: the router gave the
// laptop a new address, .15 -> .8, and the phone's link went dead). A test player
// with pretend home-network addresses (MIRROR_LAN_ADDRESSES_FILE, read again each
// time) is switched from 127.0.0.2 to 127.0.0.3 while it runs:
//   the phone link moves to the new address with the SAME door and key (a phone that
//   finds it there needs no new QR code); the old address stops answering; the new
//   one answers /ping with the key and refuses a wrong key; a second change works too;
//   no address at all keeps the last link.
//   node selftest/lan_follow_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lan-follow-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); return !!ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms, step = 200) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(step); } };
const get = (host, port, p) => new Promise((res) => { const r = http.get({ host, port, path: p, timeout: 1500 }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => res({ status: x.statusCode, body: b })); }); r.on('error', () => res({ status: 0 })); r.on('timeout', () => { r.destroy(); res({ status: 0 }); }); });
const post = (port, key, p, body) => new Promise((res) => { const r = http.request({ host: '127.0.0.1', port, path: `${p}?t=${key}`, method: 'POST', headers: { 'X-Mirror-Key': key, 'content-type': 'application/json' } }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch { res({}); } }); }); r.on('error', () => res({})); r.end(JSON.stringify(body)); });

(async () => {
  const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
  fs.mkdirSync(projects, { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
  const addrFile = path.join(work, 'addresses.txt');
  fs.writeFileSync(addrFile, '127.0.0.2');
  const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MIRROR_LAN_ADDRESSES_FILE: addrFile, MIRROR_LAN_FOLLOW_MS: '500', MIRROR_DOWNLOADS: path.join(work, 'dl') };
  fs.writeFileSync(env.MINI_PLAYER_SETTINGS, '{}');
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  try {
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
    const url = new URL((/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1]);
    const port = Number(url.port); const key = url.searchParams.get('t');
    let lan = await post(port, key, '/lan', { on: true });
    lan = await waitFor(async () => { const r = await new Promise((res) => http.get({ host: '127.0.0.1', port, path: `/lan?t=${key}` }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }).on('error', () => res(null))); return r && r.on && r.urls && r.urls.length ? r : null; }, 5000);
    const lanInfo = async () => new Promise((res) => http.get({ host: '127.0.0.1', port, path: `/lan?t=${key}` }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }).on('error', () => res(null)));
    check('phone over Wi-Fi opens on the first address (127.0.0.2)', lan && /^http:\/\/127\.0\.0\.2:\d+\/\?t=[0-9a-f]{48}$/.test(lan.urls[0]), lan);
    const first = new URL(lan.urls[0]); const door = first.port; const lkey = first.searchParams.get('t');
    check('first address answers /ping with the key', (await get('127.0.0.2', door, `/ping?t=${lkey}`)).status === 200);

    fs.writeFileSync(addrFile, '127.0.0.3');   // the router gives the computer a new address
    const t = Date.now();
    const moved = await waitFor(async () => { const r = await lanInfo(); return r && r.urls[0] && r.urls[0].includes('127.0.0.3') ? r : null; }, 5000, 100);
    check('the phone link moves to the new address by itself', !!moved, await lanInfo());
    console.log(`      moved ${Date.now() - t} ms after the address changed (checks every 0.5 s in the test, 10 s for real)`);
    if (moved) {
      const now = new URL(moved.urls[0]);
      check('same door and same key on the new address (no new QR code)', now.port === door && now.searchParams.get('t') === lkey, moved.urls[0]);
    }
    check('the new address answers /ping with the key', (await get('127.0.0.3', door, `/ping?t=${lkey}`)).status === 200);
    check('the new address refuses a wrong key', (await get('127.0.0.3', door, `/ping?t=${'0'.repeat(48)}`)).status === 403);
    check('the old address no longer answers', (await get('127.0.0.2', door, `/ping?t=${lkey}`)).status === 0);
    check('the player notes the change in its log', /the address changed \(127\.0\.0\.2 -> 127\.0\.0\.3\)/.test(fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8')));

    fs.writeFileSync(addrFile, '127.0.0.4');
    const again = await waitFor(async () => { const r = await lanInfo(); return r && r.urls[0] && r.urls[0].includes('127.0.0.4') ? r : null; }, 5000, 100);
    check('a second change is followed too', !!again && (await get('127.0.0.4', door, `/ping?t=${lkey}`)).status === 200);

    fs.writeFileSync(addrFile, '');   // Wi-Fi off for a moment: nothing to move to
    await sleep(1500);
    const kept = await lanInfo();
    check('no address at all (Wi-Fi off): the last link is kept, not dropped', kept && kept.on && kept.urls[0] && kept.urls[0].includes('127.0.0.4'), kept);
  } catch (e) { check('test ran to the end', false, e.stack); }
  finally {
    try { process.platform === 'win32' ? spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : server.kill(); } catch {}
    console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ''}`);
    process.exitCode = fails ? 1 : 0;
    setTimeout(() => process.exit(), 300);
  }
})();
