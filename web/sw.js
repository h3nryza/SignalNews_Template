// SignalNews service worker: app shell precache, network-first index, stale-while-revalidate shards.
// Bump VERSION on every release that changes shell files.
const VERSION = 'sd-2026-12-04.4';
const SHELL = `${VERSION}-shell`;
const DATA = `${VERSION}-data`;
const SHELL_FILES = [
  './', 'index.html', 'manifest.webmanifest', 'icons.svg', 'favicon.svg', 'icon-192.png', 'icon-512.png',
  'privacy.html', 'css/tokens.css', 'css/base.css', 'css/app.css', 'css/news.css', 'css/privacy.css', 'css/consent.css',
  'fonts/source-sans-3.woff2', 'fonts/source-sans-3-italic.woff2', 'fonts/source-serif-4.woff2', 'fonts/source-serif-4-italic.woff2',
  'js/boot.js', 'js/analytics.js', 'js/consent.js', 'js/privacy.js', 'js/app.js', 'js/dom.js', 'js/store.js', 'js/data.js', 'js/parts.js', 'js/list.js', 'js/reader.js', 'js/rail.js',
  'js/filters.js', 'js/share-ui.js', 'js/listen.js', 'js/sync.js', 'js/settings.js', 'js/sanitize.js', 'js/theme.js',
  'js/lib/state.js', 'js/lib/dates.js', 'js/lib/query.js', 'js/lib/filter-model.js', 'js/lib/views.js', 'js/lib/share.js', 'js/lib/analytics-gate.js', 'js/lib/consent.js', 'js/lib/voices.js',
];
const MAX_DATA_ENTRIES = 120;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // add individually so one missing optional file does not break install
    await Promise.all(SHELL_FILES.map((f) => cache.add(new Request(f, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function trim(cacheName, max) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw new Error('offline');
  }
}

async function staleWhileRevalidate(req, cacheName, event) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const update = fetch(req).then((res) => {
    if (res.ok) { cache.put(req, res.clone()); trim(cacheName, MAX_DATA_ENTRIES); }
    return res;
  }).catch(() => null);
  if (hit) { event.waitUntil(update); return hit; }
  const res = await update;
  if (res) return res;
  return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'content-type': 'application/json' } });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/(^|\.)(googletagmanager|google-analytics|analytics\.google|doubleclick)\.(com|net)$/.test(url.hostname)) return; // analytics: never intercept or cache
  if (url.origin !== self.location.origin) return;           // third-party: browser default
  const scope = new URL(self.registration.scope);
  const path = url.pathname.slice(scope.pathname.length);
  if (path.startsWith('api/')) return;                        // container API: always live

  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && (path === '' || path === 'index.html')) (await caches.open(SHELL)).put('index.html', res.clone());
        return res;
      } catch {
        return (await caches.match(req, { ignoreSearch: true })) || (await caches.match('index.html', { ignoreSearch: true })) || (await caches.match('./')) || Response.error();
      }
    })());
    return;
  }
  if (path === 'data/index.json') { event.respondWith(networkFirst(req, DATA)); return; }
  if (path.startsWith('data/items/') || path.startsWith('data/content/')) { event.respondWith(staleWhileRevalidate(req, DATA, event)); return; }
  if (path.startsWith('data/')) { event.respondWith(staleWhileRevalidate(req, DATA, event)); return; }
  // app shell + other static: cache first, refresh in the background
  event.respondWith((async () => {
    const hit = await caches.match(req, { ignoreSearch: true });
    const net = fetch(req).then(async (res) => {
      if (res.ok && res.type === 'basic') (await caches.open(SHELL)).put(req, res.clone());
      return res;
    }).catch(() => null);
    if (hit) { event.waitUntil(net); return hit; }
    return (await net) || Response.error();
  })());
});
