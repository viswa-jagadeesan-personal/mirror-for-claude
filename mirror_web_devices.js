// Phone and other devices (Phase 10) in the browser / phone player:
//   - swipe the "Allow this?" box: right = Allow, left = Deny, with a short buzz and
//     a 5 s Undo (a risky step is never allowed by a swipe: tap Allow for that);
//   - one phone, many computers: every computer this page was opened from is
//     remembered on this device; Smart menu > My computers switches between them;
//   - low-data mode (setting lowData): long outputs stay folded until tapped;
//   - wide screens (tablets, touch laptops): the chat list on the left, the chat on
//     the right, with bigger touch targets.
(function () {
  const css = document.createElement('style');
  css.textContent = `
#boxes .box.swiping { transition: none; } #boxes .box { transition: transform .2s; touch-action: pan-y; }
#boxes .box .swipehint { font-size: 11px; color: var(--dim); margin-top: 4px; }
body.lowdata #conv .out pre { display: none; } body.lowdata #conv .out.show pre { display: block; }
body.lowdata #conv .out::after { content: attr(data-more); font-size: 11px; color: var(--link); cursor: pointer; } body.lowdata #conv .out.show::after { content: ''; }
@media (min-width: 900px) {
  body.wide { display: grid; grid-template-columns: minmax(240px, 300px) 1fr; grid-template-rows: auto auto auto 1fr auto auto auto; }
  body.wide > * { grid-column: 2; } body.wide > header, body.wide > #appBar, body.wide > #usage { grid-column: 1 / span 2; }
  body.wide > #chats { grid-column: 1; grid-row: 4 / span 4; max-height: none; border-bottom: 0; border-right: 1px solid var(--listedge); }
  body.wide > #conv { grid-row: 4; } body.wide > #tbar, body.wide > #tbarInfo, body.wide > #boxes, body.wide > #smart, body.wide > #sendBar, body.wide > #send { grid-column: 2; }
}
@media (min-width: 900px) and (pointer: coarse) { body.wide .btn, body.wide .icon, body.wide .chat { min-height: 40px; } }
`;
  document.head.appendChild(css);
  const wide = () => document.body.classList.toggle('wide', innerWidth >= 900);
  addEventListener('resize', wide); wide();

  // ---- swipe to answer
  let sx = 0; let sy = 0; let box = null; let dx = 0;
  const boxes = $('boxes');
  boxes.addEventListener('touchstart', (e) => { const b = e.target.closest('.box[role=alertdialog]'); if (!b || e.target.closest('button')) return; box = b; sx = e.touches[0].clientX; sy = e.touches[0].clientY; dx = 0; b.classList.add('swiping'); }, { passive: true });
  boxes.addEventListener('touchmove', (e) => { if (!box) return; dx = e.touches[0].clientX - sx; if (Math.abs(e.touches[0].clientY - sy) > Math.abs(dx)) { dx = 0; return; } box.style.transform = 'translateX(' + Math.max(-120, Math.min(120, dx)) + 'px)'; }, { passive: true });
  boxes.addEventListener('touchend', () => {
    if (!box) return; const b = box; box = null; b.classList.remove('swiping'); b.style.transform = '';
    if (Math.abs(dx) < 90) return;
    const allow = dx > 0;
    if (allow && b.classList.contains('risky')) return toast(t('A risky step needs a tap on Allow, not a swipe.'));
    try { if (navigator.vibrate) navigator.vibrate(30); } catch {}
    const which = allow ? 'allow' : 'deny';
    const words = allow ? t('Allowing this step') : t('Denying this step');
    if (window.undoBar) window.undoBar(words, () => { const btn = document.querySelector('[data-perm="' + which + '"]'); if (btn) btn.click(); });
    else { const btn = document.querySelector('[data-perm="' + which + '"]'); if (btn) btn.click(); }
  });
  // A hint under the box on touch screens.
  const plainApply = apply;
  apply = function (next) {
    plainApply(next);
    try {
      const b = boxes.querySelector('.box[role=alertdialog]');
      if (b && matchMedia('(pointer: coarse)').matches && !b.querySelector('.swipehint')) { const h = document.createElement('div'); h.className = 'swipehint'; h.textContent = b.classList.contains('risky') ? t('Risky: tap a button to answer') : t('Swipe right to allow, left to deny'); b.appendChild(h); }
      document.body.classList.toggle('lowdata', !!devGet('lowData'));
      if (devGet('lowData')) for (const o of document.querySelectorAll('#conv .out:not([data-more])')) o.dataset.more = t('Show what it printed');
    } catch {}
  };
  document.addEventListener('click', (e) => { const o = e.target.closest && e.target.closest('body.lowdata #conv .out'); if (o) o.classList.toggle('show'); });

  // ---- one phone, many computers
  const KEY = 'mirror.computers';
  const list = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
  const save = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, 12))); } catch {} };
  const here = location.origin + location.pathname + '?t=' + encodeURIComponent(key);
  function remember(name) {
    const l = list().filter((c) => c.url !== here && c.origin !== location.origin);
    l.unshift({ url: here, origin: location.origin, name: name || location.host, last: Date.now() }); save(l);
  }
  remember();
  // The computer's own name, when the page learns it.
  const plainApply2 = apply;
  apply = function (next) { plainApply2(next); try { if (S && S.computer && !remember.done) { remember.done = true; remember(S.computer); } } catch {} };
  ACT.computers = () => {
    const l = list();
    sheet('<h3>' + esc(t('My computers')) + '</h3><div class="desc">' + esc(t('Every computer this phone opened Mirror for Claude from. Open one to switch to it.')) + '</div><div class="list">' +
      l.map((c, i) => '<div class="hit"><b>' + esc(c.name) + '</b>' + (c.origin === location.origin ? ' <small>(' + esc(t('this one')) + ')</small>' : '') + '<small>' + esc(new Date(c.last).toLocaleString()) + '</small><div class="row">' + (c.origin === location.origin ? '' : '<a class="btn main" href="' + esc(c.url) + '">' + esc(t('Open')) + '</a>') + '<button class="btn" data-forget="' + i + '">' + esc(t('Forget')) + '</button></div></div>').join('') +
      '</div><div class="row sticky"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  };
  document.addEventListener('click', (e) => { const f = e.target.closest && e.target.closest('[data-forget]'); if (!f) return; const l = list(); l.splice(Number(f.dataset.forget), 1); save(l); ACT.computers(); });
  window.mirrorDevices = { list, remember, wide };
})();
