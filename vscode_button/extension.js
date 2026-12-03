// Mirror for Claude add-on for VS Code (and Cursor, Windsurf, VSCodium...).
//
// 1. Adds a "Mirror for Claude" button to the right corner of the status bar.
//    It opens the player that suits this computer (setting
//    claudeMiniPlayer.player): the Windows window player, the window player
//    for any system (mirror_web.js), or the terminal player in VS Code's own
//    terminal.
// 2. Delivers messages typed in a player to Claude's message box: the player
//    leaves a request file, this add-on puts the cursor in Claude's box and
//    pastes the text there, then tells the player it is done. The Windows
//    player presses Enter itself; for the other players ("submit") this
//    add-on brings its window forward and presses Enter.
const vscode = require('vscode');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Where the player lives: the installer (install.js) leaves a note with the
// folder; a setting can override it; the old fixed place is the last guess.
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
function readNote() {
  try { return JSON.parse(fs.readFileSync(path.join(configDir, 'mirror-for-claude.json'), 'utf8').replace(/^﻿/, '')); } catch { return {}; }
}
function settings() { return vscode.workspace.getConfiguration('claudeMiniPlayer'); }
function findPlayerDir() {
  const fromSetting = String(settings().get('folder') || '').trim();
  if (fromSetting) return fromSetting;
  const note = readNote();
  if (note.folder && fs.existsSync(note.folder)) return note.folder;
  return path.join(configDir, 'mini_player');
}
let playerDir = findPlayerDir();
let bridgeDir = path.join(playerDir, 'bridge');
// Is the player really in that folder? (Only the folder is not enough: an empty
// guess folder made the first click start nothing, with no word why.)
const playerReady = (dir = playerDir) => fs.existsSync(path.join(dir, 'mirror_web.js'));
let restartBridge = null;
const requestFile = () => path.join(bridgeDir, 'request.json');
const ackFile = () => path.join(bridgeDir, 'ack.json');

