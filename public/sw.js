const CACHE_NAME = 'pdf-libre-__BUILD_ID__';

// Filled in at build time (vite.config.ts) with every built file except the pdf.js character maps,
// which are fetched and cached on demand. Precaching the bundles is what makes the first visit work offline.
const PRECACHE_URLS = ['/' /*__PRECACHE_URLS__*/];

// These are our own static files, identical for every requester. Some hosts add Vary (for example
// Vary: Origin), which would make a precached entry miss for a request with different headers.
const MATCH = { ignoreVary: true };

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(PRECACHE_URLS),
    ),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
    ),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML navigation so updated security headers and bundles are never pinned forever
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic' && !res.redirected) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() =>
          // Scoped to this cache: caches.match() would also search stale caches an old SW may recreate.
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.match(req, MATCH).then((cached) => cached || cache.match('/index.html', MATCH))),
        ),
    );
    return;
  }

  // Cache-first for hashed/static same-origin assets
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => cache.match(req, MATCH)).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        // SPA fallbacks answer missing assets with index.html and 200; never store that under an asset URL.
        const isHtml = (res.headers.get('Content-Type') || '').toLowerCase().includes('text/html');
        if (res.ok && res.type === 'basic' && !res.redirected && !isHtml) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      });
    }),
  );
});
