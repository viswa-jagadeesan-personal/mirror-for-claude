// The phone app's home-screen widget and quick-settings tile on a REAL Android
// phone over USB. A test player (mirror_web.js, made-up chats, its own bridge)
// is reached through `adb reverse` and a relay the test can cut. For each change
// (working, needs your OK, question, finished, stopped, computer gone) the test
// reads the widget's words off the real home screen and the tile from the real
// quick settings, and times how long the phone took. Also: tapping the widget
// and the tile opens the app; Xiaomi's "Home screen shortcuts" switch is
// explained when it is off; the widget can be placed with clauderemote://add-widget.
//   node selftest/apk_widget_test.js [apk]
// Needs: adb, a phone with USB debugging on, awake and unlocked (never locked by
// the test). Leaves the widget and tile as it found them, and the app connected
// to the real player again (phone_restore.js).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const PKG = 'com.mirrorforclaude.remote';
const TILE = `${PKG}/.StatusTile`;
const apk = path.resolve(process.argv[2] || path.join(root, 'dist', (fs.existsSync(path.join(root, 'dist')) ? fs.readdirSync(path.join(root, 'dist')) : []).filter((f) => /^mirror-for-claude-[\d.]+\.apk$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop() || "none.apk"));
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const phoneBefore = require('./phone_restore.js').snapshot(adb);   // MIUI switches, put back at the end
const run = (args, timeout = 30000) => spawnSync(adb, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sh = (cmd) => (run(['shell', cmd]).stdout || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); return !!ok; };
const note = (s) => console.log('      ' + s);
const waitFor = async (fn, ms, step = 200) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(step); } };
const unesc = (s) => s.replace(/&#10;/g, '\n').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// MIUI's screen reader sometimes answers with a Java error instead of the screen: read again.
const screen = () => { let s = ''; for (let i = 0; i < 6 && !/<hierarchy/.test(s); i++) s = run(['exec-out', 'uiautomator', 'dump', '/dev/tty'], 40000).stdout || ''; return unesc(s); };
const nodes = (xml) => [...xml.matchAll(/<node [^>]*>/g)].map((m) => { const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m[0]) || [0, 0, 0, 0, 0]; return { raw: m[0], text: (/ text="([^"]*)"/.exec(m[0]) || [])[1] || '', desc: (/ content-desc="([^"]*)"/.exec(m[0]) || [])[1] || '', x: (+b[1] + +b[3]) >> 1, y: (+b[2] + +b[4]) >> 1 }; });
const front = () => (/mResumedActivity: ActivityRecord\{\S+ \S+ ([^/\s]+)/.exec(sh('dumpsys activity activities | grep mResumedActivity')) || [])[1] || '';
const widgetCount = () => (sh('dumpsys appwidget').match(/provider=ProviderId\{[^}]*com\.mirrorforclaude\.remote\/com\.mirrorforclaude\.remote\.StatusWidget/g) || []).length;

// The widget on the home screen: its whole description ("Mirror for Claude: <head>. <line>") and the
// words of its parts (head, time, line), as the launcher draws them.
let launcher = '';
async function findWidget() {
  if (!launcher) launcher = (/packageName=(\S+)/.exec(sh('cmd package resolve-activity -c android.intent.category.HOME -a android.intent.action.MAIN')) || [])[1] || 'home';
  // Already on the home screen: look at the page in view first (pressing Home would jump to the first page).
  if (front() !== launcher) { sh('input keyevent KEYCODE_HOME'); await sleep(900); }
  for (let page = 0; page < 8; page++) {
    const xml = screen();
    const all = nodes(xml);
    const box = all.find((n) => /^Mirror for Claude: /.test(n.desc));
    if (box) return { box, xml, words: all.filter((n) => n.text && Math.abs(n.y - box.y) < 200).map((n) => n.text) };
    sh(page < 4 ? 'input swipe 900 1200 150 1200 250' : 'input swipe 150 1200 900 1200 250'); await sleep(900);
  }
  return null;
}
const widgetSays = async (re, ms) => waitFor(async () => { const w = await findWidget(); return w && re.test(w.box.desc) ? w : null; }, ms, 300);
async function tileDesc() {
  sh('cmd statusbar expand-settings'); await sleep(1300);
  const n = nodes(screen()).find((x) => /^Mirror for Claude/.test(x.desc));
  sh('cmd statusbar collapse'); await sleep(500);
  return n ? n.desc : '';
}

// ---------------------------------------------------------------- made-up chats
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-widget-'));
require('./cleanup.js')(work);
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
const busy = (id, title, desc) => write(id, [U(title, 1), A(0.5, 'tool_use', [{ type: 'tool_use', id: 't-' + id, name: 'Bash', input: { command: 'npm test', description: desc } }])]);
const finish = (id, words) => { add(id, { type: 'user', timestamp: at(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't-' + id, content: 'ok' }] } }); add(id, A(0, 'end_turn', [{ type: 'text', text: words }])); };
busy('alpha', 'Make the widget show Claude', 'Run the tests');
busy('beta', 'Translate the settings page', 'Check the words');

