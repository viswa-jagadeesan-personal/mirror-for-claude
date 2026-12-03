// No leftovers on the phone: the Mirror for Claude app tests wipe the app (pm clear)
// and end with "Forget this computer". Afterwards the app is connected again to
// the person's REAL player (its Phone over Wi-Fi link, from the real bridge),
// exactly as scanning its QR code would, so opening the app goes straight to the
// player as before the tests (2026-11-08: the user found the app asking to log
// in every time, because tests had left it wiped or pointing at test servers).
//   await require('./phone_restore.js').restore(adbPath)   -> { ok, how }
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');

const PKG = 'com.mirrorforclaude.remote';
const realBridge = path.join(__dirname, '..', 'bridge');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const get = (url, key, timeout = 5000) => new Promise((done) => {
  const u = new URL(url);
  const req = http.get({ host: u.hostname, port: u.port, path: `${u.pathname}?t=${key}`, timeout },(res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { try { done(JSON.parse(b)); } catch { done(null); } }); });
  req.on('error', () => done(null)); req.on('timeout', () => { req.destroy(); done(null); });
});

// The real player's Wi-Fi link (not a test server's), or ''.
async function realLink() {
  const inst = readJson(path.join(realBridge, 'mirror_web.json'));
  if (!inst || !inst.url) return '';
  try { process.kill(inst.pid, 0); } catch { return ''; }
  const u = new URL(inst.url); const key = u.searchParams.get('t');
  // A laptop at 100% (a long test run) answered late: 5 s once gave "no link" and left the
  // app on a test server's 127.0.0.1 for good (2026-11-15). Asked up to 3 times, 10 s each.
  let lan = null;
  for (let i = 0; i < 3 && !(lan && lan.on); i++) lan = await get(`${u.origin}/lan`, key, 10000);
  const urls = (lan && lan.on && lan.urls) || [];
  return urls.find((x) => !/\/\/127\.0\.0\.1[:/]/.test(x)) || '';
}

// Tried twice: one failure used to leave the app on a dead 127.0.0.1 link (a test server's,
// reached through the USB cable) with no way back short of a QR scan.
async function restore(adb) {
  phoneLock();   // the runner's own reconnect (a separate program) waits for a running phone test
  let r = await restoreOnce(adb);
  if (!r.ok && !/not installed/.test(r.how)) r = await restoreOnce(adb, 30000);
  return r;
}

