// Service worker: lets Just Drive install as an app and play offline.
// Each city's map and settings (cities/<id>/) are cached the first time that city's played, so
// the download is just the cities you drive; once played, a city works offline too.
// Game files are network-first (so updates show up as soon as you're online),
// falling back to the cached copy. Three.js and the font come from CDNs and are
// cache-first, since those URLs never change.

const CACHE = 'justdrive-city-v1'; // (not 'justdrive-v…': that was Little City's, before it moved)
const SHELL = [
  './', 'index.html', 'style.css', 'manifest.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  'src/arrow.js', 'src/audio.js', 'src/boot.js', 'src/cities.js', 'src/backdrop.js', 'src/bridgedata.js', 'src/bridges.js', 'src/bump.js',
  'src/car.js', 'src/city.js', 'src/debris.js', 'src/deliveries.js', 'src/driving.js', 'src/environment.js', 'src/fruitstand.js',
  'src/ground.js', 'src/gulls.js', 'src/input.js', 'src/look.js', 'src/main.js', 'src/mapdata.js',
  'src/nightlights.js', 'src/police.js', 'src/race.js', 'src/relay.js', 'src/rider.js', 'src/rng.js',
  'src/roads.js', 'src/save.js', 'src/scenery.js', 'src/shadows.js', 'src/signals.js', 'src/signs.js',
  'src/skids.js', 'src/traffic.js', 'src/trial.js', 'src/ui.js', 'src/vehicles.js',
];
const CDN = [
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
  'https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/utils/BufferGeometryUtils.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll([...SHELL, ...CDN.map((u) => new Request(u, { mode: 'cors' }))])),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    // (only this game's own old caches: the other games on the same site keep theirs)
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('justdrive-city-') && k !== CACHE).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('index.html'))),
    );
  } else {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok || res.type === 'opaque') {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