// A short diary of what the add-on did, to find the cause if a message
// does not arrive.
function log(text) {
  try {
    const logFile = path.join(bridgeDir, 'log.txt');
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 200000) fs.unlinkSync(logFile);
    fs.appendFileSync(logFile, `${new Date().toISOString()} [${process.pid}] ${text}\n`);
  } catch {
    // not important
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
const errText = (error) => (error && error.message ? error.message : String(error));

// ---------------------------------------------------------------- keys, per system
// Runs a small program and gives back what it printed (never throws).
function run(file, args, timeout) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeout || 8000, windowsHide: true }, (error, stdout, stderr) => {
      resolve({ ok: !error, out: String(stdout || '').trim(), err: String(stderr || (error && error.message) || '').trim() });
    });
  });
}
// The program VS Code runs as (Code, Code - Insiders, Cursor...), to find its windows.
function appName() {
  const exe = path.basename(process.execPath).replace(/\.exe$/i, '');
  return vscode.env.appName && process.platform === 'darwin' ? vscode.env.appName : exe;
}
// Windows: one hidden helper (keys_windows.ps1 -Serve) kept running, so a key
// press costs a few ms instead of starting PowerShell (0.46 to 0.84 s each).
// It is started ahead of time; if it is gone, the old way is used once and it
// is started again.
const keyHelper = { child: null, ready: false, waiting: [], buf: '' };
function startKeyHelper() {
  if (process.platform !== 'win32' || keyHelper.child) return;
  let child;
  try {
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'keys_windows.ps1'), '-Serve'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
  } catch { return; }
  keyHelper.child = child; keyHelper.ready = false; keyHelper.buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    keyHelper.buf += d;
    let i;
    while ((i = keyHelper.buf.indexOf('\n')) >= 0) {
      const line = keyHelper.buf.slice(0, i).trim(); keyHelper.buf = keyHelper.buf.slice(i + 1);
      if (line === 'ready') { keyHelper.ready = true; continue; }
      const w = keyHelper.waiting.shift(); if (w) w(line);
    }
  });
  const gone = () => { if (keyHelper.child !== child) return; keyHelper.child = null; keyHelper.ready = false; for (const w of keyHelper.waiting.splice(0)) w(null); };
  child.on('exit', gone); child.on('error', gone);
  child.stdin.on('error', () => {});
  // Never keeps VS Code's add-on host (or a test) alive by itself.
  try { child.unref(); child.stdin.unref(); child.stdout.unref(); } catch {}
}
function stopKeyHelper() { const c = keyHelper.child; keyHelper.child = null; if (c) { try { c.stdin.end(); c.kill(); } catch {} } }
async function keyOrder(order, fallbackArgs) {
  if (keyHelper.child && keyHelper.ready) {
    const reply = await Promise.race([
      new Promise((resolve) => { keyHelper.waiting.push(resolve); keyHelper.child.stdin.write(order + '\n'); }),
      sleep(3000).then(() => null),
    ]);
    if (reply !== null) return { ok: reply !== 'not found' && reply !== 'unknown', out: reply + ' (helper)', err: reply };
    stopKeyHelper();
  }
  startKeyHelper();   // for the next message
  return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'keys_windows.ps1'), ...fallbackArgs]);
}
// Bring this VS Code window to the front (its title holds the workspace name).
async function raiseWindow() {
  const title = vscode.workspace.name || '';
  if (process.platform === 'win32') {
    const part = (title || appName()).replace(/[\t\r\n]/g, ' ');
    return keyOrder(`raise\t${part}\t${appName()}`, ['-Raise', part, '-Exe', appName()]);
  }
  if (process.platform === 'darwin') {
    const app = vscode.env.appName || 'Visual Studio Code';
    const q = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const script = [`tell application "${q(app)}" to activate`];
    if (title) script.push(`tell application "System Events" to tell (first process whose frontmost is true) to try`, `perform action "AXRaise" of (first window whose name contains "${q(title)}")`, 'end try');
    return run('osascript', script.flatMap((l) => ['-e', l]));
  }
  return run('xdotool', ['search', '--onlyvisible', '--name', title ? `${title}.*${vscode.env.appName || 'Visual Studio Code'}` : (vscode.env.appName || 'Visual Studio Code'), 'windowactivate', '--sync']);
}
// Escape (stop Claude) or Shift+Tab (next mode) in the window in front.
async function pressKey(name) {
  if (name !== 'escape' && name !== 'shift+tab') return { ok: false, err: `unknown key ${name}` };
  if (process.platform === 'win32') return keyOrder(`key\t${name}`, ['-Key', name]);
  if (process.platform === 'darwin') return run('osascript', ['-e', name === 'escape' ? 'tell application "System Events" to key code 53' : 'tell application "System Events" to key code 48 using shift down']);
  return run('xdotool', ['key', name === 'escape' ? 'Escape' : 'shift+Tab']);
}
async function pressEnter() {
  if (process.platform === 'win32') return keyOrder('enter', ['-Enter']);
  if (process.platform === 'darwin') return run('osascript', ['-e', 'tell application "System Events" to key code 36']);
  return run('xdotool', ['key', 'Return']);
}

