// The line counter (diff_stats.js) and Claude Code's own checkpoints (checkpoints.js:
// rewind code to a message, fork a chat), on made-up chats in a Temp folder only:
//   counter: the extension's line counting (one side empty, the last line without a
//     newline, CRLF and marks, multiset when too costly), first backup per file, late
//     backups left out, files made by the chat (and by helper agents), a helper's edits
//     undone to find the earlier text, files outside the folder and Claude's own folders
//     left out, an empty new file counts as a file, a deleted file;
//   rewind: the preview (lines, files, a file that did not exist then is deleted, a file
//     first changed later goes back to its first backup), nothing changes before the
//     preview's id is given back, a stale id is refused, the files really go back;
//   fork: a new record with a new id everywhere, forkedFrom, the parent chain kept, only
//     the messages before the forked one, checkpoints copied and backups linked, the title
//     "(fork)", bookmarks carried over; the chat's first message gives a fresh chat instead.
//   node selftest/checkpoints_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'checkpoints-test-'));
require('./cleanup.js')(work);
process.env.MIRROR_BOOKMARKS_DIR = path.join(work, 'bookmarks');
const ds = require('../diff_stats.js');
const cp = require('../checkpoints.js');
const bookmarks = require('../bookmarks.js');
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${!ok && detail !== undefined ? '   -> ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 500) : ''}`); return !!ok; };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------- the extension's line counting
check('count: equal texts -> no change', ds.countDiff('a\nb\n', 'a\nb\n') === null);
check('count: from nothing -> every line added (last empty piece is not a line)', eq(ds.countDiff('', 'a\nb\n'), { added: 2, removed: 0 }));
check('count: to nothing -> every line removed', eq(ds.countDiff('a\nb\nc', ''), { added: 0, removed: 3 }));
check('count: one line changed', eq(ds.countDiff('a\nb\nc\n', 'a\nB\nc\n'), { added: 1, removed: 1 }));
check('count: a newline added at the end changes the last line (as the extension)', eq(ds.countDiff('a\nb', 'a\nb\n'), { added: 1, removed: 1 }));
check('count: lines added in the middle', eq(ds.countDiff('a\nb\nc\n', 'a\nx\ny\nb\nc\n'), { added: 2, removed: 0 }));
check('count: shortest edit (moved block counts once each way)', eq(ds.countDiff('1\n2\n3\n4\n5\n', '4\n5\n1\n2\n3\n'), { added: 2, removed: 2 }));
check('text: CRLF read as LF and the mark dropped', ds.textOf(Buffer.from('﻿a\r\nb\r\n')) === 'a\nb\n');
check('text: UTF-16 LE with its mark', ds.textOf(Buffer.concat([Buffer.from([255, 254]), Buffer.from('hi\n', 'utf16le')])) === 'hi\n');
check('text: a 0 byte early = not text', ds.textOf(Buffer.from([65, 0, 66])) === null);
{
  // Too costly for the extension's budget: counted as a multiset (each line matched once).
  const a = []; const b = []; for (let i = 0; i < 3000; i++) { a.push(`a${i}`); b.push(`b${i}`); }
  for (let i = 0; i < 3000; i += 2) b[i] = a[(i * 7919) % 3000];
  const d = ds.countDiff(a.join('\n') + '\n', b.join('\n') + '\n');
  check('count: a huge reshuffle falls back to the multiset count', d && d.added + d.removed > 0 && d.added === 3000 - 1500 && d.removed === 1500, d);
}

// ---------------------------------------------------------------- a made-up chat
const config = path.join(work, 'claude'); const proj = path.join(work, 'proj');
const projects = path.join(config, 'projects', 'proj'); fs.mkdirSync(projects, { recursive: true }); fs.mkdirSync(proj, { recursive: true });
const sid = crypto.randomUUID(); const rec = path.join(projects, `${sid}.jsonl`);
const hist = path.join(config, 'file-history', sid); fs.mkdirSync(hist, { recursive: true });
const hash = (n) => crypto.createHash('sha256').update(n).digest('hex').slice(0, 16);
const backup = (name, v, text) => { const f = `${hash(name)}@v${v}`; fs.writeFileSync(path.join(hist, f), text); return f; };
const T = (m) => new Date(Date.UTC(2026, 11, 4, 10, m)).toISOString();
const lines = []; const put = (e) => lines.push(JSON.stringify(e));
const u = { m1: crypto.randomUUID(), a1: crypto.randomUUID(), r1: crypto.randomUUID(), m2: crypto.randomUUID(), a2: crypto.randomUUID(), m3: crypto.randomUUID(), a3: crypto.randomUUID() };
const base = { sessionId: sid, cwd: proj, version: '2.1.335', isSidechain: false, userType: 'external' };
const user = (id, parent, text, m) => put({ ...base, type: 'user', uuid: id, parentUuid: parent, timestamp: T(m), message: { role: 'user', content: text } });
const said = (id, parent, text, m, mid) => put({ ...base, type: 'assistant', uuid: id, parentUuid: parent, timestamp: T(m), message: { id: mid || `msg_${id.slice(0, 8)}`, role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text }] } });
const snap = (mid, files, m) => put({ type: 'file-history-snapshot', messageId: mid, snapshot: { messageId: mid, trackedFileBackups: files, timestamp: T(m) }, isSnapshotUpdate: false });
const delta = (mid, snapMid, name, b) => put({ type: 'file-history-delta', messageId: mid, snapshotMessageId: snapMid, trackingPath: name, backup: b, timestamp: b.backupTime });
const bk = (name, v, m) => ({ backupFileName: name, version: v, backupTime: T(m) });

