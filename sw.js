// Offline support: app shell is cached on install; map tiles are cache-first.
const SHELL = 'wma-shell-v3';
const TILES = 'wma-tiles-v1';
const SHELL_FILES = ['./', 'index.html', 'app.js', 'ol.js', 'tiles.json', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== SHELL && k !== TILES).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/tiles/')) {
    // Tiles never change for a given version: cache first, then network (and keep it).
    e.respondWith(caches.open(TILES).then(async c => {
      const key = 'tiles/' + url.pathname.split('/tiles/')[1];
      const hit = await c.match(key);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(key, r.clone());
      return r;
    }));
    return;
  }
  // App shell: serve cached copy right away, refresh it in the background when online.
  e.respondWith(caches.open(SHELL).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true }) || (url.pathname.endsWith('/') ? await c.match('index.html') : null);
    const net = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => null);
    return hit || (await net) || new Response('Offline', { status: 503 });
  }));
});
