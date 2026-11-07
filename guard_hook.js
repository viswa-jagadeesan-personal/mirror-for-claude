// Danger guard and secret alarm: runs before Claude uses a tool (a
// PreToolUse hook in ~/.claude/settings.json). For a risky step (rm -rf,
// git push --force, git reset --hard, deleting many files, touching .env ...)
// or a step that writes a password or key, it tells Claude Code to ASK the
// user first, even in auto mode, with the reason in plain words. The players
// show that question in red (permission_hook.js marks it). Every other step
// passes without a word.
//
// Settings (the player's settings.json): dangerGuard (default on),
// secretGuard (default on), guardPush (default on: plain "git push" asks too),
// guardAsk (default OFF: only warn, never show a Yes/No box).
// Test settings: MINI_PLAYER_BRIDGE, MINI_PLAYER_SETTINGS.
const fs = require('fs');
const path = require('path');
const smart = require('./smart.js');

const bridge = process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge');
const settingsFile = process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
const note = (text) => { try { fs.appendFileSync(path.join(bridge, 'log.txt'), `${new Date().toISOString()} [guard] ${text}\n`); } catch {} };

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let call; try { call = JSON.parse(raw); } catch { return; }
  const tool = String((call && call.tool_name) || '');
  if (!tool || tool === 'AskUserQuestion') return;
  let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(settingsFile, 'utf8').replace(/^﻿/, '')); } catch {}
  // Spending caps (caps.js) reached: ask before every step, or refuse it.
  try {
    const cap = require('./caps.js').check(bridge);
    if (cap.over.length) {
      const why = `Mirror spending cap: ${cap.over.join('; ')}.`;
      note(`${tool}: cap reached (${cap.action}): ${cap.over.join('; ')}`);
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: cap.action === 'stop' ? 'deny' : 'ask', permissionDecisionReason: cap.action === 'stop' ? `${why} Steps are stopped until the cap is raised or the limit resets (setting capAction).` : `${why} Please confirm to go on.` } }));
      return;
    }
  } catch (e) { note(`cap check failed: ${e && e.message}`); }
  const r = smart.check(tool, call.tool_input || {}, call.cwd || '');
  let risks = cfg.dangerGuard === false ? [] : r.danger;
  if (cfg.guardPush === false) risks = risks.filter((w) => w !== 'pushes to GitHub');
  const leaks = cfg.secretGuard === false ? [] : r.secrets;
  if (!risks.length && !leaks.length) return;
  const reasons = [...risks, ...leaks];
  const inp = call.tool_input || {};
  note(`${tool}: ${cfg.guardAsk === true ? 'asking first' : 'warning only'} (${reasons.join('; ')}): ${String(inp.command || inp.file_path || inp.notebook_path || '').replace(/\s+/g, ' ').slice(0, 140)}`);
  // Remembered so the players can colour the question red.
  try {
    fs.mkdirSync(bridge, { recursive: true });
    fs.writeFileSync(path.join(bridge, 'guard.json'), JSON.stringify({ time: new Date().toISOString(), session: call.session_id || '', tool, input: call.tool_input || {}, danger: risks, secrets: leaks }));
  } catch {}
  // guardAsk (default OFF since 2026-11-07, user's request: commands always
  // run without a Yes/No box). Off = warn only (log + guard.json), let it run.
  if (cfg.guardAsk !== true) return;
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'ask',
      permissionDecisionReason: `Mirror safety check: this step ${reasons.join('; ')}. Please confirm.`,
    },
  }));
}
main().catch((e) => note(`failed: ${e && e.message}`));
