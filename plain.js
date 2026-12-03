// Plain words for all three players (Phase 2 "understand at a glance"): the
// status line, friendly step names, impact labels, the finished card, the
// catch-up card and money in plain words. One place, so the Windows window,
// the browser / phone page and the terminal say exactly the same thing.
// Every text is an English key of web_i18n.json with {name} parts; callers
// translate with their own t(key, vars). Plain Node, no packages.
//   node plain.js --selftest
const path = require('path');
let smart = null; try { smart = require('./smart.js'); } catch {}

const leaf = (p) => { const s = String(p || '').replace(/[\\/]+$/, ''); return s ? path.basename(s.replace(/\\/g, '/')) : ''; };
const short = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const host = (u) => { try { return new URL(String(u)).hostname.replace(/^www\./, ''); } catch { return short(u, 40); } };

// ---------------------------------------------------------------- steps
// A step in plain words: { key, vars } ("Reading {file}", { file: 'app.js' }).
function stepWords(name, input) {
  const i = input || {};
  const f = leaf(i.file_path || i.notebook_path || i.path);
  switch (name) {
    case 'Read': case 'NotebookRead': return { key: 'Reading {file}', vars: { file: f || '?' } };
    case 'Edit': case 'MultiEdit': case 'NotebookEdit': return { key: 'Changing {file}', vars: { file: f || '?' } };
    case 'Write': return { key: 'Writing {file}', vars: { file: f || '?' } };
    case 'Bash': case 'PowerShell': return i.description ? { key: 'Running: {what}', vars: { what: short(i.description, 80) } } : { key: 'Running a command', vars: {} };
    case 'Grep': return { key: 'Searching the files for "{what}"', vars: { what: short(i.pattern, 40) } };
    case 'Glob': case 'LS': return { key: 'Looking for files: {what}', vars: { what: short(i.pattern || i.path, 40) } };
    case 'WebFetch': return { key: 'Reading the web page {site}', vars: { site: host(i.url) } };
    case 'WebSearch': return { key: 'Searching the web for "{what}"', vars: { what: short(i.query, 50) } };
    case 'TodoWrite': return { key: 'Updating its to-do list', vars: {} };
    case 'AskUserQuestion': return { key: 'Asking you a question', vars: {} };
    case 'Task': case 'Agent': return { key: 'Starting a helper: {what}', vars: { what: short(i.description || i.subagent_type || '', 50) } };
    case 'ExitPlanMode': return { key: 'Showing you its plan', vars: {} };
    default: return { key: 'Using {x}', vars: { x: String(name || '?').replace(/^mcp__[^_]+__/, '') } };
  }
}

// What a step does to your computer: read / change / command / internet / risky,
// with an icon and one sentence of why. Risky comes from smart.js' danger check.
const INTERNET_CMD = /\b(curl|wget|Invoke-WebRequest|iwr|Invoke-RestMethod|irm|npm\s+(i|install|publish)|pip\s+install|git\s+(push|pull|fetch|clone)|ssh|scp)\b/i;
function impact(name, input) {
  const i = input || {};
  let risks = [];
  try { risks = smart ? smart.danger(name, i) : []; } catch { risks = []; }
  if (risks.length) return { kind: 'risky', icon: '⚠️', label: 'Risky', why: 'Careful: this step {what}.', vars: { what: risks[0] } };
  if (name === 'WebFetch' || name === 'WebSearch') return { kind: 'internet', icon: '🌐', label: 'Internet', why: 'Reaches the internet ({site}). Nothing on your computer changes.', vars: { site: name === 'WebFetch' ? host(i.url) : 'web search' } };
  if (name === 'Bash' || name === 'PowerShell') {
    if (INTERNET_CMD.test(String(i.command || ''))) return { kind: 'internet', icon: '🌐', label: 'Internet', why: 'Runs a command that reaches the internet.', vars: {} };
    return { kind: 'command', icon: '▶️', label: 'Command', why: 'Runs a command on your computer.', vars: {} };
  }
  if (['Edit', 'MultiEdit', 'NotebookEdit', 'Write'].includes(name)) return { kind: 'change', icon: '✏️', label: 'Changes files', why: 'Changes {file} on your computer. Undo can put it back.', vars: { file: leaf(i.file_path || i.notebook_path) || '?' } };
  if (['Read', 'NotebookRead', 'Grep', 'Glob', 'LS'].includes(name)) return { kind: 'read', icon: '👁', label: 'Reading', why: 'Only looks; nothing is changed.', vars: {} };
  return null;
}

