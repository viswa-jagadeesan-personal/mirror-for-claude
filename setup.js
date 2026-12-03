#!/usr/bin/env node
// Mirror for Claude: the friendly setup that the double-click files run
// (Install.cmd on Windows, Install.command on macOS, install.sh on Linux).
// It wraps install.js (the engine: hooks, add-on, folder note) with plain
// ticks, a one-line reason for anything missing and a Fix choice for it.
//
//   node setup.js               set up, then offer to open the best player
//   node setup.js --uninstall   take it out again (asks first)
//   node setup.js --check       only look; exit 1 when something must be fixed
//   node setup.js --json        the same look as JSON (for the "Fix problems" screen)
// Options: --yes (no questions: set up, fix nothing, open nothing),
// --no-open, --config <folder> (Claude's folder, as install.js).
// Tests only: --pretend-missing claude,editor  (draws those as missing).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const readline = require('readline');

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const folder = __dirname;
const configDir = path.resolve(opt('--config', process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')));
const pretend = new Set(String(opt('--pretend-missing', '')).split(',').filter(Boolean));
const asking = !has('--yes') && !has('--json') && !has('--check') && process.stdin.isTTY;
const win = process.platform === 'win32';

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const ORANGE = (s) => (color ? `\x1b[38;2;217;119;87m${s}\x1b[0m` : s);
const TICK = paint('32', '✓'); const CROSS = paint('31', '✗'); const MAYBE = paint('33', '–');
const say = (s = '') => console.log(s);
const dim = (s) => paint('2', s);

// ---------------------------------------------------------------- what is there
function onPath(cmd) {
  return require('./which.js')(cmd)[0] || '';   // the PATH itself: ~1-15 ms (where / which took ~70 ms)
}
function editorFound() {
  const homes = ['.vscode', '.vscode-insiders', '.cursor', '.windsurf', '.vscode-oss'].map((d) => path.join(os.homedir(), d, 'extensions'));
  const cli = ['code', 'code-insiders', 'cursor', 'windsurf', 'codium'].find((c) => onPath(c)) || '';
  const dir = homes.find((d) => fs.existsSync(d));
  const names = { code: 'VS Code', 'code-insiders': 'VS Code Insiders', cursor: 'Cursor', windsurf: 'Windsurf', codium: 'VSCodium', vscode: 'VS Code', 'vscode-insiders': 'VS Code Insiders', 'vscode-oss': 'VSCodium' };
  const raw = cli || (dir ? path.basename(path.dirname(dir)).replace(/^\./, '') : '');
  return { cli, name: names[raw] || raw };
}
function claudeInEditor() {
  for (const d of ['.vscode', '.vscode-insiders', '.cursor', '.windsurf']) {
    try { if (fs.readdirSync(path.join(os.homedir(), d, 'extensions')).some((n) => /^anthropic\.claude-code-/i.test(n))) return true; } catch {}
  }
  return false;
}

// Each line: ok true / 'warn' (optional) / false (needed), what, why (one line), fix {label, run}.
function look() {
  const items = [];
  const major = Number(process.versions.node.split('.')[0]);
  items.push({ id: 'node', ok: major >= 18, what: `Node.js ${process.version}`, why: 'Mirror for Claude runs on Node.js 18 or newer.', fix: { label: 'Open the Node.js download page', url: 'https://nodejs.org/en/download' } });

  const cli = pretend.has('claude') ? '' : onPath('claude');
  const ext = pretend.has('claude') ? false : claudeInEditor();
  const records = pretend.has('claude') ? false : fs.existsSync(path.join(configDir, 'projects'));
  const claudeOk = !!(cli || ext || records);
  const ed = pretend.has('editor') ? { cli: '', name: '' } : editorFound();
  items.push({
    id: 'claude', ok: claudeOk,
    what: claudeOk ? `Claude Code${ext ? ' (in your editor)' : cli ? ' (command line)' : ''}` : 'Claude Code not found',
    why: 'Mirror for Claude shows what Claude Code is doing, so Claude Code must be installed.',
    fix: ed.cli ? { label: 'Install Claude Code into your editor', cmd: [ed.cli, ['--install-extension', 'anthropic.claude-code']] }
      : { label: 'Open the Claude Code install page', url: 'https://docs.claude.com/en/docs/claude-code/setup' },
  });
  items.push({
    id: 'editor', ok: ed.name ? true : 'warn',
    what: ed.name ? `Code editor found (${ed.name})` : 'No VS Code (optional)',
    why: 'Optional: with VS Code you get the Mirror button and can type to Claude from the player. Without it, the player still shows everything.',
    fix: { label: 'Open the VS Code download page', url: 'https://code.visualstudio.com/download' },
  });
  // An empty projects folder (Claude Code installed, no chat yet) is not "chats found".
  const chats = records && (() => { try { return fs.readdirSync(path.join(configDir, 'projects'), { withFileTypes: true }).some((d) => d.isDirectory() && fs.readdirSync(path.join(configDir, 'projects', d.name)).some((f) => f.endsWith('.jsonl'))); } catch { return false; } })();
  items.push({ id: 'chats', ok: chats ? true : 'warn', what: chats ? 'Claude chats found' : 'No Claude chats yet', why: 'Start one chat with Claude Code; it shows in the player at once. Until then the player plays a sample chat.', fix: null });
  // Set up already? (the engine's own check, quiet)
  const chk = spawnSync(process.execPath, [path.join(folder, 'install.js'), '--check', '--config', configDir], { encoding: 'utf8', windowsHide: true, timeout: 60000, env: { ...process.env, NO_COLOR: '1', MIRROR_NO_UPDATE_CHECK: '1' } });
  const problems = String(chk.stdout || '').split(/\r?\n/).filter((l) => /^\s+✗/.test(l)).map((l) => l.replace(/^\s+✗\s*/, ''));
  items.push({ id: 'setup', ok: chk.status === 0, what: chk.status === 0 ? 'Mirror for Claude is set up' : 'Mirror for Claude is not set up yet', why: 'Setting up connects it to Claude Code and adds its button to your editor.', fix: { label: 'Set it up now', setup: true }, details: problems });
  return items;
}

function draw(items) {
  for (const it of items) {
    const mark = it.ok === true ? TICK : it.ok === 'warn' ? MAYBE : CROSS;
    say(`  ${mark} ${it.what}`);
    if (it.ok !== true) say(`      ${dim(it.why)}${it.fix ? `  ${paint('36', '[Fix: ' + it.fix.label + ']')}` : ''}`);
  }
}

function openUrl(url) {
  const [cmd, a] = win ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  // No xdg-open (a server, a container): say where to go instead of crashing. Checked before
  // starting it, so the line comes here and not in the middle of the next question.
  if (!win && !onPath(cmd)) { console.log(`    (could not open it here; open ${url} yourself)`); return true; }
  try { const p = spawn(cmd, a, { detached: true, stdio: 'ignore', windowsHide: true }); p.on('error', () => console.log(`    (could not open it here; open ${url} yourself)`)); p.unref(); return true; } catch { return false; }
}
function runFix(it) {
  if (it.fix.url) { say(`    Opening ${it.fix.url}`); return openUrl(it.fix.url); }
  if (it.fix.cmd) {
    const [cmd, a] = it.fix.cmd;
    say(`    Running: ${cmd} ${a.join(' ')}`);
    const r = spawnSync(cmd, a, { stdio: 'inherit', shell: win, windowsHide: true });
    return r.status === 0;
  }
  return false;
}

// ---------------------------------------------------------------- asking
let rl = null;
function ask(q, def = 'y') {
  if (!asking) return Promise.resolve(def);
  rl = rl || readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((res) => rl.question(q, (a) => res((a.trim() || def).toLowerCase())));
}

// The best player for this system: the window on Windows, the browser player elsewhere.
function bestPlayer() { return win ? { name: 'the Windows window', cmd: 'powershell.exe', args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', path.join(folder, 'start.ps1'), '-Show'] } : { name: 'the browser player', cmd: process.execPath, args: [path.join(folder, 'mirror_web.js')] }; }
function openPlayer() {
  const p = bestPlayer();
  const c = spawn(p.cmd, p.args, { cwd: folder, detached: true, stdio: 'ignore', windowsHide: true });
  c.on('error', (e) => console.log(`  Could not start it: ${e.message}`)); c.unref();
  return p.name;
}

function header(title) {
  say();
  say(`  ${ORANGE('▶|◁')} ${paint('1', 'Mirror for Claude')}  ${dim(title)}`);
  say();
}

// A zip unpacked by Windows marks every file "from the internet": each double-click
// of Start Mirror for Claude.cmd then asks "Are you sure?". Set up means the user
// trusts this folder, so the mark is taken off (as Properties > Unblock does).
function unblock() {
  if (!win) return 0;
  let n = 0;
  const skip = new Set(['.git', 'node_modules', 'tools', 'bridge', 'cache', 'attachments', 'meetings', 'reports']);
  const walk = (dir, depth) => {
    let list = []; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!skip.has(e.name) && depth < 4) walk(p, depth + 1); continue; }
      try { fs.unlinkSync(`${p}:Zone.Identifier`); n++; } catch {}
    }
  };
  walk(folder, 0);
  return n;
}

// Run through npx, this copy sits in npm's cache, which npm may empty at any time:
// Claude Code would then point at files that are gone. Set up from a lasting copy instead.
function npxCopy() {
  if (!/[\\/]_npx[\\/]/.test(folder)) return null;
  const target = path.join(os.homedir(), 'mirror-for-claude');
  // A git copy of your own there is used as it is, never written over.
  if (fs.existsSync(path.join(target, '.git'))) { say(`  Using your copy in ${target}`); return target; }
  say(`  Copying Mirror for Claude to ${target} (npm's cache is only temporary)...`);
  if (!has('--dry-run')) fs.cpSync(folder, target, { recursive: true, force: true, filter: (src) => !/[\\/](\.git|node_modules)$/.test(src) });
  return target;
}

// ---------------------------------------------------------------- the flows
async function setup() {
  const t0 = Date.now();
  const moved = npxCopy();
  if (moved && !has('--dry-run')) {
    const r = spawnSync(process.execPath, [path.join(moved, 'setup.js'), ...args], { stdio: 'inherit' });
    return r.status === null ? 1 : r.status;
  }
  header('setup');
  let items = look();
  draw(items);
  const must = items.filter((i) => i.ok === false && i.id !== 'setup');
  for (const it of must) {
    // --yes, or no one to ask (no keyboard): fix nothing, as promised above. (ask() answers
    // its default then, so a missing Claude Code used to be installed without asking.)
    if (!it.fix || !asking) continue;
    const a = await ask(`\n  ${it.what}. ${it.fix.label}? [Y/n] `);
    if (a.startsWith('y')) runFix(it);
  }
  if (items.find((i) => i.id === 'node').ok === false) { say('\n  Install Node.js, then double-click the installer again.'); return 1; }
  say();
  say(`  Setting up${has('--dry-run') ? ' (dry run)' : ''}...`);
  if (!has('--dry-run')) unblock();
  const passOn = ['--config', configDir, ...['--dry-run', '--no-addon'].filter(has)];
  const r = spawnSync(process.execPath, [path.join(folder, 'install.js'), ...passOn], { encoding: 'utf8', windowsHide: true, timeout: 180000, env: { ...process.env, NO_COLOR: '1' } });
  const out = String(r.stdout || '') + String(r.stderr || '');
  if (r.status !== 0) {
    say(`  ${CROSS} Setup stopped: ${(out.split(/\r?\n/).find((l) => /✗/.test(l)) || out.trim().split('\n').pop() || 'unknown error').replace(/^\s*✗\s*/, '')}`);
    say(dim('      Details: node install.js --check   ·   Report for help: node install.js --report'));
    return 1;
  }
  const lines = out.split(/\r?\n/).filter((l) => /^\s+✓/.test(l)).map((l) => l.replace(/^\s+✓\s*/, ''));
  if (has('--dry-run')) { say(dim(out.trim().split(/\r?\n/).map((l) => '    ' + l.trim()).join('\n'))); say(`\n  Dry run: nothing was changed.`); return 0; }
  const backup = lines.some((l) => /^backup of your settings/.test(l));
  say(`  ${TICK} ${lines.some((l) => /already up to date/.test(l)) ? 'Already connected to Claude Code' : 'Added to Claude Code'} ${dim(`(it keeps your other settings${backup ? '; a backup was saved' : ''})`)}`);
  if (lines.some((l) => /add-on|installed|copied/i.test(l))) say(`  ${TICK} Mirror button added to your editor ${dim(`(reload VS Code once: ${process.platform === 'darwin' ? 'Cmd' : 'Ctrl'}+Shift+P, "Reload Window")`)}`);
  say(dim(`  Keep this folder where it is: Claude Code uses it. Moved it? Run the installer again.`));
  say();
  say(`  ${paint('32', 'Ready')} in ${Math.max(1, Math.round((Date.now() - t0) / 1000))} s.`);
  // No editor (a Linux server, a Mac without VS Code): there is no Mirror button to click.
  if (items.find((i) => i.id === 'editor').ok === true) say(`  Open it any time: click ${paint('1', 'Mirror')} at the bottom right of VS Code${win ? '' : ', or run: node mirror_web.js'}.`);
  else say(`  Open it any time: run ${paint('1', 'node mirror_web.js')} (a window) or ${paint('1', 'node mirror.js')} (in this terminal).`);
  say(`  On your phone: in the player open the menu, then ${paint('1', 'Phone')}, and scan the code.`);
  if (!has('--no-open') && asking) {
    const a = await ask(`\n  Open Mirror for Claude now? [Y/n] `);
    if (a.startsWith('y')) say(`  Opening ${openPlayer()}...`);
  }
  return 0;
}

async function uninstall() {
  header('remove');
  const a = await ask('  Take Mirror for Claude out of Claude Code and your editor? Your chats are not touched. [y/N] ', has('--yes') ? 'y' : 'n');
  if (!a.startsWith('y')) { say('  Nothing changed.'); return 0; }
  const r = spawnSync(process.execPath, [path.join(folder, 'install.js'), '--uninstall', '--config', configDir, ...['--dry-run', '--no-addon'].filter(has)], { encoding: 'utf8', windowsHide: true, timeout: 120000, env: { ...process.env, NO_COLOR: '1' } });
  if (r.status !== 0) { say(`  ${CROSS} ${String(r.stderr || r.stdout).trim().split('\n').pop()}`); return 1; }
  const out = String(r.stdout || '');
  const dry = has('--dry-run') ? dim(' (dry run: nothing changed)') : '';
  say(`  ${TICK} Removed from Claude Code (your other settings stay)${dry}`);
  if (/add-on removed|removed .*claude-mini-player/i.test(out)) say(`  ${TICK} Mirror button removed from your editor${dry}`);
  // The store copy updates itself and is not ours to remove: say where it goes.
  for (const l of out.split(/\r?\n/)) { const m = /^\s+\S+ (.+?) still has the add-on from the store/.exec(l); if (m) say(`  ${MAYBE} ${m[1]} keeps the Mirror button from its store: remove it in its Extensions view if you like`); }
  say(dim(`\n  This folder was left as it is; delete it if you like:\n  ${folder}`));
  return 0;
}

async function main() {
  if (has('--json')) { process.stdout.write(JSON.stringify({ folder, items: look() }, null, 1) + '\n'); return 0; }
  if (has('--check')) { header('check'); const items = look(); draw(items); const bad = items.filter((i) => i.ok === false).length; say(bad ? `\n  ${bad} thing(s) to fix.` : `\n  ${paint('32', 'All good.')}`); return bad ? 1 : 0; }
  if (has('--uninstall')) return uninstall();
  return setup();
}

if (require.main === module) {
  main().then((code) => { if (rl) rl.close(); process.exitCode = code; }, (e) => { console.error(`${CROSS} ${e.message}`); if (rl) rl.close(); process.exitCode = 1; });
}
module.exports = { look, bestPlayer };
