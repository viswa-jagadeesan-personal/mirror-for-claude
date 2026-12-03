// Prints our own HTML pages to PDF with ONE headless browser kept open for a few minutes
// (Chrome / Edge through its DevTools connection, Page.printToPDF), instead of starting a
// browser for every file: a PDF took 2-3.3 s that way in the browser player (most of it the
// browser starting), now a few hundred ms after the first.
//   print(htmlFile, pdfFile, { bridge }) -> Promise<pdfFile>   (rejects when it cannot; the
//   caller then makes the PDF the old way)
//   stop()   ends the browser (also when this program ends, and after 3 idle minutes)
// Its profile is <bridge>/headless_print (kept: a fresh profile costs the browser its first-run
// setup). Nothing is left running: the browser is ended when idle, on stop() and on exit.
// Plain Node 22+ (its own WebSocket); older Node rejects and the caller uses the old way.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const IDLE_MS = Number(process.env.MIRROR_PRINTER_IDLE_MS) || 3 * 60 * 1000;
let br = null;   // { proc, ws, nextId, waits: Map, events: Set, idle, profile, ready: Promise }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function send(b, method, params, sessionId) {
  return new Promise((resolve, reject) => {
    const id = b.nextId++;
    const timer = setTimeout(() => { b.waits.delete(id); reject(new Error(`${method}: no answer`)); }, 30000);
    b.waits.set(id, { resolve, reject, timer });
    try { b.ws.send(JSON.stringify({ id, method, params: params || {}, ...(sessionId ? { sessionId } : {}) })); } catch (e) { clearTimeout(timer); b.waits.delete(id); reject(e); }
  });
}
function waitEvent(b, method, sessionId, ms) {
  return new Promise((resolve, reject) => {
    const on = (m) => { if (m.method === method && m.sessionId === sessionId) { clearTimeout(timer); b.events.delete(on); resolve(m.params); } };
    const timer = setTimeout(() => { b.events.delete(on); reject(new Error(`${method}: not in time`)); }, ms);
    b.events.add(on);
  });
}

async function launch(bridge) {
  if (typeof WebSocket !== 'function') throw new Error('this Node has no WebSocket');
  const browser = require('./smart.js').findBrowser();
  if (!browser) throw new Error('No Chrome or Edge was found to make the file');
  const profile = path.join(bridge, 'headless_print');
  fs.mkdirSync(profile, { recursive: true });
  const portFile = path.join(profile, 'DevToolsActivePort');
  try { fs.unlinkSync(portFile); } catch {}
  const light = ['--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-default-apps', '--mute-audio', '--no-service-autorun', '--password-store=basic', '--disable-features=Translate,OptimizationHints,MediaRouter'];
  const proc = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-allow-origins=*', ...light, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  let gone = null; proc.on('error', (e) => { gone = e; }); proc.on('exit', () => { gone = gone || new Error('the browser ended'); if (br && br.proc === proc) drop(); });
  let lines = null;
  for (let i = 0; i < 200 && !lines && !gone; i++) {
    await sleep(25);
    try { const l = fs.readFileSync(portFile, 'utf8').split(/\r?\n/); if (l[0] && l[1]) lines = l; } catch {}
  }
  if (!lines) { try { proc.kill(); } catch {} throw gone || new Error('the browser did not start'); }
  const ws = new WebSocket(`ws://127.0.0.1:${lines[0].trim()}${lines[1].trim()}`);
  const b = { proc, ws, nextId: 1, waits: new Map(), events: new Set(), idle: null, profile };
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('no DevTools connection')); setTimeout(() => reject(new Error('no DevTools connection')), 10000); });
  ws.onmessage = (ev) => {
    let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8')); } catch { return; }
    if (m.id && b.waits.has(m.id)) { const w = b.waits.get(m.id); b.waits.delete(m.id); clearTimeout(w.timer); if (m.error) w.reject(new Error(m.error.message || 'DevTools error')); else w.resolve(m.result || {}); return; }
    for (const on of [...b.events]) on(m);
  };
  ws.onclose = () => { if (br === b) drop(); };
  return b;
}
// Forget the browser (it ended or the connection broke); ends it if it still runs.
function drop() {
  const b = br; br = null; if (!b) return;
  clearTimeout(b.idle);
  for (const w of b.waits.values()) { clearTimeout(w.timer); w.reject(new Error('the browser ended')); }
  try { b.ws.close(); } catch {}
  try { b.proc.kill(); } catch {}
}
function stop() {
  const b = br; if (!b) return;
  if (b.pending) { br = null; return; }   // still starting: ended when it is up (ready below)
  try { b.ws.send(JSON.stringify({ id: b.nextId++, method: 'Browser.close' })); } catch {}
  setTimeout(() => { try { b.proc.kill(); } catch {} }, 1500).unref();
  br = null; clearTimeout(b.idle);
  for (const w of b.waits.values()) { clearTimeout(w.timer); w.reject(new Error('stopped')); }
  try { b.ws.close(); } catch {}
}
process.on('exit', () => { if (br && br.proc) { try { br.proc.kill(); } catch {} } });

// The kept browser, started when needed; warm() starts it early (while the page is being made).
function ready(bridge) {
  if (!br) {
    const p = launch(bridge);
    br = { pending: p };
    p.then((b) => { if (br && br.pending === p) { br = b; b.idle = setTimeout(stop, IDLE_MS); b.idle.unref(); } else { try { b.ws.close(); } catch {} try { b.proc.kill(); } catch {} } }, () => { if (br && br.pending === p) br = null; });
  }
  if (!br.pending) return Promise.resolve(br);
  return br.pending.then(() => { if (!br || br.pending) throw new Error('the browser did not start'); return br; });
}
function warm(opts = {}) { ready(opts.bridge || path.join(__dirname, 'bridge')).catch(() => {}); }

let line = Promise.resolve();   // one print at a time
function print(htmlFile, pdfFile, opts = {}) {
  const run = line.then(() => printNow(htmlFile, pdfFile, opts));
  line = run.catch(() => {});
  return run;
}
async function printNow(htmlFile, pdfFile, opts) {
  const b = await ready(opts.bridge || path.join(__dirname, 'bridge'));
  clearTimeout(b.idle);
  let targetId = '';
  try {
    ({ targetId } = await send(b, 'Target.createTarget', { url: 'about:blank' }));
    const { sessionId } = await send(b, 'Target.attachToTarget', { targetId, flatten: true });
    await send(b, 'Page.enable', {}, sessionId);
    const loaded = waitEvent(b, 'Page.loadEventFired', sessionId, 30000);
    await send(b, 'Page.navigate', { url: 'file:///' + path.resolve(htmlFile).replace(/\\/g, '/').replace(/^\/+/, '') }, sessionId);
    await loaded;
    const { data } = await send(b, 'Page.printToPDF', { displayHeaderFooter: false, printBackground: false, preferCSSPageSize: true }, sessionId);
    fs.writeFileSync(pdfFile, Buffer.from(data, 'base64'));
    return pdfFile;
  } catch (e) {
    if (br === b && (!b.ws || b.ws.readyState !== 1)) drop();
    throw e;
  } finally {
    if (targetId && br === b) { try { await send(b, 'Target.closeTarget', { targetId }); } catch {} }
    if (br === b) { b.idle = setTimeout(stop, IDLE_MS); b.idle.unref(); }
  }
}
const running = () => !!(br && br.proc && !br.pending);

module.exports = { print, warm, stop, running, pid: () => (br && br.proc ? br.proc.pid : 0) };