// Has a chat record been made since `since`? Claude makes it when a chat's first message is sent.
// Only project folders changed since then are looked into (a new file changes its folder's time).
function newRecord(since) {
  const root = path.join(configDir, 'projects');
  try {
    for (const d of fs.readdirSync(root, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const dir = path.join(root, d.name);
      if (fs.statSync(dir).mtimeMs < since - 1000) continue;
      for (const f of fs.readdirSync(dir)) if (f.endsWith('.jsonl')) { const st = fs.statSync(path.join(dir, f)); if ((st.birthtimeMs || st.ctimeMs) >= since - 1000) return true; }
    }
  } catch {}
  return false;
}

// ---------------------------------------------------------------- delivering a message
async function deliver(request, tools) {
  const t = { raiseWindow, pressEnter, pressKey, ...(tools || {}) };
  const began = Date.now();
  // A message from a player in its own window: that window is in front, so
  // this VS Code window is brought forward first (paste needs the focus).
  if ((request.submit || request.key || request.newChat || request.openSession) && !vscode.window.state.focused) {
    const r = await t.raiseWindow();
    log(`request ${request.id}: window brought forward: ${r.ok ? r.out : `no (${r.err})`}`);
    await sleep(80);
  }
  // "+ New chat" (every player's top bar): Claude's own "Open in New Tab": a fresh chat in a new
  // tab of this project's window; the chat already open (maybe still working) is not touched.
  // With text (the browser / phone player's first message of a new chat, 2026-11-15): the new tab
  // opens with that text already in its box (Claude's own starting prompt), then Enter sends it.
  // The new tab's box needs a moment to load, so the add-on watches Claude's projects folder for
  // the new chat's record and presses Enter again (at most 3 more times) until it appears.
  // A forked chat (the players' "Fork session from here", 2026-12-04): the player wrote its
  // record as Claude Code does; Claude's own "Open in New Tab" opens that chat id, with the
  // message you forked from back in its box (not sent), as VS Code's fork does.
  if (request.openSession) {
    const sid = String(request.openSession);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(sid)) throw new Error('Unknown chat id.');
    await vscode.commands.executeCommand('claude-vscode.editor.open', sid, request.text ? String(request.text) : undefined);
    log(`request ${request.id}: chat ${sid} opened in a new tab (${Date.now() - began} ms)`);
    return;
  }
  // A new chat with words in its box but not sent (forking the chat's first message).
  if (request.newChat && request.text && request.draft) {
    await vscode.commands.executeCommand('claude-vscode.editor.open', undefined, String(request.text));
    log(`request ${request.id}: new chat tab opened with words in its box, not sent (${Date.now() - began} ms)`);
    return;
  }
  if (request.newChat && request.text) {
    const since = Date.now();
    await vscode.commands.executeCommand('claude-vscode.editor.open', undefined, String(request.text));
    log(`request ${request.id}: new chat tab opened with the first message in its box (${Date.now() - began} ms)`);
    const born = (t.newRecord || newRecord);
    await sleep(request.loadDelayMs || 700);
    for (let i = 0; i < 4; i++) {
      const r = await t.pressEnter();
      log(`request ${request.id}: Enter pressed in the new chat (try ${i + 1}): ${r.ok ? 'yes' : `no (${r.err})`}`);
      const end = Date.now() + (i ? 1500 : 1200);
      while (Date.now() < end) { if (born(since, request.cwd)) { log(`request ${request.id}: the new chat started (${Date.now() - began} ms)`); return; } await sleep(60); }
    }
    throw new Error('The new chat opened in VS Code with your message in its box, but it was not sent. Press Enter in VS Code.');
  }
  if (request.newChat) {
    await vscode.commands.executeCommand('claude-vscode.editor.open');
    log(`request ${request.id}: new chat opened in a new tab (${Date.now() - began} ms)`);
    return;
  }
  // Put the cursor in Claude's message box (opens Claude if it is closed).
  log(`request ${request.id}: focusing Claude's box (window focused: ${vscode.window.state.focused})`);
  // The clipboard is read while the box takes the focus, not after.
  const reading = request.text ? vscode.env.clipboard.readText() : null;
  await vscode.commands.executeCommand('claude-vscode.focus');
  const focused = Date.now();
  await sleep(request.focusDelayMs || 500);
  // A request without text only wants the cursor in Claude's box.
  if (!request.text) {
    // A key from the browser / phone player: Stop (Escape) or the next mode (Shift+Tab).
    if (request.key) {
      const r = await t.pressKey(String(request.key));
      log(`request ${request.id}: key ${request.key} pressed by the add-on: ${r.ok ? 'yes' : `no (${r.err})`}`);
      if (!r.ok) throw new Error(`The key could not be pressed (${r.err}).`);
      return;
    }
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
    log(`request ${request.id}: select all failed (${errText(error)})`);
  }
  await vscode.commands.executeCommand('editor.action.clipboardPasteAction');
  const pasted = Date.now();
  // This wait is what keeps Enter from arriving before the text. The
  // player says how long (60 ms unless it asks otherwise).
  await sleep(request.pasteDelayMs || 60);
  if (request.submit) {
    const r = await t.pressEnter();
    log(`request ${request.id}: Enter pressed by the add-on: ${r.ok ? 'yes' : `no (${r.err})`}`);
    if (!r.ok) throw new Error(`The text is in Claude's box, but Enter could not be pressed (${r.err}). Press Enter in VS Code.`);
  }
  log(`request ${request.id}: times in ms: focus command ${focused - began}, to clipboard ${copied - focused}, to pasted ${pasted - copied}, total ${Date.now() - began}`);
  // The clipboard is given back a moment later, so the player does not have
  // to wait for it before pressing Enter.
  setTimeout(() => {
    vscode.env.clipboard.writeText(previous).then(undefined, () => {});
  }, 250);
}