// Files: keep.txt existed (v1 backup "one"), made.txt was made by the chat (null), late.txt first listed at v3 (left out).
fs.writeFileSync(path.join(proj, 'keep.txt'), 'one\nTWO\nthree\nfour\n');
fs.writeFileSync(path.join(proj, 'made.txt'), 'new 1\nnew 2\n');
fs.writeFileSync(path.join(proj, 'late.txt'), 'changed a lot\n');
fs.writeFileSync(path.join(proj, 'empty.txt'), '');
const keep1 = backup('keep.txt', 1, 'one\ntwo\nthree\n');
const late3 = backup('late.txt', 3, 'old\n');
user(u.m1, null, 'Start the work', 1);
snap(u.m1, {}, 1);
delta(u.a1, u.m1, 'keep.txt', bk(keep1, 1, 2));
delta(u.a1, u.m1, 'made.txt', bk(null, 1, 2));
delta(u.a1, u.m1, 'empty.txt', bk(null, 1, 2));
said(u.a1, u.m1, 'Done the first part.', 3);
user(u.m2, u.a1, 'Now the second part', 4);
const keep2 = backup('keep.txt', 2, 'one\ntwo\nthree\nfour\n');
snap(u.m2, { 'keep.txt': bk(keep2, 2, 4), 'made.txt': bk(backup('made.txt', 2, 'new 1\n'), 2, 4), 'empty.txt': bk(backup('empty.txt', 2, ''), 2, 4) }, 4);
delta(u.a2, u.m2, 'late.txt', { ...bk(late3, 3, 5) });
said(u.a2, u.m2, 'Done the second part.', 6);
// A helper agent made one file and edited another (no backups: VS Code is told the earlier text).
const sub = path.join(projects, sid, 'subagents'); fs.mkdirSync(sub, { recursive: true });
fs.writeFileSync(path.join(proj, 'helper_new.md'), 'h1\nh2\nh3\n');
fs.writeFileSync(path.join(proj, 'helper_edit.md'), 'alpha\nBETA\ngamma\n');
const subLines = [
  { type: 'assistant', isSidechain: true, agentId: 'x1', uuid: crypto.randomUUID(), timestamp: T(5), message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Write', input: { file_path: path.join(proj, 'helper_new.md'), content: 'h1\nh2\nh3\n' } }] } },
  { type: 'user', isSidechain: true, agentId: 'x1', uuid: crypto.randomUUID(), timestamp: T(5), message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: `File created successfully at: ${path.join(proj, 'helper_new.md')}` }] } },
  { type: 'assistant', isSidechain: true, agentId: 'x1', uuid: crypto.randomUUID(), timestamp: T(5), message: { content: [{ type: 'tool_use', id: 'tu2', name: 'Edit', input: { file_path: path.join(proj, 'helper_edit.md'), old_string: 'beta', new_string: 'BETA' } }] } },
  { type: 'user', isSidechain: true, agentId: 'x1', uuid: crypto.randomUUID(), timestamp: T(5), message: { content: [{ type: 'tool_result', tool_use_id: 'tu2', content: 'The file has been updated successfully.' }] } },
  { type: 'assistant', isSidechain: true, agentId: 'x1', uuid: crypto.randomUUID(), timestamp: T(5), message: { content: [{ type: 'tool_use', id: 'tu3', name: 'Write', input: { file_path: path.join(work, 'outside.txt'), content: 'x\n' } }] } },
  { type: 'user', isSidechain: true, agentId: 'x1', uuid: crypto.randomUUID(), timestamp: T(5), message: { content: [{ type: 'tool_result', tool_use_id: 'tu3', content: 'File created successfully at: outside' }] } },
];
fs.writeFileSync(path.join(sub, 'agent-x1.jsonl'), subLines.map((x) => JSON.stringify(x)).join('\n') + '\n');
fs.writeFileSync(path.join(work, 'outside.txt'), 'x\n');
user(u.m3, u.a2, 'Third: a plan file', 7);
said(u.a3, u.m3, 'Last reply.', 8);
put({ type: 'custom-title', customTitle: 'My test chat', sessionId: sid });
fs.writeFileSync(rec, lines.join('\n') + '\n');

