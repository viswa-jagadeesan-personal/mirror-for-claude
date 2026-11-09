// Automatic players for the mini games, shared by the speed tests (computer and real phone):
// each keeps its game going for the whole measurement. Run INSIDE the games page
// (window.MirrorGames); each returns a timer id to clear afterwards.
const G = 'window.MirrorGames';
const AUTO = {
  bugs: `setInterval(() => { const t = ${G}.cur && ${G}.cur.test; if (!t) return; for (const b of t.bugs.slice()) if (b.y > 0.5) t.hitAt(b.c, b.y, 0.2); }, 60)`,
  run: `setInterval(() => { const t = ${G}.cur && ${G}.cur.test; if (!t) return; if (!t.started) t.jump(); for (const o of t.obs) if (o.x - t.P.x < t.P.w * 4 && o.x > t.P.x) t.jump(); }, 30)`,
  pairs: `setInterval(() => { const t = ${G}.cur && ${G}.cur.test; if (!t) return; t.flip(Math.floor(Math.random() * 16)); }, 200)`,
  typing: `setInterval(() => { const i = document.getElementById('tyIn'); const t = ${G}.cur && ${G}.cur.test; if (!i || !t) return; i.value = t.target.slice(0, i.value.length + 1); i.dispatchEvent(new Event('input')); }, 70)`,
  brackets: `setInterval(() => { const t = ${G}.cur && ${G}.cur.test; if (t) t.answer(t.ok); }, 400)`,
  reaction: `setInterval(() => { const t = ${G}.cur && ${G}.cur.test; if (t && t.st !== 'wait') t.hit(); }, 150)`,
  trim: `setInterval(() => { const t = ${G}.cur && ${G}.cur.test; if (!t) return; const i = t.chips.findIndex((c) => c.filler && !c.gone); if (i >= 0) t.cut(i); }, 250)`,
  indent: `setInterval(() => { const t = ${G}.cur && ${G}.cur.test; if (t && t.line) { t.lvl = t.line.want; t.place(); } }, 300)`,
  diff: `setInterval(() => { const t = ${G}.cur && ${G}.cur.test; if (t) t.pick(t.at); }, 500)`,
};
// Frame times and long tasks, put into a page once (works inside the games panel's frame too).
const PROBE = `(() => { if (window.__probe) return; const raf = window.requestAnimationFrame.bind(window); window.__probe = { frames: [], long: [] };
  window.requestAnimationFrame = (f) => raf((t) => { const p = window.__probe.frames; p.push(t); if (p.length > 4000) p.splice(0, 2000); f(t); });
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__probe.long.push(Math.round(e.duration)); }).observe({ type: 'longtask' }); } catch {} })()`;
// Frame numbers since the last reset: count, 50th / 95th percentile, worst, long tasks.
const STATS = `(() => { const f = window.__probe.frames; const d = []; for (let i = 1; i < f.length; i++) d.push(f[i] - f[i - 1]); d.sort((a, b) => a - b);
  const q = (p) => d.length ? Math.round(d[Math.min(d.length - 1, Math.floor(d.length * p))] * 10) / 10 : 0;
  return { frames: f.length, p50: q(0.5), p95: q(0.95), worst: d.length ? Math.round(d[d.length - 1]) : 0, long: window.__probe.long.slice() }; })()`;
module.exports = { AUTO, PROBE, STATS };
