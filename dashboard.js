// Dashboard data for the browser / phone and terminal players, the same five
// tabs as the Windows window's dashboard (features.ps1): files Claude read or
// changed in this chat, its task list, tokens (usage_scan.js), chats, and the
// project's git state with a Push that asks first (the page asks; push() only
// runs when called with confirm: true).
//   dashboard.of(recordFile) -> { cwd, files: [{ path, read, changed, at }], tasks: [{ text, status }] }
//   dashboard.git(cwd) -> { inside, branch, remote, changed, upstream, ahead, log }
//   dashboard.push(cwd) -> { ok, out }
const fs = require('fs');
const path = require('path');
const { spawnSync, spawn, execFile } = require('child_process');

// Reads the record from the end (big records: only the last 8 MB).
function lines(file, max = 8 * 1024 * 1024) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const from = Math.max(0, size - max);
    const buf = Buffer.alloc(size - from);
    fs.readSync(fd, buf, 0, buf.length, from);
    const text = buf.toString('utf8');
    return (from ? text.slice(text.indexOf('\n') + 1) : text).split('\n');
  } catch { return []; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}

function of(file) {
  const files = new Map(); let tasks = []; let cwd = '';
  for (const line of lines(file)) {
    if (!line.trim()) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.cwd) cwd = e.cwd;
    if (e.type !== 'assistant' || !e.message || !Array.isArray(e.message.content)) continue;
    for (const b of e.message.content) {
      if (!b || b.type !== 'tool_use' || !b.input || typeof b.input !== 'object') continue;
      const name = b.name; const inp = b.input;
      const f = String(inp.file_path || inp.notebook_path || '');
      if (f && ['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'].includes(name)) {
        const it = files.get(f) || { path: f, read: 0, changed: 0, at: '' };
        if (name === 'Read') it.read++; else it.changed++;
        it.at = e.timestamp || it.at;
        files.delete(f); files.set(f, it);
        if (files.size > 400) files.delete(files.keys().next().value);
      } else if (name === 'TodoWrite' && Array.isArray(inp.todos)) {
        tasks = inp.todos.map((t, i) => ({ id: String(i + 1), text: String(t.content || ''), status: String(t.status || 'pending') }));
      } else if (name === 'TaskCreate') {
        tasks.push({ id: String(tasks.length + 1), text: String(inp.subject || inp.description || ''), status: 'pending' });
      } else if (name === 'TaskUpdate') {
        for (const t of tasks) if (t.id === String(inp.taskId) && inp.status) t.status = String(inp.status);
      }
    }
  }
  return { cwd, files: [...files.values()].reverse(), tasks };
}

const git = (cwd, args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
function gitState(cwd) {
  if (!cwd || !fs.existsSync(cwd)) return { inside: false };
  if ((git(cwd, ['rev-parse', '--is-inside-work-tree']).stdout || '').trim() !== 'true') return { inside: false };
  const r = { inside: true };
  r.branch = (git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']).stdout || '').trim();
  r.remote = (git(cwd, ['remote', 'get-url', 'origin']).stdout || '').trim();
  r.changed = (git(cwd, ['status', '--porcelain']).stdout || '').split('\n').filter(Boolean).length;
  const up = git(cwd, ['rev-list', '--count', '@{u}..HEAD']);
  r.upstream = up.status === 0;
  r.ahead = r.upstream ? Number((up.stdout || '0').trim()) : Number((git(cwd, ['rev-list', '--count', 'HEAD']).stdout || '0').trim());
  r.log = (git(cwd, ['log', '-8', '--pretty=format:%h  %s  (%cr)']).stdout || '').split('\n').filter(Boolean);
  return r;
}

// git push in that folder (never forced), output given back.
function push(cwd) {
  return new Promise((done) => {
    if (!cwd || !fs.existsSync(cwd)) return done({ ok: false, out: 'No project folder for this chat.' });
    let out = '';
    const p = spawn('git', ['-C', cwd, 'push'], { windowsHide: true });
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; });
    const t = setTimeout(() => { try { p.kill(); } catch {} }, 120000);
    p.on('error', (e) => { clearTimeout(t); done({ ok: false, out: e.message }); });
    p.on('close', (code) => { clearTimeout(t); done({ ok: code === 0, out: out.trim().slice(-2000) }); });
  });
}

// Tokens per chat (usage_scan.js report), at most every 60 s.
let usageCache = { at: 0, data: null };
function usage(here = __dirname) {
  if (Date.now() - usageCache.at < 60000 && usageCache.data) return usageCache.data;
  const out = path.join(here, 'usage.json');
  spawnSync(process.execPath, [path.join(here, 'usage_scan.js'), 'scan', out], { windowsHide: true, timeout: 60000, env: process.env });
  let data = null; try { data = JSON.parse(fs.readFileSync(out, 'utf8')); } catch {}
  usageCache = { at: Date.now(), data };
  return data;
}
// The same for the browser player's server: usage_scan.js reads every record (seconds, up to
// 60 s), and with spawnSync every page and phone of the server waited for it, the live link too.
function usageAsync(here = __dirname) {
  if (Date.now() - usageCache.at < 60000 && usageCache.data) return Promise.resolve(usageCache.data);
  const out = path.join(here, 'usage.json');
  return new Promise((done) => execFile(process.execPath, [path.join(here, 'usage_scan.js'), 'scan', out], { windowsHide: true, timeout: 60000, env: process.env }, () => {
    let data = null; try { data = JSON.parse(fs.readFileSync(out, 'utf8')); } catch {}
    usageCache = { at: Date.now(), data };
    done(data);
  }));
}

module.exports = { of, git: gitState, push, usage, usageAsync };