// ---------------------------------------------------------------- the counter
{
  const r = ds.of(rec, proj);
  const by = Object.fromEntries(r.list.map((x) => [path.basename(x.path), x]));
  check('counter: a file that existed: compared with its FIRST backup (v1), not a later one', by['keep.txt'] && by['keep.txt'].added === 2 && by['keep.txt'].removed === 1, by['keep.txt']);
  check('counter: a file the chat made: all its lines added', by['made.txt'] && by['made.txt'].added === 2 && by['made.txt'].removed === 0, by['made.txt']);
  check('counter: a file first listed at a later version is left out ("earlier version wasn\'t kept")', !by['late.txt'], by['late.txt']);
  check('counter: an empty file the chat made counts as a changed file with +0 -0 (as the extension)', by['empty.txt'] && by['empty.txt'].state === 'changed' && by['empty.txt'].added === 0, by['empty.txt']);
  check('counter: a helper agent\'s new file counts (VS Code is told about it)', by['helper_new.md'] && by['helper_new.md'].added === 3, by['helper_new.md']);
  check('counter: a helper agent\'s edit is undone to find the earlier text', by['helper_edit.md'] && by['helper_edit.md'].added === 1 && by['helper_edit.md'].removed === 1, by['helper_edit.md']);
  check('counter: a file outside the chat\'s folder is left out', !r.list.some((x) => /outside/.test(x.path)));
  check('counter: totals', r.files === 5 && r.added === 2 + 2 + 0 + 3 + 1 && r.removed === 1 + 1, { files: r.files, added: r.added, removed: r.removed });
  fs.unlinkSync(path.join(proj, 'made.txt'));
  const r2 = ds.of(rec, proj); const m = r2.list.find((x) => /made\.txt$/.test(x.path));
  check('counter: a file the chat made and that is gone again is unchanged', m && m.state === 'same' && r2.files === 4, m);
  fs.writeFileSync(path.join(proj, 'made.txt'), 'new 1\nnew 2\n');
  // Only the changed file is compared again; the totals stay those of a fresh count.
  const fresh = () => { delete require.cache[require.resolve('../diff_stats.js')]; const d = require('../diff_stats.js'); const x = d.of(rec, proj); delete require.cache[require.resolve('../diff_stats.js')]; require('../diff_stats.js'); return x; };
  const sum = (x) => JSON.stringify({ files: x.files, added: x.added, removed: x.removed, list: x.list.map((y) => [path.basename(y.path), y.state, y.added, y.removed]) });
  const r3 = ds.of(rec, proj);
  check('counter: a file back again counts as before (kept results not reused)', sum(r3) === sum(fresh()) && sum(r3) === sum(r), sum(r3));
  fs.appendFileSync(path.join(proj, 'keep.txt'), 'five\n');
  const r4 = ds.of(rec, proj);
  check('counter: one edited file: its count changes, the others are kept, same as a fresh count', sum(r4) === sum(fresh()) && r4.added === r.added + 1, sum(r4));
  fs.writeFileSync(path.join(proj, 'keep.txt'), 'one\nTWO\nthree\nfour\n');
  check('counter: the short form as the panel ("1.5k", one decimal under 10,000)', ds.short(1499) === '1.5k' && ds.short(344) === '344' && ds.short(12345) === '12k' && ds.short(2000) === '2k');
}

