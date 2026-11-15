// The browser / phone player's buttons and settings from the shared list
// (catalog.json), so this page has every button and setting the Windows window
// has (2026-11-08). Runs after the page's main script and uses its names
// (S, prefs, store, t, post, toast, openMenu, sheet, ...). Every button carries
// data-act="<catalog id>"; selftest/parity_test.js checks that each one is on
// screen (or one tap away in the More menu) at every width and in every view.
'use strict';
let CAT = null;            // { groups, settings, actions, values, local, platform }
const ACT = {};            // catalog id -> what the button does
const attached = [];       // { name, path } of files going with the next message
let browseWeb = false;

async function loadCatalog() {
  // A failed or odd answer (flaky phone link, player restarting) keeps the list already known:
  // before 2026-11-15 one failed refresh emptied the Smart menu and the Settings sheet.
  try { const r = await fetch('/settings?t=' + encodeURIComponent(key)); const j = r.ok ? await r.json() : null; if (j && Array.isArray(j.actions)) CAT = j; } catch {}
  return CAT;
}
const label = (id) => { const a = CAT && CAT.actions.find((x) => x.id === id); return a ? t(a.label) : id; };
const local = () => !CAT || CAT.local !== false;
const onlyHere = () => { toast(t('Only on the computer itself')); };

// ------------------------------------------------ device settings (this browser / phone)
// Kept in this browser; the computer's own value is the starting point.
const DEVICE_MAP = { sound: 'sound', theme: 'theme', textScale: 'scale', shareMode: 'share' };
function devGet(k) {
  if (k === 'language') return store.get('lang', 'auto');
  if (k === 'chatList') return store.get('chatList', prefs.list ? 'auto' : 'off');
  if (DEVICE_MAP[k]) return prefs[DEVICE_MAP[k]];
  const d = CAT && CAT.values ? CAT.values[k] : undefined;
  return store.get('set.' + k, d);
}
function devSet(k, v) {
  if (k === 'language') { store.set('lang', v); LANG = pickLang(v); applyLanguage(); return; }
  if (k === 'chatList') { store.set('chatList', v); prefs.list = v !== 'off'; store.set('list', prefs.list); return; }
  if (DEVICE_MAP[k]) { prefs[DEVICE_MAP[k]] = v; store.set(DEVICE_MAP[k], v); return; }
  store.set('set.' + k, v);
}

// ------------------------------------------------ the Settings sheet (all of catalog.json)
function fieldHtml(s, v) {
  const id = 'cs_' + s.key; const dis = s.localOnly && !local() ? ' disabled' : '';
  const note = s.localOnly && !local() ? '<span class="desc"> ' + esc(t('Only on the computer itself')) + '</span>' : '';
  const help = s.help ? '<div class="desc">' + esc(t(s.help)) + '</div>' : '';
  const tests = s.test ? ' <button class="btn" data-settest="' + esc(s.test) + '"' + dis + '>' + esc(t('Test')) + '</button>' : '';
  switch (s.type) {
    case 'bool': return '<label class="opt" data-setting="' + s.key + '"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + dis + '><span>' + esc(t(s.label)) + note + '</span></label>' + help;
    case 'flag': return '<label class="opt" data-setting="' + s.key + '"><input type="checkbox" id="' + id + '"' + (v === s.on ? ' checked' : '') + dis + '><span>' + esc(t(s.label)) + note + '</span></label>' + help;
    case 'choice': case 'language': {
      const list = s.type === 'language' ? [{ v: 'auto', label: 'Automatic' }, ...Object.keys(LANGS).map((l) => ({ v: l, label: LANGS[l], raw: true }))] : s.choices;
      return '<div class="srow" data-setting="' + s.key + '"><span>' + esc(t(s.label)) + '</span><select id="' + id + '"' + dis + '>' + list.map((c) => '<option value="' + esc(c.v) + '"' + (String(c.v) === String(v) ? ' selected' : '') + '>' + esc(c.raw ? c.label : t(c.label)) + '</option>').join('') + '</select>' + tests + '</div>' + help;
    }
    case 'multi': return '<div class="srow col" data-setting="' + s.key + '"><span>' + esc(t(s.label)) + note + '</span>' + s.choices.map((c) => '<label class="opt sub"><input type="checkbox" data-multi="' + s.key + '" value="' + esc(c.v) + '"' + ((v || []).includes(c.v) ? ' checked' : '') + dis + '><span>' + esc(t(c.label)) + '</span></label>').join('') + '</div>';
    case 'lines': return '<div class="srow col" data-setting="' + s.key + '"><span>' + esc(t(s.label)) + note + '</span><textarea id="' + id + '" rows="4"' + dis + '>' + esc((v || []).join('\n')) + '</textarea></div>';
    case 'fraction': return '<div class="srow" data-setting="' + s.key + '"><span>' + esc(t(s.label)) + '</span><input type="number" id="' + id + '" min="' + s.min + '" max="' + s.max + '" value="' + Math.round(Number(v) * 100) + '"' + dis + '></div>';
    case 'percent': case 'number': return '<div class="srow" data-setting="' + s.key + '"><span>' + esc(t(s.label)) + '</span><input type="number" id="' + id + '" min="' + (s.min || 0) + '" max="' + (s.max || 100) + '" step="' + (s.decimals ? '0.01' : '1') + '" value="' + esc(v === 0 && s.type === 'percent' ? '' : v) + '"' + dis + '>' + note + '</div>' + help;
    case 'time': return '<div class="srow" data-setting="' + s.key + '"><span>' + esc(t(s.label)) + '</span><input type="text" inputmode="numeric" placeholder="22:00" id="' + id + '" value="' + esc(v) + '"' + dis + '></div>' + help;
    default: return '<div class="srow col" data-setting="' + s.key + '"><span>' + esc(t(s.label)) + note + '</span><div class="srow"><input type="' + (s.secret ? 'password' : 'text') + '" id="' + id + '" value="' + esc(v) + '"' + dis + ' autocomplete="off" spellcheck="false">' + tests + '</div></div>';
  }
}
function fieldValue(s) {
  const el = $('cs_' + s.key);
  if (s.type === 'multi') return [...document.querySelectorAll('[data-multi="' + s.key + '"]')].filter((i) => i.checked).map((i) => i.value);
  if (!el) return undefined;
  if (s.type === 'bool') return el.checked;
  if (s.type === 'flag') return el.checked ? s.on : s.off;
  if (s.type === 'choice') { const c = s.choices.find((x) => String(x.v) === el.value); return c ? c.v : el.value; }
  if (s.type === 'lines') return el.value.split('\n');
  if (s.type === 'fraction') return Number(el.value);
  return el.value;
}
// Simpler Settings (Phase 3): the 8 basic ones first (catalog "basic"), the rest
// behind "Show all settings", a find box on top, and Reset to defaults (fills the
// defaults in; your own texts such as topics and prompts are kept; Save keeps it).
const valueNow = (s) => (s.scope === 'device' ? devGet(s.key) : CAT.values[s.key]);
const keptOnReset = (s) => s.type === 'text' || s.type === 'lines';
function itemHtml(s) {
  let h = fieldHtml(s, valueNow(s));
  for (const inl of CAT.settings.filter((x) => x.inline === s.key)) h += fieldHtml(inl, valueNow(inl));
  const words = [s.label, s.help, ...(s.choices || []).map((c) => c.label)].filter(Boolean).map((x) => x + ' ' + t(x)).join(' ');
  return '<div class="sitem" data-find="' + esc(words.toLowerCase()) + '">' + h + '</div>';
}
async function settingsSheet(focusKey) {
  await loadCatalog();
  if (!CAT) return toast(t('The player has stopped. Start it again.'));
  let h = '<h3>' + esc(t('Settings')) + '</h3><div class="desc">' + esc(t('Settings marked as this device are kept in this browser; the others are shared by every player.')) + '</div>';
  h += '<input type="search" id="setFind" class="setfind" placeholder="' + esc(t('Find a setting')) + '" aria-label="' + esc(t('Find a setting')) + '" autocomplete="off" spellcheck="false">';
  // One-click modes: each changes a few settings at once and saves at once (the one now in use is ticked).
  if ((CAT.modes || []).length) h += '<div class="sgroup" id="setModes"><h4>' + esc(t('One-click modes')) + '</h4><div class="modes">' + CAT.modes.map((m) => '<button class="btn mode' + (modeOn(m) ? ' on' : '') + '" data-mode="' + esc(m.id) + '" title="' + esc(t(m.help)) + '" aria-pressed="' + modeOn(m) + '">' + (modeOn(m) ? '✓ ' : '') + esc(t(m.label)) + '</button>').join('') + '</div><div class="desc" id="modeHelp">' + esc(CAT.modes.filter(modeOn).map((m) => t(m.help)).join(' · ')) + '</div></div>';
  // Log out, easy to find (the app: this phone; elsewhere: every phone, with a new key).
  const lo = CAT.actions.find((a) => a.id === 'logout');
  h += '<div class="row"><button class="btn danger" data-act="logout" id="setLogout">' + esc(t(inApp ? lo.label : lo.elsewhere).replace(/\.\.\.$/, '')) + '</button></div>';
  const top = CAT.settings.filter((s) => !s.inline);
  h += '<div class="sgroup" id="setBasic"><h4>' + esc(t('The basics')) + '</h4>' + top.filter((s) => s.basic).map(itemHtml).join('') + '</div>';
  h += '<div class="row"><button class="btn" id="setAdv" aria-expanded="false"></button></div><div id="setMore" hidden>';
  for (const g of CAT.groups) {
    const items = top.filter((s) => s.group === g.id && !s.basic);
    if (!items.length) continue;
    h += '<div class="sgroup"><h4>' + esc(t(g.label)) + '</h4>' + items.map(itemHtml).join('');
    if (g.id === 'prompts') h += '<div class="row"><button class="btn" data-settest="plugins">' + esc(t('Open plugins folder')) + '</button></div>';
    h += '</div>';
  }
  h += '</div><div class="desc" id="setNone" hidden>' + esc(t('No setting matches')) + '</div>';
  h += '<div class="msg" id="setMsg"></div><div class="row sticky"><button class="btn main" id="setSave">' + esc(t('Save')) + '</button><button class="btn" data-sheet="close">' + esc(t('Cancel')) + '</button><button class="btn" id="setReset">' + esc(t('Reset to defaults')) + '</button></div>';
  sheet(h);
  $('sheetPanel').classList.add('settings');
  const focusBasic = focusKey && (CAT.settings.find((s) => s.key === focusKey) || {}).basic;
  showAdvanced(focusKey && !focusBasic ? true : store.get('setAdv', false));
  $('setAdv').onclick = () => { showAdvanced($('setMore').hidden); store.set('setAdv', !$('setMore').hidden); };
  $('setFind').oninput = findSetting;
  $('setReset').onclick = resetSettings;
  for (const b of document.querySelectorAll('#setModes [data-mode]')) b.onclick = () => useMode(b.dataset.mode);
  if (focusKey) { const el = document.querySelector('[data-setting="' + focusKey + '"]'); if (el) el.scrollIntoView({ block: 'center' }); }
}
function showAdvanced(on) {
  $('setMore').hidden = !on;
  const b = $('setAdv'); b.setAttribute('aria-expanded', String(!!on));
  b.textContent = on ? t('Show fewer settings') : t('Show all settings ({n} more)').replace('{n}', CAT.settings.filter((s) => !s.inline && !s.basic).length);
}
function findSetting() {
  const q = $('setFind').value.trim().toLowerCase();
  const items = [...document.querySelectorAll('#sheet .sitem')];
  for (const it of items) it.hidden = !!q && !q.split(/\s+/).every((w) => it.dataset.find.includes(w));
  for (const g of document.querySelectorAll('#sheet .sgroup')) g.hidden = !!q && !g.querySelector('.sitem:not([hidden])');
  if (q) { $('setMore').hidden = false; $('setAdv').parentElement.hidden = true; } else { $('setAdv').parentElement.hidden = false; showAdvanced(store.get('setAdv', false)); }
  $('setNone').hidden = !q || items.some((it) => !it.hidden);
  clearTimeout(findSetting.h); if (q && !$('setNone').hidden && window.mirrorFriction) findSetting.h = setTimeout(() => window.mirrorFriction('settingNoMatch', q), 1500);
}
function setField(s, v) {
  const el = $('cs_' + s.key);
  if (s.type === 'multi') { for (const i of document.querySelectorAll('[data-multi="' + s.key + '"]')) i.checked = (v || []).includes(i.value); return; }
  if (!el || el.disabled) return;
  if (s.type === 'bool') el.checked = !!v;
  else if (s.type === 'flag') el.checked = v === s.on;
  else if (s.type === 'fraction') el.value = Math.round(Number(v) * 100);
  else if (s.type === 'percent') el.value = v === 0 ? '' : v;
  else el.value = String(v);
}
const settingOf = (k) => CAT.settings.find((s) => s.key === k);
// Lists compared without their order (an unsaved default may not be in the list's own order).
const sameValue = (a, b) => JSON.stringify(Array.isArray(a) ? [...a].sort() : a) === JSON.stringify(Array.isArray(b) ? [...b].sort() : b);
function modeOn(m) { return Object.entries(m.set || {}).every(([k, v]) => sameValue(valueNow(settingOf(k)), v)); }
// Shared settings go to every player; device ones stay in this browser (as Save does).
async function useMode(id) {
  const m = (CAT.modes || []).find((x) => x.id === id); if (!m) return;
  const shared = {}; const dev = {};
  for (const [k, v] of Object.entries(m.set)) { const s = settingOf(k); if (!s || (s.localOnly && !local())) continue; (s.scope === 'device' ? dev : shared)[k] = v; }
  if (Object.keys(shared).length) { const r = await post('/settings', { values: shared }); if (!r.ok) { if ($('setMsg')) $('setMsg').textContent = r.error; return; } }
  for (const [k, v] of Object.entries(dev)) devSet(k, v);
  await loadCatalog(); setPrefs(); applyView(); hotkeysChanged();
  toast(t('Mode on: {x}').replace('{x}', t(m.label)));
  if ($('sheet').classList.contains('on') && $('setModes')) { const q = $('setFind').value; await settingsSheet(); if (q) { $('setFind').value = q; findSetting(); } }
}
function resetSettings() {
  for (const s of CAT.settings) if (!keptOnReset(s) && !(s.localOnly && !local())) setField(s, s.default);
  $('setMsg').textContent = t('Defaults filled in (your own texts, such as topics and prompts, are kept). Press Save to keep them.');
}
async function saveSettings() {
  const shared = {}; const dev = {};
  for (const s of CAT.settings) {
    if (s.localOnly && !local()) continue;
    const v = fieldValue(s); if (v === undefined) continue;
    if (s.scope === 'device') dev[s.key] = v; else shared[s.key] = v;
  }
  const r = await post('/settings', { values: shared });
  if (!r.ok) { $('setMsg').textContent = r.error; return; }
  for (const [k, v] of Object.entries(dev)) devSet(k, v);
  await loadCatalog(); setPrefs(); applyView(); hotkeysChanged();
  closeSheet(); toast(t('Settings saved.'));
}

