#!/usr/bin/env node
// Mirror for Claude in a small app window, on Windows, macOS and Linux.
// Plain Node (18 or newer), nothing to install. A tiny web server on this
// computer only (127.0.0.1, secret key in the address) serves one page,
// which opens as an app window in Chrome, Edge, Brave or Chromium (or in the
// default browser when none of those is installed).
//
//   node mirror_web.js              open the window (reuses one already open)
//   node mirror_web.js --no-open    only start the server and print its address
//   node mirror_web.js --stay       keep running when the window is closed
//   node mirror_web.js --remote     also turn on "Phone anywhere" (tunnel.js):
//                                   the player at a public https address, for a
//                                   phone on mobile data; it keeps running while on
//
// Like the other players it reads Claude Code's own records
// (~/.claude/projects) and answers permission requests and questions through
// the same bridge files as the hooks (permission_hook.js, question_hook.js).
// It counts as an open player only while its window is connected, so the
// hooks never wait for a window nobody can see.
// Speed (2026-11-15): Node keeps the compiled code of this file and its helpers in cache/ (Node 22.1
// or newer; older ones skip it), ~50 ms less on each start of the player.
try { const m = require('module'); if (typeof m.enableCompileCache === 'function') m.enableCompileCache(require('path').join(__dirname, 'cache', 'node')); } catch {}
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { spawn, spawnSync, execFile } = require('child_process');
const scanner = require('./sessions_scan.js');
const limits = require('./limits.js');
// "Mirror for Claude <v> is out" (update.js): the line under the top bar, Update / Restart.
const updates = (() => { try { return require('./update.js'); } catch { return null; } })();
const runningVersion = (() => { try { return require('./package.json').version; } catch { return ''; } })();
const { qrSvg } = require('./qr.js');
const lanHelp = require('./lan.js');
const autocontinue = require('./autocontinue.js');
const notify = require('./notify.js');
const outbox = require('./outbox.js');
const { recent, fullOutput } = require('./record_view.js');
const bookmarks = require('./bookmarks.js');
const { recentCodex } = require('./agents_codex.js');
const smart = require('./smart.js');
const tunnel = require('./tunnel.js');
const autostart = require('./autostart.js');
const catalog = require('./catalog.js');
const dashboard = require('./dashboard.js');
const webpush = require('./webpush.js');
const appIcon = require('./app_icon.js');
const browsers = require('./browsers.js');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const bridge = opt('--bridge', process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge'));
const projects = opt('--projects', process.env.MINI_PLAYER_PROJECTS || path.join(configDir, 'projects'));
const noOpen = args.includes('--no-open');
// --games opens the mini games (games.html) instead of the player; --query adds to its
// address (theme, lang, game), --size w,h sizes its window (the Windows player docks it).
const gamesWanted = args.includes('--games');
const gamesAddress = (url) => { const q = String(opt('--query', '')).replace(/^[?&]+/, ''); return url.replace(/\/\?t=/, '/games?t=') + (q && /^[\w=&.,-]*$/.test(q) ? '&' + q : ''); };
// The options are also settings (buttons in every player's Settings, catalog.json):
// "browser" picks the browser, "browserStay" keeps the server after the window
// closes. A command-line option still wins (tests, start with the computer).
const ownSetting = (k) => { try { return JSON.parse(fs.readFileSync(process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json'), 'utf8'))[k]; } catch { return undefined; } };
const stayFlag = args.includes('--stay');
const stay = () => stayFlag || ownSetting('browserStay') === true;
const LINGER_MS = Number(opt('--linger-ms', 30000));   // stop this long after the window closes
scanner.configure({ projects, bridge });
// The smart engine (smart.js) reads the same folders as the scanner.
process.env.MINI_PLAYER_PROJECTS = projects; process.env.MINI_PLAYER_BRIDGE = bridge;
fs.mkdirSync(bridge, { recursive: true });

const file = (name) => path.join(bridge, name);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^ï»¿/, '')); } catch { return null; } };
const writeJson = (f, value) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(value)); fs.renameSync(`${f}.tmp`, f); };
function note(text) { try { fs.appendFileSync(file('log.txt'), `${new Date().toISOString()} [web] ${text}\n`); } catch {} }

// ---------------------------------------------------------------- one copy at a time
const instanceFile = file('mirror_web.json');
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

// ---------------------------------------------------------------- the picture sent to the window
let pinned = '';
let chats = []; let lastScan = 0;
let pastOpen = null;   // a past chat being read (Past chats), see openPast()
const viewCache = { path: '', size: -1, mtime: 0, items: [] };
function addonAlive() {
  try {
    return fs.readdirSync(bridge).some((n) => {
      if (!/^alive\.\d+\.json$/.test(n)) return false;
      // Read while the add-on rewrites it, the file is empty or half written: its time stamp
      // tells then (2026-11-15: such a read said "the add-on is not running" and refused a send).
      const a = readJson(file(n));
      if (a) return Date.now() - Number(a.time) < 6000;
      try { return Date.now() - fs.statSync(file(n)).mtimeMs < 6000; } catch { return false; }
    });
  } catch { return false; }
}
// The live chat list, read again when older than 0.4 s. Every action uses it fresh (2026-11-13:
// with no page connected it was never read, so Delete took a WORKING chat for a past one).
function freshChats() {
  if (Date.now() - lastScan > 400) { try { chats = scanner.scan(); } catch { chats = []; } lastScan = Date.now(); }
  // A past chat opened from Past chats (older than the live list): kept beside it while followed.
  if (pastOpen && pinned === pastOpen.path && !chats.some((c) => c.path === pastOpen.path)) chats = [...chats, pastOpen];
  return chats;
}
function state() {
  freshChats();
  // A new chat started on the page: its record (the first new chat of that folder) is followed
  // the moment it appears; an hour without one ends the wait.
  if (fresh) {
    // Only a record MADE after + was tapped (a chat merely missing from the list read at that
    // moment once took the new chat's place, 2026-11-15); without a creation time, its last change.
    const madeAfter = (c) => { try { const st = fs.statSync(c.path); return (st.birthtimeMs || st.mtimeMs) >= fresh.at - 1000; } catch { return false; } };
    const born = chats.find((c) => !fresh.known.has(c.path) && sameDir(c.cwd, fresh.cwd) && madeAfter(c));
    if (born) { pinned = born.path; note(`new chat appeared, following it: ${path.basename(born.path)}`); fresh = null; }
    else if (Date.now() - fresh.at > 3600000) fresh = null;
  }
  let mine = pinned ? chats.find((c) => c.path === pinned) : null;
  if (pinned && !mine) pinned = '';
  if (!mine && !fresh) mine = chats.slice().sort((a, b) => Date.parse(b.changed) - Date.parse(a.changed))[0] || null;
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
      return { past: !!c.past, path: c.path, id: c.id, title: c.title, project: c.project, cwd: c.cwd, state: now ? 'approval' : c.state, tag: now ? 'Approval' : c.tag, activity: now ? (permission ? `Allow? ${permission.words || permission.tool}` : 'Claude asks you a question') : c.activity, changed: c.changed, entrypoint: c.entrypoint, agent: c.agent || 'claude', helpers: c.helpers || [], diff: c.diff || null };
    }),
    followed: mine ? mine.path : '', pinned, items,
    // Replies of the followed chat that carry a bookmark (message ids; the same list as VS Code's).
    marked: mine && mine.agent !== 'codex' ? (() => { try { return [...bookmarks.marked(mine.id, mine.path)]; } catch { return []; } })() : [],
    fresh: fresh ? { project: fresh.project, cwd: fresh.cwd } : null,
    permission: permission ? { id: permission.id, tool: permission.tool, words: permission.words, input: permission.input, canAlways: !!permission.canAlways, cwd: permission.cwd, danger: permission.danger || [], secrets: permission.secrets || [] } : null,
    question: question && question.input ? { id: question.id, questions: question.input.questions || [] } : null,
    canSend: addonAlive(),
    hotkey: lastHotkey,
    limits: limits.read(bridge),
    // A newer version (bridge/update.json) and the version this server runs (the page
    // reloads itself when a restarted server runs another one).
    update: updates ? updates.read(bridge) : null,
    version: runningVersion,
    autoContinue: autocontinue.config().on,
    caps: (() => { try { return require('./caps.js').check(bridge); } catch { return null; } })(),
    // Quiet hours (notify.js): the page stays silent too.
    outbox: outbox.waiting(bridge).map((i) => ({ id: i.id, text: i.text.slice(0, 120), title: i.title, when: i.when, at: i.at })),
    quiet: (() => { const c = notify.config(); return { now: notify.quietNow(c), approval: c.quietAllowApproval !== false }; })(),
    // Model, cache clock and the smart line read Claude's records only.
    meta: mine && mine.agent !== 'codex' ? metaOf(mine.path) : null,
    smart: mine && mine.agent !== 'codex' ? smartOf(mine.path) : null,
    plain: mine && mine.agent !== 'codex' ? plainOf(mine, items, smartCache.path === mine.path ? smartCache.value : null, limits.read(bridge)) : null,
  };
}

