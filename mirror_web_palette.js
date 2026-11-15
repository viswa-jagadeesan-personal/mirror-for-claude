// The browser / phone player's command palette (Ctrl+K, or Smart menu > Command
// palette). Finding and ranking come from palette.js (shared with the terminal;
// the Windows window has palette.ps1 with the same rules). Enter runs the
// button, turns an on/off setting over, opens Settings at any other setting, or
// follows a chat. The 5 used last come first (this device only).
(function () {
  const P = window.MirrorPalette;
  // What was hard to find (friction.js): only from this computer, never from a phone.
  window.mirrorFriction = (kind, text) => { try { if (typeof local === 'function' && local()) post('/friction', { kind, text }); } catch {} };
  if (!P) return;
  const css = document.createElement('style');
  css.textContent = `
#pal { position: fixed; inset: 0; z-index: 60; display: none; background: rgba(0,0,0,.35); }
#pal.on { display: block; }
#pal .pbox { position: absolute; left: 50%; top: 48px; transform: translateX(-50%); width: min(520px, calc(100vw - 16px)); max-height: calc(100vh - 64px); display: flex; flex-direction: column; background: var(--box); border: 1px solid var(--edge); border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,.4); overflow: hidden; }
#pal input { flex: none; margin: 8px; padding: 6px 8px; font: inherit; font-size: 13px; color: var(--text); background: var(--bg); border: 1px solid var(--focus); border-radius: 4px; outline: none; min-width: 0; }
#pal .list { overflow-y: auto; padding: 0 4px 6px; }
#pal .row { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 28px; padding: 4px 8px; border: 0; border-radius: 4px; background: none; color: var(--text); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
#pal .row.pick { background: var(--pick); }
#pal .row .l { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#pal .row .h { flex: none; font-size: 11px; color: var(--dim); }
#pal .row .st { flex: none; font-size: 11px; color: var(--dim); }
#pal .none { padding: 8px 10px; color: var(--dim); font-size: 12px; }
#pal .keys { flex: none; padding: 4px 10px 6px; font-size: 11px; color: var(--dimmer); border-top: 1px solid var(--edge); }
@media (pointer: coarse) { #pal .row { min-height: 36px; } }
`;
  document.head.appendChild(css);
  const el = document.createElement('div');
  el.id = 'pal'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = '<div class="pbox"><input id="palQ" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-controls="palList" aria-expanded="true"><div class="list" id="palList" role="listbox"></div><div class="keys" id="palKeys"></div></div>';
  document.body.appendChild(el);
  const q = el.querySelector('#palQ'); const box = el.querySelector('#palList');
  let shown = []; let pick = 0; let back = null;
  const readRecent = () => { try { return JSON.parse(localStorage.getItem('mirror.palRecent')) || []; } catch { return []; } };
  const saveRecent = (r) => { try { localStorage.setItem('mirror.palRecent', JSON.stringify(r)); } catch {} };
  const value = (s) => (s.scope === 'device' ? devGet(s.key) : CAT.values[s.key]);
  function all() {
    if (!CAT) return [];
    const values = {}; for (const s of CAT.settings) values[s.key] = value(s);
    return P.entries(CAT, { t, values, inApp: !!inApp, chats: (S && S.chats || []).map((c) => ({ path: c.path, title: c.title || c.project })) });
  }
  function draw() {
    shown = P.rank(all(), q.value, readRecent()).slice(0, 60);
    if (pick >= shown.length) pick = Math.max(0, shown.length - 1);
    box.innerHTML = shown.length ? shown.map((e, i) => '<button class="row' + (i === pick ? ' pick' : '') + '" role="option" aria-selected="' + (i === pick) + '" data-pal="' + i + '"><span class="l">' + esc(e.label) + '</span>' +
      (e.kind === 'setting' && e.type === 'bool' ? '<span class="st">' + esc(t(e.state ? 'on' : 'off')) + '</span>' : '') + '<span class="h">' + esc(e.hint) + '</span></button>').join('') : '<div class="none">' + esc(t('No match')) + '</div>';
    const p = box.querySelector('.pick'); if (p) p.scrollIntoView({ block: 'nearest' });
  }
  function open() {
    if (el.classList.contains('on')) return close();
    closeMenus(); back = document.activeElement;
    q.value = ''; pick = 0; q.placeholder = t('Type to find a button, setting or chat');
    el.querySelector('#palKeys').textContent = t('Enter: run   Up/Down: choose   Esc: close');
    el.classList.add('on'); draw(); q.focus();
  }
  function close() { if (q.value.trim() && !shown.length) window.mirrorFriction('noMatch', q.value); el.classList.remove('on'); if (back && back.focus) try { back.focus(); } catch {} }
  async function run(e) {
    close();
    saveRecent(P.used(readRecent(), e));
    if (e.kind === 'action') { if (ACT[e.id]) return ACT[e.id]($('bMenu')); return; }
    if (e.kind === 'chat') { await post('/follow', { path: e.id }); follow = true; convKey = ''; return toast(t('Following that chat')); }
    const s = CAT.settings.find((x) => x.key === e.id); if (!s) return;
    if (s.type !== 'bool' || (s.localOnly && !local())) return settingsSheet(s.key);
    const v = !value(s);
    if (s.scope === 'device') { devSet(s.key, v); setPrefs(); applyView(); if (s.key === 'hotkeys') hotkeysChanged(); }
    else { const r = await post('/settings', { values: { [s.key]: v } }); if (!r.ok) return toast(r.error); await loadCatalog(); }
    toast((v ? t('Turned on: {x}') : t('Turned off: {x}')).replace('{x}', e.label));
  }
  q.addEventListener('input', () => { pick = 0; draw(); });
  q.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); return close(); }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); if (shown.length) { pick = (pick + (ev.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length; draw(); } return; }
    if (ev.key === 'Enter') { ev.preventDefault(); if (shown[pick]) run(shown[pick]); }
  });
  box.addEventListener('click', (ev) => { const b = ev.target.closest('[data-pal]'); if (b) run(shown[Number(b.dataset.pal)]); });
  el.addEventListener('click', (ev) => { if (ev.target === el) close(); });
  document.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && !ev.shiftKey && (ev.key === 'k' || ev.key === 'K')) { ev.preventDefault(); open(); }
  }, true);
  ACT.palette = open;
  window.mirrorPalette = { open, close, run, all };

  // F1 or ?: this player's keyboard shortcuts (catalog "shortcuts", the same list as the Windows and terminal players).
  const kcss = document.createElement('style');
  kcss.textContent = '#sheet .kgrid { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; align-items: center; margin-top: 8px; } #sheet kbd { font: 12px Consolas, monospace; background: var(--box); border: 1px solid var(--edge); border-radius: 3px; padding: 1px 6px; white-space: nowrap; justify-self: start; }';
  document.head.appendChild(kcss);
  async function shortcuts() {
    if (!CAT) await loadCatalog();
    const list = ((CAT && CAT.shortcuts) || []).filter((s) => s.in.includes('web'));
    sheet('<h3>' + esc(t('Keyboard shortcuts')) + '</h3><div class="kgrid" id="kgrid">' + list.map((s) => '<kbd>' + esc(s.keys) + '</kbd><span>' + esc(t(s.label)) + '</span>').join('') + '</div><div class="row sticky"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  }
  ACT.shortcuts = shortcuts;

  // Undo bar (Phase 4): instead of a Yes / No box, the step runs after 5 s unless Undo is pressed.
  const ucss = document.createElement('style');
  ucss.textContent = '#undoBar { position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 70; display: none; align-items: center; gap: 10px; max-width: calc(100vw - 24px); padding: 6px 8px 6px 12px; background: var(--box); color: var(--text); border: 1px solid var(--edge); border-radius: 6px; box-shadow: 0 6px 18px rgba(0,0,0,.35); font-size: 12.5px; } #undoBar.on { display: flex; } #undoBar span { min-width: 0; overflow-wrap: anywhere; } #undoBar button { flex: none; }';
  document.head.appendChild(ucss);
  const bar = document.createElement('div'); bar.id = 'undoBar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite');
  bar.innerHTML = '<span id="undoText"></span><button class="btn main" id="undoBtn"></button>';
  document.body.appendChild(bar);
  let pending = null;
  function undoBar(text, doIt, seconds = 5, onUndo = null) {
    if (pending) { clearInterval(pending.h); const p = pending; pending = null; p.doIt(); }   // the one before goes ahead
    let left = seconds;
    const draw = () => { bar.querySelector('#undoText').textContent = text + '  (' + left + ' s)'; };
    bar.querySelector('#undoBtn').textContent = t('Undo');
    draw(); bar.classList.add('on');
    pending = { doIt, onUndo, h: setInterval(() => { left--; if (left > 0) return draw(); clearInterval(pending.h); const p = pending; pending = null; bar.classList.remove('on'); p.doIt(); }, 1000) };
  }
  bar.querySelector('#undoBtn').onclick = () => { if (!pending) return; window.mirrorFriction('undo', bar.querySelector('#undoText').textContent); clearInterval(pending.h); const p = pending; pending = null; bar.classList.remove('on'); toast(t('Not done.')); if (p.onUndo) p.onUndo(); };
  window.undoBar = undoBar;

  // Message history (Phase 6): Up / Down in an empty box (or at its first line) bring back what you sent; the draft is kept.
  const hist = { list: (() => { try { return JSON.parse(localStorage.getItem('mirror.sent')) || []; } catch { return []; } })(), at: -1, draft: '' };
  const remember = (text) => { text = String(text || '').trim(); if (!text) return; hist.list = [...hist.list.filter((x) => x !== text), text].slice(-50); hist.at = -1; try { localStorage.setItem('mirror.sent', JSON.stringify(hist.list)); localStorage.removeItem('mirror.draft'); } catch {} };
  const plainSendMsg = sendMessage;
  sendMessage = async function () { remember($('msg').value); return plainSendMsg.apply(this, arguments); };
  window.mirrorRemember = remember;   // mirror_web_send.js sends by itself and calls this too
  $('msg').addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.shiftKey || e.altKey || e.ctrlKey || !hist.list.length) return;
    const box = e.target; const before = box.value.slice(0, box.selectionStart);
    if (e.key === 'ArrowUp' && before.includes('\n')) return;
    if (e.key === 'ArrowDown' && (hist.at < 0 || box.value.slice(box.selectionEnd).includes('\n'))) return;
    if (e.key === 'ArrowUp' && hist.at < 0 && box.value.trim() && box.selectionStart !== 0) return;
    e.preventDefault();
    if (hist.at < 0) hist.draft = box.value;
    hist.at = e.key === 'ArrowUp' ? (hist.at < 0 ? hist.list.length - 1 : Math.max(0, hist.at - 1)) : hist.at + 1;
    if (hist.at >= hist.list.length) { hist.at = -1; box.value = hist.draft; } else box.value = hist.list[hist.at];
    box.selectionStart = box.selectionEnd = box.value.length;
    box.dispatchEvent(new Event('input'));
  });
  // Drafts kept (this device): what is typed stays when the page is closed or reloaded.
  try { const d = localStorage.getItem('mirror.draft'); if (d && !$('msg').value) $('msg').value = d; } catch {}
  $('msg').addEventListener('input', () => { try { localStorage.setItem('mirror.draft', $('msg').value); } catch {} });
  window.mirrorHistory = hist;

  // Right-click menus (Phase 6) on chats and on steps; a long press does the same on a phone.
  const at = (x, y) => ({ getBoundingClientRect: () => ({ bottom: y - 4, right: x + 200, top: y, left: x }) });
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast(t('Copied')); } catch { toast(t('Could not copy')); } };
  function menuFor(target, x, y) {
    const chat = target.closest('.chat[data-follow]');
    if (chat) {
      const c = (S && S.chats || []).find((v) => v.path === chat.dataset.follow) || {};
      const jump = chat.querySelector('[data-jump]');
      openMenu(at(x, y), [
        { id: 'f', label: t('Follow'), run: () => chat.click() },
        ...(jump ? [{ id: 'j', label: t('Bring this chat\'s window to the front'), run: () => jump.click() }] : []),
        { id: 'c', label: t('Copy the project folder'), run: () => copy(c.cwd || c.project || '') },
        { id: 't', label: t('Copy the chat\'s title'), run: () => copy(c.title || '') },
        ...(window.mirrorChatLabel ? [{ id: 'n', label: t('Name, colour, note and pin for this chat...'), run: () => window.mirrorChatLabel(c.path) }] : []),
      ]);
      return true;
    }
    const item = target.closest('#conv .item, #conv .user');
    if (item) {
      const cmd = item.querySelector('.in pre'); const outp = item.querySelector('.out pre');
      openMenu(at(x, y), [
        { id: 'a', label: t('Copy'), run: () => copy(item.innerText.trim()) },
        ...(cmd ? [{ id: 'i', label: t('Copy the command'), run: () => copy(cmd.textContent) }] : []),
        ...(outp ? [{ id: 'o', label: t('Copy what it printed'), run: () => copy(outp.textContent) }] : []),
      ]);
      return true;
    }
    return false;
  }
  document.addEventListener('contextmenu', (e) => { if (e.target.closest && menuFor(e.target, e.clientX, e.clientY)) e.preventDefault(); });
  window.mirrorMenuFor = menuFor;

  // "What's new" once per version on this device (a first visit only remembers it: the welcome tour shows then).
  function whatsNew() {
    const w = CAT && CAT.whatsNew; if (!w) return;
    sheet('<h3>' + esc(t("What's new") + ' ' + w.version) + '</h3><ul id="newList">' + w.lines.slice(0, 3).map((l) => '<li>' + esc(t(l)) + '</li>').join('') + '</ul><div class="row sticky"><button class="btn main" data-sheet="close">' + esc(t('OK')) + '</button></div>');
  }
  ACT.whatsNew = async () => { if (!CAT) await loadCatalog(); whatsNew(); };
  setTimeout(async () => {
    try {
      if (!CAT) await loadCatalog();
      const w = CAT && CAT.whatsNew; if (!w) return;
      let seen = ''; try { seen = localStorage.getItem('mirror.seenVersion') || ''; } catch {}
      try { localStorage.setItem('mirror.seenVersion', w.version); } catch {}
      if (seen && seen !== w.version && !$('sheet').classList.contains('on')) whatsNew();
    } catch {}
  }, 2500);
  document.addEventListener('keydown', (ev) => {
    const typing = ev.target && ev.target.matches && ev.target.matches('input, textarea, select, [contenteditable]');
    if (ev.key === 'F1' || (ev.key === '?' && !typing && !ev.ctrlKey && !ev.altKey && !ev.metaKey)) {
      ev.preventDefault(); ev.stopPropagation();
      if ($('kgrid') && $('sheet').classList.contains('on')) closeSheet(); else shortcuts();
    }
  }, true);
})();
