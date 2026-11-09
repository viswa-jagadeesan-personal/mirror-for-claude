// Reads Claude Code's conversation records (~/.claude/projects/*/*.jsonl)
// for Mirror for Claude:
//   node usage_scan.js scan [outFile]     tokens per day / month, recent sessions -> usage.json
//   node usage_scan.js report [YYYY-MM-DD] [outDir]   a day's report as an HTML page, prints its path
// The scan keeps a cache (usage_cache.json) and reads only what was added to
// each record since the last scan, so it stays fast with large records.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const projectsRoot = process.env.MINI_PLAYER_PROJECTS || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
const here = __dirname;
const cachePath = process.env.MINI_PLAYER_USAGE_CACHE || path.join(here, 'usage_cache.json');
const CACHE_VERSION = 2;

const localDay = (iso) => { const d = new Date(iso); if (isNaN(d)) return null; const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const family = (model) => { const m = /^claude-([a-z]+)/.exec(model || ''); return m ? m[1] : 'other'; };
const emptyTok = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, messages: 0 });
const addTok = (into, u) => {
  into.input += u.input_tokens || 0; into.output += u.output_tokens || 0;
  into.cacheRead += u.cache_read_input_tokens || 0; into.cacheWrite += u.cache_creation_input_tokens || 0; into.messages += 1;
};
const sumTok = (into, t) => { for (const k of Object.keys(emptyTok())) into[k] += t[k] || 0; };
const userText = (entry) => {
  const c = entry.message && entry.message.content;
  let text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b && b.type === 'text').map((b) => b.text).join(' ') : '';
  text = String(text || '').replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return text;
};

