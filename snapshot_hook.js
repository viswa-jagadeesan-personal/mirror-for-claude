// Undo snapshots: runs when the user sends Claude a message (a
// UserPromptSubmit hook in ~/.claude/settings.json). In a git project it
// saves every file that is not ignored, so the player's Undo button can put
// them back as they were before the task. The saving runs in a separate
// process, so the message is not held up, and this hook prints nothing
// (anything printed here would be added to Claude's prompt).
//
// Setting (the player's settings.json): undoSnapshots (default on).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const settingsFile = process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let call; try { call = JSON.parse(raw); } catch { return; }
  let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(settingsFile, 'utf8').replace(/^﻿/, '')); } catch {}
  if (cfg.undoSnapshots === false) return;
  const cwd = String(call.cwd || '');
  if (!cwd || !fs.existsSync(cwd)) return;
  const label = String(call.prompt || '').replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  const child = spawn(process.execPath, [path.join(__dirname, 'smart.js'), 'snapshot', cwd, String(call.session_id || ''), label || 'before a task'],
    { detached: true, stdio: 'ignore', windowsHide: true, env: process.env });
  child.on('error', () => {}); child.unref();
}
main().catch(() => {});
