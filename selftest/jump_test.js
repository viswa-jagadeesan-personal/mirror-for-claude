// ">_" in the browser player: which command brings a chat's window forward on
// Windows, macOS and Linux (dry run: the command is returned, not run), that a
// folder name can never turn into commands, and that only this computer may
// ask.   node selftest/jump_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const root = path.join(__dirname, '..');
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); } };
const evil = 'C:\\work\\site & calc.exe ; rm -rf ~ $(whoami)';
async function withServer(env, fn) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'jump-test-'));
  require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
  const projects = path.join(work, 'p'); const bridge = path.join(work, 'b');
  const mk = (id, cwd, entrypoint) => { const d = path.join(projects, 'C--x'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, id + '.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd, entrypoint, message: { role: 'user', content: 'hi ' + id } }) + '\n'); return path.join(d, id + '.jsonl'); };
  const files = { vs: mk('vs', 'C:\\work\\site', 'claude-vscode'), cli: mk('cli', '/home/ana/site', 'cli'), bad: mk('bad', evil, 'claude-vscode'), cliBad: mk('clibad', "/home/ana/it's; rm -rf", 'cli') };
  fs.mkdirSync(bridge);
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1', MIRROR_JUMP_DRYRUN: '1', MIRROR_LAN_ADDRESSES: '127.0.0.2', ...env } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await new Promise((r) => setTimeout(r, 100));
  const u = new URL((/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1]); const key = u.searchParams.get('t');
  await fetch(`${u.origin}/state?t=${key}`);
  const post = async (p, body, origin = u.origin, k = key) => (await fetch(`${origin}${p}?t=${k}`, { method: 'POST', headers: { 'X-Mirror-Key': k, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  try { await fn({ post, files, u, key }); } finally { server.kill(); setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 500); }
}

(async () => {
  await withServer({ MIRROR_JUMP_PLATFORM: 'win32' }, async ({ post, files, u, key }) => {
    let r = await post('/jump', { path: files.vs });
    check('Windows, VS Code chat: VS Code itself with the folder', r.ok && r.cmd === 'Code.exe' && JSON.stringify(r.args) === JSON.stringify(['C:\\work\\site']), JSON.stringify(r));
    r = await post('/jump', { path: files.bad });
    check('a folder name with & ; $( ) stays ONE argument (never run as commands)', r.ok && r.args.length === 1 && r.args[0] === evil, JSON.stringify(r));
    r = await post('/jump', { path: files.cli });
    check('Windows, terminal chat: the window whose title holds the folder name', r.ok && r.cmd === 'powershell.exe' && /AppActivate\('site'\)/.test(r.args.join(' ')), JSON.stringify(r));
    r = await post('/jump', { path: files.cliBad });
    check("Windows: a ' in the folder name is doubled inside the PowerShell string", r.ok && /AppActivate\('it''s; rm -rf'\)/.test(r.args.join(' ')), JSON.stringify(r));
    r = await post('/jump', { path: 'C:\\nope.jsonl' });
    check('an unknown chat: a plain error', r.ok === false && /not in the list/.test(r.error));
    // From the phone (home network): not allowed.
    await post('/lan', { on: true });
    const lan = await (await fetch(`${u.origin}/lan?t=${key}`)).json();
    const phone = new URL(lan.urls[0]);
    const res = await fetch(`${phone.origin}/jump?t=${phone.searchParams.get('t')}`, { method: 'POST', headers: { 'X-Mirror-Key': phone.searchParams.get('t') }, body: JSON.stringify({ path: files.vs }) });
    check('a phone cannot move windows on the computer', res.status === 404, res.status);
  });
  await withServer({ MIRROR_JUMP_PLATFORM: 'darwin', MIRROR_JUMP_APP: 'iTerm2' }, async ({ post, files }) => {
    let r = await post('/jump', { path: files.vs });
    check('macOS, VS Code chat: code <folder>', r.cmd === 'code' && r.args[0] === 'C:\\work\\site', JSON.stringify(r));
    r = await post('/jump', { path: files.cli });
    check('macOS, terminal chat: brings iTerm2 forward when it runs', r.cmd === 'osascript' && r.args[1] === 'tell application "iTerm2" to activate', JSON.stringify(r));
  });
  await withServer({ MIRROR_JUMP_PLATFORM: 'linux', MIRROR_JUMP_HAS: 'wmctrl' }, async ({ post, files }) => {
    const r = await post('/jump', { path: files.cli });
    check('Linux with wmctrl: wmctrl -a <folder name>', r.cmd === 'wmctrl' && JSON.stringify(r.args) === JSON.stringify(['-a', 'site']), JSON.stringify(r));
  });
  await withServer({ MIRROR_JUMP_PLATFORM: 'linux' }, async ({ post, files }) => {
    const r = await post('/jump', { path: files.cli });
    check('Linux without wmctrl: xdotool search --name <folder> windowactivate', r.cmd === 'xdotool' && r.args.join(' ') === 'search --name site windowactivate', JSON.stringify(r));
  });
  const page = fs.readFileSync(path.join(root, 'mirror_web.html'), 'utf8');
  check('page: >_ asks for the jump, only on this computer', /data-jump=/.test(page) && /onThisComputer \? '<button class="jump" data-jump/.test(page));
  console.log(`jump: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
