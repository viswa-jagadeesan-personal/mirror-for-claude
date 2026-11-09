// The browser / phone player's command palette (Ctrl+K, or Smart menu > Command
// palette). Finding and ranking come from palette.js (shared with the terminal;
// the Windows window has palette.ps1 with the same rules). Enter runs the
// button, turns an on/off setting over, opens Settings at any other setting, or
// follows a chat. The 5 used last come first (this device only).
(function () {
  const P = window.MirrorPalette;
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
  function close() { el.classList.remove('on'); if (back && back.focus) try { back.focus(); } catch {} }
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
})();
