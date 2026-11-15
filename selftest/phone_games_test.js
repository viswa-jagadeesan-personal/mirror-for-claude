// Mini games on a REAL Android phone over USB (Chrome on the phone opens a test copy of the
// player through `adb reverse`; made-up chats only; the phone is only woken, never locked):
//   - Mini games opens as a full panel; each game starts and fits the phone's screen
//   - Cursor Run jumps on a real touch (DevTools touch events), Memory Pairs flips on a tap
//   - the computer loses the internet (a stand-in this test switches off): the player's
//     "No internet" note with Play shows on the phone and goes away by itself
//   - the computer stops answering: the note says so, Play opens the stored copy, it plays
//   - the phone opens the player again with the computer gone: its stored copy (service
//     worker) shows the games instead of an error, and they play
//   node selftest/phone_games_test.js [picture folder]
const fs = require('fs');
const os = require('os');
const net = require('net');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { connect } = require('./web_visual.js');

const root = path.join(__dirname, '..');
const adb = process.env.ADB || [path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk', 'platform-tools', 'adb.exe'), 'adb'].find((p) => p === 'adb' || fs.existsSync(p));
require('./phone_restore.js').upright(adb);   // held upright for the test, the user's rotation put back at the end
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-games-'));
require('./cleanup.js')(work);
const outDir = path.resolve(process.argv[2] || path.join(work, 'shots'));
fs.mkdirSync(outDir, { recursive: true });
const run = (args) => spawnSync(adb, args, { encoding: 'utf8', timeout: 20000, windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let checks = 0, fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); } else if (process.env.VERBOSE) console.log(`ok    ${name}`); };

const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
fs.writeFileSync(path.join(projects, 'C--demo', 'chat.jsonl'), [
  { type: 'user', timestamp: new Date(Date.now() - 120000).toISOString(), cwd: 'C:\\demo', entrypoint: 'claude-vscode', message: { role: 'user', content: 'Make the phone page faster' } },
  { type: 'assistant', timestamp: new Date(Date.now() - 60000).toISOString(), message: { model: 'claude-opus-5-5', stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm run build', description: 'Build the page' } }] } },
].map((l) => JSON.stringify(l)).join('\n') + '\n');

let fakeNet = null, netPort = 0;
const netUp = () => new Promise((r) => { fakeNet = net.createServer((s) => s.end()); fakeNet.listen(netPort, '127.0.0.1', () => { netPort = fakeNet.address().port; r(); }); });
const netDown = () => new Promise((r) => { if (!fakeNet) return r(); fakeNet.close(() => r()); fakeNet = null; });
let server = null;
const endServer = () => { if (!server) return; try { spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true }); } catch {} server = null; };

