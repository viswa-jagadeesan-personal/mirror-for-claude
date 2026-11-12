// Runs when Claude Code asks "Allow this?" for a tool (a PermissionRequest
// hook in ~/.claude/settings.json). If Mirror for Claude is open, the
// request is shown there too, with Allow / Always allow / Deny buttons, and
// this script waits for the choice. VS Code keeps showing its own prompt at
// the same time; whichever is answered first wins. With the player closed
// this script says nothing and VS Code asks as usual.
// (AskUserQuestion is left to question_hook.js.)
const fs = require('fs');
const path = require('path');
const smart = require('./smart.js');
const phone = require('./phone.js');
const { answeredWatcher, askerWatcher } = require('./hook_wait.js');

const bridge = process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge');
const requestFile = path.join(bridge, 'permission.json');
const answerFile = path.join(bridge, 'permission_answer.json');
const aliveFile = path.join(bridge, 'player_alive.txt');
const logFile = path.join(bridge, 'log.txt');
const WAIT_MS = Number(process.env.MINI_PLAYER_WAIT_MS) || 55 * 60 * 1000;

function note(text) {
  try { fs.appendFileSync(logFile, `${new Date().toISOString()} [permission] ${text}\n`); } catch {}
}
function playerIsOpen() {
  try { return Date.now() - fs.statSync(aliveFile).mtimeMs < 15000; } catch { return false; }
}
function remove(file) { try { fs.unlinkSync(file); } catch {} }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
// The step's habit name: the tool and, for commands, the first two words ("Bash: npm test").
function habitKey(tool, input) {
  const c = input && typeof input.command === 'string' ? input.command.trim().split(/\s+/).slice(0, 2).join(' ') : '';
  return /^(Bash|PowerShell)$/.test(tool) ? (c ? `${tool}: ${c}` : '') : tool;
}
const countsFile = path.join(bridge, 'allow_counts.json');
function countAllowed(key) {
  if (!key) return;
  try { const c = readJson(countsFile) || {}; c[key] = (Number(c[key]) || 0) + 1; const keys = Object.keys(c); if (keys.length > 300) delete c[keys[0]]; fs.writeFileSync(countsFile, JSON.stringify(c)); } catch {}
}
const RING_AFTER_MS = Number(process.env.MINI_PLAYER_RING_AFTER_MS) || 2 * 60 * 1000;
// Away from the computer: the Windows player writes bridge/idle.json every few
// seconds ({ idle: seconds without keyboard or mouse, locked, time }).
function awayNow() {
  const j = readJson(path.join(bridge, 'idle.json'));
  if (!j || Date.now() - Date.parse(j.time) > 20000) return false;
  return !!j.locked || Number(j.idle) >= 120;
}
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

