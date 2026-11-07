// The player app's background helper (service worker), served as /sw.js by
// mirror_web.js. It shows push notifications (with the phone's sound and a
// vibration) while the page is closed, opens the player when one is tapped,
// and remembers the newest player address from each push, so the app on the
// home screen still finds the player after a quick tunnel's address changed.
const KEY = new URL(self.location.href).searchParams.get('t') || '';
const STORE = 'mirror-app-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function saveLink(link) { try { const c = await caches.open(STORE); await c.put('/__mirror_link', new Response(link)); } catch {} }
async function latestLink() { try { const c = await caches.open(STORE); const r = await c.match('/__mirror_link'); return r ? await r.text() : ''; } catch { return ''; } }

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil((async () => {
    if (d.link) await saveLink(d.link);
    // The page open in front plays its own chime; then the notification stays quiet.
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const seen = wins.some((w) => w.visibilityState === 'visible' && w.focused);
    const quiet = !!d.silent || seen;
    await self.registration.showNotification(d.title || 'Claude Mini Player', {
      body: d.body || '',
      tag: d.tag || 'mirror',
      renotify: !quiet,
      silent: quiet,
      requireInteraction: !!d.sticky,
      vibrate: quiet ? [] : (d.kind === 'approval' ? [300, 120, 300, 120, 300] : [200, 100, 200]),
      icon: '/icon-192.png?t=' + KEY,
      badge: '/icon-96.png?t=' + KEY,
      timestamp: d.at || Date.now(),
      data: { link: d.link || '' },
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const link = e.notification.data && e.notification.data.link || await latestLink() || self.registration.scope + '?t=' + KEY;
    const target = new URL(link);
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = wins.find((w) => new URL(w.url).origin === target.origin);
    if (same) { try { await same.focus(); return; } catch {} }
    await self.clients.openWindow(link);
  })());
});

// The app opened from the home screen: if this address no longer answers (a
// quick tunnel got a new one), go to the newest address a push brought.
self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(async () => {
    const link = await latestLink();
    if (link && new URL(link).origin !== self.location.origin) return Response.redirect(link, 302);
    return new Response('<!doctype html><meta name="viewport" content="width=device-width"><body style="background:#252526;color:#ccc;font:15px system-ui;padding:24px">' +
      '<h3>Claude Mini Player is not reachable</h3><p>The computer may be off or asleep, or Phone anywhere is turned off. It opens here again by itself once it is back; a notification brings the new address.</p></body>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }));
});
