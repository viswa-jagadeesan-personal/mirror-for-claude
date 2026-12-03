// The shared list of settings and buttons (catalog.json), for every player:
//  - settings: defaults, checking a value against its kind, and a patch that
//    keeps every other key of settings.json (the browser server, the terminal
//    player and the Windows window all save through the same rules);
//  - tools: the commands behind the Tools buttons, a fixed list (no shell, no
//    text from a page ever becomes a command), output given back as text.
//   node catalog.js list | get | set <key> <json> | tool <id> [arg]   (for the Windows window)
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const here = __dirname;
const catalog = JSON.parse(fs.readFileSync(path.join(here, 'catalog.json'), 'utf8'));
const byKey = new Map(catalog.settings.map((s) => [s.key, s]));
const settingsFile = () => process.env.MINI_PLAYER_SETTINGS || path.join(here, 'settings.json');
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

function defaults() { const d = {}; for (const s of catalog.settings) d[s.key] = s.default; return d; }

// A value for setting `key`, or { error } in plain words.
function check(key, value) {
  const s = byKey.get(key);
  if (!s) return { error: `Unknown setting: ${key}` };
  const bad = (why) => ({ error: `${s.label.replace(/:$/, '')}: ${why}` });
  switch (s.type) {
    case 'bool': return typeof value === 'boolean' ? { value } : bad('must be on or off');
    case 'flag': {
      if (typeof value === 'boolean') return { value: value ? s.on : s.off };
      return value === s.on || value === s.off ? { value } : bad(`must be ${s.on} or ${s.off}`);
    }
    case 'choice': {
      const c = s.choices.find((x) => x.v === value || String(x.v) === String(value));
      return c ? { value: c.v } : bad('not one of the choices');
    }
    case 'language': return /^(auto|en|es|pt|fr|de|ja|zh|hi|ar)$/.test(String(value)) ? { value: String(value) } : bad('unknown language');
    case 'multi': {
      if (!Array.isArray(value)) return bad('must be a list');
      const ok = s.choices.map((x) => x.v);
      const out = [...new Set(value.map(String))];
      return out.every((v) => ok.includes(v)) ? { value: ok.filter((v) => out.includes(v)) } : bad('has an unknown choice');
    }
    case 'text': {
      const v = String(value == null ? '' : value).trim();
      if (v.length > 2000) return bad('too long');
      return !s.pattern || new RegExp(s.pattern).test(v) ? { value: v } : bad('not in the right form');
    }
    case 'time': {
      const v = String(value == null ? '' : value).trim();
      return v === '' || /^([01]?\d|2[0-3]):[0-5]\d$/.test(v) ? { value: v } : bad('use a time like 22:00, or leave it empty');
    }
    case 'percent': {
      const v = value === '' || value == null ? 0 : Number(String(value).replace('%', ''));
      return Number.isInteger(v) && v >= 0 && v <= 100 ? { value: v } : bad('a whole number from 0 to 100');
    }
    case 'number': {
      const v = value === '' || value == null ? s.default : Number(String(value).replace('$', ''));
      if (!Number.isFinite(v) || v < s.min || v > s.max) return bad(`a number from ${s.min} to ${s.max}`);
      if (!s.decimals && !Number.isInteger(v)) return bad('a whole number');
      return { value: v };
    }
    case 'fraction': {   // shown as %, kept as 0..1
      let v = Number(String(value).replace('%', ''));
      if (v > 0 && v <= 1) v = Math.round(v * 100);
      return Number.isFinite(v) && v >= s.min && v <= s.max ? { value: Math.round(v) / 100 } : bad(`a number from ${s.min} to ${s.max}`);
    }
    case 'lines': {
      const list = Array.isArray(value) ? value : String(value || '').split(/\r?\n/);
      const out = list.map((x) => String(x).trim()).filter(Boolean);
      return out.length <= 50 && out.every((x) => x.length <= 1000) ? { value: out } : bad('too many or too long lines');
    }
    default: return bad('unknown kind');
  }
}

// What a player may see: every catalog setting (saved value or default); a
// secret shows only whether it is set.
function view(saved = readJson(settingsFile()) || {}) {
  const out = {};
  for (const s of catalog.settings) {
    const v = s.key in saved ? saved[s.key] : s.default;
    out[s.key] = s.secret ? (v ? '•••• set' : '') : v;
  }
  return out;
}

// Save some settings. local = asked from this computer (a phone may not change
// localOnly settings). Every other key of settings.json is kept.
function save(patch, { local = true, file = settingsFile() } = {}) {
  const errors = []; const clean = {};
  for (const [k, v] of Object.entries(patch || {})) {
    const s = byKey.get(k);
    if (!s) { errors.push(`Unknown setting: ${k}`); continue; }
    if (s.localOnly && !local) { errors.push(`${s.label.replace(/:$/, '')}: only on the computer itself`); continue; }
    if (s.secret && typeof v === 'string' && v.startsWith('•')) continue;   // the masked value came back unchanged
    const r = check(k, v);
    if (r.error) errors.push(r.error); else clean[k] = r.value;
  }
  if (errors.length) return { ok: false, error: errors.join('; ') };
  const cur = readJson(file) || {};
  Object.assign(cur, clean);
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(cur, null, 2));
  fs.renameSync(`${file}.tmp`, file);
  return { ok: true, saved: Object.keys(clean) };
}

