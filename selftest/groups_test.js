// Grouping by project and Simple English, in the terminal and the browser player
// (the Windows window has the same checks in selftest/rig/tests_chats.ps1).
//   chat_names.group(): pinned first, each project's chats together, projects in
//     the order of their most urgent chat, the list's order kept inside a group;
//   terminal: one heading per project (not one per change of project), the row
//     leaves out the project name its heading already shows, nothing when off,
//     the chosen chat stays in view and the list keeps its height with many chats;
//   terminal: Simple English turned on in its own Settings (or by another player
//     writing the settings) changes the words at once, and back when turned off;
//   browser: the rows are put in the same order under the same headings.
//   node selftest/groups_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const names = require('../chat_names.js');
const smart = require('../smart.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'groups-test-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500) : ''}`); return !!ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kids = [];
process.on('exit', () => { for (const k of kids) { try { process.platform === 'win32' ? spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : k.kill('SIGKILL'); } catch {} } });

// ---------------------------------------------------------------- group()
const C = (id, project, pinned) => ({ id, project, pinned: !!pinned });
const ids = (l) => l.map((c) => c.id).join(' ');
check('group: same project together, projects by their first (most urgent) chat', ids(names.group([C('s1', 'shop'), C('b1', 'blog'), C('s2', 'shop'), C('x1', 'api'), C('b2', 'blog')])) === 's1 s2 b1 b2 x1');
check('group: pinned chats first, in their own order', ids(names.group([C('s1', 'shop'), C('p1', 'blog', true), C('b1', 'blog'), C('p2', 'shop', true)])) === 'p1 p2 s1 b1');
check('group: an empty or one-chat list is left as it is', names.group([]).length === 0 && ids(names.group([C('a', 'x')])) === 'a' && names.group(undefined).length === 0);
check('group: a chat without a project is its own group', ids(names.group([C('a', ''), C('b', 'x'), C('c', '')])) === 'a c b');
check('group: the list given is not changed', (() => { const l = [C('s1', 'shop'), C('b1', 'blog'), C('s2', 'shop')]; names.group(l); return ids(l) === 's1 b1 s2'; })());

// ---------------------------------------------------------------- made-up chats in three projects
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(bridge, { recursive: true });
const at = (m) => new Date(Date.now() - m * 60000).toISOString();
const chat = (proj, id, title, ago) => {
  const dir = path.join(projects, `C--work-${proj}`); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, id + '.jsonl');
  fs.writeFileSync(f, [
    { type: 'user', timestamp: at(ago + 1), cwd: `C:\\work\\${proj}`, entrypoint: 'claude-vscode', message: { role: 'user', content: title } },
    { type: 'assistant', timestamp: at(ago), message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] } },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n');
  const t = new Date(Date.now() - ago * 60000); fs.utimesSync(f, t, t);
};
chat('shop', 's1', 'Fix the cart total', 1);
chat('blog', 'b1', 'Write the launch post', 2);
chat('shop', 's2', 'Add coupon codes', 3);
chat('api', 'a1', 'Speed up the search', 4);
chat('blog', 'b2', 'Fix the RSS feed', 5);
const settings = path.join(work, 'settings.json');
const env = { ...process.env, MINI_PLAYER_SETTINGS: settings, MINI_PLAYER_NO_LIMITS: '1', NO_COLOR: '1', COLUMNS: '100', LINES: '40', MIRROR_TEST_QUIET: '1' };
const term = (keys, lines = 40) => spawnSync(process.execPath, [path.join(root, 'mirror.js'), '--once', '--no-color', ...(keys ? ['--keys', keys] : []), '--bridge', bridge, '--projects', projects], { encoding: 'utf8', windowsHide: true, env: { ...env, LINES: String(lines) } }).stdout || '';
const listPart = (out) => { const l = out.split('\n'); const i = l.findIndex((x) => /^CHATS \(/.test(x)); const j = l.findIndex((x, k) => k > i && /^─{10}/.test(x)); return l.slice(i + 1, j); };

// ---------------------------------------------------------------- terminal: grouping
fs.writeFileSync(settings, JSON.stringify({ chatGroups: false }));
let out = term(); let rows = listPart(out);
check('terminal, off: no project headings', !rows.some((x) => /^\s{2}(SHOP|BLOG|API)\s*$/.test(x)), rows.join('\n'));
check('terminal, off: each row still names its project', rows.filter((x) => /  (shop|blog|api) - /.test(x)).length === 5, rows.join('\n'));
fs.writeFileSync(settings, JSON.stringify({ chatGroups: true }));
out = term(); rows = listPart(out);
const heads = rows.filter((x) => /^\s{2}[A-Z]+\s*$/.test(x)).map((x) => x.trim());
check('terminal, on: one heading per project, in the order of their most urgent chat', heads.join(' ') === 'SHOP BLOG API', rows.join('\n'));
const order = rows.map((x) => (/Fix the cart|Add coupon|Write the launch|Fix the RSS|Speed up/.exec(x) || [])[0]).filter(Boolean);
check('terminal, on: each project\'s chats together under its heading', order.join(' | ') === 'Fix the cart | Add coupon | Write the launch | Fix the RSS | Speed up', order.join(' | '));
check('terminal, on: rows leave out the project the heading shows', !rows.some((x) => /Fix the cart total  shop/.test(x)), rows.join('\n'));
names.set(bridge, path.join(projects, 'C--work-api', 'a1.jsonl'), { pinned: true });
rows = listPart(term());
check('terminal, on: a pinned chat comes first under PINNED, with its project still named', /PINNED/.test(rows[0]) && /Speed up the search/.test(rows[1]) && /  api - /.test(rows[1]), rows.slice(0, 3).join('\n'));
names.set(bridge, path.join(projects, 'C--work-api', 'a1.jsonl'), { pinned: false });
// Many chats: the list keeps its height and the chosen one stays in view.
for (let i = 0; i < 12; i++) chat(`p${i % 6}`, `m${i}`, `Many task ${i}`, 10 + i);
fs.writeFileSync(settings, JSON.stringify({ chatGroups: false }));
const flatH = term('', 34).split('\n').length;
fs.writeFileSync(settings, JSON.stringify({ chatGroups: true }));
const many = term('jjjjjjjjjjjj', 34);
check('terminal, many chats: grouped list is no taller than the plain one', many.split('\n').length <= flatH + 1, `${many.split('\n').length} vs ${flatH}`);
check('terminal, many chats: the chosen chat (12 down) is in view, marked ›', listPart(many).some((x) => /^›/.test(x)), listPart(many).join('\n'));

// ---------------------------------------------------------------- terminal: Simple English, live
fs.writeFileSync(settings, '{}');
out = term('o');
check('terminal: Simple English off: the usual words', /Danger guard: ask me before risky steps/.test(out) && !/Ask me before Claude does something risky/.test(out));
out = term('o/simple\r\r\x1b');
check('terminal: turning Simple English on in its Settings saves it', JSON.parse(fs.readFileSync(settings, 'utf8')).simpleEnglish === true, fs.readFileSync(settings, 'utf8'));
check('terminal: ... and the plainer words show at once (no restart)', /Ask me before Claude does something risky/.test(out) && /Show technical names and details/.test(out), out.split('\n').filter((x) => /risky|technical|Danger|Expert/.test(x)).join(' / '));
out = term('o/simple\r\r\x1b');
check('terminal: turning it off brings the usual words back at once', /Danger guard/.test(out) && !/something risky/.test(out) && JSON.parse(fs.readFileSync(settings, 'utf8')).simpleEnglish === false);
check('terminal: Simple English only for English (German stays German)', (() => { fs.writeFileSync(settings, JSON.stringify({ simpleEnglish: true, language: 'de' })); const o = term('o'); fs.writeFileSync(settings, '{}'); return !/something risky/.test(o) && !/Danger guard: ask me/.test(o); })());

// ---------------------------------------------------------------- browser
(async () => {
  try {
    const browser = smart.findBrowser && smart.findBrowser();
    if (!browser) { console.log('SKIP  browser part: no Chrome or Edge here'); return; }
    fs.writeFileSync(settings, '{}');
    for (const f of fs.readdirSync(projects)) if (/C--work-p\d/.test(f)) fs.rmSync(path.join(projects, f), { recursive: true, force: true });
    const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
    kids.push(server);
    let said = ''; server.stdout.on('data', (d) => { said += d; });
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
    const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
    const profile = path.join(work, 'chrome');
    const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--window-size=420,900', 'about:blank'], { stdio: 'ignore', windowsHide: true });
    kids.push(chrome);
    let port = 0; for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch {} }
    const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const ws = new WebSocket(ver.webSocketDebuggerUrl); let id = 0; const wait = new Map();
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
    const send = (method, params = {}, sessionId) => new Promise((res) => { const i = ++id; wait.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
    const { result: { targetId } } = await send('Target.createTarget', { url: url });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId); return r.result && r.result.result ? r.result.result.value : undefined; };
    // S (the page's state) is a page-level variable, not on window; the list shows always for the test.
    await sleep(1500); await run('devSet("chatList", "always"); if (typeof S !== "undefined" && S) apply(S); 1');
    let ok = false; for (let i = 0; i < 60 && !ok; i++) { await sleep(250); ok = await run('typeof S !== "undefined" && !!S && !!S.chats && S.chats.length >= 5 && document.querySelectorAll(".chat[data-follow]").length >= 5'); }
    if (!check('browser: the page lists the five chats', ok)) return;
    const seq = () => run('[...document.querySelectorAll(".pgroup, .chat[data-follow]")].map((e) => e.classList.contains("pgroup") ? "H:" + e.textContent : (S.chats.find((c) => c.path === e.dataset.follow) || {}).title).join(" | ")');
    check('browser, off: no project headings', !/H:/.test(await seq()), await seq());
    await run('devSet("chatGroups", true); apply(S); 1');
    await sleep(400);
    const s = await seq();
    check('browser, on: one heading per project and its chats under it (same order as the terminal)', s === 'H:shop | Fix the cart total | Add coupon codes | H:blog | Write the launch post | Fix the RSS feed | H:api | Speed up the search', s);
    await sleep(1200);   // the page redraws on its own a few times a second
    check('browser, on: still grouped after the page redraws by itself', (await seq()) === s, await seq());
    ws.close();
  } catch (e) { check('browser part ran to the end', false, e.stack); }
  finally {
    console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ''}`);
    process.exitCode = fails ? 1 : 0;
    setTimeout(() => process.exit(), 300);
  }
})();