function listRecords() {
  const out = [];
  let folders = [];
  try { folders = fs.readdirSync(projectsRoot, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch { return out; }
  for (const f of folders) {
    const dir = path.join(projectsRoot, f.name);
    let files = [];
    try { files = fs.readdirSync(dir).filter((n) => n.endsWith('.jsonl')); } catch { continue; }
    for (const n of files) {
      const full = path.join(dir, n);
      try { const st = fs.statSync(full); out.push({ full, size: st.size, mtime: st.mtimeMs }); } catch {}
    }
  }
  return out;
}

// Reads bytes [from, size) of a file and returns complete lines plus the new offset.
function readFrom(file, from, size) {
  if (size <= from) return { lines: [], offset: from };
  const fd = fs.openSync(file, 'r');
  try {
    const length = size - from;
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, from);
    const lastNl = buf.lastIndexOf(10);
    if (lastNl < 0) return { lines: [], offset: from };
    return { lines: buf.slice(0, lastNl).toString('utf8').split('\n'), offset: from + lastNl + 1 };
  } finally { fs.closeSync(fd); }
}

function scan(outFile) {
  let cache = { version: CACHE_VERSION, files: {} };
  try { const c = JSON.parse(fs.readFileSync(cachePath, 'utf8')); if (c.version === CACHE_VERSION) cache = c; } catch {}
  const seen = new Set();
  for (const rec of listRecords()) {
    seen.add(rec.full);
    let st = cache.files[rec.full];
    if (!st || rec.size < st.offset) st = { offset: 0, days: {}, lastMsg: '', session: null };
    if (rec.size > st.offset) {
      const { lines, offset } = readFrom(rec.full, st.offset, rec.size);
      const s = st.session || { id: path.basename(rec.full, '.jsonl'), path: rec.full, cwd: '', title: '', first: '', last: '', tokens: emptyTok(), model: '', userMessages: 0 };
      for (const line of lines) {
        if (!line.trim()) continue;
        let e; try { e = JSON.parse(line); } catch { continue; }
        if (e.cwd) s.cwd = e.cwd;
        if (e.timestamp) { if (!s.first) s.first = e.timestamp; s.last = e.timestamp; }
        if (e.type === 'summary' && e.summary && !s.title) s.title = String(e.summary).slice(0, 80);
        if (e.type === 'custom-title' && e.customTitle) s.title = String(e.customTitle).slice(0, 80);
        if (e.type === 'user' && !e.isMeta && !e.toolUseResult) {
          const t = userText(e);
          if (t && !t.startsWith('[Request interrupted')) { s.userMessages++; if (!s.title) s.title = t.slice(0, 80); }
        }
        const u = e.message && e.message.usage;
        const id = e.message && e.message.id;
        if (e.type === 'assistant' && u && id && id !== st.lastMsg && e.message.model !== '<synthetic>') {
          st.lastMsg = id;
          const day = localDay(e.timestamp);
          if (day) {
            const fam = family(e.message.model);
            st.days[day] = st.days[day] || {};
            st.days[day][fam] = st.days[day][fam] || emptyTok();
            addTok(st.days[day][fam], u);
          }
          addTok(s.tokens, u);
          s.model = e.message.model || s.model;
        }
      }
      st.offset = offset; st.session = s;
    }
    st.size = rec.size; st.mtime = rec.mtime;
    cache.files[rec.full] = st;
  }
  for (const k of Object.keys(cache.files)) if (!seen.has(k)) delete cache.files[k];
  try { fs.writeFileSync(cachePath, JSON.stringify(cache)); } catch {}

  // Totals.
  const days = {};
  for (const st of Object.values(cache.files)) {
    for (const [day, fams] of Object.entries(st.days)) {
      days[day] = days[day] || { total: emptyTok(), byModel: {} };
      for (const [fam, t] of Object.entries(fams)) {
        sumTok(days[day].total, t);
        days[day].byModel[fam] = days[day].byModel[fam] || emptyTok();
        sumTok(days[day].byModel[fam], t);
      }
    }
  }
  const today = localDay(new Date().toISOString());
  const month = today.slice(0, 7);
  const monthTotal = { total: emptyTok(), byModel: {} };
  for (const [day, d] of Object.entries(days)) {
    if (!day.startsWith(month)) continue;
    sumTok(monthTotal.total, d.total);
    for (const [fam, t] of Object.entries(d.byModel)) { monthTotal.byModel[fam] = monthTotal.byModel[fam] || emptyTok(); sumTok(monthTotal.byModel[fam], t); }
  }
  const last14 = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const key = localDay(d.toISOString());
    last14.push({ day: key, tokens: days[key] ? days[key].total.input + days[key].total.output + days[key].total.cacheRead + days[key].total.cacheWrite : 0, output: days[key] ? days[key].total.output : 0 });
  }
  const sessions = Object.values(cache.files).map((st) => ({ ...st.session, size: st.size, modified: new Date(st.mtime).toISOString() }))
    .filter((s) => s && s.id && (s.userMessages > 0 || s.tokens.messages > 0))
    .sort((a, b) => (a.modified < b.modified ? 1 : -1)).slice(0, 80);
  const result = { updated: new Date().toISOString(), today, todayUsage: days[today] || { total: emptyTok(), byModel: {} }, month, monthUsage: monthTotal, last14, sessions };
  const text = JSON.stringify(result);
  if (outFile) { fs.writeFileSync(outFile + '.tmp', text); fs.renameSync(outFile + '.tmp', outFile); } else process.stdout.write(text);
  return result;
}

