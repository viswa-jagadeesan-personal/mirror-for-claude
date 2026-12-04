#!/usr/bin/env node
// Admin page checks (docs/admin.html + docs/assets/admin_logic.js).
//   node selftest/admin_test.js            counting rules on fixed events + the real saved events
//   node selftest/admin_test.js --page     also loads the real page in headless Chrome (needs internet)
// Fixed events carry known answers, so a wrong rule fails here instead of showing a wrong number.
'use strict';
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');
const root = path.join(__dirname, '..');
const A = require(path.join(root, 'docs', 'assets', 'admin_logic.js'));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('  FAIL: ' + m); } };

const NOW = Date.parse('2026-12-04T12:00:00Z'), H = 3600e3;
let k = 0;
const ev = (o) => ({ ['e' + (k++)]: Object.assign({ t: 'visit', what: '', id: 'x', sys: 'Windows', br: 'Chrome', country: 'India', cc: 'IN', city: 'Chennai', net: 'Bharti Airtel', ms: NOW - H, act: 1 }, o) });
const store = Object.assign({},
  ev({ id: 'a', t: 'visit', act: 0 }), ev({ id: 'a', t: 'engaged', ms: NOW - H + 1000 }),                         // a: real visitor, no download
  ev({ id: 'b', t: 'visit', act: 0, ref: 'https://www.reddit.com/r/x' }), ev({ id: 'b', t: 'engaged', ms: NOW - H + 500 }),
  ev({ id: 'b', t: 'download', what: 'mirror-for-claude.zip', ms: NOW - H + 2000 }),                              // b: downloaded once
  ev({ id: 'b', t: 'download', what: 'mirror-for-claude.zip', ms: NOW - H + 9000 }),                              // same file 7 s later = same download
  ev({ id: 'b', t: 'download', what: 'mirror-for-claude.zip', ms: NOW - H + 90000 }),                             // 88 s later = a second download
  ev({ id: 'c', t: 'download', what: 'x.apk', act: 0, country: 'France', cc: 'FR', sys: 'Android', br: 'Chrome' }),  // c: direct link, no interaction signal, still a download
  ev({ id: 'd', t: 'visit', act: 0 }),                                                                            // d: loaded, never touched = unconfirmed
  ev({ id: 'h', t: 'visit', act: 0, net: 'Hetzner Online GmbH', country: 'Finland', sys: 'macOS' }),
  ev({ id: 'h', t: 'download', what: 'mirror-for-claude.zip', net: 'Hetzner Online GmbH' }),                      // a robot that "downloads" must not count
  ev({ id: 'i', t: 'visit', act: 0, ms: NOW - 40 * 86400e3 }), ev({ id: 'i', t: 'engaged', ms: NOW - 40 * 86400e3 + 1000 }), // old: only in "All"
  ev({ id: 'a', t: 'visit', ms: NOW - 30 * H }),                                                                  // a again, another day = returning
  ev({ id: 'p', t: 'click', what: 'GitHub repo', act: 0, ms: NOW - 2 * H }),                                      // older event shape: a click is a person
  { z: { t: 'visit', ms: NOW - H } }                                                                              // no id: automated / unreadable
);

