#!/usr/bin/env node
// Sets up Mirror for Claude on this computer (Windows, macOS, Linux).
// Plain Node 18 or newer; nothing to download.
//
//   node install.js              set up (safe to run again; also after moving the folder)
//   node install.js --check      check the setup and say what to fix (changes nothing)
//   node install.js --uninstall  take everything out again
//   node install.js --report     a zip in Downloads to send with a problem (secrets removed)
//
// Options: --dry-run (show what would change), --no-addon (skip the editor
// add-on), --config <folder> (Claude's folder; default $CLAUDE_CONFIG_DIR or
// ~/.claude), --vsix (only build the add-on package into dist/).
//
// What "set up" does:
//  1. adds three hooks to Claude Code's settings.json, pointing at THIS folder
//     (other hooks and settings are kept; a backup is saved first);
//  2. notes this folder in <Claude's folder>/mirror-for-claude.json, so the
//     editor add-on finds the player wherever it lives;
//  3. builds the editor add-on (dist/*.vsix) and installs it into every
//     editor found (VS Code, VS Code Insiders, Cursor, Windsurf, VSCodium).
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const folder = __dirname;
// --hook-runs: the check's helper. Runs every hook at the same time and prints how each ended
// (one after another they took ~480 ms of every check, 2026-11-13).
if (args[0] === '--hook-runs') {
  let inp = ''; process.stdin.on('data', (d) => { inp += d; }).on('end', () => {
    const jobs = JSON.parse(inp || '[]'); const out = new Array(jobs.length); let left = jobs.length;
    if (!left) return process.stdout.write('[]');
    jobs.forEach((j, i) => {
      const p = require('child_process').spawn(process.execPath, [j.file], { windowsHide: true, env: process.env });
      let so = ''; let se = ''; const t = setTimeout(() => p.kill(), 10000);
      p.stdout.on('data', (d) => { so += d; }); p.stderr.on('data', (d) => { se += d; });
      const fin = (status, err) => { if (out[i]) return; clearTimeout(t); out[i] = { status, stdout: so, stderr: se || (err ? err.message : '') }; if (--left === 0) process.stdout.write(JSON.stringify(out)); };
      p.on('error', (e) => fin(null, e)); p.on('close', (c) => fin(c));
      p.stdin.on('error', () => {}); p.stdin.end(JSON.stringify(j.input));
    });
  });
  return;
}
const configDir =path.resolve(opt('--config', process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')));
const settingsFile = path.join(configDir, 'settings.json');
const noteFile = path.join(configDir, 'mirror-for-claude.json');
const dryRun = has('--dry-run');
const product = readJson(path.join(folder, 'package.json')) || {};
const addonDir = path.join(folder, 'vscode_button');
const addon = readJson(path.join(addonDir, 'package.json')) || { version: '0.0.0', name: 'claude-mini-player', publisher: 'local' };
const addonId = `${addon.publisher}.${addon.name}`;

const color = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const OK = paint('32', '✓'); const BAD = paint('31', '✗'); const WARN = paint('33', '!');
const say = (s) => console.log(s);

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } }
function writeFileSafe(f, text) {
  if (dryRun) return;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.tmp`, text); fs.renameSync(`${f}.tmp`, f);
}
const slash = (p) => p.replace(/\\/g, '/');

// ---------------------------------------------------------------- hooks
const HOOKS = [
  { event: 'PermissionRequest', matcher: 'AskUserQuestion', file: 'question_hook.js', timeout: 3600 },
  { event: 'PermissionRequest', matcher: '*', file: 'permission_hook.js', timeout: 3600 },
  { event: 'PreCompact', matcher: '', file: 'compact_hook.js', timeout: 10 },
  // Red "Failed" tag (and a phone alert) when Claude stops on an error.
  { event: 'StopFailure', matcher: '', file: 'failure_hook.js', timeout: 15 },
  // Danger guard and secret alarm (asks first before risky steps).
  { event: 'PreToolUse', matcher: 'Bash|PowerShell|Write|Edit|MultiEdit|NotebookEdit', file: 'guard_hook.js', timeout: 15 },
  // Undo snapshots (saves the project's files when a task starts).
  { event: 'UserPromptSubmit', matcher: '', file: 'snapshot_hook.js', timeout: 10 },
];
const OUR_FILES = HOOKS.map((h) => h.file);
const isOurs = (command) => OUR_FILES.some((f) => new RegExp(`[\\\\/"']${f.replace('.', '\\.')}"?\\s*$`).test(String(command || '')));
// "node" when it is on the PATH Claude Code will see; else the full path.
function nodeCommand() {
  return require('./which.js')('node').length ? 'node' : `"${slash(process.execPath)}"`;
}
const hookCommand = (file, node) => `${node} "${slash(path.join(folder, file))}"`;

// Reads settings.json. A file that is not valid JSON is never overwritten.
function loadSettings() {
  if (!fs.existsSync(settingsFile)) return { settings: {}, raw: null };
  const raw = fs.readFileSync(settingsFile, 'utf8');
  try {
    const settings = raw.trim() ? JSON.parse(raw.replace(/^﻿/, '')) : {};
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('not an object');
    return { settings, raw };
  } catch (e) {
    throw new Error(`${settingsFile} is not valid JSON (${e.message}). Fix it or move it away, then run this again. Nothing was changed.`);
  }
}
// Takes our hooks out of a settings object; gives back how many were removed.
function removeOurHooks(settings) {
  let removed = 0;
  const hooks = settings.hooks;
  if (!hooks || typeof hooks !== 'object') return 0;
  for (const event of Object.keys(hooks)) {
    if (!Array.isArray(hooks[event])) continue;
    hooks[event] = hooks[event].map((group) => {
      if (!group || !Array.isArray(group.hooks)) return group;
      const keep = group.hooks.filter((h) => !(h && isOurs(h.command)));
      removed += group.hooks.length - keep.length;
      return keep.length === group.hooks.length ? group : { ...group, hooks: keep };
    }).filter((group) => !(group && Array.isArray(group.hooks) && group.hooks.length === 0));
    if (!hooks[event].length) delete hooks[event];
  }
  if (!Object.keys(hooks).length) delete settings.hooks;
  return removed;
}
function addOurHooks(settings, node) {
  settings.hooks = settings.hooks && typeof settings.hooks === 'object' ? settings.hooks : {};
  for (const h of HOOKS) {
    const list = Array.isArray(settings.hooks[h.event]) ? settings.hooks[h.event] : (settings.hooks[h.event] = []);
    list.push({ matcher: h.matcher, hooks: [{ type: 'command', command: hookCommand(h.file, node), timeout: h.timeout }] });
  }
}
function saveSettings(settings, raw) {
  const text = `${JSON.stringify(settings, null, 2)}\n`;
  if (raw !== null && text === raw) return false;
  if (raw !== null && !dryRun) {
    const backup = `${settingsFile}.mirror-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    fs.copyFileSync(settingsFile, backup);
    say(`  ${OK} backup of your settings: ${backup}`);
  }
  writeFileSafe(settingsFile, text);
  return true;
}

