// Tests of auto-continue after a usage limit (autocontinue.js) with made-up
// chats, a pretend add-on heartbeat and its own settings file: nothing is
// sent to a real VS Code.   node selftest/autocontinue_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-test-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const bridge = path.join(work, 'bridge'); fs.mkdirSync(path.join(bridge, 'failed'), { recursive: true });
const settings = path.join(work, 'settings.json');
process.env.MINI_PLAYER_SETTINGS = settings;
process.env.MINI_PLAYER_AUTO_AFTER_MS = '200';
const auto = require('../autocontinue.js');
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(bridge, f), 'utf8')); } catch { return null; } };
const set = (o) => fs.writeFileSync(settings, JSON.stringify(o));
const fail = (id, error = 'rate_limit', details = '', ago = 0) => fs.writeFileSync(path.join(bridge, 'failed', `${id}.json`), JSON.stringify({ session: id, error, words: 'Usage limit reached', details, time: new Date(Date.now() - ago).toISOString() }));
const limitsAt = (ms, used = 100) => fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), five_hour: { used, resets_at: new Date(Date.now() + ms).toISOString() }, seven_day: { used: 40, resets_at: new Date(Date.now() + 5 * 86400000).toISOString() } }));
const addon = (on) => { const f = path.join(bridge, 'alive.4242.json'); if (on) fs.writeFileSync(f, JSON.stringify({ time: Date.now() })); else try { fs.unlinkSync(f); } catch {} };
const chat = (id, state = 'failed', entrypoint = 'claude-vscode') => ({ id, state, entrypoint, cwd: 'C:\\demo\\' + id, title: 'Chat ' + id });
const clear = () => { for (const f of ['autocontinue.json', 'request.json']) try { fs.unlinkSync(path.join(bridge, f)); } catch {} };

