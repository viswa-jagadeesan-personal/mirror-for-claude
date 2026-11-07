// Pictures for the README: the browser player with made-up chats, in dark,
// light and on a phone, and an animated GIF of it at work (a task running,
// the weekly bar, minimizing the chats, the Allow box). Plain Node: a small
// PNG reader and GIF writer are below (no packages).
//   node selftest/make_demo.js [folder]     (default: docs/)
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { spawn } = require('child_process');
const smart = require('../smart.js');
const { connect } = require('./web_visual.js');

const root = path.join(__dirname, '..');
const outDir = path.resolve(process.argv[2] || path.join(root, 'docs'));
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- PNG -> RGBA
function readPng(buf) {
  let p = 8; let w = 0; let h = 0; let ct = 0; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p); const type = buf.toString('ascii', p + 4, p + 8); const data = buf.slice(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3; const raw = zlib.inflateSync(Buffer.concat(idat)); const stride = w * bpp;
  const out = Buffer.alloc(w * h * 4); const prev = Buffer.alloc(stride); const cur = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; raw.copy(cur, 0, y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0; const b = prev[x]; const c = x >= bpp ? prev[x - bpp] : 0;
      let v = cur[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const pp = a + b - c; const pa = Math.abs(pp - a); const pb = Math.abs(pp - b); const pc = Math.abs(pp - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      cur[x] = v & 255;
    }
    for (let x = 0; x < w; x++) { out[(y * w + x) * 4] = cur[x * bpp]; out[(y * w + x) * 4 + 1] = cur[x * bpp + 1]; out[(y * w + x) * 4 + 2] = cur[x * bpp + 2]; out[(y * w + x) * 4 + 3] = 255; }
    cur.copy(prev);
  }
  return { w, h, rgba: out };
}

// ---------------------------------------------------------------- GIF writer
// One palette for all frames: the 256 most used colours (UI pictures have
// few), every other colour to its nearest.
function makeGif(frames, w, h) {
  const count = new Map();
  for (const f of frames) for (let i = 0; i < f.rgba.length; i += 4 * 3) { const k = (f.rgba[i] << 16) | (f.rgba[i + 1] << 8) | f.rgba[i + 2]; count.set(k, (count.get(k) || 0) + 1); }
  const pal = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 256).map((e) => e[0]);
  while (pal.length < 256) pal.push(0);
  const near = new Map();
  const index = (k) => {
    let i = near.get(k); if (i !== undefined) return i;
    const r = k >> 16; const g = (k >> 8) & 255; const b = k & 255; let best = 0; let bd = 1e9;
    for (let j = 0; j < 256; j++) { const q = pal[j]; const d = (r - (q >> 16)) ** 2 * 3 + (g - ((q >> 8) & 255)) ** 2 * 4 + (b - (q & 255)) ** 2 * 2; if (d < bd) { bd = d; best = j; } }
    near.set(k, best); return best;
  };
  const out = [Buffer.from('GIF89a')];
  const head = Buffer.alloc(7); head.writeUInt16LE(w, 0); head.writeUInt16LE(h, 2); head[4] = 0xF7; head[5] = 0; head[6] = 0; out.push(head);
  const ct = Buffer.alloc(768); pal.forEach((q, j) => { ct[j * 3] = q >> 16; ct[j * 3 + 1] = (q >> 8) & 255; ct[j * 3 + 2] = q & 255; }); out.push(ct);
  out.push(Buffer.from([0x21, 0xFF, 0x0B, ...Buffer.from('NETSCAPE2.0'), 0x03, 0x01, 0x00, 0x00, 0x00]));   // loop for ever
  for (const f of frames) {
    const gce = Buffer.from([0x21, 0xF9, 0x04, 0x04, 0, 0, 0, 0]); gce.writeUInt16LE(Math.round(f.delay / 10), 4); out.push(gce);
    const id = Buffer.alloc(10); id[0] = 0x2C; id.writeUInt16LE(w, 5); id.writeUInt16LE(h, 7); id[9] = 0; out.push(id);
    const px = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) px[i] = index((f.rgba[i * 4] << 16) | (f.rgba[i * 4 + 1] << 8) | f.rgba[i * 4 + 2]);
    out.push(Buffer.from([8]), lzwBlocks(px));
  }
  out.push(Buffer.from([0x3B]));
  return Buffer.concat(out);
}
function lzwBlocks(px) {
  const clear = 256; const end = 257; let size = 9; let next = 258; let dict = new Map();
  const bytes = []; let acc = 0; let bits = 0;
  const emit = (code) => { acc |= code << bits; bits += size; while (bits >= 8) { bytes.push(acc & 255); acc >>>= 8; bits -= 8; } };
  emit(clear);
  let w = px[0];
  for (let i = 1; i < px.length; i++) {
    const k = px[i]; const key = (w << 8) | k;
    if (dict.has(key)) { w = dict.get(key); continue; }
    emit(w);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { emit(clear); dict = new Map(); next = 258; size = 9; }
    w = k;
  }
  emit(w); emit(end);
  if (bits > 0) bytes.push(acc & 255);
  const blocks = [];
  for (let i = 0; i < bytes.length; i += 255) { const part = bytes.slice(i, i + 255); blocks.push(Buffer.from([part.length]), Buffer.from(part)); }
  blocks.push(Buffer.from([0]));
  return Buffer.concat(blocks);
}

