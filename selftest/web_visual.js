// Looks at the browser player (mirror_web.html) the way a person would, in a
// real headless Chrome or Edge driven through its DevTools connection: every
// theme (system dark, system light, dark, light, high contrast) at phone,
// small, window and wide sizes, and the tiny view. For each it saves a
// picture and checks, in the page itself:
//   - nothing sticks out sideways (no sideways scrolling, nothing cut off)
//   - every button is on screen, big enough and not covered by something else
//   - the top bar's parts do not overlap
//   - text is readable: contrast at least 4.5 : 1 (WCAG AA) against what is
//     really behind it
//   - the weekly usage bar shows 93% and fills 93% of its track
//   - the chats minimize and come back, menus open fully on screen (also
//     after scrolling the conversation), the search sheet fits, tiny view
//     works, the Allow box and the message box are both on screen
// Nothing here touches the real chats or asks Claude's servers.
//   node selftest/web_visual.js [picture folder]      (exit code 1 = problems)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const smart = require('../smart.js');

const root = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'web_visual'));
fs.mkdirSync(outDir, { recursive: true });
// Only when run as the test itself: phone tests require this file for its helpers
// and must not get a demo folder they never use (it was left in Temp).
const asTest = require.main === module;
const work = asTest ? fs.mkdtempSync(path.join(os.tmpdir(), 'web-visual-')) : path.join(os.tmpdir(), 'web-visual-unused');
if (asTest) require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
if (asTest) { fs.mkdirSync(path.join(projects, 'C--demo-site'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true }); }
const at = (min) => new Date(Date.now() - min * 60000).toISOString();
const write = (name, lines, minAgo) => {
  const f = path.join(projects, 'C--demo-site', name + '.jsonl');
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const t = new Date(Date.now() - minAgo * 60000); fs.utimesSync(f, t, t);
};
const U = (text, m) => ({ type: 'user', timestamp: at(m), cwd: 'C:\\demo\\site', entrypoint: 'claude-vscode', permissionMode: 'auto', message: { role: 'user', content: text } });
const A = (m, stop, content) => ({ type: 'assistant', timestamp: at(m), message: { model: 'claude-opus-5-5', stop_reason: stop, usage: { input_tokens: 2000, output_tokens: 300 }, content } });
const R = (id, m, text, err) => ({ type: 'user', timestamp: at(m), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: !!err }] } });
const reply = 'Done. Here is what changed:\n\n- **Header** now shows the weekly bar\n- `limits.js` reads the numbers\n\n```js\nconst used = limits.read(bridge).seven_day.used; // a long line that must wrap or scroll inside its box, not push the page sideways at all\n```\n\n| File | Lines |\n|---|---|\n| mirror_web.html | 40 |\n| usage.ps1 | 120 |\n\nSee https://example.com/a/very/long/address/that/has/no/spaces/and/must/not/stretch/the/page/sideways/at/all for details.';
if (asTest) write('working', [U('Add the weekly usage bar to every player and check all themes', 9),
  A(8, 'tool_use', [{ type: 'text', text: 'Sure - first the data, then each player.' }]),
  A(8, 'tool_use', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'node limits.js && git status --short && echo "a very long command line that goes on and on to see that it wraps inside its box"', description: 'Ask for the usage numbers once' } }]),
  R('t1', 7, '{ "seven_day": { "used": 93 } }\n M mirror_web.html\n?? limits.js'),
  A(6, 'tool_use', [{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: 'C:\\demo\\site\\mirror_web.html' } }]), R('t2', 6, '<html>'),
  A(5, 'tool_use', [{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }]), R('t3', 5, 'Error: 1 test failed', true),
  A(4, 'end_turn', [{ type: 'text', text: reply }]),
  U('Now check it on a phone too', 2),
  A(1, 'tool_use', [{ type: 'tool_use', id: 't4', name: 'Bash', input: { command: 'node selftest/web_visual.js', description: 'Look at the page at every size' } }])], 0.1);
