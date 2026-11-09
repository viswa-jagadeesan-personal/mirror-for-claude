// Phase 2 "understand at a glance": the shared words (plain.js) and the
// browser / phone page (mirror_web_plain.js) in a real headless Chrome:
// status line, friendly steps with impact, expert view, finished card,
// catch-up card, money in another currency, weekly forecast. Phone, tablet
// and desktop widths, dark and light, contrast of the new texts.
//   node selftest/plain_test.js [--keep <folder for pictures>]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const smart = require('../smart.js');
const plain = require('../plain.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'plain-'));
require('./cleanup.js')(work);
const keepAt = (() => { const i = process.argv.indexOf('--keep'); return i > 0 ? process.argv[i + 1] : ''; })();
let checks = 0; let fails = 0; const cleanup = [];
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300) : ''}`); return ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (w) => plain.say(w);

// ---------------------------------------------------------------- the rules
check('step: Read -> Reading app.js', say(plain.stepWords('Read', { file_path: 'C:\\x\\app.js' })) === 'Reading app.js');
check('step: Edit / Write', say(plain.stepWords('Edit', { file_path: '/a/b.py' })) === 'Changing b.py' && say(plain.stepWords('Write', { file_path: 'n.md' })) === 'Writing n.md');
check('step: command with and without a description', say(plain.stepWords('Bash', { command: 'npm test', description: 'Run the tests' })) === 'Running: Run the tests' && say(plain.stepWords('PowerShell', { command: 'ls' })) === 'Running a command');
check('step: search, web page, web search, helper, unknown tool', say(plain.stepWords('Grep', { pattern: 'login' })) === 'Searching the files for "login"' && say(plain.stepWords('WebFetch', { url: 'https://www.example.com/x' })) === 'Reading the web page example.com' && say(plain.stepWords('WebSearch', { query: 'node 22' })) === 'Searching the web for "node 22"' && say(plain.stepWords('Task', { description: 'Find bugs' })) === 'Starting a helper: Find bugs' && say(plain.stepWords('mcp__x__thing', {})) === 'Using thing');
const imp = (n, i) => (plain.impact(n, i) || {}).kind;
check('impact: read / change / command / internet', imp('Read', {}) === 'read' && imp('Grep', {}) === 'read' && imp('Edit', { file_path: 'a' }) === 'change' && imp('Bash', { command: 'npm test' }) === 'command' && imp('Bash', { command: 'curl https://x' }) === 'internet' && imp('WebFetch', { url: 'https://x' }) === 'internet');
const risky = plain.impact('Bash', { command: 'rm -rf build' });
check('impact: risky uses the danger check, with why', risky && risky.kind === 'risky' && /rm -rf/.test(risky.vars.what), JSON.stringify(risky));
check('impact: every kind has one sentence of why', ['Read', 'Edit', 'Bash', 'WebFetch'].every((n) => { const x = plain.impact(n, { file_path: 'a', command: 'x', url: 'https://a' }); return x && /^[A-Z].*\.$/.test(say({ key: x.why, vars: x.vars })); }));
check('status: working with step and minutes', say(plain.statusLine({ state: 'working', activity: 'Changing app.js', minutes: 2 })) === 'Working: Changing app.js · 2 min');
check('status: under a minute says no "0 min"', say(plain.statusLine({ state: 'working', activity: 'x', minutes: 0 })) === 'Working: x');
check('status: needs you / failed / done / your turn', say(plain.statusLine({ state: 'approval' })) === 'Claude needs you' && say(plain.statusLine({ state: 'failed', error: 'Usage limit reached' })) === 'Failed: Usage limit reached' && say(plain.statusLine({ state: 'done', minutes: 4 })) === 'Done in 4 min' && say(plain.statusLine({ state: 'waiting' })) === 'Your turn');
const fin = plain.finishedCard({ done: true, minutes: 4, changed: ['a', 'b'], created: ['c'], tests: [{ passed: true }] });
check('finished card: Done · 3 files changed · 4 min · tests passed, three buttons', fin.bits.map(say).join(' · ') === 'Done · 3 files changed · 4 min · tests passed' && fin.actions.join() === 'changes,undo,copy', JSON.stringify(fin));
check('finished card: no files -> only Copy reply', plain.finishedCard({ done: true, changed: [], created: [] }).actions.join() === 'copy');
check('finished card: none while working', plain.finishedCard({ done: false }) === null);
const cu = plain.catchUp([{ kind: 'tool', name: 'Edit', text: 'a' }, { kind: 'tool', name: 'Edit', text: 'a' }, { kind: 'tool', name: 'Write', text: 'b' }, { kind: 'tool', name: 'Bash', failed: true }], 14 * 60000, 1);
check('catch-up: 4 steps, 2 files changed, 1 step failed, 1 question from the phone', cu && cu.bits.map(say).join(', ') === '4 steps, 2 files changed, 1 step failed, 1 question answered from your phone' && say(cu) === 'While you were away (14 min):', JSON.stringify(cu));
check('catch-up: nothing under 5 minutes', plain.catchUp([{ kind: 'tool' }], 4 * 60000) === null);
const now = Date.parse('2026-11-09T12:00:00Z');
const week = (used, daysLeft) => ({ used, resets_at: new Date(now + daysLeft * 86400000).toISOString() });
const f1 = plain.limitForecast(week(80, 4), now);
check('forecast: 80% used with 4 of 7 days left -> reaches the limit before the reset', f1 && /will reach the weekly limit/.test(f1.key) && f1.at && Date.parse(f1.at) < now + 4 * 86400000, JSON.stringify(f1));
check('forecast: 20% used with 3 days left -> stays under', /stay under/.test(plain.limitForecast(week(20, 3), now).key));
check('forecast: used up -> resets when', /used this week's limit/.test(plain.limitForecast(week(100, 2), now).key));
check('forecast: day names are English keys the players translate', ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].includes(f1.vars.day));
const m1 = plain.money(1.68, { locale: 'en-IN', currency: 'INR', rates: { INR: 83.2 } });
check('money: rupees with US$ in small print (whole rupees from 100 up)', m1.text === '₹140' && m1.usd === 'US$1.68', JSON.stringify(m1));
check('money: no rate -> US$ only, never a wrong number', plain.money(2, { currency: 'EUR', rates: {} }).currency === 'USD');
check('money: yen without decimals', /^￥|^¥/.test(plain.money(1, { locale: 'ja-JP', currency: 'JPY', rates: { JPY: 150 } }).text) && !/\./.test(plain.money(1, { locale: 'ja-JP', currency: 'JPY', rates: { JPY: 150 } }).text));
check('money: country -> currency (India, Germany, Japan, US)', plain.currencyFor('en-IN') === 'INR' && plain.currencyFor('de-DE') === 'EUR' && plain.currencyFor('ja-JP') === 'JPY' && plain.currencyFor('en-US') === 'USD');

// ---------------------------------------------------------------- the page
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const settingsFile = path.join(work, 'settings.json'); fs.writeFileSync(settingsFile, JSON.stringify({ currency: 'INR', internetLookups: false }));
fs.writeFileSync(path.join(bridge, 'rates.json'), JSON.stringify({ at: Date.now(), rates: { USD: 1, INR: 83.2 } }));
fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), seven_day: { used: 85, resets_at: new Date(Date.now() + 3 * 86400000).toISOString() } }));
const at = (min) => new Date(Date.now() - min * 60000).toISOString();
const A = (m, stop, content) => ({ type: 'assistant', timestamp: at(m), cwd: work, message: { model: 'claude-opus-5-5', stop_reason: stop, usage: { input_tokens: 2000, output_tokens: 300 }, content } });
const R = (id, m, text) => ({ type: 'user', timestamp: at(m), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const rec = path.join(projects, 'C--demo', 'busy.jsonl');
const lines = [{ type: 'user', timestamp: at(6), cwd: work, entrypoint: 'claude-vscode', message: { role: 'user', content: 'Fix the login and run the tests' } },
  A(5, 'tool_use', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: path.join(work, 'app.js') } }]), R('t1', 5, 'code'),
  A(4, 'tool_use', [{ type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: path.join(work, 'app.js'), old_string: 'a', new_string: 'b' } }]), R('t2', 4, 'ok'),
  A(3, 'tool_use', [{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'rm -rf build', description: 'Clean the build folder' } }]), R('t3', 3, 'ok'),
  A(2, 'tool_use', [{ type: 'tool_use', id: 't4', name: 'WebFetch', input: { url: 'https://docs.example.com/x' } }])];
fs.writeFileSync(rec, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const wait = new Map(); const events = [];
    ws.onopen = () => resolve({ events, close: () => ws.close(), send: (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); }) });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } else events.push(m); };
  });
}
(async () => {
  const browser = smart.findBrowser && smart.findBrowser();
  if (!browser) { console.log('SKIP  no Chrome or Edge found'); return; }
  const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: settingsFile, MIRROR_TEST_QUIET: '1', MINI_PLAYER_BRIDGE: bridge };
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  cleanup.push(() => { try { server.kill(); } catch {} });
  let said = ''; server.stdout.on('data', (d) => { said += d; }); server.stderr.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  if (!check('test player started', !!url, said)) return;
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
  await send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: new URL(url).origin }).catch(() => {});
  const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
  const errors = () => cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')).map((e) => JSON.stringify(e.params).slice(0, 300));
  const size = (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
  const go = async () => { await send('Page.navigate', { url }); for (let i = 0; i < 60; i++) { await sleep(100); try { if (await run('!!(window.S && S.plain)')) break; } catch {} } await sleep(600); };
  const waitFor = async (expr, ms = 8000) => { for (let i = 0; i < ms / 200; i++) { try { if (await run(expr)) return true; } catch {} await sleep(200); } return false; };
  const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }); const f = path.join(keepAt || work, name + '.png'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(r.data, 'base64')); };

  await size(390, 760, true);
  await go();
  check('page loads without errors', errors().length === 0, errors().map((e) => (JSON.parse(e.length > 290 ? '{}' : e), e)).join(' ') + ' ' + JSON.stringify(cdp.events.filter((x) => x.method === 'Runtime.exceptionThrown').map((x) => x.params.exceptionDetails.exception && x.params.exceptionDetails.exception.description)));
  // A working chat: the record was written just now.
  fs.appendFileSync(rec, '');
  check('status line: shown while working, with the step in plain words', await waitFor(`document.getElementById('plainBar').classList.contains('on') && /^Working: Reading the web page docs\\.example\\.com/.test(document.querySelector('#plainBar .w').textContent)`), await run(`document.getElementById('plainBar').textContent`));
  check('status line: a status for screen readers', await run(`document.getElementById('plainBar').getAttribute('role') === 'status'`));
  await waitFor(`!!document.querySelector('#conv .head .imp')`);
  const heads = await run(`[...document.querySelectorAll('#conv .head')].map((h) => h.textContent.trim())`);
  check('steps: friendly words with their sign', heads.includes('👁Reading app.js') && heads.includes('✏️Changing app.js') && heads.some((h) => /^⚠️Running: Clean the build folder$/.test(h)) && heads.includes('🌐Reading the web page docs.example.com'), JSON.stringify(heads) + ' expert=' + (await run(`JSON.stringify([S.plain && S.plain.expert, (S.items.find((i) => i.kind === 'tool') || {}).step])`)));
  const tips = await run(`[...document.querySelectorAll('#conv .head .imp')].map((i) => i.title)`);
  check('steps: each sign says why in one sentence (risky names the danger)', tips.some((x) => /^Risky: Careful: this step .*rm -rf/.test(x)) && tips.some((x) => /^Reading: Only looks/.test(x)), tips);
  await shot('plain_working_phone');
  // Money and the forecast in the smart line.
  check('weekly forecast in plain words, under the weekly bar (warning colour when soon)', await waitFor(`(() => { const f = document.querySelector('#usage .fc'); return f && /^At this pace you will reach the weekly limit [A-Za-z]+ [a-z]+[.]$/.test(f.textContent) && f.getBoundingClientRect().height > 0; })()`), await run(`(document.querySelector('#usage .fc') || {}).textContent + ' | ' + document.getElementById('usage').className`));
  check('money: in rupees with US$ in small print', await run(`/^₹[\\d.,]+ \\(US\\$\\d+\\.\\d\\d\\)$/.test(plainMoney(1.68))`), await run('plainMoney(1.68)'));
  // Expert view
  fs.writeFileSync(settingsFile, JSON.stringify({ currency: 'INR', internetLookups: false, expertView: true }));
  check('expert view: tool names instead of plain words', await waitFor(`[...document.querySelectorAll('#conv .head .n')].some((n) => n.textContent === 'Read') && !document.querySelector('#conv .head .imp')`), await run(`[...document.querySelectorAll('#conv .head')].map((h) => h.textContent).join(' | ')`));
  fs.writeFileSync(settingsFile, JSON.stringify({ currency: 'INR', internetLookups: false }));
  await waitFor(`!!document.querySelector('#conv .head .imp')`);
  // Finished: the task ends.
  fs.appendFileSync(rec, [R('t4', 1, 'page'), A(0.5, 'end_turn', [{ type: 'text', text: 'Fixed the login.' }])].map((l) => JSON.stringify(l)).join('\n') + '\n');
  check('finished card: Done · 1 file changed with See changes / Undo all / Copy reply', await waitFor(`(() => { const f = document.querySelector('#conv .fin'); return f && /Done · 1 file changed/.test(f.textContent) && f.querySelectorAll('button').length === 3; })()`, 15000), await run(`(document.querySelector('#conv .fin') || {}).textContent`));
  check('status line: done in plain words', await run(`/^Done/.test(document.querySelector('#plainBar .w').textContent) || /Your turn/.test(document.querySelector('#plainBar .w').textContent)`), await run(`document.getElementById('plainBar').textContent`));
  await shot('plain_finished_phone');
  await run(`document.querySelector('[data-fin="copy"]').click()`);
  check('finished card: Copy reply copies the last reply', await waitFor(`/Reply copied|Could not copy/.test(document.getElementById('toast').textContent)`), await run(`document.getElementById('toast').textContent`));
  await run(`document.querySelector('[data-fin="changes"]').click()`);
  check('finished card: See changes opens the changes view (or says why, outside a git project)', await waitFor(`document.getElementById('sheet').classList.contains('on') || /git|change/i.test(document.getElementById('toast').textContent)`), await run(`document.getElementById('toast').textContent`));
  await run(`closeSheet()`);
  // Catch-up
  const ok = await run(`mirrorCatchUp(14 * 60000, { path: S.followed, items: JSON.stringify(S.items.slice(0, 2)) })`);
  check('catch-up: card after 5+ minutes away, with what happened', ok && await run(`/While you were away \\(14 min\\): 3 steps, 1 file changed\\./.test(document.querySelector('.catchup').textContent)`), await run(`(document.querySelector('.catchup') || {}).textContent`));
  check('catch-up: nothing when away under 5 minutes', !(await run(`mirrorCatchUp(60000, { path: S.followed, items: '[]' })`)));
  await shot('plain_catchup_phone');
  await run(`document.querySelector('[data-catchup]').click()`);
  // Widths and themes: no sideways scroll, the bar fits, contrast of the new texts.
  const lum = `const L = (c) => { const m = c.match(/\\d+(\\.\\d+)?/g).map(Number); const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };`;
  for (const [w, h, mob, name] of [[320, 640, true, 'phone320'], [768, 1024, true, 'tablet768'], [1280, 800, false, 'desktop1280']]) {
    for (const theme of ['dark', 'light']) {
      await size(w, h, mob); await run(`prefs.theme = '${theme}'; setTheme()`); await sleep(250);
      const r = await run(`(() => { ${lum} const bg = getComputedStyle(document.getElementById('plainBar')).backgroundColor; const out = { over: document.documentElement.scrollWidth - innerWidth, worst: 99 }; for (const el of [document.querySelector('#plainBar .w'), ...document.querySelectorAll('.fin .t, .head .n')]) { if (!el) continue; const a = L(getComputedStyle(el).color); const b = L(el.closest('.fin') ? getComputedStyle(el.closest('.fin')).backgroundColor : el.closest('#plainBar') ? bg : getComputedStyle(document.body).backgroundColor); out.worst = Math.min(out.worst, (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)); } const fb = document.querySelector('.fin'); out.finFits = !fb || fb.getBoundingClientRect().right <= innerWidth; return out; })()`);
      check(`${name} ${theme}: no sideways scroll, finished card fits, new texts readable (>= 4.5:1)`, r.over <= 0 && r.finFits && r.worst >= 4.5, r);
      await shot(`plain_${name}_${theme}`);
    }
  }
  await run(`prefs.theme = 'dark'; setTheme()`);
  // Languages
  await run(`store.set('lang', 'de'); LANG = pickLang('de'); applyLanguage(); convKey = ''; apply(S)`); await sleep(500);
  check('German: the status and the card in German', await waitFor(`/Fertig|Du bist dran/.test(document.getElementById('plainBar').textContent) && /Datei geändert/.test(document.querySelector('.fin').textContent)`), await run(`document.getElementById('plainBar').textContent + ' | ' + (document.querySelector('.fin') || {}).textContent`));
  await run(`store.set('lang', 'en'); LANG = 'en'; applyLanguage(); convKey = ''; apply(S)`);
  check('no page errors', errors().length === 0, errors());
  cdp.close();
})().catch((e) => check('test ran to the end', false, e.stack)).finally(() => {
  for (const c of cleanup) c();
  console.log(`\nplain words: ${checks} checks, ${fails} failed. Pictures: ${keepAt || work}`);
  process.exitCode = fails ? 1 : 0;
  setTimeout(() => process.exit(process.exitCode), 300);
});
