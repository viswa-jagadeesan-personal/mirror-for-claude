#!/usr/bin/env node
// Claude Mini Player for the terminal: the same idea as the window player,
// in any terminal on Windows, Mac or Linux (plain Node, nothing to install).
// It follows Claude Code's own records (~/.claude/projects), so it works with
// Claude in a terminal, VS Code, JetBrains, Cursor or any other editor.
//
//   node peek.js            full view: every chat, the chosen chat's steps
//   node peek.js --tiny     one line: the most urgent signal only
//   node peek.js --once     print one picture and stop (for tests)
//
// Keys: Up/Down pick a chat, Enter follow it, n follow the newest,
//       a allow / A always allow / d deny a step Claude asks about,
//       1-9 pick an answer to Claude's question, t tiny view, s sound on/off,
//       q quit.
// While it runs it counts as an open player, so the permission and question
// hooks (permission_hook.js, question_hook.js) wait for an answer here too;
// the editor still asks as usual, and whichever is answered first wins.
const fs = require('fs');
const path = require('path');
const os = require('os');
const scanner = require('./sessions_scan.js');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const bridge = opt('--bridge', process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge'));
const projects = opt('--projects', process.env.MINI_PLAYER_PROJECTS || path.join(os.homedir(), '.claude', 'projects'));
const once = args.includes('--once');
let tiny = args.includes('--tiny');
let width = Number(opt('--width', 0)) || process.stdout.columns || 80;
let height = Number(opt('--height', 0)) || process.stdout.rows || 24;
scanner.configure({ projects, bridge });

// ---------------------------------------------------------------- colours (Claude's panel, Visual Studio Dark)
const color = !args.includes('--no-color') && (once || process.stdout.isTTY) && !process.env.NO_COLOR;
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const fg = (hex, s) => (color ? `\x1b[38;2;${rgb(hex).join(';')}m${s}\x1b[39m` : s);
const bg = (hex, s) => (color ? `\x1b[48;2;${rgb(hex).join(';')}m${s}\x1b[49m` : s);
const bold = (s) => (color ? `\x1b[1m${s}\x1b[22m` : s);
const C = {
  orange: '#D97757', spin: '#DA7B67', text: '#CCCCCC', dim: '#9A9A9A', dimmer: '#777777', line: '#474747',
  approval: '#F2C14E', working: '#E8957D', compacting: '#C9A7E8', done: '#8FD9A8', waiting: '#9CC8F0', idle: '#9A9A9A',
  green: '#74C991', red: '#C74E39', blue: '#4FA3E0',
};
const TAG = { approval: 'Approval', working: 'Processing', compacting: 'Compacting', done: 'Done', waiting: 'Waiting', idle: 'Idle' };
// Claude's spinner: the same twelve shapes as its panel, one every 120 ms.
const FRAMES = ['·', '✢', '*', '✶', '✻', '✽', '✽', '✻', '✶', '*', '✢', '·'];
let frame = 0;

// ---------------------------------------------------------------- text helpers
const visible = (s) => s.replace(/\x1b\[[0-9;]*m/g, '');
const cut = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, Math.max(0, n - 3))}...` : s; };
const pad = (s, n) => { const v = visible(s).length; return v >= n ? s : s + ' '.repeat(n - v); };
function wrap(text, n, maxLines) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      if ((line + ' ' + word).trim().length > n) { if (line) out.push(line); line = word.length > n ? word.slice(0, n) : word; } else line = (line + ' ' + word).trim();
    }
    out.push(line);
    if (out.length >= maxLines) break;
  }
  while (out.length && !out[out.length - 1]) out.pop();
  if (out.length > maxLines) out.length = maxLines;
  return out;
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

// ---------------------------------------------------------------- the chosen chat's latest steps
function recent(file, max) {
  let text = '';
  try {
    const st = fs.statSync(file); const start = Math.max(0, st.size - 200 * 1024);
    const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(st.size - start); fs.readSync(fd, buf, 0, buf.length, start); fs.closeSync(fd);
    text = buf.toString('utf8'); if (start > 0) text = text.slice(text.indexOf('\n') + 1);
  } catch { return []; }
  const items = []; const tools = new Map();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.isSidechain || e.isMeta || e.isCompactSummary) continue;
    const content = e.message && e.message.content;
    if (e.type === 'user') {
      if (typeof content === 'string' || (Array.isArray(content) && content.some((b) => b.type === 'text'))) {
        const words = typeof content === 'string' ? content : content.filter((b) => b.type === 'text').map((b) => b.text).join(' ');
        const clean = words.replace(/<(ide_[a-z_]+|system-reminder|command-[a-z-]+|local-command-[a-z-]+)>[\s\S]*?<\/\1>/g, ' ').trim();
        if (/^\[Request interrupted/.test(clean)) items.push({ kind: 'note', text: 'Interrupted' });
        else if (clean && !clean.startsWith('<')) items.push({ kind: 'user', text: clean });
      }
      for (const b of Array.isArray(content) ? content : []) {
        if (b.type === 'tool_result' && tools.has(b.tool_use_id)) { const t = tools.get(b.tool_use_id); t.done = true; t.failed = !!b.is_error; }
      }
    } else if (e.type === 'assistant') {
      for (const b of Array.isArray(content) ? content : []) {
        if (b.type === 'text' && String(b.text || '').trim()) items.push({ kind: 'claude', text: b.text.trim() });
        else if (b.type === 'tool_use') {
          const inp = b.input || {};
          const leaf = (p) => String(p || '').split(/[\\/]/).pop();
          const about = inp.description || (inp.file_path ? leaf(inp.file_path) : '') || inp.pattern || inp.query || '';
          const t = { kind: 'tool', name: String(b.name || '').replace(/^mcp__(claude_ai_)?/, '').replace(/__/g, ' '), text: about, done: false };
          tools.set(b.id, t); items.push(t);
        } else if (b.type === 'thinking') items.push({ kind: 'thought', text: 'Thinking' });
      }
    }
  }
  return items.filter((it, i) => !(it.kind === 'thought' && items[i + 1] && items[i + 1].kind === 'thought')).slice(-max);
}

// ---------------------------------------------------------------- state
let chats = []; let selected = 0; let pinned = ''; let sound = true;
const lastState = new Map();
let message = ''; let messageUntil = 0;
const say = (s) => { message = s; messageUntil = Date.now() + 3000; };
function followed() {
  if (pinned) { const c = chats.find((x) => x.path === pinned); if (c) return c; pinned = ''; }
  return chats.slice().sort((a, b) => Date.parse(b.changed) - Date.parse(a.changed))[0];
}
function refresh() {
  try { chats = scanner.scan(); } catch { chats = []; }
  if (selected >= chats.length) selected = Math.max(0, chats.length - 1);
  // Claude's bell when a chat finishes (Claude Code rings the terminal bell).
  for (const c of chats) {
    const before = lastState.get(c.id);
    if (sound && !once && before && (before === 'working' || before === 'compacting') && (c.state === 'done' || c.state === 'waiting')) process.stdout.write('\x07');
    lastState.set(c.id, c.state);
  }
}
// It counts as an open player for the hooks.
function alive() { try { fs.mkdirSync(bridge, { recursive: true }); fs.writeFileSync(path.join(bridge, 'player_alive.txt'), `peek ${process.pid}`); } catch {} }

// ---------------------------------------------------------------- drawing
const signal = (state) => {
  if (state === 'working' || state === 'compacting') return fg(C.spin, FRAMES[frame % FRAMES.length]);
  if (state === 'approval') return fg(C.approval, bold('!'));
  if (state === 'done') return fg(C.green, '✓');
  if (state === 'idle') return fg(C.dimmer, '●');
  return fg(C.green, '●');
};
const tag = (state) => fg(C[state] || C.dim, `[${TAG[state] || state}]`);
function picture() {
  const W = Math.max(40, width); const lines = [];
  const perm = readJson(path.join(bridge, 'permission.json'));
  const question = readJson(path.join(bridge, 'question.json'));
  if (tiny) {
    const top = chats[0];
    const busy = chats.filter((c) => c.state === 'working' || c.state === 'compacting').length;
    let s = top ? signal(perm || question ? 'approval' : top.state) : fg(C.dimmer, '●');
    if (perm) s += ' ' + fg(C.approval, bold(cut(`Allow? ${perm.words || perm.tool}`, W - 30))) + fg(C.dim, '  a allow  A always  d deny');
    else if (question) s += ' ' + fg(C.approval, bold('Claude asks you a question')) + fg(C.dim, '  (t for the full view)');
    else if (top) s += ' ' + fg(C.text, cut(top.title, W - 30)) + ' ' + tag(top.state) + (busy > 1 ? fg(C.dim, `  ${busy} busy`) : '');
    else s += ' ' + fg(C.dim, 'No sessions - run claude');
    return [s];
  }
  const head = `${fg(C.orange, '✳')} ${bold(fg(C.text, 'Claude Mini Player'))}${fg(C.dim, '  -  terminal')}`;
  lines.push(head + ' '.repeat(Math.max(1, W - visible(head).length - 24)) + fg(C.dimmer, 'q quit  t tiny  s sound'));
  lines.push(fg(C.line, '─'.repeat(W)));
  const busy = chats.filter((c) => c.rank <= 1).length;
  lines.push(fg(C.dim, bold(`CHATS (${chats.length})${busy ? ` - ${busy} busy` : ''}`)) + (pinned ? fg(C.blue, '   n: follow newest') : ''));
  if (!chats.length) lines.push('  ' + fg(C.dim, 'No sessions  -  Run claude in a terminal or in your editor'));
  const room = Math.max(3, Math.min(8, height - 16));
  const start = Math.max(0, Math.min(selected - Math.floor(room / 2), chats.length - room));
  const mine = followed();
  chats.slice(start, start + room).forEach((c, k) => {
    const i = start + k; const pick = i === selected; const isMine = mine && c.path === mine.path;
    const t = tag(c.state); const right = visible(t).length + 2;
    const name = cut(c.title, Math.max(10, Math.floor((W - right - 6) * 0.55)));
    const sub = cut(`${c.project}${c.activity ? '  -  ' + c.activity : ''}`, Math.max(5, W - right - 8 - name.length));
    let row = `${pick ? fg(C.blue, '›') : ' '} ${signal(c.state)} ${isMine ? bold(fg('#FFFFFF', name)) : fg(C.text, name)}  ${fg(C.dimmer, sub)}`;
    row = pad(row, W - right) + t;
    lines.push(pick && color ? bg('#37373D', pad(row, W)) : row);
  });
  if (chats.length > room) lines.push(fg(C.dimmer, `  ... ${chats.length - room} more (Up/Down)`));
  lines.push(fg(C.line, '─'.repeat(W)));
  if (mine) {
    lines.push(bold(fg(C.text, cut(mine.title, W - 14))) + '  ' + tag(mine.state) + (pinned ? fg(C.dimmer, '  (followed)') : ''));
    const room2 = Math.max(4, height - lines.length - 6);
    const rows = [];
    for (const it of recent(mine.path, 14)) {
      if (it.kind === 'user') { rows.push(''); for (const l of wrap(it.text, W - 4, 2)) rows.push(fg(C.text, bg('#3C3C3C', ` ${pad(l, W - 4)} `))); }
      else if (it.kind === 'tool') rows.push(`${it.done ? fg(it.failed ? C.red : C.green, '●') : fg(C.dim, '○')} ${bold(fg(C.text, it.name))} ${fg(C.dim, cut(it.text, W - it.name.length - 5))}`);
      else if (it.kind === 'claude') { const w = wrap(it.text, W - 3, 4); w.forEach((l, j) => rows.push(`${j ? ' ' : fg(C.text, '●')} ${fg(C.text, l)}`)); }
      else if (it.kind === 'thought') rows.push(`${fg(C.dimmer, '●')} ${fg(C.dim, 'Thinking...')}`);
      else rows.push(fg(C.dim, `  ${it.text}`));
    }
    for (const r of rows.slice(-room2)) lines.push(r);
    if (mine.state === 'working' || mine.state === 'compacting') lines.push(`${fg(C.spin, FRAMES[frame % FRAMES.length])} ${bold(fg('#BABABA', mine.state === 'compacting' ? 'Compacting conversation...' : `${cut(mine.activity || 'Working', W - 10)}...`))}`);
  }
  // Claude asks for an OK or a choice: the box with its keys.
  if (perm) {
    lines.push(fg(C.approval, '─'.repeat(W)));
    lines.push(fg(C.dim, 'Allow this?') + '  ' + bold(fg(C.text, cut(perm.words || perm.tool, W - 14))));
    const what = perm.input && (perm.input.command || perm.input.file_path || perm.input.url);
    if (what) lines.push(fg(C.dimmer, '  ' + cut(what, W - 4)));
    lines.push(`  ${fg(C.blue, bold('a'))} Allow   ${perm.canAlways ? `${fg(C.blue, bold('A'))} Always allow   ` : ''}${fg(C.blue, bold('d'))} Deny`);
  } else if (question && question.input && Array.isArray(question.input.questions) && question.input.questions[0]) {
    const q = question.input.questions[0];
    lines.push(fg(C.approval, '─'.repeat(W)));
    lines.push(bold(fg(C.text, cut(q.question, W - 2))));
    (q.options || []).slice(0, 9).forEach((o, i) => lines.push(`  ${fg(C.blue, bold(String(i + 1)))} ${fg(C.text, cut(o.label, 40))}  ${fg(C.dim, cut(o.description, W - 48))}`));
  }
  if (message && Date.now() < messageUntil) lines.push(fg(C.dim, message));
  return lines.map((l) => (visible(l).length > W ? l : l));
}

// ---------------------------------------------------------------- answers
function answerPermission(action) {
  const perm = readJson(path.join(bridge, 'permission.json'));
  if (!perm) return false;
  if (action === 'always' && !perm.canAlways) action = 'allow';
  const file = path.join(bridge, 'permission_answer.json');
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ id: perm.id, action })); fs.renameSync(`${file}.tmp`, file);
  say(action === 'deny' ? 'Denied.' : action === 'always' ? 'Allowed, and Claude will not ask again for this.' : 'Allowed.');
  return true;
}
function answerQuestion(n) {
  const question = readJson(path.join(bridge, 'question.json'));
  const q = question && question.input && question.input.questions && question.input.questions[0];
  if (!q || !q.options || !q.options[n]) return false;
  const answers = {}; answers[q.question] = q.options[n].label;
  const file = path.join(bridge, 'answer.json');
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ id: question.id, action: 'answer', answers })); fs.renameSync(`${file}.tmp`, file);
  say(`Answered: ${q.options[n].label}`);
  return true;
}

// ---------------------------------------------------------------- keys
function key(k) {
  if (k === '\x1b[A' || k === 'k') selected = Math.max(0, selected - 1);
  else if (k === '\x1b[B' || k === 'j') selected = Math.min(chats.length - 1, selected + 1);
  else if (k === '\r' || k === '\n') { if (chats[selected]) { pinned = chats[selected].path; say(`Following: ${cut(chats[selected].title, 50)}`); } }
  else if (k === 'n') { pinned = ''; say('Following the newest chat'); }
  else if (k === 't') tiny = !tiny;
  else if (k === 's') { sound = !sound; say(sound ? 'Sound on (Claude’s bell)' : 'Sound off'); }
  else if (k === 'a') answerPermission('allow');
  else if (k === 'A') answerPermission('always');
  else if (k === 'd') answerPermission('deny');
  else if (/^[1-9]$/.test(k)) answerQuestion(Number(k) - 1);
}

// ---------------------------------------------------------------- run
refresh();
// Tests: --keys "jj\r" presses keys (j/k = down/up, \r = Enter) before the one picture.
if (once) { for (const k of opt('--keys', '').replace(/\\r/g, '\r')) key(k); process.stdout.write(picture().join('\n') + '\n'); process.exit(0); }
const out = process.stdout;
let lastPicture = '';
function draw() {
  const pic = picture();
  const text = pic.join('\n');
  if (text === lastPicture) return;
  lastPicture = text;
  // Redraw in place without flicker: home, each line cleared to its end.
  out.write('\x1b[H' + pic.map((l) => l + '\x1b[K').join('\n') + '\x1b[J');
}
out.write('\x1b[?1049h\x1b[?25l');     // own screen, no cursor
const leave = () => { out.write('\x1b[?25h\x1b[?1049l'); process.exit(0); };
process.on('SIGINT', leave); process.on('SIGTERM', leave);
out.on('resize', () => { width = out.columns || width; height = out.rows || height; lastPicture = ''; out.write('\x1b[2J'); draw(); });
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding('utf8');
  process.stdin.on('data', (k) => {
    if (k === 'q' || k === '\u0003') return leave();
    if (k === 't') out.write('\x1b[2J');
    key(k);
    lastPicture = ''; draw();
  });
}
alive();
setInterval(() => { frame++; draw(); }, 120);           // Claude's spinner pace
setInterval(() => { refresh(); alive(); lastPicture = ''; draw(); }, 1000);
draw();
