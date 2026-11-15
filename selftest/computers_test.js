// My computers (Smart menu): one phone, several computers. Two test players
// (two "computers", each its own bridge and address) and:
//   browser (headless Chrome): the list starts with this computer; a pasted link
//     of the other is added (wrong links and this computer's own are refused with
//     a plain message); Open goes to the other computer and carries the list (the
//     #mc= part, removed from the address at once), so there both are listed;
//     Forget removes one;
//   phone app (REAL phone over USB, when one is connected): the app keeps one
//     list for every computer it opened (a page's own storage is per address, so
//     without the app's list each computer knew only itself); Open in the sheet
//     switches the app to that computer AND its alerts follow (a request on that
//     computer rings on the phone).
//   node selftest/computers_test.js [--no-phone]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const smart = require('../smart.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'computers-test-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); return !!ok; };
const note = (s) => console.log('      ' + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms, step = 200) => { const end = Date.now() + ms; for (;;) { let v; try { v = await fn(); } catch { v = null; } if (v || Date.now() > end) return v; await sleep(step); } };
const kids = [];
const killAll = () => { for (const k of kids) { try { process.platform === 'win32' ? spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : k.kill('SIGKILL'); } catch {} } kids.length = 0; };
process.on('exit', killAll);

function cdpConnect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl); let id = 0; const wait = new Map();
    ws.onopen = () => resolve({ send: (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }), close: () => ws.close() });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } };
  });
}

// ---------------------------------------------------------------- two computers
const at = (m) => new Date(Date.now() - m * 60000).toISOString();
function computer(name, title) {
  const base = path.join(work, name); const projects = path.join(base, 'projects'); const bridge = path.join(base, 'bridge');
  const dir = path.join(projects, 'C--demo'); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
  fs.writeFileSync(path.join(base, 'settings.json'), '{}');
  fs.writeFileSync(path.join(dir, name + '.jsonl'), [
    { type: 'user', timestamp: at(2), cwd: 'C:\\demo', entrypoint: 'claude-vscode', message: { role: 'user', content: title } },
    { type: 'assistant', timestamp: at(1), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } },
  ].map((l) => JSON.stringify(l)).join('\n') + '\n');
  const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MINI_PLAYER_SETTINGS: path.join(base, 'settings.json'), MIRROR_DOWNLOADS: path.join(base, 'dl') };
  return { name, title, bridge, projects, env, base };
}
async function startServer(c) {
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', c.bridge, '--projects', c.projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: c.env });
  kids.push(server);
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  c.url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  c.origin = c.url && new URL(c.url).origin; c.key = c.url && new URL(c.url).searchParams.get('t'); c.port = c.url && Number(new URL(c.url).port);
  return !!c.url;
}
const A = computer('alpha', 'Fix the login page on the office computer');
const B = computer('beta', 'Write the release notes on the laptop');

