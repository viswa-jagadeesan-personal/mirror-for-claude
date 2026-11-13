// Meetings in the browser player, on any system (mirror_web.js POST /meet).
// The page sends sound it captured (a shared Chrome tab, a sound input such as
// BlackHole or Stereo Mix, the microphone) as 16 kHz 16-bit mono pieces; on a Mac
// the small helper mac_audio.swift can capture the whole computer's sound instead.
// Sound is turned into words HERE with local Whisper (whisper.js); nothing leaves
// the computer. Lines go to a transcript (meetings/meeting-*.md, the same as the
// Windows player's) and back to the page, questions marked so the page can ask
// Claude for a short answer.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const whisper = require('./whisper.js');
const speech = require('./speech.js');
// The words of each sentence (2026-11-13): Parakeet v3 through speech.js when its model is here
// (7.7% word errors in noise against Whisper base's 16.7%, as fast); the other side translated
// into English (Whisper multilingual) when the setting meetingTranslate is on. Stand-in Whisper
// programs of the tests (a .js file) keep the old path.
const translateOn = () => { try { return !!require('./catalog.js').view().meetingTranslate; } catch { return false; } };
const bestHear = (who) => (pcm, cb) => {
  const w = whisper.find(); const translate = who === 'Them' && translateOn();
  if (/\.js$/i.test(String(w.bin || '')) || !speech.engine({ translate })) return whisper.transcribe(pcm, cb);
  const f = require('path').join(require('os').tmpdir(), `mirror_speech_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2)}.wav`);
  try { fs.writeFileSync(f, whisper.wav(pcm)); } catch (e) { return cb(e); }
  speech.hear(f, { translate }).then((r) => { try { fs.unlinkSync(f); } catch {} if (r.ok) cb(null, r.text); else whisper.transcribe(pcm, cb); });
};

const meetDir = () => process.env.MIRROR_MEETINGS || path.join(__dirname, 'meetings');
const downloads = () => process.env.MIRROR_DOWNLOADS || path.join(os.homedir(), 'Downloads');
const toolsDir = () => process.env.MIRROR_TOOLS_DIR || path.join(__dirname, 'tools');
const macBin = () => process.env.MIRROR_MAC_AUDIO_BIN || path.join(toolsDir(), 'mirror-audio');
const macSource = path.join(__dirname, 'mac_audio.swift');

// ---------------------------------------------------------------- words (same rules as handsfree.ps1)
function isQuestion(text) {
  const t = ' ' + String(text).toLowerCase().trim() + ' ';
  if (t.trim().split(/\s+/).filter(Boolean).length < 3) return false;
  if (/\?/.test(t)) return true;
  if (/^\s*((so|and|okay|ok|now|well|alright|right|then|next)[\s,]+)*(what|why|how|when|where|who|whom|which|whose|can|could|would|will|should|do|does|did|is|are|was|were|have|has|tell me|explain|describe|walk me|give me|share|talk me)\b/.test(t)) return true;
  return /\b(tell me about|can you|could you|would you|what is|what are|what was|how do|how would|how did|why did|why do|walk me through|explain|describe)\b/.test(t);
}
const noteOf = (text) => { const m = /^\W*(take a note|make a note|note that|notes?)\b[\s:,.-]*(.+)$/i.exec(String(text)); return m ? m[2].trim() : ''; };
const questionPrompt = (q) => `Question heard in my meeting: "${q}"\nGive me a short, clear answer I can say out loud (2 to 4 sentences, plain words, no tools).`;
const stamp = (d = new Date()) => d.toTimeString().slice(0, 8);
const pad = (n) => String(n).padStart(2, '0');

