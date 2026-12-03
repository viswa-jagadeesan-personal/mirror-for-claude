// Launch pictures: the REAL browser player (made-up chats, as in make_demo.js)
// caught at the moment Claude asks "Allow this?", placed into eye-catching
// cards for each site: GitHub / link preview, YouTube, X, Product Hunt,
// LinkedIn and a square for Instagram / Reddit.
//   node selftest/make_marketing.js [folder]     (default: docs/marketing/)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const smart = require('../smart.js');
const { connect } = require('./web_visual.js');

const root = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'docs', 'marketing'));
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-mkt-'));
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--anna-site'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
fs.writeFileSync(path.join(bridge, 'welcome.json'), JSON.stringify({ web: true, windows: true, terminal: true }));
const at = (m) => new Date(Date.now() - m * 60000).toISOString();
const rec = (id) => path.join(projects, 'C--anna-site', id + '.jsonl');
const put = (id, lines, m) => { fs.writeFileSync(rec(id), lines.map((l) => JSON.stringify(l)).join('\n') + '\n'); const t = new Date(Date.now() - m * 60000); fs.utimesSync(rec(id), t, t); };
const U = (text, m) => ({ type: 'user', timestamp: at(m), cwd: '/Users/anna/site', entrypoint: 'claude-vscode', permissionMode: 'default', message: { role: 'user', content: text } });
const A = (m, stop, content) => ({ type: 'assistant', timestamp: at(m), message: { model: 'claude-opus-5-5', stop_reason: stop, usage: { input_tokens: 9000, output_tokens: 400 }, content } });
const R = (id, m, text) => ({ type: 'user', timestamp: at(m), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
put('main', [U('Ship the dark mode', 4), A(3.5, 'tool_use', [{ type: 'text', text: 'Tests pass. Committing and pushing.' }]),
  A(3, 'tool_use', [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }]), R('t2', 2.8, 'PASS  42 tests'),
  A(2, 'tool_use', [{ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'git push --force origin main', description: 'Upload the commits to GitHub' } }])], 0.1);
put('fix', [U('Fix the login redirect', 9), A(6, 'end_turn', [{ type: 'text', text: 'Fixed: the redirect now keeps the page you came from.' }])], 6);
put('api', [U('Write the API docs', 12), A(1, 'tool_use', [{ type: 'text', text: 'Writing the endpoints section.' }])], 1);
fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), seven_day: { used: 64, resets_at: at(-3000) }, five_hour: { used: 31, resets_at: at(-140) } }));
const permission = { id: 'p1', session: 'main', cwd: '/Users/anna/site', tool: 'Bash', input: { command: 'git push --force origin main' }, words: 'Upload the commits to GitHub', canAlways: false, danger: ['force-pushes, which can erase commits on GitHub'], secrets: [] };

const logo = fs.readFileSync(path.join(root, 'web_assets', 'logo-256.png')).toString('base64');

// One card. phone / desk = data URLs of the real player pictures.
function card(o) {
  const { w, h, phone, desk, head1, head2, sub, big, square } = o;
  const s = square ? 1.15 : h / 640; // scale everything to the card's height (square: by eye)
  const pw = Math.round((square ? 300 : 280) * s * (big ? 1.08 : 1));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${w}px;height:${h}px;overflow:hidden}