async function restoreOnce(adb, waitMs = 10000) {
  const run = (args) => spawnSync(adb, args, { encoding: 'utf8', timeout: 30000, windowsHide: true });
  if (!/package:/.test(run(['shell', `pm path ${PKG}`]).stdout || '')) return { ok: false, how: 'the app is not installed' };
  const link = await realLink();
  if (!link) return { ok: false, how: 'your real player has no Phone over Wi-Fi link running: open the phone window on the computer and scan its QR code once' };
  run(['shell', `am force-stop ${PKG}`]);
  // Alerts keep ringing in the background (tests take the app off this list at their end).
  run(['shell', `dumpsys deviceidle whitelist +${PKG}`]);
  if (Number((run(['shell', 'getprop ro.build.version.sdk']).stdout || '0').trim()) >= 33) run(['shell', `pm grant ${PKG} android.permission.POST_NOTIFICATIONS`]);
  const port = new URL(link).port;
  const phoneLinks = () => process.platform !== 'win32' ? -1 : String(spawnSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8', timeout: 10000, windowsHide: true }).stdout || '').split(/\r?\n/).filter((l) => new RegExp(`:${port}\\s+(\\d+\\.){3}\\d+:\\d+\\s+ESTABLISHED`).test(l) && !/\s127\.0\.0\.1:\d+\s+ESTABLISHED/.test(l)).length;
  // The app was stopped above: its old connections close first.
  for (let i = 0; i < 20 && phoneLinks() > 0; i++) await new Promise((r) => setTimeout(r, 250));
  run(['shell', `am start -W -a android.intent.action.VIEW -d "clauderemote://open?u=${encodeURIComponent(link)}" ${PKG}`]);
  // Windows: the player is open on the phone once the phone holds a connection to the real
  // player's Wi-Fi door (2026-11-15: reading the screen with uiautomator was slow, said "not
  // shown" while it was, and wedged adb). Elsewhere: the screen as before.
  if (phoneLinks() >= 0) {
    for (let i = 0; i < waitMs / 250; i++) {
      if (phoneLinks() > 0) { run(['shell', 'input keyevent KEYCODE_HOME']); return { ok: true, how: `connected again to your real player (${new URL(link).host})` }; }
      await new Promise((r) => setTimeout(r, 250));
    }
    return { ok: false, how: `the app did not connect to your real player within ${waitMs / 1000} s (is the phone on the same Wi-Fi as this computer?)` };
  }
  // Wait until the app shows the player (it checks the link before keeping it).
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const xml = run(['exec-out', 'uiautomator', 'dump', '/dev/tty']).stdout || '';
    if (/Make the phone app ring|Message Claude|Message to Claude|focus or unfocus Claude|Queue another message|CHATS/.test(xml) && !/Paste copied link|Log in again/.test(xml)) {
      run(['shell', 'input keyevent KEYCODE_HOME']);
      return { ok: true, how: `connected again to your real player (${new URL(link).host})` };
    }
    // MIUI's one-time Autostart explanation after a wipe: "Later".
    const later = /text="(Later|LATER)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(xml);
    if (later) run(['shell', `input tap ${(+later[2] + +later[4]) >> 1} ${(+later[3] + +later[5]) >> 1}`]);
  }
  return { ok: false, how: 'the app did not show the player (is the phone on the same Wi-Fi as this computer?)' };
}

