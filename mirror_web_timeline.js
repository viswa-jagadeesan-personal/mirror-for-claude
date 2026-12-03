// The browser / phone player's timeline bar (Phase 5, "a player you can rewind"):
// a thin bar under the chat with marks for what you asked (blue), changed files
// (orange), failed steps (red) and finished answers (green). Drag it, or press a
// mark, to jump to that moment; at one of your messages, "Put files back to how
// they were here" opens Undo with the snapshot of that moment chosen (it shows
// what would change first). Same marks as the Windows window (timeline.ps1) and
// the terminal (the [ and ] keys); the rules are in timeline.js.
(function () {
  const TL = window.MirrorTimeline;
  if (!TL) return;
  const css = document.createElement('style');
  css.textContent = `
#tbar { position: relative; flex: none; height: 22px; margin: 0 10px; display: none; }
#tbar.on { display: block; }
#tbar input { position: absolute; inset: 0; width: 100%; margin: 0; opacity: 0; cursor: pointer; z-index: 2; }
#tbar .track { position: absolute; left: 0; right: 0; top: 10px; height: 2px; background: var(--edge); border-radius: 1px; }
#tbar .mk { position: absolute; top: 6px; width: 4px; height: 10px; margin-left: -2px; border-radius: 1px; }
#tbar .mk.ask { background: var(--link); } #tbar .mk.edit { background: #D97757; } #tbar .mk.fail { background: var(--failed); } #tbar .mk.done { background: var(--done); }
#tbar .knob { position: absolute; top: 4px; width: 10px; height: 14px; margin-left: -5px; border-radius: 3px; background: var(--text); opacity: .85; pointer-events: none; }
#tbarInfo { flex: none; display: none; gap: 8px; align-items: center; margin: 0 10px 2px; font-size: 11.5px; color: var(--dim); }
#tbarInfo.on { display: flex; flex-wrap: wrap; }
#conv .tl-hit { outline: 1px solid var(--focus); outline-offset: 2px; border-radius: 4px; }
@media (pointer: coarse) { #tbar { height: 30px; } #tbar .track { top: 14px; } #tbar .mk { top: 9px; height: 12px; } #tbar .knob { top: 7px; height: 16px; } }
`;
  document.head.appendChild(css);
  const conv = $('conv');
  const bar = document.createElement('div'); bar.id = 'tbar'; bar.dataset.act = 'timeline';
  bar.innerHTML = '<div class="track"></div><div class="marks"></div><div class="knob"></div><input type="range" min="0" max="0" value="0" step="1">';
  const info = document.createElement('div'); info.id = 'tbarInfo'; info.setAttribute('aria-live', 'polite');
  conv.parentElement.insertBefore(bar, conv.nextSibling); conv.parentElement.insertBefore(info, bar.nextSibling);
  const range = bar.querySelector('input');
  let marks = []; let sig = '';
  const rows = () => [...conv.querySelectorAll(':scope > .turn .user, :scope > .turn > .timeline > .item, :scope > .turn > .intr')];   // one per item, in order (each turn: prompt, steps)
  function draw() {
    if (!S || !Array.isArray(S.items)) { bar.classList.remove('on'); return; }
    const s = JSON.stringify([S.followed, S.items.length, S.items.length && S.items[S.items.length - 1].done]);
    if (s === sig) return; sig = s;
    marks = TL.marks(S.items);
    const n = S.items.length;
    bar.classList.toggle('on', n > 3);
    range.max = String(Math.max(0, n - 1)); range.value = range.max;
    range.setAttribute('aria-label', t('Timeline: drag to see any moment'));
    range.title = t('Timeline: drag to see any moment');
    const pos = (i) => (n <= 1 ? 0 : (i / (n - 1)) * 100);
    bar.querySelector('.marks').innerHTML = marks.map((m) => '<span class="mk ' + m.kind + '" style="left:' + pos(m.index).toFixed(2) + '%" title="' + esc(t(TL.LABEL[m.kind])) + '"></span>').join('');
    knob(); info.classList.remove('on');
  }
  function knob() { const n = S.items.length; bar.querySelector('.knob').style.left = (n <= 1 ? 100 : (Number(range.value) / (n - 1)) * 100) + '%'; }
  function go(i) {
    const r = rows(); const el = r[Math.min(i, r.length - 1)]; if (!el) return;
    follow = false;
    for (const x of conv.querySelectorAll('.tl-hit')) x.classList.remove('tl-hit');
    el.classList.add('tl-hit'); el.scrollIntoView({ block: 'center' });
    const it = S.items[i] || {};
    const near = TL.nearest(marks, i);
    let h = '<span>' + esc((it.time ? clock(it.time) + ' · ' : '') + (near ? t(TL.LABEL[near.kind]) : '')) + '</span>';
    if (it.kind === 'user' && local()) h += '<button class="btn" id="tbarBack" data-time="' + esc(it.time || '') + '">' + esc(t('Put files back to how they were here')) + '</button>';
    h += '<button class="btn" id="tbarNow">' + esc(t('Back to now')) + '</button>';
    info.innerHTML = h; info.classList.add('on');
  }
  range.addEventListener('input', () => { knob(); go(Number(range.value)); });
  info.addEventListener('click', async (e) => {
    if (e.target.id === 'tbarNow') { range.value = range.max; knob(); info.classList.remove('on'); for (const x of conv.querySelectorAll('.tl-hit')) x.classList.remove('tl-hit'); follow = true; conv.scrollTop = conv.scrollHeight; return; }
    if (e.target.id === 'tbarBack') {
      const r = await post('/smart', { action: 'snapshots' });
      if (!r.ok) return toast(r.error);
      const snap = TL.snapshotAt(r.list, e.target.dataset.time);
      if (!snap) return toast(t('No snapshot was saved at that moment (only git projects get them).'));
      await openUndo(); previewUndo(snap.id);
    }
  });
  // Keys: [ and ] step from mark to mark (not while typing).
  document.addEventListener('keydown', (e) => {
    if (!bar.classList.contains('on') || e.ctrlKey || e.altKey || e.metaKey || (e.target && e.target.matches && e.target.matches('input, textarea, select'))) return;
    if (e.key !== '[' && e.key !== ']') return;
    const m = TL.step(marks, Number(range.value), e.key === ']' ? 1 : -1); if (!m) return;
    e.preventDefault(); range.value = String(m.index); knob(); go(m.index);
  });
  const plainApply = apply;
  apply = function (next) { plainApply(next); try { draw(); } catch (err) { console.error(err); } };
  ACT.timeline = () => { if (!bar.classList.contains('on')) return toast(t('The timeline shows once a chat has a few steps.')); range.focus(); toast(t('Timeline: drag to see any moment')); const m = TL.step(marks, Number(range.value), -1); if (m) { range.value = String(m.index); knob(); go(m.index); } };
  window.mirrorTimeline = { draw, go, marks: () => marks };
})();
