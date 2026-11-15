// The Mirror for Claude APK on a REAL Android phone over USB. A test player
// (mirror_web.js with made-up chats and its own bridge) is reached by the
// phone through `adb reverse` (127.0.0.1 only, nothing opened to the Wi-Fi),
// through a small relay on this computer that the test can cut, like a lost
// connection. Checks, with real taps on the phone:
//   the player serves the APK; first-run screen; a typed link that is not a
//   player link, one with an old key and one to a computer that is off, each
//   with its plain-words message; the right link and Connect; Xiaomi's
//   no permission popup of its own; the player page in the app; the service and
//   its status line; each alert (needs your OK, question, finished, stopped)
//   as a real phone notification, gone once answered, also with the app in
//   the background; reconnecting after the connection drops; starting again
//   after an update; following a new address; Chrome's "Open app" bar.
//   node selftest/apk_phone_test.js [apk]
// Needs: adb, a phone with USB debugging on, awake and unlocked (the test
// never locks it or turns the screen off). Reads only THIS app's notifications.
// Leaves the app installed with no link kept, and Xiaomi's Autostart switch on
// for it (the app needs it after a phone restart).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const PKG = 'com.mirrorforclaude.remote';
const apk = path.resolve(process.argv[2] || path.join(root, 'dist', (fs.readdirSync(path.join(root, 'dist')).filter((f) => /^mirror-for-claude-[\d.]+\.apk$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop() || 'claude-remote.apk'))   /* the newest build, as the player serves */);
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const phoneBefore = require('./phone_restore.js').snapshot(adb);   // MIUI switches, put back at the end
const run = (args, timeout = 30000) => spawnSync(adb, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sh = (cmd) => (run(['shell', cmd]).stdout || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 500) : ''}`); return !!ok; };
const note = (s) => console.log('      ' + s);
const waitFor = async (fn, ms, step = 150) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(step); } };

// Only this app's notifications: { id, title, text } from `dumpsys notification`.
function notes() {
  const out = sh('dumpsys notification --noredact');
  // A read the phone did not answer (adb slow or lost) is counted, so an empty list from a failed
  // read is not mistaken for "no notifications" (2026-11-15: 'drop' failed twice with []).
  if (!/NotificationRecord|Notification List|mNotificationList/i.test(out)) notes.failedReads = (notes.failedReads || 0) + 1;
  const list = [];
  for (const block of out.split(/\n\s*NotificationRecord\(/).slice(1)) {
    if (!block.includes(`pkg=${PKG}`)) continue;
    const id = (/ id=(-?\d+)/.exec(block) || [])[1];
    const title = (/android\.title=(?:String|SpannableString) \(([^\n]*)\)/.exec(block) || [])[1] || '';
    const text = (/android\.text=(?:String|SpannableString) \(([^\n]*)\)/.exec(block) || [])[1] || '';
    list.push({ id: Number(id), title, text });
  }
  return list;
}
const noteWith = (re) => notes().find((n) => re.test(n.title + ' | ' + n.text));
// MIUI's screen reader sometimes answers with a Java error instead of the screen: read again.
const screen = () => ((() => { let x = ''; for (let i = 0; i < 6 && !/<hierarchy/.test(x); i++) x = run(['exec-out', 'uiautomator', 'dump', '/dev/tty'], 40000).stdout || ''; return x; })()).replace(/&#10;/g, '\n').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const front = () => (/mResumedActivity: ActivityRecord\{\S+ \S+ ([^/\s]+)/.exec(sh('dumpsys activity activities | grep mResumedActivity')) || [])[1] || '';
const resumed = () => front() === PKG;
const serviceUp = () => /isForeground=true/.test(sh(`dumpsys activity services ${PKG}/.AlertService`));
const nodes = (xml) => [...xml.matchAll(/<node [^>]*>/g)].map((m) => { const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m[0]) || [0, 0, 0, 0, 0]; return { raw: m[0], text: (/ text="([^"]*)"/.exec(m[0]) || [])[1] || '', x1: +b[1], y1: +b[2], x2: +b[3], y2: +b[4], x: (+b[1] + +b[3]) >> 1, y: (+b[2] + +b[4]) >> 1 }; });
const find = (xml, re) => nodes(xml).find((n) => re.test(n.raw));
const tap = (n) => sh(`input tap ${n.x} ${n.y}`);
const hasText = (xml, s) => xml.includes(s);

// PNG -> { w, h, px(x, y) -> [r, g, b] } (8-bit RGB / RGBA, not interlaced: screencap and Chrome both write that).
function decodePng(buf) {
  const zlib = require('zlib');
  const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20); const type = buf[25];
  const bpp = type === 6 ? 4 : 3; const idat = [];
  for (let o = 8; o < buf.length;) { const len = buf.readUInt32BE(o); const t = buf.toString('latin1', o + 4, o + 8); if (t === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + len)); o += 12 + len; }
  const raw = zlib.inflateSync(Buffer.concat(idat)); const stride = w * bpp; const out = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const src = y * (stride + 1) + 1; const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[dst + x - bpp] : 0; const b = y ? out[dst - stride + x] : 0; const c = x >= bpp && y ? out[dst - stride + x - bpp] : 0;
      const v = raw[src + x];
      const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c);
      out[dst + x] = (f === 0 ? v : f === 1 ? v + a : f === 2 ? v + b : f === 3 ? v + ((a + b) >> 1) : v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
    }
  }
  return { w, h, px: (x, y) => { const o = y * stride + x * bpp; return [out[o], out[o + 1], out[o + 2]]; } };
}

// The page's size and where its clock texts are (12 / 24-hour follows each
// browser's own language, so those boxes are left out of the comparison).
const CLOCKS = `(() => { const dpr = devicePixelRatio; const boxes = [];
  for (const e of document.querySelectorAll('body *')) { if (e.children.length) continue; if (!/^\\s*\\d{1,2}:\\d{2}(\\s?[ap]\\.?m\\.?)?\\s*$/i.test(e.textContent)) continue;
    const r = e.getBoundingClientRect(); if (r.width) boxes.push([Math.floor(r.left * dpr) - 4, Math.floor(r.top * dpr) - 4, Math.ceil(r.right * dpr) + 4, Math.ceil(r.bottom * dpr) + 4]); }
  return { w: Math.round(innerWidth * dpr), h: Math.round(innerHeight * dpr), dpr, boxes }; })()`;

// A picture of the page once it holds still: the clock and the spinner may still
// move, so "still" = two pictures in a row with the message box area unchanged,
// or the fifth try. (A picture 1.5 s after opening caught the page mid-way.)
async function stillShot(cdp) {
  let last = null;
  for (let i = 0; i < 5; i++) {
    await sleep(700);
    const png = Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
    if (last) { const a = decodePng(last); const b = decodePng(png); let same = true; for (let y = a.h - 400; y < a.h && same; y += 3) for (let x = 0; x < a.w; x += 3) { if (a.px(x, y).join() !== b.px(x, y).join()) { same = false; break; } } if (same) return png; }
    last = png;
  }
  return last;
}

// ---------------------------------------------------------------- made-up chats
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-phone-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
const dir = path.join(projects, 'C--demo-site');
fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(bridge, 'failed'), { recursive: true });
fs.writeFileSync(path.join(work, 'settings.json'), '{}');
const at = (m) => new Date(Date.now() - m * 60000).toISOString();
const U = (text, m) => ({ type: 'user', timestamp: at(m), cwd: 'C:\\demo\\site', entrypoint: 'claude-vscode', permissionMode: 'auto', message: { role: 'user', content: text } });
const A = (m, stop, content) => ({ type: 'assistant', timestamp: at(m), message: { model: 'claude-opus-5-5', stop_reason: stop, content } });
const rec = (id) => path.join(dir, id + '.jsonl');
const write = (id, lines) => fs.writeFileSync(rec(id), lines.map((x) => JSON.stringify(x)).join('\n') + '\n');
const add = (id, line) => fs.appendFileSync(rec(id), JSON.stringify(line) + '\n');
const busy = (id, title) => write(id, [U(title, 1), A(0.5, 'tool_use', [{ type: 'tool_use', id: 't-' + id, name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }])]);
busy('alpha', 'Make the phone app ring');
busy('beta', 'Translate the settings page');

const env = { ...process.env, MIRROR_TEST_QUIET: '1', MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MIRROR_DOWNLOADS: path.join(work, 'dl') };
const hookEnv = { ...env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_WAIT_MS: '60000' };
const runHook = (file, input) => new Promise((resolve) => { const h = spawn(process.execPath, [path.join(root, file)], { env: hookEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let out = ''; h.stdout.on('data', (d) => { out += d; }); h.on('exit', () => resolve(out)); h.stdin.end(JSON.stringify(input)); });
const request = (port, p, opts = {}) => new Promise((resolve) => { const r = http.request({ host: '127.0.0.1', port, path: p, method: opts.method || 'GET', headers: opts.headers || {} }, (res) => { const parts = []; res.on('data', (d) => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) })); }); r.on('error', (e) => resolve({ status: 0, body: Buffer.from(String(e)) })); r.end(opts.body ? JSON.stringify(opts.body) : undefined); });

// A relay the phone goes through: it can be cut and put back like a dropped connection.
// cut() is a SILENT drop, like Wi-Fi going away: the port stays open, nothing more is passed on and
// new calls get no answer, so the app must notice the silence itself (10 s read limit). Closing the
// port instead froze adb on Windows for ~60 s right at the cut (2026-11-16, measured with a plain
// "adb shell echo"), and the test could not read the phone at all.
function relay(target) {
  const socks = new Set(); const ups = new Set(); let srv = null; let port = 0; let dead = false;
  const make = () => http.createServer((req, res) => {
    if (dead) return;   // no answer while the "Wi-Fi" is gone
    const up = http.request({ host: '127.0.0.1', port: target, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${target}` } }, (r) => { if (dead) return; res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    ups.add(up); up.on('close', () => ups.delete(up));
    up.on('error', () => { if (!dead) { try { res.destroy(); } catch {} } });
    req.pipe(up);
  }).on('connection', (s) => { socks.add(s); s.on('close', () => socks.delete(s)); s.on('error', () => {}); });
  return {
    async open() {
      if (srv) { dead = false; for (const s of socks) { try { s.destroy(); } catch {} } socks.clear(); return port; }   // back: the silent links go, new calls are passed on
      srv = make(); await new Promise((r) => srv.listen(port, '127.0.0.1', r)); port = srv.address().port; return port;
    },
    cut() { dead = true; for (const u of ups) { try { u.destroy(); } catch {} } ups.clear(); },
    close() { dead = true; if (srv) srv.close(); for (const s of socks) { try { s.destroy(); } catch {} } socks.clear(); },
    get port() { return port; },
  };
}

