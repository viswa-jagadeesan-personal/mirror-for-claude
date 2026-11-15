// Push notifications on a REAL phone, through Google's real push service:
// Chrome on the phone opens the player through the USB cable (`adb reverse`,
// so the page counts as a secure address), turns push on with the player's
// own button code, then the laptop sends: a test, a real permission request
// (through the real hook), a finished chat. Each must show on the phone as
// Chrome's notification, also with the player page closed (phone on its home
// screen). Also: the page can be installed as an app, the notification
// channel rings. Made-up chats only; the phone is never locked or put to
// sleep; test notifications and the test sign-up are removed at the end.
//   node selftest/phone_push_test.js [picture folder]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { connect } = require('./web_visual.js');

const root = path.join(__dirname, '..');
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const outDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'phone_push'));
fs.mkdirSync(outDir, { recursive: true });
const run = (a) => spawnSync(adb, a, { encoding: 'utf8', timeout: 20000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 500) : ''}`); };
const waitFor = async (fn, ms, step = 300) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(step); } return null; };

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-push-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo-shop'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const settingsFile = path.join(work, 'settings.json'); fs.writeFileSync(settingsFile, '{}');
const rec = path.join(projects, 'C--demo-shop', 'push-demo.jsonl');
const at = (s) => new Date(Date.now() - s * 1000).toISOString();
const line = (o) => fs.appendFileSync(rec, JSON.stringify(o) + '\n');
line({ type: 'user', timestamp: at(20), cwd: 'C:/demo/shop', entrypoint: 'claude-vscode', message: { role: 'user', content: 'Make the checkout page faster' } });

// Chrome's notifications as Android lists them (title lines of com.android.chrome).
function chromeNotes() {
  const t = run(['shell', 'dumpsys', 'notification', '--noredact']).stdout || '';
  const out = [];
  for (const block of t.split(/\n\s*NotificationRecord\(/).slice(1)) {
    if (!/pkg=com\.android\.chrome/.test(block)) continue;
    const title = (/android\.title=String \(([^)]*)\)/.exec(block) || [])[1] || '';
    const text = (/android\.text=String \(([^)]*)\)/.exec(block) || [])[1] || '';
    const channel = (/channel=([^\s]+)/.exec(block) || /mChannelId=([^\s,]+)/.exec(block) || [])[1] || '';
    out.push({ title, text, channel });
  }
  return out;
}

(async () => {
  if (!/\tdevice\b/.test(run(['devices']).stdout || '')) { console.log('SKIP  no phone connected over USB'); console.log('phone push: 0 checks, 0 failed'); return; }
  // A fixed address: Chrome keeps the site's notification permission per address
  // (on this phone Chrome blocks new sites' requests, so it was allowed once by hand
  // in Site controls > Permissions > Notifications for http://127.0.0.1:47811).
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--port', process.env.PHONE_PUSH_PORT || '47811', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: settingsFile, MIRROR_PUSH_WATCH_MS: '300', MIRROR_DOWNLOADS: path.join(work, 'dl') } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  const port = new URL(url).port; const key = new URL(url).searchParams.get('t');
  const devPort = 9300 + Math.floor(Math.random() * 600);
  const logText = () => { try { return fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8'); } catch { return ''; } };
  const post = (p, body) => new Promise((resolve) => { const q = http.request(`http://127.0.0.1:${port}${p}?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key, 'Content-Type': 'application/json' } }, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { resolve(JSON.parse(b)); } catch { resolve({ body: b }); } }); }); q.on('error', (e) => resolve({ error: e.message })); q.end(JSON.stringify(body)); });
  let cdp = null; let ev = null;
  try {
    await require('./phone_restore.js').reverseLink(adb, port);
    run(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
    run(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, 'com.android.chrome']);
    await sleep(3500);
    run(['forward', `tcp:${devPort}`, 'localabstract:chrome_devtools_remote']);
    const base = url.split('?')[0];
    const pages = await waitFor(async () => { try { const p = await new Promise((res, rej) => http.get(`http://127.0.0.1:${devPort}/json`, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej)); return p.some((x) => x.url.startsWith(base)) && p; } catch { return null; } }, 12000, 500);
    const page = pages && pages.find((p) => p.url.startsWith(base) && p.type === 'page');
    check('phone: Chrome opened the player through the USB cable', !!page);
    if (!page) throw new Error('no page');
    cdp = await connect(page.webSocketDebuggerUrl);
    const send = (m, p) => cdp.send(m, p);
    ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true, userGesture: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
    await send('Page.enable');
    const ua = await ev('navigator.userAgent.replace(/.*(Chrome\\/[\\d.]+).*/, "$1")');
    console.log(`      ${ua} on ${(run(['shell', 'getprop', 'ro.product.model']).stdout || '').trim()}, Android ${(run(['shell', 'getprop', 'ro.build.version.release']).stdout || '').trim()}`);
    check('phone: the page is a secure address (push and install allowed)', await ev('isSecureContext'));

    // ---- installable as an app
    const reg = await waitFor(() => ev('navigator.serviceWorker.getRegistration("/").then(r => !!(r && r.active))'), 10000, 400);
    check('app: the background helper runs on the phone', !!reg);
    const inst = await send('Page.getInstallabilityErrors').catch((e) => ({ error: e.message }));
    check('app: Chrome says the player can be installed (no installability errors)', inst.installabilityErrors && inst.installabilityErrors.length === 0, JSON.stringify(inst));
    const man = await send('Page.getAppManifest').catch(() => ({}));
    check('app: Chrome read the manifest (name, standalone)', /Mirror for Claude/.test(man.data || '') && /standalone/.test(man.data || ''), (man.errors || []).map((e) => e.message).join('; '));

    // ---- turn push on with the page's own code; Android's Allow box answered by a tap if it shows
    // The real way: Chrome's Allow box, tapped like a person does. (Permission given
    // through DevTools skips Android's notification channel and push then fails
    // with "push service error", seen on this phone.)
    let perm = await ev('Notification.permission');
    if (perm !== 'granted') {
      // A real touch on the sheet's "Turn on" (Chrome shows its box only after a touch).
      await ev('pushSheet().then(() => 1)'); await sleep(500);
      const tapText = (re) => { const ui = run(['exec-out', 'uiautomator', 'dump', '/dev/tty']).stdout || ''; const m = new RegExp(`text="(${re})"[^>]*?bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(ui); if (!m) return ''; run(['shell', 'input', 'tap', String((+m[2] + +m[4]) >> 1), String((+m[3] + +m[5]) >> 1)]); return m[1]; };
      console.log(`      "Turn on" ${tapText('Turn on') ? 'touched' : 'NOT found'}`);
      let tapped = '';
      for (let i = 0; i < 6 && !tapped; i++) {
        await sleep(1000);
        const ui = (run(['exec-out', 'uiautomator', 'dump', '/dev/tty']).stdout || '');
        const m = /text="(Allow|ALLOW)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(ui);
        if (m) { run(['shell', 'input', 'tap', String((+m[2] + +m[4]) >> 1), String((+m[3] + +m[5]) >> 1)]); tapped = m[1]; }
        else if (i === 5) fs.writeFileSync(path.join(outDir, 'ui_dump.xml'), ui);
      }
      console.log(`      Allow box ${tapped ? 'tapped' : 'NOT found (ui_dump.xml saved)'}`);
      perm = await waitFor(async () => (await ev('Notification.permission')) === 'granted' && 'granted', 6000, 300) || await ev('Notification.permission');
    }
    check('phone: notifications allowed for the player (Chrome\'s own Allow box)', perm === 'granted', perm);
    // Old notifications of earlier runs closed, so only new ones count.
    await ev('navigator.serviceWorker.ready.then(r => r.getNotifications()).then(ns => { ns.forEach(n => n.close()); return ns.length; })').catch(() => 0);
    // The button's own code (also when permission was given before): signs the phone up.
    const turned = await ev('Promise.resolve(pushTurnOn()).then((r) => "ok " + JSON.stringify(r === undefined ? null : r), (e) => "error " + (e && e.message || e))').catch((e) => 'not run: ' + e.message);
    const on = await waitFor(async () => (await ev('fetch("/push?t=" + key).then(r => r.json()).then(j => j.count)')) > 0, 20000, 500);
    // Why, when it did not: the page's own answer, its message line and Chrome's sign-up error.
    const why = on ? '' : await ev('(async () => { let e = ""; try { const r = await navigator.serviceWorker.ready; await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: (await (await fetch("/push?t=" + key)).json()).key }); e = "subscribe worked now"; } catch (x) { e = x.name + ": " + x.message; } const m = document.querySelector("#sheet .msg, #pushMsg"); return e + " | page says: " + (m ? m.textContent : "") ; })()').catch((e) => e.message);
    check('phone: "Turn on" signed this phone up', !!on, `pushTurnOn: ${turned} | ${why} | ` + logText().split('\n').filter((l) => /push/.test(l)).join(' | '));
    const endpoint = await ev('pushSub().then(s => s && s.endpoint)');
    check('phone: the phone\'s push address is Google\'s push service', /^https:\/\/(fcm\.googleapis\.com|jmt17\.google\.com|[a-z0-9.-]*\.google(apis)?\.com)\//.test(endpoint || ''), endpoint);
    await (await new Promise((r) => r(ev('pushSheet().then(() => 1)'))));
    await sleep(400);
    const shotR = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, 'push_1_sheet_on.png'), Buffer.from(shotR.data, 'base64'));

    // ---- the sheet's test, with the player in the background (Chrome on Android
    // holds back a site's notifications while its page is in front; the open page
    // plays its own chime then, like a messaging app in the open chat)
    run(['shell', 'input', 'keyevent', 'KEYCODE_HOME']);
    await sleep(1200);
    let t0 = Date.now();
    let r = await post('/push', { action: 'test' });
    check('laptop: the test went out through Google', r.ok && r.sent === 1, JSON.stringify(r));
    let shown = await waitFor(() => chromeNotes().find((n) => /Test notification/.test(n.text)), 20000, 400);
    check('phone: the test notification shows', !!shown, JSON.stringify(chromeNotes().slice(0, 3)));
    console.log(`      test: on the phone ${Date.now() - t0} ms after sending`);

    // ---- page closed: phone on its home screen, then a REAL permission request
    run(['shell', 'input', 'keyevent', 'KEYCODE_HOME']);
    await sleep(1500);
    fs.writeFileSync(path.join(bridge, 'player_alive.txt'), 'test');
    const hookEnv = { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: path.join(work, 'hook.json'), MINI_PLAYER_WAIT_MS: '8000' };
    fs.writeFileSync(path.join(work, 'hook.json'), '{}');
    const keep = setInterval(() => { try { fs.writeFileSync(path.join(bridge, 'player_alive.txt'), 'test'); } catch {} }, 500);
    t0 = Date.now();
    const h = spawn(process.execPath, [path.join(root, 'permission_hook.js')], { env: hookEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    // Listen for the end at once: the hook gives up after 8 s, before the 25 s look
    // below ends, and a listener added later never heard it (the test hung for ever).
    const hookDone = new Promise((res) => h.on('exit', res));
    h.stdin.end(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npm run build', description: 'Build the checkout page (test)' }, session_id: 'push-demo', cwd: 'C:/demo/shop', hook_event_name: 'PermissionRequest' }));
    shown = await waitFor(() => chromeNotes().find((n) => /needs your OK/.test(n.title)), 25000, 400);
    check('phone, page closed: "Claude needs your OK" shows', !!shown && /Build the checkout page/.test(shown.text), JSON.stringify(chromeNotes().slice(0, 3)));
    console.log(`      permission: on the phone ${Date.now() - t0} ms after the request`);
    const pic = spawnSync(adb, ['exec-out', 'screencap', '-p'], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
    if (pic.stdout && pic.stdout.length > 1000) fs.writeFileSync(path.join(outDir, 'push_2_home_screen.png'), pic.stdout);
    await hookDone;
    clearInterval(keep);

    // ---- the notification channel rings (Chrome's channel for this site)
    if (shown) {
      const ch = run(['shell', 'dumpsys', 'notification', '--noredact']).stdout || '';
      const block = (ch.match(new RegExp(`NotificationChannel\\{[^}]*mId='${shown.channel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'[^}]*\\}`)) || [])[0] || '';
      const imp = +(/mImportance=(\d)/.exec(block) || [])[1];
      const snd = (/mSound=([^,]+)/.exec(block) || [])[1] || '';
      check('phone: the notification rings (channel importance high, a sound set)', imp >= 3 && snd && snd !== 'null', `channel ${shown.channel}: importance ${imp}, sound ${snd}`);
      const vib = /mVibrationEnabled=true/.test(block) || /mVibration=\[/.test(block);
      console.log(`      channel ${shown.channel}: importance ${imp}, sound ${snd}, vibration ${vib}`);
    }

    // ---- a chat finishes (page still closed)
    line({ type: 'assistant', timestamp: at(0), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build' } }] } });
    await sleep(1500);
    t0 = Date.now();
    line({ type: 'user', timestamp: at(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
    line({ type: 'assistant', timestamp: at(0), message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Checkout is faster now.' }] } });
    shown = await waitFor(() => chromeNotes().find((n) => /Claude finished/.test(n.title)), 25000, 400);
    check('phone, page closed: "Claude finished" shows', !!shown, JSON.stringify(chromeNotes().slice(0, 4)));
    console.log(`      finished: on the phone ${Date.now() - t0} ms after the chat ended`);
    check('log: every push accepted by Google', !/push \w+: sent 0/.test(logText()) && (logText().match(/push \w+: sent 1/g) || []).length >= 3, logText().split('\n').filter((l) => /push/.test(l)).join(' | '));
  } catch (e) { check('no crash', false, e.stack); }
  finally {
    // back to the page, close our test notifications, turn push off for this test copy
    try {
      run(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, 'com.android.chrome']); await sleep(2500);
      if (ev) {
        await ev('navigator.serviceWorker.ready.then(r => r.getNotifications()).then(ns => { ns.forEach(n => n.close()); return ns.length; })').catch(() => 0);
        await ev('pushSub().then(async s => { if (s) { await post("/push", { action: "unsubscribe", endpoint: s.endpoint }); await s.unsubscribe(); } return true; })').catch(() => 0);
        await ev('navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister())))').catch(() => 0);
      }
      const left = chromeNotes().filter((n) => /Claude|Test notification/.test(n.title + n.text));
      check('clean-up: no test notifications left on the phone', left.length === 0, JSON.stringify(left));
    } catch {}
    try { cdp && cdp.close(); } catch {}
    run(['reverse', '--remove', `tcp:${port}`]); run(['forward', '--remove', `tcp:${devPort}`]);
    server.kill();
    // Wait until the server has really ended (its folder stays locked until then).
    await new Promise((done) => { if (server.exitCode !== null) return done(); server.once('exit', done); setTimeout(done, 5000); });
  }
  console.log(`phone push: ${checks} checks, ${fails} failed. Pictures: ${outDir}`);
  try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  process.exit(fails ? 1 : 0);
})();
