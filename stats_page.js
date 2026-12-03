// Builds the "who looked at Mirror for Claude" dashboard from the saved runs of
// stats.js (bridge/github_stats.json). Plain Node, one self-contained HTML page.
'use strict';

const PLATFORMS = [
  [/(^|\.)news\.ycombinator\.com$|^hn\./, 'Hacker News'], [/reddit\.com$|^redd\.it$/, 'Reddit'],
  [/^t\.co$|(^|\.)x\.com$|twitter\.com$/, 'X (Twitter)'], [/linkedin\.com$|^lnkd\.in$/, 'LinkedIn'],
  [/youtube\.com$|^youtu\.be$/, 'YouTube'], [/^dev\.to$/, 'dev.to'], [/producthunt\.com$/, 'Product Hunt'],
  [/discord(app)?\.com$/, 'Discord'], [/facebook\.com$|^fb\.me$/, 'Facebook'], [/instagram\.com$/, 'Instagram'],
  [/hashnode\./, 'Hashnode'], [/medium\.com$/, 'Medium'], [/github\.io$/, 'Your website'], [/^github\.com$/, 'GitHub'],
  [/google\./, 'Google search'], [/bing\.com$/, 'Bing search'], [/duckduckgo\.com$/, 'DuckDuckGo'],
  [/chatgpt\.com$|openai\.com$/, 'ChatGPT'], [/claude\.ai$/, 'Claude.ai'], [/perplexity\.ai$/, 'Perplexity']
];
const platform = (site) => { for (const [re, name] of PLATFORMS) if (re.test(site)) return name; return site; };
const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (n) => (n == null ? '–' : Number(n).toLocaleString('en-US'));

// Days seen in any run, the highest count for each (a day still running is lower).
function mergeDays(hist, key, field) {
  const m = new Map();
  for (const h of hist) for (const d of h[key] || []) {
    const old = m.get(d.day);
    if (!old || d[field] >= old[field]) m.set(d.day, d);
  }
  return [...m.values()].sort((a, b) => a.day.localeCompare(b.day));
}

