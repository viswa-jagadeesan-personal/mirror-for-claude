// The terminal player's menus from the shared list (catalog.json), so it has
// every button and setting the window players have (2026-11-08):
//   m  every button (bar, message box, steps, Smart menu, Tools); Enter runs it
//   o  every setting; Enter changes it (on/off, next choice, or type a value)
//   w  write a message to Claude (Enter sends; Esc cancels)
//   Ctrl+K or /  find any button, setting or chat by typing (palette.js)
// What a terminal can do runs here (send, stop, mode, model, compact, send
// later, dashboard, search, export, undo, changes, tools ...); what needs a
// window (snip a picture, the microphone, push notifications) opens that same
// sheet in the browser player, so the button is never missing.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const catalog = require('./catalog.js');
const palette = require('./palette.js');

const PLACES = [['top', 'Bar'], ['message', 'Message box'], ['step', 'Steps'], ['smart', 'Smart menu'], ['tools', 'Tools']];
// Done by the browser player (opened at that sheet), because a terminal cannot.
const IN_BROWSER = { computers: 'phone', snip: 'snip', mic: 'mic', voice: 'voice', push: 'push', installApp: 'installApp', phoneWidget: 'phoneWidget', attachCopied: 'attachCopied', preview: 'preview', phone: 'phone', room: 'room' };

