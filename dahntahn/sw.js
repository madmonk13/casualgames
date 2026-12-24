// Bridge City moved into Just Drive (../justdrive/), so this old service worker clears out its
// cache and steps aside: the page it served now just points there.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('dahntahn-')).map((k) => caches.delete(k))))
      .then(() => self.registration.unregister()),
  );
});