// Is this chat's folder open in this window? Such a window answers at once,
// focused or not.
function ownsFolder(cwd) {
  if (!cwd) return false;
  // Real paths: a folder opened through a junction or link (the Desktop shortcut folder)
  // is the same folder as the chat's own (2026-11-12: compared as text they differed, and the
  // message went to another project's window).
  const norm = (p) => { let s = path.resolve(String(p)); try { s = fs.realpathSync.native(s); } catch {} s = s.replace(/[\\/]+$/, ''); if (process.platform !== 'linux') s = s.toLowerCase(); return s; };
  const want = norm(cwd);
  return (vscode.workspace.workspaceFolders || []).some((f) => {
    if (f.uri.scheme !== 'file') return false;
    const mine = norm(f.uri.fsPath);
    return want === mine || want.startsWith(mine + path.sep);
  });
}

let busy = false;
async function checkForRequest() {
  if (busy || !fs.existsSync(requestFile())) return;
  let age = 0;
  let mirror = {};
  try {
    age = Date.now() - fs.statSync(requestFile()).mtimeMs;
    mirror = JSON.parse(fs.readFileSync(requestFile(), 'utf8').replace(/^﻿/, ''));
  } catch {
    // half written: next round
    if (age < 1000) return;
  }
  // A request naming the chat's folder goes ONLY to a window that has it open: typing it
  // into another project's chat is worse than not sending (2026-11-12: a test message
  // landed in another project's chat). If no window has it after a moment, one window
  // answers with a plain error and types nothing. Without a folder (the Windows player):
  // the focused window, else any window after a moment, so the message is not lost.
  const mine = ownsFolder(mirror.cwd);
  const wrongWindow = !!mirror.cwd && !mine;
  if (wrongWindow && age < 2500) return;
  if (!mirror.cwd && !vscode.window.state.focused && age < 2500) return;

  // Take the request by renaming it; only one window can win this.
  const taken = path.join(bridgeDir, `request.${process.pid}.taken`);
  try {
    fs.renameSync(requestFile(), taken);
  } catch {
    return;
  }

  busy = true;
  let id = '';
  try {
    const request = JSON.parse(fs.readFileSync(taken, 'utf8').replace(/^﻿/, ''));
    id = request.id;
    if (wrongWindow) {
      log(`request ${id}: no VS Code window has ${request.cwd} open; nothing typed`);
      fs.writeFileSync(ackFile(), JSON.stringify({ id, ok: false, error: `No VS Code window has this chat's folder open (${request.cwd}). Open that folder in VS Code and send again.` }));
      return;
    }
    await deliver(request);
    fs.writeFileSync(ackFile(), JSON.stringify({ id, ok: true }));
    log(`request ${id}: done`);
  } catch (error) {
    log(`request ${id}: FAILED ${error && error.stack ? error.stack : error}`);
    fs.writeFileSync(ackFile(), JSON.stringify({ id, ok: false, error: errText(error) }));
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
function playerIsOpen() {
  try {
    return Date.now() - fs.statSync(path.join(bridgeDir, 'player_alive.txt')).mtimeMs < 10000;
  } catch {
    return false;
  }
}

// The Windows window player itself (2026-11-15): player_alive.txt is also written by the
// browser and terminal players, and the button took one of them for the window (15 clicks,
// nothing opened). window_alive.txt is written only by the window, every second, with its
// process number; an older window player (before a restart) writes a bare number to
// player_alive.txt, which is accepted too. The process must really be running.
function pidRunning(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }
function windowPlayerIsOpen() {
  for (const [name, maxAge] of [['window_alive.txt', 4000], ['player_alive.txt', 4000]]) {
    try {
      const file = path.join(bridgeDir, name);
      if (Date.now() - fs.statSync(file).mtimeMs > maxAge) continue;
      const text = fs.readFileSync(file, 'utf8').trim();
      if (/^d+$/.test(text) && pidRunning(Number(text))) return true;
    } catch {}
  }
  return false;
}

// While a closed window player starts (a few seconds on a busy laptop), the button
// spins at once, so a click never looks ignored, and more clicks start nothing.
let statusButton = null, starting = null;
function showStarting(child) {
  if (starting) clearInterval(starting.timer);
  const t0 = Date.now();
  if (statusButton) { statusButton.text = '$(loading~spin) Mirror'; statusButton.tooltip = 'Mirror for Claude is starting...'; }
  const done = (why) => {
    if (!starting) return; clearInterval(starting.timer); starting = null;
    if (statusButton) { statusButton.text = '$(mirror) Mirror'; statusButton.tooltip = buttonTooltip(); }
    log(`open: ${why} ${Date.now() - t0} ms after the click`);
  };
  starting = { t0, child, exited: false, timer: setInterval(() => {
    if (windowPlayerIsOpen()) return done('window player running');
    if (Date.now() - t0 > 45000) return done('gave up waiting for the window player');
  }, 100) };
  child.on('exit', () => { if (starting) starting.exited = true; });
}

// Which player the button opens.
function chosenPlayer() {
  const choice = String(settings().get('player') || 'auto');
  if (choice !== 'auto') return choice;
  return process.platform === 'win32' && fs.existsSync(path.join(playerDir, 'start.ps1')) ? 'window' : 'web';
}
function nodePath() {
  const note = readNote();
  return note.node && fs.existsSync(note.node) ? note.node : 'node';
}
// Node.js there? Asked only on a click (~50-150 ms). Says so with a download button if not.
function nodeMissing() {
  const r = require('child_process').spawnSync(nodePath(), ['-v'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
  if (!r.error && r.status === 0) return false;
  vscode.window.showErrorMessage('Mirror for Claude needs Node.js 18 or newer (free). Install it, restart VS Code, then click Mirror again.', 'Download Node.js')
    .then((pick) => { if (pick) vscode.env.openExternal(vscode.Uri.parse('https://nodejs.org/en/download')); });
  return true;
}
// A terminal that runs Node itself, with no shell in between: typed into PowerShell
// (VS Code's usual terminal on Windows) `"node" setup.js` is a syntax error.
function nodeTerminal(name, script) {
  if (nodeMissing()) return null;
  const term = vscode.window.createTerminal({ name, cwd: playerDir, shellPath: nodePath(), shellArgs: [script] });
  term.show();
  return term;
}

// Installed from the store, the add-on is only the button: the player itself
// is a download. Say so with buttons instead of an error that leads nowhere.
const SITE = 'https://viswa-jagadeesan-personal.github.io/mirror-for-claude/';
const ZIP = 'https://github.com/viswa-jagadeesan-personal/mirror-for-claude/releases/latest/download/mirror-for-claude.zip';
async function askForPlayer() {
  const pick = await vscode.window.showInformationMessage(
    'Mirror for Claude: one more step. This button opens the player, which is a small free download. Download it, unzip it, then choose its folder here.',
    'Download', 'Choose folder', 'How to set up');
  if (pick === 'Download') vscode.env.openExternal(vscode.Uri.parse(ZIP));
  else if (pick === 'How to set up') vscode.env.openExternal(vscode.Uri.parse(SITE));
  else if (pick === 'Choose folder') chooseFolder();
}
async function chooseFolder() {
  const got = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false, openLabel: 'Use this folder' });
  if (!got || !got.length) return;
  let dir = got[0].fsPath;
  // The zip unpacks into a folder of the same name: accept either level.
  if (!fs.existsSync(path.join(dir, 'mirror_web.js')) && fs.existsSync(path.join(dir, 'mirror-for-claude', 'mirror_web.js'))) dir = path.join(dir, 'mirror-for-claude');
  if (!fs.existsSync(path.join(dir, 'mirror_web.js'))) {
    const again = await vscode.window.showWarningMessage(`Mirror for Claude: no player in ${dir}. Choose the unzipped mirror-for-claude folder.`, 'Choose folder', 'Download');
    if (again === 'Choose folder') chooseFolder();
    else if (again === 'Download') vscode.env.openExternal(vscode.Uri.parse(ZIP));
    return;
  }
  await settings().update('folder', dir, vscode.ConfigurationTarget.Global);
  playerDir = dir;
  bridgeDir = path.join(playerDir, 'bridge');
  // Set up once (hooks, note), in a terminal the user can watch; it ends by offering to open the player.
  if (nodeTerminal('Mirror for Claude setup', 'setup.js')) log('setup: folder chosen ' + dir + ', setup.js started');
}

// ---------------------------------------------------------------- sharing and rating
// Share, Rate and Star commands, a status-bar tooltip with their links, and ONE polite
// "enjoying it?" message: only after the button was used on 5 different days, at most
// twice (3 weeks apart), never again once any of its buttons is chosen.
const REPO = 'https://github.com/viswa-jagadeesan-personal/mirror-for-claude';
const STORE = 'https://marketplace.visualstudio.com/items?itemName=viswa-jagadeesan.claude-mini-player';
const SHARE_TEXT = 'Mirror for Claude: watch every Claude Code chat live in a small always-on-top window or on your phone, and Allow or Deny its commands with one key. Free, local, zero dependencies.';
// Share links. The text holds no & = # + characters, so VS Code's link opener keeps it whole.
function shareLinks(text = SHARE_TEXT, url = SITE) {
  const e = encodeURIComponent;
  return [
    { label: '$(copy) Copy a message to paste anywhere', copy: `${text}\n${url}` },
    { label: '$(megaphone) Post on X', url: `https://twitter.com/intent/tweet?text=${e(text)}&url=${e(url)}` },
    { label: '$(globe) Share on LinkedIn', url: `https://www.linkedin.com/sharing/share-offsite/?url=${e(url)}` },
    { label: '$(comment-discussion) Post on Reddit', url: `https://www.reddit.com/submit?url=${e(url)}&title=${e('Mirror for Claude: every Claude Code chat live, answer from a mini window or your phone')}` },
    { label: '$(flame) Submit to Hacker News', url: `https://news.ycombinator.com/submitlink?u=${e(url)}&t=${e('Show HN: Mirror for Claude, every Claude Code chat live in a mini window')}` },
    { label: '$(cloud) Post on Bluesky', url: `https://bsky.app/intent/compose?text=${e(`${text} ${url}`)}` },
    { label: '$(mail) Send by e-mail', url: `mailto:?subject=${e('Try Mirror for Claude')}&body=${e(`${text}\n\n${url}`)}` },
  ];
}
// Rating page: the VS Code Marketplace in VS Code, Open VSX in Cursor, Windsurf, VSCodium.
function rateUrl(appName = vscode.env.appName) {
  return /visual studio code/i.test(String(appName || '')) ? `${STORE}&ssr=false#review-details` : 'https://open-vsx.org/extension/viswa-jagadeesan/claude-mini-player/reviews';
}
async function sharePlayer() {
  const pick = await vscode.window.showQuickPick(shareLinks(), { placeHolder: 'Share Mirror for Claude with a friend or your team' });
  if (!pick) return;
  if (pick.copy) { await vscode.env.clipboard.writeText(pick.copy); vscode.window.showInformationMessage('Copied. Paste it in a chat, a post or an e-mail. Thank you for sharing!'); }
  else vscode.env.openExternal(vscode.Uri.parse(pick.url));
  promoDone();
  log('share: ' + pick.label.replace(/^\$\([^)]*\)\s*/, ''));
}
function ratePlayer() { vscode.env.openExternal(vscode.Uri.parse(rateUrl())); promoDone(); }
function starPlayer() { vscode.env.openExternal(vscode.Uri.parse(REPO)); promoDone(); }

function buttonTooltip() {
  if (!vscode.MarkdownString) return 'Open Mirror for Claude';
  const md = new vscode.MarkdownString('**Mirror for Claude**: every Claude Code chat live, answered with one key.\n\n[$(mirror) Open](command:claudeMiniPlayer.open) · [$(heart) Share](command:claudeMiniPlayer.share) · [$(star) Rate](command:claudeMiniPlayer.rate) · [$(github) Star](command:claudeMiniPlayer.star) · [$(book) Get started](command:claudeMiniPlayer.getStarted)');
  md.isTrusted = true; md.supportThemeIcons = true;
  return md;
}

// The ask. state = { days: ['2026-12-03', ...], asked: 0, next: 0, never: false }
const PROMO_DAYS = 5, PROMO_GAP = 21 * 24 * 3600 * 1000, PROMO_MAX = 2;
function promoUse(state, now = Date.now()) {
  const s = Object.assign({ days: [], asked: 0, next: 0, never: false }, state || {});
  const day = new Date(now).toISOString().slice(0, 10);
  if (!s.days.includes(day)) s.days = s.days.concat(day).slice(-30);
  const ask = !s.never && s.asked < PROMO_MAX && s.days.length >= PROMO_DAYS && now >= s.next;
  if (ask) { s.asked += 1; s.next = now + PROMO_GAP; }
  return { state: s, ask };
}
let extContext = null;
function promoState() { return extContext ? extContext.globalState.get('promo') : null; }
function promoSave(s) { if (extContext) extContext.globalState.update('promo', s); }
function promoDone() { const s = Object.assign({ days: [], asked: 0, next: 0 }, promoState() || {}); s.never = true; promoSave(s); }
async function promoAfterOpen() {
  if (!extContext) return;
  const { state, ask } = promoUse(promoState());
  promoSave(state);
  if (!ask) return;
  log('promo: asked once (' + state.asked + ' of ' + PROMO_MAX + ')');
  const pick = await vscode.window.showInformationMessage(
    'Enjoying Mirror for Claude? A rating or a star helps other developers find it. Thank you!',
    '⭐ Rate it', 'Star on GitHub', 'Share', "Don't ask again");
  if (pick === '⭐ Rate it') ratePlayer();
  else if (pick === 'Star on GitHub') starPlayer();
  else if (pick === 'Share') sharePlayer();
  else if (pick === "Don't ask again") promoDone();
}

let lastStart = 0;
function openPlayer() {
  promoAfterOpen().catch(() => {});
  if (!playerReady()) {
    // Set up from the zip while VS Code was open: the installer's note names the folder now.
    const found = findPlayerDir();
    if (found !== playerDir && playerReady(found)) { playerDir = found; bridgeDir = path.join(playerDir, 'bridge'); if (restartBridge) restartBridge(); log(`folder found from the installer's note: ${playerDir}`); }
    else { askForPlayer(); return; }
  }
  const kind = chosenPlayer();
  if (kind === 'terminal') {
    if (nodeTerminal('Mirror for Claude', 'mirror.js')) log('open: terminal player started in a VS Code terminal');
    return;
  }
  if (kind === 'web') {
    // mirror_web.js reuses a copy that is already running and only shows it.
    const child = spawn(nodePath(), [path.join(playerDir, 'mirror_web.js')], { cwd: playerDir, detached: true, stdio: 'ignore', windowsHide: true });
    // No Node.js: the same plain message with a download button (asked only now, so clicks stay fast).
    child.on('error', (error) => { if (!nodeMissing()) vscode.window.showErrorMessage(`Could not open Mirror for Claude: ${error.message}`); });
    child.unref();
    log('open: window player for any system (mirror_web.js) asked to show');
    return;
  }
  // The Windows window player. An open player watches for this file several
  // times a second and comes forward when it appears. No other program is
  // started, so one click shows it at once.
  try {
    fs.writeFileSync(path.join(playerDir, 'show.signal'), 'show');
  } catch (error) {
    log(`open: could not leave the show signal (${errText(error)})`);
  }
  const open = windowPlayerIsOpen();
  log(`open: button clicked, show signal left, window player running: ${open}`);
  if (open) return;
  // A second click while it is still starting must not start another (start.ps1 also
  // refuses a second copy). The spinner already shows it is on its way.
  if (starting && Date.now() - starting.t0 < 45000) return;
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
      vscode.window.showErrorMessage(`Could not open Mirror for Claude: ${error.message}`);
    });
    child.unref();
    showStarting(child);
    log('open: the player was closed, started it');
  } catch (error) {
    vscode.window.showErrorMessage(`Could not open Mirror for Claude: ${errText(error)}`);
  }
}

