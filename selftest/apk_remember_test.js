// The Mirror for Claude app REMEMBERS the computer: tested on a REAL phone over the
// REAL home Wi-Fi (plus the USB cable as the "other address"). With real taps:
//   connect once from a QR link; force-stop and open again (x3) -> straight to
//   the player, no scan; the player restarts -> same Wi-Fi link, the app
//   reconnects by itself; the phone leaves the Wi-Fi -> the app moves to the
//   computer's other address by itself; Log out from the page's menu ->
//   alerts stop, setup screen with "Log in again"; force-stop and open while
//   logged out -> stays logged out (no auto login); Log in again -> connected
//   with no scan; New key on the computer -> the app says the key is old;
//   Forget this computer -> back to the first-run screen.
//   node selftest/apk_remember_test.js [apk]
// Needs: adb, the phone on USB with debugging on, awake and unlocked, and on the
// same Wi-Fi as this computer (the test never locks it or turns the screen off;
// it turns the phone's Wi-Fi off for a moment and always back on). Opens a
// Wi-Fi listener with a random 48-letter key while it runs. Leaves the app
// installed with no link kept.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const PKG = 'com.mirrorforclaude.remote';
const apk = path.resolve(process.argv[2] || path.join(root, 'dist', (fs.readdirSync(path.join(root, 'dist')).filter((f) => /^mirror-for-claude-[\d.]+\.apk$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop() || 'claude-remote.apk'))   /* the newest build, as the player serves */);
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const phoneBefore = require('./phone_restore.js').snapshot(adb);   // MIUI switches, put back at the end
const run = (args, timeout = 30000) => spawnSync(adb, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sh = (cmd) => (run(['shell', cmd]).stdout || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 500) : ''}`); return !!ok; };
const note = (s) => console.log('      ' + s);
const waitFor = async (fn, ms, step = 200) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await sleep(step); } };

function notes() {
  const out = sh('dumpsys notification --noredact'); const list = [];
  for (const block of out.split(/\n\s*NotificationRecord\(/).slice(1)) {
    if (!block.includes(`pkg=${PKG}`)) continue;
    const title = (/android\.title=(?:String|SpannableString) \(([^\n]*)\)/.exec(block) || [])[1] || '';
    const text = (/android\.text=(?:String|SpannableString) \(([^\n]*)\)/.exec(block) || [])[1] || '';
    list.push({ title, text });
  }
  return list;
}
const noteWith = (re) => notes().find((n) => re.test(n.title + ' | ' + n.text));
// MIUI's screen reader sometimes answers with a Java error instead of the screen: read again.
const screen = () => ((() => { let x = ''; for (let i = 0; i < 6 && !/<hierarchy/.test(x); i++) x = run(['exec-out', 'uiautomator', 'dump', '/dev/tty'], 40000).stdout || ''; return x; })()).replace(/&#10;/g, '\n').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
// The words on screen, for failure notes (MIUI prints a Java warning before the XML).
const words = (xml) => [...new Set([...String(xml).matchAll(/(?:text|content-desc)="([^"]+)"/g)].map((m) => m[1]))].join(' | ');
const front = () => (/mResumedActivity: ActivityRecord\{\S+ \S+ ([^/\s]+)/.exec(sh('dumpsys activity activities | grep mResumedActivity')) || [])[1] || '';
const serviceUp = () => /isForeground=true/.test(sh(`dumpsys activity services ${PKG}/.AlertService`));
const nodes = (xml) => [...xml.matchAll(/<node [^>]*>/g)].map((m) => { const b = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(m[0]) || [0, 0, 0, 0, 0]; return { raw: m[0], x: (+b[1] + +b[3]) >> 1, y: (+b[2] + +b[4]) >> 1, w: +b[3] - +b[1] }; });
const find = (xml, re) => nodes(xml).find((n) => re.test(n.raw) && n.w > 0);
const tap = (n) => sh(`input tap ${n.x} ${n.y}`);
const tapText = async (re, ms = 8000) => { const n = await waitFor(() => find(screen(), re), ms, 300); if (n) tap(n); return !!n; };
const wifiIp = () => (/inet (\d+\.\d+\.\d+\.\d+)/.exec(sh('ip -4 addr show wlan0')) || [])[1] || '';
const onPage = (xml) => /Make the phone app ring/.test(xml);
const onSetup = (xml) => /text="Mirror for Claude"/.test(xml) && /Paste copied link|Log in again/.test(xml);
const openApp = () => sh(`am start -W -n ${PKG}/.MainActivity`);
// MIUI's one-time Autostart explanation (after pm clear): "Later".
const skipAutostart = async () => { const n = await waitFor(() => find(screen(), /text="(Later|LATER)"/), 4000, 400); if (n) tap(n); };

// ---------------------------------------------------------------- made-up chat
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-remember-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo-site'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const settingsFile = path.join(work, 'settings.json'); fs.writeFileSync(settingsFile, '{}');
fs.writeFileSync(path.join(projects, 'C--demo-site', 'alpha.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: 'C:\\demo\\site', entrypoint: 'claude-vscode', message: { role: 'user', content: 'Make the phone app ring' } }) + '\n');
const request = (port, p, opts = {}) => new Promise((resolve) => { const r = http.request({ host: '127.0.0.1', port, path: p, method: opts.method || 'GET', headers: opts.headers || {} }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch {} resolve({ status: res.statusCode, json: j, body: b }); }); }); r.on('error', (e) => resolve({ status: 0, body: String(e) })); r.setTimeout(8000, () => r.destroy()); r.end(opts.body ? JSON.stringify(opts.body) : undefined); });

(async () => {
  if (!/\tdevice\b/.test(run(['devices']).stdout || '')) { console.log('SKIP  no phone connected over USB'); return; }
  if (!fs.existsSync(apk)) { console.log(`FAIL  no APK at ${apk} (node android/build_apk.js)`); process.exitCode = 1; return; }
  const awake = /mWakefulness=Awake/.test(sh('dumpsys power | grep mWakefulness')) && !/isKeyguardShowing=true/.test(sh('dumpsys window | grep isKeyguardShowing'));
  if (!awake) { console.log('SKIP  the phone is asleep or locked; unlock it and run again (the test never unlocks it)'); return; }
  const lanIp = require('../lan.js').pickAddresses().map((a) => a.ip)[0];
  const phoneIp = wifiIp();
  if (!lanIp || !phoneIp || lanIp.split('.').slice(0, 3).join('.') !== phoneIp.split('.').slice(0, 3).join('.')) { console.log(`SKIP  phone (${phoneIp || 'no Wi-Fi'}) and computer (${lanIp || 'no Wi-Fi'}) are not on the same Wi-Fi`); return; }
  note(`computer ${lanIp}, phone ${phoneIp}`);

  // The computer's addresses: its Wi-Fi, and 127.0.0.1 (the phone reaches it through the USB cable).
  const env = { ...process.env, MIRROR_TEST_QUIET: '1', MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: settingsFile, MIRROR_LAN_ADDRESSES: `${lanIp},127.0.0.1`, MIRROR_DOWNLOADS: path.join(work, 'dl') };
  let server = null; let port = 0; let key = ''; let lanPort = 0; let said = '';
  const startServer = async () => {
    said = '';
    server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
    server.stdout.on('data', (d) => { said += d; });
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
    const u = new URL((/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1]); port = Number(u.port); key = u.searchParams.get('t');
  };
  const stopServer = () => new Promise((res) => { if (!server || server.exitCode !== null) return res(); server.once('exit', res); server.kill(); setTimeout(res, 3000); });
  const C = (p, body) => request(port, `${p}?t=${key}`, body ? { method: 'POST', headers: { 'X-Mirror-Key': key }, body } : {});
  const log = () => { try { return fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8'); } catch { return ''; } };
  try {
    await startServer();
    check('test player started', port > 0, said);
    let r = await C('/lan', { on: true });
    const lan = (await C('/lan')).json || {};
    const wifiLink = (lan.urls || []).find((u) => u.includes(lanIp)) || '';
    const usbLink = (lan.urls || []).find((u) => u.includes('127.0.0.1')) || '';
    lanPort = wifiLink ? Number(new URL(wifiLink).port) : 0;
    check('Wi-Fi on: a real home-network link and a second (USB) address, same door and key', r.json && r.json.ok && wifiLink && usbLink && new URL(usbLink).port === String(lanPort), JSON.stringify(lan.urls));
    await require('./phone_restore.js').reverseLink(adb, lanPort);   // the USB address: phone 127.0.0.1:<door> -> this computer

    // ---- install the new app, clean start, connect ONCE from the QR link
    const inst = run(['install', '-r', apk], 120000);
    check('app (newest build) installs (as an update)', /Success/.test(inst.stdout), inst.stdout + inst.stderr);
    sh(`pm clear ${PKG}`);
    sh(`dumpsys deviceidle whitelist +${PKG}`);
    if (Number(sh('getprop ro.build.version.sdk').trim()) >= 33) sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
    const t0 = Date.now();
    sh(`am start -W -a android.intent.action.VIEW -d "clauderemote://open?u=${encodeURIComponent(wifiLink)}" ${PKG}`);
    await skipAutostart();
    let xml = await waitFor(() => { const x = screen(); return onPage(x) ? x : null; }, 20000, 400);
    check(`connect once (QR link over the real Wi-Fi): the player page shows [${Date.now() - t0} ms]`, !!xml, front());
    check('connect once: alerts listen ("Connected to Mirror for Claude")', !!(await waitFor(() => serviceUp() && noteWith(/Connected to Mirror for Claude/), 15000)), JSON.stringify(notes()));
    check('connect once: the computer saw the phone on the Wi-Fi', !!(await waitFor(() => new RegExp(`phone over Wi-Fi: ${phoneIp.replace(/\./g, '\\.')} connected to ${lanIp.replace(/\./g, '\\.')}:${lanPort}`).test(log()), 5000)), log().slice(-400));

    // ---- it RINGS, with the app's own chime (the Redmi's default tone is None,
    // which made every alert silent before 2026-11-08). Home screen first, as in real use.
    sh('input keyevent KEYCODE_HOME'); await sleep(800);
    const tone = sh('settings get system notification_sound').trim();
    fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'ring1', session: 'alpha', cwd: 'C:\\demo\\site', tool: 'Bash', input: { command: 'npm test' }, words: 'Run the tests', canAlways: true, danger: [], secrets: [] }));
    // The phone's own ring switch decides: normal = a sound, vibrate = a buzz, silent = nothing (Android's rule, not ours).
    const ringer = sh('settings get global mode_ringer').trim();
    const key = ringer === '1' ? 'mVibrateNotificationKey' : 'mSoundNotificationKey';
    const rang = ringer === '0' ? 'silent' : await waitFor(() => { const d = sh('dumpsys notification --noredact'); return new RegExp(`${key}=0\\|com\\.mirrorforclaude\\.remote\\|2\\|`).test(d) ? d : null; }, 15000, 500);
    if (ringer === '0') console.log('SKIP  alert sound: the phone is on silent (its own switch)');
    else check(`alert ${ringer === '1' ? 'buzzes (the phone is on vibrate)' : 'rings'}: for "Claude needs your OK" (phone's own tone: ${tone || '?'})`, !!rang, (new RegExp(`${key}=\\S*`).exec(sh('dumpsys notification --noredact')) || [''])[0]);
    const chans = sh('dumpsys notification --noredact').split('\n').filter((l) => /NotificationChannel\{mId='(alerts|alerts_chime)'/.test(l) && /Claude needs you/.test(l) && !/mDeleted=true/.test(l));
    // The phone lists a channel once per app and again beside each notification using it.
    check('alert channel uses the app\'s own chime, old default-tone channel removed', chans.length >= 1 && chans.every((l) => /mId='alerts_chime'.*mImportance=4.*mSound=android\.resource:\/\/com\.mirrorforclaude\.remote\//.test(l)), chans.map((l) => l.trim().slice(0, 220)).join(' || '));
    fs.rmSync(path.join(bridge, 'permission.json'), { force: true });
    await waitFor(() => !noteWith(/needs your OK/), 8000);

    // ---- open the app again: straight to the player, no scan (3 times)
    for (let i = 1; i <= 3; i++) {
      sh(`am force-stop ${PKG}`); await sleep(600);
      const t1 = Date.now(); openApp();
      xml = await waitFor(() => { const x = screen(); return onPage(x) || onSetup(x) ? x : null; }, 15000, 300);
      check(`reopen ${i}/3 (app fully stopped first): straight to the player, no setup screen [${Date.now() - t1} ms]`, xml && onPage(xml) && !onSetup(xml), xml ? xml.slice(0, 300) : 'nothing');
      check(`reopen ${i}/3: alerts listen again by themselves`, !!(await waitFor(() => serviceUp() && noteWith(/Connected to Mirror for Claude/), 15000)), JSON.stringify(notes()));
    }

    // ---- the player restarts: same link, the app reconnects by itself
    // The USB link goes first (as phone_speed_test does): stopping a player with live links through
    // adb reverse hung adb, and the phone's notification list read as empty for a minute.
    run(['reverse', '--remove', `tcp:${lanPort}`]); await sleep(200);
    let tStop = Date.now();
    await stopServer();
    const noticed = await waitFor(() => noteWith(/Connecting to Mirror for Claude|not reachable/), 20000);
    note(`player stopped -> the app says so in ${Date.now() - tStop} ms`);
    check('player stopped: the app notices ("Connecting" / "not reachable")', !!noticed, JSON.stringify(notes()) + (notes.failedReads ? ` (the phone did not answer the notification list ${notes.failedReads} times)` : ''));
    await startServer();
    await require('./phone_restore.js').reverseLink(adb, lanPort);
    const lan2 = (await waitFor(async () => { const j = (await C('/lan')).json; return j && j.on ? j : null; }, 8000)) || {};
    check('player restarted: Wi-Fi on again by itself with the SAME link', (lan2.urls || []).includes(wifiLink), JSON.stringify(lan2.urls));
    const t2 = Date.now();
    const back = await waitFor(() => noteWith(/Connected to Mirror for Claude/), 60000, 500);
    check(`player restarted: the app connected again by itself, no scan [${Date.now() - t2} ms]`, !!back, JSON.stringify(notes()));
    sh(`am force-stop ${PKG}`); await sleep(500); openApp();
    xml = await waitFor(() => { const x = screen(); return onPage(x) || onSetup(x) ? x : null; }, 15000, 300);
    check('player restarted: opening the app shows the player at once', xml && onPage(xml), xml ? xml.slice(0, 300) : 'nothing');

    // ---- the phone leaves the Wi-Fi: the app moves to the computer's other address by itself
    sh('svc wifi disable');
    const off = await waitFor(() => !wifiIp(), 15000, 500);
    check('phone Wi-Fi turned off (test only, turned on again below)', !!off, wifiIp());
    if (off) {
      const t3 = Date.now();
      const moved = await waitFor(() => /phone over Wi-Fi: 127\.0\.0\.1 connected to 127\.0\.0\.1:/.test(log()) && noteWith(/Connected to Mirror for Claude/), 90000, 500);
      check(`left the Wi-Fi: the app moved to the other kept address by itself [${Date.now() - t3} ms]`, !!moved, JSON.stringify(notes()) + ' ' + log().slice(-300));
      xml = await waitFor(() => { const x = screen(); return onPage(x) ? x : null; }, 20000, 500);
      check('left the Wi-Fi: the player page is shown again (not the setup screen)', !!xml, front());
    }
    sh('svc wifi enable');
    check('phone Wi-Fi back on', !!(await waitFor(() => wifiIp(), 30000, 500)), 'no Wi-Fi address');

    // ---- Log out from the page's menu (real taps)
    xml = await waitFor(() => { const x = screen(); return onPage(x) ? x : null; }, 15000, 400);
    // The easy way since 2026-11-08: the Log out button at the top of Settings.
    let ok = await tapText(/Settings: sound, theme, text size|Sound and theme|content-desc="Settings"/);
    ok = ok && await tapText(/text="All settings/);
    ok = ok && await tapText(/text="Log out of this phone/);
    ok = ok && await tapText(/(text|content-desc)="Log out"/);
    check('Log out: found in Settings and tapped (gear > All settings > Log out of this phone > Log out)', ok, words(screen()).slice(0, 600));
    xml = await waitFor(() => { const x = screen(); return /Log in again/.test(x) ? x : null; }, 10000, 400);
    check('Log out: the app shows "Log in again" (it remembers the computer)', !!xml && /Forget this computer/.test(xml), xml ? xml.slice(0, 400) : screen().slice(0, 400));
    check('Log out: alerts stopped (no service, no notifications)', !!(await waitFor(() => !serviceUp() && notes().length === 0, 8000)), JSON.stringify(notes()));
    sh(`am force-stop ${PKG}`); await sleep(500); openApp();
    xml = await waitFor(() => { const x = screen(); return onPage(x) || onSetup(x) ? x : null; }, 15000, 300);
    check('logged out + app reopened: stays logged out (no auto login), Log in again offered', xml && /Log in again/.test(xml) && !onPage(xml), xml ? xml.slice(0, 300) : 'nothing');
    await sleep(3000);
    check('logged out: alerts stay off', !serviceUp());

    // ---- Log in again: one tap, no scan
    const t4 = Date.now();
    ok = await tapText(/text="Log in again/);
    xml = ok && await waitFor(() => { const x = screen(); return onPage(x) ? x : null; }, 20000, 400);
    check(`Log in again: one tap -> the player, no QR code [${Date.now() - t4} ms]`, !!xml, screen().slice(0, 300));
    check('Log in again: alerts listen again', !!(await waitFor(() => serviceUp() && noteWith(/Connected to Mirror for Claude/), 15000)), JSON.stringify(notes()));

    // ---- New key on the computer: old links stop; the app says so in plain words
    await C('/lan', { newKey: true });
    check('New key: the app says the key is old (needs the new QR code)', !!(await waitFor(() => noteWith(/key is old/), 30000, 500)), JSON.stringify(notes()));

    // ---- Forget this computer
    sh(`am force-stop ${PKG}`); await sleep(500); openApp(); await sleep(1500);
    // After New key the app may sit on its "key is old" screen or on the page.
    const before = words(screen());
    if (!/Forget this computer/.test(before)) { await tapText(/Settings: sound, theme, text size|Sound and theme|content-desc="Settings"/, 3000); await tapText(/text="All settings/, 3000); await tapText(/text="Log out of this phone/, 3000); await tapText(/(text|content-desc)="Log out"/, 3000); }
    let step = 'the Forget this computer button';
    ok = await tapText(/text="Forget this computer"/, 12000);
    if (ok) { step = 'the Forget confirm button'; ok = await tapText(/text="(Forget|FORGET)"/); }
    if (ok) step = 'the first-run screen after Forget';
    xml = ok && await waitFor(() => { const x = screen(); return /Paste copied link/.test(x) && !/Log in again/.test(x) ? x : null; }, 8000, 400);
    check('Forget this computer: back to the first-run screen (no Log in again)', !!xml, `missing: ${step}; screen before: ${before.slice(0, 300)}; now: ${words(screen()).slice(0, 300)}`);
  } catch (e) {
    check('test ran to the end', false, e.stack);
  } finally {
    sh('svc wifi enable');
    if (lanPort) run(['reverse', '--remove', `tcp:${lanPort}`]);
    sh(`am force-stop ${PKG}`); sh(`pm clear ${PKG}`);
    await stopServer();
    // No leftovers: the app is connected to the REAL player again (as before the test).
    try { const back = await require('./phone_restore.js').restore(adb, phoneBefore); console.log(`${back.ok ? 'ok  ' : 'NOTE'}  afterwards: ${back.how}`); } catch (e) { console.log(`NOTE  afterwards: could not reconnect the app (${e.message})`); }
    setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 500);
    console.log(`remember: ${checks} checks, ${fails} failed`);
    process.exitCode = fails ? 1 : 0;
  }
})();
