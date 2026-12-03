// Builds docs/terminal-demo.gif: the terminal player (node mirror.js) with
// made-up chats only. Every frame is one real picture of mirror.js --once
// (its own colours), drawn as HTML, photographed by headless Chrome and joined
// into a GIF with ffmpeg. Nothing of this computer is shown: the chats, the
// bridge and the settings all live in a throwaway folder deleted at the end.
//   node docs/launch/make_terminal_gif.js            build docs/terminal-demo.gif
//   node docs/launch/make_terminal_gif.js --frames   keep the frame pictures (prints the folder)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const OUT = path.join(ROOT, 'docs', 'terminal-demo.gif');
const WORK = fs.mkdtempSync(path.join(process.env.GIF_WORK || os.tmpdir(), 'mirror-gif-'));
const keepFrames = process.argv.includes('--frames');
const COLS = 84, ROWS = 22;

function find(list) { for (const p of list) if (p && fs.existsSync(p)) return p; throw new Error('not found: ' + list[0]); }
const CHROME = find([process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']);
function ffmpegPath() {
  try { return execFileSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/)[0].trim(); } catch (e) {}
  const base = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(base)) for (const d of fs.readdirSync(base)) if (/ffmpeg/i.test(d)) {
    const stack = [path.join(base, d)];
    while (stack.length) { const p = stack.pop(); for (const e of fs.readdirSync(p, { withFileTypes: true })) { const q = path.join(p, e.name); if (e.isDirectory()) stack.push(q); else if (e.name === 'ffmpeg.exe') return q; } }
  }
  throw new Error('ffmpeg not found');
}

