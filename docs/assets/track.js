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
  // Automated browsers and known crawlers are never counted (the admin page also drops visits from
  // data-centre networks, which the browser cannot see).
  if (navigator.webdriver || /bot|crawl|spider|preview|headless|lighthouse|monitor|curl|wget|python|node-fetch|axios|slurp|facebookexternalhit|phantom|puppeteer|playwright|selenium/i.test(navigator.userAgent)) return;
  // Real people touch the page: the first pointer, key, touch or scroll sends one 'engaged' event, and
  // every event after it carries act=1. A visit with no such sign is shown as unconfirmed, not as a person.
  var act = 0;

  // Google Analytics 4: put the property's measurement id ("G-...") here; empty = off.
  // GA counts page views by itself; the events below (download, install-seen, ...) go to it too.
  var GA_ID = 'G-TMBT1LWT25';
  var ga = function () {};
  if (/^G-[A-Z0-9]+$/.test(GA_ID)) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    ga = window.gtag;
    ga('js', new Date());
    ga('config', GA_ID);
    var gs = document.createElement('script');
    gs.async = true; gs.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(gs);
  }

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
    var ev = Object.assign({ t: kind, what: what || '', at: new Date().toISOString(), act: act }, base, geo || {});
    if (kind !== 'visit') ga('event', kind.replace(/-/g, '_'), { detail: what || '', transport_type: 'beacon' });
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

  function engaged() {
    if (act) return; act = 1;
    ['pointerdown', 'mousemove', 'keydown', 'touchstart', 'wheel', 'scroll'].forEach(function (n) { removeEventListener(n, engaged, true); });
    send('engaged');
  }
  ['pointerdown', 'mousemove', 'keydown', 'touchstart', 'wheel', 'scroll'].forEach(function (n) { addEventListener(n, engaged, { capture: true, passive: true }); });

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

  // The Install section (#install): once per page load when it is seen (and how the
  // visitor got there), and every click inside it (tabs, Copy, links).
  var sec = document.getElementById('install');
  if (sec) {
    var how = location.hash === '#install' ? 'Opened by link (#install)' : '';
    var seen = false;
    var seenNow = function () {
      if (seen) return; seen = true;
      setTimeout(function () { send('install-seen', how || 'Scrolled down to it'); }, geo ? 0 : 1200);
    };
    document.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a[href$="#install"]');
      if (a && !seen) how = 'Clicked "' + a.textContent.trim().slice(0, 40) + '"';
      var el = e.target.closest && e.target.closest('#install a, #install button');
      if (!el) return;
      var tab = sec.querySelector('.tab[aria-selected="true"]');
      var label = el.classList.contains('tab') ? el.textContent.trim() + ' tab'
        : (el.classList.contains('copy') ? 'Copy commands' : el.textContent.trim().slice(0, 40))
          + (tab ? ' (' + tab.textContent.trim() + ')' : '');
      send('install-click', label);
    }, true);
    if (how) seenNow();
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es, o) {
        if (es.some(function (x) { return x.isIntersecting; })) { seenNow(); o.disconnect(); }
      }, { threshold: 0.3 }).observe(sec);
    }
    var onScroll = function () {          // backup for browsers without the observer
      if (seen) { removeEventListener('scroll', onScroll); return; }
      var r = sec.getBoundingClientRect();
      if (r.top < innerHeight * 0.7 && r.bottom > innerHeight * 0.3) seenNow();
    };
    addEventListener('scroll', onScroll, { passive: true });
    setTimeout(onScroll, 0);
  }
})();
