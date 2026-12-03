// Tells Bing, Yandex and the other IndexNow search engines that the website changed.
// No account needed: the key file docs/d1af506556490f4db69bacefe5fa3cc7.txt proves the site is ours.
// Run after each push that changes the website: node docs/launch/indexnow.js
const https = require('https');
const SITE = 'https://viswa-jagadeesan-personal.github.io/mirror-for-claude/';
const KEY = 'd1af506556490f4db69bacefe5fa3cc7';
const body = JSON.stringify({ host: 'viswa-jagadeesan-personal.github.io', key: KEY, keyLocation: SITE + KEY + '.txt',
  urlList: [SITE, SITE + 'stats.html'] });
const req = https.request({ host: 'api.indexnow.org', path: '/indexnow', method: 'POST', family: 4,
  headers: { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(body) } }, res => {
  console.log('IndexNow answered ' + res.statusCode + (res.statusCode === 200 || res.statusCode === 202 ? ' (accepted)' : res.statusCode === 403 ? ' (key file not live yet: push first)' : ''));
  res.resume();
});
req.on('error', e => console.log('Could not reach IndexNow: ' + e.message));
req.end(body);