// ---------------------------------------------------------------- one-click modes
// The settings a mode changes; "defaults" (Normal) = everything any mode changes, back to its default.
function modePatch(id) {
  const m = (catalog.modes || []).find((x) => x.id === id);
  if (!m) return null;
  const p = {};
  if (m.set !== 'defaults') Object.assign(p, JSON.parse(JSON.stringify(m.set)));
  else for (const x of catalog.modes) if (x.set !== 'defaults') for (const k of Object.keys(x.set)) p[k] = JSON.parse(JSON.stringify(byKey.get(k).default));
  // Tidied as saving would (a list in the list's own order), so "is this mode on" can compare.
  for (const k of Object.keys(p)) { const r = check(k, p[k]); if (!r.error) p[k] = r.value; }
  return p;
}
// Is this mode what the settings are now? (values: settings as a player sees them)
function modeOn(id, values) {
  const p = modePatch(id);
  const tidy = (k, v) => { const r = check(k, v); return JSON.stringify(r.error ? v : r.value); };
  return !!p && Object.entries(p).every(([k, v]) => tidy(k, values[k]) === JSON.stringify(v));
}

// ---------------------------------------------------------------- tools
const tools =new Map(catalog.actions.filter((a) => a.place === 'tools').map((a) => [a.id, a]));
const node = process.execPath;

// Run one program, collect its words (at most 40 KB), end it after `ms`.
function run(file, args, { ms = 120000, cwd = here, env = process.env } = {}) {
  return new Promise((done) => {
    let out = ''; let ended = false;
    let p;
    try { p = spawn(file, args, { cwd, env, windowsHide: true }); } catch (e) { return done({ ok: false, out: String(e.message) }); }
    const add = (d) => { if (out.length < 40000) out += d; };
    p.stdout.on('data', add); p.stderr.on('data', add);
    const t = setTimeout(() => { if (!ended) { out += '\n(stopped: took too long)'; try { p.kill(); } catch {} } }, ms);
    p.on('error', (e) => { ended = true; clearTimeout(t); done({ ok: false, out: out + String(e.message) }); });
    p.on('close', (code) => { ended = true; clearTimeout(t); done({ ok: code === 0, code, out: out.trim() }); });
  });
}
// Start a program that keeps running on its own (a player, a terminal).
function launch(file, args, opts = {}) {
  try {
    const p = spawn(file, args, { cwd: here, detached: true, stdio: 'ignore', windowsHide: !opts.show, ...opts.spawn });
    p.on('error', () => {}); p.unref();
    return { ok: true };
  } catch (e) { return { ok: false, out: e.message }; }
}

// The terminal player in a new terminal window of this system.
function terminalCommand(platform = process.platform) {
  const script = path.join(here, 'mirror.js');
  if (platform === 'win32') {
    const wt = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WindowsApps', 'wt.exe');
    if (fs.existsSync(wt)) return [wt, ['-w', 'new', node, script]];
    return [process.env.ComSpec || 'cmd.exe', ['/c', 'start', '""', node, script]];
  }
  if (platform === 'darwin') return ['osascript', ['-e', `tell application "Terminal" to do script ${JSON.stringify(`${JSON.stringify(node)} ${JSON.stringify(script)}`)}`]];
  return ['x-terminal-emulator', ['-e', node, script]];
}

// Is this tool usable here? A reason in plain words when not.
function why(id, platform = process.platform) {
  const t = tools.get(id);
  if (!t) return 'Unknown tool';
  if (t.os && t.os !== platform) return 'Only on Windows';
  if (id === 'buildApk' && !fs.existsSync(path.join(here, 'android', 'build_apk.js'))) return 'The phone app source is not here';
  return '';
}

