// Chats inside WSL Linux (sessions_scan.js). Part 1 runs the scanner's real
// WSL code against a stand-in wsl.exe (a Node script that answers like the
// real one, in UTF-16 or UTF-8) and stand-in folders for \\wsl.localhost and
// \\wsl$. Part 2 only READS this laptop's real WSL: the real `wsl -l` answer,
// the real \\wsl.localhost share, and that nothing stopped gets started.
//   node selftest/wsl_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'wsl-test-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); } };
const mk = (dir, id, text, cwd) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, id + '.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd, entrypoint: 'cli', message: { role: 'user', content: text } }) + '\n'); };
const own = path.join(work, 'own'); const bridge = path.join(work, 'b'); fs.mkdirSync(bridge);
mk(path.join(own, 'C--me'), 'mine', 'On this laptop', 'C:\\me');
const share = path.join(work, 'wsl.localhost'); const oldShare = path.join(work, 'wsl$');
const P = (...p) => path.join(...p, '.claude', 'projects');
mk(path.join(P(share, 'Ubuntu-24.04', 'home', 'ana'), '-home-ana-site'), 'ubuntu-ana', 'Ana in Ubuntu', '/home/ana/site');
mk(path.join(P(share, 'Ubuntu-24.04', 'home', 'bo'), '-home-bo-api'), 'ubuntu-bo', 'Bo in Ubuntu', '/home/bo/api');
mk(path.join(P(share, 'Ubuntu-24.04', 'root'), '-srv-ops'), 'ubuntu-root', 'Root in Ubuntu', '/srv/ops');
fs.mkdirSync(path.join(share, 'Debian', 'home', 'nobody'), { recursive: true });           // running, no Claude
mk(path.join(P(share, 'docker-desktop', 'root'), '-x'), 'docker', 'Docker inside', '/x');    // never listed
mk(path.join(P(share, 'Stopped', 'home', 'zed'), '-home-zed'), 'stopped', 'Stopped Linux', '/home/zed'); // not running
mk(path.join(P(oldShare, 'Legacy', 'home', 'li'), '-home-li-app'), 'legacy', 'Only on \\\\wsl$', '/home/li/app');
mk(path.join(P(share, 'Unicodé Linux', 'home', 'ü'), '-home-ü'), 'unicode', 'Unicode names', '/home/ü');

const fake = path.join(work, 'fake_wsl.js');
fs.writeFileSync(fake, `const fs = require('fs');
fs.appendFileSync(${JSON.stringify(path.join(work, 'calls.txt'))}, process.argv.slice(2).join(' ') + '\\n');
if (process.env.FAKE_WSL_FAIL) { process.stdout.write(Buffer.from('Windows Subsystem for Linux has no installed distributions.\\r\\n', 'utf16le')); process.exit(1); }
const text = (process.env.FAKE_WSL_NAMES || '').split(',').join('\\r\\n') + '\\r\\n';
process.stdout.write(process.env.FAKE_WSL_UTF8 ? Buffer.from(text, 'utf8') : Buffer.from(text, 'utf16le'));`);
const env0 = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1', MINI_PLAYER_SETTINGS: path.join(work, 'none.json'), MINI_PLAYER_WSL_EXE: fake, MINI_PLAYER_WSL_SHARES: [share, oldShare].join(path.delimiter) };
delete env0.MINI_PLAYER_NO_WSL; delete env0.MINI_PLAYER_EXTRA_PROJECTS;
const scan = (env) => { const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'sessions_scan.js'), '--once', '--projects', own, '--bridge', bridge], { encoding: 'utf8', env: { ...env0, ...env } }); try { return JSON.parse(r.stdout).chats; } catch { return [{ id: 'BROKEN ' + r.stderr.slice(0, 200) }]; } };
const ids = (c) => c.map((x) => x.id).sort().join(',');
const NAMES = 'Ubuntu-24.04,Debian,docker-desktop,docker-desktop-data,Legacy,Unicodé Linux';

