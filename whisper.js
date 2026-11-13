// Local Whisper (whisper.cpp) for meeting captions on any system: plain Node.
//   find()                 -> { bin, model, problem }  where the program and the model are
//   download(note, cb)     -> fetches them into tools/whisper/ (Windows / Linux: the
//                             ready-made whisper.cpp build from GitHub; macOS: Homebrew's
//                             whisper-cpp; every system: the English "base" model, 148 MB)
//   transcribe(pcm, cb)    -> words of 16 kHz 16-bit mono sound
//   Segmenter              -> cuts a live sound stream into sentences at pauses and
//                             transcribes them one at a time, in order.
// Nothing leaves the computer: the sound is turned into words here.
// node whisper.js --check | --download | --hear <file.wav>
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const { spawn, spawnSync } = require('child_process');

const toolsDir = process.env.MIRROR_TOOLS_DIR || path.join(__dirname, 'tools');
const home = path.join(toolsDir, 'whisper');
const exe = process.platform === 'win32' ? '.exe' : '';
const MODEL = 'ggml-base.en.bin';
const MODEL_URL = process.env.MIRROR_WHISPER_MODEL_URL || 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/' + MODEL;
const RELEASES = process.env.MIRROR_WHISPER_RELEASES || 'https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=10';

// ---------------------------------------------------------------- finding
function onPath(name) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  return r.status === 0 ? String(r.stdout).split(/\r?\n/)[0].trim() : '';
}
function walk(dir, name, depth = 3) {
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isFile() && e.name.toLowerCase() === name.toLowerCase()) return p;
      if (e.isDirectory() && depth > 0) { const f = walk(p, name, depth - 1); if (f) return f; }
    }
  } catch {}
  return '';
}
function find() {
  const bins = [process.env.MIRROR_WHISPER_BIN, walk(home, 'whisper-cli' + exe), '/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli', onPath('whisper-cli'), onPath('whisper-cpp')];
  const bin = bins.find((b) => b && fs.existsSync(b)) || '';
  const models = [process.env.MIRROR_WHISPER_MODEL, path.join(home, MODEL), '/opt/homebrew/share/whisper-cpp/' + MODEL, '/usr/local/share/whisper-cpp/' + MODEL];
  const model = models.find((m) => m && fs.existsSync(m) && fs.statSync(m).size > 1e7) || '';
  const problem = !bin ? 'The speech program (whisper.cpp) is not installed yet.' : !model ? 'The speech model is not downloaded yet.' : '';
  return { bin, model, problem, ready: !problem };
}

