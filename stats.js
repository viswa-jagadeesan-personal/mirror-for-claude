#!/usr/bin/env node
// Who looked at Mirror for Claude on GitHub: stars, visits, clones, downloads.
// Uses the GitHub login saved on this computer (Git Credential Manager); the
// visit and clone numbers need a login with push rights to the repo.
// Usage: node stats.js [owner/repo] [--json]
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

function get(tok, p) {
  return new Promise(resolve => {
    const headers = { 'User-Agent': 'mirror-for-claude-stats', Accept: 'application/vnd.github+json' };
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

(async () => {
  const tok = token();
  const base = '/repos/' + repo;
  const [info, views, clones, releases, refs, paths] = await Promise.all([
    get(tok, base), get(tok, base + '/traffic/views'), get(tok, base + '/traffic/clones'),
    get(tok, base + '/releases?per_page=100'), get(tok, base + '/traffic/popular/referrers'),
    get(tok, base + '/traffic/popular/paths')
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
    daily: views ? views.views.map(v => ({ day: v.timestamp.slice(0, 10), visits: v.count, people: v.uniques })) : []
  };

  // Keep every run: GitHub forgets visits and clones after 14 days.
  try {
    const file = path.join(__dirname, 'bridge', 'github_stats.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let hist = [];
    try { hist = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {}
    hist.push(s);
    fs.writeFileSync(file, JSON.stringify(hist.slice(-1000), null, 1));
  } catch (e) {}

  if (asJson) { console.log(JSON.stringify(s, null, 2)); return; }
  const line = (k, v) => console.log((k + ':').padEnd(24) + v);
  console.log('Mirror for Claude on GitHub (' + repo + ')' + (s.public ? '' : '  [still private]'));
  line('Stars', s.stars); line('Watching', s.watchers); line('Forks', s.forks);
  line('Visits (14 days)', s.visits14d ? s.visits14d.total + ' by ' + s.visits14d.people + ' people' : 'needs a login with push rights');
  line('Clones (14 days)', s.clones14d ? s.clones14d.total + ' by ' + s.clones14d.people + ' people' : 'needs a login with push rights');
  line('Release downloads', s.downloadsTotal);
  for (const d of downloads) console.log('  ' + d.release + '  ' + d.file + ': ' + d.count);
  if (s.from.length) { console.log('Came from:'); for (const r of s.from) console.log('  ' + r.site + ': ' + r.visits + ' visits, ' + r.people + ' people'); }
})();
