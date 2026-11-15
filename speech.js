// Speech to words for every player: local, offline, free, no limits; nothing leaves the computer.
// The user picks the model in Settings (setting speechModel, the same in the Windows player, the
// browser / phone player and the terminal). "auto" = the best one installed.
//   parakeet     Parakeet TDT 0.6B v3 (q8): best here, 25 languages
//   parakeet-q4  the same, smaller file
//   turbo        Whisper large-v3 turbo (q5): OpenAI's model, 99 languages
//   small        Whisper small (q5)
//   base         Whisper base (English): smallest, least accurate
//   device       no model: the player's own engine (Windows' speech / the browser's)
// Whisper models are kept loaded in whisper-server (one per model, closed after 10 idle minutes,
// shared by every caller through bridge/speech_servers.json), so only the first sentence pays
// for loading. Parakeet has no server: each sentence loads it (~1.5 s of the time).
// Files live in tools/whisper (git-ignored).
//   const speech = require('./speech.js');
//   speech.models()                         -> [{ id, label, size, installed }]
//   speech.chosen()                         -> the model id to use now ('' = none / device)
//   await speech.hear(wavFile, { model, translate, timeoutMs }) -> { ok, text, ms, kind, model }
//   speech.download(id, note, cb)           -> fetches a model (and the programs) into tools/whisper
//   node speech.js <file.wav> [--model id] [--translate] [--json] | --models | --download <id>
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile, spawn } = require('child_process');

const home = process.env.MIRROR_SPEECH_DIR || path.join(__dirname, 'tools', 'whisper');
const bridge = process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge');
const exe = (n) => path.join(home, 'Release', n + (process.platform === 'win32' ? '.exe' : ''));
const has = (f) => { try { return fs.statSync(f).size > 0; } catch { return false; } };
const big = (f) => { try { return fs.statSync(f).size > 1e7; } catch { return false; } };

const HF_PARAKEET = 'https://huggingface.co/ggml-org/parakeet-GGUF/resolve/main/';
const HF_WHISPER = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/';
const MODELS = [
  { id: 'parakeet', kind: 'parakeet', label: 'Parakeet v3: same words, bigger file (25 languages)', size: '640 MB', files: ['ggml-parakeet-tdt-0.6b-v3-q8_0.bin', 'ggml-parakeet-tdt-0.6b-v3-f16.bin'], url: HF_PARAKEET },
  { id: 'parakeet-q4', kind: 'parakeet', label: 'Parakeet v3 light: fastest, same words (best choice)', size: '340 MB', files: ['ggml-parakeet-tdt-0.6b-v3-q4_0.bin', 'ggml-parakeet-tdt-0.6b-v3-q4_k.bin'], url: HF_PARAKEET },
  { id: 'turbo', kind: 'whisper', label: 'Whisper large-v3 turbo: OpenAI\'s model (99 languages)', size: '550 MB', files: ['ggml-large-v3-turbo-q5_0.bin', 'ggml-large-v3-turbo.bin'], url: HF_WHISPER },
  { id: 'small', kind: 'whisper', label: 'Whisper small', size: '180 MB', files: ['ggml-small-q5_1.bin', 'ggml-small.en-q5_1.bin', 'ggml-small.bin'], url: HF_WHISPER },
  { id: 'base', kind: 'whisper', label: 'Whisper base: smallest, least accurate (English)', size: '150 MB', files: ['ggml-base.en.bin'], url: HF_WHISPER },
];
// Light first: the same words as the bigger file in speech_bench (99.8% clean, 99.2% noise) and 3-4x faster on a busy laptop.
const BEST = ['parakeet-q4', 'parakeet', 'turbo', 'small', 'base'];
const TRANSLATE = ['small', 'turbo', 'base'];   // Whisper multilingual translates into English (turbo less well)

const modelFile = (m) => m.files.map((n) => path.join(home, n)).find(big) || '';
const binOf = (m) => exe(m.kind === 'parakeet' ? 'parakeet-cli' : 'whisper-server');
const installed = (m) => !!modelFile(m) && has(binOf(m));
const byId = (id) => MODELS.find((m) => m.id === id);
function models() { return MODELS.map((m) => ({ id: m.id, kind: m.kind, label: m.label, size: m.size, installed: installed(m) })); }

