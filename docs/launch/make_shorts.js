// Builds the 3 YouTube Shorts (1080 x 1920, 30 fps, about 20 s each) for the
// free advertising plan in README.md. Scenes are drawn as pictures by headless
// Chrome, then joined with ffmpeg cross-fades. Output: Downloads\Mirror for Claude launch pictures\
// node docs/launch/make_shorts.js            build all three
// node docs/launch/make_shorts.js --scenes   only draw the scene pictures
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const DOCS = path.join(__dirname, '..');
const OUT = process.env.SHORTS_OUT || path.join(os.homedir(), 'Downloads', 'Mirror for Claude launch pictures');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-shorts-'));
const url = f => 'file:///' + path.join(DOCS, f).replace(/\\/g, '/');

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

const LOGO = fs.readFileSync(path.join(DOCS, 'assets', 'logo.svg'), 'utf8');
const CSS = `*{box-sizing:border-box}html,body{margin:0;width:1080px;height:1920px;overflow:hidden}
body{background:radial-gradient(900px 700px at 50% 30%,#3a2018 0%,#141415 65%);color:#ececec;font-family:"Segoe UI",system-ui,sans-serif;display:flex;flex-direction:column;align-items:center}
.brand{margin-top:110px;display:flex;align-items:center;gap:18px;font-size:38px;font-weight:600;color:#cfcfcf}.brand svg{width:56px;height:56px;border-radius:12px}
h1{margin:44px 70px 0;font-size:84px;line-height:1.08;font-weight:800;text-align:center;letter-spacing:-.02em}h1 em{font-style:normal;color:#E8916F}
.sub{margin:26px 90px 0;font-size:42px;line-height:1.3;color:#b9b9b9;text-align:center}.sub em{font-style:normal;color:#E8916F}
.pic{position:absolute;left:0;right:0;top:560px;height:1120px;display:flex;align-items:flex-start;justify-content:center}
.pic img{height:1120px;width:auto;max-width:940px;object-fit:contain;border-radius:26px;box-shadow:0 30px 90px rgba(0,0,0,.6),0 0 0 2px #2e2e30}
.slot{width:684px;height:1120px;border-radius:26px;box-shadow:0 30px 90px rgba(0,0,0,.6),0 0 0 2px #2e2e30}
.list{margin-top:80px;display:flex;flex-direction:column;gap:34px}.list div{font-size:56px;font-weight:600;background:#212122;border:2px solid #2e2e30;border-radius:22px;padding:28px 46px;min-width:760px}.list b{color:#E8916F;margin-right:22px}
.end{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;margin-top:-200px}.end svg{width:260px;height:260px;border-radius:56px;box-shadow:0 20px 80px rgba(217,119,87,.45)}
.end h2{font-size:96px;margin:56px 0 0;font-weight:800}.end p{font-size:50px;color:#b9b9b9;margin:22px 0 0;text-align:center;line-height:1.35}.end .cta{margin-top:60px;background:#D97757;color:#1a1a1b;font-weight:700;font-size:52px;padding:26px 56px;border-radius:24px}`;

const brand = `<div class="brand">${LOGO}Mirror for Claude</div>`;
const scene = (title, sub, inner) => `${brand}<h1>${title}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}${inner || ''}`;
const pic = f => `<div class="pic"><img src="${url(f)}"></div>`;
const list = items => `<div class="list">${items.map(([i, t]) => `<div><b>${i}</b>${t}</div>`).join('')}</div>`;
const end = `<div class="end">${LOGO}<h2>Mirror for Claude</h2><p>Free for personal use<br>VS Code · Cursor · terminal · phone</p><div class="cta">Link in description</div></div>`;

