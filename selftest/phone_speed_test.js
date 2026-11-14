// Phone speed, 10 times each, in milliseconds, on the REAL phone app over USB (adb reverse, a test
// player with made-up chats; only then does the app let DevTools look into its page):
//   A. tapping another chat in the chat list shows that chat (one tap, every time)
//   B. the same while the page's live link is dead (Android kept it looking open): still one tap
//   C. the player restarts on the computer: the page is connected and in sync again by itself
//   D. the app opened while the computer is away ("Waiting for your computer"), the computer comes
//      back: the player opens by itself
//   E. "Try now" on that screen with the computer back: one tap opens the player
//   F. the app goes to the background, things happen, the app comes back: in sync at once
// At the end the app is connected again to the person's REAL player (phone_restore.js). The phone is
// only woken, never locked.   node selftest/phone_speed_test.js [rounds]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { connect } = require('./web_visual.js');

const root = path.join(__dirname, '..');
const PKG = 'com.mirrorforclaude.remote';
const ROUNDS = Number(process.argv[2] || 10);
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
const apk = path.join(root, 'dist', (fs.readdirSync(path.join(root, 'dist')).filter((f) => /^mirror-for-claude-[\d.]+\.apk$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop() || 'none.apk'));
const run = (args, timeout = 30000) => spawnSync(adb, args, { encoding: 'utf8', timeout, windowsHide: true });
const sh = (cmd) => (run(['shell', cmd]).stdout || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0, fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); return !!ok; };
const waitFor = async (fn, ms = 15000, every = 20) => { const end = Date.now() + ms; for (;;) { let v = null; try { v = await fn(); } catch {} if (v || Date.now() > end) return v; await sleep(every); } };
const screen = () => ((() => { let x = ''; for (let i = 0; i < 3 && !/<hierarchy/.test(x); i++) x = run(['exec-out', 'uiautomator', 'dump', '/dev/tty'], 40000).stdout || ''; return x; })());
const stats = (a) => { const s = a.slice().sort((x, y) => x - y); return `median ${s[s.length >> 1]} ms, slowest ${s[s.length - 1]} ms  [${a.join(', ')}]`; };

if (!adb || !/\tdevice\b/.test(run(['devices']).stdout || '')) { console.log('SKIP  no phone connected over USB'); process.exit(0); }
require('./phone_restore.js').upright(adb);
const phoneBefore = require('./phone_restore.js').snapshot(adb);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-speed-'));
require('./cleanup.js')(work);
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(bridge, { recursive: true });
const record = (n) => path.join(projects, `C--demo${n}`, 'chat.jsonl');
for (let n = 1; n <= 3; n++) {
  fs.mkdirSync(path.dirname(record(n)), { recursive: true });
  fs.writeFileSync(record(n), JSON.stringify({ type: 'user', timestamp: new Date(Date.now() - n * 60000).toISOString(), cwd: `C:\\demo${n}`, entrypoint: 'claude-vscode', message: { role: 'user', content: `Chat number ${n} first words` } }) + '\n');
}
const say = (n, text) => fs.appendFileSync(record(n), JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text }] } }) + '\n');

const PORT = 47900 + Math.floor(Math.random() * 80);
let server = null;
// The phone's real way in is the Wi-Fi door (its door and key are kept across restarts); here it is
// opened on 127.0.0.1 and passed through the USB cable, so the app lets DevTools look in.
const env = { ...process.env, MIRROR_LAN_ADDRESSES: '127.0.0.1', MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json') };
fs.writeFileSync(path.join(work, 'settings.json'), '{}');
const startServer = async () => {
  server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--port', String(PORT), '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, env });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  await waitFor(() => /MIRROR_WEB_URL/.test(said), 15000, 30);
  return (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
};
const endServer = () => { if (!server) return; try { spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); } catch {} server = null; };

