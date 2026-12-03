// Every button and every setting of the shared list (catalog.json) is in the
// browser / phone player, at every width (phone 320 px to desktop 1280 px), in
// every view (normal / chat / compact), in Chrome and inside the phone app,
// and as a phone over the network (where computer-only buttons must still be
// there, greyed with the reason). The Windows window has its own parity check
// (selftest\rig\tests_parity.ps1), the terminal player too (terminal_parity_test.js).
// Then the buttons that are safe to press are pressed: no page errors, and
// each does what it says (settings saved, files attached, dashboard tabs ...).
//   node selftest/parity_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const smart = require('../smart.js');

const root = path.join(__dirname, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo-site'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const settingsFile = path.join(work, 'settings.json');
fs.writeFileSync(settingsFile, JSON.stringify({ foreign: 'keep me', prompts: ['Continue', 'Run the tests'] }));
const at = (min) => new Date(Date.now() - min * 60000).toISOString();
const U = (text, m) => ({ type: 'user', uuid: `00000000-0000-4000-8000-${String(1e11 + m)}`, timestamp: at(m), cwd: work, entrypoint: 'claude-vscode', permissionMode: 'auto', message: { role: 'user', content: text } });
const A = (m, stop, content) => ({ type: 'assistant', timestamp: at(m), cwd: work, message: { model: 'claude-opus-5-5', stop_reason: stop, usage: { input_tokens: 2000, output_tokens: 300 }, content } });
const R = (id, m, text) => ({ type: 'user', timestamp: at(m), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const longOut = Array.from({ length: 30 }, (_, i) => `line ${i + 1} of the test output`).join('\n');
fs.writeFileSync(path.join(projects, 'C--demo-site', 'busy.jsonl'), [U('Build the page and run it on http://localhost:5999', 6),
  A(5, 'tool_use', [{ type: 'tool_use', id: 't0', name: 'TodoWrite', input: { todos: [{ content: 'Write the page', status: 'completed' }, { content: 'Test it', status: 'in_progress' }] } }]), R('t0', 5, 'ok'),
  A(5, 'tool_use', [{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: path.join(work, 'index.html'), old_string: 'a', new_string: 'b' } }]), R('t1', 5, 'ok'),
  A(4, 'tool_use', [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }]), R('t2', 4, longOut),
  A(1, 'tool_use', [{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'npm run dev', description: 'Start the page' } }])].map((l) => JSON.stringify(l)).join('\n') + '\n');

