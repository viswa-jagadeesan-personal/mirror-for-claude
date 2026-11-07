// Reads OpenAI Codex chats (CLI, VS Code add-on, desktop app) for the players,
// in the same shapes as sessions_scan.js (chat list) and record_view.js (steps).
// Plain Node, no Windows-only parts.
//
// Codex writes each chat to <CODEX_HOME>/sessions/YYYY/MM/DD/rollout-<time>-<id>.jsonl
// (CODEX_HOME defaults to ~/.codex). One JSON object a line:
//   { timestamp, type, payload }   type = session_meta | turn_context | response_item
//                                   | event_msg | world_state | token_usage_record | compacted ...
// Older Codex versions wrote the items bare ({ type: 'message', ... }); both are read.
// Chat names set in Codex live in <CODEX_HOME>/session_index.jsonl ({ id, thread_name }).
// Nothing else in CODEX_HOME is opened (never auth.json).
const fs = require('fs');
const path = require('path');
const os = require('os');

const WINDOW_MS = 24 * 3600 * 1000;
const MAX_CHATS = 20;
const TAIL = 384 * 1024;
const HEAD = 96 * 1024;
const STALE_MS = 10 * 60 * 1000;
const DONE_MS = 10 * 60 * 1000;
const IDLE_MS = 2 * 3600 * 1000;
const RANK = { approval: 0, working: 1, compacting: 1, done: 2, waiting: 3, idle: 4 };
const TAG = { approval: 'Approval', working: 'Processing', compacting: 'Compacting', done: 'Done', waiting: 'Waiting', idle: 'Idle' };

