/* Walk Route — maps: free Ordnance Survey OpenData map, saved on the phone for offline use. */
(function () {
  'use strict';
  var CFG = window.WALK_CONFIG || {};
  var Geo = window.Geo;
  var CACHE = 'wr-tiles-v1';
  var OFF = Object.assign({ bufferMetres: 500, minZoom: 12, maxZoom: 16 }, CFG.offline || {});
  // OS OpenData only (free): zoom 7–16. The map is stretched for closer zooms.
  OFF.maxZoom = Math.min(OFF.maxZoom, 16);

  var HAS_OS = !!CFG.osKey;
  var PROVIDER = HAS_OS
    ? { url: 'https://api.os.uk/maps/raster/v1/zxy/Outdoor_3857/{z}/{x}/{y}.png?key=' + encodeURIComponent(CFG.osKey),
        attribution: 'Contains OS data &copy; Crown copyright and database rights ' + new Date().getFullYear(), offline: true }
    : { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '&copy; OpenStreetMap contributors', offline: false };

  function tileUrl(t) { return PROVIDER.url.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y); }
  // Saved without the key, so a new key doesn't throw saved maps away. sw.js uses the same rule.
  function tileKey(url) { return url.replace(/([?&])key=[^&]*&?/, '$1').replace(/[?&]$/, ''); }
  var hasCaches = typeof caches !== 'undefined';
  var cacheP = null;
  function cache() { return cacheP || (cacheP = caches.open(CACHE)); }

  /** A map layer that shows saved squares first (works with no signal), then the network. */
  var CachedLayer = L.TileLayer.extend({
    createTile: function (coords, done) {
      var img = document.createElement('img');
      img.alt = ''; img.setAttribute('role', 'presentation');
      var url = this.getTileUrl(coords);
      var finish = function (src) {
        img.onload = function () { done(null, img); };
        img.onerror = function (e) { done(e, img); };
        img.src = src;
      };
      if (!hasCaches) { finish(url); return img; }
      cache().then(function (c) {
        return c.match(tileKey(url)).then(function (hit) {
          if (hit) return hit.blob();
          return fetch(url, { mode: 'cors' }).then(function (res) {
            if (!res.ok) throw new Error('tile ' + res.status);
            var copy = res.clone();
            if (PROVIDER.offline) c.put(tileKey(url), copy).catch(function () {});
            return res.blob();
          });
        });
      }).then(function (blob) {
        var obj = URL.createObjectURL(blob);
        img._wrObj = obj;
        finish(obj);
      }).catch(function () { finish(url); });
      return img;
    }
  });
  function layer() {
    var l = new CachedLayer(PROVIDER.url, { maxZoom: 19, maxNativeZoom: OFF.maxZoom, minZoom: 7, attribution: PROVIDER.attribution, crossOrigin: true });
    l.on('tileunload', function (e) { if (e.tile && e.tile._wrObj) URL.revokeObjectURL(e.tile._wrObj); });
    return l;
  }

  function tilesFor(points) { return Geo.corridorTiles(points, OFF.bufferMetres, OFF.minZoom, OFF.maxZoom); }

  /** Download every square near the route. onProgress({done,total,failed,bytes}). */
  function download(points, onProgress, shouldStop) {
    if (!hasCaches) return Promise.reject(new Error('This browser can\'t save maps. Open the app from its home-screen icon.'));
    if (!PROVIDER.offline) return Promise.reject(new Error('Saving maps needs the free Ordnance Survey key in config.js.'));
    var tiles = tilesFor(points), st = { done: 0, total: tiles.length, failed: 0, bytes: 0 };
    return cache().then(function (c) {
      var i = 0, active = 0;
      return new Promise(function (resolve) {
        function next() {
          if ((i >= tiles.length || (shouldStop && shouldStop())) && active === 0) return resolve(st);
          while (active < 6 && i < tiles.length && !(shouldStop && shouldStop())) {
            var url = tileUrl(tiles[i++]); active++;
            (function (url) {
              c.match(tileKey(url)).then(function (hit) {
                if (hit) return hit.blob().then(function (b) { st.bytes += b.size; });
                return fetchRetry(url, 3).then(function (res) {
                  return res.blob().then(function (b) {
                    st.bytes += b.size;
                    return c.put(tileKey(url), new Response(b, { headers: { 'Content-Type': res.headers.get('Content-Type') || 'image/png' } }));
                  });
                });
              }).then(function () { st.done++; }, function () { st.failed++; })
                .then(function () { active--; if ((st.done + st.failed) % 8 === 0 || st.done + st.failed === st.total) onProgress && onProgress(st); next(); });
            })(url);
          }
        }
        next();
      });
    });
  }
  function fetchRetry(url, n) {
    return fetch(url, { mode: 'cors' }).then(function (res) {
      if (res.ok) return res;
      if (res.status === 401 || res.status === 403) throw new Error('key');
      throw new Error('HTTP ' + res.status);
    }).catch(function (e) {
      if (n <= 1 || e.message === 'key') throw e;
      return new Promise(function (r) { setTimeout(r, 600 * (4 - n)); }).then(function () { return fetchRetry(url, n - 1); });
    });
  }

  /** How many of the route's squares are really on the phone right now. */
  function verify(points) {
    if (!hasCaches || !PROVIDER.offline) return Promise.resolve({ have: 0, total: 0 });
    var tiles = tilesFor(points);
    return cache().then(function (c) {
      return Promise.all(tiles.map(function (t) { return c.match(tileKey(tileUrl(t))).then(function (h) { return h ? 1 : 0; }); }));
    }).then(function (hits) { return { have: hits.reduce(function (a, b) { return a + b; }, 0), total: tiles.length }; });
  }

  /** Delete squares used by `points` that no other walk needs. */
  function removeUnused(points, otherWalks) {
    if (!hasCaches) return Promise.resolve(0);
    var keep = {};
    otherWalks.forEach(function (w) { tilesFor(w.points).forEach(function (t) { keep[t.z + '/' + t.x + '/' + t.y] = 1; }); });
    var gone = tilesFor(points).filter(function (t) { return !keep[t.z + '/' + t.x + '/' + t.y]; });
    return cache().then(function (c) {
      return Promise.all(gone.map(function (t) { return c.delete(tileKey(tileUrl(t))); }));
    }).then(function (r) { return r.filter(Boolean).length; });
  }

  function storageUsed() {
    if (!navigator.storage || !navigator.storage.estimate) return Promise.resolve(null);
    return navigator.storage.estimate().then(function (e) { return { used: e.usage || 0, quota: e.quota || 0 }; }).catch(function () { return null; });
  }

  window.WRTiles = { layer: layer, download: download, verify: verify, removeUnused: removeUnused, storageUsed: storageUsed,
    tilesFor: tilesFor, offlineCapable: PROVIDER.offline && hasCaches, hasKey: HAS_OS, settings: OFF, tileKey: tileKey };
})();
