// The right side of the header of Claude's panel in VS Code (extension 2.1.335), and the two
// buttons that came with it, in the browser / phone player:
//   - "+1.5k -343": lines added and removed in this chat by Claude's file tools (diff_stats.js
//     on the computer; shell-command changes left out, as VS Code says). Click: the Changes view.
//   - Bookmarks: the chat's bookmarked replies, the same list VS Code keeps (bookmarks.js).
//     Each reply's bookmark button sits beside Copy response.
//   - Session history: Past chats.  - New session: + New chat (as before, new icon).
//   - The round arrow at the top right of a message of yours: Fork session from here, Rewind code
//     to here, Fork session and rewind code, with Claude Code's own checkpoints (checkpoints.js);
//     a rewind shows what changes and asks first.
// Pulled into mirror_web.html with the other extras ({{palettejs}}).
'use strict';
(() => {
  // The panel's own icons: bookmark (outline / filled, 24 x 24) and the message actions arrow.
  const BOOK = '<svg viewBox="0 0 24 24" fill="none" stroke-width="1.5" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M17.593 3.322c1.1.128 1.907 1.077 1.907 2.185V21L12 17.25 4.5 21V5.507c0-1.108.806-2.057 1.907-2.185a48.507 48.507 0 0 1 11.186 0Z"/></svg>';
  const BOOKED = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" clip-rule="evenodd" d="M6.32 2.577a49.255 49.255 0 0 1 11.36 0c1.497.174 2.57 1.46 2.57 2.93V21a.75.75 0 0 1-1.085.67L12 18.089l-7.165 3.583A.75.75 0 0 1 3.75 21V5.507c0-1.47 1.073-2.756 2.57-2.93Z"/></svg>';
  window.RWSVG = '<svg viewBox="0 0 24 24" fill="none" stroke-width="3" stroke="currentColor" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3"/></svg>';
  const marked = (it) => !!(S && Array.isArray(S.marked) && (S.marked.includes(it.mid) || S.marked.includes(it.uuid)));
  window.bookmarkButton = (it, i) => {
    if (!it.uuid) return '';
    const on = marked(it); const label = t(on ? 'Remove bookmark' : 'Bookmark response');
    return '<button class="copyr bmk' + (on ? ' on' : '') + '" data-bookmark="' + i + '" title="' + esc(label) + '" aria-label="' + esc(label) + '">' + (on ? BOOKED : BOOK) + '</button>';
  };

  // ---------------------------------------------------------------- the line counter
  // "1.5k" as the panel: one decimal under 10,000 (a trailing .0 dropped), none above.
  const k = (n) => (n >= 1000 ? Number((n / 1000).toFixed(n < 1e4 ? 1 : 0)) + 'k' : String(n));
  const plural = (n, w) => t(n === 1 ? '{n} ' + w : '{n} ' + w + 's').replace('{n}', n.toLocaleString('en-US'));
  function drawDiff() {
    const b = $('bDiff'); if (!b) return;
    const c = S && S.chats && S.chats.find((x) => x.path === S.followed);
    const d = c && c.diff;
    if (!d || !d.files) { b.hidden = true; return; }
    b.hidden = false;
    $('diffIns').textContent = d.added > 0 ? '+' + k(d.added) : '';
    $('diffDel').textContent = d.removed > 0 ? '-' + k(d.removed) : '';
    $('diffFiles').textContent = !d.added && !d.removed ? plural(d.files, 'file') : '';
    const parts = [t('Review changes') + ': ' + plural(d.files, 'file')];
    if (d.added > 0) parts.push(t(d.added === 1 ? '{n} line added' : '{n} lines added').replace('{n}', d.added.toLocaleString('en-US')));
    if (d.removed > 0) parts.push(t(d.removed === 1 ? '{n} line removed' : '{n} lines removed').replace('{n}', d.removed.toLocaleString('en-US')));
    const words = parts.join(', ');
    if (b.dataset.enarialabel !== words) { const tip = words + '. ' + t('Leaves out files changed only by shell commands, and may miss others.'); b.dataset.enarialabel = words; b.dataset.entitle = tip; b.setAttribute('aria-label', words); b.title = tip; }
  }
  $('bDiff').onclick = () => { try { changesId = ''; } catch {} openChanges(); };
  $('bHist').onclick = () => (ACT.pastChats ? ACT.pastChats() : toast(t('Could not do it')));
  $('bBook').onclick = () => openBookmarks();

  // ---------------------------------------------------------------- bookmarks
  let pick = '';
  async function openBookmarks() {
    $('bBook').setAttribute('aria-expanded', 'true');
    const r = await post('/smart', { action: 'bookmarks' });
    const list = (r && r.ok && r.list) || [];
    const sel = list.find((b) => b.uuid === pick);
    let h = '<h3>' + esc(t('Bookmarks')) + '</h3>';
    if (!list.length) h += '<div class="desc">' + esc(t('Bookmark a response with the bookmark button under it to keep it here.')) + '</div>';
    else {
      h += '<ul class="bml" aria-label="' + esc(t('Bookmarked responses')) + '">' + list.map((b) => '<li><button data-bmpick="' + esc(b.uuid) + '" aria-current="' + (b.uuid === pick) + '"><span class="tx">' + esc(b.first === null ? t('Response can\'t be shown') : b.first) + '</span>' + (b.at ? '<span class="tm">' + esc(clock(new Date(b.at).toISOString())) + '</span>' : '') + '</button></li>').join('') + '</ul>';
      if (sel) {
        const shown = !!(sel.mid && document.querySelector('#conv [data-mid="' + CSS.escape(sel.mid) + '"]'));
        h += '<div class="bmr"><div class="acts2">' + (shown ? '<button class="lnk" data-bmshow="' + esc(sel.mid) + '">' + esc(t('Show in session')) + '</button>' : '<span class="desc">' + esc(t('No longer shown in the session')) + '</span>')
          + '<button class="copyr bmk on" data-bmoff="' + esc(sel.uuid) + '" title="' + esc(t('Remove bookmark')) + '" aria-label="' + esc(t('Remove bookmark')) + '">' + BOOKED + '</button></div>'
          + (sel.text === null ? '<div class="desc">' + esc(t('This response can\'t be shown because its session history can\'t be found or read.')) + '</div>' : '<div class="reply">' + markdown(sel.text) + '</div>') + '</div>';
      } else h += '<div class="desc">' + esc(t('Click a bookmark to show it here.')) + '</div>';
    }
    h += '<div class="row sticky"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>';
    sheet(h);
  }
  const sheetClosed = new MutationObserver(() => { if (!$('sheet').classList.contains('on')) $('bBook').setAttribute('aria-expanded', 'false'); });
  sheetClosed.observe($('sheet'), { attributes: true, attributeFilter: ['class'] });
  async function setBookmark(it, on) {
    const r = await post('/smart', { action: 'bookmark', uuid: it.uuid, on, time: it.time || '' });
    if (!r.ok) return toast(t(r.error || 'Could not do it'));
    if (S) { const m = new Set(S.marked || []); if (r.on) m.add(it.mid || it.uuid); else { m.delete(it.mid); m.delete(it.uuid); } S.marked = [...m]; convKey = ''; drawConv(); }
  }

  // ---------------------------------------------------------------- rewind / fork (Claude Code's own checkpoints)
  // The box as Claude's panel: "Rewind code" (or "Fork and rewind" when a fork follows), the line
  // counts, the files and the warning; nothing changes before Rewind / Fork and rewind is pressed.
  async function rewindBox(it, withFork) {
    const title = t(withFork ? 'Fork and rewind' : 'Rewind code');
    let h = '<div class="rwd"><h3>' + esc(title) + '</h3><div class="desc" id="rwdBody">' + esc(t('Checking code changes…')) + '</div><div class="row sticky"><button class="btn main" id="rwdGo" disabled>' + esc(t(withFork ? 'Fork and rewind' : 'Rewind')) + '</button><button class="btn" data-sheet="close">' + esc(t('Cancel')) + '</button></div></div>';
    sheet(h);
    const r = await post('/smart', { action: 'rewindPreview', uuid: it.uuid });
    const body = $('rwdBody'); if (!body) return;
    if (!r.ok) { body.textContent = t('Couldn’t rewind code: {error}').replace('{error}', t(r.error || 'No file checkpoint found for this message.')); return; }
    const go = $('rwdGo');
    if (r.same || !r.files.length) {
      body.innerHTML = '<p>' + esc(t('The code has not changed, so no code will be restored.')) + '</p>';
      if (!withFork) return;
    } else {
      body.innerHTML = '<p class="sum">' + t('{del} will be removed and {add} will be added across {files}:')
        .replace('{del}', '<b class="del">' + esc(plural(r.removed, 'line')) + '</b>').replace('{add}', '<b class="add">' + esc(plural(r.added, 'line')) + '</b>').replace('{files}', esc(plural(r.files.length, 'file')))
        + '</p><ul>' + r.files.map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul><p class="warn">' + esc(t('Restored files go back whole, losing later changes by anyone. Bash changes to other files are not undone.')) + '</p>';
    }
    go.disabled = false;
    go.onclick = async () => {
      go.disabled = true;
      const x = withFork ? await post('/smart', { action: 'forkChat', uuid: it.uuid, id: r.same ? '' : r.id }) : await post('/smart', { action: 'rewindCode', uuid: it.uuid, id: r.id });
      if (x.ok) { closeSheet(); toast(withFork ? forkWords(x) : t('Code rewind successful')); } else { body.insertAdjacentHTML('beforeend', '<p>' + esc(t(withFork ? 'Couldn’t fork the session' : 'Couldn’t rewind code') + ': ' + t(x.error || '')) + '</p>'); }
    };
  }
  const forkWords = (x) => (x.opened === false ? t('Session forked. VS Code did not open it: {error}').replace('{error}', t(x.error || '')) : t('Session forked'));
  async function forkHere(it) {
    const x = await post('/smart', { action: 'forkChat', uuid: it.uuid });
    toast(x.ok ? forkWords(x) : t('Couldn’t fork the session') + ': ' + t(x.error || ''));
  }
  function rewindMenu(btn, it) {
    btn.setAttribute('aria-expanded', 'true');
    const here = (fn) => () => (local() ? fn() : onlyHere());
    openMenu(btn, [
      { id: 'forkHere', label: t('Fork session from here'), run: here(() => forkHere(it)) },
      { id: 'rewindCode', label: t('Rewind code to here'), run: here(() => rewindBox(it, false)) },
      { id: 'forkRewind', label: t('Fork session and rewind code'), run: here(() => rewindBox(it, true)) },
    ]);
    const m = document.querySelector('.menu'); if (m) m.dataset.act = 'rewindMenu';
    const done = () => { if (!document.querySelector('.menu')) { btn.setAttribute('aria-expanded', 'false'); clearInterval(h); } };
    const h = setInterval(done, 200);
  }

  document.addEventListener('click', (e) => {
    const bm = e.target.closest('[data-bookmark]');
    if (bm) { e.stopPropagation(); const it = S && S.items[Number(bm.dataset.bookmark)]; if (it) setBookmark(it, !marked(it)); return; }
    const rw = e.target.closest('[data-rewind]');
    if (rw) { e.stopPropagation(); const it = S && S.items[Number(rw.dataset.rewind)]; if (it) rewindMenu(rw, it); return; }
    const p = e.target.closest('[data-bmpick]');
    if (p) { pick = p.dataset.bmpick; openBookmarks(); return; }
    const off = e.target.closest('[data-bmoff]');
    if (off) { (async () => { const r = await post('/smart', { action: 'bookmark', uuid: off.dataset.bmoff, on: false }); if (!r.ok) return toast(t(r.error || 'Could not do it')); pick = ''; openBookmarks(); })(); return; }
    const show = e.target.closest('[data-bmshow]');
    if (show) {
      closeSheet();
      const el = document.querySelector('#conv [data-mid="' + CSS.escape(show.dataset.bmshow) + '"]');
      if (el) { follow = false; el.scrollIntoView({ block: 'center' }); }
    }
  }, true);

  // Small screens: Bookmarks has no room on the bar; it is in the Smart menu there (as Past chats).
  const plainSmart = smartMenu;
  smartMenu = async function (anchor) {
    await plainSmart(anchor);
    const m = document.querySelector('.menu'); const b = $('bBook');
    if (!m || (b && b.offsetParent)) return;
    const x = document.createElement('button'); x.dataset.menu = 'bookmarks'; x.textContent = t('Bookmarks');
    x.onclick = (e) => { e.stopPropagation(); closeMenus(); openBookmarks(); };
    const past = m.querySelector('[data-menu="pastChats"]');
    m.insertBefore(x, past ? past.nextSibling : null);
  };

  const before = apply;
  apply = function (next) { before(next); drawDiff(); };
  if (S) { convKey = ''; drawConv(); drawDiff(); }
})();