const devPort = 9300 + Math.floor(Math.random() * 600);
async function appPage(prefix, ms = 20000) {
  return waitFor(async () => {
    const pid = sh(`pidof ${PKG}`).trim(); if (!pid) return null;
    run(['forward', `tcp:${devPort}`, `localabstract:webview_devtools_remote_${pid}`]);
    const list = await new Promise((res) => http.get(`http://127.0.0.1:${devPort}/json`, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch { res([]); } }); }).on('error', () => res([])));
    const p = list.find((x) => x.url.startsWith(prefix) && x.type === 'page');
    if (!p) return null;
    const raw = await connect(p.webSocketDebuggerUrl);
    const limit = (pr, what) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error(`no answer from the phone within 10 s (${what})`)), 10000))]);
    const c = { send: (m, pa) => limit(raw.send(m, pa), m), close: () => { try { raw.close(); } catch {} } };
    const ev = async (e) => { const r = await c.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
    if (!(await ev('typeof S === "object" && !!S && typeof linkHealthy === "function"').catch(() => false))) { c.close(); return null; }
    return { cdp: c, ev };
  }, ms, 150);
}

(async () => {
  let page = null;
  try {
    const local = await startServer();
    if (!check('the test player started', !!local)) return;
    const lk = new URL(local).searchParams.get('t');
    const ask = (p, body) => new Promise((done) => { const r = http.request({ host: '127.0.0.1', port: PORT, path: `${p}?t=${lk}`, method: body ? 'POST' : 'GET', headers: body ? { 'X-Mirror-Key': lk, 'Content-Type': 'application/json' } : {} }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { try { done(JSON.parse(b)); } catch { done(null); } }); }); r.on('error', () => done(null)); r.end(body ? JSON.stringify(body) : undefined); });
    await ask('/lan', { on: true });
    const url = ((await ask('/lan')) || { urls: [] }).urls.find((u) => u.includes('127.0.0.1'));
    if (!check('the Wi-Fi door is open (on 127.0.0.1 for the cable)', !!url)) return;
    const lanPort = new URL(url).port;
    const base = `http://127.0.0.1:${lanPort}`;
    run(['reverse', `tcp:${lanPort}`, `tcp:${lanPort}`]);
    sh('input keyevent KEYCODE_WAKEUP');
    const inst = run(['install', '-r', apk], 120000);
    check(`newest app (${path.basename(apk)}) installs as an update`, /Success/.test(inst.stdout), inst.stdout + inst.stderr);
    // A clean app: it remembers the person's real player and would move to it when the test player stops.
    sh(`am force-stop ${PKG}`); sh(`pm clear ${PKG}`);
    if (Number(sh('getprop ro.build.version.sdk').trim()) >= 33) sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
    sh(`am start -W -a android.intent.action.VIEW -d "clauderemote://open?u=${encodeURIComponent(url)}" ${PKG}`);
    page = await appPage(base, 30000);
    if (!check('the app opened the test player and its page can be looked into', !!page)) return;
    const ev = (e) => page.ev(e);
    const touch = async (x, y) => { await page.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(40); await page.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    await waitFor(() => ev('S.chats.length === 3'), 8000);
    // The chat list stays open for the test (on a phone it may be folded).
    await ev('(() => { if (prefs.folded) { const b = document.getElementById("bFold"); if (b) b.click(); } if (!prefs.list) { prefs.list = true; drawChats(); } return true; })()');
    const chats = await ev('S.chats.map((c) => ({ path: c.path, cwd: c.cwd }))');
    check('three test chats on the phone', chats.length === 3, chats);
    const n = (c) => Number(/demo(\d)/.exec(c.cwd)[1]);
    const tapChat = async (c) => {
      const at = await ev(`(() => { const e = [...document.querySelectorAll('.chat[data-follow]')].find((x) => x.dataset.follow === ${JSON.stringify(c.path)}); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.left + Math.min(60, r.width / 2), r.top + r.height / 2, r.height]; })()`);
      if (!at) return { ms: -1, why: 'row not on screen' };
      const t0 = Date.now();
      await touch(at[0], at[1]);
      const ok = await waitFor(() => ev(`S.followed === ${JSON.stringify(c.path)} && document.getElementById('conv').textContent.includes('Chat number ${n(c)} first words')`), 8000, 15);
      return { ms: ok ? Date.now() - t0 : -1, at };
    };

    // Where the time goes, measured inside the phone's page: touch, click, request, answer, drawing.
    await ev(`(() => { window.__t = {}; addEventListener('touchstart', () => { window.__t = { touch: performance.now() }; }, true); addEventListener('click', () => { __t.click = performance.now(); }, true);
      const f0 = window.fetch; window.fetch = function (u, o) { const p = f0.apply(this, arguments); if (o && o.method === 'POST') { __t.sent = performance.now(); p.then(() => { __t.answered = performance.now(); }, () => {}); } return p; };
      const a0 = window.apply; window.apply = function (x) { const t = performance.now(); a0(x); if (!__t.drawn && x && x.followed !== undefined && __t.sent) { __t.drawStart = t; __t.drawn = performance.now(); } }; return typeof a0; })()`);
    const parts = async () => ev('(() => { const t = __t, r = (a, b) => (t[a] && t[b]) ? Math.round(t[b] - t[a]) : "?"; return "touch->click " + r("touch", "click") + ", click->sent " + r("click", "sent") + ", sent->answered " + r("sent", "answered") + ", answered->update " + r("answered", "drawStart") + ", drawing " + r("drawStart", "drawn") + " ms"; })()');
    // ---- A. one tap on another chat shows it
    const A = [];
    for (let i = 0; i < ROUNDS; i++) {
      const c = chats[(i + 1) % 3];
      const r = await tapChat(c);
      if (!check(`A${i + 1}. one tap on chat ${n(c)} shows it [${r.ms} ms]`, r.ms >= 0 && r.ms < 1500, r)) break;
      A.push(r.ms);
      if (i < 3) console.log(`        where the time went: ${await parts()}`);
    }
    if (A.length) console.log(`      A. chat tap -> shown: ${stats(A)}`);

    // ---- B. the same with a dead live link (closed and not yet noticed)
    const B = [];
    for (let i = 0; i < ROUNDS; i++) {
      await ev('(() => { es.close(); return true; })()');   // dead, still looks fine for up to 5.5 s
      const c = chats[i % 3];
      const r = await tapChat(c);
      if (!check(`B${i + 1}. dead live link: one tap on chat ${n(c)} still shows it [${r.ms} ms]`, r.ms >= 0 && r.ms < 1500, r)) break;
      B.push(r.ms);
      await waitFor(() => ev('linkHealthy()'), 4000, 50);
    }
    if (B.length) console.log(`      B. chat tap with a dead link -> shown: ${stats(B)}`);
    check('B. the live link came back by itself afterwards', await waitFor(() => ev('linkHealthy()'), 6000, 50));

    // ---- C. the player restarts on the computer: connected and in sync again by itself
    const C = [];
    for (let i = 0; i < ROUNDS; i++) {
      const followed = await ev('S.followed'); const c = chats.find((x) => x.path === followed) || chats[0];
      endServer();
      await waitFor(() => ev('document.getElementById("conn").classList.contains("off") || !linkHealthy()'), 8000, 50);
      await sleep(1000);
      const words = `Back after restart ${i + 1} ${Date.now()}`;
      say(n(c), words);
      const t0 = Date.now();
      await startServer();
      const ok = await waitFor(() => ev(`linkHealthy() && !document.getElementById("conn").classList.contains("off") && document.getElementById('conv').textContent.includes(${JSON.stringify(words)})`), 15000, 15);
      const ms = ok ? Date.now() - t0 : -1;
      if (!check(`C${i + 1}. player restarted: page connected and in sync by itself [${ms} ms after the player was ready]`, ms >= 0 && ms < 1500, ms)) break;
      C.push(ms);
    }
    if (C.length) console.log(`      C. player restart -> phone in sync: ${stats(C)}`);

    // ---- F. the app in the background, things happen, the app back in front
    const F = [];
    for (let i = 0; i < ROUNDS; i++) {
      sh('input keyevent KEYCODE_HOME'); await sleep(1500);
      const followed = await ev('S.followed').catch(() => ''); const c = chats.find((x) => x.path === followed) || chats[0];
      const words = `While away ${i + 1} ${Date.now()}`;
      say(n(c), words); await sleep(800);
      const t0 = Date.now();
      sh(`am start -n ${PKG}/.MainActivity`);
      const ok = await waitFor(() => ev(`document.getElementById('conv').textContent.includes(${JSON.stringify(words)}) && linkHealthy()`), 10000, 15);
      const ms = ok ? Date.now() - t0 : -1;
      if (!check(`F${i + 1}. back in front: in sync [${ms} ms after the app was opened]`, ms >= 0 && ms < 1500, ms)) break;
      F.push(ms);
    }
    if (F.length) console.log(`      F. app back in front -> in sync: ${stats(F)}`);

    // ---- D. the app opened while the computer is away; the computer comes back
    page.cdp.close(); page = null;
    const D = [];
    for (let i = 0; i < ROUNDS; i++) {
      endServer();
      sh(`am force-stop ${PKG}`); await sleep(400);
      sh(`am start -n ${PKG}/.MainActivity`);
      const waitingShown = await waitFor(() => /Waiting for your computer/.test(screen()), 25000, 300);
      if (!check(`D${i + 1}. computer away: "Waiting for your computer"`, waitingShown)) break;
      const t0 = Date.now();
      await startServer();
      const p = await appPage(base, 15000);
      const ms = p ? Date.now() - t0 : -1;
      if (p) p.cdp.close();
      if (!check(`D${i + 1}. computer back: the player opens by itself [${ms} ms after the player was ready]`, ms >= 0 && ms < 2000, ms)) break;
      D.push(ms);
    }
    if (D.length) console.log(`      D. computer back -> player open in the app: ${stats(D)} (includes ~150 ms of looking into the phone)`);

    // ---- E. "Try now": computer away (Try now says so and stays), computer back (one tap opens)
    endServer();
    sh(`am force-stop ${PKG}`); await sleep(400);
    sh(`am start -n ${PKG}/.MainActivity`);
    const tryAt = await waitFor(() => { const x = screen(); const m = /text="Try now"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(x) || /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"[^>]*text="Try now"/.exec(x); return m ? { x: (+m[1] + +m[3]) >> 1, y: (+m[2] + +m[4]) >> 1 } : null; }, 25000, 300);
    if (check('E. "Try now" on the waiting screen', !!tryAt)) {
      sh(`input tap ${tryAt.x} ${tryAt.y}`); await sleep(2500);
      check('E. computer still away: Try now keeps the calm waiting screen (no blank page, no login)', /Waiting for your computer/.test(screen()));
      const t0 = Date.now();
      await startServer();
      sh(`input tap ${tryAt.x} ${tryAt.y}`);
      const p = await appPage(base, 15000);
      const ms = p ? Date.now() - t0 : -1;
      if (p) p.cdp.close();
      check(`E. computer back: the player is open after one tap at most [${ms} ms]`, ms >= 0 && ms < 2000, ms);
    }
  } catch (e) {
    check('test ran to the end', false, e.stack);
  } finally {
    if (page) page.cdp.close();
    sh(`am force-stop ${PKG}`);
    endServer();
    run(['reverse', '--remove-all']); run(['forward', '--remove', `tcp:${devPort}`]);
    try { const back = await require('./phone_restore.js').restore(adb, phoneBefore); console.log(`${back.ok ? 'ok  ' : 'NOTE'}  afterwards: ${back.how}`); } catch (e) { console.log(`NOTE  afterwards: ${e.message}`); }
    console.log(`phone speed: ${checks} checks, ${fails} failed`);
    process.exitCode = fails ? 1 : 0;
  }
})();