// ---------------------------------------------------------------- the editor add-on (.vsix)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
// A plain zip file (deflate), enough for a .vsix.
function zip(entries) {
  const parts = []; const central = []; let offset = 0;
  const stamp = (() => { const d = new Date(); return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() }; })();
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8'); const data = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const packed = zlib.deflateRawSync(data); const crc = crc32(data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt16LE(stamp.time, 10); local.writeUInt16LE(stamp.date, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    parts.push(local, name, packed);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
    c.writeUInt16LE(stamp.time, 12); c.writeUInt16LE(stamp.date, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(packed.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(offset, 42);
    central.push(c, name);
    offset += 30 + name.length + packed.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// The add-on's own files, and its readme pictures in images/ (the Details page).
function addonFiles() {
  const own = fs.readdirSync(addonDir).filter((n) => /\.(js|json|ps1|md|png)$/i.test(n));
  const pics = path.join(addonDir, 'images');
  const extra = fs.existsSync(pics) ? fs.readdirSync(pics).filter((n) => /\.(png|gif)$/i.test(n)).map((n) => `images/${n}`) : [];
  return own.concat(extra);
}
function buildVsix() {
  const manifest = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(addon.name)}" Version="${xml(addon.version)}" Publisher="${xml(addon.publisher)}" />
    <DisplayName>${xml(addon.displayName || addon.name)}</DisplayName>
    <Description xml:space="preserve">${xml(addon.description || '')}</Description>
    <Tags></Tags>
    <Categories>Other</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(addon.engines && addon.engines.vscode || '^1.80.0')}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionDependencies" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionPack" Value="" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui" />
      <Property Id="Microsoft.VisualStudio.Code.LocalizedLanguages" Value="" />
    </Properties>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
${addon.icon ? `    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/${xml(addon.icon)}" Addressable="true" />
` : ''}${fs.existsSync(path.join(addonDir, 'README.md')) ? `    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
` : ''}  </Assets>
</PackageManifest>
`;
  const types = '<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json"/><Default Extension=".vsixmanifest" ContentType="text/xml"/><Default Extension=".js" ContentType="application/javascript"/><Default Extension=".ps1" ContentType="text/plain"/><Default Extension=".md" ContentType="text/markdown"/><Default Extension=".png" ContentType="image/png"/><Default Extension=".gif" ContentType="image/gif"/></Types>\n';
  const entries = [{ name: '[Content_Types].xml', data: types }, { name: 'extension.vsixmanifest', data: manifest }];
  for (const n of addonFiles()) entries.push({ name: `extension/${n}`, data: fs.readFileSync(path.join(addonDir, n)) });
  const out = path.join(folder, 'dist', `${addon.name}-${addon.version}.vsix`);
  if (!dryRun) { fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, zip(entries)); }
  return out;
}

// Editors: their command line tool and their extensions folder.
function editors() {
  const home = os.homedir();
  const list = [
    { name: 'VS Code', cli: 'code', dir: path.join(home, '.vscode', 'extensions') },
    { name: 'VS Code Insiders', cli: 'code-insiders', dir: path.join(home, '.vscode-insiders', 'extensions') },
    { name: 'Cursor', cli: 'cursor', dir: path.join(home, '.cursor', 'extensions') },
    { name: 'Windsurf', cli: 'windsurf', dir: path.join(home, '.windsurf', 'extensions') },
    { name: 'VSCodium', cli: 'codium', dir: path.join(home, '.vscode-oss', 'extensions') },
  ];
  // Tests: MIRROR_EDITORS="Name=cli=dir;..." replaces the list.
  if (process.env.MIRROR_EDITORS !== undefined) {
    return process.env.MIRROR_EDITORS.split(';').filter(Boolean).map((s) => { const [name, cli, dir] = s.split('='); return { name, cli, dir }; });
  }
  return list;
}
function findCli(cli) {
  if (!cli) return '';
  return require('./which.js')(cli)
    .sort((a, b) => Number(/\.cmd$/i.test(b)) - Number(/\.cmd$/i.test(a)))[0] || '';
}
function runCli(cli, cliArgs) {
  // .cmd files (Windows) need the shell; arguments are quoted for it.
  const shell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cli);
  const q = (s) => (shell ? `"${s}"` : s);
  return spawnSync(shell ? q(cli) : cli, cliArgs.map(q), { encoding: 'utf8', shell, timeout: 120000, windowsHide: true });
}
function installedAddons(dir) {
  try { return fs.readdirSync(dir).filter((n) => n.toLowerCase().startsWith(`${addonId.toLowerCase()}-`)); } catch { return []; }
}
// The same add-on from the VS Code Marketplace / Open VSX (it updates itself).
const storeId = 'viswa-jagadeesan.claude-mini-player';
function storeAddons(dir) {
  try { return fs.readdirSync(dir).filter((n) => n.toLowerCase().startsWith(`${storeId}-`)); } catch { return []; }
}
function installAddon(vsix) {
  let done = 0;
  for (const ed of editors()) {
    const cli = findCli(ed.cli);
    const present = ed.dir && fs.existsSync(path.dirname(ed.dir));
    if (!cli && !present) continue;
    // A second copy would register the same commands twice (error, two buttons).
    if (storeAddons(ed.dir).length) { say(`  ${OK} ${ed.name} already has the add-on from the store; kept that one`); done++; continue; }
    if (cli) {
      if (dryRun) { say(`  - would install the add-on into ${ed.name} with ${cli}`); done++; continue; }
      const r = runCli(cli, ['--install-extension', vsix, '--force']);
      if (r.status === 0) { say(`  ${OK} add-on ${addon.version} installed into ${ed.name}`); done++; continue; }
      say(`  ${WARN} ${ed.name}: "${ed.cli} --install-extension" failed (${String(r.stderr || r.error || '').trim().split('\n')[0]}); copying instead`);
    }
    // No command line tool: unpack into the extensions folder.
    if (!ed.dir) continue;
    const target = path.join(ed.dir, `${addonId}-${addon.version}`);
    if (dryRun) { say(`  - would copy the add-on to ${target}`); done++; continue; }
    for (const old of installedAddons(ed.dir)) if (path.join(ed.dir, old) !== target) fs.rmSync(path.join(ed.dir, old), { recursive: true, force: true });
    fs.mkdirSync(target, { recursive: true });
    for (const n of addonFiles()) { fs.mkdirSync(path.dirname(path.join(target, n)), { recursive: true }); fs.copyFileSync(path.join(addonDir, n), path.join(target, n)); }
    say(`  ${OK} add-on ${addon.version} copied into ${ed.name} (${target})`);
    done++;
  }
  if (!done) say(`  ${WARN} no VS Code-style editor found; the add-on was skipped (the players work without it)`);
  else say(`  ${WARN} reload each open editor window once (Command Palette: "Developer: Reload Window")`);
  return done;
}
function uninstallAddon() {
  for (const ed of editors()) {
    const cli = findCli(ed.cli);
    if (cli && installedAddons(ed.dir).length) {
      if (!dryRun) runCli(cli, ['--uninstall-extension', addonId]);
      say(`  ${OK} add-on removed from ${ed.name}`);
    }
    for (const old of installedAddons(ed.dir)) {
      if (!dryRun) fs.rmSync(path.join(ed.dir, old), { recursive: true, force: true });
      say(`  ${OK} removed ${path.join(ed.dir, old)}`);
    }
    // Installed from the store: the editor's own to remove (its Extensions view).
    if (storeAddons(ed.dir).length) say(`  ${WARN} ${ed.name} still has the add-on from the store; remove it in the editor's Extensions view if you like`);
  }
}