let checks = 0; let fails = 0; let step = 'start'; const cleanup = [];
const check = (name, ok, detail) => { step = 'after: ' + name; checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 700) : ''}`); return !!ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const wait = new Map(); const events = [];
    ws.onopen = () => resolve({ events, send: (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }), close: () => ws.close() });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } else if (m.method) events.push(m); };
  });
}

// Inside the page: can each catalog button be reached from where it lives?
const REACH = String(async function reach(cat, view) {
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width >= 14 && r.height >= 14 && cs.visibility !== 'hidden' && cs.display !== 'none' && r.right <= innerWidth + 0.5 && r.left >= -0.5 && r.bottom <= innerHeight + 0.5; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const menuHas = (id) => !!document.querySelector('.menu [data-menu="' + id + '"]');
  const out = {};
  // The bars as in the design: top bar = chat list, Smart menu, settings, tiny, close; nothing extra,
  // plus the + New chat the user asked for on 2026-11-13 (first, before the chat list), and before it
  // the right side of the header of Claude's panel (VS Code 2.1.335, user's request 2026-12-03): the
  // lines added / removed (only when the chat changed files; hidden at 360 px and less, as VS Code),
  // Bookmarks and Session history (wider than 400 px; on a phone they are in the Smart menu).
  const barNow = [...document.querySelectorAll('header button')].filter(vis).map((b) => b.dataset.act || b.id).join(' ');
  const vsh = innerWidth > 400 ? 'bBook bHist ' : '';
  out.__bar = view === 'tiny' || barNow === vsh + 'newChat chats smart settings tiny close' || (innerWidth > 360 && barNow === 'bDiff ' + vsh + 'newChat chats smart settings tiny close') ? 'ok' : '';
  out.__barIs = barNow;
  const boxNow = [...document.querySelectorAll('#send .bottom button, #send .bottom [role=button], #send .top button')].filter(vis).map((b) => b.dataset.act || b.id);
  out.__box = view === 'tiny' || boxNow.every((x) => ['attach', 'slash', 'model', 'mode', 'mic', 'send', 'stop', 'bCtx'].includes(x)) ? 'ok' : '';
  out.__boxIs = boxNow.join(' ');
  for (const a of cat.actions) {
    let how = '';
    if (a.place === 'top') {
      const el = document.querySelector('header [data-act="' + a.id + '"]');
      if (vis(el)) how = 'bar';
      else if (vis(document.getElementById('bMore'))) { document.getElementById('bMore').click(); await wait(30); if (menuHas(a.id)) how = 'more'; closeMenus(); }
    } else if (a.place === 'message') {
      if (view === 'tiny') { out[a.id] = 'n/a'; continue; }
      const el = document.querySelector('#send [data-act="' + a.id + '"]');
      if (vis(el)) how = 'box';
      else if (['attachFiles', 'attachCopied', 'mention', 'webSearch'].includes(a.id)) { document.getElementById('bPlus').click(); await wait(30); if (menuHas(a.id)) how = '+ menu'; closeMenus(); }
      else if (a.id === 'stop' || a.id === 'send') { if (el && document.querySelector('#send [data-act="' + (a.id === 'stop' ? 'send' : 'stop') + '"]')) how = 'swaps with ' + (a.id === 'stop' ? 'Send' : 'Stop'); }
    } else if (a.place === 'step') {
      if (view !== 'normal') { out[a.id] = 'n/a'; continue; }
      if (document.querySelector('#conv [data-act="details"]')) how = 'step';
    } else if (a.place === 'smart') {
      const b = document.querySelector('header [data-act="smart"]');
      if (vis(b)) { b.click(); await wait(30); if (menuHas(a.id)) how = 'smart menu'; closeMenus(); }
    } else if (a.place === 'tools') {
      await ACT.tools(); await wait(30);
      if (document.querySelector('#sheet [data-tool="' + a.id + '"]')) how = 'tools'; closeSheet();
    }
    out[a.id] = how;
  }
  return out;
});

(async () => {
  const browser = smart.findBrowser && smart.findBrowser();
  if (!browser) { console.log('SKIP  no Chrome or Edge found'); return; }
  const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: settingsFile, MINI_PLAYER_ATTACHMENTS: path.join(work, 'attachments'), MIRROR_DOWNLOADS: path.join(work, 'dl'), MIRROR_SEARCH_INDEX: path.join(work, 'index') };
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  cleanup.push(() => server.kill());
  let said = ''; server.stdout.on('data', (d) => { said += d; }); server.stderr.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  if (!check('test player started', !!url, said)) { server.kill(); process.exitCode = 1; return; }
  const key = new URL(url).searchParams.get('t'); const port = new URL(url).port;
  // A fake add-on heartbeat, so the page may send (requests are answered below).
  const beat = setInterval(() => { try { fs.writeFileSync(path.join(bridge, 'alive.1.json'), JSON.stringify({ time: Date.now() })); } catch {} }, 1000);
  fs.writeFileSync(path.join(bridge, 'alive.1.json'), JSON.stringify({ time: Date.now() }));
  const profile = path.join(work, 'profile');
  const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  cleanup.push(() => { try { chrome.kill(); } catch {} }, () => clearInterval(beat));
  let dport = '';
  for (let i = 0; i < 100 && !dport; i++) { await sleep(100); try { dport = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
  const cdp = await connect(`ws://127.0.0.1:${dport[0]}${dport[1].trim()}`);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, s);
  await send('Page.enable'); await send('Runtime.enable');
  const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
  const errors = () => cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')).map((e) => JSON.stringify(e.params).slice(0, 300));
  let appScript = null;
  const load = async (size, extra, inAppStub) => {
    await send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: size.mobile ? 2 : 1, mobile: !!size.mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: !!size.mobile });
    if (appScript) { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: appScript }); appScript = null; }
    if (inAppStub) appScript = (await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.ClaudeRemoteApp = { isApp: () => true, version: () => "1.1", setup() {}, alertsOn: () => true, logout() { window.__loggedOut = true; } };' })).identifier;
    await send('Page.navigate', { url });
    await sleep(400);
    await run(`localStorage.clear(); ${extra || ''} true`);
    await send('Page.reload', {});
    for (let i = 0; i < 80; i++) { let ready = false; try { ready = await run('typeof S !== "undefined" && !!S && !!S.chats && !!CAT && !!document.getElementById("bStop")'); } catch {} if (ready) break; await sleep(100); }
    await sleep(500);
  };

  // ---- 1) reach every button: widths x views, Chrome and the phone app
  const sizes = [{ n: 'phone 320', w: 320, h: 640, mobile: true }, { n: 'phone 360', w: 360, h: 740, mobile: true }, { n: 'phone 390', w: 390, h: 844, mobile: true }, { n: 'window 440', w: 440, h: 760 }, { n: 'desktop 1280', w: 1280, h: 800 }];
  const views = ['normal', 'chat', 'compact'];
  for (const app of [false, true]) {
    for (const size of sizes) {
      if (app && !size.mobile) continue;
      for (const view of views) {
        await load(size, `localStorage.setItem('mirror.set.view', JSON.stringify('${view}'));`, app);
        const got = await run(`(${REACH})(${JSON.stringify(catalog)}, ${JSON.stringify(view)})`);
        const missing = Object.entries(got).filter(([k, how]) => !k.startsWith('__') && !how).map(([id]) => id);
        check(`${app ? 'phone app' : 'Chrome'}, ${size.n}, view ${view}: all ${catalog.actions.length} buttons reachable`, missing.length === 0, `missing: ${missing.join(', ')}`);
        check(`${app ? 'phone app' : 'Chrome'}, ${size.n}, view ${view}: bars exactly as the Figma design`, got.__bar === 'ok' && got.__box === 'ok', `top bar: ${got.__barIs} | message box: ${got.__boxIs}`);
      }
    }
  }
  // Tiny view: the bar's buttons stay one tap away (More), the message box is folded away by design.
  await load(sizes[1], `localStorage.setItem('mirror.tiny', 'true');`);
  let got = await run(`(${REACH})(${JSON.stringify(catalog)}, 'tiny')`);
  check('tiny view: every bar and menu button still reachable', Object.entries(got).every(([k, how]) => k.startsWith('__') || how), JSON.stringify(got));
  // The Smart menu (now the longest) stays inside a small phone screen and scrolls.
  await load(sizes[0]);
  check('phone 320: the Smart menu fits the screen (scrolls inside)', await run(`(() => { $('bMenu').click(); const m = document.querySelector('.menu'); const r = m.getBoundingClientRect(); const ok = r.top >= 0 && r.bottom <= innerHeight + 0.5 && m.scrollHeight >= m.clientHeight; closeMenus(); return ok; })()`));

  // ---- 2) Settings: every setting of the list, in its group, on a phone and on a computer
  for (const size of [sizes[0], sizes[4]]) {
    await load(size);
    await run('settingsSheet()'); await sleep(400);
    const keys = await run('[...document.querySelectorAll("#sheet [data-setting]")].map((e) => e.dataset.setting)');
    const missing = catalog.settings.filter((x) => !keys.includes(x.key)).map((x) => x.key);
    check(`Settings sheet (${size.n}) has all ${catalog.settings.length} settings`, missing.length === 0, `missing: ${missing.join(', ')}`);
    check(`Settings sheet (${size.n}) has a Log out button at the top, on screen`, await run(`(() => { const b = document.getElementById('setLogout'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width >= 14 && r.top >= 0 && r.bottom <= innerHeight && /Phones: log them all out|Log out of this phone/.test(b.textContent); })()`));
    const off = await run('(() => { const W = innerWidth; return [...document.querySelectorAll("#sheet .panel input, #sheet .panel select, #sheet .panel textarea, #sheet .panel button")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > W + 0.5 || r.left < -0.5); }).map((e) => e.id || e.dataset.settest || e.tagName); })()');
    check(`Settings sheet (${size.n}): nothing sticks out sideways`, off.length === 0, off.join(', '));
    await run('closeSheet()');
  }

  // Simpler Settings: the 8 basic ones show, the rest folded; Find; Reset to defaults (form only, own texts kept).
  await load(sizes[4]);
  await run(`store.set('setAdv', false); settingsSheet()`); await sleep(400);
  const vis = () => run('[...document.querySelectorAll("#sheet .sitem")].filter((e) => e.offsetParent !== null).map((e) => e.querySelector("[data-setting]").dataset.setting)');
  const basics = catalog.settings.filter((x) => x.basic).map((x) => x.key);
  let shown = await vis();
  check('Settings opens with exactly the 8 basic settings shown, the rest folded', basics.length === 8 && shown.length === 8 && basics.every((k) => shown.includes(k)), shown.join(','));
  await run(`$('setAdv').click()`); shown = await vis();
  check('"Show all settings" unfolds every setting', shown.length === catalog.settings.filter((x) => !x.inline).length, String(shown.length));
  await run(`$('setAdv').click(); $('setFind').value = 'quiet'; $('setFind').dispatchEvent(new Event('input'))`); shown = await vis();
  check('Find "quiet": the quiet-hours settings (folded ones too), nothing else', shown.includes('quietFrom') && shown.includes('quietAllowApproval') && !shown.includes('sound'), shown.join(','));
  await run(`$('setFind').value = 'zzqqx'; $('setFind').dispatchEvent(new Event('input'))`);
  check('Find with no match says so', await run(`!$('setNone').hidden && $('setNone').offsetParent !== null`));
  await run(`$('setFind').value = ''; $('setFind').dispatchEvent(new Event('input')); $('cs_theme').value = 'light'; $('cs_stuckMinutes').value = '33'; $('cs_ntfy').value = 'my-topic'; $('setReset').click()`);
  check('Reset to defaults fills the defaults in, keeps own texts, says to press Save', await run(`$('cs_theme').value === 'dark' && $('cs_stuckMinutes').value === '5' && $('cs_ntfy').value === 'my-topic' && /Press Save/.test($('setMsg').textContent)`));
  await run('closeSheet()');
  await run(`settingsSheet('quietFrom')`); await sleep(300);
  check('Opening Settings at a folded setting (palette) unfolds it', await run(`!$('setMore').hidden && document.querySelector('[data-setting="quietFrom"]').offsetParent !== null`));
  await run(`closeSheet(); store.set('setAdv', false)`);
  // One-click modes: Normal ticked at first; Presenting saves at once (device: this browser; shared: settings.json) and gets the tick.
  await run('settingsSheet()'); await sleep(300);
  check('One-click modes: 6 buttons on top, Normal ticked at first', await run(`document.querySelectorAll('#setModes [data-mode]').length === 6 && document.querySelector('[data-mode="normal"]').classList.contains('on') && !document.querySelector('[data-mode="focus"]').classList.contains('on')`));
  await run(`useMode('presenting')`); await sleep(500);
  check('Presenting: screen-share on and sound off in this browser, ticked, sheet still open', await run(`prefs.share === true && prefs.sound === false && document.body.classList.contains('share') && document.querySelector('[data-mode="presenting"]').classList.contains('on') && $('sheet').classList.contains('on')`));
  await run(`useMode('away')`); await sleep(500);
  check('Away: phone alerts for everything written to the shared settings', JSON.parse(fs.readFileSync(settingsFile, 'utf8')).notifyOn.includes('done'));
  await run(`useMode('normal')`); await sleep(500);
  await run('closeSheet()');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'F1', code: 'F1', windowsVirtualKeyCode: 112 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'F1', code: 'F1', windowsVirtualKeyCode: 112 }); await sleep(300);
  check('F1: keyboard shortcuts sheet with every browser shortcut of the list; F1 again closes it', await run(`!!$('kgrid') && $('kgrid').querySelectorAll('kbd').length === ${catalog.shortcuts.filter((s) => s.in.includes('web')).length}`) && await (async () => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'F1', code: 'F1', windowsVirtualKeyCode: 112 }); await sleep(200); return run(`!$('sheet').classList.contains('on')`); })());
  // The round arrow on a message of yours: the same three items as Claude's panel in VS Code 2.1.335.
  const msgMenu = await run(`(async () => { const b = document.querySelector('[data-rewind]'); if (!b) return 'no arrow'; b.click(); await new Promise((r) => setTimeout(r, 150)); const m = [...document.querySelectorAll('.menu [data-menu]')].map((x) => x.textContent).join('|'); closeMenus(); return m; })()`);
  check('Message actions: Fork session from here, Rewind code to here, Fork session and rewind code', msgMenu === 'Fork session from here|Rewind code to here|Fork session and rewind code', msgMenu);
  // Undo bar instead of Yes / No: runs after the time, Undo stops it.
  await run(`window.__u = 0; undoBar('Putting back a.txt', () => { window.__u++; }, 1)`);
  const ubar = await run(`$('undoBar').classList.contains('on') && /Putting back a\\.txt/.test($('undoText').textContent)`);
  await sleep(1400);
  const uran = await run('window.__u === 1 && !$("undoBar").classList.contains("on")');
  await run(`undoBar('Putting back b.txt', () => { window.__u += 10; }, 1); $('undoBtn').click()`); await sleep(1400);
  await run(`mirrorHistory.list = ['first', 'second']; mirrorHistory.at = -1; $('msg').value = ''; $('msg').focus()`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 });
  const histUp = await run(`$('msg').value`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
  check('Message history: Up in an empty box brings back the last message sent, Down goes back to the draft', histUp === 'second' && (await run(`$('msg').value`)) === '', histUp);
  check('Explained words: "commit" and "token" in Claude\'s words get a dotted line with their meaning; code is left alone', await run(`(async () => { await mirrorWords.load(); const d = document.createElement('div'); d.innerHTML = 'Made a commit of the token count <code>commit</code>'; mirrorWords.mark(d); const a = [...d.querySelectorAll('abbr.gl')].map((x) => x.textContent); return a.join() === 'commit,token' && !d.querySelector('code abbr') && /git/.test(mirrorWords.meaning('commit')); })()`));
  check('Colour-blind theme: blue for done, orange for failed', await run(`(() => { const was = document.documentElement.getAttribute('data-theme'); document.documentElement.setAttribute('data-theme', 'colorblind'); const s = getComputedStyle(document.documentElement); const ok = s.getPropertyValue('--done').trim().toUpperCase() === '#6CB6FF' && s.getPropertyValue('--failed').trim().toUpperCase() === '#FFB347'; if (was) document.documentElement.setAttribute('data-theme', was); else document.documentElement.removeAttribute('data-theme'); return ok; })()`));
  check('Simple English: on in English, labels use the plainer words; off, the normal ones', await run(`(() => { const was = window.SIMPLE_ON; window.SIMPLE_ON = true; const a = t('Weekly report'); window.SIMPLE_ON = false; const b = t('Weekly report'); window.SIMPLE_ON = was; return LANG !== 'en' || (a === "This week's summary" && b === 'Weekly report'); })()`));
  check('Sending to: the line above the message box names the followed chat\'s project; 4 quick-reply chips', await run(`(() => { mirrorSend.draw(); const p = mirrorSend.project(); return (!p || $('sendTo').textContent.includes(p)) && document.querySelectorAll('#quick [data-quick]').length === 4; })()`));
  await run(`ACT.library()`); await sleep(300);
  check('Prompt library: 10 messages; choosing one puts it in the box with the blank (___) selected', await run(`(() => { const n = document.querySelectorAll('[data-lib]').length; document.querySelector('[data-lib="0"]').click(); const b = $('msg'); const ok = n === 10 && b.value.startsWith('Fix the bug in ___') && b.value.slice(b.selectionStart, b.selectionEnd) === '___'; b.value = ''; b.dispatchEvent(new Event('input')); return ok; })()`));
  check('Offline: a message that could not be sent (player stopped) waits on this device (and the box is cleared)', await run(`(async () => { localStorage.removeItem('mirror.offline'); const realPost = window.post; const could = S.canSend; window.post = async (p, body) => p === '/send' ? { ok: false, offline: true, error: 'The player has stopped. Start it again.' } : realPost(p, body); S.canSend = true; $('msg').value = 'hello later'; try { await sendMessage(); } finally { window.post = realPost; S.canSend = could; } const q = mirrorSend.queued(); localStorage.removeItem('mirror.offline'); return q.length === 1 && q[0].text === 'hello later' && $('msg').value === ''; })()`));
  check('Swipe to answer: a right swipe on the Allow box asks to allow (with Undo); a risky step is never allowed by a swipe', await run(`(async () => {
    const b = $('boxes'); b.innerHTML = '<div class="box" role="alertdialog"><div class="row"><button data-perm="allow">A</button><button data-perm="deny">D</button></div></div>';
    let clicked = ''; b.querySelector('[data-perm="allow"]').onclick = () => { clicked = 'allow'; };
    const sw = (dx) => { const box = b.querySelector('.box'); const tt = (x) => [new Touch({ identifier: 1, target: box, clientX: x, clientY: 100 })]; box.dispatchEvent(new TouchEvent('touchstart', { touches: tt(100), bubbles: true })); box.dispatchEvent(new TouchEvent('touchmove', { touches: tt(100 + dx), bubbles: true })); box.dispatchEvent(new TouchEvent('touchend', { touches: [], bubbles: true })); };
    sw(150); const bar = $('undoBar').classList.contains('on') && /Allowing/.test($('undoText').textContent); $('undoBtn').click();
    b.querySelector('.box').classList.add('risky'); sw(150); const riskyBar = $('undoBar').classList.contains('on');
    b.innerHTML = ''; return bar && !riskyBar && clicked === ''; })()`));
  check('My computers: this computer is remembered on this device', await run(`mirrorDevices.list().some((c) => c.origin === location.origin)`));
  check('Low-data mode: long outputs folded, a tap opens one', await run(`(() => { devSet('lowData', true); apply(S); const o = document.querySelector('#conv .out'); const ok = document.body.classList.contains('lowdata') && (!o || getComputedStyle(o.querySelector('pre')).display === 'none'); devSet('lowData', false); apply(S); return ok && !document.body.classList.contains('lowdata'); })()`));
  check('Chat names: Smart menu entry opens Name, colour, note and pin for the followed chat', await run(`(async () => { if (!S.chats.length) return true; await ACT.renameChat(); const ok = !!$('clName') && !!$('clColor') && !!$('clPin'); closeSheet(); return ok; })()`));
  check('Right-click on a chat: a menu with Follow and Copy the project folder', await run(`(() => { const c = document.querySelector('.chat[data-follow]'); if (!c) return true; mirrorMenuFor(c, 40, 40); const m = document.querySelector('.menu'); const ok = !!m && /Follow/.test(m.textContent) && /Copy the project folder/.test(m.textContent); closeMenus(); return ok; })()`));
  check('Undo bar: shows the step, runs it after the time; Undo in time stops it', ubar && uran && await run('window.__u === 1'));
  await run('settingsSheet()'); await sleep(300);
  check('Normal: puts them back (share off, sound on, done alerts off), Normal ticked again', await run(`prefs.share === false && prefs.sound === true && document.querySelector('[data-mode="normal"]').classList.contains('on')`) && !JSON.parse(fs.readFileSync(settingsFile, 'utf8')).notifyOn.includes('done'));
  await run('closeSheet()');

  // ---- 3) press the buttons that are safe to press, check what they did
  await load(sizes[4]);
  const before = errors().length;
  // Settings round trip: a shared value, a device value, a list; other keys kept.
  await run('settingsSheet()'); await sleep(400);
  await run(`(() => { document.getElementById('cs_quietFrom').value = '22:30'; document.getElementById('cs_quietTo').value = '07:00'; document.getElementById('cs_stuckMinutes').value = '9'; document.getElementById('cs_prompts').value = 'Alpha\\nBeta\\nGamma'; document.querySelector('[data-multi="notifyOn"][value="done"]').checked = true; document.getElementById('cs_speak').checked = true; document.getElementById('cs_theme').value = 'light'; document.getElementById('cs_view').value = 'chat'; })()`);
  await run('saveSettings()'); await sleep(500);
  const saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  check('Save: shared settings written (quiet hours, stuck minutes, prompts, alert kinds)', saved.quietFrom === '22:30' && saved.quietTo === '07:00' && saved.stuckMinutes === 9 && saved.prompts.join() === 'Alpha,Beta,Gamma' && saved.notifyOn.includes('done'), JSON.stringify(saved));
  check('Save: settings the page does not show are kept (foreign key)', saved.foreign === 'keep me');
  check('Save: device settings stay in this browser (theme, view, speak) and take effect', await run(`store.get('theme') === 'light' && store.get('set.view') === 'chat' && store.get('set.speak') === true && document.documentElement.getAttribute('data-theme') === 'light' && document.body.classList.contains('view-chat')`) && saved.theme === undefined);
  await run('settingsSheet()'); await sleep(300);
  await run(`document.getElementById('cs_quietFrom').value = '25:99'`); await run('saveSettings()'); await sleep(300);
  check('Save: a wrong value is refused with plain words, nothing written', /time like 22:00/.test(await run(`document.getElementById('setMsg').textContent`)) && JSON.parse(fs.readFileSync(settingsFile, 'utf8')).quietFrom === '22:30');
  await run('closeSheet()');
  await run(`store.set('set.view', 'normal'); applyView()`);
  // Quick prompts: the saved list, Ctrl+2 puts the second one in the box.
  await run(`promptsMenu()`); await sleep(100);
  check('Quick prompts menu: the saved prompts and "Change these..."', await run(`(() => { const t = document.querySelector('.menu').textContent; return /Alpha/.test(t) && /Gamma/.test(t) && /Change these/.test(t); })()`));
  await run('closeMenus()');
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: '2', code: 'Digit2', modifiers: 2, windowsVirtualKeyCode: 50 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: '2', code: 'Digit2', modifiers: 2, windowsVirtualKeyCode: 50 });
  await sleep(100);
  check('Ctrl+2 puts quick prompt 2 in the message box', (await run(`$('msg').value`)) === 'Beta');
  // Attach: a real picture goes through /attach; the message lists its location.
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  await run(`(async () => { const bin = atob(${JSON.stringify(png.split(',')[1])}); const b = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))], { type: 'image/png' }); await attachBlob(b, 'dot.png'); })()`);
  const files = fs.existsSync(path.join(work, 'attachments')) ? fs.readdirSync(path.join(work, 'attachments')) : [];
  check('attach a picture: saved under attachments, shown as a chip', files.some((f) => /dot\.png$/.test(f)) && (await run(`document.querySelectorAll('#attached .achip').length`)) === 1, files.join(','));
  // Sending: the add-on stand-in answers each request and keeps what it got.
  const gotRequests = [];
  const answer = setInterval(() => { const f = path.join(bridge, 'request.json'); if (!fs.existsSync(f)) return; try { const r = JSON.parse(fs.readFileSync(f, 'utf8')); fs.unlinkSync(f); gotRequests.push(r); fs.writeFileSync(path.join(bridge, 'ack.json'), JSON.stringify({ id: r.id, ok: true })); } catch {} }, 20);
  await run(`ACT.webSearch()`);
  await run(`$('msg').value = 'Look at this'; sendMessage()`); await sleep(600);
  const sent = gotRequests.find((r) => r.text);
  check('send with a picture and web browsing: the same words as the Windows player', sent && /^Look at this\n\nPlease browse the web for this\.\n\nAttached from Mirror for Claude \(open these files to see them\):\n- .*dot\.png$/.test(sent.text), sent && sent.text);
  check('after sending, the chips are gone', (await run(`document.querySelectorAll('#attached .achip').length`)) === 0);
  await run(`ACT.stop()`); await sleep(400);
  check('Stop: asks the add-on to press Escape in Claude\'s box', gotRequests.some((r) => r.key === 'escape' && r.text === ''));
  await run(`ACT.mode()`); await sleep(400);
  check('Mode: asks the add-on to press Shift+Tab', gotRequests.some((r) => r.key === 'shift+tab'));
  await run(`ACT.model()`); await sleep(400);
  check('Model: sends /model (opens Claude\'s model list)', gotRequests.some((r) => r.text === '/model'));
  check('Stop shows instead of Send while Claude works and the box is empty', await run(`!$('bStop').hidden && $('bSend').hidden`));
  await run(`$('msg').value = 'x'; $('msg').dispatchEvent(new Event('input', { bubbles: true }))`);
  check('typing brings Send back (a message can still be queued)', await run(`$('bStop').hidden && !$('bSend').hidden`));
  await run(`$('msg').value = ''; $('msg').dispatchEvent(new Event('input', { bubbles: true }))`);
  clearInterval(answer);
  // Step details: a long output is cut, the button shows it whole.
  check('a long step output is cut, "Show the whole step" fetches all 30 lines and opens it', await run(`(async () => { const b = document.querySelector('#conv [data-act="details"]'); const pre = b && b.previousElementSibling && b.previousElementSibling.querySelector('.out pre'); if (!pre || pre.classList.contains('open') || /line 30 /.test(pre.textContent)) return false; b.click(); await new Promise((r) => setTimeout(r, 400)); return pre.classList.contains('open') && /line 30 of the test output/.test(pre.textContent); })()`));
  // Dashboard: every tab draws; files and tasks come from the chat.
  for (const tab of ['files', 'tasks', 'usage', 'sessions', 'project']) {
    await run(`dashSheet('${tab}')`); await sleep(tab === 'usage' ? 3000 : 600);
    const txt = await run(`document.getElementById('dashBody') ? document.getElementById('dashBody').textContent : ''`);
    const want = { files: /index\.html/, tasks: /1 \/ 2.*Write the page/s, usage: /./, sessions: /Build the page/, project: /git project|Branch/ }[tab];
    check(`Dashboard tab ${tab} shows the chat's data`, want.test(txt), txt.slice(0, 200));
  }
  await run('closeSheet()');
  // Control room, live preview (address found in the chat), tools, smart menu items.
  await run('roomSheet()'); await sleep(1200);
  check('Control room: a tile per chat with Follow, Stop and a reply box', await run(`document.querySelectorAll('#roomBody .tile').length >= 1 && !!document.querySelector('#roomBody [data-room="stop"]') && !!document.querySelector('#roomBody .reply')`));
  check('Mission control: three columns Needs you / Working / Done, every chat in one of them', await run(`[...document.querySelectorAll('#roomBody .rcol')].map((c) => c.dataset.col).join() === 'need,working,done' && document.querySelectorAll('#roomBody .rcol .tile').length === S.chats.length`));
  check('Timeline bar: under the chat, marks drawn from the chat (timeline.js), shown once there are a few steps', await run(`!!$('tbar') && $('tbar').querySelectorAll('.mk').length === MirrorTimeline.marks(S.items).length && $('tbar').classList.contains('on') === (S.items.length > 3)`));
  await run('closeSheet()');
  check('Live preview finds the page address in the chat', (await run('guessUrl()')) === 'http://localhost:5999');
  await run('ACT.tools()'); await sleep(300);
  await run(`document.getElementById('arg_dangerCheck').value = 'git push --force origin main'; runTool('dangerCheck')`); await sleep(2500);
  check('Tools: Check a command for danger runs on the computer and answers', /force/i.test(await run(`document.getElementById('toolOut').textContent`)), await run(`document.getElementById('toolOut').textContent`));
  await run('closeSheet()');
  await run('nextView()');
  check('Next view switches normal -> chat', await run(`store.get('set.view') === 'chat' && document.body.classList.contains('view-chat')`));
  await run(`store.set('set.view', 'normal'); applyView()`);
  check('no page errors while pressing the buttons', errors().length === before, errors().slice(before).join(' | '));

  // ---- 3b) EVERY button of the list pressed, A to Z: each must visibly do its job
  // (sheet, menu, toast, a request to the computer, the file picker ...) and no page error.
  // Pop-up questions answer "no" and requests that would really change this computer
  // (uninstall, repair, build, run all tests, open other players) are recorded, not done.
  await load(sizes[4]);
  const pressed = await run(`(async () => {
    window.confirm = () => false; window.prompt = () => null; window.alert = () => {};
    const heavy = ['installRepair', 'installUninstall', 'buildApk', 'runTests', 'openBrowserPlayer', 'openGames', 'openWindowsPlayer', 'openTerminalPlayer', 'autostart', 'installReport', 'shot'];
    const posts = []; const realPost = post;
    post = async (p, b) => { posts.push(p + ' ' + JSON.stringify(b || {}).slice(0, 80)); if (p === '/tool' && heavy.includes(b.id)) return { ok: true, out: 'recorded' }; if (p === '/key' || p === '/send') return { ok: true }; return realPost(p, b); };
    let picked = 0; HTMLInputElement.prototype.click = function () { if (this.type === 'file') picked++; };
    // The screen picker waits for a person: here it answers "cancelled" (snip then says "No picture taken.").
    if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = () => Promise.reject(new Error('NotAllowedError'));
    const limit = (p) => Promise.race([Promise.resolve(p), new Promise((r) => setTimeout(() => r('__hung'), 10000))]);
    const out = {};
    for (const a of CAT.actions) {
      closeMenus(); closeSheet(); $('toast').textContent = ''; $('toast').classList.remove('on');
      const before = { posts: posts.length, picked, tiny: prefs.tiny, list: prefs.list, share: prefs.share, view: store.get('set.view'), web: $('attached').textContent, msg: $('msg').value };
      let err = '';
      try {
        const anchor = document.querySelector('[data-act="' + a.id + '"]') || $('bMenu');
        if (a.place === 'tools') { await ACT.tools(); await new Promise((r) => setTimeout(r, 50)); const b = document.querySelector('[data-tool="' + a.id + '"]'); if (a.id === 'dangerCheck') $('arg_dangerCheck').value = 'rm -rf /'; b.click(); await new Promise((r) => setTimeout(r, a.id === 'dangerCheck' || a.id === 'installCheck' || a.id === 'smartStatus' || a.id === 'snapshots' || a.id === 'scanNow' ? 4000 : 300)); }
        else if (a.id === 'details') {
          // "+ New chat" pressed before shows an empty new chat (no steps): go back to the newest chat first.
          if (!document.querySelector('#conv [data-act="details"]')) { await post('/follow', { path: '' }); for (let i = 0; i < 50 && !document.querySelector('#conv [data-act="details"]'); i++) await new Promise((r) => setTimeout(r, 100)); }
          const b = document.querySelector('#conv [data-act="details"]'); if (b) b.click();
        }
        else if (a.id === 'close') { /* closes the window: only checked that it is wired */ out[a.id] = typeof ACT.close === 'function' ? 'wired (closes the window)' : ''; continue; }
        else {
          // Send needs words in the box; Log out (a new key for all phones) is confirmed with yes.
          if (a.id === 'send') $('msg').value = 'Hello from the button test';
          if (a.id === 'logout') window.confirm = () => true;
          if ((await limit(ACT[a.id](anchor))) === '__hung') err = 'hung (no answer within 10 s)';
          window.confirm = () => false;
        }
      } catch (e) { err = String(e && e.message || e); }
      await new Promise((r) => setTimeout(r, 350));
      const did = [];
      if (document.querySelector('.menu')) did.push('menu');
      if ($('sheet').classList.contains('on')) did.push('sheet: ' + ($('sheetPanel').querySelector('h3') || {}).textContent);
      if ($('toast').textContent) did.push('toast: ' + $('toast').textContent.slice(0, 50));
      if (posts.length > before.posts) did.push('asked the computer: ' + posts[posts.length - 1].slice(0, 60));
      if (picked > before.picked) did.push('file picker');
      if (prefs.tiny !== before.tiny) did.push('tiny view'); if (prefs.list !== before.list) did.push('chat list'); if (prefs.share !== before.share) did.push('screen-share'); if (store.get('set.view') !== before.view) did.push('view');
      if ($('attached').textContent !== before.web) did.push('message chips'); if ($('msg').value !== before.msg) did.push('message box');
      if (a.id === 'details' && document.querySelector('#conv .io pre.open')) did.push('step opened');
      if (a.place === 'tools' && $('toolOut') && $('toolOut').textContent && !/^Working/.test($('toolOut').textContent)) did.push('answer: ' + $('toolOut').textContent.slice(0, 50));
      if (document.getElementById('gamesPanel')) { did.push('games panel'); document.getElementById('gamesPanel').remove(); }
      if (document.getElementById('pal') && document.getElementById('pal').classList.contains('on')) { did.push('palette'); window.mirrorPalette.close(); }
      out[a.id] = err ? 'ERROR ' + err : did.join('; ');
      if (prefs.tiny) toggle('tiny'); if (!prefs.list) toggle('list'); if (prefs.share) toggle('share'); store.set('set.view', 'normal'); applyView(); $('msg').value = ''; attached.length = 0; browseWeb = false; drawAttached();
      if (voiceRec) voiceToggle();
    }
    closeMenus(); closeSheet(); post = realPost;
    return out;
  })()`);
  for (const a of catalog.actions) check(`press "${a.id}" (${a.place}): ${String(pressed[a.id] || 'nothing happened').slice(0, 90)}`, pressed[a.id] && !/^ERROR/.test(pressed[a.id]), pressed[a.id]);
  check('no page errors while pressing every button', errors().length === before, errors().slice(before).join(' | '));

  // ---- 4) a phone over the network: computer-only things are there but greyed, and refused
  const phoneGet = (p) => new Promise((done) => http.get({ host: '127.0.0.1', port, path: `${p}?t=${key}` }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => done(JSON.parse(b))); }));
  // The page as a phone sees it: the server's list says local: false.
  const asPhone = await run(`(async () => { const real = loadCatalog; loadCatalog = async () => { await real(); CAT.local = false; return CAT; }; await ACT.tools(); const all = [...document.querySelectorAll('#sheet [data-tool]')]; const r = all.length === ${catalog.actions.filter((a) => a.place === 'tools').length} && all.every((b) => b.disabled); closeSheet(); await settingsSheet(); const off = ${JSON.stringify(catalog.settings.filter((x) => x.localOnly).map((x) => 'cs_' + x.key))}.every((id) => document.getElementById(id) && document.getElementById(id).disabled); closeSheet(); loadCatalog = real; return r && off; })()`);
  check('as a phone: every Tools button and computer-only setting is there, greyed ("Only on the computer itself")', asPhone);
  const st = await phoneGet('/settings');
  check('the settings list never carries a secret value', !JSON.stringify(st.values).includes('hooks.') && st.settings.length === catalog.settings.length);

  clearInterval(beat);
  try { chrome.kill(); } catch {} server.kill(); cdp.close();
  await sleep(500);
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  console.log(`parity (browser and phone): ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})().catch((e) => { console.log(`FAIL  test ran to the end (at: ${step})   -> ` + e.stack); console.log(`parity (browser and phone): ${checks} checks, ${fails + 1} failed`); process.exitCode = 1; for (const f of cleanup) try { f(); } catch {} setTimeout(() => process.exit(1), 1500); });
