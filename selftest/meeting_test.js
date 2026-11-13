// Meetings on any system (whisper.js, meeting_server.js, the page's Meeting sheet,
// mac_audio.swift's place in it). Whisper and the Mac helper are played by
// stand-ins (selftest/whisper_standin.js, mac_audio_standin.js), so this runs on
// Windows, Mac and Linux without downloads. Parts:
//   1. the pieces: cleaning Whisper's words, picking the download, sentence cutting, question rules
//   2. the server's /meet: start, sound in, captions out, questions marked, notes,
//      transcript, Save to Downloads, the Mac helper (sound and a refused permission), phone refused
//   3. the page in headless Chrome with a fake sound input: Meeting sheet, captions,
//      a question sent to Claude, Summary, Stop
// --real also hears a spoken sentence with the REAL whisper-cli in tools/whisper (if there).
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const smart = require('../smart.js');
const whisper = require('../whisper.js');
const meet = require('../meeting_server.js');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-meeting-test-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}   -> ${String(detail).slice(0, 500)}`); } else if (args.includes('--show-pass')) console.log(`PASS  ${name}`); return ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cleanup = [];
const noise = (ms, amp = 0.3) => { const b = Buffer.alloc(ms * 32); if (amp) for (let i = 0; i < ms * 16; i++) b.writeInt16LE(Math.round((Math.random() * 2 - 1) * amp * 32767), i * 2); return b; };

// Stand-in Whisper: a scripted list of sentences; a "model" file big enough to count.
const say = path.join(work, 'say.json'); const wlog = path.join(work, 'whisper.log');
const model = path.join(work, 'model.bin'); fs.writeFileSync(model, ''); fs.truncateSync(model, 11e6);
const standinEnv = { MIRROR_WHISPER_BIN: path.join(__dirname, 'whisper_standin.js'), MIRROR_WHISPER_MODEL: model, MIRROR_WHISPER_SAY: say, MIRROR_WHISPER_LOG: wlog };
const script = (list) => { fs.writeFileSync(say, JSON.stringify(list)); try { fs.unlinkSync(say + '.n'); } catch {} try { fs.unlinkSync(wlog); } catch {} };

async function partPieces() {
  check('clean: drops [BLANK_AUDIO], (music) and time stamps', whisper.clean('[00:00:00.000 --> 00:00:02.000]  Hello there.\n[BLANK_AUDIO]\n(music)\n') === 'Hello there.', whisper.clean('[00:00:00.000 --> 00:00:02.000]  Hello there.\n[BLANK_AUDIO]\n(music)\n'));
  check('clean: keeps real words over several lines', whisper.clean(' So tell me\n about yourself.\n') === 'So tell me about yourself.', '');
  const rel = [{ tag_name: 'v1.9.5', assets: [] }, { tag_name: 'b5454', assets: ['whisper-bin-x64.zip', 'whisper-bin-ubuntu-x64.tar.gz', 'whisper-bin-ubuntu-arm64.tar.gz', 'whisper-bin-win-cpu-arm64.zip'].map((n) => ({ name: n, browser_download_url: 'https://x/' + n })) }];
  check('download: Windows x64 gets whisper-bin-x64.zip from the newest release that has it', (whisper.assetFor(rel, 'win32', 'x64') || {}).name === 'whisper-bin-x64.zip' && whisper.assetFor(rel, 'win32', 'x64').release === 'b5454', JSON.stringify(whisper.assetFor(rel, 'win32', 'x64')));
  check('download: Linux x64 / arm64 get the Ubuntu builds', (whisper.assetFor(rel, 'linux', 'x64') || {}).name === 'whisper-bin-ubuntu-x64.tar.gz' && (whisper.assetFor(rel, 'linux', 'arm64') || {}).name === 'whisper-bin-ubuntu-arm64.tar.gz', '');
  check('download: macOS has no ready-made build (Homebrew instead)', whisper.assetFor(rel, 'darwin', 'arm64') === null, '');
  const w = whisper.wav(Buffer.alloc(3200));
  check('wav: 44-byte header, 16 kHz mono 16-bit', w.length === 3244 && w.toString('ascii', 0, 4) === 'RIFF' && w.readUInt32LE(24) === 16000 && w.readUInt16LE(22) === 1 && w.readUInt16LE(34) === 16, '');

  // Sentence cutting, with a pretend hearing that reports each piece's length.
  const got = []; const heard = (pcm, cb) => setTimeout(() => cb(null, `piece of ${Math.round(pcm.length / 32 / 100) * 100} ms`), 30);
  const s = new whisper.Segmenter({ hear: heard, onText: (t, who) => got.push(who + ': ' + t) });
  s.push(noise(1000, 0)); s.push(noise(1200)); s.push(noise(900, 0)); s.push(noise(150)); s.push(noise(900, 0)); s.push(noise(800)); s.push(noise(1000, 0));
  await sleep(300);
  check('sentences: two sentences cut at the pauses, a 150 ms click ignored', got.length === 2 && /piece of (1800|1900|2000) ms/.test(got[0]) && got.every((g) => g.startsWith('Them: ')), got.join(' | '));
  const long = []; const s2 = new whisper.Segmenter({ hear: heard, onText: (t) => long.push(t), maxMs: 15000 });
  s2.push(noise(32000)); await sleep(300);
  check('sentences: a 32 s stretch without a pause is cut at 15 s', long.length === 2 && /15000/.test(long[0]), long.join(' | '));
  const order = []; const slow = (pcm, cb) => setTimeout(() => cb(null, String(pcm.length)), pcm.length > 40000 ? 200 : 10);
  const s3 = new whisper.Segmenter({ hear: slow, onText: (t) => order.push(Number(t)) });
  s3.push(noise(2000)); s3.push(noise(800, 0)); s3.push(noise(500)); s3.push(noise(800, 0)); await sleep(500);
  check('sentences: given back in the order they were said, one at a time', order.length === 2 && order[0] > order[1], order.join(','));

  for (const q of ['Can you tell me about yourself', 'So what would you do differently next time', 'Walk me through your last project', 'Why did you leave your last job?', 'how does the cache work']) check(`question: "${q}"`, meet.isQuestion(q), '');
  for (const q of ['Thanks everyone for joining', 'I think that is fine', 'Okay', 'Let us start with the agenda']) check(`not a question: "${q}"`, !meet.isQuestion(q), '');
  check('note: "note send the price list by Friday"', meet.noteOf('note send the price list by Friday') === 'send the price list by Friday', '');
  check('not a note: "notably the price went up"', !meet.noteOf('notably the price went up'), '');
  check('question prompt: short answer, 2 to 4 sentences', /Question heard in my meeting: "Why Rust\?"/.test(meet.questionPrompt('Why Rust?')) && /2 to 4 sentences/.test(meet.questionPrompt('x')), '');
  // The same rules as the Windows player's handsfree.ps1 (one place to change them each).
  const ps = fs.readFileSync(path.join(root, 'handsfree.ps1'), 'utf8'); const js = fs.readFileSync(path.join(root, 'meeting_server.js'), 'utf8'); const page = fs.readFileSync(path.join(root, 'mirror_web_more.js'), 'utf8');
  const prompt = 'Give me a short, clear answer I can say out loud (2 to 4 sentences, plain words, no tools).';
  check('the question prompt is word for word the same in all three places', ps.includes(prompt) && js.includes(prompt) && page.includes(prompt), '');
  check('the question words are the same as the Windows player\'s', js.includes('(what|why|how|when|where|who|whom|which|whose|can|could|would|will|should|do|does|did|is|are|was|were|have|has|tell me|explain|describe|walk me|give me|share|talk me)') && ps.includes('(what|why|how|when|where|who|whom|which|whose|can|could|would|will|should|do|does|did|is|are|was|were|have|has|tell me|explain|describe|walk me|give me|share|talk me)'), '');
  // The Mac helper source: sound only, 16 kHz mono, asks for the permission, writes standard output.
  const sw = fs.readFileSync(path.join(root, 'mac_audio.swift'), 'utf8');
  check('Mac helper: ScreenCaptureKit, sound on, 16 kHz, one channel, not its own sound', /import ScreenCaptureKit/.test(sw) && /capturesAudio = true/.test(sw) && /sampleRate = 16000/.test(sw) && /channelCount = 1/.test(sw) && /excludesCurrentProcessAudio = true/.test(sw), '');
  check('Mac helper: 16-bit samples to standard output, problems to standard error', /FileHandle\.standardOutput/.test(sw) && /Int16/.test(sw) && /standardError/.test(sw) && /permission or start failed/.test(sw), '');
  check('Mac helper: the server builds it with the right frameworks', /'-framework', 'ScreenCaptureKit'/.test(js) && /'-framework', 'CoreMedia'/.test(js) && /mac_audio\.swift/.test(js), '');
}

function startServer(extraEnv) {
  const bridge = path.join(work, 'bridge'); const projects = path.join(work, 'projects');
  fs.mkdirSync(bridge, { recursive: true }); fs.mkdirSync(projects, { recursive: true });
  const env = { ...process.env, ...standinEnv, MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json'), MIRROR_DOWNLOADS: path.join(work, 'Downloads'), MIRROR_MEETINGS: path.join(work, 'meetings'), MIRROR_SEARCH_INDEX: path.join(work, 'index'), MIRROR_TOOLS_DIR: path.join(work, 'tools'), MINI_PLAYER_ATTACHMENTS: path.join(work, 'attachments'), ...extraEnv };
  const child = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
  cleanup.push(() => { try { child.kill(); } catch {} });
  return new Promise((resolve, reject) => {
    let out = '';
    child.stdout.on('data', (d) => { out += d; const m = /MIRROR_WEB_URL (\S+)/.exec(out); if (m) resolve({ child, url: m[1], bridge, out: () => out }); });
    child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => reject(new Error(`server exited ${code}: ${out}`)));
    setTimeout(() => reject(new Error('no address in 10 s: ' + out)), 10000);
  });
}
function request(url, opts = {}) {
  return new Promise((resolve) => {
    const u = new URL(url);
    const req = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: opts.method || 'GET', headers: opts.headers || {} }, (res) => {
      let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve((() => { try { return JSON.parse(body); } catch { return { raw: body, status: res.statusCode }; } })()));
    });
    req.on('error', (e) => resolve({ error: e.message }));
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

async function partServer() {
  const srv = await startServer({ MIRROR_MAC_AUDIO_BIN: path.join(__dirname, 'mac_audio_standin.js') });
  const base = srv.url.split('?')[0].replace(/\/$/, ''); const key = new URL(srv.url).searchParams.get('t');
  const post = (body) => request(`${base}/meet?t=${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mirror-Key': key }, body: JSON.stringify(body) });
  let r = await post({ action: 'status' });
  check('server: status says the speech engine is ready and the Mac helper is there', r.ok && r.whisper.ready && r.mac.available && r.mac.built && !r.running, JSON.stringify(r));

  script(['Thanks everyone for joining today.', 'Can you tell me about a project you are proud of?', 'I built the payments system.', 'Note: send the price list by Friday.']);
  r = await post({ action: 'start', source: 'tab' });
  check('server: a meeting starts with a transcript file', r.ok && /meeting-\d{8}-\d{6}\.md$/.test(r.file) && fs.existsSync(r.file), JSON.stringify(r));
  const file = r.file;
  const sendSound = async (who, pcm) => { let last = null; for (let at = 0; at < pcm.length; at += 16000) last = await post({ action: 'audio', who, pcm: pcm.subarray(at, at + 16000).toString('base64'), after: 0 }); return last; };
  await sendSound('Them', Buffer.concat([noise(1500), noise(1000, 0), noise(1800), noise(1000, 0)]));
  let lines = [];
  // (The stand-in hands out its sentences in call order, so the microphone's sound goes after the shared sound's are back.)
  for (let i = 0; i < 40 && lines.length < 2; i++) { await sleep(150); r = await post({ action: 'poll', after: 0 }); lines = r.lines || []; }
  await sendSound('You', Buffer.concat([noise(1200), noise(1000, 0), noise(1300), noise(1000, 0)]));
  for (let i = 0; i < 40 && lines.length < 4; i++) { await sleep(150); r = await post({ action: 'poll', after: 0 }); lines = r.lines || []; }
  const show = lines.map((l) => `${l.who}: ${l.text}${l.question ? ' (?)' : ''}`).join(' | ');
  check('server: four sentences come back as captions, in order', lines.length === 4, show);
  check('server: "Them" lines from the shared sound', lines[0] && lines[0].who === 'Them' && lines[0].text === 'Thanks everyone for joining today.' && lines[1].who === 'Them', show);
  check('server: the question is marked, the thanks is not', lines[1] && lines[1].question === true && lines[0].question === false, show);
  check('server: "You" lines from the microphone, never marked as questions', lines[2] && lines[2].who === 'You' && lines[2].question === false, show);
  check('server: "Note: ..." said by you is kept as a note', lines[3] && lines[3].who === 'NOTE' && lines[3].text === 'send the price list by Friday.', show);
  r = await post({ action: 'poll', after: 2 });
  check('server: poll with "after" gives only the newer lines', (r.lines || []).length === 2 && r.lines[0].n === 3, JSON.stringify(r.lines));
  check('server: talk meter counts both sides, timer runs', r.you > 0 && r.them > 0 && r.seconds >= 0, JSON.stringify({ you: r.you, them: r.them, s: r.seconds }));
  const text = fs.readFileSync(file, 'utf8');
  check('server: the transcript file has every line', /Them: Thanks everyone/.test(text) && /Them: Can you tell me/.test(text) && /You: I built the payments system/.test(text) && /NOTE: send the price list/.test(text), text);
  check('server: Whisper is given whole sentences (not cut mid-word)', fs.readFileSync(wlog, 'utf8').trim().split('\n').map(Number).every((ms) => ms >= 1100), fs.readFileSync(wlog, 'utf8'));
  r = await post({ action: 'save' });
  check('server: Save puts a copy in Downloads', r.ok && fs.existsSync(r.to) && /Meeting \d{4}-\d\d-\d\d \d{4}\.md$/.test(r.to) && fs.readFileSync(r.to, 'utf8') === fs.readFileSync(file, 'utf8'), JSON.stringify(r));
  r = await post({ action: 'audio', who: 'Them', pcm: Buffer.alloc(200000).toString('base64') });
  check('server: an oversized piece of sound is refused', r.ok === false || r.error === 'too big', JSON.stringify(r).slice(0, 200));
  r = await post({ action: 'stop' });
  check('server: Stop ends the meeting', r.ok && !(await post({ action: 'status' })).running, JSON.stringify(r));
  r = await post({ action: 'save', file: path.join(work, 'settings.json') });
  check('server: Save refuses files outside the meetings folder', r.ok === false, JSON.stringify(r));

  // The Mac helper: whole computer's sound.
  script(['Welcome to the weekly sync.', 'What did you finish this week?']);
  r = await post({ action: 'start', source: 'mac' });
  check('Mac helper: a meeting with the whole computer\'s sound starts', r.ok, JSON.stringify(r));
  lines = [];
  for (let i = 0; i < 60 && lines.length < 2; i++) { await sleep(150); r = await post({ action: 'poll', after: 0 }); lines = r.lines || []; }
  check('Mac helper: its sound becomes captions (2 sentences, the second a question)', lines.length === 2 && lines[0].who === 'Them' && lines[1].question === true, lines.map((l) => l.text).join(' | ') + ' ' + (r.problem || ''));
  await post({ action: 'stop' });
  srv.child.kill();

  // A refused macOS permission is explained.
  const srv2 = await startServer({ MIRROR_MAC_AUDIO_BIN: path.join(__dirname, 'mac_audio_standin.js'), MIRROR_STANDIN_FAIL: 'permission' });
  const base2 = srv2.url.split('?')[0].replace(/\/$/, ''); const key2 = new URL(srv2.url).searchParams.get('t');
  const post2 = (body) => request(`${base2}/meet?t=${key2}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mirror-Key': key2 }, body: JSON.stringify(body) });
  await post2({ action: 'start', source: 'mac' }); await sleep(800);
  r = await post2({ action: 'poll', after: 0 });
  check('Mac helper: a refused "Screen & System Audio Recording" permission is explained', /System Settings/.test(r.problem || ''), JSON.stringify(r));
  await post2({ action: 'stop' });
  r = await request(`${base2}/meet?t=${key2}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"status"}' });
  check('server: /meet without the page\'s key header is refused', r.error === 'missing header' || r.status === 403, JSON.stringify(r));
  srv2.child.kill();

  // No speech engine yet: start says what to do.
  const srv3 = await startServer({ MIRROR_WHISPER_BIN: path.join(work, 'nothing-here.exe'), MIRROR_WHISPER_MODEL: path.join(work, 'nothing.bin') });
  const base3 = srv3.url.split('?')[0].replace(/\/$/, ''); const key3 = new URL(srv3.url).searchParams.get('t');
  r = await request(`${base3}/meet?t=${key3}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mirror-Key': key3 }, body: '{"action":"start","source":"tab"}' });
  check('server: without the speech engine, start explains "Get speech engine"', r.ok === false && r.needs === 'whisper' && /speech engine/i.test(r.error), JSON.stringify(r));
  srv3.child.kill();
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const wait = new Map(); const events = [];
    ws.onopen = () => resolve({ events, send: (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId })); }), close: () => ws.close() });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } else if (m.method) events.push(m); };
  });
}
async function partPage() {
  const browser = smart.findBrowser && smart.findBrowser();
  if (!browser) { console.log('SKIP  page part: no Chrome or Edge found'); return; }
  // The fake sound input: two "sentences" of loud sound with pauses (Chrome plays the file over and over).
  const fake = path.join(work, 'fake_input.wav');
  fs.writeFileSync(fake, whisper.wav(Buffer.concat([noise(1500, 0), noise(1500), noise(1500, 0), noise(1800), noise(3000, 0)])));
  script(['Thanks for coming in today.', 'Can you walk me through how you would design a rate limiter?']);
  const srv = await startServer({});
  const beat = setInterval(() => { try { fs.writeFileSync(path.join(srv.bridge, 'alive.1.json'), JSON.stringify({ time: Date.now() })); } catch {} }, 1000);
  cleanup.push(() => clearInterval(beat));
  const profile = path.join(work, 'profile');
  const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${fake}`, '--autoplay-policy=no-user-gesture-required', '--auto-select-tab-capture-source-by-title=Meeting Test Tab', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  cleanup.push(() => { try { chrome.kill(); } catch {} });
  let dport = '';
  for (let i = 0; i < 100 && !dport; i++) { await sleep(100); try { dport = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
  if (!check('page: headless Chrome started', !!dport, '')) return;
  const cdp = await connect(`ws://127.0.0.1:${dport[0]}${dport[1].trim()}`);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, s);
  await send('Page.enable'); await send('Runtime.enable');
  const run = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
  await send('Browser.grantPermissions', { origin: new URL(srv.url).origin, permissions: ['audioCapture'] }).catch(() => cdp.send('Browser.grantPermissions', { origin: new URL(srv.url).origin, permissions: ['audioCapture'] }));
  await send('Page.navigate', { url: srv.url });
  for (let i = 0; i < 80; i++) { let ready = false; try { ready = await run('typeof S !== "undefined" && !!S && !!CAT && typeof meetSheet === "function"'); } catch {} if (ready) break; await sleep(100); }
  await run('window.__sent = []; sendText = async (x) => { window.__sent.push(x); return { ok: true }; }; true');
  await run('ACT.meeting(); true'); for (let i = 0; i < 40; i++) { await sleep(200); if (await run('!!document.querySelector("[data-meet=tab]")')) break; }
  const sheet = await run('({ title: (document.querySelector("#sheetPanel h3") || {}).textContent || "", tab: !!document.querySelector("[data-meet=tab]"), dev: !!document.querySelector("[data-meet=device]"), mac: !!document.querySelector("[data-meet=mac]"), macOff: !!(document.querySelector("[data-meet=mac]") || {}).disabled, devices: document.querySelectorAll("#meetDev option").length })');
  check('page: the Meeting button opens the Meeting sheet with the three sound sources', /Meeting/.test(sheet.title) && sheet.tab && sheet.dev && sheet.mac, JSON.stringify(sheet));
  check(`page: the Mac source is greyed out here with the reason (not a Mac)`, process.platform === 'darwin' || sheet.macOff, JSON.stringify(sheet));
  check('page: the fake sound input is offered', sheet.devices >= 1, JSON.stringify(sheet));
  await run('document.querySelector("#meetMic").checked = false; document.querySelector("[data-meet=device]").click(); true');
  for (let i = 0; i < 40; i++) { await sleep(250); if (await run('!!meetRun || !!((document.getElementById("meetErr") || {}).textContent)')) break; }
  const started = await run('({ run: !!meetRun, err: (document.getElementById("meetErr") || {}).textContent || "", cap: !!document.getElementById("meetCap"), state: meetRun && meetRun.ctx.state })');
  check('page: "Hear this sound input" starts capturing', started.run && started.cap && started.state === 'running', JSON.stringify(started));
  let got = {};
  for (let i = 0; i < 80; i++) { await sleep(250); got = await run('({ lines: meetRun ? meetRun.lines.map((l) => l.who + ": " + l.text) : [], sent: window.__sent.slice(), cap: (document.getElementById("meetCap") || {}).textContent || "" })'); if (got.lines.length >= 2 && got.sent.length) break; }
  check('page: the fake input\'s two sentences show as captions', got.lines.length >= 2 && got.lines[0] === 'Them: Thanks for coming in today.' && /rate limiter/.test(got.lines[1]) && /Them: Thanks for coming in today/.test(got.cap), JSON.stringify(got));
  check('page: the question is sent to Claude for a short answer (and only the question)', got.sent.length === 1 && /^Question heard in my meeting: "Can you walk me through how you would design a rate limiter\?"/.test(got.sent[0]), JSON.stringify(got.sent));
  await run('document.querySelector("[data-meetdo=summary]").click(); true'); await sleep(200);
  const sent2 = await run('window.__sent.slice()');
  check('page: Summary asks Claude to read the transcript file', sent2.length === 2 && /Read the meeting transcript at .*meeting-\d{8}-\d{6}\.md and write a short summary/.test(sent2[1]), JSON.stringify(sent2));
  const dl = path.join(work, 'Downloads'); const clickAt = Date.now() - 1000;
  await run('document.querySelector("[data-meetdo=save]").click(); new Promise((r) => setTimeout(r, 500))');
  const saved = fs.existsSync(path.join(work, 'Downloads')) ? fs.readdirSync(path.join(work, 'Downloads')).filter((f) => /^Meeting .*\.md$/.test(f)) : [];
  check('page: Save transcript puts it in Downloads', saved.some((x) => fs.statSync(path.join(dl, x)).mtimeMs >= clickAt), saved.join(','));
  // Save's own message first (on a busy computer it came after Stop's and replaced it).
  for (let i = 0; i < 50 && !/Saved/.test(await run('document.getElementById("toast").textContent')); i++) await sleep(100);
  await run('document.querySelector("[data-meetdo=stop]").click(); new Promise((r) => setTimeout(r, 800))');
  const after = await run('({ run: !!meetRun, toast: document.getElementById("toast").textContent })');
  const st = await request(`${srv.url.split('?')[0].replace(/\/$/, '')}/meet?t=${new URL(srv.url).searchParams.get('t')}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mirror-Key': new URL(srv.url).searchParams.get('t') }, body: '{"action":"status"}' });
  check('page: Stop ends it in the page and on the computer', !after.run && st.running === false && /Meeting ended/.test(after.toast), JSON.stringify(after) + JSON.stringify(st));

  // Option 1: the sound of another browser tab (as with Meet / Teams / Zoom on the web).
  // Chrome picks the tab by its title (the test's stand-in for the person choosing it).
  script(['Hello from the meeting tab.', 'What is your notice period?']);
  const tabWav = whisper.wav(Buffer.concat([noise(800, 0), noise(1500), noise(1500, 0), noise(1500), noise(3000, 0)]));
  const tabHtml = '<title>Meeting Test Tab</title><audio id="a" autoplay loop src="data:audio/wav;base64,' + tabWav.toString('base64') + '"></audio><script>document.getElementById("a").play().catch(()=>{})</script>';
  await cdp.send('Target.createTarget', { url: 'data:text/html;base64,' + Buffer.from(tabHtml).toString('base64'), background: true });
  await sleep(800);
  await run('ACT.meeting(); true'); for (let i = 0; i < 40; i++) { await sleep(200); if (await run('!!document.querySelector("[data-meet=tab]")')) break; }
  await run('document.querySelector("#meetMic").checked = false; document.querySelector("[data-meet=tab]").click(); true');
  let tabStart = {};
  for (let i = 0; i < 40; i++) { await sleep(250); tabStart = await run('({ run: !!meetRun, err: (document.getElementById("meetErr") || {}).textContent || "" })'); if (tabStart.run || tabStart.err) break; }
  check('tab: sharing a browser tab\'s sound starts', tabStart.run, JSON.stringify(tabStart));
  let tabGot = {};
  for (let i = 0; tabStart.run && i < 80; i++) { await sleep(250); tabGot = await run('({ lines: meetRun ? meetRun.lines.map((l) => l.who + ": " + l.text) : [], sent: window.__sent.slice(2) })'); if (tabGot.lines.length >= 2 && tabGot.sent.length) break; }
  check('tab: the tab\'s sound becomes captions and its question goes to Claude', tabGot.lines && tabGot.lines[0] === 'Them: Hello from the meeting tab.' && tabGot.sent.length === 1 && /notice period/.test(tabGot.sent[0]), JSON.stringify(tabGot));
  await run('meetStop().then(() => true)');

  const errs = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => JSON.stringify(e.params).slice(0, 300));
  check('page: no page errors', errs.length === 0, errs.join(' | '));
  cdp.close(); srv.child.kill();
}

async function partReal() {
  const f = whisper.find();
  if (!f.ready || /standin/.test(f.bin)) { console.log('SKIP  real Whisper: not installed (node whisper.js --download)'); return; }
  const wav = args[args.indexOf('--real') + 1];
  if (!wav || !fs.existsSync(wav)) { console.log('SKIP  real Whisper: give a spoken .wav after --real'); return; }
  const b = fs.readFileSync(wav); let at = 12; while (at < b.length - 8 && b.toString('ascii', at, at + 4) !== 'data') at += 8 + b.readUInt32LE(at + 4);
  const t0 = Date.now();
  const text = await new Promise((res) => whisper.transcribe(b.subarray(at + 8, at + 8 + b.readUInt32LE(at + 4)), (e, t) => res(e ? 'ERROR ' + e.message : t)));
  check(`real Whisper heard: "${text}" in ${Date.now() - t0} ms`, !/^ERROR/.test(text) && text.split(' ').length >= 4, text);
}

(async () => {
  try {
    await partPieces();
    await partServer();
    await partPage();
    if (args.includes('--real')) await partReal();
  } catch (e) { fails++; console.log('FAIL  crashed: ' + (e && e.stack || e)); }
  finally { for (const c of cleanup) { try { c(); } catch {} } }
  console.log(`meeting: ${checks} checks, ${fails} failed`);
  setTimeout(() => process.exit(fails ? 1 : 0), 300);
})();