function run() {
  const a = A.analyse(store, NOW, 30 * A.DAY), all = A.analyse(store, NOW, 0), d1 = A.analyse(store, NOW, A.DAY);
  ok(a.visitors === 4, 'visitors 30d should be a,b,c,p = 4, got ' + a.visitors);
  ok(a.downloadPeople === 2, 'download people should be b,c = 2, got ' + a.downloadPeople);
  ok(a.downloads.length === 3, 'downloads b(2) + c(1) = 3, got ' + a.downloads.length);
  ok(a.downloadEvents === 5, 'raw download events 5 (incl. robot), got ' + a.downloadEvents);
  ok(a.unconfirmed === 1, 'unconfirmed should be d = 1, got ' + a.unconfirmed);
  ok(a.automated === 1 && a.automatedList[0].net.indexOf('Hetzner') === 0, 'robot h listed as automated');
  ok(!a.downloads.some(d => d.id === 'h'), 'robot download not counted');
  ok(a.returning === 1, 'returning should be a = 1, got ' + a.returning);
  ok(a.automatedEvents === 3, 'automated events h(2) + no-id(1) = 3, got ' + a.automatedEvents);
  ok(all.visitors === 5, 'All time visitors 5 (adds i), got ' + all.visitors);
  ok(d1.visitors === 4 && d1.downloadPeople === 2, '24h visitors 4 (a,b,c,p; the older visit of a is outside), got ' + d1.visitors + '/' + d1.downloadPeople);
  ok(Math.abs(a.conversion - 0.5) < 1e-9, 'conversion 2/4, got ' + a.conversion);
  ok(a.countries[0][0] === 'India' && a.countries[0][1] === 3, 'countries India 3, got ' + JSON.stringify(a.countries));
  ok(a.sources.some(r => r[0] === 'reddit.com'), 'source reddit.com read from referrer');
  ok(a.days.reduce((s, x) => s + x.downloaders, 0) === 2, 'per-day downloaders sum 2');
  ok(a.saved === Object.keys(store).length, 'saved count');
  ok(A.isDatacentre('Internet Archive') && A.isDatacentre('Amazon.com, Inc.') && A.isDatacentre('DigitalOcean, LLC') && !A.isDatacentre('Bharti Airtel Ltd.') && !A.isDatacentre('Jio') && !A.isDatacentre(''), 'network rules');
  const gp = A.githubPeople({ stars: [{ login: 'Alice', type: 'User' }, { login: 'dependabot[bot]', type: 'Bot' }, { login: 'viswa-jagadeesan-personal', type: 'User' }], watchers: [{ login: 'alice', type: 'User' }, { login: 'zed', type: 'User' }], forks: [{ owner: { login: 'bob', type: 'User' } }, { owner: { login: 'x[bot]' } }], issues: [{ user: { login: 'Carol', type: 'User' } }, { user: { login: 'bob' }, pull_request: {} }, { user: null }] }, 'Viswa-Jagadeesan-Personal');
  ok(gp.length === 4 && gp.map(x => x.login).join() === 'Alice,zed,bob,Carol', 'github people: ' + gp.map(x => x.login).join());
  ok(gp[0].how.join() === 'starred,watching' && gp[2].how.join() === 'forked,opened a pull request', 'github people actions: ' + JSON.stringify(gp.map(x => x.how)));
  return JSON.stringify([a.visitors, a.downloadPeople, a.downloads.map(d => d.ms), a.countries, a.days]);
}

// the real events saved by stats.js: recount them in a second, plain way and compare
function real() {
  const f = path.join(root, 'bridge', 'download_events.json');
  if (!fs.existsSync(f)) return 'none';
  const s = JSON.parse(fs.readFileSync(f, 'utf8')), vals = Object.values(s);
  const all = A.analyse(s, Date.now(), 0);
  const ids = {}; vals.forEach(e => { if (e.id && !A.isDatacentre(e.net)) ids[e.id] = 1; });
  const dl = new Set(vals.filter(e => e.t === 'download' && !A.isDatacentre(e.net)).map(e => e.id));
  ok(all.downloadPeople === dl.size, 'real data: download people ' + all.downloadPeople + ' vs plain count ' + dl.size);
  ok(all.visitors + all.unconfirmed === Object.keys(ids).length, 'real data: visitors + unconfirmed = all non-robot ids (' + (all.visitors + all.unconfirmed) + ' vs ' + Object.keys(ids).length + ')');
  return all.visitors + '/' + all.unconfirmed + '/' + all.automated + '/' + all.downloadPeople;
}

const first = run(); let realFirst = real();
for (let i = 1; i <= 10; i++) {
  const before = fail;
  const r = run(), rr = real();
  ok(r === first, 'run ' + i + ' gives a different answer than run 1');
  ok(rr === realFirst, 'run ' + i + ' real data differs');
  console.log('logic run ' + i + ': ' + (fail === before ? 'ok' : 'FAILED') + '  real saved events -> visitors/unconfirmed/automated/downloaders = ' + rr);
}

if (process.argv.includes('--page')) {
  const cands = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
  const chrome = cands.find(p => fs.existsSync(p));
  if (!chrome) { console.log('no Chrome found, page test skipped'); done(); }
  else pageTest(chrome).then(done, e => { console.log('page test error: ' + e); fail++; done(); });
} else done();

