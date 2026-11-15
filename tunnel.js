// Phone anywhere: a public https address for the browser player through a
// Cloudflare tunnel (cloudflared), so a phone on mobile data, or any other
// network, reaches the player like a remote. Plain Node, any system.
//
//   Quick tunnel (default): no account, no router settings; the address
//   (https://<words>.trycloudflare.com) is new each time the tunnel starts.
//   Own tunnel (fixed address): settings remoteTunnelToken + remoteHostname
//   (a Cloudflare "named tunnel" whose public hostname points at
//   http://127.0.0.1:<remotePort>); the address never changes.
//
// find(cfg)            path of cloudflared, or ''
// download(dir, cb)    fetches the official cloudflared for this system from
//                      github.com/cloudflare/cloudflared/releases (latest)
// start(opt)           runs it and keeps it running (restarts after a drop);
//                      opt: { bin, port, tunnelToken, hostname, onUrl, onState, note }
//                      returns { stop(), state() }
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { spawn, spawnSync } = require('child_process');

const exe = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared';
const toolsDir = process.env.MIRROR_TOOLS_DIR || path.join(__dirname, 'tools');

function find(cfg = {}) {
  // Tests: MIRROR_CLOUDFLARED = that file only; set but empty = the tools folder only.
  if (process.env.MIRROR_CLOUDFLARED !== undefined) {
    const only = process.env.MIRROR_CLOUDFLARED || path.join(toolsDir, exe);
    return fs.existsSync(only) ? only : '';
  }
  const tries = [cfg.remoteCloudflared, path.join(toolsDir, exe)];
  if (process.platform === 'win32') {
    for (const pf of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links')]) if (pf) tries.push(path.join(pf, 'cloudflared', exe), path.join(pf, exe));
  } else tries.push('/opt/homebrew/bin/cloudflared', '/usr/local/bin/cloudflared', '/usr/bin/cloudflared');
  for (const p of tries) if (p && fs.existsSync(p)) return p;
  try {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['cloudflared'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    const line = String(r.stdout || '').split(/\r?\n/).find((l) => l.trim());
    if (r.status === 0 && line && fs.existsSync(line.trim())) return line.trim();
  } catch {}
  return '';
}

// The release file for this system (null = no build for it).
function releaseName(platform = process.platform, arch = process.arch) {
  const a = { x64: 'amd64', ia32: '386', arm64: 'arm64', arm: 'arm' }[arch];
  if (!a) return null;
  if (platform === 'win32') return a === 'amd64' || a === '386' ? `cloudflared-windows-${a}.exe` : null;
  if (platform === 'darwin') return a === 'amd64' || a === 'arm64' ? `cloudflared-darwin-${a}.tgz` : null;
  if (platform === 'linux') return `cloudflared-linux-${a}`;
  return null;
}

function fetchTo(url, dest, hops, cb) {
  if (hops > 6) return cb(new Error('too many redirects'));
  const mod = url.startsWith('http:') ? require('http') : https;   // http only for tests
  const req = mod.get(url, { family: 4, headers: { 'User-Agent': 'mirror-for-claude' }, timeout: 30000 }, (res) => {
    if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) { res.resume(); return fetchTo(new URL(res.headers.location, url).href, dest, hops + 1, cb); }
    if (res.statusCode !== 200) { res.resume(); return cb(new Error(`download answered ${res.statusCode}`)); }
    const out = fs.createWriteStream(dest);
    res.pipe(out); out.on('finish', () => out.close(() => cb(null))); out.on('error', cb); res.on('error', cb);
  });
  req.on('timeout', () => req.destroy(new Error('download timed out'))); req.on('error', cb);
}

function download(dir = toolsDir, cb = () => {}) {
  const name = releaseName();
  if (!name) return cb(new Error(`No cloudflared build for ${process.platform} ${process.arch}`));
  const base = process.env.MIRROR_CLOUDFLARED_URL || 'https://github.com/cloudflare/cloudflared/releases/latest/download';
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, exe); const part = target + '.part';
  const tmp = name.endsWith('.tgz') ? path.join(dir, name) : part;
  fetchTo(`${base}/${name}`, tmp, 0, (err) => {
    if (err) { try { fs.unlinkSync(tmp); } catch {} return cb(err); }
    try {
      if (name.endsWith('.tgz')) {
        const r = spawnSync('tar', ['-xzf', tmp, '-C', dir], { windowsHide: true, timeout: 60000 }); fs.unlinkSync(tmp);
        if (r.status !== 0) return cb(new Error('could not unpack cloudflared'));
      } else fs.renameSync(part, target);
      if (process.platform !== 'win32') fs.chmodSync(target, 0o755);
      // A real cloudflared answers --version; anything else is thrown away.
      // No answer in time is not a "no": the virus scanner checks a new 50 MB program before its first
      // run, and on a busy computer that took over 20 s (2026-11-15), so it is asked once more, longer.
      const ask = (ms) => spawnSync(target, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: ms });
      let v = ask(20000);
      if (v.error && v.error.code === 'ETIMEDOUT') v = ask(90000);
      if (!/cloudflared version/i.test(String(v.stdout) + String(v.stderr))) { try { fs.unlinkSync(target); } catch {} return cb(new Error(v.error && v.error.code === 'ETIMEDOUT' ? 'the downloaded file did not answer (try again)' : 'the downloaded file is not cloudflared')); }
      cb(null, target);
    } catch (e) { cb(e); }
  });
}

