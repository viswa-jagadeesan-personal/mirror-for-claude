// Phone anywhere, end to end, without the real internet: the browser player's
// server with the stand-in cloudflared (tunnel_standin.js), whose door plays
// "the internet" (public host name, Cf-Connecting-IP like Cloudflare). A
// pretend ntfy server catches the link sent to the phone. Real hooks answer
// through the remote; headless Chrome opens the page as a phone would (through
// the door as its proxy) and the computer's own page drives the sheet.
// Made-up chats only.   node selftest/remote_test.js [picture folder]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const standin = path.join(__dirname, 'tunnel_standin.js');
const outDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'remote_test'));
fs.mkdirSync(outDir, { recursive: true });
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-test-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo-site'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const settingsFile = path.join(work, 'settings.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0;
const strays = [];   // programs this test starts on purpose outside the server (ended at the end)
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); };
const waitFor = async (fn, ms, step = 80) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(step); } return null; };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
function ask(url, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method, headers: body !== undefined ? { 'Content-Type': 'application/json', ...headers } : headers, timeout: 8000 }, (res) => {
      let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch {} resolve({ status: res.statusCode, body: b, json: j, headers: res.headers }); });
    });
    req.on('error', (e) => resolve({ status: 0, body: e.code || e.message })); req.on('timeout', () => req.destroy());
    req.end(body !== undefined ? JSON.stringify(body) : undefined);
  });
}
// A live stream of the page's state through a given door.
function stream(url, headers = {}) {
  const ev = []; const u = new URL(url); let ended = false;
  const req = http.get({ host: u.hostname, port: u.port, path: u.pathname + u.search, headers }, (res) => {
    ev.status = res.statusCode; let buf = '';
    res.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const chunk = buf.slice(0, i); buf = buf.slice(i + 2); const m = /^data: (.*)$/m.exec(chunk); if (m) { try { ev.push(JSON.parse(m[1])); } catch {} } } });
    res.on('end', () => { ended = true; }); res.on('close', () => { ended = true; });
  });
  req.on('error', () => { ended = true; });
  return { ev, ended: () => ended, close: () => req.destroy() };
}

const at = (m) => new Date(Date.now() - m * 60000).toISOString();
const U = (text, m) => ({ type: 'user', timestamp: at(m), cwd: 'C:\\demo\\site', entrypoint: 'claude-vscode', message: { role: 'user', content: text } });
const A = (m, stop, text) => ({ type: 'assistant', timestamp: at(m), message: { model: 'claude-opus-5-5', stop_reason: stop, content: [{ type: 'text', text }] } });
const rec = path.join(projects, 'C--demo-site', 'chat-one.jsonl');
fs.writeFileSync(rec, [U('Check the remote', 3), A(2, 'end_turn', 'Remote demo answer.')].map((x) => JSON.stringify(x)).join('\n') + '\n');

