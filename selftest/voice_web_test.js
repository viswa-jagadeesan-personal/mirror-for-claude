// The browser / phone player's voice, for real (2026-11-15, user: "test very very intense, all
// words should be correct"). Headless Chrome hears a fake microphone that plays sentences spoken
// by Windows' voices; the page cuts them at pauses and sends them to a TEST server, whose
// speech.js turns them into words with the REAL models in tools/whisper. Checked for each model:
// five presses of the microphone button each put a sentence into the message box with every word
// right (hands-free and meetings were removed 2026-11-15, user: "keep mic only"). Also: "This
// device's own speech" leaves it to the browser.
// Windows only (voices); skipped without models or Chrome.
//   node selftest/voice_web_test.js [--models parakeet-q4,parakeet]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
const speech = require('../speech.js');
const smart = require('../smart.js');
const whisper = require('../whisper.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-web-'));
const cleanup = [];
process.on('exit', () => { for (const f of cleanup.reverse()) { try { f(); } catch {} } });
require('./cleanup.js')(work);
let checks = 0, fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); return ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2);
const want = (args.includes('--models') ? args[args.indexOf('--models') + 1] : 'parakeet-q4,parakeet').split(',');

const words = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
const same = (a, b) => words(a).join(' ') === words(b).join(' ');

// ---------------------------------------------------------------- the fake microphone
const SAID = {
  plain: 'Please add a dark mode toggle to the settings screen.',
  tests: 'Run the unit tests for the payment service.',
  ask: 'Can you walk me through how you would design a rate limiter?',
};
function say(list, out) {
  const ps = path.join(work, 'say.ps1');
  fs.writeFileSync(ps, `Add-Type -AssemblyName System.Speech
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 16000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono)
$list = Get-Content -Raw '${path.join(work, 'say.json')}' | ConvertFrom-Json
foreach ($c in $list) { $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice('Microsoft Zira Desktop'); $s.SetOutputToWaveFile($c.file, $fmt); $s.Speak($c.text); $s.Dispose() }
`);
  const items = list.map((text, i) => ({ text, file: path.join(work, `s${i}.wav`) }));
  fs.writeFileSync(path.join(work, 'say.json'), JSON.stringify(items));
  spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps], { windowsHide: true, timeout: 120000 });
  const pcm = (f) => { const b = fs.readFileSync(f); return b.subarray(b.indexOf('data') + 8); };
  const quiet = (ms) => Buffer.alloc(Math.round(16 * ms) * 2);
  const parts = [quiet(1500)]; for (const it of items) parts.push(pcm(it.file), quiet(2500));
  parts.push(quiet(2000));
  fs.writeFileSync(out, whisper.wav(Buffer.concat(parts)));
}

// ---------------------------------------------------------------- test server and Chrome
function startServer(settings) {
  const bridge = path.join(work, 'bridge'); const projects = path.join(work, 'projects');
  fs.mkdirSync(bridge, { recursive: true }); fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(path.join(work, 'settings.json'), JSON.stringify(settings));
  const env = { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_HOTKEYS: '1', MIRROR_TEST_QUIET: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MINI_PLAYER_BRIDGE: bridge, MIRROR_DOWNLOADS: path.join(work, 'Downloads'), MIRROR_MEETINGS: path.join(work, 'meetings'), MIRROR_SEARCH_INDEX: path.join(work, 'index'), MINI_PLAYER_ATTACHMENTS: path.join(work, 'attachments') };
  const child = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  cleanup.push(() => { try { child.kill(); } catch {} });
  // Whisper servers the test server started (they live outside the Temp folder): closed at the end.
  cleanup.push(() => { try { for (const s of Object.values(JSON.parse(fs.readFileSync(path.join(bridge, 'speech_servers.json'), 'utf8')))) process.kill(s.pid); } catch {} });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; const m = /MIRROR_WEB_URL (\S+)/.exec(out); if (m) resolve({ child, url: m[1], bridge }); });
    child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => reject(new Error(`server exited ${code}: ${out}`)));
    setTimeout(() => reject(new Error('no address in 15 s: ' + out)), 15000);
  });
}
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const wait = new Map(); const events = [];
    ws.onopen = () => resolve({ events, send: (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }), close: () => ws.close() });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } else if (m.method) events.push(m); };
  });
}
async function openPage(srv, fake) {
  const profile = fs.mkdtempSync(path.join(work, 'profile-'));
  const chrome = spawn(smart.findBrowser(), ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${fake}`, '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let dport = ''; for (let i = 0; i < 100 && !dport; i++) { await sleep(100); try { dport = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
  const cdp = await connect(`ws://127.0.0.1:${dport[0]}${dport[1].trim()}`);
  cleanup.push(() => { try { cdp.send('Browser.close'); } catch {} try { chrome.kill(); } catch {} });
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, s);
  await send('Page.enable'); await send('Runtime.enable');
  const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
  await cdp.send('Browser.grantPermissions', { origin: new URL(srv.url).origin, permissions: ['audioCapture'] });
  await send('Page.navigate', { url: srv.url });
  for (let i = 0; i < 100; i++) { let ready = false; try { ready = await run('typeof S !== "undefined" && !!S && !!CAT && typeof voiceStart === "function"'); } catch {} if (ready) break; await sleep(100); }
  await run('window.__sent = []; sendText = async (x) => { window.__sent.push(x); return { ok: true }; }; window.__hears = []; const _p = post; post = async (u, b) => { const r = await _p(u, b); if (u === "/hear" && b && b.pcm) window.__hears.push({ text: r.text, ms: r.ms, model: r.model, error: r.error }); return r; }; true');
  return { cdp, run, chrome, close: async () => { try { await cdp.send('Browser.close'); } catch {} try { chrome.kill(); } catch {} } };
}
async function waitFor(run, expr, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { const v = await run(expr); if (v) return v; } catch {} await sleep(250); } return null; }

