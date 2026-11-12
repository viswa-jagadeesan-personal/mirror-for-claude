// Welcome tour for the terminal player (mirror.js): the same cards as the
// browser and Windows players (3 cards, the basics, a pretend request and
// question to try). Shows once per computer for the terminal (bridge
// welcome.json { terminal: true }); W shows it again. Nothing is sent to Claude.
//   const tour = require('./mirror_welcome.js').create(ctx)
//   ctx: { bridge, t, say, quiet, toggleSound(), soundOn(), nextLanguage(), langName() }
const fs = require('fs');
const path = require('path');

function create(ctx) {
  const file = path.join(ctx.bridge, 'welcome.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } };
  const remember = () => { try { const s = read(); s.terminal = true; fs.mkdirSync(ctx.bridge, { recursive: true }); fs.writeFileSync(file, JSON.stringify(s)); } catch {} };
  // Shown to new users only: seen in ANY player (terminal, Windows window, browser / phone) counts (2026-11-13).
  const anySeen = () => { const s = read(); return !!(s.terminal || s.windows || s.web); };
  let open = !ctx.quiet && !anySeen();
  let step = 0; let tried = '';
  const t = (s, v) => ctx.t(s, v);
  const CARDS = 5;
  function close() { open = false; tried = ''; remember(); }
  function key(k) {
    if (!open) { if (k === 'W') { open = true; step = 0; tried = ''; return true; } return false; }
    if (k === '\x1b' || k === 'q') { close(); return true; }
    if (k === '\r' || k === '\n' || k === ' ' || k === '\x1b[C') { if (step === CARDS - 1) close(); else step++; return true; }
    if (k === '\x1b[D' || k === 'b') { step = Math.max(0, step - 1); return true; }
    if (step === 3 && k === 's') { ctx.toggleSound(); return true; }
    if (step === 3 && k === 'L') { ctx.nextLanguage(); return true; }
    if (step === 4 && k === 'a') { tried = t('Allowed. A real request looks just like this, here and on your phone.'); return true; }
    if (step === 4 && k === 'd') { tried = t('Denied. Claude is told no and tries another way.'); return true; }
    if (step === 4 && (k === '1' || k === '2')) { tried = t('Answered. Claude gets your choice and carries on.'); return true; }
    return true;   // every other key stays inside the tour
  }
  function draw(W, room, fg, C, bold, cut, wrap) {
    const L = [];
    const text = (s) => { for (const l of wrap(s, W - 4, 4)) L.push('  ' + fg(C.dim, l)); };
    const keyName = (k, w) => `${fg(C.blue, bold(k))} ${w}`;
    L.push(fg(C.line, '─'.repeat(W)));
    if (step === 0) { L.push('  ' + fg(C.orange, '▶|◁') + ' ' + bold(fg(C.text, t('Welcome to Mirror for Claude')))); text(t('See what Claude is doing in every chat, without switching windows.')); }
    if (step === 1) { L.push('  ' + bold(fg(C.text, t('Answer from here')))); text(t('When Claude asks a question or wants to run something, answer right here, or from your phone.')); }
    if (step === 2) { L.push('  ' + bold(fg(C.text, t('You stay in control')))); text(t('Stop Claude, see what changed and put files back. Nothing leaves this computer unless you turn it on.')); }
    if (step === 3) {
      L.push('  ' + bold(fg(C.text, t('The basics')))); text(t('Change these any time in Settings.'));
      L.push('  ' + keyName('s', t('Sound')) + ': ' + bold(t(ctx.soundOn() ? 'On' : 'Off')) + '    ' + keyName('L', t('Language')) + ': ' + bold(ctx.langName()));
      L.push('  ' + fg(C.dim, t('Phone alerts')) + ': ' + fg(C.text, cut(t('in the menu (m), choose Phone'), W - 20)));
    }
    if (step === 4) {
      L.push('  ' + bold(fg(C.text, t('Try it')))); text(t('A pretend request and question. Nothing is sent to Claude.'));
      L.push('  ' + fg(C.approval, t('Claude wants to run:')) + ' ' + fg(C.text, 'npm test') + '   ' + keyName('a', t('Allow')) + '  ' + keyName('d', t('Deny')));
      L.push('  ' + fg(C.approval, t('Which colour for the new button?')) + '   ' + keyName('1', t('Blue')) + '  ' + keyName('2', t('Green')));
      if (tried) L.push('  ' + fg(C.green, '✓ ' + cut(tried, W - 6)));
    }
    L.push('  ' + Array.from({ length: CARDS }, (_, i) => fg(i === step ? C.blue : C.dimmer, i === step ? '●' : '○')).join(' '));
    L.push('  ' + keyName('Enter', t(step === CARDS - 1 ? 'Start' : 'Next')) + (step ? '   ' + keyName('←', t('Back')) : '') + '   ' + keyName('Esc', t(step === CARDS - 1 ? 'Close' : 'Skip')));
    return L.slice(0, Math.max(4, room));
  }
  return { isOpen: () => open, key, draw, close, open: () => { open = true; step = 0; } };
}
module.exports = { create };
