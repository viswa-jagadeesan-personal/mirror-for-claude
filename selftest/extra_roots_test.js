// Chats from other places: extra folders (setting "extraProjects" or
// MINI_PLAYER_EXTRA_PROJECTS), such as another computer's ~/.claude/projects
// mounted over SSH or a dev container's folder.   node selftest/extra_roots_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'extra-roots-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); } };
const mk = (dir, id, text, cwd) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, id + '.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd, entrypoint: 'cli', message: { role: 'user', content: text } }) + '\n'); };
const own = path.join(work, 'own'); const ssh = path.join(work, 'ssh'); const box = path.join(work, 'container'); const bridge = path.join(work, 'b');
fs.mkdirSync(bridge);
mk(path.join(own, 'C--me'), 'mine', 'On this laptop', 'C:\\me');
mk(path.join(ssh, '-home-ana-site'), 'remote', 'Over SSH', '/home/ana/site');
mk(path.join(box, '-workspaces-app'), 'devc', 'In a dev container', '/workspaces/app');
const scan = (env) => JSON.parse(spawnSync(process.execPath, [path.join(__dirname, '..', 'sessions_scan.js'), '--once', '--projects', own, '--bridge', bridge], { encoding: 'utf8', env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1', MINI_PLAYER_NO_WSL: '1', MINI_PLAYER_SETTINGS: path.join(work, 'none.json'), ...env } }).stdout).chats;

let c = scan({});
check('only this computer by default', c.length === 1 && c[0].id === 'mine', c.map((x) => x.id).join(','));
c = scan({ MINI_PLAYER_EXTRA_PROJECTS: [ssh, box].join(path.delimiter) });
check('extra folders from the variable: all three chats', c.length === 3, c.map((x) => x.id).join(','));
const r = c.find((x) => x.id === 'remote');
check('a remote chat keeps its own project name (from its Linux folder)', r && r.project === 'site' && r.cwd === '/home/ana/site', JSON.stringify(r));
fs.writeFileSync(path.join(work, 's.json'), JSON.stringify({ extraProjects: [box, ''] }));
c = scan({ MINI_PLAYER_SETTINGS: path.join(work, 's.json') });
check('extra folders from the setting', c.length === 2 && c.some((x) => x.id === 'devc'), c.map((x) => x.id).join(','));
c = scan({ MINI_PLAYER_EXTRA_PROJECTS: [path.join(work, 'missing'), ssh, ssh].join(path.delimiter) });
check('a missing folder is skipped, a folder named twice counted once', c.length === 2, c.map((x) => x.id).join(','));
const code = fs.readFileSync(path.join(__dirname, '..', 'sessions_scan.js'), 'utf8');
check('WSL: only RUNNING Linux systems are asked (never woken), Docker\'s own skipped, every 30 s', /'-l', '--running', '-q'/.test(code) && /docker-desktop/.test(code) && /< 30000/.test(code));

// ---- helper agents and background commands under their chat
const H = path.join(work, 'helpers', 'C--h'); fs.mkdirSync(H, { recursive: true });
const ts = (s) => new Date(Date.now() - s * 1000).toISOString();
const lines = [
  { type: 'user', timestamp: ts(60), cwd: 'C:\\h', message: { role: 'user', content: 'Build it all' } },
  { type: 'assistant', timestamp: ts(55), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'npm run build', description: 'Build the site', run_in_background: true } }] } },
  { type: 'user', timestamp: ts(54), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'u1', content: 'Command running in background with ID: b1. Output is being written to: x' }] } },
  { type: 'assistant', timestamp: ts(50), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u2', name: 'Agent', input: { description: 'Write the QR maker', run_in_background: true } }] } },
  { type: 'user', timestamp: ts(49), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'u2', content: [{ type: 'text', text: 'Async agent launched successfully.\nagentId: a9 (internal ID)' }] }] } },
  { type: 'assistant', timestamp: ts(40), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'u3', name: 'Agent', input: { description: 'Check the phone page' } }] } },
];
fs.writeFileSync(path.join(H, 'h1.jsonl'), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
const scanH = () => JSON.parse(spawnSync(process.execPath, [path.join(__dirname, '..', 'sessions_scan.js'), '--once', '--projects', path.join(work, 'helpers'), '--bridge', bridge], { encoding: 'utf8', env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1', MINI_PLAYER_NO_WSL: '1' } }).stdout).chats[0];
let h = scanH();
const names = (h.helpers || []).map((x) => `${x.kind}:${x.text}`).sort().join(' | ');
check('helpers: an agent Claude waits for, a background agent and a background command', names === 'agent:Check the phone page | agent:Write the QR maker | command:Build the site', names);
fs.appendFileSync(path.join(H, 'h1.jsonl'), JSON.stringify({ type: 'user', timestamp: ts(5), message: { role: 'user', content: '<task-notification>\n<task-id>b1</task-id>\n<status>completed</status>\n<summary>done</summary>\n</task-notification>' } }) + '\n');
h = scanH();
check('helpers: a background job that reported "completed" is gone', !(h.helpers || []).some((x) => x.text === 'Build the site') && (h.helpers || []).some((x) => x.text === 'Write the QR maker'), JSON.stringify(h.helpers));
const term = spawnSync(process.execPath, [path.join(__dirname, '..', 'mirror.js'), '--once', '--no-color', '--width', '80', '--height', '30', '--projects', path.join(work, 'helpers'), '--bridge', bridge], { encoding: 'utf8', env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1' } }).stdout;
check('helpers: the terminal player shows them as a tree under the chat', /↳ Agent: Write the QR maker/.test(term), term.slice(0, 500));

// ---- a watched folder names each changed record (hint): a helper agent's own record
// (<folder>/<id>/subagents/agent-*.jsonl) must never become a chat to follow.
{
  Object.assign(process.env, { MINI_PLAYER_NO_CODEX: '1', MINI_PLAYER_NO_WSL: '1', MINI_PLAYER_SETTINGS: path.join(work, 'none.json') });
  const P = path.join(work, 'hinted'); const F = path.join(P, 'C--w');
  mk(F, 'top', 'Main chat', 'C:\\w');
  const scanner = require('../sessions_scan.js');
  scanner.configure({ projects: P, bridge }); scanner.watching(true);
  let ids = scanner.scan().map((x) => x.id);
  check('hint: the chat is listed', ids.join(',') === 'top', ids.join(','));
  const sub = path.join(F, 'top', 'subagents');
  mk(sub, 'agent-a1', 'Helper agent work', 'C:\\w');
  const later = new Date(Date.now() + 2000); fs.utimesSync(path.join(sub, 'agent-a1.jsonl'), later, later);
  scanner.hint(path.join(sub, 'agent-a1.jsonl'));
  scanner.hint(path.join(P, 'loose.jsonl'));
  ids = scanner.scan().map((x) => x.id);
  check('hint: a helper agent\'s record (subagents/agent-*.jsonl) is not taken as a chat', ids.join(',') === 'top', ids.join(','));
  mk(F, 'second', 'New chat', 'C:\\w');
  scanner.hint(path.join(F, 'second.jsonl'));
  ids = scanner.scan().map((x) => x.id).sort();
  check('hint: a new chat\'s own record is taken at once', ids.join(',') === 'second,top', ids.join(','));
}

try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
console.log(`extra roots: ${checks} checks, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
