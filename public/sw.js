// Cache one static, anonymous offline notice only. Never cache application
// pages, API responses, media, account data or authenticated navigations.
const OFFLINE_CACHE = 'fansreserve-offline-v1';
const OFFLINE_PAGE = '/offline.html';
self.addEventListener('install', (event) => event.waitUntil(
  caches.open(OFFLINE_CACHE).then(cache => cache.add(new Request(OFFLINE_PAGE, { cache: 'reload', credentials: 'omit' }))).then(() => self.skipWaiting())
));
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || request.mode !== 'navigate' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(request).catch(async () => {
    const page = await caches.match(OFFLINE_PAGE, { cacheName: OFFLINE_CACHE });
    return page || new Response('Sin conexión. Revisa internet y vuelve a abrir la página.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }));
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Fans Reserve';
  if(data.expiresAt&&Date.now()>=data.expiresAt)return;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      vibrate: [200, 100, 200],
      renotify: Boolean(data.tag),
      tag: data.tag || undefined,
      data: { link: data.link || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.link || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) => {
      const tab = tabs.find((t) => new URL(t.url).origin === self.location.origin);
      if (tab) return tab.navigate(url).then((t) => (t || tab).focus());
      return self.clients.openWindow(url);
    })
  );
});
