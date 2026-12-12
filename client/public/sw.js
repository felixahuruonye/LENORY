const CACHE_PREFIX = 'lenory-cache-';
const CACHE_NAME = `${CACHE_PREFIX}__BUILD_VERSION__`;
const OFFLINE_URL = '/offline.html';

// Keep this list small and reliable. The app entry document is cached separately
// so a previously opened LENORY installation can boot when the network is down.
const CORE_ASSETS = [
  '/',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/offline.html',
  '/favicon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // One missing optional icon must not prevent the rest of the app shell
      // from being installed.
      await Promise.allSettled(
        CORE_ASSETS.map((asset) => cache.add(asset))
      );
    })
  );
  // A new worker waits until the user confirms the update in the app banner.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((cacheNames) => Promise.all(
        cacheNames
          .filter((cacheName) =>
            cacheName.startsWith(CACHE_PREFIX) && cacheName !== CACHE_NAME
          )
          .map((cacheName) => caches.delete(cacheName))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    // UpdateAvailableBanner sends this only after the user taps Refresh.
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept third-party requests (including Supabase, model providers,
  // fonts, and other external services).
  if (url.origin !== self.location.origin) return;

  // Authenticated API data is never stored in Cache Storage. The application
  // can decide how to present an offline API failure.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(request).catch(() => new Response(
        JSON.stringify({
          error: 'You are offline. Reconnect to use this feature.',
          offline: true,
        }),
        {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }
      ))
    );
    return;
  }

  // Vite development source files should never be cached.
  if (
    url.pathname.startsWith('/src/') ||
    url.pathname.endsWith('.ts') ||
    url.pathname.endsWith('.tsx')
  ) {
    event.respondWith(fetch(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok) {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch {
        const cache = await caches.open(CACHE_NAME);
        // Prefer the exact route if it was visited before. Otherwise serve the
        // cached SPA entry point so the client router can render the route.
        return (
          await cache.match(request) ||
          await cache.match('/') ||
          await cache.match(OFFLINE_URL) ||
          new Response('LENORY is unavailable offline. Please reconnect.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          })
        );
      }
    })());
    return;
  }

  // Cache-first for same-origin static assets. Successful responses are saved
  // for the next offline launch; API and private user data are excluded above.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response.ok) {
        await cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch {
      return new Response('Offline', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});