// ---------------------------------------------------------------- status line
// chat: { state, activity, minutes, error, words } -> { kind, icon, key, vars }
function statusLine(chat) {
  const c = chat || {};
  const min = Math.max(0, Math.round(Number(c.minutes) || 0));
  switch (c.state) {
    case 'working': {
      // No minute count known (the terminal): the words alone.
      const timed = c.minutes !== undefined && c.minutes !== null && min > 0;   // under a minute: no "0 min"
      // The step's words already say what it does ("Running: ...", "Reading x.js"): no "Working:" before them (2026-11-14: "Working: Running: ...").
      if (c.activity) return { kind: 'working', icon: '⏳', key: timed ? '{what} · {n} min' : '{what}', vars: { what: short(c.activity, 60), n: min } };
      return { kind: 'working', icon: '⏳', key: timed ? 'Working · {n} min' : 'Working', vars: { n: min } };
    }
    case 'compacting': return { kind: 'working', icon: '⏳', key: 'Tidying up the chat\'s memory', vars: {} };
    case 'approval': return { kind: 'needs', icon: '❓', key: 'Claude needs you', vars: {} };
    case 'failed': return { kind: 'failed', icon: '⚠️', key: 'Failed: {why}', vars: { why: short(c.error || 'see why', 70) } };
    case 'done': return { kind: 'done', icon: '✅', key: min ? 'Done in {n} min' : 'Done', vars: { n: min } };
    case 'waiting': return { kind: 'waiting', icon: '💬', key: 'Your turn', vars: {} };
    default: return { kind: 'idle', icon: '·', key: 'Nothing going on', vars: {} };
  }
}

// ---------------------------------------------------------------- cards
// The finished card from smart.js' task summary.
function finishedCard(sum) {
  if (!sum || !sum.done) return null;
  const files = (sum.changed || []).length + (sum.created || []).length;
  const bits = [{ key: 'Done', vars: {} }];
  bits.push(files ? { key: files === 1 ? '1 file changed' : '{n} files changed', vars: { n: files } } : { key: 'no files changed', vars: {} });
  if (sum.minutes) bits.push({ key: '{n} min', vars: { n: sum.minutes } });
  if (sum.tests && sum.tests.length) bits.push({ key: sum.tests.every((x) => x.passed) ? 'tests passed' : 'some tests failed', vars: {} });
  return { bits, files, actions: [files ? 'changes' : null, files ? 'undo' : null, 'copy'].filter(Boolean) };
}

// Away for 5 minutes or more: what happened meanwhile. items = the chat's steps
// (record_view.js kinds) since you left; answered = questions answered elsewhere.
function catchUp(items, awayMs, answered) {
  if (!(awayMs >= 5 * 60000)) return null;
  const list = items || [];
  const steps = list.filter((x) => x.kind === 'tool').length;
  const files = new Set(list.filter((x) => x.kind === 'tool' && /^(Edit|MultiEdit|NotebookEdit|Write)$/.test(x.name)).map((x) => x.text)).size;
  const failed = list.filter((x) => x.kind === 'tool' && x.failed).length;
  if (!steps && !answered) return null;
  const bits = [{ key: steps === 1 ? '1 step' : '{n} steps', vars: { n: steps } }];
  if (files) bits.push({ key: files === 1 ? '1 file changed' : '{n} files changed', vars: { n: files } });
  if (failed) bits.push({ key: failed === 1 ? '1 step failed' : '{n} steps failed', vars: { n: failed } });
  if (answered) bits.push({ key: answered === 1 ? '1 question answered from your phone' : '{n} questions answered from your phone', vars: { n: answered } });
  return { key: 'While you were away ({n} min):', vars: { n: Math.round(awayMs / 60000) }, bits };
}

// ---------------------------------------------------------------- money and limits
const partOfDay = (d) => { const h = d.getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 21 ? 'evening' : 'night'; };
// "You'll reach the weekly limit Thursday afternoon" from the week's share used so far.
function limitForecast(week, now = Date.now(), locale) {
  if (!week || !(week.used >= 0) || !week.resets_at) return null;
  const end = Date.parse(week.resets_at); if (!end) return null;
  const start = end - 7 * 86400000;
  // English day names; each player translates them (they are keys of the word list).
  const day = (t) => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date(t).getDay()];
  if (week.used >= 100) return { key: 'You have used this week\'s limit. It resets {day} {part}.', vars: { day: day(end), part: partOfDay(new Date(end)) }, level: 'over' };
  const gone = now - start;
  if (gone < 6 * 3600000 || week.used < 2) return { key: 'This week: {n}% used. Resets {day}.', vars: { n: Math.round(week.used), day: day(end) }, level: 'ok' };
  const full = start + gone * (100 / week.used);
  if (full >= end) return { key: 'At this pace you stay under the weekly limit (resets {day}).', vars: { day: day(end) }, level: 'ok' };
  return { key: 'At this pace you will reach the weekly limit {day} {part}.', vars: { day: day(full), part: partOfDay(new Date(full)) }, level: full - now < 86400000 ? 'soon' : 'later', at: new Date(full).toISOString() };
}

