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
const get = (url, key) => new Promise((done) => {
  const u = new URL(url);
  const req = http.get({ host: u.hostname, port: u.port, path: `${u.pathname}?t=${key}`, timeout: 5000 }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { try { done(JSON.parse(b)); } catch { done(null); } }); });
  req.on('error', () => done(null)); req.on('timeout', () => { req.destroy(); done(null); });
});

// The real player's Wi-Fi link (not a test server's), or ''.
async function realLink() {
  const inst = readJson(path.join(realBridge, 'mirror_web.json'));
  if (!inst || !inst.url) return '';
  try { process.kill(inst.pid, 0); } catch { return ''; }
  const u = new URL(inst.url); const key = u.searchParams.get('t');
  const lan = await get(`${u.origin}/lan`, key);
  const urls = (lan && lan.on && lan.urls) || [];
  return urls.find((x) => !/\/\/127\.0\.0\.1[:/]/.test(x)) || '';
}

async function restore(adb) {
  const run = (args) => spawnSync(adb, args, { encoding: 'utf8', timeout: 30000, windowsHide: true });
  if (!/package:/.test(run(['shell', `pm path ${PKG}`]).stdout || '')) return { ok: false, how: 'the app is not installed' };
  const link = await realLink();
  if (!link) return { ok: false, how: 'your real player has no Phone over Wi-Fi link running: open the phone window on the computer and scan its QR code once' };
  run(['shell', `am force-stop ${PKG}`]);
  // Alerts keep ringing in the background (tests take the app off this list at their end).
  run(['shell', `dumpsys deviceidle whitelist +${PKG}`]);
  if (Number((run(['shell', 'getprop ro.build.version.sdk']).stdout || '0').trim()) >= 33) run(['shell', `pm grant ${PKG} android.permission.POST_NOTIFICATIONS`]);
  run(['shell', `am start -W -a android.intent.action.VIEW -d "clauderemote://open?u=${encodeURIComponent(link)}" ${PKG}`]);
  // Wait until the app shows the player (it checks the link before keeping it).
  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const xml = run(['exec-out', 'uiautomator', 'dump', '/dev/tty']).stdout || '';
    if (/Make the phone app ring|Message Claude|CHATS/.test(xml) && !/Paste copied link|Log in again/.test(xml)) {
      run(['shell', 'input keyevent KEYCODE_HOME']);
      return { ok: true, how: `connected again to your real player (${new URL(link).host})` };
    }
    // MIUI's one-time Autostart explanation after a wipe: "Later".
    const later = /text="(Later|LATER)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(xml);
    if (later) run(['shell', `input tap ${(+later[2] + +later[4]) >> 1} ${(+later[3] + +later[5]) >> 1}`]);
  }
  return { ok: false, how: 'the app did not show the player (is the phone on the same Wi-Fi as this computer?)' };
}

module.exports = { restore, realLink };
if (require.main === module) {
  const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
  restore(adb).then((r) => { console.log(`${r.ok ? 'ok  ' : 'NOTE'}  phone app: ${r.how}`); });
}
