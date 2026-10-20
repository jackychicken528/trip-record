const CACHE = 'trip-record-offline-v1';

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/offline.html', '/icons/icon-192.png'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('trip-record-offline-') && name !== CACHE).map(name => caches.delete(name)))).then(() => self.clients.claim()));
});

// Keep authenticated pages, APIs and booking files out of shared caches.
// Only provide a static fallback when a navigation cannot reach the server.
self.addEventListener('fetch', event => {
  if (event.request.method === 'GET' && event.request.url === `${self.location.origin}/icons/icon-192.png`) {
    event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request)));
    return;
  }
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).then(response => response.status >= 500 ? caches.match('/offline.html') : response).catch(() => caches.match('/offline.html')));
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch { /* Still display malformed/empty pushes. */ }
  event.waitUntil(self.registration.showNotification(payload.title || 'Trip Record', {
    body: payload.body || '你有新的行程通知。',
    icon: '/icons/icon-192.png', tag: payload.tag || 'trip-record',
    data: { url: payload.url || '/' },
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    let url;
    try { url = new URL(event.notification.data?.url || '/', self.location.origin); }
    catch { url = new URL('/', self.location.origin); }
    if (url.origin !== self.location.origin) url = new URL('/', self.location.origin);
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      const navigated = await client.navigate(url.href);
      if (navigated) return navigated.focus();
    }
    return self.clients.openWindow(url.href);
  })());
});
