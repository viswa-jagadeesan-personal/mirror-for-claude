// The timeline's rules (Phase 5), shared by the browser / phone page and the
// terminal player (the Windows window has the same rules in timeline.ps1):
// which moments of a chat get a mark, stepping from mark to mark, and the undo
// snapshot that belongs to one of your messages.
//   items: the followed chat's items as the players get them
//          ({ kind: 'user' | 'claude' | 'tool' | 'thought' | ..., name, done, failed, time })
(function (root) {
  const EDITS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);
  const LABEL = { ask: 'You asked', edit: 'Files changed', fail: 'A step failed', done: 'Claude answered' };
  // One mark per moment: your message, a step that changed files, a failed step,
  // and Claude's last words before your next message (a finished answer).
  function marks(items) {
    const out = [];
    (items || []).forEach((it, i) => {
      if (it.kind === 'user') out.push({ index: i, kind: 'ask' });
      else if (it.kind === 'tool' && it.failed) out.push({ index: i, kind: 'fail' });
      else if (it.kind === 'tool' && EDITS.has(it.name)) out.push({ index: i, kind: 'edit' });
      else if (it.kind === 'claude') {
        const next = (items || []).slice(i + 1).find((x) => x.kind !== 'thought');
        if (!next || next.kind === 'user') out.push({ index: i, kind: 'done' });
      }
    });
    return out;
  }
  // The mark at or just before position i.
  function nearest(list, i) { let best = null; for (const m of list) if (m.index <= i) best = m; return best; }
  // The next (dir 1) or previous (dir -1) mark from position i.
  function step(list, i, dir) {
    if (dir > 0) return list.find((m) => m.index > i) || null;
    for (let k = list.length - 1; k >= 0; k--) if (list[k].index < i) return list[k];
    return null;
  }
  // The undo snapshot saved when that message was sent: the closest one within a minute.
  function snapshotAt(snaps, time) {
    const at = Date.parse(time || ''); if (!Number.isFinite(at)) return null;
    let best = null; let gap = 60000;
    for (const s of snaps || []) { const d = Math.abs(Date.parse(s.time) - at); if (d <= gap) { gap = d; best = s; } }
    return best;
  }
  const api = { marks, nearest, step, snapshotAt, LABEL };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MirrorTimeline = api;
})(typeof window !== 'undefined' ? window : this);