// Arguments for each kind of tunnel (the token goes in TUNNEL_TOKEN, not on
// the command line, so other programs cannot read it from the process list).
function plan(opt) {
  if (opt.tunnelToken) return { args: ['tunnel', '--no-autoupdate', 'run'], env: { TUNNEL_TOKEN: String(opt.tunnelToken) }, fixed: opt.hostname ? `https://${String(opt.hostname).replace(/^https?:\/\//, '').replace(/\/.*$/, '')}` : '' };
  return { args: ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${opt.port}`], env: {}, fixed: '' };
}

const QUICK_URL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;
const WAITS = [2000, 5000, 15000, 30000, 60000];

function start(opt) {
  const note = opt.note || (() => {});
  const p = plan(opt);
  let child = null; let stopped = false; let fails = 0; let timer = null;
  const st = { state: 'starting', url: p.fixed || '', error: '', started: Date.now() };
  const set = (k, extra = {}) => { Object.assign(st, { state: k }, extra); opt.onState && opt.onState({ ...st }); };
  function run() {
    if (stopped) return;
    const isJs = /\.js$/i.test(opt.bin);   // tests: a stand-in written in Node
    try {
      child = spawn(isJs ? process.execPath : opt.bin, isJs ? [opt.bin, ...p.args] : p.args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...p.env } });
    } catch (e) { set('failed', { error: e.message }); return again(); }
    if (child.pid && opt.onSpawn) opt.onSpawn(child.pid);
    let buf = ''; const startedAt = Date.now();
    const read = (d) => {
      buf = (buf + d).slice(-20000);
      if (!p.fixed) {
        const m = QUICK_URL.exec(String(d));
        if (m && m[0] !== 'https://api.trycloudflare.com' && st.url !== m[0]) { st.url = m[0]; note(`remote: address ${m[0].replace(/^https:\/\/([^.]{4})[^.]*/, 'https://$1...')}`); opt.onUrl && opt.onUrl(m[0]); }
      }
      if (/Registered tunnel connection|Connection [0-9a-f-]+ registered/i.test(String(d))) { fails = 0; if (st.state !== 'connected') { set('connected', { error: '' }); if (p.fixed && opt.onUrl) opt.onUrl(p.fixed); } }
      const bad = /failed to request quick Tunnel|Unauthorized|Provided Tunnel token is not valid|429 Too Many Requests/i.exec(String(d));
      if (bad) st.error = bad[0];
    };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.on('error', (e) => { st.error = e.message; });
    child.on('exit', (code) => {
      child = null;
      if (stopped) return;
      if (Date.now() - startedAt > 60000) fails = 0;
      note(`remote: tunnel ended (code ${code})${st.error ? ': ' + st.error : ''}`);
      if (!p.fixed) st.url = '';   // a quick tunnel gets a new address
      again();
    });
  }
  function again() {
    if (stopped) return;
    const wait = WAITS[Math.min(fails, WAITS.length - 1)]; fails++;
    set('reconnecting', { retryIn: wait });
    timer = setTimeout(run, Number(process.env.MIRROR_TUNNEL_RETRY_MS || wait));
  }
  run();
  return {
    state: () => ({ ...st }),
    pid: () => (child ? child.pid : 0),
    stop() { stopped = true; clearTimeout(timer); if (child) { try { child.kill(); } catch {} } set('off'); },
  };
}

module.exports = { find, download, releaseName, plan, start, QUICK_URL, toolsDir };
