// Claude Code's own checkpoints: "Rewind code to here", "Fork session from here" and
// "Fork session and rewind code", the three items of the round arrow beside a message of
// yours in Claude's panel in VS Code (extension 2.1.335). Worked out from what the
// extension and the Claude program do (read in their code, 2026-12-04):
//
// REWIND. Before each message of yours Claude Code saves a checkpoint in the chat's record:
// a "file-history-snapshot" line whose messageId is that message's id, listing every file
// the chat has touched so far with the backup that holds its state at that moment
// (<Claude folder>/file-history/<chat id>/<hash>@v<n>; backupFileName null = the file did
// not exist then). Files first changed during that turn are added to the same snapshot by
// "file-history-delta" lines. Rewinding to a message puts every file the chat ever tracked
// back to its state in that message's snapshot; a file not listed there yet takes its first
// backup (version 1: how it was before the chat changed it). Files that did not exist then
// are deleted (after the others, and kept when a restore failed). The preview counts lines
// the same way: "N lines will be removed and M lines will be added across K files".
// The program does this itself in VS Code (control request rewind_files); the players do the
// same steps on the same files, and only after you confirmed the preview.
//
// FORK. The extension copies the conversation into a new record itself (Sessions.forkSession):
// the messages up to the chosen point (for "from here": the message before yours, which goes
// back into the new chat's box), each with a new id, the new chat id, forkedFrom {sessionId,
// messageUuid}, the last one stamped now; checkpoints are copied with them (backups hard
// linked into the new chat's file history) and the title is "<title> (fork)". The players
// write that same record, then ask the Mirror add-on in VS Code to open it in Claude's panel.
// Plain Node; used by mirror_web.js (browser) and the Windows player (node checkpoints.js ...).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { countDiff, textOf } = require('./diff_stats.js');

const BACKUP_NAME = /^[0-9a-f]{16}(?:[0-9a-f]{48})?@v\d+$/;
const configOf = (rec) => path.dirname(path.dirname(path.dirname(rec)));
const idOf = (rec) => path.basename(rec, '.jsonl');
const okId = (id) => /^[A-Za-z0-9_-]{1,128}$/.test(String(id || ''));
const lc = (p) => (process.platform === 'linux' ? p : p.toLowerCase());

function entries(rec) {
  const out = [];
  for (const line of fs.readFileSync(rec, 'utf8').split('\n')) { if (!line.trim()) continue; try { const e = JSON.parse(line); if (e && typeof e === 'object') out.push(e); } catch {} }
  return out;
}
const cwdOf = (list) => { for (const e of list) if (typeof e.cwd === 'string' && e.cwd) return e.cwd; return ''; };

