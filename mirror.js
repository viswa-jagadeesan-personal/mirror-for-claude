#!/usr/bin/env node
// Mirror for Claude for the terminal: the same idea as the window player,
// in any terminal on Windows, Mac or Linux (plain Node, nothing to install).
// It follows Claude Code's own records (~/.claude/projects), so it works with
// Claude in a terminal, VS Code, JetBrains, Cursor or any other editor.
//
//   node mirror.js            full view: every chat, the chosen chat's steps
//   node mirror.js --tiny     one line: the most urgent signal only
//   node mirror.js --once     print one picture and stop (for tests)
//
// Keys: Up/Down pick a chat, Enter follow it, n follow the newest,
//       a allow / A always allow / d deny a step Claude asks about,
//       1-9 pick an answer to Claude's question, t tiny view, s sound on/off,
//       q quit; m every button (the same list as the window players),
//       o every setting, w write a message to Claude (mirror_menu.js).
// While it runs it counts as an open player, so the permission and question
// hooks (permission_hook.js, question_hook.js) wait for an answer here too;
// the editor still asks as usual, and whichever is answered first wins.
// The Mirror for Claude mark as text: a play triangle, the mirror, its reflection.
const LOGO = '▶|◁';
const fs = require('fs');
const path = require('path');
const os = require('os');
const scanner = require('./sessions_scan.js');
const limits = require('./limits.js');
const lang = require('./lang.js');
// "Mirror for Claude <v> is out" (update.js): U updates, x hides it until the next version.
const updates = (() => { try { return require('./update.js'); } catch { return null; } })();
const upd = { state: '', words: '', version: '', notice: null };   // state: '' | busy | done | error | cmd

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback; };
const bridge = opt('--bridge', process.env.MINI_PLAYER_BRIDGE || path.join(__dirname, 'bridge'));
const projects = opt('--projects', process.env.MINI_PLAYER_PROJECTS || path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects'));
const once = args.includes('--once');
// Internet on this computer (checked below while running; --once draws with MIRROR_NET_ASSUME=off for tests).
let netOk = process.env.MIRROR_NET_ASSUME !== 'off';
let tiny = args.includes('--tiny');
let width = Number(opt('--width', 0)) || process.stdout.columns || 80;
let height = Number(opt('--height', 0)) || process.stdout.rows || 24;
scanner.configure({ projects, bridge });
// Language: --lang xx, settings.json "language", the terminal's LANG, the system's (lang.js).
const settingsFile = process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');
let LANG = lang.choose({ arg: opt('--lang', ''), setting: (() => { try { return JSON.parse(fs.readFileSync(settingsFile, 'utf8').replace(/^\uFEFF/, '')).language; } catch { return ''; } })() });
// Simple English (Phase 7, setting simpleEnglish): plainer labels from simple_en.json when the language is English.
// The setting is read again whenever the settings file changes, so turning it on in any player
// (or with the Beginner mode) changes the words here at once, without a restart.
const translator = (l) => {
  const base = lang.translator(l); if (l !== 'en') return base;
  let simple = null; let at = -1;
  const words = () => { let m = 0; try { m = fs.statSync(require('./catalog.js').settingsFile()).mtimeMs; } catch {} if (m !== at) { at = m; try { simple = require('./catalog.js').view().simpleEnglish ? require('./simple_en.json').words : null; } catch { simple = null; } } return simple; };
  return (s, v) => { const w = words(); return base((w && w[s]) || s, v); };
};
let t = translator(LANG);

// ---------------------------------------------------------------- colours (Claude's panel, Visual Studio Dark)
const color = !args.includes('--no-color') && (once || process.stdout.isTTY) && !process.env.NO_COLOR;
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const fg = (hex, s) => (color ? `\x1b[38;2;${rgb(hex).join(';')}m${s}\x1b[39m` : s);
const bg = (hex, s) => (color ? `\x1b[48;2;${rgb(hex).join(';')}m${s}\x1b[49m` : s);
const bold = (s) => (color ? `\x1b[1m${s}\x1b[22m` : s);
const C = {
  orange: '#D97757', spin: '#DA7B67', text: '#CCCCCC', dim: '#9A9A9A', dimmer: '#777777', line: '#474747',
  approval: '#F2C14E', failed: '#F48771', working: '#E8957D', compacting: '#C9A7E8', done: '#8FD9A8', waiting: '#9CC8F0', idle: '#9A9A9A',
  green: '#74C991', red: '#C74E39', blue: '#4FA3E0',
};
// Colour-blind safe (Phase 7, theme "colorblind"): blue for done, orange for failed.
try { if (require('./catalog.js').view().theme === 'colorblind') Object.assign(C, { done: '#6CB6FF', green: '#6CB6FF', failed: '#FFB347', red: '#FF9F1C' }); } catch {}
const TAG = { approval: 'Approval', failed: 'Failed', working: 'Processing', compacting: 'Compacting', done: 'Done', waiting: 'Waiting', idle: 'Idle' };   // English keys, shown through t()
// Claude's spinner: the same twelve shapes as its panel, one every 120 ms.
const FRAMES = ['·', '✢', '*', '✶', '✻', '✽', '✽', '✻', '✶', '*', '✢', '·'];
let frame = 0;

// ---------------------------------------------------------------- text helpers
// Measured in terminal columns (wide Japanese / Chinese letters = 2, Hindi marks = 0).
const cols = lang.cols;
const cut = (s, n) => lang.cutCols(s, n);
const pad = (s, n) => { const v = cols(s); return v >= n ? s : s + ' '.repeat(n - v); };
const wrap = (text, n, maxLines) => lang.wrapCols(text, n, maxLines);
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };

// ---------------------------------------------------------------- the chosen chat's latest steps
const { recent } = require('./record_view.js');
// Plain words (plain.js, the same as the browser and the Windows window).
const plain = require('./plain.js');
const tv = (w) => (w ? t(w.key, Object.fromEntries(Object.entries(w.vars || {}).map(([k, v]) => [k, k === 'day' || k === 'part' ? t(String(v)) : String(v)]))) : '');
let expert = false; const finCache = { key: '', card: null };
const PLAIN_COLOUR = { working: '#CCCCCC', needs: '#F2C14E', failed: '#F48771', done: '#8FD9A8', waiting: '#9CC8F0' };
// View (normal / chat only / compact) and screen-share mode, as in the window players.
const savedSetting = (k, d) => { try { const v = JSON.parse(fs.readFileSync(settingsFile, 'utf8').replace(/^﻿/, ''))[k]; return v === undefined ? d : v; } catch { return d; } };
let view = savedSetting('view', 'normal'); let share = !!savedSetting('shareMode', false);
const mask = (s) => (share ? String(s).replace(/[A-Za-z]:\\[^\s"']+|\/(?:Users|home)\/[^\s"']+/g, '…').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '…@…').replace(/\b(sk|ghp|gho|xox[bp])[-_][A-Za-z0-9_-]{8,}/g, '…') : String(s));

// ---------------------------------------------------------------- state
let pastOpen = null;   // a past chat opened from Past chats, kept beside the live list while followed
let chats = []; let selected = 0; let pinned = ''; let sound = true; let folded = false;
const lastState = new Map();
let message = ''; let messageUntil = 0;
const say = (s) => { message = s; messageUntil = Date.now() + 3000; };
// Every button and setting of the shared list (mirror_menu.js): m buttons, o settings, w write,
// Ctrl+K or / find anything by typing.
const menu = require('./mirror_menu.js').create({
  bridge, t: (s, v) => t(s, v), followed: () => followed(), say, chats: () => chats, recent,
  view: () => view, setView: (v) => { view = v; try { require('./catalog.js').save({ view: v }); } catch {} },
  toggleShare: () => { share = !share; try { require('./catalog.js').save({ shareMode: share }); } catch {} say(t(share ? 'Screen-share mode on: paths, emails and keys are hidden' : 'Screen-share mode off')); },
  follow: (p) => { const c = chats.find((x) => x.path === p); if (!c) return; pinned = p; say(t('Following: {x}', { x: cut(c.title, 50) })); },
  openPast: (it) => { pastOpen = { id: require('path').basename(it.path, '.jsonl'), path: it.path, title: it.title, project: it.project, cwd: it.cwd || '', state: 'idle', tag: 'Past', activity: 'A past chat', changed: it.changed, rank: 9, past: true }; if (!chats.some((c) => c.path === it.path)) chats.push(pastOpen); pinned = it.path; selected = Math.max(0, chats.findIndex((c) => c.path === it.path)); say(t('Opened: {x}').replace('{x}', cut(it.title, 50))); },
  pastList: (q) => require('./past_chats.js').list({ projects, bridge, q, limit: 200 }),
  toggleChats: () => { folded = !folded; }, toggleTiny: () => { tiny = !tiny; }, quit: () => { try { leave(); } catch { process.exit(0); } },
  setLanguage: (v) => { LANG = lang.choose({ setting: v }); t = translator(LANG); },
  lang: () => LANG,
});
function followed() {
  if (pinned) { const c = chats.find((x) => x.path === pinned); if (c) return c; pinned = ''; }
  if (!chats.length && !QUIET && fs.existsSync(SAMPLE)) return sampleChat();
  return chats.slice().sort((a, b) => Date.parse(b.changed) - Date.parse(a.changed))[0];
}
function refresh() {
  expert = !!savedSetting('expertView', false);
  // The update line: bridge/update.json (any player's check), hidden after its x (setting updateDismissed).
  try { const u = updates ? updates.read(bridge) : null; upd.notice = u && u.newer && u.latest !== updates.dismissed() ? u : null; } catch { upd.notice = null; }
  try { chats = scanner.scan(); } catch { chats = []; }
  if (pastOpen && pinned === pastOpen.path && !chats.some((c) => c.path === pastOpen.path)) chats.push(pastOpen);
  // Grouped by project (setting chatGroups, as in the other players): pinned first, each project together.
  try { if (require('./catalog.js').view().chatGroups) chats = require('./chat_names.js').group(chats); } catch {}
  if (selected >= chats.length) selected = Math.max(0, chats.length - 1);
  // Claude's bell when a chat finishes (Claude Code rings the terminal bell).
  for (const c of chats) {
    const before = lastState.get(c.id);
    if (sound && !once && before && (before === 'working' || before === 'compacting') && (c.state === 'done' || c.state === 'waiting')) process.stdout.write('\x07');
    if (!once && before && before !== 'failed' && c.state === 'failed') { if (sound) process.stdout.write('\x07'); say(t('Claude stopped: {why} - {title}', { why: t(c.activity), title: cut(c.title, 40) })); }
    lastState.set(c.id, c.state);
  }
}
// It counts as an open player for the hooks.
function alive() { try { fs.mkdirSync(bridge, { recursive: true }); fs.writeFileSync(path.join(bridge, 'player_alive.txt'), `mirror ${process.pid}`); } catch {} }

// ---------------------------------------------------------------- drawing
// No chat at all yet: a clearly labelled made-up chat (sample/sample_chat.jsonl, the same
// story as the browser and Windows players). Tests turn it off (MIRROR_TEST_QUIET=1).
const QUIET = process.env.MIRROR_TEST_QUIET === '1';
const SAMPLE = path.join(__dirname, 'sample', 'sample_chat.jsonl');
const sampleChat = () => ({ id: 'sample', path: SAMPLE, title: t('Sample chat'), project: 'sample-app', state: 'done', changed: new Date().toISOString(), cwd: '', sample: true });
// First-run tour (mirror_welcome.js), W shows it again.
const tour = require('./mirror_welcome.js').create({
  bridge, quiet: QUIET || once && !args.includes('--tour'), t: (x, v) => t(x, v), say,
  soundOn: () => sound, toggleSound: () => { sound = !sound; },
  nextLanguage: () => key('L'), langName: () => (lang.LANGS[LANG] || LANG),
});
const signal = (state) => {
  if (state === 'working' || state === 'compacting') return fg(C.spin, FRAMES[frame % FRAMES.length]);
  if (state === 'approval') return fg(C.approval, bold('!'));
  if (state === 'failed') return fg(C.failed, bold('✕'));
  if (state === 'done') return fg(C.green, '✓');
  if (state === 'idle') return fg(C.dimmer, '●');
  return fg(C.green, '●');
};
const tag = (state) => fg(C[state] || C.dim, `[${TAG[state] ? t(TAG[state]) : state}]`);
// The plan's weekly usage (limits.js), the used part filling from the left:
// ━ used, ─ left, as in the design (Figma section 5).
function usageBar(cells) {
  const L = limits.read(bridge); const w = L && L.seven_day;
  if (!w || cells < 4) return null;
  const used = Math.max(w.used > 0 ? 1 : 0, Math.min(cells, Math.round(cells * w.used / 100)));
  return { pct: `${w.used}%`, bar: fg(C.orange, '━'.repeat(used)) + fg(C.line, '─'.repeat(cells - used)) };
}
function picture() {
  const W = Math.max(40, width); const lines = [];
  const perm = readJson(path.join(bridge, 'permission.json'));
  const question = readJson(path.join(bridge, 'question.json'));
  if (tiny) {
    const top = chats[0];
    const busy = chats.filter((c) => c.state === 'working' || c.state === 'compacting').length;
    let s = top ? signal(perm || question ? 'approval' : top.state) : fg(C.dimmer, '●');
    if (perm) s += ' ' + fg(C.approval, bold(cut(`${t('Allow?')} ${perm.words || perm.tool}`, W - 30))) + fg(C.dim, '  ' + t('a allow  A always  d deny'));
    else if (question) s += ' ' + fg(C.approval, bold(t('Claude asks you a question'))) + fg(C.dim, '  ' + t('(t for the full view)'));
    else if (top) s += ' ' + fg(C.text, cut(top.title, W - 30)) + ' ' + tag(top.state) + (busy > 1 ? fg(C.dim, '  ' + t('{n} busy', { n: busy })) : '');
    else s += ' ' + fg(C.dim, t('No sessions - run claude'));
    const u = !perm && !question && W - cols(s) >= 20 ? usageBar(10) : null;
    if (u) s += '   ' + fg(C.text, u.pct) + ' ' + u.bar;
    return [s];
  }
  // Narrow terminals: shorter words first, so the line never wraps.
  let head = `${fg(C.orange, LOGO)} ${bold(fg(C.text, 'Mirror for Claude'))} ${fg(C.orange, 'beta')}${fg(C.dim, '  -  ' + t('terminal'))}`;
  if (cols(head) + 10 > W) head = `${fg(C.orange, LOGO)} ${bold(fg(C.text, 'Mirror for Claude'))} ${fg(C.orange, 'beta')}`;
  // The design's own key line (Figma section 5); m buttons, o settings, w write are in the help (top of this file).
  const keys = [t('q quit  t tiny  c chats  s sound'), t('q quit  t tiny  s sound'), 'q t c s', ''].find((k) => cols(head) + 1 + cols(k) <= W);
  lines.push(head + ' '.repeat(Math.max(1, W - cols(head) - cols(keys))) + fg(C.dimmer, keys));
  const label = t('Weekly (7 day)') + ' ';
  const u = usageBar(W - cols(label) - 5);
  if (u) lines.push(fg(C.dim, label) + u.bar + ' ' + fg(C.text, u.pct.padStart(4)));
  const lim = limits.read(bridge); const fc = lim && lim.seven_day ? plain.limitForecast(lim.seven_day) : null;
  if (u && fc && fc.level !== 'ok') lines.push(fg(fc.level === 'soon' || fc.level === 'over' ? C.approval : C.dim, cut(tv(fc), W)));
  for (const l of updateLine(W)) lines.push(l);
  // No internet: Claude cannot work; the mini games (m, then Mini games) work offline.
  if (!netOk) {
    lines.push(fg(C.red, '▌ ') + bold(fg(C.text, t('No internet connection'))));
    for (const l of wrap(t('Claude can\'t work until it is back. m: Mini games (they work offline)'), W - 2, 2)) lines.push('  ' + fg(C.dim, l));
  }
  lines.push(fg(C.line, '─'.repeat(W)));
  const busy = chats.filter((c) => c.rank <= 1).length;
  lines.push(fg(C.dim, bold(t('CHATS ({n})', { n: chats.length }) + (busy ? ' - ' + t('{n} busy', { n: busy }) : ''))) + (pinned ? fg(C.blue, '   ' + t('n: follow newest')) : '') + (folded ? fg(C.dimmer, '   ' + t('(c shows them)')) : ''));
  const mine = followed();
  if (tour.isOpen()) { for (const l of tour.draw(W, height - lines.length, fg, C, bold, cut, wrap)) lines.push(l); return lines; }
  // A menu, the settings or the typing line takes the lower part of the screen.
  if (menu.isOpen()) { for (const l of menu.draw(W, height - lines.length, fg, C, bold, cut)) lines.push(mask(l)); return lines; }
  if (!folded && view !== 'compact') {
  if (!chats.length) lines.push('  ' + fg(C.dim, cut(t('No sessions  -  Run claude in a terminal or in your editor'), W - 2)));
  const lines0 = Math.max(3, Math.min(8, height - 16));
  // Grouped by project: a heading line where the group changes (also above the first row shown);
  // fewer chat rows then, so the list keeps its height and the chosen chat stays in view.
  const grouped = (() => { try { return !!require('./catalog.js').view().chatGroups; } catch { return false; } })();
  const groupOf = (c) => (c.pinned ? 'pinned' : String(c.project || ''));
  const headsIn = (a, n) => chats.slice(a, a + n).filter((c, k) => k === 0 || groupOf(c) !== groupOf(chats[a + k - 1])).length;
  const startFor = (n) => Math.max(0, Math.min(selected - Math.floor(n / 2), chats.length - n));
  let room = lines0;
  if (grouped) while (room > 1 && room + headsIn(startFor(room), room) > lines0 + 1) room--;
  const start = startFor(room);
  chats.slice(start, start + room).forEach((c, k) => {
    const i = start + k; const pick = i === selected; const isMine = mine && c.path === mine.path;
    if (grouped && (k === 0 || groupOf(c) !== groupOf(chats[i - 1]))) lines.push('  ' + fg(C.dimmer, bold(cut((c.pinned ? t('Pinned') : String(c.project || '')).toUpperCase(), W - 4))));
    const tg = tag(c.state); const right = cols(tg) + 2;
    const name = cut(c.title, Math.max(10, Math.floor((W - right - 6) * 0.55)));
    // Your note (chat_names.js, Phase 9) comes before the activity; the colour is a small mark; pinned ones show a pin.
    // (grouped: the project is in the heading above, so the row leaves it out)
    const sub = cut([(grouped && !c.pinned ? '' : c.project) + (c.agent === 'codex' ? ' (Codex)' : ''), c.note, c.activity ? t(c.activity) : ''].map((x) => String(x || '').trim()).filter(Boolean).join('  -  '), Math.max(5, W - right - 10 - cols(name)));
    const mark = c.colorHex ? fg(c.colorHex, '▌') : ' ';
    let row = `${pick ? fg(C.blue, '›') : ' '}${mark}${signal(c.state)} ${c.pinned ? fg(C.dim, '^ ') : ''}${isMine ? bold(fg('#FFFFFF', name)) : fg(C.text, name)}  ${fg(C.dimmer, sub)}`;
    row = pad(row, W - right) + tg;
    lines.push(pick && color ? bg('#37373D', pad(row, W)) : row);
    // Helper agents and background commands still running, as a small tree.
    for (const hp of (c.helpers || []).slice(0, 3)) lines.push(fg(C.dimmer, cut(`      ↳ ${hp.kind === 'agent' ? t('Agent') : t('Background')}: ${hp.text}`, W)));
  });
  if (chats.length > room) lines.push(fg(C.dimmer, '  ' + t('... {n} more (Up/Down)', { n: chats.length - room })));
  }
  lines.push(fg(C.line, '─'.repeat(W)));
  if (mine && view !== 'compact') {
    // Room for the tag and "(followed)" measured in the chosen language (Arabic's tag is 14 columns).
    const after = '  ' + tag(mine.state) + (pinned ? fg(C.dimmer, '  ' + t('(followed)')) : '');
    lines.push(bold(fg(C.text, cut(mine.title, Math.max(8, W - cols(after))))) + after);
    if (mine.sample) for (const l of wrap(t("This is how Claude's work shows here. Start a chat with Claude Code to see yours."), W - 2, 3)) lines.push(fg(C.orange, '▌') + ' ' + fg(C.dim, l));
    const steps = mine.agent === 'codex' ? require('./agents_codex.js').recentCodex(mine.path, 14) : recent(mine.path, 14);
    const lastTool = [...steps].reverse().find((x) => x.kind === 'tool');
    const st = mine.sample ? null : plain.statusLine({ state: perm || question ? 'approval' : mine.state, activity: lastTool && lastTool.step ? tv(lastTool.step) : mine.activity, error: mine.error });
    if (st && st.kind !== 'idle') lines.push(fg(PLAIN_COLOUR[st.kind] || C.text, cut(st.icon + ' ' + tv(st), W)));
    const room2 = Math.max(4, height - lines.length - 7);
    const rows = [];
    for (const it of steps) {
      if (it.kind === 'user') { rows.push(''); for (const l of wrap(it.text, W - 4, 2)) rows.push(fg(C.text, bg('#3C3C3C', ` ${pad(l, W - 4)} `))); }
      else if (it.kind === 'tool' && view === 'chat') continue;
      else if (it.kind === 'tool' && !expert && it.step) { const words = tv(it.step); const sign = it.impact ? it.impact.icon + ' ' : ''; rows.push(`${it.done ? fg(it.failed ? C.red : C.green, '●') : fg(C.dim, '○')} ${fg(C.dim, sign)}${bold(fg(C.text, cut(words, W - 3 - cols(sign))))}`); }
      else if (it.kind === 'tool') rows.push(`${it.done ? fg(it.failed ? C.red : C.green, '●') : fg(C.dim, '○')} ${bold(fg(C.text, it.name))} ${fg(C.dim, cut(it.text, W - cols(it.name) - 5))}`);
      else if (it.kind === 'claude') { const w = wrap(it.text, W - 3, 4); w.forEach((l, j) => rows.push(`${j ? ' ' : fg(C.text, '●')} ${fg(C.text, l)}`)); }
      else if (it.kind === 'thought') rows.push(`${fg(C.dimmer, '●')} ${fg(C.dim, t('Thinking...'))}`);
      else rows.push(fg(C.dim, `  ${t(it.text)}`));
    }
    for (const r of rows.slice(-room2)) lines.push(mask(r));
    // The finished line (smart.js' task summary, read again only when the record grows).
    if (!mine.sample && mine.agent !== 'codex' && (mine.state === 'done' || mine.state === 'waiting')) {
      let size = 0; try { size = fs.statSync(mine.path).size; } catch {}
      const k = mine.path + ':' + size;
      if (finCache.key !== k) { finCache.key = k; try { finCache.card = plain.finishedCard(require('./smart.js').summary(mine.path)); } catch { finCache.card = null; } }
      if (finCache.card) lines.push(fg(C.done, cut('✅ ' + finCache.card.bits.map(tv).join(' · '), W - 12)) + fg(C.dimmer, '  ' + t('m: menu')));
    }
    if (mine.state === 'working' || mine.state === 'compacting') lines.push(`${fg(C.spin, FRAMES[frame % FRAMES.length])} ${bold(fg('#BABABA', mine.state === 'compacting' ? t('Compacting conversation...') : `${cut(t(mine.activity || 'Working'), W - 10)}...`))}`);
  }
  // Claude asks for an OK or a choice: the box with its keys.
  if (perm) {
    // A risky step (guard_hook.js / smart.js): red line and the reason.
    const risks = [...(perm.danger || []), ...(perm.secrets || [])];
    lines.push(fg(risks.length ? C.red : C.approval, '─'.repeat(W)));
    lines.push(fg(risks.length ? C.red : C.dim, t(risks.length ? 'Careful - allow this?' : 'Allow this?')) + '  ' + bold(fg(C.text, cut(perm.words || perm.tool, W - 24))));
    if (risks.length) lines.push(fg(C.red, '  ' + t('Risky: this step') + ' ' + cut(risks.join('; '), W - 22)));
    const what = perm.input && (perm.input.command || perm.input.file_path || perm.input.url);
    if (what) lines.push(fg(C.dimmer, '  ' + cut(what, W - 4)));
    lines.push(`  ${fg(C.blue, bold('a'))} ${t('Allow')}   ${perm.canAlways ? `${fg(C.blue, bold('A'))} ${t('Always allow')}   ` : ''}${fg(C.blue, bold('d'))} ${t('Deny')}`);
  } else if (question && question.input && Array.isArray(question.input.questions) && question.input.questions[0]) {
    const q = question.input.questions[0];
    lines.push(fg(C.approval, '─'.repeat(W)));
    lines.push(bold(fg(C.text, cut(q.question, W - 2))));
    (q.options || []).slice(0, 9).forEach((o, i) => lines.push(`  ${fg(C.blue, bold(String(i + 1)))} ${fg(C.text, cut(o.label, 40))}  ${fg(C.dim, cut(o.description, W - 48))}`));
  }
  if (message && Date.now() < messageUntil) lines.push(fg(C.dim, message));
  return lines;
}

// ---------------------------------------------------------------- update line
function updateLine(W) {
  const hide = '  ' + t('x hide');
  if (upd.state === 'busy') return [fg(C.dim, cut(t('Updating...'), W))];
  // The terminal player cannot start itself again: it says how.
  if (upd.state === 'done') return [fg(C.green, cut(t('Updated to {v}. Restart the player to use it.', { v: upd.version }), W)), fg(C.dim, cut(t('Press q, then start it again: node mirror.js'), W - cols(hide))) + fg(C.dimmer, hide)];
  if (upd.state === 'error') return [fg(C.red, cut(upd.words, W - cols(hide))) + fg(C.dimmer, hide)];
  if (upd.state === 'cmd') return [fg(C.text, cut(upd.words, W - cols(hide))) + fg(C.dimmer, hide)];
  const u = upd.notice; if (!u) return [];
  const keys = '  ' + t('U update  x hide');
  return [fg(C.orange, '▲ ') + fg(C.text, cut(t('Mirror for Claude {v} is out', { v: u.latest }), W - 2 - cols(keys))) + fg(C.dimmer, keys)];
}
function updateKey(k) {
  if (upd.state === 'busy') return false;
  const shown = upd.state || upd.notice;
  if (!shown) return false;
  if (k === 'x') { if (upd.notice) updates.dismiss(upd.notice.latest); upd.state = ''; upd.notice = null; return true; }
  if (k !== 'U' || upd.state) return false;
  const u = upd.notice;
  // Claude Code updates its plugins itself: the command to type, nothing is run.
  if (u.kind === 'plugin') { upd.state = 'cmd'; upd.words = t('Type this in Claude Code: {x}', { x: u.command || u.how }); return true; }
  upd.state = 'busy';
  let out = '';
  try {
    const p = require('child_process').spawn(process.execPath, [path.join(__dirname, 'update.js'), '--run'], { env: { ...process.env, MINI_PLAYER_BRIDGE: bridge }, windowsHide: true });
    p.stdout.on('data', (d) => { if (out.length < 40000) out += d; }); p.stderr.on('data', () => {});
    p.on('error', (e) => { upd.state = 'error'; upd.words = e.message; });
    p.on('close', () => {
      let r = null; try { r = JSON.parse(out.trim().split('\n').pop()); } catch {}
      if (r && r.ok) { upd.state = 'done'; upd.version = r.version || u.latest; } else { upd.state = 'error'; upd.words = t((r && r.words) || 'Could not do it'); }
      if (typeof lastPicture === 'string') { lastPicture = ''; try { draw(); } catch {} }
    });
  } catch (e) { upd.state = 'error'; upd.words = e.message; }
  return true;
}

// ---------------------------------------------------------------- answers
function answerPermission(action) {
  const perm = readJson(path.join(bridge, 'permission.json'));
  if (!perm) return false;
  if (action === 'always' && !perm.canAlways) action = 'allow';
  const file = path.join(bridge, 'permission_answer.json');
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ id: perm.id, action })); fs.renameSync(`${file}.tmp`, file);
  say(t(action === 'deny' ? 'Denied.' : action === 'always' ? 'Allowed, and Claude will not ask again for this.' : 'Allowed.'));
  return true;
}
function answerQuestion(n) {
  const question = readJson(path.join(bridge, 'question.json'));
  const q = question && question.input && question.input.questions && question.input.questions[0];
  if (!q || !q.options || !q.options[n]) return false;
  const answers = {}; answers[q.question] = q.options[n].label;
  const file = path.join(bridge, 'answer.json');
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ id: question.id, action: 'answer', answers })); fs.renameSync(`${file}.tmp`, file);
  say(t('Answered: {x}', { x: q.options[n].label }));
  return true;
}

