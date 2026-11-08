// The shared list of settings and buttons (catalog.json / catalog.js): every
// entry is well formed, every value kind is checked, saving keeps all other
// keys of settings.json, a phone cannot change computer-only settings, secrets
// never leave, and the Tools list refuses anything not on it.
//   node selftest/catalog_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const file = path.join(work, 'settings.json');
process.env.MINI_PLAYER_SETTINGS = file;
const C = require('../catalog.js');
const words = require('../web_i18n.json');

let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 400) : ''}`); };

// ---- the list itself
const kinds = new Set(['bool', 'flag', 'choice', 'language', 'multi', 'text', 'time', 'percent', 'number', 'fraction', 'lines']);
const groups = new Set(C.catalog.groups.map((g) => g.id));
const keys = new Set(); const wins = new Set();
for (const s of C.catalog.settings) {
  const okShape = s.key && s.win && s.label && groups.has(s.group) && kinds.has(s.type) && (s.scope === 'shared' || s.scope === 'device') && !keys.has(s.key) && !wins.has(s.win);
  check(`setting ${s.key}: well formed (kind, group, scope, unique names)`, okShape, JSON.stringify(s));
  keys.add(s.key); wins.add(s.win);
  check(`setting ${s.key}: its default passes its own check`, !C.check(s.key, s.default).error, C.check(s.key, s.default).error);
}
const ids = new Set();
for (const a of C.catalog.actions) {
  check(`button ${a.id}: well formed and unique`, a.id && a.label && ['top', 'message', 'step', 'smart', 'tools'].includes(a.place) && !ids.has(a.id), JSON.stringify(a));
  ids.add(a.id);
}
// Every label has all 8 translations (the window, the page and the terminal show them).
const langs = Object.keys(words);
const labels = [...C.catalog.groups.map((g) => g.label), ...C.catalog.settings.flatMap((s) => [s.label, s.help, ...(s.choices || []).map((c) => c.label)]), ...C.catalog.actions.flatMap((a) => [a.label, a.elsewhere])].filter(Boolean);
const missing = [];
for (const l of new Set(labels)) for (const lang of langs) if (!words[lang][l]) missing.push(`${lang}: ${l}`);
check(`every label translated in all ${langs.length} languages`, missing.length === 0, `${missing.length} missing, e.g. ${missing.slice(0, 6).join(' | ')}`);

// ---- value checks
const good = [['sound', false], ['capAction', true], ['capAction', 'ask'], ['theme', 'system'], ['textScale', 0.9], ['textScale', '1.15'], ['notifyOn', ['done', 'failed']], ['ntfy', 'my_topic-1'], ['quietFrom', '22:00'], ['quietTo', ''], ['capWeekly', '80%'], ['stuckMinutes', 10], ['blockBudgetUsd', '$12.5'], ['contextWarn', 85], ['contextWarn', 0.9], ['prompts', 'a\nb\n\n c '], ['extraProjects', ['D:/x']], ['remotePort', 8443], ['remoteHostname', 'claude.example.com'], ['language', 'ja']];
for (const [k, v] of good) check(`accepts ${k} = ${JSON.stringify(v)}`, !C.check(k, v).error, C.check(k, v).error);
const bad = [['sound', 'yes'], ['theme', 'pink'], ['notifyOn', ['nope']], ['ntfy', 'has space'], ['quietFrom', '25:00'], ['capWeekly', 150], ['stuckMinutes', 0], ['stuckMinutes', 2.5], ['contextWarn', 20], ['webhookUrl', 'ftp://x'], ['remotePort', 70000], ['remoteHostname', 'not a host'], ['language', 'xx'], ['nosuch', 1]];
for (const [k, v] of bad) check(`refuses ${k} = ${JSON.stringify(v)} in plain words`, !!C.check(k, v).error, JSON.stringify(C.check(k, v)));
check('kinds tidy values: flag -> word, % -> 0..1, lines trimmed, multi in list order', C.check('capAction', true).value === 'stop' && C.check('contextWarn', 85).value === 0.85 && JSON.stringify(C.check('prompts', 'a\nb\n\n c ').value) === '["a","b","c"]' && JSON.stringify(C.check('notifyOn', ['done', 'failed']).value) === '["failed","done"]');

// ---- saving keeps everything else; phones; secrets
fs.writeFileSync(file, JSON.stringify({ remote: true, foreignKey: 'keep me', webhookUrl: 'https://hooks.example.com/x', sound: true }));
let r = C.save({ sound: false, notifyOn: ['approval'] });
let saved = JSON.parse(fs.readFileSync(file, 'utf8'));
check('save writes the new values', r.ok && saved.sound === false && saved.notifyOn.join() === 'approval', JSON.stringify(r));
check('save keeps keys it does not know and others not in the patch', saved.foreignKey === 'keep me' && saved.remote === true && saved.webhookUrl === 'https://hooks.example.com/x');
r = C.save({ sound: true, theme: 'pink' });
check('one bad value: nothing is saved, the reason is given', !r.ok && /Theme/.test(r.error) && JSON.parse(fs.readFileSync(file, 'utf8')).sound === false, JSON.stringify(r));
r = C.save({ dangerGuard: false }, { local: false });
check('a phone cannot turn off the danger guard (computer only)', !r.ok && /only on the computer/.test(r.error) && JSON.parse(fs.readFileSync(file, 'utf8')).dangerGuard === undefined, JSON.stringify(r));
r = C.save({ quietFrom: '23:00' }, { local: false });
check('a phone can change ordinary shared settings', r.ok && JSON.parse(fs.readFileSync(file, 'utf8')).quietFrom === '23:00', JSON.stringify(r));
const v = C.view();
check('view: secrets only say they are set, never the value', v.webhookUrl === '\u2022\u2022\u2022\u2022 set' && !JSON.stringify(v).includes('hooks.example.com'), v.webhookUrl);
check('view: every catalog key present, defaults for unsaved ones', C.catalog.settings.every((s) => s.key in v) && v.stuckMinutes === 5);
r = C.save({ webhookUrl: v.webhookUrl, sound: true });
check('saving the masked secret back leaves the real one alone', r.ok && JSON.parse(fs.readFileSync(file, 'utf8')).webhookUrl === 'https://hooks.example.com/x', JSON.stringify(r));

// ---- tools
(async () => {
  let t = await C.tool('rm -rf /');
  check('a tool not on the list is refused', !t.ok && /Unknown/.test(t.out));
  t = await C.tool('dangerCheck', 'git push --force origin main');
  check('Check a command for danger: names the danger', t.ok && /force/i.test(t.out), t.out);
  t = await C.tool('dangerCheck', '');
  check('Check a command for danger: empty text asks for a command', !t.ok && /Type the command/.test(t.out));
  t = await C.tool('shot', 'file:///C:/Windows/win.ini');
  check('Picture of a page: only web addresses', !t.ok && /web address/.test(t.out));
  t = await C.tool('installCheck');
  check('Check the installation runs and says something', typeof t.out === 'string' && t.out.length > 20, t.out);
  check('terminal player command for each system', C.terminalCommand('win32')[1].some((x) => /mirror\.js$/.test(x)) && /Terminal/.test(C.terminalCommand('darwin')[1][1]) && C.terminalCommand('linux')[0] === 'x-terminal-emulator');
  check('Windows-only tool says so on a Mac', C.why('openWindowsPlayer', 'darwin') === 'Only on Windows' && C.why('openWindowsPlayer', 'win32') === '');
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`catalog: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