// ------------------------------------------------ alerts on this device (sound, notification, flash, shake, speech, dot)
const plainAlert = alertUser;
alertUser = function (kind, text) {
  if (S && S.quiet && S.quiet.now && !(kind === 'approval' && S.quiet.approval)) return;
  if (kind === 'approval' && devGet('alertOnAsk') === false) return;
  plainAlert(kind, text);
  if (devGet('toast') && 'Notification' in window && Notification.permission === 'granted' && !document.hidden) { try { new Notification('Mirror for Claude', { body: text, tag: 'mirror-' + kind, icon: typeof LOGO_PNG === 'string' ? LOGO_PNG : undefined }); } catch {} }
  if (devGet('flash') && document.hidden) flashTitle(text);
  if (devGet('nudge')) { document.body.classList.remove('nudge'); void document.body.offsetWidth; document.body.classList.add('nudge'); }
  if (devGet('speak') && window.speechSynthesis) { try { const u = new SpeechSynthesisUtterance(text); u.lang = navigator.language || 'en-US'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch {} }
};
function flashTitle(text) {
  clearInterval(flashTitle.h); let n = 0; const base = document.title;
  flashTitle.h = setInterval(() => { document.title = n++ % 2 ? base : '● ' + text.slice(0, 40); if (!document.hidden || n > 40) { clearInterval(flashTitle.h); document.title = base; } }, 700);
}
// The coloured dot (the Windows tray dot): this page's tab / app icon.
let dotWas = '';
function drawDot() {
  if (!S) return;
  const on = devGet('trayIcon') !== false;
  const need = S.permission || S.question || S.chats.some((c) => c.state === 'approval' || c.state === 'failed');
  const colour = !on ? '' : need ? '#F14C4C' : S.chats.some((c) => c.state === 'working' || c.state === 'compacting') ? '#3794FF' : S.chats.some((c) => c.state === 'done') ? '#89D185' : '';
  if (colour === dotWas) return; dotWas = colour;
  let link = document.querySelector('link[rel=icon]'); if (!link) { link = document.createElement('link'); link.rel = 'icon'; document.head.appendChild(link); }
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><text x="3" y="25" font-size="26" fill="#D97757">✻</text>' + (colour ? '<circle cx="25" cy="7" r="6" fill="' + colour + '" stroke="#252526" stroke-width="2"/>' : '') + '</svg>';
  link.href = 'data:image/svg+xml,' + encodeURIComponent(svg);
}

// ------------------------------------------------ views: normal / chat / compact (as the Windows window)
function applyView() {
  const v = devGet('view') || 'normal';
  document.body.classList.toggle('view-chat', v === 'chat');
  document.body.classList.toggle('view-compact', v === 'compact');
  document.body.classList.toggle('labels', !!devGet('buttonLabels'));
  document.body.classList.toggle('nousage', devGet('usageBar') === false);
  document.body.classList.toggle('readable', !!devGet('readableFont'));
  // Simple English (Phase 7): the words come with the settings list; the page redraws its labels when it changes.
  const simple = !!devGet('simpleEnglish') && !!(CAT && CAT.simple);
  if (CAT && CAT.simple) window.SIMPLE = CAT.simple;
  if (simple !== !!window.SIMPLE_ON) { window.SIMPLE_ON = simple; if (LANG === 'en' && typeof applyLanguage === 'function') applyLanguage(); }
  fitTop();
}
function nextView() { const order = ['normal', 'chat', 'compact']; const v = order[(order.indexOf(devGet('view') || 'normal') + 1) % 3]; devSet('view', v); applyView(); toast(t('View') + ': ' + t({ normal: 'Normal', chat: 'Chat only', compact: 'Compact' }[v])); }

// ------------------------------------------------ top bar: new buttons + More (⋯) when the bar is too narrow
// The bar is the design's (Figma "Mini player everywhere", section 5): chat list,
// Smart menu, settings, tiny, close, in every player. Dashboard, quick prompts,
// snip and phone are at the top of the Smart menu (catalog place "smart").
function buildTop() {
  $('bNew').onclick = () => ACT.newChat();
  for (const [id, el] of [['newChat', 'bNew'], ['chats', 'bList'], ['smart', 'bMenu'], ['settings', 'bGear'], ['tiny', 'bTiny'], ['close', 'bClose']]) $(el).dataset.act = id;
}
function fitTop() {}

// ------------------------------------------------ message box: attach menu, model, mode, stop, memory
function buildMessageBox() {
  const plus = $('bPlus'); plus.dataset.act = 'attach'; plus.title = t('Add a picture, a file or web browsing to your message'); plus.setAttribute('aria-label', plus.title);
  plus.onclick = (e) => { e.stopPropagation(); openMenu(plus, ['attachFiles', 'attachCopied', 'mention', 'webSearch'].map((id) => ({ id, label: (id === 'webSearch' && browseWeb ? '✓ ' : '') + label(id), run: () => ACT[id]() }))); };
  $('bSlash').dataset.act = 'slash'; $('bMic').dataset.act = 'mic'; $('bSend').dataset.act = 'send';
  const chip = $('chip'); chip.dataset.act = 'model'; chip.setAttribute('role', 'button'); chip.tabIndex = 0; chip.title = label('model'); chip.style.cursor = 'pointer'; chip.onclick = () => ACT.model();
  const mode = $('modeBox'); mode.dataset.act = 'mode'; mode.setAttribute('role', 'button'); mode.tabIndex = 0; mode.title = label('mode'); mode.style.cursor = 'pointer'; mode.onclick = () => ACT.mode();
  // The memory ring shows from half full (as before); Send later is in the Smart menu (the design has no button for it).
  $('bLater').hidden = true; $('bLater').style.display = 'none';
  const stop = document.createElement('button'); stop.className = 'go stop'; stop.id = 'bStop'; stop.dataset.act = 'stop'; stop.title = label('stop'); stop.setAttribute('aria-label', label('stop'));
  stop.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1.5" fill="currentColor"/></svg>';
  stop.onclick = () => ACT.stop();
  $('bSend').parentElement.insertBefore(stop, $('bSend'));
  const chips = document.createElement('div'); chips.id = 'attached'; $('mbox').insertBefore(chips, $('mbox').firstChild);
  const file = document.createElement('input'); file.type = 'file'; file.multiple = true; file.id = 'filePick'; file.hidden = true; document.body.appendChild(file);
  file.onchange = async () => { for (const f of file.files) await attachBlob(f, f.name); file.value = ''; };
  // Paste a picture or file into the box; drop files on the page.
  $('msg').addEventListener('paste', async (e) => { const items = [...(e.clipboardData && e.clipboardData.files || [])]; if (!items.length) return; e.preventDefault(); for (const f of items) await attachBlob(f, f.name || 'picture.png'); });
  document.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
  document.addEventListener('drop', async (e) => { if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); for (const f of e.dataTransfer.files) await attachBlob(f, f.name); });
}
document.addEventListener('input', (e) => { if (e.target.id === 'msg') drawStop(); });
// Text put in the box by the page itself (prompt library, hands-free words, a saved draft, history)
// fires no input event: while Claude worked, Send stayed hidden behind Stop with words in the box
// (2026-11-15). Every change of the box's text checks Send / Stop again.
(() => {
  const box = $('msg'); const d = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
  if (box && d && d.set) Object.defineProperty(box, 'value', { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, v); queueMicrotask(() => { try { drawStop(); } catch {} }); } });
})();
function drawAttached() {
  const box = $('attached'); if (!box) return;
  setTimeout(drawStop, 0);
  box.innerHTML = attached.map((a, i) => '<span class="achip" title="' + esc(a.path) + '">' + esc(a.name) + ' <button data-unattach="' + i + '" aria-label="' + esc(t('Remove the attached pictures and files')) + '">×</button></span>').join('') + (browseWeb ? '<span class="achip">' + esc(t('Browse the web  (on)')) + ' <button data-unattach="web" aria-label="' + esc(t('Remove')) + '">×</button></span>' : '');
  box.hidden = !attached.length && !browseWeb;
}
function readAsData(blob) { return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); }); }
async function attachBlob(blob, name) {
  if (attached.length >= 10) return toast(t('At most 10 files at once.'));
  if (blob.size > 20 * 1024 * 1024) return toast(t('That file is too big (at most 20 MB).'));
  const r = await post('/attach', { name, data: await readAsData(blob) });
  if (!r.ok) return toast(r.error);
  attached.push({ name: r.name, path: r.path }); drawAttached();
}
// Text that goes to Claude: the same words as the Windows player adds.
// mirror_web_send.js sends through these two as well (2026-11-15: its own send skipped them and
// pictures, files and "browse the web" were lost).
function composeMessage(typed) {
  let text = String(typed || '').trim();
  if (browseWeb && text) text += '\n\nPlease browse the web for this.';
  if (attached.length) { if (!text) text = 'Please look at the attached file(s).'; text += '\n\nAttached from Mirror for Claude (open these files to see them):' + attached.map((a) => '\n- ' + a.path).join(''); }
  return text;
}
function messageSent() { attached.length = 0; browseWeb = false; drawAttached(); }
const plainSend = sendMessage;
sendMessage = async function () {
  const box = $('msg');
  if (!attached.length && !browseWeb) return plainSend();
  const text = composeMessage(box.value);
  if (!text) return;
  if (!S || !S.canSend) return toast(t('Open VS Code with the Mirror for Claude add-on to send from here.'));
  $('bSend').disabled = true;
  const r = await post('/send', { text });
  $('bSend').disabled = false;
  if (r.ok) { box.value = ''; box.style.height = 'auto'; messageSent(); $('mbox').classList.remove('ready'); toast(t('Sent to Claude')); } else toast(r.error);
};
$('bSend').onclick = () => sendMessage();
async function sendText(text) { if (!S || !S.canSend) return toast(t('Open VS Code with the Mirror for Claude add-on to send from here.')); const r = await post('/send', { text }); toast(r.ok ? t('Sent to Claude') : r.error); return r; }
function drawStop() {
  const mine = S && S.chats.find((c) => c.path === S.followed);
  const working = !!(mine && (mine.state === 'working' || mine.state === 'compacting'));
  // As in Claude's panel: while it works and the box is empty, Stop takes Send's place.
  const typed = !!$('msg').value.trim() || attached.length > 0;
  if ($('bStop')) $('bStop').hidden = !working || typed;
  $('bSend').hidden = working && !typed;
  if ($('ctxText') && !$('ctxText').textContent) $('ctxText').textContent = '–';
}

