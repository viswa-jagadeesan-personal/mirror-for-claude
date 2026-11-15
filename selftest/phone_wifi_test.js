// "Phone over Wi-Fi" for REAL: the browser player is opened in the phone's
// Chrome through the home Wi-Fi (no `adb reverse`: the page travels over the
// air from this computer's Wi-Fi address). The USB cable is only used to
// start Chrome and to read what it shows (Chrome's USB debugging link).
// Checks: the right address (not a virtual WSL / Hyper-V one), the firewall
// verdict, the QR code read back by the phone, the phone noted with its own
// Wi-Fi address, live updates, an Allow box answered by touch, what a phone
// may NOT do, turning it off (the phone is cut off) and on again (new key).
// Made-up chats only.   node selftest/phone_wifi_test.js [picture folder]
// Needs: adb, a phone with USB debugging on, both on the same Wi-Fi.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { connect } = require('./web_visual.js');

const root = path.join(__dirname, '..');
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const outDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'phone_wifi'));
fs.mkdirSync(outDir, { recursive: true });
const run = (a) => spawnSync(adb, a, { encoding: 'utf8', timeout: 20000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0; const lines = [];
const check = (name, ok, detail) => { checks++; if (!ok) fails++; lines.push(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 500) : ''}`); };
const getJson = (url, headers = {}) => new Promise((res) => { const q = http.get(url, { headers }, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); q.on('error', () => res(null)); q.setTimeout(4000, () => q.destroy()); });
const post = (url, body, key) => new Promise((res) => { const u = new URL(url); const q = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mirror-Key': key } }, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); q.on('error', () => res(null)); q.end(JSON.stringify(body)); });

// ---------------------------------------------------------------- made-up chats
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-wifi-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo-site'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const at = (m) => new Date(Date.now() - m * 60000).toISOString();
const U = (text, m) => ({ type: 'user', timestamp: at(m), cwd: 'C:\\demo\\site', entrypoint: 'claude-vscode', message: { role: 'user', content: text } });
const A = (m, stop, text) => ({ type: 'assistant', timestamp: at(m), message: { model: 'claude-opus-5-5', stop_reason: stop, content: [{ type: 'text', text }] } });
const rec = path.join(projects, 'C--demo-site', 'wifi.jsonl');
fs.writeFileSync(rec, [U('Check the player over Wi-Fi', 3), A(2, 'end_turn', 'Wi-Fi demo answer.')].map((x) => JSON.stringify(x)).join('\n') + '\n');

(async () => {
  if (!/\tdevice\b/.test(run(['devices']).stdout || '')) { console.log('SKIP  no phone connected over USB'); return; }
  const phoneIp = (/inet (\d+\.\d+\.\d+\.\d+)/.exec(run(['shell', 'ip', '-4', 'addr', 'show', 'wlan0']).stdout || '') || [])[1];
  if (!phoneIp) { console.log('SKIP  the phone is not on a Wi-Fi'); return; }
  lines.push(`      phone's Wi-Fi address ${phoneIp}`);
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MIRROR_TEST_QUIET: '1', MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_WSL: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json') } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const local = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  const key = new URL(local).searchParams.get('t'); const base = local.split('?')[0].replace(/\/$/, '');
  const devPort = 9300 + Math.floor(Math.random() * 600);
  let cdp = null; let port = new URL(local).port;
  try {
    run(['reverse', '--remove', `tcp:${port}`]);   // make sure nothing goes through the cable
    // ---- turned on from this computer
    const on = await post(`${base}/lan?t=${key}`, { on: true }, key);
    check('on: turned on from this computer', on && on.ok, JSON.stringify(on));
    let lan = await getJson(`${base}/lan?t=${key}`);
    for (let i = 0; i < 40 && lan && lan.firewall && lan.firewall.verdict === 'checking'; i++) { await sleep(250); lan = await getJson(`${base}/lan?t=${key}`); }
    const url = lan.urls[0]; const host = new URL(url).hostname;
    lines.push(`      addresses offered: ${lan.urls.map((u) => new URL(u).host).join(', ')}; firewall ${JSON.stringify(lan.firewall)}`);
    check('address: the first address is on the phone\'s own Wi-Fi network (not WSL / Hyper-V)', host.split('.').slice(0, 3).join('.') === phoneIp.split('.').slice(0, 3).join('.'), host);
    check('address: no virtual adapter address is offered (172.16-31.x)', lan.urls.every((u) => !/^172\.(1[6-9]|2\d|3[01])\./.test(new URL(u).hostname)), lan.urls.join(' '));
    check('firewall: checked, and it lets the phone in (else the page tells how to fix it)', lan.firewall && lan.firewall.checked && ['allowed', 'off'].includes(lan.firewall.verdict), JSON.stringify(lan.firewall));
    // ---- the phone opens the address over the air
    // Screen on and unlocked first: with the screen off, Chrome on Android loads
    // nothing at all (seen 2026-11-07: no request for 20 s), and a person
    // scanning the QR code always has it on.
    // Never lock or sleep the phone: it has a pattern lock adb cannot undo. A locked phone = stop and ask.
    run(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']); await sleep(900);
    if (/isKeyguardShowing=true/.test(run(['shell', 'dumpsys', 'window']).stdout || '')) { console.log('STOP  the phone is locked: unlock it by hand, then run this again'); throw new Error('phone locked'); }
    check('phone: screen on and unlocked before opening', /mWakefulness=Awake/.test(run(['shell', 'dumpsys', 'power']).stdout || ''));
    const t0 = Date.now();
    run(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, 'com.android.chrome']);
    run(['forward', `tcp:${devPort}`, 'localabstract:chrome_devtools_remote']);
    let pages = [];
    for (let i = 0; i < 30 && !pages.some((p) => p.url.startsWith(url.split('?')[0])); i++) {
      await sleep(400);
      pages = (await getJson(`http://127.0.0.1:${devPort}/json`)) || [];
    }
    const page = pages.find((p) => p.url.startsWith(url.split('?')[0]));
    check('phone: Chrome opened the player at the Wi-Fi address', !!page, JSON.stringify(pages.map((p) => p.url)));
    if (!page) throw new Error('page not on the phone');
    cdp = await connect(page.webSocketDebuggerUrl);
    const ev = async (expr) => { const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
    const shot = async (name) => { const r = await cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(r.data, 'base64')); };
    let shown = '';
    for (let i = 0; i < 30 && !shown.includes('Wi-Fi demo answer.'); i++) { await sleep(250); try { shown = await ev(`document.getElementById('conv').textContent`); } catch {} }
    if (!shown.includes('Wi-Fi demo answer.')) { try { lines.push(`      Chrome shows instead: ${(await ev('location.href + " | " + document.body.innerText')).replace(/\s+/g, ' ').slice(0, 300)}`); await shot('wifi_error'); } catch {} }
    check('phone: the made-up chat arrived over Wi-Fi', shown.includes('Wi-Fi demo answer.'), shown.slice(0, 200));
    lines.push(`      first open over Wi-Fi to chat shown: ${Date.now() - t0} ms (includes starting Chrome)`);
    const where = await ev('location.host');
    check('phone: the page really came from the Wi-Fi address', where === new URL(url).host, where);
    lan = await getJson(`${base}/lan?t=${key}`);
    check('server: the phone is noted with ITS OWN Wi-Fi address (proves it went over the air, not the cable)', (lan.phones || []).includes(phoneIp), JSON.stringify(lan.phones));
    const log = fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8');
    check('log: "phone over Wi-Fi: <phone> connected" is written', log.includes(`phone over Wi-Fi: ${phoneIp} connected to ${new URL(url).host}`), log.split('\n').filter((l) => /Wi-Fi/.test(l)).join(' | '));
    check('phone: the page knows it is NOT on the computer (no Wi-Fi switch, no jump)', (await ev('onThisComputer')) === false);
    await shot('wifi_open');
    // ---- the QR code: the phone's own QR reader reads the code the computer shows
    const hasQr = await ev(`typeof BarcodeDetector !== 'undefined' && BarcodeDetector.getSupportedFormats().then((f) => f.includes('qr_code'))`);
    if (hasQr) {
      const got = await ev(`(async () => { const img = new Image(); img.src = 'data:image/svg+xml;base64,' + btoa(${JSON.stringify(lan.svg)}); await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth * 8; c.height = img.naturalHeight * 8; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, c.width, c.height); const r = await new BarcodeDetector({ formats: ['qr_code'] }).detect(c); return r.length ? r[0].rawValue : null; })()`);
      check('QR: the phone reads the computer\'s QR code as exactly this Wi-Fi address with its key', got === url, got);
    } else lines.push('      (no QR reader in this Chrome: QR check skipped)');
    // ---- live updates over Wi-Fi
    const live = [];
    for (let i = 1; i <= 5; i++) {
      const word = `Wi-Fi probe ${Date.now()}-${i}`;
      const waitP = ev(`new Promise((done) => { const t0 = performance.now(); const look = () => document.getElementById('conv').textContent.includes(${JSON.stringify(word)}); const mo = new MutationObserver(() => { if (look()) { mo.disconnect(); done(Math.round(performance.now() - t0)); } }); mo.observe(document.getElementById('conv'), { childList: true, subtree: true, characterData: true }); setTimeout(() => { mo.disconnect(); done(-1); }, 8000); })`);
      await sleep(80); const sent = Date.now();
      fs.appendFileSync(rec, JSON.stringify(U(word, 0)) + '\n');
      const r = await waitP; live.push(r < 0 ? -1 : Date.now() - sent); await sleep(200);
    }
    const mid = live.slice().sort((a, b) => a - b)[2];
    lines.push(`      new message, record to phone screen over Wi-Fi: ${live.join(' / ')} ms`);
    check('live: every new message reached the phone over Wi-Fi', live.every((x) => x >= 0), live.join(' / '));
    check('live: median under 1.5 s', mid < 1500, live.join(' / '));
    // (Never lock the phone here: it has a pattern lock that adb cannot undo.)
    // ---- a request from the phone: its round trip over the air
    const rt = await ev(`(async () => { const k = new URLSearchParams(location.search).get('t'); const out = []; for (let i = 0; i < 5; i++) { const a = performance.now(); await fetch('/state?t=' + k); out.push(Math.round(performance.now() - a)); } return out; })()`);
    lines.push(`      phone -> computer -> phone, one request: ${rt.join(' / ')} ms`);
    check('speed: a request from the phone returns in under 300 ms (median)', rt.slice().sort((a, b) => a - b)[2] < 300, rt.join(' / '));
    // ---- an Allow box, answered by a real touch on the phone
    fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'w1', session: 'wifi', cwd: 'C:\\demo\\site', tool: 'Bash', input: { command: 'npm test' }, words: 'Run the tests', canAlways: true, danger: [], secrets: [] }));
    let box = null;
    for (let i = 0; i < 20 && !box; i++) { await sleep(200); box = await ev(`(() => { const e = document.querySelector('[data-perm="allow"]'); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`); }
    check('allow: the Allow box reached the phone', !!box);
    await shot('wifi_allow');
    if (box) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      let ans = null;
      for (let i = 0; i < 20 && !ans; i++) { await sleep(150); try { ans = JSON.parse(fs.readFileSync(path.join(bridge, 'permission_answer.json'), 'utf8')); } catch {} }
      check('allow: touching Allow on the phone sends the answer to this computer', ans && ans.id === 'w1' && ans.action === 'allow', JSON.stringify(ans));
    }
    // ---- what a phone may and may not do (asked from the phone itself)
    // Since 2026-11-07 a phone already let in may SEE and change the Wi-Fi / anywhere
    // switches (turning off its own connection is confirmed in the page first);
    // jump, undo and auto-continue stay computer-only.
    const deny = await ev(`(async () => { const k = new URLSearchParams(location.search).get('t'); const P = (p, b) => fetch(p + '?t=' + k, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mirror-Key': k }, body: JSON.stringify(b) }).then(async (r) => r.status + ' ' + (await r.text()).slice(0, 80)); return {
      lanGet: await fetch('/lan?t=' + k).then((r) => r.json()), lanNoop: await P('/lan', {}), links: await fetch('/links?t=' + k).then((r) => r.json()), jump: await P('/jump', { path: 'x' }), undo: await P('/smart', { action: 'undo' }), autocont: await P('/autocontinue', { on: true }),
      noKey: await fetch('/state').then((r) => r.status), wrongKey: await fetch('/state?t=' + 'f'.repeat(48)).then((r) => r.status), localKey: await fetch('/state?t=${key}').then((r) => r.status), noHeader: await fetch('/follow?t=' + k, { method: 'POST', body: '{}' }).then((r) => r.status) }; })()`);
    lines.push(`      asked from the phone: ${JSON.stringify(deny).slice(0, 400)}`);
    check('phone sees the Wi-Fi switch, told it came through Wi-Fi', deny.lanGet && deny.lanGet.on === true && deny.lanGet.via === 'lan', JSON.stringify(deny.lanGet).slice(0, 200));
    check('phone may send a Wi-Fi change (an empty one here, so it keeps its connection)', /^200 \{"ok":true/.test(deny.lanNoop), deny.lanNoop);
    check('phone gets the computer\'s addresses for the app (its own Wi-Fi link)', deny.links && Array.isArray(deny.links.links) && deny.links.links.includes(url), JSON.stringify(deny.links));
    check('phone may not jump to windows, undo files or switch auto-continue', /^404/.test(deny.jump) && /Undo works only on the computer/.test(deny.undo) && /^404/.test(deny.autocont), JSON.stringify(deny));
    check('phone: no key / a wrong key / the computer\'s own key are refused', deny.noKey === 403 && deny.wrongKey === 403 && deny.localKey === 403, JSON.stringify(deny));
    check('phone: a POST without the key header is refused', deny.noHeader === 403, deny.noHeader);
    check('Wi-Fi is still on after the phone\'s requests', (await getJson(`${base}/lan?t=${key}`)).on === true);
    // ---- turned off from this computer: the phone is cut off
    await post(`${base}/lan?t=${key}`, { on: false }, key);
    await sleep(1500);
    const off = await ev(`(async () => { let s; try { const r = await fetch('/state?t=' + new URLSearchParams(location.search).get('t'), { cache: 'no-store' }); s = r.status; } catch (e) { s = 'no connection'; } return { s, dot: document.getElementById('conn').classList.contains('off') }; })()`);
    check('off: the phone can no longer reach the player', off.s === 'no connection', JSON.stringify(off));
    check('off: the phone\'s page shows it is not connected', off.dot === true, JSON.stringify(off));
    await shot('wifi_off');
    // ---- on again: the SAME link works again on the real Wi-Fi (scan once)
    await post(`${base}/lan?t=${key}`, { on: true }, key);
    const lan2 = await getJson(`${base}/lan?t=${key}`);
    check('on again: the same address and key as before', lan2.urls && lan2.urls[0] === url, `${lan2.urls && lan2.urls[0]} vs ${url}`);
    // The phone may need a few seconds to reach the door again over the air (once it failed on the first try): up to 10 s.
    let same = 'no connection';
    for (let i = 0; i < 20 && same !== 200; i++) {
      same = await ev(`fetch('/state?t=' + new URLSearchParams(location.search).get('t')).then((r) => r.status, () => 'no connection')`);
      if (same !== 200) await new Promise((r) => setTimeout(r, 500));
    }
    check('on again: the phone\'s old link works again over the real Wi-Fi (no new scan)', same === 200, same);
    // ---- New key from this computer: the old link dies, the new one works
    await post(`${base}/lan?t=${key}`, { newKey: true }, key);
    const lan3 = await getJson(`${base}/lan?t=${key}`);
    const old = await ev(`fetch('/state?t=' + new URLSearchParams(location.search).get('t')).then((r) => r.status, () => 'no connection')`);
    check('New key: the old key is refused', old === 403, old);
    const fresh = await ev(`fetch(${JSON.stringify(lan3.urls[0].replace('/?', '/state?'))}).then((r) => r.status, () => 'no connection')`);
    check('New key: the new key works from the phone', fresh === 200, fresh);
    await post(`${base}/lan?t=${key}`, { on: false }, key);
  } catch (e) { check('Wi-Fi test ran to the end', false, e.stack); }
  finally {
    try { await cdp.send('Page.navigate', { url: 'about:blank' }); } catch {}
    try { if (cdp) cdp.close(); } catch {}
    run(['forward', '--remove', `tcp:${devPort}`]);
    try { server.kill(); } catch {}
    setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 800);
  }
  console.log(lines.join('\n'));
  console.log(`\nphone over Wi-Fi: ${checks} checks, ${fails} failed. Pictures: ${outDir}`);
  process.exitCode = fails ? 1 : 0;
})();
