// Speech models side by side (2026-11-15, user: "test very very intense, all words should be
// correct"). Sentences of the kind people say to Claude (code words, names, numbers, questions,
// meeting talk), spoken by every Windows voice at three speeds, clean and with noise, through
// every installed model. Prints, per model: words right, sentences with every word right, the
// worst sentence, and the time per sentence (median / slowest). Windows only (voices).
//   node selftest/speech_bench.js [--models parakeet,parakeet-q4,turbo,small,base] [--quick] [--json out.json]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const speech = require('../speech.js');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const quick = args.includes('--quick');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'speech-bench-'));
require('./cleanup.js')(work);

const SENTENCES = [
  'Please refactor the authentication middleware and run the tests again.',
  'Why did the build fail on the login page yesterday?',
  'Add a dark mode toggle to the settings screen of the mobile app.',
  'Deploy the staging branch after the database migration finishes.',
  'The checkout button is too small on phones, make it bigger.',
  'Write unit tests for the payment service and mock the Stripe client.',
  'Stop what you are doing and explain the error in simple words.',
  'Can you tell me about a project you are proud of?',
  'Rename the user profile component and update every import.',
  'Open the README file and add a section about installing on Windows.',
  'Commit this work with a clear message but do not push it yet.',
  'How long will it take to move the backend from Express to Fastify?',
  'Create a new React hook that loads the orders from the API.',
  'The page loads in four seconds, make it faster than one second.',
  'Delete the old log files but keep everything from this week.',
  'What is the difference between a promise and an async function?',
  'Send the weekly report to the team every Friday at five in the evening.',
  'Fix the bug where the password reset email never arrives.',
  'Walk me through how you would design a rate limiter for our API.',
  'Let us schedule the release for Monday and tell the customers.',
];
const VOICES = ['Microsoft David Desktop', 'Microsoft Zira Desktop'];
const RATES = quick ? [0] : [-2, 0, 3];

// ---------------------------------------------------------------- scoring
const NUM = { zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
const words = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean)
  .map((w) => NUM[w] || w).flatMap((w) => (w === 'lets' ? ['let', 'us'] : w === 'readme' ? ['readme'] : [w]));
function accuracy(ref, hyp) {
  const a = words(ref), b = words(hyp); const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return Math.max(0, 1 - d[a.length][b.length] / a.length);
}

// ---------------------------------------------------------------- sound
function makeClips() {
  const list = []; let n = 0;
  for (const voice of VOICES) for (const rate of RATES) for (const text of SENTENCES) list.push({ voice, rate, text, file: path.join(work, `c${n++}.wav`) });
  const ps = path.join(work, 'say.ps1');
  fs.writeFileSync(ps, `Add-Type -AssemblyName System.Speech
$list = Get-Content -Raw '${path.join(work, 'list.json')}' | ConvertFrom-Json
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo 16000, ([System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen), ([System.Speech.AudioFormat.AudioChannel]::Mono)
foreach ($c in $list) { $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice($c.voice); $s.Rate = $c.rate; $s.SetOutputToWaveFile($c.file, $fmt); $s.Speak($c.text); $s.Dispose() }
`);
  fs.writeFileSync(path.join(work, 'list.json'), JSON.stringify(list));
  spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps], { windowsHide: true, timeout: 600000 });
  return list.filter((c) => fs.existsSync(c.file));
}
// Café-like noise: random hiss plus a low hum, about 15 dB under the voice.
function noisy(file) {
  const b = fs.readFileSync(file); const at = b.indexOf('data') + 8; const out = Buffer.from(b);
  let peak = 0; for (let i = at; i + 1 < b.length; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)));
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff * 2 - 1; };
  for (let i = at, k = 0; i + 1 < b.length; i += 2, k++) {
    const v = b.readInt16LE(i) + peak * 0.12 * rnd() + peak * 0.08 * Math.sin(k / 16000 * 2 * Math.PI * 120);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v))), i);
  }
  const f = file.replace(/\.wav$/, '-noise.wav'); fs.writeFileSync(f, out); return f;
}

// ---------------------------------------------------------------- run
(async () => {
  if (process.platform !== 'win32') { console.log('SKIP  speech bench: Windows voices only'); return; }
  const all = speech.models().filter((m) => m.installed);
  const want = (opt('--models', '') || all.map((m) => m.id).join(',')).split(',');
  const models = all.filter((m) => want.includes(m.id));
  console.log('models:', models.map((m) => m.id).join(', ') || 'none installed');
  const clips = makeClips();
  const tests = clips.flatMap((c) => [{ ...c, noise: false }, { ...c, noise: true, file: noisy(c.file) }]);
  console.log(`clips: ${tests.length} (${SENTENCES.length} sentences x ${VOICES.length} voices x ${RATES.length} speeds x clean/noise)\n`);
  const report = {};
  for (const m of models) {
    const rows = [];
    for (const t of tests) {
      const r = await speech.hear(t.file, { model: m.id, timeoutMs: 60000 });
      rows.push({ acc: accuracy(t.text, r.text), ms: r.ms, noise: t.noise, ref: t.text, got: r.text, voice: t.voice, rate: t.rate, err: r.error });
    }
    await speech.stopServers();
    const avg = (f) => rows.filter(f).reduce((s, x) => s + x.acc, 0) / Math.max(1, rows.filter(f).length);
    const ms = rows.map((x) => x.ms).sort((a, b) => a - b);
    const worst = rows.slice().sort((a, b) => a.acc - b.acc)[0];
    report[m.id] = {
      clean: avg((x) => !x.noise), noise: avg((x) => x.noise), perfect: rows.filter((x) => x.acc === 1).length / rows.length,
      medianMs: ms[Math.floor(ms.length / 2)], slowestMs: ms[ms.length - 1],
      worst: worst && { acc: worst.acc, ref: worst.ref, got: worst.got, err: worst.err },
      misses: rows.filter((x) => x.acc < 1).map((x) => ({ acc: +x.acc.toFixed(2), noise: x.noise, got: x.got, ref: x.ref })),
    };
    const p = report[m.id];
    // A sentence that did not finish in time is not a wrong word: say so, or a slow model reads as "0% right".
    const late = rows.filter((x) => /timed out/i.test(x.err || '')).length;
    if (late) console.log(`${m.id.padEnd(12)} ${late} of ${rows.length} sentences took longer than 60 s (too slow for this computer right now)`);
    console.log(`${m.id.padEnd(12)} clean ${(100 * p.clean).toFixed(1)}%  noise ${(100 * p.noise).toFixed(1)}%  every word right ${(100 * p.perfect).toFixed(0)}%  median ${p.medianMs} ms  slowest ${p.slowestMs} ms`);
    console.log(`${''.padEnd(12)} worst ${(100 * p.worst.acc).toFixed(0)}%: "${p.worst.got}"  (said: "${p.worst.ref}")`);
  }
  if (opt('--json')) fs.writeFileSync(opt('--json'), JSON.stringify(report, null, 1));
})();
