// Tests of limits.js (the weekly usage numbers) with a pretend usage server
// and a pretend login: nothing here talks to Claude's servers or reads the
// real login.   node selftest/limits_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'limits-test-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const bridge = path.join(work, 'bridge'); fs.mkdirSync(bridge);
const cred = path.join(work, 'credentials.json');
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + detail : ''}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const later = (h) => new Date(Date.now() + h * 3600000).toISOString();

let answer = { status: 200, body: { five_hour: { utilization: 41.6, resets_at: later(2) }, seven_day: { utilization: 93.0, resets_at: later(30) }, extra: 'ignored' } };
let calls = []; let delay = 0;
const server = http.createServer((req, res) => {
  calls.push({ url: req.url, auth: req.headers.authorization, beta: req.headers['anthropic-beta'] });
  setTimeout(() => { res.writeHead(answer.status, { 'Content-Type': 'application/json' }); res.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body)); }, delay);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.MINI_PLAYER_LIMITS_URL = `http://127.0.0.1:${server.address().port}/api/oauth/usage`;
  process.env.MINI_PLAYER_CREDENTIALS = cred;
  const limits = require('../limits.js');
  const reset = () => { for (const f of ['limits.json', 'limits_try.txt']) { try { fs.unlinkSync(path.join(bridge, f)); } catch {} } calls = []; };
  const login = (o) => fs.writeFileSync(cred, JSON.stringify({ claudeAiOauth: { accessToken: 'secret-token-123', expiresAt: Date.now() + 3600000, ...o } }));

  // ---- shape: whole numbers 0..100, nulls kept
  const s = limits.shape({ five_hour: null, seven_day: { utilization: 92.6, resets_at: 'x' } });
  check('shape: rounds 92.6 to 93', s.seven_day.used === 93 && s.seven_day.resets_at === 'x', JSON.stringify(s));
  check('shape: no 5-hour window stays null', s.five_hour === null);
  check('shape: above 100 / below 0 are kept inside 0..100', limits.shape({ seven_day: { utilization: 130 } }).seven_day.used === 100 && limits.shape({ seven_day: { utilization: -4 } }).seven_day.used === 0);
  check('shape: a missing number is no window', limits.shape({ seven_day: { utilization: null } }).seven_day === null && limits.shape({}).seven_day === null);

  // ---- asks, writes, sends the login only in the header
  reset(); login();
  let ok = await limits.tick(bridge);
  let d = readJson(path.join(bridge, 'limits.json'));
  check('tick: asks the usage address once', ok === true && calls.length === 1 && calls[0].url === '/api/oauth/usage', JSON.stringify(calls));
  check('tick: sends the login as a Bearer header with the OAuth beta', calls[0] && calls[0].auth === 'Bearer secret-token-123' && calls[0].beta === 'oauth-2025-04-20');
  check('tick: writes 93% and 42%', d && d.seven_day.used === 93 && d.five_hour.used === 42, JSON.stringify(d));
  check('tick: notes the weekly number at the start of the day (daily cap)', d && d.day && d.day.used0 === 93 && /^\d{4}-\d\d-\d\d$/.test(d.day.date), JSON.stringify(d && d.day));
  check('tick: the login is never written to the bridge', !fs.readdirSync(bridge).some((f) => fs.readFileSync(path.join(bridge, f), 'utf8').includes('secret-token')));
  check('read: shows it', limits.read(bridge) && limits.read(bridge).seven_day.used === 93);

  // ---- at most every 5 minutes, shared by all players
  calls = [];
  ok = await limits.tick(bridge);
  check('tick: does not ask again within 5 minutes', ok === false && calls.length === 0);
  fs.writeFileSync(path.join(bridge, 'limits_try.txt'), `${new Date(Date.now() - 6 * 60000).toISOString()} ok`);
  ok = await limits.tick(bridge);
  check('tick: asks again after 5 minutes', ok === true && calls.length === 1);
  // A limit that has just reset: ask again at once (after 20 s), not in 5 min.
  calls = [];
  const dd = readJson(path.join(bridge, 'limits.json')); dd.seven_day.resets_at = new Date(Date.now() - 1000).toISOString();
  fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify(dd));
  check('read: a reset limit is not shown with its old number', limits.read(bridge) === null || limits.read(bridge).seven_day === null);
  fs.writeFileSync(path.join(bridge, 'limits_try.txt'), `${new Date(Date.now() - 30000).toISOString()} ok`);
  ok = await limits.tick(bridge);
  check('tick: asks again soon after a limit reset', ok === true && calls.length === 1);
  calls = [];
  fs.writeFileSync(path.join(bridge, 'limits_try.txt'), `${new Date(Date.now() - 5000).toISOString()} ok`);
  dd.seven_day.resets_at = new Date(Date.now() - 1000).toISOString(); fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify(dd));
  ok = await limits.tick(bridge);
  check('tick: but never twice within 20 s (two players at once)', ok === false && calls.length === 0);

  // ---- failures: no login, expired login, errors, slow server, junk
  reset(); try { fs.unlinkSync(cred); } catch {}
  ok = await limits.tick(bridge);
  check('no login: does not ask, no file, marks the failure', ok === false && calls.length === 0 && !fs.existsSync(path.join(bridge, 'limits.json')) && /fail no login/.test(fs.readFileSync(path.join(bridge, 'limits_try.txt'), 'utf8')));
  check('no login: read() gives nothing (no bar)', limits.read(bridge) === null);
  reset(); login({ expiresAt: Date.now() - 1000 });
  ok = await limits.tick(bridge);
  check('expired login: does not ask with it', ok === false && calls.length === 0);
  reset(); login(); answer = { status: 401, body: { error: 'x' } };
  ok = await limits.tick(bridge);
  check('server says 401: no file, failure noted', ok === false && !fs.existsSync(path.join(bridge, 'limits.json')) && /fail HTTP 401/.test(fs.readFileSync(path.join(bridge, 'limits_try.txt'), 'utf8')));
  calls = [];
  fs.writeFileSync(path.join(bridge, 'limits_try.txt'), `${new Date(Date.now() - 6 * 60000).toISOString()} fail HTTP 401`);
  ok = await limits.tick(bridge);
  check('after a failure: waits 15 minutes, not 5', ok === false && calls.length === 0);
  // No internet (2026-11-13): the request never reached the server, so again after a minute.
  {
    const keepUrl = process.env.MINI_PLAYER_LIMITS_URL;
    const net = require('net'); const closed = await new Promise((r) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
    delete require.cache[require.resolve('../limits.js')];
    process.env.MINI_PLAYER_LIMITS_URL = `http://127.0.0.1:${closed}/api/oauth/usage`;
    const off = require('../limits.js');
    reset(); login();
    ok = await off.tick(bridge);
    const tryTxt = fs.readFileSync(path.join(bridge, 'limits_try.txt'), 'utf8');
    check('no internet: the failure is marked "offline"', ok === false && /fail offline/.test(tryTxt), tryTxt);
    fs.writeFileSync(path.join(bridge, 'limits_try.txt'), `${new Date(Date.now() - 70000).toISOString()} fail offline connect ECONNREFUSED`);
    check('no internet: asked again after a minute (not 15)', require('../limits.js') === off && (await (async () => { process.env.MINI_PLAYER_LIMITS_URL = keepUrl; delete require.cache[require.resolve('../limits.js')]; const back = require('../limits.js'); calls = []; await back.tick(bridge); return calls.length === 1; })()), fs.readFileSync(path.join(bridge, 'limits_try.txt'), 'utf8'));
    fs.writeFileSync(path.join(bridge, 'limits_try.txt'), `${new Date(Date.now() - 70000).toISOString()} fail HTTP 429`);
    calls = []; ok = await require('../limits.js').tick(bridge);
    check('the server said no: still waits 15 minutes', ok === false && calls.length === 0);
    if (keepUrl === undefined) delete process.env.MINI_PLAYER_LIMITS_URL; else process.env.MINI_PLAYER_LIMITS_URL = keepUrl;
  }
  answer = { status: 200, body: 'not json' };
  fs.writeFileSync(path.join(bridge, 'limits_try.txt'), `${new Date(Date.now() - 16 * 60000).toISOString()} fail x`);
  ok = await limits.tick(bridge);
  check('junk answer: no file, no crash', ok === false && !fs.existsSync(path.join(bridge, 'limits.json')));
  // A good file stays when a later ask fails.
  answer = { status: 200, body: { seven_day: { utilization: 50, resets_at: later(10) } } };
  reset(); await limits.tick(bridge);
  answer = { status: 500, body: '' };
  fs.writeFileSync(path.join(bridge, 'limits_try.txt'), `${new Date(Date.now() - 6 * 60000).toISOString()} ok`);
  await limits.tick(bridge);
  check('a failed ask keeps the last good numbers', limits.read(bridge) && limits.read(bridge).seven_day.used === 50);
  // Too old to show.
  const old = readJson(path.join(bridge, 'limits.json')); old.time = new Date(Date.now() - 7 * 3600000).toISOString();
  fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify(old));
  check('numbers older than 6 hours are not shown', limits.read(bridge) === null);
  // Slow server: gives up after 10 s without hanging the player.
  reset(); answer = { status: 200, body: { seven_day: { utilization: 10 } } }; delay = 12000;
  const t0 = Date.now(); ok = await limits.tick(bridge);
  check('a server that does not answer is given up after about 10 s', ok === false && Date.now() - t0 < 11500 && Date.now() - t0 > 9000, `${Date.now() - t0} ms`);
  delay = 0;
  // Damaged files around it.
  fs.writeFileSync(path.join(bridge, 'limits.json'), '{broken');
  check('a damaged limits.json reads as nothing', limits.read(bridge) === null);
  fs.writeFileSync(cred, '{broken');
  reset(); ok = await limits.tick(bridge);
  check('a damaged login file: no ask, no crash', ok === false && calls.length === 0);

  // ---- the three players ask through tick(); the test copies must not
  const scan = fs.readFileSync(path.join(__dirname, '..', 'sessions_scan.js'), 'utf8');
  const web = fs.readFileSync(path.join(__dirname, '..', 'mirror_web.js'), 'utf8');
  const term = fs.readFileSync(path.join(__dirname, '..', 'mirror.js'), 'utf8');
  check('scanner, browser and terminal players ask through limits.tick, all switched off by MINI_PLAYER_NO_LIMITS', [scan, web, term].every((t) => /limits\.tick\(bridge\)/.test(t) && /MINI_PLAYER_NO_LIMITS/.test(t)));
  check('resetText: "today hh:mm" for today', /^today /.test(limits.resetText(new Date(Date.now() + 60000).toISOString())) || new Date(Date.now() + 60000).getDate() !== new Date().getDate());

  server.close();
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  console.log(`limits: ${checks} checks, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