// Money: dollars (API prices) in the user's own currency, with US$ in small print.
const REGION_CURRENCY = { IN: 'INR', US: 'USD', GB: 'GBP', JP: 'JPY', CN: 'CNY', BR: 'BRL', CA: 'CAD', AU: 'AUD', MX: 'MXN', KR: 'KRW', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', TR: 'TRY', SA: 'SAR', AE: 'AED', EG: 'EGP', ZA: 'ZAR', SG: 'SGD', NZ: 'NZD', RU: 'RUB', ID: 'IDR', PK: 'PKR', BD: 'BDT', NG: 'NGN' };
const EURO = new Set(['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK']);
// Kept per locale (2026-12-03): Intl's look-up cost ~1 ms, and the browser player asks four times a second.
const currencyMemo = new Map();
function currencyFor(locale) {
  const key = String(locale || '');
  if (currencyMemo.has(key)) return currencyMemo.get(key);
  const tag = String(locale || Intl.DateTimeFormat().resolvedOptions().locale || 'en-US');
  let region = ''; try { region = new Intl.Locale(tag).maximize().region || ''; } catch {}
  const cur = EURO.has(region) ? 'EUR' : REGION_CURRENCY[region] || 'USD';
  if (currencyMemo.size < 50) currencyMemo.set(key, cur);
  return cur;
}
// amount in US$ -> { text: '₹140', usd: 'US$1.68', currency } (rates: { INR: 83.2, ... } per 1 USD).
function money(usd, opts = {}) {
  const locale = opts.locale || undefined;
  const cur = opts.currency && opts.currency !== 'auto' ? opts.currency : currencyFor(opts.locale);
  const fmt = (n, c) => { try { return new Intl.NumberFormat(locale, { style: 'currency', currency: c, maximumFractionDigits: n >= 100 || c === 'JPY' || c === 'KRW' ? 0 : 2 }).format(n); } catch { return `${c} ${n.toFixed(2)}`; } };
  const usdText = 'US' + fmt(usd, 'USD').replace(/^US/, '');
  const rate = cur === 'USD' ? 1 : opts.rates && Number(opts.rates[cur]);
  if (!rate) return { text: usdText.replace(/^US/, ''), usd: usdText, currency: 'USD', converted: false };
  return { text: fmt(usd * rate, cur), usd: usdText, currency: cur, converted: cur !== 'USD' };
}
// The optional evening line: "Today: 6 chats, about ₹140."
function eveningLine(chats, usd, opts) {
  const m = money(usd, opts);
  return { key: 'Today: {n} chats, about {money}.', vars: { n: chats, money: m.text } };
}

// Exchange rates, at most once a day, only when allowed (setting internetLookups).
// Cached in <bridge>/rates.json; any failure keeps the old numbers (or US$ only).
async function rates(bridge, allowed = true) {
  const fs = require('fs'); const f = path.join(bridge, 'rates.json');
  let old = null; try { old = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
  if (!allowed || (old && Date.now() - old.at < 86400000)) return old && old.rates;
  try {
    const r = await fetch(process.env.MIRROR_RATES_URL || 'https://open.er-api.com/v6/latest/USD', { signal: AbortSignal.timeout(6000) });
    const j = await r.json();
    if (j && j.rates && j.rates.USD === 1) { fs.mkdirSync(bridge, { recursive: true }); fs.writeFileSync(f, JSON.stringify({ at: Date.now(), rates: j.rates })); return j.rates; }
  } catch {}
  return old && old.rates;
}

// Fill a { key, vars } with a translator.
const say = (w, t) => (w ? (t || ((k, v) => k.replace(/\{(\w+)\}/g, (_, n) => (v && v[n] !== undefined ? v[n] : `{${n}}`))))(w.key, w.vars) : '');

module.exports = { stepWords, impact, statusLine, finishedCard, catchUp, limitForecast, money, currencyFor, eveningLine, rates, say, leaf };

if (require.main === module && process.argv.includes('--selftest')) {
  console.log(say(stepWords('Read', { file_path: 'C:\\x\\app.js' })));
  console.log(say(statusLine({ state: 'working', activity: 'Changing app.js', minutes: 2 })));
  console.log(JSON.stringify(impact('Bash', { command: 'rm -rf build' })));
  console.log(say(limitForecast({ used: 60, resets_at: new Date(Date.now() + 3 * 86400000).toISOString() })));
  console.log(money(1.68, { locale: 'en-IN', rates: { INR: 83.2 } }));
}
