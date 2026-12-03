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
  // "+ New chat" (2026-11-13): window raised, Claude's own "Open in New Tab", nothing pasted or pressed.
  order.length = 0; calls.length = 0;
  let tNew = Date.now();
  await t.deliver({ id: 'n1', text: '', newChat: true, focusDelayMs: 5 }, tools);
  tNew = Date.now() - tNew;
  check('ext: new chat -> window raised, Claude\'s "Open in New Tab", nothing pasted, no Enter', order.join(' > ') === 'raise > claude-vscode.editor.open' && !calls.some((c) => /^clip:|Paste|selectAll/.test(c)), order.join(' > '));
  check(`ext: new chat is handled at once (${tNew} ms, under 200)`, tNew < 200, tNew);
  vscode.window.state.focused = true; order.length = 0;
  await t.deliver({ id: 'n2', text: '', newChat: true }, tools);
  check('ext: new chat in a window already in front: not raised again', order.join(' > ') === 'claude-vscode.editor.open', order.join(' > '));
  vscode.window.state.focused = false;
  // New chat with its first message (browser / phone, 2026-11-15): the new tab opens with the text
  // in its box (Claude's starting prompt), Enter is pressed, and again while no record appears.
  const args = [];
  vscode.commands.executeCommand = async (c, ...a) => { calls.push(c); order.push(c); args.push([c, ...a]); };
  order.length = 0; args.length = 0; calls.length = 0; let tries = 0;
  await t.deliver({ id: 'n3', text: 'Fix the login page', newChat: true, submit: true, cwd: projectDir, loadDelayMs: 5 }, { ...tools, newRecord: () => tries >= 2, pressEnter: async () => { tries++; order.push('enter'); return { ok: true }; } });
  const opened = args.find((x) => x[0] === 'claude-vscode.editor.open');
  check('ext: new chat with text -> raised, new tab opened WITH the text, nothing pasted, Enter until the chat starts', order.join(' > ') === 'raise > claude-vscode.editor.open > enter > enter' && opened && opened[2] === 'Fix the login page' && !calls.some((c) => /^clip:Fix|Paste|selectAll|claude-vscode\.focus/.test(c)), order.join(' > ') + ' ' + JSON.stringify(opened) + ' calls ' + JSON.stringify(calls));
  let err = '';
  try { await t.deliver({ id: 'n4', text: 'Never starts', newChat: true, submit: true, cwd: projectDir, loadDelayMs: 5 }, { ...tools, newRecord: () => false }); } catch (e) { err = e.message; }
  check('ext: new chat that never starts -> a plain error saying the text waits in VS Code', /was not sent\. Press Enter in VS Code/.test(err), err);
  // A forked chat (2026-12-04): Claude's "Open in New Tab" with the fork's id and the forked message in its box; no Enter.
  order.length = 0; args.length = 0; calls.length = 0;
  await t.deliver({ id: 'f1', openSession: 'b1c2d3e4-0000-4000-8000-000000000001', text: 'Try the other way', cwd: projectDir }, tools);
  const fk = args.find((x) => x[0] === 'claude-vscode.editor.open');
  check('ext: open a forked chat -> raised, that chat id opened with the words in its box, no paste, no Enter', order.join(' > ') === 'raise > claude-vscode.editor.open' && fk && fk[1] === 'b1c2d3e4-0000-4000-8000-000000000001' && fk[2] === 'Try the other way', order.join(' > ') + ' ' + JSON.stringify(fk));
  err = ''; try { await t.deliver({ id: 'f2', openSession: '../x', cwd: projectDir }, tools); } catch (e) { err = e.message; }
  check('ext: an odd chat id is refused', /Unknown chat id/.test(err), err);
  order.length = 0; args.length = 0;
  await t.deliver({ id: 'f3', text: 'First words', newChat: true, draft: true, cwd: projectDir }, tools);
  check('ext: new chat with words not to send (fork of a first message) -> opened with the words, no Enter', order.join(' > ') === 'raise > claude-vscode.editor.open' && args[0] && args[0][2] === 'First words', order.join(' > '));
  vscode.commands.executeCommand = async (c) => { calls.push(c); order.push(c); };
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
  // Another project's request is never typed here (2026-11-12: a real one landed in another project's chat).
  vscode.window.state.focused = true;
  fs.writeFileSync(path.join(bridge, 'request.json'), JSON.stringify({ id: 'r4', text: 'x', cwd: path.join(work, 'elsewhere'), submit: true, focusDelayMs: 5 }));
  await t.checkForRequest();
  check('ext: a FOCUSED window leaves another folder\'s fresh request alone', fs.existsSync(path.join(bridge, 'request.json')));
  vscode.window.state.focused = false;
  fs.writeFileSync(path.join(bridge, 'request.json'), JSON.stringify({ id: 'r3', text: 'x', cwd: path.join(work, 'elsewhere'), submit: true, focusDelayMs: 5 }));
  const old = new Date(Date.now() - 4000); fs.utimesSync(path.join(bridge, 'request.json'), old, old);
  order.length = 0;
  await t.checkForRequest();
  let a3 = JSON.parse(fs.readFileSync(path.join(bridge, 'ack.json'), 'utf8'));
  check('ext: a folder no window has: answered with a plain error, nothing typed or pressed', !fs.existsSync(path.join(bridge, 'request.json')) && a3.id === 'r3' && !a3.ok && /No VS Code window has this chat's folder open/.test(a3.error) && !order.length, JSON.stringify(a3) + ' ' + order.join(' > '));
  // A folder opened through a junction / link is the same folder (the Desktop's "Claude Mini Player").
  const link = path.join(work, 'desk-link');
  fs.mkdirSync(projectDir, { recursive: true });   // a real folder, as an open project is
  let linked = false; try { fs.symlinkSync(projectDir, link, process.platform === 'win32' ? 'junction' : 'dir'); linked = true; } catch {}
  if (linked) {
    fs.writeFileSync(path.join(bridge, 'request.json'), JSON.stringify({ id: 'r5', text: '', cwd: link, focusDelayMs: 5 }));
    await t.checkForRequest();
    a3 = JSON.parse(fs.readFileSync(path.join(bridge, 'ack.json'), 'utf8'));
    check('ext: a chat folder reached through a junction is taken by the window with the real folder', !fs.existsSync(path.join(bridge, 'request.json')) && a3.id === 'r5' && a3.ok, JSON.stringify(a3));
  }
  // No folder named (the Windows player): an old request is still taken by any window, never lost.
  fs.writeFileSync(path.join(bridge, 'request.json'), JSON.stringify({ id: 'r6', text: '', focusDelayMs: 5 }));
  fs.utimesSync(path.join(bridge, 'request.json'), old, old);
  await t.checkForRequest();
  a3 = JSON.parse(fs.readFileSync(path.join(bridge, 'ack.json'), 'utf8'));
  check('ext: a request without a folder that nobody took is taken by any window (never lost)', !fs.existsSync(path.join(bridge, 'request.json')) && a3.id === 'r6' && a3.ok, JSON.stringify(a3));
  check('ext: the diary notes what happened', /request r2: done/.test(fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8')) && /request r3: no VS Code window has/.test(fs.readFileSync(path.join(bridge, 'log.txt'), 'utf8')));

  // ---- sharing, rating and the one polite ask
  const links = t.shareLinks();
  check('ext: share offers copy, X, LinkedIn, Reddit, Hacker News, Bluesky and e-mail', links.length === 7 && links[0].copy && links.slice(1).every((l) => /^(https:|mailto:)/.test(l.url)), links.map((l) => l.label).join(' | '));
  check('ext: share links carry the text whole (no raw & = # + in the encoded text)', links.slice(1).every((l) => !/%2[36B]|%3D/i.test(l.url)), links.map((l) => l.url).join('\n'));
  check('ext: rating goes to the VS Code Marketplace in VS Code', /marketplace\.visualstudio\.com.*review/.test(t.rateUrl('Visual Studio Code')));
  check('ext: rating goes to Open VSX in Cursor', /open-vsx\.org.*reviews/.test(t.rateUrl('Cursor')));
  const day = 24 * 3600 * 1000; let s = null; let asks = 0; const t0 = Date.UTC(2026, 0, 1);
  for (let i = 0; i < 4; i++) { const r = t.promoUse(s, t0 + i * day); s = r.state; asks += r.ask; }
  check('ext: no ask before 5 days of use', asks === 0 && s.days.length === 4, JSON.stringify(s));
  let r = t.promoUse(s, t0 + 4 * day); s = r.state;
  check('ext: asked on the 5th day of use', r.ask && s.asked === 1);
  r = t.promoUse(s, t0 + 4 * day + 1000); s = r.state;
  check('ext: never twice the same day (3 weeks apart)', !r.ask && s.days.length === 5);
  r = t.promoUse(s, t0 + 26 * day); s = r.state; const second = r.ask;
  r = t.promoUse(s, t0 + 90 * day);
  check('ext: asked at most twice', second && !r.ask && r.state.asked === 2, JSON.stringify(r.state));
  r = t.promoUse({ days: ['a', 'b', 'c', 'd', 'e'], asked: 0, next: 0, never: true }, t0);
  check('ext: never asked again after rating, starring, sharing or "Don\'t ask again"', !r.ask);
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vscode_button', 'package.json'), 'utf8'));
  const cmds = new Set(pkg.contributes.commands.map((c) => c.command));
  const steps = pkg.contributes.walkthroughs[0].steps;
  const used = steps.flatMap((st) => (st.description.match(/command:([\w.]+)/g) || []).map((m) => m.slice(8)));
  check('ext: every walkthrough button runs a command the add-on has', used.length >= 5 && used.every((c) => cmds.has(c)), used.join(','));
  check('ext: every walkthrough picture is in images/', steps.every((st) => fs.existsSync(path.join(__dirname, '..', 'vscode_button', st.media.image))));
  const src = fs.readFileSync(path.join(__dirname, '..', 'vscode_button', 'extension.js'), 'utf8');
  check('ext: every command in package.json is registered', [...cmds].every((c) => src.includes(`'${c}'`)), [...cmds].filter((c) => !src.includes(`'${c}'`)).join(','));
}

main().catch((e) => { fails++; console.log(`FAIL  ext: crashed -> ${e.stack}`); }).finally(() => {
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`ext   : ${checks} checks, ${fails} failed`);
  process.exit(fails ? 1 : 0);
});
