// Mini games (games.html), tested hard in a real headless Chrome or Edge through DevTools,
// against a test copy of the browser player's server (its own folders, never the real chats):
//   - all 9 games start, take real input (mouse, keys, typed text), score, end, keep the best
//   - every game runs with NO internet and with NO link to the computer
//   - pausing: a real "Allow this?" (Allow from the game reaches the bridge), a question,
//     an error, Claude finishing; back to the game after an answer; the game loop really stops
//   - "No internet" notes: this device offline, the computer offline (the server's check
//     against a stand-in "internet" this test switches off and on), the computer gone
//   - the player page: Mini games panel, its close, the offline note with Play, the stored
//     copy that opens with the server stopped, and the phone's service worker copy
//   - controller (a stand-in gamepad): A answers Allow, D-pad moves on the list
//   - looks: 320 / 390 (phone) / 440 / 1280 px, dark / light / high contrast, nothing
//     sticking out, buttons on screen and big enough, readable text (4.5 : 1), Arabic and Japanese
//   - safety: the games' stream never counts as an open player; no key = refused
//   node selftest/games_test.js [picture folder]        (exit code 1 = a check failed)
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const { spawn } = require('child_process');
const smart = require('../smart.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'games-test-'));
require('./cleanup.js')(work);
const shots = path.resolve(process.argv[2] || path.join(work, 'shots'));
fs.mkdirSync(shots, { recursive: true });
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const at = (min) => new Date(Date.now() - min * 60000).toISOString();
const chatFile = path.join(projects, 'C--demo', 'chat.jsonl');
fs.writeFileSync(chatFile, [
  { type: 'user', timestamp: at(3), cwd: 'C:\\demo', entrypoint: 'claude-vscode', message: { role: 'user', content: 'Build the weekly report page' } },
  { type: 'assistant', timestamp: at(2), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } },
].map((l) => JSON.stringify(l)).join('\n') + '\n');

