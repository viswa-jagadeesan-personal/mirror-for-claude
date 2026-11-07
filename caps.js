// Spending caps on the plan's real usage numbers (limits.js), in percent:
//   capWeekly    stop at this share of the 7-day limit        (0 = off)
//   capFiveHour  stop at this share of the 5-hour window      (0 = off)
//   capDaily     at most this share of the 7-day limit in one day (0 = off;
//                "today" = the weekly number now minus at the day's start)
//   capAction    "ask" (default): Claude must ask before every step once a
//                cap is reached; "stop": the step is refused (Claude stops)
// At 80 % of a cap a warning shows (the usage bar turns amber, an alert goes
// out once); at the cap the bar turns red and guard_hook.js asks or refuses.
const fs = require('fs');
const path = require('path');

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
const settingsFile = () => process.env.MINI_PLAYER_SETTINGS || path.join(__dirname, 'settings.json');

// L: limits.read() result (with .day = { date, used0 } when known).
function evaluate(L, cfg) {
  const out = { warn: [], over: [], today: null };
  if (!L) return out;
  const n = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.min(100, x) : 0; };
  const test = (name, used, cap, words) => {
    if (!cap || used === null || used === undefined) return;
    if (used >= cap) out.over.push(`${words} is at ${used}% (your cap is ${cap}%)`);
    else if (used >= cap * 0.8) out.warn.push(`${words} is at ${used}% (cap ${cap}%)`);
  };
  test('weekly', L.seven_day && L.seven_day.used, n(cfg.capWeekly), 'this week\'s use');
  test('five', L.five_hour && L.five_hour.used, n(cfg.capFiveHour), 'the 5-hour window');
  if (L.seven_day && L.day && L.day.date === localDay()) {
    const now = L.seven_day.used; const at0 = Number(L.day.used0) || 0;
    out.today = now >= at0 ? now - at0 : now;   // a weekly reset during the day
    test('daily', out.today, n(cfg.capDaily), 'today\'s use');
  }
  return out;
}
const localDay = (t) => { const d = t ? new Date(t) : new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const config = () => readJson(settingsFile()) || {};
function check(bridge) {
  const limits = require('./limits.js');
  const L = limits.read(bridge);
  const raw = readJson(path.join(bridge, 'limits.json'));
  if (L && raw && raw.day) L.day = raw.day;
  const cfg = config();
  return { ...evaluate(L, cfg), action: cfg.capAction === 'stop' ? 'stop' : 'ask' };
}

module.exports = { evaluate, check, localDay };
