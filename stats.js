#!/usr/bin/env node
// Who looked at Mirror for Claude on GitHub: stars, visits, clones, downloads.
// Uses the GitHub login saved on this computer (Git Credential Manager); the
// visit and clone numbers need a login with push rights to the repo.
// Usage: node stats.js [owner/repo] [--json] [--html] [--quiet]
//   --html   also writes a dashboard (bridge/github_stats.html) and opens it
//   --quiet  only saves the numbers (for the daily snapshot)
// Each run is also kept in bridge/github_stats.json, because GitHub only keeps
// visits and clones for 14 days.
'use strict';
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const args = process.argv.slice(2);
const repo = args.find(a => a.includes('/')) || 'viswa-jagadeesan-personal/mirror-for-claude';
const asJson = args.includes('--json');
const asHtml = args.includes('--html');
const quiet = args.includes('--quiet');

function token() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  try {
    const out = execFileSync('git', ['credential', 'fill'], {
      input: 'protocol=https\nhost=github.com\nusername=' + repo.split('/')[0] + '\n\n',
      env: Object.assign({}, process.env, { GCM_INTERACTIVE: 'never', GIT_TERMINAL_PROMPT: '0' }),
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], timeout: 15000
    }).toString();
    const m = out.match(/^password=(.*)$/m);
    return m ? m[1].trim() : '';
  } catch (e) { return ''; }
}