// ---------------------------------------------------------------- part 1: stand-in WSL
let c = scan({ FAKE_WSL_NAMES: NAMES });
check('a one-shot scan already has the WSL chats (it waits for wsl.exe)', c.some((x) => x.id === 'ubuntu-ana'), ids(c));
check('every user\'s home and root, every running Linux, plus \\\\wsl$ for an old one; Docker and stopped ones left out', ids(c) === 'legacy,mine,ubuntu-ana,ubuntu-bo,ubuntu-root,unicode', ids(c));
const ana = c.find((x) => x.id === 'ubuntu-ana');
check('a WSL chat keeps its Linux folder and project name', ana && ana.cwd === '/home/ana/site' && ana.project === 'site', JSON.stringify(ana && { cwd: ana.cwd, project: ana.project }));
check('a WSL chat\'s record path is the \\\\wsl.localhost one (so the player can open it)', ana && ana.path.startsWith(share), ana && ana.path);
check('the title comes from the WSL record', ana && /Ana in Ubuntu/.test(ana.title), ana && ana.title);
const calls = fs.readFileSync(path.join(work, 'calls.txt'), 'utf8').trim().split('\n');
check('only RUNNING Linuxes are asked for (-l --running -q; nothing is started)', calls.every((l) => l === '-l --running -q'), calls.join(' | '));
c = scan({ FAKE_WSL_NAMES: NAMES, FAKE_WSL_UTF8: '1' });
check('WSL answering in UTF-8 (WSL_UTF8=1) is read too, with accents', ids(c) === 'legacy,mine,ubuntu-ana,ubuntu-bo,ubuntu-root,unicode', ids(c));
c = scan({ FAKE_WSL_FAIL: '1' });
check('no Linux installed (wsl.exe says so and fails): only this computer\'s chats, no error', ids(c) === 'mine', ids(c));
c = scan({ FAKE_WSL_NAMES: '' });
check('no Linux running: only this computer\'s chats', ids(c) === 'mine', ids(c));
c = scan({ FAKE_WSL_NAMES: NAMES, MINI_PLAYER_NO_WSL: '1' });
check('MINI_PLAYER_NO_WSL turns WSL off', ids(c) === 'mine', ids(c));
c = scan({ FAKE_WSL_NAMES: NAMES, MINI_PLAYER_WSL_EXE: path.join(work, 'missing.js') });
check('a broken wsl.exe does not break the scan', ids(c) === 'mine', ids(c));
// The running scanner (as mirror_web.js / mirror.js use it): found in the background.
const mod = path.join(work, 'mod.js');
fs.writeFileSync(mod, `const s = require(${JSON.stringify(path.join(__dirname, '..', 'sessions_scan.js'))}); s.configure({ projects: ${JSON.stringify(own)}, bridge: ${JSON.stringify(bridge)} });
const first = s.scan().map((x) => x.id); setTimeout(() => { console.log(JSON.stringify({ first, later: s.scan().map((x) => x.id) })); process.exit(0); }, 2500);`);
const m = spawnSync(process.execPath, [mod], { encoding: 'utf8', env: { ...env0, FAKE_WSL_NAMES: NAMES } });
let mr = {}; try { mr = JSON.parse(m.stdout); } catch {}
check('running scanner: WSL chats arrive within seconds after it starts', (mr.later || []).includes('ubuntu-ana') && (mr.later || []).includes('legacy'), m.stdout + m.stderr.slice(0, 200));

// ---------------------------------------------------------------- part 2: this laptop's real WSL (read only)
if (process.platform === 'win32') {
  const t0 = Date.now();
  const real = spawnSync('wsl.exe', ['-l', '-v'], { encoding: 'buffer', windowsHide: true, timeout: 10000 });
  const states = () => { const r = spawnSync('wsl.exe', ['-l', '-v'], { encoding: 'buffer', windowsHide: true, timeout: 10000 }); return (r.stdout || Buffer.alloc(0)).toString('utf16le').replace(/\0/g, ''); };
  if (real.status === 0) {
    const before = states();
    const env = { ...env0 }; delete env.MINI_PLAYER_WSL_EXE; delete env.MINI_PLAYER_WSL_SHARES;
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'sessions_scan.js'), '--once', '--projects', own, '--bridge', bridge], { encoding: 'utf8', env });
    let rc = []; try { rc = JSON.parse(r.stdout).chats; } catch {}
    console.log(`      real WSL here: ${before.split(/\r?\n/).slice(1).map((l) => l.trim()).filter(Boolean).join(' | ')}; one-shot scan took ${Date.now() - t0} ms`);
    check('real: the scan with the real wsl.exe works and finds no chats in Docker\'s Linux', ids(rc) === 'mine', ids(rc) + r.stderr.slice(0, 200));
    check('real: no stopped Linux was started by the scan', states() === before, before + ' => ' + states());
    let share = null; try { share = fs.readdirSync('\\\\wsl.localhost\\docker-desktop').length; } catch (e) { share = e.code; }
    check('real: Node can read a running Linux\'s files through \\\\wsl.localhost', typeof share === 'number' && share > 0, share);
  } else console.log('      (no WSL on this computer: real checks skipped)');
}
setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 300);
console.log(`wsl: ${checks} checks, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