if (asTest) write('done', [U('Fix the login page', 8), A(5, 'end_turn', [{ type: 'text', text: 'Fixed it.' }])], 5);
if (asTest) write('long', [U('A chat with a very very long title that must be cut with three dots instead of pushing the buttons away', 30), A(29, 'end_turn', [{ type: 'text', text: 'ok' }])], 29);
if (asTest) write('old', [U('Old work', 60), A(59, 'end_turn', [{ type: 'text', text: 'Done long ago.' }])], 59);
const limitsNow = () => fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), seven_day: { used: 93, resets_at: new Date(Date.now() + 2 * 86400000).toISOString() }, five_hour: { used: 40, resets_at: new Date(Date.now() + 3 * 3600000).toISOString() } }));
if (asTest) limitsNow();
// The "is out" line (update.js) in every picture, so its contrast, size and buttons are checked too.
if (asTest) fs.writeFileSync(path.join(bridge, 'update.json'), JSON.stringify({ current: require('../package.json').version, latest: '9.9.9', newer: true, kind: 'npm', how: 'npx mirror-for-claude@latest setup', command: '', at: Date.now() }));

// ---------------------------------------------------------------- tiny DevTools client
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const wait = new Map();
    ws.onopen = () => resolve({
      send: (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }),
      close: () => ws.close(),
    });
    ws.onerror = (e) => reject(new Error('DevTools connection failed'));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } };
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- checks run inside the page
const AUDIT = String(function audit() {
  const out = { problems: [], info: {} };
  const bad = (s) => out.problems.push(s);
  // Exact sizes: a phone's page is often a fraction wide (392.7 px), which innerWidth rounds.
  const W = document.documentElement.getBoundingClientRect().width; const H = window.visualViewport ? visualViewport.height : innerHeight;
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity !== 0; };
  const name = (el) => el.id ? '#' + el.id : (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName.toLowerCase()) + (el.textContent ? ' "' + el.textContent.trim().slice(0, 18) + '"' : '');
  // The page's script ran to the end and has its data (a script error once left it on "Loading…").
  try { if (!S || !S.chats) bad('the page did not start (no data drawn)'); } catch (e) { bad('the page did not start: ' + e.message); }
  if (document.documentElement.scrollWidth > W + 1) bad('page scrolls sideways: ' + document.documentElement.scrollWidth + ' > ' + W);
  // Fixed parts (top bar, usage, chat heading, message box, boxes) never stick out.
  for (const el of document.querySelectorAll('header *, #usage *, .listbar *, #send *, #boxes *, .menu *, #sheet .panel *')) {
    if (!vis(el)) continue;
    const r = el.getBoundingClientRect();
    // Inside a part that scrolls or cuts its own content: judged by that part.
    let clip = el.parentElement; let clipped = false;
    while (clip && clip !== document.body) { const o = getComputedStyle(clip); if (/(auto|scroll|hidden)/.test(o.overflowX + o.overflow)) { const cr = clip.getBoundingClientRect(); if (r.right > cr.right + 1 || r.left < cr.left - 1) clipped = true; break; } clip = clip.parentElement; }
    if (clipped) continue;
    if (r.right > W + 0.5 || r.left < -0.5) bad('sticks out sideways: ' + name(el) + ' (' + Math.round(r.left) + '..' + Math.round(r.right) + ' of ' + W + ')');
  }
  // Buttons: on screen, big enough, not covered.
  for (const b of document.querySelectorAll('button, [role=button]')) {
    if (!vis(b)) continue;
    const r = b.getBoundingClientRect();
    // Reachable by scrolling: inside the known lists, or inside any box that really scrolls
    // (overflow auto/scroll with more inside than shows) and is itself on screen (the Smart menu).
    const scrollsHere = (() => { for (let p = b.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p); if (/(auto|scroll)/.test(o.overflowY) && p.scrollHeight > p.clientHeight + 1) { const q = p.getBoundingClientRect(); return q.top >= -0.5 && q.bottom <= H + 0.5; } } return false; })();
    const inScroller = b.closest('#conv, #chats, .list, .what, .tabs');
    if (!inScroller && !scrollsHere && (r.bottom > H + 0.5 || r.top < -0.5)) bad('button off screen: ' + name(b));
    if (r.width < 14 || r.height < 14) bad('button too small (' + Math.round(r.width) + 'x' + Math.round(r.height) + '): ' + name(b));
    const cx = r.left + r.width / 2; const cy = r.top + r.height / 2;
    // Covered: only judged where the button can be seen at all (not behind an
    // open menu or sheet, not scrolled out of its list).
    const overlay = document.querySelector('.menu, #sheet.on');
    const inOverlay = overlay && overlay.contains(b);
    let seenAt = true;
    if (inScroller) { const sr = inScroller.getBoundingClientRect(); seenAt = cy > sr.top && cy < sr.bottom && cx > sr.left && cx < sr.right; }
    if (seenAt && (!overlay || inOverlay) && cx >= 0 && cx < W && cy >= 0 && cy < H) { const hit = document.elementFromPoint(cx, cy); if (hit && hit !== b && !b.contains(hit)) { const cover = hit.closest('button,[role=button]'); if (!b.closest('.copy') && !(cover && b.contains(cover))) bad('button covered by ' + name(hit) + ': ' + name(b)); } }
  }
  // Top bar parts do not overlap one another.
  const parts = [...document.querySelectorAll('header > *')].filter(vis).map((e) => [e, e.getBoundingClientRect()]);
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) { const a = parts[i][1]; const b = parts[j][1]; if (a.right > b.left + 0.5 && b.right > a.left + 0.5 && a.bottom > b.top && b.bottom > a.top) bad('top bar overlap: ' + name(parts[i][0]) + ' / ' + name(parts[j][0])); }
  // Top bar icons: one colour, and their middles on one line (within 1 px).
  const icons = [...document.querySelectorAll('header .icon')].filter(vis);
  if (icons.length) {
    const colours = new Set(icons.map((i) => getComputedStyle(i).color));
    if (colours.size > 1) bad('top bar icons differ in colour: ' + icons.map((i) => name(i) + ' ' + getComputedStyle(i).color + (i.matches(':hover') ? ' (hover)' : '') + (i.matches(':focus') ? ' (focus)' : '')).join(', '));
    const mids = icons.map((i) => { const inner = i.querySelector('img') ? [...i.querySelectorAll('img')].map((m) => m.getBoundingClientRect()) : null; const r = inner ? inner.reduce((a, b) => ({ top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom) })) : i.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    const lo = Math.min(...mids); const hi = Math.max(...mids);
    if (hi - lo > 1) bad('top bar icons are not on one line: middles ' + mids.map((m) => m.toFixed(1)).join(', '));
  }
  // The phase tag in the top bar is whole at normal sizes (it may shrink only
  // on a narrow phone with large text).
  const tag = document.getElementById('topPill'); out.info.tag = tag ? tag.textContent + ' ' + tag.scrollWidth + '/' + tag.clientWidth : '';
  // Exact widths: a cut of a fraction of a pixel already draws "…".
  if (vis(tag) && W > 380 && !(parseFloat(getComputedStyle(document.body).zoom) > 1)) {
    const rg = document.createRange(); rg.selectNodeContents(tag); const textW = rg.getBoundingClientRect().width;
    const cs = getComputedStyle(tag); const room = tag.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (textW > room + 0.05) bad('the phase tag in the top bar is cut: ' + tag.textContent + ' (' + textW.toFixed(2) + ' > ' + room.toFixed(2) + ')');
  }
  // The message box's buttons stay on one line at normal sizes (they may wrap
  // only on a narrow phone or with large text).
  const plus = document.getElementById('bPlus'); const go = document.getElementById('bSend');
  if (vis(plus) && vis(go) && W >= 400 && !(parseFloat(getComputedStyle(document.body).zoom) > 1) && Math.abs(plus.getBoundingClientRect().top + plus.getBoundingClientRect().height / 2 - (go.getBoundingClientRect().top + go.getBoundingClientRect().height / 2)) > 4) bad('the message box buttons wrap onto two lines');
  // The chat list ends on a whole row, not in the middle of one.
  const list = document.getElementById('chats');
  if (vis(list) && list.scrollHeight > list.clientHeight + 1) {
    const lr = list.getBoundingClientRect();
    const cut = [...list.querySelectorAll('.chat')].find((c) => { const r = c.getBoundingClientRect(); return r.top < lr.bottom - 1 && r.bottom > lr.bottom + 1 && (lr.bottom - r.top) > 8 && (r.bottom - lr.bottom) > 8; });
    if (cut) bad('chat list cuts a row through its middle: ' + name(cut));
  }
  // Text contrast.
  const rgb = (s) => { const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(s); return m ? [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]] : null; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const behind = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 1) break; } } let base = [255, 255, 255]; for (let i = layers.length - 1; i >= 0; i--) { const c = layers[i]; base = [0, 1, 2].map((k) => c[k] * c[3] + base[k] * (1 - c[3])); } return base; };
  let worst = 99; let worstWhat = '';
  const seen = new Set();
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || ['SCRIPT', 'STYLE', 'svg', 'path', 'IMG', 'TEXTAREA', 'INPUT'].includes(el.tagName)) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const cs = getComputedStyle(el); const fg = rgb(cs.color); if (!fg) continue;
    const bgc = behind(el); const a = lum(fg); const b = lum(bgc);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const big = parseFloat(cs.fontSize) >= 18.66 || (parseFloat(cs.fontSize) >= 14 && +cs.fontWeight >= 700);
    // Signs drawn as letters (the star, the spinner, state signs) are pictures: 3:1 (WCAG 1.4.11).
    const sign = el.matches('.logo, .logo *, .sig, .copy');
    const need = big || sign ? 3 : 4.5;
    const key = name(el).slice(0, 30) + cs.color;
    if (ratio < worst) { worst = ratio; worstWhat = name(el); }
    if (ratio < need && !seen.has(key)) { seen.add(key); bad('hard to read (' + ratio.toFixed(2) + ':1, needs ' + need + '): ' + name(el) + ' ' + cs.color + ' on rgb(' + bgc.map(Math.round).join(',') + ')'); }
  }
  out.info.worstContrast = worst.toFixed(2) + ' ' + worstWhat;
  // The weekly bar.
  const u = document.getElementById('usage');
  if (!document.body.classList.contains('tiny')) {
    if (!vis(u)) bad('usage bar not shown');
    else {
      const t = u.querySelector('.track').getBoundingClientRect(); const f = u.querySelector('.fill').getBoundingClientRect();
      out.info.usage = document.getElementById('usagePct').textContent + ' fill ' + Math.round(f.width) + '/' + Math.round(t.width);
      if (Math.abs(f.width - t.width * 0.93) > 1.5) bad('usage fill is not 93%: ' + f.width + ' of ' + t.width);
      // Right under the top bar, or under the "Open app" bar when Android shows it there,
      // or under the "Mirror for Claude <v> is out" line (update.js) when that shows.
      const ab = document.getElementById('appBar'); const up = document.getElementById('upd');
      const h = (up && vis(up) ? up : ab && vis(ab) ? ab : document.querySelector('header')).getBoundingClientRect();
      if (up && vis(up)) { const hb = document.querySelector('header').getBoundingClientRect(); const ur = up.getBoundingClientRect(); if (Math.abs(ur.top - (ab && vis(ab) ? ab.getBoundingClientRect().bottom : hb.bottom)) > 0.5) bad('update line is not right under the top bar'); if (ur.height > (matchMedia('(pointer: coarse)').matches ? 38 : 26)) bad('update line is not slim: ' + ur.height + ' px'); }
      if (Math.abs(u.getBoundingClientRect().top - h.bottom) > 0.5) bad('usage bar is not right under the top bar' + (ab && vis(ab) ? ' (and its Open app bar)' : ''));
      const z = parseFloat(getComputedStyle(document.body).zoom) || 1;   // text size setting
      if (Math.abs(t.left - 12 * z) > 0.6 || Math.abs(W - t.right - 12 * z) > 0.6) bad('usage track is not 12 px from each side: ' + t.left + ' / ' + (W - t.right));
    }
  }
  const send = document.getElementById('send');
  if (vis(send) && send.getBoundingClientRect().bottom > H + 1) bad('message box is cut off at the bottom: ' + send.getBoundingClientRect().bottom + ' > ' + H);
  // The newest line of the conversation is fully in view when following.
  const conv = document.getElementById('conv');
  if (vis(conv) && conv.scrollHeight - conv.scrollTop - conv.clientHeight > 2 && conv.scrollHeight - conv.scrollTop - conv.clientHeight < 40) bad('the newest line is half hidden at the bottom of the conversation');
  return out;
});

