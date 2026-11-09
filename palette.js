// The command palette (Ctrl+K) for every player: one box that finds any button,
// setting or chat by a few typed letters. This file is plain JavaScript that
// runs in Node (terminal player, tests) and in the browser player's page
// (pulled in as {{palettejs}}). The Windows window has the same rules in
// palette.ps1; selftest/palette_test.js checks both give the same order.
//
// Rules (keep palette.ps1 the same):
// - text to match = the shown (translated) words + the English words + the id;
//   lower case, accents removed;
// - each typed word must be found, else the entry is left out:
//   the text starts with it 30, a word of the text starts with it 20,
//   it is inside the text 10, its letters appear in order inside one word
//   of the text that starts with the same letter 2;
// - used lately: +5 (the newest +5, then +4 ... down to +1);
// - higher score first; same score keeps the list's order;
// - nothing typed: the recently used first, then the list's order.
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.MirrorPalette = make();
})(typeof self !== 'undefined' ? self : this, function () {
  const PLACE = { top: 'Bar', message: 'Message box', smart: 'Smart menu', tools: 'Tools' };

  function norm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
  }
  function wordScore(w, text) {
    if (text.startsWith(w)) return 30;
    if ((' ' + text).includes(' ' + w)) return 20;
    if (text.includes(w)) return 10;
    // Letters in order, inside ONE word of the text (dshbrd -> dashboard), first letter the same.
    for (const tw of text.split(' ')) {
      if (tw[0] !== w[0]) continue;
      let i = 0;
      for (const ch of tw) { if (ch === w[i]) i++; if (i === w.length) return 2; }
    }
    return -1;
  }
  // The score of one entry for the typed words; -1 = leave it out.
  function score(query, hay) {
    const words = norm(query).split(' ').filter(Boolean);
    let total = 0;
    for (const w of words) { const s = wordScore(w, hay); if (s < 0) return -1; total += s; }
    return total;
  }

  // Every entry the palette offers.
  // cat: catalog.json; o: { t, chats: [{ path, title }], platform, inApp, values }
  function entries(cat, o) {
    o = o || {};
    const t = o.t || ((s) => s);
    const out = [];
    const add = (e, english) => { e.hay = norm(e.label + ' ' + english + ' ' + e.id); out.push(e); };
    for (const a of cat.actions || []) {
      if (!PLACE[a.place] || a.id === 'palette') continue;
      if (a.os && o.platform && a.os !== o.platform) continue;
      const en = a.only === 'phoneApp' && !o.inApp ? a.elsewhere : a.label;
      add({ kind: 'action', id: a.id, label: t(en), hint: t(PLACE[a.place]) }, en);
    }
    const values = o.values || {};
    for (const s of cat.settings || []) {
      const en = String(s.label || s.key).replace(/:\s*$/, '');
      const e = { kind: 'setting', id: s.key, label: t(en), hint: t('Setting'), type: s.type };
      if (s.type === 'bool') e.state = values[s.key] === undefined ? !!s.default : !!values[s.key];
      // A choice is found by its choices' names too (dark -> Theme).
      const ch = (s.choices || []).map((c) => (c.label ? t(c.label) + ' ' + c.label : String(c.v))).join(' ');
      add(e, en + ' setting ' + ch);
    }
    for (const c of o.chats || []) {
      const title = c.title || c.project || c.path;
      add({ kind: 'chat', id: c.path, label: t('Go to chat: {x}').replace('{x}', title), hint: t('Chat') }, 'Go to chat ' + title);
    }
    return out;
  }

  // The entries for what is typed, best first. recent: ids, newest first.
  function rank(list, query, recent) {
    recent = (recent || []).slice(0, 5);
    const bonus = (e) => { const i = recent.indexOf(e.kind + ':' + e.id); return i < 0 ? 0 : 5 - i; };
    const rows = [];
    list.forEach((e, i) => {
      const s = norm(query) ? score(query, e.hay) : 0;
      if (s < 0) return;
      rows.push({ e, s: s + bonus(e), i });
    });
    rows.sort((a, b) => b.s - a.s || a.i - b.i);
    return rows.map((r) => r.e);
  }
  // Remember a used entry (newest first, at most 5).
  function used(recent, e) { const k = e.kind + ':' + e.id; return [k, ...(recent || []).filter((x) => x !== k)].slice(0, 5); }

  return { entries, rank, score, norm, used, PLACE };
});
