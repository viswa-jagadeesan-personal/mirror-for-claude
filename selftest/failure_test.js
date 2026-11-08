// Tests of the Failed state: failure_hook.js (StopFailure), the scanner's red
// "Failed" tag, the phone alert (a pretend ntfy server) and the terminal and
// browser players showing it. Made-up chats only.   node selftest/failure_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawnSync, spawn } = require('child_process');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'failure-test-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
const settings = path.join(work, 'settings.json');
fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true }); fs.mkdirSync(bridge);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); } };
const at = (min) => new Date(Date.now() - min * 60000).toISOString();
const write = (id, lines, minAgo = 0) => { const f = path.join(projects, 'C--demo', id + '.jsonl'); fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n'); const t = new Date(Date.now() - minAgo * 60000); fs.utimesSync(f, t, t); return f; };
const U = (text, m) => ({ type: 'user', timestamp: at(m), cwd: 'C:\\demo', entrypoint: 'claude-vscode', message: { role: 'user', content: text } });
const A = (text, m, stop = 'end_turn', model = 'claude-opus-5-5') => ({ type: 'assistant', timestamp: at(m), message: { model, stop_reason: stop, content: [{ type: 'text', text }] } });
const posts = [];
const ntfy = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { posts.push({ url: req.url, title: req.headers.title, body: b }); res.end('{}'); }); });
// Run without blocking: the pretend phone server lives in this process.
const hook = (input, extraEnv = {}) => new Promise((done) => {
  const p = spawn(process.execPath, [path.join(root, 'failure_hook.js')], { windowsHide: true, env: { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: settings, MIRROR_NTFY_URL: `http://127.0.0.1:${ntfy.address().port}`, ...extraEnv } });
  let stdout = ''; let stderr = ''; p.stdout.on('data', (d) => { stdout += d; }); p.stderr.on('data', (d) => { stderr += d; });
  p.on('close', (status) => done({ status, stdout, stderr }));
  p.stdin.end(JSON.stringify(input));
});
const scan = () => JSON.parse(spawnSync(process.execPath, [path.join(root, 'sessions_scan.js'), '--once', '--projects', projects, '--bridge', bridge], { encoding: 'utf8', env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1' } }).stdout).chats;
const byId = (id) => scan().find((c) => c.id === id) || {};

(async () => {
  await new Promise((r) => ntfy.listen(0, '127.0.0.1', r));
  // ---- the hook
  fs.writeFileSync(settings, JSON.stringify({ ntfy: 'my-topic' }));
  write('limit', [U('Build the page', 3)], 0.2);
  let r = await hook({ session_id: 'limit', hook_event_name: 'StopFailure', error: 'rate_limit', error_details: '5-hour limit reached - resets 3pm', cwd: 'C:\\demo\\site' });
  const note = (() => { try { return JSON.parse(fs.readFileSync(path.join(bridge, 'failed', 'limit.json'), 'utf8')); } catch { return null; } })();
  check('hook: ends quietly (exit 0, prints nothing)', r.status === 0 && !r.stdout.trim(), r.stderr);
  check('hook: leaves a note with the error in plain words', note && note.error === 'rate_limit' && note.words === 'Usage limit reached' && /resets 3pm/.test(note.details), JSON.stringify(note));
  check('hook: one phone alert, to the topic, with the reason as title', posts.length === 1 && posts[0].url === '/my-topic' && posts[0].title === 'Claude stopped: Usage limit reached' && /site/.test(posts[0].body), JSON.stringify(posts));
  for (const [error, words] of [['overloaded', "Claude's servers are busy (overloaded)"], ['authentication_failed', 'Login expired - sign in again'], ['billing_error', 'Billing problem - check your plan or credits'], ['something_new', 'Stopped on an error (something_new)']]) {
    await hook({ session_id: 'w-' + error, error });
    const n = JSON.parse(fs.readFileSync(path.join(bridge, 'failed', `w-${error}.json`), 'utf8'));
    check(`hook: ${error} reads "${words}"`, n.words === words, n.words);
  }
  posts.length = 0;
  fs.writeFileSync(settings, JSON.stringify({ ntfy: 'my-topic', failAlerts: false }));
  await hook({ session_id: 'quiet', error: 'overloaded' });
  check('hook: failAlerts off = no phone alert, note still left', posts.length === 0 && fs.existsSync(path.join(bridge, 'failed', 'quiet.json')));
  fs.writeFileSync(settings, JSON.stringify({}));
  await hook({ session_id: 'nophone', error: 'overloaded' });
  check('hook: no ntfy topic = no phone alert', posts.length === 0);
  r = await hook({ session_id: '../../evil', error: 'x' });
  check('hook: a strange session id cannot write outside the folder', !fs.existsSync(path.join(work, 'evil.json')) && fs.existsSync(path.join(bridge, 'failed', 'evil.json')));
  r = spawnSync(process.execPath, [path.join(root, 'failure_hook.js')], { input: 'not json', encoding: 'utf8', env: { ...process.env, MINI_PLAYER_BRIDGE: bridge } });
  check('hook: broken input = exit 0, nothing printed', r.status === 0 && !r.stdout.trim());

  // ---- the scanner
  let c = byId('limit');
  check('scanner: the chat is Failed with the reason (even though its last line is your message)', c.state === 'failed' && c.tag === 'Failed' && c.activity === 'Usage limit reached' && c.error === 'rate_limit', JSON.stringify(c));
  check('scanner: Failed chats come first (with Approval)', scan()[0].state === 'failed' || scan()[0].state === 'approval');
  // A synthetic API error reply from Claude Code after it: still Failed.
  write('synthetic', [U('Go', 3), A('API Error: 529 overloaded', 2, 'end_turn', '<synthetic>')], 0.5);
  await hook({ session_id: 'synthetic', error: 'overloaded' });
  check('scanner: Failed also after Claude Code writes its own error reply', byId('synthetic').state === 'failed');
  // You send a new message: not Failed any more.
  await new Promise((rs) => setTimeout(rs, 1100));
  write('limit', [U('Build the page', 3), U('continue', 0)], 0);
  c = byId('limit');
  check('scanner: a new message clears Failed', c.state === 'working', c.state);
  // Claude carried on after the failure note (a retry worked): not Failed.
  write('retry', [U('Do it', 5)], 0);
  await hook({ session_id: 'retry', error: 'overloaded' });
  await new Promise((rs) => setTimeout(rs, 1100));
  write('retry', [U('Do it', 5), A('Working on it', 0, 'tool_use')], 0);
  check('scanner: Claude carrying on after the error is not Failed', byId('retry').state === 'working', byId('retry').state);
  // A note older than a day is ignored.
  write('old', [U('x', 10), A('y', 9)], 9);
  await hook({ session_id: 'old', error: 'overloaded' });
  const oldNote = path.join(bridge, 'failed', 'old.json'); const n = JSON.parse(fs.readFileSync(oldNote, 'utf8')); n.time = new Date(Date.now() - 25 * 3600000).toISOString(); fs.writeFileSync(oldNote, JSON.stringify(n));
  check('scanner: a failure older than a day is ignored', byId('old').state !== 'failed', byId('old').state);

  // ---- terminal player
  const term = spawnSync(process.execPath, [path.join(root, 'mirror.js'), '--once', '--no-color', '--width', '100', '--height', '30', '--projects', projects, '--bridge', bridge], { encoding: 'utf8', env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1' } }).stdout;
  check('terminal: shows ✕ and [Failed] with the reason', /✕ .*Overloaded|✕ .*overloaded|✕.*busy/.test(term) && /\[Failed\]/.test(term), term.slice(0, 900));

  // ---- browser player: the state reaches the page with its tag
  const web = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1' } });
  let said = ''; web.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 80 && !/MIRROR_WEB_URL/.test(said); i++) await new Promise((rs) => setTimeout(rs, 100));
  const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  try {
    const u = new URL(url); const key = u.searchParams.get('t');
    const st = await (await fetch(`${u.origin}/state?t=${key}`)).json();
    const f = st.chats.find((x) => x.id === 'synthetic');
    check('web: the state lists the chat as failed with its words', f && f.state === 'failed' && f.tag === 'Failed' && /busy/.test(f.activity), JSON.stringify(f));
    const page = await (await fetch(`${u.origin}/?t=${key}`)).text();
    check('web: the page knows the Failed tag, sign and colour', /failed: 'Failed'/.test(page) && /st-failed/.test(page) && /--failed:/.test(page));
  } catch (e) { check('web: server answered', false, e.message); }
  web.kill();

  // ---- installer lists the hook
  const inst = fs.readFileSync(path.join(root, 'install.js'), 'utf8');
  check('install: StopFailure hook with failure_hook.js', /event: 'StopFailure', matcher: '', file: 'failure_hook.js'/.test(inst));

  ntfy.close();
  setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 500);
  console.log(`failure: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