// The followed chat's model and mode, as in the message box of Claude's panel.
const metaCache = { path: '', size: -1, value: null };
function prettyModel(id) {
  const m = /claude-([a-z]+)-(\d+)(?:-(\d))?/.exec(String(id || ''));
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : '';
}
// The names Claude's panel in VS Code (2.1.335) shows in its mode menu.
const MODES = { default: 'Manual', acceptEdits: 'Accept edits', plan: 'Plan', auto: 'Auto', bypassPermissions: 'Bypass permissions', dontAsk: 'Don’t ask' };
function metaOf(file) {
  let st; try { st = fs.statSync(file); } catch { return null; }
  if (metaCache.path === file && metaCache.size === st.size) return metaCache.value;
  const entries = smart.entriesOf(readTail(file, 300 * 1024));
  let model = ''; let mode = ''; let lastUser = ''; let lastReply = ''; let effort = '';
  for (let i = entries.length - 1; i >= 0 && (!model || !mode || !lastReply || !effort); i--) {
    const e = entries[i];
    if (!lastReply && e.type === 'assistant' && !e.isSidechain && e.timestamp) lastReply = e.timestamp;
    // The effort Claude's panel shows beside the model ("Opus 5.5 Medium").
    if (!effort && e.type === 'assistant' && !e.isSidechain && typeof e.effort === 'string' && e.effort) effort = e.effort[0].toUpperCase() + e.effort.slice(1);
    if (!model && e.type === 'assistant' && e.message && e.message.model && !/synthetic/.test(e.message.model)) model = e.message.model;
    if (!mode && e.permissionMode) mode = e.permissionMode;
    if (!lastUser && e.type === 'user' && typeof (e.message && e.message.content) === 'string') lastUser = e.timestamp || '';
  }
  const value = { model: prettyModel(model), effort: model ? effort : '', mode: MODES[mode] || mode || '', modeId: mode || 'default', host: process.platform, lastUser, lastReply };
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
    // In smart.js's kept worker thread (2026-12-03): a new node program every 4 s cost ~60 ms of
    // a core each time a page was open.
    smart.inWorker('status', file).then((s) => [null, s], (e) => [e, null]).then(([err, s]) => {
      smartCache.busy = false;
      if (smartCache.path !== file) return;
      try {
        if (err) throw err;
        smartCache.value = { working: s.working, estimate: s.estimate, task: s.task && { cost: s.task.cost, minutes: s.task.minutes, steps: s.task.steps }, chatCost: s.chatCost, context: s.context, block: s.block, alerts: s.alerts, summary: s.summary && { done: s.summary.done, minutes: s.summary.minutes, changed: s.summary.changed.length, created: s.summary.created.length, tests: s.summary.tests, cost: s.summary.cost } };
      } catch (e) { note(`smart status failed: ${(err && err.message) || e.message}`); }
    });
  }
  return smartCache.value;
}
// Plain words for the page (plain.js, the same words as the other players):
// status line, finished card, weekly forecast, money in the user's currency,
// and the optional evening line. Rates and the day's total are looked up at
// most once a day / every 5 minutes, in the background.
const plain = require('./plain.js');
const plainCache = { ratesAt: 0, rates: null, dayAt: 0, day: null };
function plainOf(mine, items, sm, lim) {
  const cfg = catalog.view();
  if (Date.now() - plainCache.ratesAt > 3600000) {
    plainCache.ratesAt = Date.now();
    plain.rates(bridge, cfg.internetLookups !== false).then((r) => { plainCache.rates = r || null; }, () => {});
  }
  if (cfg.eveningLine && Date.now() - plainCache.dayAt > 300000) {
    plainCache.dayAt = Date.now();
    execFile(process.execPath, ['-e', "const u=require('./usage_scan.js'),s=require('./smart.js');const r=u.scan();let c=0;const by=(r.todayUsage&&r.todayUsage.byModel)||{};for(const m in by){const x=by[m];c+=s.costOf('claude-'+m,{input_tokens:x.input,output_tokens:x.output,cache_read_input_tokens:x.cacheRead,cache_creation_input_tokens:x.cacheWrite});}console.log(JSON.stringify({cost:c,chats:(r.sessions||[]).filter((x)=>String(x.last||'').startsWith(r.today)).length}))"], { cwd: __dirname, timeout: 60000, windowsHide: true }, (err, out) => { try { plainCache.day = JSON.parse(String(out).trim().split(String.fromCharCode(10)).pop()); } catch {} });
  }
  const cur = cfg.currency && cfg.currency !== 'auto' ? cfg.currency : plain.currencyFor();
  const rate = cur === 'USD' ? 1 : plainCache.rates && plainCache.rates[cur];
  const lastTool = [...(items || [])].reverse().find((i) => i.kind === 'tool');
  const status = mine ? plain.statusLine({ state: mine.state, activity: (lastTool && lastTool.step && plain.say(lastTool.step)) || mine.activity, minutes: sm && sm.task ? sm.task.minutes : 0, error: mine.error }) : null;
  if (status && mine.state === 'working' && lastTool && lastTool.step) status.step = lastTool.step;
  return {
    status,
    finished: mine && mine.state !== 'working' && sm && sm.summary ? plain.finishedCard({ done: sm.summary.done, minutes: sm.summary.minutes, changed: Array(sm.summary.changed).fill(0), created: Array(sm.summary.created).fill(0), tests: sm.summary.tests }) : null,
    forecast: lim && lim.seven_day ? plain.limitForecast(lim.seven_day) : null,
    money: { currency: rate ? cur : 'USD', rate: rate || 1 },
    evening: cfg.eveningLine && plainCache.day && new Date().getHours() >= 17 ? { chats: plainCache.day.chats, usd: plainCache.day.cost } : null,
    expert: !!cfg.expertView,
  };
}
// The smart menu: hand-off note, search, export, weekly report, undo.
function openFile(f) {
  // Only the person's own player opens files on the screen; a test copy (its own bridge folder)
  // never does (a weekly report once opened in Chrome on the desktop during a button test).
  if (path.resolve(bridge).toLowerCase() !== path.resolve(__dirname, 'bridge').toLowerCase() || process.env.MIRROR_NO_OPEN === '1') { note(`would open ${path.basename(f)} (test copy: not opened)`); return; }
  try {
    const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', f]] : process.platform === 'darwin' ? ['open', [f]] : ['xdg-open', [f]];
    const p = spawn(cmd[0], cmd[1], { detached: true, stdio: 'ignore', windowsHide: true });
    p.on('error', (e) => note(`could not open ${path.basename(f)}: ${e.message}`));   // no xdg-open: never crash the server
    p.unref();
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
// The followed chat saved as a PDF by `node smart.js export` in its own program (see /smart).
// The page is made by `node smart.js export-page` (a big record takes a moment, off this thread)
// and printed by the browser kept open by pdf_printer.js (starting a browser for every PDF took
// 2-3 s); when that cannot print, `node smart.js export` makes it the old way.
async function exportApart(format) {
  const followed = pinned || viewCache.path;
  if (!followed) return { ok: false, error: 'No chat to save yet.' };
  try { require('./pdf_printer.js').warm({ bridge }); } catch {}   // starts while the page is made
  try {
    const page = await new Promise((done, fail) => execFile(process.execPath, [path.join(__dirname, 'smart.js'), 'export-page', followed, format], { windowsHide: true, timeout: 120000, maxBuffer: 1024 * 1024 }, (e, so) => {
      let p = null; try { p = JSON.parse(String(so || '').trim().split(/\r?\n/).pop()); } catch {}
      if (e || !p || !p.html || !p.pdf) fail(new Error((p && p.error) || (e && e.message) || 'no page')); else done(p);
    }));
    try { await require('./pdf_printer.js').print(page.html, page.pdf, { bridge }); } finally { try { fs.unlinkSync(page.html); } catch {} }
    if (fs.existsSync(page.pdf)) { note(`chat saved: ${page.pdf}`); return { ok: true, file: page.pdf }; }
  } catch (e) { note(`PDF printer: ${e.message}; made the old way`); }
  return exportOldWay(followed, format);
}
function exportOldWay(followed, format) {
  return new Promise((done) => execFile(process.execPath, [path.join(__dirname, 'smart.js'), 'export', followed, format], { windowsHide: true, timeout: 120000, maxBuffer: 1024 * 1024 }, (e, so) => {
    const last = String(so || '').trim().split(/\r?\n/).pop() || '';
    let err = ''; try { err = (JSON.parse(last) || {}).error || ''; } catch {}
    if (!e && last && !err && fs.existsSync(last)) { note(`chat saved: ${last}`); return done({ ok: true, file: last }); }
    done({ ok: false, error: err || (e && e.killed ? 'Making the PDF took too long.' : (e && e.message) || 'The PDF could not be made.') });
  }));
}
// Claude Code's checkpoints (checkpoints.js) in their own program: a big record and its diffs
// take a moment, and the server keeps answering meanwhile.
function checkpointRun(args) {
  return new Promise((done) => execFile(process.execPath, [path.join(__dirname, 'checkpoints.js'), ...args], { windowsHide: true, timeout: 60000, maxBuffer: 8 * 1024 * 1024 }, (e, so) => {
    const last = String(so || '').trim().split(/\r?\n/).pop() || '';
    try { done(JSON.parse(last)); } catch { done({ ok: false, error: (e && e.message) || 'It did not answer.' }); }
  }));
}
// One request at a time to the add-on (bridge/request.json, answered in ack.json). A request
// not taken yet (a message just sent from here or from the Windows player) is never written
// over: the next one waits until the add-on has taken it (2026-12-04: opening a fork could
// replace a message sent a moment before, and that message was lost). A request left over by a
// program that ended (older than 15 s) does not block. After no answer only our own request
// is taken back, never another one written meanwhile.
// Answers { ack, ms } | { busy: true } | { late: true }.
const nap = (ms) => new Promise((r) => setTimeout(r, ms));
let addonLine = Promise.resolve();
function addonRequest(fields, waitMs) {
  const run = addonLine.then(() => addonRequestNow(fields, waitMs));
  addonLine = run.catch(() => {});
  return run;
}
async function addonRequestNow(fields, waitMs) {
  const req = file('request.json');
  const since = Date.now();
  for (;;) {
    let st = null; try { st = fs.statSync(req); } catch {}
    if (!st || Date.now() - st.mtimeMs > 15000) break;
    if (Date.now() - since > 5000) return { busy: true };
    await nap(15);
  }
  writeJson(req, fields);
  const started = Date.now();
  while (Date.now() - started < waitMs) {
    await nap(15);
    const ack = readJson(file('ack.json'));
    if (ack && ack.id === fields.id) return { ack, ms: Date.now() - started };
  }
  const left = readJson(req); if (left && left.id === fields.id) { try { fs.unlinkSync(req); } catch {} }
  return { late: true };
}
const BUSY = 'VS Code is still busy with the last request. Try again in a moment.';
const LATE = 'VS Code did not answer in time.';
// Asks the add-on in the chat's own VS Code window to do something (open a chat) and waits for its answer.
async function askAddon(fields, cwd) {
  if (!addonAlive()) return { ok: false, error: 'The VS Code add-on is not running. Run node install.js, then reload VS Code.' };
  const id = `web-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const r = await addonRequest({ id, text: '', ...fields, cwd }, 10000);
  if (!r.ack) return { ok: false, error: r.busy ? BUSY : LATE };
  return r.ack.ok ? { ok: true } : { ok: false, error: r.ack.error || 'VS Code could not do it.' };
}
const stillWorking = (chat) => chat.state === 'working' || chat.state === 'compacting';
async function rewindChat(chat, data) {
  if (stillWorking(chat)) return { ok: false, error: 'Claude is still working. Rewind once it has finished.' };
  const r = await checkpointRun(['rewind', chat.path, String(data.uuid || ''), String(data.id || '')]);
  note(`rewind ${path.basename(chat.path)} to ${data.uuid}: ${JSON.stringify(r)}`);
  return r;
}
// "Fork session from here" (and "Fork session and rewind code": the rewind first, with its preview id).
async function forkChat(chat, data) {
  if (stillWorking(chat)) return { ok: false, error: 'Claude is still working. Fork the session once it has finished.' };
  if (data.id) { const r = await rewindChat(chat, data); if (!r.ok) return r; }
  const f = await checkpointRun(['fork', chat.path, String(data.uuid || '')]);
  note(`fork ${path.basename(chat.path)} at ${data.uuid}: ${JSON.stringify({ ok: f.ok, sessionId: f.sessionId, fresh: f.fresh, error: f.error })}`);
  if (!f.ok) return f;
  const cwd = f.cwd || chat.cwd;
  const open = f.fresh ? await askAddon({ text: f.text, newChat: true, draft: true }, cwd) : await askAddon({ text: f.text, openSession: f.sessionId }, cwd);
  return { ok: true, sessionId: f.sessionId || '', title: f.title || '', opened: open.ok, error: open.ok ? '' : open.error };
}
// Every call runs in smart.js's worker thread (git, big records): the server keeps answering
// every page and the live link meanwhile (2026-12-03: these froze it 0.1 to 1 s a click).
async function smartAction(data) {
  const followed = pinned || viewCache.path;
  const chat = chats.find((c) => c.path === followed);
  const run = smart.inWorker;
  try {
    switch (data.action) {
      case 'handoff': return { ok: true, text: await run('handoff', followed) };
      case 'search': return { ok: true, hits: await run('search', String(data.q || ''), 60) };
      case 'export': { const f = await run('exportChat', followed, data.format === 'md' || data.format === 'story' ? data.format : 'pdf'); note(`chat saved: ${f}`); return { ok: true, file: f }; }
      case 'weekly': { const f = await run('weekly'); openFile(f); return { ok: true, file: f }; }
      case 'summary': return { ok: true, summary: await run('summary', followed) };
      case 'snapshots': return { ok: true, list: chat && chat.cwd ? await run('snapshots', chat.cwd) : [] };
      case 'undoPreview': return { ok: true, preview: await run('undoPreview', String(data.id || '')) };
      case 'undo': { const r = await run('undo', String(data.id || '')); note(`undo ${data.id}: ${JSON.stringify(r)}`); return { ok: true, result: r }; }
      // The last task's changes, file by file (newest snapshot of the chat's project; a named one needs no list).
      case 'changes': { const list = !data.id && chat && chat.cwd ? await run('snapshots', chat.cwd) : []; const id = String(data.id || (list[0] && list[0].id) || ''); if (!id) return { ok: false, error: 'No snapshot yet for this project. One is saved each time you send Claude a message in a git project.' }; return { ok: true, changes: await run('changes', id) }; }
      case 'keepFile': return smart.keepFile(String(data.id || ''), String(data.file || ''));
      case 'undoFile': { const r = await run('putBack', String(data.id || ''), String(data.file || '')); note(`put back ${data.file}: ${JSON.stringify(r)}`); return r; }
      // The round arrow beside a message of yours (as Claude's panel in VS Code): Claude Code's own
      // checkpoints (checkpoints.js). The preview first; the rewind / fork only after the page asked.
      case 'rewindPreview': return chat ? await checkpointRun(['rewind-preview', chat.path, String(data.uuid || '')]) : { ok: false, error: 'No chat.' };
      case 'rewindCode': return chat ? await rewindChat(chat, data) : { ok: false, error: 'No chat.' };
      case 'forkChat': return chat ? await forkChat(chat, data) : { ok: false, error: 'No chat.' };
      // Bookmarked replies: the same list as Claude's panel in VS Code (bookmarks.js).
      case 'bookmark': { if (!chat) return { ok: false, error: 'No chat.' }; const r = bookmarks.set(chat.id, String(data.uuid || ''), data.on === undefined ? undefined : !!data.on, String(data.time || ''), chat.path); note(`bookmark ${data.uuid}: ${r.on ? 'on' : 'off'}`); return { ok: true, on: r.on }; }
      case 'bookmarks': {
        if (!chat) return { ok: true, list: [] };
        const list = bookmarks.list(chat.id); const words = bookmarks.texts(chat.path, list.map((b) => b.uuid));
        return { ok: true, list: list.map((b) => ({ uuid: b.uuid, mid: bookmarks.midOf(chat.path, b.uuid), at: b.writtenAt || b.addedAt, text: words[b.uuid], first: words[b.uuid] === null ? null : bookmarks.firstLine(words[b.uuid]) })) };
      }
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
// `to`: the chat the page wrote it for ({ path } or { fresh: true }); without it, the followed chat.
async function send(text, to) {
  text = String(text || '').trim();
  if (!text) return { ok: false, error: 'Nothing to send.' };
  if (!addonAlive()) return { ok: false, error: 'The VS Code add-on is not running. Run node install.js, then reload VS Code.' };
  to = to || {};
  // The "+" itself may not have arrived (a phone's dead connection, 2026-11-15): the first message
  // names the new chat's folder, and it is started here, but only in the folder of a chat we list.
  if (to.fresh && !fresh && to.cwd) { freshChats(); const c = chats.find((x) => x.cwd && sameDir(x.cwd, to.cwd)); if (c) startFresh(c); }
  if (to.fresh && !fresh) return { ok: false, error: 'That new chat was closed (another chat was picked). Press + to start a new one.' };
  if (to.fresh || (fresh && !to.path)) return sendFresh(text);
  const id = `web-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  // The chat's folder lets the VS Code window that has it open take the message. Without
  // it any window could take it and type it into another project's chat: refused.
  freshChats();
  const chat = chats.find((c) => c.path === (to.path || pinned || (viewCache.path || '')));
  if (!chat) return { ok: false, error: to.path ? 'That chat is not on this computer any more.' : 'No chat to send to: pick one in the chat list.' };
  if (!chat.cwd) return { ok: false, error: "This chat's folder is not known, so it cannot be sent safely. Type it in the chat itself." };
  // 30 / 30 ms: the waits proven on the Windows player (15 of 15 messages arrived, 2026-10-12).
  const r = await addonRequest({ id, text, submit: true, cwd: chat ? chat.cwd : '', focusDelayMs: 30, pasteDelayMs: 30 }, 8000);
  if (!r.ack) return { ok: false, error: r.busy ? BUSY : LATE };
  return r.ack.ok ? { ok: true } : { ok: false, error: r.ack.error || 'VS Code could not take the message.' };
}

// A past chat (Past chats): a record directly in a project folder of Claude's projects
// folder (real paths), shown as an idle chat while it is followed.
function openPast(file) {
  try {
    const real = (p) => { let x = path.resolve(p); try { x = fs.realpathSync.native(x); } catch {} return process.platform === 'linux' ? x : x.toLowerCase(); };
    const full = path.resolve(file); const st = fs.statSync(full);
    if (!st.isFile() || !/\.jsonl$/i.test(full) || real(path.dirname(real(path.dirname(full)))) !== real(projects) || real(path.dirname(path.dirname(full))) !== real(projects)) return null;
    const r = require('./past_chats.js').look(full, st.size);
    const project = r.cwd ? r.cwd.split(/[\\/]/).filter(Boolean).pop() : path.basename(path.dirname(full));
    pastOpen = { id: path.basename(full, '.jsonl'), path: full, title: r.customTitle || r.aiTitle || r.first || project, project, cwd: r.cwd || '', state: 'idle', tag: 'Past', activity: 'A past chat', changed: new Date(st.mtimeMs).toISOString(), rank: 9, past: true };
    return pastOpen;
  } catch { return null; }
}

// Browser / phone (2026-11-15): "+" switches the page at once to an empty new chat of the followed
// chat's project ('fresh'); the first message opens Claude's new tab WITH that text in its box and
// sends it there (add-on: newChat + text), so it can never land in the chat that was open. The page
// then follows the new chat's record by itself (state(): the first chat of that folder that was
// not there before). Before, "+" opened an empty tab in VS Code and the phone stayed on the old chat.
let fresh = null;   // { cwd, project, at, known: Set of chat paths at that moment }
const sameDir = (a, b) => { const n = (p) => { let x = path.resolve(String(p || '')); try { x = fs.realpathSync.native(x); } catch {} x = x.replace(/[\\/]+$/, ''); return process.platform === 'linux' ? x : x.toLowerCase(); }; return !!a && !!b && n(a) === n(b); };
function startFresh(inChat) {
  freshChats();
  const chat = inChat || (fresh && { cwd: fresh.cwd, project: fresh.project }) || chats.find((c) => c.path === (pinned || (viewCache.path || '')));
  if (!chat || !chat.cwd) return { ok: false, error: 'No project to open it in: pick a chat in the chat list first.' };
  fresh = { cwd: chat.cwd, project: chat.project || path.basename(chat.cwd), at: Date.now(), known: new Set(chats.map((c) => c.path)) };
  pastOpen = null; pinned = '';
  note(`new chat started on the page (${fresh.project})`);
  return { ok: true, project: fresh.project, fresh: true };
}
async function sendFresh(text) {
  const id = `web-new-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const r = await addonRequest({ id, text, newChat: true, submit: true, cwd: fresh.cwd }, 15000);
  if (!r.ack) return { ok: false, error: r.busy ? BUSY : LATE };
  const ack = r.ack;
  note(`new chat: first message ${ack.ok ? 'sent' : 'failed ' + (ack.error || '')} (${r.ms} ms)`);
  return ack.ok ? { ok: true, ms: r.ms } : { ok: false, error: ack.error || 'VS Code could not open the new chat.' };
}


// Stop Claude (Escape) or switch its mode (Shift+Tab): the add-on puts the
// cursor in Claude's box of the followed chat's window and presses the key.
async function sendKey(key) {
  if (key !== 'escape' && key !== 'shift+tab') return { ok: false, error: 'Unknown key.' };
  if (!addonAlive()) return { ok: false, error: 'The VS Code add-on is not running. Run node install.js, then reload VS Code.' };
  const id = `web-key-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
  const chat = chats.find((c) => c.path === (pinned || (viewCache.path || '')));
  // Stop / mode only in the followed chat's own window (never another project's).
  if (!chat || !chat.cwd) return { ok: false, error: 'No chat to send the key to: pick one in the chat list.' };
  const r = await addonRequest({ id, text: '', key, cwd: chat.cwd, focusDelayMs: 60 }, 8000);
  if (!r.ack) return { ok: false, error: r.busy ? BUSY : LATE };
  const ack = r.ack;
  note(`key ${key}: ${ack.ok ? 'pressed' : 'failed ' + (ack.error || '')}`);
  return ack.ok ? { ok: true } : { ok: false, error: ack.error || 'VS Code could not press the key.' };
}

// Live preview: a picture of a web page (smart.js shot runs a headless browser;
// in a child process, so the server keeps answering for its 2 to 3 s).
let previewBusy = false;
async function previewShot(url) {
  if (!/^https?:\/\/[^\s]+$/.test(url)) return { ok: false, error: 'Type a web address (http://... or https://...).' };
  if (previewBusy) return { ok: false, error: 'Taking a picture of the page...' };
  previewBusy = true;
  const out = path.join(os.tmpdir(), `mirror-preview-${process.pid}-${Date.now()}.png`);
  try {
    const r = await new Promise((done) => execFile(process.execPath, [path.join(__dirname, 'smart.js'), 'shot', url, out, '1280', '800'], { windowsHide: true, timeout: 45000 }, (e, so) => done({ e, so })));
    if (!fs.existsSync(out)) { let why = ''; try { why = JSON.parse(r.so).error || ''; } catch {} return { ok: false, error: why || 'The page could not be pictured (is it running?).' }; }
    return { ok: true, data: `data:image/png;base64,${fs.readFileSync(out).toString('base64')}` };
  } finally { previewBusy = false; try { fs.unlinkSync(out); } catch {} }
}

// Shortcuts anywhere (Ctrl+Alt + M D S P Q V) for the browser player, on
// Windows: a hidden key listener (hotkeys_helper.ps1) while a page on this
// computer wants them. When the Windows player is open it holds these keys
// itself; the listener then simply cannot take them (RegisterHotKey fails).
let lastHotkey = null;
let hotkeyChild = null;
function hotkeysWanted(on) {
  if (process.platform !== 'win32' || process.env.MIRROR_NO_HOTKEYS === '1') return;
  // Only the person's own player (its own bridge folder) holds keys of the whole computer, never a test copy.
  if (path.resolve(bridge).toLowerCase() !== path.resolve(__dirname, 'bridge').toLowerCase()) return;
  if (!on) { if (hotkeyChild) { try { hotkeyChild.kill(); } catch {} hotkeyChild = null; note('shortcuts anywhere: off'); } return; }
  if (hotkeyChild) return;
  let child;
  try { child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'hotkeys_helper.ps1'), '-Parent', String(process.pid)], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }); } catch { return; }
  child.on('error', () => { if (hotkeyChild === child) hotkeyChild = null; }); hotkeyChild = child; let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      const m = /^key ([MDSPQV])$/.exec(line);
      if (m) { lastHotkey = { key: m[1], at: Date.now() }; raiseAppWindow(); if (typeof kickAll === 'function') kickAll(); }
      else if (line) note(`shortcuts anywhere: ${line}`);
    }
  });
  child.on('exit', () => { if (hotkeyChild === child) hotkeyChild = null; });
  note('shortcuts anywhere: on');
}
let kickAll = null;
let restartSelf = () => {};   // set once the server listens (after an update)
// The player's app window to the front (Ctrl+Alt+M and the others open it).
function raiseAppWindow() {
  if (process.platform !== 'win32') return;
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'vscode_button', 'keys_windows.ps1'), '-Raise', 'Mirror for Claude', '-Exe', path.basename(findAppBrowser().path || 'chrome.exe').replace(/\.exe$/i, '')], { windowsHide: true, timeout: 8000 }, () => {});
}

