// Service worker: installable app shell. Network first (so updates show on reload), cache as offline fallback.
const CACHE = 'tss-shell-v4';

const SHELL = [
  '/',
  '/howto',
  '/manifest.webmanifest',
  '/css/styles.css',
  '/icons/icon.svg?v=2',
  '/icons/icon-192.png?v=2',
  '/icons/icon-512.png?v=2',
  '/icons/maskable-512.png?v=2',
  '/icons/apple-touch-icon.png?v=2',
  '/icons/favicon-32.png?v=2',
  '/js/app.js',
  '/js/canvas-anim.js',
  '/js/diagram.js',
  '/js/howto.js',
  '/js/howto-content.js',
  '/js/i18n.js',
  '/js/icons.js',
  '/js/layout.js',
  '/js/media-client.js',
  '/js/motion.js',
  '/js/site.js',
  '/js/sync.js',
  '/js/video-tile.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Rooms, uploads and video streams (range requests) always go straight to the server.
  if (url.origin !== self.location.origin) return;
  if (/^\/(api|media|samples)\//.test(url.pathname) || url.pathname === '/ws' || request.headers.has('range')) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
        if (cached) return cached;
        if (request.mode === 'navigate') return caches.match('/');
        return Response.error();
      })
  );
});