// ---------------------------------------------------------------- rewind
{
  const p0 = cp.rewindPreview(rec, 'not-a-message');
  check('rewind: a message without a checkpoint says so', !p0.ok && /No file checkpoint/.test(p0.error), p0);
  const p = cp.rewindPreview(rec, u.m2);
  // At message 2: keep.txt = v2 "one two three four" (now "one TWO three four"): +1 -1; made.txt = "new 1": -1;
  // empty.txt = "" (same); late.txt joined message 2's checkpoint by a delta ("old"): +1 -1.
  check('rewind preview: files and line counts as Claude Code counts them', p.ok && eq(p.files.slice().sort(), ['keep.txt', 'late.txt', 'made.txt']) && p.added === 2 && p.removed === 3, p);
  const before = fs.readFileSync(path.join(proj, 'keep.txt'), 'utf8');
  check('rewind preview changes nothing', before === 'one\nTWO\nthree\nfour\n');
  const bad = cp.rewind(rec, u.m2, 'wrong-id');
  check('rewind: a stale preview id is refused and nothing changes', !bad.ok && fs.readFileSync(path.join(proj, 'keep.txt'), 'utf8') === before, bad);
  const p1 = cp.rewindPreview(rec, u.m1);
  check('rewind preview to the first message: the made files will be deleted', p1.ok && p1.files.includes('made.txt') && p1.files.includes('empty.txt') && p1.files.includes('keep.txt'), p1);
  const r = cp.rewind(rec, u.m1, p1.id);
  check('rewind to the first message: the file is back to its first backup', r.ok && fs.readFileSync(path.join(proj, 'keep.txt'), 'utf8') === 'one\ntwo\nthree\n', r);
  check('rewind to the first message: files that did not exist then are deleted', !fs.existsSync(path.join(proj, 'made.txt')) && !fs.existsSync(path.join(proj, 'empty.txt')), r);
  check('rewind: files not tracked at that message and with no first backup, and files Claude Code never tracked, are not touched', fs.readFileSync(path.join(proj, 'late.txt'), 'utf8') === 'changed a lot\n' && fs.existsSync(path.join(proj, 'helper_new.md')));
  const again = cp.rewindPreview(rec, u.m1);
  check('rewind again: the code has not changed', again.ok && again.same, again);
}