// The setting (settings.json through catalog.js; MIRROR_SPEECH_MODEL for tests).
function setting() {
  if (process.env.MIRROR_SPEECH_MODEL) return process.env.MIRROR_SPEECH_MODEL;
  try { return String(require('./catalog.js').view().speechModel || 'auto'); } catch { return 'auto'; }
}
function chosen(want = setting()) {
  if (want === 'device') return '';
  const m = byId(want); if (m && installed(m)) return m.id;
  const best = BEST.map(byId).find(installed); return best ? best.id : '';
}
// Old callers: { kind, bin, model } of what would be used.
function engine({ translate, model } = {}) {
  const id = translate ? TRANSLATE.map(byId).find((m) => installed(m) && m.id !== 'base' && m.files[0].indexOf('.en') < 0)?.id || '' : chosen(model);
  const m = byId(id); return m ? { kind: translate ? 'whisper-translate' : m.kind, id: m.id, bin: binOf(m), model: modelFile(m) } : null;
}

// Half the cores (at most 4): on a busy laptop 4 threads took 4.8 s a sentence, 8 threads 7.3 s.
const threads = () => String(Math.max(2, Math.min(4, Math.floor(os.cpus().length / 2))));
// What the engines print for silence or noise, and Whisper's well-known made-up lines on silence.
const clean = (s) => String(s || '').replace(/\[[^\]]*\]|\([^)]*(music|noise|silence|blank|applause|laugh)[^)]*\)/gi, ' ').replace(/\s+/g, ' ').trim();
const MADE_UP = /^(thank you\.?|thanks for watching!?|you|\.+|bye\.?|thank you for watching\.?|subtitles by .*)$/i;