const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MIRROR_DOWNLOADS: path.join(work, 'dl') };
const hookEnv = { ...env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_WAIT_MS: '60000' };
const runHook = (file, input) => new Promise((resolve) => { const h = spawn(process.execPath, [path.join(root, file)], { env: hookEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let out = ''; h.stdout.on('data', (d) => { out += d; }); h.on('exit', () => resolve(out)); h.stdin.end(JSON.stringify(input)); });
const request = (port, p, opts = {}) => new Promise((resolve) => { const r = http.request({ host: '127.0.0.1', port, path: p, method: opts.method || 'GET', headers: opts.headers || {} }, (res) => { const parts = []; res.on('data', (d) => parts.push(d)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(parts) })); }); r.on('error', (e) => resolve({ status: 0, body: Buffer.from(String(e)) })); r.end(opts.body ? JSON.stringify(opts.body) : undefined); });

// cut() is a SILENT drop, like Wi-Fi going away (same as apk_phone_test.js): the port stays open,
// nothing is passed on, new calls get no answer. Closing the port froze adb on Windows for ~60 s
// right at the cut (2026-11-16), so the widget could not be read at all.
function relay(target) {
  const socks = new Set(); const ups = new Set(); let srv = null; let port = 0; let dead = false;
  const make = () => http.createServer((req, res) => {
    if (dead) return;
    const up = http.request({ host: '127.0.0.1', port: target, path: req.url, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${target}` } }, (r) => { if (dead) return; res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    ups.add(up); up.on('close', () => ups.delete(up));
    up.on('error', () => { if (!dead) { try { res.destroy(); } catch {} } });
    req.pipe(up);
  }).on('connection', (s) => { socks.add(s); s.on('close', () => socks.delete(s)); s.on('error', () => {}); });
  return {
    async open() {
      if (srv) { dead = false; for (const s of socks) { try { s.destroy(); } catch {} } socks.clear(); return port; }
      srv = make(); await new Promise((r) => srv.listen(port, '127.0.0.1', r)); port = srv.address().port; return port;
    },
    cut() { dead = true; for (const u of ups) { try { u.destroy(); } catch {} } ups.clear(); },
    close() { dead = true; if (srv) srv.close(); for (const s of socks) { try { s.destroy(); } catch {} } socks.clear(); },
    get port() { return port; },
  };
}

(async () => {
  if (!/\tdevice\b/.test(run(['devices']).stdout || '')) { console.log('SKIP  no phone connected over USB'); return; }
  if (!fs.existsSync(apk)) { console.log('SKIP  no phone app built yet (node android/build_apk.js)'); return; }
  const awake = /mWakefulness=Awake/.test(sh('dumpsys power | grep mWakefulness')) && !/isKeyguardShowing=true/.test(sh('dumpsys window | grep isKeyguardShowing'));
  if (!awake) { console.log('SKIP  the phone is asleep or locked; unlock it and run again (the test never unlocks it)'); return; }
  const xiaomi = /xiaomi|redmi|poco/i.test(sh('getprop ro.product.manufacturer') + sh('getprop ro.product.brand'));
  note(`phone: Android ${sh('getprop ro.build.version.release').trim()}, ${sh('getprop ro.product.model').trim()}${xiaomi ? ' (MIUI)' : ''}`);
  const tileBefore = sh('settings get secure sysui_qs_tiles').trim();
  const widgetsBefore = widgetCount();
  let placedWidget = false;

  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  let port = 0; let rl = null;
  try {
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
    const direct = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
    check('test player started', !!direct, said);
    port = Number(new URL(direct).port); const key = new URL(direct).searchParams.get('t');
    rl = relay(port); await rl.open();
    const url = `http://127.0.0.1:${rl.port}/?t=${key}`;
    await require('./phone_restore.js').reverseLink(adb, rl.port);

    const inst = run(['install', '-r', apk], 150000);
    check(`APK installs (${path.basename(apk)})`, /Success/.test(inst.stdout), inst.stdout + inst.stderr);
    sh(`am force-stop ${PKG}`); sh(`pm clear ${PKG}`);
    sh(`dumpsys deviceidle whitelist +${PKG}`);

    // ---- placing the widget: Xiaomi's switch explained when off; placed when on
    if (xiaomi) {
      sh(`appops set ${PKG} 10017 ignore`);
      sh(`am start -W -a android.intent.action.VIEW -d clauderemote://add-widget ${PKG}`); await sleep(1500);
      let xml = screen();
      const explained = /One switch first/.test(xml) && /Home screen shortcuts/.test(xml);
      check('Xiaomi, shortcuts off: the app explains the "Home screen shortcuts" switch instead of failing silently', explained, xml.slice(0, 300));
      const open = nodes(xml).find((n) => /^(Open|OPEN)$/.test(n.text));
      if (open) {
        sh(`input tap ${open.x} ${open.y}`); await sleep(1800);
        const other = nodes(screen()).find((n) => n.text === 'Other permissions');
        check('Xiaomi: Open goes to the app\'s permission page (with "Other permissions", as the message says)', /securitycenter/.test(front()) && !!other, front());
        if (other) { sh(`input tap ${other.x} ${other.y}`); await sleep(1500); }
        check('Xiaomi: "Other permissions" lists "Home screen shortcuts"', /Home screen shortcuts/.test(screen()));
        sh('input keyevent KEYCODE_BACK'); await sleep(600); sh('input keyevent KEYCODE_BACK'); await sleep(800);
      }
      sh(`appops set ${PKG} 10017 allow`);
    }
    if (widgetsBefore === 0) {
      sh(`am start -W -a android.intent.action.VIEW -d clauderemote://add-widget ${PKG}`); await sleep(1500);
      const add = nodes(screen()).find((n) => /^(Add|ADD|Add automatically|ADD AUTOMATICALLY)$/.test(n.text));
      if (add) { sh(`input tap ${add.x} ${add.y}`); await sleep(1500); }
      placedWidget = await waitFor(() => widgetCount() > 0, 6000);
      check('clauderemote://add-widget places the widget on the home screen', placedWidget);
    } else note(`widget already on the home screen (${widgetsBefore}); kept`);
    if (!new RegExp(TILE.replace(/[./]/g, '\\$&')).test(sh('settings get secure sysui_qs_tiles'))) sh(`cmd statusbar add-tile ${TILE}`);
    await sleep(800);

    // ---- not connected yet
    let w = await widgetSays(/Not connected|not reachable/, 8000);
    check('before connecting: the widget says it is not connected', !!w, w && w.box.desc);
    let td = await tileDesc();
    check('before connecting: the tile says not connected', /not connected/i.test(td), td);

    // ---- connect (as a QR scan does)
    sh(`am start -W -a android.intent.action.VIEW -d "clauderemote://open?u=${encodeURIComponent(url)}" ${PKG}`);
    if (xiaomi) { const later = await waitFor(() => nodes(screen()).find((n) => /^(Later|LATER)$/.test(n.text)), 8000, 500); if (later) sh(`input tap ${later.x} ${later.y}`); }
    await waitFor(() => /isForeground=true/.test(sh(`dumpsys activity services ${PKG}/.AlertService`)), 10000);

    let t = Date.now();
    w = await widgetSays(/Claude is working in 2 chats/, 25000);
    check('working: widget "Claude is working in 2 chats" with the chat and its step', w && /Make the widget show Claude|Translate the settings page/.test(w.box.desc), w ? w.box.desc : 'not found');
    note(`connect -> widget shows the chats in ${Date.now() - t} ms (incl. finding it on the home screen)`);
    check('working: the widget\'s time shows without "as of" while connected', w && w.words.some((x) => /\d:\d\d/.test(x)) && !w.words.some((x) => /as of/.test(x)), w && w.words.join(' | '));
    td = await tileDesc();
    check('working: the tile says Claude is working', /Claude is working/.test(td), td);

    // ---- needs your OK
    // The real delay: Android's widget list names a new RemoteViews each time the app redraws it
    // (reading the screen itself takes ~4 s a time on this phone, so it cannot time it).
    const views = () => (/StatusWidget\}\}\s*\n\s*host\.callbacks=\S+\s*\n\s*views=(\S+)/.exec(sh('dumpsys appwidget')) || [])[1] || '';
    const v0 = views();
    t = Date.now();
    let hook = runHook('permission_hook.js', { tool_name: 'Bash', tool_input: { command: 'npm run build', description: 'Build the site' }, session_id: 'alpha', cwd: 'C:\\demo\\site', hook_event_name: 'PermissionRequest' });
    const redrawn = await waitFor(() => { const v = views(); return v && v !== v0; }, 10000, 100);
    const ms = Date.now() - t;
    check(`approval: the widget is redrawn within 3 s of the request (${ms} ms, incl. starting the hook)`, redrawn && ms < 3000, `${v0} -> ${views()}`);
    w = await widgetSays(/Claude needs your OK/, 15000);
    check('approval: widget "Claude needs your OK" with the step', w && /Build the site/.test(w.box.desc), w ? w.box.desc : 'not found');
    td = await tileDesc();
    check('approval: the tile says Claude needs your OK', /needs your OK/.test(td), td);
    await request(port, `/permission?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key }, body: { action: 'allow' } });
    await hook;
    w = await widgetSays(/Claude is working/, 15000);
    check('approval answered: the widget goes back to working', !!w, w ? w.box.desc : 'not found');

    // ---- question
    hook = runHook('question_hook.js', { tool_name: 'AskUserQuestion', tool_use_id: 'q-w', session_id: 'alpha', tool_input: { questions: [{ question: 'Which colour for the widget?', header: 'Colour', options: [{ label: 'Orange' }, { label: 'Grey' }] }] }, hook_event_name: 'PermissionRequest' });
    w = await widgetSays(/Claude has a question/, 15000);
    check('question: widget "Claude has a question" with the question', w && /Which colour for the widget/.test(w.box.desc), w ? w.box.desc : 'not found');
    await request(port, `/question?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key }, body: { answers: { 'Which colour for the widget?': 'Orange' } } });
    await hook;

    // ---- the Smart menu button inside the app (through the app's inspector: USB-cable player only)
    try {
      const pid = sh(`pidof ${PKG}`).trim(); const wvPort = 9800 + Math.floor(Math.random() * 150);
      run(['forward', `tcp:${wvPort}`, `localabstract:webview_devtools_remote_${pid}`]);
      const list = await new Promise((res, rej) => http.get(`http://127.0.0.1:${wvPort}/json`, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej));
      const pg = list.find((p) => p.url.startsWith(`http://127.0.0.1:${rl.port}`));
      const ws = new WebSocket(pg.webSocketDebuggerUrl); let n = 0; const waitIds = new Map();
      await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && waitIds.has(m.id)) { waitIds.get(m.id)(m); waitIds.delete(m.id); } };
      const ev = (expr) => new Promise((res) => { const i = ++n; waitIds.set(i, (m) => res(m.result && m.result.result ? m.result.result.value : undefined)); ws.send(JSON.stringify({ id: i, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } })); });
      const items = await ev('(async () => { await smartMenu(document.querySelector("header [data-act=smart]")); return [...document.querySelectorAll(".menu [data-menu]")].map((b) => b.textContent.trim()); })()');
      check('app: the Smart menu has "Add the widget to the home screen..."', Array.isArray(items) && items.some((x) => /^Add the widget to the home screen/.test(x)), items);
      await ev('document.querySelector(".menu") && document.querySelector(".menu").remove(), 1');
      if (xiaomi) {
        sh(`appops set ${PKG} 10017 ignore`);   // so the app answers with its own box instead of placing a second widget
        sh(`am start -W -n ${PKG}/.MainActivity`); await sleep(1200);   // a person presses it with the app in front
        await ev('(document.querySelector(".menu") && document.querySelector(".menu").remove(), ACT.phoneWidget(), 1)');
        const box = await waitFor(() => /One switch first/.test(screen()), 8000, 500);
        check('app: pressing it reaches the app (Xiaomi, switch off: the app explains the switch)', !!box);
        const cancel = nodes(screen()).find((x) => /^(Cancel|CANCEL)$/.test(x.text)); if (cancel) sh(`input tap ${cancel.x} ${cancel.y}`);
        sh(`appops set ${PKG} 10017 allow`);
      }
      ws.close(); run(['forward', '--remove', `tcp:${wvPort}`]);
    } catch (e) { check('app: the Smart menu button could be checked', false, e.message); }

    // ---- one finishes, then the other stops
    finish('alpha', 'Done: the widget shows Claude.');
    w = await widgetSays(/Claude is working\. /, 15000);
    check('one chat finished: widget says "Claude is working" (one chat left)', w && /Translate the settings page/.test(w.box.desc), w ? w.box.desc : 'not found');
    fs.writeFileSync(path.join(bridge, 'failed', 'beta.json'), JSON.stringify({ session: 'beta', error: 'rate_limit', words: 'Usage limit reached', time: new Date().toISOString() }));
    w = await widgetSays(/Claude stopped/, 15000);
    check('failed: widget "Claude stopped" with the chat', w && /Translate the settings page/.test(w.box.desc), w ? w.box.desc : 'not found');
    td = await tileDesc();
    check('failed: the tile says Claude stopped', /Claude stopped/.test(td), td);
    fs.unlinkSync(path.join(bridge, 'failed', 'beta.json'));
    finish('beta', 'Done: words checked.');
    w = await widgetSays(/Claude finished/, 20000);
    check('all finished: widget "Claude finished" with the chat title', w && /Make the widget show Claude|Translate the settings page/.test(w.box.desc), w ? w.box.desc : 'not found');

    // ---- tapping opens the app
    w = await findWidget();
    if (w) { sh(`input tap ${w.box.x} ${w.box.y}`); }
    check('tap on the widget opens the app', !!(await waitFor(() => front() === PKG, 6000)), front());
    sh('input keyevent KEYCODE_HOME'); await sleep(800);
    // A finger taps the tile with the panel open; Android passes clicks only to a tile in view.
    sh('cmd statusbar expand-settings'); await sleep(1300);
    sh(`cmd statusbar click-tile ${TILE}`);
    check('tap on the tile opens the app', !!(await waitFor(() => front() === PKG, 6000)), front());
    sh('cmd statusbar collapse');

    // ---- the computer goes away: the last words stay, marked "as of"
    rl.cut();
    t = Date.now();
    w = await widgetSays(/not reachable/, 90000);   // 3 silent tries of ~10 s each + the 2 s and 5 s pauses (~50 s); "Connecting" shows after ~10 s
    check('computer gone: widget "The computer is not reachable", time marked "as of"', w && w.words.some((x) => /as of/.test(x)), w ? w.box.desc + ' | ' + w.words.join(' | ') : 'not found');
    note(`connection cut -> widget says so in ${Date.now() - t} ms (after 3 tries, as the status line)`);
    td = await tileDesc();
    check('computer gone: tile is not lit (says Mirror for Claude, not working)', td && !/working|needs/.test(td), td);
    await rl.open();
    w = await widgetSays(/Claude finished|Claude is waiting|No chats/, 70000);
    check('computer back: the widget is live again by itself', !!w, w ? w.box.desc : 'not found');
  } catch (e) {
    check('test ran to the end', false, e.stack);
  } finally {
    sh('cmd statusbar collapse');
    sh(`am force-stop ${PKG}`); sh(`pm clear ${PKG}`);
    sh(`dumpsys deviceidle whitelist -${PKG}`);
    if (!/StatusTile/.test(tileBefore)) sh(`cmd statusbar remove-tile ${TILE}`);
    if (placedWidget) note('the widget the test placed stays on the home screen (long-press it and tap Remove to take it off)');
    if (rl) { rl.close(); run(['reverse', '--remove', `tcp:${rl.port}`]); }
    server.kill();
    sh('input keyevent KEYCODE_HOME');
    try { const back = await require('./phone_restore.js').restore(adb, phoneBefore); console.log(`${back.ok ? 'ok  ' : 'NOTE'}  afterwards: ${back.how}`); } catch (e) { console.log(`NOTE  afterwards: could not reconnect the app (${e.message})`); }
    console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ''}`);
    process.exitCode = fails ? 1 : 0;
    setTimeout(() => process.exit(), 500);
  }
})();