// What the step does, in plain words, for the box's heading line.
function plainWords(tool, input) {
  const leaf = (p) => (p ? String(p).split(/[\\/]/).pop() : 'a file');
  input = input || {};
  switch (tool) {
    case 'Bash': case 'PowerShell': return input.description || 'Run a command';
    case 'Edit': case 'MultiEdit': return `Change ${leaf(input.file_path)}`;
    case 'Write': return `Create or replace ${leaf(input.file_path)}`;
    case 'NotebookEdit': return `Change the notebook ${leaf(input.notebook_path)}`;
    case 'Read': return `Read ${leaf(input.file_path)}`;
    case 'WebFetch': return `Open the web page ${input.url || ''}`.trim();
    case 'WebSearch': return `Search the web for "${input.query || ''}"`;
    default: return tool.startsWith('mcp__') ? `Use ${tool.split('__').slice(1).join(' ')}` : `Use ${tool}`;
  }
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let call;
  try { call = JSON.parse(raw); } catch { return; }
  const tool = String((call && call.tool_name) || '');
  if (!tool || tool === 'AskUserQuestion') return;
  // With phone answers on, the request also goes to the phone, so it is
  // handled even while the player is closed.
  const ph = phone.config();
  if (!playerIsOpen() && !ph.on) { note(`player is closed: leaving ${tool} to VS Code`); return; }

  const id = `perm-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
  try { fs.mkdirSync(bridge, { recursive: true }); } catch {}
  const suggestions = Array.isArray(call.permission_suggestions) ? call.permission_suggestions : [];
  // Learns from you, on this computer only (Phase 6): how often this same safe step was
  // allowed before; from 5 times on the words suggest Always allow.
  const habit = habitKey(tool, call.tool_input);
  const safe = (() => { try { const r = smart.check(tool, call.tool_input || {}, ''); return !(r.danger && r.danger.length) && !(r.secrets && r.secrets.length); } catch { return false; } })();
  const before = habit && safe ? Number((readJson(countsFile) || {})[habit]) || 0 : 0;
  const suggest = before >= 5 && suggestions.length > 0 && safe;
  const mine = JSON.stringify({
    id, session: call.session_id || '', cwd: call.cwd || '', tool,
    input: call.tool_input || {}, words: plainWords(tool, call.tool_input) + (suggest ? `  (You allowed this ${before} times. Always allow it?)` : ''),
    allowedBefore: before,
    canAlways: suggestions.length > 0, time: new Date().toISOString(),
    // Risky steps are drawn in red by the players (see smart.js / guard_hook.js).
    ...(() => { try { const r = smart.check(tool, call.tool_input || {}, ''); return { danger: r.danger, secrets: r.secrets }; } catch { return {}; } })(),
  });
  // One request on screen at a time; another chat's request waits its turn.
  const heldId = () => { const r = readJson(requestFile); return r ? String(r.id) : (fs.existsSync(requestFile) ? '?' : null); };
  let shown = false; let touched = 0;
  const showMine = () => {
    const held = heldId();
    if (held === id) {
      if (Date.now() - touched > 5000) { touched = Date.now(); try { fs.utimesSync(requestFile, new Date(), new Date()); } catch {} }
      return;
    }
    if (held !== null) {
      let age = 0;
      try { age = Date.now() - fs.statSync(requestFile).mtimeMs; } catch {}
      if (age < 20000) return;
      note(`request ${held} was left behind by a chat that is gone; replacing it`);
    }
    fs.writeFileSync(requestFile, mine);
    touched = Date.now();
    if (!shown) note(`request ${id} (${tool}) handed to the player`);
    shown = true;
  };
  showMine();

  const reply = (decision) => process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }));
  let onPhone = null; let phoneAt = 0;
  // The tap comes in on a live connection at once; a check every 15 s (more
  // often used up ntfy.sh's free request limit and caused 429 answers)
  // covers a connection that dropped.
  let liveTap = null;
  let stopListen = () => {};
  const toPhone = async (why) => {
    try {
      const r = JSON.parse(mine);
      const risky = [...(r.danger || []), ...(r.secrets || [])];
      const choices = [{ label: 'Allow', answer: 'allow' }, ...(r.canAlways ? [{ label: 'Always allow', answer: 'always' }] : []), { label: 'Deny', answer: 'deny' }];
      onPhone = await phone.ask(ph.topic, risky.length ? `RISKY: ${r.words}` : `Allow this? ${r.words}`, `${risky.length ? `${risky.join('; ')}
` : ''}${tool}: ${String((call.tool_input && (call.tool_input.command || call.tool_input.file_path)) || '').slice(0, 400)}
${path.basename(call.cwd || '')}`, choices);
      note(`request ${id} sent to the phone${why ? ` (${why})` : ''}`);
      stopListen = phone.listen(ph.topic, onPhone, (t) => { liveTap = t; });
    } catch (e) { note(`request ${id}: phone failed (${e.message})`); }
  };
  if (ph.on) await toPhone('');
  // Adapts to you (Phase 6): with a phone topic set, a request also goes to the phone
  // when you are away from this computer (no keyboard or mouse for 2 minutes, or it
  // is locked) or when it has waited 2 minutes. With phone answers on it carries the
  // answer buttons; otherwise it is an urgent alert. Settings awayToPhone / ringAfterWait.
  let escalated = !!onPhone;
  const escalate = async () => {
    if (escalated || !ph.topic) return;
    const cfg = require('./notify.js').config();
    const waited = Date.now() - started;
    const away = awayNow();
    const why = away && cfg.awayToPhone !== false ? 'you are away from the computer' : waited >= RING_AFTER_MS && cfg.ringAfterWait !== false ? 'it has waited 2 minutes' : '';
    if (!why) return;
    escalated = true;
    if (cfg.phoneAnswers === true) return toPhone(why);
    try { const r = await require('./notify.js').notify('approval', 'Claude is waiting for your OK', `${plainWords(tool, call.tool_input)} (${why})`, { config: { ...cfg, notifyOn: ['approval'] }, project: path.basename(call.cwd || '') }); note(`request ${id}: phone alerted (${why}): ${r.sent.join(', ') || 'nothing sent'}`); } catch {}
  };
  const started = Date.now();
  let escalateAt = 0;
  const answeredElsewhere = answeredWatcher(call);
  const askerGone = askerWatcher();
  try {
    while (Date.now() - started < WAIT_MS) {
      await sleep(liveTap ? 0 : 60);
      showMine();
      if (!escalated && Date.now() - escalateAt > 2000) { escalateAt = Date.now(); await escalate(); }
      let answer = readJson(answerFile);
      if (onPhone && (liveTap || Date.now() - phoneAt > 15000)) {
        phoneAt = Date.now();
        try {
          const tapped = liveTap || await phone.check(ph.topic, onPhone);
          if (tapped) { note(`request ${id}: answered on the phone (${tapped})`); answer = { id, action: tapped, message: 'The user denied this on the phone.' }; }
        } catch {}
      }
      if (answer && String(answer.id) === id) {
        if (answer.action === 'allow') { note(`request ${id}: allowed in the player`); countAllowed(habit); reply({ behavior: 'allow' }); return; }
        if (answer.action === 'always') {
          note(`request ${id}: always allowed in the player`);
          reply(suggestions.length ? { behavior: 'allow', updatedPermissions: suggestions } : { behavior: 'allow' });
          return;
        }
        if (answer.action === 'deny') {
          const why = String(answer.message || '').trim() || 'The user denied this in Mirror for Claude.';
          note(`request ${id}: denied in the player`);
          reply({ behavior: 'deny', message: why });
          return;
        }
        note(`request ${id}: answered in VS Code (the player let it go)`);
        return;
      }
      if (!playerIsOpen() && !onPhone) { note(`request ${id}: the player was closed, leaving it to VS Code`); return; }
      if (answeredElsewhere()) { note(`request ${id}: answered in VS Code (Claude's record has the result)`); return; }
      if (askerGone()) { note(`request ${id}: the chat that asked has ended; stopped waiting`); return; }
    }
    note(`request ${id}: no answer in time, leaving it to VS Code`);
  } finally {
    stopListen();
    if (heldId() === id) remove(requestFile);
    const a = readJson(answerFile);
    if (a && String(a.id) === id) remove(answerFile);
  }
}

main().catch((error) => note(`failed: ${error && error.message}`));
