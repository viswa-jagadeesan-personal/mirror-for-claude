// "Phone anywhere" for REAL: a TEST player (made-up chats, its own bridge and key; the
// person's real player stays private) gets a real Cloudflare quick tunnel
// (https://<words>.trycloudflare.com), and the phone opens it over the internet:
//   cloudflared is fetched from Cloudflare's GitHub releases if missing (tools/);
//   the tunnel comes up with an https address; from this computer the address
//   answers through Cloudflare, refuses no key and a wrong key, and refuses the
//   computer-only switches; the phone (Chrome) opens the link and shows the made-up
//   chat; a permission request on the test player shows on the phone, and Allow
//   sent from the internet side reaches the hook; times are measured; at the end
//   the tunnel and the test player are stopped and nothing is left running.
//   node selftest/tunnel_real_test.js            (not in npm test: uses the internet)
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'tunnel-real-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); return !!ok; };
const note = (s) => console.log('      ' + s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waitFor = async (fn, ms, step = 300) => { const end = Date.now() + ms; for (;;) { let v; try { v = await fn(); } catch { v = null; } if (v || Date.now() > end) return v; await sleep(step); } };
const CHROME = 'com.android.chrome';
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
const arun = (args, timeout = 30000) => spawnSync(adb, args, { encoding: 'utf8', timeout, windowsHide: true });
const sh = (cmd) => (arun(['shell', cmd]).stdout || '');
const screen = () => { let s = ''; for (let i = 0; i < 3 && !/<hierarchy/.test(s); i++) s = arun(['exec-out', 'uiautomator', 'dump', '/dev/tty'], 40000).stdout || ''; return s; };

const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
const dir = path.join(projects, 'C--demo-anywhere'); fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const at = (m) => new Date(Date.now() - m * 60000).toISOString();
fs.writeFileSync(path.join(dir, 'away.jsonl'), [
  { type: 'user', timestamp: at(2), cwd: 'C:\\demo\\anywhere', entrypoint: 'claude-vscode', message: { role: 'user', content: 'Tunnel test chat seen from anywhere' } },
  { type: 'assistant', timestamp: at(1), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } },
].map((l) => JSON.stringify(l)).join('\n') + '\n');
const settingsFile = path.join(work, 'settings.json'); fs.writeFileSync(settingsFile, '{}');
const env = { ...process.env, MIRROR_AUTOSTART_NAME: 'MirrorForClaudeRemoteTEST', MIRROR_AUTOSTART_HOME: path.join(work, 'home'), MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: settingsFile, MIRROR_DOWNLOADS: path.join(work, 'dl') };
const reqJson = (url, opts = {}) => new Promise((res) => { const mod = url.startsWith('https') ? require('https') : http; const r = mod.request(url, { method: opts.method || 'GET', headers: opts.headers || {}, timeout: 20000 }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { let j = null; try { j = JSON.parse(b); } catch {} res({ status: x.statusCode, json: j, body: b }); }); }); r.on('error', (e) => res({ status: 0, body: e.message })); r.on('timeout', () => { r.destroy(); res({ status: 0, body: 'timeout' }); }); r.end(opts.body ? JSON.stringify(opts.body) : undefined); });

