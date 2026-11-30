// PetPager service worker: shows the pet's beep when the backend pokes the phone.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

async function pickMessage() {
  try {
    const c = await caches.open('pp-beeps');
    const r = await c.match('beeps.json');
    const list = r ? await r.json() : [];
    const now = Date.now() + 90 * 1000;
    let best = null;
    for (const b of list) if (Date.parse(b.at) <= now && (!best || Date.parse(b.at) > Date.parse(best.at))) best = b;
    if (best) return best.msg;
  } catch (e) { /* fall through */ }
  return '🔔 Your pet needs you!';
}

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let msg = null;
    try { msg = e.data && e.data.text(); } catch (err) { msg = null; }
    msg = msg || (await pickMessage());
    await self.registration.showNotification('PetPager', {
      body: msg, icon: 'img/icon-192.png', badge: 'img/icon-192.png', tag: 'pet', renotify: true,
    });
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  })());
});
