// Checks agents_codex.js (Codex chats for the players) with made-up rollout
// files in a temp CODEX_HOME, shaped like the real ones (Codex 0.162, Oct 2026),
// plus the older bare format. Then one read-only run against the real ~/.codex
// (prints only the count). Run: node selftest/codex_test.js
const fs = require('fs');
const path = require('path');
const os = require('os');

const realHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-test-'));
require('./cleanup.js')(home);   // deleted when the test ends, pass or fail (no leftovers)
process.env.CODEX_HOME = home;
const codex = require('../agents_codex.js');

let checks = 0; let failed = 0;
function ok(cond, what) { checks++; if (!cond) { failed++; console.log(`FAIL ${what}`); } }

const NOW = Date.parse('2026-11-07T12:00:00Z');
const iso = (msAgo) => new Date(NOW - msAgo).toISOString();
const MIN = 60 * 1000;
const day = path.join(home, 'sessions', '2026', '11', '07');
fs.mkdirSync(day, { recursive: true });
let n = 0;
function rollout(name, cwd, entries, mtimeAgo, raw) {
  const id = `01a1${String(++n).padStart(4, '0')}-0000-7000-8000-00000000000${n % 10}`;
  const file = path.join(day, `rollout-2026-11-07T10-00-0${n}-${id}.jsonl`);
  const meta = { timestamp: iso(mtimeAgo + 5 * MIN), type: 'session_meta', payload: { id, session_id: id, timestamp: iso(mtimeAgo + 5 * MIN), cwd, originator: 'codex_cli_rs', cli_version: '0.162.0', source: 'cli' } };
  const text = raw !== undefined ? raw : [meta, ...entries].map((e) => JSON.stringify(e)).join('\n') + '\n';
  fs.writeFileSync(file, text);
  const t = (NOW - mtimeAgo) / 1000; fs.utimesSync(file, t, t);
  return { file, id };
}
const L = (ago, type, payload) => ({ timestamp: iso(ago), type, payload });
const msg = (ago, role, text) => L(ago, 'response_item', { type: 'message', role, content: [{ type: role === 'assistant' ? 'output_text' : 'input_text', text }] });
const injected = (ago) => [
  msg(ago, 'developer', '<permissions instructions>\nsandbox\n</permissions instructions>'),
  msg(ago, 'user', '<environment_context>\n  <cwd>C:\\work\\shop</cwd>\n</environment_context>'),
  msg(ago, 'user', '# AGENTS.md instructions for C:\\work\\shop\n\n<INSTRUCTIONS>\nbe nice\n</INSTRUCTIONS>'),
  msg(ago, 'user', '<external_codex_apps_open_page>{"page_id":null}</external_codex_apps_open_page>'),
];
const execCall = (ago, id, cmd) => L(ago, 'response_item', { type: 'custom_tool_call', id: `ctc_${id}`, status: 'completed', call_id: id, name: 'exec', input: `const r = await tools.exec_command({cmd:${JSON.stringify(cmd)},"workdir":"C:\\\\work\\\\shop","max_output_tokens":3000});\ntext(r.output);` });
const execOut = (ago, id, out) => L(ago, 'response_item', { type: 'custom_tool_call_output', id: `ctco_${id}`, call_id: id, output: [{ type: 'input_text', text: 'Script completed\nWall time 1.2 seconds\nOutput:\n' }, { type: 'input_text', text: out }] });

// 1. Working: a command started 1 min ago, no result yet (newer Codex, VS Code style).
const working = rollout('working', 'C:\\work\\shop', [
  L(3 * MIN, 'event_msg', { type: 'task_started', turn_id: 't1' }),
  L(3 * MIN, 'turn_context', { turn_id: 't1', cwd: 'C:\\work\\shop', model: 'gpt-5' }),
  ...injected(3 * MIN),
  msg(3 * MIN, 'user', 'run the tests please\nand fix them'),
  L(3 * MIN, 'event_msg', { type: 'user_message', message: 'run the tests please\nand fix them', images: [] }),
  L(2 * MIN, 'response_item', { type: 'reasoning', id: 'rs1', summary: [], encrypted_content: 'xx' }),
  L(2 * MIN, 'event_msg', { type: 'agent_message', message: 'I will run the tests.', phase: 'commentary' }),
  msg(2 * MIN, 'assistant', 'I will run the tests.'),
  execCall(2 * MIN, 'c1', 'git status --short'),
  execOut(2 * MIN, 'c1', ' M src/app.js\n'),
  L(90 * 1000, 'response_item', { type: 'custom_tool_call', id: 'ctc_p', status: 'completed', call_id: 'p1', name: 'exec', input: 'const patch = "*** Begin Patch\\n*** Update File: C:\\\\work\\\\shop\\\\src\\\\new.js\\n@@\\n-a\\n+b\\n*** End Patch";\nawait tools.apply_patch(patch);' }),
  execOut(80 * 1000, 'p1', 'Success. Updated the following files:\nM src/new.js'),
  L(80 * 1000, 'token_count_unknown_kind', { anything: true }),
  { weird: 'line without type' },
  execCall(1 * MIN, 'c2', 'npm test'),
], 1 * MIN);
fs.appendFileSync(working.file, '{"broken json line\n');
fs.utimesSync(working.file, (NOW - MIN) / 1000, (NOW - MIN) / 1000);

