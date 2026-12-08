const CACHE_PREFIX = 'pdf-libre-';
const CACHE_NAME = CACHE_PREFIX + '__BUILD_ID__';

// Every URL here is relative to this file, so the worker also works when the app is served from a sub-path.
const SHELL_URL = './';

// Filled in at build time (vite.config.ts) with every built file except the pdf.js character maps,
// which are fetched and cached on demand. Precaching the bundles is what makes the first visit work offline.
const PRECACHE_URLS = [SHELL_URL /*__PRECACHE_URLS__*/];

// These are our own static files, identical for every requester. Some hosts add Vary (for example
// Vary: Origin), which would make a precached entry miss for a request with different headers.
const MATCH = { ignoreVary: true };

// Fetch each URL fresh and store it only if it is a usable, non-redirected response. Any failure rejects,
// so a bad deploy fails the install and the previous worker (and its cache) stays in charge.
async function precache(cache, url) {
  const res = await fetch(new Request(url, { cache: 'reload' }));
  const isHtml = (res.headers.get('Content-Type') || '').toLowerCase().includes('text/html');
  if (!res.ok || res.redirected || (isHtml && url !== SHELL_URL)) {
    throw new Error('Precache failed for ' + url + ' (' + res.status + ')');
  }
  await cache.put(url, res);
}

// No immediate takeover: a new version waits until every tab of the app is closed. Open tabs keep their old
// worker and cache, so their later lazy requests for old hashed chunks still resolve.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => Promise.all(PRECACHE_URLS.map((url) => precache(cache, url)))),
  );
});

// Only this app's old caches are removed: on a shared origin (a GitHub project page) other apps keep theirs.
// clients.claim() only matters on the very first install, when there is no previous worker.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))),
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
            .then((cache) => cache.match(req, MATCH).then((cached) => cached || cache.match(SHELL_URL, MATCH))),
        ),
    );
    return;
  }

  // Cache-first for hashed/static same-origin assets
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => cache.match(req, MATCH)).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        // SPA fallbacks answer missing assets with the HTML shell and 200; never store that under an asset URL.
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
