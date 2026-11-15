// The Mirror for Claude app connects BY ITSELF, fast, on a REAL phone over the REAL Wi-Fi:
//   1. opened from fully closed (x5): straight to the player, connected - how long
//   2. the computer goes away: a calm "Waiting for your computer" screen; it comes
//      back: the player opens by itself, no tap - how long after the computer is back
//   3. Log out (the page's Settings) -> Log in again -> connected, no scan
// Uses a throw-away test player; at the end the app is connected to the person's REAL
// player again (selftest/phone_restore.js). Needs: adb, the phone awake and unlocked,
// on the same Wi-Fi as this computer.
//   node selftest/apk_autoconnect_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const PKG = 'com.mirrorforclaude.remote';
const apk = path.join(root, 'dist', (fs.readdirSync(path.join(root, 'dist')).filter((f) => /^mirror-for-claude-[\d.]+\.apk$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop() || 'none.apk'));
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const phoneBefore = require('./phone_restore.js').snapshot(adb);   // MIUI switches, put back at the end
const run = (args, timeout = 30000) => spawnSync(adb, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sh = (cmd) => (run(['shell', cmd]).stdout || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); return !!ok; };
// MIUI's screen reader sometimes answers with a Java error instead of the screen: read again.
const screen = () => ((() => { let x = ''; for (let i = 0; i < 6 && !/<hierarchy/.test(x); i++) x = run(['exec-out', 'uiautomator', 'dump', '/dev/tty'], 40000).stdout || ''; return x; })()).replace(/&#10;/g, '\n').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const words = (xml) => [...new Set([...String(xml).matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]))].join(' | ');
const nodes = (xml) => [...xml.matchAll(/<node [^>]*>/g)].map((m) => { const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m[0]) || [0, 0, 0, 0, 0]; return { raw: m[0], x: (+b[1] + +b[3]) >> 1, y: (+b[2] + +b[4]) >> 1, w: +b[3] - +b[1] }; });
const tapText = async (re, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { const n = nodes(screen()).find((x) => re.test(x.raw) && x.w > 0); if (n) { sh(`input tap ${n.x} ${n.y}`); return true; } await sleep(300); } return false; };
const onPage = (xml) => /Make the phone ring by itself|CHATS/.test(xml);
const waitFor = async (fn, ms, step = 150) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(step); } };

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-auto-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
fs.writeFileSync(path.join(projects, 'C--demo', 'a.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: 'C:\\demo', entrypoint: 'claude-vscode', message: { role: 'user', content: 'Make the phone ring by itself' } }) + '\n');
const settingsFile = path.join(work, 'settings.json'); fs.writeFileSync(settingsFile, '{}');
const request = (port, p, body, key) => new Promise((done) => { const r = http.request({ host: '127.0.0.1', port, path: `${p}?t=${key}`, method: body ? 'POST' : 'GET', headers: body ? { 'X-Mirror-Key': key, 'Content-Type': 'application/json' } : {} }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { try { done(JSON.parse(b)); } catch { done(null); } }); }); r.on('error', () => done(null)); r.end(body ? JSON.stringify(body) : undefined); });