// The app's MIUI switches as the user left them (10017 Home screen shortcuts, needed to add
// the widget; 10008 Autostart). Wiping the app (pm clear) resets them to "ask", so every app
// test takes this snapshot first and restore() puts them back (2026-11-12: a test run left
// Home screen shortcuts reset after the user had it allowed).
const MIUI_OPS = [10017, 10008];
// One phone test at a time, across every session on this laptop (2026-11-15: two Claude
// sessions ran the phone app tests at once; each wiped and re-linked the app under the other,
// and 40 checks failed for nothing). Waits while another living test holds the lock (40 min max).
const LOCK = path.join(realBridge, 'phone_test.lock');
function phoneLock() {
  if (phoneLock.held) return;
  const end = Date.now() + 40 * 60000; let said = false;
  for (;;) {
    try { fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' }); break; } catch {}
    const pid = Number(String((() => { try { return fs.readFileSync(LOCK, 'utf8'); } catch { return ''; } })()).trim());
    // The test runner holds the lock for the whole test (with its clean-up) and names itself here.
    if (pid && String(pid) === String(process.env.MIRROR_PHONE_LOCK_OWNER || '')) { phoneLock.held = true; return; }
    let alive = false; try { if (pid) { process.kill(pid, 0); alive = true; } } catch {}
    if (!alive || Date.now() > end) { try { fs.unlinkSync(LOCK); } catch {} continue; }
    if (!said) { console.log(`      waiting: another phone test (program ${pid}) is using the phone`); said = true; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  phoneLock.held = true;
  process.on('exit', () => { try { if (fs.readFileSync(LOCK, 'utf8').trim() === String(process.pid)) fs.unlinkSync(LOCK); } catch {} });
}

function phoneUnlock() {
  try { if (fs.readFileSync(LOCK, 'utf8').trim() === String(process.pid)) fs.unlinkSync(LOCK); } catch {}
  phoneLock.held = false;
}

function snapshot(adb) {
  phoneLock();
  const out = {};
  for (const op of MIUI_OPS) {
    const r = spawnSync(adb, ['shell', `appops get ${PKG} ${op}`], { encoding: 'utf8', timeout: 15000, windowsHide: true });
    const m = new RegExp(`MIUIOP\\(${op}\\): (\\w+)`).exec(r.stdout || '');
    if (m) out[op] = m[1];
  }
  return out;
}
function putBack(adb, before) {
  for (const [op, mode] of Object.entries(before || {})) spawnSync(adb, ['shell', `appops set ${PKG} ${op} ${mode}`], { timeout: 15000, windowsHide: true });
}

// Upright for the test: a phone lying on its side with auto-rotate on turned the page sideways
// in the middle of a run (2026-11-13: the page was 308 px high and every tap check failed).
// The user's own rotation settings are put back when the test ends, however it ends.
function upright(adb) {
  const get = (k) => String(spawnSync(adb, ['shell', `settings get system ${k}`], { encoding: 'utf8', timeout: 15000, windowsHide: true }).stdout || '').trim();
  const before = { auto: get('accelerometer_rotation'), user: get('user_rotation') };
  spawnSync(adb, ['shell', 'settings put system accelerometer_rotation 0; settings put system user_rotation 0'], { timeout: 15000, windowsHide: true });
  let done = false;
  const back = () => {
    if (done) return; done = true;
    const set = [/^\d$/.test(before.user) ? `settings put system user_rotation ${before.user}` : '', /^\d$/.test(before.auto) ? `settings put system accelerometer_rotation ${before.auto}` : ''].filter(Boolean).join('; ');
    if (set) spawnSync(adb, ['shell', set], { timeout: 15000, windowsHide: true });
  };
  process.on('exit', back);
  return back;
}

// The user wants the app's background switches on for good (2026-11-15: "keep background permission
// permanent"): MIUI Autostart (10008) and the battery exemption are left ON after every test,
// whatever the snapshot said (a test's app wipe had put Autostart back to off).
function keepBackgroundOn(adb) {
  spawnSync(adb, ['shell', `appops set ${PKG} 10008 allow`], { timeout: 15000, windowsHide: true });
  spawnSync(adb, ['shell', `dumpsys deviceidle whitelist +${PKG}`], { timeout: 15000, windowsHide: true });
}
// `adb reverse` that is PROVEN to work (2026-11-16): adb sometimes says nothing and the link is
// dead, so the app correctly said "Cannot reach the computer" and the test failed for the cable's
// sake. The phone itself asks the port (toybox nc, an HTTP request); no answer = removed, added
// again and asked again. The server must already listen. Says so in plain words if it never works.
// Async on purpose: a test's own relay lives in the test's process, and a blocking call kept it
// from answering the phone (every check said "dead").
async function reverseLink(adb, port, { tries = 4 } = {}) {
  const { spawn } = require('child_process');
  const r = (args, ms = 8000) => new Promise((resolve) => {
    let out = ''; const p = spawn(adb, args, { windowsHide: true });
    const t = setTimeout(() => { try { p.kill(); } catch {} }, ms);
    p.stdout.on('data', (d) => { out += d; }); p.on('error', () => {});
    p.on('close', () => { clearTimeout(t); resolve(out); });
  });
  const wait = (ms) => new Promise((res) => setTimeout(res, ms));
  for (let i = 0; i < tries; i++) {
    if (i) { await r(['reverse', '--remove', `tcp:${port}`]); await wait(400 * i); }
    await r(['reverse', `tcp:${port}`, `tcp:${port}`]);
    const said = await r(['shell', `(printf 'GET /ping HTTP/1.0\\r\\n\\r\\n'; sleep 1) | toybox nc -w 3 127.0.0.1 ${port}`]);
    if (said.length) { if (i) console.log(`      USB link to port ${port} worked on try ${i + 1}`); return true; }
  }
  console.log(`      USB link to port ${port} did NOT work after ${tries} tries (adb reverse)`);
  return false;
}
module.exports = { restore: async (adb, before) => { const r = await restore(adb); putBack(adb, before); keepBackgroundOn(adb); return r; }, realLink, snapshot, phoneLock, phoneUnlock, putBack, upright, keepBackgroundOn, reverseLink };
if (require.main === module) {
  const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
  restore(adb).then((r) => { keepBackgroundOn(adb); console.log(`${r.ok ? 'ok  ' : 'NOTE'}  phone app: ${r.how}`); });
}