// ---------------------------------------------------------------- commands
function install() {
  say(`Setting up Mirror for Claude${dryRun ? ' (dry run: nothing is written)' : ''}`);
  say(`  player folder: ${folder}`);
  say(`  Claude's folder: ${configDir}`);
  const major = Number(process.versions.node.split('.')[0]);
  if (major < 18) throw new Error(`Node.js 18 or newer is needed (this is ${process.version}). Install it from https://nodejs.org and run this again.`);
  const { settings, raw } = loadSettings();
  const node = nodeCommand();
  const removed = removeOurHooks(settings);
  addOurHooks(settings, node);
  const changed = saveSettings(settings, raw);
  say(`  ${OK} hooks ${changed ? (removed ? 'updated' : 'added') : 'already up to date'} in ${settingsFile}`);
  writeFileSafe(noteFile, `${JSON.stringify({ folder, node: process.execPath, version: product.version || '', addon: addon.version, installed: new Date().toISOString() }, null, 2)}\n`);
  say(`  ${OK} folder noted in ${noteFile}`);
  if (!dryRun) fs.mkdirSync(path.join(folder, 'bridge'), { recursive: true });
  if (!has('--no-addon')) installAddon(buildVsix());
  say('');
  say('Done. Open a player:');
  if (process.platform === 'win32') say('  - Windows window player: the "Mirror for Claude" button in VS Code\'s status bar');
  say('  - window player (any system): node mirror_web.js');
  say('  - terminal player:            node mirror.js');
  say('Check the setup any time with: node install.js --check');
}