// ---------------------------------------------------------------- the Mac helper (whole computer's sound)
function macState() {
  if (process.platform !== 'darwin' && !process.env.MIRROR_MAC_AUDIO_BIN) return { available: false, why: 'Only on a Mac (Windows: the Windows player hears the computer\'s sound itself).' };
  if (fs.existsSync(macBin())) return { available: true, built: true };
  const swiftc = spawnSync('which', ['swiftc'], { encoding: 'utf8' });
  return swiftc.status === 0 ? { available: true, built: false } : { available: false, why: 'Needs Apple\'s Command Line Tools: run  xcode-select --install  once.' };
}
function macBuild(cb) {
  fs.mkdirSync(toolsDir(), { recursive: true });
  const p = spawn('swiftc', ['-O', macSource, '-o', macBin(), '-framework', 'ScreenCaptureKit', '-framework', 'CoreMedia', '-framework', 'AVFoundation'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let err = ''; p.stderr.on('data', (d) => { err += d; }); p.on('error', (e) => cb(e));
  p.on('close', (code) => cb(code === 0 && fs.existsSync(macBin()) ? null : new Error('The Mac helper could not be built: ' + err.trim().split('\n').slice(-3).join(' '))));
}

// ---------------------------------------------------------------- one meeting
let meet = null;
function lineOut(who, text) {
  if (!meet) return;
  let kind = who; let words = text;
  if (who === 'You') { const n = noteOf(text); if (n) { kind = 'NOTE'; words = n; } }
  const l = { n: meet.lines.length + 1, at: stamp(), who: kind, text: words, question: kind === 'Them' && isQuestion(words) };
  meet.lines.push(l);
  if (kind === 'You') meet.you += words.split(/\s+/).length; else if (kind === 'Them') meet.them += words.split(/\s+/).length;
  try { fs.appendFileSync(meet.file, `[${l.at}] ${kind}: ${words}\n`); } catch (e) { meet.problem = 'The transcript file could not be written: ' + e.message; }
}
function start(data, note = () => {}) {
  if (meet) stop();
  const w = whisper.find();
  if (!w.ready) return { ok: false, needs: 'whisper', error: w.problem + ' Press "Get speech engine" (about 160 MB, once).' };
  fs.mkdirSync(meetDir(), { recursive: true });
  const d = new Date();
  const file = path.join(meetDir(), `meeting-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.md`);
  fs.writeFileSync(file, `# Meeting ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}\n\n`);
  meet = { file, start: Date.now(), lines: [], you: 0, them: 0, problem: '', segs: {}, helper: null, source: String(data.source || 'tab') };
  const seg = (who) => (meet.segs[who] = meet.segs[who] || new whisper.Segmenter({ who, hear: bestHear(who), onText: (t) => lineOut(who, t), onError: (e) => { meet && (meet.problem = e.message); note('meeting: ' + e.message); } }));
  seg('Them'); seg('You');
  if (meet.source === 'mac') {
    const m = macState();
    if (!m.available || !m.built) { const why = m.why || 'Build the Mac helper first.'; meet = null; return { ok: false, needs: m.available ? 'macBuild' : '', error: why }; }
    const bin = macBin(); const isJs = /\.js$/i.test(bin);
    const p = spawn(isJs ? process.execPath : bin, isJs ? [bin] : [], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; p.on('error', (e) => { err += e.message; if (meet && meet.helper === p) { meet.helper = null; meet.problem = 'The sound helper could not start: ' + e.message; } });
    p.stdout.on('data', (d) => meet && meet.segs.Them.push(d));
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => { if (meet && meet.helper === p) { meet.helper = null; if (code) meet.problem = /permission|denied|TCC|declined/i.test(err) ? 'Allow "Screen & System Audio Recording" for this app in System Settings > Privacy & Security, then start again.' : 'The Mac helper stopped: ' + err.trim().split('\n').pop(); } });
    meet.helper = p;
  }
  note(`meeting started (${meet.source}), transcript ${file}`);
  return { ok: true, file };
}
function audio(data) {
  if (!meet) return { ok: false, error: 'No meeting is running.' };
  const who = data.who === 'You' ? 'You' : 'Them';
  const pcm = Buffer.from(String(data.pcm || ''), 'base64');
  if (pcm.length > 128000) return { ok: false, error: 'too much sound in one piece' };
  meet.segs[who].push(pcm);
  return poll(data);
}
function poll(data = {}) {
  if (!meet) return { ok: true, running: false, lines: [] };
  const after = Number(data.after) || 0;
  return { ok: true, running: true, lines: meet.lines.filter((l) => l.n > after), file: meet.file, problem: meet.problem, seconds: Math.round((Date.now() - meet.start) / 1000), you: meet.you, them: meet.them, hearing: Object.values(meet.segs).reduce((a, s) => a + s.waiting, 0), level: Math.round(1000 * Math.max(...Object.values(meet.segs).map((s) => s.lastLevel))) / 1000 };
}
function stop(note = () => {}) {
  if (!meet) return { ok: true };
  for (const s of Object.values(meet.segs)) s.flush();
  if (meet.helper) { try { meet.helper.kill(); } catch {} }
  const file = meet.file; meet = null; note('meeting ended');
  return { ok: true, file };
}
function save(file) {
  const f = file || (meet && meet.file);
  if (!f || !fs.existsSync(f) || path.dirname(path.resolve(f)) !== path.resolve(meetDir())) return { ok: false, error: 'No transcript to save.' };
  fs.mkdirSync(downloads(), { recursive: true });
  const m = /meeting-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)/.exec(path.basename(f));
  const to = path.join(downloads(), m ? `Meeting ${m[1]}-${m[2]}-${m[3]} ${m[4]}${m[5]}.md` : path.basename(f));
  fs.copyFileSync(f, to);
  return { ok: true, to };
}
function status() {
  const w = whisper.find();
  return { ok: true, whisper: { ready: w.ready, problem: w.problem }, mac: macState(), running: !!meet, file: meet ? meet.file : '' };
}

// POST /meet (only from this computer): { action: status | install | start | audio | poll | stop | save | macBuild }
let installing = null;
function handle(data, note = () => {}) {
  return new Promise((resolve) => {
    const a = String(data.action || 'status');
    if (a === 'status') return resolve({ ...status(), installing: installing ? installing.text : '' });
    if (a === 'install') {
      if (installing) return resolve({ ok: true, installing: installing.text });
      installing = { text: 'Starting the download...' };
      whisper.download((m) => { if (installing) installing.text = m; note('speech engine: ' + m); }, (e) => { installing = null; note(e ? 'speech engine failed: ' + e.message : 'speech engine ready'); });
      return resolve({ ok: true, installing: installing.text });
    }
    if (a === 'macBuild') return macBuild((e) => resolve(e ? { ok: false, error: e.message } : { ok: true }));
    if (a === 'start') return resolve(start(data, note));
    if (a === 'audio') return resolve(audio(data));
    if (a === 'poll') return resolve(poll(data));
    if (a === 'stop') return resolve(stop(note));
    if (a === 'save') return resolve(save(meet ? meet.file : data.file));
    resolve({ ok: false, error: 'unknown meeting action' });
  });
}

module.exports = { handle, isQuestion, noteOf, questionPrompt, macState, bestHear };