// ------------------------------------------------ steps: Show the whole step
const plainDrawConv = drawConv;
drawConv = function () {
  plainDrawConv();
  if (!S || !S.items) return;
  // Tool rows are drawn in the order of S.items' tool steps.
  const tools = S.items.filter((i) => i.kind === 'tool');
  const heads = [...document.querySelectorAll('#conv .item .head')];
  heads.forEach((head, n) => {
    const it = tools[n]; const body = head.parentElement;
    if (!it || body.dataset.whole) return;
    body.dataset.whole = '1';
    const pre = body.querySelector('.out pre'); if (!pre) return;
    const long = it.cut || pre.textContent.split('\n').length > 8;
    if (!long) return;
    pre.classList.add('clamp');
    const b = document.createElement('button'); b.className = 'whole'; b.dataset.act = 'details'; b.textContent = t('Show the whole step'); b.title = b.textContent;
    b.onclick = async (e) => {
      e.stopPropagation();
      if (it.cut && !b.dataset.loaded) {
        let r = null; try { r = await (await fetch('/step?id=' + encodeURIComponent(it.id) + '&t=' + encodeURIComponent(key))).json(); } catch {}
        if (!r || !r.ok) return toast(r ? r.error : t('The player has stopped. Start it again.'));
        pre.textContent = r.output; b.dataset.loaded = '1';
      }
      const on = pre.classList.toggle('clamp'); b.textContent = on ? t('Show the whole step') : t('Show less');
    };
    pre.closest('.io').after(b);
  });
};

// ------------------------------------------------ quick prompts
function promptsMenu(anchor) {
  const list = (CAT && CAT.values.prompts) || [];
  openMenu(anchor || $('bMenu'), [...list.map((p, i) => ({ id: 'p' + i, label: (i < 9 ? (i + 1) + '  ' : '   ') + p, run: () => usePrompt(p) })), '-', { id: 'edit', label: t('Change these...'), run: () => settingsSheet('prompts') }]);
}
function usePrompt(p) { const b = $('msg'); b.value = b.value.trim() ? b.value.trimEnd() + ' ' + p : p; b.focus(); b.dispatchEvent(new Event('input', { bubbles: true })); }

// ------------------------------------------------ snip part of the screen (this computer's screen, any browser that can share it)
async function snip() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) return toast(t('This browser cannot take a picture of the screen. Chrome and Edge on a computer can.'));
  let stream;
  try { stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); } catch { return toast(t('No picture taken.')); }
  const v = document.createElement('video'); v.srcObject = stream; v.muted = true; await v.play();
  await new Promise((r) => setTimeout(r, 250));
  const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
  stream.getTracks().forEach((tr) => tr.stop());
  // Drag over the picture to keep a part; Enter keeps it all.
  const ov = document.createElement('div'); ov.id = 'snipper'; ov.innerHTML = '<div class="snipbar">' + esc(t('Drag over the part to keep. Enter keeps all, Esc cancels.')) + '</div>';
  const img = document.createElement('img'); img.src = c.toDataURL('image/png'); ov.appendChild(img);
  const box = document.createElement('div'); box.className = 'snipbox'; ov.appendChild(box);
  document.body.appendChild(ov);
  let a = null;
  const done = async (rect) => {
    ov.remove(); document.removeEventListener('keydown', keys, true);
    if (rect === null) return;
    const sx = c.width / img.clientWidth; const r = rect || { x: 0, y: 0, w: img.clientWidth, h: img.clientHeight };
    const out = document.createElement('canvas'); out.width = Math.max(1, Math.round(r.w * sx)); out.height = Math.max(1, Math.round(r.h * sx));
    out.getContext('2d').drawImage(c, r.x * sx, r.y * sx, out.width, out.height, 0, 0, out.width, out.height);
    const blob = await new Promise((ok) => out.toBlob(ok, 'image/png'));
    await attachBlob(blob, 'snip.png'); toast(t('Picture added to your message'));
  };
  const keys = (e) => { if (e.key === 'Escape') { e.preventDefault(); done(null); } else if (e.key === 'Enter') { e.preventDefault(); done(); } };
  document.addEventListener('keydown', keys, true);
  const pos = (e) => { const b = img.getBoundingClientRect(); return { x: Math.min(Math.max(0, e.clientX - b.left), b.width), y: Math.min(Math.max(0, e.clientY - b.top), b.height) }; };
  ov.onpointerdown = (e) => { a = pos(e); box.style.display = 'block'; };
  ov.onpointermove = (e) => { if (!a) return; const p = pos(e); const b = img.getBoundingClientRect(); Object.assign(box.style, { left: b.left + Math.min(a.x, p.x) + 'px', top: b.top + Math.min(a.y, p.y) + 'px', width: Math.abs(p.x - a.x) + 'px', height: Math.abs(p.y - a.y) + 'px' }); };
  ov.onpointerup = (e) => { if (!a) return; const p = pos(e); const r = { x: Math.min(a.x, p.x), y: Math.min(a.y, p.y), w: Math.abs(p.x - a.x), h: Math.abs(p.y - a.y) }; a = null; done(r.w > 4 && r.h > 4 ? r : undefined); };
}

