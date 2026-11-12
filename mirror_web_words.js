// Explained words (Phase 7) in the browser / phone player: technical words in
// Claude's replies and step lines (commit, token, hook ...) get a dotted line;
// hovering or tapping one shows its plain meaning (glossary.json, in the chosen
// language). Code and command boxes are left alone. Smart menu > Explain the
// words lists them all (the Windows window and the terminal have the same list).
(function () {
  const css = document.createElement('style');
  css.textContent = '#conv abbr.gl { text-decoration: underline dotted; text-underline-offset: 3px; cursor: help; } #glossTip { position: fixed; z-index: 75; max-width: min(320px, calc(100vw - 24px)); padding: 6px 9px; background: var(--box); color: var(--text); border: 1px solid var(--edge); border-radius: 5px; font-size: 12px; box-shadow: 0 4px 14px rgba(0,0,0,.35); display: none; } #glossTip.on { display: block; } #sheet dl.gloss dt { font-weight: 600; margin-top: 8px; } #sheet dl.gloss dd { margin: 2px 0 0 0; color: var(--boxdim); }';
  document.head.appendChild(css);
  const tip = document.createElement('div'); tip.id = 'glossTip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip);
  let words = null; let re = null;
  async function load() {
    if (words) return words;
    if (!CAT) await loadCatalog();
    words = (CAT && CAT.glossary) || {};
    const keys = Object.keys(words).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'));
    re = keys.length ? new RegExp('\\b(' + keys.join('|') + ')\\b', 'gi') : null;
    return words;
  }
  const meaning = (w) => { const k = Object.keys(words).find((x) => x.toLowerCase() === w.toLowerCase().replace(/\s+/g, ' ')); return k ? t(words[k]) : ''; };
  // Marks the words inside one element's text, never inside code.
  function mark(root) {
    if (!re) return;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('pre, code, abbr, .in, .out, button, a, input, textarea') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const nodes = []; while (walk.nextNode()) nodes.push(walk.currentNode);
    for (const n of nodes) {
      const s = n.nodeValue; re.lastIndex = 0; if (!re.test(s)) continue; re.lastIndex = 0;
      const frag = document.createDocumentFragment(); let last = 0; let m;
      while ((m = re.exec(s))) {
        frag.appendChild(document.createTextNode(s.slice(last, m.index)));
        const a = document.createElement('abbr'); a.className = 'gl'; a.textContent = m[0]; a.tabIndex = 0; a.setAttribute('aria-label', m[0] + ': ' + meaning(m[0]));
        frag.appendChild(a); last = m.index + m[0].length;
      }
      frag.appendChild(document.createTextNode(s.slice(last)));
      n.parentNode.replaceChild(frag, n);
    }
  }
  function markAll() { for (const el of document.querySelectorAll('#conv .reply, #conv .head .d, #conv .note')) if (!el.dataset.gl) { el.dataset.gl = '1'; mark(el); } }
  function show(a) { const r = a.getBoundingClientRect(); tip.textContent = meaning(a.textContent); tip.classList.add('on'); tip.style.left = Math.max(8, Math.min(r.left, innerWidth - tip.offsetWidth - 8)) + 'px'; tip.style.top = (r.bottom + 6 + tip.offsetHeight > innerHeight ? r.top - tip.offsetHeight - 6 : r.bottom + 6) + 'px'; }
  const hide = () => tip.classList.remove('on');
  document.addEventListener('mouseover', (e) => { const a = e.target.closest && e.target.closest('abbr.gl'); if (a) show(a); else if (!e.target.closest || !e.target.closest('#glossTip')) hide(); });
  document.addEventListener('focusin', (e) => { const a = e.target.closest && e.target.closest('abbr.gl'); if (a) show(a); });
  document.addEventListener('click', (e) => { const a = e.target.closest && e.target.closest('abbr.gl'); if (a) { e.preventDefault(); show(a); } else hide(); });
  document.addEventListener('scroll', hide, true);
  const plainApply = apply;
  apply = function (next) { plainApply(next); if (words) { try { markAll(); } catch {} } };
  load().then(() => { try { markAll(); } catch {} }).catch(() => {});
  ACT.glossary = async () => {
    await load();
    const keys = Object.keys(words).filter((k) => !/^(tokens|repository|subagent|dependencies|compacting|pull request)$/.test(k)).sort((a, b) => a.localeCompare(b));
    sheet('<h3>' + esc(t('Explain the words')) + '</h3><dl class="gloss">' + keys.map((k) => '<dt>' + esc(k) + '</dt><dd>' + esc(t(words[k])) + '</dd>').join('') + '</dl><div class="row sticky"><button class="btn" data-sheet="close">' + esc(t('Close')) + '</button></div>');
  };
  // "Say it again in my language" (Phase 7): asks Claude itself in the followed chat (no extra service).
  const NAMES = { en: 'English', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German', ja: 'Japanese', zh: 'Chinese', hi: 'Hindi', ar: 'Arabic' };
  const translateText = () => (LANG === 'en' || !NAMES[LANG] ? 'Please say your last answer again in plain, simple English: short sentences, no technical words.' : 'Please say your last answer again in ' + NAMES[LANG] + ', in simple words.');
  ACT.translateReply = () => { $('msg').value = translateText(); return sendMessage(); };
  window.mirrorWords = { mark, markAll, meaning: (w) => meaning(w), load };
})();
