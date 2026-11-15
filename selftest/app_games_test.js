// Mini games inside the INSTALLED Mirror for Claude phone app (a real Android phone over USB).
// The app is pointed at a test player through the USB cable (`adb reverse`, 127.0.0.1, made-up
// chats); only then does the app let DevTools look into its page. Real touches throughout:
//   - Mini games opens as a full panel in the app; all 9 games start and fit the screen
//   - Cursor Run jumps on a touch, Memory Pairs flips on a tap
//   - "Allow this?" pauses the game; Allow touched in the game reaches the computer
//   - the computer loses the internet: the note with Play shows in the app, then goes away
//   - the page hands the app its copy of the games (ClaudeRemoteApp.keepGames)
//   - the computer stops: the note says so, Play opens the stored games, they play
//   - the app reopened with the computer gone: "Waiting for your computer" now has
//     "Play a game while you wait"; a real tap plays the games from the app's own copy
//   - the computer comes back mid-round: the game is NOT cut off; "Back to the player" is offered
// At the end the app is connected again to the person's REAL player (phone_restore.js).
// The phone is only woken, never locked.   node selftest/app_games_test.js [picture folder]
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { connect } = require('./web_visual.js');

const root = path.join(__dirname, '..');
const PKG = 'com.mirrorforclaude.remote';
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const phoneBefore = require('./phone_restore.js').snapshot(adb);   // MIUI switches, put back at the end
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'app-games-'));
require('./cleanup.js')(work);
const outDir = path.resolve(process.argv[2] || path.join(work, 'shots'));
fs.mkdirSync(outDir, { recursive: true });
const run = (args, timeout = 30000) => spawnSync(adb, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sh = (cmd) => (run(['shell', cmd]).stdout || '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0, fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); } else if (process.env.VERBOSE) console.log(`ok    ${name}`); return !!ok; };
const screen = () => run(['exec-out', 'uiautomator', 'dump', '/dev/tty']).stdout || '';
const boundsOf = (xml, re) => { const m = new RegExp(`<node[^>]*${re.source}[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(xml); return m ? { x: (+m[m.length - 4] + +m[m.length - 2]) >> 1, y: (+m[m.length - 3] + +m[m.length - 1]) >> 1 } : null; };
const tapAt = (p) => sh(`input tap ${p.x} ${p.y}`);
const waitFor = async (fn, ms = 15000, every = 400) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(every); } return null; };

const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
fs.writeFileSync(path.join(projects, 'C--demo', 'chat.jsonl'), [
  { type: 'user', timestamp: new Date(Date.now() - 120000).toISOString(), cwd: 'C:\\demo', entrypoint: 'claude-vscode', message: { role: 'user', content: 'Make the phone app ring' } },
  { type: 'assistant', timestamp: new Date(Date.now() - 60000).toISOString(), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } },
].map((l) => JSON.stringify(l)).join('\n') + '\n');

let fakeNet = null, netPort = 0;
const netUp = () => new Promise((r) => { fakeNet = net.createServer((s) => s.end()); fakeNet.listen(netPort, '127.0.0.1', () => { netPort = fakeNet.address().port; r(); }); });
const netDown = () => new Promise((r) => { if (!fakeNet) return r(); fakeNet.close(() => r()); fakeNet = null; });
let server = null, back = null;
const endServer = () => { if (!server) return; try { spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); } catch {} server = null; };

// The app's page through its own inspector (it allows that only on a 127.0.0.1 link).
async function appPage(devPort, prefix) {
  return waitFor(async () => {
    const pid = sh(`pidof ${PKG}`).trim(); if (!pid) return null;
    run(['forward', `tcp:${devPort}`, `localabstract:webview_devtools_remote_${pid}`]);
    const list = await new Promise((res) => http.get(`http://127.0.0.1:${devPort}/json`, (x) => { let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => { try { res(JSON.parse(b)); } catch { res([]); } }); }).on('error', () => res([])));
    const p = list.find((x) => x.url.startsWith(prefix) && x.type === 'page');
    if (!p) return null;
    const raw = await connect(p.webSocketDebuggerUrl);
    // Every call into the phone has a time limit: an unanswered one once hung the whole test.
    const limit = (pr, what) => Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error(`no answer from the phone within 10 s (${what})`)), 10000))]);
    const c = { send: (m, pa) => limit(raw.send(m, pa), m), close: () => raw.close() };
    return { cdp: c, ev: async (e) => { const r = await c.send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; } };
  }, 20000, 700);
}

