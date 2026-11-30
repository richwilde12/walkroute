/* Walk Route — phase 4: routes from written directions or drawn by hand, walk library with ratings and path
   reports, height profile and climb warnings, daylight warnings, live link and group mode, walk summary. */
(function () {
  'use strict';
  var WR = window.WR, Geo = WR.Geo, Alerts = WR.Alerts, esc = WR.esc, H = WR.hooks;
  var CFG = window.WALK_CONFIG || {};
  var API = CFG.appsScriptUrl || '';
  var $ = function (id) { return document.getElementById(id); };
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function rid(n) { var s = '', c = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; var a = new Uint32Array(n); (window.crypto || window.msCrypto).getRandomValues(a); for (var i = 0; i < n; i++) s += c[a[i] % c.length]; return s; }
  function myName() { return (WR.settings().name || '').trim(); }

  /* ================= height profile ================= */
  function profileSVG(route, progress) {
    if (!route.hasEle) return '';
    var W = 600, Hh = 130, padL = 34, padB = 20, n = 120, xs = [], ys = [], min = Infinity, max = -Infinity;
    for (var i = 0; i <= n; i++) { var a = route.length * i / n, e = Geo.elevationAt(route, a); if (e == null) e = ys.length ? ys[ys.length - 1] : 0; xs.push(a); ys.push(e); min = Math.min(min, e); max = Math.max(max, e); }
    var span = Math.max(30, max - min), lo = min - span * 0.1, hi = max + span * 0.1;
    var X = function (a) { return padL + (W - padL - 6) * a / route.length; }, Y = function (e) { return 6 + (Hh - padB - 6) * (1 - (e - lo) / (hi - lo)); };
    var line = xs.map(function (a, k) { return (k ? 'L' : 'M') + X(a).toFixed(1) + ' ' + Y(ys[k]).toFixed(1); }).join('');
    var area = line + 'L' + X(route.length).toFixed(1) + ' ' + (Hh - padB) + 'L' + X(0) + ' ' + (Hh - padB) + 'Z';
    var climbs = (route.climbs || []).map(function (c) { return '<rect x="' + X(c.from).toFixed(1) + '" y="6" width="' + Math.max(2, X(c.to) - X(c.from)).toFixed(1) + '" height="' + (Hh - padB - 6) + '" fill="#B24E19" fill-opacity=".10"/>'; }).join('');
    var miles = route.length / 1609.344, ticks = '';
    var step = miles > 8 ? 2 : 1;
    for (var m = 0; m <= miles + 0.01; m += step) ticks += '<text x="' + X(m * 1609.344).toFixed(1) + '" y="' + (Hh - 5) + '" font-size="11" text-anchor="middle" fill="#56635B">' + m + '</text>';
    var me = progress != null ? '<line x1="' + X(progress).toFixed(1) + '" x2="' + X(progress).toFixed(1) + '" y1="6" y2="' + (Hh - padB) + '" stroke="#2D6FD6" stroke-width="2"/><circle cx="' + X(progress).toFixed(1) + '" cy="' + Y(Geo.elevationAt(route, progress) || min).toFixed(1) + '" r="5" fill="#2D6FD6" stroke="#fff" stroke-width="2"/>' : '';
    return '<svg viewBox="0 0 ' + W + ' ' + Hh + '" role="img" aria-label="Height along the route, from ' + Math.round(min) + ' to ' + Math.round(max) + ' metres" class="profsvg">' + climbs +
      '<path d="' + area + '" fill="#E8F1EA"/><path d="' + line + '" fill="none" stroke="#2F6B47" stroke-width="2"/>' +
      '<text x="2" y="14" font-size="11" fill="#56635B">' + Math.round(max) + ' m</text><text x="2" y="' + (Hh - padB - 2) + '" font-size="11" fill="#56635B">' + Math.round(min) + ' m</text>' + ticks + me + '</svg>' +
      '<div class="proflegend small">Miles along the route' + (route.climbs.length ? ' · shaded: climbs of 40 m or more' : '') + '</div>';
  }

  /* ================= reports (path problems) ================= */
  var REPORT_TYPES = ['Stile or gate broken', 'Path blocked', 'Path diverted', 'Muddy or flooded', 'Livestock', 'Signpost missing', 'Other'];
  function reportIcon() { return L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: '<div class="report-marker" aria-hidden="true">!</div>' }); }
  function reportsOf(w) { return (w.reports || []).filter(function (r) { return Date.now() - new Date(r.at).getTime() < 120 * 864e5; }); }
  function addReportMarkers(map, w, layer) {
    reportsOf(w).forEach(function (r) {
      L.marker([r.lat, r.lon], { icon: reportIcon(), keyboard: false }).bindTooltip(esc(r.type + (r.note ? ': ' + r.note : '')), { direction: 'top' }).addTo(layer || map);
    });
  }
  function ago(iso) {
    var d = Math.round((Date.now() - new Date(iso).getTime()) / 864e5);
    return d <= 0 ? 'today' : d === 1 ? 'yesterday' : d < 14 ? d + ' days ago' : Math.round(d / 7) + ' weeks ago';
  }

  /* ================= details: height, reports ================= */
  H.details = function (w, map) {
    var r = WR.routeOf(w), svg = profileSVG(r);
    $('dProfileCard').hidden = !svg; $('dProfile').innerHTML = svg;
    renderReportsCard(w);
    if (map) { var g = L.layerGroup().addTo(map); addReportMarkers(map, w, g); }
    // Refresh reports for shared walks at most once an hour.
    if (API && w.sharedId && (!w.reportsAt || Date.now() - w.reportsAt > 3600000)) {
      WR.api({ action: 'get', id: w.sharedId }).then(function (j) {
        mergeReports(w, j.reports || []); w.reportsAt = Date.now(); WR.saveWalks(); renderReportsCard(w);
      }).catch(function () {});
    }
  };
  function mergeReports(w, server) {
    var mine = (w.reports || []).filter(function (r) { return r.pending; });
    w.reports = server.concat(mine);
  }
  function renderReportsCard(w) {
    var list = reportsOf(w);
    $('dReportsCard').hidden = !list.length;
    $('dReports').innerHTML = list.map(function (r) { return '<li><b>' + esc(r.type) + '</b>' + (r.note ? ' · ' + esc(r.note) : '') + ' <span class="d">' + ago(r.at) + (r.by ? ', ' + esc(r.by) : '') + '</span></li>'; }).join('');
  }

  /* ================= walk: markers, announcements, live, group ================= */
  var walkLayers = null, ann = {}, lastProfileAt = 0, lastDaylightCheck = 0, daylightWarnedAt = null, liveAt = 0, liveState = '', groupAt = 0, groupMarkers = {}, groupWarned = {};
  H.map = function (map, route, w) {
    walkLayers = { reports: L.layerGroup().addTo(map), group: L.layerGroup().addTo(map), route: route, w: w };
    addReportMarkers(map, w, walkLayers.reports);
    groupMarkers = {}; ann = {}; daylightWarnedAt = null;
  };
  function reportAlongs(route, w) {
    return reportsOf(w).map(function (r) { var m = Geo.nearest(route, [r.lat, r.lon]); return { r: r, along: m.along, off: m.dist }; }).filter(function (x) { return x.off < 80; });
  }
  H.fix = function (info, fix) {
    var s = WR.session(); if (!s) return;
    var w = WR.findWalk(s.walkId), route = WR.currentRoute(); if (!w || !route) return;
    var now = fix.time || Date.now(), muted = s.mutedUntil > Date.now();
    if (info.state === 'on' && !info.weak && !muted) {
      // Path problems reported ahead
      reportAlongs(route, w).forEach(function (x, i) {
        var k = 'r' + x.r.at + x.r.lat, d = x.along - info.progress;
        if (!ann[k] && d > 0 && d <= 150) {
          ann[k] = 1;
          var words = 'Heads up. ' + x.r.type + ' reported in ' + Geo.sayShort(Math.round(d / 10) * 10) + (x.r.note ? '. ' + x.r.note : '') + '.';
          Alerts.alert('turn', { say: words, title: 'Reported ahead', body: x.r.type + (x.r.note ? ': ' + x.r.note : '') });
        }
      });
      // Climbs ahead
      (route.climbs || []).forEach(function (c, i) {
        var d = c.from - info.progress;
        if (!ann['c' + i] && d > 0 && d <= 150) {
          ann['c' + i] = 1;
          Alerts.say('Climb ahead: ' + c.gain + ' metres up over the next ' + Geo.sayShort(c.to - c.from) + '.');
        }
      });
    }
    // Daylight: check every 5 minutes
    if (now - lastDaylightCheck > 300000 && !s.practice) {
      lastDaylightCheck = now;
      var sun = Geo.sunTimes(new Date(), fix.lat, fix.lon);
      if (sun && info.progress < route.length - 200) {
        var finish = new Date(Date.now() + Geo.estimateMinutes(route, WR.settings().paceKmh, info.progress) * 60000);
        if (finish > new Date(sun.sunset.getTime() - 10 * 60000) && (!daylightWarnedAt || finish - daylightWarnedAt > 20 * 60000)) {
          daylightWarnedAt = finish;
          var msg = 'At this pace you\'ll finish about ' + Geo.fmtClock(finish) + '. Sunset is ' + Geo.fmtClock(sun.sunset) + '.';
          Alerts.say(msg + (finish > sun.sunset ? ' Have a torch ready.' : '')); WR.toast(msg, null, null, 9000);
        }
      }
    }
    flushPendingReports(w);
    // Live link and group
    if (s.live && API) {
      var stateNow = info.state + (info.finished ? 'done' : '');
      if (now - liveAt > 60000 || stateNow !== liveState) { liveAt = now; liveState = stateNow; postLive(s, w, route, info, fix); }
      if (s.live.group && now - groupAt > 60000) { groupAt = now; pollGroup(s, w, info, now); }
    }
  };
  H.render = function (info) {
    var route = WR.currentRoute(); if (!route) return;
    if (WR.sheetSize() === 'full' && Date.now() - lastProfileAt > 10000) { lastProfileAt = Date.now(); $('wProfile').innerHTML = profileSVG(route, info.progress); }
    $('btnEnd').querySelector('span').textContent = info.finished ? 'Finish' : 'End walk';
  };
  // Show the profile as soon as the panel is opened fully.
  $('btnTurns').addEventListener('click', function () { lastProfileAt = 0; var r = WR.currentRoute(), i = WR.lastInfo(); if (r) $('wProfile').innerHTML = profileSVG(r, i ? i.progress : 0); });

  function simplify(points, every) { var out = [], step = Math.max(1, Math.floor(points.length / every)); for (var i = 0; i < points.length; i += step) out.push([+points[i][0].toFixed(5), +points[i][1].toFixed(5)]); var l = points[points.length - 1]; out.push([+l[0].toFixed(5), +l[1].toFixed(5)]); return out; }
  function groupKey(w) { return (w.sharedId || w.name).slice(0, 40) + '|' + today(); }
  function postLive(s, w, route, info, fix, extra) {
    var body = Object.assign({ id: s.live.id, token: s.live.token, name: myName() || 'Walker', walk: w.name, group: s.live.group ? groupKey(w) : '',
      lat: fix ? +fix.lat.toFixed(5) : '', lon: fix ? +fix.lon.toFixed(5) : '', along: info ? Math.round(info.progress) : 0, length: Math.round(route.length),
      state: info ? (info.finished ? 'done' : info.state) : 'on',
      eta: info ? Date.now() + Geo.estimateMinutes(route, WR.settings().paceKmh, info.progress) * 60000 : '' }, extra || {});
    if (!s.live.sentRoute) body.route = simplify(route.points, 250);
    return WR.api({ action: 'live' }, body).then(function () { if (body.route) { s.live.sentRoute = true; WR.saveSession(); } });
  }
  function pollGroup(s, w, info, nowT) {
    WR.api({ action: 'group', key: groupKey(w), me: s.live.id }).then(function (j) {
      var map = WR.walkMap(); if (!map || !walkLayers) return;
      var seen = {};
      (j.members || []).forEach(function (m) {
        if (m.lat == null || m.lat === '') return;
        seen[m.name] = 1;
        var ll = [Number(m.lat), Number(m.lon)];
        if (!groupMarkers[m.name]) groupMarkers[m.name] = L.marker(ll, { keyboard: false, icon: L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], html: '<div class="group-marker">' + esc((m.name || '?').charAt(0).toUpperCase()) + '</div>' }) }).bindTooltip(esc(m.name)).addTo(walkLayers.group);
        else groupMarkers[m.name].setLatLng(ll);
        // Split up? Tell once every 10 minutes per person.
        var gap = Number(m.along) - info.progress, key = m.name, last = groupWarned[key] || 0;
        if (m.state === 'off' && last !== 'off') { groupWarned[key] = 'off'; Alerts.alert('turn', { say: m.name + ' is off the route.', title: m.name + ' is off the route', body: 'Check on them' }); }
        else if (Math.abs(gap) > 400 && (typeof last !== 'number' || nowT - last > 600000)) {
          groupWarned[key] = nowT;
          Alerts.alert('turn', { say: m.name + ' is ' + Geo.sayShort(Math.abs(gap)) + (gap < 0 ? ' behind.' : ' ahead.'), title: 'Group split up', body: m.name + ' is ' + Geo.fmtShort(Math.abs(gap)) + (gap < 0 ? ' behind' : ' ahead') });
        } else if (m.state !== 'off' && last === 'off') groupWarned[key] = nowT;
      });
      Object.keys(groupMarkers).forEach(function (n) { if (!seen[n]) { walkLayers.group.removeLayer(groupMarkers[n]); delete groupMarkers[n]; } });
    }).catch(function () {});
  }
  H.ending = function (s) {
    if (s && s.live && API) { var w = WR.findWalk(s.walkId), r = WR.currentRoute(), i = WR.lastInfo(); if (w && r) postLive(s, w, r, i, WR.lastFix(), { ended: true }).catch(function () {}); }
  };

  /* ================= report a problem ================= */
  var reportType = null;
  $('reportTypes').innerHTML = REPORT_TYPES.map(function (t) { return '<button type="button" class="chip" role="radio" aria-checked="false" data-t="' + esc(t) + '">' + esc(t) + '</button>'; }).join('');
  $('reportTypes').addEventListener('click', function (e) {
    var b = e.target.closest('[data-t]'); if (!b) return;
    reportType = b.getAttribute('data-t');
    $('reportTypes').querySelectorAll('[data-t]').forEach(function (x) { x.setAttribute('aria-checked', String(x === b)); });
  });
  $('btnReport').addEventListener('click', function () {
    reportType = null; $('reportNote').value = ''; WR.setMsg('reportMsg', '');
    $('reportTypes').querySelectorAll('[data-t]').forEach(function (x) { x.setAttribute('aria-checked', 'false'); });
    WR.openSheet('reportSheet');
  });
  $('btnReportGo').addEventListener('click', function () {
    var s = WR.session(), w = s && WR.findWalk(s.walkId), f = WR.lastFix();
    if (!reportType) { WR.setMsg('reportMsg', 'Choose what the problem is.', true); return; }
    if (!w || !f) { WR.setMsg('reportMsg', 'Waiting for your position. Try again in a moment.', true); return; }
    var r = { at: new Date().toISOString(), lat: +f.lat.toFixed(6), lon: +f.lon.toFixed(6), type: reportType, note: $('reportNote').value.trim().slice(0, 200), by: myName(), pending: !!w.sharedId };
    (w.reports = w.reports || []).push(r); WR.saveWalks();
    if (walkLayers) L.marker([r.lat, r.lon], { icon: reportIcon() }).bindTooltip(esc(r.type)).addTo(walkLayers.reports);
    WR.closeSheet('reportSheet');
    WR.toast(w.sharedId ? (API ? 'Reported. It goes to the group when there\'s signal.' : 'Saved on this phone.') : 'Saved on this phone. Share the walk to tell the group.');
    flushPendingReports(w, true);
  });
  var flushing = false, lastFlush = 0;
  function flushPendingReports(w, now) {
    if (!API || !w.sharedId || flushing || (!now && Date.now() - lastFlush < 120000)) return;
    var p = (w.reports || []).filter(function (r) { return r.pending; }); if (!p.length) return;
    flushing = true; lastFlush = Date.now();
    p.reduce(function (chain, r) {
      return chain.then(function () { return WR.api({ action: 'report' }, { id: w.sharedId, lat: r.lat, lon: r.lon, type: r.type, note: r.note, by: r.by }).then(function () { r.pending = false; WR.saveWalks(); }); });
    }, Promise.resolve()).catch(function () {}).then(function () { flushing = false; });
  }

  /* ================= share my walk ================= */
  $('btnShareLive').addEventListener('click', function () {
    var s = WR.session(); if (!s) return;
    $('shareName').value = myName(); $('shareGroup').checked = !!(s.live && s.live.group); WR.setMsg('shareMsg', API ? '' : 'Sharing needs the Apps Script address in config.js.', !API);
    $('btnLiveLink').disabled = !API; $('shareGroup').disabled = !API;
    WR.openSheet('shareSheet');
  });
  $('shareName').addEventListener('change', function () { WR.settings().name = $('shareName').value.trim().slice(0, 40); WR.saveSettings(); });
  function ensureLive(s) { if (!s.live) { s.live = { id: rid(16), token: rid(20), group: false, sentRoute: false }; WR.saveSession(); } return s.live; }
  $('btnLiveLink').addEventListener('click', function () {
    var s = WR.session(), w = s && WR.findWalk(s.walkId); if (!s || !w) return;
    WR.settings().name = $('shareName').value.trim().slice(0, 40); WR.saveSettings();
    var live = ensureLive(s), url = API + '?view=live&id=' + live.id;
    WR.setMsg('shareMsg', 'Starting…');
    postLive(s, w, WR.currentRoute(), WR.lastInfo(), WR.lastFix()).then(function () {
      WR.setMsg('shareMsg', 'Live link ready.');
      var text = (myName() || 'I') + (myName() ? ' is' : '\'m') + ' walking ' + w.name + '. Follow along:';
      if (navigator.share) navigator.share({ title: 'Follow my walk', text: text, url: url }).catch(function () {});
      else (navigator.clipboard ? navigator.clipboard.writeText(text + ' ' + url) : Promise.reject()).then(function () { WR.toast('Link copied. Paste it into a message.'); }, function () { WR.setMsg('shareMsg', url); });
    }).catch(function (e) { WR.setMsg('shareMsg', e.message + ' The link will start working once you have signal.', true); });
  });
  $('shareGroup').addEventListener('change', function () {
    var s = WR.session(), w = s && WR.findWalk(s.walkId); if (!s || !w) return;
    if ($('shareGroup').checked && !myName()) { WR.setMsg('shareMsg', 'Add your name first so the others know who you are.', true); $('shareGroup').checked = false; $('shareName').focus(); return; }
    var live = ensureLive(s); live.group = $('shareGroup').checked; WR.saveSession();
    groupAt = 0; liveAt = 0;
    WR.setMsg('shareMsg', live.group ? 'You\'ll see anyone else walking "' + w.name + '" today with this switched on.' : 'Group view off.');
    if (live.group) postLive(s, w, WR.currentRoute(), WR.lastInfo(), WR.lastFix()).catch(function () {});
    else if (walkLayers) { walkLayers.group.clearLayers(); groupMarkers = {}; }
  });

  /* ================= summary after a walk ================= */
  var TAGS = ['Dog friendly', 'Pub on route', 'Parking', 'Lots of stiles', 'Muddy in winter', 'Great views', 'Good for beginners'];
  var sMap = null, sumState = null;
  H.ended = function (s, w, r, last) {
    if (!s || s.practice || !w || !r) return;
    if ((s.walked || 0) < 200 && !(last && last.finished)) return;
    var done = last ? Math.min(last.progress, r.length) : 0;
    var item = { walkId: w.id, name: w.name, at: s.startedAt, end: Date.now(), walked: Math.round(s.walked), moving: Math.round(s.moving), done: Math.round(done), length: Math.round(r.length),
      climb: r.hasEle ? Geo.climbOf(r.points, 0, Math.max(0, Geo.indexAt(r, done))) : null, wrongTurns: s.wrongTurns || 0, finished: !!(last && last.finished), track: s.track || [] };
    var hist = WR.load('wr.history.v1', []); hist.unshift(item); WR.save('wr.history.v1', hist.slice(0, 50).map(function (h, i) { if (i > 4) h.track = []; return h; }));
    w.walkedCount = (w.walkedCount || 0) + 1; w.lastWalked = item.end; WR.saveWalks();
    showSummary(item, w, r);
  };
  function dur(sec) { return Geo.fmtDuration(Math.round(sec / 60)); }
  function showSummary(item, w, r) {
    sumState = { item: item, w: w, stars: 0, tags: [] };
    $('sTitle').textContent = item.finished ? 'Walk complete' : 'Walk ended';
    $('sWhen').textContent = w.name + ' · ' + new Date(item.at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    var pace = item.moving > 60 ? (item.walked / 1000) / (item.moving / 3600) : null;
    var cells = [['Walked', Geo.fmtMiles(item.walked)], ['Moving time', dur(item.moving)], ['Total time', dur((item.end - item.at) / 1000)],
      ['Route done', Math.round(item.done / item.length * 100) + '%'], ['Climbed', item.climb != null ? item.climb + ' m' : '–'], ['Wrong turns caught', String(item.wrongTurns)]];
    if (pace) cells.push(['Average pace', (pace / 1.609).toFixed(1) + ' mph']);
    $('sStats').innerHTML = cells.map(function (c) { return '<div><span>' + c[0] + '</span><b>' + c[1] + '</b></div>'; }).join('');
    $('sStars').innerHTML = [1, 2, 3, 4, 5].map(function (n) { return '<button type="button" role="radio" aria-checked="false" aria-label="' + n + ' star' + (n > 1 ? 's' : '') + '" data-s="' + n + '">★</button>'; }).join('');
    $('sTags').innerHTML = TAGS.map(function (t) { return '<button type="button" class="chip" aria-pressed="false" data-tag="' + esc(t) + '">' + esc(t) + '</button>'; }).join('');
    $('sRateMsg').textContent = w.sharedId ? 'Your rating helps the group pick walks.' : 'Share the walk with the group to add your rating to the library.';
    WR.openLayer('summary', function () { if (sMap) { sMap.remove(); sMap = null; } submitRating(); });
    setTimeout(function () {
      if (sMap) sMap.remove();
      sMap = L.map('sMap', { zoomControl: false, attributionControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, keyboard: false });
      WR.Tiles.layer().addTo(sMap);
      var rl = L.polyline(r.points.map(function (p) { return [p[0], p[1]]; }), { color: '#3E9A63', weight: 5, opacity: .6 }).addTo(sMap);
      var tl = item.track.length > 1 ? L.polyline(item.track.map(function (p) { return [p[0], p[1]]; }), { color: '#2D6FD6', weight: 4 }).addTo(sMap) : null;
      sMap.invalidateSize(); sMap.fitBounds((tl || rl).getBounds().extend(rl.getBounds()), { padding: [14, 14] });
    }, 50);
  }
  $('sStars').addEventListener('click', function (e) {
    var b = e.target.closest('[data-s]'); if (!b || !sumState) return;
    sumState.stars = +b.getAttribute('data-s');
    $('sStars').querySelectorAll('[data-s]').forEach(function (x) { x.setAttribute('aria-checked', String(+x.getAttribute('data-s') <= sumState.stars)); });
  });
  $('sTags').addEventListener('click', function (e) {
    var b = e.target.closest('[data-tag]'); if (!b || !sumState) return;
    var on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(on));
    var t = b.getAttribute('data-tag'); sumState.tags = sumState.tags.filter(function (x) { return x !== t; }); if (on) sumState.tags.push(t);
  });
  function submitRating() {
    var st = sumState; sumState = null;
    if (!st || !st.stars) return;
    st.w.myRating = st.stars; WR.saveWalks();
    if (API && st.w.sharedId) WR.api({ action: 'rate' }, { id: st.w.sharedId, stars: st.stars, tags: st.tags, by: myName() }).then(function () { WR.toast('Thanks for rating the walk'); }).catch(function () {});
  }
  $('sDone').addEventListener('click', function () { WR.closeLayer('summary'); });
  $('sShare').addEventListener('click', function () {
    if (!sumState) return; var it = sumState.item;
    var text = 'Walked ' + it.name + ': ' + Geo.fmtMiles(it.walked) + ' in ' + dur((it.end - it.at) / 1000) + (it.climb ? ', ' + it.climb + ' m of climbing' : '') + '. Tracked with Walk Route.';
    if (navigator.share) navigator.share({ title: it.name, text: text }).catch(function () {});
    else if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { WR.toast('Copied'); });
  });
  $('sGpx').addEventListener('click', function () {
    if (!sumState) return; var it = sumState.item;
    if (it.track.length < 2) { WR.toast('Not enough of a track to save.'); return; }
    var gpx = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Walk Route" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>' + esc(it.name) + ' (walked ' + new Date(it.at).toISOString().slice(0, 10) + ')</name><trkseg>\n' +
      it.track.map(function (p) { return '<trkpt lat="' + p[0] + '" lon="' + p[1] + '"><time>' + new Date(p[2] * 1000).toISOString() + '</time></trkpt>'; }).join('\n') + '\n</trkseg></trk>\n</gpx>';
    var name = it.name.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-') + '-walked.gpx';
    var file = typeof File !== 'undefined' ? new File([gpx], name, { type: 'application/gpx+xml' }) : null;
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: it.name }).catch(function () {}); return; }
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([gpx], { type: 'application/gpx+xml' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  });

  /* ================= walk library ================= */
  var FILTERS = [['short', 'Under 5 mi'], ['mid', '5–10 mi'], ['long', 'Over 10 mi'], ['top', '4★ and up']].concat(TAGS.slice(0, 3).map(function (t) { return ['tag:' + t, t]; }));
  var activeFilters = {};
  $('libFilters').innerHTML = FILTERS.map(function (f) { return '<button type="button" class="chip" aria-pressed="false" data-f="' + esc(f[0]) + '">' + esc(f[1]) + '</button>'; }).join('');
  $('libFilters').addEventListener('click', function (e) {
    var b = e.target.closest('[data-f]'); if (!b) return;
    var k = b.getAttribute('data-f'), on = !activeFilters[k];
    if (on) activeFilters[k] = 1; else delete activeFilters[k];
    b.setAttribute('aria-pressed', String(on)); H.renderShared(lastCache);
  });
  $('libSearch').addEventListener('input', function () { H.renderShared(lastCache); });
  function difficulty(s) {
    var km = (s.metres || 0) / 1000, climb = s.climb || 0;
    if (km > 16 || climb > 500) return 'Hard';
    if (km < 8 && climb < 150) return 'Easy';
    return 'Moderate';
  }
  function stars(n) { var full = Math.round(n); return '<span class="starline" aria-label="' + n + ' out of 5">' + '★★★★★'.slice(0, full) + '<span class="dim">' + '★★★★★'.slice(full) + '</span></span>'; }
  var lastCache = { walks: [] };
  H.renderShared = function (cache) {
    lastCache = cache || lastCache;
    var have = {}; WR.walks().forEach(function (w) { if (w.sharedId) have[w.sharedId] = 1; });
    var q = $('libSearch').value.trim().toLowerCase();
    var list = (lastCache.walks || []).filter(function (s) {
      var mi = (s.metres || 0) / 1609.344;
      if (q && s.name.toLowerCase().indexOf(q) < 0 && (s.tags || []).join(' ').toLowerCase().indexOf(q) < 0) return false;
      var len = ['short', 'mid', 'long'].filter(function (k) { return activeFilters[k]; });
      if (len.length && !len.some(function (k) { return k === 'short' ? mi < 5 : k === 'mid' ? mi >= 5 && mi <= 10 : mi > 10; })) return false;
      if (activeFilters.top && !(s.rating >= 4)) return false;
      for (var k in activeFilters) if (k.indexOf('tag:') === 0 && (s.tags || []).indexOf(k.slice(4)) < 0) return false;
      return true;
    });
    $('sharedWhen').textContent = lastCache.at ? 'Updated ' + new Date(lastCache.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'Loading…';
    var el = $('sharedList');
    if (!list.length) { el.innerHTML = '<div class="emptylist">' + ((lastCache.walks || []).length ? 'No shared walks match.' : 'Nothing shared yet. Open a walk and press Share with the group.') + '</div>'; return; }
    el.innerHTML = list.map(function (s) {
      var meta = [Geo.fmtMiles(s.metres || 0), s.climb ? s.climb + ' m climb' : null, difficulty(s)].filter(Boolean).join(' · ');
      return '<button class="walkcard" type="button" data-shared="' + esc(s.id) + '"' + (have[s.id] ? ' data-have="1"' : '') + '><div class="thumb">' + WR.ICON.cloud + '</div><div class="grow">' +
        '<div class="t">' + esc(s.name) + '</div><div class="m">' + meta + '</div>' +
        '<div class="m">' + (s.rating ? stars(s.rating) + ' <span class="small">(' + s.ratings + ')</span> ' : '') + (s.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join(' ') + '</div>' +
        (s.reports ? '<div class="s todo">' + WR.ICON.warn + s.reports + ' recent path report' + (s.reports > 1 ? 's' : '') + '</div>' : '') +
        '<div class="s ' + (have[s.id] ? 'ok' : 'cloud') + '">' + (have[s.id] ? WR.ICON.tick + 'On this phone' : WR.ICON.down + 'Tap to add to this phone') + '</div></div></button>';
    }).join('');
    el.querySelectorAll('[data-shared]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-shared');
        if (b.hasAttribute('data-have')) { var w0 = WR.walks().filter(function (w) { return w.sharedId === id; })[0]; if (w0) WR.openDetails(w0.id); return; }
        b.disabled = true; WR.setMsg('setupMsg', 'Adding walk…');
        WR.api({ action: 'get', id: id }).then(function (j) {
          WR.setMsg('setupMsg', '');
          var w = WR.importGPX(j.gpx, 'From the walk library', id);
          WR.walks().forEach(function (x) { if (x.sharedId === id) { x.reports = j.reports || []; x.reportsAt = Date.now(); } });
          WR.saveWalks(); H.renderShared(lastCache);
          if (w) WR.openDetails(w.id);
        }).catch(function (e) { b.disabled = false; WR.setMsg('setupMsg', e.message, true); });
      });
    });
  };

  /* ================= route editor: drafted from directions, or drawn by hand ================= */
  var ed = null; // {map, anchors:[{lat,lon,label,instruction}], undo:[], line, markers:[], missing:[], placing:null, steps:[]}
  function openEditor(opts) {
    ed = { anchors: (opts.anchors || []).map(function (a) { return { lat: a.lat, lon: a.lon, label: a.label || '', instruction: a.instruction || '' }; }),
      points: opts.points || null, undo: [], missing: opts.missing || [], placing: null, steps: opts.steps || [], seq: 0 };
    $('eTitle').textContent = opts.title || 'Draw the route';
    $('eHelp').textContent = opts.help || 'Tap the map to add points in walking order. Drag a point to move it. The route follows paths between them.';
    $('eName').value = opts.name || '';
    WR.openLayer('editor', function () { if (ed && ed.map) ed.map.remove(); ed = null; });
    setTimeout(function () {
      ed.map = L.map('eMap', { zoomControl: true, tap: false });
      ed.map.attributionControl.setPrefix(false);
      WR.Tiles.layer().addTo(ed.map);
      ed.line = L.polyline([], { color: '#2F6B47', weight: 5 }).addTo(ed.map);
      ed.markerLayer = L.layerGroup().addTo(ed.map);
      ed.map.on('click', function (e) { addAnchor(e.latlng.lat, e.latlng.lng); });
      if (ed.anchors.length) { drawEditor(); ed.map.fitBounds(L.latLngBounds(ed.anchors.map(function (a) { return [a.lat, a.lon]; })).pad(0.2)); }
      else {
        ed.map.setView([52.8, -1.6], 6);
        WR.getPosition().then(function (p) { if (ed && !ed.anchors.length) ed.map.setView([p.lat, p.lon], 15); }).catch(function () {});
      }
      renderMissing(); renderEditorSteps();
    }, 30);
  }
  function snapshot() { ed.undo.push(JSON.stringify(ed.anchors)); if (ed.undo.length > 50) ed.undo.shift(); }
  function addAnchor(lat, lon) {
    snapshot();
    var a = { lat: lat, lon: lon, label: '', instruction: '' };
    if (ed.placing) {
      a.label = ed.placing.query; a.instruction = ed.placing.instruction;
      // Put it where it adds the least distance.
      var best = ed.anchors.length, cost = Infinity;
      for (var i = 1; i < ed.anchors.length; i++) {
        var p = ed.anchors[i - 1], q = ed.anchors[i], c = Geo.haversine([p.lat, p.lon], [lat, lon]) + Geo.haversine([lat, lon], [q.lat, q.lon]) - Geo.haversine([p.lat, p.lon], [q.lat, q.lon]);
        if (c < cost) { cost = c; best = i; }
      }
      ed.anchors.splice(best, 0, a);
      ed.missing = ed.missing.filter(function (m) { return m !== ed.placing; }); ed.placing = null; renderMissing();
    } else ed.anchors.push(a);
    reroute();
  }
  function drawEditor() {
    ed.markerLayer.clearLayers();
    ed.anchors.forEach(function (a, i) {
      var m = L.marker([a.lat, a.lon], { draggable: true, keyboard: true, title: a.label || ('Point ' + (i + 1)),
        icon: L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [14, 14], html: '<div class="edit-marker' + (a.label ? ' named' : '') + '">' + (i + 1) + '</div>' }) }).addTo(ed.markerLayer);
      m.on('dragstart', snapshot);
      m.on('dragend', function () { var ll = m.getLatLng(); a.lat = ll.lat; a.lon = ll.lng; reroute(); });
      var pop = document.createElement('div');
      pop.innerHTML = '<b>' + esc(a.label || 'Point ' + (i + 1)) + '</b>' + (a.instruction ? '<div class="small">' + esc(a.instruction) + '</div>' : '') + '<button type="button" class="btn danger" style="margin-top:8px;min-height:40px">Remove point</button>';
      pop.querySelector('button').onclick = function () { snapshot(); ed.anchors.splice(i, 1); ed.map.closePopup(); reroute(); };
      m.bindPopup(pop);
    });
    ed.line.setLatLngs((ed.points || []).map(function (p) { return [p[0], p[1]]; }));
    var len = ed.points && ed.points.length > 1 ? Geo.lengthOf(ed.points) : 0;
    $('eStats').textContent = ed.anchors.length + ' point' + (ed.anchors.length === 1 ? '' : 's') + (len ? ' · ' + Geo.fmtMiles(len) : '');
    $('eSave').disabled = !(ed.points && ed.points.length > 1);
  }
  var rerouteTimer = null;
  function reroute() {
    drawEditor();
    clearTimeout(rerouteTimer);
    if (ed.anchors.length < 2) { ed.points = null; drawEditor(); return; }
    var straight = ed.anchors.map(function (a) { return [a.lat, a.lon]; });
    ed.points = straight; drawEditor();
    if (!API) { $('eBusy').textContent = 'Straight lines (no Apps Script set up)'; return; }
    var seq = ++ed.seq;
    rerouteTimer = setTimeout(function () {
      $('eBusy').textContent = 'Finding paths…';
      WR.api({ action: 'route' }, { points: straight }).then(function (j) {
        if (!ed || seq !== ed.seq) return;
        ed.points = j.points; $('eBusy').textContent = ''; drawEditor();
      }).catch(function () { if (ed && seq === ed.seq) $('eBusy').textContent = 'No signal: straight lines for now'; });
    }, 400);
  }
  function renderMissing() {
    $('eMissingCard').hidden = !ed.missing.length;
    $('eMissing').innerHTML = ed.missing.map(function (m, i) { return '<button type="button" class="chip" data-m="' + i + '" aria-pressed="' + (ed.placing === m) + '">' + esc(m.query) + '</button>'; }).join('');
    $('eMissing').querySelectorAll('[data-m]').forEach(function (b) {
      b.onclick = function () { ed.placing = ed.missing[+b.getAttribute('data-m')]; renderMissing(); WR.toast('Now tap the map where "' + ed.placing.query + '" is.'); };
    });
  }
  function renderEditorSteps() {
    $('eStepsCard').hidden = !ed.steps.length;
    $('eSteps').innerHTML = ed.steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
  }
  $('eUndo').addEventListener('click', function () { if (!ed || !ed.undo.length) return; ed.anchors = JSON.parse(ed.undo.pop()); reroute(); });
  $('eClear').addEventListener('click', function () { if (!ed || !ed.anchors.length) return; snapshot(); ed.anchors = []; ed.points = null; reroute(); });
  $('eLoop').addEventListener('click', function () {
    if (!ed || ed.anchors.length < 2) return; var f = ed.anchors[0];
    snapshot(); ed.anchors.push({ lat: f.lat, lon: f.lon, label: 'Finish', instruction: 'Back at the start' }); reroute();
  });
  $('editorBack').addEventListener('click', function () { WR.closeLayer('editor'); });
  $('eSave').addEventListener('click', function () {
    if (!ed || !ed.points || ed.points.length < 2) return;
    var name = $('eName').value.trim() || 'My route';
    var steps = ed.anchors.filter(function (a, i) { return a.instruction && i > 0; }).map(function (a) { return { lat: +a.lat.toFixed(6), lon: +a.lon.toFixed(6), text: (a.label && a.label !== 'Finish' ? a.label + ' — ' : '') + a.instruction }; });
    var pts = ed.points.map(function (p) { return [p[0], p[1], null]; });
    var w = WR.makeWalk(name, pts, steps, ed.steps.length ? 'Drafted from written directions' : 'Drawn on the map');
    WR.walks().unshift(w); WR.saveWalks();
    WR.closeLayer('editor'); WR.renderList(); WR.openDetails(w.id);
    WR.toast('Saved. Check the turns list, then save the map for offline.');
  });

  $('btnDraw').addEventListener('click', function () { openEditor({ title: 'Draw the route', name: '' }); });
  $('btnDraft').addEventListener('click', function () {
    WR.setMsg('draftMsg', API ? '' : 'This needs the Apps Script address in config.js. You can still draw the route on the map.', !API);
    WR.openSheet('draftSheet');
  });
  $('btnDraftGo').addEventListener('click', function () {
    var text = $('draftText').value.trim(), start = $('draftStart').value.trim();
    if (text.length < 40) { WR.setMsg('draftMsg', 'Paste the whole of the directions.', true); return; }
    var btn = $('btnDraftGo'); btn.disabled = true;
    WR.setMsg('draftMsg', 'Reading the directions and finding the places. This can take up to a minute…');
    WR.api({ action: 'draft' }, { text: text, start: start }).then(function (d) {
      btn.disabled = false; WR.closeSheet('draftSheet');
      openEditor({ title: 'Check the drafted route', name: d.name, anchors: d.anchors, points: d.points, missing: d.missing, steps: d.steps,
        help: 'This is a first draft: the route joins the places it found along paths. Compare it with the directions below, drag points to fix it, and add any places it couldn\'t find.' });
    }).catch(function (e) { btn.disabled = false; WR.setMsg('draftMsg', e.message, true); });
  });

  /* ================= settings: name ================= */
  var nameInput = $('setName');
  if (nameInput) {
    nameInput.value = myName();
    nameInput.addEventListener('change', function () { WR.settings().name = nameInput.value.trim().slice(0, 40); WR.saveSettings(); });
  }

  // Test hooks
  window.__walkRouteMore = { profileSVG: profileSVG, openEditor: openEditor, showSummary: showSummary, difficulty: difficulty };
})();