// ---------------------------------------------------------------- Whisper server (kept loaded)
const serversFile = () => path.join(bridge, 'speech_servers.json');
const readServers = () => { try { return JSON.parse(fs.readFileSync(serversFile(), 'utf8')); } catch { return {}; } };
const writeServers = (s) => { try { fs.mkdirSync(bridge, { recursive: true }); fs.writeFileSync(serversFile(), JSON.stringify(s)); } catch {} };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
function ping(port, ms = 400) {
  return new Promise((res) => { const q = http.get({ host: '127.0.0.1', port, path: '/', timeout: ms }, (r) => { r.resume(); res(r.statusCode < 500); }); q.on('error', () => res(false)); q.on('timeout', () => { q.destroy(); res(false); }); });
}
const freePort = () => new Promise((res) => { const s = require('net').createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const mine = new Map();   // servers this process started (closed by stopServers)
async function server(m, translate) {
  const key = m.id + (translate ? '-tr' : '');
  const all = readServers(); const s = all[key];
  if (s && alive(s.pid) && await ping(s.port)) { s.used = Date.now(); writeServers({ ...readServers(), [key]: s }); return s; }
  const port = await freePort();
  const lang = translate ? ['-l', 'auto', '-tr'] : modelFile(m).includes('.en') ? ['-l', 'en'] : ['-l', 'auto'];
  // Its own process group, no window; it outlives this caller (hands-free starts one node per sentence).
  const p = spawn(binOf(m), ['-m', modelFile(m), '--host', '127.0.0.1', '--port', String(port), '-t', threads(), '-bs', '1', '-bo', '1', '-nt', ...lang],
    { detached: true, stdio: 'ignore', windowsHide: true });
  p.on('error', () => {}); p.unref(); mine.set(key, p.pid);
  const t0 = Date.now(); while (Date.now() - t0 < 60000) { if (await ping(port, 300)) break; await new Promise((r) => setTimeout(r, 150)); }
  const rec = { pid: p.pid, port, model: m.id, used: Date.now() };
  writeServers({ ...readServers(), [key]: rec });
  return rec;
}
// Servers idle for 10 minutes are closed by whoever looks next (the scanner looks every few seconds).
function closeIdle(maxIdleMs = 600000) {
  const all = readServers(); let changed = false;
  for (const [k, s] of Object.entries(all)) {
    if (!alive(s.pid)) { delete all[k]; changed = true; continue; }
    if (Date.now() - (s.used || 0) > maxIdleMs) { try { process.kill(s.pid); } catch {} delete all[k]; changed = true; }
  }
  if (changed) writeServers(all);
}
async function stopServers() {
  const all = readServers();
  for (const [k, pid] of mine) { try { process.kill(pid); } catch {} if (all[k] && all[k].pid === pid) delete all[k]; }
  mine.clear(); writeServers(all);
}
function postWav(port, file, timeoutMs) {
  return new Promise((resolve, reject) => {
    const b = '----mirror' + Math.random().toString(16).slice(2);
    const head = Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\nContent-Type: audio/wav\r\n\r\n`);
    const tail = Buffer.from(`\r\n--${b}\r\nContent-Disposition: form-data; name="temperature"\r\n\r\n0.0\r\n--${b}\r\nContent-Disposition: form-data; name="response_format"\r\n\r\njson\r\n--${b}--\r\n`);
    const body = Buffer.concat([head, fs.readFileSync(file), tail]);
    const q = http.request({ host: '127.0.0.1', port, path: '/inference', method: 'POST', timeout: timeoutMs, headers: { 'Content-Type': 'multipart/form-data; boundary=' + b, 'Content-Length': body.length } }, (r) => {
      let s = ''; r.setEncoding('utf8'); r.on('data', (d) => { s += d; }); r.on('end', () => { try { resolve(JSON.parse(s).text || ''); } catch { reject(new Error('whisper-server: ' + s.slice(0, 120))); } });
    });
    q.on('error', reject); q.on('timeout', () => q.destroy(new Error('timed out'))); q.end(body);
  });
}

// ---------------------------------------------------------------- hearing
function runParakeet(m, file, timeoutMs) {
  return new Promise((resolve) => execFile(binOf(m), ['-m', modelFile(m), '-t', threads(), '-np', file], { windowsHide: true, timeout: timeoutMs, maxBuffer: 1 << 22 },
    (err, out) => resolve({ err, text: clean(out) })));
}
async function hear(file, { translate = false, timeoutMs = 30000, model } = {}) {
  const t0 = Date.now();
  const e = engine({ translate, model });
  if (!e) return { ok: false, text: '', kind: '', model: '', error: translate ? 'No speech model for translation (tools/whisper).' : 'No speech model (tools/whisper).', ms: 0 };
  if (!has(file)) return { ok: false, text: '', kind: e.kind, model: e.id, error: 'No sound file.', ms: 0 };
  const m = byId(e.id);
  try {
    let text;
    if (m.kind === 'parakeet' && !translate) { const r = await runParakeet(m, file, timeoutMs); if (r.err && !r.text) throw r.err; text = r.text; }
    else { const s = await server(m, translate); text = clean(await postWav(s.port, file, timeoutMs)); }
    if (MADE_UP.test(text)) text = '';
    return { ok: true, text, kind: e.kind, model: m.id, ms: Date.now() - t0, error: '' };
  } catch (err) { return { ok: false, text: '', kind: e.kind, model: m.id, ms: Date.now() - t0, error: String(err && err.message || err).slice(0, 200) }; }
}

// ---------------------------------------------------------------- download
function fetchTo(url, dest, note, cb, hops = 0) {
  const https = require('https');
  https.get(url, { headers: { 'User-Agent': 'mirror-for-claude' } }, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 6) { res.resume(); return fetchTo(new URL(res.headers.location, url).href, dest, note, cb, hops + 1); }
    if (res.statusCode !== 200) { res.resume(); return cb(new Error(`download failed (${res.statusCode})`)); }
    const total = Number(res.headers['content-length'] || 0); let got = 0, shown = 0;
    const part = dest + '.part'; const out = fs.createWriteStream(part);
    res.on('data', (d) => { got += d.length; if (total && got - shown > total / 20) { shown = got; note(`${path.basename(dest)}: ${Math.round(100 * got / total)}%`); } });
    res.pipe(out); out.on('error', cb);
    out.on('finish', () => out.close(() => { try { fs.renameSync(part, dest); cb(null); } catch (e) { cb(e); } }));
  }).on('error', cb);
}
let downloading = null;
function download(id, note = () => {}, cb = () => {}) {
  const m = byId(id); if (!m) return cb(new Error('Unknown model: ' + id));
  if (downloading) return cb(new Error('Already downloading ' + downloading));
  downloading = id;
  const done = (e) => { downloading = null; cb(e); };
  const getModel = () => { if (modelFile(m)) return done(null); fs.mkdirSync(home, { recursive: true }); fetchTo(m.url + m.files[0], path.join(home, m.files[0]), note, done); };
  if (has(binOf(m))) return getModel();
  note('Getting the speech programs...');
  require('./whisper.js').download(note, (e) => (e ? done(e) : getModel()));
}
const downloadingNow = () => downloading;

module.exports = { models, chosen, engine, hear, download, downloadingNow, clean, home, closeIdle, stopServers, MODELS };

if (require.main === module) {
  const a = process.argv.slice(2); const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  if (a[0] === '--warm') { const m = byId(chosen()); if (m && m.kind === 'whisper') server(m, false).then(() => process.exit(0)); }
  else if (a[0] === '--models') { console.log(JSON.stringify({ chosen: chosen(), setting: setting(), models: models() }, null, 1)); }
  else if (a[0] === '--download') download(a[1], (m) => console.log(m), (e) => { console.log(e ? 'ERROR ' + e.message : 'ready: ' + a[1]); process.exitCode = e ? 1 : 0; });
  else hear(a[0], { translate: a.includes('--translate'), model: val('--model') }).then((r) => {
    process.stdout.write(a.includes('--json') ? JSON.stringify(r) + '\n' : (r.ok ? r.text : 'ERROR ' + r.error) + '\n');
  });
}