(async () => {
  if (!/\tdevice\b/.test(run(['devices']).stdout || '')) { console.log('SKIP  no phone connected over USB'); return; }
  if (!fs.existsSync(apk)) { console.log(`FAIL  no APK at ${apk} (node android/build_apk.js)`); process.exitCode = 1; return; }
  const awake = /mWakefulness=Awake/.test(sh('dumpsys power | grep mWakefulness')) && !/isKeyguardShowing=true|mDreamingLockscreen=true/.test(sh('dumpsys window | grep -E "isKeyguardShowing|mDreamingLockscreen"'));
  if (!awake) { console.log('SKIP  the phone is asleep or locked; unlock it and run again (the test never unlocks it)'); return; }
  const xiaomi = /xiaomi|redmi|poco/i.test(sh('getprop ro.product.manufacturer') + sh('getprop ro.product.brand'));
  note(`phone: Android ${sh('getprop ro.build.version.release').trim()}, ${sh('getprop ro.product.model').trim()}${xiaomi ? ' (MIUI)' : ''}`);

  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  let fake = null; let fakePort = 0; let port = 0; let rl = null; let cdp = null; const devPort = 9300 + Math.floor(Math.random() * 600);
  try {
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
    const direct = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
    check('test player started', !!direct, said);
    port = Number(new URL(direct).port); const key = new URL(direct).searchParams.get('t');
    rl = relay(port); await rl.open();
    const url = `http://127.0.0.1:${rl.port}/?t=${key}`;   // what the phone uses
    await require('./phone_restore.js').reverseLink(adb, rl.port);

    // ---- the player hands out the app
    let r = await request(port, `/mirror-for-claude.apk?t=${key}`);
    check('player: serves the APK behind its key', r.status === 200 && r.body.length === fs.statSync(apk).size && /android\.package-archive/.test(r.headers['content-type']), `${r.status} ${r.body.length}`);
    r = await request(port, `/mirror-for-claude.apk?t=${'0'.repeat(36)}`);
    check('player: no APK without the key', r.status === 403, r.status);

    // ---- fresh install, first run
    const inst = run(['install', '-r', apk], 120000);
    check('APK installs on the phone', /Success/.test(inst.stdout), inst.stdout + inst.stderr);
    sh(`pm clear ${PKG}`);
    sh(`dumpsys deviceidle whitelist +${PKG}`);   // the one-time battery question is Android's own; skipped here
    if (Number(sh('getprop ro.build.version.sdk').trim()) >= 33) sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
    sh(`am start -W -n ${PKG}/.MainActivity`);
    await sleep(1500);
    let xml = screen();
    check('first run: the app opens in front', resumed(), front());
    check('first run: one screen with the two steps, Paste and Connect', hasText(xml, 'text="Mirror for Claude"') && hasText(xml, 'Paste copied link') && hasText(xml, 'Scan the QR code') && find(xml, /text="Connect( with the copied link)?"/), xml.slice(0, 400));

    const typeAndConnect = async (link, again = true) => {
      // A player link on the phone's clipboard adds a box at the top, which pushes the link
      // box and Connect below the visible part: scrolled into view first (2026-11-13).
      // Swipes inside the screen as it is now (the phone may be upright or sideways).
      const seen = async (re) => { let x = screen(); for (let i = 0; i < 4 && !find(x, re); i++) { let w = 0, h = 0; for (const b of x.matchAll(/bounds="\[\d+,\d+\]\[(\d+),(\d+)\]"/g)) { w = Math.max(w, +b[1]); h = Math.max(h, +b[2]); } if (!w || !h) { w = 1080; h = 2340; } sh(`input swipe ${w >> 1} ${Math.round(h * 0.8)} ${w >> 1} ${Math.round(h * 0.3)} 300`); await sleep(500); x = screen(); } return x; };
      xml = await seen(/class="android\.widget\.EditText"/);
      const box = find(xml, /class="android\.widget\.EditText"/);
      tap(box); await sleep(300);
      sh('input keyevent KEYCODE_MOVE_END'); sh(`input keyevent ${Array(90).fill('KEYCODE_DEL').join(' ')}`);
      // Back only closes the keyboard when it is open: pressed with no keyboard, it closed the app's
      // screen and Connect was never found (2026-11-16, the test crashed on tap).
      sh(`input text '${link}'`); await sleep(200);
      if (/mInputShown=true/.test(sh('dumpsys input_method | grep mInputShown'))) { sh('input keyevent KEYCODE_BACK'); await sleep(400); }
      const at = find(await seen(/text="Connect"/), /text="Connect"/);
      // Not there (MIUI's screen reader failed, or the app went to the back): app to the front, type it all again once.
      if (!at) {
        if (again) { note('Connect was not on the screen: typed again'); if (!resumed()) { sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`); await sleep(1500); } return typeAndConnect(link, false); }
        throw new Error('the Connect button was not on the screen (screen read: ' + screen().slice(0, 200) + ')');
      }
      tap(at);   // the button for the typed link, not the copied one
    };
    await typeAndConnect('http://example.com/nokey'); await sleep(800);
    xml = screen();
    check('wrong link: says it is not a player link, stays on the screen', hasText(xml, 'That is not a player link') && !serviceUp(), xml.slice(0, 300));
    await typeAndConnect(`http://127.0.0.1:${rl.port}/?t=${'1'.repeat(36)}`);
    xml = await waitFor(() => { const x = screen(); return hasText(x, 'key is old') ? x : null; }, 12000, 400);
    check('old key: "this link\'s key is old or wrong, scan the new QR code"', !!xml && !serviceUp());
    await typeAndConnect(`http://127.0.0.1:9/?t=${'2'.repeat(36)}`);
    xml = await waitFor(() => { const x = screen(); return hasText(x, 'Cannot reach the computer') ? x : null; }, 15000, 400);
    check('computer off: "Cannot reach the computer ... check the player is open"', !!xml && !serviceUp());

    // ---- the right link
    let t0 = Date.now();
    await typeAndConnect(url);
    // The app never asks for permissions by itself on any phone (user, 2026-11-15): no Autostart
    // dialog, no battery or notification popup between the link and the player.
    const pageUp = await waitFor(() => resumed() && /Make the phone app ring/.test(screen()), 20000, 400);
    check('connect: the player page shows inside the app with the made-up chats', !!pageUp, front());
    check('connect: no permission popup of the app on the way (Autostart, battery, notifications)', !/One more switch on this phone|REQUEST_IGNORE_BATTERY|permissioncontroller/.test(screen() + front()), front());
    note(`link typed -> page with chats ${Date.now() - t0} ms (incl. reading the screen)`);
    check('connect: the background service runs in the foreground', await waitFor(serviceUp, 6000));
    check('connect: status line "Connected to Mirror for Claude"', !!(await waitFor(() => noteWith(/Connected to Mirror for Claude/), 8000)), JSON.stringify(notes()));
    check('connect: the phone counts as an open player (hooks wait for it)', fs.existsSync(path.join(bridge, 'player_alive.txt')));
    const icon = sh(`dumpsys notification --noredact | grep -A3 "pkg=${PKG}" | grep -o "icon=Icon([^)]*)" | head -1`);
    check('connect: notifications carry the app\'s own spark icon (not Android\'s chat bubble)', /pkg=com\.mirrorforclaude\.remote/.test(icon) || /com\.mirrorforclaude\.remote/.test(icon), icon.trim());

    // ---- needs your OK, while the app is in front
    let t = Date.now();
    let hook = runHook('permission_hook.js', { tool_name: 'Bash', tool_input: { command: 'npm run build', description: 'Build the site' }, session_id: 'alpha', cwd: 'C:\\demo\\site', hook_event_name: 'PermissionRequest' });
    let n = await waitFor(() => noteWith(/Claude needs your OK/), 10000);
    check('alert: "Claude needs your OK" rings on the phone with the step', n && /Build the site/.test(n.text), JSON.stringify(notes()));
    note(`request -> phone notification ${Date.now() - t} ms (includes reading the phone's list, ~300 ms)`);
    await request(port, `/permission?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key }, body: { action: 'allow' } });
    let out = await hook;
    check('alert: Allow sent -> Claude gets allow', /"behavior":"allow"/.test(out), out);
    check('alert: the notification goes away once answered', await waitFor(() => !noteWith(/Claude needs your OK/), 6000));

    // ---- in the background from here on
    sh('input keyevent KEYCODE_HOME'); await sleep(1500);
    check('background: app left (home screen in front)', !resumed());
    t = Date.now();
    hook = runHook('question_hook.js', { tool_name: 'AskUserQuestion', tool_use_id: 'q-apk', session_id: 'alpha', tool_input: { questions: [{ question: 'Which colour for the button?', header: 'Colour', options: [{ label: 'Blue' }, { label: 'Green' }] }] }, hook_event_name: 'PermissionRequest' });
    n = await waitFor(() => noteWith(/Claude has a question/), 10000);
    check('background: "Claude has a question" rings with the question', n && /Which colour for the button/.test(n.text), JSON.stringify(notes()));
    note(`question -> phone ${Date.now() - t} ms`);
    await request(port, `/question?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key }, body: { answers: { 'Which colour for the button?': 'Green' } } });
    out = await hook;
    check('background: the answer reaches Claude', /Green/.test(out), out);
    check('background: the question notification goes away', await waitFor(() => !noteWith(/Claude has a question/), 6000));

    t = Date.now();
    add('alpha', { type: 'user', timestamp: at(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't-alpha', content: 'ok' }] } });
    add('alpha', A(0, 'end_turn', [{ type: 'text', text: 'Done: the app rings.' }]));
    n = await waitFor(() => noteWith(/Claude finished/), 15000);
    check('background: "Claude finished" rings with the chat title', n && /Make the phone app ring/.test(n.text), JSON.stringify(notes()));
    note(`finished -> phone ${Date.now() - t} ms`);

    t = Date.now();
    fs.writeFileSync(path.join(bridge, 'failed', 'beta.json'), JSON.stringify({ session: 'beta', error: 'rate_limit', words: 'Usage limit reached', time: new Date().toISOString() }));
    n = await waitFor(() => noteWith(/Claude stopped/), 15000);
    check('background: "Claude stopped" rings with the chat and reason', n && /Translate the settings page/.test(n.text), JSON.stringify(notes()));
    note(`failed -> phone ${Date.now() - t} ms`);

    // ---- the connection drops and comes back
    rl.cut();
    const lost = await waitFor(() => noteWith(/Connecting|not reachable/), 20000, 400);
    check('drop: the status line says it is reconnecting', !!lost, JSON.stringify(notes()) + (notes.failedReads ? ` (the phone did not answer the notification list ${notes.failedReads} times)` : ''));
    await sleep(3000);
    await rl.open();
    t = Date.now();
    const back = await waitFor(() => noteWith(/Connected to Mirror for Claude/), 70000, 400);
    check('drop: connected again by itself when the connection is back', !!back, JSON.stringify(notes()));
    note(`reconnected ${Date.now() - t} ms after the connection came back (tries again after 2, 5, 15, 30, 60 s)`);
    hook = runHook('permission_hook.js', { tool_name: 'Write', tool_input: { file_path: 'C:\\demo\\site\\a.txt', content: 'x' }, session_id: 'alpha', cwd: 'C:\\demo\\site', hook_event_name: 'PermissionRequest' });
    n = await waitFor(() => noteWith(/Claude needs your OK/), 10000);
    check('drop: alerts ring again after reconnecting', !!n, JSON.stringify(notes()));
    await request(port, `/permission?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key }, body: { action: 'deny' } }); out = await hook;
    check('drop: Deny reaches Claude', /"behavior":"deny"/.test(out), out);

    // ---- an update (reinstall) starts the service again without opening the app
    sh(`appops set ${PKG} 10008 allow`);   // as the user keeps it
    let ti = Date.now();
    run(['install', '-r', apk], 120000);
    note(`reinstall took ${Date.now() - ti} ms`); ti = Date.now();
    // Xiaomi (MIUI) switches Autostart OFF with every update (measured 2026-11-16: allow -> ignore
    // at the install), and then blocks Android's "app updated" message: no app can start itself
    // then. Said plainly; on such a phone the check is that one tap on the icon brings it all back.
    // MIUI flips the switch a moment AFTER the install returns: watched together with the service.
    const auto = () => (/MIUIOP\(10008\):\s*(\w+)/.exec(sh(`appops get ${PKG} 10008`)) || [])[1] || '';
    let autoAfter = 'allow', upEarly = false;
    for (const end = Date.now() + 20000; Date.now() < end;) { if (serviceUp()) { upEarly = true; break; } autoAfter = auto(); if (autoAfter && autoAfter !== 'allow') break; await sleep(500); }
    if (!upEarly && autoAfter && autoAfter !== 'allow') {
      note(`XIAOMI RULE: the update switched Autostart to "${autoAfter}", so the app cannot start itself until it is opened once`);
      check('update: the app itself stayed in the background', !resumed());
      ti = Date.now();
      sh(`monkey -p ${PKG} -c android.intent.category.LAUNCHER 1`);
      const svcTap = await waitFor(serviceUp, 15000, 300);
      note(`one tap on the icon -> service up ${Date.now() - ti} ms`);
      check('update (Xiaomi): one tap on the icon starts the service again', !!svcTap);
      check('update (Xiaomi): ... and connects', !!(await waitFor(() => noteWith(/Connected to Mirror for Claude/), 15000)), JSON.stringify(notes()));
      sh('input keyevent KEYCODE_HOME'); await sleep(800);
      sh(`appops set ${PKG} 10008 allow`);
    } else {
      const svcBack = upEarly || await waitFor(serviceUp, 15000, 300);
      note(`service up again ${Date.now() - ti} ms after the reinstall (Android's "app updated" message, then the app)`);
      check('update: after reinstalling, the service starts again by itself (no tap)', !!svcBack);
      check('update: ... and connects', !!(await waitFor(() => noteWith(/Connected to Mirror for Claude/), 15000)), JSON.stringify(notes()));
      check('update: the app itself stayed in the background', !resumed());
    }

    // ---- a new address comes in the stream: the app follows it
    const fakeKey = 'ab'.repeat(20);
    fake = http.createServer((req, res) => {
      if (req.url.startsWith('/alerts')) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ chats: [], permission: null, question: null, quiet: null, link: url })}\n\n`); return; }
      res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>old</title><body>OLD ADDRESS PAGE</body>');
    });
    await new Promise((res) => fake.listen(0, '127.0.0.1', res)); fakePort = fake.address().port;
    await require('./phone_restore.js').reverseLink(adb, fakePort);
    sh(`am start -W -a android.intent.action.VIEW -d 'clauderemote://open?u=${encodeURIComponent(`http://127.0.0.1:${fakePort}/?t=${fakeKey}`)}' ${PKG}`);
    check('new address: an old link opened, the stream named the new one, the app moved to it', !!(await waitFor(() => /Make the phone app ring|Translate the settings page/.test(screen()), 20000, 500)), JSON.stringify({ front: front(), words: [...screen().matchAll(/ text="([^"]+)"/g)].map((m) => m[1]).slice(0, 12), link: sh(`dumpsys activity services ${PKG}/.AlertService | grep -c isForeground=true`).trim() }));
    check('new address: ... and the service connected to the new one', !!(await waitFor(() => noteWith(/Connected to Mirror for Claude/), 15000)));
    sh('input keyevent KEYCODE_HOME'); await sleep(800);

    // ---- in Chrome on the phone: the "Open app" bar moves the player into the app
    const { connect } = require('./web_visual.js');
    sh(`am start -a android.intent.action.VIEW -d '${url}' com.android.chrome`);
    await sleep(3500);
    run(['forward', `tcp:${devPort}`, 'localabstract:chrome_devtools_remote']);
    let pages = [];
    for (let i = 0; i < 20 && !pages.some((p) => p.url.startsWith(url.split('?')[0])); i++) {
      try { pages = await new Promise((res, rej) => http.get(`http://127.0.0.1:${devPort}/json`, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej)); } catch { pages = []; }
      if (!pages.some((p) => p.url.startsWith(url.split('?')[0]))) await sleep(500);
    }
    const page = pages.find((p) => p.url.startsWith(url.split('?')[0]));
    if (check('Chrome: the player opened in the phone\'s Chrome', !!page)) {
      cdp = await connect(page.webSocketDebuggerUrl);
      const ev = async (expr) => (await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true })).result.value;
      await ev(`localStorage.removeItem('mirror.appBar'); location.reload(); true`); await sleep(2500);
      const bar = await ev(`(() => { const b = document.getElementById('appBar'), a = document.getElementById('appOpen'); const r = a.getBoundingClientRect(); return { shown: !b.hidden && r.width > 0, href: a.href, text: b.textContent, x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height, W: innerWidth, sw: document.documentElement.scrollWidth }; })()`);
      check('Chrome: the "Open app" bar shows on Android, on screen, no sideways scroll', bar.shown && bar.x < bar.W && bar.sw <= bar.W && bar.h >= 28, JSON.stringify(bar));
      check('Chrome: its link opens the app with this player, or downloads the app', /^intent:\/\/open\?u=.*#Intent;scheme=clauderemote;package=com\.mirrorforclaude\.remote;S\.browser_fallback_url=.*mirror-for-claude\.apk/.test(bar.href), bar.href);
      sh(`pm clear ${PKG}`);   // as a phone that has the app but never connected
      t = Date.now();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bar.x, y: bar.y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      const moved = await waitFor(() => {
        if (!resumed()) return false;
        const x = screen();
        if (hasText(x, 'One more switch on this phone')) { tap(find(x, /text="(Later|LATER)"/)); return false; }   // a cleared app asks again
        return /Make the phone app ring|Translate the settings page/.test(x);   // whichever made-up chat is newest by then
      }, 20000, 400);
      check('Chrome: one tap on "Open app" -> the app opens straight on the player (no link typing)', !!moved, front());
      note(`tap -> player in the app ${Date.now() - t} ms`);
      // The app's page through its own inspector (the app allows it only on a USB-cable player):
      // the page's exact pixels, never the phone's own bars.
      await sleep(1500);
      globalThis.appView = null;
      try {
        const pid = sh(`pidof ${PKG}`).trim(); const wvPort = devPort + 1;
        run(['forward', `tcp:${wvPort}`, `localabstract:webview_devtools_remote_${pid}`]);
        const list = await new Promise((res, rej) => http.get(`http://127.0.0.1:${wvPort}/json`, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej));
        const wpage = list.find((p) => p.url.startsWith('http://127.0.0.1'));
        const w = await connect(wpage.webSocketDebuggerUrl);
        const wev = async (e) => (await w.send('Runtime.evaluate', { expression: e, returnByValue: true })).result.value;
        const info = await wev(CLOCKS);
        await stillShot(w);   // waits until the page holds still
        // What the eye sees: the real screen, from the page's top edge down (never the status bar above it).
        const full = decodePng(spawnSync(adb, ['exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20, windowsHide: true, timeout: 30000 }).stdout);
        const wvBox = find(screen(), /class="android\.webkit\.WebView"/);
        const top0 = wvBox ? wvBox.y1 : full.h - info.h;   // the page's top edge on the screen
        const shot = { w: full.w, h: Math.min(info.h + 2, full.h - top0), px: (x, y) => full.px(x, top0 + y) };
        Object.assign(info, { w: full.w, h: shot.h });
        globalThis.appView = { shot, info };
        w.close(); run(['forward', '--remove', `tcp:${wvPort}`]);
      } catch (e) { note('app page not reachable through its inspector: ' + e.message); }
      sh('input keyevent KEYCODE_HOME'); await sleep(600);
      sh(`am start -a android.intent.action.VIEW -d '${url}' com.android.chrome`); await sleep(1500);
      await ev(`document.getElementById('appNo').click(); true`); await ev('location.reload(); true'); await sleep(2000);
      check('Chrome: the bar\'s cross hides it for good on that phone', await ev(`document.getElementById('appBar').hidden`));

      // ---- same design: the app's page against Chrome's, pixel by pixel (bar hidden, same phone, same moment)
      const av = globalThis.appView;
      if (check('design: the app\'s page was captured', !!av)) {
        const ci = await ev(CLOCKS);
        const cs = decodePng(await stillShot(cdp));
        const vp = { w: ci.w / ci.dpr, h: ci.h / ci.dpr, dpr: ci.dpr };
        Object.assign(av, { w: av.info.w, h: av.info.h, x: 0, y: 0 });
        const inClock = (boxes, x, y) => boxes.some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
        // The two views differ in height (the app has no address bar), so what is
        // pinned to the top is compared from the top, the message box from the bottom.
        const W = Math.min(av.w, cs.w); const H = Math.min(av.h, ci.h); const B = Math.round(160 * vp.dpr);
        const part = (rows, appY, chromeY) => {
          let same = 0; let close = 0; let total = 0; const bad = new Map();
          for (let i = 0; i < rows; i++) for (let x = 0; x < W; x++) {
            if (inClock(av.info.boxes, x, appY(i)) || inClock(ci.boxes, x, chromeY(i))) continue;
            const a = av.shot.px(x, appY(i)); const b = cs.px(x, chromeY(i));
            const d = Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
            total++; if (d === 0) same++; if (d <= 8) close++; else bad.set(Math.floor(appY(i) / 40), (bad.get(Math.floor(appY(i) / 40)) || 0) + 1);
          }
          return { same: same / total, close: close / total, bands: [...bad.entries()].sort((p, q) => q[1] - p[1]).slice(0, 4).map(([b, n]) => `${b * 40}px: ${n}`).join(', ') };
        };
        if (process.env.APK_TEST_PICS) {   // both pages as pictures (page area only), to look at differences
          const zlib = require('zlib');
          const save = (file, w, h, px) => {
            const raw = Buffer.alloc((w * 3 + 1) * h);
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = px(x, y); raw.set(p, y * (w * 3 + 1) + 1 + x * 3); }
            const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const c = Buffer.alloc(4); c.writeUInt32BE(require('zlib').crc32 ? zlib.crc32(Buffer.concat([Buffer.from(t), d])) : 0); return Buffer.concat([l, Buffer.from(t), d, c]); };
            const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
            fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
          };
          fs.mkdirSync(process.env.APK_TEST_PICS, { recursive: true });
          save(path.join(process.env.APK_TEST_PICS, 'app_page.png'), av.w, av.h, (x, y) => av.shot.px(av.x + x, av.y + y));
          save(path.join(process.env.APK_TEST_PICS, 'chrome_page.png'), cs.w, cs.h, cs.px);
        }
        const top = part(H - B, (i) => i, (i) => i);
        // Each page's bottom edge falls on a fractional pixel: try the few rows it can be on.
        let bottom = null; let shift = 0;
        for (let a = -4; a <= 4; a++) for (let c = -4; c <= 4; c++) {
          if (av.h - B + a < 0 || av.h + a > av.shot.h || ci.h + c > cs.h) continue;
          const p = part(B, (i) => av.h - B + a + i, (i) => ci.h - B + c + i);
          if (!bottom || p.close > bottom.close) { bottom = p; shift = `${a}/${c}`; }
        }
        note(`message box lined up at row offsets app/Chrome ${shift}`);
        note(`app page ${av.w}x${av.h} vs Chrome page ${ci.w}x${ci.h} px at ${vp.dpr}x (clock texts left out: ${av.info.boxes.length} + ${ci.boxes.length})`);
        note(`top ${H - B} rows: identical ${(100 * top.same).toFixed(2)}%, within 8 levels ${(100 * top.close).toFixed(2)}%${top.bands ? ' (differences at ' + top.bands + ')' : ''}`);
        note(`bottom ${B} rows (message box): identical ${(100 * bottom.same).toFixed(2)}%, within 8 levels ${(100 * bottom.close).toFixed(2)}%${bottom.bands ? ' (differences at ' + bottom.bands + ')' : ''}`);
        check('design: same width in the app and in Chrome (no reflow)', av.w === cs.w, `${av.w} vs ${cs.w}`);
        check('design: top of the page (bar, weekly bar, chats, steps) same as Chrome, pixel by pixel (>= 99%)', top.close >= 0.99, (100 * top.close).toFixed(2) + '%');
        check('design: message box same as Chrome, pixel by pixel (>= 99%)', bottom.close >= 0.99, (100 * bottom.close).toFixed(2) + '%');
      }
      await ev(`localStorage.removeItem('mirror.appBar'); true`);
      sh('input keyevent KEYCODE_HOME'); await sleep(600);

      // ---- scan to connect: a scanner hands /open to the browser, the app opens connected (no paste)
      let rr = await request(port, `/open?t=${key}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0)' } });
      check('/open: other phones and computers go to the player page', rr.status === 302 && rr.headers.location === `http://127.0.0.1:${port}/?t=${key}`, rr.headers.location);
      rr = await request(port, `/open?t=${key}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 12) Chrome/120' } });
      check('/open: Android goes into the app, falling back to the page', rr.status === 302 && /^intent:\/\/open\?u=.*scheme=clauderemote;package=com\.mirrorforclaude\.remote;S\.browser_fallback_url=http/.test(rr.headers.location), rr.headers.location);
      rr = await request(port, `/open?t=${'3'.repeat(36)}`);
      check('/open: not without the key', rr.status === 403, rr.status);
      sh(`pm clear ${PKG}`);   // a phone that has the app but never connected
      await require('./phone_restore.js').reverseLink(adb, port);   // /open names the server's own address (the relay renames it)
      t = Date.now();
      sh(`am start -a android.intent.action.VIEW -d 'http://127.0.0.1:${rl.port}/open?t=${key}' com.android.chrome`);
      const scanned = await waitFor(() => {
        if (!resumed()) return false;
        const x = screen();
        if (hasText(x, 'One more switch on this phone')) { tap(find(x, /text="(Later|LATER)"/)); return false; }
        return /Make the phone app ring|Translate the settings page/.test(x);
      }, 25000, 400);
      check('scan: the QR link opens the app already connected (no paste, no tap)', !!scanned, front());
      note(`QR link -> player in the app ${Date.now() - t} ms`);
      check('scan: ... and its alerts listen', !!(await waitFor(() => noteWith(/Connected to Mirror for Claude/), 15000)), JSON.stringify(notes()));
      sh('input keyevent KEYCODE_HOME');
    }
  } catch (e) {
    check('test ran to the end', false, e.stack);
  } finally {
    try { if (cdp) cdp.close(); } catch {}
    sh(`am force-stop ${PKG}`); sh(`pm clear ${PKG}`);   // the app stays installed, with no test link kept
    sh(`dumpsys deviceidle whitelist -${PKG}`);
    if (rl) run(['reverse', '--remove', `tcp:${rl.port}`]);
    if (port) run(['reverse', '--remove', `tcp:${port}`]);
    if (fakePort) run(['reverse', '--remove', `tcp:${fakePort}`]);
    run(['forward', '--remove', `tcp:${devPort}`]);
    if (fake) fake.close();
    if (rl) rl.close();
    server.kill();
    // No leftovers: the app is connected to the REAL player again (as before the test).
    try { const back = await require('./phone_restore.js').restore(adb, phoneBefore); console.log(`${back.ok ? 'ok  ' : 'NOTE'}  afterwards: ${back.how}`); } catch (e) { console.log(`NOTE  afterwards: could not reconnect the app (${e.message})`); }
    console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ''}`);
    process.exitCode = fails ? 1 : 0;
    setTimeout(() => process.exit(), 500);
  }
})();