// ------------------------------------------------ dashboard (files, tasks, usage, chats, project)
let dashTab = 'files';
async function dashSheet(tab) {
  dashTab = tab || dashTab;
  const tabs = [['files', 'Files'], ['tasks', 'Tasks'], ['usage', 'Usage'], ['sessions', 'Chats'], ['project', 'Project']];
  sheet('<h3>' + esc(t('Claude Dashboard')) + '</h3><div class="tabs">' + tabs.map(([k, n]) => '<button class="btn' + (k === dashTab ? ' main' : '') + '" data-dash="' + k + '">' + esc(t(n)) + '</button>').join('') + '</div><div id="dashBody" class="msg">' + esc(t('Checking...')) + '</div>');
  let d; try { d = await (await fetch('/dashboard?tab=' + dashTab + '&t=' + encodeURIComponent(key))).json(); } catch { d = null; }
  const body = $('dashBody'); if (!body) return;
  if (!d) { body.textContent = t('The player has stopped. Start it again.'); return; }
  const rowH = (a, b, cls) => '<div class="drow ' + (cls || '') + '"><div>' + esc(a) + '</div>' + (b ? '<div class="desc">' + esc(b) + '</div>' : '') + '</div>';
  let h = '';
  if (dashTab === 'files') {
    if (!d.files.length) h = rowH(t('No files read or changed in this chat yet.'));
    const ch = d.files.filter((f) => f.changed); const rd = d.files.filter((f) => !f.changed);
    if (ch.length) h += '<h4>' + esc(t('Changed')) + ' (' + ch.length + ')</h4>' + ch.map((f) => rowH(f.path.split(/[\\/]/).pop(), f.path + ' · ' + f.changed + '×')).join('');
    if (rd.length) h += '<h4>' + esc(t('Read')) + ' (' + rd.length + ')</h4>' + rd.map((f) => rowH(f.path.split(/[\\/]/).pop(), f.path)).join('');
  } else if (dashTab === 'tasks') {
    if (!d.tasks.length) h = rowH(t('Claude has not made a task list in this chat.'));
    else h = '<h4>' + d.tasks.filter((x) => x.status === 'completed').length + ' / ' + d.tasks.length + '</h4>' + d.tasks.map((x) => rowH((x.status === 'completed' ? '✓ ' : x.status === 'in_progress' ? '▶ ' : '○ ') + x.text, '', x.status)).join('');
  } else if (dashTab === 'usage') {
    const u = d.usage; const list = u && (u.sessions || u.chats || []);
    if (!list || !list.length) h = rowH(t('No usage found yet.'));
    else h = list.slice(0, 30).map((s) => rowH(s.title || s.project || s.id || '', [s.tokens != null ? Number(s.tokens).toLocaleString() + ' tokens' : '', s.cost != null ? money(s.cost) : ''].filter(Boolean).join(' · '))).join('');
  } else if (dashTab === 'sessions') {
    h = (d.chats || []).map((c) => '<div class="drow" data-hit="' + esc(c.path) + '" role="button" tabindex="0"><div>' + esc(c.title) + '</div><div class="desc">' + esc(c.project + ' · ' + c.tag + ' · ' + tAct(c.activity || '')) + '</div></div>').join('') || rowH(t('No chats in the last day.'));
  } else if (dashTab === 'project') {
    const g = d.git || {};
    if (!g.inside) h = rowH(t('This chat\'s folder is not a git project.'), d.cwd);
    else {
      h = rowH(t('Branch {x}').replace('{x}', g.branch), g.remote || t('No GitHub address (origin)')) + rowH(g.changed + ' ' + t('files changed, not committed'), '') + rowH((g.upstream ? g.ahead + ' ' + t('commits not pushed yet') : t('Branch {x} has never been pushed.').replace('{x}', g.branch)), '');
      h += '<h4>' + esc(t('Last commits')) + '</h4>' + g.log.map((l) => rowH(l, '')).join('');
      h += '<div class="row"><button class="btn main" id="dashPush"' + (g.ahead > 0 && local() ? '' : ' disabled') + '>' + esc(t('Push to GitHub')) + '</button>' + (local() ? '' : '<span class="desc">' + esc(t('Only on the computer itself')) + '</span>') + '</div><div class="msg mono" id="pushOut"></div>';
    }
  }
  body.innerHTML = h; body.classList.remove('msg');
}

