/**
 * SpeakSteps Service Worker: caches the static app so the interface opens without internet.
 *
 * vite.config.ts copies this file to dist/sw.js on build and fills in the two placeholders.
 * API responses are never cached here: lessons and media live in IndexedDB
 * (src/lib/pronunciationOffline.ts), so no signed-in data ends up in the Cache API.
 */
const VERSION = '__BUILD_VERSION__';
const PRECACHE_URLS = self.__PRECACHE_URLS__;

const APP_CACHE = `speaksteps-app-${VERSION}`;
const FONT_CACHE = 'speaksteps-fonts';
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];
const NAVIGATION_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(APP_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('speaksteps-app-') && key !== APP_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Newest page when the network answers in time, otherwise the saved one. */
async function openPage(request) {
  const saved = await caches.match('/index.html', { cacheName: APP_CACHE });
  if (!saved) return fetch(request);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NAVIGATION_TIMEOUT_MS);
  try {
    const response = await fetch(request, { signal: controller.signal });
    return response.status >= 500 ? saved : response;
  } catch {
    return saved;
  } finally {
    clearTimeout(timer);
  }
}

async function openAsset(request) {
  return (await caches.match(request, { cacheName: APP_CACHE })) ?? fetch(request);
}

async function openFont(request) {
  const cache = await caches.open(FONT_CACHE);
  const saved = await cache.match(request);
  if (saved) return saved;
  const response = await fetch(request);
  // Stylesheet <link>s are no-cors, so their responses are opaque (status 0).
  if (response.ok || response.type === 'opaque') {
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(openFont(request));
    return;
  }
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(request.mode === 'navigate' ? openPage(request) : openAsset(request));
});
