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
const { spawn, spawnSync } = require('child_process');
const scanner = require('./sessions_scan.js');
const { recent } = require('./record_view.js');

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const bridge = opt('--bridge', process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge'));
const projects = opt('--projects', process.env.MINI_PLAYER_PROJECTS || path.join(configDir, 'projects'));
const noOpen = args.includes('--no-open');
const stay = args.includes('--stay');
const LINGER_MS = Number(opt('--linger-ms', 30000));   // stop this long after the window closes
scanner.configure({ projects, bridge });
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
      viewCache.items = recent(mine.path, 80, true);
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
      return { path: c.path, id: c.id, title: c.title, project: c.project, cwd: c.cwd, state: now ? 'approval' : c.state, tag: now ? 'Approval' : c.tag, activity: now ? (permission ? `Allow? ${permission.words || permission.tool}` : 'Claude asks you a question') : c.activity, changed: c.changed, entrypoint: c.entrypoint };
    }),
    followed: mine ? mine.path : '', pinned, items,
    permission: permission ? { id: permission.id, tool: permission.tool, words: permission.words, input: permission.input, canAlways: !!permission.canAlways, cwd: permission.cwd } : null,
    question: question && question.input ? { id: question.id, questions: question.input.questions || [] } : null,
    canSend: addonAlive(),
  };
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
  const page = fs.readFileSync(path.join(__dirname, 'mirror_web.html'), 'utf8');
  const clients = new Set();
  let lastClientLeft = Date.now();
  let port = 0;

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const sendJson = (code, value) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
    // Only this computer, only with the key; the Host check stops other web
    // pages from reaching it through a renamed address.
    const host = String(req.headers.host || '');
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return sendJson(403, { error: 'wrong host' });
    const key = u.searchParams.get('t') || req.headers['x-mirror-key'];
    if (key !== token) return sendJson(403, { error: 'wrong key' });

    if (req.method === 'GET' && u.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:" });
      return res.end(page);
    }
    if (req.method === 'GET' && u.pathname === '/ping') return sendJson(200, { ok: true, pid: process.pid });
    if (req.method === 'GET' && u.pathname === '/state') return sendJson(200, state());
    if (req.method === 'GET' && u.pathname === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      const client = { res, last: '' };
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
    }
    sendJson(404, { error: 'not found' });
  });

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