// ---------------------------------------------------------------- fork
{
  bookmarks.set(sid, u.a1, true, T(3));
  const fp = cp.forkPoint(rec, u.m2);
  check('fork point: "Fork session from here" on message 2 resumes at the reply before it', fp.at === u.a1 && fp.text === 'Now the second part', fp);
  const first = cp.forkFrom(rec, u.m1);
  check('fork of the first message: a fresh chat with its words, no record written', first.ok && first.fresh && first.text === 'Start the work' && fs.readdirSync(projects).filter((f) => f.endsWith('.jsonl')).length === 1, first);
  const f = cp.forkFrom(rec, u.m2);
  check('fork: made', f.ok && f.sessionId && fs.existsSync(f.file) && path.dirname(f.file) === projects, f);
  const out = fs.readFileSync(f.file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const msgs = out.filter((e) => e.uuid);
  check('fork: the messages up to the reply before the forked message (user 1, reply 1)', msgs.length === 2 && msgs[0].forkedFrom.messageUuid === u.m1 && msgs[1].forkedFrom.messageUuid === u.a1, msgs.map((e) => e.forkedFrom));
  check('fork: every message has the new chat id and a new id', msgs.every((e) => e.sessionId === f.sessionId && !Object.values(u).includes(e.uuid) && e.forkedFrom.sessionId === sid));
  check('fork: the parent chain is kept with the new ids', msgs[0].parentUuid === null && msgs[1].parentUuid === msgs[0].uuid, msgs.map((e) => [e.uuid, e.parentUuid]));
  check('fork: the last message is stamped now', Date.now() - Date.parse(msgs[1].timestamp) < 60000 && msgs[0].timestamp === T(1));
  const sn = out.filter((e) => e.type === 'file-history-snapshot');
  check('fork: the checkpoint is copied with the new message id and its deltas folded in', sn.length === 1 && sn[0].messageId === msgs[0].uuid && sn[0].snapshot.messageId === msgs[0].uuid && sn[0].snapshot.trackedFileBackups['keep.txt'] && sn[0].snapshot.trackedFileBackups['made.txt'], sn);
  check('fork: the backups are in the new chat\'s file history', fs.existsSync(path.join(config, 'file-history', f.sessionId, keep1)));
  const title = out.find((e) => e.type === 'custom-title');
  check('fork: the title is "<title> (fork)"', title && title.customTitle === 'My test chat (fork)' && title.sessionId === f.sessionId && f.title === 'My test chat (fork)', title);
  check('fork: the source record is unchanged', fs.readFileSync(rec, 'utf8') === lines.join('\n') + '\n');
  check('fork: the bookmarked reply is bookmarked in the fork too', bookmarks.list(f.sessionId).length === 1 && bookmarks.list(f.sessionId)[0].uuid === msgs[1].uuid, bookmarks.list(f.sessionId));
  check('fork: the forked chat can be rewound with its own checkpoints', cp.rewindPreview(f.file, msgs[0].uuid).ok, cp.rewindPreview(f.file, msgs[0].uuid));
  const viaCli = require('child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'checkpoints.js'), 'fork', rec, u.m3], { encoding: 'utf8', windowsHide: true });
  const j = JSON.parse(viaCli.stdout.trim().split('\n').pop());
  check('fork from the command line (the players use it)', j.ok && j.sessionId && j.text === 'Third: a plan file', j);
}

// ---------------------------------------------------------------- rewind: a second chat for the edge cases
const chat2 = (files) => {
  const id = crypto.randomUUID(); const dir = path.join(config, 'file-history', id); fs.mkdirSync(dir, { recursive: true });
  const work2 = path.join(work, 'proj-' + id.slice(0, 8)); fs.mkdirSync(work2);
  const m = crypto.randomUUID(); const backups = {};
  for (const [name, { was, now, mode }] of Object.entries(files)) {
    let bn = null;
    if (was !== null) { bn = `${hash(name + id)}@v1`; fs.writeFileSync(path.join(dir, bn), was); }
    backups[name] = { backupFileName: bn, version: 1, backupTime: T(30) };
    if (now !== null) { fs.writeFileSync(path.join(work2, name), now); if (mode) fs.chmodSync(path.join(work2, name), mode); }
  }
  const r = path.join(projects, `${id}.jsonl`);
  fs.writeFileSync(r, [JSON.stringify({ ...base, sessionId: id, cwd: work2, type: 'user', uuid: m, parentUuid: null, timestamp: T(30), message: { role: 'user', content: 'Go' } }),
    JSON.stringify({ type: 'file-history-snapshot', messageId: m, snapshot: { messageId: m, trackedFileBackups: backups, timestamp: T(30) }, isSnapshotUpdate: false })].join('\n') + '\n');
  return { rec: r, m, dir: work2 };
};
{
  // A restore whose rename fails leaves no temporary copy in the project; a restored file keeps its mode.
  const c2 = chat2({ 'run.sh': { was: 'echo 1\n', now: 'echo 2\n', mode: 0o755 }, 'b.txt': { was: 'b\n', now: 'B\n' } });
  const p = cp.rewindPreview(c2.rec, c2.m);
  const rename = fs.renameSync; const chmod = fs.chmodSync; const modes = [];
  fs.renameSync = (a, b) => { if (/run\.sh\.mirror-rewind-/.test(String(a))) { const e = new Error('busy'); e.code = 'EBUSY'; throw e; } return rename(a, b); };
  fs.chmodSync = (f, m) => { modes.push(m); return chmod(f, m); };
  let r; try { r = cp.rewind(c2.rec, c2.m, p.id); } finally { fs.renameSync = rename; fs.chmodSync = chmod; }
  check('rewind: a failed rename is reported and leaves no temporary copy in the project', r.ok && eq(r.failed, ['run.sh']) && eq(r.restored, ['b.txt']) && !fs.readdirSync(c2.dir).some((f) => /mirror-rewind/.test(f)), { r, files: fs.readdirSync(c2.dir) });
  const p2 = cp.rewindPreview(c2.rec, c2.m);
  const mode = fs.statSync(path.join(c2.dir, 'run.sh')).mode & 0o7777;
  fs.chmodSync = (f, m) => { modes.push(m); return chmod(f, m); };
  try { r = cp.rewind(c2.rec, c2.m, p2.id); } finally { fs.chmodSync = chmod; }
  check('rewind: the restored file gets the text back', r.ok && fs.readFileSync(path.join(c2.dir, 'run.sh'), 'utf8') === 'echo 1\n', r);
  check('rewind: the restored file keeps its mode (an executable script stays one)', (fs.statSync(path.join(c2.dir, 'run.sh')).mode & 0o7777) === mode && modes.includes(mode) && (process.platform === 'win32' || (mode & 0o111) === 0o111), { mode: mode.toString(8), modes });
}

{
  // Changes with equal lines are still changes: CRLF <-> LF, a byte order mark, an empty file deleted.
  const c3 = chat2({ 'crlf.txt': { was: 'a\r\nb\r\n', now: 'a\nb\n' }, 'bom.txt': { was: 'x\n', now: '﻿x\n' }, 'empty.txt': { was: '', now: null }, 'same.txt': { was: 's\n', now: 's\n' } });
  const p = cp.rewindPreview(c3.rec, c3.m);
  check('rewind preview: line endings, a byte order mark and a deleted empty file are changes (0 lines each)', p.ok && !p.same && eq(p.files.slice().sort(), ['bom.txt', 'crlf.txt', 'empty.txt']) && p.added === 0 && p.removed === 0, p);
  const r = cp.rewind(c3.rec, c3.m, p.id);
  const bytes = (n) => fs.readFileSync(path.join(c3.dir, n));
  check('rewind: CRLF, the byte order mark and the empty file are back byte for byte', r.ok && bytes('crlf.txt').equals(Buffer.from('a\r\nb\r\n')) && bytes('bom.txt').equals(Buffer.from('x\n')) && fs.existsSync(path.join(c3.dir, 'empty.txt')) && bytes('empty.txt').length === 0, r);
  const again = cp.rewindPreview(c3.rec, c3.m);
  check('rewind again: now the code has not changed', again.ok && again.same, again);
}

// ---------------------------------------------------------------- bookmarks: a reply of several record lines
{
  // VS Code bookmarked line 2 of a reply; the player shows the bookmark on line 1 (same message id)
  // and taking it off there must remove VS Code's one too.
  const bid = crypto.randomUUID(); const brec = path.join(projects, `${bid}.jsonl`);
  const l1 = crypto.randomUUID(); const l2 = crypto.randomUUID(); const other = crypto.randomUUID();
  const line = (id, mid, text) => JSON.stringify({ ...base, sessionId: bid, type: 'assistant', uuid: id, timestamp: T(20), message: { id: mid, role: 'assistant', content: [{ type: 'text', text }] } });
  fs.writeFileSync(brec, [line(l1, 'msg_same', 'Part one'), line(l2, 'msg_same', 'Part two'), line(other, 'msg_other', 'Other')].join('\n') + '\n');
  bookmarks.set(bid, l2, true, T(20));
  bookmarks.set(bid, other, true, T(20));
  check('bookmark: a bookmark on another line of the reply marks the reply', bookmarks.marked(bid, brec).has('msg_same'));
  const r = bookmarks.set(bid, l1, false, '', brec);
  check('bookmark: off on the clicked line removes the bookmark on the other line of the same reply', !r.on && bookmarks.list(bid).map((b) => b.uuid).join() === other && !bookmarks.marked(bid, brec).has('msg_same'), bookmarks.list(bid));
  bookmarks.set(bid, l2, true, T(20));
  const sw = bookmarks.set(bid, l1, undefined, '', brec);
  check('bookmark: switching on a marked reply takes it off (any line)', !sw.on && bookmarks.list(bid).length === 1, bookmarks.list(bid));
  bookmarks.set(bid, l2, true, T(20));
  const cli = require('child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'bookmarks.js'), 'set', bid, l1, 'off', '', brec], { encoding: 'utf8', windowsHide: true, env: process.env });
  check('bookmark: the command line (Windows player) takes the record too', JSON.parse(cli.stdout).on === false && bookmarks.list(bid).length === 1, cli.stdout);
}

// ---------------------------------------------------------------- long-running servers keep only recent chats
{
  const first = ds.of(rec, proj);
  const many = path.join(work, 'many'); fs.mkdirSync(many);
  for (let i = 0; i < 40; i++) {
    const f = path.join(many, `c${i}.jsonl`);
    fs.writeFileSync(f, JSON.stringify({ type: 'assistant', uuid: `u${i}`, message: { id: `m${i}`, content: [{ type: 'text', text: `reply ${i}` }] } }) + '\n');
    ds.of(f, proj); bookmarks.marked(`c${i}`, f);
  }
  check('memory: the line counter keeps at most 30 chats', ds.cacheSize() <= 30, ds.cacheSize());
  check('memory: the bookmark index keeps at most 30 records', bookmarks.indexSize() <= 30, bookmarks.indexSize());
  const back = ds.of(rec, proj);
  check('memory: a chat dropped from the cache counts the same when it comes back', back.files === first.files && back.added === first.added && back.removed === first.removed, [back, first]);
}

console.log(`\n${checks - fails}/${checks} passed${fails ? `, ${fails} FAILED` : ''}`);
process.exitCode = fails ? 1 : 0;
