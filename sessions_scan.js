// Lists every recent Claude Code chat and what each one is doing, for the
// player's chat list (bridge/sessions.json). Plain Node, no Windows-only
// parts, so it runs the same on Mac and Linux.
//
//   node sessions_scan.js                 keep running: rewrite sessions.json
//                                         when something changes; stop by
//                                         itself when the player is closed
//   node sessions_scan.js --once          print the list once and stop
// Options: --projects <folder> (default ~/.claude/projects)
//          --bridge <folder>   (default ./bridge next to this file)
//          --now <ISO time>    (tests: pretend it is this time)
//
// States, most urgent first:
//   approval    Claude waits for your OK or your answer to a question
//   failed      Claude stopped on an error (usage limit, overloaded, login
//               expired ...: failure_hook.js leaves bridge/failed/<id>.json)
//   working     Claude is processing     compacting  Claude is shrinking its memory of the chat
//   done        finished in the last 10 minutes, your turn
//   waiting     your turn (finished earlier)   idle   nothing for 2 hours
const fs = require('fs');
const path = require('path');
const os = require('os');

const limits = require('./limits.js');
const codex = require('./agents_codex.js');
const autocontinue = require('./autocontinue.js');
const isMain = require.main === module;
const args = isMain ? process.argv.slice(2) : [];
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
let once = args.includes('--once');
let projects = opt('--projects', process.env.MINI_PLAYER_PROJECTS || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'));
let bridge = opt('--bridge', process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge'));
let fixedNow = opt('--now', '');
const now = () => (fixedNow ? Date.parse(fixedNow) : Date.now());

const WINDOW_MS = 24 * 3600 * 1000;   // chats written to in the last day
const MAX_CHATS = 20;
const TAIL = 384 * 1024;              // bytes read from the end of a record
const HEAD = 96 * 1024;               // bytes read from the start (first message, for a title)
const STALE_MS = 10 * 60 * 1000;      // "working" with no writes for this long = Claude is gone
const DONE_MS = 10 * 60 * 1000;
const IDLE_MS = 2 * 3600 * 1000;
const RANK = { approval: 0, failed: 0, working: 1, compacting: 1, done: 2, waiting: 3, idle: 4 };
const TAG = { approval: 'Approval', failed: 'Failed', working: 'Processing', compacting: 'Compacting', done: 'Done', waiting: 'Waiting', idle: 'Idle' };

function readPart(file, start, length) {
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const got = fs.readSync(fd, buffer, 0, length, start);
    return buffer.slice(0, got).toString('utf8');
  } finally { fs.closeSync(fd); }
}
function lines(text, dropFirst) {
  const all = text.split('\n');
  if (dropFirst) all.shift();
  const out = [];
  for (const line of all) { if (line.trim()) { try { out.push(JSON.parse(line)); } catch {} } }
  return out;
}
// The words you typed, without the notes Claude Code puts around them.
function typed(content) {
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) for (const b of content) if (b && b.type === 'text') text += `${b.text} `;
  text = text.replace(/<(ide_[a-z_]+|system-reminder|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g, ' ').replace(/\s+/g, ' ').trim();
  return text;
}
const resultText = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x && typeof x.text === 'string' ? x.text : '')).join(' ') : '');
const short = (text, max) => { const t = String(text || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 3)}...` : t; };
function describe(name, input) {
  input = input || {};
  const leaf = (p) => (p ? String(p).split(/[\\/]/).pop() : 'a file');
  if (name === 'Bash' || name === 'PowerShell') return input.description || 'Running a command';
  if (name === 'Read') return `Reading ${leaf(input.file_path)}`;
  if (name === 'Edit' || name === 'MultiEdit') return `Editing ${leaf(input.file_path)}`;
  if (name === 'Write') return `Writing ${leaf(input.file_path)}`;
  if (name === 'Grep') return `Searching for "${short(input.pattern, 30)}"`;
  if (name === 'AskUserQuestion') return 'Asking you a question';
  if (name === 'Agent' || name === 'Task') return `Helper agent: ${short(input.description, 40)}`;
  return name.startsWith('mcp__') ? `Using ${name.split('__').slice(1).join(' ')}` : `Using ${name}`;
}

// Walks a chat's newest entries the way the player does and says where it stands.
function readState(entries) {
  // pending: steps not answered yet; bg: helpers and commands still running in
  // the background (they answer at once and report later with their id).
  const s = { state: 'waiting', since: 0, activity: '', finished: 0, interrupted: false, compactDone: 0, asking: false, pending: new Map(), bg: new Map() };
  for (const e of entries) {
    const at = Date.parse(e.timestamp || '') || 0;
    if (e.type === 'ai-title' && e.aiTitle) { s.aiTitle = String(e.aiTitle); continue; }
    if (e.type === 'custom-title' && e.customTitle) { s.customTitle = String(e.customTitle); continue; }
    if (e.cwd) s.cwd = e.cwd;
    if (e.entrypoint) s.entrypoint = e.entrypoint;
    if (e.type === 'system') { if (e.subtype === 'compact_boundary') s.compactDone = Math.max(s.compactDone, at); continue; }
    if (e.isCompactSummary) { s.compactDone = Math.max(s.compactDone, at); continue; }
    if (e.isSidechain || e.isMeta) continue;
    const content = e.message && e.message.content;
    if (e.type === 'assistant') {
      for (const b of Array.isArray(content) ? content : []) {
        if (b.type === 'tool_use') { s.pending.set(b.id, { name: b.name, input: b.input || {}, at }); s.activity = describe(String(b.name || ''), b.input); s.asking = b.name === 'AskUserQuestion'; }
        else if (b.type === 'text' && String(b.text || '').trim()) s.lastReply = short(b.text, 160);
      }
      const reason = e.message && e.message.stop_reason;
      if (reason === 'end_turn' || reason === 'stop_sequence' || (e.message && e.message.model === '<synthetic>')) {
        s.state = 'waiting'; s.finished = at; s.asking = false; s.pending.clear(); s.activity = 'Finished. Your turn.';
      } else if (s.asking) s.state = 'approval';
      else s.state = 'working';
      s.since = at || s.since;
    } else if (e.type === 'user') {
      let result = false;
      for (const b of Array.isArray(content) ? content : []) {
        if (!b || b.type !== 'tool_result') continue;
        result = true;
        const step = s.pending.get(b.tool_use_id); s.pending.delete(b.tool_use_id);
        if (!step) continue;
        // Started in the background: it goes on after this answer.
        const said = resultText(b.content);
        const bgId = (/running in background with ID:\s*([\w-]+)/i.exec(said) || /\bagentId:\s*([\w-]+)/.exec(said) || [])[1];
        if (bgId) s.bg.set(bgId, { kind: step.name === 'Agent' || step.name === 'Task' ? 'agent' : 'command', text: short(step.input.description || step.input.command || step.name, 70), at });
      }
      const text = typed(content);
      // A background job reports back ("<task-notification> ... <task-id>X</task-id> <status>completed").
      if (/<task-notification>/.test(typeof content === 'string' ? content : JSON.stringify(content))) {
        const raw = typeof content === 'string' ? content : JSON.stringify(content);
        const done = /<task-id>([\w-]+)<\/task-id>[\s\S]*?<status>(completed|failed|killed|stopped|cancelled)<\/status>/i.exec(raw);
        if (done) s.bg.delete(done[1]);
      }
      if (result) { s.state = 'working'; s.asking = false; s.activity = 'Thinking about the result'; }
      else if (/^\[Request interrupted/.test(text)) { s.state = 'waiting'; s.finished = at; s.interrupted = true; s.activity = 'Interrupted. Your turn.'; }
      else if (text && !text.startsWith('<')) { s.state = 'working'; s.interrupted = false; s.lastPrompt = short(text, 160); s.activity = 'Reading your message'; s.promptAt = at; }
      else continue;
      s.since = at || s.since;
    }
  }
  return s;
}

const cache = new Map();   // file -> { size, mtime, head, state }
const folderCwd = new Map();   // record folder -> a working folder seen in it
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return null; } }

// Every record file is looked at every 5 s (there can be hundreds); in
// between only the recent ones are, plus any folder that changed (a new chat).
let allFiles = []; let lastFull = 0; const folderTimes = new Map();
// A caller that watches the projects folder itself (mirror_web.js) names each changed record
// (hint) and needs the full look only every 30 s: with configure() every look was full, all
// records stat-ed every 0.4 s (2026-12-03: ~4% of a core with one page open and nothing new).
let watched = false;
// Only a chat's own record, <root>/<folder>/<id>.jsonl, as the full listing takes them: a helper
// agent's record (<folder>/<id>/subagents/agent-*.jsonl) is not a chat (2026-12-04: the browser
// player followed one as the newest chat).
let knownRoots = [];
const samePath = (a, b) => { const x = path.resolve(a); const y = path.resolve(b); return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y; };
function hint(file) {
  file = String(file || '');
  if (!/\.jsonl$/i.test(file) || allFiles.includes(file)) return;
  const root = path.dirname(path.dirname(file));
  if (![projects, ...knownRoots].some((r) => samePath(r, root))) return;
  allFiles.push(file);
}

// More places with Claude chats besides this computer's own folder:
//  - setting "extraProjects" (settings.json, a list) or MINI_PLAYER_EXTRA_PROJECTS
//    (folders split like PATH): another computer's ~/.claude/projects mounted
//    over SSH (sshfs, a network drive) or a dev container's mounted folder;
//  - on Windows, every RUNNING WSL Linux (\\wsl.localhost\<name>\home\<user>\.claude\projects).
//    Stopped ones are never woken (asking would start the whole Linux).
//    A one-shot scan (--once) waits for the answer; the running scanner asks in
//    the background every 30 s (its first look may miss them for a moment).
//    Tests: MINI_PLAYER_WSL_EXE (a Node script standing in for wsl.exe) and
//    MINI_PLAYER_WSL_SHARES (folders standing in for \\wsl.localhost and \\wsl$).
const wsl = { roots: [], at: 0, busy: false };
// `wsl -l` answers in UTF-16, or in UTF-8 when WSL_UTF8=1 is set.
function wslNames(out) {
  if (!out || !out.length) return [];
  const zeros = out.filter((b) => b === 0).length;
  const text = zeros > out.length / 4 ? out.toString('utf16le') : out.toString('utf8');
  return text.replace(/^﻿/, '').split(/\r?\n/).map((x) => x.replace(/\0/g, '').trim()).filter((x) => x && !/^docker-desktop/i.test(x));
}
function wslRoots(names) {
  const shares = process.env.MINI_PLAYER_WSL_SHARES ? process.env.MINI_PLAYER_WSL_SHARES.split(path.delimiter) : ['\\\\wsl.localhost', '\\\\wsl$'];
  const found = [];
  for (const name of names) {
    for (const share of shares) {
      const base = path.join(share, name);
      let users = []; try { users = fs.readdirSync(path.join(base, 'home')).map((u) => path.join(base, 'home', u)); } catch {}
      users.push(path.join(base, 'root'));
      let any = false;
      for (const home of users) { const p = path.join(home, '.claude', 'projects'); try { if (fs.statSync(p).isDirectory()) { found.push(p); any = true; } } catch {} }
      if (any) break;   // \\wsl$ only when \\wsl.localhost gave nothing (older Windows 10)
    }
  }
  return found;
}
function lookForWsl(wait) {
  if ((process.platform !== 'win32' && !process.env.MINI_PLAYER_WSL_EXE) || process.env.MINI_PLAYER_NO_WSL || wsl.busy || Date.now() - wsl.at < 30000) return;
  wsl.busy = true; wsl.at = Date.now();
  const cp = require('child_process');
  const [cmd, pre] = process.env.MINI_PLAYER_WSL_EXE ? [process.execPath, [process.env.MINI_PLAYER_WSL_EXE]] : ['wsl.exe', []];
  const opts = { windowsHide: true, encoding: 'buffer', timeout: 5000 };
  const done = (err, out) => { wsl.busy = false; wsl.roots = err ? [] : wslRoots(wslNames(out)); };
  if (wait) { try { done(null, cp.execFileSync(cmd, [...pre, '-l', '--running', '-q'], { ...opts, stdio: ['ignore', 'pipe', 'ignore'] })); } catch (e) { done(e); } return; }
  cp.execFile(cmd, [...pre, '-l', '--running', '-q'], opts, done);
}
function projectRoots() {
  const roots = [projects];
  for (const p of String(process.env.MINI_PLAYER_EXTRA_PROJECTS || '').split(path.delimiter)) if (p.trim()) roots.push(p.trim());
  const cfg = readJson(process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json'));
  if (cfg && Array.isArray(cfg.extraProjects)) for (const p of cfg.extraProjects) if (String(p).trim()) roots.push(String(p).trim());
  lookForWsl(args.includes('--once'));
  const all = [...new Set([...roots, ...wsl.roots])];
  projectRoots.count = all.length;
  return all;
}
function listFiles(t) {
  let folders = [];
  knownRoots = projectRoots();
  for (const r of knownRoots) { try { folders.push(...fs.readdirSync(r, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(r, d.name))); } catch {} }
  const full = (once && !watched) || Date.now() - lastFull > (watched && projectRoots.count === 1 ? 30000 : 5000);
  if (full) lastFull = Date.now();
  const files = new Set(full ? [] : allFiles);
  for (const folder of folders) {
    let ft = 0; try { ft = fs.statSync(folder).mtimeMs; } catch { continue; }
    if (!full && folderTimes.get(folder) === ft) continue;
    folderTimes.set(folder, ft);
    let names = [];
    try { names = fs.readdirSync(folder); } catch { continue; }
    for (const name of names) {
      if (!name.endsWith('.jsonl')) continue;
      const file = path.join(folder, name);
      if (full) { try { const st = fs.statSync(file); if (!st.size || t - st.mtimeMs > WINDOW_MS) continue; } catch { continue; } }
      files.add(file);
    }
  }
  allFiles = [...files];
  return allFiles;
}

function scan() {
  const t = now();
  const found = [];
  for (const file of listFiles(t)) {
    let st; try { st = fs.statSync(file); } catch { continue; }
    if (!st.size || t - st.mtimeMs > WINDOW_MS) continue;
    found.push({ file, size: st.size, mtime: st.mtimeMs, folder: path.dirname(file) });
  }
  found.sort((a, b) => b.mtime - a.mtime);
  const chats = [];
  const permission = readJson(path.join(bridge, 'permission.json'));
  const question = readJson(path.join(bridge, 'question.json'));
  for (const f of found.slice(0, MAX_CHATS)) {
    let c = cache.get(f.file);
    if (!c || c.size !== f.size || c.mtime !== f.mtime) {
      try {
        const head = c && c.headDone ? c.head : (() => {
          const h = lines(readPart(f.file, 0, Math.min(HEAD, f.size)), false);
          let first = ''; let cwd = ''; let entry = '';
          for (const e of h) {
            if (!cwd && e.cwd) cwd = e.cwd;
            if (!entry && e.entrypoint) entry = e.entrypoint;
            if (!first && e.type === 'user' && !e.isMeta && !e.isSidechain && !e.isCompactSummary) { const tx = typed(e.message && e.message.content); if (tx && !tx.startsWith('<') && !/^\[Request interrupted/.test(tx)) first = short(tx, 80); }
          }
          return { first, cwd, entry };
        })();
        const start = Math.max(0, f.size - TAIL);
        const state = readState(lines(readPart(f.file, start, f.size - start), start > 0));
        // A name or title seen once is kept even when it leaves the tail.
        if (c && c.state) { state.customTitle = state.customTitle || c.state.customTitle; state.aiTitle = state.aiTitle || c.state.aiTitle; }
        c = { size: f.size, mtime: f.mtime, head, headDone: f.size >= HEAD || !!head.first, state };
        cache.set(f.file, c);
      } catch { if (!c) continue; }
    }
    const s = c.state;
    const id = path.basename(f.file, '.jsonl');
    let state = s.state;
    let stopped = false;
    if (state === 'working' && t - f.mtime > STALE_MS) { state = 'waiting'; stopped = true; }   // Claude was closed mid-turn
    if (state === 'approval' && t - f.mtime > 2 * IDLE_MS) state = 'idle';
    const marker = readJson(path.join(bridge, 'compacting', `${id}.json`));
    const markerAt = marker ? Date.parse(marker.time) || 0 : 0;
    if (markerAt && markerAt > s.compactDone && t - markerAt < 15 * 60 * 1000) state = 'compacting';
    let why = '';
    // Stopped on an error after your last message (a new message clears it).
    const failed = readJson(path.join(bridge, 'failed', `${id}.json`));
    const failedAt = failed ? Date.parse(failed.time) || 0 : 0;
    if (failedAt && failedAt >= (s.promptAt || 0) && t - failedAt < WINDOW_MS && (state !== 'working' || (s.since || 0) <= failedAt + 1000)) { state = 'failed'; why = String(failed.words || 'Stopped on an error'); const plan = failed.error === 'rate_limit' ? autocontinue.planFor(bridge, id) : ''; if (plan) why += ` - ${plan}`; }
    if (permission && String(permission.session) === id) { state = 'approval'; why = `Allow? ${short(permission.words || permission.tool, 60)}`; }
    if (question && String((question.session || question.session_id || '')) === id) { state = 'approval'; why = why || 'Claude asks you a question'; }
    if (state === 'approval' && !why) why = 'Claude asks you a question';
    if (state === 'waiting' && !why) state = !stopped && s.finished && t - s.finished < DONE_MS && !s.interrupted ? 'done' : (t - f.mtime > IDLE_MS ? 'idle' : 'waiting');
    if (stopped) why = 'Stopped in the middle of a step';
    // A chat with no folder of its own yet borrows one from another chat of
    // the same project (the record folder's name is only a coded path).
    let cwd = s.cwd || c.head.cwd || '';
    if (cwd) folderCwd.set(f.folder, cwd); else cwd = folderCwd.get(f.folder) || '';
    const project = cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() : path.basename(f.folder);
    chats.push({
      id, path: f.file, title: s.customTitle || s.aiTitle || c.head.first || project || 'Claude Code', project, cwd,
      entrypoint: s.entrypoint || c.head.entry || '', state, tag: TAG[state], rank: RANK[state],
      activity: why || (state === 'compacting' ? 'Compacting the conversation' : s.activity || ''),
      // Helper agents and background commands still running, for a small tree
      // under the chat (an agent Claude waits for, or one / a command started
      // in the background that has not reported back; older than 6 h = gone).
      helpers: [...[...s.pending.values()].filter((p) => (p.name === 'Agent' || p.name === 'Task') && state !== 'waiting' && state !== 'idle').map((p) => ({ kind: 'agent', text: short(p.input.description || 'Helper agent', 70) })),
        ...[...s.bg.values()].filter((b) => t - b.at < 6 * 3600000).map((b) => ({ kind: b.kind, text: b.text }))].slice(0, 8),
      lastPrompt: s.lastPrompt || '', error: state === 'failed' ? String(failed.error || '') : '', failedAt: state === 'failed' ? failed.time : '', changed: new Date(f.mtime).toISOString(), folder: f.folder,
      named: !!(s.customTitle || s.aiTitle || c.head.first),
      // Lines added / removed by Claude's file tools, as the counter in the header of Claude's panel.
      diff: (() => { try { return require('./diff_stats.js').of(f.file, cwd); } catch { return null; } })(),
    });
  }
  for (const chat of chats) {
    if (!chat.cwd && folderCwd.has(chat.folder)) {
      chat.cwd = folderCwd.get(chat.folder);
      chat.project = chat.cwd.split(/[\\/]/).filter(Boolean).pop();
      if (!chat.named) chat.title = chat.project;
    }
    delete chat.folder; delete chat.named;
  }
  // Drop cache entries for files no longer listed.
  const keep = new Set(found.slice(0, MAX_CHATS).map((f) => f.file));
  for (const key of cache.keys()) if (!keep.has(key)) cache.delete(key);
  // OpenAI Codex CLI chats too (agents_codex.js), unless turned off.
  if (!process.env.MINI_PLAYER_NO_CODEX) {
    try { for (const c of codex.scanCodex({ now: t, max: MAX_CHATS })) chats.push(c); } catch {}
  }
  chats.sort((a, b) => a.rank - b.rank || Date.parse(b.changed) - Date.parse(a.changed));
  // Your own names, colours, notes and pins (chat_names.js, Phase 9): pinned chats first.
  try { return require('./chat_names.js').apply(chats.slice(0, MAX_CHATS + 10), bridge); } catch { return chats.slice(0, MAX_CHATS + 10); }
}

// Used as a building block (the terminal player, mirror.js): scan() on demand.
module.exports = { scan, hint, watching: (on) => { watched = !!on; }, configure: (o) => { if (o.projects) projects = o.projects; if (o.bridge) bridge = o.bridge; if (o.now) fixedNow = o.now; once = true; } };
if (!isMain) return;
if (once) { process.stdout.write(JSON.stringify({ time: new Date(now()).toISOString(), chats: scan() }, null, 1)); process.exit(0); }

// Long-running: one copy at a time; stops when the player has been closed.
try { fs.mkdirSync(bridge, { recursive: true }); } catch {}
const pidFile = path.join(bridge, 'sessions_scan.pid');
try {
  const other = Number(fs.readFileSync(pidFile, 'utf8'));
  if (other && other !== process.pid) { try { process.kill(other, 0); process.exit(0); } catch {} }
} catch {}
fs.writeFileSync(pidFile, String(process.pid));
const out = path.join(bridge, 'sessions.json');
const alive = path.join(bridge, 'player_alive.txt');
const beat = path.join(bridge, 'sessions_alive.txt');
const started = Date.now();
let last = ''; let lastBeat = 0;
// An update of this file or of limits.js: stop, so the player starts the new
// code within about 20 s (it restarts a scanner whose heartbeat is gone).
// Before, an old scanner kept running across player restarts for as long as
// a player stayed open, and new features of the scanner never arrived.
const codeStamp = () => ['sessions_scan.js', 'limits.js', 'agents_codex.js', 'autocontinue.js', 'notify.js', 'outbox.js', 'caps.js', 'chat_names.js', 'speech.js', 'diff_stats.js', 'update.js'].map((f) => { try { return fs.statSync(path.join(__dirname, f)).mtimeMs; } catch { return 0; } }).join('|');
const startedStamp = codeStamp();
const notify = require('./notify.js');
const outbox = require('./outbox.js');
const caps = require('./caps.js');
const updates = (() => { try { return require('./update.js'); } catch { return null; } })();
let lastCaps = ''; let lastCapAlert = '';
const seen = new Map();          // chat id -> its state at the last look (alerts on a change)
const startedWork = new Map();   // chat id -> when it started working (a "done" alert only for long tasks)
let speechLook = 0, speechChild = null;
function speechTick() {
  try {
    const speech = require('./speech.js'); speech.closeIdle();
    const want = String(require('./catalog.js').view().speechModel || 'auto');
    const m = speech.models().find((x) => x.id === want);
    const statusFile = path.join(bridge, 'speech_download.json');
    if (!m || m.installed) { if (fs.existsSync(statusFile) && !speechChild) { try { const st = JSON.parse(fs.readFileSync(statusFile, 'utf8')); if (st.state !== 'failed' || st.model !== want) fs.unlinkSync(statusFile); } catch {} } return; }
    if (speechChild) return;
    try { const st = JSON.parse(fs.readFileSync(statusFile, 'utf8')); if (st.state === 'failed' && st.model === want && Date.now() - st.at < 10 * 60000) return; } catch {}
    const write = (o) => { try { fs.writeFileSync(statusFile, JSON.stringify({ model: want, at: Date.now(), ...o })); } catch {} };
    write({ state: 'downloading', text: 'Starting the download of ' + want + ' (' + m.size + ')...' });
    speechChild = require('child_process').spawn(process.execPath, [path.join(__dirname, 'speech.js'), '--download', want], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let lastLine = '';
    speechChild.stdout.on('data', (d) => { lastLine = String(d).trim().split(/\r?\n/).pop(); write({ state: 'downloading', text: lastLine }); });
    speechChild.on('error', () => {});
    speechChild.on('close', (code) => { speechChild = null; write(code === 0 ? { state: 'ready', text: want + ' is ready' } : { state: 'failed', text: lastLine || 'download failed' }); });
  } catch {}
}
function tick() {
  try {
    if (Date.now() - lastBeat > 4000 && codeStamp() !== startedStamp) { try { if (fs.readFileSync(pidFile, 'utf8') === String(process.pid)) fs.unlinkSync(pidFile); } catch {} process.exit(0); }
    let aliveAge = Infinity;
    try { aliveAge = Date.now() - fs.statSync(alive).mtimeMs; } catch {}
    if (aliveAge > 20000 && Date.now() - started > 30000) { try { if (fs.readFileSync(pidFile, 'utf8') === String(process.pid)) fs.unlinkSync(pidFile); } catch {} process.exit(0); }
    // Another scanner took over (two started close together after the
    // player restarted): the one named in the file stays, this one goes.
    // (Before, both ran for as long as the player stayed open.)
    let owner = 0; try { owner = Number(fs.readFileSync(pidFile, 'utf8')); } catch {}
    if (owner && owner !== process.pid) { let ownerRuns = false; try { process.kill(owner, 0); ownerRuns = true; } catch {} if (ownerRuns) process.exit(0); }
    if (!owner) { try { fs.writeFileSync(pidFile, String(process.pid)); } catch {} }
    const chats = scan();
    const text = JSON.stringify(chats);
    if (text !== last) {
      last = text;
      const tmp = `${out}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ time: new Date().toISOString(), chats }));
      fs.renameSync(tmp, out);
    }
    // Every few seconds: a sign of life, so the player knows to start a new
    // scanner if this one has stopped.
    if (Date.now() - lastBeat > 4000) { lastBeat = Date.now(); try { fs.writeFileSync(beat, String(process.pid)); } catch {} }
    // The plan's weekly usage for the usage bar (asks at most every 5 min).
    if (!process.env.MINI_PLAYER_NO_LIMITS) limits.tick(bridge);
    // Is a newer Mirror for Claude out? (update.js: a child process at most every 6 h, writes
    // bridge/update.json for the players' "is out" line; never in tests.)
    try { if (updates) updates.tick(bridge); } catch {}
    // Speech models (speech.js): a model chosen in Settings that is not here yet is downloaded
    // (in its own process; progress in bridge/speech_download.json), and Whisper servers idle
    // for 10 minutes are closed. Every 5 s.
    if (!process.env.MIRROR_NO_SPEECH_DOWNLOAD && Date.now() - speechLook > 5000) { speechLook = Date.now(); speechTick(); }
    // Alerts out of this computer (notify.js: phone, Slack / Discord / Teams /
    // any web hook, quiet hours) when a chat starts needing you or a long task
    // finishes. Stopping on an error is sent by failure_hook.js itself.
    try {
      for (const c of chats) {
        const was = seen.get(c.id); seen.set(c.id, c.state);
        if (!was || was === c.state) continue;
        if (c.state === 'approval') {
          // The phone already gets these from the player or the permission hook.
          notify.notify('approval', 'Claude needs you', `${c.title} - ${c.activity}`, { noPhone: true, project: c.project }).catch(() => {});
        } else if (c.state === 'done' && (was === 'working' || was === 'compacting') && Date.now() - (startedWork.get(c.id) || Date.now()) >= 5 * 60000) {
          notify.notify('done', 'Claude finished', `${c.title} (${c.project})`, { noPhone: true, project: c.project }).catch(() => {});
        }
        if (c.state === 'working' && was !== 'working') startedWork.set(c.id, Date.now());
      }
    } catch {}
    // Spending caps (caps.js): bridge/caps.json for the players, one alert when
    // a cap is near (80 %) or reached.
    try {
      const cap = caps.check(bridge);
      const text = JSON.stringify(cap);
      if (text !== lastCaps) {
        lastCaps = text;
        fs.writeFileSync(path.join(bridge, 'caps.json'), text);
        const key = cap.over.length ? `over:${cap.over.join('|')}` : cap.warn.length ? `warn:${cap.warn.join('|')}` : '';
        if (key && key !== lastCapAlert) { lastCapAlert = key; notify.notify('cap', cap.over.length ? 'Spending cap reached' : 'Spending cap nearly reached', (cap.over.length ? cap.over : cap.warn).join('; ')).catch(() => {}); }
        if (!key) lastCapAlert = '';
      }
    } catch {}
    // Messages waiting to be sent later (outbox.js).
    try { outbox.tick(bridge, chats); } catch {}
    // Continue by itself after a usage limit (setting autoContinue, off by default).
    try { autocontinue.tick(bridge, chats); } catch (e) { try { fs.appendFileSync(path.join(bridge, 'log.txt'), `${new Date().toISOString()} [auto-continue] ${e.message}\n`); } catch {} }
  } catch (error) { try { fs.appendFileSync(path.join(bridge, 'log.txt'), `${new Date().toISOString()} [sessions] ${error && error.message}\n`); } catch {} }
}
tick();
setInterval(tick, 1000);
