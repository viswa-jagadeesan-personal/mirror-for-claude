// The word list (web_i18n.json) for all three players: every language has
// every key the Windows window and the terminal use (i18n_window_strings.json),
// keeps each {placeholder} exactly, keeps the key letters of terminal hints,
// uses 0-9 digits, adds no hidden direction marks, and no value is empty.
//   node selftest/i18n_check.js
const fs = require('fs');
const path = require('path');
const words = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'web_i18n.json'), 'utf8'));
const keys = [...new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'i18n_window_strings.json'), 'utf8')))];
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 500) : ''}`); } };
const holes = (s) => (String(s).match(/\{\w+\}/g) || []).sort().join(' ');
const KEY_HINTS = { 'q quit  t tiny  c chats  s sound': ['q', 't', 'c', 's'], 'q quit  t tiny  s sound': ['q', 't', 's'], 'a allow  A always  d deny': ['a', 'A', 'd'], '(c shows them)': ['c'], '(t for the full view)': ['t'], 'n: follow newest': ['n'], 'Chats minimized (c shows them)': ['c'], 'U update  x hide': ['U', 'x'], 'x hide': ['x'] };
const langs = Object.keys(words);
check('nine languages (English is the key)', langs.length === 8, langs.join(','));
for (const l of langs) {
  const tab = words[l];
  const missing = keys.filter((k) => !(k in tab));
  check(`${l}: every Windows window / terminal word is there`, missing.length === 0, missing.slice(0, 15).join(' | '));
  const badHoles = Object.keys(tab).filter((k) => holes(k) !== holes(tab[k]));
  check(`${l}: every {placeholder} kept exactly once`, badHoles.length === 0, badHoles.map((k) => `${k} => ${tab[k]}`).join(' | '));
  const empty = Object.keys(tab).filter((k) => !String(tab[k]).trim() && String(k).trim());
  check(`${l}: no empty translation`, empty.length === 0, empty.join(' | '));
  const lostKeys = Object.keys(KEY_HINTS).filter((k) => tab[k] && !KEY_HINTS[k].every((letter) => new RegExp(`(^|[\\s(])${letter}(?=[\\s:])`).test(tab[k])));
  check(`${l}: terminal key hints keep their key letters`, lostKeys.length === 0, lostKeys.map((k) => `${k} => ${tab[k]}`).join(' | '));
  const digits = Object.keys(tab).filter((k) => /[٠-٩۰-۹०-९]/.test(tab[k]));
  check(`${l}: plain 0-9 digits`, digits.length === 0, digits.join(' | '));
  const marks = Object.keys(tab).filter((k) => /[‎‏؜‪-‮]/.test(tab[k]));
  check(`${l}: no hidden direction marks`, marks.length === 0, marks.join(' | '));
  const spaces = keys.filter((k) => tab[k] && (/^\s/.test(k) !== /^\s/.test(tab[k]) || /\s$/.test(k) !== /\s$/.test(tab[k])));
  check(`${l}: leading / trailing spaces kept`, spaces.length === 0, spaces.map((k) => JSON.stringify(k) + ' => ' + JSON.stringify(tab[k])).join(' | '));
  const brands = keys.filter((k) => tab[k] && ['VS Code', 'GitHub', 'ntfy', '/compact', 'Ctrl+Alt+D', 'Shift+Tab'].some((b) => k.includes(b) && !tab[k].includes(b)));
  check(`${l}: names, keys and commands stay as they are`, brands.length === 0, brands.map((k) => `${k} => ${tab[k]}`).join(' | '));
}
// Pattern keys must not swallow each other: a filled-in sentence matches only its own key.
for (const k of keys.filter((x) => /\{\w+\}/.test(x))) {
  const sample = k.replace(/\{\w+\}/g, '7');
  const others = keys.filter((o) => o !== k && /\{\w+\}/.test(o) && new RegExp('^' + o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\w+\\\}/g, '(.+?)') + '$').test(sample) && !keys.includes(sample));
  check(`pattern "${k}" is not taken by another pattern`, others.length === 0 || others.every((o) => o.length < k.length), others.join(' | '));
}
console.log(`i18n: ${checks} checks, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
