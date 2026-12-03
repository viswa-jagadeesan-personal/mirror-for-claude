// update.js: newer-version check (stand-in server, kept answer, offline), install kinds, plugin answer.
//   node selftest/update_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const root = path.join(__dirname, '..');
const cleanup = (() => { try { return require('./cleanup.js'); } catch { return null; } })();

let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : ''}`); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-update-'));
const bridge = path.join(tmp, 'bridge');
const ours = require(path.join(root, 'package.json')).version;
const bump = ours.split('.').map(Number); bump[2]++;
let serve = bump.join('.'); let hits = 0;
const server = http.createServer((q, s) => { hits++; s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify({ name: 'mirror-for-claude', version: serve })); });

// Not spawnSync: the stand-in server runs in this process and must answer meanwhile.
const node = (args, env) => new Promise((done) => {
  const c = spawn(process.execPath, [path.join(root, 'update.js'), ...args], { env: { ...process.env, MINI_PLAYER_BRIDGE: bridge, MIRROR_NO_UPDATE_CHECK: '', ...env }, windowsHide: true });
  let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; });
  c.on('close', () => { try { done(JSON.parse(out)); } catch { done({ raw: out }); } });
});

server.listen(0, '127.0.0.1', async () => {
  try {
    const url = `http://127.0.0.1:${server.address().port}/latest`;
    const env = { MIRROR_UPDATE_URL: url, MIRROR_UPDATE_KIND: 'npm' };
    let r = await node(['--fresh'], env);
    check('a newer version on the server is found', r.newer === true && r.latest === serve && r.current === ours, r);
    check('npm copy: the way to update is npx', r.kind === 'npm' && /npx mirror-for-claude@latest setup/.test(r.how), r);
    const before = hits;
    r = await node([], env);
    check('the answer is kept (no second request within 6 h)', hits === before && r.newer === true, { hits, before, r });
    serve = ours;
    r = await node(['--fresh'], env);
    check('the same version is not newer', r.newer === false && r.latest === ours, r);
    serve = '0.0.1';
    r = await node(['--fresh'], env);
    check('an older version on the server is not newer', r.newer === false, r);
    r = await node(['--fresh'], { ...env, MIRROR_UPDATE_URL: 'http://127.0.0.1:1/none' });
    check('offline: no version, not newer, no crash', r.newer === false && r.latest === '', r);
    const memo = JSON.parse(fs.readFileSync(path.join(bridge, 'update_check.json'), 'utf8'));
    check('the kept answer has the address and the time', memo.repo && typeof memo.at === 'number', memo);

    const U = require(path.join(root, 'update.js'));
    check('version order: 1.5.10 is newer than 1.5.9', U.newer('1.5.10', '1.5.9') && !U.newer('1.5.9', '1.5.10'));
    check('version order: a -beta suffix counts as the same numbers', !U.newer('1.5.0', '1.5.0-beta') && U.newer('1.5.1', '1.5.0-beta'));
    const plug = path.join(tmp, 'claude', 'plugins', 'cache', 'mirror-for-claude');
    fs.mkdirSync(plug, { recursive: true });
    const saved = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'claude');
    const savedKind = process.env.MIRROR_UPDATE_KIND; delete process.env.MIRROR_UPDATE_KIND;
    check('a copy inside Claude\'s plugins folder is a plugin', U.kind(plug) === 'plugin', U.kind(plug));
    const gitCopy = path.join(tmp, 'gitcopy'); fs.mkdirSync(path.join(gitCopy, '.git'), { recursive: true });
    check('a copy with .git is a git copy', U.kind(gitCopy) === 'git', U.kind(gitCopy));
    check('any other copy is updated through npm', U.kind(path.join(tmp, 'zip')) === 'npm');
    check('git copies read GitHub, others npm\'s registry', /raw\.githubusercontent\.com\/.+\/main\/package\.json$/.test(U.source('git')) && /registry\.npmjs\.org\/mirror-for-claude\/latest$/.test(U.source('npm')), [U.source('git'), U.source('npm')]);
    if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved;
    if (savedKind !== undefined) process.env.MIRROR_UPDATE_KIND = savedKind;
    r = await node(['--run'], { MIRROR_UPDATE_KIND: 'plugin' });
    check('plugin copy: --run only says the Claude Code command', r.ok === false && /\/plugin marketplace update mirror-for-claude/.test(r.words), r);
  } catch (e) { check('crashed', false, e.stack); }
  server.close();
  if (cleanup) cleanup(tmp); else try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.log(`update: ${checks} checks, ${fails} failed`);
  process.exit(fails ? 1 : 0);
});
