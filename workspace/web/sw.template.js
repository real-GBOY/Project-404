/*
 * AURIC Workspace service worker. Built into dist/sw.js by the `auric-sw` plugin in vite.config.ts, which fills in
 * the build version and the list of files to keep for offline use.
 *
 * Rules:
 *  - API responses are never cached: they hold private, signed-in data. Only this app's own files are cached.
 *  - Pages: network first (a new deploy shows at once), the saved app shell when offline.
 *  - Built assets, fonts and icons: cache first (their names change whenever their content does).
 *  - A new version waits until the person chooses to reload (the app shows a prompt), so nobody loses work mid-form.
 */
const VERSION = '__AURIC_VERSION__';
const PRECACHE = __AURIC_PRECACHE__;
const SHELL = `auric-shell-${VERSION}`;
const RUNTIME = `auric-runtime-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== SHELL && key !== RUNTIME) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

const isStatic = (path) => path.startsWith('/assets/') || path.startsWith('/fonts/') || path.startsWith('/icons/') || path === '/favicon.svg' || path === '/manifest.webmanifest';

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Other origins (the API, analytics, anything else) and this origin's API are always left to the network.
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(req);
          if (fresh.ok) (await caches.open(SHELL)).put('/index.html', fresh.clone());
          return fresh;
        } catch {
          return (await caches.match('/index.html')) || (await caches.match('/')) || Response.error();
        }
      })(),
    );
    return;
  }

  if (isStatic(url.pathname)) {
    event.respondWith(
      (async () => {
        const hit = await caches.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok && res.type === 'basic') (await caches.open(RUNTIME)).put(req, res.clone());
        return res;
      })(),
    );
  }
});
