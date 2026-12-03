// Posts the Indie Hackers launch note by itself as soon as the account may post.
// Runs from the Windows scheduled task MirrorIndieHackersPost (every 3 hours, hidden through
// conhost --headless, allowed on battery). Uses the user's own
// Chrome through remote debugging, in a background tab it closes again. After a
// successful post it tells the phone (ntfy topic from the mini player settings) and
// removes its scheduled task. Log: docs/launch/ih_autopost.log (git-ignored).
//
// It uses its OWN Chrome with a dedicated profile (docs/launch/ih_profile), NOT the
// user's everyday Chrome: attaching to the main profile makes Chrome 136+ show an
// "Allow remote debugging?" consent box, which must never be auto-clicked. Sign in to
// Indie Hackers once in this profile (node ih_autopost.js --signin) and it persists.
// node ih_autopost.js          check and post if allowed
// node ih_autopost.js --check  only say whether posting is open
const fs = require('fs');
const path = require('path');
const https = require('https');
const { execFile, spawn } = require('child_process');

const HERE = __dirname;
const LOG = path.join(HERE, 'ih_autopost.log');
const DONE = path.join(HERE, 'ih_autopost.done');
const PROFILE = path.join(HERE, 'ih_profile');   // the auto-poster's own Chrome profile
const DEBUG_PORT = 9333;                          // its own debug port, never the main browser's
const TASK = 'MirrorIndieHackersPost';
const checkOnly = process.argv.includes('--check');
const signinOnly = process.argv.includes('--signin'); // open the profile visibly to sign in once