// ---------------------------------------------------------------- made-up chats
const projects = path.join(WORK, 'projects'); const bridge = path.join(WORK, 'bridge');
const settings = path.join(WORK, 'settings.json');
fs.mkdirSync(bridge, { recursive: true }); fs.writeFileSync(settings, '{"language":"en"}');
const at = (secAgo) => new Date(Date.now() - secAgo * 1000).toISOString();
const user = (text, s, cwd) => ({ type: 'user', timestamp: at(s), cwd, message: { role: 'user', content: text } });
const said = (text, s) => ({ type: 'assistant', timestamp: at(s), message: { stop_reason: 'end_turn', content: [{ type: 'text', text }] } });
const think = (text, s) => ({ type: 'assistant', timestamp: at(s), message: { stop_reason: null, content: [{ type: 'thinking', thinking: text }] } });
const tool = (id, name, input, s) => ({ type: 'assistant', timestamp: at(s), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, s, content = 'ok') => ({ type: 'user', timestamp: at(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } });
function chat(folder, name, title, lines, secAgo) {
  fs.mkdirSync(path.join(projects, folder), { recursive: true });
  const f = path.join(projects, folder, name + '.jsonl');
  fs.writeFileSync(f, [{ type: 'custom-title', customTitle: title, sessionId: name }, ...lines].map((l) => JSON.stringify(l)).join('\n') + '\n');
  const t = new Date(Date.now() - secAgo * 1000); fs.utimesSync(f, t, t);
}
const SHOP = '/work/shop', API = '/work/api', DOCS = '/work/docs';
function background() {
  chat('-work-api', 'api', 'Fix the login bug', [user('Fix the login bug and run the tests', 600, API),
    tool('a1', 'Read', { file_path: API + '/src/login.ts' }, 590), result('a1', 589),
    tool('a2', 'Edit', { file_path: API + '/src/login.ts', old_string: 'user.name === pass', new_string: 'check(user, pass)' }, 580), result('a2', 579),
    tool('a3', 'Bash', { command: 'npm test', description: 'Run the tests' }, 570), result('a3', 560, '42 passing'),
    said('Fixed: login now checks the password hash. All 42 tests pass.', 555)], 240);
  chat('-work-docs', 'docs', 'Write the release notes', [user('Write the release notes for 2.1', 9000, DOCS),
    tool('d1', 'Write', { file_path: DOCS + '/RELEASE.md', content: '# 2.1' }, 8990), result('d1', 8989),
    said('The release notes are in RELEASE.md.', 8980)], 8900);
}
const shop = [user('Add a dark mode switch to the settings page', 40, SHOP),
  think('The theme lives in theme.css; the switch goes in Settings.tsx.', 36),
  tool('s1', 'Read', { file_path: SHOP + '/src/Settings.tsx' }, 34), result('s1', 33),
  tool('s2', 'Edit', { file_path: SHOP + '/src/Settings.tsx', old_string: '<Language />', new_string: '<Language />\n<DarkMode />' }, 20)];
const shopFile = (lines, sec = 1) => chat('-work-shop', 'shop', 'Dark mode switch', lines, sec);

// ---------------------------------------------------------------- one picture of mirror.js
function picture(keys) {
  const env = { ...process.env, MINI_PLAYER_SETTINGS: settings, MINI_PLAYER_NO_LIMITS: '1', MIRROR_TEST_QUIET: '1', MIRROR_NET_ASSUME: 'on', LANG: 'en_US.UTF-8' };
  delete env.NO_COLOR;
  const r = spawnSync(process.execPath, [path.join(ROOT, 'mirror.js'), '--once', '--width', String(COLS), '--height', String(ROWS), '--lang', 'en',
    '--projects', projects, '--bridge', bridge, ...(keys ? ['--keys', keys] : [])], { encoding: 'utf8', env, windowsHide: true });
  if (r.status !== 0) throw new Error('mirror.js: ' + r.stderr);
  return r.stdout;
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function toHtml(ansi) {
  let out = ''; let f = null, b = null, bold = false;
  const span = (text) => { if (!text) return; const st = [f && `color:${f}`, b && `background:${b}`, bold && 'font-weight:bold'].filter(Boolean).join(';'); out += st ? `<span style="${st}">${esc(text)}</span>` : esc(text); };
  const parts = ansi.replace(/\r/g, '').split(/(\x1b\[[0-9;]*m)/);
  for (const p of parts) {
    const m = /^\x1b\[([0-9;]*)m$/.exec(p);
    if (!m) { span(p); continue; }
    const n = m[1].split(';').map(Number);
    for (let i = 0; i < n.length; i++) {
      if (n[i] === 38 && n[i + 1] === 2) { f = `rgb(${n[i + 2]},${n[i + 3]},${n[i + 4]})`; i += 4; }
      else if (n[i] === 48 && n[i + 1] === 2) { b = `rgb(${n[i + 2]},${n[i + 3]},${n[i + 4]})`; i += 4; }
      else if (n[i] === 39) f = null; else if (n[i] === 49) b = null;
      else if (n[i] === 1) bold = true; else if (n[i] === 22) bold = false;
      else if (n[i] === 0) { f = b = null; bold = false; }
    }
  }
  return out;
}
const CSS = `html,body{margin:0;background:#1E1E1E}
.term{width:${COLS}ch;margin:0;padding:14px 16px;color:#CCCCCC;font:15px/1.3 Consolas,'Cascadia Mono','DejaVu Sans Mono',monospace;white-space:pre;overflow:hidden;height:${ROWS * 1.3}em}
.bar{height:26px;background:#2D2D2D;display:flex;align-items:center;padding-left:12px;gap:8px}
.bar i{width:12px;height:12px;border-radius:50%;display:inline-block}
.bar b{font:12px 'Segoe UI',sans-serif;color:#9A9A9A;margin-left:10px;font-weight:normal}`;
let frameNo = 0; const frames = [];
function shoot(ansi, seconds) {
  const name = `f${String(frameNo++).padStart(3, '0')}`;
  const page = path.join(WORK, name + '.html'); const png = path.join(WORK, name + '.png');
  fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${CSS}</style><body><div class="bar"><i style="background:#FF5F57"></i><i style="background:#FEBC2E"></i><i style="background:#28C840"></i><b>node mirror.js</b></div><pre class="term">${toHtml(ansi)}</pre></body>`);
  for (let i = 0; ; i++) try {
    execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files', '--no-first-run',
      '--user-data-dir=' + path.join(WORK, 'profile'), `--window-size=${W},${H}`, '--virtual-time-budget=800', '--screenshot=' + png, 'file:///' + page.replace(/\\/g, '/')],
    { stdio: 'ignore', windowsHide: true, timeout: 60000 }); break;
  } catch (e) { if (i >= 2) throw e; }
  frames.push({ png, seconds });
}
// The window: COLS characters of 15 px Consolas (8.25 px each) plus padding, ROWS lines of 19.5 px plus the title bar.
const W = Math.ceil(COLS * 8.25 + 32), H = Math.ceil(ROWS * 19.5 + 28 + 26);
const pause = (ms) => { const end = Date.now() + ms; while (Date.now() < end) { /* the spinner moves with the clock */ } };

try {
  background();
  // 1. Claude is working on the shop chat: spinner, steps.
  shopFile(shop);
  for (let i = 0; i < 4; i++) { shoot(picture(), 0.3); pause(130); }
  // 2. The Edit finished; Claude asks to run the tests -> Approval, a/A/d keys.
  shopFile([...shop, result('s2', 6, 'Added 1 line'), tool('s3', 'Bash', { command: 'npm test', description: 'Run the tests' }, 2)]);
  fs.writeFileSync(path.join(bridge, 'player_alive.txt'), 'demo');
  fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'demo-1', time: Date.now(), tool: 'Bash', words: 'Run the tests', input: { command: 'npm test', description: 'Run the tests' }, canAlways: true, cwd: SHOP, session: 'shop' }));
  shoot(picture(), 2.6);
  // 3. Allowed (a): the tests run.
  fs.rmSync(path.join(bridge, 'permission.json'));
  for (let i = 0; i < 4; i++) { shoot(picture(), 0.3); pause(130); }
  // 4. Finished: Claude's reply, the chat is Done.
  shopFile([...shop, result('s2', 8, 'Added 1 line'), tool('s3', 'Bash', { command: 'npm test', description: 'Run the tests' }, 6), result('s3', 3, '18 passing'),
    said('Done: Settings has a Dark mode switch, saved per user. All 18 tests pass.', 1)]);
  shoot(picture(), 2.4);
  // 5. Down, Enter: follow another chat.
  shoot(picture('j'), 0.8);
  shoot(picture('j\\r'), 3.2);

  const ff = ffmpegPath();
  const list = path.join(WORK, 'frames.txt');
  fs.writeFileSync(list, frames.map((f) => `file '${f.png.replace(/\\/g, '/')}'\nduration ${f.seconds}`).join('\n') + `\nfile '${frames[frames.length - 1].png.replace(/\\/g, '/')}'\n`);
  execFileSync(ff, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none', '-loop', '0', OUT], { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
  console.log(`${OUT}  ${Math.round(fs.statSync(OUT).size / 1024)} KB, ${frames.length} frames, ${W} x ${H}`);
} finally {
  if (keepFrames) console.log('frames kept in ' + WORK);
  else for (let i = 0; i < 10; i++) { try { fs.rmSync(WORK, { recursive: true, force: true }); break; } catch (e) { pause(500); } }
}