// ---------------------------------------------------------------- keys
function key(k) {
  if (!menu.isOpen() && tour.key(k)) return;
  if (menu.key(k)) return;
  if ((k === 'U' || k === 'x') && updateKey(k)) return;
  if (k === '\x1b[A' || k === 'k') selected = Math.max(0, selected - 1);
  else if (k === '\x1b[B' || k === 'j') selected = Math.min(chats.length - 1, selected + 1);
  else if (k === '\r' || k === '\n') { if (chats[selected]) { pinned = chats[selected].path; say(t('Following: {x}', { x: cut(chats[selected].title, 50) })); } }
  else if (k === 'n') { pinned = ''; say(t('Following the newest chat')); }
  else if (k === '+') { menu.run.newChat(); }   // + New chat (top bar of every player)
  else if (k === 'X') {   // Delete the selected chat for good (asked first; cannot be undone)
    const c = chats[selected];
    if (!c || c.sample) say(t('No chat to send to: pick one in the chat list.'));
    else menu.state.confirm = { text: `${t('Delete this chat for good?')} "${cut(c.title, 28)}" (y/n)  ${t('This cannot be undone.')}`, yes: () => {
      const r = require('./chat_delete.js').remove({ projects, bridge, path: c.path, state: c.state });
      say(r.ok ? t('Chat deleted') : t(r.error));
      if (r.ok) { if (pinned === c.path) pinned = ''; try { chats = scanner.scan(); } catch {} if (selected >= chats.length) selected = Math.max(0, chats.length - 1); }
    } };
  }
  else if (k === 't') tiny = !tiny;
  else if (k === 'c') { folded = !folded; say(t(folded ? 'Chats minimized (c shows them)' : 'Chats shown')); }
  else if (k === 'L') { const all = Object.keys(lang.LANGS).filter((x) => x === 'en' || lang.words()[x]); LANG = all[(all.indexOf(LANG) + 1) % all.length]; t = translator(LANG); say(lang.LANGS[LANG]); }
  else if (k === 's') { sound = !sound; say(t(sound ? 'Sound on (Claude’s bell)' : 'Sound off')); }
  else if (k === 'a') answerPermission('allow');
  else if (k === 'A') answerPermission('always');
  else if (k === 'd') answerPermission('deny');
  else if (/^[1-9]$/.test(k)) answerQuestion(Number(k) - 1);
}

