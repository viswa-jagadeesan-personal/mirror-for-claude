// The command palette (Ctrl+K) in all three players:
// - the finding rules (palette.js);
// - the Windows window's copy of the rules (palette.ps1) gives the SAME order;
// - the terminal player: / or Ctrl+K, typing, Enter runs / turns a setting over;
// - the browser page in a real headless Chrome: Ctrl+K, typing, arrows, Enter,
//   Esc, a setting turned over and saved, chats listed, fits a 320 px phone.
// Settings go to a test file (MINI_PLAYER_SETTINGS), never the real one.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const smart = require('../smart.js');
const P = require('../palette.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'palette-'));
require('./cleanup.js')(work);
let checks = 0; let fails = 0; const cleanup = [];
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) : ''}`); return ok; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cat = JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'));

// ---------------------------------------------------------------- the rules
const chats = [{ path: 'C:/p/a.jsonl', title: 'Fix the login page' }, { path: 'C:/p/b.jsonl', title: 'Écran de démarrage' }];
const values = { sound: false, alertOnAsk: true };
const all = P.entries(cat, { values, chats, platform: 'win32' });
const first = (q, recent) => (P.rank(all, q, recent)[0] || {});
check('every button of the bar, message box, Smart menu and Tools is offered', cat.actions.filter((a) => ['top', 'message', 'smart', 'tools'].includes(a.place) && a.id !== 'palette' && (!a.os || a.os === 'win32')).every((a) => all.some((e) => e.kind === 'action' && e.id === a.id)));
check('every setting is offered', cat.settings.every((s) => all.some((e) => e.kind === 'setting' && e.id === s.key)));
check('the palette does not offer itself', !all.some((e) => e.id === 'palette'));
check('dash -> Dashboard', first('dash').id === 'dashboard', first('dash'));
check('letters in order inside a word: dshbrd -> Dashboard', first('dshbrd').id === 'dashboard');
check('two words: chat mem -> Free up chat memory', first('chat mem').id === 'compact', first('chat mem'));
check('a choice name finds its setting: dark -> Theme', first('dark').id === 'theme', first('dark'));
check('stop -> Stop Claude', first('stop').id === 'stop');
check('chats by title, accents ignored: ecran -> that chat', first('ecran').kind === 'chat' && first('ecran').id === 'C:/p/b.jsonl', first('ecran'));
check('on/off settings carry their state', all.find((e) => e.id === 'sound').state === false && all.find((e) => e.id === 'alertOnAsk').state === true);
check('nonsense finds nothing', P.rank(all, 'zzqqxx').length === 0);
check('nothing typed: the whole list, recently used first', (() => { const r = P.rank(all, '', ['setting:theme', 'action:weekly']); return r.length === all.length && r[0].id === 'theme' && r[1].id === 'weekly'; })());
check('used lately counts: "s" with Snip used last puts Snip first', first('s', ['action:snip']).id === 'snip', first('s', ['action:snip']));
check('used(): newest first, no doubles, at most 5', JSON.stringify(P.used(['a:1', 'b:2', 'c:3', 'd:4', 'e:5'], { kind: 'b', id: '2' })) === '["b:2","a:1","c:3","d:4","e:5"]' && P.used(['a:1', 'b:2', 'c:3', 'd:4', 'e:5'], { kind: 'z', id: '9' }).length === 5);
check('translated words are found AND the English ones', (() => { const fr = P.entries(cat, { t: (s) => (s === 'Weekly report' ? 'Rapport hebdomadaire' : s) }); return P.rank(fr, 'rapport')[0].id === 'weekly' && P.rank(fr, 'weekly').slice(0, 3).some((e) => e.id === 'weekly'); })());

// ---------------------------------------------------------------- Windows: palette.ps1 gives the same order
const queries = ['', 'dash', 'dshbrd', 'chat mem', 'dark', 'stop', 'ecran', 's', 'sound', 'phone', 'undo', 'save pdf', 'lang', 'set', 'zzqqxx', 'Ö', 'tools test'];
const recent = ['action:snip', 'setting:theme'];
const input = path.join(work, 'in.json');
fs.writeFileSync(input, JSON.stringify({ queries, recent, values, chats }));
const ps = path.join(work, 'rank.ps1');
fs.writeFileSync(ps, [
  'param($root, $inFile)',
  '$ErrorActionPreference = "Stop"',
  '$src = [System.IO.File]::ReadAllText((Join-Path $root "palette.ps1"))',
  '$src = $src.Substring(0, $src.IndexOf("# ---------------------------------------------------------------- the box"))',
  'Invoke-Expression $src',
  'Add-Type -AssemblyName System.Web.Extensions',
  '$js = New-Object System.Web.Script.Serialization.JavaScriptSerializer; $js.MaxJsonLength = 50MB',
  '$cat = [System.IO.File]::ReadAllText((Join-Path $root "catalog.json")) | ConvertFrom-Json',
  '$in = $js.DeserializeObject([System.IO.File]::ReadAllText($inFile))',
  '$vals = @{}; foreach ($k in $in.values.Keys) { $vals[$k] = $in.values[$k] }',
  '$chats = @($in.chats | ForEach-Object { [pscustomobject]@{ path = $_.path; title = $_.title } })',
  '$list = @(& $palEntries $cat $vals $chats)',
  '$out = foreach ($q in $in.queries) { ,@(& $palRank $list $q @($in.recent) | ForEach-Object { "$($_.kind):$($_.id)" }) }',
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  '$js.Serialize(@($out | ForEach-Object { ,@($_) }))',
].join('\r\n'));
const r = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps, root, input], { encoding: 'utf8', windowsHide: true, timeout: 120000 });
let psOut = null; try { psOut = JSON.parse(r.stdout.trim()); } catch {}
if (process.platform !== 'win32') console.log('SKIP  Windows palette (palette.ps1): Windows only');
else if (check('palette.ps1 ran',Array.isArray(psOut) && psOut.length === queries.length, (r.stderr || r.stdout || '').slice(0, 400))) {
  const jsAll = P.entries(cat, { values, chats, platform: 'win32' });
  queries.forEach((q, i) => {
    const js = P.rank(jsAll, q, recent).map((e) => `${e.kind}:${e.id}`);
    const pw = psOut[i] || [];
    const at = js.findIndex((x, k) => x !== pw[k]);
    check(`same order in Windows and browser/terminal for "${q}" (${js.length} found)`, js.length === pw.length && at < 0, `first difference at ${at}: js ${js[at]} / ps ${pw[at]} (js ${js.length}, ps ${pw.length})`);
  });
}

// ---------------------------------------------------------------- terminal player
const settingsFile = path.join(work, 'settings.json');
const bridge = path.join(work, 'bridge'); const projects = path.join(work, 'projects');
fs.mkdirSync(bridge, { recursive: true }); fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true });
fs.writeFileSync(settingsFile, JSON.stringify({ alertOnAsk: true, internetLookups: false }));
const env = { ...process.env, NO_COLOR: '1', MSYS_NO_PATHCONV: '1', MIRROR_TEST_QUIET: '1', MINI_PLAYER_NO_LIMITS: '1', MIRROR_NO_HOTKEYS: '1', MINI_PLAYER_SETTINGS: settingsFile, MINI_PLAYER_BRIDGE: bridge };
const term = (keys) => { const o = spawnSync(process.execPath, [path.join(root, 'mirror.js'), '--once', '--bridge', bridge, '--projects', projects, '--keys', keys], { encoding: 'utf8', env, windowsHide: true, timeout: 30000 }); return (o.stdout || '').replace(/\x1b\[[0-9;]*m/g, ''); };
const t1 = term('/dash');
check('terminal: / opens the palette with its hint', /Type to find a button, setting or chat/.test(t1) && /› dash/.test(t1), t1.slice(-600));
check('terminal: dash -> Dashboard picked first', /› Dashboard/.test(t1), t1.slice(-600));
const t2 = term('\x0bstop');
check('terminal: Ctrl+K opens it too', /› Stop Claude/.test(t2), t2.slice(-400));
const t3 = term('/zzqqxx');
check('terminal: says No match', /No match/.test(t3));
const t4 = term('/dash\x1b');
check('terminal: Esc closes it', !/Type to find a button/.test(t4));
term('/also alert when claude asks\r');
let saved = {}; try { saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch {}
check('terminal: Enter on an on/off setting turns it over and saves it (test file)', saved.alertOnAsk === false, saved);
const t5 = term('/next view\r');
try { saved = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch {}
check('terminal: Enter on a button runs it (Next view -> chat, saved in the test file)', !/Type to find a button/.test(t5) && saved.view === 'chat', saved);

// ---------------------------------------------------------------- browser / phone page
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url); let id = 0; const wait = new Map(); const events = [];
    ws.onopen = () => resolve({ events, close: () => ws.close(), send: (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; wait.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, ...(sessionId ? { sessionId } : {}) })); }) });
    ws.onerror = () => reject(new Error('DevTools connection failed'));
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && wait.has(m.id)) { const w = wait.get(m.id); wait.delete(m.id); if (m.error) w.rej(new Error(m.error.message)); else w.res(m.result); } else events.push(m); };
  });
}
(async () => {
  try {
    const browser = smart.findBrowser && smart.findBrowser();
    if (!browser) { console.log('SKIP  no Chrome or Edge found'); return; }
    const at = (min) => new Date(Date.now() - min * 60000).toISOString();
    fs.writeFileSync(path.join(projects, 'C--demo', 'one.jsonl'), [{ type: 'user', timestamp: at(3), cwd: work, entrypoint: 'claude-vscode', message: { role: 'user', content: 'Make the pricing table' } }].map((l) => JSON.stringify(l)).join('\n') + '\n');
    fs.writeFileSync(settingsFile, JSON.stringify({ alertOnAsk: true, internetLookups: false }));
    const server = spawn(process.execPath, [path.join(root, 'mirror_web.js'), '--no-open', '--stay', '--bridge', bridge, '--projects', projects], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env });
    cleanup.push(() => { try { server.kill(); } catch {} });
    let said = ''; server.stdout.on('data', (d) => { said += d; }); server.stderr.on('data', (d) => { said += d; });
    for (let i = 0; i < 100 && !/MIRROR_WEB_URL/.test(said); i++) await sleep(100);
    const url = (/MIRROR_WEB_URL (\S+)/.exec(said) || [])[1];
    if (!check('page: test player started', !!url, said)) return;
    const profile = path.join(work, 'profile');
    const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore', windowsHide: true });
    cleanup.push(() => { try { chrome.kill(); } catch {} });
    let dport = '';
    for (let i = 0; i < 100 && !dport; i++) { await sleep(100); try { dport = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
    const cdp = await connect(`ws://127.0.0.1:${dport[0]}${dport[1].trim()}`);
    cleanup.push(() => { try { cdp.close(); } catch {} });
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId: s } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const send = (m, p) => cdp.send(m, p, s);
    await send('Page.enable'); await send('Runtime.enable');
    const run = async (expr) => { const x = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (x.exceptionDetails) throw new Error(x.exceptionDetails.exception ? x.exceptionDetails.exception.description : x.exceptionDetails.text); return x.result.value; };
    const errors = () => cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => (e.params.exceptionDetails.exception || {}).description || e.params.exceptionDetails.text);
    const waitFor = async (expr, ms = 8000) => { for (let i = 0; i < ms / 200; i++) { try { if (await run(expr)) return true; } catch {} await sleep(200); } return false; };
    const key = async (k, code, mods = 0, text) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, modifiers: mods, windowsVirtualKeyCode: code === 'KeyK' ? 75 : code === 'Enter' ? 13 : code === 'Escape' ? 27 : code === 'ArrowDown' ? 40 : 0, text }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, modifiers: mods }); };
    const type = async (str) => { await send('Input.insertText', { text: str }); await sleep(80); };
    await send('Emulation.setDeviceMetricsOverride', { width: 440, height: 760, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url });
    await waitFor('!!(window.S && window.CAT && window.mirrorPalette)', 12000);
    await sleep(500);
    check('page: loads without errors', errors().length === 0, errors());
    await key('k', 'KeyK', 2);
    check('page: Ctrl+K opens the palette with the typing box in focus', await waitFor(`document.getElementById('pal').classList.contains('on') && document.activeElement.id === 'palQ'`), await run(`document.getElementById('pal').className + ' ' + (document.activeElement || {}).id`));
    check('page: placeholder and key hints in plain words', await run(`document.getElementById('palQ').placeholder === 'Type to find a button, setting or chat' && /Esc: close/.test(document.getElementById('palKeys').textContent)`));
    await type('dash');
    check('page: dash -> Dashboard first, picked', await run(`(() => { const r = document.querySelector('#palList .row.pick'); return r && /^Dashboard/.test(r.textContent); })()`), await run(`[...document.querySelectorAll('#palList .row')].slice(0, 3).map((r) => r.textContent).join(' | ')`));
    await key('Enter', 'Enter');
    check('page: Enter runs it (Dashboard sheet opens, palette closes)', await waitFor(`document.getElementById('sheet').classList.contains('on') && !document.getElementById('pal').classList.contains('on')`), await run(`document.getElementById('sheet').className`));
    await run(`closeSheet()`);
    await key('k', 'KeyK', 2);
    await type('pricing');
    check('page: chats are found by their title', await waitFor(`/Go to chat: Make the pricing table/.test((document.querySelector('#palList .row.pick') || {}).textContent || '')`), await run(`[...document.querySelectorAll('#palList .row')].slice(0, 3).map((r) => r.textContent).join(' | ')`));
    await key('Escape', 'Escape');
    check('page: Esc closes it', await run(`!document.getElementById('pal').classList.contains('on')`));
    await key('k', 'KeyK', 2); await type('also alert when claude asks');
    check('page: on/off setting shows its state', await run(`/\\bon\\b/.test((document.querySelector('#palList .row.pick .st') || {}).textContent || '')`), await run(`(document.querySelector('#palList .row.pick') || {}).textContent`));
    await key('Enter', 'Enter');
    let ok = false; for (let i = 0; i < 30 && !ok; i++) { await sleep(200); try { ok = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).alertOnAsk === false; } catch {} }
    check('page: Enter turns a shared setting over and saves it (test file)', ok, fs.readFileSync(settingsFile, 'utf8'));
    await key('k', 'KeyK', 2); await type('zzqqxx');
    check('page: No match', await run(`/No match/.test(document.getElementById('palList').textContent)`));
    await key('k', 'KeyK', 2);
    check('page: Ctrl+K again closes it', await run(`!document.getElementById('pal').classList.contains('on')`));
    await run(`ACT.palette()`);
    check('page: the Smart menu entry (ACT.palette) opens it', await run(`document.getElementById('pal').classList.contains('on')`));
    await key('ArrowDown', 'ArrowDown');
    check('page: arrow down picks the next row', await run(`[...document.querySelectorAll('#palList .row')].findIndex((r) => r.classList.contains('pick')) === 1`));
    await key('Escape', 'Escape');
    // A 320 px phone: the box fits on screen.
    await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 2, mobile: true });
    await run(`ACT.palette()`); await sleep(200);
    check('page: fits a 320 px phone (no part off screen, rows at least 36 px on touch)', await run(`(() => { const b = document.querySelector('#pal .pbox').getBoundingClientRect(); const r = document.querySelector('#palList .row').getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && r.height >= 36; })()`), await run(`JSON.stringify([document.querySelector('#pal .pbox').getBoundingClientRect(), innerWidth, document.documentElement.clientWidth, document.documentElement.scrollWidth, document.getElementById('pal').getBoundingClientRect().width])`));
    check('page: still no errors', errors().length === 0, errors());
  } catch (e) { check('page test ran', false, e.stack); }
  finally {
    for (const c of cleanup) c();
    console.log(`\n${checks - fails}/${checks} checks passed`);
    process.exitCode = fails ? 1 : 0;
  }
})();
