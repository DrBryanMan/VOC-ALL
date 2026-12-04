const SHELL_CACHE = 'voc-all-shell-v10';
const FALLBACK_CACHE = 'voc-all-fallback-v2';
const ACTIVE_CACHES = new Set([SHELL_CACHE, FALLBACK_CACHE]);

function getScopePath() {
  try {
    const p = new URL(self.registration.scope).pathname;
    return p.endsWith('/') ? p : `${p}/`;
  } catch {
    return '/';
  }
}

function getShellAssets() {
  const base = getScopePath();
  return [
    base,
    `${base}manifest.json`,
    `${base}assets/icon.svg`,
    `${base}css/main.css`,
    `${base}css/tokens.css`,
    `${base}css/base.css`,
    `${base}css/components/footer.css`,
    `${base}css/components/offline_mode.css`,
    `${base}js/main.js`,
    `${base}js/router.js`,
    `${base}js/api.js`,
    `${base}js/helpers/basePath.js`,
    `${base}js/helpers/fallbackClient.js`,
  ];
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(getShellAssets())).catch(() => undefined)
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

  const base = getScopePath();
  const relPath = url.pathname.startsWith(base)
    ? `/${url.pathname.slice(base.length)}`
    : url.pathname;

  // Never cache admin or mutating endpoints; API is network-only
  if (relPath.startsWith('/api/')) {
    return;
  }

  // Fallback manifest: network-first so client always checks fresh hashes when online
  if (relPath === '/data/fallback/manifest.json') {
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
          const cached = await fallbackCache.match(request);
          if (cached) return cached;
          return new Response(
            JSON.stringify({ detail: 'Маніфест фолбеку ще не кешовано' }),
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

  // Fallback section archives (.json.gz): Cache-First for instant loads;
  // bypass cache on explicit no-cache/reload sync requests from syncFallbackCache
  if (relPath.startsWith('/data/fallback/')) {
    const bypassCache = request.cache === 'no-cache' || request.cache === 'reload';
    event.respondWith(
      (async () => {
        const fallbackCache = await caches.open(FALLBACK_CACHE);
        if (!bypassCache) {
          const cached = await fallbackCache.match(request);
          if (cached) {
            return cached;
          }
        }
        try {
          const res = await fetch(request);
          if (res.ok && !bypassCache) {
            fallbackCache.put(request, res.clone()).catch(() => undefined);
          }
          return res;
        } catch {
          const cached = await fallbackCache.match(request);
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
    || relPath === '/'
    || relPath === '/index.html'
    || relPath === '/manifest.json'
    || relPath.startsWith('/css/')
    || relPath.startsWith('/js/')
    || relPath.startsWith('/assets/')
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
              const shellIndex = await cache.match(base) || await cache.match(`${base}index.html`);
              if (shellIndex) return shellIndex;
            }
            return Response.error();
          });
        return cached || networkFetch;
      })
    );
  }
});