async function browserPart() {
  const browser = smart.findBrowser && smart.findBrowser();
  if (!browser) { console.log('SKIP  browser part: no Chrome or Edge here'); return; }
  const profile = path.join(work, 'chrome');
  const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  kids.push(chrome);
  let port = 0; for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch {} }
  const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const cdp = await cdpConnect(ver.webSocketDebuggerUrl);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, s);
  await send('Runtime.enable'); await send('Page.enable');
  const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
  const ready = (c) => waitFor(() => run(`location.origin === ${JSON.stringify(c.origin)} && !!window.mirrorDevices && document.body.innerText.includes(${JSON.stringify(c.title)})`), 15000);
  const origins = () => run('mirrorDevices.list().map((c) => c.origin)');
  const sheet = () => run('ACT.computers(), document.querySelector(".sheet, #sheet") ? document.querySelector(".sheet, #sheet").innerText : document.body.innerText');
  try {
    await send('Page.navigate', { url: A.url });
    check('browser: computer A\'s page opens', await ready(A));
    check('browser: My computers lists computer A (this one)', JSON.stringify(await origins()) === JSON.stringify([A.origin]), await origins());
    let text = await sheet();
    check('browser: the sheet marks A as "this one", with no Open or Forget for it', /this one/.test(text) && !(await run('!!document.querySelector("[data-computer],[data-forget]")')), text.slice(0, 300));
    check('browser: the sheet has the "Add a computer" box', /Add a computer: paste the link from its phone window/.test(text) && await run('!!document.getElementById("mcAdd")'));
    const add = (v) => run(`(() => { document.getElementById('mcAdd').value = ${JSON.stringify(v)}; document.getElementById('mcAddGo').click(); return (document.getElementById('mcSay') || {}).textContent || ''; })()`);
    check('browser: a link that is not a player link is refused in plain words', /not a Mirror for Claude link/.test(await add('http://example.com/hello')));
    check('browser: this computer\'s own link is refused ("That is this computer.")', /That is this computer/.test(await add(A.url)));
    check('browser: still one computer after the refusals', (await origins()).length === 1);
    await add(B.url);
    check('browser: B\'s pasted link is added to the list', JSON.stringify((await origins()).sort()) === JSON.stringify([A.origin, B.origin].sort()), await origins());
    text = await sheet();
    check('browser: the sheet now has Open for B', await run(`[...document.querySelectorAll('[data-computer]')].some((a) => a.getAttribute('href').startsWith(${JSON.stringify(B.origin)}))`), text.slice(0, 300));
    await run(`[...document.querySelectorAll('[data-computer]')].find((a) => a.getAttribute('href').startsWith(${JSON.stringify(B.origin)})).click()`);
    check('browser: Open goes to computer B', await ready(B));
    check('browser: on B both computers are listed (the list came along)', JSON.stringify((await origins()).sort()) === JSON.stringify([A.origin, B.origin].sort()), await origins());
    check('browser: the list part (#mc=) is gone from B\'s address at once', !(await run('location.hash')), await run('location.href'));
    check('browser: B is first (the one in view)', (await origins())[0] === B.origin);
    await sheet();
    await run(`(() => { const l = mirrorDevices.list(); const i = l.findIndex((c) => c.origin === ${JSON.stringify(A.origin)}); document.querySelector('[data-forget="' + i + '"]').click(); })()`);
    check('browser: Forget removes computer A from the list', JSON.stringify(await origins()) === JSON.stringify([B.origin]), await origins());
    await send('Page.reload'); await ready(B);
    check('browser: the list is kept after a reload', JSON.stringify(await origins()) === JSON.stringify([B.origin]));
  } catch (e) { check('browser part ran to the end', false, e.stack); }
  finally { try { cdp.close(); } catch {} try { chrome.kill(); } catch {} }
}