// ---------------------------------------------------------------- one model
async function partModel(model, fake) {
  const srv = await startServer({ speechModel: model, language: 'en' });
  const pg = await openPage(srv, fake);
  const { run } = pg;
  const st = await waitFor(run, '(voiceInfo.at = 0, voiceRefresh(), voiceInfo.st && voiceInfo.st.model ? voiceInfo.st : null)', 8000);
  check(`${model}: the page knows the computer's model`, st && st.model === model && st.setting === model, JSON.stringify(st));

  // Microphone button, five presses in a row: each puts one sentence into the box, every word right.
  const got = [];
  for (let i = 0; i < 5; i++) {
    await run('window.__hears = []; $("msg").value = ""; micClick(); true');
    const boxText = await waitFor(run, '$("msg").value.trim() || null', 60000);
    const hear = await run('window.__hears.slice()');
    got.push({ text: boxText, ms: (hear.find((h) => h.text) || {}).ms });
    check(`${model}: microphone press ${i + 1}: the exact words land in the message box`, Object.values(SAID).some((x) => same(x, boxText || '')), `box: "${boxText}"  heard: ${JSON.stringify(hear)}`);
    await run('if (micRec) { try { micRec.stop(); } catch {} micRec = null; } true'); await sleep(600);
  }
  const ms = got.map((g) => g.ms).filter(Boolean).sort((x, y) => x - y);
  console.log(`      ${model}: words back ${ms[0]}-${ms[ms.length - 1]} ms after a sentence ends (median ${ms[Math.floor(ms.length / 2)]})`);
  await pg.close(); srv.child.kill(); await sleep(500);
}

(async () => {
  if (process.platform !== 'win32') { console.log('SKIP  voice web test: Windows voices only'); return; }
  if (!smart.findBrowser()) { console.log('SKIP  voice web test: no Chrome or Edge'); return; }
  const have = speech.models().filter((m) => m.installed).map((m) => m.id);
  const models = want.filter((m) => have.includes(m));
  if (!models.length) { console.log('SKIP  voice web test: no speech models in tools/whisper'); return; }
  const fake = path.join(work, 'mic.wav'); say(Object.values(SAID), fake);
  check('fake microphone made from spoken sentences', fs.existsSync(fake) && fs.statSync(fake).size > 100000);
  for (const m of models) { try { await partModel(m, fake); } catch (e) { check(`${m}: ran without an error`, false, e.stack); } }

  // "This device's own speech": the page does not send sound to the computer.
  const srv = await startServer({ speechModel: 'device' }); const pg = await openPage(srv, fake);
  const st = await waitFor(pg.run, '(voiceInfo.at = 0, voiceRefresh(), voiceInfo.st ? voiceInfo.st : null)', 8000);
  check('device: "This device\'s own speech" keeps the browser\'s own engine (no sound sent)', st && st.setting === 'device' && (await pg.run('computerSpeech()')) === false, JSON.stringify(st));
  await pg.close(); srv.child.kill();
  console.log(`\nvoice web: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
  setTimeout(() => process.exit(), 1500);
})();
