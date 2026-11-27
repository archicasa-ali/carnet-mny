// Fonctionnement hors connexion : tous les fichiers de l'appli sont gardés en cache.
const VERSION = 'carnet-mny-v1';
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'app/ui.js', 'app/money.js', 'app/reports.js', 'app/fmt.js', 'app/store.js',
  'engine/jet.js', 'engine/jetwrite.js', 'engine/crypto.js', 'engine/textindex.js', 'engine/codes_genleg.js',
  'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// réseau d'abord (pour recevoir les mises à jour), cache si hors connexion
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok && new URL(e.request.url).origin === location.origin) {
        const copy = r.clone();
        caches.open(VERSION).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
