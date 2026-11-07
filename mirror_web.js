#!/usr/bin/env node
// Claude Mini Player in a small app window, on Windows, macOS and Linux.
// Plain Node (18 or newer), nothing to install. A tiny web server on this
// computer only (127.0.0.1, secret key in the address) serves one page,
// which opens as an app window in Chrome, Edge, Brave or Chromium (or in the
// default browser when none of those is installed).
//
//   node mirror_web.js              open the window (reuses one already open)
//   node mirror_web.js --no-open    only start the server and print its address
//   node mirror_web.js --stay       keep running when the window is closed
//
// Like the other players it reads Claude Code's own records
// (~/.claude/projects) and answers permission requests and questions through
// the same bridge files as the hooks (permission_hook.js, question_hook.js).
// It counts as an open player only while its window is connected, so the
// hooks never wait for a window nobody can see.
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { spawn, spawnSync, execFile } = require('child_process');
const scanner = require('./sessions_scan.js');
const limits = require('./limits.js');
const { qrSvg } = require('./qr.js');
const lanHelp = require('./lan.js');
const autocontinue = require('./autocontinue.js');
const notify = require('./notify.js');
const outbox = require('./outbox.js');
const { recent } = require('./record_view.js');
const { recentCodex } = require('./agents_codex.js');
const smart = require('./smart.js');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const bridge = opt('--bridge', process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge'));
const projects = opt('--projects', process.env.MINI_PLAYER_PROJECTS || path.join(configDir, 'projects'));
const noOpen = args.includes('--no-open');
const stay = args.includes('--stay');
const LINGER_MS = Number(opt('--linger-ms', 30000));   // stop this long after the window closes
scanner.configure({ projects, bridge });
// The smart engine (smart.js) reads the same folders as the scanner.
process.env.MINI_PLAYER_PROJECTS = projects; process.env.MINI_PLAYER_BRIDGE = bridge;
fs.mkdirSync(bridge, { recursive: true });

const file = (name) => path.join(bridge, name);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const writeJson = (f, value) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(value)); fs.renameSync(`${f}.tmp`, f); };
function note(text) { try { fs.appendFileSync(file('log.txt'), `${new Date().toISOString()} [web] ${text}\n`); } catch {} }

// ---------------------------------------------------------------- one copy at a time
const instanceFile = file('mirror_web.json');
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

// ---------------------------------------------------------------- the picture sent to the window
let pinned = '';
let chats = []; let lastScan = 0;
const viewCache = { path: '', size: -1, mtime: 0, items: [] };
function addonAlive() {
  try {
    return fs.readdirSync(bridge).some((n) => {
      if (!/^alive\.\d+\.json$/.test(n)) return false;
      const a = readJson(file(n));
      return a && Date.now() - Number(a.time) < 6000;
    });
  } catch { return false; }
}
function state() {
  if (Date.now() - lastScan > 400) { try { chats = scanner.scan(); } catch { chats = []; } lastScan = Date.now(); }
  let mine = pinned ? chats.find((c) => c.path === pinned) : null;
  if (pinned && !mine) pinned = '';
  if (!mine) mine = chats.slice().sort((a, b) => Date.parse(b.changed) - Date.parse(a.changed))[0] || null;
  let items = [];
  if (mine) {
    let st = null; try { st = fs.statSync(mine.path); } catch {}
    if (st && (viewCache.path !== mine.path || viewCache.size !== st.size || viewCache.mtime !== st.mtimeMs)) {
      viewCache.path = mine.path; viewCache.size = st.size; viewCache.mtime = st.mtimeMs;
      viewCache.items = mine.agent === 'codex' ? recentCodex(mine.path, 80) : recent(mine.path, 80, true);
    }
    items = viewCache.path === mine.path ? viewCache.items : [];
  }
  const permission = readJson(file('permission.json'));
  const question = readJson(file('question.json'));
  // The list is read every 0.4 s; a request that just came marks its chat at
  // once, so the box and the chat's tag never disagree.
  const asking = (c) => (permission && String(permission.session) === c.id) || (question && String(question.session || '') === c.id);
  return {
    chats: chats.map((c) => {
      const now = asking(c) && c.state !== 'approval';
      return { path: c.path, id: c.id, title: c.title, project: c.project, cwd: c.cwd, state: now ? 'approval' : c.state, tag: now ? 'Approval' : c.tag, activity: now ? (permission ? `Allow? ${permission.words || permission.tool}` : 'Claude asks you a question') : c.activity, changed: c.changed, entrypoint: c.entrypoint, agent: c.agent || 'claude', helpers: c.helpers || [] };
    }),
    followed: mine ? mine.path : '', pinned, items,
    permission: permission ? { id: permission.id, tool: permission.tool, words: permission.words, input: permission.input, canAlways: !!permission.canAlways, cwd: permission.cwd, danger: permission.danger || [], secrets: permission.secrets || [] } : null,
    question: question && question.input ? { id: question.id, questions: question.input.questions || [] } : null,
    canSend: addonAlive(),
    limits: limits.read(bridge),
    autoContinue: autocontinue.config().on,
    caps: (() => { try { return require('./caps.js').check(bridge); } catch { return null; } })(),
    // Quiet hours (notify.js): the page stays silent too.
    outbox: outbox.waiting(bridge).map((i) => ({ id: i.id, text: i.text.slice(0, 120), title: i.title, when: i.when, at: i.at })),
    quiet: (() => { const c = notify.config(); return { now: notify.quietNow(c), approval: c.quietAllowApproval !== false }; })(),
    // Model, cache clock and the smart line read Claude's records only.
    meta: mine && mine.agent !== 'codex' ? metaOf(mine.path) : null,
    smart: mine && mine.agent !== 'codex' ? smartOf(mine.path) : null,
  };
}