// ------------------------------------------------ control room, live preview, voice commands
function roomSheet() {
  const draw = () => {
    const box = $('roomBody'); if (!box || !S) return clearInterval(roomSheet.h);
    const sigNow = JSON.stringify(S.chats.map((c) => [c.path, c.state, c.activity]));
    if (box.dataset.sig === sigNow) return; box.dataset.sig = sigNow;
    // Mission control (Phase 5): three columns, Needs you / Working / Done, each with its count.
    const colOf = (st) => (['approval', 'failed', 'question'].includes(st) ? 'need' : ['working', 'compacting'].includes(st) ? 'working' : 'done');
    const tile = (c) => '<div class="tile ' + esc(c.state) + '"><div class="tt">' + esc(c.title) + '</div><div class="desc">' + esc(c.project + ' · ' + c.tag) + '</div><div class="desc">' + esc(tAct(c.activity || '')) + '</div><div class="row"><button class="btn" data-room="follow" data-path="' + esc(c.path) + '">' + esc(t('Follow')) + '</button><button class="btn" data-room="stop" data-path="' + esc(c.path) + '"' + (c.state === 'working' ? '' : ' disabled') + '>' + esc(t('Stop')) + '</button><input type="text" class="reply" data-path="' + esc(c.path) + '" placeholder="' + esc(t('Type a reply and press Enter')) + '"></div></div>';
    if (!S.chats.length) { box.innerHTML = '<div class="desc">' + esc(t('No chats in the last day.')) + '</div>'; return; }
    box.innerHTML = [['need', 'Needs you'], ['working', 'Working'], ['done', 'Done']].map(([k, name]) => { const list = S.chats.filter((c) => colOf(c.state) === k); return '<div class="rcol rcol-' + k + '" data-col="' + k + '"><h4>' + esc(t(name)) + ' (' + list.length + ')</h4>' + list.map(tile).join('') + '</div>'; }).join('');
  };
  sheet('<h3>' + esc(t('Control room - every chat')) + '</h3><div id="roomBody" class="room"></div><div class="row"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  draw(); clearInterval(roomSheet.h); roomSheet.h = setInterval(draw, 1000);
}
async function roomAct(path, what, text) {
  if (S.followed !== path) { await post('/follow', { path }); follow = true; convKey = ''; await new Promise((r) => setTimeout(r, 400)); }
  if (what === 'stop') return ACT.stop();
  if (what === 'send') return sendText(text);
}
// The page Claude is building: the newest local address in the conversation.
function guessUrl() {
  const all = (S && S.items || []).map((i) => [i.text, i.input, i.output].join(' ')).join('\n');
  const m = all.match(/https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?[^\s"'<>)\]]*/g);
  return m ? m[m.length - 1].replace('0.0.0.0', 'localhost') : '';
}
async function previewSheet(url) {
  url = url || guessUrl();
  sheet('<h3>' + esc(t('Live preview of the page')) + '</h3><div class="srow"><input type="text" id="pvUrl" value="' + esc(url) + '" placeholder="http://localhost:3000"><button class="btn" id="pvGo">' + esc(t('Show')) + '</button></div><div class="msg" id="pvMsg">' + esc(url ? t('Taking a picture of the page...') : t('No page address found in this chat yet. Type one.')) + '</div><img id="pvImg" class="preview" alt=""><div class="row"><a class="btn" id="pvOpen" target="_blank" rel="noopener noreferrer" href="' + esc(url || '#') + '">' + esc(t('Open in the browser')) + '</a><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  if (url) shootPreview(url);
  clearInterval(previewSheet.h); previewSheet.h = setInterval(() => { if (!$('pvImg')) return clearInterval(previewSheet.h); const u = $('pvUrl').value.trim(); if (u && !document.hidden) shootPreview(u); }, 8000);
}
async function shootPreview(url) {
  if (shootPreview.busy) return; shootPreview.busy = true;
  const r = await post('/preview', { url }); shootPreview.busy = false;
  if (!$('pvImg')) return;
  if (r.ok) { $('pvImg').src = r.data; $('pvMsg').textContent = t('Updated') + ' ' + new Date().toLocaleTimeString(); $('pvOpen').href = url; } else $('pvMsg').textContent = r.error;
}
let voiceRec = null;
function voiceToggle() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R) return toast(t('This browser cannot listen. Chrome and Edge can.'));
  if (voiceRec) { const r = voiceRec; voiceRec = null; r.stop(); toast(t('Voice commands off')); return; }
  const rec = new R(); rec.continuous = true; rec.lang = 'en-US'; rec.interimResults = false; voiceRec = rec;
  rec.onresult = (e) => { const heard = e.results[e.results.length - 1][0].transcript.trim(); voiceDo(heard); };
  rec.onend = () => { if (voiceRec === rec) try { rec.start(); } catch {} };
  rec.onerror = (e) => { if (e.error === 'not-allowed') { voiceRec = null; toast(t('The microphone is not allowed for this page.')); } };
  rec.start(); toast(t('Voice commands on: say "Claude stop", "Claude allow", "Claude deny", "Claude send ...", "Claude read the reply"'));
}
// The same words as the Windows player's voice commands (smart.ps1).
function voiceDo(heard) {
  const m = /^claude send\s+(.+)$/i.exec(heard);
  if (m) return sendText(m[1]);
  if (/stop$/i.test(heard)) return ACT.stop();
  if (/allow$/i.test(heard)) { if (S && S.permission) return post('/permission', { action: 'allow' }).then(() => toast(t('Allowed'))); return toast(t('Heard "allow", but nothing is waiting for your OK.')); }
  if (/deny$/i.test(heard)) { if (S && S.permission) return post('/permission', { action: 'deny' }).then(() => toast(t('Denied'))); return toast(t('Heard "deny", but nothing is waiting for your OK.')); }
  if (/read the reply$/i.test(heard) && window.speechSynthesis) { const last = (S.items || []).filter((i) => i.kind === 'claude').pop(); if (last) { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(String(last.text).slice(0, 1500))); } }
  if (/open$/i.test(heard) && prefs.tiny) { toggle('tiny'); }
  if (/hide$/i.test(heard) && !prefs.tiny) { toggle('tiny'); }
}

// ------------------------------------------------ hands-free talking and "Hey Claude" (handsfree.ps1 in the Windows player)
// Hands-free: every sentence is sent after a 1.6 s pause. Wake word (this device's
// own setting only, so the Windows player and this page never both send): only
// "Hey Claude ..." acts. The computer's sound (meetings) only the Windows player hears.
let handsRec = null, handsOn = false, handsBuf = '', handsTimer = 0, handsArmed = 0;
const HANDS_WAKE = /^\W*(hey|hi|ok|okay)[\s,]+(claude|cloud|clyde|claud)\b[\s,.!?]*/i;
const handsWanted = () => handsOn || store.get('set.wakeWord', false) === true;
function handsSync() {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (handsWanted() && !handsRec) {
    if (!R) { handsOn = false; return toast(t('This browser cannot listen. Chrome and Edge can.')); }
    const rec = new R(); rec.continuous = true; rec.interimResults = false; rec.lang = 'en-US'; handsRec = rec;
    rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) handsHeard(e.results[i][0].transcript.trim()); };
    rec.onend = () => { if (handsRec !== rec) return; if (handsWanted()) { try { rec.start(); } catch { handsRec = null; } } else handsRec = null; };
    rec.onerror = (e) => { if (e.error === 'not-allowed') { handsRec = null; handsOn = false; store.set('set.wakeWord', false); toast(t('The microphone is not allowed for this page.')); } };
    try { rec.start(); } catch { handsRec = null; }
  } else if (!handsWanted() && handsRec) { const r = handsRec; handsRec = null; try { r.stop(); } catch {} }
}
function handsHeard(text) {
  if (!text) return;
  // Like "Hey Google" (2026-11-13): hands-free and the wake word alike use only "Hey Claude ..."
  // and what follows within a few seconds; anything else said is ignored.
  const wake = HANDS_WAKE.test(text), rest = text.replace(HANDS_WAKE, '').trim();
  if (wake && rest) { handsBuf = (handsBuf + ' ' + rest).trim(); handsArmed = Date.now() + 8000; }
  else if (wake) { handsArmed = Date.now() + 8000; hfState(); return toast(t('Listening... say your message.')); }
  else if (Date.now() < handsArmed) { handsBuf = (handsBuf + ' ' + text).trim(); handsArmed = Date.now() + 8000; }
  else return;
  $('msg').value = handsBuf; hfState();
  clearTimeout(handsTimer); handsTimer = setTimeout(handsFlush, 1600);
}
function handsFlush() {
  const text = handsBuf.replace(/[.]$/, '').trim(); handsBuf = ''; handsArmed = 0; hfState();
  if (!text) return;
  $('msg').value = '';
  if (/^((claude|cloud)\s+)?(stop|allow|deny|read the reply|open|hide)[.!]?$/i.test(text)) return voiceDo('Claude ' + text.replace(/^(claude|cloud)\s+/i, ''));
  if (/^(cancel|never mind|nevermind|clear that|scratch that)[.!]?$/i.test(text)) return toast(t('Dropped.'));
  sendText(text);
}
function handsToggle() {
  handsOn = !handsOn; handsSync(); hfState();
  toast(handsOn ? t('Hands-free on: say "Hey Claude", then your message. It is sent when you pause.') : t('Hands-free off.'));
}
// The two buttons left of the microphone: grey = off, orange = waiting for "Hey Claude",
// red = taking your message after it (2026-11-13).
function hfState() {
  const h = $('bHands'), m = $('bMeet'); if (!h || !m) return;
  const taking = !!handsRec && (Date.now() < handsArmed || !!handsBuf);
  h.classList.toggle('on', taking); h.classList.toggle('wait', !!handsRec && !taking);
  clearTimeout(hfState.t); if (Date.now() < handsArmed) hfState.t = setTimeout(hfState, Math.max(50, handsArmed - Date.now() + 20));
  m.classList.toggle('on', typeof meetRun !== 'undefined' && !!meetRun);
}
if ($('bHands')) $('bHands').onclick = () => ACT.handsFree();
if ($('bMeet')) $('bMeet').onclick = () => ACT.meeting();
setInterval(() => { handsSync(); hfState(); }, 2000);