// ------------------------------------------------------------------ checkpoints
// The snapshots of a record with their deltas folded in, as the program loads them.
function history(list) {
  const snaps = []; const last = new Map();
  for (const e of list) {
    if (e.type === 'file-history-snapshot' && e.snapshot && e.snapshot.trackedFileBackups && typeof e.snapshot.trackedFileBackups === 'object') {
      const s = { messageId: e.messageId || e.snapshot.messageId, timestamp: e.snapshot.timestamp || e.timestamp, files: { ...e.snapshot.trackedFileBackups }, update: !!e.isSnapshotUpdate };
      // A snapshot update replaces the one of the same message.
      const at = e.isSnapshotUpdate ? snaps.findIndex((x) => x.messageId === s.messageId) : -1;
      if (at >= 0) snaps[at] = s; else snaps.push(s);
      last.set(s.messageId, s);
    } else if (e.type === 'file-history-delta' && typeof e.trackingPath === 'string' && e.backup) {
      const s = last.get(e.snapshotMessageId);
      if (s) s.files[e.trackingPath] = e.backup;
    }
  }
  const tracked = new Set(); for (const s of snaps) for (const k of Object.keys(s.files)) tracked.add(k);
  return { snaps, tracked };
}
const firstBackup = (h, name) => { for (const s of h.snaps) { const b = s.files[name]; if (b && b.version === 1) return b; } return undefined; };
const fullOf = (name, cwd) => (path.isAbsolute(name) ? name : path.join(cwd, name));
function readText(file) {
  let st; try { st = fs.lstatSync(file); } catch { return { exists: false }; }
  if (!st.isFile()) return { exists: true, odd: true };
  const buf = fs.readFileSync(file); const text = buf.length <= 8388608 ? textOf(buf) : null;
  return { exists: true, buf, text };
}
// What going back to `uuid` would change, file by file.
function plan(rec, uuid) {
  const list = entries(rec); const cwd = cwdOf(list); const h = history(list);
  const snap = [...h.snaps].reverse().find((s) => s.messageId === uuid);
  if (!snap) return { error: 'No file checkpoint found for this message.' };
  const dir = path.join(configOf(rec), 'file-history', idOf(rec));
  const steps = [];
  for (const name of h.tracked) {
    const b = snap.files[name] !== undefined ? snap.files[name] : firstBackup(h, name);
    const bn = b ? b.backupFileName : undefined;
    if (bn === undefined) continue;
    const file = fullOf(name, cwd); const now = readText(file);
    if (now.odd) continue;
    if (bn === null) { if (now.exists) steps.push({ name, file, del: true, added: 0, removed: now.text == null ? 0 : (countDiff(now.text, '') || { removed: 0 }).removed }); continue; }
    if (!BACKUP_NAME.test(bn)) continue;
    const was = readText(path.join(dir, bn)); if (!was.exists || was.odd) continue;
    if (now.buf && now.buf.equals(was.buf)) continue;
    if (now.exists && (now.text == null || was.text == null)) { steps.push({ name, file, from: path.join(dir, bn), added: 0, removed: 0 }); continue; }
    // The bytes differ (or the file is gone) even when the lines are equal: only CRLF / LF or a
    // byte order mark changed, or a file that was empty then was deleted. Restored with 0 / 0 lines.
    const d = countDiff(now.exists ? now.text : '', was.text == null ? '' : was.text) || { added: 0, removed: 0 };
    steps.push({ name, file, from: path.join(dir, bn), added: d.added, removed: d.removed });
  }
  steps.sort((a, b) => Number(!!a.del) - Number(!!b.del));
  return { cwd, steps };
}
const shown = (s, cwd) => { const r = cwd ? path.relative(cwd, s.file) : s.file; return r && !r.startsWith('..') && !path.isAbsolute(r) ? r : s.file; };
const fingerprint = (uuid, steps) => crypto.createHash('sha256').update(JSON.stringify([uuid, steps.map((s) => [s.file, !!s.del, s.added, s.removed])])).digest('hex').slice(0, 16);

// The preview box: { ok, same, added, removed, files: [shown paths], id } (added = lines the
// rewind puts back, removed = lines it takes away), or { ok: false, error }.
function rewindPreview(rec, uuid) {
  try {
    const p = plan(rec, String(uuid || ''));
    if (p.error) return { ok: false, error: p.error };
    const added = p.steps.reduce((n, s) => n + s.added, 0); const removed = p.steps.reduce((n, s) => n + s.removed, 0);
    return { ok: true, same: !p.steps.length, added, removed, files: p.steps.map((s) => shown(s, p.cwd)), id: fingerprint(uuid, p.steps) };
  } catch (e) { return { ok: false, error: e.message }; }
}
// The rewind itself; `id` must be the preview's (nothing changed since it was shown).
function rewind(rec, uuid, id) {
  const p = plan(rec, String(uuid || ''));
  if (p.error) return { ok: false, error: p.error };
  if (fingerprint(uuid, p.steps) !== String(id || '')) return { ok: false, error: 'The files changed since the preview. Look at it again.' };
  const restored = []; const deleted = []; const failed = []; const refused = [];
  for (const s of p.steps) {
    try {
      let st = null; try { st = fs.lstatSync(s.file); } catch {}
      if (st && (st.isSymbolicLink() || !st.isFile())) { refused.push(shown(s, p.cwd)); continue; }
      if (s.del) {
        if (failed.length) continue; // kept when a restore failed, as Claude Code does
        if (st) fs.unlinkSync(s.file);
        deleted.push(shown(s, p.cwd)); continue;
      }
      const bytes = fs.readFileSync(s.from);
      fs.mkdirSync(path.dirname(s.file), { recursive: true });
      // Written beside it and renamed in; the file keeps its mode (an executable script stays one),
      // and the temporary copy never stays behind in the project when the rename fails.
      const tmp = `${s.file}.mirror-rewind-${process.pid}`;
      try {
        fs.writeFileSync(tmp, bytes);
        if (st) { try { fs.chmodSync(tmp, st.mode & 0o7777); } catch {} }
        fs.renameSync(tmp, s.file);
      } catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; }
      restored.push(shown(s, p.cwd));
    } catch { failed.push(shown(s, p.cwd)); }
  }
  if (failed.length && !restored.length && !deleted.length) return { ok: false, error: `No files were restored: ${failed.length} failed.`, failed, refused };
  return { ok: true, restored, deleted, failed, refused };
}

