// Alerts out of this computer (notify.js): phone (ntfy), Slack / Discord /
// Teams / any web hook, which events, and quiet hours. Pretend servers only.
//   node selftest/notify_test.js
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'notify-test-'));

require('./cleanup.js')(work);   // deleted when the test ends, pass or fail (no leftovers)
const settings = path.join(work, 'settings.json');
process.env.MINI_PLAYER_SETTINGS = settings;
let checks = 0; let fails = 0;
const check = (name, ok, detail) => { checks++; if (!ok) { fails++; console.log(`FAIL  ${name}${detail !== undefined ? '   -> ' + String(detail).slice(0, 300) : ''}`); } };
const got = [];
const server = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { got.push({ url: req.url, title: req.headers.title, type: req.headers['content-type'], body: b }); res.end('ok'); }); });

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  process.env.MIRROR_NTFY_URL = base;
  const n = require('../notify.js');
  const set = (o) => fs.writeFileSync(settings, JSON.stringify(o));
  const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };

  // ---- quiet hours
  const cfg = { quietFrom: '22:00', quietTo: '07:00' };
  check('quiet: 23:30 is inside 22:00-07:00 (over midnight)', n.quietNow(cfg, at(23, 30)));
  check('quiet: 06:59 inside, 07:00 not, 12:00 not', n.quietNow(cfg, at(6, 59)) && !n.quietNow(cfg, at(7, 0)) && !n.quietNow(cfg, at(12, 0)));
  check('quiet: a daytime range 13:00-14:00', n.quietNow({ quietFrom: '13:00', quietTo: '14:00' }, at(13, 30)) && !n.quietNow({ quietFrom: '13:00', quietTo: '14:00' }, at(14, 1)));
  check('quiet: none set, or nonsense = never quiet', !n.quietNow({}, at(23, 0)) && !n.quietNow({ quietFrom: '25:00', quietTo: '7' }, at(23, 0)));
  check('quiet: "Claude needs you" still goes out (default)', n.allowed({ ...cfg }, 'approval', at(23, 0)) && !n.allowed({ ...cfg }, 'failed', at(23, 0)));
  check('quiet: unless quietAllowApproval is false', !n.allowed({ ...cfg, quietAllowApproval: false }, 'approval', at(23, 0)));
  check('events: failed and approval by default, done only when chosen', n.allowed({}, 'failed') && n.allowed({}, 'approval') && !n.allowed({}, 'done') && n.allowed({ notifyOn: ['done'] }, 'done'));

  // ---- the body each service wants
  check('Slack gets {text}', JSON.stringify(n.hookBody('https://hooks.slack.com/services/x', 'T', 'x')) === JSON.stringify({ text: '*T*\nx' }));
  check('Discord gets {content}', n.hookBody('https://discord.com/api/webhooks/1/x', 'T', 'x').content === '**T**\nx');
  check('Teams gets a MessageCard', n.hookBody('https://contoso.webhook.office.com/webhookb2/x', 'T', 'x')['@type'] === 'MessageCard');
  check('any other address gets {title, text, source}', n.hookBody('https://example.com/hook', 'T', 'x').source === 'Claude Mini Player');

  // ---- sending
  set({ ntfy: 'topic1', webhookUrl: `${base}/hook` });
  let r = await n.notify('failed', 'Claude stopped: Usage limit reached', 'site');
  check('failed: to the phone and the web hook', r.sent.join(',') === 'phone,webhook' && got.length === 2, JSON.stringify(r));
  const phone = got.find((g) => g.url === '/topic1'); const hook = got.find((g) => g.url === '/hook');
  check('phone: title and text', phone && phone.title === 'Claude stopped: Usage limit reached' && phone.body === 'site');
  check('web hook: JSON with the title', hook && /application\/json/.test(hook.type) && JSON.parse(hook.body).title === 'Claude stopped: Usage limit reached');
  got.length = 0;
  r = await n.notify('approval', 'Claude needs you', 'x', { noPhone: true });
  check('approval with phone answers on: the web hook only (the phone already has its Allow buttons)', r.sent.join(',') === 'webhook' && got.length === 1);
  got.length = 0;
  set({ ntfy: 'topic1', failAlerts: false });
  r = await n.notify('failed', 't', 'x');
  check('failAlerts off: no phone alert for errors', r.sent.length === 0 && got.length === 0);
  set({ ntfy: 'topic1', quietFrom: '00:00', quietTo: '23:59' });
  r = await n.notify('failed', 't', 'x');
  check('quiet hours: nothing sent', r.skipped === true && got.length === 0);
  set({ webhookUrl: 'file:///etc/passwd' });
  r = await n.notify('failed', 't', 'x');
  check('a web hook that is not http(s) is refused', r.sent.length === 0);
  set({ webhookUrl: 'http://127.0.0.1:1/nothing' });
  const t0 = Date.now(); r = await n.notify('failed', 't', 'x');
  check('an address that does not answer: no crash, quick', r.sent.length === 0 && Date.now() - t0 < 9000);

  server.close();
  try { fs.rmSync(work, { recursive: true, force: true }); } catch {}
  console.log(`notify: ${checks} checks, ${fails} failed`);
  process.exitCode = fails ? 1 : 0;
})();
