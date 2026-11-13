// The words of spoken messages and meetings (speech.js, 2026-11-13): ten sentences of the kind
// people say to Claude, spoken by every Windows voice (Windows only; elsewhere skipped), clean
// and with noise, through the engine the players use (Parakeet v3), and through the browser
// meeting's own path (meeting_server.bestHear). Pass marks: at least 90% of the words right in
// noise on average, no sentence below 75%, one sentence under 3 s; translate engine present.
//   node selftest/speech_test.js            (skips without tools/whisper models)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const speech = require('../speech.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-test-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 300) : ''}`); return !!ok; };
const done = () => { console.log(`\nspeech: ${checks} checks, ${fails} failed`); process.exitCode = fails ? 1 : 0; };

const sentences = [
  'Please refactor the authentication middleware and run the tests again.',
  'Why did the build fail on the login page yesterday?',
  'Add a dark mode toggle to the settings screen of the mobile app.',
  'Deploy the staging branch after the database migration finishes.',
  'The checkout button is too small on phones, make it bigger.',
  'Write unit tests for the payment service and mock the stripe client.',
  'Stop what you are doing and explain the error in simple words.',
  'Can you tell me about a project you are proud of?',
];
// Word accuracy that ignores how numbers and names are written: share of the reference words found in order.
const words = (s) => String(s).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean);
function accuracy(ref, hyp) {
  const a = words(ref), b = words(hyp); const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return Math.max(0, 1 - d[a.length][b.length] / a.length);
}
function noisy(file) {
  const b = fs.readFileSync(file); const at = b.indexOf('data') + 8; const out = Buffer.from(b);
  let peak = 0; for (let i = at; i + 1 < b.length; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)));
  let seed = 11; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  for (let i = at; i + 1 < b.length; i += 2) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(b.readInt16LE(i) + rnd() * peak * 0.18))), i);
  const f = file.replace(/\.wav$/, '_noise.wav'); fs.writeFileSync(f, out); return f;
}

(async () => {
  const e = speech.engine();
  if (!e) { console.log('SKIP  no speech model in tools/whisper'); return done(); }
  check(`engine: the best one here is used (${e.kind})`, e.kind === 'parakeet', e.kind);
  check('engine: a translate engine is there too (other languages into English)', !!speech.engine({ translate: true }));
  if (process.platform !== 'win32') { console.log('SKIP  spoken sentences: Windows voices only'); return done(); }
  // Spoken sentences: every Windows voice.
  const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 16000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono); $t = Get-Content -Raw '${path.join(work, 'say.json')}' | ConvertFrom-Json; foreach ($v in @($s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $_.VoiceInfo.Name })) { $s.SelectVoice($v); for ($i = 0; $i -lt $t.Count; $i++) { $s.SetOutputToWaveFile((Join-Path '${work}' (($v -replace '[^A-Za-z]', '') + '_' + $i + '.wav')), $f); $s.Speak($t[$i]); $s.SetOutputToNull() } }`;
  fs.writeFileSync(path.join(work, 'say.json'), JSON.stringify(sentences));
  spawnSync('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 120000 });
  const files = fs.readdirSync(work).filter((f) => /_\d+\.wav$/.test(f)).map((f) => ({ file: path.join(work, f), text: sentences[Number(/_(\d+)\.wav$/.exec(f)[1])] }));
  if (!check(`spoken sentences made (${files.length})`, files.length >= sentences.length)) return done();
  const res = { clean: [], noise: [] }; const times = []; const worst = [];
  for (const f of files) {
    for (const [kind, file] of [['clean', f.file], ['noise', noisy(f.file)]]) {
      const r = await speech.hear(file); times.push(r.ms);
      const acc = accuracy(f.text, r.text); res[kind].push(acc);
      if (acc < 0.9) worst.push(`${kind} ${Math.round(acc * 100)}%: "${r.text}"`);
    }
  }
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const tSorted = times.slice().sort((a, b) => a - b);
  check(`words right, clean speech: ${(avg(res.clean) * 100).toFixed(1)}% (at least 90%)`, avg(res.clean) >= 0.9, worst.join(' | '));
  check(`words right, with background noise: ${(avg(res.noise) * 100).toFixed(1)}% (at least 90%)`, avg(res.noise) >= 0.9, worst.join(' | '));
  check(`no sentence below 75% (worst ${Math.round(Math.min(...res.clean, ...res.noise) * 100)}%)`, Math.min(...res.clean, ...res.noise) >= 0.75, worst.join(' | '));
  check(`time per sentence: median ${tSorted[tSorted.length >> 1]} ms, slowest ${tSorted[tSorted.length - 1]} ms (median under 3000)`, tSorted[tSorted.length >> 1] < 3000, times.join(','));
  // The browser meeting's own path (16 kHz sound in, words out).
  const meet = require('../meeting_server.js');
  const b = fs.readFileSync(files[5].file); let at = 12; while (at < b.length - 8 && b.toString('ascii', at, at + 4) !== 'data') at += 8 + b.readUInt32LE(at + 4);
  const pcm = b.subarray(at + 8, at + 8 + b.readUInt32LE(at + 4));
  const t0 = Date.now();
  const heard = await new Promise((r) => meet.bestHear('Them')(pcm, (err, t) => r(err ? 'ERROR ' + err.message : t)));
  check(`meeting path: "${heard}" (${Date.now() - t0} ms)`, accuracy(files[5].text, heard) >= 0.9, heard);
  check('nothing heard in silence (no made-up words)', await (async () => { const s = path.join(work, 'silence.wav'); const h = Buffer.from(fs.readFileSync(files[0].file).subarray(0, 44)); const data = Buffer.alloc(16000 * 2 * 2); h.writeUInt32LE(data.length, 40); h.writeUInt32LE(36 + data.length, 4); fs.writeFileSync(s, Buffer.concat([h, data])); const r = await speech.hear(s); return words(r.text).length <= 1; })());
  done();
})();