// Each Short: scenes of [html, seconds] or { gif, html, seconds } for an animated scene.
const SHORTS = [
  { file: 'short-approve-from-phone', scenes: [
    [scene('Claude Code <em>stopped.</em>', 'It has been waiting 20 minutes for you to press Allow.', pic('marketing/player-allow.png')), 5],
    [scene('Approve it from <em>your phone</em>', 'Allow, Deny, or answer Claude\'s question.', pic('marketing/phone-allow.png')), 5],
    [scene('Home Wi-Fi or <em>anywhere</em>', 'Scan a QR code. Android app with widget and push alerts.', pic('player-phone.png')), 5],
    [end, 4.5]] },
  { file: 'short-notified-when-waiting', scenes: [
    [scene('You walked away.', 'Claude Code asked a question <em>20 minutes ago</em>.', pic('player-dark.png')), 5],
    [scene('<em>Claude needs you</em>', 'Mirror shows it the moment Claude waits.', pic('marketing/player-allow.png')), 5],
    [scene('Get told <em>your way</em>', '', list([['♪', 'Sound'], ['▣', 'Desktop alert'], ['▯', 'Phone push'], ['#', 'Slack · Discord · Teams']])), 5],
    [end, 4.5]] },
  { file: 'short-watch-many-chats', scenes: [
    [scene('5 Claude Code chats.<br><em>One glance.</em>', 'Working, waiting, finished, failed: live.', pic('player-dark.png')), 5],
    { gif: 'player-demo.gif', html: scene('Every step, <em>live</em>', 'Commands, output and diffs as they happen.', '<div class="pic"><div class="slot"></div></div>'), seconds: 6 },
    [scene('Window, browser, <em>phone</em>, terminal', 'Dark, light and high-contrast. 9 languages.', pic('player-light.png')), 5],
    [end, 4.5]] },
];

function shoot(html, png) {
  const page = path.join(WORK, path.basename(png, '.png') + '.html');
  fs.writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>${CSS}</style><body>${html}</body>`);
  // Chrome now and then quits with status 1 when another Chrome is busy: try up to 3 times.
  for (let i = 0; ; i++) try { execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files',
    '--user-data-dir=' + path.join(WORK, 'profile'), '--window-size=1080,1920', '--virtual-time-budget=1500', '--screenshot=' + png, 'file:///' + page.replace(/\\/g, '/')],
    { stdio: 'ignore', windowsHide: true, timeout: 60000 }); break; } catch (e) { if (i >= 2) throw e; }
  if (!fs.existsSync(png)) throw new Error('no picture: ' + png);
}

function build(short, ff) {
  const T = 0.5, args = ['-y', '-v', 'error'], filters = [];
  short.scenes.forEach((s, i) => {
    const png = path.join(WORK, `${short.file}-${i}.png`);
    if (Array.isArray(s)) { shoot(s[0], png); args.push('-loop', '1', '-framerate', '30', '-t', String(s[1]), '-i', png); filters.push(`[${args.filter(a => a === '-i').length - 1}:v]format=yuv420p,setsar=1[s${i}]`); }
    else {
      shoot(s.html, png);
      args.push('-loop', '1', '-framerate', '30', '-t', String(s.seconds), '-i', png);
      const bg = args.filter(a => a === '-i').length - 1;
      args.push('-ignore_loop', '0', '-t', String(s.seconds), '-i', path.join(DOCS, s.gif));
      const g = bg + 1;
      // The slot sits under the headline: same place the picture would be.
      filters.push(`[${g}:v]fps=30,scale=684:1120:flags=lanczos[g${i}]`, `[${bg}:v][g${i}]overlay=(W-w)/2:560:shortest=1,format=yuv420p,setsar=1[s${i}]`);
    }
  });
  const dur = short.scenes.map(s => Array.isArray(s) ? s[1] : s.seconds);
  let last = 's0', offset = 0;
  for (let i = 1; i < dur.length; i++) {
    offset += dur[i - 1] - T;
    const out = i === dur.length - 1 ? 'v' : 'x' + i;
    filters.push(`[${last}][s${i}]xfade=transition=fade:duration=${T}:offset=${offset.toFixed(2)}[${out}]`);
    last = out;
  }
  const mp4 = path.join(OUT, `mirror-for-claude-${short.file}.mp4`);
  args.push('-filter_complex', filters.join(';'), '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart', mp4);
  execFileSync(ff, args, { stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
  // Thumbnail = first scene
  fs.copyFileSync(path.join(WORK, `${short.file}-0.png`), path.join(OUT, `mirror-for-claude-${short.file}-thumb.png`));
  return mp4;
}

try {
  fs.mkdirSync(OUT, { recursive: true });
  if (process.argv.includes('--scenes')) {
    for (const s of SHORTS) s.scenes.forEach((x, i) => { const png = path.join(OUT, `scene-${s.file}-${i}.png`); shoot(Array.isArray(x) ? x[0] : x.html, png); console.log(png); });
  } else { const ff = ffmpegPath(); for (const s of SHORTS) console.log(build(s, ff)); }
} finally {
  for (let i = 0; i < 5; i++) { try { fs.rmSync(WORK, { recursive: true, force: true }); break; } catch (e) { execFileSync(process.execPath, ['-e', 'setTimeout(()=>{},400)']); } }
}
