// Only one chat scanner may run: when two start close together (as after a
// player restart), the one not named in sessions_scan.pid stops by itself.
// Uses a throwaway bridge folder. Usage: node scanner_single_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-single-'));
require('./cleanup.js')(dir);   // deleted when the test ends, pass or fail (no leftovers)
const bridge = path.join(dir, 'bridge'); const projects = path.join(dir, 'projects');
fs.mkdirSync(bridge, { recursive: true }); fs.mkdirSync(projects, { recursive: true });
const alive = path.join(bridge, 'player_alive.txt');
const keepAlive = setInterval(() => fs.writeFileSync(alive, String(Date.now())), 500);
fs.writeFileSync(alive, '1');
const start = () => spawn(process.execPath, [path.join(__dirname, '..', 'sessions_scan.js'), '--bridge', bridge, '--projects', projects], { stdio: 'ignore', windowsHide: true });
const runs = (p) => { try { process.kill(p.pid, 0); return true; } catch { return false; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0, failed = 0;
const check = (ok, what) => { checks++; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`); };
(async () => {
  const a = start(); await wait(1500);
  check(runs(a), 'first scanner runs');
  check(fs.readFileSync(path.join(bridge, 'sessions_scan.pid'), 'utf8') === String(a.pid), 'first scanner is named in the pid file');
  const b = start(); await wait(1500);
  check(runs(a) && !runs(b), 'a second normal start leaves at once');
  // The race: the pid file is gone when the next one starts.
  fs.unlinkSync(path.join(bridge, 'sessions_scan.pid'));
  const c = start(); await wait(2500);
  const owner = Number(fs.readFileSync(path.join(bridge, 'sessions_scan.pid'), 'utf8'));
  check([a.pid, c.pid].filter((p) => p === owner).length === 1, 'one of them is named in the pid file');
  check([a, c].filter(runs).length === 1, `after the race only one runs (${[a, c].filter(runs).map((p) => p.pid)})`);
  check(runs(owner === a.pid ? a : c), 'the one still running is the one named');
  check(fs.existsSync(path.join(bridge, 'sessions.json')), 'the chat list is still written');
  clearInterval(keepAlive);
  for (const p of [a, b, c]) { try { p.kill(); } catch {} }
  await wait(300);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  console.log(`scanner single: ${checks} checks, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
