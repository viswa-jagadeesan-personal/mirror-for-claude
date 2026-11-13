// "Fix problems" (doctor.js) and "What's new" (whats_new.js), on made-up folders:
// the doctor finds a stopped chat list, a phone link that is off and a wrong topic
// name, and its fixes start the right helper hidden; What's new shows once per
// version and never on a first start.
//   node selftest/help_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'help-'));
require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(detail).slice(0, 500) : ''}`); };

// ---- What's new
const W = require('../whats_new.js');
const info = W.read();
check('whats_new.json: a version and 1 to 3 lines, all translated', info && /^\d+\.\d+\.\d+$/.test(info.version) && info.lines.length >= 1 && info.lines.length <= 3 && info.lines.every((l) => Object.values(require('../web_i18n.json')).every((lang) => lang[l])), JSON.stringify(info));
check('the version is the package version', info.version === require('../package.json').version);
check('pick: first start (nothing seen) shows nothing; same version nothing; older version shows the lines', W.pick(info, '') === null && W.pick(info, info.version) === null && W.pick(info, '0.0.1').lines.length === info.lines.length);
const b1 = path.join(work, 'bridge1');
check('due: first start only remembers the version', W.due(b1) === null && fs.readFileSync(W.seenFile(b1), 'utf8') === info.version);
fs.writeFileSync(W.seenFile(b1), '0.9.0');
const d = W.due(b1);
check('due: after an update shows once, then not again', d && d.version === info.version && W.due(b1) === null);

// ---- Fix problems
const bridge = path.join(work, 'bridge'); fs.mkdirSync(bridge);
const settingsFile = path.join(work, 'settings.json');
const env = { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: settingsFile, MINI_PLAYER_NO_LIMITS: '1' };
const doc = (...a) => spawnSync(process.execPath, [path.join(root, 'doctor.js'), ...a], { encoding: 'utf8', env, timeout: 120000 });
// A player is open (fresh heartbeat) but the chat list helper is not; the phone link is on but not running; a topic with a space.
fs.writeFileSync(path.join(bridge, 'player_alive.txt'), 'x');
fs.writeFileSync(settingsFile, JSON.stringify({ lan: true, ntfy: 'has space' }));
let r = doc('--json');
const list = JSON.parse(r.stdout);
const by = (id) => list.find((x) => x.id === id) || {};
check('doctor: every check has plain words (what + why)', list.length >= 8 && list.every((x) => x.what && x.why && (typeof x.ok === 'boolean' || x.ok === 'warn')), r.stdout.slice(0, 300));
check('doctor: chat list stopped (player open, no helper) -> a fix "Start it again"', by('scanner').ok === false && /Start it again/.test(by('scanner').fix.label));
check('doctor: phone link on but not running -> a fix', by('phone').ok === false && /phone link/.test(by('phone').fix.label));
check('doctor: wrong topic name -> says which letters work', by('ntfy').ok === false && /letters, digits/.test(by('ntfy').why));
check('doctor: something wrong -> exit code 1 (the Tool shows it as a problem)', r.status === 1);
r = doc();
check('doctor: text version says how many things to fix, with a ✗ line for each', /things? to fix:/.test(r.stdout) && (r.stdout.match(/✗/g) || []).length >= 3, r.stdout);
// Healthy: no player open, phone link off, no topic -> those three are fine.
fs.writeFileSync(settingsFile, '{}'); fs.unlinkSync(path.join(bridge, 'player_alive.txt'));
const ok2 = JSON.parse(doc('--json').stdout);
check('doctor: no player open -> chat list is fine; phone and topic checks only when used', ok2.find((x) => x.id === 'scanner').ok && !ok2.some((x) => x.id === 'phone' || x.id === 'ntfy'));
// The catalog Tools run it (every player shows Tools output).
const C = require('../catalog.js');
check('catalog: "Fix problems" in the Smart menu runs the doctorFix tool; both tools listed', C.catalog.actions.some((a) => a.id === 'fixProblems' && a.tool === 'doctorFix') && C.tools.has('doctor') && C.tools.has('doctorFix'));

// ---- timeline rules (timeline.js; timeline.ps1 has the same)
const TL = require('../timeline.js');
const items = [{ kind: 'user', text: 'fix it', time: '2026-11-12T10:00:00Z' }, { kind: 'thought' }, { kind: 'tool', name: 'Read' }, { kind: 'tool', name: 'Edit' }, { kind: 'tool', name: 'Bash', failed: true }, { kind: 'claude', text: 'tried' }, { kind: 'claude', text: 'done' }, { kind: 'thought' }, { kind: 'user', text: 'thanks', time: '2026-11-12T10:05:00Z' }, { kind: 'claude', text: 'ok' }];
const mk = TL.marks(items);
check('timeline: marks for your messages, edits, failed steps and only the last answer before your next message', JSON.stringify(mk.map((x) => x.index + x.kind)) === JSON.stringify(['0ask', '3edit', '4fail', '6done', '8ask', '9done']), JSON.stringify(mk));
check('timeline: [ and ] step from mark to mark; nearest mark at or before a place', TL.step(mk, 4, 1).index === 6 && TL.step(mk, 4, -1).index === 3 && TL.step(mk, 9, 1) === null && TL.nearest(mk, 5).kind === 'fail');
const snaps = [{ id: 'a', time: '2026-11-12T09:58:00Z' }, { id: 'b', time: '2026-11-12T10:00:03Z' }, { id: 'c', time: '2026-11-12T10:05:40Z' }];
check('timeline: the snapshot of a message is the closest within a minute, else none', TL.snapshotAt(snaps, items[0].time).id === 'b' && TL.snapshotAt(snaps, items[8].time).id === 'c' && TL.snapshotAt(snaps, '2026-11-12T12:00:00Z') === null);

// ---- the session story (smart.js storyOf / storyMarkdown)
{
  const rec = path.join(work, 'story.jsonl'); const at = (m) => new Date(Date.parse('2026-11-12T10:00:00Z') + m * 60000).toISOString();
  const L = (o) => JSON.stringify(o);
  fs.writeFileSync(rec, [
    L({ type: 'user', timestamp: at(0), cwd: work, message: { role: 'user', content: 'Make the login page blue' } }),
    L({ type: 'assistant', timestamp: at(1), message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: path.join(work, 'login.css'), old_string: 'red', new_string: 'blue' } }] } }),
    L({ type: 'user', timestamp: at(2), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } }),
    L({ type: 'assistant', timestamp: at(3), message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'The login page is blue now.' }] } }),
  ].join('\n') + '\n');
  const smart = require('../smart.js');
  const st = smart.storyOf(rec); const md = smart.storyMarkdown(st);
  check('story: one task with what was asked, the file changed and how it ended', st.items.length === 1 && /Make the login page blue/.test(md) && /login\.css/.test(md) && /The login page is blue now/.test(md), md);
  const f = smart.exportChat(rec, 'md', path.join(work, 'out'));
  check('story export: the plain chat export still works next to it (Markdown)', fs.existsSync(f));
}

// ---- Phase 7: explained words and Simple English
{
  const words = require('../web_i18n.json');
  const g = require('../glossary.json').words;
  const untranslated = Object.values(g).filter((v) => Object.keys(words).some((l) => !words[l][v]));
  check(`glossary: ${Object.keys(g).length} words, each meaning in all 8 languages`, Object.keys(g).length >= 30 && untranslated.length === 0, untranslated.slice(0, 3).join(' | '));
  const simple = require('../simple_en.json').words;
  const known = new Set([...Object.keys(words.es), ...require('../catalog.json').settings.map((s) => s.label), ...require('../catalog.json').actions.map((a) => a.label)]);
  const unknown = Object.keys(simple).filter((k) => !known.has(k));
  const techy = Object.values(simple).filter((v) => /\b(compact|slash|tokens?|git|commit|raw|tool names)\b/i.test(v));
  check('Simple English: every entry replaces a real label, in words without technical terms', unknown.length === 0 && techy.length === 0, [...unknown, ...techy].join(' | '));
  const C2 = require('../catalog.js');
  check('catalog: colour-blind theme, readable letters, Simple English, translate and explain buttons', C2.byKey.get('theme').choices.some((c) => c.v === 'colorblind') && C2.byKey.has('readableFont') && C2.byKey.has('simpleEnglish') && ['translateReply', 'glossary'].every((id) => C2.catalog.actions.some((a) => a.id === id)));
}

// ---- Phase 9: your own chat names, colours, notes, pins; per-project alerts
{
  const N = require('../chat_names.js'); const nb = path.join(work, 'namebridge');
  const chats = [{ path: 'C:\\p\\a.jsonl', title: 'long title a', project: 'a' }, { path: 'C:\\p\\b.jsonl', title: 'long title b', project: 'b' }];
  check('names: a bad colour or a too long name is refused in plain words', !N.set(nb, chats[1].path, { color: 'pink' }).ok && /too long/.test(N.set(nb, chats[1].path, { name: 'x'.repeat(61) }).error));
  N.set(nb, 'c:/p/b.jsonl', { name: 'Login fix', color: 'blue', note: 'waiting on the client', pinned: true });
  const out = N.apply(chats, nb);
  check('names: the chat gets its own name, colour, note, and pinned comes first (path case and slashes do not matter)', out[0].title === 'Login fix' && out[0].autoTitle === 'long title b' && out[0].colorHex === '#3794FF' && out[0].note === 'waiting on the client' && out[0].pinned && out[1].title === 'long title a', JSON.stringify(out[0]));
  N.set(nb, chats[1].path, { name: '', color: '', note: '', pinned: false });
  check('names: emptied -> the chat is back to its own title', N.apply(chats, nb)[1].title === 'long title b' && !Object.keys(N.all(nb)).length);
}
(async () => {
  const n = require('../notify.js');
  const r1 = await n.notify('approval', 't', 'x', { config: { notifyOn: ['approval'], alertProjects: ['shop'] }, project: 'blog' });
  const r2 = await n.notify('approval', 't', 'x', { config: { notifyOn: ['approval'], alertProjects: ['Shop'] }, project: 'shop' });
  check('per-project alerts: a project not on the list sends nothing; one on it goes ahead (case-blind)', r1.skipped && r1.project && !r2.skipped);
})();

// ---- the terminal's undo line (instead of a y/n question)
(async () => {
  const said = [];
  const menu = require('../mirror_menu.js').create({ bridge: path.join(work, 'bridge3'), t: (s) => s, followed: () => null, say: (s) => said.push(s), chats: () => [], recent: () => [], view: () => 'normal', setView() {}, toggleShare() {}, toggleChats() {}, toggleTiny() {}, quit() {} });
  let ran = 0;
  menu.undoLine('Putting back a.txt', () => { ran++; }, 1);
  const shown = menu.draw(100, 30, (c, s) => s, { approval: '', blue: '', text: '', dim: '', dimmer: '' }, (s) => s, (s) => s).join('\n');
  check('terminal: the undo line shows the step, the seconds left and "u: undo"', /Putting back a\.txt  \(1 s\)   u: undo/.test(shown), shown);
  await new Promise((r) => setTimeout(r, 1300));
  check('terminal: after the time the step runs (once)', ran === 1);
  menu.undoLine('Putting back b.txt', () => { ran++; }, 1);
  menu.key('u');
  await new Promise((r) => setTimeout(r, 1300));
  check('terminal: u in time -> not done, and says so', ran === 1 && said.includes('Not done.'), JSON.stringify(said));
  menu.undoLine('first', () => { ran++; }, 5); menu.undoLine('second', () => { ran += 10; }, 1);
  check('terminal: a second undo line first runs the waiting one', ran === 2);
  await new Promise((r) => setTimeout(r, 1300));
  check('terminal: ... and then its own', ran === 12);

  // ---- away / waiting -> the phone (permission_hook.js), with a stand-in ntfy server
  const http = require('http');
  const posts = [];
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { posts.push({ url: q.url, title: q.headers.title || '', body: b }); s.end('{}'); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const ntfy = `http://127.0.0.1:${srv.address().port}`;
  const hb = path.join(work, 'hookbridge'); fs.mkdirSync(hb);
  const hs = path.join(work, 'hooksettings.json');
  const runHook = (extra) => new Promise((done) => {
    const p = require('child_process').spawn(process.execPath, [path.join(root, 'permission_hook.js')], { env: { ...process.env, MINI_PLAYER_BRIDGE: hb, MINI_PLAYER_SETTINGS: hs, MIRROR_NTFY_URL: ntfy, MINI_PLAYER_WAIT_MS: '5000', ...extra }, windowsHide: true });
    p.on('exit', done); p.stdin.end(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npm test' }, session_id: 's', cwd: work }));
  });
  const beat = setInterval(() => fs.writeFileSync(path.join(hb, 'player_alive.txt'), 'x'), 500);
  fs.writeFileSync(path.join(hb, 'player_alive.txt'), 'x');
  fs.writeFileSync(hs, JSON.stringify({ ntfy: 'mytopic', phoneAnswers: false }));
  fs.writeFileSync(path.join(hb, 'idle.json'), JSON.stringify({ idle: 300, locked: false, time: new Date().toISOString() }));
  await runHook({});
  check('away from the computer (no input 5 min): a waiting OK goes to the phone at once', posts.some((x) => x.url === '/mytopic' && /waiting for your OK/.test(x.title) && /away from the computer/.test(x.body)), JSON.stringify(posts));
  posts.length = 0;
  fs.writeFileSync(path.join(hb, 'idle.json'), JSON.stringify({ idle: 1, locked: false, time: new Date().toISOString() }));
  await runHook({ MINI_PLAYER_RING_AFTER_MS: '1500' });
  check('at the computer: the phone rings only after the wait (2 minutes; shortened here)', posts.some((x) => /has waited 2 minutes/.test(x.body)), JSON.stringify(posts));
  posts.length = 0;
  fs.writeFileSync(hs, JSON.stringify({ ntfy: 'mytopic', phoneAnswers: false, ringAfterWait: false, awayToPhone: false }));
  await runHook({ MINI_PLAYER_RING_AFTER_MS: '1500' });
  check('both switched off: nothing goes to the phone', posts.length === 0, JSON.stringify(posts));
  // Learns from you: the same safe step allowed 5 times -> the words suggest Always allow.
  fs.writeFileSync(path.join(hb, 'allow_counts.json'), JSON.stringify({ 'Bash: npm test': 5 }));
  fs.writeFileSync(hs, JSON.stringify({}));
  const seenReq = new Promise((done) => { const h = setInterval(() => { try { const r = JSON.parse(fs.readFileSync(path.join(hb, 'permission.json'), 'utf8')); clearInterval(h); fs.writeFileSync(path.join(hb, 'permission_answer.json'), JSON.stringify({ id: r.id, action: 'allow' })); done(r); } catch {} }, 50); });
  const hookDone = new Promise((done) => {
    const p = require('child_process').spawn(process.execPath, [path.join(root, 'permission_hook.js')], { env: { ...process.env, MINI_PLAYER_BRIDGE: hb, MINI_PLAYER_SETTINGS: hs, MIRROR_NTFY_URL: ntfy, MINI_PLAYER_WAIT_MS: '8000' }, windowsHide: true });
    p.on('exit', done); p.stdin.end(JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'npm test' }, session_id: 's', cwd: work, permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: 'npm test' }], behavior: 'allow', destination: 'localSettings' }] }));
  });
  const req = await seenReq; await hookDone;
  check('learns from you: allowed 5 times before -> "Always allow it?" in the words, and the count goes up', /You allowed this 5 times\. Always allow it\?/.test(req.words) && JSON.parse(fs.readFileSync(path.join(hb, 'allow_counts.json'), 'utf8'))['Bash: npm test'] === 6, req.words);
  clearInterval(beat); srv.close();

  // ---- what was hard to find (friction.js) and the terminal's message history
  const fb = path.join(work, 'fricbridge');
  process.env.MINI_PLAYER_SETTINGS = path.join(work, 'fricsettings.json'); fs.writeFileSync(process.env.MINI_PLAYER_SETTINGS, '{}');
  const F = require('../friction.js');
  F.note(fb, 'noMatch', 'dark mod', 'browser'); F.note(fb, 'noMatch', 'Dark mod', 'windows'); F.note(fb, 'undo', 'Putting back a.txt'); F.note(fb, 'nonsense', 'x');
  const sum = F.summary(fb);
  check('friction: searches with no result counted (case-blind), Undo counted, unknown kinds ignored', sum.rows === 3 && /"dark mod"  \(2 times\)/.test(sum.text) && /Undo pressed in time: 1/.test(sum.text), sum.text);
  fs.writeFileSync(process.env.MINI_PLAYER_SETTINGS, JSON.stringify({ frictionLog: false }));
  check('friction: turned off -> nothing is noted', F.note(fb, 'noMatch', 'x') === false && F.summary(fb).rows === 3);
  const tb = path.join(work, 'termhist'); fs.mkdirSync(tb);
  const said2 = [];
  const m2 = require('../mirror_menu.js').create({ bridge: tb, t: (s) => s, followed: () => null, say: (s) => said2.push(s), chats: () => [], recent: () => [], view: () => 'normal', setView() {}, toggleShare() {}, toggleChats() {}, toggleTiny() {}, quit() {} });
  fs.writeFileSync(path.join(tb, 'sent_history.json'), JSON.stringify(['first', 'second']));
  m2.run.send(); m2.key('d'); m2.key('\x1b[A');
  const up1 = m2.state.input.text; m2.key('\x1b[A'); const up2 = m2.state.input.text; m2.key('\x1b[B'); m2.key('\x1b[B');
  // Phase 8 in the terminal: the write line says where it goes; library and quick replies.
  const m3 = require('../mirror_menu.js').create({ bridge: tb, t: (s) => s, followed: () => ({ project: 'shop-site', title: 'x' }), say: (s) => said2.push(s), chats: () => [], recent: () => [], view: () => 'normal', setView() {}, toggleShare() {}, toggleChats() {}, toggleTiny() {}, quit() {} });
  m3.run.send();
  check('terminal: the write line says "Sending to: <project>"', /Sending to: shop-site/.test(m3.state.input.label), m3.state.input.label);
  m3.state.input = null; m3.run.library(); m3.key('\r');
  check('terminal: the prompt library puts the first message in the write line (blank left to fill)', m3.state.input && /^Fix the bug in \./.test(m3.state.input.text), m3.state.input && m3.state.input.text);
  m3.state.input = null;
  fs.writeFileSync(process.env.MINI_PLAYER_SETTINGS, JSON.stringify({ quickReplies: ['Yes, continue', 'Explain more'] }));
  m3.run.quickReplies();
  check('terminal: quick replies open as a list from the settings', m3.state.open === 'quick' && m3.state.quick.join() === 'Yes, continue,Explain more');
  m3.state.open = '';
  check('terminal history: Up brings back what was sent (newest first), Down returns to the draft', up1 === 'second' && up2 === 'first' && m2.state.input.text === 'd', `${up1}/${up2}/${m2.state.input.text}`);
  console.log(`help: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
