// Claude Mini Player add-on for VS Code.
//
// 1. Adds a "Mini Player" button to the right corner of the status bar.
// 2. Delivers messages typed in the mini player to Claude's message box:
//    the player leaves a request file, this add-on puts the cursor in
//    Claude's box and pastes the text there, then tells the player it is
//    done so the player can press Enter.
const vscode = require('vscode');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const playerDir = path.join(os.homedir(), '.claude', 'mini_player');
const bridgeDir = path.join(playerDir, 'bridge');
const requestFile = path.join(bridgeDir, 'request.json');
const ackFile = path.join(bridgeDir, 'ack.json');

// A short diary of what the add-on did, to find the cause if a message
// does not arrive.
const logFile = path.join(bridgeDir, 'log.txt');
function log(text) {
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 200000) fs.unlinkSync(logFile);
    fs.appendFileSync(logFile, `${new Date().toISOString()} [${process.pid}] ${text}\n`);
  } catch {
    // not important
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function deliver(request) {
  // Put the cursor in Claude's message box (opens Claude if it is closed).
  log(`request ${request.id}: focusing Claude's box (window focused: ${vscode.window.state.focused})`);
  const began = Date.now();
  // The clipboard is read while the box takes the focus, not after.
  const reading = request.text ? vscode.env.clipboard.readText() : null;
  await vscode.commands.executeCommand('claude-vscode.focus');
  const focused = Date.now();
  await sleep(request.focusDelayMs || 500);
  // A request without text only wants the cursor in Claude's box.
  if (!request.text) {
    log(`request ${request.id}: focus only`);
    return;
  }
  log(`request ${request.id}: pasting ${request.text.length} characters`);

  // Paste the text through the clipboard, then give the clipboard back.
  // Anything already sitting in Claude's box is selected first, so the paste
  // replaces it; otherwise old text would be glued onto the front of the
  // new message.
  const previous = await reading;
  await vscode.env.clipboard.writeText(request.text);
  const copied = Date.now();
  await sleep(5);
  try {
    await vscode.commands.executeCommand('editor.action.selectAll');
    await sleep(10);
  } catch (error) {
    log(`request ${request.id}: select all failed (${error && error.message ? error.message : error})`);
  }
  await vscode.commands.executeCommand('editor.action.clipboardPasteAction');
  const pasted = Date.now();
  // This wait is what keeps Enter from arriving before the text. The
  // player says how long (60 ms unless it asks otherwise).
  await sleep(request.pasteDelayMs || 60);
  log(`request ${request.id}: times in ms: focus command ${focused - began}, to clipboard ${copied - focused}, to pasted ${pasted - copied}, total ${Date.now() - began}`);
  // The clipboard is given back a moment later, so the player does not have
  // to wait for it before pressing Enter.
  setTimeout(() => {
    vscode.env.clipboard.writeText(previous).then(undefined, () => {});
  }, 250);
}

let busy = false;
async function checkForRequest() {
  if (busy || !fs.existsSync(requestFile)) return;
  let age = 0;
  try {
    age = Date.now() - fs.statSync(requestFile).mtimeMs;
  } catch {
    return;
  }
  // The focused VS Code window answers. If no window is focused after a
  // moment, any window may answer, so the message is not lost.
  if (!vscode.window.state.focused && age < 2500) return;

  // Take the request by renaming it; only one window can win this.
  const taken = path.join(bridgeDir, `request.${process.pid}.taken`);
  try {
    fs.renameSync(requestFile, taken);
  } catch {
    return;
  }

  busy = true;
  let id = '';
  try {
    const request = JSON.parse(fs.readFileSync(taken, 'utf8').replace(/^﻿/, ''));
    id = request.id;
    await deliver(request);
    fs.writeFileSync(ackFile, JSON.stringify({ id, ok: true }));
    log(`request ${id}: done`);
  } catch (error) {
    log(`request ${id}: FAILED ${error && error.stack ? error.stack : error}`);
    fs.writeFileSync(ackFile, JSON.stringify({ id, ok: false, error: String(error && error.message ? error.message : error) }));
  } finally {
    try {
      fs.unlinkSync(taken);
    } catch {
      // already gone
    }
    busy = false;
  }
}

// The player rewrites this file about once a second while it is open.
const playerAliveFile = path.join(bridgeDir, 'player_alive.txt');
function playerIsOpen() {
  try {
    // (It rewrites the file every 3 seconds or so; 10 leaves room for a
    // busy laptop.)
    return Date.now() - fs.statSync(playerAliveFile).mtimeMs < 10000;
  } catch {
    return false;
  }
}

let lastStart = 0;

function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('claudeMiniPlayer.open', () => {
      // An open player watches for this file several times a second and
      // comes forward when it appears. No other program is started, so one
      // click shows it at once.
      try {
        fs.writeFileSync(path.join(playerDir, 'show.signal'), 'show');
      } catch (error) {
        log(`open: could not leave the show signal (${error && error.message ? error.message : error})`);
      }
      const open = playerIsOpen();
      log(`open: button clicked, show signal left, player running: ${open}`);
      if (open) return;
      // A second click while it is still starting must not start another.
      if (Date.now() - lastStart < 15000) return;
      lastStart = Date.now();

      // The player is closed: the start script opens it through Windows
      // itself, so it stays open when VS Code closes. It finds the signal
      // as it starts. (Nothing is passed in and the input is closed; left
      // open, the script used to wait on it for ever.)
      try {
        const child = spawn(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', path.join(playerDir, 'start.ps1'), '-Show'],
          // Not "detached": on Windows that gives the script a PowerShell
          // window of its own, in plain view.
          { stdio: 'ignore', windowsHide: true },
        );
        child.on('error', (error) => {
          vscode.window.showErrorMessage(`Could not open the Claude Mini Player: ${error.message}`);
        });
        child.unref();
        log('open: the player was closed, started it');
      } catch (error) {
        vscode.window.showErrorMessage(`Could not open the Claude Mini Player: ${error && error.message ? error.message : error}`);
      }
    }),
  );

  // On the right side, a lower number sits further right. This puts the
  // button in the right corner of the status bar.
  const button = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, -100000);
  button.text = '$(play-circle) Mini Player';
  button.tooltip = 'Open the Claude Mini Player';
  button.command = 'claudeMiniPlayer.open';
  button.show();
  context.subscriptions.push(button);

  // (The "Float Claude" button was removed on 2026-10-12 at the user's
  // request.)

  // Message bridge: look for a request from the player a few times a second.
  fs.mkdirSync(bridgeDir, { recursive: true });
  log(`add-on ${context.extension.packageJSON.version} started`);
  const timer = setInterval(() => {
    checkForRequest().catch(() => {});
  }, 25);
  // React the moment the player leaves a request, without waiting for the
  // next regular check.
  try {
    const watcher = fs.watch(bridgeDir, () => {
      checkForRequest().catch(() => {});
    });
    context.subscriptions.push({ dispose: () => watcher.close() });
  } catch {
    // the regular check still works
  }
  context.subscriptions.push({ dispose: () => clearInterval(timer) });

  // Lets the player know this add-on (and which version) is running.
  const aliveFile = path.join(bridgeDir, `alive.${process.pid}.json`);
  const beat = () => {
    try {
      fs.writeFileSync(aliveFile, JSON.stringify({ version: context.extension.packageJSON.version, time: Date.now() }));
    } catch {
      // not important
    }
  };
  beat();
  const heartbeat = setInterval(beat, 2000);
  context.subscriptions.push({
    dispose: () => {
      clearInterval(heartbeat);
      try {
        fs.unlinkSync(aliveFile);
      } catch {
        // already gone
      }
    },
  });
}

function deactivate() {}

module.exports = { activate, deactivate };