function chromePath() {
  const cands = [
    path.join(process.env['PROGRAMFILES'] || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env['PROGRAMFILES(X86)'] || '', 'Google/Chrome/Application/chrome.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
  ];
  return cands.find((p) => p && fs.existsSync(p)) || 'chrome';
}

// Start Chrome on its OWN profile + debug port (no consent dialog, no touch of the
// user's main browser). Returns the spawned process; caller reads DevToolsActivePort.
function startOwnChrome(headless) {
  const flags = [
    `--user-data-dir=${PROFILE}`,
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--no-first-run', '--no-default-browser-check', '--disable-sync',
  ];
  if (headless) flags.push('--headless=new', '--disable-gpu', 'about:blank');
  return spawn(chromePath(), flags, { stdio: 'ignore', windowsHide: headless, detached: !headless });
}

function log(msg) { const line = new Date().toISOString() + '  ' + msg; fs.appendFileSync(LOG, line + '\n'); console.log(line); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function postText() {
  const md = fs.readFileSync(path.join(HERE, 'README.md'), 'utf8');
  const sec = md.slice(md.indexOf('## Indie Hackers'));
  const title = sec.match(/\*\*Post title:\*\* `([^`]+)`/)[1];
  const body = sec.match(/\*\*Post body:\*\*\s*```\r?\n([\s\S]*?)\r?\n```/)[1];
  // join hard-wrapped lines into paragraphs, keep list items and blank lines
  const lines = body.split(/\r?\n/); const out = [];
  for (const l of lines) {
    const prev = out.length ? out[out.length - 1] : '';
    const isItem = /^(\s*[-*]|\s*\d+\.)\s/.test(l) || /^\w+: https?:\/\//.test(l);
    if (l.trim() && prev.trim() && !isItem && !/:$/.test(prev)) out[out.length - 1] = prev + ' ' + l.trim();
    else out.push(isItem ? l.trim() : l);
  }
  return { title, body: out.join('\n') };
}

function phone(msg) {
  try {
    const st = JSON.parse(fs.readFileSync(path.join(process.env.USERPROFILE, '.claude/mini_player/settings.json'), 'utf8'));
    if (!st.ntfy) return Promise.resolve();
    return new Promise((res) => {
      const rq = https.request({ host: 'ntfy.sh', path: '/' + encodeURIComponent(st.ntfy), method: 'POST', family: 4, headers: { Title: 'Indie Hackers' } }, (r) => { r.resume(); r.on('end', res); });
      rq.on('error', res); rq.setTimeout(15000, () => { rq.destroy(); res(); }); rq.end(msg);
    });
  } catch { return Promise.resolve(); }
}

function removeTask() {
  return new Promise((res) => execFile('schtasks', ['/Delete', '/TN', TASK, '/F'], { windowsHide: true }, () => res()));
}

async function main() {
  if (signinOnly) {
    log('opening the auto-poster profile so you can sign in to Indie Hackers; close the window when done');
    const vis = startOwnChrome(false);
    vis.unref();
    return;
  }
  if (fs.existsSync(DONE)) { log('already posted, removing the task'); await removeTask(); return; }

  // Launch our OWN Chrome (dedicated profile + port). No attach to the user's main
  // browser, so Chrome never shows the "Allow remote debugging?" consent dialog.
  const chrome = startOwnChrome(true);
  let ws = null;
  const cleanup = () => {
    try { if (ws) ws.close(); } catch {}
    // chrome.kill() ends only the main process on Windows; /T ends its helpers too
    try { require('child_process').spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { windowsHide: true }); } catch {}
    try { chrome.kill(); } catch {}
  };
  // A fixed --remote-debugging-port gives no DevToolsActivePort file: ask the port itself.
  let wsUrl = '';
  for (let i = 0; i < 150 && !wsUrl; i++) {
    await sleep(200);
    try { wsUrl = (await (await fetch('http://127.0.0.1:' + DEBUG_PORT + '/json/version')).json()).webSocketDebuggerUrl || ''; } catch {}
  }
  if (!wsUrl) { log('our Chrome did not open a debug port; will try next time'); cleanup(); return; }
  ws = new WebSocket(wsUrl);
  let id = 0; const waits = {};
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waits[d.id]) { waits[d.id](d); delete waits[d.id]; } };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; waits[i] = (d) => d.error ? rej(new Error(method + ': ' + d.error.message)) : res(d.result); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
  try { await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('cannot reach Chrome')); setTimeout(() => rej(new Error('Chrome did not answer')), 60000); }); }
  catch (e) { log(e.message + '; will try next time'); cleanup(); return; }

  let targetId;
  try {
    ({ targetId } = await send('Target.createTarget', { url: 'about:blank', background: true }));
    const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
    const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text); return r.result.value; };
    await send('Page.navigate', { url: 'https://www.indiehackers.com/new-post?product=mirror-for-claude' }, s);
    await sleep(9000);
    const text = await ev('document.body.innerText');
    const signedIn = await ev("!!document.querySelector('[aria-label^=\"Account menu\"]')");
    if (!signedIn) { log('not signed in to Indie Hackers in the ih_profile Chrome; run: node ih_autopost.js --signin'); return; }
    if (/can.t post just yet/i.test(text)) { log('posting not open yet for this account'); return; }
    log('posting is open');
    if (checkOnly) return;

    const { title, body } = postText();
    // the post form: a title field, then a body editor (textarea or rich editor)
    const fields = await ev(`(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
      const f = [...document.querySelectorAll('input[type=text], textarea, [contenteditable=true]')].filter(vis).filter((e) => !e.closest('footer') && e.type !== 'email');
      f.forEach((e, i) => e.setAttribute('data-mirror-field', i));
      return f.map((e) => e.tagName + ' ' + (e.placeholder || e.getAttribute('aria-label') || ''));
    })()`);
    log('form fields: ' + JSON.stringify(fields));
    if (fields.length < 2) { log('post form not recognised; nothing posted (check by hand)'); await phone('Indie Hackers posting is open, but the form was not recognised. Post it by hand from docs/launch/README.md.'); fs.writeFileSync(DONE, 'form not recognised ' + new Date().toISOString()); await removeTask(); return; }
    const type = async (i, t) => { await ev(`(() => { const e = document.querySelector('[data-mirror-field="${i}"]'); e.scrollIntoView({ block: 'center' }); e.focus(); return 0; })()`); await send('Input.insertText', { text: t }, s); await sleep(600); };
    await type(0, title);
    await type(1, body);
    await sleep(1500);
    const before = await ev('location.href');
    const clicked = await ev(`(() => {
      const b = [...document.querySelectorAll('button')].filter((b) => b.getBoundingClientRect().width > 0 && !b.disabled)
        .find((b) => /^(publish|post|submit)( post)?$/i.test(b.innerText.trim()));
      if (!b) return 'no button';
      b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect();
      return JSON.stringify({ x: r.x + r.width / 2, y: r.y + r.height / 2, t: b.innerText.trim() });
    })()`);
    if (clicked === 'no button') { log('no publish button found; nothing posted'); return; }
    const p = JSON.parse(clicked);
    for (const t of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type: t, x: p.x, y: p.y, button: 'left', clickCount: 1 }, s);
    log('pressed ' + p.t);
    await sleep(10000);
    const after = await ev('location.href');
    if (after !== before && /\/post\//.test(after)) {
      log('POSTED: ' + after);
      fs.writeFileSync(DONE, after + '\n' + new Date().toISOString());
      await phone('Your Mirror for Claude launch post is live on Indie Hackers: ' + after);
      await removeTask();
    } else {
      // not sure it went out: stop anyway so it can never post twice
      log('pressed publish but the page stayed at ' + after + '; stopping so it never posts twice');
      fs.writeFileSync(DONE, 'unsure ' + after + '\n' + new Date().toISOString());
      await phone('Mirror for Claude: tried to post on Indie Hackers, not sure it went out. Please check your Indie Hackers profile.');
      await removeTask();
    }
  } catch (e) { log('error: ' + e.message); }
  finally { if (targetId) await send('Target.closeTarget', { targetId }).catch(() => {}); cleanup(); }
}

main().then(() => setTimeout(() => process.exit(0), 200));