// 2. Done: finished 3 min ago.
const done = rollout('done', '/home/me/projects/blog', [
  L(6 * MIN, 'event_msg', { type: 'task_started', turn_id: 't1' }),
  msg(6 * MIN, 'user', '<environment_context>\n  <cwd>/home/me/projects/blog</cwd>\n</environment_context>'),
  msg(6 * MIN, 'user', 'write the release notes'),
  execCall(5 * MIN, 'c1', 'git log --oneline -5'),
  L(4 * MIN, 'response_item', { type: 'custom_tool_call_output', call_id: 'c1', output: [{ type: 'input_text', text: 'Script completed\nWall time 0.4 seconds\nOutput:\n' }, { type: 'input_text', text: 'fatal: bad\nexit_code=128' }] }),
  msg(3 * MIN, 'assistant', 'Release notes are written.'),
  L(3 * MIN, 'event_msg', { type: 'task_complete', turn_id: 't1', last_agent_message: 'Release notes are written.' }),
], 3 * MIN);

// 3. Waiting: finished 40 min ago (old bare format with function_call/shell).
const waiting = rollout('waiting', '', [], 40 * MIN, [
  { id: 'old-session-1', timestamp: iso(50 * MIN), instructions: null },
  { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<user_instructions>\nrules\n</user_instructions>' }] },
  { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>\n<cwd>/srv/api</cwd>\n</environment_context>' }] },
  { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'list the files' }] },
  { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'ls -la'], workdir: '/srv/api' }), call_id: 'call_1' },
  { type: 'function_call_output', call_id: 'call_1', output: JSON.stringify({ output: 'a.txt\nb.txt\n', metadata: { exit_code: 0, duration_seconds: 0.1 } }) },
  { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'There are two files.' }] },
].map((e) => JSON.stringify(e)).join('\n') + '\n');

// 4. Idle: finished 3 h ago, given a name in session_index.jsonl.
const idle = rollout('idle', 'D:\\code\\tools\\', [
  msg(3 * 60 * MIN, 'user', 'hello there'),
  msg(3 * 60 * MIN, 'assistant', 'Hi!'),
  L(3 * 60 * MIN, 'event_msg', { type: 'task_complete', last_agent_message: 'Hi!' }),
], 3 * 60 * MIN);
fs.writeFileSync(path.join(home, 'session_index.jsonl'), `${JSON.stringify({ id: idle.id, thread_name: 'Greeting chat', updated_at: iso(3 * 60 * MIN) })}\nnot json\n`);

// 5. Older than 24 h: left out.
const old = rollout('old', 'C:\\old', [msg(30 * 60 * MIN, 'user', 'ancient')], 30 * 60 * MIN);
// 6. Broken file and 7. empty file.
const broken = rollout('broken', '', [], 2 * MIN, '{not json at all\n\u0000\u0001garbage\n{"type":"response_item","payload":null}\n');
const empty = rollout('empty', '', [], 2 * MIN, '');
// 8. Stopped: a command started 30 min ago, nothing since (Codex closed mid-turn).
const stale = rollout('stale', 'C:\\work\\stale', [
  L(31 * MIN, 'event_msg', { type: 'task_started' }), msg(31 * MIN, 'user', 'long job'), execCall(30 * MIN, 'c1', 'npm run build'),
], 30 * MIN);
// 9. Interrupted 2 min ago: not "done".
const aborted = rollout('aborted', 'C:\\work\\x', [
  L(4 * MIN, 'event_msg', { type: 'task_started' }), msg(4 * MIN, 'user', 'do it'),
  L(2 * MIN, 'event_msg', { type: 'turn_aborted', reason: 'interrupted' }),
], 2 * MIN);
// 10. A commentary message mid-turn (no tool yet): still working.
const midturn = rollout('midturn', 'C:\\work\\y', [
  L(1 * MIN, 'event_msg', { type: 'task_started' }), msg(1 * MIN, 'user', 'check things'), msg(30 * 1000, 'assistant', 'Looking now.'),
], 30 * 1000);
// 11. Huge file (> head + tail): a working chat whose first message is only in the head.
const hugeEntries = [L(20 * MIN, 'event_msg', { type: 'task_started' }), msg(20 * MIN, 'user', 'big task title')];
for (let i = 0; i < 1500; i++) { hugeEntries.push(execCall(10 * MIN, `h${i}`, `echo ${'x'.repeat(200)}`)); hugeEntries.push(execOut(10 * MIN, `h${i}`, 'y'.repeat(200))); }
hugeEntries.push(execCall(1 * MIN, 'last', 'npm run lint'));
const huge = rollout('huge', 'C:\\work\\huge', hugeEntries, 1 * MIN);

