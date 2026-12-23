// Jede Version bekommt einen eigenen Cache, der nur vollständig gefüllt aktiv wird.
// So laufen nie alte und neue Dateien gemischt. Eine neue Version gilt, sobald die
// App einmal ganz geschlossen war. VERSION setzt "npm run stamp", ein Test prüft sie.
const VERSION = '0952ca983dc8';
const FILES = ['./', 'app.js', 'logic.js', 'store.js', 'style.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-512.png'];
const CACHE = `quitt-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('quitt-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(CACHE)
    .then((c) => c.match(e.request, { ignoreSearch: true }))
    .then((hit) => hit || fetch(e.request)));
});
