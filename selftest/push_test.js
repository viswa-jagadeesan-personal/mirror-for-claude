// Push notifications (webpush.js + mirror_web.js), no real push service: a
// pretend one catches each message and this test opens it with the device's
// own private key, exactly as a browser does (RFC 8291), and checks the
// signed VAPID note (RFC 8292). Then the server end to end: a device signs
// up, real hooks ask for permission / a question, a chat finishes or fails,
// quiet hours, a device that went away (410), the app files (manifest, icons,
// background helper).   node selftest/push_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');

process.env.MIRROR_PUSH_ALLOW_HTTP = '1';
const root = path.join(__dirname, '..');
const webpush = require('../webpush.js');
const appIcon = require('../app_icon.js');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'push-test-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); };
const waitFor = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await fn(); if (v) return v; await sleep(60); } return null; };
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const { b64u, unb64u } = webpush;

// A pretend device: its key pair and auth secret, as a browser makes them.
function device() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } };
}
// The browser's side of RFC 8291.
function open(body, dev) {
  const salt = body.subarray(0, 16); const rs = body.readUInt32BE(16); const idlen = body[20];
  const asPub = body.subarray(21, 21 + idlen); const sealed = body.subarray(21 + idlen);
  const uaPub = dev.ecdh.getPublicKey(); const shared = dev.ecdh.computeSecret(asPub);
  const ikm = hmac(hmac(dev.auth, shared), Buffer.concat([Buffer.from('WebPush: info\0', 'latin1'), uaPub, asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'latin1')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'latin1')).subarray(0, 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(sealed.subarray(sealed.length - 16));
  let plain = Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]);
  let end = plain.length - 1; while (end >= 0 && plain[end] === 0) end--;
  if (plain[end] !== 2) throw new Error('no last-record mark');
  return { text: plain.subarray(0, end).toString(), rs, idlen };
}
function checkVapid(header, endpoint, publicKey) {
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(\S+)$/.exec(header || ''); if (!m) return 'bad header';
  if (m[4] !== publicKey) return 'k is not the public key';
  const claims = JSON.parse(unb64u(m[2]).toString());
  if (claims.aud !== new URL(endpoint).origin) return 'aud wrong';
  if (!(claims.exp > Date.now() / 1000 && claims.exp <= Date.now() / 1000 + 24 * 3600)) return 'exp wrong';
  if (!/^(mailto:|https:)/.test(claims.sub)) return 'sub wrong';
  const raw = unb64u(publicKey);
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33)) }, format: 'jwk' });
  return crypto.verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, unb64u(m[3])) ? '' : 'signature does not verify';
}