// ---- scanCodex
ok(codex.codexHome() === home, 'codexHome follows CODEX_HOME');
let chats = [];
try { chats = codex.scanCodex({ now: NOW }); } catch (e) { ok(false, `scanCodex threw ${e.message}`); }
const by = (f) => chats.find((c) => c.path === f.file);
ok(Array.isArray(chats), 'scanCodex returns an array');
ok(!by(old), 'chat older than 24 h left out');
ok(!by(empty), 'empty file left out');
ok(fs.statSync(huge.file).size > 96 * 1024 + 384 * 1024, 'huge file is bigger than head + tail');

const w = by(working);
ok(w && w.state === 'working', `working chat is working (${w && w.state})`);
ok(w && w.tag === 'Processing' && w.rank === 1, 'working tag and rank');
ok(w && w.activity === 'Running: npm test', `activity for running command (${w && w.activity})`);
ok(w && w.title === 'run the tests please', `title skips injected blocks, one line (${w && w.title})`);
ok(w && w.project === 'shop' && w.cwd === 'C:\\work\\shop', 'project and cwd');
ok(w && w.agent === 'codex' && w.entrypoint === 'codex', 'agent and entrypoint');
ok(w && w.id === working.id, 'id from session_meta');
ok(w && w.lastPrompt === 'run the tests please and fix them', 'lastPrompt');
ok(w && !Number.isNaN(Date.parse(w.changed)), 'changed is an ISO time');
for (const key of ['path', 'id', 'title', 'project', 'cwd', 'state', 'tag', 'activity', 'rank', 'changed', 'entrypoint', 'lastPrompt']) ok(w && key in w, `field ${key}`);

const d = by(done);
ok(d && d.state === 'done' && d.tag === 'Done' && d.rank === 2, `done chat (${d && d.state})`);
ok(d && d.activity === 'Finished. Your turn.', 'done activity');
ok(d && d.project === 'blog' && d.title === 'write the release notes', 'done project/title');

const wt = by(waiting);
ok(wt && wt.state === 'waiting' && wt.tag === 'Waiting', `old-format chat waiting (${wt && wt.state})`);
ok(wt && wt.title === 'list the files', `old-format title (${wt && wt.title})`);
ok(wt && wt.id === 'old-session-1', 'old-format id');

const i = by(idle);
ok(i && i.state === 'idle' && i.tag === 'Idle' && i.rank === 4, `idle chat (${i && i.state})`);
ok(i && i.title === 'Greeting chat', `name from session_index (${i && i.title})`);
ok(i && i.project === 'tools', `project with trailing slash (${i && i.project})`);

const b = by(broken);
ok(!b || (b.state === 'waiting' && b.title === 'Codex'), 'broken file handled');
const st = by(stale);
ok(st && st.state === 'waiting' && st.activity === 'Stopped in the middle of a step', `stale working becomes waiting (${st && st.state})`);
const ab = by(aborted);
ok(ab && ab.state === 'waiting' && /Interrupted/.test(ab.activity), `interrupted chat waiting (${ab && ab.state} ${ab && ab.activity})`);
const mt = by(midturn);
ok(mt && mt.state === 'working', `commentary mid-turn is working (${mt && mt.state})`);
const h = by(huge);
ok(h && h.state === 'working' && h.activity === 'Running: npm run lint', `huge file state (${h && h.activity})`);
ok(h && h.title === 'big task title', `huge file title from head (${h && h.title})`);

for (let k = 1; k < chats.length; k++) ok(chats[k - 1].rank < chats[k].rank || (chats[k - 1].rank === chats[k].rank && chats[k - 1].changed >= chats[k].changed), 'sorted by rank, then newest');
ok(codex.scanCodex({ now: NOW, max: 2 }).length === 2, 'max limits the list');
ok(codex.scanCodex({ now: NOW, windowMs: 5 * MIN }).every((c) => Date.parse(c.changed) >= NOW - 5 * MIN), 'windowMs limits the list');
// Second scan uses the cache and gives the same answer.
ok(JSON.stringify(codex.scanCodex({ now: NOW })) === JSON.stringify(chats), 'second scan same result');
// A file that grows: done -> working again.
fs.appendFileSync(done.file, `${JSON.stringify(L(10 * 1000, 'event_msg', { type: 'task_started' }))}\n${JSON.stringify(msg(10 * 1000, 'user', 'one more thing'))}\n`);
fs.utimesSync(done.file, (NOW - 10000) / 1000, (NOW - 10000) / 1000);
const d2 = codex.scanCodex({ now: NOW }).find((c) => c.path === done.file);
ok(d2 && d2.state === 'working' && d2.activity === 'Reading your message', `new message makes it working (${d2 && d2.state})`);
ok(codex.scanCodex({ now: NOW, home: path.join(home, 'missing') }).length === 0, 'missing folder gives empty list');

