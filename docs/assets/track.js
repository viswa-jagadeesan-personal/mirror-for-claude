// Counts visits and download clicks on the website, with the visitor's rough
// place (country, region, city), so the admin page can show where and when
// Mirror for Claude was downloaded. No IP address, name or cookie is sent:
// only the place, the time, the browser/system, the page they came from and
// a random id kept in this browser (to tell new visitors from returning ones).
// Events go to a private ntfy.sh topic; docs/admin.html reads them.
(function () {
  'use strict';
  var TOPIC = 'https://ntfy.sh/mfc-dl-2647ab4be10a5120f8';
  var ls = {}; try { ls = window.localStorage || {}; } catch (e) {}
  if (ls['mfc-admin'] === '1') return;                 // the owner's own browser is not counted
  if (/bot|crawl|spider|preview|headless/i.test(navigator.userAgent)) return;

  var id = ls['mfc-id'];
  if (!id) { id = Math.random().toString(36).slice(2, 12); try { ls['mfc-id'] = id; } catch (e) {} }
  var ua = navigator.userAgent;
  var sys = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows'
    : /Mac/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
  var br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other';
  var ref = document.referrer && document.referrer.indexOf(location.host) < 0 ? document.referrer : '';
  var q = new URLSearchParams(location.search);
  var base = {
    id: id, page: location.pathname.replace(/.*\//, '') || 'index.html',
    ref: ref, utm: q.get('utm_source') || q.get('ref') || '', sys: sys, br: br,
    lang: navigator.language || '', tz: (Intl.DateTimeFormat().resolvedOptions().timeZone || ''),
    screen: screen.width + 'x' + screen.height
  };

  var geo = null;
  var geoReady = fetch('https://get.geojs.io/v1/ip/geo.json').then(function (r) { return r.json(); }).then(function (g) {
    geo = { country: g.country || '', cc: g.country_code || '', region: g.region || '', city: g.city || '', net: g.organization_name || '' };
  }).catch(function () {});

  function send(kind, what) {
    var ev = Object.assign({ t: kind, what: what || '', at: new Date().toISOString() }, base, geo || {});
    var body = JSON.stringify(ev);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(TOPIC, new Blob([body], { type: 'text/plain' }))) return;
    } catch (e) {}
    try { fetch(TOPIC, { method: 'POST', body: body, keepalive: true, mode: 'no-cors' }); } catch (e) {}
  }

  // get.html counts the download itself (once the place is known, at most 1.5 s) and then starts it.
  if (typeof window.MFC_READY === 'function') {
    window.MFC_READY(function (kind, what) {
      return Promise.race([geoReady, new Promise(function (r) { setTimeout(r, 1500); })]).then(function () { send(kind, what); });
    });
  }

  // One visit per page load, sent once the place is known (at most 3 s).
  var sent = !!window.MFC_NO_VISIT;
  function visit() { if (!sent) { sent = true; send('visit'); } }
  geoReady.then(visit); setTimeout(visit, 3000);

  // Every click on a download or release link, whichever page it is on.
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.href;
    if (!/\/releases(\/|$)|\.(zip|vsix|apk)(\?|$)|archive\/|\/stargazers|github\.com\/[^/]+\/[^/]+\/?$/.test(h)) return;
    var what = /\/download\/([^/?#]+)/.test(h) ? h.match(/\/download\/([^/?#]+)/)[1]
      : /\/releases/.test(h) ? 'release page' : /archive\//.test(h) ? 'source zip' : 'GitHub repo';
    var tab = document.querySelector('.tab[aria-selected="true"]');
    var file = /\/download\/|archive\/|\.(zip|vsix|apk)(\?|$)/.test(h);
    send(file ? 'download' : 'click', what + (tab && file ? ' (' + tab.textContent.trim() + ' tab)' : ''));
  }, true);
})();