(async () => {
  // ---------------------------------------------------------------- the pieces
  const pf = path.join(work, 'push.json');
  const k = webpush.keys(pf);
  check('keys: made once, 65-byte public key', unb64u(k.publicKey).length === 65 && unb64u(k.publicKey)[0] === 4);
  check('keys: the same keys next time', webpush.keys(pf).publicKey === k.publicKey);
  const dev = device();
  for (const text of ['hi', JSON.stringify({ title: 'Claude needs your OK', body: 'Bash: npm run build — ünïcödé ✓ 日本語' }), 'x'.repeat(2900)]) {
    const body = webpush.encrypt(text, dev.keys.p256dh, dev.keys.auth);
    let o = null; try { o = open(body, dev); } catch (e) { o = { text: 'ERR ' + e.message }; }
    check(`encrypt: the device opens it (${text.length} letters)`, o.text === text && o.rs === 4096 && o.idlen === 65, o.text.slice(0, 80));
  }
  const b1 = webpush.encrypt('same', dev.keys.p256dh, dev.keys.auth); const b2 = webpush.encrypt('same', dev.keys.p256dh, dev.keys.auth);
  check('encrypt: a new salt and key each time (two sends never look alike)', !b1.subarray(0, 86).equals(b2.subarray(0, 86)));
  let other = null; try { open(webpush.encrypt('secret', dev.keys.p256dh, dev.keys.auth), device()); other = 'opened'; } catch { other = 'refused'; }
  check('encrypt: another device cannot open it', other === 'refused');
  const ep = 'https://fcm.googleapis.com/fcm/send/abc';
  check('VAPID: signed note verifies with the public key', checkVapid(webpush.vapid(ep, k), ep, k.publicKey) === '', checkVapid(webpush.vapid(ep, k), ep, k.publicKey));
  check('subscribe: a non-https endpoint is refused (without the test switch)', (() => { delete process.env.MIRROR_PUSH_ALLOW_HTTP; const r = webpush.validSub({ endpoint: 'http://10.0.0.1/x', keys: dev.keys }); process.env.MIRROR_PUSH_ALLOW_HTTP = '1'; return /https/.test(r); })());
  check('subscribe: bad keys are refused', /p256dh/.test(webpush.validSub({ endpoint: ep, keys: { p256dh: 'abc', auth: dev.keys.auth } })) && /auth/.test(webpush.validSub({ endpoint: ep, keys: { p256dh: dev.keys.p256dh, auth: 'abc' } })));
  check('subscribe: rubbish is refused', webpush.validSub(null) && webpush.validSub({ endpoint: 'not a url' }) && webpush.validSub({ endpoint: 'javascript:alert(1)', keys: dev.keys }));
  for (let i = 0; i < 25; i++) webpush.add(pf, { endpoint: `https://push.example/${i}`, keys: dev.keys });
  check('subscribe: at most 20 devices kept (oldest dropped)', webpush.list(pf).length === 20 && webpush.list(pf)[0].endpoint === 'https://push.example/5');
  webpush.add(pf, { endpoint: 'https://push.example/24', keys: dev.keys });
  check('subscribe: the same device twice is kept once', webpush.list(pf).filter((s) => s.endpoint === 'https://push.example/24').length === 1);
  for (const s of webpush.list(pf)) webpush.remove(pf, s.endpoint);
  check('unsubscribe: all removed', webpush.list(pf).length === 0);

  // ---- icon
  const png = appIcon.png(192);
  check('icon: a real PNG 192 x 192', png.subarray(1, 4).toString() === 'PNG' && png.readUInt32BE(16) === 192 && png.readUInt32BE(20) === 192);
  const px = (() => { const idat = png.subarray(png.indexOf('IDAT') + 4, png.length - 16); const raw = zlib.inflateSync(idat); const at = (x, y) => { const o = y * (192 * 3 + 1) + 1 + x * 3; return [raw[o], raw[o + 1], raw[o + 2]]; }; return { corner: at(2, 2), disc: at(96, 40), mark: at(96, 96) }; })();
  // Claude's spark: cream #FAF9F5 on Claude's orange #D97757, edge to edge (phones cut their own shape).
  check('icon: Claude\'s orange to the edges, cream spark in the middle', px.corner.join() === '217,119,87' && px.disc.join() === '217,119,87' && px.mark.join() === '250,249,245', JSON.stringify(px));
  const mask = appIcon.maskPng(48); const mraw = zlib.inflateSync(mask.subarray(mask.indexOf('IDAT') + 4, mask.length - 16));
  const alpha = (x, y) => mraw[y * (48 * 4 + 1) + 1 + x * 4 + 3];
  check('icon: status-bar spark is white on see-through (Android uses its shape)', mask[25] === 6 && alpha(0, 0) === 0 && alpha(24, 24) === 255, `${mask[25]} ${alpha(0, 0)} ${alpha(24, 24)}`);
  check('icon: 512 drawn in time', (() => { const t = Date.now(); appIcon.png(512); return Date.now() - t < 2000; })());
  fs.writeFileSync(path.join(work, 'icon512.png'), appIcon.png(512));

  // ---------------------------------------------------------------- the server end to end
  const got = []; let answer = 201;
  const svc = http.createServer((req, res) => { const parts = []; req.on('data', (d) => parts.push(d)); req.on('end', () => { got.push({ url: req.url, headers: req.headers, body: Buffer.concat(parts) }); res.writeHead(answer); res.end(); }); }).listen(0, '127.0.0.1');
  await new Promise((r) => svc.once('listening', r));
  const endpoint = (n) => `http://127.0.0.1:${svc.address().port}/push/${n}`;
  const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
  fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
  const settingsFile = path.join(work, 'settings.json'); fs.writeFileSync(settingsFile, '{}');
  const rec = path.join(projects, 'C--demo', 'chat-push.jsonl');
  const at = (s) => new Date(Date.now() - s * 1000).toISOString();
  const line = (o) => fs.appendFileSync(rec, JSON.stringify(o) + '\n');
  line({ type: 'user', timestamp: at(30), cwd: 'C:/demo', entrypoint: 'claude-vscode', message: { role: 'user', content: 'Build the site' } });
  const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: settingsFile, MIRROR_PUSH_ALLOW_HTTP: '1', MIRROR_PUSH_WATCH_MS: '300', MIRROR_DOWNLOADS: path.join(work, 'dl'), MIRROR_SEARCH_INDEX: path.join(work, 'idx') };
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  try {
    await waitFor(() => /MIRROR_WEB_URL/.test(said), 10000);
    const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1]; const base = url.split('/?')[0]; const key = /t=([0-9a-f]+)/.exec(url)[1];
    const ask = (p, o = {}) => new Promise((resolve) => { const u = new URL(`${base}${p}${p.includes('?') ? '&' : '?'}t=${key}`); const req = http.request(u, { method: o.method || 'GET', headers: { 'X-Mirror-Key': key, 'Content-Type': 'application/json' } }, (res) => { const parts = []; res.on('data', (d) => parts.push(d)); res.on('end', () => { const b = Buffer.concat(parts); let j = null; try { j = JSON.parse(b); } catch {} resolve({ status: res.statusCode, headers: res.headers, buf: b, json: j }); }); }); req.on('error', () => resolve({ status: 0 })); req.end(o.body ? JSON.stringify(o.body) : undefined); });

    // app files
    let r = await ask('/manifest.json');
    const man = r.json || {};
    check('app: manifest = standalone app with its own name and colours', man.display === 'standalone' && man.name === 'Mirror for Claude' && man.short_name === 'Mirror' && man.icons.some((i) => i.purpose === 'any' && i.src.startsWith('/logo-')) && man.icons.some((i) => i.purpose === 'maskable' && i.src.startsWith('/icon-')) && man.theme_color === '#252526', r.status);
    check('app: it starts at the player WITH this key, scope /', man.start_url === `/?t=${key}` && man.scope === '/');
    check('app: 192 and 512 icons, normal and maskable', ['192x192', '512x512'].every((s) => man.icons.some((i) => i.sizes === s && i.purpose === 'any') && man.icons.some((i) => i.sizes === s && i.purpose === 'maskable')));
    r = await ask('/icon-512.png');
    check('app: icon served', r.status === 200 && r.headers['content-type'] === 'image/png' && r.buf.readUInt32BE(16) === 512);
    r = await ask('/logo-192.png');
    check('app: rounded logo served (any)', r.status === 200 && r.headers['content-type'] === 'image/png' && r.buf.readUInt32BE(16) === 192 && r.buf[25] === 6);
    r = await ask('/badge-96.png');
    check('app: white badge served for the status bar', r.status === 200 && r.buf.readUInt32BE(16) === 96 && r.buf[25] === 6);
    r = await ask('/sw.js');
    check('app: notifications use the logo and the badge', /logo-192\.png/.test(r.buf.toString()) && /badge-96\.png/.test(r.buf.toString()));
    r = await ask('/icon-7.png');
    check('app: other icon sizes are not made on request', r.status === 404);
    r = await ask('/sw.js');
    check('app: background helper served as JavaScript for the whole player', r.status === 200 && /javascript/.test(r.headers['content-type']) && r.headers['service-worker-allowed'] === '/' && /showNotification/.test(r.buf.toString()));
    r = await new Promise((resolve) => http.get(`${base}/sw.js`, (res) => { res.resume(); resolve(res.statusCode); }));
    check('app: nothing served without the key', r === 403);
    r = await ask('/');
    check('app: the page lets the helper and manifest load (CSP)', /worker-src 'self'/.test(r.headers['content-security-policy']) && /manifest-src 'self'/.test(r.headers['content-security-policy']));
    check('app: the page links the manifest and registers the helper', /rel = 'manifest'/.test(r.buf.toString()) && /serviceWorker\.register\('\/sw\.js/.test(r.buf.toString()));

    // sign-up
    r = await ask('/push');
    const pub = r.json && r.json.publicKey;
    check('push: the page gets the public key', pub && unb64u(pub).length === 65 && r.json.count === 0);
    const d1 = device(); const d2 = device();
    r = await ask('/push', { method: 'POST', body: { action: 'subscribe', sub: { endpoint: endpoint(1), keys: d1.keys }, label: 'Android' } });
    check('push: device 1 signed up', r.json && r.json.ok);
    r = await ask('/push', { method: 'POST', body: { action: 'subscribe', sub: { endpoint: endpoint(2), keys: d2.keys }, label: 'Windows' } });
    r = await ask('/push', { method: 'POST', body: { action: 'subscribe', sub: { endpoint: endpoint(3), keys: { p256dh: 'x', auth: 'y' } } } });
    check('push: a broken sign-up is refused', r.json && !r.json.ok);
    check('push: two devices kept', (await ask('/push')).json.count === 2);
    r = await ask('/push', { method: 'POST', body: { action: 'nonsense' } });
    check('push: unknown action refused', r.status === 400);

    const msgs = (n) => got.filter((g) => g.url === `/push/${n}`).map((g) => { try { return JSON.parse(open(g.body, n === 1 ? d1 : d2).text); } catch (e) { return { error: e.message }; } });
    // test
    r = await ask('/push', { method: 'POST', body: { action: 'test' } });
    check('push: test sent to both devices', r.json && r.json.ok && r.json.sent === 2, JSON.stringify(r.json));
    const tm = msgs(1)[0] || {};
    check('push: device 1 opens the test (title, words)', tm.kind === 'test' && /sound/.test(tm.body), JSON.stringify(tm));
    const g0 = got[0];
    check('push: sent the standard way (aes128gcm, TTL, high urgency)', g0.headers['content-encoding'] === 'aes128gcm' && Number(g0.headers.ttl) > 0 && g0.headers.urgency === 'high');
    check('push: the signed sender note verifies', checkVapid(g0.headers.authorization, endpoint(1), pub) === '', checkVapid(g0.headers.authorization, endpoint(1), pub));
    r = await ask('/push', { method: 'POST', body: { action: 'test' } });
    check('push: a second test right away waits (no flooding)', r.json && !r.json.ok);

    // permission through the REAL hook -> push
    const hookEnv = { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: path.join(work, 'hook.json'), MINI_PLAYER_WAIT_MS: '4000' };
    fs.writeFileSync(path.join(work, 'hook.json'), '{}');
    fs.writeFileSync(path.join(bridge, 'player_alive.txt'), 'test');
    const keepAlive = setInterval(() => { try { fs.writeFileSync(path.join(bridge, 'player_alive.txt'), 'test'); } catch {} }, 500);
    const runHook = (file, input) => new Promise((resolve) => { const h = spawn(process.execPath, [path.join(root, file)], { env: hookEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); let out = ''; h.stdout.on('data', (d) => { out += d; }); h.on('exit', () => resolve(out)); h.stdin.end(JSON.stringify(input)); });
    const n0 = msgs(1).length;
    let hook = runHook('permission_hook.js', { tool_name: 'Bash', tool_input: { command: 'npm run build', description: 'Build the site' }, session_id: 'chat-push', cwd: 'C:/demo', hook_event_name: 'PermissionRequest' });
    const pm = await waitFor(() => msgs(1).slice(n0).find((m) => m.kind === 'approval'), 6000);
    check('push: "Claude needs your OK" when a permission request comes', pm && pm.title === 'Claude needs your OK' && /Build the site/.test(pm.body) && pm.sticky === true, JSON.stringify(pm));
    check('push: device 2 got it as well', !!(await waitFor(() => msgs(2).some((m) => m.kind === 'approval'), 4000)));
    await hook;
    await sleep(800);
    check('push: one push per request (not every second)', msgs(1).filter((m) => m.kind === 'approval').length === 1, msgs(1).filter((m) => m.kind === 'approval').length);
    const n1 = msgs(1).length;
    hook = runHook('question_hook.js', { tool_name: 'AskUserQuestion', tool_use_id: 'q-p', session_id: 'chat-push', tool_input: { questions: [{ question: 'Which colour for the button?', header: 'Colour', options: [{ label: 'Blue' }, { label: 'Green' }] }] }, hook_event_name: 'PermissionRequest' });
    const qm = await waitFor(() => msgs(1).slice(n1).find((m) => m.kind === 'approval'), 6000);
    check('push: "Claude has a question" with the question', qm && qm.title === 'Claude has a question' && /colour/.test(qm.body), JSON.stringify(qm));
    await hook;

    // working -> finished
    line({ type: 'assistant', timestamp: at(0), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build', description: 'Build the site' } }] } });
    await sleep(1200);
    const n2 = msgs(1).length;
    line({ type: 'user', timestamp: at(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
    line({ type: 'assistant', timestamp: at(0), message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Built.' }] } });
    const dm = await waitFor(() => msgs(1).slice(n2).find((m) => m.kind === 'done'), 8000);
    check('push: "Claude finished" when a chat finishes', dm && dm.title === 'Claude finished' && dm.body, JSON.stringify(msgs(1).slice(n2)));

    // quiet hours: nothing, except approval when allowed
    const now = new Date(); const hh = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    fs.writeFileSync(settingsFile, JSON.stringify({ quietFrom: hh(new Date(now - 3600e3)), quietTo: hh(new Date(+now + 3600e3)), pushEvents: ['approval', 'failed', 'done'] }));
    line({ type: 'assistant', timestamp: at(0), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'ls' } }] } });
    await sleep(1200);
    const n3 = msgs(1).length;
    line({ type: 'user', timestamp: at(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: 'ok' }] } });
    line({ type: 'assistant', timestamp: at(0), message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done again.' }] } });
    await sleep(2000);
    check('quiet hours: no "finished" push', !msgs(1).slice(n3).some((m) => m.kind === 'done'), JSON.stringify(msgs(1).slice(n3)));
    hook = runHook('permission_hook.js', { tool_name: 'Write', tool_input: { file_path: 'C:/demo/a.txt' }, session_id: 'chat-push', hook_event_name: 'PermissionRequest' });
    const qa = await waitFor(() => msgs(1).slice(n3).find((m) => m.kind === 'approval'), 6000);
    check('quiet hours: "needs your OK" still comes (quietAllowApproval)', !!qa);
    await hook;
    fs.writeFileSync(settingsFile, JSON.stringify({ pushEvents: ['approval'] }));
    line({ type: 'assistant', timestamp: at(0), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'ls' } }] } });
    await sleep(1200);
    const n4 = msgs(1).length;
    line({ type: 'user', timestamp: at(0), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't3', content: 'ok' }] } });
    line({ type: 'assistant', timestamp: at(0), message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Third.' }] } });
    await sleep(2000);
    check('setting pushEvents: "finished" left out when not chosen', !msgs(1).slice(n4).some((m) => m.kind === 'done'));
    fs.writeFileSync(settingsFile, '{}');
    clearInterval(keepAlive);

    // a device that went away (410) is removed, the other keeps working
    answer = 410; await sleep(3100);
    r = await ask('/push', { method: 'POST', body: { action: 'test' } });
    check('gone device: 410 -> removed', r.json && r.json.removed === 2 && (await ask('/push')).json.count === 0, JSON.stringify(r.json));
    answer = 201;
    r = await ask('/push', { method: 'POST', body: { action: 'subscribe', sub: { endpoint: endpoint(1), keys: d1.keys } } });
    r = await ask('/push', { method: 'POST', body: { action: 'unsubscribe', endpoint: endpoint(1) } });
    check('unsubscribe from the page', r.json && r.json.ok && r.json.count === 0);
    const log = fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8');
    check('log notes each push', /push approval: sent 2/.test(log) && /push done: sent/.test(log));
    check('push.json keeps the private key on this computer only (never sent)', !got.some((g) => g.body.includes(Buffer.from(webpush.keys(path.join(bridge, 'push.json')).jwk.d))));
  } catch (e) { check('no crash', false, e.stack); }
  finally { server.kill(); svc.close(); }
  console.log(`push: ${checks} checks, ${fails} failed`);
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  process.exit(fails ? 1 : 0);
})();