function create(ctx) {
  // ctx: { bridge, t, followed(), say(text), chats(), view, setView(v), toggleShare(), toggleChats(), toggleTiny(), quit(), recent(file, n) }
  const m = { open: '', pick: 0, input: null, out: [], browseWeb: false, attached: [] };
  const t = (s, v) => ctx.t(s, v);
  const actions = catalog.catalog.actions;
  const list = () => PLACES.flatMap(([place, name]) => [{ head: t(name) }, ...actions.filter((a) => a.place === place).map((a) => ({ a }))]);
  // Simpler Settings (Phase 3): the 8 basic ones first, the rest after "Show all settings";
  // / finds a setting, r puts the chosen one back to its default, R all of them.
  const S = catalog.catalog.settings;
  const isBasic = (s) => !!(s.basic || (s.inline && (catalog.byKey.get(s.inline) || {}).basic));
  const keptOnReset = (s) => s.type === 'text' || s.type === 'lines';
  const findWords = (s) => [s.label, s.help, ...(s.choices || []).map((c) => c.label)].filter(Boolean).map((x) => `${x} ${t(x)}`).join(' ').toLowerCase();
  const settingsList = () => {
    if (m.sq) { const w = m.sq.toLowerCase().split(/\s+/).filter(Boolean); const hits = S.filter((s) => w.every((x) => findWords(s).includes(x))); return [{ head: `${t('Find a setting')}: ${m.sq}` }, ...(hits.length ? hits.map((s) => ({ s })) : [{ head: t('No setting matches') }])]; }
    const more = S.filter((s) => !s.inline && !s.basic).length;
    const values = catalog.view();
    const modes = (catalog.catalog.modes || []).map((x) => ({ mode: x, text: `${catalog.modeOn(x.id, values) ? '✓ ' : '  '}${t(x.label)}  ${t(x.help)}` }));
    return [...(modes.length ? [{ head: t('One-click modes') }, ...modes] : []), { head: t('The basics') }, ...S.filter(isBasic).map((s) => ({ s })), { more: true, text: m.adv ? t('Show fewer settings') : t('Show all settings ({n} more)').replace('{n}', more) },
      ...(m.adv ? catalog.catalog.groups.flatMap((g) => { const its = S.filter((s) => s.group === g.id && !isBasic(s)); return its.length ? [{ head: t(g.label) }, ...its.map((s) => ({ s }))] : []; }) : [])];
  };
  const firstSetting = () => Math.max(1, settingsList().findIndex((r) => r.s));
  function useMode(x) {
    const r = catalog.save(catalog.modePatch(x.id));
    say(r.ok ? t('Mode on: {x}').replace('{x}', t(x.label)) : r.error);
  }
  const openSetting = (key) => { const s = catalog.byKey.get(key); m.sq = ''; m.adv = m.adv || !(s && isBasic(s)); m.open = 'settings'; m.pick = Math.max(1, settingsList().findIndex((r) => r.s && r.s.key === key)); };
  function resetOne(s) {
    if (keptOnReset(s)) return say(t('Your own text is kept; Enter changes it.'));
    const r = catalog.save({ [s.key]: s.default }); say(r.ok ? t('Back to its default.') : r.error);
    if (r.ok && s.key === 'language' && ctx.setLanguage) ctx.setLanguage(s.default);
  }
  function resetAll() {
    const patch = {}; for (const s of S) if (!keptOnReset(s)) patch[s.key] = s.default;
    const r = catalog.save(patch); say(r.ok ? t('Settings saved.') : r.error);
    if (r.ok && ctx.setLanguage) ctx.setLanguage(patch.language);
  }
  const rows = () => (m.open === 'buttons' ? list() : m.open === 'settings' ? settingsList() : []);
  const say = (s) => ctx.say(s);
  // What was hard to find (friction.js, kept on this computer only).
  const friction = (kind, text) => { try { require('./friction.js').note(ctx.bridge, kind, text, 'terminal'); } catch {} };
  const show = (title, lines) => { m.open = 'text'; m.out = [title, ...lines]; };

  // ---------------------------------------------------------------- sending through the add-on (as the browser player)
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const addonAlive = () => { try { return fs.readdirSync(ctx.bridge).some((n) => /^alive\.\d+\.json$/.test(n) && Date.now() - Number((readJson(path.join(ctx.bridge, n)) || {}).time) < 6000); } catch { return false; } };
  async function request(body) {
    if (!addonAlive()) { say(t('Open VS Code with the Mirror for Claude add-on to send from here.')); return false; }
    const id = `term-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const chat = ctx.followed();
    if (chat && chat.sample) { say(t('This is a sample chat. Start a chat with Claude Code to see yours.')); return false; }
    // Only to the followed chat's own window: without its folder any window could take it (2026-11-12).
    if (!chat || !chat.cwd) { say(t('No chat to send to: pick one in the chat list.')); return false; }
    const f = path.join(ctx.bridge, 'request.json');
    // A request not taken yet (sent a moment ago, here or from another player) is not written over.
    for (let i = 0; ; i++) {
      let st = null; try { st = fs.statSync(f); } catch {}
      if (!st || Date.now() - st.mtimeMs > 15000) break;
      if (i > 330) { say(t('VS Code is still busy with the last request. Try again in a moment.')); return false; }
      await new Promise((r) => setTimeout(r, 15));
    }
    fs.writeFileSync(`${f}.tmp`, JSON.stringify({ id, cwd: chat.cwd, focusDelayMs: 30, pasteDelayMs: 30, ...body })); fs.renameSync(`${f}.tmp`, f);
    for (let i = 0; i < 530; i++) {
      await new Promise((r) => setTimeout(r, 15));
      const ack = readJson(path.join(ctx.bridge, 'ack.json'));
      if (ack && ack.id === id) { if (!ack.ok) say(ack.error || t('Could not do it')); return !!ack.ok; }
    }
    const left = readJson(f); if (left && left.id === id) { try { fs.unlinkSync(f); } catch {} }
    say(t('VS Code did not answer in time.')); return false;
  }
  async function sendText(text) {
    if (m.browseWeb && text) text += '\n\nPlease browse the web for this.';
    if (m.attached.length) { if (!text) text = 'Please look at the attached file(s).'; text += '\n\nAttached from Mirror for Claude (open these files to see them):' + m.attached.map((p) => '\n- ' + p).join(''); }
    if (!text) return;
    if (await request({ text, submit: true })) { say(t('Sent to Claude')); m.attached = []; m.browseWeb = false; remember(m.lastTyped); }
  }
  // Message history (Phase 6): Up / Down while writing bring back what you sent (bridge/sent_history.json, shared with the Windows window).
  const histFile = () => path.join(ctx.bridge, 'sent_history.json');
  const readHist = () => { const h = readJson(histFile()); return Array.isArray(h) ? h.map(String) : []; };
  function remember(text) { text = String(text || '').trim(); if (!text) return; const h = readHist().filter((x) => x !== text); h.push(text); try { fs.writeFileSync(histFile(), JSON.stringify(h.slice(-50))); } catch {} m.histAt = -1; }
  // The browser player, opened at one sheet (for what a terminal cannot show).
  // The running browser player, started first when it is not running (no "press it again").
  async function browserPlayer() {
    const look = () => { const inst = readJson(path.join(ctx.bridge, 'mirror_web.json')); let alive = false; try { alive = !!(inst && inst.url && process.kill(inst.pid, 0)); } catch {} return alive ? inst : null; };
    let inst = look(); if (inst) return inst;
    say(t('Opening the browser player...'));
    catalog.tool('openBrowserPlayer');
    for (let i = 0; i < 60 && !inst; i++) { await new Promise((r) => setTimeout(r, 250)); inst = look(); }
    if (!inst) say(t('The browser player did not start. Try Tools: Check the installation.'));
    return inst;
  }
  async function inBrowser(sheet) {
    const inst = await browserPlayer(); if (!inst) return;
    const url = `${inst.url}#sheet=${sheet}`;
    const opener = process.platform === 'win32' ? ['cmd.exe', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
    try { const p = spawn(opener[0], opener[1], { detached: true, stdio: 'ignore', windowsHide: true }); p.on('error', () => {}); p.unref(); } catch {}
    say(t('Opened in the browser player'));
  }
  const smart = () => require('./smart.js');
  const chatFile = () => { const c = ctx.followed(); return c ? c.path : ''; };
  const chatCwd = () => { const c = ctx.followed(); return c ? c.cwd : ''; };

  // ---------------------------------------------------------------- each catalog button in the terminal
  const run = {
    newChat: async () => { if (await request({ newChat: true })) say(t('New chat opened in VS Code')); }, chats: () => ctx.toggleChats(), settings: () => { m.open = 'settings'; m.sq = ''; m.pick = firstSetting(); }, tiny: () => ctx.toggleTiny(), close: () => ctx.quit(),
    smart: () => { m.open = 'buttons'; m.pick = list().findIndex((r) => r.a && r.a.place === 'smart'); },
    dashboard: () => {
      const d = require('./dashboard.js').of(chatFile()); const g = require('./dashboard.js').git(d.cwd);
      show(t('Claude Dashboard'), [`${t('Files')}:`, ...d.files.slice(0, 12).map((f) => `  ${f.changed ? '✎' : '·'} ${f.path}`), `${t('Tasks')}:`, ...d.tasks.map((x) => `  ${x.status === 'completed' ? '✓' : x.status === 'in_progress' ? '▶' : '○'} ${x.text}`),
        `${t('Project')}:`, g.inside ? `  ${t('Branch {x}', { x: g.branch })}  ·  ${g.changed} ${t('files changed, not committed')}  ·  ${g.ahead} ${t('commits not pushed yet')}` : `  ${t('This chat\'s folder is not a git project.')}`, ...(g.log || []).slice(0, 5).map((l) => '  ' + l)]);
    },
    prompts: () => { m.open = 'prompts'; m.pick = 0; },
    attachFiles: () => { m.input = { label: t('Path of a file to attach (Enter adds it)'), text: '', done: (v) => { if (v && fs.existsSync(v)) { m.attached.push(path.resolve(v)); say(t('Attached: {x}', { x: path.basename(v) })); } else if (v) say(t('No such file: {x}', { x: v })); } }; },
    mention: () => { m.input = { label: t('Message to Claude'), text: '@', done: sendText }; },
    webSearch: () => { m.browseWeb = !m.browseWeb; say(t(m.browseWeb ? 'Browse the web  (on)' : 'Browse the web')); },
    slash: () => { m.input = { label: t('Message to Claude'), text: '/', done: sendText }; },
    mode: async () => { if (await request({ text: '', key: 'shift+tab' })) say(t('Mode switched in VS Code')); },
    model: () => sendText('/model'),
    memory: () => { const c = smart().contextOf ? smart().status(chatFile()) : null; const ctxs = c && c.context; show(t('Chat memory'), [ctxs && ctxs.window ? t('Chat memory: {n}% of {k}K', { n: Math.round(ctxs.share * 100), k: Math.round(ctxs.window / 1000) }) : t('Chat memory'), '', `Enter  ${t('Compact now (sends /compact)')}`]); m.onEnter = () => sendText('/compact'); },
    later: () => { m.open = 'later'; m.pick = 0; },
    // Talking to the right place (Phase 8): the line says which chat it goes to.
    send: (start = '') => { const c = ctx.followed(); const to = c && (c.project || c.title) ? `  (${t('Sending to: {x}').replace('{x}', c.project || c.title)})` : ''; m.input = { label: t('Message to Claude') + to, text: start, history: true, done: (v) => { m.lastTyped = v; return sendText(v); } }; },
    // Your own name, colour, note and pin for the followed chat (chat_names.js, Phase 9): name | colour | note | pin
    renameChat: () => { const c = ctx.followed(); if (!c || !c.path) return say(t('No chat to name yet.')); const cur = require('./chat_names.js').all(ctx.bridge)[require('./chat_names.js').key(c.path)] || {}; m.input = { label: t('Name | colour | note | pin (colours: red orange yellow green blue purple grey)'), text: [cur.name || '', cur.color || '', cur.note || '', cur.pinned ? 'pin' : ''].join(' | '), done: (v) => { const [name, color, note, pin] = String(v).split('|').map((x) => x.trim()); const r = require('./chat_names.js').set(ctx.bridge, c.path, { name, color: (color || '').toLowerCase(), note, pinned: /^(pin|yes|y|1)$/i.test(pin || '') }); say(r.ok ? t('Saved') : t(r.error)); } }; },
    // Prompt library (prompts_library.json): Enter puts it in the line; write over the ___.
    pastChats: () => { m.pastQ = ''; m.past = (ctx.pastList ? ctx.pastList('') : { items: [] }).items; m.open = 'past'; m.pick = 0; },
    library: () => { let lib = []; try { lib = require('./prompts_library.json').prompts; } catch {} if (!lib.length) return say(t('The prompt library (prompts_library.json) is missing.')); m.lib = lib; m.open = 'lib'; m.pick = 0; },
    // Quick replies (setting quickReplies): Enter sends one.
    quickReplies: () => { const v = catalog.view().quickReplies; m.quick = (Array.isArray(v) ? v : []).filter((x) => String(x).trim()); if (!m.quick.length) return say(t('No quick replies set (Settings).')); m.open = 'quick'; m.pick = 0; },
    stop: async () => { if (await request({ text: '', key: 'escape' })) say(t('Asked Claude to stop.')); },
    details: () => { const it = ctx.recent(chatFile(), 40).filter((x) => x.kind === 'tool' && x.cut).pop(); if (!it) return say(t('No step was cut short.')); const out = require('./record_view.js').fullOutput(chatFile(), it.id) || ''; show(`${it.name}  ${it.text}`, out.split('\n').slice(0, 400)); },
    queueFinish: () => { m.input = { label: t('Send the message box text when this chat finishes'), text: '', done: (v) => queue(v, 'finish') }; },
    queueTime: () => { m.input = { label: t('Time to send (22:00), then the text: 22:00 Run the tests'), text: '', done: (v) => { const x = /^(\d{1,2}:\d{2})\s+(.+)$/.exec(v || ''); if (!x) return say(t('Use a time like 22:00, then the text.')); queue(x[2], 'time', x[1]); } }; },
    compact: () => sendText('/compact'),
    undo: () => { const s = smart().snapshots(chatCwd()); if (!s.length) return say(t('No snapshots yet for this project. One is saved each time you send Claude a message in a git project.')); m.open = 'pickSnap'; m.snaps = s.slice(0, 9); m.pick = 0; },
    changes: () => {
      const s = smart().snapshots(chatCwd()); if (!s.length) return say(t('No snapshots yet for this project. One is saved each time you send Claude a message in a git project.'));
      const c = smart().changes(s[0].id); m.changes = c; m.open = 'changes'; m.pick = 0;
    },
    summary: () => { let r = null; try { r = smart().summary(chatFile()); } catch {} show(t('What did the last task change?'), r && r.lines ? r.lines : [t('No task has finished in this chat yet.')]); },
    handoff: () => { let r = ''; try { r = smart().handoff(chatFile()); } catch (e) { r = e.message; } show(t('Copy a hand-off note for a new chat'), String(r && r.text || r).split('\n')); },
    search: () => { m.input = { label: t('Search all chats...'), text: '', done: (q) => { if (!q) return; let r = []; try { r = smart().search(q); } catch {} show(t('Search all chats...'), (r.hits || r || []).slice(0, 30).map((h) => `${h.title || h.file || ''}  ${h.text || h.line || ''}`)); } }; },
    pdf: () => { try { const r = smart().exportChat(chatFile(), 'pdf'); say(r.file || r.error || t('Saved')); } catch (e) { say(e.message); } },
    md: () => { try { const r = smart().exportChat(chatFile(), 'md'); say(r.file || r.error || t('Saved')); } catch (e) { say(e.message); } },
    story: () => { try { const r = smart().exportChat(chatFile(), 'story'); say(r.file || r || t('Saved')); } catch (e) { say(e.message); } },
    weekly: () => { try { const r = smart().weekly(); say(r.file || r.error || t('Saved')); } catch (e) { say(e.message); } },
    openVSCode: () => { const cwd = chatCwd(); if (!cwd) return say(t('No project folder is known for this chat yet.')); try { const p = spawn(process.platform === 'win32' ? 'cmd.exe' : 'code', process.platform === 'win32' ? ['/c', 'code', cwd] : [cwd], { detached: true, stdio: 'ignore', windowsHide: true }); p.on('error', () => say(t('VS Code was not found (the code command).'))); p.unref(); } catch {} },
    nextView: () => { const order = ['normal', 'chat', 'compact']; const v = order[(order.indexOf(ctx.view()) + 1) % 3]; ctx.setView(v); say(`${t('View')}: ${t({ normal: 'Normal', chat: 'Chat only', compact: 'Compact' }[v])}`); },
    shareMode: () => ctx.toggleShare(),
    logout: async () => { if (!await browserPlayer()) return; const r = await localPost('/lan', { newKey: true }); const r2 = await localPost('/remote', { newKey: true }); say(r || r2 ? t('New key made') : t('Could not do it')); },
    tools: () => { m.open = 'buttons'; m.pick = list().findIndex((r) => r.a && r.a.place === 'tools'); },
    palette: () => { m.open = 'palette'; m.pq = ''; m.pick = 0; },
    // F1 or ?: this player's keyboard shortcuts (catalog "shortcuts", the same list as the window players).
    // Timeline (Phase 5): the chat's marks (timeline.js); Enter at one of your messages puts the files back to then.
    timeline: () => {
      const items = ctx.recent(chatFile(), 400) || []; const TL = require('./timeline.js');
      const marks = TL.marks(items).map((x) => ({ ...x, item: items[x.index] }));
      if (!marks.length) return say(t('The timeline shows once a chat has a few steps.'));
      m.marks = marks.slice(-60); m.open = 'marks'; m.pick = m.marks.length - 1;
    },
    // "Say it again in my language" (Phase 7): asks Claude itself in the followed chat.
    translateReply: () => { const names = { en: 'English', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', ja: 'Japanese', zh: 'Chinese', hi: 'Hindi', ar: 'Arabic' }; const l = ctx.lang && names[ctx.lang()] ? ctx.lang() : 'en'; return sendText(l === 'en' ? 'Please say your last answer again in plain, simple English: short sentences, no technical words.' : `Please say your last answer again in ${names[l]}, in simple words.`); },
    // Explained words (Phase 7): plain meanings of technical words (glossary.json).
    glossary: () => { let g = {}; try { g = require('./glossary.json').words; } catch {} const keys = Object.keys(g).filter((k) => !/^(tokens|repository|subagent|dependencies|compacting|pull request)$/.test(k)).sort((a, b) => a.localeCompare(b)); show(t('Explain the words'), keys.flatMap((k) => [k, `    ${t(g[k])}`])); },
    whatsNew: () => { const w = require('./whats_new.js').read(); if (w) show(`${t('What\'s new')} ${w.version}`, w.lines.map((l) => `• ${t(l)}`)); },
    shortcuts: () => { const list = (catalog.catalog.shortcuts || []).filter((s) => s.in.includes('term')); const w = Math.max(...list.map((s) => s.keys.length)); show(t('Keyboard shortcuts'), list.map((s) => `${s.keys.padEnd(w + 2)}${t(s.label)}`)); },
  };
  for (const [id, sheet] of Object.entries(IN_BROWSER)) run[id] = () => inBrowser(sheet);
  // "What's new" once after an update (a first start only remembers the version).
  try { const w = require('./whats_new.js').due(ctx.bridge); if (w) show(`${t('What\'s new')} ${w.version}`, w.lines.map((l) => `• ${t(l)}`)); } catch {}
  for (const a of actions.filter((x) => x.place === 'tools')) {
    run[a.id] = async () => {
      if (a.confirm) { m.confirm = { text: `${t(a.label).replace(/\.\.\.$/, '')}? (y/n)`, yes: () => runTool(a) }; return; }
      if (a.id === 'dangerCheck' || a.id === 'shot') { m.input = { label: t(a.label), text: '', done: (v) => runTool(a, v) }; return; }
      runTool(a);
    };
  }
  // A Smart menu button that runs a tool (catalog "tool", e.g. Open the browser player).
  for (const a of actions.filter((x) => /^\w+$/.test(x.tool || ''))) run[a.id] = () => runTool({ id: a.tool, label: a.label });
  async function runTool(a, arg) { show(t(a.label), [t('Working...')]); const r = await catalog.tool(a.id, arg, { bridge: ctx.bridge }); show(t(a.label), [`${r.ok ? '✓' : '✗'} ${r.out || r.error || ''}`.split('\n')].flat()); }
  function queue(text, when, time) {
    const c = ctx.followed(); if (!text) return;
    let at; if (time) { const [h, mi] = time.split(':').map(Number); const d = new Date(); d.setHours(h, mi, 0, 0); if (d < new Date()) d.setDate(d.getDate() + 1); at = d.toISOString(); }
    const r = require('./outbox.js').add(ctx.bridge, { text, chat: c, when, time: at });
    say(r.ok ? t(when === 'time' ? 'Will be sent at {t}' : 'Will be sent when this chat finishes', { t: time }) : r.error);
  }
  // The browser player's server on this computer, for New key.
  function localPost(p, body) {
    const inst = readJson(path.join(ctx.bridge, 'mirror_web.json'));
    if (!inst || !inst.url) return Promise.resolve(false);
    const u = new URL(inst.url); const key = u.searchParams.get('t');
    return new Promise((done) => {
      const req = require('http').request({ host: u.hostname, port: u.port, path: `${p}?t=${key}`, method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Mirror-Key': key } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => { try { done(JSON.parse(b).ok); } catch { done(false); } }); });
      req.on('error', () => done(false)); req.end(JSON.stringify(body));
    });
  }

  // ---------------------------------------------------------------- settings
  function settingValue(s) { const v = catalog.view(); return v[s.key]; }
  function shown(s, v) {
    if (s.type === 'bool') return v ? t('on') : t('off');
    if (s.type === 'flag') return v === s.on ? t('on') : t('off');
    if (s.type === 'choice') { const c = s.choices.find((x) => String(x.v) === String(v)); return c ? t(c.label) : String(v); }
    if (s.type === 'multi') return (v || []).map((x) => { const c = s.choices.find((y) => y.v === x); return c ? t(c.label) : x; }).join(', ') || '-';
    if (s.type === 'lines') return (v || []).join(' | ') || '-';
    if (s.type === 'fraction') return `${Math.round(Number(v) * 100)}%`;
    return v === '' || v === undefined ? '-' : String(v);
  }
  function change(s) {
    const v = settingValue(s);
    const save = (val) => { const r = catalog.save({ [s.key]: val }); say(r.ok ? t('Settings saved.') : r.error); if (r.ok && s.key === 'language' && ctx.setLanguage) ctx.setLanguage(val); };
    if (s.type === 'bool') return save(!v);
    if (s.type === 'flag') return save(v === s.on ? s.off : s.on);
    if (s.type === 'choice') { const i = s.choices.findIndex((x) => String(x.v) === String(v)); return save(s.choices[(i + 1) % s.choices.length].v); }
    if (s.type === 'language') { const all = ['auto', 'en', 'es', 'pt', 'fr', 'de', 'ja', 'zh', 'hi', 'ar']; return save(all[(all.indexOf(v) + 1) % all.length]); }
    if (s.type === 'multi') { m.open = 'multi'; m.multi = s; m.pick = 0; return; }
    const start = s.secret ? '' : s.type === 'lines' ? (v || []).join(' | ') : s.type === 'fraction' ? String(Math.round(Number(v) * 100)) : String(v === undefined ? '' : v);
    m.input = { label: `${t(s.label)}${s.type === 'lines' ? '  (' + t('separate with |') + ')' : ''}`, text: start, done: (val) => save(s.type === 'lines' ? String(val).split('|') : val) };
  }

  // ---------------------------------------------------------------- the palette (Ctrl+K or /)
  m.recent = [];
  function palRows() {
    const values = catalog.view();
    const all = palette.entries(catalog.catalog, { t: (x) => t(x), values, platform: process.platform, chats: (ctx.chats() || []).map((c) => ({ path: c.path, title: c.title || c.project })) });
    return palette.rank(all, m.pq || '', m.recent).slice(0, 60);
  }
  function palRun(e) {
    m.open = ''; m.recent = palette.used(m.recent, e);
    if (e.kind === 'action') { if (run[e.id]) Promise.resolve(run[e.id]()).catch((x) => say(x.message)); return; }
    if (e.kind === 'chat') { if (ctx.follow) ctx.follow(e.id); return; }
    const s = catalog.catalog.settings.find((x) => x.key === e.id); if (!s) return;
    if (s.type === 'bool' || s.type === 'flag' || s.type === 'choice') return change(s);
    openSetting(s.key); change(s);
  }

  // The undo line: the step runs after `seconds` unless u is pressed; another one first runs the waiting one.
  function undoLine(text, doIt, seconds = 5) {
    if (m.undo) { clearTimeout(m.undo.h); const p = m.undo; m.undo = null; p.doIt(); }
    m.undo = { text, doIt, until: Date.now() + seconds * 1000, h: setTimeout(() => { const p = m.undo; m.undo = null; if (p) p.doIt(); if (ctx.redraw) ctx.redraw(); }, seconds * 1000) };
  }
  // ---------------------------------------------------------------- drawing and keys
  function draw(W, H, fg, C, bold, cut) {
    const lines = [];
    if (m.undo) lines.push(fg(C.approval, cut(`${m.undo.text}  (${Math.max(1, Math.ceil((m.undo.until - Date.now()) / 1000))} s)   ${t('u: undo')}`, W)));
    const title = { past: `${t('Past chats')}${m.pastQ ? ': ' + m.pastQ : ''}  (${t('/: find   Enter opens   Esc closes')})`, buttons: t('Buttons (Enter runs, Esc closes)'), settings: t('Settings (Enter changes, Esc closes)'), prompts: t('Quick prompts (Enter sends, Esc closes)'), later: t('Send later'), text: '', pickSnap: t('Undo a task (put files back)...'), lib: t('Prompt library'), quick: t('Quick replies (Enter sends)'), marks: t('Timeline (Enter at one of your messages: put the files back to then)'), changes: t('Changes of the last task'), multi: '' }[m.open];
    if (m.input) {
      lines.push(fg(C.blue, '─'.repeat(W)));
      lines.push(bold(fg(C.text, cut(m.input.label, W))));
      lines.push(fg(C.text, '› ' + cut(m.input.text, W - 4)) + fg(C.blue, '█'));
      lines.push(fg(C.dimmer, t('Enter: OK   Esc: cancel')));
      return lines;
    }
    if (m.confirm) { lines.push(fg(C.approval, '─'.repeat(W))); lines.push(bold(fg(C.text, cut(m.confirm.text, W)))); return lines; }
    if (!m.open) return lines;
    lines.push(fg(C.blue, '─'.repeat(W)));
    if (m.open === 'palette') {
      lines.push(bold(fg(C.text, t('Type to find a button, setting or chat'))));
      lines.push(fg(C.text, '› ' + cut(m.pq, W - 4)) + fg(C.blue, '█'));
      const found = palRows(); const room = Math.max(3, H - 5);
      if (!found.length) lines.push(fg(C.dim, t('No match')));
      const start = Math.max(0, Math.min(m.pick - Math.floor(room / 2), found.length - room));
      found.slice(start, start + room).forEach((e, k) => {
        const i = start + k; const st = e.kind === 'setting' && e.type === 'bool' ? '  ' + fg(C.blue, t(e.state ? 'on' : 'off')) : '';
        lines.push(`${i === m.pick ? fg(C.blue, '›') : ' '} ${cut(e.label, W - 18)}${st}  ${fg(C.dimmer, e.hint)}`);
      });
      lines.push(fg(C.dimmer, t('Enter: run   Up/Down: choose   Esc: close')));
      return lines;
    }
    if (title) lines.push(bold(fg(C.text, title)));
    let items;
    if (m.open === 'text') { const [head, ...rest] = m.out; lines.push(bold(fg(C.text, cut(head, W)))); for (const l of rest.slice(0, Math.max(3, H - 6))) lines.push(fg(C.text, cut(l, W))); lines.push(fg(C.dimmer, m.onEnter ? t('Enter: OK   Esc: cancel') : t('Esc closes'))); return lines; }
    if (m.open === 'buttons' || m.open === 'settings') items = rows().map((r) => r.head ? { head: r.head } : r.more ? { text: fg(C.blue, r.text) } : r.mode ? { text: r.text } : { text: r.a ? t(r.a.only === 'phoneApp' ? r.a.elsewhere : r.a.label) + (r.a && IN_BROWSER[r.a.id] ? fg(C.dimmer, '  (' + t('opens in the browser player') + ')') : '') : `${t(r.s.label)}  ${fg(C.blue, shown(r.s, settingValue(r.s)))}` });
    else if (m.open === 'prompts') items = [...((catalog.view().prompts) || []).map((p, i) => ({ text: `${i + 1}  ${p}` })), { text: t('Change these...') }];
    else if (m.open === 'later') items = [{ text: t('Send when this chat finishes') }, { text: t('Send at a time...') }];
    else if (m.open === 'pickSnap') items = m.snaps.map((s) => ({ text: `${new Date(s.time).toLocaleString()}  ${s.label || ''}` }));
    else if (m.open === 'lib') items = m.lib.map((p) => ({ text: `${t(p.title)}:  ${p.text}` }));
    else if (m.open === 'past') items = m.past.map((p) => ({ text: `${p.title}  ${fg(C.dimmer, `${p.project} · ${new Date(p.changed).toLocaleString()}`)}` }));
    else if (m.open === 'quick') items = m.quick.map((q) => ({ text: t(q) }));
    else if (m.open === 'marks') { const TL = require('./timeline.js'); items = m.marks.map((x) => ({ text: `${x.item.time ? new Date(x.item.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '  ' : ''}${t(TL.LABEL[x.kind])}${x.item.text ? ': ' + String(x.item.text).replace(/\s+/g, ' ').slice(0, 70) : ''}` })); }
    else if (m.open === 'changes') items = (m.changes.files || []).map((f) => ({ text: `${f.status === 'added' ? t('new') : f.status === 'deleted' ? t('deleted') : t('changed')}  ${f.file}  +${f.plus} -${f.minus}${f.kept ? '  (' + t('Kept') + ')' : ''}` }));
    else if (m.open === 'multi') { lines.push(bold(fg(C.text, t(m.multi.label)))); const v = settingValue(m.multi) || []; items = m.multi.choices.map((c) => ({ text: `${v.includes(c.v) ? '[x]' : '[ ]'} ${t(c.label)}` })); }
    if (!items.length) items = [{ head: t('Nothing changed since then.') }];
    const room = Math.max(4, H - lines.length - 2);
    const start = Math.max(0, Math.min(m.pick - Math.floor(room / 2), items.length - room));
    items.slice(start, start + room).forEach((it, k) => {
      const i = start + k;
      if (it.head) lines.push(fg(C.dim, bold(cut(it.head, W))));
      else lines.push(`${i === m.pick ? fg(C.blue, '›') : ' '} ${cut(it.text, W - 3)}`);
    });
    if (m.open === 'changes') lines.push(fg(C.dimmer, t('Enter: put back this file   k: keep   Esc closes')));
    if (m.open === 'settings') lines.push(fg(C.dimmer, cut(t('/: find   r: default   R: all defaults   Esc closes'), W)));
    return lines;
  }
  const count = () => (m.open === 'buttons' || m.open === 'settings' ? rows().length : m.open === 'prompts' ? (catalog.view().prompts || []).length + 1 : m.open === 'later' ? 2 : m.open === 'pickSnap' ? m.snaps.length : m.open === 'marks' ? m.marks.length : m.open === 'lib' ? m.lib.length : m.open === 'past' ? m.past.length : m.open === 'quick' ? m.quick.length : m.open === 'changes' ? (m.changes.files || []).length : m.open === 'multi' ? m.multi.choices.length : 0);
  const isHead = (i) => (m.open === 'buttons' || m.open === 'settings') && rows()[i] && rows()[i].head;
  function move(d) { const n = count(); if (!n) return; let i = m.pick; do { i = Math.max(0, Math.min(n - 1, i + d)); } while (isHead(i) && i > 0 && i < n - 1); if (!isHead(i)) m.pick = i; }
  // Returns true when the key was for a menu or the typing line.
  function key(k) {
    if (m.input) {
      if (k === '\x1b') { m.input = null; return true; }
      if (k === '\r' || k === '\n') { const i = m.input; m.input = null; Promise.resolve(i.done(i.text.trim())).catch((e) => say(e.message)); return true; }
      if (k === '\x7f' || k === '\b') { m.input.text = m.input.text.slice(0, -1); return true; }
      if (m.input.history && (k === '\x1b[A' || k === '\x1b[B')) { const h = readHist(); if (!h.length) return true; if (m.histAt === undefined || m.histAt < 0) { m.histDraft = m.input.text; m.histAt = h.length; } m.histAt = Math.max(0, Math.min(h.length, m.histAt + (k === '\x1b[A' ? -1 : 1))); m.input.text = m.histAt >= h.length ? m.histDraft : h[m.histAt]; if (m.histAt >= h.length) m.histAt = -1; return true; }
      if (k >= ' ' && !k.startsWith('\x1b')) { m.input.text += k; return true; }
      return true;
    }
    if (m.confirm) { const c = m.confirm; m.confirm = null; if (k === 'y' || k === 'Y') c.yes(); return true; }
    if (m.undo && k === 'u') { friction('undo', m.undo.text); clearTimeout(m.undo.h); m.undo = null; say(t('Not done.')); return true; }
    if (m.open === 'palette') {
      if (k === '\x1b' || k === '\x0b') { m.open = ''; return true; }
      if (k === '\x1b[A' || k === '\x1b[B') { const n = palRows().length; if (n) m.pick = (m.pick + (k === '\x1b[B' ? 1 : -1) + n) % n; return true; }
      if (k === '\r' || k === '\n') { const e = palRows()[m.pick]; if (e) palRun(e); else { if (m.pq) friction('noMatch', m.pq); m.open = ''; } return true; }
      if (k === '\x7f' || k === '\b') { m.pq = m.pq.slice(0, -1); m.pick = 0; return true; }
      if (k >= ' ' && !k.startsWith('\x1b')) { m.pq += k; m.pick = 0; }
      return true;
    }
    if (!m.open) {
      if (k === '\x0b' || k === '/') { run.palette(); return true; }
      if (k === '?' || k === '\x1bOP' || k === '\x1b[11~') { run.shortcuts(); return true; }
      if (k === 'm') { m.open = 'buttons'; m.pick = 1; return true; }
      if (k === 'o') { run.settings(); return true; }
      if (k === 'w') { run.send(); return true; }
      return false;
    }
    if (m.open === 'settings') {
      if (k === '\x1b' && m.sq) { m.sq = ''; m.pick = firstSetting(); return true; }
      if (k === '/' || k === 'f') { m.input = { label: t('Find a setting'), text: m.sq || '', done: (v) => { m.sq = v; m.pick = firstSetting(); if (v && !settingsList().some((r) => r.s)) friction('settingNoMatch', v); } }; return true; }
      if (k === 'r') { const r = rows()[m.pick]; if (r && r.s) resetOne(r.s); return true; }
      if (k === 'R') { m.confirm = { text: `${t('Reset to defaults')}? (${t('your own texts, such as topics and prompts, are kept')}) (y/n)`, yes: resetAll }; return true; }
    }
    // Past chats: / finds (words or project), Enter opens.
    if (m.open === 'past' && (k === '/' || k === 'f')) { m.input = { label: t('Find a chat by its words or project'), text: m.pastQ || '', done: (v) => { m.pastQ = v; m.past = ctx.pastList(v).items; m.open = 'past'; m.pick = 0; } }; return true; }
    if (k === '\x1b' || k === 'q') { m.open = ''; m.onEnter = null; m.sq = ''; return true; }
    if (k === '\x1b[A' || k === 'k' && m.open !== 'changes') { move(-1); return true; }
    if (k === '\x1b[B' || k === 'j') { move(1); return true; }
    if (k === 'k' && m.open === 'changes') { const f = m.changes.files[m.pick]; if (f) { smart().keepFile(m.changes.id, f.file); m.changes = smart().changes(m.changes.id); } return true; }
    if (k !== '\r' && k !== '\n' && k !== ' ') return true;
    const was = m.open;
    if (was === 'text') { m.open = ''; if (m.onEnter) { const f = m.onEnter; m.onEnter = null; f(); } return true; }
    if (was === 'buttons') { const r = rows()[m.pick]; m.open = ''; if (r && r.a && run[r.a.id]) Promise.resolve(run[r.a.id]()).catch((e) => say(e.message)); return true; }
    if (was === 'settings') { const r = rows()[m.pick]; if (r && r.more) m.adv = !m.adv; else if (r && r.mode) useMode(r.mode); else if (r && r.s) change(r.s); return true; }
    if (was === 'prompts') { const p = (catalog.view().prompts || []); m.open = ''; if (m.pick < p.length) sendText(p[m.pick]); else openSetting('prompts'); return true; }
    if (was === 'later') { m.open = ''; (m.pick ? run.queueTime : run.queueFinish)(); return true; }
    if (was === 'lib') { const p = m.lib[m.pick]; m.open = ''; if (p) run.send(p.text.replace('___', '')); return true; }
    if (was === 'past') { const p = m.past[m.pick]; m.open = ''; if (p && ctx.openPast) ctx.openPast(p); return true; }
    if (was === 'quick') { const q = m.quick[m.pick]; m.open = ''; if (q) sendText(q); return true; }
    if (was === 'marks') {
      const x = m.marks[m.pick]; if (!x) return true;
      if (x.kind !== 'ask' || !x.item.time) { say(t('Only at one of your messages can the files be put back.')); return true; }
      const snap = require('./timeline.js').snapshotAt(smart().snapshots(chatCwd()), x.item.time);
      if (!snap) { say(t('No snapshot was saved at that moment (only git projects get them).')); return true; }
      let p = {}; try { p = smart().undoPreview(snap.id) || {}; } catch (e) { say(e.message); return true; }
      if (p.same) { say(t('Nothing to undo: the files are already as they were then.')); return true; }
      const n = (p.willRestore || []).length + (p.willRecreate || []).length + (p.willRemove || []).length;
      m.open = ''; undoLine(t('Putting {n} files back to how they were at that message').replace('{n}', n), () => { try { const r = smart().undo(snap.id); say(t('Undone: {r} files put back, {d} removed.', { r: r.restored, d: r.removed })); } catch (e) { say(e.message); } });
      return true;
    }
    if (was === 'pickSnap') { const s = m.snaps[m.pick]; m.open = ''; m.confirm = { text: `${t('Undo a task (put files back)...').replace(/\.\.\.$/, '')}: ${new Date(s.time).toLocaleString()}? (y/n)`, yes: () => { try { const r = smart().undo(s.id); say(t('Undone: {r} files put back, {d} removed.', { r: r.restored, d: r.removed })); } catch (e) { say(e.message); } } }; return true; }
    // No y/n question: it happens after 5 s unless u is pressed (Phase 4, the same as the window players).
    if (was === 'changes') { const f = m.changes.files[m.pick]; if (!f) return true; const id = m.changes.id; undoLine(t('Putting back {x} as it was before the task').replace('{x}', f.file), () => { try { smart().putBack(id, f.file); say(t('Put back') + ' ' + f.file); if (m.changes && m.changes.id === id) m.changes = smart().changes(id); } catch (e) { say(e.message); } }); return true; }
    if (was === 'multi') { const s = m.multi; const v = (settingValue(s) || []).slice(); const c = s.choices[m.pick].v; const i = v.indexOf(c); if (i >= 0) v.splice(i, 1); else v.push(c); const r = catalog.save({ [s.key]: v }); if (!r.ok) say(r.error); return true; }
    return true;
  }
  return { draw, key, isOpen: () => !!(m.open || m.input || m.confirm || m.undo), state: m, run, list, settingsList, undoLine };
}

module.exports = { create, IN_BROWSER };
