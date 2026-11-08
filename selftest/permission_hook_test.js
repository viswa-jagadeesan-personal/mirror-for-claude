// Tests permission_hook.js on its own, in a temporary bridge folder, without
// touching the real player:  node selftest\permission_hook_test.js
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const hook = path.join(__dirname, '..', 'permission_hook.js');
let checks = 0, fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name} -> ${detail}`); } else console.log(`PASS  ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(bridge, payload, { waitMs = 4000, onRequest } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [hook], { env: { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: path.join(bridge, 'no-settings.json'), MINI_PLAYER_WAIT_MS: String(waitMs) } });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.on('close', (code) => resolve({ out, code }));
    child.stdin.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    if (onRequest) {
      const started = Date.now();
      const poll = setInterval(() => {
        const file = path.join(bridge, 'permission.json');
        if (fs.existsSync(file)) {
          try { const req = JSON.parse(fs.readFileSync(file, 'utf8')); clearInterval(poll); onRequest(req); } catch {}
        } else if (Date.now() - started > waitMs) clearInterval(poll);
      }, 30);
    }
  });
}

(async () => {
  const bridge = fs.mkdtempSync(path.join(os.tmpdir(), 'perm-hook-'));
  require('./cleanup.js')(bridge);   // deleted when the test ends, pass or fail (no leftovers)
  const alive = path.join(bridge, 'player_alive.txt');
  const answer = (id, action, message) => fs.writeFileSync(path.join(bridge, 'permission_answer.json'), JSON.stringify({ id, action, message }));
  const bash = { session_id: 's1', cwd: 'C:\\p', hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -rf build', description: 'Delete the build folder' }, permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'rm -rf build' }], behavior: 'allow', destination: 'session' }] };

  // 1. Player closed: nothing printed, VS Code asks.
  let r = await run(bridge, bash);
  check('player closed -> no output', r.out === '', r.out);

  // 2. Player open, Allow.
  const keepAlive = setInterval(() => fs.writeFileSync(alive, 'x'), 1000); fs.writeFileSync(alive, 'x');
  let seen = null;
  r = await run(bridge, bash, { onRequest: (req) => { seen = req; answer(req.id, 'allow'); } });
  check('request written with plain words', seen && seen.words === 'Delete the build folder' && seen.tool === 'Bash' && seen.canAlways === true, JSON.stringify(seen));
  let d = JSON.parse(r.out || '{}').hookSpecificOutput;
  check('allow -> behavior allow', d && d.hookEventName === 'PermissionRequest' && d.decision.behavior === 'allow' && !d.decision.updatedPermissions, r.out);
  check('files tidied after allow', !fs.existsSync(path.join(bridge, 'permission.json')) && !fs.existsSync(path.join(bridge, 'permission_answer.json')), fs.readdirSync(bridge).join(','));

  // 3. Always allow passes the suggestions back.
  r = await run(bridge, bash, { onRequest: (req) => answer(req.id, 'always') });
  d = JSON.parse(r.out || '{}').hookSpecificOutput;
  check('always -> updatedPermissions = suggestions', d && d.decision.behavior === 'allow' && JSON.stringify(d.decision.updatedPermissions) === JSON.stringify(bash.permission_suggestions), r.out);

  // 4. Always with no suggestions falls back to a plain allow.
  const edit = { ...bash, tool_name: 'Edit', tool_input: { file_path: 'C:\\p\\src\\a.ts', old_string: 'a', new_string: 'b' }, permission_suggestions: undefined };
  r = await run(bridge, edit, { onRequest: (req) => { seen = req; answer(req.id, 'always'); } });
  d = JSON.parse(r.out || '{}').hookSpecificOutput;
  check('edit words', seen && seen.words === 'Change a.ts' && seen.canAlways === false, JSON.stringify(seen));
  check('always without suggestions -> plain allow', d && d.decision.behavior === 'allow' && !d.decision.updatedPermissions, r.out);

  // 5. Deny with a message.
  r = await run(bridge, bash, { onRequest: (req) => answer(req.id, 'deny', 'Use the clean script instead') });
  d = JSON.parse(r.out || '{}').hookSpecificOutput;
  check('deny -> message passed', d && d.decision.behavior === 'deny' && d.decision.message === 'Use the clean script instead', r.out);
  r = await run(bridge, bash, { onRequest: (req) => answer(req.id, 'deny', '') });
  d = JSON.parse(r.out || '{}').hookSpecificOutput;
  check('deny without message -> default reason', d && d.decision.behavior === 'deny' && /denied/.test(d.decision.message), r.out);

  // 6. Pass (answered in VS Code): no output.
  r = await run(bridge, bash, { onRequest: (req) => answer(req.id, 'pass') });
  check('pass -> no output', r.out === '', r.out);

  // 7. A different id in the answer file is ignored until timeout.
  r = await run(bridge, bash, { waitMs: 900, onRequest: () => answer('someone-else', 'allow') });
  check('foreign answer ignored, timeout -> no output', r.out === '', r.out);
  try { fs.unlinkSync(path.join(bridge, 'permission_answer.json')); } catch {}

  // 8. AskUserQuestion and junk input are left alone at once.
  const t0 = Date.now();
  r = await run(bridge, { ...bash, tool_name: 'AskUserQuestion' });
  check('AskUserQuestion ignored quickly', r.out === '' && Date.now() - t0 < 1500, `${r.out} ${Date.now() - t0}ms`);
  r = await run(bridge, 'not json');
  check('junk input -> no output, no crash', r.out === '' && r.code === 0, `${r.out} code ${r.code}`);

  // 9. Player closes while waiting: gives up quickly.
  clearInterval(keepAlive);
  fs.writeFileSync(alive, 'x');
  fs.utimesSync(alive, new Date(Date.now() - 14500), new Date(Date.now() - 14500));
  const t1 = Date.now();
  r = await run(bridge, bash, { waitMs: 10000 });
  check('player closed mid-wait -> leaves it to VS Code within ~1 s', r.out === '' && Date.now() - t1 < 3000, `${Date.now() - t1}ms`);

  // 10. Two requests at once: the second waits, then shows.
  fs.writeFileSync(alive, 'x'); const keep2 = setInterval(() => fs.writeFileSync(alive, 'x'), 1000);
  const order = [];
  const first = run(bridge, bash, { waitMs: 6000, onRequest: (req) => { order.push(req.tool); setTimeout(() => answer(req.id, 'allow'), 400); } });
  await sleep(150);
  const second = run(bridge, edit, { waitMs: 6000 });
  const r1 = await first;
  // answer the second when it appears
  let req2 = null;
  for (let i = 0; i < 60 && !req2; i++) { await sleep(50); try { const q = JSON.parse(fs.readFileSync(path.join(bridge, 'permission.json'), 'utf8')); if (q.tool === 'Edit') req2 = q; } catch {} }
  if (req2) answer(req2.id, 'deny', 'no');
  const r2 = await second;
  clearInterval(keep2);
  check('queued requests: first allowed', JSON.parse(r1.out || '{}').hookSpecificOutput?.decision?.behavior === 'allow', r1.out);
  check('queued requests: second shown after and denied', req2 && JSON.parse(r2.out || '{}').hookSpecificOutput?.decision?.behavior === 'deny', r2.out);

  fs.rmSync(bridge, { recursive: true, force: true });
  console.log(`permission hook: ${checks} checks, ${fails} failed`);
  process.exit(fails ? 1 : 0);
})();
