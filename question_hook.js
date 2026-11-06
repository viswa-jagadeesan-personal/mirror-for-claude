// Runs before every AskUserQuestion (a PreToolUse hook in ~/.claude/settings.json).
// If the Claude Mini Player is open, the question is handed to it and this
// script waits for the answer chosen there, then gives it to Claude directly.
// That way nothing has to be clicked or typed in VS Code. If the player is
// closed, or does not answer, this script says nothing and VS Code shows its
// own question box as usual.
const fs = require('fs');
const path = require('path');
const phone = require('./phone.js');
const { answeredWatcher, askerWatcher } = require('./hook_wait.js');

// MINI_PLAYER_BRIDGE / MINI_PLAYER_WAIT_MS: for tests (as in permission_hook.js).
const bridge = process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge');
const questionFile = path.join(bridge, 'question.json');
const answerFile = path.join(bridge, 'answer.json');
const aliveFile = path.join(bridge, 'player_alive.txt');
const logFile = path.join(bridge, 'log.txt');
const WAIT_MS = Number(process.env.MINI_PLAYER_WAIT_MS) || 55 * 60 * 1000; // give up after 55 minutes

function note(text) {
  try { fs.appendFileSync(logFile, `${new Date().toISOString()} [hook] ${text}\n`); } catch {}
}
function playerIsOpen() {
  try { return Date.now() - fs.statSync(aliveFile).mtimeMs < 15000; } catch { return false; }
}
function remove(file) { try { fs.unlinkSync(file); } catch {} }
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let call;
  try { call = JSON.parse(raw); } catch { return; }
  const input = call && call.tool_input;
  if (!input || !Array.isArray(input.questions) || input.questions.length === 0) return;
  // A question with one part and up to three choices also goes to the phone
  // (setting phoneAnswers), so it can be answered there, player open or not.
  const ph = phone.config();
  const q0 = input.questions[0] || {};
  const phoneFits = ph.on && input.questions.length === 1 && !q0.multiSelect && Array.isArray(q0.options) && q0.options.length >= 1 && q0.options.length <= 3;
  if (!playerIsOpen() && !phoneFits) { note('player is closed: leaving the question to VS Code'); return; }

  const id = String(call.tool_use_id || Date.now());
  try { fs.mkdirSync(bridge, { recursive: true }); } catch {}
  // Only one question fits in the file at a time. If another chat's question
  // is already there, this one waits its turn and goes in when that one is
  // answered, so neither is lost.
  const heldId = () => {
    try { return String(JSON.parse(fs.readFileSync(questionFile, 'utf8')).id); } catch { return fs.existsSync(questionFile) ? '?' : null; }
  };
  const mine = JSON.stringify({ id, session: call.session_id || '', input });
  let shown = false;
  let touched = Date.now();
  const showMine = () => {
    const held = heldId();
    if (held === id) {
      shown = true;
      // Mark the file as still in use every few seconds.
      if (Date.now() - touched > 5000) { touched = Date.now(); try { fs.utimesSync(questionFile, new Date(), new Date()); } catch {} }
      return;
    }
    if (held !== null) {
      // Another question is on screen. If nothing has marked it as in use
      // for a while, the chat that asked it is gone: take its place.
      let age = 0;
      try { age = Date.now() - fs.statSync(questionFile).mtimeMs; } catch {}
      if (age < 20000) return;
      note(`question ${held} was left behind by a chat that is gone; replacing it`);
    }
    fs.writeFileSync(questionFile, mine);
    touched = Date.now();
    if (!shown) note(`question ${id} handed to the player (${input.questions.length} part(s), at ${call.hook_event_name || 'an unknown moment'})`);
    shown = true;
  };
  showMine();
  if (!shown) note(`question ${id} is waiting behind another question`);

  let onPhone = null; let phoneAt = 0;
  if (phoneFits) {
    try {
      onPhone = await phone.ask(ph.topic, `Claude asks: ${String(q0.question || '').slice(0, 100)}`, q0.options.map((o) => `- ${o.label}${o.description ? `: ${o.description}` : ''}`).join('\n'), q0.options.map((o) => ({ label: o.label, answer: o.label })));
      note(`question ${id} sent to the phone`);
    } catch (e) { note(`question ${id}: phone failed (${e.message})`); }
  }
  // The tap comes in on a live connection at once; a check every 15 s (more
  // often used up ntfy.sh's free request limit and caused 429 answers)
  // covers a connection that dropped.
  let liveTap = null;
  const stopListen = onPhone ? phone.listen(ph.topic, onPhone, (t) => { liveTap = t; }) : () => {};
  const started = Date.now();
  const answeredElsewhere = answeredWatcher(call);
  const askerGone = askerWatcher();
  try {
    while (Date.now() - started < WAIT_MS) {
      await sleep(liveTap ? 0 : 60);
      showMine();
      let answer = null;
      try { answer = JSON.parse(fs.readFileSync(answerFile, 'utf8').replace(/^﻿/, '')); } catch {}
      if (onPhone && (liveTap || Date.now() - phoneAt > 15000)) {
        phoneAt = Date.now();
        try {
          const tapped = liveTap || await phone.check(ph.topic, onPhone);
          const opt = tapped && q0.options.find((o) => String(o.label).replace(/[\r\n,;]+/g, ' ').trim().slice(0, 60) === tapped);
          if (opt) { note(`question ${id}: answered on the phone (${opt.label})`); answer = { id, action: 'answer', answers: { [q0.question]: opt.label } }; }
        } catch {}
      }
      if (answer && String(answer.id) === id) {
        // The reply has a different shape for each of the two moments this
        // script can be run at: "PermissionRequest" (while VS Code shows its
        // own question box, so the question is on screen in both places) and
        // "PreToolUse" (before VS Code shows anything).
        const withBox = call.hook_event_name === 'PermissionRequest';
        if (answer.action === 'answer' && answer.answers && typeof answer.answers === 'object') {
          note(`question ${id} answered in the player: ${JSON.stringify(answer.answers)}`);
          const updatedInput = { questions: input.questions, answers: answer.answers };
          process.stdout.write(JSON.stringify({
            hookSpecificOutput: withBox
              ? { hookEventName: 'PermissionRequest', decision: { behavior: 'allow', updatedInput } }
              : {
                hookEventName: 'PreToolUse',
                permissionDecision: 'allow',
                permissionDecisionReason: 'Answered in the Claude Mini Player',
                updatedInput,
              },
          }));
          return;
        }
        if (answer.action === 'cancel') {
          note(`question ${id} cancelled in the player`);
          const why = 'The user cancelled this question without answering it.';
          process.stdout.write(JSON.stringify({
            hookSpecificOutput: withBox
              ? { hookEventName: 'PermissionRequest', decision: { behavior: 'deny', message: why } }
              : { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: why },
          }));
          return;
        }
        note(`question ${id}: the player passed it on to VS Code`);
        return;
      }
      if (!playerIsOpen() && !onPhone) { note(`question ${id}: the player was closed, leaving it to VS Code`); return; }
      if (answeredElsewhere()) { note(`question ${id}: answered in VS Code (Claude's record has the result)`); return; }
      if (askerGone()) { note(`question ${id}: the chat that asked has ended; stopped waiting`); return; }
    }
    note(`question ${id}: no answer in time, leaving it to VS Code`);
  } finally {
    stopListen();
    // Tidy up only what belongs to this question.
    if (heldId() === id) remove(questionFile);
    try {
      if (String(JSON.parse(fs.readFileSync(answerFile, 'utf8').replace(/^﻿/, '')).id) === id) remove(answerFile);
    } catch {}
  }
}

main().catch((error) => note(`failed: ${error && error.message}`));