// ------------------------------------------------ meetings on any system (meeting_server.js, local Whisper)
// Sound sources: a shared Chrome tab (Meet / Teams / Zoom on the web), a sound
// input (BlackHole on a Mac, Stereo Mix or a virtual cable on Windows), or the
// whole Mac (helper mac_audio.swift, run by the server). The microphone is "You".
// This page captures and sends 16 kHz pieces every 0.5 s; the server makes the words.
let meetRun = null;
const MEET_PROMPT = (q) => 'Question heard in my meeting: "' + q + '"\nGive me a short, clear answer I can say out loud (2 to 4 sentences, plain words, no tools).';
async function meetSheet() {
  if (!local()) return toast(t('Meetings work only on the computer itself.'));
  if (meetRun) return meetDraw();
  const st = await post('/meet', { action: 'status' });
  if (!st || !st.ok) return toast((st && st.error) || t('Could not do it'));
  const mac = st.mac || {};
  let devs = [];
  try { devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput'); } catch {}
  const need = !st.whisper.ready;
  sheet('<h3>' + esc(t('Meeting')) + '</h3>'
    + '<div class="desc">' + esc(t('Tell the others you are taking a transcript. The words are made on this computer (local Whisper); only questions go to Claude.')) + '</div>'
    + (need ? '<div class="srow"><button class="btn" id="meetInstall">' + esc(t('Get the speech engine (about 160 MB, once)')) + '</button><span class="desc" id="meetMsg">' + esc(st.installing || t(st.whisper.problem)) + '</span></div>' : '')
    + '<div class="srow"><button class="btn" data-meet="tab"' + (need ? ' disabled' : '') + '>' + esc(t('Hear a browser tab (Meet, Teams, Zoom on the web)')) + '</button></div>'
    + '<div class="srow"><select id="meetDev">' + devs.map((d, i) => '<option value="' + esc(d.deviceId) + '">' + esc(d.label || (t('Sound input') + ' ' + (i + 1))) + '</option>').join('') + '</select>'
    + '<button class="btn" data-meet="device"' + (need ? ' disabled' : '') + '>' + esc(t('Hear this sound input (BlackHole, Stereo Mix)')) + '</button></div>'
    + '<div class="srow"><button class="btn" data-meet="mac"' + (need || !mac.available ? ' disabled' : '') + '>' + esc(t(mac.available && !mac.built ? 'Whole Mac sound (builds a small helper first)' : 'Whole Mac sound (any app)')) + '</button>' + (mac.available ? '' : '<span class="desc">' + esc(t(mac.why || '')) + '</span>') + '</div>'
    + '<label class="srow"><input type="checkbox" id="meetMic" checked> ' + esc(t('Also caption my microphone (You)')) + '</label>'
    + '<label class="srow"><input type="checkbox" id="meetAns"' + (devGet('meetingAnswers') !== false ? ' checked' : '') + '> ' + esc(t("Meetings: answer questions heard in the computer's sound")) + '</label>'
    + '<pre class="msg" id="meetErr"></pre><div class="row"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  if ($('meetInstall')) $('meetInstall').onclick = async () => {
    $('meetInstall').disabled = true; await post('/meet', { action: 'install' });
    const tick = setInterval(async () => {
      const s = await post('/meet', { action: 'status' });
      if (!$('meetMsg')) return clearInterval(tick);
      $('meetMsg').textContent = s.installing || (s.whisper.ready ? t('Ready') : t(s.whisper.problem));
      if (s.whisper.ready || !s.installing) { clearInterval(tick); if (s.whisper.ready) meetSheet(); else $('meetInstall').disabled = false; }
    }, 1500);
  };
  document.querySelectorAll('[data-meet]').forEach((b) => { b.onclick = () => meetStart(b.dataset.meet).catch((e) => { if ($('meetErr')) $('meetErr').textContent = String(e && e.message || e); meetStop(); }); });
}
function meetPcm(f) {   // Float32 -> base64 of 16-bit samples
  const b = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) { const v = Math.max(-1, Math.min(1, f[i])); b[i] = v * 32767; }
  return b;
}
function meetB64(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const all = new Int16Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
  const bytes = new Uint8Array(all.buffer); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function meetHear(stream, who) {
  const src = meetRun.ctx.createMediaStreamSource(stream);
  const node = meetRun.ctx.createScriptProcessor(4096, 1, 1);
  node.onaudioprocess = (e) => { if (meetRun && !meetRun.paused) meetRun.pend[who].push(meetPcm(e.inputBuffer.getChannelData(0))); };
  src.connect(node); node.connect(meetRun.ctx.destination);   // writes nothing to its output: no echo
  meetRun.nodes.push(node, src);
}
async function meetStart(source) {
  const mic = $('meetMic') && $('meetMic').checked; const answers = $('meetAns') && $('meetAns').checked;
  const streams = [];
  let them = null;
  if (source === 'tab') {
    them = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, preferCurrentTab: false, selfBrowserSurface: 'exclude', systemAudio: 'include' });
    if (!them.getAudioTracks().length) { them.getTracks().forEach((x) => x.stop()); throw new Error(t('No sound was shared: pick the meeting tab and tick "Share tab audio".')); }
    them.getVideoTracks().forEach((x) => x.stop());
  } else if (source === 'device') {
    const id = $('meetDev') && $('meetDev').value;
    them = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  }
  if (them) streams.push(them);
  let you = null;
  if (mic) { try { you = await navigator.mediaDevices.getUserMedia({ audio: true }); streams.push(you); } catch { toast(t('The microphone is not allowed for this page.')); } }
  let r = await post('/meet', { action: 'start', source });
  // Whole Mac sound: the small helper is built once (Apple's own compiler), then started.
  if (!r.ok && r.needs === 'macBuild') {
    if ($('meetErr')) $('meetErr').textContent = t('Building the Mac helper (once, about a minute)...');
    const b = await post('/meet', { action: 'macBuild' });
    r = b.ok ? await post('/meet', { action: 'start', source }) : b;
  }
  if (!r.ok) { streams.forEach((s) => s.getTracks().forEach((x) => x.stop())); throw new Error(r.error || t('Could not do it')); }
  meetRun = { source, file: r.file, streams, nodes: [], pend: { Them: [], You: [] }, after: 0, lines: [], answers, paused: false, ctx: new AudioContext({ sampleRate: 16000 }), info: {} };
  try { await meetRun.ctx.resume(); } catch {}
  if (them) meetHear(them, 'Them');
  if (you) meetHear(you, 'You');
  if (them) them.getAudioTracks()[0].onended = () => meetStop();
  meetRun.timer = setInterval(meetPump, 500); hfState();
  meetDraw();
}
async function meetPump() {
  if (!meetRun || meetRun.busy) return;
  meetRun.busy = true;
  try {
    let r = null;
    for (const who of ['Them', 'You']) {
      const parts = meetRun.pend[who]; if (!parts.length) continue;
      meetRun.pend[who] = [];
      r = await post('/meet', { action: 'audio', who, pcm: meetB64(parts), after: meetRun.after });
      if (r && r.lines) meetTake(r);
    }
    if (!r) { r = await post('/meet', { action: 'poll', after: meetRun.after }); if (r && r.lines) meetTake(r); }
    if (r && r.running === false && meetRun) meetStop();
  } catch {} finally { if (meetRun) meetRun.busy = false; }
}
function meetTake(r) {
  if (!meetRun) return;
  meetRun.info = r;
  for (const l of r.lines) {
    if (l.n <= meetRun.after) continue;
    meetRun.after = l.n; meetRun.lines.push(l);
    if (l.question && meetRun.answers) sendText(MEET_PROMPT(l.text));
  }
  meetDrawLive();
}
function meetDraw() {
  if (!meetRun) return meetSheet();
  const b = (id, label) => '<button class="btn" data-meetdo="' + id + '">' + esc(t(label)) + '</button>';
  sheet('<h3>' + esc(t('Meeting')) + ' <span class="desc" id="meetClock"></span></h3>'
    + '<div class="desc" id="meetMeter"></div>'
    + '<pre class="msg" id="meetCap" style="max-height:45vh;overflow:auto;white-space:pre-wrap"></pre>'
    + '<div class="desc" id="meetNow"></div>'
    + '<label class="srow"><input type="checkbox" id="meetAns2"' + (meetRun.answers ? ' checked' : '') + '> ' + esc(t("Meetings: answer questions heard in the computer's sound")) + '</label>'
    + '<div class="row">' + b('summary', 'Summary') + b('actions', 'Action items') + b('email', 'Follow-up email') + b('save', 'Save transcript') + b('pause', meetRun.paused ? 'Resume' : 'Pause') + b('stop', 'Stop') + '<button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  $('meetAns2').onchange = () => { if (meetRun) meetRun.answers = $('meetAns2').checked; };
  document.querySelectorAll('[data-meetdo]').forEach((x) => { x.onclick = () => meetDo(x.dataset.meetdo); });
  meetDrawLive();
}
function meetDrawLive() {
  if (!meetRun || !$('meetCap')) return;
  const box = $('meetCap'); const end = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
  box.textContent = meetRun.lines.map((l) => '[' + l.at + '] ' + l.who + ': ' + l.text).join('\n');
  if (end) box.scrollTop = box.scrollHeight;
  const i = meetRun.info || {}; const s = i.seconds || 0;
  $('meetClock').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  const all = (i.you || 0) + (i.them || 0);
  $('meetMeter').textContent = all ? 'You ' + Math.round(100 * i.you / all) + '% / Them ' + Math.round(100 * i.them / all) + '%' : '';
  $('meetNow').textContent = meetRun.paused ? t('Paused') : i.problem ? i.problem : i.hearing ? t('Turning speech into words...') : t('Listening');
}
async function meetDo(what) {
  if (!meetRun) return;
  const f = meetRun.file;
  if (what === 'summary') return sendText('Read the meeting transcript at ' + f + ' and write a short summary: key points, decisions made, open questions.');
  if (what === 'actions') return sendText('Read the meeting transcript at ' + f + " and list the action items as a checklist: who does what, by when (say 'not said' when unknown).");
  if (what === 'email') return sendText('Read the meeting transcript at ' + f + ' and draft a short follow-up email to the other people in the meeting: thanks, what was agreed, action items, next step.');
  if (what === 'save') { const r = await post('/meet', { action: 'save' }); return toast(r.ok ? t('Saved') + ': ' + r.to : r.error); }
  if (what === 'pause') { meetRun.paused = !meetRun.paused; return meetDraw(); }
  if (what === 'stop') { await meetStop(); closeSheet(); }
}
async function meetStop() {
  const m = meetRun; if (!m) return; meetRun = null;
  clearInterval(m.timer);
  m.nodes.forEach((n) => { try { n.disconnect(); } catch {} });
  m.streams.forEach((s) => s.getTracks().forEach((x) => x.stop()));
  try { await m.ctx.close(); } catch {}
  await post('/meet', { action: 'stop' }); hfState();
  toast(t('Meeting ended'));
}
window.addEventListener('pagehide', () => { if (meetRun) meetStop(); });

// ------------------------------------------------ Tools (the terminal-only commands as buttons)
function toolsSheet() {
  const list = CAT.actions.filter((a) => a.place === 'tools');
  sheet('<h3>' + esc(t('Tools...').replace(/\.\.\.$/, '')) + '</h3>' + (local() ? '' : '<div class="desc">' + esc(t('Only on the computer itself')) + '</div>') + list.map((a) => {
    const no = !local() ? t('Only on the computer itself') : a.why ? t(a.why) : '';
    const arg = a.id === 'dangerCheck' ? '<input type="text" id="arg_dangerCheck" placeholder="git push --force">' : a.id === 'shot' ? '<input type="text" id="arg_shot" placeholder="https://example.com">' : '';
    return '<div class="srow tool"><button class="btn" data-act="' + a.id + '" data-tool="' + a.id + '"' + (no ? ' disabled title="' + esc(no) + '"' : '') + '>' + esc(t(a.label)) + '</button>' + arg + (no ? '<span class="desc">' + esc(no) + '</span>' : '') + '</div>';
  }).join('') + '<pre class="msg mono" id="toolOut"></pre><div class="row"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
}
// A tool run from the Smart menu (Fix problems, Something wrong?): its own small sheet with the output.
function toolSheet(id) {
  const a = CAT && CAT.actions.find((x) => x.id === id); if (!a) return;
  sheet('<h3>' + esc(t(a.label)) + '</h3><pre class="msg mono" id="toolOut"></pre><div class="row sticky"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  return runTool(id);
}
async function runTool(id) {
  const a = CAT.actions.find((x) => x.id === id);
  if (a.confirm && !confirm(t(a.label).replace(/\.\.\.$/, '') + '?')) return;
  const argEl = $('arg_' + id);
  const out = $('toolOut'); out.textContent = t('Working...');
  const r = await post('/tool', { id, arg: argEl ? argEl.value : '' });
  if (!$('toolOut')) return;
  out.textContent = (r.ok ? '✓ ' : '✗ ') + (r.out || r.error || (r.ok ? t('Done') : t('Could not do it')));
}

let freshHold = null; let freshWait = null;
{ const applyBefore = apply; apply = function (next) { if (freshHold && next && !next.fresh) next = { ...next, followed: '', pinned: '', items: [], fresh: freshHold }; return applyBefore(next); }; }

// ------------------------------------------------ what each catalog button does
Object.assign(ACT, {
  // + New chat (2026-11-15): the page switches at once to an empty new chat of the followed chat's
  // project; the first message opens it in VS Code (Claude's "Open in New Tab" with the text) and sends it.
  newChat: async () => {
    const c = S && S.chats.find((x) => x.path === S.followed);
    // Until the player has taken the +, a live picture sent before it (still on its way) must not
    // bring the old chat back: a message typed in that moment went to the old chat (2026-11-15).
    if (c && c.cwd) { freshHold = { project: c.project || '', cwd: c.cwd }; apply({ ...S, followed: '', pinned: '', items: [], fresh: freshHold }); convKey = ''; }
    freshWait = post('/newchat', {});
    const r = await freshWait;
    freshHold = null; freshWait = null;
    if (r && r.ok) { toast(t('New chat in {x}: type your first message').replace('{x}', r.project || '')); setTimeout(() => { const box = $('msg'); if (box) box.focus(); }, 0); }
    else { toast(t((r && r.error) || 'Could not do it')); refreshNow(); }
  },
  chats: () => toggle('list'), dashboard: () => dashSheet(), prompts: () => promptsMenu($('bMenu')), snip, smart: (b) => smartMenu(b || $('bMenu')),
  phone: () => openMenu($('bMenu'), [{ id: 'lan', label: t('   Phone over Wi-Fi (QR code)…').trim(), run: phoneSheet }, { id: 'rem', label: t('   Phone anywhere (mobile data)…').trim(), run: remoteSheet }]),
  settings: () => settingsSheet(), tiny: () => $('bTiny').click(), close: () => $('bClose').click(),
  attachFiles: () => $('filePick').click(),
  attachCopied: async () => {
    if (!navigator.clipboard || !navigator.clipboard.read) return toast(t('Press Ctrl+V in the message box to add what you copied.'));
    try { let n = 0; for (const it of await navigator.clipboard.read()) for (const ty of it.types) if (/^image\//.test(ty)) { await attachBlob(await it.getType(ty), 'pasted.png'); n++; } if (!n) toast(t('No picture is copied. Copy one first (files: press Ctrl+V in the box).')); } catch { toast(t('Press Ctrl+V in the message box to add what you copied.')); }
  },
  mention: () => { const b = $('msg'); b.value = (b.value && !/\s$/.test(b.value) ? b.value + ' ' : b.value) + '@'; b.focus(); },
  webSearch: () => { browseWeb = !browseWeb; drawAttached(); toast(browseWeb ? t('Browse the web  (on)') : t('Browse the web')); },
  slash: () => $('bSlash').click(), mic: () => $('bMic').click(), later: () => $('bLater').click(), send: () => sendMessage(),
  model: () => sendText('/model'),
  mode: async () => { const r = await post('/key', { key: 'shift+tab' }); toast(r.ok ? t('Mode switched in VS Code') : r.error); },
  stop: async () => { const r = await post('/key', { key: 'escape' }); toast(r.ok ? t('Asked Claude to stop.') : r.error); },
  details: () => { const b = document.querySelector('#conv .whole'); if (b) b.click(); },
  queueFinish: () => sendLater('finish'), queueTime: () => sendLater('time'), compact: () => sendText('/compact'),
  undo: () => (local() ? openUndo() : toast(t('Undo works only on the computer itself.'))), changes: () => openChanges(), summary: () => showSummary(),
  handoff: () => handoff(), search: () => openSearch(), pdf: () => exportChat('pdf'), md: () => exportChat('md'), story: () => exportChat('story'), fixProblems: () => toolSheet('doctorFix'), somethingWrong: () => toolSheet('installReport'), weekly: () => weekly(),
  room: () => roomSheet(), preview: () => previewSheet(), voice: () => voiceToggle(),
  handsFree: () => handsToggle(),
  meeting: () => meetSheet(),
  openVSCode: async () => { if (!local()) return onlyHere(); const r = await post('/jump', { path: S && S.followed || '' }); toast(r.ok ? t('Brought to the front') : r.error); },
  nextView: () => nextView(), shareMode: () => { toggle('share'); toast(prefs.share ? t('Screen-share mode on: paths, emails and keys are hidden') : t('Screen-share mode off')); },
  push: () => pushSheet(), installApp: () => (appMode ? toast(t('This player is already installed as an app.')) : installApp()),
  // The phone app's home-screen widget (and its quick-settings tile): the app places it;
  // anywhere else, how to get it.
  phoneWidget: () => {
    if (inApp && window.ClaudeRemoteApp.addWidget) { window.ClaudeRemoteApp.addWidget(); return; }
    sheet('<h3>' + esc(t('Phone widget')) + '</h3><div class="desc">' + esc(t('The Mirror for Claude app for Android shows what Claude is doing on the phone\'s home screen (needs your OK, working, finished) and as a "Claude" tile in quick settings.')) + '</div>'
      + '<ol class="desc"><li>' + esc(t('Get the app: Smart menu > Phone over Wi-Fi, then scan the QR code with the phone.')) + '</li><li>' + esc(t('In the app: Smart menu > Add the widget to the home screen.')) + '</li><li>' + esc(t('Or long-press the phone\'s home screen, tap Widgets and pick Mirror for Claude.')) + '</li><li>' + esc(t('Xiaomi phones: allow Home screen shortcuts for the app first (App info > Other permissions).')) + '</li></ol>'
      + '<div class="row sticky"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  },
  logout: async () => {
    if (inApp && window.ClaudeRemoteApp.logout) return logoutSheet();
    if (!confirm(t('Make a new key? Links and QR codes shown before stop working.'))) return;
    const a = await post('/lan', { newKey: true }); const b = await post('/remote', { newKey: true });
    toast(a.ok || b.ok ? t('New key made') : t(a.error || b.error || 'Could not change it'));
  },
  tools: async () => { await loadCatalog(); toolsSheet(); },
  // Opens the browser player as its own window on the computer (the browser chosen in Settings).
  browserPlayer: async () => { if (!local()) return onlyHere(); const r = await post('/tool', { id: 'openBrowserPlayer' }); toast(r.ok ? t('Opened') : (r.out || r.error || t('Could not do it'))); },
  // Mini games (games.html): here there is no room for a second window, so they cover the
  // player as one panel with Claude's status on top; ✕ or "Back to chat" closes it.
  games: () => openGames(),
});
// The games work with no internet and no link to the computer: the page keeps a copy of
// games.html (memory and this browser's storage) and opens that copy when the computer
// does not answer. A Wi-Fi address (plain http) gets no service worker, so this copy is
// what makes the games open offline there.
let gamesCopy = null;
try { gamesCopy = localStorage.getItem('mirror.gamesCopy'); } catch {}
async function keepGamesCopy() {
  try {
    const r = await fetch('/games?lang=' + encodeURIComponent(LANG) + '&t=' + encodeURIComponent(key), { cache: 'no-cache' });
    if (!r.ok) return;
    const html = await r.text();
    if (!/MirrorGames/.test(html)) return;
    gamesCopy = html;
    try { localStorage.setItem('mirror.gamesCopy', html); } catch {}
    // The phone app keeps its own copy too: its "Waiting for your computer" screen offers the games.
    try { if (window.ClaudeRemoteApp && ClaudeRemoteApp.keepGames) ClaudeRemoteApp.keepGames(html); } catch {}
  } catch {}
}
setTimeout(keepGamesCopy, 4000);
// On a first visit the offline helper (service worker) takes over the page only after it has
// started, which can be after the copy above was fetched; then its own copy (opened when the
// computer is gone) was never kept. Fetched again the moment it takes over.
try { if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('controllerchange', () => setTimeout(keepGamesCopy, 300)); } catch {}
async function computerAnswers() {
  try { const c = new AbortController(); const h = setTimeout(() => c.abort(), 1500); const r = await fetch('/ping?t=' + encodeURIComponent(key), { cache: 'no-store', signal: c.signal }); clearTimeout(h); return r.ok; } catch { return false; }
}
async function openGames(game) {
  let g = document.getElementById('gamesPanel');
  if (g) { g.querySelector('iframe').focus(); return; }
  const query = '?embed=1' + (game ? '&game=' + encodeURIComponent(game) : '') + '&lang=' + encodeURIComponent(LANG) + '&t=' + encodeURIComponent(key);
  g = document.createElement('div'); g.id = 'gamesPanel';
  g.style.cssText = 'position:fixed;inset:0;z-index:60;background:var(--bg);display:flex';
  const f = document.createElement('iframe');
  f.title = t('Mini games while Claude works');
  f.style.cssText = 'border:0;flex:1;width:100%;height:100%;background:var(--bg)';
  g.appendChild(f); document.body.appendChild(g);
  // Known to be cut off (no network here, or the computer has not answered for a while): the
  // stored copy at once. A check against a dead link can stall for many seconds on a phone.
  const why = offlineReason(); const cutOff = why === 'link' || why === 'here';
  if (!cutOff && await computerAnswers()) f.src = '/games' + query;
  else if (gamesCopy) f.srcdoc = gamesCopy.replace('<head>', '<head><script>window.MIRROR_Q=' + JSON.stringify(query).replace(/</g, '\\u003c') + '<\/script>');
  else { g.remove(); toast(t('The games load once the computer answers. Try again in a moment.')); return; }
  f.addEventListener('load', () => { try { f.contentWindow.focus(); } catch {} });
}
function closeGames() { const g = document.getElementById('gamesPanel'); if (g) g.remove(); }
window.addEventListener('message', (e) => { if ((e.origin === location.origin || e.origin === 'null') && e.data && e.data.mirrorGames === 'close') closeGames(); });

// Offline note, like a browser's "no internet" page but with a game: shown when this device
// has no internet, when the computer has none (Claude cannot work), or when the computer
// has not answered for 10 s. ✕ hides it until the reason changes.
let offWhy = '', offHidden = '', offLostAt = 0;
function offlineReason() {
  if (navigator.onLine === false) return 'here';
  const linkDown = typeof es !== 'undefined' && (!es || es.readyState !== 1 || Date.now() - lastBeat > 15000);
  if (linkDown) { if (!offLostAt) offLostAt = Date.now(); if (Date.now() - offLostAt > 10000) return 'link'; } else offLostAt = 0;
  if (S && S.online === false && !linkDown) return 'computer';
  return '';
}
function drawOffline() {
  const why = offlineReason();
  if (!why) offHidden = '';
  let b = document.getElementById('offlineNote');
  if (!why || offHidden === why) { if (b) b.remove(); offWhy = ''; return; }
  if (b && offWhy === why) return;
  offWhy = why;
  if (!b) {
    b = document.createElement('div'); b.id = 'offlineNote'; b.setAttribute('role', 'status');
    b.style.cssText = 'display:flex;align-items:flex-start;gap:10px;padding:10px 12px;background:var(--box);border-top:2px solid var(--dim);color:var(--text);flex:none';
    const conv = document.getElementById('conv');
    if (conv && conv.parentNode) conv.parentNode.insertBefore(b, conv); else document.body.prepend(b);
  }
  const title = why === 'link' ? t('Can\'t reach your computer') : t('No internet connection');
  const body = why === 'link' ? t('Mirror connects again by itself. Play a game meanwhile; they work offline.')
    : why === 'computer' ? t('The computer is offline, so Claude can\'t work until it is back. Play a game meanwhile; they work offline.')
    : t('Play a game meanwhile; they work offline.');
  const bs = 'min-height:32px;white-space:nowrap';
  b.innerHTML = '<span style="font:700 22px Consolas,monospace;color:var(--ink);flex:none;align-self:flex-start" aria-hidden="true">▌</span>' +
    '<div style="flex:1 1 200px;min-width:0"><b style="display:block;color:var(--strong)">' + esc(title) + '</b><span style="display:block;color:var(--dim);font-size:12px">' + esc(body) + '</span>' +
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px"><button class="btn main" id="offPlay" style="' + bs + '">' + esc(t('Play Cursor Run')) + '</button><button class="btn" id="offMore" style="' + bs + '">' + esc(t('All games')) + '</button></div></div>' +
    '<button class="btn" id="offHide" style="align-self:flex-start;min-width:32px;min-height:32px;padding:0" aria-label="' + esc(t('Hide')) + '">✕</button>';
  b.querySelector('#offPlay').onclick = () => openGames('run');
  b.querySelector('#offMore').onclick = () => openGames();
  b.querySelector('#offHide').onclick = () => { offHidden = offWhy; drawOffline(); };
}
setInterval(drawOffline, 2000);
window.addEventListener('offline', drawOffline);
window.addEventListener('online', drawOffline);
for (const a of ['frictionShow', 'doctor', 'doctorFix', 'openBrowserPlayer', 'openGames', 'openWindowsPlayer', 'openTerminalPlayer', 'autostart', 'installCheck', 'installRepair', 'installReport', 'installUninstall', 'smartStatus', 'snapshots', 'dangerCheck', 'shot', 'scanNow', 'buildApk', 'runTests']) ACT[a] = () => runTool(a);

// The Smart menu: every catalog entry of the menu, in its order, plus the last task line.
smartMenu = async function (anchor) {
  // Pressed before the list arrived (page just opened, slow link): fetch it first, never an empty menu.
  if (!CAT) await loadCatalog();
  const items = CAT ? CAT.actions.filter((a) => a.place === 'smart').map((a) => {
    if (a.only === 'phoneApp' && !inApp) return { id: a.id, label: t(a.elsewhere), run: ACT[a.id] };
    const on = (a.id === 'voice' && voiceRec) || (a.id === 'shareMode' && prefs.share) || (a.id === 'handsFree' && handsOn) || (a.id === 'meeting' && meetRun);
    return { id: a.id, label: (on ? '✓ ' : '') + t(a.label), run: ACT[a.id] };
  }) : [];
  if (lastSummary) items.push('-', { info: 'Last task: ' + lastSummary.lines.join(' | ') });
  openMenu(anchor, items);
  const m = document.querySelector('.menu'); if (m) for (const b of m.querySelectorAll('[data-menu]')) b.dataset.act = b.dataset.menu;
};
// The gear: the whole Settings sheet first, then the quick switches it had.
const plainGear = gearMenu;
gearMenu = function (anchor) {
  plainGear(anchor);
  const m = document.querySelector('.menu'); if (!m) return;
  const b = document.createElement('button'); b.dataset.menu = 'all'; b.dataset.act = 'settings'; b.textContent = '   ' + t('All settings...');
  b.onclick = (e) => { e.stopPropagation(); closeMenus(); settingsSheet(); };
  m.insertBefore(b, m.firstChild);
  m.style.top = Math.min(parseFloat(m.style.top), innerHeight - m.offsetHeight - 6) + 'px';
};

// ------------------------------------------------ clicks and keys of the new parts
document.addEventListener('click', async (e) => {
  const tgt = e.target;
  if (tgt.id === 'setSave') return saveSettings();
  if (tgt.id === 'setLogout') { closeSheet(); return ACT.logout(); }
  const st = tgt.closest('[data-settest]');
  if (st) {
    const w = st.dataset.settest;
    if (w === 'testSound') { const was = prefs.sound; prefs.sound = true; chime('done'); prefs.sound = was; return; }
    if (w === 'testNtfy') { const r = await post('/settings', { test: 'ntfy', topic: ($('cs_ntfy') || {}).value || '' }); return toast(r.ok ? t('Test sent: it should ring in a moment') : r.error); }
    if (w === 'plugins') { if (!local()) return onlyHere(); const r = await post('/tool', { id: 'openPlugins' }); return toast(r.ok ? t('Opened') : r.out || r.error); }
  }
  const d = tgt.closest('[data-dash]'); if (d) return dashSheet(d.dataset.dash);
  if (tgt.id === 'dashPush') {
    if (!confirm(t('Push the commits to GitHub now?'))) return;
    tgt.disabled = true; $('pushOut').textContent = t('Pushing...');
    const r = await post('/dashboard', { push: true });
    if ($('pushOut')) $('pushOut').textContent = (r.ok ? t('Pushed to GitHub.') : t('Push to GitHub failed:') + ' ') + '\n' + (r.out || '');
    return;
  }
  const rm = tgt.closest('[data-room]'); if (rm) return roomAct(rm.dataset.path, rm.dataset.room === 'follow' ? 'follow' : 'stop');
  const tl = tgt.closest('[data-tool]'); if (tl && !tl.disabled) return runTool(tl.dataset.tool);
  const ua = tgt.closest('[data-unattach]'); if (ua) { if (ua.dataset.unattach === 'web') browseWeb = false; else attached.splice(Number(ua.dataset.unattach), 1); drawAttached(); return; }
  if (tgt.id === 'pvGo') return shootPreview($('pvUrl').value.trim());
}, true);
document.addEventListener('keydown', (e) => {
  if (e.target.classList && e.target.classList.contains('reply') && e.key === 'Enter' && e.target.value.trim()) { roomAct(e.target.dataset.path, 'send', e.target.value.trim()); e.target.value = ''; return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('#chip, #modeBox')) { e.preventDefault(); e.target.click(); return; }
  // Ctrl+1 .. Ctrl+9: that quick prompt into the box (as in the Windows player).
  if (e.ctrlKey && !e.altKey && /^[1-9]$/.test(e.key)) { const p = (CAT && CAT.values.prompts || [])[Number(e.key) - 1]; if (p) { e.preventDefault(); usePrompt(p); } return; }
  // Ctrl+Alt + M D S P Q V: the Windows player's shortcuts, here while this page is in front.
  if (e.ctrlKey && e.altKey && devGet('hotkeys') !== false) hotkey(e.key.toUpperCase(), e);
});
function hotkey(k, e) {
  const map = { M: () => $('bTiny').click(), D: () => dashSheet(), S: () => snip(), P: () => { if (prefs.tiny) toggle('tiny'); $('msg').focus(); }, Q: () => promptsMenu(), V: () => nextView() };
  if (!map[k]) return; if (e) e.preventDefault(); map[k]();
}
// Shortcuts that work anywhere on the computer come from the server (it holds a
// small key listener while this setting is on); they arrive in the live stream.
function hotkeysChanged() { if (local()) post('/settings', { hotkeys: devGet('hotkeys') !== false }); }

// ------------------------------------------------ start
const plainApply = apply;
apply = function (next) {
  plainApply(next);
  drawStop(); drawDot();
  // The bar's name and tag change width: fit the buttons again when they did.
  const w = document.querySelector('header').scrollWidth + ':' + innerWidth;
  if (w !== apply.lastW) { fitTop(); apply.lastW = document.querySelector('header').scrollWidth + ':' + innerWidth; }
  if (next && next.hotkey && next.hotkey.at !== apply.lastKey) { apply.lastKey = next.hotkey.at; if (Date.now() - next.hotkey.at < 4000) hotkey(next.hotkey.key); }
};
// Names on the buttons, in the chosen language (again once the list has arrived).
function nameButtons() {
  for (const el of document.querySelectorAll('header [data-act], #send [data-act]')) {
    const id = el.dataset.act; if (!CAT || !CAT.actions.some((a) => a.id === id)) continue;
    if (id === 'chats' || id === 'smart' || id === 'settings' || id === 'tiny' || id === 'close') { el.setAttribute('aria-label', label(id)); continue; }
    el.title = label(id); el.setAttribute('aria-label', label(id));
  }
  const short = { attach: 'Add', slash: 'Commands', model: 'Model', mode: 'Mode', send: 'Send', stop: 'Stop' };
  for (const [id, n] of Object.entries(short)) { const el = document.querySelector('#send [data-act="' + id + '"]'); if (el) el.dataset.name = t(n); }
}
buildTop(); buildMessageBox(); drawAttached();
(async () => {
  await loadCatalog();
  // The first try can fail on a phone whose link is still waking: try again in the background
  // (1 s, 2 s, ... then every 5 s) and name the buttons once it comes.
  if (!CAT) (async () => { for (let i = 1; !CAT && i <= 30; i++) { await new Promise((r) => setTimeout(r, Math.min(5000, i * 1000))); if (await loadCatalog()) { nameButtons(); applyView(); } } })();
  nameButtons(); applyView(); hotkeysChanged();
  // A link may open a sheet straight away (#sheet=push from the Windows player's menu).
  const want = /(?:^|[#&])sheet=(\w+)/.exec(location.hash);
  if (want && ACT[want[1]]) setTimeout(() => ACT[want[1]](), 300);
  if (S) { drawStop(); drawDot(); }
})();
