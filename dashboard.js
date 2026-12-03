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

// Reads the record from the end (big records: only the last 8 MB). Kept per record
// (2026-12-03): the browser player asked for the whole 8 MB again at each Dashboard
// click (58 ms of a frozen server on a 9 MB record); now only what was added since is read.
const MAX = 8 * 1024 * 1024;
let ofCache = null;   // { file, done (bytes read up to the last whole line), cwd, files, tasks }
function take(c, e) {
  if (e.cwd) c.cwd = e.cwd;
  if (e.type !== 'assistant' || !e.message || !Array.isArray(e.message.content)) return;
  for (const b of e.message.content) {
    if (!b || b.type !== 'tool_use' || !b.input || typeof b.input !== 'object') continue;
    const name = b.name; const inp = b.input;
    const f = String(inp.file_path || inp.notebook_path || '');
    if (f && ['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'].includes(name)) {
      const it = c.files.get(f) || { path: f, read: 0, changed: 0, at: '' };
      if (name === 'Read') it.read++; else it.changed++;
      it.at = e.timestamp || it.at;
      c.files.delete(f); c.files.set(f, it);
      if (c.files.size > 400) c.files.delete(c.files.keys().next().value);
    } else if (name === 'TodoWrite' && Array.isArray(inp.todos)) {
      c.tasks = inp.todos.map((t, i) => ({ id: String(i + 1), text: String(t.content || ''), status: String(t.status || 'pending') }));
    } else if (name === 'TaskCreate') {
      c.tasks.push({ id: String(c.tasks.length + 1), text: String(inp.subject || inp.description || ''), status: 'pending' });
    } else if (name === 'TaskUpdate') {
      for (const t of c.tasks) if (t.id === String(inp.taskId) && inp.status) t.status = String(inp.status);
    }
  }
}
function of(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    let c = ofCache;
    // A new record, a shorter one (rewritten) or more than 8 MB added: read afresh.
    if (!c || c.file !== file || size < c.done || size - c.done > MAX) {
      const from = Math.max(0, size - MAX);
      c = { file, done: from, cut: from > 0, cwd: '', files: new Map(), tasks: [] };
    }
    if (size > c.done) {
      const buf = Buffer.alloc(size - c.done);
      fs.readSync(fd, buf, 0, buf.length, c.done);
      let start = 0;
      if (c.cut) { const nl = buf.indexOf(10); if (nl < 0) { ofCache = c; return out(c); } start = nl + 1; c.cut = false; }
      const end = buf.lastIndexOf(10) + 1;   // only whole lines; the rest is read next time
      if (end > start) {
        for (const line of buf.toString('utf8', start, end).split('\n')) {
          if (!line.trim()) continue;
          let e; try { e = JSON.parse(line); } catch { continue; }
          take(c, e);
        }
      }
      c.done += Math.max(end, start);
    }
    ofCache = c;
    return out(c);
  } catch { return { cwd: '', files: [], tasks: [] }; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}
const out = (c) => ({ cwd: c.cwd, files: [...c.files.values()].reverse().map((x) => ({ ...x })), tasks: c.tasks.map((t) => ({ ...t })) });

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
// The same for the browser player's server, without waiting: the git calls run side by side
// (2026-12-03: one after another they froze the server ~0.6 s at each Project tab click).
const gitA = (cwd, args) => new Promise((done) => execFile('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout: 15000 }, (e, so) => done({ status: e ? (typeof e.code === 'number' ? e.code : 1) : 0, stdout: so || '' })));
async function gitStateAsync(cwd) {
  if (!cwd || !fs.existsSync(cwd)) return { inside: false };
  // One round of four: status --branch gives the branch, its upstream and how far ahead
  // (the sync version asks rev-parse, status and rev-list one by one).
  const [status, remote, all, log] = await Promise.all([
    gitA(cwd, ['status', '--porcelain=v2', '--branch']), gitA(cwd, ['remote', 'get-url', 'origin']),
    gitA(cwd, ['rev-list', '--count', 'HEAD']), gitA(cwd, ['log', '-8', '--pretty=format:%h  %s  (%cr)'])]);
  if (status.status !== 0) return { inside: false };
  const lines = status.stdout.split('\n').filter(Boolean);
  const head = (k) => { const l = lines.find((x) => x.startsWith(`# branch.${k} `)); return l ? l.slice(`# branch.${k} `.length).trim() : ''; };
  const branch = head('head'); const ab = /^\+(\d+)/.exec(head('ab'));
  const r = { inside: true, branch: branch === '(detached)' ? 'HEAD' : branch, remote: remote.stdout.trim(), changed: lines.filter((x) => !x.startsWith('#')).length, upstream: !!head('upstream') && !!ab };
  r.ahead = r.upstream ? Number(ab[1]) : Number(all.stdout.trim() || '0');
  r.log = log.stdout.split('\n').filter(Boolean);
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

module.exports = { of, git: gitState, gitAsync: gitStateAsync, push, usage, usageAsync };