// the real page, a real Chrome, real GitHub / Marketplace / npm / Open VSX answers, 10 times
async function pageTest(chrome) {
  const http = require('http'), https = require('https');
  const docs = path.join(root, 'docs');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
  const srv = http.createServer((q, r) => { const f = path.join(docs, (q.url === '/' ? '/admin.html' : decodeURIComponent(q.url.split('?')[0]))); if (!f.startsWith(docs) || !fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', types[path.extname(f)] || 'text/plain'); r.end(fs.readFileSync(f)); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const url = 'http://127.0.0.1:' + srv.address().port + '/admin.html';
  const get = (u) => new Promise(res => https.get(u, { headers: { 'User-Agent': 'admin-test', Accept: 'application/vnd.github+json' } }, r => { let s = ''; r.on('data', d => s += d); r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { res(null); } }); }).on('error', () => res(null)));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  // one API call for the expected total (GitHub allows 60 an hour without a key; the page needs 2 per run)
  const rel = await get('https://api.github.com/repos/viswa-jagadeesan-personal/mirror-for-claude/releases?per_page=100');
  const total = Array.isArray(rel) ? rel.reduce((s, r) => s + r.assets.reduce((t, a) => t + a.download_count, 0), 0) : null;
  for (let i = 1; i <= 10; i++) {
    const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-page-'));
    const port = 9300 + i;
    const cp = require('child_process').spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--user-data-dir=' + prof, '--remote-debugging-port=' + port, 'about:blank'], { stdio: 'ignore', windowsHide: true });
    let vals = null, ws;
    try {
      let targets = null;
      for (let t = 0; t < 60 && !targets; t++) { await sleep(250); targets = await new Promise(res => http.get('http://127.0.0.1:' + port + '/json', r => { let s = ''; r.on('data', d => s += d); r.on('end', () => { try { res(JSON.parse(s)); } catch (e) { res(null); } }); }).on('error', () => res(null))); }
      const pg = targets.find(x => x.type === 'page');
      ws = new WebSocket(pg.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
      let id = 0; const wait = {}; ws.onmessage = m => { const j = JSON.parse(m.data); if (wait[j.id]) wait[j.id](j.result); };
      const cmd = (method, params) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
      await cmd('Page.navigate', { url });
      const expr = "JSON.stringify({ready:document.body.getAttribute('data-ready'),num:document.getElementById('num').textContent,web:document.getElementById('sWeb').textContent,gh:document.getElementById('sGh').textContent,filesum:[].slice.call(document.querySelectorAll('#files tr td:last-child')).reduce(function(s,td){return s+(parseInt(td.textContent.replace(/,/g,''),10)||0)},0),vsm:document.getElementById('sVsm').textContent,files:document.querySelectorAll('#files tr').length,text:document.body.innerText,err:window.__err||''})";
      for (let t = 0; t < 80; t++) { await sleep(500); const r = await cmd('Runtime.evaluate', { expression: expr }); try { vals = JSON.parse(r.result.value); } catch (e) {} if (vals && vals.ready === '1') break; }
      await cmd('Browser.close').catch(() => {});
    } catch (e) { console.log('  page run ' + i + ' error: ' + e); }
    try { ws && ws.close(); } catch (e) {}
    await sleep(500); try { cp.kill(); } catch (e) {}
    try { fs.rmSync(prof, { recursive: true, force: true }); } catch (e) {}
    const before = fail;
    ok(vals && vals.ready === '1', 'page run ' + i + ': page did not finish loading');
    if (vals) {
      const num = vals.num.replace(/,/g, '');
      ok(/^[0-9]+$/.test(num), 'page run ' + i + ': hero number is "' + vals.num + '"');
      ok(Number(vals.web) + Number(vals.vsm) + Number(vals.gh) === Number(num), 'page run ' + i + ': hero ' + vals.num + ' is not website ' + vals.web + ' + Marketplace ' + vals.vsm + ' + GitHub ' + vals.gh);
      if (total != null) ok(Number(vals.gh) === total, 'page run ' + i + ': GitHub tile ' + vals.gh + ' differs from the API total ' + total);
      if (total != null) ok(vals.filesum === total, 'page run ' + i + ': file table adds to ' + vals.filesum + ', the GitHub API says ' + total);
      ok(!/Loading…/.test(vals.text), 'page run ' + i + ': something still says Loading');
      ok(/GitHub release files/.test(vals.text) && /Website visitors/.test(vals.text) && /Left out of the number/.test(vals.text), 'page run ' + i + ': a section is missing');
      console.log('page run ' + i + ': ' + (fail === before ? 'ok' : 'FAILED') + '  hero ' + vals.num + ' = website ' + vals.web + ' + Marketplace ' + vals.vsm + ' + GitHub ' + vals.gh + ', ' + vals.files + ' file rows');
    }
  }
  srv.close();
}
function done() { console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0); }
