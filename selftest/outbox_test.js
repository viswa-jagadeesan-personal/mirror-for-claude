// Messages sent later (outbox.js): when a chat finishes or at a time, one at
// a time, once, only to VS Code chats, cancel; and through the browser
// player. A pretend add-on heartbeat only.   node selftest/outbox_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'outbox-test-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const bridge = path.join(work, 'bridge'); fs.mkdirSync(bridge);
const o = require('../outbox.js');
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); } };
const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(bridge, f), 'utf8')); } catch { return null; } };
const addon = (on) => { const f = path.join(bridge, 'alive.77.json'); if (on) fs.writeFileSync(f, JSON.stringify({ time: Date.now() })); else try { fs.unlinkSync(f); } catch {} };
const chat = (id, state, extra = {}) => ({ id, path: `C:\\p\\${id}.jsonl`, cwd: `C:\\w\\${id}`, title: 'Chat ' + id, entrypoint: 'claude-vscode', state, changed: new Date().toISOString(), ...extra });

(async () => {
  // ---- times
  const ten = new Date(); ten.setHours(10, 0, 0, 0);
  check('time: 14:30 later today', new Date(o.nextTime('14:30', ten.getTime())).getHours() === 14);
  check('time: 02:05 when it is 10:00 = tomorrow', o.nextTime('02:05', ten.getTime()) - ten.getTime() > 15 * 3600000);
  check('time: nonsense = nothing', o.nextTime('25:00') === 0 && o.nextTime('2pm') === 0);
  // ---- adding
  check('refused: empty text', o.add(bridge, { text: ' ', chat: chat('a', 'working'), when: 'finish' }).ok === false);
  check('refused: a terminal chat', /Only VS Code/.test(o.add(bridge, { text: 'x', chat: chat('t', 'working', { entrypoint: 'cli' }), when: 'finish' }).error));
  check('refused: a bad time', /02:05/.test(o.add(bridge, { text: 'x', chat: chat('a', 'working'), when: 'time', time: '7 pm' }).error));
  const a = o.add(bridge, { text: 'Now run the tests', chat: chat('a', 'working'), when: 'finish' });
  check('added: waits for chat a to finish', a.ok && o.waiting(bridge).length === 1 && a.item.cwd === 'C:\\w\\a');
  // ---- when it finishes
  addon(true);
  o.tick(bridge, [chat('a', 'working')]);
  check('not sent while the chat still works', !read('request.json'));
  o.tick(bridge, [chat('a', 'done')]);
  let req = read('request.json');
  check('sent when it finishes: its folder, Enter pressed', req && req.text === 'Now run the tests' && req.cwd === 'C:\\w\\a' && req.submit === true, JSON.stringify(req));
  fs.unlinkSync(path.join(bridge, 'request.json'));
  o.tick(bridge, [chat('a', 'done')]);
  check('sent once', !read('request.json') && o.waiting(bridge).length === 0);
  // ---- at a time
  const t = o.add(bridge, { text: 'Good morning, continue', chat: chat('b', 'waiting'), when: 'time', time: '23:59' });
  check('a timed one waits for its time', t.ok && o.tick(bridge, [chat('b', 'waiting')]).length === 0);
  const items = read('outbox.json'); items.find((i) => i.id === t.item.id).at = new Date(Date.now() - 1000).toISOString(); fs.writeFileSync(path.join(bridge, 'outbox.json'), JSON.stringify(items));
  o.tick(bridge, [chat('b', 'waiting')]);
  check('...and goes out when it is time', (read('request.json') || {}).text === 'Good morning, continue');
  fs.unlinkSync(path.join(bridge, 'request.json'));
  // ---- one at a time; cancel; no add-on
  o.add(bridge, { text: 'one', chat: chat('c', 'done'), when: 'finish' }); o.add(bridge, { text: 'two', chat: chat('d', 'done'), when: 'finish' });
  o.tick(bridge, [chat('c', 'done'), chat('d', 'done')]);
  check('two due at once: one request at a time (the add-on takes one)', (read('request.json') || {}).text === 'one' && o.waiting(bridge).length === 1);
  const left = o.waiting(bridge)[0];
  check('cancel: the waiting one is dropped', o.cancel(bridge, left.id).ok && o.waiting(bridge).length === 0);
  check('cancel twice: a plain error', o.cancel(bridge, left.id).ok === false);
  fs.unlinkSync(path.join(bridge, 'request.json')); addon(false);
  o.add(bridge, { text: 'later', chat: chat('e', 'done'), when: 'finish' });
  o.tick(bridge, [chat('e', 'done')]);
  check('add-on not running: it waits', !read('request.json') && o.waiting(bridge).length === 1);
  addon(true); o.tick(bridge, [chat('e', 'done')]);
  check('add-on back: sent', (read('request.json') || {}).text === 'later');
  // ---- written by the Windows player (smart.ps1 $smartQueue: JavaScriptSerializer, same fields)
  fs.unlinkSync(path.join(bridge, 'request.json'));
  const ps = [...read('outbox.json'), { id: 'abc123def456', text: 'From the window player', chat: 'C:\\p\\f.jsonl', chatId: 'f', cwd: 'C:\\w\\f', title: 'Chat f', when: 'finish', at: '', created: new Date(Date.now() - 5000).toISOString(), state: 'waiting' }];
  fs.writeFileSync(path.join(bridge, 'outbox.json'), JSON.stringify(ps));
  o.tick(bridge, [chat('f', 'done')]);
  check('an item written by the Windows player is sent the same way', (read('request.json') || {}).text === 'From the window player');
  // ---- through the browser player
  fs.unlinkSync(path.join(bridge, 'request.json'));
  const projects = path.join(work, 'p'); fs.mkdirSync(path.join(projects, 'C--w'), { recursive: true });
  fs.writeFileSync(path.join(projects, 'C--w', 'g.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: 'C:\\w\\g', entrypoint: 'claude-vscode', message: { role: 'user', content: 'working on it' } }) + '\n');
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1' } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await new Promise((r) => setTimeout(r, 100));
  try {
    const u = new URL(/MIRROR_WEB_URL (\S+)/.exec(said)[1]); const k = u.searchParams.get('t');
    const post = async (body) => (await fetch(`${u.origin}/outbox?t=${k}`, { method: 'POST', headers: { 'X-Mirror-Key': k }, body: JSON.stringify(body) })).json();
    await fetch(`${u.origin}/state?t=${k}`);
    const r = await post({ text: 'Queued from the page', when: 'time', time: '23:58' });
    const st = await (await fetch(`${u.origin}/state?t=${k}`)).json();
    check('page: queued for the followed chat, listed in the state', r.ok && st.outbox.some((i) => i.text === 'Queued from the page' && i.when === 'time'), JSON.stringify(r));
    const c = await post({ cancel: r.item.id });
    const st2 = await (await fetch(`${u.origin}/state?t=${k}`)).json();
    check('page: cancelled', c.ok && !st2.outbox.some((i) => i.id === r.item.id));
    const page = await (await fetch(`${u.origin}/?t=${k}`)).text();
    check('page: Send later button, waiting list, memory gauge with Compact now', /id="bLater"/.test(page) && /id="outq"/.test(page) && /id="bCtx"/.test(page) && /Compact now/.test(page));
  } catch (e) { check('browser part ran', false, e.stack); }
  server.kill();
  setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 500);
  console.log(`outbox: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
