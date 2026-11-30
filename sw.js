/* Walk Route — service worker: the app opens with no signal, and always picks up new versions when there is one. */
var SHELL = 'wr-shell-v3';
var TILES = 'wr-tiles-v1';
var FILES = ['./', 'index.html', 'app.css', 'app.js', 'geo.js', 'tiles.js', 'alerts.js', 'compass.js', 'native.js', 'more.js', 'config.js',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'manifest.webmanifest', 'favicon.ico',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-180.png', 'icons/icon-maskable-192.png', 'icons/icon-maskable-512.png',
  'icons/favicon-32.png', 'icons/favicon.svg', 'icons/logo.svg',
  'fonts/inter-latin-400-normal.woff2', 'fonts/inter-latin-500-normal.woff2', 'fonts/inter-latin-600-normal.woff2',
  'fonts/space-grotesk-latin-600-normal.woff2', 'fonts/space-grotesk-latin-700-normal.woff2'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== SHELL && k !== TILES; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function tileKey(url) { return url.replace(/([?&])key=[^&]*&?/, '$1').replace(/[?&]$/, ''); }
function isTile(url) { return /api\.os\.uk\/maps\/raster|tile\.openstreetmap\.org/.test(url); }

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = req.url;
  if (isTile(url)) {
    e.respondWith(caches.open(TILES).then(function (c) {
      return c.match(tileKey(url)).then(function (hit) { return hit || fetch(req); });
    }));
    return;
  }
  // The app's own files: try the network for 3 seconds (so updates arrive at once), else the saved copy.
  if (new URL(url).origin === self.location.origin) {
    e.respondWith(caches.open(SHELL).then(function (c) {
      var net = fetch(req).then(function (res) { if (res.ok) c.put(req, res.clone()); return res; });
      var timeout = new Promise(function (resolve) { setTimeout(resolve, 3000); });
      return Promise.race([net, timeout]).then(function (res) {
        return res || c.match(req, { ignoreSearch: true }).then(function (hit) { return hit || net; });
      }).catch(function () { return c.match(req, { ignoreSearch: true }); });
    }));
  }
});

self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if ('focus' in list[i]) return list[i].focus();
    return self.clients.openWindow('./');
  }));
});