// VS Code opening starts a closed window player HIDDEN (user's choice 2026-11-15: "it should
// open in milliseconds at the first click"), so the first click only shows it. Nothing appears
// on its own. Only for the Windows window player; several VS Code windows start one copy
// (start.ps1 checks the running process).
function warmPlayer() {
  try {
    if (chosenPlayer() !== 'window' || !fs.existsSync(path.join(playerDir, 'start.ps1')) || windowPlayerIsOpen()) return;
    if (settings().get('startHidden') === false) return;
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', path.join(playerDir, 'start.ps1'), '-Background'], { stdio: 'ignore', windowsHide: true });
    child.on('error', () => {}); child.unref();
    log('start: VS Code opened, window player started hidden in the background');
  } catch (error) { log(`start: background start failed (${errText(error)})`); }
}

function activate(context) {
  // Both the installer's copy (local.*) and the store copy installed: the store
  // one wins, else both register the same commands (error) and show two buttons.
  const selfId = String((context.extension && context.extension.id) || '').toLowerCase();
  if (selfId.startsWith('local.') && vscode.extensions && vscode.extensions.getExtension('viswa-jagadeesan.claude-mini-player')) { log('the store copy of the add-on is installed too; this copy stays idle'); return; }
  const warmP = setTimeout(warmPlayer, 1500); if (warmP.unref) warmP.unref();
  // The key helper is ready before the first message from a phone or window player.
  const warm = setTimeout(startKeyHelper, 3000); if (warm.unref) warm.unref();
  context.subscriptions.push(vscode.commands.registerCommand('claudeMiniPlayer.open', openPlayer));
  context.subscriptions.push(vscode.commands.registerCommand('claudeMiniPlayer.openTerminal', () => {
    if (!playerReady()) { askForPlayer(); return; }
    nodeTerminal('Mirror for Claude', 'mirror.js');
  }));
  extContext = context;
  context.subscriptions.push(vscode.commands.registerCommand('claudeMiniPlayer.chooseFolder', chooseFolder));
  context.subscriptions.push(vscode.commands.registerCommand('claudeMiniPlayer.share', sharePlayer));
  context.subscriptions.push(vscode.commands.registerCommand('claudeMiniPlayer.rate', ratePlayer));
  context.subscriptions.push(vscode.commands.registerCommand('claudeMiniPlayer.star', starPlayer));
  context.subscriptions.push(vscode.commands.registerCommand('claudeMiniPlayer.getStarted', () =>
    vscode.commands.executeCommand('workbench.action.openWalkthrough', `${context.extension.id}#getStarted`, false)));

  // On the right side, a lower number sits further right. This puts the
  // button in the right corner of the status bar.
  const button = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, -100000);
  button.text = '$(mirror) Mirror';
  button.tooltip = buttonTooltip();
  button.accessibilityInformation = { label: 'Mirror for Claude', role: 'button' };
  button.command = 'claudeMiniPlayer.open';
  button.show();
  statusButton = button;
  context.subscriptions.push(button);

  // (The "Float Claude" button was removed on 2026-10-12 at the user's
  // request.)

  // Message bridge: look for a request from the player a few times a second.
  let watcher = null;
  let timer = null;
  const startBridge = () => {
    // Only inside a real player: an empty guess folder must not be made (the first click then took it for the player).
    if (playerReady()) try { fs.mkdirSync(bridgeDir, { recursive: true }); } catch {}
    if (timer) clearInterval(timer);
    timer = setInterval(() => {
      checkForRequest().catch(() => {});
    }, 25);
    // React the moment the player leaves a request, without waiting for the
    // next regular check.
    try {
      if (watcher) watcher.close();
      watcher = fs.watch(bridgeDir, () => {
        checkForRequest().catch(() => {});
      });
    } catch {
      // the regular check still works
    }
  };
  startBridge();
  restartBridge = startBridge;
  log(`add-on ${context.extension.packageJSON.version} started (${process.platform}, folder ${playerDir})`);
  context.subscriptions.push({ dispose: () => { clearInterval(timer); if (watcher) watcher.close(); } });
  // The folder setting can change while VS Code runs.
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => {
    if (!e.affectsConfiguration('claudeMiniPlayer.folder')) return;
    playerDir = findPlayerDir();
    bridgeDir = path.join(playerDir, 'bridge');
    startBridge();
    log(`folder changed to ${playerDir}`);
  }));

  // Lets the player know this add-on (and which version) is running.
  const aliveFile = () => path.join(bridgeDir, `alive.${process.pid}.json`);
  const beat = () => {
    // Written whole (a side file, then renamed): a player reading it mid-write saw an empty file
    // and said the add-on was not running (2026-11-15). Renaming over a file a reader holds open
    // can fail on Windows; then it is written in place as before.
    const text = JSON.stringify({ version: context.extension.packageJSON.version, time: Date.now(), platform: process.platform });
    try {
      const tmp = aliveFile() + '.tmp';
      fs.writeFileSync(tmp, text);
      try { fs.renameSync(tmp, aliveFile()); } catch { fs.writeFileSync(aliveFile(), text); try { fs.unlinkSync(tmp); } catch {} }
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
        fs.unlinkSync(aliveFile());
      } catch {
        // already gone
      }
    },
  });
}

function deactivate() { stopKeyHelper(); }

module.exports = { activate, deactivate, _test: { deliver, keyOrder, startKeyHelper, stopKeyHelper, keyHelper, ownsFolder, chosenPlayer, findPlayerDir, checkForRequest, shareLinks, rateUrl, promoUse } };