function uninstall() {
  say(`Taking Mirror for Claude out${dryRun ? ' (dry run: nothing is written)' : ''}`);
  const { settings, raw } = loadSettings();
  const removed = removeOurHooks(settings);
  if (removed) { saveSettings(settings, raw); say(`  ${OK} ${removed} hook(s) removed from ${settingsFile}`); } else say(`  ${OK} no player hooks in ${settingsFile}`);
  if (fs.existsSync(noteFile)) { if (!dryRun) fs.unlinkSync(noteFile); say(`  ${OK} removed ${noteFile}`); }
  // The editors' add-ons serve every Claude folder: while another one still has the player set up
  // (its mirror-for-claude.json note: ~/.claude, or CLAUDE_CONFIG_DIR when --config chose another),
  // taking out a second or test setup must not remove the add-on the main one uses. When no other
  // setup is left (the user's own CLAUDE_CONFIG_DIR folder being taken out, say), it goes too.
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const others = [path.join(os.homedir(), '.claude'), process.env.CLAUDE_CONFIG_DIR].filter(Boolean).map((d) => path.resolve(d)).filter((d) => !same(d, configDir));
  const stillUsed = others.find((d) => fs.existsSync(path.join(d, 'mirror-for-claude.json')));
  if (stillUsed && !has('--addon')) say(`  ${WARN} add-on left in place (the player is still set up for ${stillUsed}); add --addon to remove it too`);
  else if (!has('--no-addon')) uninstallAddon();
  say('Done. The player\'s folder itself was left as it is; delete it if you want.');
}

