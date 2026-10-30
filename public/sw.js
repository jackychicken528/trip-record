const CACHE = 'trip-record-offline-v2';
const APP_PATHS = new Set(['/', '/rail', '/dashboard', '/settings', '/join']);
const isAppAsset = url => url.origin === self.location.origin && /^\/(assets|fonts|icons)\//.test(url.pathname);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(async cache => {
    await cache.addAll(['/offline.html', '/icons/icon-192.png']);
    // The Vite shell is public, static HTML. Account records stay in the
    // account-scoped IndexedDB cache and never enter the shared HTTP cache.
    try { await cache.add('/'); } catch { /* Keep the offline notice if installation loses its connection. */ }
  }).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => Promise.all(names.filter(name => name.startsWith('trip-record-offline-') && name !== CACHE).map(name => caches.delete(name)))).then(() => self.clients.claim()));
});

// Warm assets downloaded before this worker took control on the first visit.
self.addEventListener('message', event => {
  if (event.data?.type !== 'CACHE_APP_ASSETS' || !Array.isArray(event.data.urls)) return;
  event.waitUntil(caches.open(CACHE).then(cache => Promise.all(event.data.urls.slice(0, 100).map(async value => {
    try {
      const url = new URL(value);
      if (isAppAsset(url) && !(await cache.match(url.href, { ignoreVary: true }))) await cache.add(url.href);
    } catch { /* A missing optional asset must not break the app cache. */ }
  }))));
});

// Only static assets and the public SPA shell are cached. APIs, uploaded route
// files, booking PDFs and third-party map tiles keep their normal network path.
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (isAppAsset(url)) {
    event.respondWith((async () => {
      let cache;
      try {
        cache = await caches.open(CACHE);
        // Vite varies static responses by Origin. Warmed same-origin assets
        // and module requests can carry different Origin headers; their public
        // hashed contents are identical, so that header must not defeat hits.
        const cached = await cache.match(event.request, { ignoreVary: true });
        if (cached) return cached;
      } catch { /* Online loading still works if device storage is unavailable. */ }
      const response = await fetch(event.request);
      try { if (response.ok && cache) await cache.put(event.request, response.clone()); }
      catch { /* A full cache must not discard a successful response. */ }
      return response;
    })());
    return;
  }
  if (event.request.mode !== 'navigate' || url.origin !== self.location.origin || !APP_PATHS.has(url.pathname)) return;
  const fallback = async () => (await caches.match('/')) || caches.match('/offline.html');
  const network = fetch(event.request).then(async response => {
    if (response.status >= 500) return fallback();
    if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
      try {
        const cache = await caches.open(CACHE);
        await cache.put('/', response.clone());
      } catch { /* Return the online page even when caching is unavailable. */ }
    }
    return response;
  }).catch(fallback);
  event.waitUntil(network.then(() => {}));
  event.respondWith((async () => {
    let timer;
    try {
      return await Promise.race([network, new Promise(resolve => { timer = setTimeout(() => resolve(fallback()), 3000); })]);
    } finally { clearTimeout(timer); }
  })());
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data?.json() || {}; } catch { /* Still display malformed/empty pushes. */ }
  event.waitUntil(self.registration.showNotification(payload.title || 'Trip Record', {
    body: payload.body || '你有新的行程通知。',
    icon: '/icons/icon-192.png', tag: payload.tag || 'trip-record',
    // Train updates replace the previous one for that train but still alert.
    renotify: Boolean(payload.renotify && payload.tag),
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