async function main() {
  // The page's own script must at least be valid (a broken string once stopped
  // the whole page from drawing anything).
  { const html = fs.readFileSync(path.join(root, 'mirror_web.html'), 'utf8'); try { const main = html.slice(html.indexOf('<script>') + 8); new Function(main.slice(0, main.indexOf('</script>')).replace('{{i18nhave}}', '{}').replace('{{welcome}}', '{}')); new Function(fs.readFileSync(path.join(root, 'mirror_web_more.js'), 'utf8')); new Function(fs.readFileSync(path.join(root, 'mirror_web_welcome.js'), 'utf8')); new Function(fs.readFileSync(path.join(root, 'mirror_web_plain.js'), 'utf8')); } catch (e) { console.log('FAIL  the page script does not even parse: ' + e.message); console.log('web visual: 1 checks, 1 failed'); return 1; } }
  const browser = smart.findBrowser();
  if (!browser) { console.log('SKIP  No Chrome or Edge found'); return 0; }
  if (typeof WebSocket === 'undefined') { console.log('SKIP  needs Node 22 or newer (built-in WebSocket)'); return 0; }
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MIRROR_TEST_QUIET: '0', MINI_PLAYER_NO_LIMITS: '1', MIRROR_DOWNLOADS: path.join(work, 'dl'), MIRROR_SEARCH_INDEX: path.join(work, 'index'), MINI_PLAYER_SETTINGS: path.join(work, 'settings.json') } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  if (!url) { console.log('server did not start: ' + said); server.kill(); return 1; }
  const profile = path.join(work, 'profile');
  const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let port = '';
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
  const cdp = await connect(`ws://127.0.0.1:${port[0]}${port[1].trim()}`);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, s);
  await send('Page.enable'); await send('Runtime.enable');
  const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
  const shot = async (file) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, file + '.png'), Buffer.from(r.data, 'base64')); };
  const sizes = [
    { n: 'phone360', w: 360, h: 740, mobile: true }, { n: 'phone390', w: 390, h: 844, mobile: true }, { n: 'small320', w: 320, h: 568, mobile: true },
    { n: 'window440', w: 440, h: 720 }, { n: 'wide1280', w: 1280, h: 800 },
  ];
  const themes = [{ n: 'sysdark', t: 'system', scheme: 'dark' }, { n: 'syslight', t: 'system', scheme: 'light' }, { n: 'dark', t: 'dark', scheme: 'dark' }, { n: 'light', t: 'light', scheme: 'dark' }, { n: 'contrast', t: 'contrast', scheme: 'dark' }];
  let problems = 0; const report = [];
  const load = async (size, theme, extra) => {
    await send('Emulation.setDeviceMetricsOverride', { width: size.w, height: size.h, deviceScaleFactor: size.mobile ? 2 : 1, mobile: !!size.mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: !!size.mobile });
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme.scheme }] });
    await send('Page.navigate', { url });
    await sleep(500);
    // The first-run welcome tour covers the page until it is closed: marked as seen here (it got
    // its own check below); before, every button counted as "covered by #tour" (1,299 false problems).
    await run(`localStorage.clear(); localStorage.setItem('mirror.welcomed', '1'); localStorage.setItem('mirror.theme', JSON.stringify(${JSON.stringify(theme.t)})); ${extra || ''} true`);
    await send('Page.reload', {});
    await sleep(1200);
    // Then until the page has its first data (a busy computer can take longer).
    for (let i = 0; i < 60; i++) { let ready = false; try { ready = await run('typeof S !== "undefined" && !!S && !!S.chats'); } catch {} if (ready) break; await sleep(100); }
    await sleep(300);
  };
  const audit = async (label) => {
    const r = await run(`(${AUDIT})()`);
    problems += r.problems.length;
    report.push(`${r.problems.length ? 'FAIL' : 'ok  '}  ${label}  ${r.info.usage || ''}  worst text ${r.info.worstContrast}  tag ${r.info.tag || ''}` + r.problems.map((p) => '\n        - ' + p).join(''));
    return r;
  };
  // Waits up to 5 s for the element (the page draws after its first state arrives), then clicks it.
  const click = (sel) => run(`new Promise((done) => { const t0 = Date.now(); const go = () => { const e = document.querySelector(${JSON.stringify(sel)}); if (e) { e.dispatchEvent(new MouseEvent('click', { bubbles: true })); return done('ok'); } if (Date.now() - t0 > 5000) return done('missing'); setTimeout(go, 50); }; go(); })`);
  try {
    for (const theme of themes) {
      for (const size of sizes) {
        limitsNow();
        await load(size, theme);
        await audit(`${theme.n} ${size.n}`);
        await shot(`${theme.n}_${size.n}`);
      }
    }
    // Interactions, at phone and window size, dark and light.
    for (const theme of [themes[2], themes[3]]) for (const size of [sizes[0], sizes[3]]) {
      const tag = `${theme.n}_${size.n}`;
      await load(size, theme);
      // Minimize the chats and back.
      await click('#bFold'); await sleep(200);
      let r = await run(`({ folded: document.getElementById('chats').classList.contains('folded'), rows: document.querySelectorAll('#chats .chat').length, tip: document.getElementById('bFold').title, saved: localStorage.getItem('mirror.folded') })`);
      if (!(r.folded && r.rows === 0 && r.tip === 'Show the chats' && r.saved === 'true')) { problems++; report.push(`FAIL  ${tag} minimize chats: ${JSON.stringify(r)}`); } else report.push(`ok    ${tag} minimize chats: only the heading stays, remembered`);
      await audit(`${tag} chats minimized`); await shot(`${tag}_folded`);
      await send('Page.reload', {}); await sleep(1400);
      r = await run(`document.querySelectorAll('#chats .chat').length`);
      if (r !== 0) { problems++; report.push(`FAIL  ${tag} minimized chats were not remembered after a reload (${r} rows)`); } else report.push(`ok    ${tag} minimized chats stay minimized after a reload`);
      await click('#bFold'); await sleep(200);
      r = await run(`document.querySelectorAll('#chats .chat').length`);
      if (r < 3) { problems++; report.push(`FAIL  ${tag} chats did not come back (${r})`); } else report.push(`ok    ${tag} chats come back (${r})`);
      // Menus after scrolling the conversation: fully on screen.
      for (const [btn, label] of [['#bGear', 'sound and theme menu'], ['#bMenu', 'smart menu']]) {
        await run(`document.getElementById('conv').scrollTop = 0; true`); await sleep(100);
        await click(btn); await sleep(200);
        r = await run(`(() => { const m = document.querySelector('.menu'); if (!m) return { open: false }; const b = m.getBoundingClientRect(); return { open: true, top: b.top, left: b.left, right: b.right, bottom: b.bottom, W: innerWidth, H: innerHeight, items: m.querySelectorAll('button').length }; })()`);
        const okMenu = r.open && r.top >= 0 && r.left >= 0 && r.right <= r.W + 0.5 && r.bottom <= r.H + 0.5;
        if (!okMenu) { problems++; report.push(`FAIL  ${tag} ${label} after scrolling: ${JSON.stringify(r)}`); } else report.push(`ok    ${tag} ${label} opens fully on screen (${r.items} items)`);
        await audit(`${tag} ${label} open`); await shot(`${tag}_${btn.slice(2).toLowerCase()}menu`);
        await run(`document.body.click(); true`); await sleep(100);
      }
      // Search sheet.
      await run(`openSearch(); true`); await sleep(200);
      await audit(`${tag} search sheet`); await shot(`${tag}_search`);
      await run(`closeSheet(); true`);
      // Tiny view and back.
      await click('#bTiny'); await sleep(250);
      r = await run(`({ tiny: document.body.classList.contains('tiny'), usage: getComputedStyle(document.getElementById('usage')).display })`);
      if (!r.tiny || r.usage !== 'none') { problems++; report.push(`FAIL  ${tag} tiny view: ${JSON.stringify(r)}`); } else report.push(`ok    ${tag} tiny view hides the bar and the conversation`);
      await audit(`${tag} tiny view`); await shot(`${tag}_tiny`);
      await click('#bTiny'); await sleep(250);
    }
    // A risky Allow request and a question, on a phone.
    fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'p1', session: 'working', cwd: 'C:\\demo\\site', tool: 'Bash', input: { command: 'git push --force origin main && rm -rf build/ dist/ node_modules/.cache' }, words: 'Upload the commits to GitHub', canAlways: true, danger: ['force-pushes, which can erase commits on GitHub'], secrets: [] }));
    for (const theme of [themes[2], themes[3], themes[4]]) { await load(sizes[0], theme); await audit(`${theme.n} phone360 Allow box`); await shot(`${theme.n}_phone360_allow`); }
    fs.unlinkSync(path.join(bridge, 'permission.json'));
    fs.writeFileSync(path.join(bridge, 'question.json'), JSON.stringify({ id: 'q1', session: 'working', input: { questions: [{ question: 'Which theme should be the default?', header: 'Theme', multiSelect: false, options: [{ label: 'Dark', description: 'Like VS Code dark' }, { label: 'Light', description: 'Bright' }, { label: 'System', description: 'Follow the computer' }] }, { question: 'Show the weekly bar?', header: 'Usage', options: [{ label: 'Yes', description: '' }, { label: 'No', description: '' }] }] } }));
    for (const theme of [themes[2], themes[3]]) { await load(sizes[0], theme); await audit(`${theme.n} phone360 question`); await shot(`${theme.n}_phone360_question`); }
    fs.unlinkSync(path.join(bridge, 'question.json'));
    // Languages: long German words, Japanese, Hindi, and Arabic right to left.
    for (const lang of ['de', 'ja', 'hi', 'ar']) {
      for (const size of [sizes[0], sizes[3]]) {
        await load(size, themes[2], `localStorage.setItem('mirror.lang', JSON.stringify('${lang}'));`);
        const info = await run(`({ lang: document.documentElement.lang, dir: document.documentElement.dir, tag: (document.querySelector('#chats .pill') || {}).textContent, usage: document.querySelector('#usage .lab').textContent })`);
        const want = { de: 'In Arbeit', ja: '', hi: '', ar: '' }[lang];
        if (info.lang !== lang || (lang === 'ar') !== (info.dir === 'rtl') || /^(Processing|Done|Waiting)$/.test(info.tag || '')) { problems++; report.push(`FAIL  ${lang}: language not applied ${JSON.stringify(info)}`); } else report.push(`ok    ${lang} ${size.n}: tag "${info.tag}", bar "${info.usage}"${info.dir === 'rtl' ? ', right to left' : ''}`);
        await audit(`dark ${size.n} language ${lang}`);
        await shot(`lang_${lang}_${size.n}`);
      }
    }
    // The welcome tour itself, at every size (light and dark): it shows on a first visit, fits on
    // screen with every button reachable, and Skip closes it for good.
    for (const size of sizes) for (const theme of [themes[2], themes[3]]) {
      try { fs.unlinkSync(path.join(bridge, 'welcome.json')); } catch {}   // a really new user: nothing seen on this computer either
      await load(size, theme, "localStorage.removeItem('mirror.welcomed');");
      // Waits until the tour is drawn (up to 5 s), then 300 ms more for it to settle: a fixed
      // 700 ms missed it once on a laptop at 100% (2026-11-15).
      for (let i = 0; i < 50; i++) { let up = false; try { up = await run(`(() => { const t = document.getElementById('tour'); return !!t && getComputedStyle(t).display !== 'none' && t.getBoundingClientRect().height > 0 && t.querySelectorAll('button').length > 0; })()`); } catch {} if (up) break; await sleep(100); }
      await sleep(300);
      const r = await run(`(() => { const t = document.getElementById('tour'); if (!t) return { none: true }; const vw = innerWidth, vh = innerHeight;
        const shown = getComputedStyle(t).display !== 'none' && t.getBoundingClientRect().height > 0;
        const btns = [...t.querySelectorAll('button')].filter((b) => b.offsetParent);
        const off = btns.filter((b) => { const q = b.getBoundingClientRect(); return q.left < -1 || q.top < -1 || q.right > vw + 1 || q.bottom > vh + 1 || q.width < 14 || q.height < 14; }).map((b) => b.textContent.trim().slice(0, 20));
        return { shown, buttons: btns.length, off, sideways: document.documentElement.scrollWidth > vw + 1, words: t.textContent.replace(/\\s+/g, ' ').trim().slice(0, 40) }; })()`);
      const tag = `${size.n} ${theme.n}`;
      if (!r.shown || !r.buttons || r.off.length || r.sideways) { problems++; report.push(`FAIL  ${tag} welcome tour: ${JSON.stringify(r)}`); } else report.push(`ok    ${tag} welcome tour shows on a first visit, fits, ${r.buttons} buttons on screen`);
      const closed = await run(`(() => { const b = [...document.querySelectorAll('#tour button')].find((x) => /skip/i.test(x.textContent)); if (b) b.click(); else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return new Promise((res) => setTimeout(() => { const t = document.getElementById('tour'); res({ gone: !t || getComputedStyle(t).display === 'none', seen: localStorage.getItem('mirror.welcomed') }); }, 400)); })()`);
      if (!closed.gone || closed.seen !== '1') { problems++; report.push(`FAIL  ${tag} welcome tour does not close for good: ${JSON.stringify(closed)}`); } else report.push(`ok    ${tag} Skip closes the tour and it is remembered`);
      // Skip also tells the player ("seen on this computer"), a moment later: wait for that note, so the
      // next size's delete really starts it as a new user (on a busy laptop the note landed after the
      // delete and the next tour never showed; 2026-11-15).
      for (let i = 0; i < 30 && !fs.existsSync(path.join(bridge, 'welcome.json')); i++) await sleep(100);
      await sleep(200);
    }
    await load(sizes[3], themes[2], "localStorage.setItem('mirror.lang', JSON.stringify('en'));");
    // Screen-share mode: paths, e-mails and keys masked; off again = real text.
    await load(sizes[3], themes[2], "localStorage.setItem('mirror.share', 'true');");
    let sh = await run(`({ conv: document.getElementById('conv').textContent, chats: document.getElementById('chats').innerHTML })`);
    // File paths must be gone (a public web address may stay).
    const leaks = /C:\\demo/.test(sh.conv) || /C:\\demo/.test(sh.chats);
    if (leaks || !/‹path›/.test(sh.conv)) { problems++; report.push(`FAIL  screen-share mode: still shows paths (${leaks}) or no mask`); } else report.push('ok    screen-share mode masks paths and stays readable');
    await shot('dark_window440_share');
    await run(`(() => { const r = [...document.querySelectorAll('.menu button')]; return true; })()`);
    await run(`localStorage.setItem('mirror.share', 'false'); prefs.share = false; setPrefs(); true`); await sleep(300);
    sh = await run(`document.getElementById('conv').textContent`);
    if (!/C:\\demo|limits\.read/.test(sh) || /‹path›/.test(sh)) { problems++; report.push('FAIL  screen-share off did not bring the real text back'); } else report.push('ok    screen-share off brings the real text back');
    // Larger text: nothing sticks out at the largest size on a small phone.
    await load(sizes[0], themes[2], "localStorage.setItem('mirror.scale', '1.3');");
    await audit('dark phone360 largest text (130%)'); await shot('dark_phone360_text130');
    // Keyboard: Tab to a chat row and press Enter follows it.
    await load(sizes[3], themes[2]);
    const target = await run(`(() => { const rows = [...document.querySelectorAll('#chats .chat')]; const r = rows.find((x) => !x.classList.contains('mine')); if (!r) return null; r.focus(); return r.dataset.follow; })()`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    // The row is marked at once; the server's new picture can take longer on a busy laptop (wait up to 3 s).
    let followed = null;
    for (let i = 0; i < 30 && followed !== target; i++) { await sleep(100); followed = await run(`S && S.followed`); }
    if (!target || followed !== target) { problems++; report.push(`FAIL  Enter on a chat row did not follow it (${followed} vs ${target})`); } else report.push('ok    keyboard: Enter on a chat row follows it');
    const unnamed = await run(`[...document.querySelectorAll('button')].filter((b) => b.offsetParent && !(b.getAttribute('aria-label') || b.textContent.trim() || (b.querySelector('img') && b.querySelector('img').alt))).map((b) => b.id || b.className)`);
    if (unnamed.length) { problems++; report.push('FAIL  buttons without a name for screen readers: ' + unnamed.join(', ')); } else report.push('ok    every visible button has a name for screen readers');
    // A new week: 0% is an empty track (no sliver), 1% a 3 px sliver.
    for (const [used, want] of [[0, 0], [1, 0.01], [50, 0.5]]) {
      fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), seven_day: { used, resets_at: new Date(Date.now() + 86400000).toISOString() }, five_hour: null }));
      await load(sizes[3], themes[2]);
      const r = await run(`(() => { const t = document.querySelector('#usage .track').getBoundingClientRect().width; const f = document.getElementById('usageFill').getBoundingClientRect().width; return { t, f, pct: document.getElementById('usagePct').textContent }; })()`);
      const expect = used === 0 ? 0 : Math.max(3, r.t * want);   // never less than a 3 px sliver
      if (Math.abs(r.f - expect) > 1 || r.pct !== used + '%') { problems++; report.push(`FAIL  ${used}% should fill ${expect.toFixed(1)} px: ${JSON.stringify(r)}`); } else report.push(`ok    ${used}% fills ${r.f.toFixed(1)} of ${r.t} px`);
      if (used === 0) await shot('dark_window440_usage0');
    }
    // No numbers: no bar, nothing else moves.
    fs.unlinkSync(path.join(bridge, 'limits.json'));
    await load(sizes[3], themes[2]);
    const none = await run(`getComputedStyle(document.getElementById('usage')).display`);
    if (none !== 'none') { problems++; report.push(`FAIL  no numbers but the bar shows (${none})`); } else report.push('ok    no numbers: no bar');
    await shot('dark_window440_nousage');
  } finally {
    try { cdp.close(); } catch {}
    try { chrome.kill(); } catch {}
    try { server.kill(); } catch {}
  }
  console.log(report.join('\n'));
  console.log(`\nweb visual: ${report.length} checks, ${problems} failed. Pictures: ${outDir}`);
  setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 1500).unref();
  return problems ? 1 : 0;
}
module.exports = { AUDIT, connect };
if (require.main === module) main().then((code) => { process.exitCode = code; }).catch((e) => { console.log('web visual failed: ' + (e.stack || e.message)); process.exitCode = 1; });