async function tool(id, arg = '', { bridge = path.join(here, 'bridge'), env = process.env } = {}) {
  const no = why(id);
  if (no) return { ok: false, out: no };
  const a = String(arg || '').slice(0, 2000);
  switch (id) {
    case 'openBrowserPlayer': return launch(node, [path.join(here, 'mirror_web.js')]);
    // The mini games in a window of their own (the Windows player docks it to its side itself).
    case 'openGames': return launch(node, [path.join(here, 'mirror_web.js'), '--games']);
    case 'openWindowsPlayer': return launch('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(here, 'start.ps1'), '-Show']);
    case 'openTerminalPlayer': { const [f, args] = terminalCommand(); return launch(f, args, { show: true }); }
    case 'autostart': {
      const autostart = require('./autostart.js');
      const r = autostart.isOn() ? autostart.disable(bridge) : autostart.enable(here, bridge);
      return { ok: !!(r && r.ok !== false), on: autostart.isOn(), out: autostart.isOn() ? 'Phone anywhere starts with the computer.' : 'Phone anywhere no longer starts with the computer.' };
    }
    case 'frictionShow': return run(node, ['friction.js', '--bridge', bridge], { env });
    case 'doctor': return run(node, ['doctor.js', '--bridge', bridge], { env, ms: 300000 });
    case 'doctorFix': return run(node, ['doctor.js', '--fix', '--bridge', bridge], { env, ms: 300000 });
    case 'installCheck': return run(node, ['install.js', '--check'], { env });
    // Asks now; the "is out" line of every player then shows (bridge/update.json).
    case 'updateCheck': return run(node, ['update.js', '--check-words'], { env: { ...env, MINI_PLAYER_BRIDGE: bridge }, ms: 30000 });
    case 'installRepair': return run(node, ['install.js'], { env, ms: 300000 });
    case 'installReport': return run(node, ['install.js', '--report'], { env });
    case 'installUninstall': return run(node, ['install.js', '--uninstall'], { env });
    case 'smartStatus': return run(node, ['smart.js', 'status', a], { env });
    case 'snapshots': return run(node, ['smart.js', 'snapshots', a], { env });
    case 'dangerCheck': {
      if (!a.trim()) return { ok: false, out: 'Type the command to check.' };
      return run(node, ['smart.js', 'danger', 'Bash', JSON.stringify({ command: a }), here], { env });
    }
    case 'shot': {
      if (!/^https?:\/\/\S+$/.test(a.trim())) return { ok: false, out: 'Type a web address (http://... or https://...).' };
      const downloads = process.env.MIRROR_DOWNLOADS || path.join(require('os').homedir(), 'Downloads');
      const out = path.join(downloads, `page-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.png`);
      return run(node, ['smart.js', 'shot', a.trim(), out], { env });
    }
    case 'scanNow': return run(node, ['sessions_scan.js', '--once', '--bridge', bridge], { env });
    case 'buildApk': return run(node, [path.join('android', 'build_apk.js')], { env, ms: 600000 });
    case 'runTests': return run(process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : 'npm', process.platform === 'win32' ? ['/c', 'npm', 'test'] : ['test'], { env, ms: 1800000 });
    default: return { ok: false, out: 'Unknown tool' };
  }
}

module.exports = { catalog, byKey, defaults, check, view, save, modePatch, modeOn, tools, tool, why, terminalCommand, settingsFile };

if (require.main === module) {
  const [cmd, a, b] = process.argv.slice(2);
  const print = (x) => process.stdout.write(`${JSON.stringify(x)}\n`);
  (async () => {
    if (cmd === 'list') print(catalog);
    else if (cmd === 'get') print(view());
    else if (cmd === 'set') { let v; try { v = JSON.parse(b); } catch { v = b; } print(save({ [a]: v })); }
    else if (cmd === 'save') { let p = {}; try { p = JSON.parse(fs.readFileSync(a, 'utf8')); } catch (e) { return print({ ok: false, error: e.message }); } print(save(p)); }
    else if (cmd === 'mode') { const p = modePatch(a); print(p ? { ...save(p), mode: a } : { ok: false, error: `Unknown mode: ${a}` }); }
    else if (cmd === 'tool') print(await tool(a, b));
    else if (cmd === 'why') print({ why: why(a) });
    else if (cmd === 'serve') {
      // Kept running by the Windows player while its Settings window is open: one JSON
      // line in ({ patch }), one answer line out, so Save needs no new program (~120 ms).
      // Ends when the player closes its input, or answers { restart: true } once this
      // file or catalog.json changed (the player then starts a fresh one).
      const stamp = () => [__filename, path.join(here, 'catalog.json'), path.join(here, 'past_chats.js'), path.join(here, 'chat_delete.js'), path.join(here, 'chat_names.js')].map((f) => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }).join('|');
      const started = stamp();
      let buf = '';
      let idle = null;
      const rest = () => { clearTimeout(idle); idle = setTimeout(() => process.exit(0), 5 * 60 * 1000); };
      rest();
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (d) => {
        rest();
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          if (stamp() !== started) { print({ ok: false, restart: true }); process.exit(0); }
          let q; try { q = JSON.parse(line); } catch (e) { print({ ok: false, error: e.message }); continue; }
          try {
            // { whyAll: true }: why each tool cannot run here ('' = it can), for the Tools window.
            if (q.whyAll) { const whys = {}; for (const id of tools.keys()) whys[id] = why(id); print({ ok: true, whys }); }
            // Past chats and Delete of the Windows player (2026-12-03): a node start per search key
            // and per delete held its window 100 to 200 ms; through this kept one a few ms.
            else if (q.past) print(require('./past_chats.js').list(q.past));
            else if (q.deleteChat) print(require('./chat_delete.js').remove(q.deleteChat));
            else print(save(q.patch || {}));
          } catch (e) { print({ ok: false, error: e.message }); }
        }
      });
      process.stdin.on('end', () => process.exit(0));
    }
    else { print({ error: 'usage: node catalog.js list | get | set <key> <json> | save <file.json> | mode <id> | tool <id> [arg] | why <id>' }); process.exitCode = 2; }
  })();
}
