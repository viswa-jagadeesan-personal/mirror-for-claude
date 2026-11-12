// Organise many projects (Phase 9) in the browser / phone player: your own name,
// a colour, a short note and a pin for a chat (chat_names.js, shared with the
// Windows window and the terminal), and the chat list grouped by project
// (setting chatGroups). Pinned chats come first in every player.
(function () {
  const COLORS = ['', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'grey'];
  const NAMES = { '': 'No colour', red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', blue: 'Blue', purple: 'Purple', grey: 'Grey' };
  const css = document.createElement('style');
  css.textContent = '.chat .cmark { flex: none; width: 4px; align-self: stretch; border-radius: 2px; margin-right: 4px; } .chat .cnote { display: block; font-size: 11px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .chat .pin { flex: none; font-size: 10px; margin-left: 2px; opacity: .8; } .pgroup { font-size: 10.5px; color: var(--dimmer); text-transform: uppercase; letter-spacing: .04em; padding: 6px 10px 2px; }';
  document.head.appendChild(css);
  // The chat list gets the colour mark, the note and the pin (drawn by the page; added here after it).
  function decorate() {
    if (!S || !S.chats) return;
    const byPath = new Map(S.chats.map((c) => [c.path, c]));
    const rows = [...document.querySelectorAll('.chat[data-follow]')];
    for (const row of rows) {
      const c = byPath.get(row.dataset.follow); if (!c || row.dataset.dec === '1') continue;
      row.dataset.dec = '1';
      if (c.colorHex) { const m = document.createElement('span'); m.className = 'cmark'; m.style.background = c.colorHex; m.title = t(NAMES[c.color] || ''); row.insertBefore(m, row.firstChild); }
      const txt = row.querySelector('.txt');
      if (c.note && txt) { const n = document.createElement('span'); n.className = 'cnote'; n.textContent = c.note; txt.appendChild(n); }
      if (c.pinned && txt) { const p = document.createElement('span'); p.className = 'pin'; p.textContent = '📌'; p.title = t('Pinned'); txt.after(p); }
    }
    // Grouped by project (setting chatGroups): a small heading before each project's first chat.
    if (devGet('chatGroups')) {
      // Each project's chats together (as chat_names.js group() in the terminal and the
      // Windows window): pinned first, then projects in the order of their most urgent chat.
      const gk = (row) => { const c = byPath.get(row.dataset.follow); return !c ? '' : c.pinned ? '\u0001pinned' : (c.project || ''); };
      const rank = new Map(); for (const row of rows) { const g = gk(row); if (!rank.has(g)) rank.set(g, g === '\u0001pinned' ? -1 : rank.size); }
      const sorted = rows.map((r, i) => [r, i]).sort((x, y) => rank.get(gk(x[0])) - rank.get(gk(y[0])) || x[1] - y[1]).map(([r]) => r);
      if (sorted.some((r, i) => r !== rows[i]) && rows[0]) { const mark = document.createComment(''); rows[0].before(mark); let ref = mark; for (const r of sorted) { ref.after(r); ref = r; } mark.remove(); }
      rows.splice(0, rows.length, ...sorted);
      let last = null;
      for (const row of rows) {
        const c = byPath.get(row.dataset.follow); if (!c) continue;
        const key = c.pinned ? '\u0001pinned' : (c.project || '');
        if (key !== last && !(row.previousElementSibling && row.previousElementSibling.classList.contains('pgroup'))) { const h = document.createElement('div'); h.className = 'pgroup'; h.textContent = c.pinned ? t('Pinned') : (c.project || ''); row.before(h); }
        last = key;
      }
    }
  }
  async function labelSheet(path) {
    const c = (S && S.chats || []).find((x) => x.path === (path || S.followed));
    if (!c) return toast(t('No chat to name yet.'));
    sheet('<h3>' + esc(t('Name, colour, note and pin')) + '</h3><div class="desc">' + esc(c.autoTitle || c.title) + '</div>' +
      '<div class="srow col"><span>' + esc(t('Name')) + '</span><input type="text" id="clName" maxlength="60" value="' + esc(c.ownName ? c.title : '') + '" placeholder="' + esc(c.autoTitle || c.title) + '"></div>' +
      '<div class="srow"><span>' + esc(t('Colour')) + '</span><select id="clColor">' + COLORS.map((k) => '<option value="' + k + '"' + ((c.color || '') === k ? ' selected' : '') + '>' + esc(t(NAMES[k])) + '</option>').join('') + '</select></div>' +
      '<div class="srow col"><span>' + esc(t('Note')) + '</span><input type="text" id="clNote" maxlength="140" value="' + esc(c.note || '') + '" placeholder="' + esc(t('For example: waiting on the client')) + '"></div>' +
      '<label class="opt"><input type="checkbox" id="clPin"' + (c.pinned ? ' checked' : '') + '><span>' + esc(t('Pin it to the top of the chat list')) + '</span></label>' +
      '<div class="msg" id="clMsg"></div><div class="row sticky"><button class="btn main" id="clSave">' + esc(t('Save')) + '</button><button class="btn" data-sheet="close">' + esc(t('Cancel')) + '</button></div>');
    $('clSave').onclick = async () => {
      const r = await post('/chatlabel', { path: c.path, name: $('clName').value, color: $('clColor').value, note: $('clNote').value, pinned: $('clPin').checked });
      if (!r.ok) { $('clMsg').textContent = r.error || t('Could not do it'); return; }
      closeSheet(); toast(t('Saved'));
    };
  }
  ACT.renameChat = () => labelSheet();
  window.mirrorChatLabel = labelSheet;
  const plainApply = apply;
  apply = function (next) { plainApply(next); try { decorate(); } catch {} };

  // ---- Past chats (2026-11-13): every chat on this computer, newest first; search; open
  // any to read it; the same small delete. The computer keeps an index (past_chats.js).
  const pastState = { q: '', items: [], found: 0, total: 0 };
  const when = (iso) => { try { const d = new Date(iso); return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
  const busyState = (p) => { const c = S && (S.chats || []).find((x) => x.path === p); return !!(c && /^(working|approval|compacting)$/.test(c.state)); };
  const pastRows = () => pastState.items.map((it) => '<div class="hit past" role="button" tabindex="0" data-past="' + esc(it.path) + '"><b>' + esc(it.title) + '</b><small>' + esc(it.project) + ' · ' + esc(when(it.changed)) + '</small>' +
    (busyState(it.path) ? '' : '<button class="del" data-pastdel="' + esc(it.path) + '" title="' + esc(t('Delete this chat for good')) + '" aria-label="' + esc(t('Delete this chat for good')) + '"><svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true"><path d="M2 3.2h8M4.6 3.2V2h2.8v1.2M3.2 3.2l.6 7h4.4l.6-7" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg></button>') + '</div>').join('');
  async function pastLoad(more) {
    const off = more ? pastState.items.length : 0;
    let r = null; try { r = await (await fetch('/past?t=' + encodeURIComponent(key) + '&q=' + encodeURIComponent(pastState.q) + '&offset=' + off + '&limit=50')).json(); } catch {}
    if (!r || !$('pcList')) return;
    pastState.items = more ? pastState.items.concat(r.items) : r.items; pastState.found = r.found; pastState.total = r.total;
    $('pcList').innerHTML = pastRows() || '<div class="desc">' + esc(t('No chat matches')) + '</div>';
    $('pcInfo').textContent = t('{n} of {all} chats').replace('{n}', pastState.found).replace('{all}', pastState.total);
    $('pcMore').hidden = pastState.items.length >= pastState.found;
  }
  ACT.pastChats = () => {
    pastState.q = '';
    sheet('<h3>' + esc(t('Past chats')) + '</h3><div class="srow"><input type="search" id="pcFind" autocomplete="off" placeholder="' + esc(t('Find a chat by its words or project')) + '" style="flex:1;min-width:0"></div><div class="desc" id="pcInfo" role="status"></div><div class="list" id="pcList"><div class="desc">…</div></div>' +
      '<div class="row sticky"><button class="btn" id="pcMore" hidden>' + esc(t('More')) + '</button><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
    let timer = 0;
    $('pcFind').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => { pastState.q = $('pcFind').value.trim(); pastLoad(false); }, 120); });
    $('pcMore').onclick = () => pastLoad(true);
    pastLoad(false);
  };
  document.addEventListener('click', async (e) => {
    const d = e.target.closest && e.target.closest('[data-pastdel]');
    if (d) {
      e.stopPropagation();
      const it = pastState.items.find((x) => x.path === d.dataset.pastdel);
      if (!confirm(t('Delete this chat for good?') + '\n\n"' + (it ? it.title : '') + '"\n\n' + t('Its whole conversation is removed from this computer. This cannot be undone.'))) return;
      const r = await post('/deletechat', { path: d.dataset.pastdel });
      toast(r.ok ? t('Chat deleted') : t(r.error || 'Could not do it'));
      if (r.ok) pastLoad(false);
      return;
    }
    const p = e.target.closest && e.target.closest('[data-past]');
    if (p) {
      const r = await post('/follow', { path: p.dataset.past });
      if (r && r.ok === false) return toast(t(r.error || 'Could not do it'));
      closeSheet(); follow = true; convKey = '';
      const it = pastState.items.find((x) => x.path === p.dataset.past);
      toast(t('Opened: {x}').replace('{x}', it ? it.title : ''));
    }
  });
  window.mirrorChats = { decorate, pastLoad };
})();