(async () => {
  // ---- reading "resets 3pm" from the error's words
  const base = new Date('2026-11-07T10:00:00').getTime();
  const h = (t) => new Date(t).getHours() + ':' + String(new Date(t).getMinutes()).padStart(2, '0');
  check('words: "resets 3pm" = 15:00 today', h(auto.parseReset('5-hour limit reached ∙ resets 3pm', base)) === '15:00');
  check('words: "resets at 15:30" = 15:30', h(auto.parseReset('resets at 15:30', base)) === '15:30');
  check('words: "resets 9am" when it is 10:00 = tomorrow 9:00', auto.parseReset('resets 9am', base) - base > 22 * 3600000);
  check('words: "resets 12am" = midnight', h(auto.parseReset('resets 12am', base)) === '0:00');
  check('words: no time = nothing', auto.parseReset('limit reached', base) === 0 && auto.parseReset('resets 25:00', base) === 0);

  // ---- setting off (the default): planned, never sent
  set({}); clear(); addon(true); limitsAt(100); fail('a');
  let did = auto.tick(bridge, [chat('a')]);
  let plan = read('autocontinue.json');
  check('off: a usage-limit stop is planned with the reset time from the full window', plan && plan.a && plan.a.state === 'planned' && Math.abs(Date.parse(plan.a.resetAt) - Date.now() - 100) < 1500, JSON.stringify(plan));
  await sleep(500);
  auto.tick(bridge, [chat('a')]);
  check('off: nothing is sent', !read('request.json'));
  check('off: the chat list does not promise anything', auto.planFor(bridge, 'a') === '');

  // ---- setting on: sent once, after the reset
  set({ autoContinue: true }); clear(); limitsAt(400); fail('b');
  auto.tick(bridge, [chat('b')]);
  check('on: the chat list says when it continues', /^continues by itself at /.test(auto.planFor(bridge, 'b')), auto.planFor(bridge, 'b'));
  auto.tick(bridge, [chat('b')]);
  check('on: nothing before the reset (+ the wait)', !read('request.json'));
  await sleep(700);
  did = auto.tick(bridge, [chat('b')]);
  let req = read('request.json');
  check('on: after the reset it sends "continue" to that chat\'s folder, pressing Enter', req && req.text === 'continue' && req.submit === true && req.cwd === 'C:\\demo\\b' && /^auto-/.test(req.id), JSON.stringify(req));
  const firstId = req && req.id;
  auto.tick(bridge, [chat('b')]); auto.tick(bridge, [chat('b')]);
  check('on: sent only once', read('request.json').id === firstId && read('autocontinue.json').b.state === 'sent');
  // Two players at the same time: the second sees the mark and sends nothing.
  clear(); fail('race'); limitsAt(100);
  auto.tick(bridge, [chat('race')]); await sleep(400);
  const r1 = auto.tick(bridge, [chat('race')]); const r2 = auto.tick(bridge, [chat('race')]);
  check('two players ticking together send it once', r1.filter((x) => x.sent).length + r2.filter((x) => x.sent).length === 1);
  // Own text.
  set({ autoContinue: true, autoContinueText: 'Please go on where you stopped' }); clear(); fail('c'); limitsAt(100);
  auto.tick(bridge, [chat('c')]); await sleep(400); auto.tick(bridge, [chat('c')]);
  check('on: the setting autoContinueText is sent instead', (read('request.json') || {}).text === 'Please go on where you stopped');
  set({ autoContinue: true });

  // ---- when it must not send
  clear(); fail('d'); limitsAt(100);
  auto.tick(bridge, [chat('d')]); await sleep(400);
  auto.tick(bridge, [chat('d', 'working')]);
  check('you continued yourself: nothing sent, plan done', !read('request.json') && read('autocontinue.json').d.state === 'done');
  clear(); fail('e'); limitsAt(100);
  auto.tick(bridge, [chat('e', 'failed', 'cli')]); await sleep(400); auto.tick(bridge, [chat('e', 'failed', 'cli')]);
  check('a terminal chat: not sent (only VS Code chats), says why', !read('request.json') && /only VS Code/.test(read('autocontinue.json').e.why));
  clear(); fail('f'); limitsAt(100); addon(false);
  auto.tick(bridge, [chat('f')]); await sleep(400); auto.tick(bridge, [chat('f')]);
  check('add-on not running: waits (no request, still planned)', !read('request.json') && read('autocontinue.json').f.state === 'planned');
  addon(true); auto.tick(bridge, [chat('f')]);
  check('add-on back: sent then', (read('request.json') || {}).cwd === 'C:\\demo\\f');
  clear(); fail('g', 'overloaded');
  auto.tick(bridge, [chat('g')]);
  check('other errors (overloaded): no plan', !(read('autocontinue.json') || {}).g);
  clear(); fs.unlinkSync(path.join(bridge, 'limits.json')); fail('h', 'rate_limit', '5-hour limit reached - resets 3pm');
  auto.tick(bridge, [chat('h')]);
  plan = read('autocontinue.json').h;
  check('no numbers: the reset time is read from the error words', plan.state === 'planned' && new Date(plan.resetAt).getHours() === 15, JSON.stringify(plan));
  clear(); fail('i', 'rate_limit', 'limit reached');
  auto.tick(bridge, [chat('i')]);
  check('no reset time at all: gives up, sends nothing', read('autocontinue.json').i.state === 'gave-up' && !read('request.json'));
  limitsAt(100, 50); clear(); fail('j');
  auto.tick(bridge, [chat('j')]);
  check('a window that is not full does not set the time', read('autocontinue.json').j.state === 'gave-up');
  check('codex chats are left alone', auto.tick(bridge, [{ ...chat('k'), agent: 'codex' }]).length === 0);

  // ---- the scanner shows the plan on the chat
  const projects = path.join(work, 'projects'); fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true });
  fs.writeFileSync(path.join(projects, 'C--demo', 'm.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date(Date.now() - 60000).toISOString(), cwd: 'C:\\demo', entrypoint: 'claude-vscode', message: { role: 'user', content: 'Go' } }) + '\n');
  clear(); limitsAt(3600000); fail('m');
  auto.tick(bridge, [chat('m')]);
  const out = JSON.parse(spawnSync(process.execPath, [path.join(__dirname, '..', 'sessions_scan.js'), '--once', '--projects', projects, '--bridge', bridge], { encoding: 'utf8', env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1' } }).stdout).chats;
  const m = out.find((x) => x.id === 'm');
  check('scanner: "Usage limit reached - continues by itself at ..."', m && m.state === 'failed' && /Usage limit reached - continues by itself at /.test(m.activity), m && m.activity);

  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  console.log(`auto-continue: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