function codexHome() { return process.env.CODEX_HOME || path.join(os.homedir(), '.codex'); }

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
  for (const line of all) { if (line.trim()) { try { const e = JSON.parse(line); if (e && typeof e === 'object') out.push(e); } catch {} } }
  return out;
}
const short = (text, max) => { const t = String(text || '').replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 3)}...` : t; };
const leaf = (p) => (p ? String(p).split(/[\\/]/).filter(Boolean).pop() : '');

// One line of a rollout as { kind, p, at }: kind 'item' (a response item),
// 'event' (event_msg), 'meta', 'context', 'compacted' or 'other'.
function norm(e) {
  const at = Date.parse(e.timestamp || '') || 0;
  if (e.payload && typeof e.payload === 'object') {
    const map = { response_item: 'item', event_msg: 'event', session_meta: 'meta', turn_context: 'context', compacted: 'compacted' };
    return { kind: map[e.type] || 'other', p: e.payload, at };
  }
  // Old bare format: the first line holds the session (id + timestamp), items follow.
  if (['message', 'function_call', 'function_call_output', 'custom_tool_call', 'custom_tool_call_output', 'reasoning', 'local_shell_call', 'web_search_call'].includes(e.type)) return { kind: 'item', p: e, at };
  if (e.id && e.timestamp && !e.type) return { kind: 'meta', p: e, at };
  return { kind: 'other', p: e, at };
}

// The words of a message's content (string or [{ type, text }]).
function words(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((b) => (b && typeof b.text === 'string' ? b.text : '')).filter(Boolean).join('\n');
}
// What you typed, without the blocks Codex adds (environment, instructions,
// open page, AGENTS.md). '' for a message that is only such a block.
function typed(text) {
  let t = String(text || '');
  const ask = t.indexOf('## My request for Codex:');
  if (ask >= 0) t = t.slice(ask + '## My request for Codex:'.length);
  t = t.replace(/<([a-z_][a-z0-9_ -]*)>[\s\S]*?<\/\1>/gi, ' ').trim();
  if (!t || t.startsWith('<') || /^# AGENTS\.md instructions/i.test(t)) return '';
  return t;
}

// A string that is JSON, read; otherwise null.
function json(s) { if (s && typeof s === 'object') return s; try { return JSON.parse(String(s)); } catch { return null; } }
// The text of a JS string literal found after `key:` in Codex's code steps.
function jsString(code, key) {
  const m = String(code).match(new RegExp(`["']?${key}["']?\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
  if (!m) return '';
  try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
}
function patchFiles(text) {
  const out = []; const re = /\*\*\* (Update|Add|Delete) File: ([^\n"]+)/g; let m;
  // Inside Codex's code steps the patch is a JS string ("\n", "\\"): undo that once.
  let plain = String(text);
  if (plain.includes('*** Begin Patch\\n')) plain = plain.replace(/\\(\\|n|")/g, (x, c) => (c === 'n' ? '\n' : c));
  while ((m = re.exec(plain))) out.push({ how: m[1], file: m[2].trim() });
  return out;
}
function commandText(cmd) {
  if (Array.isArray(cmd)) {
    const a = cmd.map(String);
    if (a.length >= 3 && /^(-lc|-c|-Command|\/c)$/i.test(a[a.length - 2])) return a[a.length - 1];
    return a.join(' ');
  }
  return String(cmd || '');
}

// A tool call as { name, text (short), input (full), activity }.
function toolOf(p) {
  const name = String(p.name || p.type || '');
  let input = ''; let tname = name; let text = ''; let activity = '';
  if (p.type === 'local_shell_call') { input = commandText(p.action && p.action.command); tname = 'Shell'; }
  else if (p.type === 'web_search_call') { input = String((p.action && p.action.query) || ''); tname = 'WebSearch'; activity = `Searching the web for "${short(input, 30)}"`; }
  else if (p.type === 'custom_tool_call' && name === 'exec') {
    // Newer Codex: one code step calling tools.exec_command / apply_patch / write_stdin.
    const code = String(p.input || '');
    const cmds = []; const re = /tools\.exec_command\(\s*\{/g; let m;
    while ((m = re.exec(code))) { const c = jsString(code.slice(m.index, m.index + 4000), 'cmd'); if (c) cmds.push(c); }
    const files = /tools\.apply_patch|\*\*\* Begin Patch/.test(code) ? patchFiles(code) : [];
    if (cmds.length) { tname = 'Shell'; input = cmds.join('\n'); text = cmds.length > 1 ? `${short(cmds[0], 70)} (+${cmds.length - 1} more)` : cmds[0]; }
    else if (files.length) { tname = 'Edit'; input = files.map((f) => f.file).join('\n'); text = leaf(files[0].file) + (files.length > 1 ? ` (+${files.length - 1} more)` : ''); activity = `Editing ${text}`; }
    else if (/tools\.write_stdin/.test(code)) { tname = 'Shell'; input = code; text = 'Waiting for a command'; activity = 'Waiting for a running command'; }
    else { tname = 'Code'; input = code; text = short(code, 80); activity = 'Running code'; }
  } else if (name === 'apply_patch') {
    const a = p.type === 'custom_tool_call' ? String(p.input || '') : String((json(p.arguments) || {}).input || p.arguments || '');
    const files = patchFiles(a);
    tname = 'Edit'; input = files.map((f) => f.file).join('\n') || a; text = files.length ? leaf(files[0].file) + (files.length > 1 ? ` (+${files.length - 1} more)` : '') : 'a file';
    activity = `Editing ${text}`;
  } else {
    const a = json(p.arguments) || (p.type === 'custom_tool_call' ? json(p.input) : null) || {};
    if (/^(shell|container\.exec|local_shell|shell_command|exec_command|unified_exec)$/.test(name)) {
      tname = 'Shell'; input = commandText(a.command !== undefined ? a.command : a.cmd);
    } else if (name === 'update_plan') { activity = 'Updating the plan'; input = short(JSON.stringify(a.plan || a), 2000); text = 'Updating the plan'; }
    else if (name === 'view_image') { tname = 'Read'; input = String(a.path || ''); text = leaf(input); activity = `Looking at ${text || 'a picture'}`; }
    else { input = short(typeof p.arguments === 'string' ? p.arguments : JSON.stringify(a), 2000); text = ''; }
  }
  if (tname === 'Shell' && !text) text = input;
  if (!activity) activity = tname === 'Shell' ? `Running: ${short(text, 80)}` : (name.includes('__') ? `Using ${name.split('__').filter(Boolean).join(' ')}` : `Using ${tname}`);
  return { name: tname, text: short(text, 160), input: String(input).slice(0, 2000), activity };
}

// A tool result as { text, failed }.
function resultOf(p) {
  let out = p.output; let failed = false;
  if (Array.isArray(out)) out = out.map((b) => (b && typeof b.text === 'string' ? b.text : '')).join('');
  else if (out && typeof out === 'object') { failed = out.success === false; out = typeof out.content === 'string' ? out.content : words(out.content); }
  out = String(out || '');
  const j = out.trim().startsWith('{') ? json(out) : null;
  if (j && typeof j === 'object' && 'output' in j) { if (j.metadata && Number(j.metadata.exit_code)) failed = true; out = String(j.output || ''); }
  let m = out.match(/^Exit code: (-?\d+)/m); if (m && Number(m[1])) failed = true;
  m = out.match(/exit_code=(-?\d+)/); if (m && Number(m[1])) failed = true;
  if (/^Script (failed|error)/i.test(out)) failed = true;
  out = out.replace(/^(Script completed|Exit code: -?\d+)\n(Wall time[^\n]*\n)?(Output:\n)?/, '').replace(/\r/g, '');
  return { text: out.split('\n').slice(0, 8).join('\n').slice(0, 1200), failed };
}

const TOOL_CALLS = ['function_call', 'custom_tool_call', 'local_shell_call', 'web_search_call'];
const TOOL_RESULTS = ['function_call_output', 'custom_tool_call_output'];
const APPROVAL = /^(exec_approval_request|apply_patch_approval_request|request_permissions|elicitation_request|request_user_input)$/;

// Walks a chat's newest lines and says where it stands (same rules as the Claude scanner).
function readState(entries) {
  const s = { state: 'waiting', since: 0, activity: '', finished: 0, interrupted: false, pending: new Map(), turnOpen: false, events: false };
  for (const raw of entries) {
    const { kind, p, at } = norm(raw);
    if (!p) continue;
    if (kind === 'meta' || kind === 'context') { if (p.cwd) s.cwd = String(p.cwd); if (kind === 'meta') { s.id = s.id || p.id; s.originator = p.originator || s.originator; } continue; }
    if (kind === 'compacted' || (kind === 'event' && p.type === 'context_compacted')) continue;
    if (kind === 'event') {
      const t = p.type;
      if (t === 'task_started' || t === 'turn_started') { s.events = true; s.turnOpen = true; s.state = 'working'; s.interrupted = false; if (!s.activity || /Your turn/.test(s.activity)) s.activity = 'Reading your message'; s.since = at || s.since; }
      else if (t === 'task_complete' || t === 'turn_complete') {
        s.events = true; s.turnOpen = false; s.state = 'waiting'; s.finished = at; s.pending.clear(); s.activity = 'Finished. Your turn.';
        if (p.last_agent_message) s.lastReply = short(p.last_agent_message, 160);
        s.since = at || s.since;
      } else if (t === 'turn_aborted') { s.events = true; s.turnOpen = false; s.state = 'waiting'; s.finished = at; s.interrupted = true; s.pending.clear(); s.activity = 'Interrupted. Your turn.'; s.since = at || s.since; }
      else if (APPROVAL.test(t)) { s.state = 'approval'; s.activity = t.startsWith('apply_patch') ? 'Codex asks to change files' : 'Codex asks for your OK'; s.since = at || s.since; }
      else if (t === 'user_message') { const tx = typed(p.message); if (tx) { s.lastPrompt = short(tx, 160); } }
      continue;
    }
    if (kind !== 'item') continue;
    if (p.type === 'message') {
      if (p.role === 'user') {
        const tx = typed(words(p.content));
        if (!tx) continue;
        s.state = 'working'; s.interrupted = false; s.lastPrompt = short(tx, 160); s.activity = 'Reading your message'; s.since = at || s.since;
      } else if (p.role === 'assistant') {
        const tx = words(p.content);
        if (tx.trim()) s.lastReply = short(tx, 160);
        // Without turn events (old Codex), a reply with no step left open ends the turn.
        if (!s.turnOpen && !s.pending.size) { s.state = 'waiting'; s.finished = at; s.activity = 'Finished. Your turn.'; }
        s.since = at || s.since;
      }
    } else if (TOOL_CALLS.includes(p.type)) {
      const tool = toolOf(p);
      if (p.call_id || p.id) s.pending.set(p.call_id || p.id, tool.name);
      if (p.type === 'web_search_call' || (p.type === 'local_shell_call' && p.status === 'completed')) s.pending.delete(p.call_id || p.id);
      s.state = 'working'; s.activity = tool.activity; s.since = at || s.since;
    } else if (TOOL_RESULTS.includes(p.type)) {
      s.pending.delete(p.call_id);
      s.state = 'working'; s.activity = 'Thinking about the result'; s.since = at || s.since;
    } else if (p.type === 'reasoning') {
      if (s.state !== 'approval') { s.state = 'working'; if (/Your turn/.test(s.activity) || !s.activity) s.activity = 'Thinking'; }
      s.since = at || s.since;
    }
  }
  return s;
}

// Names given to chats in Codex (session_index.jsonl), newest wins.
function threadNames(home) {
  const file = path.join(home, 'session_index.jsonl');
  const names = new Map();
  try {
    const st = fs.statSync(file); const start = Math.max(0, st.size - 256 * 1024);
    for (const e of lines(readPart(file, start, st.size - start), start > 0)) if (e.id && e.thread_name) names.set(String(e.id), String(e.thread_name));
  } catch {}
  return names;
}

const cache = new Map();      // file -> { size, mtime, head, state }
const dirCache = new Map();   // folder -> { mtime, names }
function listDir(folder) {
  let mt = 0; try { mt = fs.statSync(folder).mtimeMs; } catch { return []; }
  const c = dirCache.get(folder);
  if (c && c.mtime === mt) return c.names;
  let names = []; try { names = fs.readdirSync(folder, { withFileTypes: true }).map((d) => ({ name: d.name, dir: d.isDirectory() })); } catch {}
  dirCache.set(folder, { mtime: mt, names });
  return names;
}
// Every rollout file under sessions/ (a chat stays in the folder of the day it began).
function rolloutFiles(root) {
  const out = [];
  const walk = (folder, depth) => {
    for (const d of listDir(folder)) {
      const full = path.join(folder, d.name);
      if (d.dir && depth < 4) walk(full, depth + 1);
      else if (!d.dir && d.name.endsWith('.jsonl')) out.push(full);
    }
  };
  walk(root, 0);
  return out;
}

function headInfo(file, size) {
  const h = lines(readPart(file, 0, Math.min(HEAD, size)), false);
  let first = ''; let cwd = ''; let id = ''; let originator = '';
  for (const raw of h) {
    const { kind, p } = norm(raw);
    if (!p) continue;
    if ((kind === 'meta' || kind === 'context') && p.cwd && !cwd) cwd = String(p.cwd);
    if (kind === 'meta') { id = id || String(p.id || ''); originator = originator || String(p.originator || ''); }
    if (!first && kind === 'item' && p.type === 'message' && p.role === 'user') { const tx = typed(words(p.content)); if (tx) first = short(tx.split('\n').find((l) => l.trim()) || tx, 80); }
    if (!first && kind === 'event' && p.type === 'user_message') { const tx = typed(p.message); if (tx) first = short(tx.split('\n').find((l) => l.trim()) || tx, 80); }
  }
  return { first, cwd, id, originator };
}

function scanCodex(options) {
  const o = options || {};
  const t = o.now ? (typeof o.now === 'number' ? o.now : Date.parse(o.now)) : Date.now();
  const windowMs = o.windowMs || WINDOW_MS;
  const max = o.max || MAX_CHATS;
  const home = o.home || codexHome();
  const found = [];
  for (const file of rolloutFiles(path.join(home, 'sessions'))) {
    let st; try { st = fs.statSync(file); } catch { continue; }
    if (!st.size || t - st.mtimeMs > windowMs) continue;
    found.push({ file, size: st.size, mtime: st.mtimeMs });
  }
  found.sort((a, b) => b.mtime - a.mtime);
  const names = found.length ? threadNames(home) : new Map();
  const chats = [];
  for (const f of found.slice(0, max)) {
    let c = cache.get(f.file);
    if (!c || c.size !== f.size || c.mtime !== f.mtime) {
      try {
        const head = c && c.headDone ? c.head : headInfo(f.file, f.size);
        const start = Math.max(0, f.size - TAIL);
        const state = readState(lines(readPart(f.file, start, f.size - start), start > 0));
        c = { size: f.size, mtime: f.mtime, head, headDone: f.size >= HEAD || !!head.first, state };
        cache.set(f.file, c);
      } catch { if (!c) continue; }
    }
    const s = c.state;
    const base = path.basename(f.file, '.jsonl');
    const uuid = (base.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i) || [])[0];
    const id = c.head.id || s.id || uuid || base;
    let state = s.state;
    let stopped = false;
    let why = '';
    if (state === 'working' && t - f.mtime > STALE_MS) { state = 'waiting'; stopped = true; }   // Codex was closed mid-turn
    if (state === 'approval' && t - f.mtime > 2 * IDLE_MS) state = 'idle';
    if (state === 'waiting') state = !stopped && s.finished && t - s.finished < DONE_MS && !s.interrupted ? 'done' : (t - f.mtime > IDLE_MS ? 'idle' : 'waiting');
    if (stopped) why = 'Stopped in the middle of a step';
    const cwd = s.cwd || c.head.cwd || '';
    const project = cwd ? cwd.split(/[\\/]/).filter(Boolean).pop() : '';
    chats.push({
      id, path: f.file, title: names.get(id) || c.head.first || project || 'Codex', project, cwd,
      entrypoint: 'codex', agent: 'codex', originator: c.head.originator || s.originator || '',
      state, tag: TAG[state], rank: RANK[state],
      activity: why || s.activity || '', lastPrompt: s.lastPrompt || '', changed: new Date(f.mtime).toISOString(),
    });
  }
  const keep = new Set(found.slice(0, max).map((f) => f.file));
  for (const key of cache.keys()) if (!keep.has(key)) cache.delete(key);
  chats.sort((a, b) => a.rank - b.rank || Date.parse(b.changed) - Date.parse(a.changed));
  return chats;
}

// The newest steps of one Codex chat, shaped like record_view.recent(file, n, true).
function recentCodex(file, max) {
  max = max || 50;
  let text = '';
  try {
    const st = fs.statSync(file); const start = Math.max(0, st.size - 400 * 1024);
    text = readPart(file, start, st.size - start);
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);
  } catch { return []; }
  const items = []; const tools = new Map();
  // Newer Codex writes each message twice (response item + event): keep one.
  const dup = (kind, words2) => { const w = short(words2, 400); for (let i = items.length - 1; i >= Math.max(0, items.length - 4); i--) if (items[i].kind === kind && short(items[i].text, 400) === w) return true; return false; };
  for (const raw of lines(text, false)) {
    const { kind, p, at } = norm(raw);
    if (!p) continue;
    const time = at ? new Date(at).toISOString() : '';
    if (kind === 'event') {
      if (p.type === 'user_message') { const tx = typed(p.message); if (tx && !dup('user', tx)) items.push({ kind: 'user', text: tx, time }); }
      else if (p.type === 'agent_message') { const tx = String(p.message || '').trim(); if (tx && !dup('claude', tx)) items.push({ kind: 'claude', text: tx, time }); }
      else if (p.type === 'turn_aborted') items.push({ kind: 'note', text: 'Interrupted' });
      else if (p.type === 'context_compacted') items.push({ kind: 'note', text: 'Conversation compacted' });
      continue;
    }
    if (kind !== 'item') continue;
    if (p.type === 'message') {
      if (p.role === 'user') { const tx = typed(words(p.content)); if (tx && !dup('user', tx)) items.push({ kind: 'user', text: tx, time }); }
      else if (p.role === 'assistant') { const tx = words(p.content).trim(); if (tx && !dup('claude', tx)) items.push({ kind: 'claude', text: tx, time }); }
    } else if (TOOL_CALLS.includes(p.type)) {
      const tool = toolOf(p);
      const it = { kind: 'tool', name: tool.name, text: tool.text, input: tool.input, done: false, failed: false, time };
      if (p.type === 'web_search_call' || (p.type === 'local_shell_call' && p.status === 'completed')) it.done = true;
      tools.set(p.call_id || p.id, it); items.push(it);
    } else if (TOOL_RESULTS.includes(p.type)) {
      const it = tools.get(p.call_id);
      if (it) { const r = resultOf(p); it.done = true; it.failed = r.failed; it.output = r.text; }
    } else if (p.type === 'reasoning') items.push({ kind: 'thought', text: 'Thinking' });
  }
  return items.filter((it, i) => !(it.kind === 'thought' && items[i + 1] && items[i + 1].kind === 'thought')).slice(-max);
}

module.exports = { codexHome, scanCodex, recentCodex, _readState: readState, _toolOf: toolOf };
