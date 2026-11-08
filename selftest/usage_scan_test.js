// Checks usage_scan.js: an incremental scan (records growing between scans)
// must give exactly the same totals as one full scan of the final records.
//   node selftest\usage_scan_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
let checks = 0, fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name} -> ${detail}`); } else console.log(`PASS  ${name}`); };

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-scan-'));


require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); fs.mkdirSync(path.join(projects, 'p1'), { recursive: true }); fs.mkdirSync(path.join(projects, 'p2'));
process.env.MINI_PLAYER_PROJECTS = projects;
const load = () => { delete require.cache[require.resolve('../usage_scan.js')]; return require('../usage_scan.js'); };

const now = new Date();
const iso = (minAgo) => new Date(now.getTime() - minAgo * 60000).toISOString();
let n = 0;
const asst = (id, model, u, minAgo, extra = {}) => JSON.stringify({ type: 'assistant', timestamp: iso(minAgo), cwd: 'C:\\proj', message: { id, model, usage: u, content: [{ type: 'text', text: 'hi' }] }, ...extra });
const user = (text, minAgo) => JSON.stringify({ type: 'user', timestamp: iso(minAgo), cwd: 'C:\\proj', message: { role: 'user', content: text } });
const U = (i, o, cr, cw) => ({ input_tokens: i, output_tokens: o, cache_read_input_tokens: cr, cache_creation_input_tokens: cw });

const a = path.join(projects, 'p1', 'a.jsonl');
const b = path.join(projects, 'p2', 'b.jsonl');
const LATE = asst('m10', 'claude-sonnet-5-5', U(1, 7, 0, 0), 18);
const PART1 = LATE.slice(0, 30), PART2 = LATE.slice(30);
// The same message id written twice in a row (one line per content block) counts once.
fs.writeFileSync(a, [user('Build the login page', 30), asst('m1', 'claude-opus-5-5', U(10, 100, 1000, 50), 29), asst('m1', 'claude-opus-5-5', U(10, 100, 1000, 50), 29)].join('\n') + '\n');
fs.writeFileSync(b, [user('<system-reminder>x</system-reminder>Fix the bug', 20), asst('m9', 'claude-sonnet-5-5', U(5, 40, 0, 0), 19)].join('\n') + '\n' + PART1);

const inc = path.join(work, 'inc.json');
process.env.MINI_PLAYER_USAGE_CACHE = path.join(work, 'cache_inc.json');
let r1 = load().scan(inc);
check('first scan: duplicate message counted once', r1.todayUsage.total.output === 140 && r1.todayUsage.total.messages === 2, JSON.stringify(r1.todayUsage.total));
check('partial last line is not counted yet', r1.todayUsage.byModel.sonnet.output === 40, JSON.stringify(r1.todayUsage.byModel));
check('titles strip system notes', r1.sessions.some((s) => s.title === 'Fix the bug') && r1.sessions.some((s) => s.title === 'Build the login page'), JSON.stringify(r1.sessions.map((s) => s.title)));

// Records grow: finish b's partial line, add more to a (incl. a repeat of the last id across the boundary).
fs.appendFileSync(b, PART2 + '\n');
fs.appendFileSync(a, [asst('m1', 'claude-opus-5-5', U(10, 100, 1000, 50), 28), asst('m2', 'claude-opus-5-5', U(3, 30, 300, 0), 10), asst('s', '<synthetic>', U(0, 999, 0, 0), 9)].join('\n') + '\n');
// A third file appears.
const c = path.join(projects, 'p1', 'c.jsonl');
fs.writeFileSync(c, [user('Write tests', 5), asst('m20', 'claude-haiku-5-5', U(1, 11, 0, 0), 4)].join('\n') + '\n');
let r2 = load().scan(inc);

process.env.MINI_PLAYER_USAGE_CACHE = path.join(work, 'cache_full.json');
const full = load().scan(path.join(work, 'full.json'));
const sortKeys = (v) => Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v;
const strip = (r) => JSON.stringify(sortKeys({ t: r.todayUsage, m: r.monthUsage, d: r.last14, s: r.sessions.map((s) => [s.id, s.title, s.tokens, s.userMessages]).sort() }));
check('incremental == full scan', strip(r2) === strip(full), `\n inc  ${strip(r2)}\n full ${strip(full)}`);
check('synthetic entries ignored', r2.todayUsage.total.output === 140 + 7 + 30 + 11, JSON.stringify(r2.todayUsage.total));
check('per model split', r2.todayUsage.byModel.opus.output === 130 && r2.todayUsage.byModel.haiku.output === 11 && r2.todayUsage.byModel.sonnet.output === 47, JSON.stringify(r2.todayUsage.byModel));
check('14 days, today last', r2.last14.length === 14 && r2.last14[13].day === r2.today, JSON.stringify(r2.last14.slice(-2)));

// A record that shrinks (rewritten) is read again from the start.
fs.writeFileSync(c, [user('Write tests', 5), asst('m21', 'claude-haiku-5-5', U(1, 2, 0, 0), 3)].join('\n') + '\n');
process.env.MINI_PLAYER_USAGE_CACHE = path.join(work, 'cache_inc.json');
const r3 = load().scan(inc);
check('rewritten record re-read', r3.todayUsage.byModel.haiku.output === 2, JSON.stringify(r3.todayUsage.byModel));
fs.unlinkSync(c);
const r4 = load().scan(inc);
check('deleted record dropped', !r4.todayUsage.byModel.haiku && r4.sessions.length === 2, JSON.stringify(r4.todayUsage.byModel));

// The day report.
const rep = load().report(undefined, work);
const html = fs.readFileSync(rep.file, 'utf8');
check('report written', rep.sessions === 2 && /Your day with Claude/.test(html) && /Build the login page/.test(html), JSON.stringify(rep));
check('report escapes html', !/<system-reminder>/.test(html), 'raw tag found');

fs.rmSync(work, { recursive: true, force: true });
console.log(`usage scan: ${checks} checks, ${fails} failed`);
process.exit(fails ? 1 : 0);