// ---------------------------------------------------------------- downloading
function get(url, cb, hops = 0) {
  const req = https.get(url, { headers: { 'User-Agent': 'mirror-for-claude', Accept: '*/*' }, timeout: 60000 }, (res) => {
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && hops < 8) { res.resume(); return get(new URL(res.headers.location, url).href, cb, hops + 1); }
    if (res.statusCode !== 200) { res.resume(); return cb(new Error(`${new URL(url).host} answered ${res.statusCode}`)); }
    cb(null, res);
  });
  req.on('timeout', () => req.destroy(new Error('the download timed out'))); req.on('error', cb);
}
function fetchTo(url, dest, note, cb) {
  get(url, (err, res) => {
    if (err) return cb(err);
    const total = Number(res.headers['content-length']) || 0; let got = 0; let shown = 0;
    const part = dest + '.part'; const out = fs.createWriteStream(part);
    res.on('data', (d) => { got += d.length; if (total && got - shown > total / 10) { shown = got; note(`${path.basename(dest)}: ${Math.round(100 * got / total)}%`); } });
    res.pipe(out);
    out.on('finish', () => out.close(() => { try { fs.renameSync(part, dest); cb(null); } catch (e) { cb(e); } }));
    out.on('error', cb); res.on('error', cb);
  });
}
function fetchJson(url, cb) {
  get(url, (err, res) => {
    if (err) return cb(err);
    let s = ''; res.setEncoding('utf8'); res.on('data', (d) => { s += d; });
    res.on('end', () => { try { cb(null, JSON.parse(s)); } catch (e) { cb(e); } });
  });
}
// The ready-made build for this system, from the newest release that has one.
function assetFor(releases, platform = process.platform, arch = process.arch) {
  const want = platform === 'win32' ? (arch === 'arm64' ? 'whisper-bin-win-cpu-arm64.zip' : 'whisper-bin-x64.zip')
    : platform === 'linux' ? (arch === 'arm64' ? 'whisper-bin-ubuntu-arm64.tar.gz' : 'whisper-bin-ubuntu-x64.tar.gz') : '';
  if (!want) return null;
  for (const r of releases || []) for (const a of r.assets || []) if (a.name === want) return { name: a.name, url: a.browser_download_url, release: r.tag_name };
  return null;
}
function unpack(file, dir) {
  // Windows' own tar (10 and later) reads .zip too; Git's tar on the PATH cannot read C: paths.
  const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  const r = spawnSync(tar, ['-xf', file, '-C', dir], { windowsHide: true, timeout: 120000 });
  if (r.status !== 0) throw new Error('could not unpack ' + path.basename(file) + ': ' + String(r.stderr || '').slice(0, 200));
}
function download(note = () => {}, cb = () => {}) {
  fs.mkdirSync(home, { recursive: true });
  const getModel = (done) => {
    const dest = path.join(home, MODEL);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 1e8) return done(null);
    note('Downloading the speech model (148 MB, once)...');
    fetchTo(MODEL_URL, dest, note, (err) => {
      if (err) return done(err);
      if (fs.statSync(dest).size < 1e8) { fs.unlinkSync(dest); return done(new Error('the model file came out too small')); }
      done(null);
    });
  };
  const getProgram = (done) => {
    if (find().bin) return done(null);
    if (process.platform === 'darwin') {
      const brew = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].find((b) => fs.existsSync(b)) || onPath('brew');
      if (!brew) return done(new Error('Install Homebrew (brew.sh) first, or run: brew install whisper-cpp'));
      note('Installing whisper-cpp with Homebrew...');
      const r = spawn(brew, ['install', 'whisper-cpp'], { stdio: 'ignore' });
      let told = false; const once = (e) => { if (!told) { told = true; done(e); } };
      r.on('error', (e) => once(new Error(`Homebrew could not start: ${e.message}`)));
      return r.on('exit', (code) => once(code === 0 && find().bin ? null : new Error('brew install whisper-cpp did not finish')));
    }
    fetchJson(RELEASES, (err, releases) => {
      if (err) return done(err);
      const a = assetFor(releases);
      if (!a) return done(new Error(`No ready-made whisper.cpp for ${process.platform} ${process.arch}; build it from github.com/ggml-org/whisper.cpp`));
      note(`Downloading whisper.cpp ${a.release} (${a.name})...`);
      const file = path.join(home, a.name);
      fetchTo(a.url, file, note, (e2) => {
        if (e2) return done(e2);
        try { unpack(file, home); fs.unlinkSync(file); } catch (e3) { return done(e3); }
        const f = find();
        if (!f.bin) return done(new Error('whisper-cli was not in the download'));
        if (process.platform !== 'win32') fs.chmodSync(f.bin, 0o755);
        done(null);
      });
    });
  };
  getProgram((e1) => { if (e1) return cb(e1); getModel((e2) => { if (e2) return cb(e2); const f = find(); cb(f.ready ? null : new Error(f.problem), f); }); });
}

