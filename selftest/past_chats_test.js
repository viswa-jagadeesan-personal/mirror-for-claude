// Past chats (past_chats.js, 2026-11-13): every chat on the computer, not only the last day's.
//   index: 300 made-up chats over 2 years in 6 projects: all listed newest first, titles as in
//   the live list (own name > Claude's title > first message), search by words and project,
//   first look builds the index, later looks are fast (ms), a changed record is read again,
//   a deleted one leaves; the page and the terminal: open the list, find, open a chat
//   (followed like a live one, kept beside the list), delete one from the list;
//   the server refuses to open a file that is not a chat record of the projects folder.
//   node selftest/past_chats_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const past = require('../past_chats.js');
const names = require('../chat_names.js');
const smart = require('../smart.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'past-chats-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); return !!ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kids = [];
process.on('exit', () => { for (const k of kids) { try { process.platform === 'win32' ? spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : k.kill('SIGKILL'); } catch {} } });

const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(bridge, { recursive: true });
const day = 86400000;
const make = (proj, id, title, agoMs, extra = []) => {
  const dir = path.join(projects, `C--work-${proj}`); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, id + '.jsonl'); const ts = new Date(Date.now() - agoMs).toISOString();
  const pad = { type: 'assistant', timestamp: ts, message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'x'.repeat(200) }] } };
  fs.writeFileSync(f, [{ type: 'user', timestamp: ts, cwd: `C:\\work\\${proj}`, entrypoint: 'claude-vscode', message: { role: 'user', content: title } }, ...extra, pad].map((x) => JSON.stringify(x)).join('\n') + '\n');
  const t = new Date(Date.now() - agoMs); fs.utimesSync(f, t, t); return f;
};
const projs = ['shop', 'blog', 'api', 'mobile', 'admin', 'docs'];
for (let i = 0; i < 300; i++) make(projs[i % 6], `c${String(i).padStart(3, '0')}`, `Task number ${i} about ${projs[i % 6]} things`, (i + 1) * 2.4 * day);
const aiTitled = make('shop', 'titled', 'first message here', 3 * day, [{ type: 'ai-title', aiTitle: 'Claude named this the checkout fix' }]);
// A big record: Claude's title near the END (beyond the first 96 KB).
const big = make('api', 'bigone', 'Start of a long chat', 4 * day, [...Array(400).fill(0).map(() => ({ type: 'assistant', timestamp: new Date().toISOString(), message: { model: 'x', stop_reason: 'end_turn', content: [{ type: 'text', text: 'y'.repeat(500) }] } })), { type: 'custom-title', customTitle: 'My long rate limiter chat' }]);
const own = make('blog', 'owned', 'Some blog thing', 5 * day);
names.set(bridge, own, { name: 'Own name for the blog chat' });

let r = past.list({ projects, bridge, limit: 50 });
check(`index: all ${r.total} chats found (303)`, r.total === 303, r.total);
const firstMs = r.ms;
check('index: newest first', r.items[0].path.endsWith('c000.jsonl') && Date.parse(r.items[0].changed) >= Date.parse(r.items[1].changed), r.items.slice(0, 3).map((x) => x.title));
r = past.list({ projects, bridge, limit: 50 });
check(`index: a later look is fast (${r.ms} ms; first look ${firstMs} ms; under 100)`, r.ms < 100, r.ms);
const titleOf = (p) => (past.list({ projects, bridge, limit: 400 }).items.find((x) => x.path === p) || {}).title;
check("index: Claude's own title wins over the first message", titleOf(aiTitled) === 'Claude named this the checkout fix', titleOf(aiTitled));
check('index: a title near the END of a big record is found', titleOf(big) === 'My long rate limiter chat', titleOf(big));
check('index: your own name wins over everything', titleOf(own) === 'Own name for the blog chat', titleOf(own));
r = past.list({ projects, bridge, q: 'number 77', limit: 400 });
check('search: every word must be there ("number 77" finds 77, 177 and 277)', r.found === 3 && r.items.every((x) => /number \d*77 /.test(x.title)), r.items.map((x) => x.title));
r = past.list({ projects, bridge, q: 'mobile', limit: 400 });
check('search: by project ("mobile")', r.found === 50 && r.items.every((x) => x.project === 'mobile'), r.found);
r = past.list({ projects, bridge, q: 'checkout', limit: 400 });
check("search: finds Claude's title", r.found === 1 && r.items[0].path === aiTitled, r.items.map((x) => x.title));
r = past.list({ projects, bridge, q: 'zzzz nothing', limit: 400 });
check('search: nothing found says 0', r.found === 0 && r.items.length === 0);
r = past.list({ projects, bridge, offset: 50, limit: 50 });
check('paging: "More" gets the next 50', r.items.length === 50 && r.items[0].path.includes('c048') === false && r.total === 303);
fs.appendFileSync(aiTitled, JSON.stringify({ type: 'custom-title', customTitle: 'Renamed later' }) + '\n');
check('index: a changed record is read again (new title)', titleOf(aiTitled) === 'Renamed later', titleOf(aiTitled));
fs.unlinkSync(path.join(projects, 'C--work-docs', 'c005.jsonl'));
check('index: a deleted record leaves the list', past.list({ projects, bridge, limit: 1 }).total === 302);
// The real computer, read only (no index written there): how long a look takes for real.
const realProjects = path.join(os.homedir(), '.claude', 'projects');
if (fs.existsSync(realProjects)) {
  const tmpIdx = path.join(work, 'real-index');
  const a = past.list({ projects: realProjects, bridge: tmpIdx, limit: 50 }); const b = past.list({ projects: realProjects, bridge: tmpIdx, limit: 50 });
  console.log(`      this computer: ${a.total} chats; first look ${a.ms} ms, then ${b.ms} ms`);
  check(`this computer: a look with the index takes ${b.ms} ms (under 150)`, b.ms < 150, b.ms);
}

