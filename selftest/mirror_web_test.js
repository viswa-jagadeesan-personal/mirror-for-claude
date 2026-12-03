// Tests of the window player for any system (mirror_web.js + mirror_web.html):
// the server, its guards, the real permission and question hooks answered
// through it, sending through a pretend add-on, one copy at a time, stopping
// when the window closes, and the page itself drawn by a headless browser.
// (The page is read over DevTools after its first-draw mark; Node 22+ for that,
// older Node falls back to --dump-dom.) Plain Node 18+.   node selftest/mirror_web_test.js [--show-pass] [--shot <png>]
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-web-test-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, '-Users-anna-site'), { recursive: true });
fs.mkdirSync(bridge, { recursive: true });
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}   -> ${String(detail).slice(0, 400)}`); } else if (args.includes('--show-pass')) console.log(`PASS  ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const at = (min) => new Date(Date.now() - min * 60000).toISOString();

// A chat with a message, a finished step (with output), a failed step, a reply
// with Markdown, and text that must never become HTML.
const evil = '<img src=x onerror="window.__pwned=1">';
const record = path.join(projects, '-Users-anna-site', 'chat-one.jsonl');
const lines = [
  { type: 'user', timestamp: at(5), cwd: '/Users/anna/site', message: { role: 'user', content: `Build the page ${evil}` } },
  { type: 'assistant', timestamp: at(4), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build', description: 'Build the site' } }] } },
  { type: 'user', timestamp: at(4), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'built in 2.1s\nall good' }] } },
  { type: 'assistant', timestamp: at(3), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: '/Users/anna/site/missing.ts' } }] } },
  { type: 'user', timestamp: at(3), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't2', content: 'File does not exist', is_error: true }] } },
  { type: 'assistant', timestamp: at(2), message: { model: 'claude-opus-5-5', usage: { input_tokens: 1200, output_tokens: 300 }, stop_reason: 'end_turn', content: [{ type: 'text', text: `Done. The **build** passed.\n\n\`\`\`js\nconst a = 1;\n\`\`\`\n\n${evil}` }] } },
];
fs.writeFileSync(record, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

function start(extra) {
  const child = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--bridge', bridge, '--projects', projects, ...(extra || [])], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, MIRROR_DOWNLOADS: path.join(work, 'downloads'), MIRROR_SEARCH_INDEX: path.join(work, 'index'), MINI_PLAYER_SETTINGS: path.join(work, 'settings.json') } });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; const m = /MIRROR_WEB_URL (\S+)/.exec(out); if (m) resolve({ child, url: m[1] }); });
    child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => reject(new Error(`exited ${code}: ${out}`)));
    setTimeout(() => reject(new Error(`no address in 8 s: ${out}`)), 8000);
  });
}
function request(url, opts) {
  opts = opts || {};
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: opts.method || 'GET', headers: opts.headers || {} }, (res) => {
      let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body, json: (() => { try { return JSON.parse(body); } catch { return null; } })() }));
    });
    req.on('error', (e) => resolve({ status: 0, body: e.message }));
    if (opts.body) req.write(opts.body);
    req.end();
  });
}
async function main() {
  const { child, url } = await start(['--linger-ms', '1500']);
  const base = url.split('?')[0].replace(/\/$/, '');
  const key = new URL(url).searchParams.get('t');
  const post = (p, body, noHeader) => request(`${base}${p}?t=${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(noHeader ? {} : { 'X-Mirror-Key': key }) }, body: JSON.stringify(body) });

  // ---- guards
  check('web: listens on 127.0.0.1 only', new URL(url).hostname === '127.0.0.1', url);
  check('web: key is long', key && key.length >= 32, key);
  let r = await request(`${base}/`);
  check('web: no key -> refused', r.status === 403, r.status);
  r = await request(`${base}/?t=wrong`);
  check('web: wrong key -> refused', r.status === 403, r.status);
  r = await request(url, { headers: { Host: 'evil.example:80' } });
  check('web: another host name -> refused (DNS rebinding)', r.status === 403, r.status);
  r = await request(url);
  check('web: the page loads with the key', r.status === 200 && /Mirror for Claude/.test(r.body), r.status);
  check('web: page sent with a content security policy', /default-src 'self'/.test(r.headers['content-security-policy'] || ''), JSON.stringify(r.headers));
  r = await post('/follow', { path: '' }, true);
  check('web: POST without its own header -> refused', r.status === 403, r.status);

  // ---- state
  r = await request(`${base}/state?t=${key}`);
  const st = r.json || {};
  check('web: state lists the chat', st.chats && st.chats.length === 1 && st.chats[0].project === 'site', r.body);
  check('web: follows the newest chat by itself', st.followed === record, st.followed);
  const kinds = (st.items || []).map((i) => i.kind).join(',');
  check('web: steps in order (user, tool, tool, claude)', kinds === 'user,tool,tool,claude', kinds);
  const bash = (st.items || []).find((i) => i.name === 'Bash');
  check('web: a step carries its command and output', bash && bash.input === 'npm run build' && /built in 2\.1s/.test(bash.output) && bash.done && !bash.failed, JSON.stringify(bash));
  const read = (st.items || []).find((i) => i.name === 'Read');
  check('web: a failed step is marked failed', read && read.failed, JSON.stringify(read));
  check('web: no add-on -> sending is off', st.canSend === false);

  // ---- the window connects (events): it counts as an open player only then
  try { fs.unlinkSync(path.join(bridge, 'player_alive.txt')); } catch {}
  await sleep(1300);
  check('web: not an open player while no window is connected', !fs.existsSync(path.join(bridge, 'player_alive.txt')));
  const events = []; let stream = null;
  await new Promise((resolve) => {
    const u = new URL(`${base}/events?t=${key}`);
    stream = http.get({ host: u.hostname, port: u.port, path: u.pathname + u.search }, (res) => {
      res.setEncoding('utf8'); let buf = '';
      res.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const block = buf.slice(0, i); buf = buf.slice(i + 2); const m = /^data: (.*)$/m.exec(block); if (m) events.push(JSON.parse(m[1])); } });
      resolve();
    });
  });
  await sleep(1300);
  check('web: the window gets the state as an event', events.length >= 1 && events[0].chats.length === 1, events.length);
  check('web: an open window counts as an open player for the hooks', fs.existsSync(path.join(bridge, 'player_alive.txt')));

  // ---- permission request, answered in the window, through the REAL hook
  const hookEnv = { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MINI_PLAYER_WAIT_MS: '20000' };
  const runHook = (file, input) => new Promise((resolve) => {
    const h = spawn(process.execPath, [path.join(root, file)], { env: hookEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; h.stdout.on('data', (d) => { out += d; }); h.on('exit', () => resolve(out));
    h.stdin.end(JSON.stringify(input));
  });
  const waitFor = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(80); } return null; };
  let hook = runHook('permission_hook.js', { tool_name: 'Bash', tool_input: { command: 'rm -rf build', description: 'Delete the build folder' }, session_id: 'chat-one', cwd: '/Users/anna/site', permission_suggestions: [{ type: 'addRules' }], hook_event_name: 'PermissionRequest' });
  const seen = await waitFor(() => { const e = events[events.length - 1]; return e && e.permission ? e.permission : null; }, 5000);
  check('web: the request reaches the window', seen && seen.words === 'Delete the build folder' && seen.input.command === 'rm -rf build' && seen.canAlways, JSON.stringify(seen));
  check('web: a risky step carries its reason (red box)', seen && seen.danger && /rm -rf/.test(seen.danger[0]), JSON.stringify(seen && seen.danger));
  check('web: the chat shows Approval', events[events.length - 1].chats[0].state === 'approval', events[events.length - 1].chats[0].state);
  r = await post('/permission', { action: 'allow' });
  check('web: Allow accepted', r.json && r.json.ok, r.body);
  let out = await hook;
  check('web: the hook tells Claude "allow"', /"behavior":"allow"/.test(out), out);
  hook = runHook('permission_hook.js', { tool_name: 'Write', tool_input: { file_path: '/x/y.txt' }, session_id: 'chat-one', hook_event_name: 'PermissionRequest' });
  await waitFor(() => readJson(path.join(bridge, 'permission.json')), 5000);
  r = await post('/permission', { action: 'deny' });
  out = await hook;
  check('web: Deny -> the hook tells Claude "deny"', /"behavior":"deny"/.test(out), out);
  hook = runHook('permission_hook.js', { tool_name: 'Bash', tool_input: { command: 'ls' }, session_id: 'chat-one', permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash' }] }], hook_event_name: 'PermissionRequest' });
  await waitFor(() => readJson(path.join(bridge, 'permission.json')), 5000);
  r = await post('/permission', { action: 'always' });
  out = await hook;
  check('web: Always allow -> the rule goes back to Claude', /updatedPermissions/.test(out), out);
  r = await post('/permission', { action: 'allow' });
  check('web: answering with nothing waiting says so', r.json && !r.json.ok && /no request/.test(r.json.error), r.body);

  // ---- question, answered in the window, through the REAL hook
  const questions = [{ question: 'Which database?', header: 'Database', options: [{ label: 'Postgres', description: 'SQL' }, { label: 'Mongo', description: 'docs' }] }, { question: 'Which host?', header: 'Host', multiSelect: true, options: [{ label: 'AWS' }, { label: 'Fly' }] }];
  hook = runHook('question_hook.js', { tool_name: 'AskUserQuestion', tool_use_id: 'q-1', session_id: 'chat-one', tool_input: { questions }, hook_event_name: 'PermissionRequest' });
  const q = await waitFor(() => { const e = events[events.length - 1]; return e && e.question ? e.question : null; }, 5000);
  check('web: the question reaches the window with both parts', q && q.questions.length === 2 && q.questions[1].multiSelect, JSON.stringify(q));
  r = await post('/question', { answers: {} });
  check('web: an empty answer is refused', r.json && !r.json.ok, r.body);
  r = await post('/question', { answers: { 'Which database?': 'Postgres', 'Which host?': 'AWS, Fly' } });
  out = await hook;
  check('web: answers go back to Claude', /"Which database\?":"Postgres"/.test(out) && /"Which host\?":"AWS, Fly"/.test(out), out);
  hook = runHook('question_hook.js', { tool_name: 'AskUserQuestion', tool_use_id: 'q-2', session_id: 'chat-one', tool_input: { questions }, hook_event_name: 'PermissionRequest' });
  await waitFor(() => readJson(path.join(bridge, 'question.json')), 5000);
  r = await post('/question', { cancel: true });
  out = await hook;
  check('web: Cancel -> the hook tells Claude it was cancelled', /"behavior":"deny"/.test(out) && /cancelled/.test(out), out);

  // ---- smart parts: model, info line, menu actions
  let sm = (await request(`${base}/state?t=${key}`)).json;
  check('web: the model is shown in plain words', sm.meta && sm.meta.model === 'Opus 5.5', JSON.stringify(sm.meta));
  await sleep(4500);
  sm = (await request(`${base}/state?t=${key}`)).json;
  check('web: smart info (cost, memory) is filled in the background', sm.smart && typeof sm.smart.chatCost === 'number' && sm.smart.context, JSON.stringify(sm.smart));
  r = await post('/smart', { action: 'handoff' });
  check('web: hand-off note', r.json && r.json.ok && /^Project: /.test(r.json.text) && /Key files/.test(r.json.text), r.body);
  r = await post('/smart', { action: 'search', q: 'build' });
  check('web: search finds this chat', r.json && r.json.ok && r.json.hits.length >= 1, r.body.slice(0, 300));
  r = await post('/smart', { action: 'summary' });
  check('web: last task summary', r.json && r.json.ok && r.json.summary && r.json.summary.lines.length === 3, r.body.slice(0, 300));
  r = await post('/smart', { action: 'export', format: 'md' });
  check('web: export to Markdown (test Downloads folder)', r.json && r.json.ok && fs.existsSync(r.json.file) && r.json.file.startsWith(path.join(work, 'downloads')), r.body);
  r = await post('/smart', { action: 'snapshots' });
  check('web: undo list answers (empty: not a git project)', r.json && r.json.ok && Array.isArray(r.json.list), r.body);
  r = await post('/smart', { action: 'undo', id: 'nope' });
  check('web: undo with a wrong id is refused politely', r.json && !r.json.ok && /not found/.test(r.json.error), r.body);
  r = await post('/smart', { action: 'rm -rf' });
  check('web: unknown actions are refused', r.json && !r.json.ok, r.body);

  // ---- follow
  r = await post('/follow', { path: record });
  const pinnedState = (await request(`${base}/state?t=${key}`)).json;
  check('web: following a chat pins it', r.json.ok && pinnedState.pinned === record);
  await post('/follow', { path: '' });

  // ---- sending, through a pretend add-on that answers like the real one
  r = await post('/send', { text: 'hello' });
  check('web: sending with no add-on explains what to do', r.json && !r.json.ok && /install\.js/.test(r.json.error), r.body);
  const alive = path.join(bridge, 'alive.99999.json');
  const beat = setInterval(() => fs.writeFileSync(alive, JSON.stringify({ version: '0.1.0', time: Date.now() })), 500);
  fs.writeFileSync(alive, JSON.stringify({ version: '0.1.0', time: Date.now() }));
  let taken = null; let paused = false; const takenIds = [];
  const fake = setInterval(() => {
    if (paused) return;
    const req = readJson(path.join(bridge, 'request.json'));
    if (req) { taken = req; takenIds.push(req.id); fs.unlinkSync(path.join(bridge, 'request.json')); fs.writeFileSync(path.join(bridge, 'ack.json'), JSON.stringify({ id: req.id, ok: true })); }
  }, 30);
  await sleep(600);
  check('web: with the add-on running, sending is on', (await request(`${base}/state?t=${key}`)).json.canSend === true);
  r = await post('/send', { text: '  Run the tests please  ' });
  check('web: the message is sent', r.json && r.json.ok, r.body);
  check('web: the request asks the add-on to press Enter, for the chat\'s folder', taken && taken.text === 'Run the tests please' && taken.submit === true && taken.cwd === '/Users/anna/site', JSON.stringify(taken));
  // + New chat (2026-11-15): the page switches at once to an empty new chat of the followed chat's
  // project (nothing typed in VS Code yet); the first message opens Claude's new tab with that text
  // and sends it; the new chat's record is followed the moment it appears.
  taken = null; let tn = Date.now();
  r = await post('/newchat', {});
  tn = Date.now() - tn;
  let fs1 = (await request(`${base}/state?t=${key}`)).json;
  check('web: + New chat switches to an empty new chat of the same project, nothing sent to VS Code yet', r.json && r.json.ok && r.json.fresh && !taken && fs1.fresh && fs1.fresh.cwd === '/Users/anna/site' && fs1.followed === '' && fs1.items.length === 0, r.body + ' ' + JSON.stringify(taken) + ' ' + JSON.stringify(fs1.fresh));
  check(`web: + New chat answers in ${tn} ms (under 100)`, tn < 100, tn);
  r = await post('/send', { text: 'First words of the new chat' });
  check('web: the first message of a new chat opens a new Claude tab with it and presses Enter, for that folder', r.json && r.json.ok && taken && taken.newChat === true && taken.text === 'First words of the new chat' && taken.submit === true && taken.cwd === '/Users/anna/site', r.body + ' ' + JSON.stringify(taken));
  const born = path.join(projects, '-Users-anna-site', 'chat-new.jsonl');
  fs.writeFileSync(born, JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: '/Users/anna/site', entrypoint: 'claude-vscode', message: { role: 'user', content: 'First words of the new chat' } }) + String.fromCharCode(10));
  let bornAt = Date.now(); let fs2 = null;
  for (let i = 0; i < 60; i++) { fs2 = (await request(`${base}/state?t=${key}`)).json; if (fs2.followed === born) break; await sleep(25); }
  bornAt = Date.now() - bornAt;
  check(`web: the new chat is followed by itself when its record appears [${bornAt} ms]`, fs2 && fs2.followed === born && fs2.pinned === born && !fs2.fresh, JSON.stringify(fs2 && { f: fs2.followed, fresh: fs2.fresh }));
  r = await post('/newchat', {}); r = await post('/follow', { path: record });
  fs1 = (await request(`${base}/state?t=${key}`)).json;
  check('web: picking a chat in the list ends a new chat that was never sent', !fs1.fresh && fs1.followed === record, JSON.stringify(fs1.fresh));
  taken = null; r = await post('/send', { text: 'to the old chat' });
  check('web: after that a message goes to the picked chat again (no new tab)', r.json.ok && taken && !taken.newChat && taken.text === 'to the old chat', JSON.stringify(taken));
  // A message names its chat (2026-11-15): it goes there whatever is followed; a closed new chat or a
  // chat that is gone is refused and nothing is typed anywhere.
  await post('/follow', { path: born }); taken = null;
  r = await post('/send', { text: 'for the first chat', path: record });
  check('web: a message naming its chat goes to that chat even while another is followed', r.json.ok && taken && taken.text === 'for the first chat' && !taken.newChat && taken.cwd === '/Users/anna/site', r.body + ' ' + JSON.stringify(taken));
  taken = null; r = await post('/send', { text: 'into a closed new chat', fresh: true });
  check('web: a message for a new chat that was closed meanwhile is refused, nothing typed', !r.json.ok && /new chat was closed/.test(r.json.error) && !taken, r.body);
  // The + itself never reached the player (a phone's dead connection, 2026-11-15): the first message
  // names the new chat's folder and opens the new chat there; a folder no listed chat has is refused.
  taken = null; r = await post('/send', { text: 'first words, + was lost', fresh: true, cwd: '/Users/anna/site' });
  check('web: a first message whose + was lost still opens the new chat in its folder', r.json && r.json.ok && taken && taken.newChat === true && taken.text === 'first words, + was lost' && taken.cwd === '/Users/anna/site', r.body + ' ' + JSON.stringify(taken));
  await post('/follow', { path: born }); taken = null;
  r = await post('/send', { text: 'into a strange folder', fresh: true, cwd: 'C:/Windows/System32' });
  check('web: a first message naming a folder of no listed chat is refused, nothing typed', !r.json.ok && !taken, r.body);
  taken = null; r = await post('/send', { text: 'to a gone chat', path: path.join(projects, 'gone', 'x.jsonl') });
  check('web: a message naming a chat that is gone is refused, nothing typed', !r.json.ok && /not on this computer/.test(r.json.error) && !taken, r.body);
  // A request the add-on has not taken yet (a message just sent from another player) is never
  // written over: the next one waits until it is taken, then goes (2026-12-04).
  paused = true; await sleep(60); takenIds.length = 0;
  fs.writeFileSync(path.join(bridge, 'request.json'), JSON.stringify({ id: 'other-player-1', text: 'sent from the window player', submit: true }));
  const later = post('/send', { text: 'sent from the page right after', path: record });
  await sleep(400);
  const still = readJson(path.join(bridge, 'request.json'));
  check('web: a request not taken yet is not written over by the next send', still && still.id === 'other-player-1', JSON.stringify(still));
  paused = false; r = await later;
  check('web: the next send goes once the earlier one was taken (both arrive, in order)', r.json && r.json.ok && takenIds.length === 2 && takenIds[0] === 'other-player-1' && taken.text === 'sent from the page right after', r.body + ' ' + JSON.stringify(takenIds));
  fs.unlinkSync(born); await post('/follow', { path: '' }); await sleep(500);
  clearInterval(fake);
  r = await post('/send', { text: '' });
  check('web: an empty message is not sent', r.json && !r.json.ok);
  // A followed chat that is gone: refused, nothing handed to VS Code (2026-11-12: a request without
  // a folder could be typed into another project's chat by whichever window took it).
  try { fs.unlinkSync(path.join(bridge, 'request.json')); } catch {}
  r = await post('/follow', { path: path.join(projects, 'gone', 'missing.jsonl') });
  check('web: following a chat that does not exist is refused', r.json && r.json.ok === false, r.body);
  // No chat known at all (its record gone): nothing may be handed to VS Code.
  fs.renameSync(record, record + '.away'); await sleep(700);
  r = await post('/send', { text: 'must not go anywhere' });
  check('web: a followed chat that is not in the list is refused, nothing written for VS Code', r.json && !r.json.ok && /No chat to send to/.test(r.json.error) && !fs.existsSync(path.join(bridge, 'request.json')), r.body);
  r = await post('/key', { key: 'escape' });
  check('web: Stop for a chat that is not in the list is refused too', r.json && !r.json.ok && !fs.existsSync(path.join(bridge, 'request.json')), r.body);
  r = await post('/newchat', {});
  check('web: + New chat with no known project is refused, nothing written', r.json && !r.json.ok && /No project to open it in/.test(r.json.error) && !fs.existsSync(path.join(bridge, 'request.json')), r.body);
  fs.renameSync(record + '.away', record); await sleep(700);
  await post('/follow', { path: '' });
  clearInterval(beat); fs.unlinkSync(alive);

  // ---- one copy at a time
  const second = spawnSync(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--bridge', bridge, '--projects', projects], { encoding: 'utf8', timeout: 10000 });
  check('web: a second start reuses the running copy', second.status === 0 && second.stdout.includes(url), second.stdout + second.stderr);

  // ---- the page, drawn by a real headless browser
  await pageTest(url);

  // ---- closing the window stops the server after the linger time
  stream.destroy();
  const ended = await new Promise((resolve) => { const t = setTimeout(() => resolve(false), 8000); child.on('exit', () => { clearTimeout(t); resolve(true); }); });
  check('web: stops by itself after the window closes', ended, (() => { try { return fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8').split('\n').slice(-8).join(' | '); } catch (e) { return e.message; } })());
  check('web: removes its note when it stops', !fs.existsSync(path.join(bridge, 'mirror_web.json')));
  if (!ended) child.kill();
}

function findBrowser() {
  const env = process.env;
  const list = process.platform === 'win32'
    ? [path.join(env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'), path.join(env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'), path.join(env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe')]
    : process.platform === 'darwin' ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'] : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return list.find((p) => fs.existsSync(p)) || '';
}
// Opens the page in a headless browser over DevTools, waits (up to 20 s) until it
// has drawn the chat from real data, and returns its HTML and any page errors.
async function drawnPage(browser, common, url) {
  const out = { dom: '', drawn: false, live: false, errors: [], ms: 0, error: '' };
  if (typeof WebSocket === 'undefined') {   // Node < 22: the old way, best effort
    const d = spawnSync(browser, [...common, '--timeout=8000', '--dump-dom', url], { encoding: 'utf8', timeout: 60000, maxBuffer: 20 * 1024 * 1024 });
    out.dom = d.stdout || ''; out.drawn = out.live = /class="chat mine"/.test(out.dom); return out;
  }
  const profile = common.find((a) => a.startsWith('--user-data-dir=')).slice(16);
  try { fs.rmSync(path.join(profile, 'DevToolsActivePort'), { force: true }); } catch {}
  const chrome = spawn(browser, [...common, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let ws;
  try {
    let port = null;
    for (let i = 0; i < 150 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
    if (!port) throw new Error('browser gave no DevTools port');
    ws = new WebSocket(`ws://127.0.0.1:${port[0]}${port[1].trim()}`);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('DevTools connection failed')); });
    let id = 0; const wait = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); return; }
      if (m.method === 'Runtime.exceptionThrown') out.errors.push(m.params.exceptionDetails.exception ? m.params.exceptionDetails.exception.description : m.params.exceptionDetails.text);
      if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') out.errors.push(m.params.args.map((a) => a.value || a.description).join(' '));
    };
    const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Runtime.enable', {}, s); await send('Page.enable', {}, s);
    const evalIn = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }, s); return r.result && r.result.value; };
    const t0 = Date.now();
    await send('Page.navigate', { url }, s);
    // Drawn = the first-draw mark is set, the chat row and a copy button exist,
    // and the live stream (not only the plain read) has delivered once.
    const probe = `(() => { const m = performance.getEntriesByName('mirror-first-draw').length > 0; const h = document.documentElement.outerHTML; return { m, ok: m && /class="chat mine"/.test(h) && /class="copy"/.test(h) }; })()`;
    for (;;) {
      const p = await evalIn(probe).catch(() => null);
      if (p && p.ok) { out.drawn = true; break; }
      if (Date.now() - t0 > 20000) { out.drawn = !!(p && p.m); break; }
      await sleep(100);
    }
    out.ms = Date.now() - t0;
    // The live stream: a fresh EventSource from inside the page must deliver a message.
    out.live = !!(await send('Runtime.evaluate', { expression: `new Promise((r) => { const es = new EventSource('/events?t=' + encodeURIComponent(key)); const t = setTimeout(() => { es.close(); r(false); }, 8000); es.onmessage = () => { clearTimeout(t); es.close(); r(true); }; })`, awaitPromise: true, returnByValue: true }, s)).result.value;
    out.dom = (await evalIn('document.documentElement.outerHTML')) || '';
    // Chrome itself closes ALL its processes (2026-11-13: since Chrome 157 the started process is
    // not the browser's root, so killing its tree left the page connected and the player never
    // saw its window close).
    await Promise.race([send('Browser.close').catch(() => {}), sleep(2000)]);
  } catch (e) { out.error = e.message; }
  try { ws && ws.close(); } catch {}
  try { process.platform === 'win32' ? require('child_process').spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }) : chrome.kill(); } catch {}   // the whole tree: Chrome's helpers kept the page's stream open
  await new Promise((r) => { if (chrome.exitCode !== null) return r(); chrome.once('exit', r); setTimeout(r, 3000); });
  return out;
}
async function pageTest(url) {
  const browser = findBrowser();
  if (!browser) { console.log('SKIP  page test: no Chrome / Edge / Chromium found'); return; }
  const profile = path.join(work, 'browser');
  const common = ['--headless=new', '--disable-gpu', '--no-first-run', `--user-data-dir=${profile}`, '--window-size=640,720'];
  // NOT --dump-dom: Chrome ignores --timeout there and dumps ~1.5 s after the
  // load event, so whether the data had arrived was luck (failed 1 run in 4,
  // more often once the page grew). Drive it through DevTools instead and wait
  // for the page's own first-draw mark.
  const page = await drawnPage(browser, common, url);
  const dom = page.dom;
  check('page: the browser drew it', /id="conv"/.test(dom), page.error || dom.slice(0, 300));
  check('page: drawn from real data (first-draw mark set)', page.drawn, `waited ${page.ms} ms`);
  check('page: no errors in the page while drawing', !page.errors.length, page.errors.join(' | '));
  if (!/class="chat mine"/.test(dom)) { const f = path.join(require('os').tmpdir(), 'mirror_web_test_dom.html'); fs.writeFileSync(f, dom); console.log(`      page as drawn kept in ${f}`); }
  check('page: the chat is in the list', /class="chat mine"/.test(dom) && /class="s">site /.test(dom), dom.slice(0, 300));
  check('page: your message is shown', /Build the page/.test(dom));
  check('page: steps in plain words (tool name kept in the tooltip)', /<span class="n" title="Bash Build the site">Running: Build the site<\/span>/.test(dom));
  check('page: finished and failed dots', /class="dot ok"/.test(dom) && /class="dot bad"/.test(dom));
  check('page: Markdown bold and a code block with a copy button', /<b>(<abbr class="gl"[^>]*>)?build(<\/abbr>)?<\/b>/.test(dom) && /<pre><button class="copy"/.test(dom));
  check('page: text from a chat never becomes HTML (no injected img)', !/<img src="x"/i.test(dom) && /&lt;img src=x/.test(dom), (dom.match(/<img[^>]*>/gi) || []).join(' '));
  // "Connected" is the dot's starting text: check the stream really delivered.
  check('page: connected (green dot, live stream delivered)', page.live && /id="conn"/.test(dom) && !/id="conn" class="off"/.test(dom), `live=${page.live}`);
  check('page: top bar shows the followed chat and its tag (as in the design)', /id="topName"[^>]*>Build the page/.test(dom) && /id="topPill"/.test(dom));
  check('page: chat rows have a filled tag and a >_ button', /class="pill tag st-/.test(dom) && /class="jump"/.test(dom));
  check('page: IN and OUT boxes are open, not folded', /class="io mono"><div class="in"><span>IN<\/span>/.test(dom) && /class="out"><span>OUT<\/span>/.test(dom));
  check('page: the design\'s icons are in the page (mic, slash, clock, bolt, send)', (dom.match(/src="data:image\/svg\+xml;base64,/g) || []).length >= 7 && /id="bSend"[^>]*><svg /.test(dom), (dom.match(/src="data:image\/svg/g) || []).length);
  check('page: model in the message box', /id="model">Opus 5\.5</.test(dom), (dom.match(/id="model">[^<]*/) || [''])[0]);
  const shot = args.includes('--shot') ? args[args.indexOf('--shot') + 1] : '';
  if (shot) {
    spawnSync(browser, [...common, `--screenshot=${shot}`, url], { encoding: 'utf8', timeout: 60000 });
    console.log(`page picture: ${shot}`);
  }
}

main().catch((e) => { fails++; console.log(`FAIL  web: crashed -> ${e.stack || e.message}`); }).finally(() => {
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  console.log(`web   : ${checks} checks, ${fails} failed`);
  process.exit(fails ? 1 : 0);
});
