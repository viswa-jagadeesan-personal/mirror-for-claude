// Phase 2 "understand at a glance" for the browser / phone player (pulled into
// the page after the welcome script, as {{plainjs}}). The words come from the
// server (plain.js, the same in every player) as { key, vars }:
// - a plain status line above the conversation ("❓ Claude needs you" pulses
//   and jumps to the question; "⚠️ Failed" says why);
// - friendly step names with an impact icon and one sentence of why
//   (setting expertView shows the raw tool names instead);
// - the finished card (Done · 3 files changed · [See changes] [Undo all] [Copy reply]);
// - the catch-up card after 5+ minutes away;
// - money in the user's currency (US$ in small print), the weekly forecast and
//   the optional evening line in the smart line.
(function () {
  const tv = (w) => (w ? t(w.key).replace(/\{(\w+)\}/g, (_, n) => (w.vars && w.vars[n] !== undefined ? (n === 'day' || n === 'part' ? t(String(w.vars[n])) : String(w.vars[n])) : '')) : '');
  const css = document.createElement('style');
  css.textContent = `
#plainBar { flex: none; display: none; align-items: center; gap: 6px; padding: 5px 12px; font-size: 12px; color: var(--text); border-bottom: 1px solid var(--edge); background: var(--bar); min-width: 0; }
#plainBar.on { display: flex; }
#usage .fc { font-size: 11px; line-height: 14px; color: var(--dim); }
#usage .fc.soon, #usage .fc.over { color: var(--approval, #F2C14E); }
#plainBar .w { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
#plainBar.k-needs { color: var(--approval, #F2C14E); cursor: pointer; font-weight: 600; }
#plainBar.k-failed { color: var(--failed, #F48771); cursor: pointer; }
#plainBar.k-done { color: var(--done, #8FD9A8); }
@keyframes mirrorPulse { 0%, 100% { opacity: 1; } 50% { opacity: .55; } }
#plainBar.k-needs .i { animation: mirrorPulse 1.2s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) { #plainBar.k-needs .i { animation: none; } }
.head .imp { flex: none; cursor: help; font-size: 12px; }
.fin, .catchup { margin: 10px 0 4px; border: 1px solid var(--edge); border-radius: 6px; padding: 8px 10px; background: var(--bar); display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; font-size: 12px; }
.fin .t, .catchup .t { color: var(--text); flex: 1 1 160px; min-width: 0; }
.fin .acts { display: flex; gap: 6px; flex-wrap: wrap; }
.fin .btn, .catchup .btn { font-size: 12px; padding: 3px 10px; }
.catchup { border-color: var(--blue); }
body.tiny #plainBar, body.view-compact #plainBar { display: none !important; }
@media (pointer: coarse) { .fin .btn, .catchup .btn { min-height: 32px; } }
`;
  document.head.appendChild(css);
  const bar = document.createElement('div');
  bar.id = 'plainBar'; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite');
  bar.innerHTML = '<span class="i" aria-hidden="true"></span><span class="w"></span>';
  $('conv').parentNode.insertBefore(bar, $('conv'));
  bar.onclick = () => {
    const s = S && S.plain && S.plain.status; if (!s) return;
    if (s.kind === 'needs') { const b = $('boxes'); b.scrollIntoView({ block: 'nearest' }); const f = b.querySelector('button, input, [tabindex]'); if (f) f.focus(); }
    if (s.kind === 'failed') toast(tv(s));
  };

  // Steps: friendly words and impact, unless the expert view is on.
  window.stepHead = function (it) {
    const expert = S && S.plain && S.plain.expert;
    if (expert || !it.step) return '<div class="head"><span class="n">' + esc(it.name) + '</span> <span class="d">' + esc(it.text) + '</span></div>';
    const im = it.impact;
    const icon = im ? '<span class="imp" role="img" aria-label="' + esc(t(im.label)) + '" title="' + esc(t(im.label) + ': ' + tv({ key: im.why, vars: im.vars })) + '">' + im.icon + '</span>' : '';
    return '<div class="head">' + icon + '<span class="n" title="' + esc(it.name + (it.text ? ' ' + it.text : '')) + '">' + esc(tv(it.step)) + '</span></div>';
  };

  // Money in the chosen currency, US$ in small print.
  window.plainMoney = function (usd) {
    const m = S && S.plain && S.plain.money; const n = Number(usd || 0);
    const fmt = (v, c) => { try { return new Intl.NumberFormat(LANG === 'en' ? undefined : LANG, { style: 'currency', currency: c, maximumFractionDigits: v >= 100 || c === 'JPY' ? 0 : 2 }).format(v); } catch { return c + ' ' + v.toFixed(2); } };
    if (!m || m.currency === 'USD' || !m.rate) return fmt(n, 'USD');
    return fmt(n * m.rate, m.currency) + ' (US' + fmt(n, 'USD').replace(/^US/, '') + ')';
  };

  // The finished card at the end of the conversation.
  function finCard() {
    const c = $('conv'); const old = c.querySelector('.fin');
    const f = S && S.plain && S.plain.finished;
    if (!f || (S.demo)) { if (old) old.remove(); return; }
    const words = f.bits.map(tv).join(' · ');
    const key = words + f.actions.join();
    if (old && old.dataset.k === key && old === c.lastElementChild) return;
    if (old) old.remove();
    const d = document.createElement('div'); d.className = 'fin'; d.dataset.k = key; d.setAttribute('role', 'group'); d.setAttribute('aria-label', t('Done'));
    const lab = { changes: 'See changes', undo: 'Undo all', copy: 'Copy reply' };
    d.innerHTML = '<span class="t">✅ ' + esc(words) + '</span><span class="acts">' + f.actions.map((a) => '<button class="btn" data-fin="' + a + '">' + esc(t(lab[a])) + '</button>').join('') + '</span>';
    c.appendChild(d);
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-fin]'); if (!b) return;
    const a = b.dataset.fin;
    if (a === 'changes') openChanges();
    else if (a === 'undo') openUndo();
    else if (a === 'copy') {
      const last = [...(S.items || [])].reverse().find((i) => i.kind === 'claude');
      if (last) { try { navigator.clipboard.writeText(last.text).then(() => toast(t('Reply copied')), () => toast(t('Could not copy'))); } catch { toast(t('Could not copy')); } }
    }
  });

  // Catch-up after 5 minutes or more away (page hidden or the computer asleep).
  let away = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { away = { at: Date.now(), path: S && S.followed, n: (S && S.items || []).length, items: JSON.stringify((S && S.items || []).slice(-3)) }; return; }
    if (away) { showCatchUp(Date.now() - away.at, away); away = null; }
  });
  function showCatchUp(ms, from) {
    if (!S || ms < 5 * 60000 || !from || from.path !== S.followed) return false;
    const items = S.items || [];
    // The steps after the last ones seen before leaving.
    let start = items.length; const seen = JSON.parse(from.items || '[]');
    for (let i = items.length - 1; i >= 0; i--) { if (seen.length && JSON.stringify(items.slice(Math.max(0, i - seen.length + 1), i + 1)) === JSON.stringify(seen)) { start = i + 1; break; } }
    if (!seen.length) start = 0;
    const fresh = items.slice(start);
    const steps = fresh.filter((x) => x.kind === 'tool').length;
    if (!steps) return false;
    const files = new Set(fresh.filter((x) => x.kind === 'tool' && /^(Edit|MultiEdit|NotebookEdit|Write)$/.test(x.name)).map((x) => x.text)).size;
    const failed = fresh.filter((x) => x.kind === 'tool' && x.failed).length;
    const bits = [tv({ key: steps === 1 ? '1 step' : '{n} steps', vars: { n: steps } })];
    if (files) bits.push(tv({ key: files === 1 ? '1 file changed' : '{n} files changed', vars: { n: files } }));
    if (failed) bits.push(tv({ key: failed === 1 ? '1 step failed' : '{n} steps failed', vars: { n: failed } }));
    const old = document.querySelector('.catchup'); if (old) old.remove();
    const d = document.createElement('div'); d.className = 'catchup'; d.setAttribute('role', 'status');
    d.innerHTML = '<span class="t">' + esc(tv({ key: 'While you were away ({n} min):', vars: { n: Math.round(ms / 60000) } }) + ' ' + bits.join(', ') + '.') + '</span><button class="btn" data-catchup="1">' + esc(t('OK')) + '</button>';
    bar.parentNode.insertBefore(d, bar.nextSibling);
    return true;
  }
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('[data-catchup]')) { const c = document.querySelector('.catchup'); if (c) c.remove(); } });
  window.mirrorCatchUp = showCatchUp;   // tests

  // The status line and the smart line's extras on every update.
  const plainSmart = drawSmart;
  drawSmart = function () {
    plainSmart();
    const p = S && S.plain; if (!p || prefs.tiny) return;
    const el = $('smart'); const extra = [];
    if (p.evening) extra.push(tv({ key: 'Today: {n} chats, about {money}.', vars: { n: p.evening.chats, money: plainMoney(p.evening.usd).replace(/ \(.*$/, '') } }));
    if (!extra.length) return;
    el.textContent = [el.style.display === 'none' ? '' : el.textContent, ...extra].filter(Boolean).join(' · ');
    el.style.display = 'block';
  };
  const before = apply;
  apply = function (next) {
    before(next);
    const s = next && next.plain && next.plain.status;
    const show = !!s && s.kind !== 'idle' && !next.demo;
    bar.classList.toggle('on', show);
    bar.className = 'on k-' + (s ? s.kind : '') + (show ? '' : ' off'); if (!show) bar.classList.remove('on');
    if (show) { bar.firstChild.textContent = s.icon; const w = tv(s); bar.lastChild.textContent = w; bar.title = s.kind === 'needs' ? t('Click to go to the question') : s.kind === 'failed' ? t('Click to see why') : w; }
    finCard();
    // The weekly forecast, under the weekly bar (not when there is nothing to warn about).
    const u = $('usage'); let fc = u.querySelector('.fc');
    const f = next && next.plain && next.plain.forecast;
    if (f && f.level !== 'ok') { if (!fc) { fc = document.createElement('div'); fc.className = 'fc'; u.appendChild(fc); } fc.textContent = tv(f); fc.className = 'fc ' + f.level; }
    else if (fc) fc.remove();
  };
  // The page may have drawn once before this script came: draw again with the plain words.
  try { convKey = ''; if (S) apply(S); } catch {}
})();
