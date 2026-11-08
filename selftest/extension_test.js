// Tests of the VS Code add-on (vscode_button/extension.js) with a pretend
// "vscode" module, so no editor is needed and nothing is typed anywhere.
// Any system.   node selftest/extension_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}   -> ${String(detail).slice(0, 300)}`); } else if (process.argv.includes('--show-pass')) console.log(`PASS  ${name}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-ext-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const config = path.join(work, 'claude'); const player = path.join(work, 'somewhere', 'player');
fs.mkdirSync(path.join(player, 'bridge'), { recursive: true }); fs.mkdirSync(config, { recursive: true });
fs.writeFileSync(path.join(config, 'mirror-for-claude.json'), JSON.stringify({ folder: player, node: process.execPath }));
process.env.CLAUDE_CONFIG_DIR = config;

// ---- the pretend VS Code
const calls = [];
let clip = 'what the user had copied';
const projectDir = path.join(work, 'projects', 'shop');
const vscode = {
  window: { state: { focused: false }, createStatusBarItem: () => ({ show() {}, dispose() {} }), showErrorMessage: (m) => calls.push(`error:${m}`), createTerminal: () => ({ sendText() {}, show() {} }) },
  workspace: { name: 'shop', workspaceFolders: [{ uri: { scheme: 'file', fsPath: projectDir } }], getConfiguration: () => ({ get: (k) => settings[k] }), onDidChangeConfiguration: () => ({ dispose() {} }) },
  env: { appName: 'Visual Studio Code', clipboard: { readText: async () => clip, writeText: async (t) => { calls.push(`clip:${t}`); clip = t; } } },
  commands: { executeCommand: async (c) => { calls.push(c); }, registerCommand: () => ({ dispose() {} }) },
  StatusBarAlignment: { Right: 2 },
};
const settings = { player: 'auto', folder: '' };
const load = Module._load;
Module._load = function (request, ...rest) { return request === 'vscode' ? vscode : load.call(this, request, ...rest); };
const ext = require(path.join(__dirname, '..', 'vscode_button', 'extension.js'));
const t = ext._test;

