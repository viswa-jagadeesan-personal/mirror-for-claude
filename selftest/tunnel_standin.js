// A stand-in for cloudflared in the tests (nothing leaves this computer).
// It prints the lines the real one prints, then acts as "the internet": a door
// on 127.0.0.1:STANDIN_PROXY_PORT that passes each request to the player's
// remote door with the public host name and a Cf-Connecting-IP header, as
// Cloudflare does. A request's X-Test-Ip header sets that phone address.
//   quick:  tunnel_standin.js tunnel --no-autoupdate --url http://127.0.0.1:<port>
//   fixed:  tunnel_standin.js tunnel --no-autoupdate run   (TUNNEL_TOKEN, STANDIN_ORIGIN)
// STANDIN_FAIL=1   print a failure and end (a broken tunnel)
const http = require('http');
const crypto = require('crypto');

// Like the real cloudflared, it keeps running when the program that started it is gone.
process.stderr.on('error', () => {}); process.stdout.on('error', () => {});
const a = process.argv.slice(2);
const i = a.indexOf('--url');
const fixed = a.includes('run');
if (process.env.STANDIN_FAIL) { console.error('ERR failed to request quick Tunnel: 429 Too Many Requests'); process.exit(1); }
if (fixed && !process.env.TUNNEL_TOKEN) { console.error('ERR Provided Tunnel token is not valid'); process.exit(1); }
const origin = new URL(fixed ? process.env.STANDIN_ORIGIN : a[i + 1]);
const host = fixed ? process.env.STANDIN_FIXED_HOST : `${crypto.randomBytes(4).toString('hex')}-test-words.trycloudflare.com`;

const door = http.createServer((req, res) => {
  const headers = { ...req.headers, host, 'cf-connecting-ip': req.headers['x-test-ip'] || '203.0.113.7' };
  delete headers['x-test-ip']; delete headers['proxy-connection'];
  // A browser told to use this door as its proxy sends whole addresses (http://<host>/path).
  const p = /^https?:\/\//.test(req.url) ? (() => { const u = new URL(req.url); return u.pathname + u.search; })() : req.url;
  const up = http.request({ host: origin.hostname, port: origin.port, path: p, method: req.method, headers }, (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  up.on('error', () => { try { res.writeHead(502); res.end('origin down'); } catch {} });
  req.pipe(up);
  res.on('close', () => up.destroy());
});
door.listen(Number(process.env.STANDIN_PROXY_PORT || 0), '127.0.0.1', () => {
  console.error('INF Requesting new quick Tunnel on trycloudflare.com...');
  if (!fixed) console.error(`INF |  Your quick Tunnel has been created! Visit it at (it may take some time to be reachable):  |\nINF |  https://${host}  |`);
  setTimeout(() => console.error('INF Registered tunnel connection connIndex=0 connection=abc location=bom01 protocol=quic'), 150);
});
