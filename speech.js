// Speech to words for every player (2026-11-13, user: "best in class, free"): local, offline,
// nothing leaves the computer. Measured on this laptop (i5-1135G7, 20 spoken sentences, clean
// and with noise, word errors): Parakeet TDT 0.6B v3 7.7% in noise (Whisper base.en 16.7%,
// small.en 9.8% but 6.3 s a sentence), ~1.6 s a sentence. So:
//   words      Parakeet v3 (25 languages) > Whisper base.en > nothing (the caller keeps its own words)
//   translate  Whisper multilingual (-tr: any language -> English), small > base
// Files live in tools/whisper (git-ignored): parakeet-cli.exe / whisper-cli.exe and the models.
//   const speech = require('./speech.js');
//   speech.engine({ translate })            -> { kind, bin, model } or null
//   await speech.hear(wavFile, { translate, timeoutMs })  -> { ok, text, ms, kind }
//   node speech.js <file.wav> [--translate] [--json]
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const home = process.env.MIRROR_SPEECH_DIR || path.join(__dirname, 'tools', 'whisper');
const exe = (n) => path.join(home, 'Release', n + (process.platform === 'win32' ? '.exe' : ''));
const has = (f) => { try { return fs.statSync(f).size > 0; } catch { return false; } };
const firstModel = (names) => names.map((n) => path.join(home, n)).find((f) => has(f) && fs.statSync(f).size > 1e7) || '';

function engine({ translate } = {}) {
  if (translate) {
    const model = firstModel(['ggml-small-q5_1.bin', 'ggml-small.bin', 'ggml-base-q5_1.bin', 'ggml-base.bin']);
    if (has(exe('whisper-cli')) && model) return { kind: 'whisper-translate', bin: exe('whisper-cli'), model };
    return null;
  }
  const pk = firstModel(['ggml-parakeet-tdt-0.6b-v3-q8_0.bin', 'ggml-parakeet-tdt-0.6b-v3-q4_k.bin', 'ggml-parakeet-tdt-0.6b-v3-f16.bin']);
  if (has(exe('parakeet-cli')) && pk) return { kind: 'parakeet', bin: exe('parakeet-cli'), model: pk };
  const wm = firstModel(['ggml-base.en.bin', 'ggml-small.en-q5_1.bin']);
  if (has(exe('whisper-cli')) && wm) return { kind: 'whisper', bin: exe('whisper-cli'), model: wm };
  return null;
}

const threads = () => String(Math.max(2, Math.min(8, require('os').cpus().length)));
// Parakeet and Whisper print the words; [BLANK_AUDIO] and the like mean nothing was said.
const clean = (s) => String(s || '').replace(/\[[^\]]*\]|\([^)]*(music|noise|silence|blank)[^)]*\)/gi, ' ').replace(/\s+/g, ' ').trim();

function hear(file, { translate = false, timeoutMs = 30000 } = {}) {
  return new Promise((resolve) => {
    const e = engine({ translate }); const t0 = Date.now();
    if (!e) return resolve({ ok: false, text: '', kind: '', error: translate ? 'No speech model for translation (tools/whisper).' : 'No speech model (tools/whisper).', ms: 0 });
    if (!has(file)) return resolve({ ok: false, text: '', kind: e.kind, error: 'No sound file.', ms: 0 });
    const args = e.kind === 'parakeet' ? ['-m', e.model, '-t', threads(), '-np', file]
      : ['-m', e.model, '-f', file, '-t', threads(), '-nt', '-np', '-bs', '1', '-bo', '1', ...(e.kind === 'whisper-translate' ? ['-l', 'auto', '-tr'] : ['-l', 'en'])];
    execFile(e.bin, args, { windowsHide: true, timeout: timeoutMs, maxBuffer: 1 << 22 }, (err, out) => {
      const text = clean(out);
      resolve({ ok: !err || !!text, text, kind: e.kind, ms: Date.now() - t0, error: err && !text ? String(err.message).slice(0, 200) : '' });
    });
  });
}

module.exports = { engine, hear, clean, home };

if (require.main === module) {
  const a = process.argv.slice(2);
  hear(a[0], { translate: a.includes('--translate') }).then((r) => {
    process.stdout.write(a.includes('--json') ? JSON.stringify(r) + '\n' : (r.ok ? r.text : 'ERROR ' + r.error) + '\n');
  });
}
