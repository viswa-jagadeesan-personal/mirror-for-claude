// The browser player on a REAL Android phone over USB: the phone's Chrome
// opens the laptop's player through `adb reverse` (the page stays on
// 127.0.0.1, nothing is opened to the Wi-Fi), and Chrome's own USB debugging
// link runs the same checks as web_visual.js inside the phone: no sideways
// scrolling, buttons on screen / big enough / not covered, readable text,
// the weekly bar, a Failed chat, minimizing the chats with a real touch,
// menus on screen, the Allow box. Pictures are of the page only (never the
// phone's own top bar with its notifications). Made-up chats only.
//   node selftest/phone_web_test.js [picture folder]
// Needs: adb (Android SDK platform-tools), a phone with USB debugging on.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { AUDIT, connect } = require('./web_visual.js');

const root = path.join(__dirname, '..');
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const outDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'phone_web'));
fs.mkdirSync(outDir, { recursive: true });
const run = (args) => spawnSync(adb, args, { encoding: 'utf8', timeout: 20000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0; const lines = [];
const check = (name, ok, detail) => { checks++; if (!ok) fails++; lines.push(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 600) : ''}`); };

// ---------------------------------------------------------------- made-up chats
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-web-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo-site'), { recursive: true }); fs.mkdirSync(path.join(bridge, 'failed'), { recursive: true });
const at = (m) => new Date(Date.now() - m * 60000).toISOString();
const write = (id, l, m) => { const f = path.join(projects, 'C--demo-site', id + '.jsonl'); fs.writeFileSync(f, l.map((x) => JSON.stringify(x)).join('\n') + '\n'); const t = new Date(Date.now() - m * 60000); fs.utimesSync(f, t, t); };
const U = (text, m) => ({ type: 'user', timestamp: at(m), cwd: 'C:\\demo\\site', entrypoint: 'claude-vscode', permissionMode: 'auto', message: { role: 'user', content: text } });
const A = (m, stop, content) => ({ type: 'assistant', timestamp: at(m), message: { model: 'claude-opus-5-5', stop_reason: stop, content } });
write('working', [U('Make the weekly bar work on phones', 6), A(5, 'tool_use', [{ type: 'text', text: 'Checking the page on a real phone now.' }]),
  A(5, 'tool_use', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'node selftest/phone_web_test.js', description: 'Open the player on the phone' } }]),
  { type: 'user', timestamp: at(4), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
  A(3, 'end_turn', [{ type: 'text', text: 'It works:\n\n- the **bar** fills from the left\n- `c` minimizes the chats\n\n```\nnode selftest/phone_web_test.js\n```' }]),
  U('Thanks, now the menus', 1), A(0.5, 'tool_use', [{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: 'C:\\demo\\site\\mirror_web.html' } }])], 0.1);
write('limit', [U('Translate the page into Spanish', 5)], 2);
fs.writeFileSync(path.join(bridge, 'failed', 'limit.json'), JSON.stringify({ session: 'limit', error: 'rate_limit', words: 'Usage limit reached', time: at(1.5) }));
write('done', [U('Fix the login page', 8), A(5, 'end_turn', [{ type: 'text', text: 'Fixed.' }])], 5);
write('old', [U('A chat with a very long title that has to be cut with three dots on a phone', 40), A(39, 'end_turn', [{ type: 'text', text: 'ok' }])], 39);
fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), seven_day: { used: 93, resets_at: at(-2880) }, five_hour: { used: 41, resets_at: at(-150) } }));

(async () => {
  const dev = run(['devices']).stdout || '';
  if (!/\tdevice\b/.test(dev)) { console.log('SKIP  no phone connected over USB (adb devices shows none)'); return; }
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MIRROR_TEST_QUIET: '1', MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MIRROR_DOWNLOADS: path.join(work, 'dl') } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  const port = new URL(url).port;
  const devPort = 9300 + Math.floor(Math.random() * 600);
  let cdp = null;
  try {
    await require('./phone_restore.js').reverseLink(adb, port);
    run(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, 'com.android.chrome']);
    run(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
    await sleep(3500);
    run(['forward', `tcp:${devPort}`, 'localabstract:chrome_devtools_remote']);
    let pages = [];
    for (let i = 0; i < 20 && !pages.some((p) => p.url.startsWith(url.split('?')[0])); i++) {
      try { pages = await new Promise((res, rej) => http.get(`http://127.0.0.1:${devPort}/json`, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } }); }).on('error', rej)); } catch { pages = []; }
      if (!pages.some((p) => p.url.startsWith(url.split('?')[0]))) await sleep(500);
    }
    const page = pages.find((p) => p.url.startsWith(url.split('?')[0]));
    check('phone: Chrome on the phone opened the player through the USB cable', !!page, JSON.stringify(pages.map((p) => p.url)));
    if (!page) throw new Error('page not found on the phone');
    cdp = await connect(page.webSocketDebuggerUrl);
    const send = (m, p) => cdp.send(m, p);
    const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
    const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(r.data, 'base64')); };
    const reload = async () => { await ev('location.reload(); true'); await sleep(2200); };
    const info = await ev('({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, ua: navigator.userAgent.replace(/.*(Chrome\\/[\\d.]+).*/, "$1"), coarse: matchMedia("(pointer: coarse)").matches })');
    lines.push(`      phone viewport ${info.w} x ${info.h} css px at ${info.dpr}x, ${info.ua}, touch=${info.coarse}`);
    check('phone: the page sees a touch screen (finger-sized buttons apply)', info.coarse === true, JSON.stringify(info));
    const tapOn = async (sel) => {   // a real touch, through Chrome's own input path
      const r = await ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
      if (!r) return false;
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: r.x, y: r.y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(400); return true;
    };
    for (const theme of ['dark', 'light', 'contrast', 'system']) {
      await ev(`localStorage.setItem('mirror.theme', JSON.stringify('${theme}')); localStorage.removeItem('mirror.folded'); true`);
      await reload();
      const a = await ev(`(${AUDIT})()`);
      check(`phone ${theme}: page audit (layout, buttons, contrast, weekly bar)`, a.problems.length === 0, a.problems.join(' | '));
      lines.push(`      ${theme}: ${a.info.usage || ''}, worst text ${a.info.worstContrast}`);
      await shot(`phone_${theme}`);
    }
    await ev(`localStorage.setItem('mirror.theme', JSON.stringify('dark')); true`); await reload();
    const failedRow = await ev(`(() => { const p = [...document.querySelectorAll('#chats .pill')].find((x) => x.textContent === 'Failed'); return p ? { colour: getComputedStyle(p).color, sub: p.closest('.chat').querySelector('.s').textContent } : null; })()`);
    check('phone: the failed chat shows a red Failed tag with the reason', failedRow && /Usage limit reached/.test(failedRow.sub), JSON.stringify(failedRow));
    const line5 = await ev(`document.getElementById('smart').textContent`);
    check('phone: info line shows the real 5-hour number', /5-h window 41% used/.test(line5), line5);
    // Real touches.
    await tapOn('#bFold');
    let r = await ev(`({ rows: document.querySelectorAll('#chats .chat').length, folded: document.getElementById('chats').classList.contains('folded') })`);
    check('phone: a touch on the arrow minimizes the chats', r.folded && r.rows === 0, JSON.stringify(r));
    await shot('phone_folded');
    await tapOn('#bFold');
    r = await ev(`document.querySelectorAll('#chats .chat').length`);
    check('phone: a second touch shows them again', r >= 3, r);
    for (const b of ['#bGear', '#bMenu']) {
      await tapOn(b);
      r = await ev(`(() => { const m = document.querySelector('.menu'); if (!m) return null; const x = m.getBoundingClientRect(); return { top: x.top, left: x.left, right: x.right, bottom: x.bottom, W: innerWidth, H: innerHeight }; })()`);
      check(`phone: a touch on ${b} opens its menu fully on screen`, r && r.left >= 0 && r.top >= 0 && r.right <= r.W + 0.5 && r.bottom <= r.H + 0.5, JSON.stringify(r));
      await shot(`phone_menu_${b.slice(2)}`);
      // Close it with a touch beside the menu (the Smart menu is tall on a phone: a touch
      // in the middle of the page would land on one of its entries).
      const away = await ev(`(() => { const m = document.querySelector('.menu'); const c = document.getElementById('conv').getBoundingClientRect(); if (!m) return { x: c.left + 8, y: c.top + 8 }; const r = m.getBoundingClientRect(); return r.left > 30 ? { x: 10, y: Math.min(r.bottom - 10, c.bottom - 10) } : innerWidth - r.right > 30 ? { x: Math.min(innerWidth - 10, r.right + 10), y: c.top + 20 } : { x: innerWidth / 2, y: Math.max(4, r.top - 8) }; })()`);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [away] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(400);
      check(`phone: a touch beside the ${b.slice(1)} menu closes it, nothing else happens`, await ev(`!document.querySelector('.menu') && !document.getElementById('sheet').classList.contains('on')`));
    }
    // Tiny view by touch and back.
    await tapOn('#bTiny');
    r = await ev(`document.body.classList.contains('tiny')`);
    check('phone: a touch on – gives the tiny view', r === true);
    await tapOn('#bTiny');
    // ---- speed on the phone
    await ev(`localStorage.setItem('mirror.theme', JSON.stringify('dark')); true`);
    const loads = [];
    for (let i = 0; i < 3; i++) {
      await ev('location.reload(); true'); await sleep(2500);
      const t = await ev(`(() => { const m = performance.getEntriesByName('mirror-first-draw')[0]; return m ? Math.round(m.startTime) : null; })()`);
      if (t !== null) loads.push(t);
    }
    const loadMid = loads.sort((a, b) => a - b)[Math.floor(loads.length / 2)];
    lines.push(`      speed: page open to drawn ${loads.join(' / ')} ms`);
    check('phone speed: the page opens and draws in under 2 s', loads.length === 3 && loadMid < 2000, loads.join(' / '));
    // A new message in the chat, from the record file to the phone's screen.
    const live = [];
    for (let i = 1; i <= 5; i++) {
      const word = `Speed probe ${Date.now()}-${i}`;
      const waitP = ev(`new Promise((done) => { const t0 = performance.now(); const look = () => document.getElementById('conv').textContent.includes(${JSON.stringify(word)}); if (look()) return done(0); const mo = new MutationObserver(() => { if (look()) { mo.disconnect(); done(Math.round(performance.now() - t0)); } }); mo.observe(document.getElementById('conv'), { childList: true, subtree: true, characterData: true }); setTimeout(() => { mo.disconnect(); done(-1); }, 8000); })`);
      await sleep(60);
      const sent = Date.now();
      fs.appendFileSync(path.join(projects, 'C--demo-site', 'working.jsonl'), JSON.stringify(U(word, 0)) + '\n');
      const inPage = await waitP;
      live.push(inPage < 0 ? -1 : Date.now() - sent);
      await sleep(300);
    }
    const ok = live.filter((x) => x >= 0).sort((a, b) => a - b);
    lines.push(`      speed: new chat line to the phone's screen ${live.join(' / ')} ms`);
    check('phone speed: a new line reaches the phone in under 1.5 s (median), every time', ok.length === 5 && ok[2] < 1500, live.join(' / '));
    // A touch, to the page answering it.
    const taps = [];
    for (let i = 0; i < 6; i++) {
      const p = await ev(`(() => { const b = document.getElementById('bFold').getBoundingClientRect(); window.__tapAt = 0; addEventListener('touchstart', () => { window.__tapAt = performance.now(); }, { once: true, capture: true }); window.__seen = new Promise((done) => { const was = document.getElementById('chats').classList.contains('folded'); const mo = new MutationObserver(() => { if (document.getElementById('chats').classList.contains('folded') !== was) { mo.disconnect(); requestAnimationFrame(() => done(Math.round(performance.now() - window.__tapAt))); } }); mo.observe(document.getElementById('chats'), { attributes: true, childList: true, subtree: true }); }); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      taps.push(await ev('window.__seen'));
      await sleep(250);
    }
    const tapMid = taps.slice().sort((a, b) => a - b)[3];
    lines.push(`      speed: touch to the screen changing ${taps.join(' / ')} ms`);
    check('phone speed: a touch is answered on screen in under 100 ms (median)', tapMid < 100, taps.join(' / '));
    if (await ev(`document.getElementById('chats').classList.contains('folded')`)) await tapOn('#bFold');
    // QR codes made by qr.js, read back by the phone's own QR reader
    // (Chrome's BarcodeDetector, the same as Android's camera scanning).
    const { qrSvg } = require('../qr.js');
    const has = await ev(`typeof BarcodeDetector !== 'undefined' && BarcodeDetector.getSupportedFormats().then((f) => f.includes('qr_code'))`);
    if (has) {
      const samples = ['http://192.168.1.23:52814/?t=' + 'ab12'.repeat(12), 'Short', 'é 日本語 😀 mixed text', 'x'.repeat(300) + '-end', Array.from({ length: 600 }, (_, i) => String.fromCharCode(33 + (i * 7) % 90)).join('')];
      for (const [i, text] of samples.entries()) {
        for (const ecc of ['L', 'M', 'H']) {
          let svg; try { svg = qrSvg(text, { ecc, margin: 4 }); } catch { continue; }
          const got = await ev(`(async () => { const img = new Image(); img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(${JSON.stringify(svg)}))); await img.decode(); const c = document.createElement('canvas'); const n = 8; c.width = img.naturalWidth * n; c.height = img.naturalHeight * n; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(img, 0, 0, c.width, c.height); const r = await new BarcodeDetector({ formats: ['qr_code'] }).detect(c); return r.length ? r[0].rawValue : null; })()`);
          check(`phone reads our QR code #${i + 1} (${text.length} signs, level ${ecc})`, got === text, JSON.stringify(got).slice(0, 80));
        }
      }
    } else lines.push('      (this phone\'s Chrome has no QR reader: QR scan check skipped)');
    // An Allow request arrives while the page is open.
    fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'p1', session: 'working', cwd: 'C:\\demo\\site', tool: 'Bash', input: { command: 'git push --force origin main' }, words: 'Upload the commits to GitHub', canAlways: true, danger: ['force-pushes, which can erase commits on GitHub'], secrets: [] }));
    await sleep(1500);
    const a = await ev(`(${AUDIT})()`);
    const box = await ev(`(() => { const b = document.querySelector('#boxes .box'); if (!b) return null; const x = b.getBoundingClientRect(); const btns = [...b.querySelectorAll('button')].map((k) => { const y = k.getBoundingClientRect(); return { t: k.textContent, ok: y.bottom <= innerHeight && y.top >= 0 && y.height >= 24 }; }); return { bottom: x.bottom, H: innerHeight, btns }; })()`);
    check('phone: the Allow box shows with all its buttons on screen and finger-sized', box && box.btns.length === 3 && box.btns.every((b) => b.ok), JSON.stringify(box));
    check('phone: page audit with the Allow box', a.problems.length === 0, a.problems.join(' | '));
    await shot('phone_allow');
    // Touch Deny: the answer reaches the bridge.
    await tapOn('[data-perm="deny"]'); await sleep(800);
    const ans = (() => { try { return JSON.parse(fs.readFileSync(path.join(bridge, 'permission_answer.json'), 'utf8')); } catch { return null; } })();
    check('phone: touching Deny sends the answer to the player', ans && ans.id === 'p1' && ans.action === 'deny', JSON.stringify(ans));
  } catch (e) { check('phone test ran to the end', false, e.message); }
  finally {
    try { if (cdp) cdp.close(); } catch {}
    run(['reverse', '--remove', `tcp:${port}`]); run(['forward', '--remove', `tcp:${devPort}`]);
    try { server.kill(); } catch {}
    setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 800);
  }
  console.log(lines.join('\n'));
  console.log(`\nphone: ${checks} checks, ${fails} failed. Pictures: ${outDir}`);
  process.exitCode = fails ? 1 : 0;
})();
