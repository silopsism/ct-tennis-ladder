// Shows the ladder's notifications on this device, and opens the player's page when one is tapped. Only registered once
// a player switches notifications on. It doesn't touch how pages load (nothing is cached here).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let n = {};
  try { n = e.data.json(); } catch { /* shown in general terms: a phone stops a site whose messages show nothing */ }
  e.waitUntil(self.registration.showNotification(n.title || 'Cape Town Challengers Ladder', {
    body: n.body || 'Something has changed on your ladder page.', icon: '/icon-192.png', badge: '/icon-badge.png',
    tag: n.tag || 'ladder', renotify: true, data: { url: n.url || '/#/my' },
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.location.origin);
  e.waitUntil((async () => {
    const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))[0];
    if (!open) return self.clients.openWindow(url.href);
    open.postMessage({ ladderGo: url.hash }); // the page goes there itself (app.js)
    return open.focus();
  })());
});