// ---------------------------------------------------------------- run
refresh();
// Tests: --keys "jj\r" presses keys (j/k = down/up, \r = Enter) before the one picture.
// \e = Esc.  Each key is one press (so "\x1b" closes a menu).
if (once) { for (const k of opt('--keys', '').replace(/\\r/g, '\r').replace(/\\e/g, '\x1b')) key(k); process.stdout.write(picture().join('\n') + '\n'); process.exit(0); }
const out = process.stdout;
let lastPicture = '';
function draw() {
  const pic = picture();
  const text = pic.join('\n');
  if (text === lastPicture) return;
  lastPicture = text;
  // Redraw in place without flicker: home, each line cleared to its end.
  out.write('\x1b[H' + pic.map((l) => l + '\x1b[K').join('\n') + '\x1b[J');
}
out.write('\x1b[?1049h\x1b[?25l');     // own screen, no cursor
const leave = () => { out.write('\x1b[?25h\x1b[?1049l'); process.exit(0); };
process.on('SIGINT', leave); process.on('SIGTERM', leave);
out.on('resize', () => { width = out.columns || width; height = out.rows || height; lastPicture = ''; out.write('\x1b[2J'); draw(); });
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true); process.stdin.resume(); process.stdin.setEncoding('utf8');
  process.stdin.on('data', (k) => {
    if (k === '\u0003') return leave();
    if (k === 'q' && !menu.isOpen() && !tour.isOpen()) return leave();
    if (k === 't' && !menu.isOpen()) out.write('\x1b[2J');
    key(k);
    lastPicture = ''; draw();
  });
}
alive();
setInterval(() => { frame++; draw(); }, 120);           // Claude's spinner pace
setInterval(() => { refresh(); alive(); lastPicture = ''; draw(); }, 1000);
if (!process.env.MINI_PLAYER_NO_LIMITS) setInterval(() => limits.tick(bridge), 1000);
// A newer Mirror for Claude? (asks at most every 6 h, shared with the other players; never in tests)
if (updates) setInterval(() => { try { updates.tick(bridge); } catch {} }, 1000);
draw();
// Has this computer got the internet (Claude needs it)? A short connection to Claude's servers
// every 15 s (5 s while down). MIRROR_NET_HOST / MIRROR_NET_PORT point it elsewhere (tests).
let netAt = 0, netBusy = false;
setInterval(() => {
  if (netBusy || Date.now() - netAt < (netOk ? 15000 : 5000)) return;
  netBusy = true; netAt = Date.now();
  const s = require('net').connect({ host: process.env.MIRROR_NET_HOST || 'api.anthropic.com', port: Number(process.env.MIRROR_NET_PORT || 443), timeout: 5000 });
  const done = (ok) => { netBusy = false; s.destroy(); if (ok !== netOk) { netOk = ok; lastPicture = ''; draw(); } };
  s.once('connect', () => done(true)); s.once('timeout', () => done(false)); s.once('error', () => done(false));
}, 500);
