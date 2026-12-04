#!/usr/bin/env node
// The admin page's GitHub number under hard conditions, 10 runs each, in a real headless Chrome.
// GitHub, the Marketplace, ntfy, npm and Open VSX answers are made up by this test (Chrome's
// Fetch interception), so it runs offline and always the same. Cases:
//   paging   2 pages of releases (Link: next) must be added together
//   cached   a saved copy + GitHub says 304 (unchanged): the saved numbers are used, If-None-Match was sent
//   limited  GitHub refuses with 403 + reset time: the last good count stays, the page says why
//   flaky    first try fails with 500: the page tries again and shows the real number
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), http = require('http');
const { spawn } = require('child_process');
const root = path.join(__dirname, '..'), docs = path.join(root, 'docs');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FAIL: ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean).find(p => fs.existsSync(p));
if (!chrome) { console.log('no Chrome found'); process.exit(0); }
const rel = (tag, counts) => ({ tag_name: tag, assets: counts.map((c, i) => ({ name: tag + '-' + i + '.zip', download_count: c, created_at: '2026-12-01T00:00:00Z', size: 1048576 })) });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Expose-Headers': 'ETag, Link, X-RateLimit-Reset' };
const P2 = 'https://api.github.com/repos/viswa-jagadeesan-personal/mirror-for-claude/releases?per_page=100&page=2';
const CASES = {
  paging: { gh: n => n.page2 ? { body: [rel('v0.9', [3, 4])] } : { body: [rel('v1.0', [6, 4])], link: '<' + P2 + '>; rel="next"' }, expect: 17, seed: '' },
  cached: { gh: (n, h) => (h['If-None-Match'] || h['if-none-match']) === '"abc"' ? { status: 304 } : { body: [rel('NEW', [99])] }, expect: 5,
    seed: "localStorage['mfc-admin-etag:https://api.github.com/repos/viswa-jagadeesan-personal/mirror-for-claude/releases?per_page=100']=JSON.stringify({etag:'\"abc\"',body:[{tag_name:'v1',assets:[{name:'a.zip',download_count:5,created_at:'2026-12-01T00:00:00Z',size:1000}]}],link:''});" },
  limited: { gh: () => ({ status: 403, headers: { 'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + 1800) } }), expect: 9, warn: /limit reached/i,
    seed: "localStorage['mfc-admin-counts']=JSON.stringify({gh:{v:9,ms:Date.now()-3600000}});" },
  flaky: { gh: (n) => n.calls === 1 ? { status: 500 } : { body: [rel('v1', [4])] }, expect: 4, seed: '' }
};

async function runCase(name, c, i, srv) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-gh-')), port = 9500 + i;
  const cp = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore', windowsHide: true });
  const state = { calls: 0 }; let vals = null, ws;
  try {
    let targets = null;
    for (let t = 0; t < 60 && !targets; t++) { await sleep(250); targets = await new Promise(res => http.get('http://127.0.0.1:' + port + '/json', r => { let s = ''; r.on('data', d => s += d); r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { res(null); } }); }).on('error', () => res(null))); }
    ws = new WebSocket(targets.find(x => x.type === 'page').webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
    let id = 0; const wait = {};
    const cmd = (method, params) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
    ws.onmessage = m => {
      const j = JSON.parse(m.data); if (j.id && wait[j.id]) return wait[j.id](j.result);
      if (j.method !== 'Fetch.requestPaused') return;
      const q = j.params.request, u = q.url, rid = j.params.requestId;
      const done = (status, headers, body) => cmd('Fetch.fulfillRequest', { requestId: rid, responseCode: status, responseHeaders: Object.entries(Object.assign({}, CORS, headers || {})).map(([name, value]) => ({ name, value })), body: Buffer.from(body == null ? '' : body).toString('base64') });
      if (u.startsWith('http://127.0.0.1')) return cmd('Fetch.continueRequest', { requestId: rid });
      if (q.method === 'OPTIONS') return done(204);
      const json = o => done(200, { 'Content-Type': 'application/json' }, JSON.stringify(o));
      if (u.startsWith('https://api.github.com/repos/') && u.includes('/releases')) {
        state.calls++; const r = c.gh({ page2: u.includes('page=2'), calls: state.calls }, q.headers);
        if (r.status === 304) return done(304, {}); if (r.status) return done(r.status, r.headers, '{}');
        return done(200, { 'Content-Type': 'application/json', ETag: '"x' + state.calls + '"', Link: r.link || '' }, JSON.stringify(r.body));
      }
      if (u.includes('/stargazers')) return json([{ login: 'alice', type: 'User' }, { login: 'bot[bot]', type: 'Bot' }]);
      if (u.includes('/subscribers')) return json([{ login: 'alice', type: 'User' }]);
      if (u.includes('/forks')) return json([{ owner: { login: 'bob', type: 'User' } }]);
      if (u.includes('/issues')) return json([{ user: { login: 'carol', type: 'User' } }, { user: { login: 'viswa-jagadeesan-personal' } }]);
      if (u.startsWith('https://api.github.com/repos/')) return json({ stargazers_count: 0, forks_count: 0, subscribers_count: 1, open_issues_count: 0 });
      if (u.includes('marketplace.visualstudio.com')) return json({ results: [{ extensions: [{ statistics: [{ statisticName: 'install', value: 2 }], versions: [{ version: '0.3.8', lastUpdated: '2026-12-01T00:00:00Z' }] }] }] });
      if (u.includes('api.npmjs.org')) return json({ downloads: 1 });
      if (u.includes('open-vsx.org')) return json({ downloadCount: 1 });
      if (u.includes('ntfy.sh')) return done(200, { 'Content-Type': 'text/plain' }, '');
      return done(200, {}, '');
    };
    await cmd('Page.enable');
    await cmd('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    await cmd('Page.addScriptToEvaluateOnNewDocument', { source: "try{if(!sessionStorage.__seeded){sessionStorage.__seeded=1;" + c.seed + "}}catch(e){}" });
    await cmd('Page.navigate', { url: 'http://127.0.0.1:' + srv.address().port + '/admin.html' });
    const expr = "JSON.stringify({ready:document.body.getAttribute('data-ready'),num:document.getElementById('num').textContent,gh:document.getElementById('sGh').textContent,when:document.getElementById('when').textContent,files:document.getElementById('files').innerText,ppl:document.getElementById('pplRows').innerText,ls:Object.keys(localStorage).join(','),seeded:String(sessionStorage.__seeded)})";
    for (let t = 0; t < 60; t++) { await sleep(400); const r = await cmd('Runtime.evaluate', { expression: expr }); try { vals = JSON.parse(r.result.value); } catch (e) {} if (vals && vals.ready === '1') break; }
    await cmd('Browser.close').catch(() => {});
  } catch (e) { console.log('  ' + name + ' run ' + i + ' error: ' + e); }
  try { ws && ws.close(); } catch (e) {} await sleep(400); try { cp.kill(); } catch (e) {}
  try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) {}
  const before = fail, tag = name + ' run ' + i + ': ';
  ok(vals && vals.ready === '1', tag + 'page did not finish');
  if (vals) {
    ok(Number(vals.gh) === c.expect, tag + 'GitHub tile ' + vals.gh + ', expected ' + c.expect);
    ok(Number(vals.num) === 2, tag + 'hero ' + vals.num + ', expected 2 (Marketplace only; GitHub raw count is not added)');
    if (c.warn) ok(c.warn.test(vals.when) || c.warn.test(vals.files), tag + 'reason not shown: ' + vals.when);
    ok(/alice/.test(vals.ppl) && /bob/.test(vals.ppl) && /carol/.test(vals.ppl) && vals.ppl.indexOf('bot[bot]') < 0 && vals.ppl.indexOf('viswa-jagadeesan-personal') < 0, tag + 'GitHub people list wrong: ' + vals.ppl.split(String.fromCharCode(10)).join(' '));
    if (name === 'cached') ok(state.calls >= 1, tag + 'no request was sent');
  }
  console.log(name + ' run ' + i + ': ' + (fail === before ? 'ok' : 'FAILED') + (vals ? '  GitHub ' + vals.gh + ', hero ' + vals.num + (fail === before ? '' : '  [keys: ' + vals.ls + ' seeded=' + vals.seeded + ' when=' + vals.when + ']') : ''));
}
(async () => {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
  const srv = http.createServer((q, r) => { const f = path.join(docs, q.url === '/' ? '/admin.html' : decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(docs) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', types[path.extname(f)] || 'text/plain'); r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  for (const name of (process.argv[2] ? [process.argv[2]] : Object.keys(CASES))) for (let i = 1; i <= (process.argv[3] ? +process.argv[3] : 10); i++) await runCase(name, CASES[name], i, srv);
  srv.close(); console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
