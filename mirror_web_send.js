// Talking to the right place (Phase 8) in the browser / phone player:
//   - "Sending to: <project>" above the message box; when the followed chat changed
//     while you were typing, the first Send only warns (the second sends);
//   - quick replies as chips above the box (setting quickReplies; tap = send);
//   - the prompt library (prompts_library.json, Smart menu): a message with a blank
//     (___) to fill, put in the box with the blank selected;
//   - offline: a message typed while the link to the computer is down waits here
//     and is sent by itself when the link is back ("Will send when back online").
// Same rules as the Windows window (send.ps1) and the terminal (mirror_menu.js).
(function () {
  const css = document.createElement('style');
  css.textContent = '#sendBar { flex: none; margin: 0 10px 4px; display: flex; flex-direction: column; gap: 3px; } #sendHead { display: flex; align-items: center; gap: 4px; min-width: 0; } #sendHead:has(#sendTo:empty):has(#bQuickFold[hidden]) { display: none; } #sendTo { flex: 1 1 auto; min-width: 0; font-size: 11px; color: var(--dim); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } #bQuickFold { margin-left: auto; width: 18px; height: 15px; padding: 0; border: 0; background: none; display: inline-flex; align-items: center; justify-content: center; border-radius: 3px; color: var(--dim); flex: none; cursor: pointer; } #bQuickFold[hidden] { display: none; } #bQuickFold svg { width: 10px; height: 6px; overflow: visible; } @media (hover: hover) { #bQuickFold:hover { background: var(--pick); color: var(--strong); } } @media (pointer: coarse) { #bQuickFold { width: 28px; height: 28px; margin: -7px -5px -7px auto; } } #sendTo:empty { display: none; } #quick { display: flex; flex-wrap: wrap; gap: 4px; } #quick:empty { display: none; } #quick button { font: inherit; font-size: 11px; padding: 2px 8px; border-radius: 10px; border: 1px solid var(--edge); background: var(--list); color: var(--text); cursor: pointer; } #quick button:hover { border-color: var(--focus); } @media (pointer: coarse) { #quick button { padding: 5px 10px; } } #sheet .lib .hit b { display: block; } #sheet .lib .hit span { color: var(--boxdim); font-size: 12px; }';
  document.head.appendChild(css);
  const mbox = $('mbox'); if (!mbox) return;
  const bar = document.createElement('div'); bar.id = 'sendBar';
  bar.innerHTML = '<div id="sendHead"><div id="sendTo" aria-live="polite"></div><button type="button" class="fold" id="bQuickFold" hidden></button></div><div id="quick"></div>';
  // Minimize / show the quick replies: the arrow at the right end of the "Sending to" line,
  // drawn like the chat list's; remembered on this device.
  const FKEY = 'mirror.repliesFolded';
  let folded = false; try { folded = localStorage.getItem(FKEY) === '1'; } catch {}
  let foldShown = '';
  mbox.parentElement.insertBefore(bar, mbox);
  const project = () => { const c = S && S.chats && S.chats.find((x) => x.path === S.followed); return c ? (c.project || '') : ''; };
  let typingFor = ''; let warned = false; let chipsKey = ''; let shownTo = null;
  function draw() {
    const p = project();
    const to = S && S.fresh ? t('Sending to: a new chat in {x}').replace('{x}', S.fresh.project || '') : p ? t('Sending to: {x}').replace('{x}', p) : '';
    if (to !== shownTo) { shownTo = to; $('sendTo').textContent = to; }
    const list = (CAT && CAT.values && Array.isArray(CAT.values.quickReplies)) ? CAT.values.quickReplies : ['Yes, continue', 'Explain more', 'Stop and summarise', 'Run the tests'];
    // While Claude waits on its Allow box or question, the answer goes there, not in a quick
    // reply: the chips step aside so the message box stays on a small phone's screen (360 x 740:
    // it was pushed 70 px below the bottom, Send and the mic out of reach).
    const waiting = !!(S && (S.permission || S.question));
    $('quick').style.display = waiting || folded ? 'none' : '';
    const hasChips = list.some((q) => String(q).trim());
    const fk = folded + '|' + hasChips + '|' + LANG;
    if (fk !== foldShown) {
      foldShown = fk;
      const b = $('bQuickFold'); const label = folded ? t('Show the quick replies') : t('Minimize the quick replies');
      b.hidden = !hasChips; b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-expanded', String(!folded));
      b.innerHTML = '<svg viewBox="0 0 8 4" aria-hidden="true"><path d="' + (folded ? 'M0 0 L4 4 L8 0' : 'M0 4 L4 0 L8 4') + '" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    }
    const key = list.join('|') + LANG;
    if (key !== chipsKey) {
      chipsKey = key;
      $('quick').innerHTML = list.filter((q) => String(q).trim()).slice(0, 8).map((q) => '<button type="button" data-quick="' + esc(q) + '" title="' + esc(t('Send this to Claude now')) + '">' + esc(t(q)) + '</button>').join('');
    }
  }
  $('bQuickFold').addEventListener('click', () => { folded = !folded; try { localStorage.setItem(FKEY, folded ? '1' : '0'); } catch {} draw(); });
  $('quick').addEventListener('click', (e) => { const b = e.target.closest('[data-quick]'); if (!b) return; $('msg').value = b.dataset.quick; sendMessage(); });
  $('msg').addEventListener('input', () => { if ($('msg').value.trim()) { if (!typingFor) typingFor = project(); } else { typingFor = ''; warned = false; } });

  // Offline: kept on this device until the link is back.
  const QKEY = 'mirror.offline';
  const queued = () => { try { return JSON.parse(localStorage.getItem(QKEY)) || []; } catch { return []; } };
  const saveQ = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch {} };
  const online = () => !$('conn').classList.contains('off') && navigator.onLine !== false;
  const plain = sendMessage;
  sendMessage = async function () {
    // The words of the box plus the attached files and "browse the web" (mirror_web_more.js).
    const typed = $('msg').value.trim();
    const text = typeof composeMessage === 'function' ? composeMessage(typed) : typed;
    const p = project();
    if (text && typingFor && p && typingFor !== p && !warned) {
      warned = true;
      return toast(t('The chat changed while you were typing: this now goes to {x}. Press Enter again to send.').replace('{x}', p));
    }
    typingFor = ''; warned = false;
    // Sent at once; held on this device only when it could not be sent (2026-11-15: a moment of
    // "not connected" held messages that would have gone through, and sending them later first
    // switched the followed chat, which cancelled a new chat and sent the next message wrongly).
    if (!text || !S || !S.canSend) return plain.apply(this, arguments);
    const chat = S.fresh ? '' : (S.followed || '');
    const fresh = !!S.fresh;
    $('bSend').disabled = true;
    if (typed && window.mirrorRemember) window.mirrorRemember(typed);   // Up brings it back (message history)
    // + still on its way to the player: waited for, but at most 1.5 s (2026-11-15: its answer was lost
    // on a phone's dead connection and Send waited for ever, nothing sent). The message names the new
    // chat's folder, so the player starts that new chat itself if the + never reached it.
    if (fresh && typeof freshWait !== 'undefined' && freshWait) await Promise.race([freshWait, new Promise((r) => setTimeout(r, 1500))]);
    const r = await post('/send', fresh ? { text, fresh: true, cwd: (S.fresh && S.fresh.cwd) || '' } : { text, path: chat });
    $('bSend').disabled = false;
    const sent = () => { if (typeof messageSent === 'function') messageSent(); };
    if (r && r.ok) { const box = $('msg'); box.value = ''; box.style.height = 'auto'; $('mbox').classList.remove('ready'); sent(); return toast(t('Sent to Claude')); }
    if (r && r.offline && !fresh) {
      saveQ([...queued(), { text, chat, at: Date.now() }].slice(-10));
      $('msg').value = ''; $('msg').dispatchEvent(new Event('input')); sent();
      return toast(t('Will send when back online'));
    }
    return toast(t((r && r.error) || 'Could not do it'));
  };
  let flushing = false;
  async function flush() {
    if (flushing || !online()) return;
    const q = queued(); if (!q.length || !S || !S.canSend) return;
    flushing = true;
    try {
      // Straight to the chat it was written for; the chat on screen is not changed.
      const one = q[0];
      const r = await post('/send', { text: one.text, path: one.chat || '' });
      if (r && r.ok) { saveQ(queued().slice(1)); toast(t('Sent the message you wrote while offline')); }
      else if (r && !r.offline) { saveQ(queued().slice(1)); toast(t((r && r.error) || 'Could not do it')); }
    } finally { flushing = false; }
  }
  setInterval(flush, 3000);

  // Prompt library (Smart menu).
  let LIB = null;
  ACT.library = async () => {
    if (!CAT) await loadCatalog();
    LIB = (CAT && CAT.library) || [];
    sheet('<h3>' + esc(t('Prompt library')) + '</h3><div class="desc">' + esc(t('Choose one: it goes in the message box with the blank (___) selected, ready for your words.')) + '</div><div class="list lib">' + LIB.map((p, i) => '<div class="hit" data-lib="' + i + '" role="button" tabindex="0"><b>' + esc(t(p.title)) + '</b><span>' + esc(p.text) + '</span></div>').join('') + '</div><div class="row sticky"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  };
  const useLib = (i) => { const p = LIB && LIB[i]; if (!p) return; closeSheet(); if (prefs.tiny) toggle('tiny'); const box = $('msg'); box.value = p.text; box.focus(); const at = p.text.indexOf('___'); if (at >= 0) box.setSelectionRange(at, at + 3); else box.setSelectionRange(p.text.length, p.text.length); box.dispatchEvent(new Event('input')); };
  document.addEventListener('click', (e) => { const h = e.target.closest && e.target.closest('[data-lib]'); if (h) useLib(Number(h.dataset.lib)); });
  document.addEventListener('keydown', (e) => { const h = e.target.closest && e.target.closest('[data-lib]'); if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); useLib(Number(h.dataset.lib)); } });

  ACT.quickReplies = (anchor) => { const list = (CAT && CAT.values && Array.isArray(CAT.values.quickReplies)) ? CAT.values.quickReplies : []; if (!list.length) return toast(t('No quick replies set (Settings).')); openMenu(anchor && anchor.getBoundingClientRect ? anchor : $('bMenu'), list.map((q, i) => ({ id: 'q' + i, label: t(q), run: () => { $('msg').value = q; sendMessage(); } }))); };
  const plainApply = apply;
  apply = function (next) { plainApply(next); try { draw(); } catch {} };
  window.mirrorSend = { draw, flush, queued, project };
})();
