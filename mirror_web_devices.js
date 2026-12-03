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
#boxes .box .swipehint { font-size: 11px; color: var(--boxdim); margin-top: 4px; }
body.lowdata #conv .out pre { display: none; } body.lowdata #conv .out.show pre { display: block; }
body.lowdata #conv .out::after { content: attr(data-more); font-size: 11px; color: var(--link); cursor: pointer; } body.lowdata #conv .out.show::after { content: ''; }
@media (min-width: 900px) {
  body.wide { display: grid; grid-template-columns: minmax(240px, 300px) 1fr; grid-template-rows: auto auto auto 1fr auto auto auto; }
  body.wide > * { grid-column: 2; } body.wide > header, body.wide > #appBar, body.wide > #upd, body.wide > #usage { grid-column: 1 / span 2; }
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
  // A page's storage belongs to its own address, so each computer's page would only
  // know itself. The phone app keeps one list for all of them (ClaudeRemoteApp
  // .computers); a browser carries the list to the next computer in the link's
  // #mc= part (never sent to a server) and takes pasted links ("Add a computer").
  const KEY = 'mirror.computers';
  const app = window.ClaudeRemoteApp && window.ClaudeRemoteApp.computers ? window.ClaudeRemoteApp : null;
  const okUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && /^[0-9a-fA-F]{32,128}$/.test(x.searchParams.get('t') || ''); } catch { return false; } };
  const clean = (l) => (Array.isArray(l) ? l : []).filter((c) => c && okUrl(c.url)).map((c) => ({ url: c.url, origin: new URL(c.url).origin, name: String(c.name || new URL(c.url).host).slice(0, 80), last: Number(c.last) || 0 }));
  const list = () => { try { return clean(JSON.parse(app ? app.computers() : localStorage.getItem(KEY))); } catch { return []; } };
  const save = (l) => { const s = JSON.stringify(clean(l).slice(0, 12)); try { if (app) app.saveComputers(s); else localStorage.setItem(KEY, s); } catch {} };
  const merge = (more) => { const l = list(); for (const c of clean(more)) { const i = l.findIndex((x) => x.origin === c.origin); if (i < 0) l.push(c); else if (c.last > l[i].last) l[i] = c; } save(l); };
  try { const m = /[#&]mc=([^&]*)/.exec(location.hash); if (m) { merge(JSON.parse(decodeURIComponent(m[1]))); history.replaceState(null, '', location.pathname + location.search); } } catch {}
  const here = location.origin + location.pathname + '?t=' + encodeURIComponent(key);
  function remember(name) {
    const l = list();
    const old = l.find((c) => c.origin === location.origin);
    const rest = l.filter((c) => c.origin !== location.origin);
    rest.unshift({ url: here, origin: location.origin, name: name || (old && old.name !== location.host ? old.name : location.host), last: Date.now() }); save(rest);
  }
  remember();
  // The computer's own name, when the page learns it.
  const plainApply2 = apply;
  apply = function (next) { plainApply2(next); try { if (S && S.computer && !remember.done) { remember.done = true; remember(S.computer); } } catch {} };
  ACT.computers = () => {
    const l = list();
    sheet('<h3>' + esc(t('My computers')) + '</h3><div class="desc">' + esc(t('Every computer this phone opened Mirror for Claude from. Open one to switch to it.')) + '</div><div class="list">' +
      l.map((c, i) => '<div class="hit"><b>' + esc(c.name) + '</b>' + (c.origin === location.origin ? ' <small>(' + esc(t('this one')) + ')</small>' : '') + '<small>' + esc(new Date(c.last).toLocaleString()) + '</small><div class="row">' + (c.origin === location.origin ? '' : '<a class="btn main" data-computer="' + i + '" href="' + esc(c.url) + '">' + esc(t('Open')) + '</a>') + (c.origin === location.origin ? '' : '<button class="btn" data-forget="' + i + '">' + esc(t('Forget')) + '</button>') + '</div></div>').join('') +
      '</div><div class="desc">' + esc(t('Add a computer: paste the link from its phone window.')) + '</div><div class="row"><input id="mcAdd" type="url" autocomplete="off" placeholder="http://…/?t=…" style="flex:1;min-width:0"><button class="btn" id="mcAddGo">' + esc(t('Add')) + '</button></div><div class="desc" id="mcSay" role="status"></div>' +
      '<div class="row sticky"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  };
  document.addEventListener('click', (e) => {
    const f = e.target.closest && e.target.closest('[data-forget]');
    if (f) { const l = list(); l.splice(Number(f.dataset.forget), 1); save(l); ACT.computers(); return; }
    const o = e.target.closest && e.target.closest('[data-computer]');
    if (o) {   // the app switches itself (its alerts follow); a browser takes the list along
      const c = list()[Number(o.dataset.computer)]; if (!c) return;
      e.preventDefault();
      if (app && app.openComputer) app.openComputer(c.url); else location.href = c.url + '#mc=' + encodeURIComponent(JSON.stringify(list()));
      return;
    }
    if (e.target.id === 'mcAddGo') {
      const box = document.getElementById('mcAdd'); const say = document.getElementById('mcSay'); const v = (box.value || '').trim();
      if (!okUrl(v)) { say.textContent = t('That is not a Mirror for Claude link. Copy it from the phone window on that computer.'); return; }
      const u = new URL(v);
      if (u.origin === location.origin) { say.textContent = t('That is this computer.'); return; }
      merge([{ url: u.origin + u.pathname + '?t=' + u.searchParams.get('t'), name: u.host, last: Date.now() }]); ACT.computers();
    }
  });
  window.mirrorDevices = { list, remember, wide };
})();