function check() {
  let bad = 0;
  const line = (ok, text, fix) => { say(`  ${ok === true ? OK : ok === 'warn' ? WARN : BAD} ${text}`); if (ok !== true && fix) say(`      fix: ${fix}`); if (ok === false) bad++; };
  say('Checking Mirror for Claude setup');
  const major = Number(process.versions.node.split('.')[0]);
  line(major >= 18, `Node.js ${process.version}`, 'install Node.js 18 or newer from https://nodejs.org');
  // Update available? (the version on GitHub; skipped offline, or with MIRROR_NO_UPDATE_CHECK=1)
  if (!process.env.MIRROR_NO_UPDATE_CHECK) {
    const repo = String((product.repository && product.repository.url) || '').replace(/^git\+/, '').replace(/\.git$/, '');
    const raw = repo.replace('https://github.com/', 'https://raw.githubusercontent.com/') + '/main/package.json';
    // The answer is kept for 6 h (1 h when GitHub could not be asked): asking took ~450 ms of
    // every check (the Tools' Check button took 1 s, 2026-11-13).
    const memo = path.join(folder, 'bridge', 'update_check.json');
    let kept = null; try { kept = JSON.parse(fs.readFileSync(memo, 'utf8')); } catch {}
    let latest;
    if (kept && kept.repo === raw && Date.now() - kept.at < (kept.latest ? 6 : 1) * 3600e3 && Date.now() >= kept.at) latest = kept.latest;
    else {
      const r = repo ? spawnSync(process.execPath, ['-e', `fetch(${JSON.stringify(raw)}, { signal: AbortSignal.timeout(5000) }).then((x) => x.ok ? x.json() : null).then((p) => console.log(p && p.version || '')).catch(() => console.log(''))`], { encoding: 'utf8', timeout: 8000, windowsHide: true }) : { stdout: '' };
      latest = String(r.stdout || '').trim();
      try { fs.mkdirSync(path.dirname(memo), { recursive: true }); fs.writeFileSync(memo, JSON.stringify({ repo: raw, at: Date.now(), latest })); } catch {}
    }
    const newer = (a, b) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
    if (!latest) line('warn', 'could not check for a newer version (offline, or the repository is private)');
    else if (newer(latest, product.version || '0.0.0')) line('warn', `a newer version ${latest} is out (this is ${product.version})`, 'git pull, then node install.js');
    else line(true, `up to date (version ${product.version})`);
  }
  line(fs.existsSync(path.join(configDir, 'projects')) ? true : 'warn', `Claude's chat records: ${path.join(configDir, 'projects')}`, 'run Claude Code once; the folder appears with the first chat');
  let settings = null;
  try { settings = loadSettings().settings; line(true, `settings file readable: ${settingsFile}`); } catch (e) { line(false, e.message.split('. ')[0], 'fix the JSON in that file'); }
  if (settings) {
    for (const h of HOOKS) {
      const groups = (settings.hooks && settings.hooks[h.event]) || [];
      const found = [];
      for (const g of groups) for (const x of (g && g.hooks) || []) if (x && String(x.command || '').includes(h.file)) found.push({ g, x });
      if (!found.length) { line(false, `${h.event} hook ${h.file} missing`, 'node install.js'); continue; }
      const m = /"([^"]+)"\s*$/.exec(found[0].x.command); const target = m ? path.resolve(m[1]) : '';
      const here = target && path.resolve(path.join(folder, h.file)) === target;
      const exists = target && fs.existsSync(target);
      if (!exists) line(false, `${h.file} hook points at a missing file (${target || found[0].x.command})`, 'node install.js');
      else if (!here) line('warn', `${h.file} hook points at another copy: ${target}`, 'run node install.js in the copy you use');
      else if ((found[0].g.matcher || '') !== h.matcher) line('warn', `${h.file} hook has matcher "${found[0].g.matcher}" (expected "${h.matcher}")`, 'node install.js');
      else if (found.length > 1) line('warn', `${h.file} hook is listed ${found.length} times`, 'node install.js (it keeps one)');
      else line(true, `${h.event} hook: ${h.file}`);
    }
  }
  // The hooks really run, and say nothing while no player is open.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-check-'));
  try {
    const sample = { PermissionRequest: { tool_name: 'Bash', tool_input: { command: 'echo hi' }, session_id: 'check', hook_event_name: 'PermissionRequest' }, PreCompact: { session_id: 'check', hook_event_name: 'PreCompact' }, StopFailure: { session_id: 'check', hook_event_name: 'StopFailure', error: 'unknown' }, PreToolUse: { tool_name: 'Bash', tool_input: { command: 'echo hi' }, session_id: 'check', hook_event_name: 'PreToolUse' }, UserPromptSubmit: { session_id: 'check', hook_event_name: 'UserPromptSubmit', prompt: 'check', cwd: '' } };
    const jobs = HOOKS.map((h) => ({ file: path.join(folder, h.file), input: h.file === 'question_hook.js' ? { tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'check?', options: [{ label: 'a' }] }] }, hook_event_name: 'PermissionRequest' } : sample[h.event] }));
    // Running every hook takes ~0.4 s (a Node start each). A clean run is kept for 6 h, for these
    // very hook files (and the plain-Node helpers they load) and this Node: "Fix problems" took
    // 1.4 s in the browser player, most of it here (2026-12-04). Any change runs them again.
    const memo = path.join(folder, 'bridge', 'hook_check.json');
    const stampOf = (f) => { try { const s = fs.statSync(f); return `${s.size}:${s.mtimeMs}`; } catch { return 'x'; } };
    const key = JSON.stringify([process.execPath, process.version, ...fs.readdirSync(folder).filter((f) => /\.js$/.test(f)).sort().map((f) => `${f}=${stampOf(path.join(folder, f))}`)]);
    let kept = null; try { kept = JSON.parse(fs.readFileSync(memo, 'utf8')); } catch {}
    let ran = [];
    const fresh = kept && kept.key === key && Date.now() - kept.at < 6 * 3600e3 && Date.now() >= kept.at && Array.isArray(kept.ran) && kept.ran.length === HOOKS.length;
    if (fresh) ran = kept.ran;
    else {
      const all = spawnSync(process.execPath, [__filename, '--hook-runs'], { input: JSON.stringify(jobs), encoding: 'utf8', timeout: 20000, windowsHide: true, env: { ...process.env, MINI_PLAYER_BRIDGE: tmp, MINI_PLAYER_SETTINGS: path.join(tmp, 'no-settings.json'), MINI_PLAYER_WAIT_MS: '500' } });
      try { ran = JSON.parse(all.stdout); } catch {}
      if (!Array.isArray(ran)) ran = [];
      const clean = ran.length === HOOKS.length && ran.every((r) => r && r.status === 0 && !String(r.stdout || '').trim());
      if (!ran.length) ran = HOOKS.map(() => ({ status: null, stdout: '', stderr: String(all.stderr || all.error || 'the hooks could not be started') }));
      if (clean && !dryRun) { try { fs.mkdirSync(path.dirname(memo), { recursive: true }); fs.writeFileSync(memo, JSON.stringify({ key, at: Date.now(), ran })); } catch {} }
    }
    for (const [i, h] of HOOKS.entries()) {
      const r = ran[i] || { status: null, stdout: '', stderr: 'the hooks could not be started' };
      line(r.status === 0 && !String(r.stdout).trim(), `${h.file} runs and stays quiet with no player open`, `run it by hand: node "${path.join(folder, h.file)}" (error: ${String(r.stderr || r.error || '').trim().split('\n')[0]})`);
    }
  } finally {
    // Windows may hold a just-written file for a moment (virus scanner, indexer): retried, so nothing is left in Temp.
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 }); } catch {}
  }
  try { const b = path.join(folder, 'bridge'); fs.mkdirSync(b, { recursive: true }); const t = path.join(b, '.write_check'); fs.writeFileSync(t, 'x'); fs.unlinkSync(t); line(true, `bridge folder writable: ${b}`); } catch (e) { line(false, `bridge folder not writable (${e.message})`, 'check the folder permissions'); }
  const note = readJson(noteFile);
  line(note && note.folder && path.resolve(note.folder) === path.resolve(folder) ? true : 'warn', `folder note ${noteFile}${note && note.folder ? ` -> ${note.folder}` : ' (missing)'}`, 'node install.js');
  let anyEditor = false;
  for (const ed of editors()) {
    const found = installedAddons(ed.dir);
    if (storeAddons(ed.dir).length) { anyEditor = true; line(true, `${ed.name} add-on from the store (updates itself)`); continue; }
    if (!found.length) continue;
    anyEditor = true;
    const num = (s) => s.split('.').map((x) => Number(x) || 0);
    const newer = (a, b) => { const x = num(a); const y = num(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
    const v = found.map((n) => n.slice(addonId.length + 1).replace(/-.*$/, '')).sort(newer).pop();
    line(v === addon.version ? true : 'warn', `${ed.name} add-on ${v}${v === addon.version ? '' : ` (this folder has ${addon.version})`}`, 'node install.js, then reload the editor window');
  }
  if (!anyEditor) line('warn', 'editor add-on not installed (optional: Mirror button and sending from the player)', 'node install.js');
  // Players this computer can run.
  if (process.platform === 'win32') line(fs.existsSync(path.join(folder, 'start.ps1')) ? true : 'warn', 'Windows window player available (start.ps1)');
  line(fs.existsSync(path.join(folder, 'mirror_web.js')) && fs.existsSync(path.join(folder, 'mirror_web.html')) ? true : false, 'window player for any system available (node mirror_web.js)');
  line(fs.existsSync(path.join(folder, 'mirror.js')) ? true : false, 'terminal player available (node mirror.js)');
  say(bad ? `\n${bad} problem(s) found.` : '\nAll good.');
  return bad ? 1 : 0;
}

// ---------------------------------------------------------------- report a problem
// node install.js --report: one zip in Downloads with what helps to find a
// problem (logs, the check below, versions, the player's settings), with
// secrets removed: phone topic, web hook address, keys and tokens, and the
// user name in paths. Nothing is sent anywhere; you choose whom to give it.
function scrub(text) {
  const user = os.userInfo().username;
  let t = String(text);
  // Only as a whole part of a path (C:\Users\<user>\..., /home/<user>/...): replaced everywhere it
  // also ate ordinary words (a user "node" turned "node: v22" into "<user>: v22"; "HP" hit "PHP").
  if (user && user.length > 1) {
    const esc = user.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`([\\\\/])${esc}(?=[\\\\/"'\\s:;,)]|$)`, 'gim'), '$1<user>');
  }
  return t
    .replace(/(sk-ant-[A-Za-z0-9_-]{6})[A-Za-z0-9_-]+/g, '$1…')
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{4})[A-Za-z0-9]+/g, '$1…')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1…')
    .replace(/([?&]t=)[0-9a-f]{16,}/gi, '$1…')
    .replace(/https:\/\/(hooks\.slack\.com|discord(app)?\.com|[\w-]+\.webhook\.office\.com)\/\S+/g, 'https://$1/…')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '<email>');
}
function report() {
  const tail = (f, n) => { try { const s = fs.readFileSync(f, 'utf8').split('\n'); return s.slice(-n).join('\n'); } catch { return '(none)'; } };
  const settings = readJson(path.join(folder, 'settings.json')) || {};
  // The real values are blanked wherever they show (logs mention the topic too).
  const hidden = ['ntfy', 'webhookUrl'].map((k) => String(settings[k] || '').trim()).filter((v) => v.length >= 4);
  for (const k of ['ntfy', 'webhookUrl']) if (settings[k]) settings[k] = '(set, hidden)';
  const checkOut = spawnSync(process.execPath, [__filename, '--check'], { encoding: 'utf8', timeout: 60000, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } });
  const ver = (cmd, a) => { try { return spawnSync(cmd, a, { encoding: 'utf8', timeout: 10000, windowsHide: true }).stdout.trim().split('\n')[0]; } catch { return '(not found)'; } };
  const info = [`Mirror for Claude ${product.version || ''} report, ${new Date().toISOString()}`, `system: ${os.type()} ${os.release()} ${os.arch()}`, `node: ${process.version}`, `git: ${ver('git', ['--version'])}`,
    `player folder: ${folder}`, `Claude folder: ${configDir}`, `add-on: ${addonId} ${addon.version}`].join('\n');
  const entries = [
    { name: 'about.txt', data: info },
    { name: 'check.txt', data: checkOut.stdout || String(checkOut.error || '') },
    { name: 'settings.json', data: JSON.stringify(settings, null, 1) },
  ];
  for (const [name, f, n] of [['log.txt', path.join(folder, 'bridge', 'log.txt'), 400], ['features.log', path.join(folder, 'features.log'), 300], ['mini_player_error.log', path.join(folder, 'mini_player_error.log'), 200], ['start_times.log', path.join(folder, 'start_times.log'), 60], ['live.log', path.join(folder, 'live.log'), 100]]) entries.push({ name, data: tail(f, n) });
  for (const e of entries) { let t = String(e.data); for (const v of hidden) t = t.split(v).join('(hidden)'); e.data = scrub(t); }
  const dl = process.env.MIRROR_DOWNLOADS || path.join(os.homedir(), 'Downloads');
  fs.mkdirSync(dl, { recursive: true });
  const d = new Date(); const p2 = (x) => String(x).padStart(2, '0');
  const out = path.join(dl, `Mirror for Claude report ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}${p2(d.getMinutes())}.zip`);
  fs.writeFileSync(out, zip(entries));
  say(`${OK} Report saved (secrets removed): ${out}`);
  say('  Look inside before sharing it; nothing was sent anywhere.');
  return out;
}

try {
  if (has('--report')) { report(); process.exit(0); }
  if (has('--help') || has('-h')) { say(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 20).map((l) => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(0); }
  if (has('--vsix')) { say(buildVsix()); process.exit(0); }
  if (has('--check')) process.exit(check());
  if (has('--uninstall')) uninstall(); else install();
} catch (e) {
  console.error(`${BAD} ${e.message}`);
  process.exit(1);
}