(async () => {
  const proxyPort = await freePort();
  const door = `http://127.0.0.1:${proxyPort}`;   // "the internet"
  // pretend ntfy
  const ntfy = []; const ntfySrv = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { ntfy.push({ url: req.url, headers: req.headers, body: b }); res.end('{}'); }); }).listen(0, '127.0.0.1');
  await new Promise((r) => ntfySrv.once('listening', r));
  fs.writeFileSync(settingsFile, JSON.stringify({ ntfy: 'test-topic-remote' }));
  const env = { ...process.env, MIRROR_AUTOSTART_NAME: 'MirrorForClaudeRemoteTEST', MIRROR_AUTOSTART_HOME: path.join(work, 'home'), MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: settingsFile, MIRROR_CLOUDFLARED: standin, MIRROR_NTFY_URL: `http://127.0.0.1:${ntfySrv.address().port}`, MIRROR_REMOTE_REACH_BASE: door, STANDIN_PROXY_PORT: String(proxyPort), MIRROR_TUNNEL_RETRY_MS: '300', MIRROR_REMOTE_REACH_MS: '250', MIRROR_DOWNLOADS: path.join(work, 'dl'), MIRROR_SEARCH_INDEX: path.join(work, 'index'), MIRROR_TOOLS_DIR: path.join(work, 'tools') };
  let server = null;
  const startServer = async (extra = []) => {
    const child = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--bridge', bridge, '--projects', projects, ...extra], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
    let said = ''; child.stdout.on('data', (d) => { said += d; }); child.stderr.on('data', (d) => { said += d; });
    await waitFor(() => /MIRROR_WEB_URL/.test(said), 10000);
    const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1] || '';
    return { child, url, base: url.split('?')[0].replace(/\/$/, ''), key: (url.match(/t=([0-9a-f]+)/) || [])[1] };
  };
  const logText = () => { try { return fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8'); } catch { return ''; } };
  try {
    server = await startServer(['--stay']);
    const { base, key } = server;
    const L = (p, o = {}) => ask(`${base}${p}${p.includes('?') ? '&' : '?'}t=${key}`, { ...o, headers: { 'X-Mirror-Key': key, ...(o.headers || {}) } });
    check('server started', !!key, server.url);

    // ---- off at first
    let r = await L('/remote');
    check('off at first, cloudflared found (stand-in)', r.json && r.json.on === false && r.json.installed === true && r.json.hasNtfy === true, r.body);
    r = await ask(`${door}/?t=x`);
    check('off: nothing answers from "the internet"', r.status === 0 || r.status >= 500, r.status);
    r = await ask(`${base}/remote?t=${key}`, { method: 'POST', body: { on: true } });
    check('turning on needs the window\'s own header (other web pages cannot)', r.status === 403, r.status);

    // ---- on
    const t0 = Date.now();
    r = await L('/remote', { method: 'POST', body: { on: true } });
    check('turned on from this computer', r.json && r.json.ok, r.body);
    const info = await waitFor(async () => { const x = (await L('/remote')).json; return x && x.reach === 'yes' && x; }, 15000);
    check('address ready and checked from "the internet"', !!info, JSON.stringify(info));
    console.log(`      ready in ${Date.now() - t0} ms`);
    const link = info ? info.url : '';
    const rkey = (link.match(/\?t=([0-9a-f]+)$/) || [])[1] || '';
    check('link = https://<words>.trycloudflare.com/?t=<64-letter key>', /^https:\/\/[0-9a-f]{8}-test-words\.trycloudflare\.com\/\?t=[0-9a-f]{64}$/.test(link), link);
    check('the remote key is not the window\'s key or the Wi-Fi key', rkey && rkey !== key, rkey);
    check('QR code drawn', info && /^<svg/.test(info.svg) && info.svg.length > 1000);
    check('remote key kept in bridge/remote.json', readJson(path.join(bridge, 'remote.json')).token === rkey);
    const doorPort = Number((/remote on \(quick tunnel, door (\d+)\)/.exec(logText()) || [])[1]);
    check('the remote door is its own listener on 127.0.0.1', doorPort > 0 && doorPort !== Number(new URL(base).port), doorPort);

    // ---- link to the phone
    const sent = await waitFor(() => ntfy.length && ntfy[0], 5000);
    check('the link went to the phone (ntfy topic)', sent && sent.url === '/test-topic-remote' && sent.headers.click === link, sent && JSON.stringify(sent.headers));
    check('... titled for the person, tap opens the player', sent && /phone/i.test(sent.headers.title) && /Mirror for Claude/.test(sent.headers.title) && /mobile data/.test(sent.body));
    await sleep(800);
    check('... only once per address', ntfy.length === 1, ntfy.length);

    // ---- as a phone on mobile data
    const P = (p, o = {}) => ask(`${door}${p}`, o);
    r = await P(`/?t=${rkey}`);
    check('phone: the page opens through "the internet"', r.status === 200 && /<html/i.test(r.body) && /default-src 'self'/.test(r.headers['content-security-policy'] || ''), r.status);
    r = await P(`/state?t=${rkey}`);
    check('phone: the chats come through', r.json && r.json.chats && r.json.chats.length === 1, r.body.slice(0, 200));
    r = await P('/state');
    check('phone: no key -> refused', r.status === 403);
    r = await P(`/state?t=${key}`);
    check('phone: the computer\'s own window key does NOT work from outside', r.status === 403);
    r = await P(`/state?t=${rkey.slice(0, 63)}${rkey[63] === '0' ? '1' : '0'}`);
    check('phone: a key one letter off -> refused', r.status === 403);
    r = await ask(`http://127.0.0.1:${doorPort}/state?t=${rkey}`);
    check('the door itself with a 127.0.0.1 host is refused (web pages on this computer cannot use it)', r.status === 403 && /host/.test(r.body), r.body);
    r = await ask(`http://127.0.0.1:${doorPort}/state?t=${rkey}`, { headers: { Host: 'evil.example.com' } });
    check('a wrong host name is refused', r.status === 403);
    for (const [p, body] of [['/jump', { path: rec }], ['/autocontinue', { on: true }], ['/smart', { action: 'undo' }]]) {
      r = await P(`${p}?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey }, body });
      check(`phone: ${p} is only for the computer itself`, r.status === 404 || (r.json && r.json.ok === false), r.status + ' ' + r.body);
    }
    // The Wi-Fi / anywhere switches: a phone already let in may see and change them (asked 2026-11-07).
    r = await P(`/remote?t=${rkey}`);
    check('phone: sees the Phone anywhere state, told it came through the tunnel', r.status === 200 && r.json && r.json.on === true && r.json.via === 'remote', r.status + ' ' + r.body);
    r = await P(`/lan?t=${rkey}`);
    check('phone: sees the Wi-Fi state', r.status === 200 && r.json && r.json.via === 'remote', r.status + ' ' + r.body);
    r = await P(`/qr.png?for=remote&t=${rkey}`);
    check('phone: the PNG QR picture stays computer-only', r.status === 404, r.status);
    r = await P(`/links?t=${rkey}`);
    check('phone: gets the computer\'s addresses (its own anywhere link included)', r.status === 200 && r.json && r.json.links.some((l) => l.includes(rkey)), r.body);
    r = await P(`/remote?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey }, body: { notify: true } });
    check('phone: may change a Phone anywhere option', r.json && r.json.ok === true, r.body);
    // From the internet: "Start with the computer" (a Windows startup entry) and the Wi-Fi link
    // on/off only on the computer itself (user's choice, 2026-11-12). Nothing may be written.
    const runValue = () => process.platform === 'win32' ? /REG_SZ/.test(spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', env.MIRROR_AUTOSTART_NAME], { encoding: 'utf8', windowsHide: true }).stdout || '') : fs.existsSync(process.platform === 'darwin' ? path.join(env.MIRROR_AUTOSTART_HOME, 'Library', 'LaunchAgents', `com.mirrorforclaude.${env.MIRROR_AUTOSTART_NAME}.plist`) : path.join(env.MIRROR_AUTOSTART_HOME, '.config', 'autostart', `${env.MIRROR_AUTOSTART_NAME}.desktop`));
    for (const [p, body, what] of [['/remote', { atLogin: true }, 'Start with the computer (anywhere sheet)'], ['/lan', { atLogin: true }, 'Start with the computer (Wi-Fi sheet)'], ['/lan', { on: true }, 'turning the Wi-Fi link on'], ['/lan', { on: false }, 'turning the Wi-Fi link off']]) {
      r = await P(`${p}?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey }, body });
      check(`phone through the tunnel: ${what} is refused, with the reason`, r.json && r.json.ok === false && /only be changed on the computer itself/.test(r.json.error), r.body);
    }
    check('phone through the tunnel: no startup entry was written', !runValue());
    r = await P(`/remote?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey }, body: { notify: true } });
    check('phone through the tunnel: other anywhere options still change', r.json && r.json.ok === true, r.body);
    r = await L('/remote', { method: 'POST', body: { atLogin: true } });
    check('this computer: Start with the computer still works', r.json && r.json.ok === true && runValue(), r.body);
    r = await L('/remote', { method: 'POST', body: { atLogin: false } });
    check('this computer: and turns off again (test entry removed)', r.json && r.json.ok === true && !runValue(), r.body);
    r = await L('/remote');
    check('the remote is still on after those tries', r.json.on === true);
    r = await P(`/follow?t=${rkey}`, { method: 'POST', body: {} });
    check('phone: a POST without the header is refused', r.status === 403);
    r = await P(`/follow?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey }, body: { path: rec } });
    check('phone: can follow a chat', r.json && r.json.ok);
    r = await P(`/follow?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey }, body: { x: 'a'.repeat(250000) } });
    check('phone: a huge body is refused', r.status === 413 || r.status === 0, r.status);
    r = await P(`/state?t=${rkey}`);
    check('phone: still served right after a refused huge body', r.status === 200, r.status);
    r = await L('/remote');
    check('the phone\'s real address is noted (from Cloudflare\'s header)', r.json.phones.includes('203.0.113.7'), JSON.stringify(r.json.phones));

    // ---- live stream through the tunnel, and a real permission request answered from the phone
    const s1 = stream(`${door}/events?t=${rkey}`);
    await waitFor(() => s1.ev.length, 5000);
    check('phone: live updates come through', s1.ev.length >= 1 && s1.ev[0].chats.length === 1, `events ${s1.ev.length}, status ${s1.ev.status}, ended ${s1.ended()}`);
    check('phone: a connected phone counts as an open player (hooks wait for it)', fs.existsSync(path.join(bridge, 'player_alive.txt')));
    fs.appendFileSync(rec, JSON.stringify(A(0, 'end_turn', 'NEW LINE FOR THE PHONE')) + '\n');
    const got = await waitFor(() => s1.ev.some((e) => JSON.stringify(e).includes('NEW LINE FOR THE PHONE')), 6000);
    check('phone: a new reply arrives live', !!got);
    // Speed: from Claude Code writing a line to the phone having it (through "the internet").
    const lags = [];
    for (let i = 0; i < 12; i++) {
      const word = `SPEED-${i}-${Date.now()}`; const t = process.hrtime.bigint();
      fs.appendFileSync(rec, JSON.stringify(A(0, 'end_turn', word)) + '\n');
      const ok = await waitFor(() => s1.ev.some((e) => JSON.stringify(e).includes(word)), 3000, 2);
      lags.push(ok ? Number(process.hrtime.bigint() - t) / 1e6 : 9999);
      await sleep(120 + Math.random() * 200);
    }
    lags.sort((a, b) => a - b);
    console.log(`      speed: record line -> phone, median ${lags[6].toFixed(0)} ms, slowest ${lags[11].toFixed(0)} ms (12 lines)`);
    check('speed: a new line reaches the phone within 120 ms (median), like Mirror for Claude', lags[6] < 120, lags.map((x) => x.toFixed(0)).join(' '));
    // The app's light alert stream: small, no conversation, live.
    const al = stream(`${door}/alerts?t=${rkey}`);
    await waitFor(() => al.ev.length, 5000);
    const a0 = al.ev[0] || {};
    check('alerts: the app\'s light stream comes through the tunnel', Array.isArray(a0.chats) && a0.chats.length === 1 && 'permission' in a0, JSON.stringify(a0).slice(0, 200));
    check('alerts: small (no conversation inside)', JSON.stringify(a0).length < 1500 && !JSON.stringify(a0).includes('NEW LINE FOR THE PHONE') && !('items' in a0), JSON.stringify(a0).length);
    check('alerts: carries the newest address for the app', /^https:\/\/.*trycloudflare\.com\/\?t=[0-9a-f]{64}$/.test(a0.link || ''), a0.link);
    const hookEnv = { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: path.join(work, 'hook_settings.json'), MINI_PLAYER_WAIT_MS: '20000' };
    fs.writeFileSync(path.join(work, 'hook_settings.json'), '{}');
    const runHook = (file, input) => new Promise((resolve) => { const h = spawn(process.execPath, [path.join(root, file)], { env: hookEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let out = ''; h.stdout.on('data', (d) => { out += d; }); h.on('exit', () => resolve(out)); h.stdin.end(JSON.stringify(input)); });
    let hook = runHook('permission_hook.js', { tool_name: 'Bash', tool_input: { command: 'npm run build', description: 'Build the site' }, session_id: 'chat-one', cwd: 'C:\\demo\\site', hook_event_name: 'PermissionRequest' });
    const perm = await waitFor(() => { const e = s1.ev[s1.ev.length - 1]; return e && e.permission; }, 6000);
    check('phone: the Allow box reaches the phone', perm && perm.words === 'Build the site', JSON.stringify(perm));
    const ap = await waitFor(() => { const e = al.ev[al.ev.length - 1]; return e && e.permission; }, 3000, 5);
    check('alerts: the request reaches the app\'s light stream too', ap && ap.tool === 'Bash' && /Build the site/.test(ap.words), JSON.stringify(ap));
    al.close();
    r = await P(`/permission?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey }, body: { action: 'allow' } });
    let out = await hook;
    check('phone: Allow from the phone -> Claude gets "allow"', r.json && r.json.ok && /"behavior":"allow"/.test(out), out);
    hook = runHook('question_hook.js', { tool_name: 'AskUserQuestion', tool_use_id: 'q-r', session_id: 'chat-one', tool_input: { questions: [{ question: 'Which colour?', header: 'Colour', options: [{ label: 'Blue' }, { label: 'Green' }] }] }, hook_event_name: 'PermissionRequest' });
    await waitFor(() => { const e = s1.ev[s1.ev.length - 1]; return e && e.question; }, 6000);
    r = await P(`/question?t=${rkey}`, { method: 'POST', headers: { 'X-Mirror-Key': rkey }, body: { answers: { 'Which colour?': 'Green' } } });
    out = await hook;
    check('phone: a question answered from the phone', /Green/.test(out), out + ' ' + r.body);

    // ---- wrong keys block that address, not the others
    for (let i = 0; i < 10; i++) await P(`/state?t=${'0'.repeat(64)}`, { headers: { 'X-Test-Ip': '198.51.100.9' } });
    r = await P(`/state?t=${rkey}`, { headers: { 'X-Test-Ip': '198.51.100.9' } });
    check('10 wrong keys -> that address is blocked, even with the right key', r.status === 429 && r.headers['retry-after'] === '900', r.status);
    r = await P(`/state?t=${rkey}`, { headers: { 'X-Test-Ip': '198.51.100.10' } });
    check('... another address still gets in', r.status === 200);
    check('... the block is noted', /198\.51\.100\.9 blocked/.test(logText()) && (await L('/remote')).json.blocked === 1);
    for (let i = 0; i < 9; i++) await P(`/state?t=bad`, { headers: { 'X-Test-Ip': '198.51.100.11' } });
    r = await P(`/state?t=${rkey}`, { headers: { 'X-Test-Ip': '198.51.100.11' } });
    check('... 9 wrong keys are not yet a block', r.status === 200);

    // ---- the tunnel drops: comes back with a new address, the phone gets it
    const tpid = readJson(path.join(bridge, 'remote.json')).pid;
    check('tunnel process noted (for clean-up after a crash)', tpid > 0 && pidAlive(tpid), tpid);
    process.kill(tpid);
    const back = await waitFor(async () => { const x = (await L('/remote')).json; return x && x.reach === 'yes' && x.url !== link && x; }, 15000);
    check('drop: the tunnel comes back by itself with a new address', !!back, JSON.stringify(back && back.url));
    const sent2 = await waitFor(() => ntfy.length >= 2 && ntfy[1], 5000);
    check('drop: the new link goes to the phone', sent2 && back && sent2.headers.click === back.url, sent2 && sent2.headers.click);
    check('drop: the same key (a phone only needs the new address)', back && back.url.endsWith(rkey));

    // ---- new key
    const s2 = stream(`${door}/events?t=${rkey}`); await waitFor(() => s2.ev.length, 4000);
    r = await L('/remote', { method: 'POST', body: { newKey: true } });
    const nk = (await L('/remote')).json;
    const nkey = (nk.url.match(/\?t=([0-9a-f]+)$/) || [])[1];
    check('new key made', r.json.ok && nkey && nkey !== rkey);
    check('new key: the old link stops working', (await P(`/state?t=${rkey}`, { headers: { 'X-Test-Ip': '192.0.2.1' } })).status === 403);
    check('new key: the new link works', (await P(`/state?t=${nkey}`)).status === 200);
    await waitFor(() => s2.ended(), 3000);
    check('new key: phones still connected with the old key are cut off', s2.ended());
    const sent3 = await waitFor(() => ntfy.find((n) => n.headers.click && n.headers.click.endsWith(nkey)), 5000);
    check('new key: the new link goes to the phone', !!sent3);

    // ---- options
    r = await L('/remote', { method: 'POST', body: { notify: false } });
    check('option: phone link off saved', readJson(settingsFile).remoteNotify === false && (await L('/remote')).json.notify === false);
    r = await L('/remote', { method: 'POST', body: { keep: true } });
    check('option: keep it on saved', readJson(settingsFile).remote === true && (await L('/remote')).json.keep === true);

    // ---- turn off
    const tpidLive = readJson(path.join(bridge, 'remote.json')).pid;
    r = await L('/remote', { method: 'POST', body: { on: false } });
    await sleep(500);
    check('off: turned off', r.json.ok && (await L('/remote')).json.on === false);
    check('off: the tunnel process ended', tpidLive > 0 && !pidAlive(tpidLive) && readJson(path.join(bridge, 'remote.json')).pid === 0, tpidLive);
    r = await ask(`http://127.0.0.1:${doorPort}/state?t=${nkey}`);
    check('off: the remote door is closed', r.status === 0, r.status);
    check('off: the phone\'s live stream ended', s1.ended());
    // Turning it off also unticks "Keep it on" (it must not come back by itself after you switched it off).
    check('off: "Keep it on" is unticked too', readJson(settingsFile).remote === false && (await L('/remote')).json.keep === false, JSON.stringify(readJson(settingsFile)));
    await L('/remote', { method: 'POST', body: { keep: true } });
    check('off: the computer\'s own window still works', (await L('/state')).status === 200);
    s1.close(); s2.close();
    server.child.kill(); await sleep(500);

    // ---- "Keep it on": a new start turns the remote on by itself, and the server stays
    const before = ntfy.length;
    server = await startServer(['--linger-ms', '800']);
    const L2 = (p, o = {}) => ask(`${server.base}${p}?t=${server.key}`, { ...o, headers: { 'X-Mirror-Key': server.key } });
    const kept = await waitFor(async () => { const x = (await L2('/remote')).json; return x && x.reach === 'yes' && x; }, 15000);
    check('keep: on again by itself after a restart', !!kept);
    check('keep: same key as before (saved links keep working with a fixed address)', kept && kept.url.endsWith(nkey));
    await sleep(800);
    check('keep: phone link off -> nothing sent', ntfy.length === before, ntfy.length - before);
    await sleep(1500);
    check('keep: the server stays without any window while the remote is on', pidAlive(server.child.pid));
    await L2('/remote', { method: 'POST', body: { on: false } });
    const gone = await waitFor(() => !pidAlive(server.child.pid), 6000);
    check('keep: once off and no window, the server stops as usual', !!gone);

    // ---- a tunnel left over from a crash is ended before a new one starts
    // ("Turn off" above unticked "Keep it on"; ticked again so the next start turns it on.)
    fs.writeFileSync(settingsFile, JSON.stringify({ ...readJson(settingsFile), remote: true }));
    server = await startServer(['--stay']);
    const L3 = (p, o = {}) => ask(`${server.base}${p}?t=${server.key}`, { ...o, headers: { 'X-Mirror-Key': server.key } });
    await waitFor(async () => ((await L3('/remote')).json || {}).reach === 'yes', 15000);
    server.child.kill(); await sleep(600);   // a crash: no clean-up
    // On Windows the tunnel dies with its parent (Node's job object); on Mac / Linux
    // it lives on. A tunnel started on its own stands in for that left-over one.
    const lone = spawn(process.execPath, [standin, 'tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:9'], { detached: true, stdio: 'ignore', windowsHide: true, env: { ...env, STANDIN_PROXY_PORT: '0' } });
    lone.unref(); strays.push(lone.pid); await sleep(400);
    fs.writeFileSync(path.join(bridge, 'remote.json'), JSON.stringify({ ...readJson(path.join(bridge, 'remote.json')), pid: lone.pid }));
    const orphan = lone.pid;
    check('crash: the old tunnel is still running', pidAlive(orphan));
    server = await startServer(['--stay']);
    const L4 = (p, o = {}) => ask(`${server.base}${p}?t=${server.key}`, { ...o, headers: { 'X-Mirror-Key': server.key } });
    await waitFor(async () => ((await L4('/remote')).json || {}).reach === 'yes', 20000);
    check('crash: the left-over tunnel was ended on the next start', !pidAlive(orphan) && /ended a left-over tunnel/.test(logText()), `orphan ${orphan} alive ${pidAlive(orphan)}; log: ${logText().split('\n').filter((l) => /remote/.test(l)).slice(-6).join(' | ')}`);
    // a different program with that number is never ended
    const other = spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 120000)'], { windowsHide: true });
    const cur = readJson(path.join(bridge, 'remote.json'));
    await L4('/remote', { method: 'POST', body: { on: false } });
    fs.writeFileSync(path.join(bridge, 'remote.json'), JSON.stringify({ ...cur, pid: other.pid }));
    await L4('/remote', { method: 'POST', body: { on: true } });
    await sleep(1500);
    check('crash clean-up never ends an unrelated program', pidAlive(other.pid));
    other.kill();

    // ---- not installed: asks first, then downloads (pretend server with a fake file -> refused)
    await L4('/remote', { method: 'POST', body: { on: false } });
    server.child.kill(); await sleep(400);
    env.MIRROR_CLOUDFLARED = ''; env.MIRROR_CLOUDFLARED_URL = 'http://127.0.0.1:9/nothing';
    fs.writeFileSync(settingsFile, JSON.stringify({ ntfy: 'test-topic-remote' }));
    server = await startServer(['--stay']);
    const L5 = (p, o = {}) => ask(`${server.base}${p}?t=${server.key}`, { ...o, headers: { 'X-Mirror-Key': server.key } });
    r = await L5('/remote');
    check('not installed: the page is told', r.json.installed === false);
    r = await L5('/remote', { method: 'POST', body: { on: true } });
    check('not installed: turning on asks before downloading', r.json.ok === false && r.json.need === 'download', r.body);
    r = await L5('/remote', { method: 'POST', body: { on: true, download: true } });
    check('not installed: a failed download is said plainly', r.json.ok === false && /download/i.test(r.json.error), r.body);
    check('not installed: stays off', (await L5('/remote')).json.on === false);
    env.MIRROR_CLOUDFLARED = standin; delete env.MIRROR_CLOUDFLARED_URL;
    server.child.kill(); await sleep(300);

    // ---- fixed address needs its settings
    fs.writeFileSync(settingsFile, JSON.stringify({ remoteTunnelToken: 'tok' }));
    server = await startServer(['--stay']);
    const L6 = (p, o = {}) => ask(`${server.base}${p}?t=${server.key}`, { ...o, headers: { 'X-Mirror-Key': server.key } });
    r = await L6('/remote', { method: 'POST', body: { on: true } });
    check('fixed address without hostname / port -> says what is missing', r.json.ok === false && /remoteHostname/.test(r.json.error), r.body);
    const fixedPort = await freePort();
    fs.writeFileSync(settingsFile, JSON.stringify({ remoteTunnelToken: 'tok', remoteHostname: 'claude.example.com', remotePort: fixedPort }));
    env.STANDIN_ORIGIN = `http://127.0.0.1:${fixedPort}`; env.STANDIN_FIXED_HOST = 'claude.example.com';
    server.child.kill(); await sleep(300);
    server = await startServer(['--stay']);
    const L7 = (p, o = {}) => ask(`${server.base}${p}?t=${server.key}`, { ...o, headers: { 'X-Mirror-Key': server.key } });
    await L7('/remote', { method: 'POST', body: { on: true } });
    const fx = await waitFor(async () => { const x = (await L7('/remote')).json; return x && x.reach === 'yes' && x; }, 15000);
    check('fixed address: the link uses the own hostname', fx && fx.url === `https://claude.example.com/?t=${nkey}` && fx.fixed, fx && fx.url);
    check('fixed address: the phone gets in', (await P(`/state?t=${nkey}`)).status === 200);
    await L7('/remote', { method: 'POST', body: { on: false } });
    server.child.kill(); await sleep(300);
    fs.writeFileSync(settingsFile, JSON.stringify({ ntfy: 'test-topic-remote' }));

    // ---- the page: the computer's sheet and a phone's browser (headless Chrome)
    await pageChecks(env, startServer, door, check);
  } catch (e) { check('no crash', false, e.stack); }
  finally {
    try { server && server.child.kill(); } catch {}
    const saved = readJson(path.join(bridge, 'remote.json')); if (saved && saved.pid && pidAlive(saved.pid)) { try { process.kill(saved.pid); } catch {} }
    // The stand-in "left-over tunnel" of the crash check is ended even when that check failed (no leftovers).
    for (const pid of strays) if (pidAlive(pid)) { try { process.kill(pid); } catch {} }
    ntfySrv.close();
  }
  console.log(`remote: ${checks} checks, ${fails} failed. Pictures: ${outDir}`);
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();

async function pageChecks(env, startServer, door, check) {
  const smart = require('../smart.js');
  const { connect } = require('./web_visual.js');
  const browser = smart.findBrowser();
  if (!browser || typeof WebSocket === 'undefined') { console.log('SKIP  page checks (no Chrome / Edge or Node < 22)'); return; }
  const server = await startServer(['--stay']);
  const launch = async (name, extra) => {
    const profile = path.join(work, name);
    const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', ...extra, 'about:blank'], { stdio: 'ignore', windowsHide: true });
    let port = '';
    for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
    const cdp = await connect(`ws://127.0.0.1:${port[0]}${port[1].trim()}`);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => cdp.send(m, p, s);
    await send('Page.enable'); await send('Runtime.enable');
    // confirm() is answered "yes" like a person would
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.confirm = () => true;' });
    const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
    const shot = async (file) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, file + '.png'), Buffer.from(r.data, 'base64')); };
    return { chrome, cdp, send, run, shot };
  };
  const pc = await launch('pc', []);
  try {
    await pc.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 760, deviceScaleFactor: 1, mobile: false });
    await pc.send('Page.navigate', { url: server.url }); await sleep(1500);
    const item = await pc.run(`(async () => { document.getElementById('bGear').click(); await new Promise(r => setTimeout(r, 300)); const b = document.querySelector('[data-menu="remote"]'); if (!b) return 'no item'; b.click(); await new Promise(r => setTimeout(r, 700)); return document.getElementById('sheet').innerText; })()`);
    check('page: gear menu has "Phone anywhere (mobile data)" and it opens the sheet', /Phone anywhere/.test(item) && /mobile data/.test(item) && /Keep it on/.test(item) && /Start when this computer starts/.test(item) && /Send the link to my phone/.test(item), item);
    await pc.shot('remote_1_sheet_off');
    await pc.run(`document.getElementById('remoteOn').click()`);
    const ready = await waitFor(async () => pc.run(`!!document.querySelector('#sheet .qrbox svg') && document.getElementById('sheet').innerText`), 15000);
    check('page: Turn on -> QR code and the https link', ready && /trycloudflare\.com\/\?t=[0-9a-f]{64}/.test(ready) && /Works from the internet/.test(ready), ready);
    await pc.shot('remote_2_sheet_on');
    const qrOk = await pc.run(`(() => { const r = document.querySelector('#sheet .qrbox').getBoundingClientRect(); return r.width >= 150 && r.right <= innerWidth && r.left >= 0; })()`);
    check('page: the QR code is big enough and on screen', qrOk);
    const keepClick = await pc.run(`(async () => { const c = document.querySelector('[data-remote="keep"]'); c.click(); await new Promise(r => setTimeout(r, 500)); return c.checked; })()`);
    check('page: the "Keep it on" tick box saves', keepClick && readJson(settingsFile).remote === true);
    await pc.run(`(async () => { const c = document.querySelector('[data-remote="keep"]'); c.click(); await new Promise(r => setTimeout(r, 500)); })()`);
    const linkNow = await pc.run(`document.querySelector('#sheet .what').textContent`);
    const host = new URL(linkNow).host; const rk = new URL(linkNow).searchParams.get('t');

    // a phone on mobile data: Chrome sends everything to "the internet" door
    // Chrome 157 upgrades http://<words>.trycloudflare.com to https first (HTTPS-Upgrades) and the
    // plain-http stand-in cannot answer that: net::ERR_BLOCKED_BY_CLIENT (found 2026-11-13; a .test
    // name is exempt). A real tunnel IS https (tunnel_real_test.js), so only the stand-in phone turns it off.
    const phone = await launch('phone', [`--proxy-server=http://127.0.0.1:${new URL(door).port}`, '--proxy-bypass-list=<-loopback>', '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2,HttpsFirstModeForEngagedSites,HttpsFirstModeWithEngagementHeuristic']);
    try {
      await phone.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
      await phone.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      const nav = await phone.send('Page.navigate', { url: `http://${host}/?t=${rk}` });
      if (nav && nav.errorText) console.log(`      phone page: Chrome says ${nav.errorText}`);
      // Until the chat shows (a busy laptop took longer than the old fixed 2 s through the stand-in tunnel).
      let txt = '';
      for (let i = 0; i < 60; i++) { await sleep(250); try { txt = await phone.run(`document.body ? document.body.innerText : ''`); } catch { txt = ''; } if (/Remote demo answer|NEW LINE FOR THE PHONE|Check the remote/.test(txt)) break; }
      const seenWhere = /Remote demo answer|NEW LINE FOR THE PHONE|Check the remote/.test(txt) ? '' : await phone.run(`location.href + ' | ' + document.title + ' | ' + (document.documentElement ? document.documentElement.outerHTML.slice(0, 300) : '')`).catch((e) => e.message);
      check('phone page: opens with the chat (through the tunnel)', /Remote demo answer|NEW LINE FOR THE PHONE|Check the remote/.test(txt), txt.slice(0, 300) + ' | loaded: ' + seenWhere);
      await phone.shot('remote_3_phone');
      const menu = await phone.run(`(async () => { document.getElementById('bGear').click(); await new Promise(r => setTimeout(r, 300)); return document.body.innerText; })()`);
      check('phone page: Phone anywhere and Wi-Fi items are on the phone too (asked 2026-11-07), still no jump', /Phone anywhere/.test(menu) && /Phone over Wi-Fi/.test(menu) && !(await phone.run(`!!document.querySelector('[data-jump]')`)), menu.slice(0, 300));
      await phone.shot('remote_4_phone_menu');
      const sheetSeen = await pc.run(`(async () => { await new Promise(r => setTimeout(r, 2000)); return document.getElementById('sheet').innerText; })()`);
      check('page: the computer sees "Phone connected"', /Phone connected: 203\.0\.113\.7/.test(sheetSeen), sheetSeen);
      // Turn off on the computer -> the phone's page loses the player
      await pc.run(`document.getElementById('remoteOff').click()`); await sleep(1500);
      const offSheet = await pc.run(`document.getElementById('sheet').innerText`);
      check('page: Turn off -> back to the off sheet', /Turn on/.test(offSheet) && !/trycloudflare/.test(offSheet), offSheet);
      const after = await ask(`${door}/state?t=${rk}`);
      check('phone page: cut off once turned off', after.status === 0 || after.status >= 500 || after.status === 403, after.status);
    } finally { try { phone.cdp.close(); } catch {} try { phone.chrome.kill(); } catch {} }
  } finally { try { pc.cdp.close(); } catch {} try { pc.chrome.kill(); } catch {} try { server.child.kill(); } catch {} }
}