async function main() {
  // ---- where the player is
  check('ext: finds the folder from the installer\'s note', t.findPlayerDir() === player, t.findPlayerDir());
  settings.folder = path.join(work, 'other'); check('ext: a folder setting wins', t.findPlayerDir() === settings.folder); settings.folder = '';

  // ---- which player
  // (no start.ps1 in the test folder)
  check('ext: auto without the Windows player -> window player for any system', t.chosenPlayer() === 'web', t.chosenPlayer());
  if (process.platform === 'win32') { fs.writeFileSync(path.join(player, 'start.ps1'), '#'); check('ext: auto on Windows with start.ps1 -> Windows window player', t.chosenPlayer() === 'window'); fs.unlinkSync(path.join(player, 'start.ps1')); }
  settings.player = 'terminal'; check('ext: the setting chooses the player', t.chosenPlayer() === 'terminal'); settings.player = 'auto';

  // ---- which window owns a chat
  check('ext: the chat\'s own folder belongs to this window', t.ownsFolder(projectDir));
  check('ext: a folder inside it too', t.ownsFolder(path.join(projectDir, 'src', 'api')));
  check('ext: a look-alike folder does not (shop-old)', !t.ownsFolder(projectDir + '-old'));
  check('ext: no folder -> not owned', !t.ownsFolder(''));
  if (process.platform !== 'linux') check('ext: letter case does not matter on Windows / macOS', t.ownsFolder(projectDir.toUpperCase()));

  // ---- delivering with submit: raise, focus, paste, Enter, clipboard given back
  calls.length = 0; const order = [];
  const tools = { raiseWindow: async () => { order.push('raise'); return { ok: true, out: 'raised True' }; }, pressEnter: async () => { order.push('enter'); return { ok: true }; } };
  vscode.commands.executeCommand = async (c) => { calls.push(c); order.push(c); };
  await t.deliver({ id: 'a', text: 'Run the tests', submit: true, focusDelayMs: 5, pasteDelayMs: 5 }, tools);
  check('ext: submit -> window raised, Claude focused, text pasted, then Enter', order.join(' > ') === 'raise > claude-vscode.focus > editor.action.selectAll > editor.action.clipboardPasteAction > enter', order.join(' > '));
  check('ext: the text went through the clipboard', calls.includes('clip:Run the tests'));
  await sleep(350);
  check('ext: the user\'s clipboard is given back', clip === 'what the user had copied', clip);

  // ---- the Windows player's way (no submit): no raise, no Enter
  order.length = 0;
  await t.deliver({ id: 'b', text: 'hi', focusDelayMs: 5, pasteDelayMs: 5 }, tools);
  check('ext: without submit nothing is raised and Enter is left to the player', !order.includes('raise') && !order.includes('enter'), order.join(' > '));
  vscode.window.state.focused = true; order.length = 0;
  await t.deliver({ id: 'c', text: 'hi', submit: true, focusDelayMs: 5, pasteDelayMs: 5 }, tools);
  check('ext: a focused window is not raised again', !order.includes('raise') && order.includes('enter'), order.join(' > '));
  vscode.window.state.focused = false;

  // ---- Enter fails: a clear message, text stays in the box
  let error = '';
  try { await t.deliver({ id: 'd', text: 'hi', submit: true, focusDelayMs: 5, pasteDelayMs: 5 }, { raiseWindow: tools.raiseWindow, pressEnter: async () => ({ ok: false, err: 'xdotool not installed' }) }); } catch (e) { error = e.message; }
  check('ext: if Enter cannot be pressed it says so plainly', /Press Enter in VS Code/.test(error) && /xdotool/.test(error), error);
  await sleep(300);

  // ---- Stop and Mode from the browser / phone / terminal player: raise, focus, the key; nothing pasted
  for (const k of ['escape', 'shift+tab']) {
    order.length = 0; calls.length = 0;
    await t.deliver({ id: 'k' + k, text: '', key: k, focusDelayMs: 5 }, { ...tools, pressKey: async (name) => { order.push('key:' + name); return { ok: true }; } });
    check(`ext: key ${k} -> window raised, Claude focused, the key pressed, nothing pasted`, order.join(' > ') === `raise > claude-vscode.focus > key:${k}` && !calls.some((c) => /^clip:|Paste/.test(c)), order.join(' > '));
  }
  error = '';
  try { await t.deliver({ id: 'kx', text: '', key: 'escape', focusDelayMs: 5 }, { ...tools, pressKey: async () => ({ ok: false, err: 'no helper' }) }); } catch (e) { error = e.message; }
  check('ext: a key that cannot be pressed says so', /key could not be pressed/.test(error), error);
  error = '';
  try { await t.deliver({ id: 'ky', text: '', key: 'alt+f4', focusDelayMs: 5 }, { ...tools }); } catch (e) { error = e.message; }
  check('ext: only Escape and Shift+Tab are pressed (anything else refused)', /unknown key/.test(error), error);

  // ---- requests: the window with the chat's folder takes it at once
  const bridge = path.join(player, 'bridge');
  fs.writeFileSync(path.join(bridge, 'request.json'), JSON.stringify({ id: 'r1', text: '', cwd: path.join(work, 'elsewhere') }));
  await t.checkForRequest();
  check('ext: another folder\'s fresh request is left for its own window', fs.existsSync(path.join(bridge, 'request.json')));
  fs.writeFileSync(path.join(bridge, 'request.json'), JSON.stringify({ id: 'r2', text: '', cwd: projectDir, focusDelayMs: 5 }));
  await t.checkForRequest();
  const ack = JSON.parse(fs.readFileSync(path.join(bridge, 'ack.json'), 'utf8'));
  check('ext: this folder\'s request is taken (unfocused) and answered', !fs.existsSync(path.join(bridge, 'request.json')) && ack.id === 'r2' && ack.ok, JSON.stringify(ack));
  fs.writeFileSync(path.join(bridge, 'request.json'), JSON.stringify({ id: 'r3', text: '', cwd: path.join(work, 'elsewhere'), focusDelayMs: 5 }));
  const old = new Date(Date.now() - 4000); fs.utimesSync(path.join(bridge, 'request.json'), old, old);
  await t.checkForRequest();
  check('ext: an old request nobody took is taken by any window (never lost)', !fs.existsSync(path.join(bridge, 'request.json')) && JSON.parse(fs.readFileSync(path.join(bridge, 'ack.json'), 'utf8')).id === 'r3');
  check('ext: the diary notes what happened', /request r2: done/.test(fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8')));
}

main().catch((e) => { fails++; console.log(`FAIL  ext: crashed -> ${e.stack}`); }).finally(() => {
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`ext   : ${checks} checks, ${fails} failed`);
  process.exit(fails ? 1 : 0);
});
