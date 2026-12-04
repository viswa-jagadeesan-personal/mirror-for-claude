// Counting rules of the admin page (docs/admin.html). Plain functions, no page access,
// so a test can feed them fixed events and check every number.
// Input: events from the site tracker (docs/assets/track.js), saved with the time ntfy.sh
// received them (ms). Nothing here invents data: a person is a random id kept in one browser,
// so the same human on two browsers or after clearing site data counts twice (a ceiling).
(function (root) {
  'use strict';

  // Networks of hosting companies, scanners and link-preview robots: real people almost never
  // browse from these, so their visits are listed as automated, not as people.
  var DATACENTRE = /hetzner|amazon|\baws\b|google cloud|googleusercontent|digitalocean|\bovh|linode|akamai|vultr|microsoft corp|azure|alibaba|tencent|oracle|cloudflare|contabo|leaseweb|scaleway|choopa|m247|datacamp|colocrossing|psychz|quadranet|serverius|ionos|hostinger|packet host|equinix|zscaler|netcraft|facebook|meta platforms|internet archive|archive.org|common crawl|bytedance|baidu|yandex|petalbot|censys|shodan|palo alto|stretchoid|ahrefs|semrush|hosting|datacenter|data center/i;
  var DOWNLOAD_GAP = 30000;            // the same person asking for the same file twice within 30 s is one download
  var DAY = 86400000;

  function isDatacentre(net) { return !!net && DATACENTRE.test(net); }
  function host(u) { try { return new URL(u).host.replace(/^www\./, ''); } catch (e) { return u || ''; } }
  function source(e) { return e.utm ? e.utm : e.ref ? host(e.ref) : ''; }
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

  // list of tracker events -> every number the page shows
  function analyse(store, now, rangeMs) {
    var from = rangeMs ? now - rangeMs : 0;
    var all = Object.keys(store || {}).map(function (k) { var e = store[k]; return e && typeof e === 'object' ? Object.assign({ key: k }, e) : null; })
      .filter(function (e) { return e && typeof e.ms === 'number' && e.t; })
      .sort(function (a, b) { return a.ms - b.ms; });
    var inRange = all.filter(function (e) { return e.ms >= from && e.ms <= now + 60000; });

    var people = {}, noId = 0;
    inRange.forEach(function (e) {
      if (!e.id) { noId++; return; }
      var p = people[e.id] || (people[e.id] = { id: e.id, events: [], dc: false, act: false, dl: false, days: {}, first: e.ms, last: e.ms, place: null, sys: '', br: '', src: '' });
      p.events.push(e);
      if (isDatacentre(e.net)) p.dc = true;
      if (e.act === 1 || e.t === 'engaged' || e.t === 'click' || e.t === 'install-click') p.act = true;   // a click needs a hand; older events have no act flag
      if (e.t === 'download') p.dl = true;
      p.days[dayKey(e.ms)] = 1; p.last = e.ms;
      if (!p.place && e.country) p.place = { country: e.country, cc: e.cc || '', city: e.city || '', region: e.region || '' };
      if (!p.sys && e.sys) p.sys = e.sys; if (!p.br && e.br) p.br = e.br;
      if (!p.src) p.src = source(e);
    });
    var list = Object.keys(people).map(function (k) { return people[k]; });
    var automated = list.filter(function (p) { return p.dc; });
    var real = list.filter(function (p) { return !p.dc; });
    // a download is a deliberate click or a direct file link opened; either way a person acted
    var confirmed = real.filter(function (p) { return p.act || p.dl; });
    var unconfirmed = real.filter(function (p) { return !(p.act || p.dl); });

    // downloads: one per person, file and 30 s window
    var downloads = [], lastAt = {};
    real.forEach(function (p) {
      p.events.filter(function (e) { return e.t === 'download'; }).forEach(function (e) {
        var k = p.id + '|' + e.what;
        if (lastAt[k] != null && e.ms - lastAt[k] < DOWNLOAD_GAP) return;
        lastAt[k] = e.ms; downloads.push({ ms: e.ms, what: e.what, id: p.id, place: p.place, sys: p.sys, br: p.br, src: p.src });
      });
    });
    downloads.sort(function (a, b) { return b.ms - a.ms; });
    var downloaders = {}; downloads.forEach(function (d) { downloaders[d.id] = 1; });

    function tally(arr, fn, empty) {
      var m = {}; arr.forEach(function (p) { var k = fn(p) || empty; m[k] = (m[k] || 0) + 1; });
      return Object.keys(m).map(function (k) { return [k, m[k]]; }).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
    }
    // per day (local time): people who visited and people who downloaded
    var perDay = {};
    confirmed.forEach(function (p) { Object.keys(p.days).forEach(function (d) { (perDay[d] = perDay[d] || { v: {}, d: {} }).v[p.id] = 1; }); });
    downloads.forEach(function (d) { var k = dayKey(d.ms); (perDay[k] = perDay[k] || { v: {}, d: {} }).d[d.id] = 1; });
    var days = Object.keys(perDay).sort().map(function (k) { return { day: k, visitors: Object.keys(perDay[k].v).length, downloaders: Object.keys(perDay[k].d).length }; });

    return {
      saved: all.length,
      firstEvent: all.length ? all[0].ms : null, lastEvent: all.length ? all[all.length - 1].ms : null,
      visitors: confirmed.length,
      returning: confirmed.filter(function (p) { return Object.keys(p.days).length > 1; }).length,
      unconfirmed: unconfirmed.length,
      automated: automated.length, automatedEvents: automated.reduce(function (a, p) { return a + p.events.length; }, 0) + noId,
      downloadPeople: Object.keys(downloaders).length, downloads: downloads,
      downloadEvents: inRange.filter(function (e) { return e.t === 'download'; }).length,
      conversion: confirmed.length ? Object.keys(downloaders).length / confirmed.length : 0,
      installViews: confirmed.filter(function (p) { return p.events.some(function (e) { return e.t === 'install-seen'; }); }).length,
      countries: tally(confirmed, function (p) { return p.place && p.place.country; }, 'Unknown'),
      systems: tally(confirmed, function (p) { return p.sys; }, 'Other'),
      browsers: tally(confirmed, function (p) { return p.br; }, 'Other'),
      sources: tally(confirmed, function (p) { return p.src; }, 'direct / unknown'),
      days: days,
      automatedList: automated.map(function (p) { return { id: p.id, net: (p.events.filter(function (e) { return e.net; })[0] || {}).net || '', country: p.place ? p.place.country : '', events: p.events.length, last: p.last }; })
    };
  }

  // Real GitHub accounts that did something on the repo, from GitHub's own API. GitHub marks robot
  // accounts (type "Bot" or a login ending in [bot]); the owner's own account is left out.
  // parts: { stars: [user], watchers: [user], forks: [repo with owner], issues: [issue or pull request with user] }
  function githubPeople(parts, owner) {
    var seen = {}, order = [];
    function add(u, how) {
      if (!u || !u.login || u.type === 'Bot' || /bot\]$/i.test(u.login) || u.login.toLowerCase() === String(owner).toLowerCase()) return;
      var k = u.login.toLowerCase();
      if (!seen[k]) { seen[k] = { login: u.login, url: u.html_url || 'https://github.com/' + u.login, how: [] }; order.push(k); }
      if (seen[k].how.indexOf(how) < 0) seen[k].how.push(how);
    }
    (parts.stars || []).forEach(function (u) { add(u, 'starred'); });
    (parts.watchers || []).forEach(function (u) { add(u, 'watching'); });
    (parts.forks || []).forEach(function (r) { add(r && r.owner, 'forked'); });
    (parts.issues || []).forEach(function (i) { add(i && i.user, i && i.pull_request ? 'opened a pull request' : 'opened an issue'); });
    return order.map(function (k) { return seen[k]; });
  }

  var api = { analyse: analyse, githubPeople: githubPeople, isDatacentre: isDatacentre, dayKey: dayKey, DAY: DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MFCAdmin = api;
})(typeof window !== 'undefined' ? window : globalThis);
