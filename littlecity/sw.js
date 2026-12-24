// Service worker: lets Just Drive: Little City install as an app and play offline.
// Game files are network-first (so updates show up as soon as you're online),
// falling back to the cached copy. Three.js and the font come from CDNs and are
// cache-first, since those URLs never change.

const CACHE = 'littlecity-v1';
const SHELL = [
  './', 'index.html', 'style.css', 'manifest.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  'src/main.js', 'src/city.js', 'src/driving.js', 'src/traffic.js', 'src/signals.js', 'src/construction.js', 'src/skids.js', 'src/deliveries.js', 'src/police.js', 'src/vehicles.js', 'src/car.js',
  'src/ui.js', 'src/scenery.js', 'src/save.js', 'src/rng.js', 'src/input.js', 'src/audio.js',
  'src/environment.js', 'src/nightlights.js', 'src/harbor.js', 'src/highway.js', 'src/looptraffic.js', 'src/countryside.js', 'src/suburb.js', 'src/harborroad.js', 'src/relay.js', 'src/rail.js', 'src/stunts.js', 'src/shadows.js', 'src/look.js', 'src/bump.js', 'src/rider.js', 'src/ball.js', 'src/parked.js', 'src/debris.js', 'src/river.js', 'src/wings.js', 'src/ring.js',
  'src/fruitstand.js', 'src/links.js', 'src/ground.js', 'src/gulls.js', 'src/trial.js', 'src/arrow.js', 'src/race.js',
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
    // (only this game's own old caches, under its old name too: the other games on the same site keep theirs)
    caches.keys().then((keys) => Promise.all(keys.filter((k) => (k.startsWith('littlecity-') || k.startsWith('just-drive-')) && k !== CACHE).map((k) => caches.delete(k)))),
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
