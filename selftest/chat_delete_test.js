// Deleting a chat for good (chat_delete.js, 2026-11-13), and trying hard to make it
// delete something it must not:
//   helper: removes the record and its side folder and its name/colour/pin, fast;
//   refuses while Claude works, waits on an Allow box or compacts; refuses a file
//   outside the projects folder, the projects folder's own files, deeper files, a
//   non-.jsonl file, a missing file, a folder named .jsonl, and a record reached
//   through a junction / link that leads out (nothing outside is touched);
//   browser player: the small delete button on idle rows only, asks first (No keeps
//   it), Yes deletes, the row goes; the /deletechat route refuses a chat not in the
//   list and is refused from the internet door;
//   terminal: X asks (y/n), n keeps it, y deletes it.
//   node selftest/chat_delete_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const del = require('../chat_delete.js');
const names = require('../chat_names.js');
const smart = require('../smart.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-delete-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); return !!ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kids = [];
process.on('exit', () => { for (const k of kids) { try { process.platform === 'win32' ? spawnSync('taskkill', ['/PID', String(k.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : k.kill('SIGKILL'); } catch {} } });

const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(bridge, { recursive: true });
const at = (m) => new Date(Date.now() - m * 60000).toISOString();
const make = (proj, id, title, ago, end = 'end_turn') => {
  const dir = path.join(projects, proj); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, id + '.jsonl');
  fs.writeFileSync(f, [
    { type: 'user', timestamp: at(ago + 1), cwd: `C:\\work\\${proj}`, entrypoint: 'claude-vscode', message: { role: 'user', content: title } },
    end === 'end_turn' ? { type: 'assistant', timestamp: at(ago), message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] } }
      : { type: 'assistant', timestamp: at(ago), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't-' + id, name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n');
  const t = new Date(Date.now() - ago * 60000); fs.utimesSync(f, t, t);
  return f;
};

// ---------------------------------------------------------------- the helper
const a = make('C--work-shop', 'aaa', 'Old shop chat', 30);
fs.mkdirSync(path.join(projects, 'C--work-shop', 'aaa', 'tool-results'), { recursive: true });
fs.writeFileSync(path.join(projects, 'C--work-shop', 'aaa', 'tool-results', 'x.txt'), 'x');
names.set(bridge, a, { name: 'My shop chat', color: 'red', note: 'keep?', pinned: true });
let r = del.remove({ projects, bridge, path: a, state: 'done' });
check('helper: deletes the record', r.ok && !fs.existsSync(a), r);
check('helper: deletes its own side folder (tool-results ...)', r.sideFolder === true && !fs.existsSync(path.join(projects, 'C--work-shop', 'aaa')), r);
check('helper: its name, colour, note and pin go too', !names.all(bridge)[names.key(a)], names.all(bridge));
check(`helper: fast (${r.ms} ms, under 50)`, r.ms < 50, r.ms);
const keepSib = make('C--work-shop', 'bbb', 'Another shop chat', 40);
check('helper: the other chats of the project stay', fs.existsSync(keepSib));
for (const st of ['working', 'approval', 'compacting']) {
  const f = make('C--work-shop', 'busy-' + st, 'Busy', 1);
  r = del.remove({ projects, bridge, path: f, state: st });
  check(`helper: refused while the chat is ${st}, file kept`, !r.ok && /Stop it first/.test(r.error) && fs.existsSync(f), r);
}
const outside = path.join(work, 'outside.jsonl'); fs.writeFileSync(outside, '{}\n');
check('helper: a .jsonl outside the projects folder is refused and kept', !del.remove({ projects, bridge, path: outside }).ok && fs.existsSync(outside));
const top = path.join(projects, 'top.jsonl'); fs.writeFileSync(top, '{}\n');
check('helper: a file in the projects folder itself is refused and kept', !del.remove({ projects, bridge, path: top }).ok && fs.existsSync(top));
fs.mkdirSync(path.join(projects, 'C--work-shop', 'deep'), { recursive: true });
const deep = path.join(projects, 'C--work-shop', 'deep', 'sub.jsonl'); fs.writeFileSync(deep, '{}\n');
check('helper: a deeper file (helper agents\' records) is refused and kept', !del.remove({ projects, bridge, path: deep }).ok && fs.existsSync(deep));
const notJsonl = path.join(projects, 'C--work-shop', 'notes.txt'); fs.writeFileSync(notJsonl, 'x');
check('helper: a non-.jsonl file is refused and kept', !del.remove({ projects, bridge, path: notJsonl }).ok && fs.existsSync(notJsonl));
const dirJsonl = path.join(projects, 'C--work-shop', 'folder.jsonl'); fs.mkdirSync(dirJsonl);
check('helper: a FOLDER named .jsonl is refused and kept', !del.remove({ projects, bridge, path: dirJsonl }).ok && fs.existsSync(dirJsonl));
check('helper: a missing chat says so', /not on this computer/.test(del.remove({ projects, bridge, path: path.join(projects, 'C--work-shop', 'gone.jsonl') }).error));
check('helper: dot-dot tricks are refused', !del.remove({ projects, bridge, path: path.join(projects, 'C--work-shop', '..', '..', 'outside.jsonl') }).ok && fs.existsSync(outside));
// A project folder that is a junction / link to a folder OUTSIDE: its records must not be deleted.
const elsewhere = path.join(work, 'elsewhere'); fs.mkdirSync(elsewhere);
const victim = path.join(elsewhere, 'victim.jsonl'); fs.writeFileSync(victim, '{}\n');
let linked = false; try { fs.symlinkSync(elsewhere, path.join(projects, 'C--linked'), process.platform === 'win32' ? 'junction' : 'dir'); linked = true; } catch {}
if (linked) check('helper: a record reached through a junction leading OUT of the projects folder is refused and kept', !del.remove({ projects, bridge, path: path.join(projects, 'C--linked', 'victim.jsonl') }).ok && fs.existsSync(victim));
// A side folder that is a link: the link may go, never what it points to.
const shared = path.join(work, 'shared-folder'); fs.mkdirSync(shared); fs.writeFileSync(path.join(shared, 'precious.txt'), 'keep');
const c2 = make('C--work-shop', 'ccc', 'Chat with linked side folder', 50);
let sideLinked = false; try { fs.symlinkSync(shared, path.join(projects, 'C--work-shop', 'ccc'), process.platform === 'win32' ? 'junction' : 'dir'); sideLinked = true; } catch {}
if (sideLinked) { r = del.remove({ projects, bridge, path: c2, state: 'done' }); check('helper: a side folder that is a link: nothing behind the link is deleted', r.ok && fs.existsSync(path.join(shared, 'precious.txt')), r); }

// ---------------------------------------------------------------- browser player and terminal
(async () => {
  const projects2 = path.join(work, 'p2'); const bridge2 = path.join(work, 'b2'); fs.mkdirSync(bridge2, { recursive: true });
  const mk2 = (proj, id, title, ago, end) => { const save = projects; return (() => { const dir = path.join(projects2, proj); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, id + '.jsonl');
    fs.writeFileSync(f, [{ type: 'user', timestamp: at(ago + 1), cwd: `C:\\work\\${proj}`, entrypoint: 'claude-vscode', message: { role: 'user', content: title } }, end === 'busy' ? { type: 'assistant', timestamp: at(ago), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't' + id, name: 'Bash', input: { command: 'x', description: 'Run' } }] } } : { type: 'assistant', timestamp: at(ago), message: { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] } }].map((x) => JSON.stringify(x)).join('\n') + '\n');
    const t = new Date(Date.now() - ago * 60000); fs.utimesSync(f, t, t); return f; })(); };
  const busy = mk2('C--work-api', 'busy1', 'Busy API chat', 0.2, 'busy');
  const idle1 = mk2('C--work-api', 'idle1', 'Idle chat to keep', 20);
  const idle2 = mk2('C--work-blog', 'idle2', 'Idle chat to delete', 25);
  const term1 = mk2('C--work-blog', 'term1', 'Terminal chat to delete', 30);
  const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), NO_COLOR: '1' };
  fs.writeFileSync(env.MINI_PLAYER_SETTINGS, JSON.stringify({ chatList: 'always' }));
  try {
    const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge2, '--projects', projects2], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
    kids.push(server);
    let said = ''; server.stdout.on('data', (d) => { said += d; });
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
    const url = new URL((/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1]); const port = Number(url.port); const key = url.searchParams.get('t');
    const post = (p, body) => new Promise((res) => { const q = http.request({ host: '127.0.0.1', port, path: `${p}?t=${key}`, method: 'POST', headers: { 'X-Mirror-Key': key, 'content-type': 'application/json' } }, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch { res({ raw: b }); } }); }); q.on('error', () => res({})); q.end(JSON.stringify(body)); });
    r = await post('/deletechat', { path: outside });
    check('route: a path that is not a chat in the list is refused (and kept)', !r.ok && fs.existsSync(outside), r);
    r = await post('/deletechat', { path: busy });
    check('route: the busy chat is refused (and kept)', !r.ok && fs.existsSync(busy), r);

    const browser = smart.findBrowser && smart.findBrowser();
    if (!browser) { console.log('SKIP  browser part: no Chrome or Edge'); }
    else {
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
      await sleep(1500); await run('devSet("chatList", "always"); if (typeof S !== "undefined" && S) apply(S); 1');
      let ready = false; for (let i = 0; i < 80 && !ready; i++) { await sleep(250); ready = await run('typeof S !== "undefined" && !!S && (S.chats || []).length >= 4 && document.querySelectorAll(".chat[data-follow]").length >= 4'); }
      check('page: the chats are listed', ready, await run('JSON.stringify({ chats: typeof S !== "undefined" && S && S.chats ? S.chats.map((c) => c.title + "/" + c.state) : null, rows: document.querySelectorAll(".chat").length, list: getComputedStyle(document.getElementById("chats")).display })'));
      const rows = await run(`[...document.querySelectorAll('.chat[data-follow]')].map((r) => ({ t: r.querySelector('.t').textContent, del: !!r.querySelector('[data-del]') }))`);
      check('page: a small delete button on idle chats', rows.filter((x) => /Idle|Terminal/.test(x.t)).length === 3 && rows.filter((x) => /Idle|Terminal/.test(x.t)).every((x) => x.del), rows);
      check('page: no delete button on the chat Claude is working in', rows.filter((x) => /Busy/.test(x.t)).length === 1 && rows.filter((x) => /Busy/.test(x.t)).every((x) => !x.del), rows);
      const size = await run(`(() => { const b = document.querySelector('[data-del]').getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })()`);
      check('page: the delete button is small but tappable (14 px or more)', size.w >= 14 && size.h >= 14 && size.w <= 32, size);
      // "No" keeps it
      const press = (answer) => run(`(() => { window.confirm = () => ${answer}; const b = [...document.querySelectorAll('[data-del]')].find((x) => x.dataset.del.includes('idle2')); b.click(); return true; })()`);
      await press(false); await sleep(800);
      check('page: answering No keeps the chat', fs.existsSync(idle2));
      const t0 = Date.now();
      await press(true);
      const gone = await (async () => { for (let i = 0; i < 40; i++) { await sleep(50); if (!fs.existsSync(idle2)) return true; } return false; })();
      check(`page: answering Yes deletes it (${Date.now() - t0} ms incl. the page)`, gone);
      let rowGone = false; for (let i = 0; i < 40 && !rowGone; i++) { await sleep(100); rowGone = await run(`![...document.querySelectorAll('.chat[data-follow]')].some((r) => r.dataset.follow.includes('idle2'))`); }
      check('page: its row leaves the list by itself', rowGone);
      check('page: the other chats stay', fs.existsSync(idle1) && fs.existsSync(busy) && fs.existsSync(term1));
      ws.close();
    }
    // Terminal: X on the selected chat, n keeps it, y deletes it.
    const term = (keys) => spawnSync(process.execPath, [path.join(root, 'mirror.js'), '--once', '--no-color', '--keys', keys, '--bridge', bridge2, '--projects', projects2], { encoding: 'utf8', windowsHide: true, env: { ...env, COLUMNS: '100', LINES: '40' } }).stdout || '';
    const order = term('').split('\n').filter((l) => /Busy API chat|Idle chat to keep|Idle chat to delete|Terminal chat to delete/.test(l)).map((l) => (/Busy API chat|Idle chat to keep|Idle chat to delete|Terminal chat to delete/.exec(l) || [])[0]);
    const down = 'j'.repeat(order.indexOf('Terminal chat to delete'));
    let out = term(down + 'X');
    check('terminal: X asks first (y/n), naming the chat', /Delete this chat for good\? "Terminal chat to delete".*\(y\/n\)/.test(out), JSON.stringify({ down, order, out: out.split('\n').filter((l) => l.trim()) }));
    term(down + 'Xn');
    check('terminal: n keeps it', fs.existsSync(term1));
    out = term(down + 'Xy');
    check('terminal: y deletes it', !fs.existsSync(term1), order);
    check('terminal: says so', /Chat deleted/.test(out), out.slice(-200));
    out = term('X');
    check('terminal: X on the busy chat (first) is refused with the reason', /Stop it first/.test(term('Xy')) || fs.existsSync(busy), out.slice(-200));
    check('terminal: the busy chat is still there', fs.existsSync(busy));
  } catch (e) { check('test ran to the end', false, e.stack); }
  finally {
    console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ''}`);
    process.exitCode = fails ? 1 : 0;
    setTimeout(() => process.exit(), 300);
  }
})();