// ---- recentCodex
const items = codex.recentCodex(working.file, 50);
const users = items.filter((x) => x.kind === 'user');
ok(users.length === 1 && users[0].text === 'run the tests please\nand fix them', `one user item, injected blocks skipped (${users.length})`);
const replies = items.filter((x) => x.kind === 'claude');
ok(replies.length === 1 && replies[0].text === 'I will run the tests.', `assistant text once (${replies.length})`);
ok(items.some((x) => x.kind === 'thought'), 'reasoning gives a thought');
const tools = items.filter((x) => x.kind === 'tool');
ok(tools.length === 3, `three tools (${tools.length})`);
ok(tools[0].name === 'Shell' && tools[0].input === 'git status --short' && tools[0].done && !tools[0].failed, 'finished command tool');
ok(tools[0].output === ' M src/app.js\n', `tool output without the Script header (${JSON.stringify(tools[0].output)})`);
ok(tools[1].name === 'Edit' && tools[1].text === 'new.js' && tools[1].input === 'C:\\work\\shop\\src\\new.js' && tools[1].done, `patch tool (${tools[1].text} ${tools[1].input})`);
ok(tools[2].input === 'npm test' && tools[2].done === false, 'running tool not done');
ok(items.every((x) => typeof x.kind === 'string'), 'items have kinds');
ok(users[0].time === iso(3 * MIN), 'user item time');
const dItems = codex.recentCodex(done.file, 50);
const dTool = dItems.find((x) => x.kind === 'tool');
ok(dTool && dTool.failed === true && dTool.done, 'exit_code != 0 marks failed');
const wItems = codex.recentCodex(waiting.file, 50);
const wTool = wItems.find((x) => x.kind === 'tool');
ok(wTool && wTool.name === 'Shell' && wTool.input === 'ls -la' && wTool.output === 'a.txt\nb.txt\n' && !wTool.failed, `old shell tool (${wTool && wTool.input})`);
ok(wItems.filter((x) => x.kind === 'user').length === 1 && wItems.some((x) => x.kind === 'claude' && x.text === 'There are two files.'), 'old format user and reply');
ok(codex.recentCodex(aborted.file, 50).some((x) => x.kind === 'note' && x.text === 'Interrupted'), 'interrupted note');
ok(codex.recentCodex(working.file, 2).length === 2, 'n limits the items');
ok(codex.recentCodex(broken.file, 10).length === 0, 'broken file gives no items');
ok(codex.recentCodex(empty.file, 10).length === 0, 'empty file gives no items');
ok(codex.recentCodex(path.join(home, 'nope.jsonl'), 10).length === 0, 'missing file gives no items');
const hItems = codex.recentCodex(huge.file, 5);
ok(hItems.length === 5 && hItems[hItems.length - 1].input === 'npm run lint', 'huge file newest items');
// Several commands in one code step.
const multi = codex._toolOf({ type: 'custom_tool_call', name: 'exec', input: 'const rs = await Promise.allSettled([\n tools.exec_command({cmd:"npm run typecheck","workdir":"C:\\\\a"}),\n tools.exec_command({cmd:"npm run lint"})]);' });
ok(multi.name === 'Shell' && multi.input === 'npm run typecheck\nnpm run lint' && multi.text === 'npm run typecheck (+1 more)', `several commands (${multi.text})`);
const sc = codex._toolOf({ type: 'function_call', name: 'shell_command', arguments: JSON.stringify({ command: 'Get-ChildItem' }) });
ok(sc.activity === 'Running: Get-ChildItem', 'shell_command tool');
const ls = codex._toolOf({ type: 'local_shell_call', call_id: 'x', status: 'in_progress', action: { type: 'exec', command: ['powershell.exe', '-Command', 'dir'] } });
ok(ls.input === 'dir', 'local_shell_call tool');

// ---- real ~/.codex (read only; count only)
process.env.CODEX_HOME = realHome;
let real = null;
try { real = codex.scanCodex({}); } catch (e) { ok(false, `real scan threw ${e.message}`); }
if (fs.existsSync(path.join(realHome, 'sessions'))) { ok(Array.isArray(real), 'real scan returns an array'); console.log(`real ~/.codex: ${Array.isArray(real) ? real.length : '?'} chats in the last day`); }
else console.log('real ~/.codex: not present, skipped');

try { fs.rmSync(home, { recursive: true, force: true }); } catch {}
console.log(`codex: ${checks} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