// A picture or file for the next message (pasted, chosen, dropped or snipped in
// the page): saved under attachments\ (the Windows player's folder for the same;
// it clears files older than 7 days), its location goes into the message text.
const attachDir = () => process.env.MINI_PLAYER_ATTACHMENTS || path.join(__dirname, 'attachments');
function saveAttachment(data) {
  const raw = String(data.data || '');
  const m = /^data:([^;,]*)(;base64)?,(.*)$/s.exec(raw);
  if (!m || !m[2]) return { ok: false, error: 'Not a file.' };
  const buf = Buffer.from(m[3], 'base64');
  if (!buf.length) return { ok: false, error: 'The file is empty.' };
  if (buf.length > 20 * 1024 * 1024) return { ok: false, error: 'That file is too big (at most 20 MB).' };
  const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' }[m[1]] || '';
  let name = path.basename(String(data.name || '')).replace(/[^\w.\- ()]+/g, '_').replace(/^\.+/, '').slice(0, 80) || `picture${ext || '.bin'}`;
  if (ext && !/\.\w{1,5}$/.test(name)) name += ext;
  const dir = attachDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const out = path.join(dir, `${stamp}-${name}`);
    fs.writeFileSync(out, buf);
    // Old ones go after 7 days, as in the Windows player.
    for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); try { if (Date.now() - fs.statSync(p).mtimeMs > 7 * 864e5) fs.unlinkSync(p); } catch {} }
    note(`attachment saved (${buf.length} bytes)`);
    return { ok: true, path: out, name };
  } catch (e) { return { ok: false, error: `Could not save it (${e.message}).` }; }
}

