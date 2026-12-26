// Keeps the app working without internet. Raise VERSION when files change.
const VERSION = 'candleglow-2';
const FILES = ['./', 'css/style.css', 'js/app.js', 'js/photos.js', 'js/zip.js', 'js/engine.js', 'fonts/yeseva-one.woff2', 'fonts/figtree.woff2',
  'img/before.jpg', 'img/after.jpg', 'icons/icon.svg', 'icons/icon-192.png', 'manifest.webmanifest'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('candleglow-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));

// Fresh copy first, saved copy when offline.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