(async () => {
  if (!/\tdevice\b/.test(run(['devices']).stdout || '')) { console.log('SKIP  no phone connected over USB'); return; }
  if (!fs.existsSync(apk)) { console.log('FAIL  no APK (node android/build_apk.js)'); process.exitCode = 1; return; }
  if (!/mWakefulness=Awake/.test(sh('dumpsys power | grep mWakefulness')) || /isKeyguardShowing=true/.test(sh('dumpsys window | grep isKeyguardShowing'))) { console.log('SKIP  the phone is asleep or locked'); return; }
  const lanIp = require('../lan.js').pickAddresses().map((a) => a.ip)[0];
  const env = { ...process.env, MIRROR_TEST_QUIET: '1', MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: settingsFile, MIRROR_LAN_ADDRESSES: lanIp };
  let server = null; let port = 0; let key = '';
  const start = async () => { let said = ''; server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env }); server.stdout.on('data', (d) => { said += d; }); for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100); const u = new URL(/MIRROR_WEB_URL (\S+)/.exec(said)[1]); port = Number(u.port); key = u.searchParams.get('t'); };
  const stop = () => new Promise((done) => { if (!server || server.exitCode !== null) return done(); server.once('exit', done); server.kill(); setTimeout(done, 4000); });
  try {
    await start();
    await request(port, '/lan', { on: true }, key);
    const lan = await request(port, '/lan', null, key);
    const link = (lan.urls || []).find((u) => u.includes(lanIp));
    check('test player on the real Wi-Fi', !!link, JSON.stringify(lan && lan.urls));
    const inst = run(['install', '-r', apk], 120000);
    check(`newest app (${path.basename(apk)}) installs as an update`, /Success/.test(inst.stdout), inst.stdout + inst.stderr);
    sh(`am force-stop ${PKG}`);
    sh(`am start -W -a android.intent.action.VIEW -d "clauderemote://open?u=${encodeURIComponent(link)}" ${PKG}`);
    const first = await waitFor(() => onPage(screen()), 25000, 300);
    check('connect once (as a QR scan)', first, words(screen()));

    // ---- 1. opened from fully closed: straight to the player, connected
    const times = [];
    for (let i = 0; i < 5; i++) {
      sh(`am force-stop ${PKG}`); await sleep(700);
      const t0 = Date.now();
      sh(`am start -n ${PKG}/.MainActivity`);
      // "connected" = the page's live stream reached the computer (the server notes each phone once per start;
      // a stream from the phone shows in the open connections instead).
      const ok = await waitFor(async () => { const s = await request(port, '/state', null, key); return s && onPage(screen()); }, 20000, 200);
      times.push(Date.now() - t0);
      if (!check(`open ${i + 1}/5 from fully closed: straight to the player, no login [${times[i]} ms]`, ok, words(screen()))) break;
    }
    times.sort((a, b) => a - b);
    console.log(`      open to player: ${times.join(' / ')} ms (includes ~1 s of reading the phone's screen)`);
    check('open to player: under 6 s every time', times.length === 5 && times[4] < 6000, times.join(', '));

    // ---- 2. the computer goes away, then comes back: the app connects by itself
    await stop();
    sh(`am force-stop ${PKG}`); await sleep(500);
    sh(`am start -n ${PKG}/.MainActivity`);
    const waitingShown = await waitFor(() => /Waiting for your computer/.test(screen()), 25000, 400);
    check('computer away: a calm "Waiting for your computer" screen (not the login screen)', waitingShown, words(screen()));
    check('computer away: no login or scan asked', !/Paste copied link|Log in again|Scan/.test(words(screen())), words(screen()));
    const tBack = Date.now();
    await start();   // same bridge = same Wi-Fi door and key (Phone over Wi-Fi turns on again by itself)
    const back = await waitFor(() => onPage(screen()), 30000, 300);
    const backMs = Date.now() - tBack;
    check(`computer back: the player opens by itself, no tap [${backMs} ms after the computer started]`, back, words(screen()));
    check('computer back: within 10 s', back && backMs < 10000, backMs);

    // ---- 3. Log out (Settings in the page) and log in again
    const opened = await tapText(/Settings: sound, theme, text size|content-desc="Settings"/, 8000);
    let ok = opened && await tapText(/text="All settings/, 5000);
    ok = ok && await tapText(/text="Log out of this phone/, 8000);
    ok = ok && await tapText(/(text|content-desc)="Log out"/, 5000);
    const outShown = ok && await waitFor(() => /Log in again/.test(screen()), 10000, 400);
    check('Settings has "Log out of this phone"; it logs out (the app remembers the computer)', outShown, words(screen()));
    const t3 = Date.now();
    const again = (await tapText(/text="Log in again/, 5000)) && await waitFor(() => onPage(screen()), 20000, 300);
    check(`Log in again: one tap, connected [${Date.now() - t3} ms]`, again, words(screen()));
  } catch (e) {
    check('test ran to the end', false, e.stack);
  } finally {
    sh(`am force-stop ${PKG}`);
    await stop();
    try { const back = await require('./phone_restore.js').restore(adb, phoneBefore); console.log(`${back.ok ? 'ok  ' : 'NOTE'}  afterwards: ${back.how}`); } catch (e) { console.log(`NOTE  afterwards: ${e.message}`); }
    console.log(`autoconnect: ${checks} checks, ${fails} failed`);
    process.exitCode = fails ? 1 : 0;
  }
})();