// ------------------------------------------------------------------ fork
const BT = (e) => (e && e.attachment && typeof e.attachment.source_uuid === 'string' ? e.attachment.source_uuid : undefined);
function A3(arr, id) { const n = arr.findIndex((r) => r.uuid === id); return n !== -1 ? n : arr.findIndex((r) => BT(r) === id); }
function chainOf(leaf, map) {
  const out = []; const seen = new Set();
  for (let o = leaf; o;) { if (seen.has(o.uuid)) break; seen.add(o.uuid); out.push(o); const p = o.parentUuid || o.logicalParentUuid; o = p ? map.get(p) : undefined; }
  return out.reverse();
}
const msgId = (e) => (e.type === 'assistant' && e.message && typeof e.message.id === 'string' ? e.message.id : undefined);
const toolIds = (e, type, key) => (e.message && Array.isArray(e.message.content) ? e.message.content.filter((b) => b && b.type === type && typeof b[key] === 'string').map((b) => b[key]) : []);
// Parallel tool calls: the other parts of each reply and their results join the chain.
function withSiblings(all, chain) {
  const inChain = new Set(chain.map((e) => e.uuid)); const ids = new Set(chain.map(msgId).filter(Boolean));
  const calls = new Set(); for (const e of all) if (ids.has(msgId(e))) for (const t of toolIds(e, 'tool_use', 'id')) calls.add(t);
  const extra = all.filter((e) => !inChain.has(e.uuid) && ((ids.has(msgId(e))) || (e.type === 'user' && toolIds(e, 'tool_result', 'tool_use_id').some((t) => calls.has(t)))));
  if (!extra.length) return chain;
  const order = new Map(all.map((e, i) => [e.uuid, i]));
  return [...chain, ...extra].sort((a, b) => (order.get(a.uuid) ?? 1e15) - (order.get(b.uuid) ?? 1e15));
}
function textOfUser(e) {
  if (!e || e.type !== 'user' || e.isMeta || e.isCompactSummary || !e.message) return undefined;
  const c = e.message.content; const parts = [];
  if (typeof c === 'string') parts.push(c);
  else if (Array.isArray(c)) for (const b of c) { if (!b || typeof b !== 'object') continue; if (b.type === 'tool_result') return undefined; if (b.type === 'text' && typeof b.text === 'string') parts.push(b.text); }
  const t = parts.join('\n').trim();
  return t || undefined;
}
// The message the fork resumes at for "Fork session from here" on message `uuid`: the user or
// assistant message before it in the conversation (none for the chat's first message).
function forkPoint(rec, uuid) {
  const list = entries(rec); const map = new Map(); for (const e of list) if (e.uuid) map.set(e.uuid, e);
  const me = map.get(uuid); if (!me) return { error: 'That message is not in the chat any more.' };
  const chain = chainOf(me, map);
  for (let i = chain.length - 2; i >= 0; i--) {
    const o = chain[i];
    if (o.isSidechain || o.isMeta) continue;
    if ((o.type === 'assistant' && !(o.message && o.message.model === '<synthetic>')) || o.type === 'user' || o.isStoredSummary) return { at: o.uuid, text: textOfUser(me) || '' };
  }
  return { at: null, text: textOfUser(me) || '' };
}