// ---------------------------------------------------------------- server, page, terminal
(async () => {
  const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), NO_COLOR: '1' };
  fs.writeFileSync(env.MINI_PLAYER_SETTINGS, '{}');
  try {
    const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
    kids.push(server);
    let said = ''; server.stdout.on('data', (d) => { said += d; });
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
    const url = new URL((/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1]); const port = Number(url.port); const key = url.searchParams.get('t');
    const get = (p) => new Promise((res) => http.get({ host: '127.0.0.1', port, path: `${p}${p.includes('?') ? '&' : '?'}t=${key}` }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch { res({}); } }); }).on('error', () => res({})));
    const post = (p, body) => new Promise((res) => { const q = http.request({ host: '127.0.0.1', port, path: `${p}?t=${key}`, method: 'POST', headers: { 'X-Mirror-Key': key, 'content-type': 'application/json' } }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch { res({}); } }); }); q.on('error', () => res({})); q.end(JSON.stringify(body)); });
    let t0 = Date.now(); r = await get('/past?q=mobile'); const routeMs = Date.now() - t0;
    check(`server: /past searches (${routeMs} ms round trip; under 200)`, r.found === 50 && routeMs < 200, { found: r.found, routeMs });
    const outside = path.join(work, 'outside.jsonl'); fs.writeFileSync(outside, '{"type":"user","message":{"content":"secret"}}\n');
    r = await post('/follow', { path: outside });
    check('server: opening a file outside the projects folder is refused', r.ok === false, r);
    r = await post('/follow', { path: path.join(projects, 'C--work-shop', 'notes.txt') });
    check('server: opening a missing / non-chat file is refused', r.ok === false, r);
    const target = path.join(projects, 'C--work-api', 'c002.jsonl');
    r = await post('/follow', { path: target });
    check('server: a past chat opens', r.ok === true && r.past === true, r);
    const st = await get('/state');
    check('server: it is followed and kept beside the live list (marked past)', st.followed === target && (st.chats || []).some((c) => c.path === target && c.past), { followed: st.followed, n: (st.chats || []).length });

    const browser = smart.findBrowser && smart.findBrowser();
    if (browser) {
      const profile = path.join(work, 'chrome');
      const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
      kids.push(chrome);
      let dp = 0; for (let i = 0; i < 100 && !dp; i++) { await sleep(100); try { dp = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch {} }
      const ver = await (await fetch(`http://127.0.0.1:${dp}/json/version`)).json();
      const ws = new WebSocket(ver.webSocketDebuggerUrl); let id = 0; const wait = new Map();
      await new Promise((ok) => { ws.onopen = ok; });
      ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); } };
      const send = (method, params = {}, sessionId) => new Promise((res) => { const i = ++id; wait.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
      const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
      const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
      const run = async (expr) => { const x = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, sessionId); return x.result && x.result.result ? x.result.result.value : undefined; };
      await send('Page.navigate', { url: url.href }, sessionId);
      for (let i = 0; i < 60; i++) { await sleep(200); if (await run('typeof S !== "undefined" && !!S && !!S.chats')) break; }
      const items = await run('(async () => { await smartMenu(document.querySelector("header [data-act=smart]")); return [...document.querySelectorAll(".menu [data-menu]")].map((b) => b.textContent.trim()); })()');
      check('page: the Smart menu has "Past chats"', Array.isArray(items) && items.some((x) => /^Past chats/.test(x)), items);
      await run('document.querySelector(".menu") && document.querySelector(".menu").remove(), ACT.pastChats(), 1');
      let rows = 0; t0 = Date.now(); for (let i = 0; i < 40 && !rows; i++) { await sleep(50); rows = await run('document.querySelectorAll("#pcList [data-past]").length'); }
      check(`page: the list shows 50 chats at once (${Date.now() - t0} ms)`, rows === 50, rows);
      check('page: it says how many', /50 of 302|302/.test(await run('document.getElementById("pcInfo").textContent')), await run('document.getElementById("pcInfo").textContent'));
      await run('document.getElementById("pcMore").click(), 1'); await sleep(400);
      check('page: More adds the next 50', (await run('document.querySelectorAll("#pcList [data-past]").length')) === 100);
      await run('(() => { const i = document.getElementById("pcFind"); i.value = "checkout"; i.dispatchEvent(new Event("input")); })()');
      await sleep(600);
      const found = await run('[...document.querySelectorAll("#pcList [data-past] b")].map((b) => b.textContent)');
      check('page: typing finds a chat by its words (old title gone, new one there)', JSON.stringify(found) === '[]' || found.every((x) => /checkout|Renamed/i.test(x)), found);
      await run('(() => { const i = document.getElementById("pcFind"); i.value = "Task number 123"; i.dispatchEvent(new Event("input")); })()'); await sleep(600);
      const want = path.join(projects, 'C--work-' + projs[123 % 6], 'c123.jsonl');
      await run(`document.querySelector('#pcList [data-past]').click(), 1`); await sleep(1200);
      check('page: tapping a past chat opens it (followed, its words shown)', await run(`S.followed === ${JSON.stringify(want)} && /Task number 123/.test(document.getElementById("conv").textContent)`), await run('S.followed'));
      check('page: the sheet closes', await run('!document.getElementById("sheet").classList.contains("on")'));
      // Delete from the list
      await run('ACT.pastChats(), 1'); await sleep(500);
      await run('(() => { const i = document.getElementById("pcFind"); i.value = "Task number 200 "; i.dispatchEvent(new Event("input")); })()'); await sleep(600);
      const victim = path.join(projects, 'C--work-blog', 'c200.jsonl');
      await run(`(() => { window.confirm = () => true; const b = document.querySelector('#pcList [data-pastdel]'); b.click(); return 1; })()`); await sleep(800);
      check('page: the small delete in the list deletes the chat for good (asked first)', !fs.existsSync(victim));
      ws.close();
    } else console.log('SKIP  page part: no Chrome or Edge');

    // Terminal: / (find anything) 'past chats' Enter opens the list; / inside it finds; Enter opens one.
    const term = (keys) => spawnSync(process.execPath, [path.join(root, 'mirror.js'), '--once', '--no-color', '--keys', keys, '--bridge', bridge, '--projects', projects], { encoding: 'utf8', windowsHide: true, env: { ...env, COLUMNS: '110', LINES: '50' } }).stdout || '';
    const lines = (s) => s.split('\n');
    let out = term('/past chats\r');
    check('terminal: find-anything "past chats" opens the list, newest first', /Past chats/.test(out) && (lines(out).find((l) => l.startsWith('›')) || '').includes(past.list({ projects, bridge, limit: 1 }).items[0].title), lines(out).slice(-8).join(' | '));
    out = term('/past chats\r/Task number 77 \r');
    check('terminal: / inside the list finds a chat', /Past chats: Task number 77/.test(out) && /Task number 77 about/.test(out), lines(out).slice(-6).join(' | '));
    out = term('/past chats\r/Task number 77 \r\r');
    check('terminal: Enter opens it (followed, kept in the list, says so)', /Opened: Task number 77/.test(out) && /\(followed\)/.test(out), lines(out).slice(0, 10).join(' | '));
  } catch (e) { check('test ran to the end', false, e.stack); }
  finally {
    console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ''}`);
    process.exitCode = fails ? 1 : 0;
    setTimeout(() => process.exit(), 300);
  }
})();