// ---------------------------------------------------------------- the phone app
const PKG = 'com.mirrorforclaude.remote';
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const phoneBefore = require('./phone_restore.js').snapshot(adb);   // MIUI switches, put back at the end
const arun = (args, timeout = 30000) => spawnSync(adb, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sh = (cmd) => (arun(['shell', cmd]).stdout || '');
const notes = () => { const out = sh('dumpsys notification --noredact'); return out.split(/\n\s*NotificationRecord\(/).slice(1).filter((b) => b.includes(`pkg=${PKG}`)).map((b) => ((/android\.title=(?:String|SpannableString) \(([^\n]*)\)/.exec(b) || [])[1] || '') + ' | ' + ((/android\.text=(?:String|SpannableString) \(([^\n]*)\)/.exec(b) || [])[1] || '')); };
const getJson = (port, p) => new Promise((res, rej) => http.get(`http://127.0.0.1:${port}${p}`, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej));

async function phonePart() {
  if (process.argv.includes('--no-phone')) { console.log('SKIP  phone part (--no-phone)'); return; }
  if (!adb || !/\tdevice\b/.test(arun(['devices']).stdout || '')) { console.log('SKIP  phone part: no phone connected over USB'); return; }
  if (!/mWakefulness=Awake/.test(sh('dumpsys power | grep mWakefulness')) || /isKeyguardShowing=true/.test(sh('dumpsys window | grep isKeyguardShowing'))) { console.log('SKIP  phone part: the phone is asleep or locked'); return; }
  const apk = path.join(root, 'dist', fs.readdirSync(path.join(root, 'dist')).filter((f) => /^mirror-for-claude-[\d.]+\.apk$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop());
  const xiaomi = /xiaomi|redmi|poco/i.test(sh('getprop ro.product.manufacturer') + sh('getprop ro.product.brand'));
  const wvPort = 9400 + Math.floor(Math.random() * 400);
  let w = null;
  try {
    for (const c of [A, B]) await require('./phone_restore.js').reverseLink(adb, c.port);
    const inst = arun(['install', '-r', apk], 150000);
    check(`phone: APK installs (${path.basename(apk)})`, /Success/.test(inst.stdout), inst.stdout + inst.stderr);
    sh(`am force-stop ${PKG}`); sh(`pm clear ${PKG}`); sh(`dumpsys deviceidle whitelist +${PKG}`);
    const openLink = async (c) => {
      sh(`am start -W -a android.intent.action.VIEW -d "clauderemote://open?u=${encodeURIComponent(c.url)}" ${PKG}`);
      if (xiaomi) { await sleep(1500); const x = arun(['exec-out', 'uiautomator', 'dump', '/dev/tty'], 40000).stdout || ''; const m = /text="(?:Later|LATER)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(x); if (m) sh(`input tap ${(+m[1] + +m[3]) >> 1} ${(+m[2] + +m[4]) >> 1}`); }
    };
    // The app's page through its inspector (allowed only on a USB-cable player).
    const page = async (c) => waitFor(async () => {
      const pid = sh(`pidof ${PKG}`).trim(); if (!pid) return null;
      arun(['forward', `tcp:${wvPort}`, `localabstract:webview_devtools_remote_${pid}`]);
      const list = await getJson(wvPort, '/json');
      const p = list.find((x) => x.url.startsWith(c.origin)); if (!p) return null;
      if (w) { try { w.close(); } catch {} }
      w = await cdpConnect(p.webSocketDebuggerUrl);
      const ev = async (e) => { const r = await w.send('Runtime.evaluate', { expression: e, returnByValue: true }); return r.result.value; };
      return (await ev(`!!window.mirrorDevices && document.body.innerText.includes(${JSON.stringify(c.title)})`)) ? ev : null;
    }, 25000, 600);

    await openLink(A);
    let ev = await page(A);
    check('phone: the app shows computer A', !!ev);
    if (!ev) return;
    check('phone: the page uses the app\'s list (ClaudeRemoteApp.computers)', await ev('!!(window.ClaudeRemoteApp && ClaudeRemoteApp.computers && ClaudeRemoteApp.openComputer)'));
    await openLink(B);   // as scanning B's QR code
    ev = await page(B);
    check('phone: after B\'s link the app shows computer B', !!ev);
    if (!ev) return;
    const origins = async () => ev('mirrorDevices.list().map((c) => c.origin)');
    check('phone: on B, My computers lists BOTH computers (one list in the app)', JSON.stringify((await origins()).sort()) === JSON.stringify([A.origin, B.origin].sort()), await origins());
    await ev('ACT.computers()');
    const t = Date.now();
    await ev(`[...document.querySelectorAll('[data-computer]')].find((a) => a.getAttribute('href').startsWith(${JSON.stringify(A.origin)})).click()`);
    ev = await page(A);
    check('phone: Open in the sheet switches the app to computer A', !!ev);
    note(`Open -> A's page in the app ${Date.now() - t} ms`);
    if (ev) check('phone: on A both computers are still listed', (await ev('mirrorDevices.list().length')) === 2, await ev('JSON.stringify(mirrorDevices.list())'));
    // The alerts follow: a request on A rings on the phone.
    const hook = spawn(process.execPath, [path.join(root, 'permission_hook.js')], { env: { ...A.env, MINI_PLAYER_BRIDGE: A.bridge, MINI_PLAYER_WAIT_MS: '30000' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    hook.stdin.end(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npm run deploy', description: 'Deploy from the office computer' }, session_id: 'alpha', cwd: 'C:\\demo', hook_event_name: 'PermissionRequest' }));
    const rang = await waitFor(() => notes().find((n) => /Claude needs your OK/.test(n) && /Deploy from the office computer/.test(n)), 15000, 400);
    check('phone: the alerts followed: a request on computer A rings on the phone', !!rang, notes());
    await fetch(`${A.origin}/permission?t=${A.key}`, { method: 'POST', headers: { 'X-Mirror-Key': A.key, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'deny' }) }).catch(() => {});
    try { hook.kill(); } catch {}
  } catch (e) { check('phone part ran to the end', false, e.stack); }
  finally {
    try { if (w) w.close(); } catch {}
    arun(['forward', '--remove', `tcp:${wvPort}`]);
    for (const c of [A, B]) if (c.port) arun(['reverse', '--remove', `tcp:${c.port}`]);
    sh(`am force-stop ${PKG}`); sh(`pm clear ${PKG}`); sh(`dumpsys deviceidle whitelist -${PKG}`);
    sh('input keyevent KEYCODE_HOME');
    try { const back = await require('./phone_restore.js').restore(adb, phoneBefore); console.log(`${back.ok ? 'ok  ' : 'NOTE'}  afterwards: ${back.how}`); } catch (e) { console.log(`NOTE  afterwards: could not reconnect the app (${e.message})`); }
  }
}

(async () => {
  try {
    check('two test computers started', (await startServer(A)) && (await startServer(B)) && A.origin !== B.origin, [A.url, B.url]);
    await browserPart();
    await phonePart();
  } catch (e) { check('test ran to the end', false, e.stack); }
  killAll();
  console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ''}`);
  process.exitCode = fails ? 1 : 0;
  setTimeout(() => process.exit(), 500);
})();
