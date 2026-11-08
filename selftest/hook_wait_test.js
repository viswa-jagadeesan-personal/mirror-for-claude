// Tests that a waiting permission / question hook stops by itself when it is
// no longer needed (hook_wait.js):  node selftest\hook_wait_test.js
//  - the step was answered in VS Code (Claude's record gets its result),
//  - an older identical step's old result does NOT end it,
//  - the Claude program that asked has ended.
// Uses a temporary bridge and settings file, never the real player or phone.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = path.join(__dirname, '..');
let checks = 0, fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name} -> ${detail}`); } else console.log(`PASS  ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const bridge = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-wait-'));

require('./cleanup.js')(bridge);   // deleted when the test ends, pass or fail (no leftovers)
const env = { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: path.join(bridge, 'no-settings.json'), MINI_PLAYER_WAIT_MS: '60000' };
const aliveFile = path.join(bridge, 'player_alive.txt');
const keepOpen = setInterval(() => fs.writeFileSync(aliveFile, String(Date.now())), 1000);
fs.writeFileSync(aliveFile, String(Date.now()));

const line = (o) => JSON.stringify(o) + '\n';
const toolUse = (id, name, input, when) => line({ type: 'assistant', timestamp: when, message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, when, text = 'done') => line({ type: 'user', timestamp: when, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });

function start(hook, payload) {
  const child = spawn(process.execPath, [path.join(root, hook)], { env });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const ended = new Promise((resolve) => child.on('close', () => resolve(Date.now())));
  child.stdin.end(JSON.stringify(payload));
  return { child, ended, out: () => out };
}
const within = (p, ms) => Promise.race([p, sleep(ms).then(() => null)]);
const log = () => { try { return fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8'); } catch { return ''; } };

(async () => {
  const old = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const input = { command: 'npm run build', description: 'Build the site' };

  // 1. Permission: old identical step with an old result must not end it;
  //    a new result for the waiting step must.
  const rec1 = path.join(bridge, 'rec1.jsonl');
  fs.writeFileSync(rec1, 'x'.repeat(100) + '\n' + toolUse('old1', 'Bash', input, old) + result('old1', old));
  const h1 = start('permission_hook.js', { session_id: 's1', transcript_path: rec1, cwd: 'C:\\p', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { description: 'Build the site', command: 'npm run build' } });
  await sleep(600);
  fs.appendFileSync(rec1, toolUse('new1', 'Bash', input, new Date().toISOString()));
  let t = await within(h1.ended, 3000);
  check('permission: old result of the same command does not end the wait', t === null, 'ended early');
  check('permission: request is on screen while waiting', fs.existsSync(path.join(bridge, 'permission.json')), 'no permission.json');
  const at1 = Date.now();
  fs.appendFileSync(rec1, result('new1', new Date().toISOString(), 'The user rejected this'));
  t = await within(h1.ended, 4000);
  check('permission: answered in VS Code -> hook ends within 2.5 s', t !== null && t - at1 < 2500, t ? `${t - at1} ms` : 'still waiting');
  check('permission: says nothing to Claude', h1.out() === '', h1.out());
  check('permission: box removed from the player', !fs.existsSync(path.join(bridge, 'permission.json')), 'permission.json left');
  check('permission: log notes why', /answered in VS Code \(Claude's record/.test(log()), 'no note');

  // 2. Permission with tool_use_id given by Claude Code.
  const rec2 = path.join(bridge, 'rec2.jsonl');
  fs.writeFileSync(rec2, toolUse('id2', 'Write', { file_path: 'a.txt' }, new Date().toISOString()));
  const h2 = start('permission_hook.js', { session_id: 's2', transcript_path: rec2, tool_use_id: 'id2', tool_name: 'Write', tool_input: { file_path: 'a.txt' } });
  await sleep(1500);
  check('permission (id): still waiting before the result', alive(h2.child.pid), 'ended');
  fs.appendFileSync(rec2, result('id2', new Date().toISOString()));
  t = await within(h2.ended, 4000);
  check('permission (id): ends after the result', t !== null, 'still waiting');

  // 3. Question hook: answered in VS Code.
  const q = { questions: [{ question: 'Pick one?', header: 'Pick', multiSelect: false, options: [{ label: 'A', description: 'a' }, { label: 'B', description: 'b' }] }] };
  const rec3 = path.join(bridge, 'rec3.jsonl');
  fs.writeFileSync(rec3, toolUse('q1', 'AskUserQuestion', q, new Date().toISOString()));
  const h3 = start('question_hook.js', { session_id: 's3', transcript_path: rec3, hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', tool_input: q });
  await sleep(1500);
  check('question: waiting with the question on screen', alive(h3.child.pid) && fs.existsSync(path.join(bridge, 'question.json')), fs.readdirSync(bridge).join(','));
  fs.appendFileSync(rec3, result('q1', new Date().toISOString(), 'User has answered your questions'));
  t = await within(h3.ended, 4000);
  check('question: answered in VS Code -> hook ends', t !== null, 'still waiting');
  check('question: says nothing to Claude', h3.out() === '', h3.out());
  check('question: box removed from the player', !fs.existsSync(path.join(bridge, 'question.json')), 'question.json left');

  // 4. The asking program ends (a closed chat): the hook stops by itself.
  for (const hook of ['permission_hook.js', 'question_hook.js']) {
    const payload = hook === 'question_hook.js'
      ? { session_id: 's4', hook_event_name: 'PermissionRequest', tool_name: 'AskUserQuestion', tool_input: q }
      : { session_id: 's4', tool_name: 'Bash', tool_input: { command: 'echo hi' } };
    const asker = spawn(process.execPath, ['-e', `const c=require('child_process').spawn(process.execPath,[${JSON.stringify(path.join(root, hook))}],{stdio:['pipe','ignore','ignore'],detached:true,windowsHide:true});c.stdin.end(${JSON.stringify(JSON.stringify(payload))});console.log(c.pid);setInterval(()=>{},1000);`], { env });
    const hookPid = await new Promise((r) => asker.stdout.once('data', (d) => r(Number(String(d).trim()))));
    await sleep(3500); // lets the hook find who asked (one PowerShell look-up)
    check(`${hook}: waiting while the chat is there`, alive(hookPid), 'ended early');
    const killedAt = Date.now();
    asker.kill();
    let gone = 0;
    while (Date.now() - killedAt < 8000) { if (!alive(hookPid)) { gone = Date.now(); break; } await sleep(100); }
    check(`${hook}: chat ended -> hook ends within 4 s`, gone && gone - killedAt < 4000, gone ? `${gone - killedAt} ms` : 'still running');
    if (!gone) try { process.kill(hookPid); } catch {}
  }
  check('log notes the ended chat', /the chat that asked has ended/.test(log()), 'no note');

  clearInterval(keepOpen);
  fs.rmSync(bridge, { recursive: true, force: true });
  console.log(`\n${checks - fails} of ${checks} checks passed`);
  process.exit(fails ? 1 : 0);
})();