// Writes the forked record (Claude Code's own format) next to the source; returns { sessionId, file, title }.
function fork(rec, at, opts = {}) {
  const s = idOf(rec); if (!okId(s)) throw new Error('invalid session id');
  const all = entries(rec);
  const msgs = all.filter((e) => typeof e.uuid === 'string' && ['user', 'assistant', 'system', 'attachment', 'progress'].includes(e.type));
  const map = new Map(); for (const e of msgs) map.set(e.uuid, e);
  const l = [...map.values()];
  const latest = [...l].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())[0];
  if (!latest) throw new Error(`No messages found for session ${s}`);
  let u = chainOf(latest, map);
  if (at) {
    const main = l.filter((e) => !e.isSidechain);
    const U = [...u].reverse().find((e) => e.type === 'user' || e.type === 'assistant') || latest;
    const Q = u.concat(main.slice(main.indexOf(U) + 1));
    const ge = A3(Q, at);
    if (ge !== -1 && ge < u.length) u = u.slice(0, ge + 1);
    else { const se = Q[ge] || map.get(at) || main[A3(main, at)]; if (!se) throw new Error(`Message ${at} not found in session ${s}`); u = chainOf(se, map); }
  }
  const p = at ? u[u.length - 1].uuid : undefined;
  const f = u.map((e) => e.type === 'user' || e.type === 'assistant').lastIndexOf(true);
  const h = u.findIndex((e, i) => i > f && e.type === 'system' && e.subtype === 'compact_boundary');
  if (h > 0) u = u.slice(0, h);
  const last = u[u.length - 1];
  u = withSiblings(l.slice(0, l.indexOf(last) + 1), u).filter((e) => e !== last).concat(last);
  // Messages kept across a compaction come along with it.
  const byId = new Map(l.map((e) => [e.uuid, e])); const have = new Set(u.map((e) => e.uuid)); const S = u; u = [];
  const kept = (e) => { const m = e.compactMetadata; if (!m || typeof m !== 'object') return []; const pm = m.preservedMessages; const ps = m.preservedSegment; return [...(pm && Array.isArray(pm.uuids) ? pm.uuids : []), ...(ps && typeof ps === 'object' ? [ps.headUuid, ps.tailUuid] : [])]; };
  for (const e of S) {
    if (e.type !== 'system' || e.subtype !== 'compact_boundary') { u.push(e); continue; }
    const m = e.compactMetadata || {}; const P = m.preservedMessages || m.preservedSegment;
    if (!P) { u.push(e); continue; }
    const Qs = new Set(kept(e)); const after = new Set(S.slice(S.indexOf(e) + 1).map((x) => x.uuid));
    const split = at !== undefined && at !== null && [...Qs].some((x) => after.has(x)) && [...Qs].some((x) => !after.has(x));
    if (split) u = u.filter((x) => !Qs.has(x.uuid));
    if (!have.has(P.anchorUuid) || P.anchorUuid === p || split) { u.push({ ...e, compactMetadata: { ...m, preservedMessages: undefined, preservedSegment: undefined } }); continue; }
    for (const id of kept(e)) { const add = []; for (let x = byId.get(id); x && !have.has(x.uuid); x = byId.get(x.parentUuid)) { have.add(x.uuid); add.push(x); } for (const x of add.reverse()) u.push(x); }
    u.push(e);
  }
  const b = crypto.randomUUID();
  const out = path.join(opts.dir || path.dirname(rec), `${b}.jsonl`);
  const snaps = new Map(); const deltas = [];
  for (const e of all) { if (e.type === 'file-history-snapshot' && e.snapshot && e.snapshot.trackedFileBackups && typeof e.snapshot.trackedFileBackups === 'object') snaps.set(e.messageId, e); else if (e.type === 'file-history-delta') deltas.push(e); }
  const R = new Map(); for (const e of u) R.set(e.uuid, crypto.randomUUID());
  const k = new Map(); u.forEach((e, i) => k.set(e.uuid, i));
  for (const d of deltas) {
    const U = k.get(d.messageId); if (U === undefined) continue;
    const K = snaps.has(d.snapshotMessageId) && (k.get(d.snapshotMessageId) ?? Infinity) <= U ? d.snapshotMessageId : ([...u.slice(0, U + 1)].reverse().find((q) => snaps.has(q.uuid)) || {}).uuid;
    const n = K !== undefined && snaps.get(K);
    if (n) snaps.set(K, { ...n, snapshot: { ...n.snapshot, trackedFileBackups: { ...n.snapshot.trackedFileBackups, [d.trackingPath]: d.backup } } });
  }
  const x = u.filter((e) => e.type !== 'progress');
  if (!x.length) throw new Error(`Session ${s} has no messages to fork`);
  const now = new Date().toISOString(); const lines = []; const D = []; const linked = new Set();
  const config = configOf(rec);
  // Claude's plan for the chat (if it has one) gets its own copy under a new name.
  let slug = [...u].reverse().map((e) => e.slug).find((g) => typeof g === 'string' && /^[a-z0-9]+(-[a-z0-9]+)+$/.test(g));
  if (slug) {
    const plan = path.join(config, 'plans', `${slug}.md`);
    if (fs.existsSync(plan)) { const tail = (/-of-[0-9a-f-]{36}$/.exec(slug) || [''])[0]; const ns = `forked-plan-${crypto.randomBytes(4).toString('hex')}${tail}`; try { fs.copyFileSync(plan, path.join(config, 'plans', `${ns}.md`), fs.constants.COPYFILE_EXCL); slug = ns; } catch { slug = undefined; } } else slug = undefined;
  }
  const requestSessionId = (e) => (e.type !== 'assistant' ? undefined : [e.requestSessionId, e.forkedFrom && e.forkedFrom.sessionId, e.sessionId].find((v) => typeof v === 'string'));
  const remapMeta = (e) => {
    const m = e.compactMetadata; if (e.type !== 'system' || !m || typeof m !== 'object' || Array.isArray(m)) return {};
    const { preservedMessages: pm, preservedSegment: ps, runningTurnSends: rs, ...rest } = m;
    if (pm === undefined && ps === undefined && rs === undefined) return {};
    const a = (v) => (typeof v === 'string' ? R.get(v) ?? v : v);
    const o = (v, keys) => { if (!v || typeof v !== 'object' || Array.isArray(v)) return v; const c = { ...v }; for (const key of keys) if (key in c) c[key] = Array.isArray(c[key]) ? c[key].map(a) : a(c[key]); return c; };
    return { compactMetadata: { ...rest, ...(pm !== undefined && { preservedMessages: o(pm, ['anchorUuid', 'uuids', 'allUuids']) }), ...(ps !== undefined && { preservedSegment: o(ps, ['headUuid', 'anchorUuid', 'tailUuid']) }) } };
  };
  for (const [i, U] of x.entries()) {
    let Q = null;
    if (U.parentUuid) {
      let Re = U.parentUuid; let zt = k.get(U.uuid);
      while (Re) { const n = k.get(Re); if (n === undefined || n >= zt) break; const eo = u[n]; if (eo.type !== 'progress') { Q = R.get(Re) || null; break; } zt = n; Re = eo.parentUuid; }
    }
    const ge = k.get(U.uuid); const prev = u[ge - 1];
    const Se = U.type === 'user' ? U.sourceToolAssistantUUID : U.type === 'assistant' && prev && prev.type === 'assistant' && prev.message && U.message && prev.message.id === U.message.id ? prev.uuid : undefined;
    if (Q === null && U.parentUuid && Se && (k.get(Se) ?? Infinity) < ge) Q = R.get(Se) ?? null;
    const src = BT(U); const srcNew = src !== undefined ? R.get(src) : undefined;
    const Er = {
      ...U,
      ...(U.type === 'system' && U.subtype === 'model_refusal_fallback' ? { neutralizedByFork: true } : {}),
      ...remapMeta(U),
      ...(srcNew !== undefined && U.type === 'attachment' && U.attachment.type === 'queued_command' ? { attachment: { ...U.attachment, source_uuid: srcNew } } : {}),
      uuid: R.get(U.uuid), parentUuid: Q,
      logicalParentUuid: U.logicalParentUuid == null ? U.logicalParentUuid : R.get(U.logicalParentUuid) ?? null,
      sessionId: b, requestSessionId: requestSessionId(U), forkedFrom: { sessionId: s, messageUuid: U.uuid },
      timestamp: i === x.length - 1 ? now : U.timestamp, sessionKind: undefined, slug, entrypointInherited: undefined,
    };
    D.push(Er); lines.push(JSON.stringify(Er));
    const He = snaps.get(U.uuid);
    if (He) {
      const Re = R.get(U.uuid);
      lines.push(JSON.stringify({ ...He, messageId: Re, snapshot: { ...He.snapshot, messageId: Re } }));
      linkBackups(He.snapshot, config, s, b, linked);
    }
  }
  let summary; const titles = []; const orgs = []; let owner = null;
  for (const e of all) {
    if (e.type === 'summary' && e.leafUuid === u[u.length - 1].uuid) summary = e.summary;
    else if (e.type === 'custom-title' && typeof e.customTitle === 'string') titles.push(e.customTitle);
    else if (e.type === 'hybrid-organization' && e.organizationUuid && !orgs.includes(e.organizationUuid)) orgs.push(e.organizationUuid);
    else if (e.type === 'session-owner') owner = e;
  }
  const lastNew = D[D.length - 1].uuid;
  if (summary && lastNew) lines.push(JSON.stringify({ type: 'summary', leafUuid: lastNew, summary }));
  // The first message's words (pasted text unwrapped, as VS Code does).
  let first = ''; for (const e of D) { const w = textOfUser(e); if (w) { first = w.replace(/<pasted_content id="[^"]*">([\s\S]*?)<\/pasted_content id="[^"]*">/g, '$1').replace(/\s+/g, ' ').trim().slice(0, 200); if (first) break; } }
  const title = `${titles[titles.length - 1] || first || 'Forked session'} (fork)`;
  lines.push(JSON.stringify({ type: 'custom-title', sessionId: b, customTitle: title }));
  const head = orgs.map((o) => JSON.stringify({ type: 'hybrid-organization', sessionId: b, organizationUuid: o }));
  if (owner) { const { type, sessionId, ...rest } = owner; head.unshift(JSON.stringify({ type: 'session-owner', sessionId: b, ...rest })); }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, [...head, ...lines].join('\n') + '\n', { flag: 'wx' });
  // Bookmarked replies come along (VS Code does the same).
  try { const bm = require('./bookmarks.js'); for (const m of bm.list(s)) { const nu = R.get(m.uuid); if (nu) bm.set(b, nu, true, m.writtenAt ? new Date(m.writtenAt).toISOString() : ''); } } catch {}
  return { sessionId: b, file: out, title, cwd: cwdOf(D) };
}
function linkBackups(snapshot, config, from, to, done) {
  for (const v of Object.values(snapshot.trackedFileBackups || {})) {
    const name = v && v.backupFileName; if (!name || done.has(name) || !BACKUP_NAME.test(name)) continue;
    done.add(name);
    const a = path.join(config, 'file-history', from, name); const z = path.join(config, 'file-history', to, name);
    try { if (!fs.lstatSync(a).isFile()) continue; } catch { continue; }
    fs.mkdirSync(path.dirname(z), { recursive: true });
    try { fs.linkSync(a, z); } catch (e) { if (e.code !== 'EEXIST') { try { fs.copyFileSync(a, z, fs.constants.COPYFILE_EXCL); } catch {} } }
  }
}
// "Fork session from here" on message `uuid`: the fork up to the message before it, and that
// message's words for the new chat's box. The chat's first message has nothing to fork: a new
// chat with the words in its box (as VS Code).
function forkFrom(rec, uuid, opts) {
  try {
    const p = forkPoint(rec, String(uuid || ''));
    if (p.error) return { ok: false, error: p.error };
    if (!p.at) return { ok: true, fresh: true, text: p.text };
    const r = fork(rec, p.at, opts);
    return { ok: true, sessionId: r.sessionId, file: r.file, title: r.title, cwd: r.cwd, text: p.text };
  } catch (e) { return { ok: false, error: `Couldn’t fork the session: ${e.message}` }; }
}

module.exports = { history, rewindPreview, rewind, forkPoint, fork, forkFrom };

if (require.main === module) {
  const [cmd, rec, a, b] = process.argv.slice(2);
  const print = (v) => process.stdout.write(JSON.stringify(v) + '\n');
  try {
    if (cmd === 'rewind-preview') print(rewindPreview(rec, a));
    else if (cmd === 'rewind') print(rewind(rec, a, b));
    else if (cmd === 'fork') print(forkFrom(rec, a));
    else { print({ error: 'usage: node checkpoints.js rewind-preview|rewind|fork <record.jsonl> <message id> [preview id]' }); process.exit(2); }
  } catch (e) { print({ ok: false, error: String(e && e.message || e) }); process.exit(1); }
}