async function main() {
  if (!adb) { console.log('SKIP  adb not found'); return; }
  if (!/\tdevice\b/.test(run(['devices']).stdout || '')) { console.log('SKIP  no phone connected over USB'); return; }
  await netUp();
  server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MIRROR_NET_HOST: '127.0.0.1', MIRROR_NET_PORT: String(netPort), MIRROR_NET_MS: '400' } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
  check('the test server started', !!url);
  const port = new URL(url).port; const devPort = 9300 + Math.floor(Math.random() * 600);
  let cdp = null, pageId = '';
  try {
    await require('./phone_restore.js').reverseLink(adb, port);
    run(['shell', 'input', 'keyevent', 'KEYCODE_WAKEUP']);
    run(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', url, 'com.android.chrome']);
    await sleep(3500);
    run(['forward', `tcp:${devPort}`, 'localabstract:chrome_devtools_remote']);
    const list = () => new Promise((res) => http.get(`http://127.0.0.1:${devPort}/json`, (r) => { let b = ''; r.on('data', (d) => { b += d; }); r.on('end', () => { try { res(JSON.parse(b)); } catch { res([]); } }); }).on('error', () => res([])));
    let page = null;
    for (let i = 0; i < 20 && !page; i++) { page = (await list()).find((p) => p.url.startsWith(url.split('?')[0])); if (!page) await sleep(500); }
    check('phone: Chrome opened the player through the USB cable', !!page);
    if (!page) return;
    pageId = page.id;
    cdp = await connect(page.webSocketDebuggerUrl);
    const ev = async (expr) => { const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; };
    const until = async (expr, ms = 6000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await ev(expr)) return true; } catch {} await sleep(150); } return false; };
    const shot = async (name) => { try { const r = await cdp.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(outDir, name + '.png'), Buffer.from(r.data, 'base64')); } catch {} };
    const touch = async (x, y) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
    const W = 'document.querySelector("#gamesPanel iframe").contentWindow';
    await until('typeof ACT === "object" && !!ACT.games', 10000);
    const info = await ev('({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, coarse: matchMedia("(pointer: coarse)").matches })');
    console.log(`      phone: ${info.w} x ${info.h} css px at ${info.dpr}x, touch=${info.coarse}`);

    // The panel and every game on the phone's screen.
    await ev('ACT.games(); true');
    check('phone: Mini games opens as a full panel', await until(`!!document.querySelector("#gamesPanel iframe") && !!${W}.MirrorGames`, 8000));
    await shot('phone-games-list');
    const ids = await ev(`${W}.MirrorGames.GAMES.map((g) => g.id)`);
    check('phone: all 9 games are there', ids.length === 9, ids);
    for (const g of ids) {
      await ev(`${W}.MirrorGames.startGame("${g}"); true`); await sleep(500);
      const fit = await ev(`(() => { const d = ${W}.document; const w = d.documentElement; const bad = []; if (w.scrollWidth > w.clientWidth + 1) bad.push("sideways " + w.scrollWidth + ">" + w.clientWidth); for (const b of d.querySelectorAll("button")) { const r = b.getBoundingClientRect(); if (!r.width || b.closest(".pairs") || b.closest("[hidden]")) continue; if (r.right > w.clientWidth + 1 || r.left < -1) bad.push("off: " + (b.id || b.textContent.trim().slice(0, 12))); if (r.height < 28 && !b.classList.contains("chip")) bad.push("small: " + (b.id || b.textContent.trim().slice(0, 12)) + " " + Math.round(r.height)); } return bad; })()`);
      check(`phone: ${g} fits the screen, buttons finger-sized`, fit.length === 0, fit);
      await shot(`phone-game-${g}`);
    }
    // Speed on the real phone: each game played automatically for 3 s; real frame times.
    // (The games page itself in this tab: its security rules forbid running text as code inside
    // the panel's frame, which is right; DevTools may run code in the page it is attached to.)
    const { AUTO, PROBE, STATS } = require('./games_auto.js');
    await ev(`location.href = ${JSON.stringify(url.replace('/?t=', '/games?t=') + '&lang=en')}; true`);
    await until('!!window.MirrorGames && !!document.querySelector(".game")', 15000); await sleep(1000);
    await ev(PROBE);
    console.log('      phone   game       start ms  frames  p50 ms  p95 ms  worst ms  freezes>50ms');
    for (const g of ids) {
      const start = await ev(`(() => { const a = performance.now(); MirrorGames.startGame("${g}"); return Math.round((performance.now() - a) * 10) / 10; })()`);
      await ev(`window.__probe.frames = []; window.__probe.long = []; window.__auto = ${AUTO[g]}; true`);
      await sleep(3000);
      const st = await ev(`(() => { clearInterval(window.__auto); return ${STATS}; })()`);
      console.log(`      phone   ${g.padEnd(10)} ${String(start).padStart(8)}  ${String(st.frames).padStart(6)}  ${String(st.p50).padStart(6)}  ${String(st.p95).padStart(6)}  ${String(st.worst).padStart(8)}  ${st.long.length ? st.long.join(',') : '-'}`);
      check(`phone speed: ${g} starts within 100 ms`, start < 100, start);
      if (st.frames > 30) check(`phone speed: ${g} smooth (95% of frames within 20 ms)`, st.p95 <= 20, st);
      check(`phone speed: ${g} never froze for more than 100 ms`, !st.long.some((x) => x > 100), st.long);
    }
    // Back to the player, its games panel open again for the touch checks below.
    await ev(`location.href = ${JSON.stringify(url)}; true`);
    await until('typeof ACT === "object" && !!ACT.games', 15000);
    await ev('ACT.games(); true');
    await until(`!!document.querySelector("#gamesPanel iframe") && !!${W}.MirrorGames`, 8000);
    // Cursor Run: a real touch jumps.
    await ev(`${W}.MirrorGames.startGame("run"); true`); await sleep(500);
    const y0 = await ev(`${W}.MirrorGames.cur.test.P.y`);
    await touch(info.w / 2, info.h * 0.45); await sleep(150);
    check('phone: Cursor Run a touch starts it and jumps', await ev(`${W}.MirrorGames.cur.test.started && ${W}.MirrorGames.cur.test.P.y < ${y0}`), await ev(`JSON.stringify(${W}.MirrorGames.cur.test.P)`));
    // Memory Pairs: a tap flips a card.
    await ev(`${W}.MirrorGames.startGame("pairs"); true`); await sleep(400);
    const c = await ev(`(() => { const r = ${W}.document.querySelector(".card").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    await touch(c[0], c[1]); await sleep(200);
    check('phone: Memory Pairs a tap flips a card', await ev(`${W}.document.querySelectorAll(".card.up").length === 1`));
    await ev(`${W}.document.getElementById("closeBtn").click(); true`);
    check('phone: ✕ closes the games panel', await until('!document.getElementById("gamesPanel")', 3000));

    // The computer loses the internet.
    await netDown();
    check('phone: "No internet" note with Play when the computer is offline', await until('!!document.getElementById("offlineNote") && !!document.getElementById("offPlay")', 8000));
    await shot('phone-offline-note');
    const fitNote = await ev('(() => { const r = document.getElementById("offlineNote").getBoundingClientRect(); return r.right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; })()');
    check('phone: the note fits the screen', fitNote);
    await netUp();
    check('phone: the note goes away when the internet is back', await until('!document.getElementById("offlineNote")', 8000));

    // The computer stops answering (Wi-Fi gone, computer asleep...).
    check('phone: the games copy is kept on the phone', await until('!!localStorage.getItem("mirror.gamesCopy")', 10000));
    // The USB link goes first: stopping the player with live links through adb reverse hung adb
    // (2026-11-16: this test then stopped after 15 minutes and adb had lost the phone).
    run(['reverse', '--remove', `tcp:${port}`]); await sleep(200);
    endServer();
    check('phone: "Can\'t reach your computer" after the computer stops', await until('!!document.getElementById("offlineNote") && !!document.getElementById("offPlay")', 30000));
    const p = await ev('(() => { const r = document.getElementById("offPlay").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()');
    await touch(p[0], p[1]);
    check('phone: Play (a real touch) opens the stored games with no computer', await until(`!!document.querySelector("#gamesPanel iframe") && !!${W}.MirrorGames && !!${W}.MirrorGames.cur`, 8000));
    await sleep(400); await touch(info.w / 2, info.h * 0.45); await sleep(200);
    check('phone: Cursor Run plays from the stored copy', await ev(`${W}.MirrorGames.cur.test.started`));
    await shot('phone-stored-games');
    // Reopening the player with the computer gone: the phone's own copy shows the games.
    const sw = await ev('navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then((r) => r.length) : 0');
    const kept = await ev('caches.open("mirror-games").then((c) => c.match("/games")).then((r) => !!r)');
    check('phone: the service worker kept the games', sw > 0 && kept, { sw, kept });
    await ev('location.reload(); true'); await sleep(3000);
    check('phone: reopening with the computer gone shows the games, not an error', await until('!!window.MirrorGames && window.MirrorGames.notice === "net"', 10000));
    await ev('window.MirrorGames.startGame("run"); true'); await sleep(300); await touch(info.w / 2, info.h * 0.5); await sleep(200);
    check('phone: and they play there', await ev('window.MirrorGames.cur.test.started'));
    await shot('phone-rescue-games');
  } finally {
    try { if (cdp) cdp.close(); } catch {}
    // Close the test tab on the phone, end the links.
    if (pageId) await new Promise((r) => http.get(`http://127.0.0.1:${devPort}/json/close/${pageId}`, (x) => { x.resume(); x.on('end', r); }).on('error', r));
    run(['reverse', '--remove', `tcp:${port}`]); run(['forward', '--remove', `tcp:${devPort}`]);
    endServer(); await netDown();
  }
}

main().catch((e) => { fails++; console.log('FAIL  crashed: ' + (e.stack || e.message)); }).finally(() => {
  console.log(`phone games: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
  setTimeout(() => process.exit(), 300);
});