(async () => {
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  let said = ''; server.stdout.on('data', (d) => { said += d; }); server.stderr.on('data', (d) => { said += d; });
  let port = 0; let key = '';
  try {
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
    const u = new URL((/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1]); port = Number(u.port); key = u.searchParams.get('t');
    const local = (p, body) => reqJson(`http://127.0.0.1:${port}${p}?t=${key}`, body ? { method: 'POST', headers: { 'X-Mirror-Key': key, 'content-type': 'application/json' }, body } : {});
    let t0 = Date.now();
    let r = await local('/remote', { on: true, download: true });
    check('the tunnel starts (cloudflared fetched if missing)', r.json && r.json.ok, r.body);
    const info = await waitFor(async () => { const x = (await local('/remote')).json; return x && x.url && /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\//.test(x.url) && x.reach === 'yes' ? x : null; }, 120000, 1000);
    check('a public https address that answers from the internet (trycloudflare.com)', !!info, (await local('/remote')).body.slice(0, 300));
    if (!info) return;
    note(`tunnel up and reachable ${Date.now() - t0} ms after turning it on`);
    const link = new URL(info.url); const rkey = link.searchParams.get('t'); const origin = link.origin;
    note(`address: ${origin} (random and temporary)`);
    // From this computer, through Cloudflare
    t0 = Date.now(); r = await reqJson(`${origin}/ping?t=${rkey}`);
    check('through Cloudflare: /ping with the key answers 200', r.status === 200, r.status + ' ' + r.body.slice(0, 80));
    note(`one round trip through Cloudflare ${Date.now() - t0} ms`);
    check('through Cloudflare: no key is refused', [401, 403].includes((await reqJson(`${origin}/ping`)).status));
    check('through Cloudflare: a wrong key is refused', [401, 403].includes((await reqJson(`${origin}/ping?t=${'a'.repeat(64)}`)).status));
    check('through Cloudflare: the page with the key is served', /Mirror for Claude/.test((await reqJson(`${origin}/?t=${rkey}`)).body));
    // Computer-only actions stay refused from the internet (the Wi-Fi / anywhere switches may be
    // changed by a phone already let in: the user's choice of 2026-11-07, as in remote_test.js).
    for (const [p, body] of [['/jump', { path: 'x' }], ['/autocontinue', { on: true }], ['/smart', { action: 'undo' }]]) {
      r = await reqJson(`${origin}${p}?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey, 'content-type': 'application/json' }, body });
      check(`through Cloudflare: ${p} is refused (computer only)`, r.status === 404 || r.status === 403 || (r.json && r.json.ok === false), r.status + ' ' + r.body.slice(0, 120));
    }
    r = await reqJson(`${origin}/remote?t=${rkey}`);
    check('through Cloudflare: the phone is told it came through the tunnel', r.json && r.json.via === 'remote', r.body.slice(0, 120));
    // From the internet: "Start with the computer" and the Wi-Fi link on/off only on the computer (2026-11-12).
    for (const [p, body] of [['/remote', { atLogin: true }], ['/lan', { atLogin: true }], ['/lan', { on: true }]]) {
      r = await reqJson(`${origin}${p}?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey, 'content-type': 'application/json' }, body });
      check(`through Cloudflare: ${p} ${Object.keys(body)[0]} is refused (only on the computer)`, r.json && r.json.ok === false && /only be changed on the computer itself/.test(r.json.error), r.body.slice(0, 160));
    }
    const runTest = spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'MirrorForClaudeRemoteTEST'], { encoding: 'utf8', windowsHide: true }).stdout || '';
    check('through Cloudflare: no startup entry was written', !/REG_SZ/.test(runTest));

    // The phone, over the internet (Chrome)
    const phone = adb && /\tdevice\b/.test(arun(['devices']).stdout || '');
    if (!phone) { console.log('SKIP  phone part: no phone over USB'); return; }
    t0 = Date.now();
    sh(`am start -a android.intent.action.VIEW -d "${info.url}" ${CHROME}`);
    const seen = await waitFor(() => /Tunnel test chat seen from anywhere/.test(screen()), 60000, 1500);
    check('phone: Chrome opens the address and shows the test chat (over the internet)', !!seen);
    note(`phone page with the chat ${Date.now() - t0} ms after opening the link (incl. reading the screen ~4 s)`);
    const phoneSeen = await waitFor(async () => { const x = (await local('/remote')).json; return x && x.phones && x.phones.length ? x.phones : null; }, 15000, 500);
    check('the test player sees the phone connected through the tunnel', !!phoneSeen, (await local('/remote')).body.slice(0, 200));
    // A request on the test player: on the phone's page, answered from the internet side.
    const hook = spawn(process.execPath, [path.join(root, 'permission_hook.js')], { env: { ...env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_WAIT_MS: '60000' }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let hookOut = ''; hook.stdout.on('data', (d) => { hookOut += d; });
    t0 = Date.now();
    hook.stdin.end(JSON.stringify({ tool_name: 'mcp__tunnel__test_step', tool_input: { note: 'tunnel-real-test' }, session_id: 'away', cwd: 'C:\\demo\\anywhere', hook_event_name: 'PermissionRequest' }));
    const onPhone = await waitFor(() => { const x = screen(); return /Allow/.test(x) && /test_step|tunnel/i.test(x) ? x : null; }, 30000, 1000);
    check('phone: the Allow box for the request shows on the phone\'s page', !!onPhone);
    note(`request -> on the phone ${Date.now() - t0} ms (incl. reading the screen)`);
    t0 = Date.now();
    r = await reqJson(`${origin}/permission?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey, 'content-type': 'application/json' }, body: { action: 'allow' } });
    const answered = await waitFor(() => /"behavior":"allow"/.test(hookOut), 15000, 200);
    check('Allow sent through the internet reaches the hook (allow)', !!answered && r.json && r.json.ok, r.body + ' | ' + hookOut);
    note(`Allow through Cloudflare -> hook answered ${Date.now() - t0} ms`);
    sh('input keyevent KEYCODE_HOME');
  } catch (e) { check('test ran to the end', false, e.stack); }
  finally {
    try { if (port) await reqJson(`http://127.0.0.1:${port}/remote?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key, 'content-type': 'application/json' }, body: { on: false } }); } catch {}
    await sleep(1500);
    try { process.platform === 'win32' ? spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : server.kill(); } catch {}
    await sleep(1000);
    const left = process.platform === 'win32' ? (spawnSync('powershell', ['-NoProfile', '-Command', "@(Get-CimInstance Win32_Process -Filter \"Name='cloudflared.exe'\" | Where-Object { $_.CommandLine -match '" + String(port || 'none') + "' -or $_.CommandLine -match 'tunnel-real-' }).Count"], { encoding: 'utf8', windowsHide: true }).stdout || '0').trim() : '0';
    check('afterwards: no cloudflared of this test left running', left === '0', left);
    console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ''}`);
    process.exitCode = fails ? 1 : 0;
    setTimeout(() => process.exit(), 300);
  }
})();
