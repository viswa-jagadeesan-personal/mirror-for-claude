// The first-run tour and the sample chat of the browser / phone player, in a
// real headless Chrome: shown once, every card reachable by mouse and keys,
// the basics really change, the pretend answers send nothing, replay from the
// gear menu, the sample chat is clearly labelled and leaves when a real chat
// comes, and the brand (logo in the tab and the bar) is there. At phone,
// tablet and desktop widths, dark and light. Pictures go to the work folder.
//   node selftest/welcome_test.js [--keep <folder for pictures>]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const smart = require('../smart.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'welcome-'));
require('./cleanup.js')(work);
const keepAt = (() => { const i = process.argv.indexOf('--keep'); return i > 0 ? process.argv[i + 1] : ''; })();
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(projects, { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const settingsFile = path.join(work, 'settings.json'); fs.writeFileSync(settingsFile, '{}');

let checks = 0; let fails = 0; const cleanup = [];
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300) : ''}`); return ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const wait = new Map(); const events = [];
    ws.onopen = () => resolve({ events, close: () => ws.close(), send: (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); }) });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } else events.push(m); };
  });
}
async function startServer(quiet) {
  const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: settingsFile };
  if (quiet) env.MIRROR_TEST_QUIET = '1'; else delete env.MIRROR_TEST_QUIET;
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  cleanup.push(() => { try { server.kill(); } catch {} });
  let said = ''; server.stdout.on('data', (d) => { said += d; }); server.stderr.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  return { server, url: (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1], said: () => said };
}

(async () => {
  const browser = smart.findBrowser && smart.findBrowser();
  if (!browser) { console.log('SKIP  no Chrome or Edge found'); return; }
  let srv = await startServer(false);
  if (!check('player started (tour and sample chat on)', !!srv.url, srv.said())) { process.exitCode = 1; return; }
  const profile = path.join(work, 'profile');
  const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  cleanup.push(() => { try { chrome.kill(); } catch {} });
  let dport = '';
  for (let i = 0; i < 100 && !dport; i++) { await sleep(100); try { dport = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
  const cdp = await connect(`ws://127.0.0.1:${dport[0]}${dport[1].trim()}`);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, s);
  await send('Page.enable'); await send('Runtime.enable');
  const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
  const errors = () => cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')).map((e) => JSON.stringify(e.params).slice(0, 300));
  const size = async (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  const go = async (url) => { await send('Page.navigate', { url }); for (let i = 0; i < 60; i++) { await sleep(100); try { if (await run('!!(window.S && document.readyState === "complete")')) break; } catch {} } await sleep(700); };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); const f = path.join(work, name + '.png'); fs.writeFileSync(f, Buffer.from(r.data, 'base64')); if (keepAt) { fs.mkdirSync(keepAt, { recursive: true }); fs.copyFileSync(f, path.join(keepAt, name + '.png')); } };
  const key = async (k, code, vk) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk }); await sleep(120); };
  const click = (sel) => run(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`);
  const tourOpen = () => run(`getComputedStyle(document.getElementById('tour')).display === 'flex'`);

  // ---- first visit: the tour
  await size(390, 760, true);
  await go(srv.url);
  check('tour: shows by itself on the first visit', await tourOpen());
  check('tour: first card has the logo and the welcome', await run(`!!document.querySelector('#tour .big img[src^="data:image/png"]') && /Welcome to Mirror for Claude/.test(document.getElementById('tour').textContent)`));
  check('tour: is a dialog with a name (screen readers)', await run(`document.getElementById('tour').getAttribute('role') === 'dialog' && !!document.getElementById('tour').getAttribute('aria-label')`));
  check('tour: Next has the keyboard focus', await run(`document.activeElement && document.activeElement.dataset.tour === 'next'`));
  await shot('tour1_phone_dark');
  const titles = [];
  for (let i = 0; i < 5; i++) { titles.push(await run(`(document.querySelector('#tour h3') || {}).textContent || ''`)); if (i < 4) await click('[data-tour="next"]'); }
  check('tour: 5 cards (3 cards, the basics, try it)', titles.length === 5 && /Answer from here/.test(titles[1]) && /control/.test(titles[2]) && /basics/i.test(titles[3]) && /Try it/.test(titles[4]), titles);
  check('tour: dots show the place', await run(`document.querySelectorAll('#tour .dots i').length === 5 && document.querySelectorAll('#tour .dots i.on').length === 1`));
  await click('[data-tour="back"]');
  check('tour: Back goes one card back', /basics/i.test(await run(`document.querySelector('#tour h3').textContent`)));
  await click('[data-tourtheme="light"]');
  check('tour: theme button really changes the theme', await run(`document.documentElement.getAttribute('data-theme') === 'light' && document.querySelector('[data-tourtheme="light"]').getAttribute('aria-pressed') === 'true'`));
  await shot('tour4_basics_phone_light');
  await click('[data-toursound="0"]');
  check('tour: sound Off is kept', await run(`prefs.sound === false && JSON.parse(localStorage.getItem('mirror.sound')) === false`));
  await click('[data-tourtheme="dark"]'); await click('[data-toursound="1"]');
  await click('[data-tour="next"]');
  const before = fs.readdirSync(bridge).sort().join();
  await click('[data-tourtry="allow"]');
  check('tour: pretend Allow answers in plain words', /Allowed/.test(await run(`document.getElementById('tourDone').textContent`)));
  await click('[data-tourtry="blue"]');
  check('tour: pretend question answers in plain words', /Answered/.test(await run(`document.getElementById('tourDone').textContent`)));
  await sleep(400);
  const after = fs.readdirSync(bridge).filter((n) => !/^(alive|player_alive|web_window|mirror_web|sessions|limits)/.test(n)).sort().join();
  check('tour: pretend answers send nothing to Claude (no request or answer file)', !/answer|request|permission/.test(after), `${before} -> ${after}`);
  await shot('tour5_try_phone_dark');
  // keys stay inside the tour
  for (let i = 0; i < 8; i++) await key('Tab', 'Tab', 9);
  check('tour: Tab keeps the focus inside the tour', await run(`document.getElementById('tour').contains(document.activeElement)`));
  await key('Escape', 'Escape', 27);
  check('tour: Esc closes it', !(await tourOpen()));
  await go(srv.url);
  check('tour: not shown again after a reload', !(await tourOpen()));
  // New users only (2026-11-13): the computer remembers it, so another address of the same computer
  // (Wi-Fi link, anywhere link, a new port), another browser or the phone app does not show it again.
  const wfile = path.join(bridge, 'welcome.json');
  const wread = () => { try { return JSON.parse(fs.readFileSync(wfile, 'utf8')); } catch { return {}; } };
  check('tour: closing it is remembered on the computer (welcome.json web)', wread().web === true, JSON.stringify(wread()));
  const fresh = async () => { await run('localStorage.clear(); true'); await go(srv.url); await sleep(900); return tourOpen(); };
  check('tour: a new address / device of a user who saw it: not shown', !(await fresh()));
  fs.writeFileSync(wfile, JSON.stringify({ windows: true }));
  check('tour: seen only in the Windows window: not shown in the browser either', !(await fresh()));
  fs.writeFileSync(wfile, JSON.stringify({ terminal: true }));
  check('tour: seen only in the terminal: not shown in the browser either', !(await fresh()));
  fs.unlinkSync(wfile);
  check('tour: a really new user (nothing seen anywhere): shown', await fresh());
  await key('Escape', 'Escape', 27);
  check('tour: and remembered for everyone again when closed', !(await tourOpen()) && wread().web === true, JSON.stringify(wread()));
  // replay from the gear menu
  await click('#bGear'); await sleep(200);
  check('gear menu: "Welcome tour" is there', await run(`!!document.querySelector('.menu [data-menu="tour"]')`));
  await click('.menu [data-menu="tour"]'); await sleep(200);
  check('gear menu: Welcome tour opens it again at card 1', (await tourOpen()) && /Welcome/.test(await run(`document.querySelector('#tour h3').textContent`)));
  await click('[data-tour="skip"]');
  check('tour: Skip closes it', !(await tourOpen()));

  // ---- sample chat (no chats at all)
  check('sample chat: labelled bar is shown', await run(`document.getElementById('demoBar').classList.contains('on') && /Sample chat/.test(document.getElementById('demoBar').textContent)`));
  check('sample chat: the made-up chat is drawn (user line, steps, reply)', await run(`/Fix the login bug/.test(document.getElementById('conv').textContent) && /npm test/.test(document.getElementById('conv').textContent) && /12 tests/.test(document.getElementById('conv').textContent)`));
  check('sample chat: in the chat list too', await run(`/Sample chat/.test(document.getElementById('chats').textContent)`));
  check('sample chat: sending is off (nothing can go to a made-up chat)', await run(`S.canSend === false`));
  await shot('sample_phone_dark');
  for (const [w, h, m, n] of [[320, 640, true, 'phone320'], [768, 1024, true, 'tablet768'], [1280, 800, false, 'desktop1280']]) {
    await size(w, h, m); await sleep(300);
    const fit = await run(`(() => { const b = document.getElementById('demoBar').getBoundingClientRect(); return { over: document.documentElement.scrollWidth - innerWidth, barRight: b.right, w: innerWidth, barH: b.height }; })()`);
    check(`sample chat ${n}: fits, no sideways scroll`, fit.over <= 0 && fit.barRight <= fit.w && fit.barH < 80, fit);
    await shot('sample_' + n);
    await run(`mirrorTour.open(3)`); await sleep(200);
    const t = await run(`(() => { const p = document.querySelector('#tour .panel').getBoundingClientRect(); const small = [...document.querySelectorAll('#tour button')].filter((b) => { const r = b.getBoundingClientRect(); return r.height < 24 || r.width < 24; }).map((b) => b.textContent); return { left: p.left, right: p.right, top: p.top, bottom: p.bottom, w: innerWidth, h: innerHeight, small }; })()`);
    check(`tour ${n}: card inside the screen, buttons at least 24 px`, t.left >= 0 && t.right <= t.w && t.top >= 0 && t.bottom <= t.h && !t.small.length, t);
    await shot('tour_basics_' + n);
    await run(`mirrorTour.close()`);
  }
  // ---- brand in the page
  check('brand: tab title and logo icon', await run(`document.title.includes('Mirror for Claude') && /^data:image\\/svg\\+xml/.test(document.querySelector('link[rel="icon"]').href)`));
  check('brand: logo 16 x 16 in the top bar while idle', await run(`(() => { const i = document.querySelector('header .logo img'); const r = i.getBoundingClientRect(); return r.width === 16 && r.height === 16 && getComputedStyle(i).display !== 'none'; })()`));
  // a real chat arrives: the sample leaves
  const at = (min) => new Date(Date.now() - min * 60000).toISOString();
  fs.mkdirSync(path.join(projects, 'C--real'), { recursive: true });
  fs.writeFileSync(path.join(projects, 'C--real', 'one.jsonl'), [{ type: 'user', timestamp: at(1), cwd: work, entrypoint: 'claude-vscode', message: { role: 'user', content: 'A real question' } }, { type: 'assistant', timestamp: at(0.5), cwd: work, message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'text', text: 'A real answer' }] } }].map((l) => JSON.stringify(l)).join('\n') + '\n');
  let gone = false;
  for (let i = 0; i < 60 && !gone; i++) { await sleep(250); gone = await run(`!document.getElementById('demoBar').classList.contains('on') && !/Fix the login bug/.test(document.getElementById('conv').textContent)`); }
  check('sample chat: leaves by itself once a real chat exists', gone);
  check('real chat shown instead', await run(`/A real/.test(document.getElementById('conv').textContent) || /A real/.test(document.getElementById('chats').textContent)`));
  check('no page errors', errors().length === 0, errors());

  // ---- languages: the tour's words are translated
  for (const lang of ['de', 'ja', 'ar']) {
    const r = await run(`(async () => { await useLanguage(${JSON.stringify(lang)}); const tab = I18N[${JSON.stringify(lang)}] || {}; return ['Welcome to Mirror for Claude', 'Sample chat', 'Try it', 'Welcome tour', 'Next', 'Skip'].every((k) => tab[k] && tab[k] !== '' ); })()`).catch(() => null);
    check(`words in ${lang}: tour and sample chat translated`, r === true, r);
  }

  // ---- tests and quiet mode: none of it
  srv.server.kill(); await sleep(500);
  srv = await startServer(true);
  await run(`localStorage.clear()`);
  await go(srv.url);
  check('quiet (MIRROR_TEST_QUIET=1): no tour, no sample chat', !(await tourOpen()) && !(await run(`document.getElementById('demoBar').classList.contains('on')`)));
  cdp.close();
})().catch((e) => { check('test ran to the end', false, e.stack); }).finally(() => {
  for (const c of cleanup) c();
  console.log(`\nwelcome: ${checks} checks, ${fails} failed. Pictures: ${keepAt || work}`);
  process.exitCode = fails ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 300);
});
