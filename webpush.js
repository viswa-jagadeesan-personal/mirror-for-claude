// Push notifications with sound to a phone (or computer) browser or the
// installed player app, even when its page is closed: standard Web Push
// (RFC 8030 delivery, RFC 8291 encryption, RFC 8292 VAPID), plain Node,
// nothing to install. The browser's own push service (Google's for Chrome on
// Android, Mozilla's, Apple's) carries the message; it cannot read it.
//
// bridge/push.json  { jwk, publicKey, subs: [{ endpoint, keys: { p256dh, auth }, added, label }] }
//   jwk = this player's private signing key (made once, never leaves this computer)
//
// keys(file)                 the signing keys (made on first use)
// add(file, sub, label) / remove(file, endpoint) / list(file)
// encrypt(payload, p256dh, auth[, fixed])   -> Buffer (aes128gcm body)
// send(file, payload)        to every saved device; gone devices are removed
const fs = require('fs');
const http = require('http');
const https = require('https');
const crypto = require('crypto');

const MAX_SUBS = 20;
const SUBJECT = 'mailto:noreply@mirror-for-claude.invalid';
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
const hmac = (key, data) => crypto.createHmac('sha256', key).update(data).digest();

function load(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return {}; } }
function save(file, v) { fs.writeFileSync(`${file}.tmp`, JSON.stringify(v, null, 1)); fs.renameSync(`${file}.tmp`, file); }

function keys(file) {
  const d = load(file);
  if (d.jwk && d.jwk.d && d.publicKey) return d;
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = privateKey.export({ format: 'jwk' });
  const publicKey = b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)]));
  const out = { ...d, jwk, publicKey, subs: Array.isArray(d.subs) ? d.subs : [] };
  save(file, out);
  return out;
}

// Only real push services: https (http only for tests), no odd ports for plain hosts.
function validSub(sub) {
  if (!sub || typeof sub !== 'object') return 'no subscription';
  let u; try { u = new URL(String(sub.endpoint)); } catch { return 'bad endpoint'; }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && process.env.MIRROR_PUSH_ALLOW_HTTP)) return 'endpoint must be https';
  if (String(sub.endpoint).length > 2000) return 'endpoint too long';
  const p = unb64u(sub.keys && sub.keys.p256dh); const a = unb64u(sub.keys && sub.keys.auth);
  if (p.length !== 65 || p[0] !== 4) return 'bad p256dh key';
  if (a.length !== 16) return 'bad auth secret';
  return '';
}
function add(file, sub, label = '') {
  const bad = validSub(sub); if (bad) return { ok: false, error: bad };
  const d = keys(file);
  const subs = (d.subs || []).filter((s) => s.endpoint !== sub.endpoint);
  subs.push({ endpoint: String(sub.endpoint), keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) }, added: new Date().toISOString(), label: String(label).slice(0, 80) });
  while (subs.length > MAX_SUBS) subs.shift();
  save(file, { ...d, subs });
  return { ok: true, count: subs.length };
}
function remove(file, endpoint) {
  const d = load(file); if (!d.subs) return { ok: true, count: 0 };
  d.subs = d.subs.filter((s) => s.endpoint !== endpoint); save(file, d);
  return { ok: true, count: d.subs.length };
}
const list = (file) => (load(file).subs || []);

// RFC 8291: the message sealed for one device (only that browser can open it).
function encrypt(payload, p256dh, auth, fixed = {}) {
  const uaPub = unb64u(p256dh); const secret = unb64u(auth);
  const ecdh = crypto.createECDH('prime256v1');
  if (fixed.asPrivate) ecdh.setPrivateKey(fixed.asPrivate); else ecdh.generateKeys();
  const asPub = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPub);
  const ikm = hmac(hmac(secret, shared), Buffer.concat([Buffer.from('WebPush: info\0', 'latin1'), uaPub, asPub, Buffer.from([1])]));
  const salt = fixed.salt || crypto.randomBytes(16);
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'latin1')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'latin1')).subarray(0, 12);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const sealed = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, sealed]);
}

// RFC 8292: a short signed note that says the message comes from this player.
function vapid(endpoint, k, now = Date.now()) {
  const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: SUBJECT }));
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: crypto.createPrivateKey({ key: k.jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${k.publicKey}`;
}

function post(sub, body, k, opt) {
  return new Promise((resolve) => {
    const u = new URL(sub.endpoint);
    const req = (u.protocol === 'http:' ? http : https).request(u, {
      method: 'POST', family: 4, timeout: 15000,
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Encoding': 'aes128gcm', 'Content-Length': body.length, TTL: String(opt.ttl || 86400), Urgency: opt.urgency || 'high', ...(opt.topic ? { Topic: opt.topic } : {}), Authorization: vapid(sub.endpoint, k) },
    }, (res) => { let t = ''; res.on('data', (d) => { if (t.length < 500) t += d; }); res.on('end', () => resolve({ status: res.statusCode, text: t })); });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', (e) => resolve({ status: 0, text: e.message }));
    req.end(body);
  });
}

// To every saved device. 404 / 410 = the device turned notifications off or
// the browser dropped it: removed. Returns { sent, failed, removed }.
async function send(file, payload, opt = {}) {
  const k = keys(file); const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  if (Buffer.byteLength(text) > 3000) throw new Error('push message too long');
  const out = { sent: 0, failed: 0, removed: 0, results: [] };
  for (const s of k.subs || []) {
    const r = await post(s, encrypt(text, s.keys.p256dh, s.keys.auth), k, opt);
    out.results.push({ host: new URL(s.endpoint).host, status: r.status, text: r.text.slice(0, 200) });
    if (r.status >= 200 && r.status < 300) out.sent++;
    else if (r.status === 404 || r.status === 410) { remove(file, s.endpoint); out.removed++; }
    else out.failed++;
  }
  return out;
}

module.exports = { keys, add, remove, list, encrypt, vapid, send, validSub, b64u, unb64u };
