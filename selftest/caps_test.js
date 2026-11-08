// Spending caps (caps.js) and the guard hook asking or refusing at a cap.
// Made-up usage numbers and settings only.   node selftest/caps_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'caps-test-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const bridge = path.join(work, 'bridge'); fs.mkdirSync(bridge);
const settings = path.join(work, 'settings.json');
process.env.MINI_PLAYER_SETTINGS = settings;
const caps = require('../caps.js');
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); } };
const later = (h) => new Date(Date.now() + h * 3600000).toISOString();
const limits = (week, five, used0) => fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ time: new Date().toISOString(), seven_day: { used: week, resets_at: later(50) }, five_hour: five === null ? null : { used: five, resets_at: later(2) }, ...(used0 !== undefined ? { day: { date: caps.localDay(), used0 } } : {}) }));
const set = (o) => fs.writeFileSync(settings, JSON.stringify(o));
const hook = (tool = 'Bash') => spawnSync(process.execPath, [path.join(__dirname, '..', 'guard_hook.js')], { input: JSON.stringify({ tool_name: tool, tool_input: { command: 'npm test', description: 'Run the tests' }, session_id: 's', cwd: work }), encoding: 'utf8', env: { ...process.env, MINI_PLAYER_BRIDGE: bridge, MINI_PLAYER_SETTINGS: settings } });

// ---- evaluate
let e = caps.evaluate({ seven_day: { used: 50 }, five_hour: { used: 20 } }, {});
check('no caps set: nothing', e.over.length === 0 && e.warn.length === 0);
e = caps.evaluate({ seven_day: { used: 65 } }, { capWeekly: 80 });
check('65% of a 80% weekly cap: warned (80% of the cap is 64%)', e.warn.length === 1 && e.over.length === 0, JSON.stringify(e));
e = caps.evaluate({ seven_day: { used: 80 } }, { capWeekly: 80 });
check('at the cap: reached', e.over.length === 1 && /this week's use is at 80% \(your cap is 80%\)/.test(e.over[0]), JSON.stringify(e));
e = caps.evaluate({ seven_day: { used: 30 }, five_hour: { used: 92 } }, { capFiveHour: 90 });
check('5-hour cap reached', e.over.length === 1 && /5-hour window/.test(e.over[0]));
e = caps.evaluate({ seven_day: { used: 47 }, day: { date: caps.localDay(), used0: 30 } }, { capDaily: 15 });
check('daily: 47% now - 30% at the day\'s start = 17% today, over a 15% daily cap', e.today === 17 && e.over.length === 1 && /today's use is at 17%/.test(e.over[0]), JSON.stringify(e));
e = caps.evaluate({ seven_day: { used: 5 }, day: { date: caps.localDay(), used0: 90 } }, { capDaily: 15 });
check('daily: a weekly reset during the day counts from 0', e.today === 5 && e.over.length === 0);
e = caps.evaluate({ seven_day: { used: 47 }, day: { date: '2000-01-01', used0: 30 } }, { capDaily: 15 });
check('daily: a start from another day is not used', e.today === null && e.over.length === 0);
check('nonsense caps are ignored', caps.evaluate({ seven_day: { used: 99 } }, { capWeekly: 'x', capFiveHour: -5 }).over.length === 0);

// ---- the guard hook
set({ capWeekly: 80 }); limits(50, 10);
let r = hook();
check('under the cap: the step goes on (the hook says nothing)', r.status === 0 && !r.stdout.trim(), r.stdout);
limits(85, 10);
r = hook(); let out = r.stdout ? JSON.parse(r.stdout) : {};
check('at the cap: Claude must ask, with the reason', out.hookSpecificOutput && out.hookSpecificOutput.permissionDecision === 'ask' && /spending cap: this week's use is at 85%/.test(out.hookSpecificOutput.permissionDecisionReason), r.stdout);
set({ capWeekly: 80, capAction: 'stop' });
r = hook('Write'); out = r.stdout ? JSON.parse(r.stdout) : {};
check('capAction stop: the step is refused', out.hookSpecificOutput && out.hookSpecificOutput.permissionDecision === 'deny' && /stopped until/.test(out.hookSpecificOutput.permissionDecisionReason), r.stdout);
fs.writeFileSync(path.join(bridge, 'limits.json'), '{broken');
r = hook();
check('broken usage file: no cap, the step goes on', r.status === 0 && !r.stdout.trim());
limits(85, 10); fs.writeFileSync(path.join(bridge, 'limits.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(bridge, 'limits.json'), 'utf8')), time: new Date(Date.now() - 8 * 3600000).toISOString() }));
r = hook();
check('numbers older than 6 hours: no cap (not trusted)', !r.stdout.trim());

// ---- check() reads the day start that limits.js writes
limits(47, null, 30); set({ capDaily: 15 });
const c = caps.check(bridge);
check('check(): today and over from the bridge file', c.today === 17 && c.over.length === 1 && c.action === 'ask', JSON.stringify(c));

try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
console.log(`caps: ${checks} checks, ${fails} failed`);
process.exitCode = fails ? 1 : 0;