// ---------------------------------------------------------------- opening the window
// The browser comes from the "Browser" setting (browsers.js: chosen one first, else
// Chrome, Edge, Brave, Vivaldi, Chromium, Firefox, Opera, else the default browser).
// MIRROR_BROWSER (a path; tests) still wins.
function findAppBrowser() {
  const chosen = opt('--browser', process.env.MIRROR_BROWSER || '');
  const pick = chosen || String(ownSetting('browser') || 'auto');
  return browsers.pick(pick);
}
function openWindow(url) {
  if (noOpen) return 'none';
  const b = findAppBrowser();
  try {
    // An app-window browser gets a profile of its own, so it opens as a separate small window
    // (the games one more of their own, so their window size and place never mix with the player's).
    const size = /^\d{3,4},\d{3,4}$/.test(String(opt('--size', ''))) ? opt('--size', '') : '';
    const [cmd, list] = browsers.launch(b, url, path.join(bridge, gamesWanted ? 'web_games' : 'web_window'), process.platform, { size });
    const p = spawn(cmd, list, { detached: true, stdio: 'ignore', windowsHide: cmd === 'cmd' });
    // No browser and no xdg-open (SSH, a server): say plainly where to go.
    p.on('error', (e) => { note(`could not open ${b.kind}: ${e.message}`); console.log(`No browser could be opened here; open this address in a browser: ${url}`); });
    p.unref();
    note(`window opened with ${b.kind}${b.path ? ` (${b.path})` : ''}`);
    return b.path || cmd;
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
      // --remote (start at sign-in) asks the running copy to turn the remote on.
      if (args.includes('--remote')) {
        await new Promise((done) => {
          const req = http.request(`${old.url.split('?')[0].replace(/\/$/, '')}/remote?t=${old.token}`, { method: 'POST', timeout: 5000, headers: { 'Content-Type': 'application/json', 'X-Mirror-Key': old.token } }, (res) => { res.resume(); res.on('end', done); });
          req.on('error', done); req.on('timeout', () => { req.destroy(); done(); }); req.end(JSON.stringify({ on: true }));
        });
      }
      console.log(`MIRROR_WEB_URL ${gamesWanted ? gamesAddress(old.url) : old.url}`);
      if (!noOpen) openWindow(gamesWanted ? gamesAddress(old.url) : old.url);
      return;
    }
  }

  // Restarted after an update (/update restart): the same key, so the open page connects again by itself.
  const token = /^[0-9a-f]{36}$/.test(String(process.env.MIRROR_WEB_KEY || '')) ? process.env.MIRROR_WEB_KEY : crypto.randomBytes(18).toString('hex');
  delete process.env.MIRROR_WEB_KEY;
  let pageWords = {};   // web_i18n.json, read while the page is built; served one language at a time (/words)
  const wordsCache = new Map();
  // The design's icons (web_assets/) go into the page as data addresses,
  // byte for byte, so they need no address of their own.
  const page = fs.readFileSync(path.join(__dirname, 'mirror_web.html'), 'utf8').replace(/\{\{asset:([\w.-]+)\}\}/g, (all, name) => {
    try {
      const data = fs.readFileSync(path.join(__dirname, 'web_assets', name));
      return `data:${name.endsWith('.png') ? 'image/png' : 'image/svg+xml'};base64,${data.toString('base64')}`;
    } catch { return ''; }
  }).replace('{{more}}', () => {
    // The buttons and settings from the shared list (catalog.json).
    try { return fs.readFileSync(path.join(__dirname, 'mirror_web_more.js'), 'utf8').replace(/<\/script/gi, '<\\/script'); } catch { return ''; }
  }).replace('{{i18nhave}}', () => {
    // The page's words in other languages (web_i18n.json; English is the key). Speed (2026-11-15):
    // all 9 were 874 KB of the 1.1 MB page, read by the phone on every open; the page now gets only
    // the list of languages and loads the ONE it shows from /words (English needs none).
    try { pageWords = JSON.parse(fs.readFileSync(path.join(__dirname, 'web_i18n.json'), 'utf8')); } catch { pageWords = {}; }
    return JSON.stringify(Object.keys(pageWords).filter((k) => /^[a-z]{2}$/.test(k)));
  }).replace('{{welcome}}', () => {
    // First-run tour and the sample chat; tests turn both off (MIRROR_TEST_QUIET=1) unless they test them.
    const quiet = process.env.MIRROR_TEST_QUIET === '1';
    return JSON.stringify({ tour: !quiet, demo: !quiet });
  }).replace('{{welcomejs}}', () => {
    try { return fs.readFileSync(path.join(__dirname, 'mirror_web_welcome.js'), 'utf8').replace(/<\/script/gi, '<\\/script'); } catch { return ''; }
  }).replace('{{plainjs}}', () => {
    try { return fs.readFileSync(path.join(__dirname, 'mirror_web_plain.js'), 'utf8').replace(/<\/script/gi, '<\\/script'); } catch { return ''; }
  }).replace('{{palettejs}}', () => {
    // Ctrl+K command palette: the shared finder (palette.js) and the page's box.
    try { return ['palette.js', 'mirror_web_palette.js', 'timeline.js', 'mirror_web_timeline.js', 'mirror_web_words.js', 'mirror_web_send.js', 'mirror_web_chats.js', 'mirror_web_devices.js', 'mirror_web_header.js'].map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n').replace(/<\/script/gi, '<\\/script'); } catch { return ''; }
  });
  // games.html with the same words and logo as the page; built again only when it changes.
  // Speed (2026-11-09): only ONE language, and only the words the games use (all 9 languages made
  // the page 610 KB on every open); sent gzipped with an ETag, so a second open costs a 304.
  let gamesCache = { at: 0, src: '', words: {}, langs: new Map() };
  const gamesPage = (want) => {
    const f = path.join(__dirname, 'games.html');
    let at = 0; try { at = fs.statSync(f).mtimeMs + fs.statSync(path.join(__dirname, 'web_i18n.json')).mtimeMs; } catch { return null; }
    if (gamesCache.at !== at) {
      const src = fs.readFileSync(f, 'utf8').replace(/\{\{asset:([\w.-]+)\}\}/g, (all, name) => { try { return `data:${name.endsWith('.png') ? 'image/png' : 'image/svg+xml'};base64,${fs.readFileSync(path.join(__dirname, 'web_assets', name)).toString('base64')}`; } catch { return ''; } });
      let words = {}; try { words = JSON.parse(fs.readFileSync(path.join(__dirname, 'web_i18n.json'), 'utf8')); } catch {}
      gamesCache = { at, src, words, langs: new Map() };
    }
    const lang = gamesCache.words[want] ? want : 'en';
    if (!gamesCache.langs.has(lang)) {
      const table = {};
      if (lang !== 'en') { const all = gamesCache.words[lang]; table[lang] = {}; for (const k of Object.keys(all)) if (gamesCache.src.includes(k)) table[lang][k] = all[k]; }
      const LT = String.fromCharCode(92) + 'u003c';
      const html = gamesCache.src.replace('{{i18n}}', () => JSON.stringify(table).split('<').join(LT));
      gamesCache.langs.set(lang, { html, gz: require('zlib').gzipSync(Buffer.from(html), { level: 9 }), tag: `"g${crypto.createHash('sha1').update(html).digest('hex').slice(0, 20)}"` });
    }
    return gamesCache.langs.get(lang);
  };
  // The language for the games: ?lang= (the players pass theirs), else the browser's own.
  const gamesLang = (u, req) => {
    const q = String(u.searchParams.get('lang') || '');
    if (/^[a-z]{2}$/.test(q)) return q;
    for (const part of String(req.headers['accept-language'] || '').split(',')) { const l = part.trim().slice(0, 2).toLowerCase(); if (l === 'en' || gamesCache.words[l]) return l; }
    return 'en';
  };
  const pageHash = crypto.createHash('sha1').update(page).digest('hex').slice(0, 20);
  const pageTag = `"${pageHash}"`;
  // Speed (2026-11-15): squeezing the 1.1 MB page took ~95 ms of every start, the phone waiting
  // after a restart. It is kept in cache/ under its fingerprint; only a changed page is squeezed.
  const pageGz = (() => {
    const dir = path.join(__dirname, 'cache'); const f = path.join(dir, `page-${pageHash}.gz`);
    try { const b = fs.readFileSync(f); if (require('zlib').gunzipSync(b).length === Buffer.byteLength(page)) return b; } catch {}
    const gz = require('zlib').gzipSync(Buffer.from(page), { level: 9 });
    try { fs.mkdirSync(dir, { recursive: true }); for (const o of fs.readdirSync(dir)) if (/^page-[0-9a-f]{20}\.gz$/.test(o) && o !== path.basename(f)) fs.rmSync(path.join(dir, o), { force: true }); fs.writeFileSync(f + '.part', gz); fs.renameSync(f + '.part', f); } catch {}
    return gz;
  })();
  const clients = new Set();
  const net = { ok: true };   // internet on this computer (netCheck below)
  let lastClientLeft = Date.now();
  let lastLocalAsk = 0;
  let port = 0;

  // Phone over Wi-Fi (off until turned on): a second listener on this
  // computer's home-network addresses, with its own key. Key and port are kept
  // in bridge/lan.json, so a phone that connected once keeps working after the
  // player or the computer restarts (no new QR code), until "New key". Once
  // turned on it stays on (setting "lan"), also after a restart.
  const lan = { on: false, token: '', port: 0, servers: [], hosts: new Set(), urls: [], firewall: null, seen: new Set() };
  const REMOTE_ONLY_HERE = 'From the internet this can only be changed on the computer itself.';
  const same = (a, b) => { const x = Buffer.from(String(a || '')); const y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  // Real Wi-Fi / network cable first, virtual adapters (WSL, Hyper-V, Docker ...) left out (lan.js).
  // MIRROR_LAN_ADDRESSES (tests): pretend these are the home-network addresses.
  // MIRROR_LAN_ADDRESSES_FILE (tests): the same, read again each time, so a test can change them.
  const lanAddresses = () => {
    if (process.env.MIRROR_LAN_ADDRESSES_FILE) { try { return fs.readFileSync(process.env.MIRROR_LAN_ADDRESSES_FILE, 'utf8').trim().split(',').filter(Boolean); } catch { return []; } }
    return process.env.MIRROR_LAN_ADDRESSES ? process.env.MIRROR_LAN_ADDRESSES.split(",") : lanHelp.pickAddresses().map((a) => a.ip);
  };
  const lanFile = file('lan.json');
  const lanSaved = () => readJson(lanFile) || {};
  const lanSave = (patch) => { try { writeJson(lanFile, { ...lanSaved(), ...patch }); } catch (e) { note(`phone over Wi-Fi: could not save (${e.message})`); } };
  const lanToken = () => { let k = lanSaved().token; if (!/^[0-9a-f]{48}$/.test(String(k || ''))) { k = crypto.randomBytes(24).toString('hex'); lanSave({ token: k }); } return k; };
  async function lanOn() {
    if (lan.on) return { ok: true };
    lan.token = lanToken();
    lan.firewall = { checked: false, verdict: 'checking' };
    lanHelp.firewall((f) => { lan.firewall = f; note(`phone over Wi-Fi: firewall ${f.verdict} (network ${f.category || '?'})`); });
    // The same door as last time; only if another program took it, a new one (saved).
    const want = Number(process.env.MIRROR_LAN_PORT || lanSaved().port || 0);
    const open = async (p) => {
      const opened = [];
      for (const ip of lanAddresses()) {
        const srv = http.createServer((q, s) => handle(q, s, 'lan'));
        try { await new Promise((done, fail) => { srv.once('error', fail); srv.listen(p, ip, done); }); opened.push({ srv, ip }); if (!p) p = srv.address().port; } catch (e) { note(`phone over Wi-Fi: ${ip}:${p} not opened (${e.code || e.message})`); }
      }
      return { opened, p };
    };
    let { opened, p } = await open(want);
    if (!opened.length && want) { note(`phone over Wi-Fi: door ${want} is taken, using a new one (phones find it through the other address or a new scan)`); ({ opened, p } = await open(0)); }
    if (!opened.length) return { ok: false, error: 'No home network found (is the Wi-Fi on?).' };
    if (p !== lanSaved().port) lanSave({ port: p });
    lan.on = true; lan.port = p; lan.servers = opened.map((o) => o.srv); lan.hosts = new Set(opened.map((o) => `${o.ip}:${p}`));
    lan.urls = opened.map((o) => `http://${o.ip}:${p}/?t=${lan.token}`);
    note(`phone over Wi-Fi on: ${opened.map((o) => o.ip).join(', ')} door ${p}`);
    return { ok: true };
  }
  // The computer's Wi-Fi address can change (a new address from the router, 2026-11-12:
  // .15 -> .8, and the phone's link went dead). Every 10 s: when the addresses differ from
  // the open ones, the same door and key are opened on the new ones (the phone app then
  // finds the computer again on its Wi-Fi, see android Store.findOnWifi).
  let lanMoving = false;
  async function lanFollow() {
    if (!lan.on || lanMoving) return;
    const now = [...new Set(lanAddresses())].sort().join(', ');
    const had = [...lan.hosts].map((h) => h.replace(/:\d+$/, '')).sort().join(', ');
    if (!now || now === had) return;
    lanMoving = true;
    try {
      note(`phone over Wi-Fi: the address changed (${had || 'none'} -> ${now}); same door and key there`);
      for (const srv of lan.servers) { try { srv.close(); srv.closeAllConnections && srv.closeAllConnections(); } catch {} }
      const seen = lan.seen; const fw = lan.firewall;
      lan.on = false; lan.servers = []; lan.hosts = new Set(); lan.urls = [];
      const r = await lanOn();
      lan.seen = seen; if (fw && fw.checked) lan.firewall = fw;
      if (!r.ok) note(`phone over Wi-Fi: could not open on the new address (${r.error})`);
    } finally { lanMoving = false; }
  }
  const lanFollowTimer = setInterval(() => { lanFollow().catch((e) => note(`phone over Wi-Fi: address check failed (${e.message})`)); }, Number(process.env.MIRROR_LAN_FOLLOW_MS || 10000));
  if (lanFollowTimer.unref) lanFollowTimer.unref();
  function lanOff() {
    for (const srv of lan.servers) { try { srv.close(); srv.closeAllConnections && srv.closeAllConnections(); } catch {} }
    for (const c of [...clients]) if (c.via === 'lan') { try { c.res.end(); } catch {} clients.delete(c); }
    lan.on = false; lan.token = ''; lan.port = 0; lan.servers = []; lan.hosts = new Set(); lan.urls = []; lan.firewall = null; lan.seen = new Set();
    note('phone over Wi-Fi off');
    return { ok: true };
  }
  // "New key": every phone that had the Wi-Fi link is logged out (needs a new scan).
  function lanNewKey() {
    lanSave({ token: crypto.randomBytes(24).toString('hex') });
    for (const c of [...clients]) if (c.via === 'lan') { try { c.res.end(); } catch {} clients.delete(c); }
    if (lan.on) { lan.token = lanToken(); lan.urls = [...lan.hosts].map((h) => `http://${h}/?t=${lan.token}`); }
    lan.seen = new Set(); note('phone over Wi-Fi: new key (old links stop working)');
    return { ok: true };
  }

  // Phone anywhere (mobile data or any network): a third listener, on
  // 127.0.0.1 but reached only through the Cloudflare tunnel (tunnel.js), so
  // nothing from it ever counts as "this computer". Its own long key, kept in
  // bridge/remote.json so a phone's saved link keeps working after a restart
  // (with a fixed address), until "New key". Wrong keys block that address.
  const settingsFile = process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
  const settings = () => readJson(settingsFile) || {};
  const setSetting = (k, v) => { const cur = settings(); cur[k] = v; writeJson(settingsFile, cur); };
  const remoteFile = file('remote.json');
  const remoteSaved = () => readJson(remoteFile) || {};
  const remoteSave = (patch) => { try { writeJson(remoteFile, { ...remoteSaved(), ...patch }); } catch (e) { note(`remote: could not save (${e.message})`); } };
  const remote = { on: false, srv: null, port: 0, tun: null, url: '', host: '', state: 'off', error: '', reach: '', seen: new Set(), fails: new Map(), downloading: false, startedAt: 0 };
  const remoteToken = () => { let k = remoteSaved().token; if (!/^[0-9a-f]{64}$/.test(String(k || ''))) { k = crypto.randomBytes(32).toString('hex'); remoteSave({ token: k }); } return k; };
  const remoteLink = () => (remote.url ? `${remote.url}/?t=${remoteToken()}` : '');
  const FAIL_MAX = 10; const FAIL_WINDOW = 10 * 60000; const BLOCK_MS = 15 * 60000;
  const remoteBlocked = (ip) => { const f = remote.fails.get(ip); return !!(f && f.until > Date.now()); };
  function remoteFailed(ip) {
    const now = Date.now(); let f = remote.fails.get(ip);
    if (!f || now - f.first > FAIL_WINDOW) f = { n: 0, first: now, until: 0 };
    f.n++; if (f.n >= FAIL_MAX && !f.until) { f.until = now + BLOCK_MS; note(`remote: ${ip} blocked for 15 min after ${f.n} wrong keys`); }
    remote.fails.set(ip, f);
    if (remote.fails.size > 5000) remote.fails.delete(remote.fails.keys().next().value);
  }
  // Is the address really reachable from the internet? (asks it through the tunnel)
  function remoteCheckReach(url, tries = 30) {
    remote.reach = 'checking';
    const base = process.env.MIRROR_REMOTE_REACH_BASE || url;   // tests: the stand-in tunnel's local door
    const once = () => {
      if (!remote.on || remote.url !== url) return;
      const u = new URL(`${base}/ping?t=${remoteToken()}`);
      const mod = u.protocol === 'http:' ? http : require('https');
      const req = mod.get(u, { family: 4, timeout: 8000, headers: { Host: new URL(url).host } }, (res) => {
        res.resume();
        if (res.statusCode === 200) { if (remote.url === url) { remote.reach = 'yes'; note('remote: reachable from the internet'); remoteSendLink(url); pushNewAddress(); } }
        else retry();
      });
      req.on('timeout', () => req.destroy()); req.on('error', retry);
    };
    const retry = () => { if (--tries <= 0) { if (remote.url === url) remote.reach = 'no'; return; } setTimeout(once, Number(process.env.MIRROR_REMOTE_REACH_MS || 3000)); };
    once();
  }
  // The new link to the phone through the ntfy topic (Phone answers), once per address.
  function remoteSendLink(url) {
    const cfg = settings(); const topic = String(cfg.ntfy || '').trim();
    if (!topic || cfg.remoteNotify === false) return;
    const link = `${url}/?t=${remoteToken()}`;
    const sum = crypto.createHash('sha256').update(link).digest('hex').slice(0, 16);
    if (remoteSaved().sent === sum) return;
    notify.postJson(`${(process.env.MIRROR_NTFY_URL || 'https://ntfy.sh').replace(/\/$/, '')}/${encodeURIComponent(topic)}`, 'Tap to open Mirror for Claude. Works on mobile data and any Wi-Fi.', { Title: 'Mirror for Claude: phone link', Click: link, Tags: 'iphone', Priority: '3' })
      .then((ok) => { note(`remote: link ${ok ? 'sent to the phone' : 'could not be sent to the phone'}`); if (ok) remoteSave({ sent: sum }); });
  }
  // A tunnel left over from a copy that crashed is ended before a new one starts.
  function endOldTunnel() {
    const pid = Number(remoteSaved().pid || 0); if (!pid || !pidAlive(pid)) return;
    // Only OUR tunnel (its own command line), never another cloudflared that got the same number.
    const line = process.platform === 'win32'
      ? String(spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`], { encoding: 'utf8', windowsHide: true, timeout: 15000 }).stdout || '')
      : String(spawnSync('ps', ['-p', String(pid), '-o', 'args='], { encoding: 'utf8', timeout: 5000 }).stdout || '');
    if (/cloudflared|tunnel_standin/i.test(line) && /tunnel --no-autoupdate (--url http:\/\/127\.0\.0\.1:\d+|run)/.test(line)) {
      try { process.kill(pid); note(`remote: ended a left-over tunnel (${pid})`); } catch (e) { note(`remote: could not end left-over tunnel ${pid} (${e.code || e.message})`); }
    } else note(`remote: program ${pid} is not our tunnel, left alone`);
  }
  async function remoteOn(data = {}) {
    if (remote.on) return { ok: true };
    const cfg = settings();
    let bin = tunnel.find(cfg);
    if (!bin) {
      if (!data.download) return { ok: false, need: 'download', error: 'cloudflared is not installed on this computer.' };
      remote.downloading = true; note('remote: downloading cloudflared');
      bin = await new Promise((done) => tunnel.download(tunnel.toolsDir, (e, p) => { if (e) note(`remote: download failed (${e.message})`); done(e ? '' : p); }));
      remote.downloading = false;
      if (!bin) return { ok: false, error: 'Could not download cloudflared. Check the internet connection and try again.' };
    }
    const fixedToken = String(cfg.remoteTunnelToken || process.env.MIRROR_TUNNEL_TOKEN || '').trim();
    const fixedHost = String(cfg.remoteHostname || '').trim();
    if (fixedToken && (!fixedHost || !cfg.remotePort)) return { ok: false, error: 'A fixed address needs remoteHostname and remotePort in settings.json as well.' };
    endOldTunnel();
    const srv = http.createServer((q, s) => handle(q, s, 'remote'));
    try { await new Promise((done, fail) => { srv.once('error', fail); srv.listen(Number(cfg.remotePort || 0), '127.0.0.1', done); }); } catch (e) { return { ok: false, error: `Port ${cfg.remotePort || 0} is busy (${e.code || e.message}).` }; }
    remoteToken();
    Object.assign(remote, { on: true, srv, port: srv.address().port, url: '', host: '', state: 'starting', error: '', reach: '', seen: new Set(), startedAt: Date.now() });
    remote.tun = tunnel.start({
      bin, port: remote.port, tunnelToken: fixedToken, hostname: fixedHost, note,
      onSpawn: (pid) => remoteSave({ pid }),   // at once, for clean-up after a crash
      onState: (s) => {
        remote.state = s.state; remote.error = s.error || '';
        if (s.state === 'reconnecting' && !fixedToken) { remote.url = ''; remote.host = ''; remote.reach = ''; }
      },
      onUrl: (u) => { remote.url = u.replace(/\/$/, ''); remote.host = new URL(u).host; remoteCheckReach(remote.url); },
    });
    note(`remote on (${fixedToken ? 'fixed address' : 'quick tunnel'}, door ${remote.port})`);
    return { ok: true };
  }
  function remoteOff(why = '') {
    if (remote.tun) remote.tun.stop();
    if (remote.srv) { try { remote.srv.close(); remote.srv.closeAllConnections && remote.srv.closeAllConnections(); } catch {} }
    for (const c of [...clients]) if (c.via === 'remote') { try { c.res.end(); } catch {} clients.delete(c); }
    const was = remote.on;
    Object.assign(remote, { on: false, srv: null, tun: null, port: 0, url: '', host: '', state: 'off', error: '', reach: '', seen: new Set() });
    remoteSave({ pid: 0 });
    if (was) note(`remote off${why ? ' (' + why + ')' : ''}`);
    return { ok: true };
  }
  let loginCache = { at: 0, on: false };
  const atLogin = () => { if (Date.now() - loginCache.at > 10000) loginCache = { at: Date.now(), on: autostart.isOn() }; return loginCache.on; };
  // What a QR code holds: /open instead of /, so a scan connects the app by itself (see the /open route).
  const scanLink = (l) => String(l).replace(/\/\?t=/, '/open?t=');
  function remoteInfo() {
    const cfg = settings(); const link = remoteLink();
    return {
      on: remote.on, state: remote.state, error: remote.error, reach: remote.reach, url: link, host: remote.host,
      svg: remote.on && link ? qrSvg(scanLink(link), { ecc: 'M', margin: 4 }) : '',
      phones: [...remote.seen], blocked: [...remote.fails.values()].filter((f) => f.until > Date.now()).length,
      keep: cfg.remote === true, atLogin: atLogin(), notify: cfg.remoteNotify !== false, hasNtfy: !!String(cfg.ntfy || '').trim(),
      installed: !!tunnel.find(cfg), downloading: remote.downloading, fixed: !!String(cfg.remoteTunnelToken || '').trim(),
    };
  }
  function lanInfo() {
    const cfg = settings();
    return { on: lan.on, urls: lan.urls, firewall: lan.firewall, phones: [...lan.seen].map((a) => String(a).replace(/^::ffff:/, '')),
      svg: lan.on && lan.urls[0] ? qrSvg(scanLink(lan.urls[0]), { ecc: 'M', margin: 4 }) : '', keep: cfg.lan === true, atLogin: atLogin() };
  }
  // Wi-Fi addresses first (faster at home), then the anywhere address.
  const phoneLinks = () => [...lan.urls, ...(remote.on && remote.reach === 'yes' ? [remoteLink()] : [])];
  // QR code as a black and white PNG (8-bit grey), `scale` pixels per square, 4 squares of margin.
  function qrPng(text, scale) {
    const code = require('./qr.js').qr(text, { ecc: 'M' });
    const s = Math.max(1, Math.min(20, scale | 0)); const m = 4; const n = (code.size + m * 2) * s;
    const raw = Buffer.alloc((n + 1) * n, 255);
    for (let y = 0; y < n; y++) {
      raw[y * (n + 1)] = 0;
      const qy = Math.floor(y / s) - m;
      for (let x = 0; x < n; x++) { const qx = Math.floor(x / s) - m; if (qy >= 0 && qx >= 0 && qy < code.size && qx < code.size && code.modules[qy][qx]) raw[y * (n + 1) + 1 + x] = 0; }
    }
    const crcT = []; for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[i] = c >>> 0; }
    const crc = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 0;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', require('zlib').deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }
  async function remoteChange(data) {
    if ('keep' in data) setSetting('remote', !!data.keep);
    if ('notify' in data) setSetting('remoteNotify', !!data.notify);
    if ('atLogin' in data) {
      const r = data.atLogin ? autostart.enable(__dirname, bridge) : autostart.disable(bridge);
      loginCache.at = 0; note(`remote: start with the computer ${data.atLogin ? 'on' : 'off'}${r.ok ? '' : ' FAILED ' + r.error}`);
      if (!r.ok) return { ok: false, error: r.error || 'Could not change it.' };
      if (data.atLogin) setSetting('remote', true);   // starting with the computer means keeping it on
    }
    if (data.newKey) {
      remoteSave({ token: crypto.randomBytes(32).toString('hex'), sent: '' });
      for (const c of [...clients]) if (c.via === 'remote') { try { c.res.end(); } catch {} clients.delete(c); }
      remote.seen = new Set(); note('remote: new key (old links stop working)');
      if (remote.reach === 'yes') remoteSendLink(remote.url);
    }
    // Turned off by the person: it stays off after a restart too ("Keep it on" only keeps it ON).
    if ('on' in data && !data.on && settings().remote === true) setSetting('remote', false);
    if ('on' in data) return data.on ? remoteOn(data) : remoteOff('turned off');
    return { ok: true };
  }

  // Push notifications with sound (webpush.js) to every phone / computer that
  // turned them on in the player: Claude needs you, stopped on an error, finished.
  // settings: pushEvents (default ["approval", "failed", "done"]); quiet hours obeyed.
  const pushFile = file('push.json');
  // pushNeed starts empty (not "unknown"): a request already waiting when the server starts
  // is pushed too. Before 2026-11-08 one that came in the first second never rang the phone.
  const pushBefore = new Map(); let pushNeed = ''; let pushTestAt = 0;
  const pushLink = () => (remote.on && remote.reach === 'yes' ? remoteLink() : '');
  function pushOut(kind, title, body, extra = {}) {
    if (!webpush.list(pushFile).length) return;
    const cfg = settings();
    const want = Array.isArray(cfg.pushEvents) ? cfg.pushEvents : ['approval', 'failed', 'done'];
    if (kind !== 'test' && kind !== 'address' && !want.includes(kind)) return;
    if (kind !== 'test' && kind !== 'address' && notify.quietNow(cfg) && !(kind === 'approval' && cfg.quietAllowApproval !== false)) return;
    const msg = { kind, title, body: String(body || '').slice(0, 300), tag: extra.tag || `mirror-${kind}`, sticky: kind === 'approval', silent: kind === 'address', link: pushLink(), at: Date.now() };
    webpush.send(pushFile, msg, { urgency: kind === 'address' ? 'normal' : 'high', ttl: kind === 'done' ? 3600 : 86400 })
      .then((r) => note(`push ${kind}: sent ${r.sent}, failed ${r.failed}, removed ${r.removed}${r.failed ? ' ' + JSON.stringify(r.results.filter((x) => x.status < 200 || x.status >= 300)).slice(0, 300) : ''}`))
      .catch((e) => note(`push ${kind} failed: ${e.message}`));
  }
  // The installed app learns a quick tunnel's new address (a quiet notification).
  function pushNewAddress() {
    const link = remoteLink(); if (!link || !webpush.list(pushFile).length) return;
    const sum = crypto.createHash('sha256').update(link).digest('hex').slice(0, 16);
    if (remoteSaved().pushed === sum) return;
    remoteSave({ pushed: sum });
    pushOut('address', 'Mirror for Claude', 'Ready on this phone. Tap to open.', { tag: 'mirror-address' });
  }
  function pushWatch() {
    let st; try { st = state(); } catch (e) { if (pushWatch.lastErr !== e.message) { pushWatch.lastErr = e.message; note(`push: could not read the state (${e.message})`); } return; }
    for (const c of st.chats || []) {
      const was = pushBefore.get(c.id);
      if (was !== undefined && was !== c.state) {
        if (c.state === 'failed') pushOut('failed', 'Claude stopped', `${c.title}: ${c.activity || 'an error'}`, { tag: `mirror-failed-${c.id}` });
        else if ((was === 'working' || was === 'compacting') && (c.state === 'done' || c.state === 'waiting')) pushOut('done', 'Claude finished', c.title, { tag: `mirror-done-${c.id}` });
      }
      pushBefore.set(c.id, c.state);
    }
    const need = st.permission ? `p:${st.permission.id}` : st.question ? `q:${st.question.id}` : '';
    if (need && need !== pushNeed) {
      if (st.permission) pushOut('approval', 'Claude needs your OK', `${st.permission.tool}: ${st.permission.words || ''}`.trim(), { tag: 'mirror-approval' });
      else pushOut('approval', 'Claude has a question', ((st.question.questions || [])[0] || {}).question || '', { tag: 'mirror-approval' });
    }
    pushNeed = need;
  }

  const server = http.createServer((q, s) => handle(q, s, 'local'));
  async function handle(req, res, via) {
    const u = new URL(req.url, 'http://127.0.0.1');
    const sendJson = (code, value) => {
      const body = JSON.stringify(value);
      // Bigger answers (/state ~40 KB) gzipped for phones on Wi-Fi or mobile data.
      if (body.length > 4096 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
        const gz = require('zlib').gzipSync(body);
        res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding', 'Content-Length': gz.length });
        return res.end(gz);
      }
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(body);
    };
    // Only this computer (or, when turned on, a phone on the home network),
    // only with the right key; the Host check stops other web pages from
    // reaching it through a renamed address.
    const host = String(req.headers.host || '');
    const local = via === 'local';
    const key = u.searchParams.get('t') || req.headers['x-mirror-key'];
    if (via === 'remote') {
      // Through the tunnel: cloudflared names the phone's real address.
      const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress || '?').slice(0, 64);
      if (!remote.on) return sendJson(403, { error: 'off' });
      if (remoteBlocked(ip)) { res.writeHead(429, { 'Retry-After': '900', 'Content-Type': 'application/json' }); return res.end('{"error":"too many wrong keys"}'); }
      if (!remote.host || host.toLowerCase() !== remote.host.toLowerCase()) return sendJson(403, { error: 'wrong host' });
      if (!same(key, remoteToken())) { remoteFailed(ip); return sendJson(403, { error: 'wrong key' }); }
      if (!remote.seen.has(ip)) { remote.seen.add(ip); note(`remote: phone ${ip} connected`); }
    } else {
      if (local ? (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) : !(lan.on && lan.hosts.has(host))) return sendJson(403, { error: 'wrong host' });
      if (!same(key, local ? token : lan.token)) return sendJson(403, { error: 'wrong key' });
      if (local) lastLocalAsk = Date.now();
      // Each phone noted once per switch-on, with the address it came from (proves a real Wi-Fi visit).
      if (!local && !lan.seen.has(req.socket.remoteAddress)) { lan.seen.add(req.socket.remoteAddress); note(`phone over Wi-Fi: ${String(req.socket.remoteAddress).replace(/^::ffff:/, '')} connected to ${host}`); }
    }

    if (req.method === 'GET' && u.pathname === '/') {
      // Speed (2026-11-08): the page is 630 KB; it is sent gzipped (~6x smaller) and the
      // phone / browser keeps a copy: opening the app again costs a 304 with no body.
      const head = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-cache', ETag: pageTag, Vary: 'Accept-Encoding', 'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; worker-src 'self'; manifest-src 'self'" };
      if (req.headers['if-none-match'] === pageTag) { res.writeHead(304, head); return res.end(); }
      if (/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) { res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', 'Content-Length': pageGz.length }); return res.end(pageGz); }
      res.writeHead(200, head);
      return res.end(page);
    }
    // The player as an app: manifest, icons, background helper (all behind the key).
    // The mini games (games.html): read again when the file changes, so a running server serves the newest.
    if (req.method === 'GET' && u.pathname === '/games') {
      if (!gamesPage('en')) return sendJson(404, { error: 'games.html is missing' });
      const g = gamesPage(gamesLang(u, req));
      const head = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-cache', ETag: g.tag, Vary: 'Accept-Encoding, Accept-Language', 'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'self'" };
      if (req.headers['if-none-match'] === g.tag) { res.writeHead(304, head); return res.end(); }
      if (/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) { res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', 'Content-Length': g.gz.length }); return res.end(g.gz); }
      res.writeHead(200, head);
      return res.end(g.html);
    }
    if (req.method === 'GET' && u.pathname === '/sw.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' });
      return res.end(fs.readFileSync(path.join(__dirname, 'mirror_sw.js')));
    }
    if (req.method === 'GET' && u.pathname === '/manifest.json') {
      const k = encodeURIComponent(String(key));
      res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache' });
      return res.end(JSON.stringify({
        name: 'Mirror for Claude', short_name: 'Mirror', id: '/', start_url: `/?t=${k}`, scope: '/', display: 'standalone', orientation: 'portrait',
        background_color: '#252526', theme_color: '#252526', description: 'See and answer Claude from your phone.',
        icons: [192, 512].flatMap((s) => [{ src: `/logo-${s}.png?t=${k}`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'any' }, { src: `/icon-${s}.png?t=${k}`, sizes: `${s}x${s}`, type: 'image/png', purpose: 'maskable' }]),
      }));
    }
    if (req.method === 'GET' && u.pathname === '/badge-96.png') { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); return res.end(appIcon.maskPng(96)); }
    const round = /^\/logo-(32|96|192|512)\.png$/.exec(u.pathname);
    if (req.method === 'GET' && round) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); return res.end(appIcon.roundPng(Number(round[1]))); }
    const icon = /^\/icon-(96|192|512)\.png$/.exec(u.pathname);
    if (req.method === 'GET' && icon) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); return res.end(appIcon.png(Number(icon[1]))); }
    if (req.method === 'GET' && u.pathname === '/push') return sendJson(200, { publicKey: webpush.keys(pushFile).publicKey, count: webpush.list(pushFile).length });
    if (req.method === 'GET' && u.pathname === '/ping') return sendJson(200, { ok: true, pid: process.pid });
    // One language's words for the page (see {{i18nhave}}): gzipped, and a 304 once the phone has them.
    if (req.method === 'GET' && u.pathname === '/words') {
      const lang = String(u.searchParams.get('lang') || '');
      if (!/^[a-z]{2}$/.test(lang) || !pageWords[lang]) return sendJson(404, { error: 'no such language' });
      if (!wordsCache.has(lang)) { const body = Buffer.from(JSON.stringify(pageWords[lang])); wordsCache.set(lang, { body, gz: require('zlib').gzipSync(body), tag: `"w${crypto.createHash('sha1').update(body).digest('hex').slice(0, 20)}"` }); }
      const w = wordsCache.get(lang);
      const head = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-cache', ETag: w.tag, Vary: 'Accept-Encoding' };
      if (req.headers['if-none-match'] === w.tag) { res.writeHead(304, head); return res.end(); }
      if (/\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) { res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', 'Content-Length': w.gz.length }); return res.end(w.gz); }
      res.writeHead(200, { ...head, 'Content-Length': w.body.length }); return res.end(w.body);
    }
    // What a QR code opens. On Android the scanner hands it to the browser, which
    // follows this redirect into the Mirror for Claude app with the link filled in and
    // connects (no paste); without the app, or on any other phone, the player page.
    if (req.method === 'GET' && u.pathname === '/open') {
      const player = `${via === 'remote' ? 'https' : 'http'}://${host}/?t=${encodeURIComponent(String(key))}`;
      const to = /Android/i.test(String(req.headers['user-agent'] || ''))
        ? `intent://open?u=${encodeURIComponent(player)}#Intent;scheme=clauderemote;package=com.mirrorforclaude.remote;S.browser_fallback_url=${encodeURIComponent(player)};end`
        : player;
      res.writeHead(302, { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      return res.end();
    }
    // The Mirror for Claude app itself (android/build_apk.js puts it in dist/), so a
    // phone without it installs it straight from this player ("Open app" bar).
    if (req.method === 'GET' && (u.pathname === '/mirror-for-claude.apk' || u.pathname === '/claude-remote.apk')) {
      const dist = path.join(__dirname, 'dist');
      let apk = null; try { apk = fs.readdirSync(dist).filter((f) => /^(mirror-for-claude|claude-remote)-[\d.]+\.apk$/.test(f)).sort((a, b) => a.replace(/^\D+/, '').localeCompare(b.replace(/^\D+/, ''), undefined, { numeric: true })).pop(); } catch {}
      if (!apk) return sendJson(404, { error: 'The app is not built on this computer yet (node android/build_apk.js).' });
      const data = fs.readFileSync(path.join(dist, apk));
      res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': `attachment; filename="${apk}"`, 'Content-Length': data.length, 'Cache-Control': 'no-store' });
      return res.end(data);
    }
    if (req.method === 'GET' && u.pathname === '/state') return sendJson(200, { ...state(), online: net.ok });
    if (req.method === 'GET' && (u.pathname === '/events' || u.pathname === '/alerts')) {
      // no-transform / X-Accel-Buffering: tunnels and proxies pass each event at once.
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
      try { req.socket.setNoDelay(true); } catch {}
      // game: the mini games' own stream; it does not count as an open player (it cannot answer questions).
      const client = { res, last: '', via, ua: String(req.headers['user-agent'] || '').slice(0, 60), light: u.pathname === '/alerts', game: u.searchParams.get('game') === '1' };
      // retry: after a drop the browser tries again every 0.3 s (its own default is ~3 s), so a
      // restarted player is back on the phone within a fraction of a second (2026-11-15).
      res.write('retry: 300\n\n');
      clients.add(client); alive();
      req.on('close', () => { clients.delete(client); if (!clients.size) lastClientLeft = Date.now(); });
      return push(client);
    }
    if (req.method === 'POST') {
      // A header of our own: other web pages cannot send it without asking first.
      if (!req.headers['x-mirror-key']) return sendJson(403, { error: 'missing header' });
      freshChats();   // every action works on the chats as they are now, also with no page open
      // When the action is answered, every page gets the new picture at once (following a chat,
      // a setting, a deleted chat ...), not at the next quarter second.
      res.once('finish', () => { lastScan = 0; if (kickAll) kickAll(); });
      let body = '';
      // A picture or file sent with a message may be big; everything else is small.
      const most = u.pathname === '/attach' ? 28e6 : u.pathname === '/hear' ? 2e6 : 200000;
      for await (const chunk of req) { body += chunk; if (body.length > most) return sendJson(413, { error: u.pathname === '/attach' ? 'That file is too big (at most 20 MB).' : 'too big' }); }
      let data = {}; try { data = JSON.parse(body || '{}'); } catch { return sendJson(400, { error: 'bad JSON' }); }
      // The welcome tour was seen (any player writes bridge/welcome.json): new users only.
      if (u.pathname === '/welcome') { const w = readJson(file('welcome.json')) || {}; if (data.seen) { w.web = true; writeJson(file('welcome.json'), w); } return sendJson(200, { ok: true }); }
      // A chat that appeared since the last look is a live chat, not a past one: the list is read fresh.
      if (u.pathname === '/follow') { fresh = null; lastScan = 0; freshChats(); }
      if (u.pathname === '/follow' && data.path && !chats.some((c) => c.path === String(data.path))) {
        const p = openPast(String(data.path)); if (!p) return sendJson(200, { ok: false, error: 'That chat is not on this computer any more.' });
        pinned = p.path; lastScan = 0; note(`reading a past chat: ${path.basename(p.path)}`); return sendJson(200, { ok: true, past: true });
      }
      if (u.pathname === '/follow') { pastOpen = null; pinned = String(data.path || ''); note(pinned ? `following ${path.basename(pinned)}` : 'following the newest chat'); return sendJson(200, { ok: true }); }
      if (u.pathname === '/permission') return sendJson(200, answerPermission(data.action, data.message));
      if (u.pathname === '/question') return sendJson(200, answerQuestion(data));
      if (u.pathname === '/send') return sendJson(200, await send(data.text, { path: data.path ? String(data.path) : '', fresh: data.fresh === true, cwd: data.cwd ? String(data.cwd) : '' }));
      // Stop (Escape) or the next mode (Shift+Tab) in Claude's box, through the add-on.
      if (u.pathname === '/key') return sendJson(200, await sendKey(String(data.key || '')));
      if (u.pathname === '/newchat') return sendJson(200, addonAlive() ? startFresh() : { ok: false, error: 'The VS Code add-on is not running. Run node install.js, then reload VS Code.' });
      // Delete a chat for good (2026-11-13): its record and side folder; never while Claude works in it.
      // Irreversible, so not from the internet (computer and home Wi-Fi only); the page asks first.
      if (u.pathname === '/deletechat') {
        if (via === 'remote') return sendJson(200, { ok: false, error: REMOTE_ONLY_HERE });
        // A chat of the live list (its state counts) or a past one (older than a day: idle);
        // chat_delete.js itself allows only a record directly in Claude's projects folder.
        const want = String(data.path || ''); const c = chats.find((x) => x.path === want);
        const r = require('./chat_delete.js').remove({ projects, bridge, path: want, state: c ? c.state : 'idle' });
        if (r.ok) { if (pinned === want) pinned = ''; if (pastOpen && pastOpen.path === want) pastOpen = null; lastScan = 0; note(`deleted a chat for good: ${r.deleted} (${via})`); }
        return sendJson(200, r);
      }
      // The shared settings (catalog.json): a phone may not change computer-only ones.
      if (u.pathname === '/settings' && data.test === 'ntfy') {
        if (!local) return sendJson(200, { ok: false, error: 'Only on the computer itself' });
        const topic = String(data.topic || '').trim();
        if (!/^[A-Za-z0-9_-]{1,64}$/.test(topic)) return sendJson(200, { ok: false, error: 'Type your ntfy topic first (letters, digits, - and _).' });
        const base = (process.env.MIRROR_NTFY_URL || 'https://ntfy.sh').replace(/\/$/, '');
        const ok = await require('./notify.js').postJson(`${base}/${encodeURIComponent(topic)}`, 'This is a test alert from Mirror for Claude.', { Title: 'Mirror for Claude test', Priority: '4', Tags: 'warning' });
        note(`ntfy test ${ok ? 'sent' : 'failed'}`);
        return sendJson(200, ok ? { ok: true } : { ok: false, error: 'ntfy.sh could not be reached.' });
      }
      // Shortcuts anywhere (Ctrl+Alt + M D S P Q V) for this page: a small key listener (Windows).
      if (u.pathname === '/settings' && 'hotkeys' in data && !data.values) { if (local) hotkeysWanted(!!data.hotkeys); return sendJson(200, { ok: true }); }
      if (u.pathname === '/settings') { const r = catalog.save(data.values || {}, { local }); if (r.ok) note(`settings changed ${via === 'local' ? 'here' : 'from a phone (' + via + ')'}: ${r.saved.join(', ')}`); return sendJson(200, r); }
      // Live preview: a picture of the page Claude is building (headless browser, in a child process).
      if (u.pathname === '/preview') return sendJson(200, await previewShot(String(data.url || '')));
      // The Tools buttons: a fixed list, only on this computer.
      if (u.pathname === '/tool') {
        if (!local) return sendJson(200, { ok: false, out: 'Tools work only on the computer itself.' });
        const id = String(data.id || '');
        note(`tool ${id}`);
        if (id === 'openPlugins') {
          const dir = path.join(__dirname, 'plugins'); try { fs.mkdirSync(dir, { recursive: true }); } catch {}
          const opener = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
          try { const p = spawn(opener, [dir], { detached: true, stdio: 'ignore' }); p.on('error', () => {}); p.unref(); return sendJson(200, { ok: true }); } catch (e) { return sendJson(200, { ok: false, out: e.message }); }
        }
        return sendJson(200, await catalog.tool(id, data.arg, { bridge }));
      }
      // Update (the "is out" line): only on the computer itself, never through the phone links.
      // run = node update.js --run in a child process; restart = this server starts again
      // on the same door with the same key (the page reconnects and reloads itself).
      if (u.pathname === '/update') {
        if (!local) return sendJson(200, { ok: false, error: 'Updates work only on the computer itself.' });
        if (data.run) {
          note('update: run');
          const r = await new Promise((done) => {
            let out = '';
            let p; try { p = spawn(process.execPath, [path.join(__dirname, 'update.js'), '--run'], { env: { ...process.env, MINI_PLAYER_BRIDGE: bridge }, windowsHide: true }); } catch (e) { return done({ ok: false, words: e.message }); }
            p.stdout.on('data', (d) => { if (out.length < 40000) out += d; }); p.stderr.on('data', () => {});
            p.on('error', (e) => done({ ok: false, words: e.message }));
            p.on('close', () => { try { done(JSON.parse(out.trim().split('\n').pop())); } catch { done({ ok: false, words: out.trim().slice(-300) || 'The update did not answer.' }); } });
          });
          note(`update: ${r.ok ? 'done ' + (r.version || '') : 'not done: ' + r.words}`);
          if (kickAll) kickAll();
          return sendJson(200, r);
        }
        if (data.restart) { note('update: restart'); sendJson(200, { ok: true }); setTimeout(restartSelf, 300); return; }
        return sendJson(200, { ok: false, error: 'Nothing to do.' });
      }
      // A picture or file to send with the next message: kept in attachments\, its location given back.
      if (u.pathname === '/attach') return sendJson(200, saveAttachment(data));
      // Dashboard: git push of the followed chat's folder (the page asked first).
      if (u.pathname === '/dashboard' && data.push === true) {
        if (!local) return sendJson(200, { ok: false, out: 'Push works only on the computer itself.' });
        const d = dashboard.of(viewCache.path || ''); note(`dashboard: push ${d.cwd}`);
        return sendJson(200, await dashboard.push(d.cwd));
      }
      // Send later: when the followed chat finishes, or at a time; or cancel one.
      if (u.pathname === '/outbox') {
        if (data.cancel) return sendJson(200, outbox.cancel(bridge, String(data.cancel)));
        const chat = chats.find((c) => c.path === (pinned || viewCache.path || ''));
        return sendJson(200, outbox.add(bridge, { text: data.text, chat, when: data.when, time: data.time }));
      }
      if (u.pathname === '/jump' && local) return sendJson(200, jump(String(data.path || '')));
      // What was hard to find (friction.js): kept on this computer; a phone may not write it.
      // Your own name, colour, note and pin for a chat (chat_names.js, Phase 9).
      if (u.pathname === '/chatlabel') return sendJson(200, require('./chat_names.js').set(bridge, String(data.path || ''), { name: data.name, color: data.color, note: data.note, pinned: data.pinned }));
      if (u.pathname === '/friction') { if (!local) return sendJson(200, { ok: false, error: 'Only on the computer itself.' }); return sendJson(200, { ok: require('./friction.js').note(bridge, String(data.kind || ''), String(data.text || ''), 'browser') }); }
      // Your voice from this page (computer or phone) into words with the speech model chosen in
      // Settings (speech.js, on this computer; 2026-11-15). 16 kHz 16-bit mono, one sentence.
      if (u.pathname === '/hear') {
        const speech = require('./speech.js');
        if (data.action === 'status') {
          let download = null; try { download = JSON.parse(fs.readFileSync(path.join(bridge, 'speech_download.json'), 'utf8')); } catch {}
          return sendJson(200, { ok: true, setting: String(require('./catalog.js').view().speechModel || 'auto'), model: speech.chosen(), download });
        }
        const pcm = Buffer.from(String(data.pcm || ''), 'base64');
        if (pcm.length < 6400) return sendJson(200, { ok: true, text: '', ms: 0 });   // under 0.2 s: nothing said
        const wavFile = path.join(os.tmpdir(), `mirror_hear_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2)}.wav`);
        fs.writeFileSync(wavFile, require('./whisper.js').wav(pcm));
        const r = await speech.hear(wavFile, { translate: !!data.translate });
        try { fs.unlinkSync(wavFile); } catch {}
        return sendJson(200, r);
      }
      if (u.pathname === '/smart') {
        // Putting files back is only done from this computer.
        if (!local && /^(undo|keepFile|rewindCode|forkChat)/.test(String(data.action))) return sendJson(200, { ok: false, error: 'Undo works only on the computer itself.' });
        // A PDF is printed by a browser started for it (1 s, many seconds on a busy computer): made in
        // a separate program so the player keeps answering meanwhile (2026-11-15: done in here, every
        // phone and window waited for it, the live link included).
        if (data.action === 'export' && data.format !== 'md') return sendJson(200, await exportApart(data.format === 'story' ? 'story' : 'pdf'));
        return sendJson(200, await smartAction(data));
      }
      // Auto-continue after a usage limit: switched only from this computer.
      if (u.pathname === '/autocontinue' && local) {
        const sf = process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
        const cur = readJson(sf) || {}; cur.autoContinue = !!data.on;
        writeJson(sf, cur); return sendJson(200, { ok: true, on: cur.autoContinue });
      }
      // Phone over Wi-Fi: from this computer, or from a phone already let in
      // (its key gives it the player anyway). Turning it on remembers it.
      if (u.pathname === '/lan') {
        // From the internet (the tunnel): "Start with the computer" (a Windows startup entry) and
        // turning the Wi-Fi link on/off only on the computer itself (user's choice, 2026-11-12).
        if (via === 'remote' && ('atLogin' in data || 'on' in data)) { note(`phone over Wi-Fi: change refused from the internet (${Object.keys(data).join(', ')})`); return sendJson(200, { ok: false, error: REMOTE_ONLY_HERE }); }
        if (data.newKey) return sendJson(200, lanNewKey());
        if ('atLogin' in data) {
          const r = data.atLogin ? autostart.enable(__dirname, bridge) : autostart.disable(bridge);
          loginCache.at = 0; note(`phone over Wi-Fi: start with the computer ${data.atLogin ? 'on' : 'off'}${r.ok ? '' : ' FAILED ' + r.error}`);
          if (!r.ok) return sendJson(200, { ok: false, error: r.error || 'Could not change it.' });
          if (data.atLogin && !lan.on) { const o = await lanOn(); if (o.ok) setSetting('lan', true); }
        }
        if (!('on' in data)) return sendJson(200, { ok: true });
        const r = data.on ? await lanOn() : lanOff();
        if (r.ok) setSetting('lan', !!data.on);
        return sendJson(200, r);
      }
      // Push notifications: each device turns its own on or off; a test goes to all.
      if (u.pathname === '/push') {
        if (data.action === 'subscribe') { const r = webpush.add(pushFile, data.sub, `${via} ${String(data.label || '').slice(0, 60)}`); note(`push: device ${r.ok ? 'added (' + via + ')' : 'refused: ' + r.error}`); return sendJson(200, r); }
        if (data.action === 'unsubscribe') return sendJson(200, webpush.remove(pushFile, String(data.endpoint || '')));
        if (data.action === 'test') {
          if (Date.now() - pushTestAt < 3000) return sendJson(200, { ok: false, error: 'Wait a moment before sending another test.' });
          pushTestAt = Date.now();
          try { const r = await webpush.send(pushFile, { kind: 'test', title: 'Mirror for Claude', body: 'Test notification: sound and vibration work.', tag: 'mirror-test', link: pushLink(), at: Date.now() }); note(`push test: sent ${r.sent}, failed ${r.failed}, removed ${r.removed}`); return sendJson(200, { ok: r.sent > 0, ...r, error: r.sent ? '' : 'No device got it.' }); } catch (e) { return sendJson(200, { ok: false, error: e.message }); }
        }
        return sendJson(400, { error: 'unknown action' });
      }
      // Phone anywhere: from this computer or from a phone already let in.
      if (u.pathname === '/remote') {
        if (via === 'remote' && ('atLogin' in data || data.on === true)) { note(`remote: change refused from the internet (${Object.keys(data).join(', ')})`); return sendJson(200, { ok: false, error: REMOTE_ONLY_HERE }); }
        if (via !== 'local') note(`remote: changed from a phone (${via}): ${Object.keys(data).join(', ')}`);
        return sendJson(200, await remoteChange(data));
      }
    }
    if (req.method === 'GET' && u.pathname === '/settings') {
      const c = catalog.catalog;
      return sendJson(200, { groups: c.groups, settings: c.settings, modes: (c.modes || []).map((m) => ({ id: m.id, label: m.label, help: m.help, set: catalog.modePatch(m.id) })), shortcuts: c.shortcuts || [], whatsNew: require('./whats_new.js').read(), glossary: (() => { try { return require('./glossary.json').words; } catch { return {}; } })(), simple: (() => { try { return require('./simple_en.json').words; } catch { return {}; } })(), library: (() => { try { return require('./prompts_library.json').prompts; } catch { return []; } })(), actions: c.actions.map((a) => ({ ...a, why: a.place === 'tools' ? catalog.why(a.id) : '' })), values: catalog.view(), local, platform: process.platform });
    }
    // The whole output of one step of the followed chat ("Show the whole step").
    if (req.method === 'GET' && u.pathname === '/step') {
      const out = fullOutput(viewCache.path || '', String(u.searchParams.get('id') || ''));
      return sendJson(200, out === null ? { ok: false, error: 'That step is no longer in the chat.' } : { ok: true, output: out });
    }
    if (req.method === 'GET' && u.pathname === '/dashboard') {
      const d = dashboard.of(viewCache.path || '');
      const tab = u.searchParams.get('tab') || 'files';
      return sendJson(200, { ...d, git: tab === 'project' ? await dashboard.gitAsync(d.cwd) : null, usage: tab === 'usage' ? await dashboard.usageAsync() : null, chats: tab === 'sessions' ? chats : null, local });
    }
    if (req.method === 'GET' && u.pathname === '/remote') return sendJson(200, { ...remoteInfo(), via });
    if (req.method === 'GET' && u.pathname === '/lan') return sendJson(200, { ...lanInfo(), via });
    // A small QR picture (PNG) for the Windows window, which cannot draw SVG.
    if (req.method === 'GET' && u.pathname === '/qr.png' && local) {
      const link = u.searchParams.get('for') === 'remote' ? (remote.reach === 'yes' ? remoteLink() : '') : (lan.urls[0] || '');
      if (!link) return sendJson(404, { error: 'not on' });
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
      return res.end(qrPng(scanLink(link), Number(u.searchParams.get('scale')) || 6));
    }
    // Every address of this computer that a phone may use (the app keeps them all).
    if (req.method === 'GET' && u.pathname === '/past') return sendJson(200, await require('./past_chats.js').listAsync({ projects, bridge, q: u.searchParams.get('q') || '', offset: Number(u.searchParams.get('offset')) || 0, limit: Number(u.searchParams.get('limit')) || 50 }));
    if (req.method === 'GET' && u.pathname === '/welcome') { const w = readJson(file('welcome.json')) || {}; return sendJson(200, { seen: !!(w.web || w.windows || w.terminal) }); }
    if (req.method === 'GET' && u.pathname === '/links') return sendJson(200, { links: phoneLinks() });
    sendJson(404, { error: 'not found' });
  }

  // The small picture for an app's background alerts (/alerts): chat states, the
  // waiting request, the newest address; a few hundred bytes, not the conversation.
  function lightState() {
    const st = state();
    return {
      chats: (st.chats || []).map((c) => ({ id: c.id, state: c.state, title: String(c.title || '').slice(0, 120), activity: String(c.activity || '').slice(0, 120) })),
      permission: st.permission ? { id: st.permission.id, tool: st.permission.tool, words: String(st.permission.words || '').slice(0, 200) } : null,
      question: st.question ? { id: st.question.id, text: String(((st.question.questions || [])[0] || {}).question || '').slice(0, 200) } : null,
      quiet: st.quiet || null, link: pushLink(), links: phoneLinks(),
    };
  }
  // memo: one round's picture, worked out once for all pages of that round (it was read and
  // turned into text again for every page, phone and games stream, four times a second).
  function push(client, memo) {
    const kind = client.light ? 'light' : 'full';
    let text; try { text = memo && kind in memo ? memo[kind] : JSON.stringify({ ...(client.light ? lightState() : state()), online: net.ok }); if (memo) memo[kind] = text; } catch (e) { note(`state failed: ${e.message}`); return; }
    if (text === client.last) return;
    client.last = text;
    client.res.write(`data: ${text}\n\n`);
  }
  // Counts as an open player only while a window is connected.
  function alive() { if ([...clients].some((c) => !c.game)) { try { fs.writeFileSync(file('player_alive.txt'), `mirror-web ${process.pid}`); } catch {} } }

  // A restart takes over the same door; the old server may need a moment to let it go.
  for (let i = 0; ; i++) {
    try { await new Promise((done, fail) => { server.once('error', fail); server.listen(Number(opt('--port', 0)), '127.0.0.1', done); }); break; } catch (e) { if (e.code !== 'EADDRINUSE' || !process.env.MIRROR_WEB_RESTART || i >= 40) throw e; await new Promise((r) => setTimeout(r, 250)); }
  }
  delete process.env.MIRROR_WEB_RESTART;
  // After an update: this server starts again with the new code, on the same door and key.
  restartSelf = () => {
    const keep = args.filter((a, i) => a !== '--port' && args[i - 1] !== '--port' && a !== '--no-open');
    for (const c of [...clients]) { try { c.res.end(); } catch {} }
    try { lanOff(); } catch {}
    try { server.close(); server.closeAllConnections && server.closeAllConnections(); } catch {}
    try {
      const p = spawn(process.execPath, [__filename, ...keep, '--port', String(port), '--no-open'], { env: { ...process.env, MIRROR_WEB_KEY: token, MIRROR_WEB_RESTART: '1' }, detached: true, stdio: 'ignore', windowsHide: true });
      p.on('error', (e) => note(`restart failed: ${e.message}`)); p.unref();
      note('restarting with the new version');
    } catch (e) { note(`restart failed: ${e.message}`); }
    setTimeout(leave, 200);
  };
  port = server.address().port;
  const url = `http://127.0.0.1:${port}/?t=${token}`;
  writeJson(instanceFile, { pid: process.pid, url, token, started: new Date().toISOString() });
  note(`started on port ${port}`);
  // Past chats: the index is built (or brought up to date) in a separate process at start, so the
  // first look at Past chats takes milliseconds, not the ~1.6 s of reading every record once.
  try { const w = spawn(process.execPath, [path.join(__dirname, 'past_chats.js'), '--projects', projects, '--bridge', bridge, '--limit', '1'], { stdio: 'ignore', windowsHide: true }); w.on('error', () => {}); w.unref(); } catch {}
  console.log(`MIRROR_WEB_URL ${gamesWanted ? gamesAddress(url) : url}`);

  setInterval(() => { const memo = {}; for (const c of clients) push(c, memo); }, 250);
  // As fast as Mirror for Claude: Claude Code writing its record (or a hook writing a
  // request) sends the new picture at once, not at the next quarter second.
  let kickTimer = null;
  const kick = () => { if (kickTimer || !clients.size) return; kickTimer = setTimeout(() => { kickTimer = null; const memo = {}; for (const c of clients) push(c, memo); }, 8); };
  kickAll = kick;
  // Any chat's record changing re-reads the chat list too (3 ms), so another chat's row (working,
  // finished, a new chat) shows at once, not at the next 0.4 s read (2026-11-15: ~580 ms).
  // The changed record is named to the scanner (hint), which then lists every record only every 30 s.
  try { const w = fs.watch(projects, { recursive: true }, (e, f) => { if (!f || /\.jsonl$/i.test(String(f))) { if (f) scanner.hint(path.join(projects, String(f))); lastScan = 0; kick(); } }); scanner.watching(true); w.on('error', () => scanner.watching(false)); } catch (e) { note(`watching the records failed (${e.code || e.message}); every 250 ms instead`); }
  try { fs.watch(bridge, (e, f) => { if (!f || /^(permission|question|guard)\.json$|^failed|^compacting/.test(String(f))) kick(); }); } catch {}
  // The page's stream gets a "still here" beat every 5 s it can see (a comment is
  // invisible to the page), so a phone notices a dead link (Wi-Fi slept, computer gone)
  // within ~15 s and opens it again by itself. The app's light /alerts stream keeps the ping.
  let beats = 0;
  // A beat every 2 s (was 5): the page notices a link that died without closing within ~5 s.
  // The app's /alerts gets a ping every 4 s (was 14) and gives up after 10 s of silence (was 45):
  // a Wi-Fi drop or a stopped computer that never closed the link showed "Connected" for 45 s.
  setInterval(() => { beats++; for (const c of clients) { if (!c.light) c.res.write('event: beat\ndata: 1\n\n'); else if (beats % 2 === 0) c.res.write(': ping\n\n'); } }, 2000);
  setInterval(alive, 1000);
  // Has this computer got the internet (Claude needs it)? One short connection to Claude's
  // servers every 15 s while a window is open; the players show "No internet - play a game".
  // MIRROR_NET_HOST / MIRROR_NET_PORT / MIRROR_NET_MS: the tests point it elsewhere.
  const netCheck = () => {
    if (netCheck.busy) return; netCheck.busy = true;
    const s = require('net').connect({ host: process.env.MIRROR_NET_HOST || 'api.anthropic.com', port: Number(process.env.MIRROR_NET_PORT || 443), timeout: 5000 });
    const done = (ok) => {
      netCheck.busy = false; s.destroy();
      // "No internet" only after two failed looks in a row (the second 2 s after the first):
      // one slow answer on a busy computer is not the internet gone.
      if (ok) netCheck.fails = 0;
      else if (net.ok && (netCheck.fails = (netCheck.fails || 0) + 1) < 2) { setTimeout(netCheck, Math.min(2000, Number(process.env.MIRROR_NET_MS || 15000))); return; }
      if (net.ok !== ok) { net.ok = ok; note(ok ? 'internet: back' : 'internet: none (Claude cannot work)'); kick(); }
    };
    s.once('connect', () => done(true)); s.once('timeout', () => done(false)); s.once('error', () => done(false));
  };
  netCheck();
  setInterval(() => { if (clients.size) netCheck(); }, Number(process.env.MIRROR_NET_MS || 15000));
  // The plan's weekly usage for the usage bar (asks at most every 5 min,
  // shared with the other players through bridge/limits_try.txt).
  if (!process.env.MINI_PLAYER_NO_LIMITS) setInterval(() => limits.tick(bridge), 1000);
  // A newer Mirror for Claude? (asks at most every 6 h, shared with the other players; never in tests)
  if (updates) setInterval(() => { try { updates.tick(bridge); } catch {} }, 1000);
  setInterval(() => { try { if (Date.now() - lastScan > 1500) state(); autocontinue.tick(bridge, chats); outbox.tick(bridge, chats); } catch (e) { note(`auto-continue / outbox: ${e.message}`); } }, 1000);
  setInterval(() => { try { pushWatch(); } catch (e) { note(`push watch: ${e.message}`); } }, Number(process.env.MIRROR_PUSH_WATCH_MS || 1000));
  setInterval(() => {
    // While Phone anywhere is on, the server stays for the phone (like a remote).
    // Also while Phone over Wi-Fi is on, and while a window on this computer
    // (the Windows player's phone window) asked something in the last 30 s.
    if (process.env.MIRROR_LINGER_DEBUG) note(`linger: stay ${stay()} remote ${remote.on} lan ${lan.on} clients ${[...clients].map((c) => c.via + (c.light ? '/light' : '') + ' [' + c.ua + ']').join(',') || 0} quiet ${Date.now() - Math.max(lastClientLeft, lastLocalAsk)} ms`);
    if (!stay() && !remote.on && !lan.on && !clients.size && Date.now() - Math.max(lastClientLeft, lastLocalAsk) > LINGER_MS) leave();
  }, 1000);

  // Phone anywhere at start: --remote (old start-with-the-computer entries) or "Keep it on".
  if (args.includes('--remote') || settings().remote === true) {
    remoteOn().then((r) => { if (!r.ok) note(`remote not started: ${r.error}`); });
  }
  // Phone over Wi-Fi at start: on again if it was on (same door, same key).
  if (settings().lan === true) lanOn().then((r) => { if (!r.ok) note(`phone over Wi-Fi not started: ${r.error}`); });

  const leave = () => {
    remoteOff('player stopped');
    try { require('./pdf_printer.js').stop(); } catch {}
    const now = readJson(instanceFile);
    if (now && now.pid === process.pid) { try { fs.unlinkSync(instanceFile); } catch {} }
    note('stopped');
    process.exit(0);
  };
  process.on('SIGINT', leave); process.on('SIGTERM', leave);
  openWindow(gamesWanted ? gamesAddress(url) : url);
}

main().catch((e) => { note(`failed: ${e.stack || e.message}`); console.error(e.message); process.exit(1); });