async function main() {
  if (!adb || !/\tdevice\b/.test(run(['devices']).stdout || '')) { console.log('SKIP  no phone connected over USB'); return; }
  if (!/package:/.test(sh(`pm path ${PKG}`))) { console.log('SKIP  the Mirror for Claude app is not installed on the phone'); return; }
  const ver = (/versionName=(\S+)/.exec(sh(`dumpsys package ${PKG}`)) || [])[1];
  console.log(`      app version on the phone: ${ver}`);
  await netUp();
  server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MIRROR_NET_HOST: '127.0.0.1', MIRROR_NET_PORT: String(netPort), MIRROR_NET_MS: '400' } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  if (!check('the test server started', !!url)) return;
  const port = Number(new URL(url).port); const base = `http://127.0.0.1:${port}`;
  const devPort = 9300 + Math.floor(Math.random() * 600);
  let page = null;
  try {
    await require('./phone_restore.js').reverseLink(adb, port);
    sh('input keyevent KEYCODE_WAKEUP');
    sh(`am force-stop ${PKG}`);
    // The app remembers every address of the computer and moves to another one that answers when
    // one stops (here: the person's REAL player on Wi-Fi), so "the computer is gone" could not be
    // tested. Like the other app tests: a clean app now, the real player connected again at the end.
    sh(`pm clear ${PKG}`);
    if (Number(sh('getprop ro.build.version.sdk').trim()) >= 33) sh(`pm grant ${PKG} android.permission.POST_NOTIFICATIONS`);
    sh(`am start -W -a android.intent.action.VIEW -d "clauderemote://open?u=${encodeURIComponent(url)}" ${PKG}`);
    const shown = await waitFor(() => { const x = screen(); const later = boundsOf(x, /text="(?:Later|LATER)"/); if (later) { tapAt(later); return false; } return /Make the phone app ring|CHATS/.test(x); }, 25000);
    check('app: opened the test player through the USB cable', !!shown);
    page = await appPage(devPort, base);
    if (!check('app: its page can be looked into (USB-cable player)', !!page)) return;
    const { ev } = page;
    const touch = async (x, y) => { await page.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(60); await page.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    const shot = async (name) => { try { const r = await page.cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(r.data, 'base64')); } catch {} };
    const until = async (e, ms = 8000) => !!(await waitFor(async () => { try { return await ev(e); } catch { return false; } }, ms, 200));
    check('app: the page knows it is in the app', await until('!!(window.ClaudeRemoteApp && ClaudeRemoteApp.isApp())', 8000));
    check('app: this app can keep the games (1.3.1 or newer)', await ev('!!(window.ClaudeRemoteApp && ClaudeRemoteApp.keepGames)'));
    const info = await ev('({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio })');
    console.log(`      app page: ${info.w} x ${info.h} css px at ${info.dpr}x`);
    const W = 'document.querySelector("#gamesPanel iframe").contentWindow';

    // Mini games in the app, every game on its screen.
    await until('typeof ACT === "object" && !!ACT.games');
    await ev('ACT.games(); true');
    check('app: Mini games opens as a full panel', await until(`!!document.querySelector("#gamesPanel iframe") && !!${W}.MirrorGames`, 8000));
    await shot('app-games-list');
    for (const g of await ev(`${W}.MirrorGames.GAMES.map((g) => g.id)`)) {
      await ev(`${W}.MirrorGames.startGame("${g}"); true`); await sleep(450);
      const bad = await ev(`(() => { const d = ${W}.document, w = d.documentElement, b = []; if (w.scrollWidth > w.clientWidth + 1) b.push("sideways"); for (const x of d.querySelectorAll("button")) { const r = x.getBoundingClientRect(); if (!r.width || x.closest(".pairs")) continue; if (r.right > w.clientWidth + 1 || r.left < -1) b.push("off " + (x.id || x.textContent.trim().slice(0, 10))); } return b; })()`);
      check(`app: ${g} starts and fits the screen`, bad.length === 0 && await ev(`!!${W}.MirrorGames.cur`), bad);
      if (g === 'run' || g === 'trim' || g === 'diff') await shot(`app-game-${g}`);
    }
    await ev(`${W}.MirrorGames.startGame("run"); true`); await sleep(400);
    const y0 = await ev(`${W}.MirrorGames.cur.test.P.y`);
    await touch(info.w / 2, info.h * 0.45); await sleep(150);
    check('app: Cursor Run jumps on a touch', await ev(`${W}.MirrorGames.cur.test.started && ${W}.MirrorGames.cur.test.P.y < ${y0}`));
    await ev(`${W}.MirrorGames.startGame("pairs"); true`); await sleep(400);
    const card = await ev(`(() => { const r = ${W}.document.querySelector(".card").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await touch(card[0], card[1]);
    check('app: Memory Pairs flips on a tap', await until(`${W}.document.querySelectorAll(".card.up").length === 1`, 2000), await ev(`JSON.stringify({ up: ${W}.document.querySelectorAll(".card.up").length, at: ${JSON.stringify(card)}, hit: (${W}.document.elementFromPoint(${card[0]}, ${card[1]}) || {}).className })`));

    // "Allow this?" pauses the game; Allow touched in the game reaches the computer.
    await ev(`${W}.MirrorGames.startGame("bugs"); true`);
    fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'p-app-games', tool: 'Bash', words: 'Run the tests', input: {}, canAlways: false, time: new Date().toISOString() }));
    check('app: "Allow this?" pauses the game', await until(`${W}.MirrorGames.paused === "perm"`, 8000));
    await shot('app-paused-allow');
    const al = await ev(`(() => { const r = ${W}.document.querySelector('#notice [data-n="allow"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.height]; })()`);
    check('app: the Allow button is finger-sized', al[2] >= 28, al[2]);
    await touch(al[0], al[1]);
    const ans = await waitFor(() => { try { const a = JSON.parse(fs.readFileSync(path.join(bridge, 'permission_answer.json'), 'utf8')); return a.id === 'p-app-games' ? a : null; } catch { return null; } }, 5000, 150);
    check('app: Allow touched in the game reaches the computer', ans && ans.action === 'allow', ans);
    fs.unlinkSync(path.join(bridge, 'permission.json'));
    check('app: the game goes on after the answer', await until(`${W}.MirrorGames.paused === "" && ${W}.MirrorGames.cur.test.running`, 7000));
    await ev(`${W}.document.getElementById("closeBtn").click(); true`);
    check('app: ✕ closes the games panel', await until('!document.getElementById("gamesPanel")', 3000));

    // The computer loses the internet.
    await netDown();
    check('app: "No internet" note with Play in the app', await until('!!document.getElementById("offPlay")', 8000));
    await shot('app-offline-note');
    await netUp();
    check('app: the note goes away when it is back', await until('!document.getElementById("offlineNote")', 8000));

    // The page hands the app its copy of the games.
    check('app: the app keeps a copy of the games', await until('ClaudeRemoteApp.hasGames()', 12000));

    // The computer stops: note, Play, stored games. The cable's port link goes too, so the phone
    // gets a plain "nobody there" (with the link left open, the phone's retries all queued behind
    // the cable and stalled it, also the test's own view into the page).
    run(['reverse', '--remove', `tcp:${port}`]); await sleep(200);   // the link first, then the player (the other order hung adb)
    endServer();
    check('app: "Can\'t reach your computer" note after the computer stops', await until('!!document.getElementById("offPlay")', 30000));
    const pp = await ev('(() => { const r = document.getElementById("offPlay").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()');
    const tPlay = Date.now();
    await touch(pp[0], pp[1]);
    const played = await until(`!!document.querySelector("#gamesPanel iframe") && !!${W}.MirrorGames && !!${W}.MirrorGames.cur`, 20000);
    console.log(`      app: Play -> stored games running in ${Date.now() - tPlay} ms`);
    check('app: Play opens the stored games with no computer (within 6 s)', played && Date.now() - tPlay < 6000, `${Date.now() - tPlay} ms`);
    await sleep(300); await touch(info.w / 2, info.h * 0.45); await sleep(200);
    check('app: Cursor Run plays from the stored copy', await ev(`${W}.MirrorGames.cur.test.started`));
    try { page.cdp.close(); } catch {}

    // The app reopened with the computer gone: its waiting screen offers the games.
    sh(`am force-stop ${PKG}`); await sleep(500);
    sh(`am start -W -n ${PKG}/.MainActivity`);
    const waitBtn = await waitFor(() => boundsOf(screen(), /text="Play a game while you wait"/), 30000, 800);
    check('app: reopened with the computer gone, the waiting screen has "Play a game while you wait"', !!waitBtn);
    if (waitBtn) {
      // From here the phone's own screen reader view (uiautomator) and real taps: the app's
      // waiting screen is not a USB-cable page, so DevTools cannot look into it, on purpose.
      tapAt(waitBtn);
      const list = await waitFor(() => { const x = screen(); return /Play while Claude works/.test(x) ? x : null; }, 15000, 600);
      check('app: a real tap opens the games from the app\'s own copy', !!list, (screen().match(/text="[^"]{3,40}"/g) || []).slice(0, 6).join(' '));
      check('app: the games say the computer cannot be reached', !!(await waitFor(() => /Can't reach your computer/.test(screen()), 15000, 600)));
      // Cursor Run, with real taps: its score goes up (or the round ends) = it plays.
      const runRow = list && boundsOf(list, /text="[^"]*Cursor Run[^"]*"/);
      if (check('app: Cursor Run is on the list', !!runRow)) {
        tapAt(runRow); await sleep(1200);
        const mid = { x: 540, y: 1300 };
        for (let i = 0; i < 6; i++) { tapAt(mid); await sleep(450); }
        const played = await waitFor(() => { const x = screen(); const m = /text="Score (\d+)/.exec(x); return (m && +m[1] > 0) || /Round over|New best!/.test(x); }, 8000, 500);
        check('app: and they play (real taps, the score goes up)', !!played, (screen().match(/text="Score[^"]*"/) || ['no score'])[0]);
      }
      // The computer comes back during a round (a stand-in on the same address): no jump out.
      // Back to the list (the round-over "Games" button, or the ← arrow), then into Memory Pairs,
      // which never ends by itself: a round that is surely still going when the computer returns.
      for (let i = 0; i < 4 && !/Play while Claude works/.test(screen()); i++) {
        const x = screen(); const b = boundsOf(x, /text="Games"/) || boundsOf(x, /content-desc="Back to the game list"/) || boundsOf(x, /text="←"/);
        if (b) tapAt(b); await sleep(900);
      }
      const pairsRow = boundsOf(screen(), /text="[^"]*Memory Pairs[^"]*"/);
      if (pairsRow) { tapAt(pairsRow); await sleep(1000); }
      check('app: inside a Memory Pairs round before the computer returns', !!(await waitFor(() => /text="0 moves"/.test(screen()), 6000, 500)), (screen().match(/text="[^"]{2,30}"/g) || []).slice(0, 8).join(' '));
      back = http.createServer((req, res) => {
        if (req.url.startsWith('/alerts')) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(`data: ${JSON.stringify({ chats: [{ id: 'c', state: 'working', title: 'Make the phone app ring', activity: 'Run the tests' }], permission: null, question: null, online: true })}\n\n`); return; }
        res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>player</title><body>PLAYER IS BACK</body>');
      });
      await new Promise((r) => back.listen(port, '127.0.0.1', r));
      await require('./phone_restore.js').reverseLink(adb, port);
      const offered = await waitFor(() => { const x = screen(); return /Your computer is back/.test(x) ? x : null; }, 25000, 700);
      check('app: the computer back mid-round: "Your computer is back" with "Back to the player"', !!offered && /Back to the player/.test(offered), (screen().match(/text="[^"]{3,40}"/g) || []).slice(0, 6).join(' '));
      await sleep(3000);
      check('app: ... and the round is not cut off (still in the game)', /Memory Pairs/.test(screen()) && !/PLAYER IS BACK/.test(screen()));
      const bb = offered && boundsOf(screen(), /text="Back to the player"/);
      if (bb) tapAt(bb);
      check('app: "Back to the player" opens the player', !!(await waitFor(() => /PLAYER IS BACK/.test(screen()), 15000, 500)));
    }
  } finally {
    sh(`am force-stop ${PKG}`);
    // The app keeps its live stream open: close those connections, or close() waits for ever.
    if (back) { try { back.closeAllConnections(); } catch {} await Promise.race([new Promise((r) => back.close(() => r())), sleep(2000)]); }
    run(['reverse', '--remove', `tcp:${server ? new URL(url).port : (url ? new URL(url).port : 0)}`]); if (url) run(['reverse', '--remove', `tcp:${new URL(url).port}`]);
    run(['forward', '--remove', `tcp:${devPort}`]);
    endServer(); await netDown();
    // Back on the person's real player, as before the test.
    try { const r = await require('./phone_restore.js').restore(adb, phoneBefore); console.log(`${r.ok ? 'ok  ' : 'NOTE'}  afterwards: ${r.how}`); if (!r.ok) fails++; } catch (e) { console.log(`NOTE  afterwards: could not reconnect the app (${e.message})`); fails++; }
  }
}

main().catch((e) => { fails++; console.log('FAIL  crashed: ' + (e.stack || e.message)); }).finally(() => {
  console.log(`app games: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
  setTimeout(() => process.exit(), 300);
});