// ---------------------------------------------------------------- made-up chats
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'mirror-demo-'));
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--anna-site'), { recursive: true }); fs.mkdirSync(path.join(bridge, 'failed'), { recursive: true });
const at = (m) => new Date(Date.now() - m * 60000).toISOString();
const rec = (id) => path.join(projects, 'C--anna-site', id + '.jsonl');
const put = (id, lines, m) => { fs.writeFileSync(rec(id), lines.map((l) => JSON.stringify(l)).join('\n') + '\n'); const t = new Date(Date.now() - m * 60000); fs.utimesSync(rec(id), t, t); };
const U = (text, m) => ({ type: 'user', timestamp: at(m), cwd: '/Users/anna/site', entrypoint: 'claude-vscode', permissionMode: 'auto', message: { role: 'user', content: text } });
const A = (m, stop, content) => ({ type: 'assistant', timestamp: at(m), message: { model: 'claude-opus-5-5', stop_reason: stop, usage: { input_tokens: 9000, output_tokens: 400 }, content } });
const R = (id, m, text) => ({ type: 'user', timestamp: at(m), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text }] } });
const main = [U('Add a dark mode to the settings page', 4), A(3.5, 'tool_use', [{ type: 'text', text: 'Sure. First the current styles, then the switch.' }]),
  A(3.4, 'tool_use', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: '/Users/anna/site/src/settings.css' } }]), R('t1', 3.3, '...'),
  A(3, 'tool_use', [{ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'npm test -- settings', description: 'Run the settings tests' } }]), R('t2', 2.8, 'PASS  settings.test.js (6 tests)')];
put('main', main, 0.1);
put('fix', [U('Fix the login redirect', 9), A(6, 'end_turn', [{ type: 'text', text: 'Fixed: the redirect now keeps the page you came from.' }])], 6);
put('docs', [U('Write the API docs', 40), A(39, 'end_turn', [{ type: 'text', text: 'Done.' }])], 39);
fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), seven_day: { used: 64, resets_at: at(-3000) }, five_hour: { used: 31, resets_at: at(-140) } }));

(async () => {
  const browser = smart.findBrowser();
  if (!browser || typeof WebSocket === 'undefined') { console.log('SKIP  needs Chrome or Edge and Node 22'); return; }
  const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_NO_CODEX: '1', MINI_PLAYER_SETTINGS: path.join(work, 's.json') } });
  let said = ''; server.stdout.on('data', (d) => { said += d; });
  for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
  const url = /MIRROR_WEB_URL (\S+)/.exec(said)[1];
  const profile = path.join(work, 'profile');
  const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let port = ''; for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
  const cdp = await connect(`ws://127.0.0.1:${port[0]}${port[1].trim()}`);
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => cdp.send(m, p, s);
  const run = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.value;
  const shotBuf = async () => Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
  const open = async (w, h, theme, mobile, extra = '') => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 2 : 1, mobile: !!mobile });
    await send('Page.navigate', { url }); await sleep(500);
    await run(`localStorage.clear(); localStorage.setItem('mirror.theme', JSON.stringify('${theme}')); localStorage.setItem('mirror.lang', JSON.stringify('en')); ${extra} true`);
    await send('Page.reload', {}); await sleep(1800);
  };
  try {
    // Still pictures.
    await open(440, 720, 'dark'); fs.writeFileSync(path.join(outDir, 'player-dark.png'), await shotBuf());
    await open(440, 720, 'light'); fs.writeFileSync(path.join(outDir, 'player-light.png'), await shotBuf());
    await open(390, 844, 'dark', true); fs.writeFileSync(path.join(outDir, 'player-phone.png'), await shotBuf());
    // The animation, 440 x 720 at 1x.
    await open(440, 720, 'dark');
    const frames = [];
    const grab = async (delay) => { const p = readPng(await shotBuf()); frames.push({ rgba: p.rgba, delay }); return p; };
    let size = await grab(1400);
    // Claude carries on: a new step and an answer arrive.
    fs.appendFileSync(rec('main'), JSON.stringify(A(0.2, 'tool_use', [{ type: 'tool_use', id: 't3', name: 'Edit', input: { file_path: '/Users/anna/site/src/settings.css', old_string: 'a', new_string: 'b' } }])) + '\n');
    await sleep(900); for (let i = 0; i < 3; i++) { await grab(240); await sleep(120); }
    fs.appendFileSync(rec('main'), JSON.stringify(R('t3', 0.1, 'ok')) + '\n' + JSON.stringify(A(0, 'end_turn', [{ type: 'text', text: 'Dark mode is in: a **switch** on the settings page, saved per user.' }])) + '\n');
    await sleep(1200); await grab(1600);
    // Minimize the chats and back.
    await run(`document.getElementById('bFold').click(); true`); await sleep(400); await grab(1200);
    await run(`document.getElementById('bFold').click(); true`); await sleep(400); await grab(900);
    // An Allow request.
    fs.writeFileSync(path.join(bridge, 'permission.json'), JSON.stringify({ id: 'p1', session: 'main', cwd: '/Users/anna/site', tool: 'Bash', input: { command: 'git push --force origin main' }, words: 'Upload the commits to GitHub', canAlways: false, danger: ['force-pushes, which can erase commits on GitHub'], secrets: [] }));
    await sleep(1400); await grab(2200);
    fs.writeFileSync(path.join(outDir, 'player-demo.gif'), makeGif(frames, size.w, size.h));
    console.log(`saved in ${outDir}: player-dark.png, player-light.png, player-phone.png, player-demo.gif (${frames.length} frames, ${Math.round(fs.statSync(path.join(outDir, 'player-demo.gif')).size / 1024)} KB)`);
  } finally {
    try { cdp.close(); } catch {} try { chrome.kill(); } catch {} try { server.kill(); } catch {}
    setTimeout(() => { try { fs.rmSync(work, { recursive: true, force: true }); } catch {} }, 1000);
  }
})();
