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
// ONLY=IJ runs just those parts (letters as below); every part when not set.
const ONLY = String(process.env.ONLY || '').toUpperCase();
const R = (part) => (!ONLY || ONLY.includes(part) ? ROUNDS : 0);
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
const apk = path.join(root, 'dist', (fs.readdirSync(path.join(root, 'dist')).filter((f) => /^mirror-for-claude-[\d.]+\.apk$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop() || 'none.apk'));
const run = (args, timeout = 30000) => spawnSync(adb, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sh = (cmd) => (run(['shell', cmd]).stdout || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0, fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1500) : ''}`); return !!ok; };
const waitFor = async (fn, ms = 15000, every = 20) => { const end = Date.now() + ms; for (;;) { let v = null; try { v = await fn(); } catch {} if (v || Date.now() > end) return v; await sleep(every); } };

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
// Stopping the app while a DevTools link to it ran through adb left the adb server hanging on the
// Redmi (every phone command waited for ever, 2026-11-15): the link is taken down first.
const stopApp = async () => { run(['forward', '--remove', `tcp:${devPort}`]); await sleep(300); sh(`am force-stop ${PKG}`); await sleep(400); };
// The pages the app has now (address without the key), for failure messages.
const pagesNow = () => new Promise((res) => { const pid = sh(`pidof ${PKG}`).trim(); if (!pid) return res('app not running'); run(['forward', `tcp:${devPort}`, `localabstract:webview_devtools_remote_${pid}`]); const r = http.get(`http://127.0.0.1:${devPort}/json`, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b).map((p) => `${p.type} ${p.url.replace(/t=[^&#]+/, 't=KEY').slice(0, 60)}`)); } catch { res('unreadable'); } }); }); r.on('error', (e) => res(e.message)); r.setTimeout(3000, () => { r.destroy(); res('no answer'); }); });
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

// The app's "Waiting for your computer" screen is a page too (no address of the player): read and
// tapped through the same DevTools link. uiautomator dumps were used before and wedged adb on the
// Redmi again and again (every phone command hung until adb was restarted, 2026-11-15).
async function waitingPage(ms = 25000) {
  return waitFor(async () => {
    const pid = sh(`pidof ${PKG}`).trim(); if (!pid) return null;
    run(['forward', `tcp:${devPort}`, `localabstract:webview_devtools_remote_${pid}`]);
    // At most 4 s per look: a request left hanging used to take the whole wait (D2 once, no detail).
    const list = await new Promise((res) => { const q = http.get(`http://127.0.0.1:${devPort}/json`, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch { res([]); } }); }).on('error', () => res([])); q.setTimeout(4000, () => { q.destroy(); res([]); }); });
    waitingPage.last = { pid, pages: list.map((x) => `${x.type} ${String(x.url).replace(/t=[^&#]+/, 't=KEY').slice(0, 90)}`) };
    for (const p of list.filter((x) => x.type === 'page' && !/^https?:/.test(x.url))) {
      const raw = await connect(p.webSocketDebuggerUrl).catch(() => null); if (!raw) continue;
      const c = { send: (m, pa) => Promise.race([raw.send(m, pa), new Promise((_, rej) => setTimeout(() => rej(new Error('no answer')), 5000))]), close: () => { try { raw.close(); } catch {} } };
      const ev = async (e) => { const r = await c.send('Runtime.evaluate', { expression: e, returnByValue: true }); return r.result && r.result.value; };
      if (await ev('/Waiting for your computer/.test(document.body.innerText)').catch(() => false)) {
        const tap = async (sel) => { const at = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`); if (!at) return false; await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at[0], y: at[1] }] }); await sleep(40); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return true; };
        return { cdp: c, ev, tap };
      }
      c.close();
    }
    return null;
  }, ms, 250);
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
    await require('./phone_restore.js').reverseLink(adb, lanPort);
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
    for (let i = 0; i < R('A'); i++) {
      const c = chats[(i + 1) % 3];
      const r = await tapChat(c);
      if (!check(`A${i + 1}. one tap on chat ${n(c)} shows it [${r.ms} ms]`, r.ms >= 0 && r.ms < 1500, r)) break;
      A.push(r.ms);
      if (i < 3) console.log(`        where the time went: ${await parts()}`);
    }
    if (A.length) console.log(`      A. chat tap -> shown: ${stats(A)}`);

    // ---- B. the same with a dead live link (closed and not yet noticed)
    const B = [];
    for (let i = 0; i < R('B'); i++) {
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
    const C = [], Cboot = [], Cphone = [];
    for (let i = 0; i < R('C'); i++) {
      const followed = await ev('S.followed'); const c = chats.find((x) => x.path === followed) || chats[0];
      // Tunnel down first, then the player (a hard stop with live tunnel links hung adb); back together.
      run(['reverse', '--remove', 'tcp:' + lanPort]); await sleep(200);
      endServer();
      await waitFor(() => ev('document.getElementById("conn").classList.contains("off") || !linkHealthy()'), 8000, 50);
      await sleep(1000);
      const words = `Back after restart ${i + 1} ${Date.now()}`;
      say(n(c), words);
      const t0 = Date.now();
      run(['reverse', 'tcp:' + lanPort, 'tcp:' + lanPort]);   // before the player is back: nothing to prove yet (a probe here waited ~150 s)
      await startServer();
      const tReady = Date.now();
      const ok = await waitFor(() => ev(`linkHealthy() && !document.getElementById("conn").classList.contains("off") && document.getElementById('conv').textContent.includes(${JSON.stringify(words)})`), 15000, 15);
      const ms = ok ? Date.now() - t0 : -1;
      // The two parts apart: the computer starting the player, and the phone after that.
      if (ok) { Cboot.push(tReady - t0); Cphone.push(Date.now() - tReady); }
      // On a failure: which pages the app shows now, and what the old page says (if it answers).
      const why = ok ? '' : JSON.stringify({ pages: await pagesNow(), page: await ev(`JSON.stringify({ healthy: linkHealthy(), es: es && es.readyState, off: document.getElementById("conn").classList.contains("off"), has: document.getElementById('conv').textContent.includes(${JSON.stringify(words)}) })`).catch((e) => e.message), server: !!server });
      if (!check(`C${i + 1}. player restarted: page connected and in sync by itself [${ms} ms after the player was ready]`, ms >= 0 && ms < 1500, why || ms)) break;
      C.push(ms);
    }
    if (C.length) console.log(`      C. player restart -> phone in sync: ${stats(C)}`);
    if (Cboot.length) console.log(`         of that, the computer starting the player: ${stats(Cboot)}\n         and the phone after the player was ready: ${stats(Cphone)}`);

    // ---- F. the app in the background, things happen, the app back in front
    const F = [];
    for (let i = 0; i < R('F'); i++) {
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

    // A stand-in VS Code add-on in the test bridge: alive, takes each request and answers it.
    const alive = path.join(bridge, 'alive.4242.json');
    const asked = [];
    const addon = setInterval(() => {
      try { fs.writeFileSync(alive, JSON.stringify({ version: 'test', time: Date.now(), platform: 'win32' })); } catch {}
      const f = path.join(bridge, 'request.json');
      try { const r = JSON.parse(fs.readFileSync(f, 'utf8')); fs.unlinkSync(f); asked.push({ ...r, at: Date.now() }); fs.writeFileSync(path.join(bridge, 'ack.json'), JSON.stringify({ id: r.id, ok: true })); } catch {}
    }, 10);
    await waitFor(() => ev('S.canSend === true'), 5000, 30);
    // Where the element is, read until it stays put (2026-11-15: the phone's keyboard opened just after
    // + and moved Send up; the tap landed on its old place and nothing was sent). A person sees it move.
    const tapEl = async (sel) => { const where = () => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2), innerHeight] : null; })()`); let at = await where(); for (let i = 0; i < 10 && at; i++) { await sleep(60); const again = await where(); if (again && again.join() === at.join()) break; at = again; } if (!at) return false;
      // The tap must REACH the button: the phone's keyboard can still move it after it looked still
      // (2026-11-16: J2b, no click on Send in the page's log). Checked by a one-time click listener;
      // tapped again (measured afresh) only when it missed, so nothing is ever sent twice.
      for (let k = 0; k < 3; k++) {
        await ev(`(() => { window.__tapHit = false; const e = document.querySelector(${JSON.stringify(sel)}); if (e) e.addEventListener('click', () => { window.__tapHit = true; window.__tapAt = performance.now(); }, { once: true, capture: true }); return true; })()`);
        await touch(at[0], at[1]);
        if (await waitFor(() => ev('window.__tapHit === true'), 400, 20)) return true;
        await sleep(150); at = await where(); if (!at) return false;
      }
      return false; };
    const follow = async (c) => { if (await ev(`S.followed === ${JSON.stringify(c.path)}`)) return; await tapChat(c); };

    // ---- G. live sync: a new line in the followed chat's record shows on the phone
    const G = [];
    for (let i = 0; i < R('G'); i++) {
      const c = chats[i % 3]; await follow(c);
      const words = `Live line ${i + 1} ${Date.now()}`;
      const t0 = Date.now(); say(n(c), words);
      const ok = await waitFor(() => ev(`document.getElementById('conv').textContent.includes(${JSON.stringify(words)})`), 8000, 10);
      const ms = ok ? Date.now() - t0 : -1;
      if (!check(`G${i + 1}. new line in the followed chat shows on the phone [${ms} ms]`, ms >= 0 && ms < 800, ms)) break;
      G.push(ms);
    }
    if (G.length) console.log(`      G. record line -> on the phone: ${stats(G)}`);

    // ---- H. another chat (not followed) starts working: its row in the list changes
    const H = [];
    for (let i = 0; i < R('H'); i++) {
      const me = chats[i % 3]; const other = chats[(i + 1) % 3]; await follow(me);
      const t0 = Date.now();
      fs.appendFileSync(record(n(other)), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: `Other chat ${i + 1}` } }) + '\n');
      const ok = await waitFor(() => ev(`(S.chats.find((x) => x.path === ${JSON.stringify(other.path)}) || {}).state === 'working' && !!document.querySelector('.chat[data-follow="' + CSS.escape(${JSON.stringify(other.path)}) + '"] .st-working')`), 8000, 10);
      const ms = ok ? Date.now() - t0 : -1;
      if (!check(`H${i + 1}. another chat starts working: its row shows it [${ms} ms]`, ms >= 0 && ms < 1000, ms)) break;
      H.push(ms);
      say(n(other), `Answer ${i + 1}`);
    }
    if (H.length) console.log(`      H. other chat changes -> row on the phone: ${stats(H)}`);

    // ---- I. typing a message and tapping Send: it reaches VS Code (the add-on) for that chat's folder
    const I = [];
    // What the page did on a failed send: the clicks and requests it made, its box and its message.
    await ev(`(() => { window.__log = []; const f0 = window.fetch; window.fetch = function (u, o) { __log.push("fetch " + String(u).split("?")[0]); return f0.apply(this, arguments); }; addEventListener("click", (e) => __log.push("click " + (e.target.id || e.target.tagName)), true); return 1; })()`);
    const what = () => ev(`JSON.stringify({ toast: document.getElementById("toast").textContent, fresh: !!S.fresh, canSend: S.canSend, waitingNew: typeof freshWait !== "undefined" && !!freshWait, log: __log.slice(-8), value: document.getElementById("msg").value, toast: document.getElementById("toast").textContent, sendHidden: document.getElementById("bSend").hidden, disabled: document.getElementById("bSend").disabled })`).catch((e) => e.message);
    for (let i = 0; i < R('I'); i++) {
      const c = chats[i % 3]; await follow(c);
      const text = `Phone message ${i + 1} ${Date.now()}`;
      // Even rounds: typed (an input event, as from the keyboard). Odd rounds: put in the box by the
      // page itself (prompt library, voice, a saved draft: no input event); Send must show either way.
      await ev(`(() => { const b = document.getElementById('msg'); b.value = ${JSON.stringify(text)}; if (${i % 2 === 0}) b.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      await sleep(30);
      const t0 = Date.now(); await tapEl('#bSend');
      const got = await waitFor(() => asked.find((r) => r.text === text), 8000, 10);
      const cleared = await waitFor(() => ev(`document.getElementById('msg').value === ''`), 3000, 10);
      const ms = got && cleared ? Date.now() - t0 : -1;
      if (!check(`I${i + 1}. Send: the message reached VS Code for chat ${n(c)}'s folder, box emptied [${ms} ms]`, ms >= 0 && ms < 1000 && got.cwd === c.cwd && got.submit === true && !got.newChat, { ms, got, page: ms < 0 ? await what() : '' })) break;
      I.push(ms);
    }
    if (I.length) console.log(`      I. Send tapped -> in VS Code, box empty: ${stats(I)}`);

    // ---- J. + New chat: the phone shows the empty new chat at once; the first message opens it in
    // VS Code with that text; the new chat's record appears and the phone follows it by itself.
    const J1 = [], J2 = [], J3 = [];
    // The test player's own notes on following and new chats (its log), for a failed round.
    const serverLog = () => { try { return fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8').split(/\r?\n/).filter((l) => /new chat|following/.test(l)).slice(-6).map((l) => l.slice(11, 23) + l.slice(29)).join(' | '); } catch { return ''; } };
    for (let i = 0; i < R('J'); i++) {
      const c = chats[i % 3]; await follow(c);
      // Two times: tap -> drawn as the page sees it (the button's own speed, limit 300 ms), and the
      // whole test step, which also counts sending the touch over USB and the test's round trips to
      // the phone (455 ms once, 2026-11-16, page part unknown then). The page watches every frame.
      const isShown = `!!S.fresh && S.followed === '' && document.getElementById('topName').textContent === t('New chat') && !!document.querySelector('#conv .fresh') && document.getElementById('sendTo').textContent.includes('demo${n(c)}')`;
      await ev(`(() => { window.__tapAt = 0; window.__drawnMs = -1; const look = () => { if (window.__tapAt && (${isShown})) { window.__drawnMs = Math.round(performance.now() - window.__tapAt); return; } requestAnimationFrame(look); }; requestAnimationFrame(look); return true; })()`);
      let t0 = Date.now(); await tapEl('#bNew');
      const shown = await waitFor(() => ev(`window.__drawnMs >= 0`), 5000, 5);
      const ms1 = shown ? await ev('window.__drawnMs') : -1;
      const whole = shown ? Date.now() - t0 : -1;
      if (!check(`J${i + 1}a. + New chat: empty new chat of demo${n(c)} on the phone [${ms1} ms from the tap; ${whole} ms with the USB touch]`, ms1 >= 0 && ms1 < 300 && whole < 1000, { ms1, whole })) break;
      const text = `New chat words ${i + 1} ${Date.now()}`;
      await ev(`(() => { const b = document.getElementById('msg'); b.value = ${JSON.stringify(text)}; b.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
      t0 = Date.now(); await tapEl('#bSend');
      const got = await waitFor(() => asked.find((r) => r.text === text), 8000, 10);
      const ms2 = got ? Date.now() - t0 : -1;
      if (!check(`J${i + 1}b. first message: VS Code asked to open a new chat in demo${n(c)} with it [${ms2} ms]`, ms2 >= 0 && ms2 < 1000 && got.newChat === true && got.submit === true && got.cwd === c.cwd, { ms2, got, log: ms2 < 0 || !got.newChat ? serverLog() : "", page: ms2 < 0 ? await what() : "", fresh: ms2 < 0 ? await ev("JSON.stringify({ fresh: S.fresh, followed: S.followed, hold: typeof freshHold !== \"undefined\" && freshHold })").catch((e) => e.message) : "" })) break;
      // What Claude does when that new chat starts: a new record in the project's folder.
      const born = path.join(path.dirname(record(n(c))), `new-${i + 1}.jsonl`);
      t0 = Date.now();
      fs.writeFileSync(born, JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: c.cwd, entrypoint: 'claude-vscode', message: { role: 'user', content: text } }) + '\n');
      const ok = await waitFor(() => ev(`S.followed === ${JSON.stringify(born)} && !S.fresh && document.getElementById('conv').textContent.includes(${JSON.stringify(text)}) && !!document.querySelector('.chat.mine[data-follow="' + CSS.escape(${JSON.stringify(born)}) + '"]')`), 8000, 10);
      const ms3 = ok ? Date.now() - t0 : -1;
      if (!check(`J${i + 1}c. the new chat appeared: the phone follows it by itself [${ms3} ms]`, ms3 >= 0 && ms3 < 1000, ms3)) break;
      J1.push(ms1); J2.push(ms2); J3.push(ms3);
      fs.unlinkSync(born);
      await waitFor(() => ev(`!S.chats.some((x) => x.path === ${JSON.stringify(born)})`), 5000, 30);
    }
    if (J1.length) console.log(`      J. + tapped -> new chat shown: ${stats(J1)}\n      J. first message -> VS Code asked: ${stats(J2)}\n      J. new record -> followed: ${stats(J3)}`);
    // Tapping + and then another chat: back to that chat, nothing sent anywhere.
    {
      const before = asked.length; await tapEl('#bNew'); await waitFor(() => ev('!!S.fresh'), 3000, 10);
      const r = await tapChat(chats[1]);
      check(`J. + then a chat tapped: that chat again, the empty new chat gone, nothing sent [${r.ms} ms]`, r.ms >= 0 && !(await ev('!!S.fresh')) && asked.length === before, r);
    }

    // ---- K. the phone's Wi-Fi drops and comes back (the app hears the network change): in sync
    // again. The cable keeps the test link up, so this checks the app's own reaction (no blank page,
    // no lost link, no reload loop). Wi-Fi is always switched on again, however the test ends.
    // `settings get global wifi_on` (1 / 0): `dumpsys wifi | grep -m1` broke its pipe and left adb hanging on the Redmi (2026-11-15).
    const wifiOn = () => sh('settings get global wifi_on').trim() === '1';
    const wifiWasOn = wifiOn();
    if (wifiWasOn && R('K')) {
      const back = () => sh('svc wifi enable'); process.on('exit', back);
      const K = [];
      for (let i = 0; i < R('K'); i++) {
        const c = chats[i % 3]; await follow(c).catch(() => {});
        sh('svc wifi disable'); await sleep(1500);
        const words = `After Wi-Fi ${i + 1} ${Date.now()}`;
        say(n(c), words);
        sh('svc wifi enable');
        const t0 = Date.now();
        // The page may be reloaded by the app; look into it again if needed.
        let ok = false;
        const end = Date.now() + 10000;
        while (!ok && Date.now() < end) {
          try { ok = await ev(`document.getElementById('conv').textContent.includes(${JSON.stringify(words)}) && linkHealthy()`); } catch { try { page.cdp.close(); } catch {} page = await appPage(base, 3000); }
          if (!ok) await sleep(15);
        }
        const ms = ok ? Date.now() - t0 : -1;
        const why = ok ? '' : await (page ? ev(`JSON.stringify({ url: location.href.replace(/t=[^&]+/, 't=KEY'), linkHealthy: linkHealthy(), es: es && es.readyState, beatAgo: Date.now() - lastBeat, off: document.getElementById('conn').classList.contains('off'), has: document.getElementById('conv').textContent.includes(${JSON.stringify(words)}), followed: S && S.followed })`).catch((e) => 'page: ' + e.message) : 'page could not be looked into');
        if (!check(`K${i + 1}. Wi-Fi off and on again: in sync [${ms} ms after Wi-Fi was switched on]`, ms >= 0 && ms < 1500, why || ms)) break;
        K.push(ms);
        await waitFor(() => wifiOn(), 8000, 200);
      }
      if (K.length) console.log(`      K. Wi-Fi back -> in sync: ${stats(K)}`);
      back();
    } else console.log('NOTE  K skipped: the phone\'s Wi-Fi was off');
    clearInterval(addon); try { fs.unlinkSync(alive); } catch {}

    // ---- D. the app opened while the computer is away; the computer comes back
    if (page) page.cdp.close(); page = null;
    // Away = nothing answers: the player stopped AND the cable tunnel taken down. With only the
    // player stopped, the waiting app knocked on the tunnel every 0.4 s and the adb server hung after
    // a few seconds (2026-11-15); a real phone uses Wi-Fi, where the knock is simply refused.
    const step = (what) => { if (!process.env.DEBUG_AWAY) return; const t = Date.now(); const r = run(['shell', 'echo ok'], 6000); console.log('      step ' + what + ': adb ' + (r.error ? 'HUNG' : 'ok') + ' ' + (Date.now() - t) + ' ms'); };
    const away = async () => { step('before'); run(['reverse', '--remove', 'tcp:' + lanPort]); step('tunnel removed'); await sleep(300); endServer(); step('player stopped'); run(['forward', '--remove', `tcp:${devPort}`]); step('forward removed'); await sleep(300); sh(`am force-stop ${PKG}`); step('app stopped'); await sleep(400); };
    const back = async () => { run(['reverse', 'tcp:' + lanPort, 'tcp:' + lanPort]); await startServer(); };
    const D = [], Dboot = [], Dphone = [];
    for (let i = 0; i < R('D'); i++) {
      await away();
      sh(`am start -n ${PKG}/.MainActivity`);
      waitingPage.last = null;
      const w = await waitingPage(25000); if (w) w.cdp.close();
      const seen = w ? '' : { app: waitingPage.last, screen: (sh('dumpsys activity activities | grep -m1 -i "mResumedActivity\\|topResumedActivity"') || '').trim().slice(0, 160) };
      if (!check(`D${i + 1}. computer away: "Waiting for your computer"`, !!w, seen)) break;
      const t0 = Date.now();
      await back();
      const tReady = Date.now();
      const p = await appPage(base, 15000);
      const ms = p ? Date.now() - t0 : -1;
      if (p) { p.cdp.close(); Dboot.push(tReady - t0); Dphone.push(Date.now() - tReady); }
      if (!check(`D${i + 1}. computer back: the player opens by itself [${ms} ms after the player was ready]`, ms >= 0 && ms < 2000, ms)) break;
      D.push(ms);
    }
    if (D.length) console.log(`      D. computer back -> player open in the app: ${stats(D)} (includes ~150 ms of looking into the phone)`);
    if (Dboot.length) console.log(`         of that, the computer starting the player: ${stats(Dboot)}\n         and the phone after the player was ready: ${stats(Dphone)}`);

    // ---- E. "Try now": computer away (Try now says so and stays), computer back (one tap opens)
    if (R('E')) {
    await away();
    sh(`am start -n ${PKG}/.MainActivity`);
    let w = await waitingPage(25000);
    if (check('E. "Try now" on the waiting screen', !!w && await w.ev('!!document.getElementById("trynow")'))) {
      await w.tap('#trynow'); await sleep(2500); w.cdp.close();
      w = await waitingPage(4000);
      check('E. computer still away: Try now keeps the calm waiting screen (no blank page, no login)', !!w);
      const t0 = Date.now();
      await back();
      if (w) { await w.tap('#trynow').catch(() => {}); w.cdp.close(); }
      const p = await appPage(base, 15000);
      const ms = p ? Date.now() - t0 : -1;
      if (p) p.cdp.close();
      check(`E. computer back: the player is open after one tap at most [${ms} ms]`, ms >= 0 && ms < 2000, ms);
    }
    }
  } catch (e) {
    check('test ran to the end', false, e.stack);
  } finally {
    if (page) page.cdp.close();
    // Tunnel down BEFORE the player stops (the other order hung adb), Wi-Fi on whatever happened.
    run(['reverse', '--remove-all']); run(['forward', '--remove', `tcp:${devPort}`]);
    sh('svc wifi enable');
    sh(`am force-stop ${PKG}`);
    endServer();
    try { const back = await require('./phone_restore.js').restore(adb, phoneBefore); console.log(`${back.ok ? 'ok  ' : 'NOTE'}  afterwards: ${back.how}`); } catch (e) { console.log(`NOTE  afterwards: ${e.message}`); }
    console.log(`phone speed: ${checks} checks, ${fails} failed`);
    // Ended for sure: a timer left by a part that stopped early (the stand-in add-on) kept the
    // test running for ever and a second run then fought it over the phone (2026-11-15).
    process.exit(fails ? 1 : 0);
  }
})();
