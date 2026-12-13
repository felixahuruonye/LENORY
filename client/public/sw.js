const CACHE_PREFIX = 'lenory-cache-';
const CACHE_NAME = `${CACHE_PREFIX}__BUILD_VERSION__`;
const OFFLINE_URL = '/offline.html';
const CORE_ASSETS = ['/', '/index.html', '/manifest.json', '/offline.html', '/favicon.png'];
const APP_ASSETS = __PRECACHE_ASSETS__;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Keep each asset independent so one optional icon cannot break the app shell.
    const results = await Promise.allSettled(
      [...CORE_ASSETS, ...APP_ASSETS].map(async (asset) => {
        const response = await fetch(asset, { cache: 'reload' });
        if (!response.ok) throw new Error(`Could not precache ${asset}: ${response.status}`);
        await cache.put(asset, response);
      })
    );
    const required = ['/', ...APP_ASSETS.filter((asset) => /\.js(?:\?|$)/i.test(asset))];
    const missing = [];
    for (const asset of required) {
      if (!await cache.match(asset)) missing.push(asset);
    }
    if (missing.length) {
      console.error('[LENORY SW] Required offline assets missing:', missing);
      throw new Error('LENORY app shell could not be fully cached');
    }
    const failed = results.filter((result) => result.status === 'rejected').length;
    console.log('[LENORY SW] Installed', results.length - failed, 'assets; optional failures:', failed);
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' && request.method !== 'HEAD') return;

  // Connectivity checks must reach the network, not be answered from cache.
  if (request.headers.get('x-lenory-connectivity-check') === '1') return;

  const url = new URL(request.url);
  const isPublicSupabaseMedia =
    request.destination === 'image' &&
    url.hostname.endsWith('.supabase.co') &&
    url.pathname.includes('/storage/v1/object/public/');

  if (isPublicSupabaseMedia) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) {
        fetch(request).then((response) => {
          if (response.ok || response.type === 'opaque') return cache.put(request, response.clone());
        }).catch(() => {});
        return cached;
      }
      try {
        const response = await fetch(request);
        if (response.ok || response.type === 'opaque') await cache.put(request, response.clone()).catch(() => {});
        return response;
      } catch {
        return new Response('', { status: 503, statusText: 'Image unavailable offline' });
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  // API calls are never cached: account data must be restored from the
  // user-scoped IndexedDB query cache, not a shared HTTP cache.
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(fetch(request).catch(() => new Response(
      JSON.stringify({ error: 'You are offline. Reconnect to use this feature.', offline: true }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    )));
    return;
  }

  if (url.pathname.startsWith('/src/') || /\.(?:ts|tsx)$/i.test(url.pathname)) {
    event.respondWith(fetch(request));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      // A cold PWA launch must not wait for the network. Serve the already
      // precached app shell first (including direct routes such as /dashboard),
      // then refresh the root shell in the background when connectivity exists.
      const cachedShell =
        (await cache.match(request, { ignoreSearch: true })) ||
        (await cache.match('/')) ||
        (await cache.match('/index.html'));
      if (cachedShell) {
        event.waitUntil(fetch('/').then(async (response) => {
          if (response.ok) {
            await cache.put('/', response.clone());
            await cache.put('/index.html', response.clone());
          }
        }).catch(() => {}));
        return cachedShell;
      }

      try {
        const response = await fetch(request);
        if (response.ok) {
          await cache.put('/', response.clone()).catch(() => {});
          await cache.put('/index.html', response.clone()).catch(() => {});
        }
        return response;
      } catch {
        return (await cache.match(OFFLINE_URL)) ||
          new Response('LENORY app shell is not cached yet. Connect once to install the offline app, then reopen it.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone()).catch(() => {});
      return response;
    } catch {
      return new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }
  })());
});