// Editor add-on stores: VS Code Marketplace installs and Open VSX downloads (both public).
function storeCounts() {
  const ext = 'viswa-jagadeesan.claude-mini-player';
  const req = (opts, body) => new Promise(resolve => {
    const r = https.request(Object.assign({ timeout: 15000, headers: {} }, opts), res => {
      let s = ''; res.on('data', d => s += d); res.on('end', () => { try { resolve(JSON.parse(s)); } catch (e) { resolve(null); } });
    });
    r.on('error', () => resolve(null)); r.on('timeout', () => { r.destroy(); resolve(null); });
    r.end(body);
  });
  const body = JSON.stringify({ filters: [{ criteria: [{ filterType: 7, value: ext }], pageSize: 1 }], flags: 914 });
  return Promise.all([
    req({ host: 'marketplace.visualstudio.com', path: '/_apis/public/gallery/extensionquery', method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=3.0-preview.1', 'Content-Length': Buffer.byteLength(body) } }, body),
    req({ host: 'open-vsx.org', path: '/api/' + ext.replace('.', '/'), method: 'GET' })
  ]).then(([m, o]) => {
    let vsm = null;
    try { const x = (m.results[0].extensions[0].statistics || []).find(v => v.statisticName === 'install'); vsm = x ? Math.round(x.value) : 0; } catch (e) {}
    return { vsm, ovsx: o && typeof o.downloadCount === 'number' ? o.downloadCount : null };
  });
}

function get(tok, p, accept) {
  return new Promise(resolve => {
    const headers = { 'User-Agent': 'mirror-for-claude-stats', Accept: accept || 'application/vnd.github+json' };
    if (tok) headers.Authorization = 'Bearer ' + tok;
    const req = https.get({ host: 'api.github.com', path: p, headers, timeout: 15000 }, res => {
      let s = '';
      res.on('data', d => s += d);
      res.on('end', () => { try { resolve(res.statusCode < 300 ? JSON.parse(s) : null); } catch (e) { resolve(null); } });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

// Website visits and download clicks with place and time (docs/assets/track.js
// sends them to this ntfy topic, which keeps them 12 hours). Each run keeps
// them in bridge/download_events.json, the same shape as the admin page's backup.
const EVENTS_TOPIC = 'mfc-dl-2647ab4be10a5120f8';
function siteEvents() {
  return new Promise(resolve => {
    const file = path.join(__dirname, 'bridge', 'download_events.json');
    let store = {};
    try { store = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
    const req = https.get({ host: 'ntfy.sh', path: '/' + EVENTS_TOPIC + '/json?poll=1&since=all', headers: { 'User-Agent': 'mirror-for-claude-stats' }, timeout: 15000 }, res => {
      let t = '';
      res.on('data', d => t += d);
      res.on('end', () => {
        for (const line of t.split('\n')) {
          try { const m = JSON.parse(line); if (m.event === 'message' && !store[m.id]) { const e = JSON.parse(m.message); e.ms = m.time * 1000; store[m.id] = e; } } catch (e) {}
        }
        try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(store, null, 1)); } catch (e) {}
        resolve(Object.values(store));
      });
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(Object.values(store)));
  });
}

(async () => {
  const tok = token();
  const eventsP = siteEvents();
  const base = '/repos/' + repo;
  const [info, views, clones, releases, refs, paths] = await Promise.all([
    get(tok, base), get(tok, base + '/traffic/views'), get(tok, base + '/traffic/clones'),
    get(tok, base + '/releases?per_page=100'), get(tok, base + '/traffic/popular/referrers'),
    get(tok, base + '/traffic/popular/paths')
  ]);
  const [stargazers, forks] = await Promise.all([
    get(tok, base + '/stargazers?per_page=100', 'application/vnd.github.star+json'), get(tok, base + '/forks?per_page=100&sort=newest')
  ]);
  if (!info) { console.error('Could not read ' + repo + ' on GitHub (no network, or no login).'); process.exit(1); }

  const downloads = [];
  for (const r of releases || []) for (const a of r.assets || []) downloads.push({ release: r.tag_name, file: a.name, count: a.download_count });
  const s = {
    at: new Date().toISOString(), repo,
    public: !info.private, stars: info.stargazers_count, watchers: info.subscribers_count, forks: info.forks_count,
    openIssues: info.open_issues_count,
    visits14d: views ? { total: views.count, people: views.uniques } : null,
    clones14d: clones ? { total: clones.count, people: clones.uniques } : null,
    downloadsTotal: downloads.reduce((n, d) => n + d.count, 0), downloads,
    from: (refs || []).map(r => ({ site: r.referrer, visits: r.count, people: r.uniques })),
    pages: (paths || []).slice(0, 5).map(p => ({ page: p.path, visits: p.count, people: p.uniques })),
    daily: views ? views.views.map(v => ({ day: v.timestamp.slice(0, 10), visits: v.count, people: v.uniques })) : [],
    dailyClones: clones ? clones.clones.map(v => ({ day: v.timestamp.slice(0, 10), clones: v.count, people: v.uniques })) : [],
    starredBy: (stargazers || []).map(g => ({ user: g.user ? g.user.login : g.login, at: (g.starred_at || '').slice(0, 10) })),
    forkedBy: (forks || []).map(f => ({ user: f.owner.login, at: f.created_at.slice(0, 10) }))
  };

  // Keep every run: GitHub forgets visits and clones after 14 days.
  try {
    const file = path.join(__dirname, 'bridge', 'github_stats.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let hist = [];
    try { hist = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
    hist.push(s);
    hist = hist.slice(-1000);
    fs.writeFileSync(file, JSON.stringify(hist, null, 1));
    if (asHtml) {
      const page = path.join(__dirname, 'bridge', 'github_stats.html');
      fs.writeFileSync(page, require('./stats_page.js')(hist));
      if (!quiet) {
        const { spawn } = require('child_process');
        const open = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', page]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [page]];
        const p = spawn(open[0], open[1], { detached: true, stdio: 'ignore', windowsHide: true }); p.on('error', () => {}); p.unref();
        console.log('Dashboard: ' + page);
      }
    }
  } catch (e) { if (!quiet) console.error('Could not save: ' + e.message); }
  const events = await eventsP;
  if (quiet) return;

  if (asJson) { console.log(JSON.stringify(s, null, 2)); return; }
  const line = (k, v) => console.log((k + ':').padEnd(24) + v);
  console.log('Mirror for Claude on GitHub (' + repo + ')' + (s.public ? '' : '  [still private]'));
  line('Stars', s.stars); line('Watching', s.watchers); line('Forks', s.forks);
  line('Visits (14 days)', s.visits14d ? s.visits14d.total + ' by ' + s.visits14d.people + ' people' : 'needs a login with push rights');
  line('Clones (14 days)', s.clones14d ? s.clones14d.total + ' by ' + s.clones14d.people + ' people' : 'needs a login with push rights');
  line('Release downloads', s.downloadsTotal);
  for (const d of downloads) console.log('  ' + d.release + '  ' + d.file + ': ' + d.count);
  const st = await storeCounts();
  line('VS Code Marketplace', st.vsm == null ? 'could not read' : st.vsm + ' installs');
  line('Open VSX', st.ovsx == null ? 'could not read' : st.ovsx + ' downloads');
  line('All downloads+installs', s.downloadsTotal + (st.vsm || 0) + (st.ovsx || 0));
  if (s.from.length) { console.log('Came from:'); for (const r of s.from) console.log('  ' + r.site + ': ' + r.visits + ' visits, ' + r.people + ' people'); }
  const dl = events.filter(e => e.t === 'download').sort((a, b) => b.ms - a.ms);
  line('Website download clicks', dl.length + ' (' + events.filter(e => e.t === 'visit').length + ' visits)');
  const iSeen = events.filter(e => e.t === 'install-seen'), iClk = events.filter(e => e.t === 'install-click');
  line('Install section', new Set(iSeen.map(e => e.id)).size + ' people saw it, ' + iClk.length + ' clicks by ' + new Set(iClk.map(e => e.id)).size + ' people');
  for (const e of dl.slice(0, 15)) console.log('  ' + new Date(e.ms).toLocaleString() + '  ' + [e.city, e.region, e.country].filter(Boolean).join(', ') + '  ' + e.what + '  ' + e.sys);
})();
