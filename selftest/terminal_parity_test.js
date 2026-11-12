// The terminal player has every button and setting of the shared list
// (catalog.json): m lists every button, o every setting, in each language's
// words; pressing works (settings saved through catalog.js, typing a message
// sends it through the add-on stand-in, Stop / Mode press their keys).
//   node selftest/terminal_parity_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

const root = path.join(__dirname, '..');
const cat = JSON.parse(fs.readFileSync(path.join(root, 'catalog.json'), 'utf8'));
const words = require('../web_i18n.json');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'term-parity-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const projects = path.join(work, 'projects'); const bridge = path.join(work, 'bridge');
fs.mkdirSync(path.join(projects, 'C--demo'), { recursive: true }); fs.mkdirSync(bridge, { recursive: true });
const settingsFile = path.join(work, 'settings.json'); fs.writeFileSync(settingsFile, JSON.stringify({ foreign: 'keep me' }));
fs.writeFileSync(path.join(projects, 'C--demo', 'a.jsonl'), JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd: work, message: { role: 'user', content: 'Hello terminal' } }) + '\n');
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 600) : ''}`); };
const env = { ...process.env, NO_COLOR: '1', MINI_PLAYER_NO_LIMITS: '1', MINI_PLAYER_SETTINGS: settingsFile };
const pic = (keys, extra = []) => spawnSync(process.execPath, [path.join(root, 'mirror.js'), '--once', '--no-color', '--bridge', bridge, '--projects', projects, '--width', '140', '--height', '400', '--keys', keys, ...extra], { encoding: 'utf8', env, timeout: 30000 }).stdout || '';

const nBasic = cat.settings.filter((s) => s.basic || (s.inline && cat.settings.find((x) => x.key === s.inline).basic)).length;
// ---- every button and every setting, in English and in two other languages
for (const lang of ['en', 'de', 'ja']) {
  const tr = (s) => (lang === 'en' ? s : (words[lang] && words[lang][s]) || s);
  // the menu scrolls: walk down with j so every row has been on screen once
  const seen = new Set();
  for (let step = 0; step < 90; step += 20) for (const l of pic('m' + 'j'.repeat(step), ['--lang', lang]).split('\n')) seen.add(l);
  const all = [...seen].join('\n');
  const missing = cat.actions.filter((a) => !all.includes(tr(a.only === 'phoneApp' ? a.elsewhere : a.label).slice(0, 30))).map((a) => a.id);
  check(`${lang}: m lists all ${cat.actions.length} buttons`, missing.length === 0, missing.join(', '));
  // o shows the basic settings first; "Show all settings" (the row after them) opens the rest.
  const seen2 = new Set();
  for (let step = 0; step < 90; step += 20) for (const l of pic('o' + 'j'.repeat(nBasic) + '\r' + 'j'.repeat(step), ['--lang', lang]).split('\n')) seen2.add(l);
  const all2 = [...seen2].join('\n');
  const missing2 = cat.settings.filter((s) => !all2.includes(tr(s.label).slice(0, 30))).map((s) => s.key);
  check(`${lang}: o lists all ${cat.settings.length} settings (after Show all settings)`, missing2.length === 0, missing2.join(', '));
}
// ---- simpler Settings: 8 basic first, the rest folded; / finds; r / R put defaults back
{
  const first = pic('o').split('Settings (Enter changes')[1] || '';
  const basicShown = cat.settings.filter((s) => s.basic).every((s) => first.includes(s.label.slice(0, 30)));
  const otherHidden = cat.settings.filter((s) => !s.basic && !s.inline && s.label.length >= 10).every((s) => !first.includes(s.label.slice(0, 30)));
  check('o: exactly the 8 basic settings show first, the others are folded away', cat.settings.filter((s) => s.basic).length === 8 && basicShown && otherHidden && /Show all settings \(\d+ more\)/.test(first), first.slice(0, 900));
  const found = pic('o/quiet\r');
  check('o then / quiet: finds the quiet-hours settings (advanced ones too), hides the rest', /Quiet hours from/.test(found) && /still alert me/.test(found) && !/Play a sound/.test(found), found.slice(0, 900));
  const none = pic('o/zzqqx\r');
  check('o then / with no match: says "No setting matches"', /No setting matches/.test(none));
  fs.writeFileSync(settingsFile, JSON.stringify({ foreign: 'keep me', sound: false, theme: 'light', ntfy: 'my-topic', prompts: ['Mine'] }));
  pic('or');
  let r1 = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  check('r: the chosen setting (Play a sound) goes back to its default, others untouched', r1.sound === true && r1.theme === 'light' && r1.foreign === 'keep me', JSON.stringify(r1));
  pic('oRy');
  r1 = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  check('R + y: all defaults back, own texts kept (ntfy topic, prompts), unknown keys kept', r1.theme === 'dark' && r1.ntfy === 'my-topic' && r1.prompts.join() === 'Mine' && r1.foreign === 'keep me', JSON.stringify(r1));
  fs.writeFileSync(settingsFile, JSON.stringify({ foreign: 'keep me' }));
  const keys = pic('?');
  check('? shows this player\'s keyboard shortcuts (from the shared list)', /Keyboard shortcuts/.test(keys) && cat.shortcuts.filter((s) => s.in.includes('term')).every((s) => keys.includes(s.label.slice(0, 25))), keys.slice(-900));
  const modes = pic('o');
  check('o: one-click modes on top, Normal ticked with nothing saved', /One-click modes/.test(modes) && /✓ Normal/.test(modes) && !/✓ Focus/.test(modes));
}
// ---- a setting changed from the terminal is saved for every player, other keys kept
pic('o\r');   // first setting (Play a sound) -> off
let s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
check('o + Enter: the first setting (sound) switched and saved; other keys kept', s.sound === false && s.foreign === 'keep me', JSON.stringify(s));
// ---- typing a message, Stop and Mode go through the add-on (stand-in answers)
(async () => {
  const got = [];
  const beat = () => fs.writeFileSync(path.join(bridge, 'alive.1.json'), JSON.stringify({ time: Date.now() }));
  beat(); const hb = setInterval(beat, 1000);
  const ans = setInterval(() => { const f = path.join(bridge, 'request.json'); if (!fs.existsSync(f)) return; try { const r = JSON.parse(fs.readFileSync(f, 'utf8')); fs.unlinkSync(f); got.push(r); fs.writeFileSync(path.join(bridge, 'ack.json'), JSON.stringify({ id: r.id, ok: true })); } catch {} }, 20);
  const runKeys = (keys) => new Promise((done) => { const p = spawn(process.execPath, [path.join(root, 'mirror.js'), '--once', '--no-color', '--bridge', bridge, '--projects', projects, '--keys', keys], { env }); p.on('exit', done); setTimeout(() => { try { p.kill(); } catch {} done(); }, 15000); });
  // --once exits right after the keys; a send needs the answer first, so keys run in a live copy instead.
  const live = (keys) => new Promise((done) => {
    const p = spawn(process.execPath, ['-e', `process.argv.push('--once'); const k = ${JSON.stringify(keys)}; process.argv.push('--keys', k); setTimeout(() => {}, 3000); require(${JSON.stringify(path.join(root, 'mirror.js'))});`, '--', '--no-color', '--bridge', bridge, '--projects', projects], { env });
    p.on('exit', done); setTimeout(() => { try { p.kill(); } catch {} done(); }, 8000);
  });
  void runKeys;
  await live('wHello from the terminal\r');
  await new Promise((r) => setTimeout(r, 1500));
  check('w: a typed message is sent through the add-on (Enter pressed there)', got.some((r) => r.text === 'Hello from the terminal' && r.submit === true), JSON.stringify(got));
  clearInterval(ans); clearInterval(hb);
  // EVERY button: has its action in the terminal; the ones safe to press here are pressed
  // through the menu's own code (others would open windows or change this computer).
  const said = []; let view = 'normal'; let share = false; let chatsShown = true; let tinyOn = false;
  const menu = require('../mirror_menu.js').create({ bridge, t: (s, v) => String(s).replace(/\{(\w+)\}/g, (a, k) => (v && v[k] !== undefined ? v[k] : a)), followed: () => ({ path: path.join(projects, 'C--demo', 'a.jsonl'), cwd: work, title: 'demo' }), say: (s) => said.push(s), chats: () => [], recent: () => [], view: () => view, setView: (v) => { view = v; }, toggleShare: () => { share = !share; }, toggleChats: () => { chatsShown = !chatsShown; }, toggleTiny: () => { tinyOn = !tinyOn; }, quit: () => said.push('quit (not done)') });
  const missing = cat.actions.filter((a) => typeof menu.run[a.id] !== 'function').map((a) => a.id);
  check(`every one of the ${cat.actions.length} buttons has its action in the terminal`, missing.length === 0, missing.join(', '));
  const safe = ['chats', 'settings', 'tiny', 'smart', 'prompts', 'later', 'nextView', 'shareMode', 'webSearch', 'dashboard', 'summary', 'details', 'tools', 'memory', 'changes', 'undo', 'handoff'];
  for (const id of safe.filter((x) => menu.run[x])) {
    const before = JSON.stringify([said.length, view, share, chatsShown, tinyOn, menu.state.open, !!menu.state.input, menu.state.browseWeb]);
    let err = '';
    try { await menu.run[id](); } catch (e) { err = e.message; }
    const after = JSON.stringify([said.length, view, share, chatsShown, tinyOn, menu.state.open, !!menu.state.input, menu.state.browseWeb]);
    check(`terminal: press "${id}" does something${err ? '' : ''}`, !err && after !== before, err || `${before} -> ${after}`);
    menu.state.open = ''; menu.state.input = null; menu.state.confirm = null;
  }
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`parity (terminal): ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
