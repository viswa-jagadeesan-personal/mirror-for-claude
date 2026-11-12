// Tests of the terminal mini player (mirror.js) and, end to end, of the real
// permission and question hooks answered from it. Plain Node: runs the same
// on Windows, Mac and Linux.   node selftest/mirror_test.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync, spawn } = require('child_process');

const root = path.join(__dirname, '..');
const mirror = path.join(root, 'mirror.js');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-test-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, '-Users-anna-work-site'), { recursive: true });
fs.mkdirSync(path.join(projects, 'C--work-api'), { recursive: true });
fs.mkdirSync(bridge, { recursive: true });
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}   -> ${String(detail).slice(0, 300)}`); } else if (process.argv.includes('--show-pass')) console.log(`PASS  ${name}`); };
const run = (...extra) => spawnSync(process.execPath, [mirror, '--once', '--no-color', '--width', '100', '--height', '40', '--projects', projects, '--bridge', bridge, ...extra], { encoding: 'utf8' });
const now = Date.now();
const at = (min) => new Date(now - min * 60000).toISOString();
const chat = (folder, name, lines, minAgo) => {
  const f = path.join(projects, folder, `${name}.jsonl`);
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const t = new Date(now - minAgo * 60000); fs.utimesSync(f, t, t); return f;
};
const user = (text, min, cwd) => ({ type: 'user', timestamp: at(min), cwd, message: { role: 'user', content: text } });
const said = (text, min, stop = 'end_turn') => ({ type: 'assistant', timestamp: at(min), message: { stop_reason: stop, content: [{ type: 'text', text }] } });
const tool = (id, name, input, min) => ({ type: 'assistant', timestamp: at(min), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, min, failed) => ({ type: 'user', timestamp: at(min), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok', is_error: !!failed }] } });

// 1. No chats at all.
let r = run();
check('mirror: runs and exits cleanly', r.status === 0, r.stderr);
check('mirror: with no chats it says how to start one', /No sessions/.test(r.stdout), r.stdout);

// 2. Chats in different states (a Mac path and a Windows path).
chat('-Users-anna-work-site', 'mac-busy', [user('Build the landing page', 3, '/Users/anna/work/site'), tool('t1', 'Bash', { command: 'npm run build', description: 'Build the site' }, 2)], 1);
chat('C--work-api', 'win-done', [user('Fix the login bug', 6, 'C:\\work\\api'), tool('t2', 'Read', { file_path: 'C:\\work\\api\\login.ts' }, 5), result('t2', 5), tool('t3', 'Edit', { file_path: 'C:\\work\\api\\login.ts' }, 4), result('t3', 4, true), said('Fixed the **login** bug.', 3)], 3);
chat('C--work-api', 'win-ask', [user('Pick a database', 2, 'C:\\work\\api'), tool('q1', 'AskUserQuestion', { questions: [{ question: 'Which database?', options: [{ label: 'Postgres', description: 'SQL' }, { label: 'Mongo', description: 'documents' }] }] }, 1)], 1);
r = run();
const out = r.stdout;
check('mirror: lists every chat', /CHATS \(3\)/.test(out), out);
check('mirror: Mac path gives the project name', /site/.test(out), out);
check('mirror: Windows path gives the project name', /api/.test(out), out);
const order = ['Approval', 'Processing', 'Done'].map((t) => out.indexOf(`[${t}]`));
check('mirror: most urgent first (Approval, Processing, Done)', order.every((x) => x >= 0) && order[0] < order[1] && order[1] < order[2], order.join(','));
check('mirror: the working chat shows Claude\'s spinner shape', /[\u00B7\u2722*\u2736\u273B\u273D] Build the landing page/.test(out), out);
check('mirror: the Mirror for Claude mark in the heading', out.startsWith('\u25b6|\u25c1 Mirror for Claude'), out.slice(0, 40));

// 3. Follow a chat with the keys: down twice, Enter -> the Done chat.
const titles = [...out.matchAll(/^[ \u203A] \S (.+?)  /gm)].map((m) => m[1]);
r = run('--keys', 'jj\\r');
check('mirror: Down + Enter follows that chat', /\(followed\)/.test(r.stdout) && r.stdout.includes(`${titles[2]}  [`), `${titles.join(' | ')} :: ${r.stdout.split('\n').slice(13, 15).join(' / ')}`);
check('mirror: the followed chat shows your message', /Fix the login bug/.test(r.stdout), r.stdout);
check('mirror: and its steps in plain words (Reading, Changing)', /Reading login\.ts/.test(r.stdout) && /Changing login\.ts/.test(r.stdout), r.stdout);
check('mirror: and Claude\'s reply', /Fixed the \*\*login\*\* bug\./.test(r.stdout), r.stdout);

// 4. Colours: Claude's orange star and the panel's text grey, in true colour.
const colourEnv = { ...process.env }; delete colourEnv.NO_COLOR;
r = spawnSync(process.execPath, [mirror, '--once', '--width', '100', '--height', '30', '--projects', projects, '--bridge', bridge], { encoding: 'utf8', env: colourEnv });
check('mirror: brand orange #D97757 for the mark', r.stdout.includes('\x1b[38;2;217;119;87m\u25b6|\u25c1'), JSON.stringify(r.stdout.slice(0, 60)));
check('mirror: the panel\'s text grey #CCCCCC', r.stdout.includes('\x1b[38;2;204;204;204m'), 'not found');
r = spawnSync(process.execPath, [mirror, '--once', '--width', '100', '--projects', projects, '--bridge', bridge], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
check('mirror: NO_COLOR turns colours off', !r.stdout.includes('\x1b[38;2'), 'colours found');

// 4b. Weekly usage line (limits.js numbers in the bridge) and minimized chats.
r = run();
check('mirror: no numbers = no weekly line', !/Weekly \(7 day\)/.test(r.stdout));
fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), seven_day: { used: 93, resets_at: new Date(Date.now() + 86400000).toISOString() }, five_hour: null }));
for (const w of [40, 80, 100, 160]) {
  const rw = spawnSync(process.execPath, [mirror, '--once', '--no-color', '--width', String(w), '--height', '30', '--projects', projects, '--bridge', bridge], { encoding: 'utf8' });
  const line = rw.stdout.split('\n').find((l) => l.startsWith('Weekly (7 day)')) || '';
  const used = (line.match(/━/g) || []).length; const left = (line.match(/─/g) || []).length;
  check(`mirror: weekly line at ${w} columns is 93% used, fits, ends with 93%`, line && [...line].length === w && / 93%$/.test(line) && Math.abs(used / (used + left) - 0.93) < 0.03, `${[...line].length}: ${line}`);
  check(`mirror: no line wider than ${w} columns`, rw.stdout.split('\n').every((l) => [...l].length <= w), rw.stdout.split('\n').filter((l) => [...l].length > w).join(' | '));
}
r = run('--keys', 'c');
check('mirror: c minimizes the chats (heading only)', /CHATS \(\d+\).*\(c shows them\)/.test(r.stdout) && !/Fixed the \*\*login\*\* bug\.\s+site/.test(r.stdout.split('CHATS')[1].split('───')[0]), r.stdout.slice(0, 600));
r = run('--tiny');
check('mirror: tiny line shows the weekly use', / 93% ━+─*$/.test(r.stdout.trim()), r.stdout);
fs.unlinkSync(path.join(bridge, 'limits.json'));

// 5. Tiny view.
r = run('--tiny');
check('mirror: tiny view is one line', r.stdout.trim().split('\n').length === 1, r.stdout);

// 6. Permission request, answered from the terminal through the REAL hook.
const hookRun = (hook, call, keys) => new Promise((resolve) => {
  fs.writeFileSync(path.join(bridge, 'player_alive.txt'), 'test');
  const child = spawn(process.execPath, [path.join(root, hook)], { env: { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: path.join(bridge, 'no-settings.json'), MINI_PLAYER_WAIT_MS: '15000' } });
  let said = ''; child.stdout.on('data', (d) => { said += d; });
  child.stdin.end(JSON.stringify(call));
  const file = path.join(bridge, hook === 'permission_hook.js' ? 'permission.json' : 'question.json');
  const started = Date.now();
  const wait = setInterval(() => {
    if (fs.existsSync(file)) {
      clearInterval(wait);
      const shown = run(); const tinyShown = run('--tiny');
      const answered = run('--keys', keys);
      child.on('close', () => resolve({ said, shown: shown.stdout, tiny: tinyShown.stdout, answered: answered.stdout }));
    } else if (Date.now() - started > 8000) { clearInterval(wait); child.kill(); resolve({ said: 'TIMEOUT', shown: '', tiny: '', answered: '' }); }
  }, 50);
});
(async () => {
  const perm = { session_id: 'win-ask', cwd: 'C:\\work\\api', tool_name: 'Bash', tool_input: { command: 'rm -rf dist', description: 'Delete the dist folder' }, permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'rm -rf dist' }], behavior: 'allow', destination: 'session' }] };
  let h = await hookRun('permission_hook.js', perm, 'a');
  check('permission: the box shows in the terminal', /[Aa]llow this\?/.test(h.shown) && /Delete the dist folder/.test(h.shown) && /rm -rf dist/.test(h.shown), h.shown);
  check('permission: a risky step (rm -rf) is marked with its reason', /Careful - allow this\?/.test(h.shown) && /Risky: this step deletes files and folders for good/.test(h.shown), h.shown);
  check('permission: its keys are shown (a, A, d)', /a Allow/.test(h.shown) && /A Always allow/.test(h.shown) && /d Deny/.test(h.shown), h.shown);
  check('permission: the tiny view grows with the reason', /Allow\? Delete the dist folder/.test(h.tiny), h.tiny);
  check('permission: "a" in the terminal allows it (real hook)', /"behavior":"allow"/.test(h.said) && !/updatedPermissions/.test(h.said), h.said);
  h = await hookRun('permission_hook.js', perm, 'A');
  check('permission: "A" always allows (the rule is saved)', /updatedPermissions/.test(h.said), h.said);
  h = await hookRun('permission_hook.js', perm, 'd');
  check('permission: "d" denies it', /"behavior":"deny"/.test(h.said), h.said);
  check('permission: files are cleaned up', !fs.existsSync(path.join(bridge, 'permission.json')) && !fs.existsSync(path.join(bridge, 'permission_answer.json')), fs.readdirSync(bridge).join(','));

  // 7. Claude's question, answered with a number through the REAL hook.
  const ask = { session_id: 'win-ask', tool_use_id: 'q1', hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Which database?', header: 'DB', multiSelect: false, options: [{ label: 'Postgres', description: 'SQL' }, { label: 'Mongo', description: 'documents' }] }] } };
  h = await hookRun('question_hook.js', ask, '2');
  check('question: shows in the terminal with numbered choices', /Which database\?/.test(h.shown) && /1 Postgres/.test(h.shown) && /2 Mongo/.test(h.shown), h.shown);
  check('question: "2" answers Mongo (real hook)', /"Which database\?":"Mongo"/.test(h.said) && /"behavior":"allow"/.test(h.said), h.said);

  // 8. The live view starts, draws and keeps running without a keyboard.
  // Test settings, no real usage lookup, no first-run tour (it covers the chat list, so the
  // spinner could never be seen; it also read the real settings.json before).
  const live = spawn(process.execPath, [mirror, '--projects', projects, '--bridge', bridge], { env: { ...process.env, MIRROR_TEST_QUIET: '1', MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: path.join(bridge, 'no-settings.json') } });
  let drawn = ''; live.stdout.on('data', (d) => { drawn += d; });
  let died = false; live.on('exit', () => { died = true; });
  await new Promise((ok) => setTimeout(ok, 2500));
  check('live: keeps running and draws', !died && /Mirror for Claude/.test(drawn), `died=${died} ${drawn.length} bytes`);
  check('live: counts as an open player for the hooks', fs.existsSync(path.join(bridge, 'player_alive.txt')) && Date.now() - fs.statSync(path.join(bridge, 'player_alive.txt')).mtimeMs < 3000, 'no fresh player_alive.txt');
  const frames = new Set([...drawn.matchAll(/([\u00B7\u2722\u2736\u273B\u273D]) Build the landing page/g)].map((m) => m[1]));
  check('live: the spinner turns (several of Claude\'s shapes seen)', frames.size >= 3, [...frames].join(''));
  live.kill();

  // 9. Speed: one look at 3 chats.
  const t0 = Date.now(); for (let i = 0; i < 3; i++) run(); const ms = (Date.now() - t0) / 3;
  check(`speed: one picture (Node start included) in under 800 ms (${Math.round(ms)} ms)`, ms < 800, ms);

  fs.rmSync(work, { recursive: true, force: true });
  console.log(`mirror : ${checks} checks, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
