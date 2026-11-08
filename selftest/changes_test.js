// The "Changes of the last task" view: files changed since the task's
// snapshot, each with its diff, Keep or Put back one at a time. A temporary
// git project only.   node selftest/changes_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'changes-test-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const repo = path.join(work, 'repo'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(repo); fs.mkdirSync(bridge);
process.env.MINI_PLAYER_BRIDGE = bridge;
const smart = require('../smart.js');
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); } };
const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const w = (f, t) => { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), t); };
// Line ends as git writes them on this computer (CRLF with core.autocrlf on Windows) count the same.
const r = (f) => { try { return fs.readFileSync(path.join(repo, f), 'utf8').replace(/\r\n/g, '\n'); } catch { return null; } };

(async () => {
  git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
  w('a.txt', 'one\ntwo\nthree\n'); w('c.txt', 'to be deleted\n'); w('img.bin', Buffer.from([0, 1, 2, 3, 255]));
  git('add', '.'); git('commit', '-q', '-m', 'start');
  const snap = smart.snapshot(repo, 'sess', 'Make the page nicer');
  check('a snapshot is saved before the task', snap.ok && snap.id);
  // The task.
  w('a.txt', 'one\nTWO\nthree\nfour\n'); w('src/b.txt', 'new file\n'); fs.unlinkSync(path.join(repo, 'c.txt')); fs.writeFileSync(path.join(repo, 'img.bin'), Buffer.from([9, 9, 9]));
  let c = smart.changes(snap.id);
  const by = Object.fromEntries(c.files.map((f) => [f.file, f]));
  check('lists the four files with what happened to each', c.files.length === 4 && by['a.txt'].status === 'changed' && by['src/b.txt'].status === 'added' && by['c.txt'].status === 'deleted' && by['img.bin'].status === 'changed', JSON.stringify(c.files.map((f) => [f.file, f.status])));
  check('a.txt: the diff shows -two +TWO +four, counts 2 added 1 removed', /^-two$/m.test(by['a.txt'].diff) && /^\+TWO$/m.test(by['a.txt'].diff) && /^\+four$/m.test(by['a.txt'].diff) && by['a.txt'].plus === 2 && by['a.txt'].minus === 1, by['a.txt'].diff);
  check('a binary file is marked binary, no text shown', by['img.bin'].binary === true && by['img.bin'].diff === '');
  check('the label and time of the task come with it', c.label === 'Make the page nicer' && c.time);
  // Keep.
  smart.keepFile(snap.id, 'src/b.txt');
  check('Keep: the file is marked kept (and stays as it is)', smart.changes(snap.id).files.find((f) => f.file === 'src/b.txt').kept === true && r('src/b.txt') === 'new file\n');
  // Put back, one file at a time.
  let p = smart.putBack(snap.id, 'a.txt');
  check('Put back a changed file: its old text returns', p.ok && r('a.txt') === 'one\ntwo\nthree\n' && p.backupId, JSON.stringify(p));
  check('...and only that file (the others keep the task\'s version)', r('src/b.txt') === 'new file\n' && r('c.txt') === null);
  p = smart.putBack(snap.id, 'src/b.txt');
  check('Put back a new file: it is removed, with its empty folder', p.ok && p.was === 'added' && r('src/b.txt') === null && !fs.existsSync(path.join(repo, 'src')));
  p = smart.putBack(snap.id, 'c.txt');
  check('Put back a deleted file: it comes back', p.ok && r('c.txt') === 'to be deleted\n');
  c = smart.changes(snap.id);
  check('afterwards only the binary file is still changed', c.files.length === 1 && c.files[0].file === 'img.bin', JSON.stringify(c.files.map((f) => f.file)));
  // The put-back itself can be undone: its backup snapshot holds the task's a.txt.
  const backups = smart.snapshots(repo).filter((s) => /before putting back a\.txt/.test(s.label));
  check('each put-back first saves how things were (so it can be undone)', backups.length === 1);
  smart.undo(backups[0].id);
  check('undoing that brings the task\'s a.txt back', r('a.txt') === 'one\nTWO\nthree\nfour\n');
  // Refusals.
  let err = ''; try { smart.putBack(snap.id, '../outside.txt'); } catch (e) { err = e.message; }
  check('a path outside the project is refused', /not changed by the task|outside/.test(err), err);
  err = ''; try { smart.putBack(snap.id, 'never-touched.txt'); } catch (e) { err = e.message; }
  check('a file the task did not change is refused', /not changed by the task/.test(err), err);
  err = ''; try { smart.changes('nope'); } catch (e) { err = e.message; }
  check('an unknown snapshot: a plain error', /not found/.test(err));
  // Through the browser player: the phone may look, not put back.
  const projects = path.join(work, 'p'); const pf = path.join(projects, 'C--repo'); fs.mkdirSync(pf, { recursive: true });
  fs.writeFileSync(path.join(pf, 's.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: repo, entrypoint: 'claude-vscode', message: { role: 'user', content: 'go' } }) + '\n');
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1', MIRROR_LAN_ADDRESSES: '127.0.0.2' } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await new Promise((res) => setTimeout(res, 100));
  try {
    const u = new URL(/MIRROR_WEB_URL (\S+)/.exec(said)[1]); const k = u.searchParams.get('t');
    const post = async (origin, key, body) => (await fetch(`${origin}/smart?t=${key}`, { method: 'POST', headers: { 'X-Mirror-Key': key }, body: JSON.stringify(body) })).json();
    await fetch(`${u.origin}/state?t=${k}`);
    let j = await post(u.origin, k, { action: 'changes' });
    check('browser: the newest snapshot of the chat\'s project is shown', j.ok && j.changes.files.some((f) => f.file === 'a.txt'), JSON.stringify(j).slice(0, 300));
    await post(u.origin, k, { action: 'undoFile', id: j.changes.id, file: 'a.txt' });
    check('browser: Put back works from this computer', r('a.txt') === 'one\ntwo\nthree\n');
    await fetch(`${u.origin}/lan?t=${k}`, { method: 'POST', headers: { 'X-Mirror-Key': k }, body: JSON.stringify({ on: true }) });
    const lan = new URL((await (await fetch(`${u.origin}/lan?t=${k}`)).json()).urls[0]); const lk = lan.searchParams.get('t');
    j = await post(lan.origin, lk, { action: 'changes' });
    check('phone: may look at the changes', j.ok === true);
    j = await post(lan.origin, lk, { action: 'undoFile', id: j.changes.id, file: 'img.bin' });
    check('phone: may not put files back', j.ok === false && /only on the computer/.test(j.error), JSON.stringify(j));
  } catch (e) { check('browser part ran', false, e.stack); }
  server.kill();
  setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 800);
  console.log(`changes: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
