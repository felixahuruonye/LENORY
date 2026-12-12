const CACHE_PREFIX = 'lenory-cache-';
const CACHE_NAME = `${CACHE_PREFIX}__BUILD_VERSION__`;
const OFFLINE_URL = '/offline.html';

// Core documents and public PWA metadata.
const CORE_ASSETS = [
  '/',
  '/manifest.json',
  '/offline.html',
  '/favicon.png',
];

// Replaced during the production build with the exact hashed JS/CSS files
// emitted by Vite. These are required to render the React application offline.
const APP_ASSETS = __PRECACHE_ASSETS__;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Cache each file independently: one unavailable optional file must not
      // prevent the remaining app shell and entry bundles from being saved.
      await Promise.allSettled(
        [...CORE_ASSETS, ...APP_ASSETS].map((asset) => cache.add(asset))
      );
    })
  );
  // Keep the existing user-confirmed update flow; don't interrupt active work.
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
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Cache only public Supabase Storage media that the signed-in user has
  // already viewed. Never cache signed/private object URLs or API responses.
  const isPublicSupabaseMedia =
    request.destination === 'image' &&
    url.hostname.endsWith('.supabase.co') &&
    url.pathname.includes('/storage/v1/object/public/');

  if (isPublicSupabaseMedia) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) {
        // Refresh in the background when possible while returning the saved image.
        fetch(request).then((response) => {
          if (response.ok || response.type === 'opaque') {
            return cache.put(request, response.clone());
          }
        }).catch(() => {});
        return cached;
      }
      try {
        const response = await fetch(request);
        if (response.ok || response.type === 'opaque') {
          await cache.put(request, response.clone()).catch(() => {});
        }
        return response;
      } catch {
        return new Response('', { status: 503, statusText: 'Image unavailable offline' });
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Never store API responses, which may contain private or account-specific data.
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

  // Cache-first for same-origin static assets. API/private data is excluded.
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