function bars(days, field, label) {
  if (!days.length) return '<p class="empty">No ' + label + ' yet. GitHub starts counting once people arrive.</p>';
  const W = 720, H = 180, padL = 34, padB = 22, top = 10;
  const max = Math.max(1, ...days.map((d) => d[field]));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const tick = max / step > 5 ? step * 2 : max / step > 2 ? step : step / 2 >= 1 ? step / 2 : 1;
  const yMax = Math.ceil(max / tick) * tick;
  const slot = (W - padL) / days.length, bw = Math.max(2, Math.min(28, slot - 2));
  const y = (v) => top + (H - top - padB) * (1 - v / yMax);
  let g = '';
  for (let v = 0; v <= yMax; v += tick) g += `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${padL - 6}" y="${y(v) + 4}" class="ax" text-anchor="end">${v}</text>`;
  let b = '';
  days.forEach((d, i) => {
    const x = padL + i * slot + (slot - bw) / 2, h = Math.max(0, y(0) - y(d[field])), r = Math.min(4, bw / 2, h);
    const tip = `${d.day}: ${d[field]} ${label}, ${d.people} ${d.people === 1 ? 'person' : 'people'}`;
    if (h > 0) b += `<path d="M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + bw - r} Q${x + bw},${y(0) - h} ${x + bw},${y(0) - h + r} V${y(0)} Z" class="bar"/>`;
    b += `<rect x="${padL + i * slot}" y="${top}" width="${slot}" height="${H - top - padB}" class="hit" data-tip="${esc(tip)}"/>`;
    if (days.length <= 16 || i % Math.ceil(days.length / 10) === 0) b += `<text x="${x + bw / 2}" y="${H - 6}" class="ax" text-anchor="middle">${d.day.slice(5)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} per day">${g}${b}</svg>`;
}

function table(head, rows, empty) {
  if (!rows.length) return `<p class="empty">${empty}</p>`;
  return `<table><thead><tr>${head.map((h, i) => `<th${i ? ' class="n"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td${i ? ' class="n"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

module.exports = function page(hist) {
  const s = hist[hist.length - 1];
  const visits = mergeDays(hist, 'daily', 'visits');
  const clones = mergeDays(hist, 'dailyClones', 'clones');
  const sum = (a, f) => a.reduce((n, d) => n + d[f], 0);

  // Platforms: the last 14 days from GitHub, plus the best 14-day count ever seen per site.
  const best = new Map();
  for (const h of hist) for (const r of h.from || []) { const o = best.get(r.site); if (!o || r.visits > o.visits) best.set(r.site, r); }
  const now = new Map((s.from || []).map((r) => [r.site, r]));
  const plat = [...best.values()].sort((a, b) => b.visits - a.visits)
    .map((r) => [esc(platform(r.site)) + (platform(r.site) !== r.site ? ` <span class="dim">${esc(r.site)}</span>` : ''), num(now.get(r.site) ? now.get(r.site).visits : 0), num(now.get(r.site) ? now.get(r.site).people : 0), num(r.visits)]);

  const files = (s.downloads || []).map((d) => [esc(d.file) + ` <span class="dim">${esc(d.release)}</span>`, num(d.count)]);
  const people = (list, what) => (list || []).map((p) => [`<a href="https://github.com/${esc(p.user)}">${esc(p.user)}</a>`, esc(p.at || ''), what]);
  const who = people(s.starredBy, 'starred').concat(people(s.forkedBy, 'forked')).sort((a, b) => String(b[1]).localeCompare(String(a[1])));

  const tile = (label, value, note) => `<div class="tile"><div class="lbl">${label}</div><div class="val">${value}</div><div class="note">${note || ''}</div></div>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mirror for Claude: who looked</title>
<style>
:root { --bg:#141415; --card:#1f1f20; --line:#2e2e30; --text:#ececec; --dim:#a3a3a3; --faint:#8a8a8a; --accent:#D97757; }
* { box-sizing: border-box; } body { margin:0; background:var(--bg); color:var(--text); font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif; }
main { max-width: 1040px; margin: 0 auto; padding: 32px 24px 60px; }
h1 { font-size: 26px; margin: 0 0 4px; letter-spacing: -.02em; } h2 { font-size: 17px; margin: 0 0 4px; } .sub { color: var(--dim); margin: 0 0 26px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 26px; }
.tile, .card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 16px 18px; }
.lbl { color: var(--dim); font-size: 13px; } .val { font-size: 30px; font-weight: 700; letter-spacing: -.02em; margin-top: 2px; } .note { color: var(--faint); font-size: 12.5px; }
.card { margin-bottom: 16px; } .card p.hint { color: var(--dim); font-size: 13.5px; margin: 0 0 12px; }
.two { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; } @media (max-width: 760px) { .two { grid-template-columns: 1fr; } }
svg { width: 100%; height: auto; display: block; } .grid { stroke: #2b2b2d; stroke-width: 1; } .ax { fill: var(--faint); font-size: 16px; }
.bar { fill: var(--accent); } .hit { fill: transparent; } .hit:hover { fill: rgba(255,255,255,.04); }
table { width: 100%; border-collapse: collapse; font-size: 14px; } th { color: var(--dim); font-weight: 600; text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--line); }
td { padding: 7px 8px; border-bottom: 1px solid #262628; } .n { text-align: right; font-variant-numeric: tabular-nums; } .dim { color: var(--faint); font-size: 12.5px; }
a { color: #e8916f; } .empty { color: var(--faint); margin: 6px 0; }
#tip { position: fixed; pointer-events: none; background: #2a2a2c; border: 1px solid #3a3a3d; border-radius: 8px; padding: 6px 10px; font-size: 13px; display: none; white-space: nowrap; }
footer { color: var(--faint); font-size: 12.5px; margin-top: 20px; }
</style></head><body><main>
<h1>Mirror for Claude: who looked</h1>
<p class="sub">${esc(s.repo)} · updated ${esc(s.at.slice(0, 16).replace('T', ' '))} UTC · ${hist.length} saved ${hist.length === 1 ? 'run' : 'runs'}</p>
<div class="tiles">
${tile('Stars', num(s.stars), 'people who bookmarked it')}
${tile('Visitors', num(s.visits14d && s.visits14d.people), num(s.visits14d && s.visits14d.total) + ' page views, last 14 days')}
${tile('Cloned by', num(s.clones14d && s.clones14d.people), num(s.clones14d && s.clones14d.total) + ' clones, last 14 days')}
${tile('Downloads', num(s.downloadsTotal), 'release files, all time')}
${tile('Forks', num(s.forks), 'copies to build on')}
${tile('Watching', num(s.watchers), 'follow every change')}
</div>
<div class="card"><h2>Where people came from</h2><p class="hint">Each platform you post on, counted when someone clicks through to GitHub. GitHub gives the last 14 days; the last column keeps the best 14 days ever seen here.</p>
${table(['Platform', 'Visits (14 days)', 'People (14 days)', 'Best 14 days'], plat, 'Nobody arrived from another site yet. Post the GitHub link on a platform and it shows here within a day.')}</div>
<div class="two">
<div class="card"><h2>Visits per day</h2><p class="hint">Views of the GitHub page (${num(sum(visits, 'visits'))} in all saved days).</p>${bars(visits, 'visits', 'visits')}</div>
<div class="card"><h2>Clones per day</h2><p class="hint">Copies made with git clone (${num(sum(clones, 'clones'))} in all saved days).</p>${bars(clones, 'clones', 'clones')}</div>
</div>
<div class="two">
<div class="card"><h2>Downloads per file</h2><p class="hint">Files in GitHub releases, all time.</p>${table(['File', 'Downloads'], files, 'No release files yet.')}</div>
<div class="card"><h2>People who starred or forked</h2><p class="hint">The only visitors GitHub names; everyone else is counted, not named.</p>${table(['Who', 'When', 'What'], who, 'No stars or forks yet.')}</div>
</div>
<div class="card"><h2>Most viewed pages</h2>${table(['Page', 'Visits', 'People'], (s.pages || []).map((p) => [esc(p.page), num(p.visits), num(p.people)]), 'No page views yet.')}</div>
<footer>Made by <code>node stats.js --html</code>. GitHub keeps visits and clones for 14 days only; every run is saved, so run it at least once a week (the daily snapshot does it for you).</footer>
</main><div id="tip" role="tooltip"></div>
<script>
const tip = document.getElementById('tip');
document.querySelectorAll('.hit').forEach(function (h) {
  h.addEventListener('mousemove', function (e) { tip.textContent = h.dataset.tip; tip.style.display = 'block'; tip.style.left = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8) + 'px'; tip.style.top = (e.clientY - 36) + 'px'; });
  h.addEventListener('mouseleave', function () { tip.style.display = 'none'; });
});
</script></body></html>`;
};