let checks = 0, fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); } else if (process.env.VERBOSE) console.log(`ok    ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A stand-in "internet": the server's check connects here; closing it = no internet.
let fakeNet = null; let netPort = 0;
const netUp = () => new Promise((r) => { fakeNet = net.createServer((s) => s.end()); fakeNet.listen(netPort, '127.0.0.1', () => { netPort = fakeNet.address().port; r(); }); });
const netDown = () => new Promise((r) => { if (!fakeNet) return r(); fakeNet.close(() => r()); fakeNet = null; });

const kids = [];
process.on('exit', () => { for (const k of kids) { try { process.platform === 'win32' ? require('child_process').execFileSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : k.kill('SIGKILL'); } catch {} } });

async function startServer() {
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], {
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MIRROR_NET_HOST: '127.0.0.1', MIRROR_NET_PORT: String(netPort), MIRROR_NET_MS: '400', MIRROR_DOWNLOADS: path.join(work, 'dl') },
  });
  kids.push(server);
  let said = ''; server.stdout.on('data', (d) => { said += d; }); server.stderr.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  return { server, url };
}

// ---------------------------------------------------------------- DevTools with events
function cdpConnect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl); let id = 0; const wait = new Map(); const on = [];
    ws.onopen = () => resolve({
      send: (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }),
      on: (fn) => on.push(fn), close: () => ws.close(),
    });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } else if (m.method) for (const f of on) f(m); };
  });
}

async function main() {
  // The terminal player: a "No internet" line pointing to the games (m), only when offline.
  const term = (env) => require('child_process').spawnSync(process.execPath, [path.join(root, 'mirror.js'), '--once', '--no-color', '--bridge', bridge, '--projects', projects], { encoding: 'utf8', windowsHide: true, env: { ...process.env, NO_COLOR: '', MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), ...env } }).stdout || '';
  const off = term({ MIRROR_NET_ASSUME: 'off' });
  check('terminal: "No internet connection" with the way to the games', /No internet connection/.test(off) && /m: Mini games/.test(off), off.slice(0, 300));
  check('terminal: no such line while online', !/No internet connection/.test(term({})));
  const browser = smart.findBrowser && smart.findBrowser();
  if (!browser) { console.log('games: no Chrome or Edge here; skipped'); return; }
  await netUp();
  let { server, url } = await startServer();
  check('server started', !!url, url);
  if (!url) return;
  const base = url.split('?')[0].replace(/\/$/, ''); const token = /t=([^&]+)/.exec(url)[1];
  const gamesUrl = `${base}/games?t=${token}`;

  // Safety first: the key is needed; the page sends its own CSP.
  const noKey = await fetch(`${base}/games`); check('the games need the key (403 without)', noKey.status === 403, noKey.status);
  const page = await fetch(gamesUrl); const html = await page.text();
  check('the games page is served', page.status === 200 && /MirrorGames/.test(html) && /Mirror for Claude — Mini games/.test(html), page.status);
  check('the games page has a strict CSP', /default-src 'self'/.test(page.headers.get('content-security-policy') || ''));
  check('the word list and logo are filled in', !html.includes('{{i18n}}') && !html.includes('{{asset:') && /data:image\/svg\+xml;base64/.test(html));

  const profile = path.join(work, 'chrome');
  const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  kids.push(chrome);
  let port = 0; for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch {} }
  const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const cdp = await cdpConnect(ver.webSocketDebuggerUrl);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, s);
  const errors = [];
  cdp.on((m) => { if (m.sessionId === s && m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text); if (m.sessionId === s && m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' ')); });
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  // A headless page has no focus unless asked; keys then go nowhere.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }); await send('Page.bringToFront');
  const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
  const until = async (expr, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await run(expr)) return true; } catch {} await sleep(60); } return false; };
  const go = async (u, w = 440, h = 720, mobile = false) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await send('Page.navigate', { url: u }); await until('document.readyState === "complete" && !!window.MirrorGames', 8000); await sleep(150);
  };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(r.data, 'base64')); };
  const key = (k, code, vk) => send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: code || k, windowsVirtualKeyCode: vk || 0, text: k.length === 1 ? k : undefined }).then(() => send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: code || k, windowsVirtualKeyCode: vk || 0 }));
  const click = async (x, y) => { await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); };
  const clickSel = async (sel) => { const r = await run(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`); if (!r) return false; await click(r[0], r[1]); return true; };
  const G = 'window.MirrorGames';

  // ---------------------------------------------------------------- the list
  await go(gamesUrl);
  const list = await run(`[...document.querySelectorAll('.game')].map((b) => b.dataset.g)`);
  check('9 games on the list, Cursor Run second', list.length === 9 && list[1] === 'run', list);
  check('the list has the 3 new games of our own', ['trim', 'indent', 'diff'].every((g) => list.includes(g)), list);
  check('the status bar shows the chat', await until(`document.getElementById('chatTitle').textContent.includes('weekly report')`), await run(`document.getElementById('chatTitle').textContent`));
  check('the games stream does not count as an open player (hooks would wait for nobody)', !fs.existsSync(path.join(bridge, 'player_alive.txt')));
  // CPU: nothing animates on the list.
  const rafIdle = await run(`new Promise((r) => { let n = 0; const real = requestAnimationFrame; window.requestAnimationFrame = (f) => { n++; return real(f); }; setTimeout(() => { window.requestAnimationFrame = real; r(n); }, 1000); })`);
  check('no animation loop while on the list (no CPU used)', rafIdle === 0, rafIdle);
  await shot('list-dark-440');

  // ---------------------------------------------------------------- each game, real input
  const playAll = async (label) => {
    // Bug Sweep: a real mouse click on a bug squashes it.
    await run(`${G}.startGame('bugs')`);
    check(`${label}: Bug Sweep bugs appear`, await until(`${G}.cur.test.bugs.some((b) => b.y > 0.15)`, 6000));
    const pos = await run(`(() => { const b = ${G}.cur.test.bugs.slice().sort((a, b) => b.y - a.y)[0]; const c = document.querySelector('canvas').getBoundingClientRect(); return [c.left + (b.c + 0.5) * c.width / 6, c.top + (b.y + b.v * 0.03) * c.height]; })()`);
    await click(pos[0], pos[1]); await sleep(80);
    check(`${label}: Bug Sweep a click squashes a bug (+10 or +30)`, await run(`${G}.cur.test.pts >= 10`), await run(`${G}.cur.test.pts`));
    await run(`${G}.pause('user')`); const before = await run(`${G}.cur.test.bugs.map((b) => b.y).join()`); await sleep(400);
    check(`${label}: Bug Sweep stops when paused`, (await run(`${G}.cur.test.bugs.map((b) => b.y).join()`)) === before && !(await run(`${G}.cur.test.running`)));
    await run(`${G}.resume()`); check(`${label}: Bug Sweep runs again after Resume`, await run(`${G}.cur.test.running`));
    check(`${label}: Bug Sweep ends when the bugs get through`, await until(`!!document.querySelector('.over')`, 60000), await run(`${G}.cur && ${G}.cur.test.lives`));

    // Cursor Run: Space jumps, an error block ends the run.
    await run(`${G}.startGame('run')`); await sleep(150);
    const y0 = await run(`${G}.cur.test.P.y`);
    await key(' ', 'Space', 32); await sleep(120);
    check(`${label}: Cursor Run Space starts it and jumps`, (await run(`${G}.cur.test.started`)) && (await run(`${G}.cur.test.P.y`)) < y0, [y0, await run(`JSON.stringify({ ...${G}.cur.test.P, started: ${G}.cur.test.started, running: ${G}.cur.test.running, paused: ${G}.paused, focus: document.activeElement && document.activeElement.outerHTML.slice(0, 60) })`)]);
    await sleep(900);
    check(`${label}: Cursor Run lands again`, await run(`${G}.cur.test.P.on`));
    await run(`${G}.cur.test.spawnAt(${G}.cur.test.P.x + 2)`);
    check(`${label}: Cursor Run hitting an error ends the run`, await until(`!!document.querySelector('.over')`, 3000));

    // Memory Pairs: flipping the pairs one by one finishes in 8 moves.
    await run(`${G}.startGame('pairs')`);
    await run(`(async () => { const t = ${G}.cur.test; const seen = {}; t.deck.forEach((s, i) => (seen[s] = seen[s] || []).push(i)); for (const s in seen) { t.flip(seen[s][0]); t.flip(seen[s][1]); } })()`);
    check(`${label}: Memory Pairs all pairs found in 8 moves`, await until(`!!document.querySelector('.over') && /8/.test(document.querySelector('.over .big').textContent)`, 3000));
    // A wrong pair turns back.
    await run(`${G}.startGame('pairs')`);
    const wrong = await run(`(() => { const d = ${G}.cur.test.deck; const j = d.findIndex((s) => s !== d[0]); ${G}.cur.test.flip(0); ${G}.cur.test.flip(j); return j; })()`);
    await sleep(900);
    check(`${label}: Memory Pairs a wrong pair turns back`, await run(`!document.querySelectorAll('.card')[0].classList.contains('up') && !document.querySelectorAll('.card')[${wrong}].classList.contains('up')`));
    // Keyboard: arrows move, Enter flips.
    await key('ArrowRight', 'ArrowRight', 39); await key('Enter', 'Enter', 13);
    check(`${label}: Memory Pairs arrows + Enter flip a card`, await run(`document.querySelectorAll('.card.up').length === 1`));

    // Typing Sprint: typed text is checked, a finished line brings the next.
    await run(`${G}.startGame('typing')`); await sleep(100);
    const line = await run(`${G}.cur.test.target`);
    await send('Input.insertText', { text: line.slice(0, 5) }); await sleep(60);
    check(`${label}: Typing Sprint shows typed letters as right`, await run(`document.querySelectorAll('.target .ok').length === 5`));
    await run(`(() => { const i = document.getElementById('tyIn'); i.value = ${G}.cur.test.target; i.dispatchEvent(new Event('input')); })()`);
    check(`${label}: Typing Sprint a finished line brings the next`, (await run(`${G}.cur.test.target`)) !== line);
    await run(`${G}.cur.test.left = 0.05`);
    check(`${label}: Typing Sprint ends after its time`, await until(`!!document.querySelector('.over')`, 3000));

    // Bracket Match: right answers count, a wrong one ends it.
    await run(`${G}.startGame('brackets')`);
    await run(`for (let i = 0; i < 4; i++) ${G}.cur.test.answer(${G}.cur.test.ok)`);
    check(`${label}: Bracket Match right answers count`, (await run(`${G}.cur.test.right`)) === 4);
    check(`${label}: Bracket Match its own checker is right`, await run(`(() => { const b = ${G}.cur.test.balanced; return b('([]{})') && b('') && !b('(]') && !b('((') && !b('())'); })()`));
    await key('ArrowLeft', 'ArrowLeft', 37);
    await run(`${G}.cur && ${G}.cur.test.answer(!${G}.cur.test.ok)`);
    check(`${label}: Bracket Match a wrong answer ends it`, await until(`!!document.querySelector('.over')`, 3000));

    // Reaction Test: too soon, then a real try.
    await run(`${G}.startGame('reaction')`);
    await key(' ', 'Space', 32); await sleep(100);
    check(`${label}: Reaction Test starts waiting`, (await run(`${G}.cur.test.st`)) === 'wait');
    await key(' ', 'Space', 32);
    check(`${label}: Reaction Test pressing too soon is caught`, (await run(`${G}.cur.test.st`)) === 'result' && /soon|pronto|tôt|früh|早|जल्दी|مبكر/i.test(await run(`document.querySelector('.react b').textContent`)));
    for (let i = 0; i < 5; i++) { await key(' ', 'Space', 32); await until(`${G}.cur && ${G}.cur.test.st === 'go'`, 5000); await key(' ', 'Space', 32); await sleep(50); }
    check(`${label}: Reaction Test 5 tries give an average`, await until(`!!document.querySelector('.over') && /ms/.test(document.querySelector('.over .big').textContent)`, 3000));

    // Token Trim (ours): fillers free space, real words cost space.
    await run(`${G}.startGame('trim')`);
    const u0 = await run(`${G}.cur.test.used`);
    await run(`(() => { const c = ${G}.cur.test.chips; ${G}.cur.test.cut(c.findIndex((x) => x.filler)); })()`);
    check(`${label}: Token Trim cutting a filler frees context`, (await run(`${G}.cur.test.used`)) < u0 + 1);
    const u1 = await run(`${G}.cur.test.used`);
    await run(`(() => { const c = ${G}.cur.test.chips; ${G}.cur.test.cut(c.findIndex((x) => !x.filler)); })()`);
    check(`${label}: Token Trim cutting a real word costs context`, (await run(`${G}.cur.test.used`)) > u1 + 5);
    const p1 = await run(`${G}.cur.test.chips.map((c) => c.w).join(' ')`);
    await run(`(() => { const t = ${G}.cur.test; t.chips.forEach((c, i) => { if (c.filler && !c.gone) t.cut(i); }); })()`); await sleep(400);
    check(`${label}: Token Trim a clean paragraph brings the next`, (await run(`${G}.cur.test.chips.map((c) => c.w).join(' ')`)) !== p1);
    await run(`${G}.cur.test.used = 99.9`);
    check(`${label}: Token Trim a full context ends it`, await until(`!!document.querySelector('.over')`, 3000));

    // Indent Rush (ours): right indents count, 3 wrong end it; its program is valid.
    await run(`${G}.startGame('indent')`);
    await run(`for (let i = 0; i < 12; i++) { const t = ${G}.cur.test; t.lvl = t.line.want; t.place(); }`);
    check(`${label}: Indent Rush right indents count`, (await run(`${G}.cur.test.right`)) === 12);
    check(`${label}: Indent Rush its program never goes below 0 or above 3`, await run(`${G}.cur.test.lines.every((l) => l.want >= 0 && l.want <= 3)`));
    await key('ArrowRight', 'ArrowRight', 39);
    for (let i = 0; i < 3; i++) await run(`(() => { const t = ${G}.cur && ${G}.cur.test; if (!t || !t.line) return; t.lvl = (t.line.want + 1) % 4; t.place(); })()`);
    check(`${label}: Indent Rush 3 wrong lines end it`, await until(`!!document.querySelector('.over')`, 3000));

    // Diff Spot (ours): the changed character is found by a real click.
    await run(`${G}.startGame('diff')`);
    check(`${label}: Diff Spot the two lines differ in exactly one place`, await run(`(() => { const t = ${G}.cur.test; return t.a.length === t.b.length && [...t.a].filter((c, i) => c !== t.b[i]).length === 1; })()`));
    const atI = await run(`${G}.cur.test.at`);
    const f0 = await run(`${G}.cur.test.found`);
    await clickSel(`#dfB [data-i="${atI}"]`); await sleep(80);
    check(`${label}: Diff Spot a click on the change counts`, (await run(`${G}.cur.test.found`)) === f0 + 1 || (await run(`${G}.cur.test.found`)) >= 1);
    for (let i = 0; i < 4; i++) { await sleep(300); await run(`(() => { const t = ${G}.cur && ${G}.cur.test; if (t) t.pick((t.at + 1) % t.b.length); })()`); }
    check(`${label}: Diff Spot 3 misses end it`, await until(`!!document.querySelector('.over')`, 4000));
    await run(`${G}.toList()`);
  };

  await playAll('online');
  check('online: best scores are kept on this device', await run(`['bugs','run','pairs','typing','brackets','reaction','trim','indent','diff'].filter((g) => localStorage.getItem('mirror.games.best.' + g) !== null).length >= 8`), await run(`Object.keys(localStorage).filter((k) => k.startsWith('mirror.games.best')).join()`));
  check('online: no script errors while playing', errors.length === 0, errors.slice(0, 3));

  // ---------------------------------------------------------------- pausing for Claude
  await run(`${G}.startGame('bugs')`); await sleep(300);
  fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'p-games-1', tool: 'Bash', words: 'Run the tests', input: { command: 'npm test' }, canAlways: true, time: new Date().toISOString() }));
  check('Allow this? pauses the game', await until(`${G}.paused === 'perm' && ${G}.notice === 'perm'`, 4000), await run(`${G}.paused + '/' + ${G}.notice`));
  check('the game loop really stopped', !(await run(`${G}.cur.test.running`)));
  check('the request shows its words', await run(`document.getElementById('notice').textContent.includes('Run the tests')`));
  await shot('paused-allow-440');
  await run(`${G}.resume()`);
  check('Resume is refused while Claude still waits', (await run(`${G}.paused`)) === 'perm');
  await clickSel('#notice [data-n="allow"]'); await sleep(300);
  const ans = JSON.parse(fs.readFileSync(path.join(bridge, 'permission_answer.json'), 'utf8'));
  check('Allow from the game reaches the bridge', ans.id === 'p-games-1' && ans.action === 'allow', ans);
  fs.unlinkSync(path.join(bridge, 'permission.json'));
  check('answered: a 3 s countdown shows', await until(`${G}.notice === 'answered'`, 3000));
  check('then the game goes on by itself', await until(`${G}.paused === '' && ${G}.cur.test.running`, 5000));
  // A question.
  fs.writeFileSync(path.join(bridge, 'question.json'), JSON.stringify({ id: 'q-games-1', input: { questions: [{ question: 'Which colour for the chart?', header: 'Colour', options: [{ label: 'Blue' }, { label: 'Red' }] }] } }));
  check('a question pauses the game', await until(`${G}.paused === 'question' && document.getElementById('notice').textContent.includes('Which colour')`, 4000));
  fs.unlinkSync(path.join(bridge, 'question.json'));
  check('the question answered elsewhere: the game goes on', await until(`${G}.paused === '' && ${G}.cur.test.running`, 6000));
  // An error and a finish (the stream's chat states).
  await run(`${G}.onState({ chats: [{ id: 'c1', state: 'working', title: 'Report' }], permission: null, question: null, online: true })`);
  await run(`${G}.onState({ chats: [{ id: 'c1', state: 'failed', title: 'Report', activity: 'usage limit' }], permission: null, question: null, online: true })`);
  check('Claude stopping on an error pauses and says so', (await run(`${G}.paused`)) === 'failed' && (await run(`${G}.notice`)) === 'failed');
  await clickSel('#notice [data-n="resume"]');
  check('Keep playing goes on', (await run(`${G}.paused`)) === '');
  await run(`${G}.onState({ chats: [{ id: 'c1', state: 'working', title: 'Report' }], permission: null, question: null, online: true })`);
  await run(`${G}.onState({ chats: [{ id: 'c1', state: 'done', title: 'Report' }], permission: null, question: null, online: true })`);
  check('Claude finishing shows "your turn" without stopping the round', (await run(`${G}.notice`)) === 'done' && (await run(`${G}.paused`)) === '' && (await run(`${G}.cur.test.running`)));
  await shot('finished-note-440');
  // Close the game when Claude finishes (after the round).
  await run(`document.getElementById('closeDone').checked = true; document.getElementById('closeDone').dispatchEvent(new Event('change'))`);
  check('the "close when Claude finishes" choice is kept', await run(`localStorage.getItem('mirror.games.closeDone') === 'true'`));
  await run(`document.getElementById('closeDone').checked = false; document.getElementById('closeDone').dispatchEvent(new Event('change'))`);
  // P pauses, Esc goes back to the list.
  await run(`${G}.toList(); ${G}.startGame('run')`); await key('p', 'KeyP', 80);
  check('P pauses', (await run(`${G}.paused`)) === 'user');
  await key('p', 'KeyP', 80); check('P again goes on', (await run(`${G}.paused`)) === '');
  await key('Escape', 'Escape', 27); check('Esc goes back to the list', await run(`document.getElementById('play').hidden && !document.getElementById('picker').hidden`));

  // ---------------------------------------------------------------- controller (a stand-in gamepad)
  await run(`(() => { window.__pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false })), axes: [0, 0, 0, 0] }; navigator.getGamepads = () => [window.__pad]; window.dispatchEvent(new Event('gamepadconnected')); })()`);
  const padPress = async (i) => { await run(`window.__pad.buttons[${i}].pressed = true`); await sleep(80); await run(`window.__pad.buttons[${i}].pressed = false`); await sleep(80); };
  await run(`document.querySelector('.game').focus()`);
  await padPress(13);
  check('controller: D-pad down moves on the list', await run(`document.activeElement === document.querySelectorAll('.game')[1]`), await run(`document.activeElement && document.activeElement.className`));
  check('controller: button hints show only with a controller', await run(`document.body.classList.contains('pad-on')`));
  await run(`${G}.startGame('pairs')`);
  fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'p-games-2', tool: 'Edit', words: 'Edit report.html', input: {}, canAlways: false, time: new Date().toISOString() }));
  await until(`${G}.notice === 'perm'`, 4000);
  await padPress(0);
  check('controller: A right away does NOT allow (0.8 s guard)', !fs.existsSync(path.join(bridge, 'permission_answer.json')) || JSON.parse(fs.readFileSync(path.join(bridge, 'permission_answer.json'), 'utf8')).id !== 'p-games-2');
  await sleep(900); await padPress(1);
  const ans2 = await (async () => { for (let i = 0; i < 20; i++) { try { const a = JSON.parse(fs.readFileSync(path.join(bridge, 'permission_answer.json'), 'utf8')); if (a.id === 'p-games-2') return a; } catch {} await sleep(100); } return null; })();
  check('controller: B denies after the guard', ans2 && ans2.action === 'deny', ans2);
  fs.unlinkSync(path.join(bridge, 'permission.json'));
  await run(`navigator.getGamepads = () => []`); await sleep(100);
  await run(`${G}.toList()`);

  // ---------------------------------------------------------------- no internet
  // 1. The computer has no internet (the server's own check): a note, games go on.
  await netDown();
  check('computer offline: the server notices', await until(`${G}.notice === 'net'`, 5000), await run(`${G}.notice`));
  check('computer offline: the note says Claude cannot work', /Claude/.test(await run(`document.getElementById('notice').textContent`)));
  await shot('net-computer-440');
  await clickSel('#notice [data-n="run"]');
  check('computer offline: "Play Cursor Run" starts the runner', await run(`${G}.cur && document.getElementById('gName').textContent.length > 0 && !!${G}.cur.test.jump`));
  await netUp();
  check('internet back: the note goes away by itself', await until(`${G}.notice !== 'net'`, 5000));
  await run(`${G}.toList()`);
  // 2. This device offline: every game still plays.
  await send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  check('this device offline: the note shows', await until(`${G}.notice === 'net' && navigator.onLine === false`, 5000));
  await shot('net-here-440');
  errors.length = 0;
  await playAll('offline');
  check('offline: no script errors in any game', errors.length === 0, errors.slice(0, 3));
  await send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  // Some Chromium builds (Debian's) keep part of the offline switch for later requests: switched off whole.
  await send('Network.disable'); await send('Network.enable');
  await sleep(500);

  // ---------------------------------------------------------------- looks
  const LOOK = String(function look() {
    const bad = []; const W = document.documentElement.clientWidth; const H = innerHeight;
    if (document.documentElement.scrollWidth > W + 1) bad.push('sideways scroll ' + document.documentElement.scrollWidth + ' > ' + W);
    const lum = (c) => { const m = c.match(/[\d.]+/g); if (!m) return null; const [r, g, b] = m.slice(0, 3).map((v) => { v = v / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; const m = c.match(/[\d.]+/g); if (m && (m.length < 4 || +m[3] > 0.5)) return c; } return getComputedStyle(document.body).backgroundColor; };
    for (const el of document.querySelectorAll('button, .who b, .who span, .gt b, .gt span, .best, .hint span, .opt, .foot, #notice b, #notice span, .top b, .sc span, .lab, .chip, .target, .seq, .react b, .react span, .over b, .over span')) {
      const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      if (!r.width || !r.height || cs.visibility === 'hidden' || el.closest('[hidden]') || el.closest('#pauseLayer') && false) continue;
      if (el.tagName === 'BUTTON' && !el.closest('.pairs') && !el.closest('.over')) {
        // In the scrolling game list a row below the fold is fine; it must still fit sideways.
        const scrolls = el.closest('#picker') && document.getElementById('picker').scrollHeight > document.getElementById('picker').clientHeight;
        if (r.left < -1 || r.right > W + 1 || (!scrolls && (r.top < -1 || r.bottom > H + 1))) bad.push('off screen: ' + (el.id || el.textContent.trim().slice(0, 20)));
        if (r.height < 24 || r.width < 24) bad.push('too small: ' + (el.id || el.textContent.trim().slice(0, 20)) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
      if (el.scrollWidth > el.clientWidth + 2 && cs.overflow === 'visible' && cs.whiteSpace !== 'nowrap') bad.push('sticks out: ' + el.textContent.trim().slice(0, 20));
      // Face-down cards hide their symbol on purpose (transparent text; screen readers get "Card n").
      if (!el.textContent.trim() || +cs.opacity < 0.9 || el.closest('.cut') || /rgba\([^)]*,\s*0\)|transparent/.test(cs.color)) continue;
      const a = lum(cs.color), b = lum(bgOf(el)); if (a == null || b == null) continue;
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      if (ratio < 4.5 && !el.disabled) bad.push('hard to read (' + ratio.toFixed(2) + '): ' + el.textContent.trim().slice(0, 24));
    }
    return [...new Set(bad)];
  });
  const sizes = [{ w: 320, h: 568, m: true }, { w: 390, h: 844, m: true }, { w: 440, h: 720 }, { w: 1280, h: 800 }];
  for (const theme of process.env.GAMES_QUICK ? [] : ['dark', 'light', 'contrast']) for (const z of sizes) {
    await go(`${gamesUrl}&theme=${theme}`, z.w, z.h, z.m);
    const pl = await run(`(${LOOK})()`);
    check(`looks: list ${theme} ${z.w}px`, pl.length === 0, pl);
    if (z.w === 390 || z.w === 1280) await shot(`list-${theme}-${z.w}`);
    for (const g of list) {
      await run(`${G}.startGame('${g}')`); await sleep(250);
      const p = await run(`(${LOOK})()`);
      check(`looks: ${g} ${theme} ${z.w}px`, p.length === 0, p);
      if (theme === 'dark') check(`looks: ${g} has no controller words without a controller`, await run(`[...document.querySelectorAll('.padhint, .pad')].every((e) => !e.getBoundingClientRect().width)`));
      if (theme === 'dark' && (z.w === 390 || z.w === 440)) await shot(`game-${g}-${theme}-${z.w}`);
      await run(`${G}.gameOver(${g === 'reaction' || g === 'pairs' ? 9999 : 0}, 'test')`); await sleep(50);
      const po = await run(`(${LOOK})()`);
      check(`looks: ${g} round-over ${theme} ${z.w}px`, po.length === 0, po);
    }
  }
  for (const lang of ['ar', 'ja', 'de']) {
    await go(`${gamesUrl}&lang=${lang}`, 390, 844, true);
    const names = await run(`[...document.querySelectorAll('.game .gt b')].map((b) => b.textContent)`);
    check(`language ${lang}: game names translated`, !names.includes('Bug Sweep') && !names.includes('Token Trim'), names);
    if (lang === 'ar') check('Arabic reads right to left', await run(`document.documentElement.dir === 'rtl'`));
    const p = await run(`(${LOOK})()`);
    check(`language ${lang}: nothing cut off or unreadable`, p.length === 0, p);
    await shot(`list-${lang}-390`);
  }

  // ---------------------------------------------------------------- the player page
  await go(url, 440, 720); await until(`typeof ACT === 'object' && !!ACT.games && !!CAT`, 6000);
  check('player: Mini games is in the Smart menu list', await run(`CAT && CAT.actions.some((a) => a.id === 'games' && a.place === 'smart')`));
  await run(`ACT.games()`);
  check('player: Mini games opens a full panel', await until(`!!document.querySelector('#gamesPanel iframe') && !!document.querySelector('#gamesPanel iframe').contentWindow.MirrorGames`, 6000));
  check('player: the panel covers the whole player', await run(`(() => { const r = document.getElementById('gamesPanel').getBoundingClientRect(); return r.width === innerWidth && r.height === innerHeight; })()`));
  await shot('player-panel-440');
  await run(`document.querySelector('#gamesPanel iframe').contentDocument.getElementById('closeBtn').click()`);
  check('player: ✕ in the games closes the panel', await until(`!document.getElementById('gamesPanel')`, 2000));
  check('player: the games copy was kept for offline use', await until(`!!localStorage.getItem('mirror.gamesCopy')`, 8000));
  // Computer offline -> the player's note with Play.
  await netDown();
  check('player: "No internet" note when the computer is offline', await until(`!!document.getElementById('offlineNote')`, 6000));
  await shot('player-offline-note-440');
  await netUp();
  check('player: the note goes away when it is back', await until(`!document.getElementById('offlineNote')`, 6000));
  // The computer stops answering: note after 10 s, and the stored copy plays. The page keeps
  // its copies about 4 s after it opens; the computer is stopped only once they are kept
  // (a slower computer stopped it before that, which a person would not do within 4 s).
  // Up to 30 s (was 10): on a laptop at 100% the offline helper took longer to start and keep its
  // copy, so the computer was stopped before there was one (2026-11-15).
  await until(`(async () => !!gamesCopy && (!window.caches || !navigator.serviceWorker || !!(await caches.open('mirror-games').then((c) => c.match('/games')))))()`, 30000);
  try { process.platform === 'win32' ? require('child_process').execFileSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : server.kill('SIGKILL'); } catch {}
  check('player: "Can\'t reach your computer" after the server stops', await until(`!!document.getElementById('offlineNote') && /computer|ordenador|computadora/i.test(document.getElementById('offlineNote').textContent)`, 25000), await run(`document.getElementById('offlineNote') && document.getElementById('offlineNote').textContent`));
  await clickSel('#offPlay');
  check('player: Play opens the stored games with no server', await until(`(() => { const f = document.querySelector('#gamesPanel iframe'); return f && f.contentWindow.MirrorGames && f.contentWindow.MirrorGames.cur; })()`, 6000));
  await run(`(() => { const w = document.querySelector('#gamesPanel iframe').contentWindow; w.MirrorGames.press(' '); })()`); await sleep(300);
  check('player: Cursor Run plays from the stored copy', await run(`document.querySelector('#gamesPanel iframe').contentWindow.MirrorGames.cur.test.started`));
  check('player: the stored copy says the computer cannot be reached', await until(`document.querySelector('#gamesPanel iframe').contentWindow.MirrorGames.notice === 'net'`, 15000));
  check('player: while Cursor Run plays, the note does not offer it again', await run(`!document.querySelector('#gamesPanel iframe').contentDocument.querySelector('#notice [data-n="run"]')`));
  await shot('player-stored-games-440');
  await run(`document.querySelector('#gamesPanel iframe').contentDocument.getElementById('closeBtn').click()`);
  check('player: the stored copy\'s ✕ closes the panel too', await until(`!document.getElementById('gamesPanel')`, 2000));
  // The phone's service worker copy (127.0.0.1 is a secure address, so it runs here too).
  // The page tries again after a failed first registration (2, 5, 10 s): wait for that too.
  await until(`navigator.serviceWorker && navigator.serviceWorker.getRegistrations().then((r) => r.length > 0)`, 20000);
  const sw = await run(`navigator.serviceWorker && navigator.serviceWorker.getRegistrations().then((r) => r.length)`);
  if (sw) {
    const hasCopy = await run(`caches.open('mirror-games').then((c) => c.match('/games')).then((r) => !!r)`);
    check('phone: the service worker kept the games', hasCopy);
    await send('Page.navigate', { url });
    check('phone: opening the player with the computer gone shows the games', await until(`!!window.MirrorGames && ${G}.notice === 'net'`, 15000), await run(`document.title`).catch(() => ''));
    await shot('phone-sw-rescue-440');
  } else check('phone: a service worker runs on 127.0.0.1', false, 'not registered');

  check('no script errors anywhere', errors.filter((e) => !/Failed to load resource|ERR_|net::/.test(e)).length === 0, errors.filter((e) => !/Failed to load resource|ERR_|net::/.test(e)).slice(0, 4));
  await netDown();
}

// The end, also after a crash: Chrome's whole tree and the server go while their main program
// still lives (a polite "close" first left Chrome's helpers behind), then the folder is deleted.
function endAll() {
  for (const k of kids.splice(0)) { try { process.platform === 'win32' ? require('child_process').execFileSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : k.kill('SIGKILL'); } catch {} }
}
main().catch((e) => { fails++; console.log('FAIL  crashed: ' + (e.stack || e.message)); }).finally(async () => {
  endAll(); await netDown(); await sleep(600);
  console.log(`games: ${checks} checks, ${fails} failed${process.argv[2] ? ' (pictures in ' + shots + ')' : ''}`);
  process.exitCode = fails ? 1 : 0;
  setTimeout(() => process.exit(), 100);
});