// ---------- the day's report ----------
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function report(day, outDir) {
  day = day || localDay(new Date().toISOString());
  const start = new Date(`${day}T00:00:00`); const end = new Date(start); end.setDate(end.getDate() + 1);
  const sessions = [];
  for (const rec of listRecords()) {
    if (rec.mtime < start.getTime()) continue;
    let text; try { text = fs.readFileSync(rec.full, 'utf8'); } catch { continue; }
    const s = { id: path.basename(rec.full, '.jsonl'), title: '', cwd: '', times: [], tools: {}, files: new Set(), tokens: emptyTok(), messages: 0, errors: 0, lastMsg: '' };
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let e; try { e = JSON.parse(line); } catch { continue; }
      const t = e.timestamp ? new Date(e.timestamp) : null;
      if (e.cwd) s.cwd = e.cwd;
      if (e.type === 'user' && !e.isMeta && !e.toolUseResult && !s.title) { const u = userText(e); if (u) s.title = u.slice(0, 90); }
      if (!t || t < start || t >= end) continue;
      s.times.push(t.getTime());
      if (e.type === 'user' && !e.isMeta && !e.toolUseResult && userText(e)) s.messages++;
      const content = e.message && Array.isArray(e.message.content) ? e.message.content : [];
      for (const b of content) {
        if (b.type === 'tool_use') {
          s.tools[b.name] = (s.tools[b.name] || 0) + 1;
          const f = b.input && (b.input.file_path || b.input.notebook_path);
          if (f && /^(Edit|MultiEdit|Write|NotebookEdit)$/.test(b.name)) s.files.add(f);
        }
        if (b.type === 'tool_result' && b.is_error) s.errors++;
      }
      const u = e.message && e.message.usage; const id = e.message && e.message.id;
      if (e.type === 'assistant' && u && id && id !== s.lastMsg && e.message.model !== '<synthetic>') { s.lastMsg = id; addTok(s.tokens, u); }
    }
    if (!s.times.length) continue;
    s.times.sort((a, b) => a - b);
    let active = 0; for (let i = 1; i < s.times.length; i++) { const g = s.times[i] - s.times[i - 1]; if (g < 5 * 60000) active += g; }
    s.activeMin = Math.round(active / 60000);
    s.from = new Date(s.times[0]); s.to = new Date(s.times[s.times.length - 1]);
    sessions.push(s);
  }
  sessions.sort((a, b) => a.from - b.from);
  // Commits made that day in each project folder.
  const commits = {};
  for (const cwd of new Set(sessions.map((s) => s.cwd).filter(Boolean))) {
    try {
      const out = execFileSync('git', ['-C', cwd, 'log', `--since=${day} 00:00`, `--until=${day} 23:59:59`, '--pretty=%h %s'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000, windowsHide: true });
      const list = out.split('\n').filter(Boolean); if (list.length) commits[cwd] = list;
    } catch {}
  }
  const total = emptyTok(); sessions.forEach((s) => sumTok(total, s.tokens));
  const activeMin = sessions.reduce((a, s) => a + s.activeMin, 0);
  const files = new Set(); sessions.forEach((s) => s.files.forEach((f) => files.add(f)));
  const commitCount = Object.values(commits).reduce((a, l) => a + l.length, 0);
  const tools = {}; sessions.forEach((s) => { for (const [k, v] of Object.entries(s.tools)) tools[k] = (tools[k] || 0) + v; });
  const fmt = (n) => n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'k' : String(n);
  const hm = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
  const time = (d) => d.toTimeString().slice(0, 5);
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Claude day report ${esc(day)} - Mirror for Claude</title>${require('./app_icon.js').faviconHtml()}<style>
:root{--bg:#f6f6f4;--card:#fff;--text:#1f1f1f;--muted:#6b6b6b;--line:#e3e3df;--accent:#c96442}
@media (prefers-color-scheme:dark){:root{--bg:#1e1e1e;--card:#262626;--text:#e8e8e8;--muted:#9a9a9a;--line:#3a3a3a;--accent:#d97757}}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 "Segoe UI",system-ui,sans-serif}
main{max-width:860px;margin:0 auto;padding:28px 16px 60px}h1{font-size:26px;margin:0 0 4px}.sub{color:var(--muted);margin:0 0 22px}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin-bottom:26px}
.tile{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px}.tile b{display:block;font-size:24px}.tile span{color:var(--muted);font-size:13px}
h2{font-size:17px;margin:28px 0 10px}.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin-bottom:12px}
.card h3{margin:0 0 4px;font-size:15px}.meta{color:var(--muted);font-size:13px}ul{margin:6px 0 0;padding-left:18px}code{font:12.5px Consolas,monospace}
.bar{height:8px;background:var(--accent);border-radius:4px}table{border-collapse:collapse;width:100%}td{padding:4px 6px;border-bottom:1px solid var(--line);font-size:14px}
@media print{body{background:#fff;color:#000}.tile,.card{break-inside:avoid}}
</style></head><body><main>
${require('./app_icon.js').brandHtml()}<h1>Your day with Claude</h1><p class="sub">${esc(new Date(start).toDateString())} &middot; made by Mirror for Claude &middot; print this page to save it as a PDF</p>
<div class="tiles"><div class="tile"><b>${hm(activeMin)}</b><span>active time</span></div><div class="tile"><b>${sessions.length}</b><span>sessions</span></div>
<div class="tile"><b>${sessions.reduce((a, s) => a + s.messages, 0)}</b><span>your messages</span></div><div class="tile"><b>${files.size}</b><span>files changed</span></div>
<div class="tile"><b>${commitCount}</b><span>commits</span></div><div class="tile"><b>${fmt(total.output)}</b><span>tokens written by Claude</span></div></div>
<h2>Sessions</h2>${sessions.map((s) => `<div class="card"><h3>${esc(s.title || 'Untitled session')}</h3>
<div class="meta">${esc(s.cwd)} &middot; ${time(s.from)}&ndash;${time(s.to)} &middot; ${hm(s.activeMin)} active &middot; ${s.messages} messages &middot; ${Object.values(s.tools).reduce((a, b) => a + b, 0)} steps${s.errors ? ` &middot; ${s.errors} failed steps` : ''}</div>
${s.files.size ? `<ul>${[...s.files].slice(0, 15).map((f) => `<li><code>${esc(f)}</code></li>`).join('')}${s.files.size > 15 ? `<li>and ${s.files.size - 15} more</li>` : ''}</ul>` : ''}</div>`).join('') || '<p class="meta">No sessions that day.</p>'}
<h2>Commits</h2>${Object.keys(commits).length ? Object.entries(commits).map(([cwd, list]) => `<div class="card"><h3>${esc(path.basename(cwd))}</h3><ul>${list.map((c) => `<li><code>${esc(c)}</code></li>`).join('')}</ul></div>`).join('') : '<p class="meta">No commits that day.</p>'}
<h2>Steps by kind</h2><div class="card"><table>${Object.entries(tools).sort((a, b) => b[1] - a[1]).map(([k, v]) => { const max = Math.max(...Object.values(tools)); return `<tr><td style="width:140px">${esc(k)}</td><td style="width:50px">${v}</td><td><div class="bar" style="width:${Math.round((v / max) * 100)}%"></div></td></tr>`; }).join('')}</table></div>
<h2>Tokens</h2><div class="card"><table><tr><td>Read fresh</td><td>${fmt(total.input)}</td></tr><tr><td>Read from cache</td><td>${fmt(total.cacheRead)}</td></tr><tr><td>Written to cache</td><td>${fmt(total.cacheWrite)}</td></tr><tr><td>Written by Claude</td><td>${fmt(total.output)}</td></tr></table></div>
</main></body></html>`;
  outDir = outDir || path.join(os.homedir(), 'Downloads');
  try { fs.mkdirSync(outDir, { recursive: true }); } catch {}
  const file = path.join(outDir, `claude-day-report-${day}.html`);
  fs.writeFileSync(file, html);
  process.stdout.write(file);
  return { file, sessions: sessions.length, activeMin, files: files.size, commits: commitCount };
}

if (require.main === module) {
  const [mode, a, b] = process.argv.slice(2);
  try {
    if (mode === 'report') report(a, b);
    else scan(a);
  } catch (error) { process.stderr.write(String(error && error.stack || error)); process.exit(1); }
}
module.exports = { scan, report, localDay };
