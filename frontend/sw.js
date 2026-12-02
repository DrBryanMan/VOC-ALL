const SHELL_CACHE = 'voc-all-shell-v3';
const FALLBACK_CACHE = 'voc-all-fallback-v1';
const ACTIVE_CACHES = new Set([SHELL_CACHE, FALLBACK_CACHE]);

const SHELL_ASSETS = [
  '/',
  '/manifest.json',
  '/assets/icon.svg',
  '/css/main.css',
  '/css/tokens.css',
  '/css/base.css',
  '/js/main.js',
  '/js/router.js',
  '/js/api.js',
  '/js/helpers/fallbackClient.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => !ACTIVE_CACHES.has(k)).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never cache admin or mutating endpoints; API is network-only
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Fallback JSON files: network-first with persistent cache backup
  if (url.pathname.startsWith('/data/fallback/')) {
    event.respondWith(
      (async () => {
        const fallbackCache = await caches.open(FALLBACK_CACHE);
        try {
          const res = await fetch(request);
          if (res.ok) {
            fallbackCache.put(request, res.clone()).catch(() => undefined);
            return res;
          }
          const cached = await fallbackCache.match(request);
          return cached || res;
        } catch {
          const cached = await fallbackCache.match(request) || await caches.match(request);
          if (cached) {
            return cached;
          }
          return new Response(
            JSON.stringify({ detail: 'Офлайн-фолбек ще не кешовано в браузері' }),
            {
              status: 503,
              statusText: 'Service Unavailable',
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            }
          );
        }
      })()
    );
    return;
  }

  // Static shell assets & styles/scripts: stale-while-revalidate
  if (
    request.mode === 'navigate'
    || url.pathname === '/'
    || url.pathname === '/manifest.json'
    || url.pathname.startsWith('/css/')
    || url.pathname.startsWith('/js/')
    || url.pathname.startsWith('/assets/')
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkFetch = fetch(request)
          .then((res) => {
            if (res.ok) {
              cache.put(request, res.clone()).catch(() => undefined);
            }
            return res;
          })
          .catch(async () => {
            if (cached) return cached;
            if (request.mode === 'navigate') {
              const shellIndex = await cache.match('/');
              if (shellIndex) return shellIndex;
            }
            return Response.error();
          });
        return cached || networkFetch;
      })
    );
  }
});