body{background:#141413;font-family:'Segoe UI',system-ui,sans-serif;color:#FAF9F5;position:relative}
.glow{position:absolute;right:${-120 * s}px;top:${-160 * s}px;width:${760 * s}px;height:${760 * s}px;border-radius:50%;background:radial-gradient(circle,rgba(217,119,87,.42),rgba(217,119,87,.10) 45%,rgba(20,20,19,0) 70%)}
.grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.035) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.035) 1px,transparent 1px);background-size:${40 * s}px ${40 * s}px}
.left{position:absolute;left:${64 * s}px;top:0;bottom:0;width:${square ? w - 128 * s : w * 0.56}px;display:flex;flex-direction:column;justify-content:${square ? 'flex-start' : 'center'};padding-top:${square ? 64 * s : 0}px}
.brand{display:flex;align-items:center;gap:${14 * s}px;margin-bottom:${34 * s}px}
.brand img{width:${50 * s}px;height:${50 * s}px;border-radius:${11 * s}px}
.brand b{font-size:${30 * s}px;font-weight:700}
.beta{font-size:${15 * s}px;font-weight:800;color:#141413;background:#D97757;padding:${3 * s}px ${8 * s}px;border-radius:${4 * s}px;letter-spacing:.06em}
h1{font-size:${(big ? 80 : 52) * s}px;line-height:1.04;font-weight:900;letter-spacing:-.02em}
h1 em{font-style:normal;color:#E8916F;display:block}
p{margin-top:${26 * s}px;font-size:${(big ? 30 : 25) * s}px;color:#B8B5AC;line-height:1.35}
p b{color:#FAF9F5}
.chips{display:flex;gap:${10 * s}px;margin-top:${26 * s}px;flex-wrap:wrap}
.chips span{font-size:${17 * s}px;padding:${6 * s}px ${14 * s}px;border:1px solid #3A3936;border-radius:${30 * s}px;color:#D6D3CA;background:rgba(255,255,255,.03)}
.phone{position:absolute;${square ? `right:${70 * s}px;top:${410 * s}px;height:${h - 410 * s + 30}px;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end` : `right:${70 * s}px;top:50%;margin-top:${-pw * 1.07}px`};width:${pw}px;padding:${10 * s}px;border-radius:${44 * s}px;background:#0B0B0A;border:${2 * s}px solid #3A3936;box-shadow:0 ${30 * s}px ${80 * s}px rgba(0,0,0,.6),0 0 0 ${1 * s}px rgba(217,119,87,.25);transform:rotate(${square ? 0 : 4}deg)}
.phone img{width:100%;display:block;border-radius:${34 * s}px}
.desk{position:absolute;${square ? `left:${70 * s}px;bottom:${-170 * s}px;width:${250 * s}px` : `right:${pw + 30 * s}px;top:50%;margin-top:${-200 * s}px;width:${240 * s}px`};border-radius:${10 * s}px;overflow:hidden;border:1px solid #3A3936;box-shadow:0 ${20 * s}px ${50 * s}px rgba(0,0,0,.55);transform:rotate(${square ? -4 : -5}deg);opacity:.9}
.desk img{width:100%;display:block}
.url{position:absolute;left:${64 * s}px;bottom:${30 * s}px;font-size:${17 * s}px;color:#7A776F}
</style></head><body><div class="grid"></div><div class="glow"></div>
${desk && !o.noDesk ? `<div class="desk"><img src="${desk}"></div>` : ''}
<div class="phone"><img src="${phone}"></div>
<div class="left"><div class="brand"><img src="data:image/png;base64,${logo}"><b>Mirror for Claude</b><span class="beta">BETA</span></div>
<h1>${head1}<em>${head2}</em></h1>${sub ? `<p>${sub}</p>` : ''}
${o.chips ? `<div class="chips">${o.chips.map((c) => `<span>${c}</span>`).join('')}</div>` : ''}</div>
${o.url === false ? '' : `<div class="url">github.com/viswa-jagadeesan-personal/mirror-for-claude</div>`}
</body></html>`;
}

(async () => {
  const browser = smart.findBrowser();
  if (!browser || typeof WebSocket === 'undefined') { console.log('SKIP  needs Chrome or Edge and Node 22'); return; }
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1', MINI_PLAYER_SETTINGS: path.join(work, 's.json') } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = /MIRROR_WEB_URL (\S+)/.exec(said)[1];
  const profile = path.join(work, 'profile');
  const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--allow-file-access-from-files', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let port = ''; for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
  const cdp = await connect(`ws://127.0.0.1:${port[0]}${port[1].trim()}`);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, s);
  const run = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.value;
  const shot = async () => 'data:image/png;base64,' + (await send('Page.captureScreenshot', { format: 'png' })).data;
  const open = async (w, h, mobile) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: !!mobile });
    await send('Page.navigate', { url }); await sleep(500);
    await run(`localStorage.clear(); localStorage.setItem('mirror.welcomed', '1'); localStorage.setItem('mirror.theme', JSON.stringify('dark')); localStorage.setItem('mirror.lang', JSON.stringify('en')); true`);
    await send('Page.reload', {}); await sleep(1800);
  };
  try {
    fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify(permission));
    await open(390, 780, true); await sleep(800); const phone = await shot();
    await open(440, 720, false); await sleep(800); const desk = await shot();
    fs.writeFileSync(path.join(outDir, 'phone-allow.png'), Buffer.from(phone.split(',')[1], 'base64'));
    fs.writeFileSync(path.join(outDir, 'player-allow.png'), Buffer.from(desk.split(',')[1], 'base64'));

    const chips = ['VS Code', 'Cursor', 'JetBrains', 'Terminal', 'Phone'];
    const cards = [
      ['github-social.png', 1280, 640, { head1: 'Claude Code is waiting.', head2: 'Answer from your phone.', sub: 'Every chat live. <b>Allow or Deny</b> from a mini window, your terminal or your phone.', chips }],
      ['youtube-thumb.png', 1280, 720, { head1: 'Stop babysitting', head2: 'Claude Code.', big: true, url: false, noDesk: true }],
      ['x-card.png', 1200, 675, { head1: 'Never miss', head2: '"Allow this?" again.', sub: 'A mini player for every Claude Code chat. <b>Zero dependencies. All local.</b>', chips }],
      ['producthunt-1.png', 1270, 760, { head1: 'Claude Code asks.', head2: 'You answer anywhere.', sub: 'See every chat live and approve commands from a mini window, terminal or phone.', chips }],
      ['linkedin.png', 1200, 627, { head1: 'Claude Code is waiting.', head2: 'Answer from your phone.', sub: 'Every chat live. <b>Allow or Deny</b> from anywhere. Free for personal use.' }],
      ['square.png', 1080, 1080, { head1: 'Claude Code is waiting.', head2: 'Answer from your phone.', square: true, url: false, noDesk: true, sub: 'Allow or Deny<br>from anywhere.' }],
    ];
    for (const [name, w, h, o] of cards) {
      const file = path.join(work, name + '.html');
      fs.writeFileSync(file, card({ w, h, phone, desk, ...o }));
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url: 'file:///' + file.replace(/\\/g, '/') }); await sleep(900);
      fs.writeFileSync(path.join(outDir, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    }
    console.log('saved in ' + outDir + ': phone-allow.png, player-allow.png, ' + cards.map((c) => c[0]).join(', '));
  } finally {
    try { cdp.close(); } catch {} try { chrome.kill(); } catch {} try { server.kill(); } catch {}
    setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 1000);
  }
})();
