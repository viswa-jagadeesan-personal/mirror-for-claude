// Welcome tour and sample chat for the browser / phone player (pulled into
// the page after mirror_web_more.js, as {{welcome}}). Plain words, the
// page's own colours and buttons.
// - Tour: shows once per device (localStorage mirror.welcomed), 3 cards, then
//   the basics (theme, sound, phone alerts), then a pretend Allow and a pretend
//   question to try. Nothing is sent to Claude. Replay: gear menu > Welcome tour.
// - Sample chat: while there is no chat at all, a clearly labelled made-up chat
//   shows how a real one looks. It goes away the moment a real chat exists.
// The server turns both off for tests (MIRROR_TEST_QUIET=1) through WELCOME.
(function () {
  const W = (typeof WELCOME === 'object' && WELCOME) || { tour: true, demo: true };
  const css = document.createElement('style');
  css.textContent = `
#demoBar { display: none; gap: 8px; align-items: center; padding: 6px 12px; background: var(--bar); border-bottom: 1px solid var(--edge); color: var(--dim); font-size: 12px; }
#demoBar.on { display: flex; }
#demoBar b { color: var(--orange, #D97757); font-weight: 600; white-space: nowrap; }
#tour .panel { max-width: 380px; text-align: left; }
#tour .big { display: flex; justify-content: center; margin: 6px 0 2px; }
#tour .big img { width: 56px; height: 56px; }
#tour p { margin: 0; color: var(--dim); line-height: 1.45; }
#tour .dots { display: flex; gap: 6px; justify-content: center; margin: 4px 0; }
#tour .dots i { width: 6px; height: 6px; border-radius: 50%; background: var(--edge); }
#tour .dots i.on { background: var(--blue); }
#tour .row { display: flex; gap: 8px; justify-content: flex-end; align-items: center; flex-wrap: wrap; }
#tour .row .skip { margin-right: auto; background: none; border: 0; color: var(--dim); cursor: pointer; padding: 4px 6px; min-height: 28px; min-width: 44px; }
#tour .opt { display: flex; gap: 6px; flex-wrap: wrap; }
#tour .opt .btn { min-width: 56px; }
#tour .opt .btn[data-tourtheme] { text-transform: capitalize; }
#tour .opt .btn[aria-pressed="true"] { background: var(--blue); border-color: var(--blue); color: #fff; }
#tour .try { border: 1px solid var(--edge); border-radius: 6px; padding: 8px; display: flex; flex-direction: column; gap: 6px; background: var(--bar); }
#tour .try code { font-family: Consolas, 'Cascadia Mono', monospace; }
#tour .done { color: var(--green, #89D185); min-height: 1.2em; }
@media (pointer: coarse) { #tour .btn { min-height: 36px; } }
`;
  document.head.appendChild(css);

  // ------------------------------------------------ sample chat
  const DEMO = '\u0000sample';
  const bar = document.createElement('div');
  bar.id = 'demoBar'; bar.setAttribute('role', 'note');
  bar.innerHTML = '<b>' + t('Sample chat') + '</b><span>' + t('This is how Claude\'s work shows here. Start a chat with Claude Code to see yours.') + '</span>';
  const conv = $('conv'); conv.parentNode.insertBefore(bar, conv);
  function sample(next) {
    const now = Date.now();
    return Object.assign({}, next, {
      demo: true, canSend: false, followed: DEMO, permission: null, question: null,
      chats: [{ path: DEMO, title: t('Sample chat'), state: 'done', cwd: '', project: 'sample-app', time: now, when: now }],
      items: [
        { kind: 'user', text: t('Fix the login bug in app.js and run the tests'), time: now - 240000 },
        { kind: 'thought' },
        { kind: 'tool', name: 'Read', text: 'app.js', done: true },
        { kind: 'claude', text: t('The password check compares the wrong field. I will fix it.') },
        { kind: 'tool', name: 'Edit', text: 'app.js', output: t('Changed 2 lines'), done: true },
        { kind: 'tool', name: 'Bash', text: t('Run the tests'), input: 'npm test', output: '12 passing', done: true },
        { kind: 'claude', text: t('Fixed: login now checks the password. All **12 tests** pass.') },
      ],
    });
  }
  const before = apply;
  apply = function (next) {
    const empty = W.demo && next && Array.isArray(next.chats) && next.chats.length === 0;
    bar.classList.toggle('on', !!empty);
    before(empty ? sample(next) : next);
  };
  window.mirrorSample = sample;   // tests

  // ------------------------------------------------ welcome tour
  // New users only: this device's own note, or the computer's (bridge/welcome.json, any player:
  // a new address of the same computer, Wi-Fi / anywhere / another port, used to show it again).
  const seen = () => { try { return localStorage.getItem('mirror.welcomed') === '1'; } catch { return false; } };
  const remember = () => { try { localStorage.setItem('mirror.welcomed', '1'); } catch {} try { fetch('/welcome?t=' + encodeURIComponent(key), { method: 'POST', headers: { 'X-Mirror-Key': key, 'Content-Type': 'application/json' }, body: '{"seen":true}' }).catch(() => {}); } catch {} };
  const seenAnywhere = () => fetch('/welcome?t=' + encodeURIComponent(key)).then((r) => r.json()).then((j) => !!(j && j.seen)).catch(() => false);
  let step = 0;
  const cards = [
    () => '<div class="big"><img src="' + LOGO_PNG + '" alt="Mirror for Claude logo"></div><h3>' + t('Welcome to Mirror for Claude') + '</h3><p>' + t('See what Claude is doing in every chat, without switching windows.') + '</p>',
    () => '<h3>' + t('Answer from here') + '</h3><p>' + t('When Claude asks a question or wants to run something, answer right here, or from your phone.') + '</p>',
    () => '<h3>' + t('You stay in control') + '</h3><p>' + t('Stop Claude, see what changed and put files back. Nothing leaves this computer unless you turn it on.') + '</p>',
    () => '<h3>' + t('The basics') + '</h3><p>' + t('Change these any time in Settings.') + '</p>'
      + '<div>' + t('Theme') + '</div><div class="opt">' + ['system', 'dark', 'light'].map((th) => '<button class="btn" data-tourtheme="' + th + '" aria-pressed="' + (prefs.theme === th) + '">' + t(th) + '</button>').join('') + '</div>'
      + '<div>' + t('Sound') + '</div><div class="opt"><button class="btn" data-toursound="1" aria-pressed="' + !!prefs.sound + '">' + t('On') + '</button><button class="btn" data-toursound="0" aria-pressed="' + !prefs.sound + '">' + t('Off') + '</button></div>'
      + '<div>' + t('Phone alerts') + '</div><div class="opt"><button class="btn" data-tourphone="1">' + t('Set up my phone…') + '</button></div>',
    () => '<h3>' + t('Try it') + '</h3><p>' + t('A pretend request and question. Nothing is sent to Claude.') + '</p>'
      + '<div class="try"><div>' + t('Claude wants to run:') + ' <code>npm test</code></div><div class="opt"><button class="btn main" data-tourtry="allow">' + t('Allow') + '</button><button class="btn" data-tourtry="deny">' + t('Deny') + '</button></div></div>'
      + '<div class="try"><div>' + t('Which colour for the new button?') + '</div><div class="opt"><button class="btn" data-tourtry="blue">' + t('Blue') + '</button><button class="btn" data-tourtry="green">' + t('Green') + '</button></div></div>'
      + '<div class="done" id="tourDone" aria-live="polite"></div>',
  ];
  const host = document.createElement('div');
  host.id = 'tour'; host.className = 'tourWrap';
  host.style.cssText = 'position:fixed;inset:0;z-index:40;background:rgba(0,0,0,.45);display:none;padding:10px';
  host.setAttribute('role', 'dialog'); host.setAttribute('aria-modal', 'true'); host.setAttribute('aria-label', t('Welcome to Mirror for Claude'));
  document.body.appendChild(host);
  function draw() {
    const last = step === cards.length - 1;
    host.innerHTML = '<div class="panel" style="background:var(--bg);border:1px solid var(--edge);border-radius:8px;margin:auto;width:100%;display:flex;flex-direction:column;gap:10px;padding:16px">'
      + cards[step]()
      + '<div class="dots" aria-hidden="true">' + cards.map((_, i) => '<i class="' + (i === step ? 'on' : '') + '"></i>').join('') + '</div>'
      + '<div class="row"><button class="skip" data-tour="skip">' + t(last ? 'Close' : 'Skip') + '</button>'
      + (step ? '<button class="btn" data-tour="back">' + t('Back') + '</button>' : '')
      + '<button class="btn main" data-tour="next">' + t(last ? 'Start' : 'Next') + '</button></div></div>';
    const b = host.querySelector('[data-tour="next"]'); if (b) b.focus();
  }
  function open(at) { step = at || 0; host.style.display = 'flex'; draw(); }
  function close() { host.style.display = 'none'; host.innerHTML = ''; remember(); }
  window.mirrorTour = { open, close, seen };
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) { if (e.target === host) close(); return; }
    const d = b.dataset;
    if (d.tour === 'next') { if (step === cards.length - 1) close(); else { step++; draw(); } return; }
    if (d.tour === 'back') { step = Math.max(0, step - 1); draw(); return; }
    if (d.tour === 'skip') { close(); return; }
    if (d.tourtheme) { prefs.theme = d.tourtheme; store.set('theme', d.tourtheme); setTheme(); draw(); return; }
    if (d.toursound) { prefs.sound = d.toursound === '1'; store.set('sound', prefs.sound); if (prefs.sound) chime('done'); draw(); return; }
    if (d.tourphone) { close(); phoneSheet(); return; }
    if (d.tourtry) {
      const words = { allow: t('Allowed. A real request looks just like this, here and on your phone.'), deny: t('Denied. Claude is told no and tries another way.'), blue: t('Answered. Claude gets your choice and carries on.'), green: t('Answered. Claude gets your choice and carries on.') };
      const out = host.querySelector('#tourDone'); if (out) out.textContent = '✓ ' + words[d.tourtry];
    }
  });
  host.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key === 'Tab') {   // keep the keys inside the tour
      const f = [...host.querySelectorAll('button')]; if (!f.length) return;
      const i = f.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    }
  });
  // Replay from the gear menu.
  const gearBefore = gearMenu;
  gearMenu = function (anchor) {
    gearBefore(anchor);
    const m = document.querySelector('.menu'); if (!m) return;
    const b = document.createElement('button'); b.dataset.menu = 'tour'; b.textContent = '   ' + t('Welcome tour');
    b.onclick = (e) => { e.stopPropagation(); closeMenus(); open(0); };
    m.appendChild(b);
    m.style.top = Math.max(6, Math.min(parseFloat(m.style.top), innerHeight - m.offsetHeight - 6)) + 'px';
  };
  if (W.tour && !seen() && !prefs.tiny) seenAnywhere().then((old) => {
    if (old) { try { localStorage.setItem('mirror.welcomed', '1'); } catch {} return; }
    setTimeout(() => { if (!seen() && host.style.display !== 'flex') open(0); }, 400);
  });
})();
