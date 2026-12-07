const CACHE_NAME = 'pdf-libre-__BUILD_ID__';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll([
        '/',
        '/index.html',
        '/manifest.webmanifest',
        '/icon.svg',
        '/theme-init.js',
        '/pdfjs/pdf.worker.min.mjs',
        '/fonts/Inter-Regular.ttf',
        '/fonts/Caveat-SemiBold.ttf',
        '/fonts/InstrumentSerif-Regular.woff2',
        '/fonts/InstrumentSerif-Italic.woff2',
        '/fonts/PlusJakartaSans-Regular.woff2',
        '/fonts/PlusJakartaSans-Medium.woff2',
        '/fonts/PlusJakartaSans-SemiBold.woff2',
        '/fonts/IBMPlexMono-Regular.woff2',
        '/fonts/IBMPlexMono-Medium.woff2',
      ]),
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
        .catch(() => caches.match(req).then((cached) => cached || caches.match('/index.html'))),
    );
    return;
  }

  // Cache-first for hashed/static same-origin assets
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok && res.type === 'basic' && !res.redirected) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
        }
        return res;
      });
    }),
  );
});
