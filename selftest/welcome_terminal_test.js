// The terminal player's welcome tour and sample chat (mirror_welcome.js,
// sample/sample_chat.jsonl): drawn pictures after pressing keys, on made-up
// folders. Widths 40 to 120, languages, quiet mode for tests.
//   node selftest/welcome_terminal_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const lang = require('../lang.js');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'welcome-term-'));
require('./cleanup.js')(work);
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(projects, { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
let n = 0; let bad = 0;
const check = (name, ok, detail) => { n++; if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '   -> ' + String(detail).slice(0, 400)}`); return ok; };
const env = { ...process.env, NO_COLOR: '1', MINI_PLAYER_NO_LIMITS: '1', MIRROR_NET_ASSUME: 'on', MINI_PLAYER_SETTINGS: path.join(work, 'settings.json') };
delete env.MIRROR_TEST_QUIET;
const draw = (keys, extra = [], e = env) => {
  const r = spawnSync(process.execPath, [path.join(root, 'mirror.js'), '--once', '--tour', '--no-color', '--width', String(extra.w || 70), '--height', '32', '--projects', projects, '--bridge', bridge, '--keys', keys, ...(extra.args || [])], { encoding: 'utf8', env: e, timeout: 30000 });
  return r.stdout + r.stderr;
};
const forget = () => { try { fs.unlinkSync(path.join(bridge, 'welcome.json')); } catch {} };

// ---- the tour
let out = draw('');
check('tour: shows on the first start', /Welcome to Mirror for Claude/.test(out) && /▶\|◁/.test(out), out);
check('tour: says what keys do (Enter Next, Esc Skip)', /Enter Next/.test(out) && /Esc Skip/.test(out), out);
check('tour: 5 dots, the first lit', /● ○ ○ ○ ○/.test(out), out);
forget(); out = draw('\\r');
check('tour: Enter goes to "Answer from here"', /Answer from here/.test(out) && /○ ● ○ ○ ○/.test(out), out);
forget(); out = draw('\\r\\r\\rs');
check('tour basics: s turns the sound off and says so', /Sound: Off/.test(out), out);
forget(); out = draw('\\r\\r\\r\\r');
check('tour: last card is "Try it" with a pretend request and question', /Try it/.test(out) && /npm test/.test(out) && /Which colour/.test(out) && /Enter Start/.test(out) && /Esc Close/.test(out), out);
forget(); out = draw('\\r\\r\\r\\ra');
check('tour try: a = Allowed, in plain words', /✓ Allowed\./.test(out), out);
forget(); out = draw('\\r\\r\\r\\r2');
check('tour try: a choice = Answered', /✓ Answered\./.test(out), out);
const before = fs.readdirSync(bridge).filter((f) => !/welcome\.json|player_alive/.test(f));
check('tour try: nothing sent to Claude (no request or answer file)', !before.some((f) => /request|answer|permission/.test(f)), before.join());
forget(); out = draw('\\r\\r\\r\\r\\r\\r\\r\\rqq');
check('tour: q inside the tour closes the tour, not the player', /Sample chat/.test(out), out);
forget(); out = draw('\\r\\b');
check('tour: b goes back', /Welcome to Mirror for Claude/.test(out), out);
forget(); draw('\\e');
check('tour: remembered once closed (welcome.json terminal=true)', JSON.parse(fs.readFileSync(path.join(bridge, 'welcome.json'), 'utf8')).terminal === true);
out = draw('');
check('tour: not shown again after that', !/Welcome to Mirror for Claude/.test(out), out);
// New users only (2026-11-13): seen in another player counts too.
for (const [who, note] of [['windows', 'the Windows window'], ['web', 'the browser / phone']]) {
  fs.writeFileSync(path.join(bridge, 'welcome.json'), JSON.stringify({ [who]: true }));
  out = draw('');
  check(`tour: seen only in ${note}: not shown in the terminal`, !/Welcome to Mirror for Claude/.test(out), out.slice(0, 200));
}
out = draw('W');
check('tour: W shows it again', /Welcome to Mirror for Claude/.test(out), out);

// ---- sample chat
out = draw('');
check('sample: labelled, with the explanation', /Sample chat/.test(out) && /This is how Claude's work shows here/.test(out), out);
check('sample: the made-up chat is drawn (user line, steps, reply)', /Fix the login bug/.test(out) && /Reading app\.js/.test(out) && /Running: Run the tests/.test(out) && /All 12 tests pass/.test(out), out);
check('sample: no markdown stars in the terminal', !/\*\*/.test(out), out);
for (const w of [40, 60, 120]) {
  const pic = draw('', { w });
  const wide = pic.split('\n').filter((l) => lang.cols(l) > w);
  check(`sample ${w} columns: no line wider than the terminal`, wide.length === 0, wide.join(' | '));
}
const quiet = draw('', {}, { ...env, MIRROR_TEST_QUIET: '1' });
check('quiet (tests): no sample chat', !/Sample chat/.test(quiet), quiet);
// Sending to the sample is refused (mirror_menu's guard).
const menuSrc = fs.readFileSync(path.join(root, 'mirror_menu.js'), 'utf8');
check('sample: writing to it is refused with a reason', /chat && chat\.sample\) \{ say\(t\('This is a sample chat\./.test(menuSrc));

// ---- languages
out = draw('', { args: ['--lang', 'de'] });
check('German: sample chat named in German', /Beispiel-Chat/.test(out), out);
forget();
out = draw('', { args: ['--lang', 'ja'] });
check('Japanese: tour in Japanese', /Mirror for Claude へようこそ/.test(out), out);
forget();
const ar = draw('\\r\\r\\r\\r', { w: 50, args: ['--lang', 'ar'] });
check('Arabic, 50 columns: try card fits', ar.split('\n').every((l) => lang.cols(l) <= 50) && /جرّبه/.test(ar), ar);

// ---- a real chat: the sample goes away
fs.mkdirSync(path.join(projects, 'C--real'), { recursive: true });
fs.writeFileSync(path.join(projects, 'C--real', 'one.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: work, entrypoint: 'cli', message: { role: 'user', content: 'A real question' } }) + '\n');
out = draw('\\e');
check('real chat: sample gone, the real one shown', !/Sample chat/.test(out) && /A real question/.test(out), out);

console.log(`\nwelcome (terminal): ${n} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