// ---------------------------------------------------------------- hearing
function wav(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
// whisper.cpp says these for silence or music; they are not words anyone said.
const NOISE = /^\s*[[(][^\])]*[\])]\s*$|^\s*(you|thank you\.?|\.+)\s*$/i;
function clean(text) {
  return String(text).split(/\r?\n/).map((l) => l.replace(/^\s*\[[^\]]*-->[^\]]*\]\s*/, '').trim()).filter((l) => l && !NOISE.test(l)).join(' ').replace(/\s+/g, ' ').trim();
}
function transcribe(pcm, cb, where = find()) {
  if (!where.ready) return cb(new Error(where.problem));
  const f = path.join(os.tmpdir(), `mirror_whisper_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2)}.wav`);
  fs.writeFileSync(f, wav(pcm));
  const threads = String(Math.max(2, Math.min(8, (os.cpus() || []).length - 1)));
  const isJs = /\.js$/i.test(where.bin);   // tests: a stand-in written in Node
  // Quick settings, measured on this laptop (8 cores, one 5 s question): defaults 6.4 s,
  // -bs 1 -bo 1 (plain decoding) 6.0 s, plus -ac 768 (a 15 s window, the longest a
  // Segmenter sentence can be) 2.1 s, the same words each time.
  const wargs = ['-m', where.model, '-f', f, '-l', 'en', '-nt', '-np', '-t', threads, '-bs', '1', '-bo', '1', '-ac', '768'];
  const p = spawn(isJs ? process.execPath : where.bin, isJs ? [where.bin, ...wargs] : wargs, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  const timer = setTimeout(() => p.kill(), 60000);
  p.on('error', (e) => { clearTimeout(timer); try { fs.unlinkSync(f); } catch {} cb(e); });
  p.on('close', (code) => {
    clearTimeout(timer); try { fs.unlinkSync(f); } catch {}
    if (code !== 0) return cb(new Error(`whisper-cli stopped (${code}): ${err.trim().split(/\r?\n/).pop() || ''}`));
    cb(null, clean(out));
  });
}

// ---------------------------------------------------------------- live stream -> sentences
// push(pcm) as sound comes in. A sentence ends after `pauseMs` of quiet (or at
// `maxMs`); each one is transcribed in turn and given to onText(text, who).
class Segmenter {
  constructor(opt = {}) {
    this.who = opt.who || 'Them'; this.onText = opt.onText || (() => {}); this.onError = opt.onError || (() => {});
    this.pauseMs = opt.pauseMs || 700; this.maxMs = opt.maxMs || 15000; this.minMs = opt.minMs || 400;
    this.level = opt.level || 0.012; this.hear = opt.hear || transcribe;
    this.buf = []; this.bytes = 0; this.voiced = 0; this.quiet = 0; this.queue = []; this.busy = false; this.lastLevel = 0;
  }
  push(pcm) {
    for (let at = 0; at + 640 <= pcm.length; at += 640) {   // 20 ms pieces
      const piece = pcm.subarray(at, at + 640); let sq = 0;
      for (let i = 0; i < piece.length; i += 2) { const v = piece.readInt16LE(i) / 32768; sq += v * v; }
      const rms = Math.sqrt(sq / 320); this.lastLevel = rms;
      const loud = rms > this.level;
      if (!this.bytes && !loud) continue;                    // waiting for speech
      this.buf.push(piece); this.bytes += piece.length;
      if (loud) { this.voiced += 20; this.quiet = 0; } else this.quiet += 20;
      const ms = this.bytes / 32;
      if (this.quiet >= this.pauseMs || ms >= this.maxMs) this.cut();
    }
  }
  cut() {
    const pcm = Buffer.concat(this.buf); const voiced = this.voiced;
    this.buf = []; this.bytes = 0; this.voiced = 0; this.quiet = 0;
    if (voiced < this.minMs) return;
    this.queue.push(pcm); this.next();
  }
  flush() { if (this.bytes) this.cut(); }
  next() {
    if (this.busy || !this.queue.length) return;
    this.busy = true; const pcm = this.queue.shift();
    this.hear(pcm, (err, text) => {
      this.busy = false;
      if (err) this.onError(err); else if (text) this.onText(text, this.who);
      this.next();
    });
  }
  get waiting() { return this.queue.length + (this.busy ? 1 : 0); }
}

module.exports = { find, download, transcribe, Segmenter, assetFor, clean, wav, home };

if (require.main === module) {
  const a = process.argv.slice(2);
  if (a[0] === '--download') download((m) => console.log(m), (e, f) => { if (e) { console.log('FAILED: ' + e.message); process.exit(1); } console.log('ready:', f.bin, f.model); });
  else if (a[0] === '--hear') {
    const b = fs.readFileSync(a[1]); let at = 12;
    while (at < b.length - 8 && b.toString('ascii', at, at + 4) !== 'data') at += 8 + b.readUInt32LE(at + 4);
    const t0 = Date.now();
    transcribe(b.subarray(at + 8, at + 8 + b.readUInt32LE(at + 4)), (e, t) => { console.log(e ? 'FAILED: ' + e.message : t, `(${Date.now() - t0} ms)`); process.exit(e ? 1 : 0); });
  } else console.log(JSON.stringify(find(), null, 1));
}
