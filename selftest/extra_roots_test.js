// Chats from other places: extra folders (setting "extraProjects" or
// MINI_PLAYER_EXTRA_PROJECTS), such as another computer's ~/.claude/projects
// mounted over SSH or a dev container's folder.   node selftest/extra_roots_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'extra-roots-'));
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

try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
console.log(`extra roots: ${checks} checks, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