// The followed chat's model and mode, as in the message box of Claude's panel.
const metaCache = { path: '', size: -1, value: null };
function prettyModel(id) {
  const m = /claude-([a-z]+)-(\d+)(?:-(\d))?/.exec(String(id || ''));
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : '';
}
const MODES = { default: 'Ask', acceptEdits: 'Edit automatically', plan: 'Plan', auto: 'Auto', bypassPermissions: 'Bypass' };
function metaOf(file) {
  let st; try { st = fs.statSync(file); } catch { return null; }
  if (metaCache.path === file && metaCache.size === st.size) return metaCache.value;
  const entries = smart.entriesOf(readTail(file, 300 * 1024));
  let model = ''; let mode = ''; let lastUser = ''; let lastReply = '';
  for (let i = entries.length - 1; i >= 0 && (!model || !mode || !lastReply); i--) {
    const e = entries[i];
    if (!lastReply && e.type === 'assistant' && !e.isSidechain && e.timestamp) lastReply = e.timestamp;
    if (!model && e.type === 'assistant' && e.message && e.message.model && !/synthetic/.test(e.message.model)) model = e.message.model;
    if (!mode && e.permissionMode) mode = e.permissionMode;
    if (!lastUser && e.type === 'user' && typeof (e.message && e.message.content) === 'string') lastUser = e.timestamp || '';
  }
  const value = { model: prettyModel(model), mode: MODES[mode] || mode || '', lastUser, lastReply };
  metaCache.path = file; metaCache.size = st.size; metaCache.value = value;
  return value;
}
function readTail(f, bytes) {
  try {
    const st = fs.statSync(f); const start = Math.max(0, st.size - bytes); const fd = fs.openSync(f, 'r');
    const buf = Buffer.alloc(st.size - start); fs.readSync(fd, buf, 0, buf.length, start); fs.closeSync(fd);
    const text = buf.toString('utf8'); return start ? text.slice(text.indexOf('\n') + 1) : text;
  } catch { return ''; }
}
// Time left, cost and the 5-hour window (smart.js), at most every 4 seconds.
// It runs in its own process: reading the last hours of every record can
// take seconds, and the page must never wait for it.
const smartCache = { path: '', at: 0, value: null, busy: false };
function smartOf(file) {
  if (smartCache.path !== file) { smartCache.path = file; smartCache.value = null; smartCache.at = 0; }
  if (!smartCache.busy && Date.now() - smartCache.at > 4000) {
    smartCache.busy = true; smartCache.at = Date.now();
    execFile(process.execPath, [path.join(__dirname, 'smart.js'), 'status', file], { timeout: 60000, maxBuffer: 4 * 1024 * 1024, windowsHide: true, env: { ...process.env, MINI_PLAYER_PROJECTS: projects, MINI_PLAYER_BRIDGE: bridge } }, (err, out) => {
      smartCache.busy = false;
      if (smartCache.path !== file) return;
      try {
        const s = JSON.parse(out);
        if (s.error) throw new Error(s.error);
        smartCache.value = { working: s.working, estimate: s.estimate, task: s.task && { cost: s.task.cost, minutes: s.task.minutes, steps: s.task.steps }, chatCost: s.chatCost, context: s.context, block: s.block, alerts: s.alerts };
      } catch (e) { note(`smart status failed: ${(err && err.message) || e.message}`); }
    });
  }
  return smartCache.value;
}
// The smart menu: hand-off note, search, export, weekly report, undo.
function openFile(f) {
  try {
    const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', f]] : process.platform === 'darwin' ? ['open', [f]] : ['xdg-open', [f]];
    spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch {}
}
// ">_": bring a chat's own window to the front, on any system.
//   VS Code chats: `code <folder>` focuses the window that has the folder open.
//   Terminal chats: macOS iTerm2 / Ghostty / Terminal (AppleScript), Linux
//   wmctrl or xdotool (window title holding the folder's name), Windows the
//   window whose title holds it (WScript.Shell AppActivate).
// Programs get their words as separate arguments (never one shell line).
// MIRROR_JUMP_DRYRUN=1 (tests) returns the command instead of running it;
// MIRROR_JUMP_PLATFORM pretends another system.
function jumpPlan(chat) {
  const plat = process.env.MIRROR_JUMP_PLATFORM || process.platform;
  const cwd = String(chat.cwd || ''); const name = cwd.split(/[\\/]/).filter(Boolean).pop() || String(chat.project || '');
  const has = (cmd) => { if (process.env.MIRROR_JUMP_DRYRUN) return !/^(wmctrl)$/.test(cmd) || process.env.MIRROR_JUMP_HAS === cmd; const r = spawnSync(plat === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore', windowsHide: true }); return r.status === 0; };
  if (/vscode|cursor|windsurf/i.test(String(chat.entrypoint || '')) || !chat.entrypoint) {
    if (!cwd) return { error: 'This chat has no folder to open.' };
    // Windows: Code.exe itself (code.cmd would need a shell, which could read
    // the folder name as commands); it sits one folder above bin\code.cmd.
    if (plat === 'win32') {
      let exe = 'Code.exe';
      if (!process.env.MIRROR_JUMP_DRYRUN) {
        const w = spawnSync('where', ['code.cmd'], { encoding: 'utf8', windowsHide: true });
        const cmdPath = String(w.stdout || '').split(/\r?\n/).find((l) => l.trim());
        if (cmdPath) exe = path.join(path.dirname(cmdPath.trim()), '..', 'Code.exe');
        if (!fs.existsSync(exe)) return { error: 'VS Code was not found (its "code" command is missing from PATH).' };
      }
      return { cmd: exe, args: [cwd], how: 'VS Code' };
    }
    return { cmd: 'code', args: [cwd], how: 'VS Code' };
  }
  if (plat === 'darwin') {
    const app = ['iTerm2', 'Ghostty', 'Terminal'].find((a) => process.env.MIRROR_JUMP_DRYRUN ? a === (process.env.MIRROR_JUMP_APP || 'Terminal') : spawnSync('pgrep', ['-x', a === 'iTerm2' ? 'iTerm2' : a], { stdio: 'ignore' }).status === 0) || 'Terminal';
    return { cmd: 'osascript', args: ['-e', `tell application "${app}" to activate`], how: app };
  }
  if (plat === 'linux') {
    if (has('wmctrl')) return { cmd: 'wmctrl', args: ['-a', name], how: 'wmctrl' };
    return { cmd: 'xdotool', args: ['search', '--name', name, 'windowactivate'], how: 'xdotool' };
  }
  const safe = name.replace(/'/g, "''");
  return { cmd: 'powershell.exe', args: ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', `(New-Object -ComObject WScript.Shell).AppActivate('${safe}') | Out-Null`], how: 'window title' };
}
function jump(chatPath) {
  const chat = chats.find((c) => c.path === chatPath);
  if (!chat) return { ok: false, error: 'That chat is not in the list any more.' };
  const plan = jumpPlan(chat);
  if (plan.error) return { ok: false, error: plan.error };
  if (process.env.MIRROR_JUMP_DRYRUN) return { ok: true, how: plan.how, cmd: plan.cmd, args: plan.args };
  try {
    const p = spawn(plan.cmd, plan.args, { detached: true, stdio: 'ignore', windowsHide: true, shell: false });
    p.on('error', (e) => note(`jump: ${plan.cmd} failed (${e.code || e.message})`));
    p.unref();
  } catch (e) { return { ok: false, error: `Could not run ${plan.cmd}: ${e.message}` }; }
  note(`jump: ${plan.how} for ${path.basename(chat.path)}`);
  return { ok: true, how: plan.how };
}
function smartAction(data) {
  const followed = pinned || viewCache.path;
  const chat = chats.find((c) => c.path === followed);
  try {
    switch (data.action) {
      case 'handoff': return { ok: true, text: smart.handoff(followed) };
      case 'search': return { ok: true, hits: smart.search(String(data.q || ''), 60) };
      case 'export': { const f = smart.exportChat(followed, data.format === 'md' ? 'md' : 'pdf'); note(`chat saved: ${f}`); return { ok: true, file: f }; }
      case 'weekly': { const f = smart.weekly(); openFile(f); return { ok: true, file: f }; }
      case 'summary': return { ok: true, summary: smart.summary(followed) };
      case 'snapshots': return { ok: true, list: chat && chat.cwd ? smart.snapshots(chat.cwd) : [] };
      case 'undoPreview': return { ok: true, preview: smart.undoPreview(String(data.id || '')) };
      case 'undo': { const r = smart.undo(String(data.id || '')); note(`undo ${data.id}: ${JSON.stringify(r)}`); return { ok: true, result: r }; }
      // The last task's changes, file by file (newest snapshot of the chat's project).
      case 'changes': { const list = chat && chat.cwd ? smart.snapshots(chat.cwd) : []; const id = String(data.id || (list[0] && list[0].id) || ''); if (!id) return { ok: false, error: 'No snapshot yet for this project. One is saved each time you send Claude a message in a git project.' }; return { ok: true, changes: smart.changes(id) }; }
      case 'keepFile': return smart.keepFile(String(data.id || ''), String(data.file || ''));
      case 'undoFile': { const r = smart.putBack(String(data.id || ''), String(data.file || '')); note(`put back ${data.file}: ${JSON.stringify(r)}`); return r; }
      default: return { ok: false, error: 'Unknown action.' };
    }
  } catch (e) { return { ok: false, error: e.message }; }
}

// ---------------------------------------------------------------- answers
function answerPermission(action, message) {
  const perm = readJson(file('permission.json'));
  if (!perm) return { ok: false, error: 'There is no request waiting.' };
  if (!['allow', 'always', 'deny'].includes(action)) return { ok: false, error: 'Unknown answer.' };
  if (action === 'always' && !perm.canAlways) action = 'allow';
  writeJson(file('permission_answer.json'), { id: perm.id, action, message: String(message || '').slice(0, 2000) });
  note(`request ${perm.id}: ${action} in the window player`);
  return { ok: true, action };
}
function answerQuestion(body) {
  const q = readJson(file('question.json'));
  if (!q) return { ok: false, error: 'There is no question waiting.' };
  if (body.cancel) { writeJson(file('answer.json'), { id: q.id, action: 'cancel' }); return { ok: true }; }
  const answers = {};
  for (const [k, v] of Object.entries(body.answers || {})) answers[String(k)] = String(v).slice(0, 4000);
  if (!Object.keys(answers).length) return { ok: false, error: 'Pick an answer first.' };
  writeJson(file('answer.json'), { id: q.id, action: 'answer', answers });
  note(`question ${q.id} answered in the window player`);
  return { ok: true };
}
// Send a message to Claude in VS Code through the add-on: it pastes the text
// into Claude's box and presses Enter (submit), then answers in ack.json.
async function send(text) {
  text = String(text || '').trim();
  if (!text) return { ok: false, error: 'Nothing to send.' };
  if (!addonAlive()) return { ok: false, error: 'The VS Code add-on is not running. Run node install.js, then reload VS Code.' };
  const id = `web-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  // The chat's folder lets the VS Code window that has it open take the message.
  const chat = chats.find((c) => c.path === (pinned || (viewCache.path || '')));
  writeJson(file('request.json'), { id, text, submit: true, cwd: chat ? chat.cwd : '', focusDelayMs: 60, pasteDelayMs: 60 });
  const started = Date.now();
  while (Date.now() - started < 8000) {
    await new Promise((r) => setTimeout(r, 40));
    const ack = readJson(file('ack.json'));
    if (ack && ack.id === id) return ack.ok ? { ok: true } : { ok: false, error: ack.error || 'VS Code could not take the message.' };
  }
  try { fs.unlinkSync(file('request.json')); } catch {}
  return { ok: false, error: 'VS Code did not answer in time.' };
}

// ---------------------------------------------------------------- opening the window
// Chrome first: a fresh Edge profile shows its own sign-in / sync popup over
// the window (seen 2026-11-06). --browser <path> or MIRROR_BROWSER picks one.
function findAppBrowser() {
  const env = process.env;
  const chosen = opt('--browser', env.MIRROR_BROWSER || '');
  if (chosen) return chosen;
  const list = process.platform === 'win32' ? [
    path.join(env.ProgramFiles || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env['ProgramFiles(x86)'] || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(env.ProgramFiles || '', 'Microsoft/Edge/Application/msedge.exe'),
    path.join(env.ProgramFiles || '', 'BraveSoftware/Brave-Browser/Application/brave.exe'),
    path.join(env.LOCALAPPDATA || '', 'BraveSoftware/Brave-Browser/Application/brave.exe'),
  ] : process.platform === 'darwin' ? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
  ] : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable', 'brave-browser'];
  for (const p of list) {
    if (path.isAbsolute(p)) { if (fs.existsSync(p)) return p; continue; }
    const r = spawnSync('which', [p], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  return '';
}
function openWindow(url) {
  if (noOpen) return 'none';
  const browser = findAppBrowser();
  try {
    if (browser) {
      // A profile of its own, so it opens as a separate small app window.
      const profile = path.join(bridge, 'web_window');
      const flags = [`--app=${url}`, `--user-data-dir=${profile}`, '--window-size=440,720', '--no-first-run', '--no-default-browser-check', '--disable-sync'];
      // Edge signs a fresh profile in by itself and says so in a popup.
      if (/edge/i.test(path.basename(browser))) flags.push('--disable-features=msImplicitSignin,msEdgeSyncConsent');
      spawn(browser, flags, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
      return browser;
    }
    const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return cmd[0];
  } catch (e) { note(`could not open a window: ${e.message}`); return ''; }
}

// ---------------------------------------------------------------- server
async function main() {
  const old = readJson(instanceFile);
  if (old && old.pid !== process.pid && pidAlive(old.pid) && old.url) {
    // Reuse the copy that is already running, if it answers.
    const ok = await new Promise((done) => {
      const req = http.get(`${old.url.split('?')[0].replace(/\/$/, '')}/ping?t=${old.token}`, { timeout: 1500 }, (res) => { res.resume(); done(res.statusCode === 200); });
      req.on('error', () => done(false)); req.on('timeout', () => { req.destroy(); done(false); });
    });
    if (ok) {
      console.log(`MIRROR_WEB_URL ${old.url}`);
      if (!noOpen) openWindow(old.url);
      return;
    }
  }

  const token = crypto.randomBytes(18).toString('hex');
  // The design's icons (web_assets/) go into the page as data addresses,
  // byte for byte, so they need no address of their own.
  const page = fs.readFileSync(path.join(__dirname, 'mirror_web.html'), 'utf8').replace(/\{\{asset:([\w.-]+)\}\}/g, (all, name) => {
    try {
      const data = fs.readFileSync(path.join(__dirname, 'web_assets', name));
      return `data:${name.endsWith('.png') ? 'image/png' : 'image/svg+xml'};base64,${data.toString('base64')}`;
    } catch { return ''; }
  }).replace('{{i18n}}', () => {
    // The page's words in other languages (web_i18n.json; English is the key).
    try { return JSON.stringify(JSON.parse(fs.readFileSync(path.join(__dirname, 'web_i18n.json'), 'utf8'))).replace(/</g, '\\u003c'); } catch { return '{}'; }
  });
  const clients = new Set();
  let lastClientLeft = Date.now();
  let port = 0;

  // Phone over Wi-Fi (off until turned on from the page on this computer):
  // a second listener on this computer's home-network addresses, with its own
  // key, made new each time it is turned on and dead once it is turned off.
  const lan = { on: false, token: '', servers: [], hosts: new Set(), urls: [], firewall: null, seen: new Set() };
  const same = (a, b) => { const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  // Real Wi-Fi / network cable first, virtual adapters (WSL, Hyper-V, Docker ...) left out (lan.js).
  // MIRROR_LAN_ADDRESSES (tests): pretend these are the home-network addresses.
  const lanAddresses = () => process.env.MIRROR_LAN_ADDRESSES ? process.env.MIRROR_LAN_ADDRESSES.split(",") : lanHelp.pickAddresses().map((a) => a.ip);
  async function lanOn() {
    if (lan.on) return { ok: true };
    lan.token = crypto.randomBytes(24).toString('hex');
    lan.firewall = { checked: false, verdict: 'checking' };
    lanHelp.firewall((f) => { lan.firewall = f; note(`phone over Wi-Fi: firewall ${f.verdict} (network ${f.category || '?'})`); });
    const opened = [];
    for (const ip of lanAddresses()) {
      const srv = http.createServer(handle);
      try { await new Promise((done, fail) => { srv.once('error', fail); srv.listen(port, ip, done); }); opened.push({ srv, ip }); } catch (e) { note(`phone over Wi-Fi: ${ip} not opened (${e.code || e.message})`); }
    }
    if (!opened.length) return { ok: false, error: 'No home network found (is the Wi-Fi on?).' };
    lan.on = true; lan.servers = opened.map((o) => o.srv); lan.hosts = new Set(opened.map((o) => `${o.ip}:${port}`));
    lan.urls = opened.map((o) => `http://${o.ip}:${port}/?t=${lan.token}`);
    note(`phone over Wi-Fi on: ${opened.map((o) => o.ip).join(', ')}`);
    return { ok: true };
  }
  function lanOff() {
    for (const srv of lan.servers) { try { srv.close(); srv.closeAllConnections && srv.closeAllConnections(); } catch {} }
    for (const c of [...clients]) if (c.lan) { try { c.res.end(); } catch {} clients.delete(c); }
    lan.on = false; lan.token = ''; lan.servers = []; lan.hosts = new Set(); lan.urls = []; lan.firewall = null; lan.seen = new Set();
    note('phone over Wi-Fi off');
    return { ok: true };
  }

  const server = http.createServer(handle);
  async function handle(req, res) {
    const u = new URL(req.url, 'http://127.0.0.1');
    const sendJson = (code, value) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
    // Only this computer (or, when turned on, a phone on the home network),
    // only with the right key; the Host check stops other web pages from
    // reaching it through a renamed address.
    const host = String(req.headers.host || '');
    const local = req.socket.localAddress === '127.0.0.1' || req.socket.localAddress === '::ffff:127.0.0.1';
    if (local ? (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) : !(lan.on && lan.hosts.has(host))) return sendJson(403, { error: 'wrong host' });
    const key = u.searchParams.get('t') || req.headers['x-mirror-key'];
    if (!same(key, local ? token : lan.token)) return sendJson(403, { error: 'wrong key' });
    // Each phone noted once per switch-on, with the address it came from (proves a real Wi-Fi visit).
    if (!local && !lan.seen.has(req.socket.remoteAddress)) { lan.seen.add(req.socket.remoteAddress); note(`phone over Wi-Fi: ${String(req.socket.remoteAddress).replace(/^::ffff:/, '')} connected to ${host}`); }

    if (req.method === 'GET' && u.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:" });
      return res.end(page);
    }
    if (req.method === 'GET' && u.pathname === '/ping') return sendJson(200, { ok: true, pid: process.pid });
    if (req.method === 'GET' && u.pathname === '/state') return sendJson(200, state());
    if (req.method === 'GET' && u.pathname === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      const client = { res, last: '', lan: !local };
      clients.add(client); alive();
      req.on('close', () => { clients.delete(client); if (!clients.size) lastClientLeft = Date.now(); });
      return push(client);
    }
    if (req.method === 'POST') {
      // A header of our own: other web pages cannot send it without asking first.
      if (!req.headers['x-mirror-key']) return sendJson(403, { error: 'missing header' });
      let body = '';
      for await (const chunk of req) { body += chunk; if (body.length > 200000) return sendJson(413, { error: 'too big' }); }
      let data = {}; try { data = JSON.parse(body || '{}'); } catch { return sendJson(400, { error: 'bad JSON' }); }
      if (u.pathname === '/follow') { pinned = String(data.path || ''); note(pinned ? `following ${path.basename(pinned)}` : 'following the newest chat'); return sendJson(200, { ok: true }); }
      if (u.pathname === '/permission') return sendJson(200, answerPermission(data.action, data.message));
      if (u.pathname === '/question') return sendJson(200, answerQuestion(data));
      if (u.pathname === '/send') return sendJson(200, await send(data.text));
      // Send later: when the followed chat finishes, or at a time; or cancel one.
      if (u.pathname === '/outbox') {
        if (data.cancel) return sendJson(200, outbox.cancel(bridge, String(data.cancel)));
        const chat = chats.find((c) => c.path === (pinned || viewCache.path || ''));
        return sendJson(200, outbox.add(bridge, { text: data.text, chat, when: data.when, time: data.time }));
      }
      if (u.pathname === '/jump' && local) return sendJson(200, jump(String(data.path || '')));
      if (u.pathname === '/smart') {
        // Putting files back is only done from this computer.
        if (!local && /^(undo|keepFile)/.test(String(data.action))) return sendJson(200, { ok: false, error: 'Undo works only on the computer itself.' });
        return sendJson(200, smartAction(data));
      }
      // Auto-continue after a usage limit: switched only from this computer.
      if (u.pathname === '/autocontinue' && local) {
        const sf = process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
        const cur = readJson(sf) || {}; cur.autoContinue = !!data.on;
        writeJson(sf, cur); return sendJson(200, { ok: true, on: cur.autoContinue });
      }
      // Phone over Wi-Fi: turned on and off only from this computer.
      if (u.pathname === '/lan' && local) return sendJson(200, data.on ? await lanOn() : lanOff());
    }
    if (req.method === 'GET' && u.pathname === '/lan' && local) {
      return sendJson(200, { on: lan.on, urls: lan.urls, firewall: lan.firewall, phones: [...lan.seen].map((a) => String(a).replace(/^::ffff:/, '')), svg: lan.on && lan.urls[0] ? qrSvg(lan.urls[0], { ecc: 'M', margin: 4 }) : '' });
    }
    sendJson(404, { error: 'not found' });
  }

  function push(client) {
    let text; try { text = JSON.stringify(state()); } catch (e) { note(`state failed: ${e.message}`); return; }
    if (text === client.last) return;
    client.last = text;
    client.res.write(`data: ${text}\n\n`);
  }
  // Counts as an open player only while a window is connected.
  function alive() { if (clients.size) { try { fs.writeFileSync(file('player_alive.txt'), `mirror-web ${process.pid}`); } catch {} } }

  await new Promise((done, fail) => { server.once('error', fail); server.listen(Number(opt('--port', 0)), '127.0.0.1', done); });
  port = server.address().port;
  const url = `http://127.0.0.1:${port}/?t=${token}`;
  writeJson(instanceFile, { pid: process.pid, url, token, started: new Date().toISOString() });
  note(`started on port ${port}`);
  console.log(`MIRROR_WEB_URL ${url}`);

  setInterval(() => { for (const c of clients) push(c); }, 250);
  setInterval(() => { for (const c of clients) c.res.write(': ping\n\n'); }, 15000);
  setInterval(alive, 1000);
  // The plan's weekly usage for the usage bar (asks at most every 5 min,
  // shared with the other players through bridge/limits_try.txt).
  if (!process.env.MINI_PLAYER_NO_LIMITS) setInterval(() => limits.tick(bridge), 1000);
  setInterval(() => { try { if (Date.now() - lastScan > 1500) state(); autocontinue.tick(bridge, chats); outbox.tick(bridge, chats); } catch (e) { note(`auto-continue / outbox: ${e.message}`); } }, 1000);
  setInterval(() => {
    if (!stay && !clients.size && Date.now() - lastClientLeft > LINGER_MS) leave();
  }, 1000);

  const leave = () => {
    const now = readJson(instanceFile);
    if (now && now.pid === process.pid) { try { fs.unlinkSync(instanceFile); } catch {} }
    note('stopped');
    process.exit(0);
  };
  process.on('SIGINT', leave); process.on('SIGTERM', leave);
  const used = openWindow(url);
  if (used) note(`window opened with ${path.basename(used)}`);
}

main().catch((e) => { note(`failed: ${e.stack || e.message}`); console.error(e.message); process.exit(1); });
