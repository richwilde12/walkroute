/* Walk Route — app. Plain JS, no build step. */
(function () {
  'use strict';
  var CFG = window.WALK_CONFIG || {};
  var Geo = window.Geo, Tiles = window.WRTiles, Alerts = window.WRAlerts, Compass = window.WRCompass, Native = window.WRNative;
  var $ = function (id) { return document.getElementById(id); };
  var KEY_WALKS = 'wr.walks.v1', KEY_SESSION = 'wr.session.v1', KEY_SETTINGS = 'wr.settings.v1';
  var IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  /* ---------------- hooks for more.js (phase 4 features) ---------------- */
  var hooks = {};
  function hook(name) {
    var f = hooks[name]; if (!f) return undefined;
    try { return f.apply(null, Array.prototype.slice.call(arguments, 1)); } catch (e) { if (window.console) console.error('hook ' + name, e); }
  }

  /* ---------------- icons ---------------- */
  var I = function (d, extra) { return '<svg viewBox="0 0 24 24" aria-hidden="true"' + (extra || '') + '>' + d + '</svg>'; };
  var ICON = {
    tick: I('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    tickCircle: I('<circle cx="12" cy="12" r="10"/><path d="M7.5 12.5l3 3 6-6.5"/>'),
    warn: I('<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>'),
    gps: I('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'),
    mute: I('<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/>'),
    flag: I('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
    down: I('<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>'),
    cloud: I('<path d="M7 18a5 5 0 1 1 1-9.9A6 6 0 0 1 19 10a4 4 0 0 1-1 8z"/>', ' class="small"'),
    back: I('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
    reverse: I('<path d="M7 4L3 8l4 4"/><path d="M3 8h13a5 5 0 0 1 0 10H9"/>'),
    info: I('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
    straight: I('<path d="M12 20V4M6 10l6-6 6 6"/>'),
    right: I('<path d="M6 20v-8a4 4 0 0 1 4-4h9"/><path d="M15 4l4 4-4 4"/>'),
    bearRight: I('<path d="M8 20v-6a4 4 0 0 1 1.2-2.8L16 4.5"/><path d="M11 4h5.5v5.5"/>'),
    sharpRight: I('<path d="M7 20V8a4 4 0 0 1 8 0v8"/><path d="M11 13l4 4 4-4"/>'),
    dash: I('<path d="M6 12h12"/>'),
    battery: I('<rect x="2" y="7" width="17" height="10" rx="2"/><path d="M22 11v2"/>'),
    sun: I('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    bell: I('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>'),
    map: I('<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>'),
    soundOn: '<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
    soundOff: '<path d="M11 5L6 9H3v6h3l5 4z"/><path d="M22 9l-6 6M16 9l6 6"/>'
  };
  function turnIcon(t) {
    if (!t || !t.side) return ICON.info;
    var a = Math.abs(t.angle), left = t.side === 'left';
    var svg = a >= 135 ? ICON.sharpRight : a >= 70 ? ICON.right : ICON.bearRight;
    return left ? svg.replace('<svg', '<svg style="transform:scaleX(-1)"') : svg;
  }

  /* ---------------- storage ---------------- */
  var memory = {};
  function load(key, fallback) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
    catch (e) { return memory[key] || fallback; }
  }
  function save(key, val) {
    memory[key] = val;
    try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }
  var walks = load(KEY_WALKS, []);
  var settings = Object.assign({ speech: true, sound: true, vibrate: true, confirm: true, notify: false, paceKmh: 4.5, sheet: 'half', dim: false }, load(KEY_SETTINGS, {}));
  function saveSettings() { save(KEY_SETTINGS, settings); applySettings(); }
  function applySettings() { Alerts.set({ sound: settings.sound, speech: settings.speech, vibrate: settings.vibrate, notify: settings.notify }); }
  applySettings();
  function saveWalks() {
    if (!save(KEY_WALKS, walks)) toast('This phone is out of space for walks. Delete one you have finished.');
  }
  function findWalk(id) { for (var i = 0; i < walks.length; i++) if (walks[i].id === id) return walks[i]; return null; }
  var routeCache = {};
  function walkGeometry(w, reversed) { return reversed ? Geo.reverseWalk(w) : w; }
  function routeOf(w, reversed) {
    var rev = reversed == null ? !!w.reversed : reversed, key = w.id + (rev ? ':r' : '');
    return routeCache[key] || (routeCache[key] = Geo.buildRoute(walkGeometry(w, rev)));
  }
  function forgetRoute(id) { delete routeCache[id]; delete routeCache[id + ':r']; }

  /* ---------------- helpers ---------------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function setMsg(id, text, err) { var el = $(id); el.textContent = text || ''; el.classList.toggle('err', !!err); }
  function uid() { return 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function thin(points, minM) {
    var out = [points[0]];
    for (var i = 1; i < points.length - 1; i++) if (Geo.haversine(out[out.length - 1], points[i]) >= minM) out.push(points[i]);
    out.push(points[points.length - 1]);
    return out;
  }
  function thumbSVG(points) {
    var minLa = Infinity, maxLa = -Infinity, minLo = Infinity, maxLo = -Infinity;
    points.forEach(function (p) { minLa = Math.min(minLa, p[0]); maxLa = Math.max(maxLa, p[0]); minLo = Math.min(minLo, p[1]); maxLo = Math.max(maxLo, p[1]); });
    var k = Math.cos(((minLa + maxLa) / 2) * Math.PI / 180);
    var w = (maxLo - minLo) * k || 1e-6, h = (maxLa - minLa) || 1e-6, s = 48 / Math.max(w, h);
    var ox = 8 + (48 - w * s) / 2, oy = 8 + (48 - h * s) / 2, step = Math.max(1, Math.floor(points.length / 80)), d = '';
    var P = function (p) { return (ox + (p[1] - minLo) * k * s).toFixed(1) + ' ' + (oy + (maxLa - p[0]) * s).toFixed(1); };
    for (var i = 0; i < points.length; i += step) d += (d ? 'L' : 'M') + P(points[i]);
    d += 'L' + P(points[points.length - 1]);
    return '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="' + d + '"/></svg>';
  }
  function toGPX(w) {
    var x = esc;
    return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Walk Route" xmlns="http://www.topografix.com/GPX/1/1">\n' +
      '<metadata><name>' + x(w.name) + '</name></metadata>\n' +
      (w.steps || []).map(function (s) { return '<wpt lat="' + s.lat + '" lon="' + s.lon + '"><name>' + x(s.text) + '</name></wpt>'; }).join('\n') +
      '\n<trk><name>' + x(w.name) + '</name><trkseg>\n' +
      w.points.map(function (p) { return '<trkpt lat="' + p[0] + '" lon="' + p[1] + '">' + (p[2] != null ? '<ele>' + p[2] + '</ele>' : '') + '</trkpt>'; }).join('\n') +
      '\n</trkseg></trk>\n</gpx>';
  }
  var toastTimer = null, toastAction = null;
  function toast(text, actionLabel, action, ms) {
    $('toastText').textContent = text;
    $('toastBtn').textContent = actionLabel || ''; $('toastBtn').hidden = !actionLabel;
    toastAction = action || null;
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, ms || 5000);
  }
  function hideToast() { $('toast').hidden = true; var a = toastAction; toastAction = null; if (a && a.onExpire) a.onExpire(); }
  $('toastBtn').addEventListener('click', function () { var a = toastAction; toastAction = null; $('toast').hidden = true; clearTimeout(toastTimer); if (a && a.run) a.run(); });

  /* ---------------- tabs, layers and Android Back ---------------- */
  var currentTab = null;
  function showTab(name, opts) {
    if (name === currentTab && !(opts && opts.force)) { window.scrollTo({ top: 0, behavior: 'smooth' }); if (name === 'walk' && walkMap) { setFollow(true); if (lastInfo) render(lastInfo, true); } return; }
    currentTab = name;
    document.querySelectorAll('[data-tabpanel]').forEach(function (s) { s.hidden = s.getAttribute('data-tabpanel') !== name; });
    document.querySelectorAll('[data-tab]').forEach(function (b) {
      if (b.getAttribute('data-tab') === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
    closeLayers();
    window.scrollTo(0, 0);
    if (name === 'walk') enterWalkTab();
    if (name === 'setup') { renderList(); refreshShared(); renderStorage(); }
    if (name === 'guide') renderGuide();
  }
  document.querySelectorAll('[data-tab]').forEach(function (b) { b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); }); });
  document.querySelectorAll('[data-go]').forEach(function (b) { b.addEventListener('click', function () { showTab(b.getAttribute('data-go')); }); });

  function pushLayer() { if (!(history.state && history.state.wrLayer)) { try { history.pushState({ wrLayer: 1 }, ''); } catch (e) {} } }
  var openSheets = [];
  function openSheet(id) {
    pushLayer();
    if (openSheets.indexOf(id) < 0) openSheets.push(id);
    $('scrim').hidden = false; $(id).hidden = false;
    var f = $(id).querySelector('button, input, a'); if (f && !('ontouchstart' in window)) f.focus();
  }
  function closeSheet(id) {
    $(id).hidden = true; openSheets = openSheets.filter(function (s) { return s !== id; });
    if (!openSheets.length) $('scrim').hidden = true;
    if ($(id).onclosed) { var f = $(id).onclosed; $(id).onclosed = null; f(); }
  }
  var extraLayers = []; // [{id, close}] full-screen layers above the tabs (route editor, summary)
  function openLayer(id, close) { pushLayer(); extraLayers = extraLayers.filter(function (l) { return l.id !== id; }); extraLayers.push({ id: id, close: close }); $(id).hidden = false; $(id).scrollTop = 0; }
  function closeLayer(id) { var l = extraLayers.filter(function (x) { return x.id === id; })[0]; extraLayers = extraLayers.filter(function (x) { return x.id !== id; }); $(id).hidden = true; if (l && l.close) l.close(); }
  function anyLayerOpen() { return extraLayers.length || !$('details').hidden; }
  function closeTopLayer() {
    if (openSheets.length) { closeSheet(openSheets[openSheets.length - 1]); if (openSheets.length || anyLayerOpen()) pushLayer(); return; }
    if (extraLayers.length) { closeLayer(extraLayers[extraLayers.length - 1].id); if (anyLayerOpen()) pushLayer(); return; }
    if (!$('details').hidden) closeDetails();
  }
  function closeLayers() {
    while (openSheets.length) closeSheet(openSheets[0]);
    while (extraLayers.length) closeLayer(extraLayers[0].id);
    if (!$('details').hidden) closeDetails();
  }
  window.addEventListener('popstate', closeTopLayer);
  $('scrim').addEventListener('click', function () { if (openSheets.length) closeSheet(openSheets[openSheets.length - 1]); });

  function confirmSheet(title, text, yesLabel, onYes) {
    $('confirmTitle').textContent = title; $('confirmText').textContent = text; $('btnConfirmYes').textContent = yesLabel;
    $('btnConfirmYes').onclick = function () { closeSheet('confirmSheet'); onYes(); };
    $('btnConfirmNo').onclick = function () { closeSheet('confirmSheet'); };
    openSheet('confirmSheet');
  }

  /* ---------------- Set up: list ---------------- */
  function statusLine(w) {
    if (!Tiles.offlineCapable) return '<div class="s todo">' + ICON.map + 'Map needs signal (no OS key yet)</div>';
    if (!w.offline || !w.offline.done) return '<div class="s todo">' + ICON.down + 'Map not saved for offline yet</div>';
    if (w.offline.done < w.offline.total) return '<div class="s todo">' + ICON.down + 'Map ' + Math.floor(w.offline.done / w.offline.total * 100) + '% saved</div>';
    return '<div class="s ok">' + ICON.tick + 'Ready offline</div>';
  }
  function renderList() {
    var el = $('walkList');
    if (!walks.length) {
      el.innerHTML = '<div class="emptylist">No walks yet. Download the GPX file from the walk\'s web page, then press <b>Import GPX file</b>.</div>';
      return;
    }
    el.innerHTML = walks.map(function (w) {
      var r = routeOf(w);
      return '<button class="walkcard" type="button" data-open="' + esc(w.id) + '"><div class="thumb">' + thumbSVG(w.points) + '</div><div class="grow">' +
        '<div class="t">' + esc(w.name) + '</div><div class="m">' + Geo.fmtMiles(r.length) + ' · about ' + Geo.fmtDuration(Geo.estimateMinutes(r, settings.paceKmh)) + '</div>' +
        statusLine(w) + '</div></button>';
    }).join('');
    el.querySelectorAll('[data-open]').forEach(function (b) { b.addEventListener('click', function () { openDetails(b.getAttribute('data-open')); }); });
  }
  function renderStorage() {
    Tiles.storageUsed().then(function (s) {
      $('storageLine').textContent = s && s.used ? 'Walks and saved maps use ' + Math.max(1, Math.round(s.used / 1048576)) + ' MB on this phone.' : '';
    });
  }

  /* ---------------- importing ---------------- */
  function makeWalk(name, points, steps, source, sharedId) {
    return {
      id: uid(), name: name, points: thin(points, 4), steps: steps, source: source || 'GPX file',
      created: Date.now(), sharedId: sharedId || null, threshold: CFG.defaultThreshold || 30, reversed: false, offline: null
    };
  }
  /** Parse a GPX; one route → added; several → the person picks. Resolves to the walk opened (or null). */
  function importGPX(text, source, sharedId) {
    var parsed = Geo.parseGPX(text);
    if (parsed.tracks.length === 1) {
      var w = makeWalk(parsed.name, parsed.tracks[0].points, parsed.steps, source, sharedId);
      walks.unshift(w); saveWalks(); renderList(); openDetails(w.id);
      return w;
    }
    showPicker(parsed, source, sharedId);
    return null;
  }
  function showPicker(parsed, source, sharedId) {
    $('pickList').innerHTML = parsed.tracks.map(function (t, i) {
      return '<button class="walkcard" type="button" data-pick="' + i + '"><div class="thumb">' + thumbSVG(t.points) + '</div><div class="grow">' +
        '<div class="t">' + esc(t.name) + '</div><div class="m">' + Geo.fmtMiles(t.length) + (t.gaps ? ' · has ' + t.gaps + ' gap' + (t.gaps > 1 ? 's' : '') : '') + '</div></div></button>';
    }).join('');
    var add = function (t, open) {
      var nm = parsed.name !== 'Untitled walk' && parsed.tracks.length > 1 ? parsed.name + ' — ' + t.name : t.name;
      var w = makeWalk(nm, t.points, parsed.steps, source, sharedId);
      walks.unshift(w); saveWalks();
      if (open) { closeSheet('pickSheet'); renderList(); openDetails(w.id); }
      return w;
    };
    $('pickList').querySelectorAll('[data-pick]').forEach(function (b) { b.onclick = function () { add(parsed.tracks[+b.getAttribute('data-pick')], true); }; });
    $('btnPickAll').onclick = function () { parsed.tracks.slice().reverse().forEach(function (t) { add(t, false); }); closeSheet('pickSheet'); renderList(); toast(parsed.tracks.length + ' walks added'); };
    openSheet('pickSheet');
  }

  $('gpxFile').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) { setMsg('setupMsg', 'That file is too big to be a walk route.', true); return; }
    var reader = new FileReader();
    reader.onload = function () {
      try { setMsg('setupMsg', ''); importGPX(reader.result, 'From ' + f.name); }
      catch (err) { setMsg('setupMsg', err.message + ' Check you downloaded the GPX file, not the web page.', true); }
    };
    reader.onerror = function () { setMsg('setupMsg', 'Could not read that file.', true); };
    reader.readAsText(f);
  });

  /* ---------------- Apps Script (shared walks + link import) ---------------- */
  var API = CFG.appsScriptUrl || '';
  function api(params, body) {
    if (!API) return Promise.reject(new Error('Shared walks are not set up yet (no Apps Script address in config.js).'));
    if (CFG.groupCode) params.code = CFG.groupCode;
    var url = API + '?' + Object.keys(params).map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    var opts = body ? { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) } : {};
    var ctl = window.AbortController ? new AbortController() : null;
    if (ctl) { opts.signal = ctl.signal; setTimeout(function () { ctl.abort(); }, 25000); }
    return fetch(url, opts).then(function (r) { return r.json(); }, function () { throw new Error('No connection. Try again on WiFi.'); })
      .then(function (j) {
        if (!j || !j.ok) throw new Error((j && j.error) || 'The server said no.');
        return j;
      });
  }
  window.WRApi = api;
  var sharedCache = load('wr.shared.v1', { at: 0, walks: [] });
  function refreshShared() {
    if (!API) { $('sharedBlock').hidden = true; return; }
    $('sharedBlock').hidden = false;
    renderShared();
    api({ action: 'list' }).then(function (j) {
      sharedCache = { at: Date.now(), walks: j.walks || [] }; save('wr.shared.v1', sharedCache); renderShared();
    }).catch(function (e) {
      $('sharedWhen').innerHTML = esc(e.message) + ' <button class="linkbtn" type="button" id="btnSharedRetry">Retry</button>';
      $('btnSharedRetry').onclick = refreshShared;
    });
  }
  function renderShared() {
    if (hooks.renderShared) return hook('renderShared', sharedCache);
    var have = {}; walks.forEach(function (w) { if (w.sharedId) have[w.sharedId] = 1; });
    var list = sharedCache.walks.filter(function (s) { return !have[s.id]; });
    var el = $('sharedList');
    $('sharedWhen').textContent = sharedCache.at ? 'Updated ' + new Date(sharedCache.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'Loading…';
    if (!list.length) { el.innerHTML = '<div class="emptylist">' + (sharedCache.walks.length ? 'You have all the shared walks on this phone.' : 'Nothing shared yet. Open a walk and press Share with the group.') + '</div>'; return; }
    el.innerHTML = list.map(function (s) {
      return '<button class="walkcard" type="button" data-shared="' + esc(s.id) + '"><div class="thumb">' + ICON.cloud + '</div><div class="grow">' +
        '<div class="t">' + esc(s.name) + '</div><div class="m">' + (s.metres ? Geo.fmtMiles(s.metres) : '') + '</div>' +
        '<div class="s cloud">' + ICON.down + 'Tap to add to this phone</div></div></button>';
    }).join('');
    el.querySelectorAll('[data-shared]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-shared');
        b.disabled = true; setMsg('setupMsg', 'Adding walk…');
        api({ action: 'get', id: id }).then(function (j) {
          setMsg('setupMsg', ''); importGPX(j.gpx, 'Shared walk', id); renderShared();
        }).catch(function (e) { b.disabled = false; setMsg('setupMsg', e.message, true); });
      });
    });
  }
  $('btnRefreshShared').addEventListener('click', refreshShared);

  $('btnLink').addEventListener('click', function () {
    setMsg('linkMsg', '');
    if (!API) setMsg('linkMsg', 'Importing from a link needs the Apps Script address in config.js. You can still download the file and use Import GPX file.', true);
    openSheet('linkSheet');
  });
  $('btnLinkGo').addEventListener('click', function () {
    var url = $('linkUrl').value.trim();
    if (!/^https?:\/\//i.test(url)) { setMsg('linkMsg', 'That doesn\'t look like a web link.', true); return; }
    var btn = $('btnLinkGo'); btn.disabled = true; setMsg('linkMsg', 'Fetching…');
    api({ action: 'fetch', url: url }).then(function (j) {
      btn.disabled = false; $('linkUrl').value = ''; closeSheet('linkSheet');
      importGPX(j.gpx, 'From ' + url.replace(/^https?:\/\//, '').split('/')[0]);
    }).catch(function (e) { btn.disabled = false; setMsg('linkMsg', e.message, true); });
  });

  /* ---------------- Set up: walk details ---------------- */
  var detailsMap = null, detailsId = null, detailsLine = null;
  function openDetails(id) {
    var w = findWalk(id); if (!w) return;
    detailsId = id; pushLayer();
    $('details').hidden = false; $('details').scrollTop = 0;
    $('dName').textContent = w.name;
    $('dReverse').checked = !!w.reversed;
    renderThreshold(w); renderOffline(w);
    $('btnShare').hidden = !API; $('btnShare').disabled = !!w.sharedId; $('btnShare').textContent = w.sharedId ? 'Shared with the group' : 'Share with the group';
    if (detailsMap) detailsMap.remove();
    detailsMap = L.map('dMap', { zoomControl: false, attributionControl: false, dragging: false, touchZoom: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false, tap: false });
    Tiles.layer().addTo(detailsMap);
    renderDetailsRoute(w);
    hook('details', w, detailsMap);
  }
  function renderDetailsRoute(w) {
    var r = routeOf(w);
    $('dSource').textContent = w.source + ' · ' + r.turns.length + ' turns' + (r.steps.length ? ', ' + r.steps.length + ' written instructions' : '');
    $('dDist').textContent = Geo.fmtMiles(r.length);
    $('dTime').textContent = Geo.fmtDuration(Geo.estimateMinutes(r, settings.paceKmh));
    $('dClimb').textContent = r.hasEle ? r.climb + ' m' : '–';
    $('dSteps').innerHTML = r.turns.map(function (t) { return '<li>' + esc(Geo.describeTurn(t)) + '<span class="d">' + Geo.fmtShort(t.along) + '</span></li>'; }).join('');
    $('dStepsCard').hidden = !r.turns.length;
    if (!detailsMap) return;
    detailsMap.eachLayer(function (l) { if (!(l instanceof L.TileLayer)) detailsMap.removeLayer(l); });
    var g = walkGeometry(w, !!w.reversed);
    detailsLine = L.polyline(g.points.map(function (p) { return [p[0], p[1]]; }), { color: '#2F6B47', weight: 5 }).addTo(detailsMap);
    L.circleMarker([g.points[0][0], g.points[0][1]], { radius: 7, color: '#2F6B47', weight: 4, fillColor: '#fff', fillOpacity: 1 }).addTo(detailsMap);
    // direction arrows along the line
    for (var a = r.length / 6; a < r.length; a += r.length / 6) {
      var p = Geo.pointAt(r, a), b = Geo.bearingAt(r, a);
      L.marker(p, { interactive: false, icon: L.divIcon({ className: '', iconSize: [16, 16], html: '<svg viewBox="0 0 24 24" style="width:16px;height:16px;transform:rotate(' + b + 'deg);color:#fff"><path d="M12 4l7 14-7-4-7 4z" class="fillme" stroke="#1F4A31" stroke-width="1.5"/></svg>' }) }).addTo(detailsMap);
    }
    setTimeout(function () { if (detailsMap) { detailsMap.invalidateSize(); detailsMap.fitBounds(detailsLine.getBounds(), { padding: [16, 16] }); } }, 0);
  }
  function closeDetails() {
    hook('detailsClosed');
    $('details').hidden = true;
    if (detailsMap) { detailsMap.remove(); detailsMap = null; }
    detailsId = null; renderList();
  }
  $('detailsBack').addEventListener('click', closeDetails);
  $('dReverse').addEventListener('change', function () {
    var w = findWalk(detailsId); if (!w) return;
    w.reversed = $('dReverse').checked; saveWalks(); renderDetailsRoute(w); hook('details', w, detailsMap);
  });
  function renderThreshold(w) {
    document.querySelectorAll('#dThreshold button').forEach(function (b) { b.setAttribute('aria-checked', String(+b.getAttribute('data-m') === w.threshold)); });
  }
  document.querySelectorAll('#dThreshold button').forEach(function (b) {
    b.addEventListener('click', function () { var w = findWalk(detailsId); if (!w) return; w.threshold = +b.getAttribute('data-m'); saveWalks(); renderThreshold(w); });
  });

  var downloading = null;
  function renderOffline(w) {
    var o = w.offline || { done: 0, total: 0 };
    var pct = o.total ? Math.floor(o.done / o.total * 100) : 0;
    $('dOffBar').style.width = pct + '%';
    $('dOffPct').textContent = o.total ? pct + '%' : '';
    var btn = $('btnOffline');
    if (!Tiles.offlineCapable) {
      $('dOffText').textContent = Tiles.hasKey ? 'This browser can\'t save maps. Open the app from its home-screen icon.' :
        'Saving maps needs the free Ordnance Survey key in config.js. Until then the map only shows where there is signal.';
      btn.disabled = true; return;
    }
    btn.disabled = !!downloading;
    if (downloading && downloading.id === w.id) { btn.textContent = 'Saving… (keep the app open)'; $('dOffText').textContent = (o.done || 0) + ' of ' + o.total + ' map squares saved.'; return; }
    if (o.total && o.done >= o.total) {
      $('dOffText').textContent = 'Saved ' + Math.max(1, Math.round((o.bytes || 0) / 1048576)) + ' MB of map, ' + Tiles.settings.bufferMetres + ' m either side of the route.';
      btn.textContent = 'Save again';
    } else {
      $('dOffText').textContent = o.total ? 'Partly saved' + (o.failed ? ' (' + o.failed + ' squares failed)' : '') + '. Press to finish on WiFi.' : 'Saves the map ' + Tiles.settings.bufferMetres + ' m either side of the route so it works with no signal. Do this on WiFi.';
      btn.textContent = o.total ? 'Finish saving map' : 'Save map for offline';
    }
  }
  function saveOffline(w) {
    if (downloading) return Promise.resolve();
    downloading = { id: w.id };
    w.offline = { total: Tiles.tilesFor(w.points).length, done: 0, bytes: 0, failed: 0 };
    if (detailsId === w.id) renderOffline(w);
    return Tiles.download(w.points, function (st) {
      w.offline = { total: st.total, done: st.done, bytes: st.bytes, failed: st.failed };
      if (detailsId === w.id) renderOffline(w);
    }).then(function (st) {
      downloading = null;
      w.offline = { total: st.total, done: st.done, bytes: st.bytes, failed: st.failed, at: Date.now() };
      saveWalks();
      if (detailsId === w.id) renderOffline(w);
      if (st.failed) toast(st.failed + ' map squares didn\'t save. Check the WiFi and try again.');
      renderStorage();
    }).catch(function (e) {
      downloading = null; if (detailsId === w.id) { renderOffline(w); $('dOffText').textContent = e.message === 'key' ? 'The Ordnance Survey key was refused. Check it in config.js.' : e.message; }
    });
  }
  $('btnOffline').addEventListener('click', function () { var w = findWalk(detailsId); if (w) saveOffline(w); });

  $('btnShare').addEventListener('click', function () {
    var w = findWalk(detailsId); if (!w) return;
    var btn = $('btnShare'); btn.disabled = true; btn.textContent = 'Sharing…';
    api({ action: 'save' }, { name: w.name, gpx: toGPX(w), metres: Math.round(routeOf(w, false).length) }).then(function (j) {
      w.sharedId = j.id; saveWalks(); btn.textContent = 'Shared with the group';
    }).catch(function (e) { btn.disabled = false; btn.textContent = 'Share with the group'; toast(e.message); });
  });

  $('btnDelete').addEventListener('click', function () {
    var w = findWalk(detailsId); if (!w) return;
    confirmSheet('Delete "' + w.name + '"?', 'It will be removed from this phone, with its saved map. Shared walks stay shared.', 'Delete walk', function () {
      if (session && session.walkId === w.id) endWalk(true);
      var idx = walks.indexOf(w);
      walks.splice(idx, 1); forgetRoute(w.id); saveWalks();
      closeDetails();
      toast('Walk deleted', 'Undo', {
        run: function () { walks.splice(Math.min(idx, walks.length), 0, w); saveWalks(); renderList(); },
        onExpire: function () { Tiles.removeUnused(w.points, walks).then(renderStorage); }
      }, 8000);
    });
  });

  $('btnStart').addEventListener('click', function () {
    var w = findWalk(detailsId); if (!w) return;
    // This tap lets iPhone play sounds, speak and read the compass later.
    Alerts.unlock(); Compass.start();
    preWalkCheck(w);
  });

  /* ---------------- pre-walk check ---------------- */
  function checkRow(id, state, title, detail, fix) {
    var el = $('chk-' + id);
    if (!el) { el = document.createElement('li'); el.id = 'chk-' + id; $('checkList').appendChild(el); }
    el.className = state;
    el.innerHTML = '<span class="ci">' + (state === 'ok' ? ICON.tick : state === 'warn' ? '!' : '…') + '</span><div><div class="t">' + esc(title) + '</div><div class="d">' + esc(detail || '') + '</div></div>' +
      (fix ? '<button class="btn fix" type="button">' + esc(fix.label) + '</button>' : '');
    if (fix) el.querySelector('.fix').onclick = fix.run;
    updateCheckButton();
  }
  function updateCheckButton() {
    var warn = $('checkList').querySelector('.warn');
    $('btnCheckGo').textContent = warn ? 'Start anyway' : 'Start walk';
  }
  function preWalkCheck(w) {
    var r = routeOf(w);
    $('checkList').innerHTML = '';
    openSheet('checkSheet');
    $('btnCheckGo').onclick = function () { closeSheet('checkSheet'); startWalk(w.id, false); };
    $('btnCheckCancel').onclick = function () { closeSheet('checkSheet'); };

    // 1. Map really on the phone
    if (!Tiles.offlineCapable) checkRow('map', 'warn', 'Map only works with signal', Tiles.hasKey ? 'Open the app from its home-screen icon to save maps.' : 'Add the free Ordnance Survey key to save maps. The route line still works with no signal.');
    else {
      checkRow('map', 'wait', 'Checking the saved map…');
      Tiles.verify(w.points).then(function (v) {
        var pct = v.total ? v.have / v.total : 0;
        if (pct >= 0.98) checkRow('map', 'ok', 'Map saved for offline', 'All ' + v.total + ' map squares are on this phone.');
        else checkRow('map', 'warn', pct ? 'Map only ' + Math.floor(pct * 100) + '% saved' : 'Map not saved for offline', 'Without it the map is blank where there\'s no signal. The route line and warnings still work.',
          { label: 'Save now', run: function () { checkRow('map', 'wait', 'Saving the map…', 'Keep the app open on WiFi.'); saveOffline(w).then(function () { Tiles.verify(w.points).then(function (v2) { checkRow('map', v2.have >= v2.total * 0.98 ? 'ok' : 'warn', v2.have >= v2.total * 0.98 ? 'Map saved for offline' : 'Map partly saved', v2.have + ' of ' + v2.total + ' map squares.'); }); }); } });
      });
    }
    // 2. GPS
    checkRow('gps', 'wait', 'Finding you…', 'Checking GPS.');
    getPosition().then(function (p) {
      var d = Geo.nearest(r, [p.lat, p.lon]).dist, toStart = Geo.haversine([p.lat, p.lon], r.points[0]);
      var where = toStart < 150 ? 'You\'re at the start.' : d < 150 ? 'You\'re on the route, ' + Geo.fmtShort(toStart) + ' from the start.' : 'You\'re ' + Geo.fmtShort(toStart) + ' from the start. That\'s fine if you\'re not there yet.';
      checkRow('gps', p.accuracy <= 50 ? 'ok' : 'warn', p.accuracy <= 50 ? 'GPS working, accurate to ' + Math.round(p.accuracy) + ' m' : 'GPS is weak (' + Math.round(p.accuracy) + ' m)', p.accuracy <= 50 ? where : 'It usually improves outdoors with open sky. ' + where);
    }).catch(function (e) {
      checkRow('gps', 'warn', e.code === 1 ? 'Location is not allowed' : 'No GPS fix yet', e.code === 1 ? (IS_IOS ? 'Settings → Privacy → Location Services → Safari Websites → While Using.' : 'Allow location for this app in the phone\'s settings.') : 'Try again outside.',
        { label: 'Try again', run: function () { closeSheet('checkSheet'); preWalkCheck(w); } });
    });
    // 3. Alerts
    var how = [];
    if (settings.sound) how.push('sound'); if (settings.speech && Alerts.canSpeak()) how.push('voice'); if (settings.vibrate && Alerts.canVibrate()) how.push('vibration');
    var alertsDetail = how.length ? 'Warnings by ' + how.join(', ') + '.' + (IS_IOS && !Native.isNative ? ' iPhone can\'t vibrate from a web app, so keep the volume up and the ring switch on.' : '') : 'All alerts are switched off in the Guide tab.';
    checkRow('alerts', how.length ? 'ok' : 'warn', how.length ? 'Alerts on' : 'Alerts are off', alertsDetail, { label: 'Test', run: testAlerts });
    // 4. Battery
    if (navigator.getBattery) navigator.getBattery().then(function (b) {
      var mins = Geo.estimateMinutes(r, settings.paceKmh), lvl = Math.round(b.level * 100);
      var need = Math.min(95, Math.round(mins / 60 * 18 + 10)); // roughly 18% an hour with screen and GPS on
      if (b.charging || lvl >= need) checkRow('battery', 'ok', 'Battery ' + lvl + '%', 'Enough for about ' + Geo.fmtDuration(mins) + ' of walking with the screen on.');
      else checkRow('battery', 'warn', 'Battery ' + lvl + '%', 'The walk takes about ' + Geo.fmtDuration(mins) + '. Use the dark map (moon button), turn the brightness down or take a power bank.');
    }).catch(function () {});
    // 5. Daylight
    var mins = Geo.estimateMinutes(r, settings.paceKmh), sun = Geo.sunTimes(new Date(), r.points[0][0], r.points[0][1]);
    if (sun) {
      var finish = new Date(Date.now() + mins * 60000);
      if (finish > sun.sunset) checkRow('sun', 'warn', 'You\'d finish after dark', 'Starting now at your usual pace you\'d finish about ' + Geo.fmtClock(finish) + '. Sunset is ' + Geo.fmtClock(sun.sunset) + '. Take a torch.');
      else checkRow('sun', 'ok', 'Back before dark', 'Finish about ' + Geo.fmtClock(finish) + ', sunset ' + Geo.fmtClock(sun.sunset) + '.');
    }
  }
  function getPosition() {
    if (Native.getPosition) return Native.getPosition();
    return new Promise(function (resolve, reject) {
      if (!navigator.geolocation) return reject({ code: 2 });
      navigator.geolocation.getCurrentPosition(function (p) { resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }); }, reject, { enableHighAccuracy: true, timeout: 20000, maximumAge: 10000 });
    });
  }
  function testAlerts() {
    Alerts.unlock();
    var was = settings.notify;
    Alerts.alert('turn', { say: 'In 50 metres, turn left. Cross the stile.' });
    setTimeout(function () { Alerts.alert('off', { say: 'You\'ve left the route. It\'s 40 metres to your right.', title: was ? 'Off route (test)' : null, body: 'Route is 40 m right' }); }, 3500);
    setTimeout(function () { Alerts.alert('back', { say: 'Back on the route.' }); }, 9000);
  }

  /* ---------------- Walk ---------------- */
  var session = load(KEY_SESSION, null);
  if (session && !findWalk(session.walkId)) session = null;
  if (session && session.practice) { session = null; save(KEY_SESSION, null); } // practice never resumes after a restart
  var walkMap = null, layers = {}, tracker = null, follow = true, wakeLock = null, sim = null, lastInfo = null, lastFix = null, gpsWatch = null;
  var announced = {}, lastOffAlert = 0, weakSince = null, lastRenderAt = 0, lastRenderPos = null, lastHeading = null;

  function startWalk(id, practice) {
    stopTracking();
    var w = findWalk(id);
    session = { walkId: id, startedAt: Date.now(), along: null, mutedUntil: 0, practice: !!practice, reversed: !!(w && w.reversed), walked: 0, moving: 0, wrongTurns: 0, track: [] };
    save(KEY_SESSION, session);
    announced = {};
    if (walkMap) { walkMap.remove(); walkMap = null; }
    Alerts.unlock(); Compass.start();
    showTab('walk', { force: true });
  }
  function endWalk(silent) {
    var s = session, w = s && findWalk(s.walkId), r = s && w ? routeOf(w, s.reversed) : null, last = lastInfo;
    hook('ending', s);
    stopTracking();
    session = null; save(KEY_SESSION, null);
    if (walkMap) { walkMap.remove(); walkMap = null; }
    Native.watchStatus && Native.watchStatus({ state: 'idle' });
    updateDot();
    if (s && !s.practice) learnPace(s);
    if (!silent) { showTab('setup'); hook('ended', s, w, r, last); }
  }
  function learnPace(s) {
    // Learn the walker's own pace from walks of 20 minutes' walking or more.
    if (!s.moving || s.moving < 1200 || !s.walked) return;
    var kmh = (s.walked / 1000) / (s.moving / 3600);
    if (kmh < 2 || kmh > 7) return;
    settings.paceKmh = Math.round((settings.paceKmh * 0.6 + kmh * 0.4) * 10) / 10; saveSettings();
  }

  function currentRoute() { var w = session && findWalk(session.walkId); return w ? routeOf(w, session.reversed) : null; }

  function enterWalkTab() {
    var w = session && findWalk(session.walkId);
    $('walkEmpty').hidden = !!w; $('walkLive').hidden = !w;
    if (!w) return;
    var r = currentRoute();
    if (!walkMap) buildWalkMap(w, r);
    setTimeout(function () { walkMap.invalidateSize(); setSheet(settings.sheet || 'half'); }, 0);
    if (!tracker || tracker.route !== r) tracker = new Geo.Tracker(r, { threshold: w.threshold || 30, offSeconds: 20, along: session.along });
    renderTurnList();
    startTracking();
    requestWakeLock();
    updateSoundButton(); updateDimButton();
  }

  function buildWalkMap(w, r) {
    walkMap = L.map('walkMap', { zoomControl: false, attributionControl: true, tap: false, zoomSnap: 0.5 });
    walkMap.attributionControl.setPrefix(false);
    Tiles.layer().addTo(walkMap);
    var latlngs = r.points.map(function (p) { return [p[0], p[1]]; });
    layers.todo = L.polyline(latlngs, { color: '#3E9A63', weight: 7, opacity: .95 }).addTo(walkMap);
    layers.done = L.polyline([], { color: '#1F4A31', weight: 7 }).addTo(walkMap);
    layers.turns = L.layerGroup().addTo(walkMap);
    r.turns.forEach(function (t, i) {
      L.marker([t.lat, t.lon], { icon: L.divIcon({ className: '', iconSize: [22, 22], html: '<div class="turn-marker">' + (i + 1) + '</div>' }), keyboard: false })
        .bindTooltip(esc(Geo.describeTurn(t)), { direction: 'top' }).addTo(layers.turns);
    });
    L.circleMarker(latlngs[0], { radius: 8, color: '#1F4A31', weight: 4, fillColor: '#fff', fillOpacity: 1 }).bindTooltip('Start').addTo(walkMap);
    layers.backLine = L.polyline([], { color: '#B24E19', weight: 3, dashArray: '5 6' }).addTo(walkMap);
    layers.backPt = L.circleMarker([0, 0], { radius: 7, color: '#B24E19', weight: 3, fillColor: '#fff', fillOpacity: 1 });
    layers.acc = L.circle([0, 0], { radius: 1, color: '#2D6FD6', weight: 0, fillOpacity: .15, interactive: false });
    layers.me = L.marker([0, 0], { interactive: false, keyboard: false, zIndexOffset: 1000, icon: L.divIcon({ className: '', iconSize: [44, 44], iconAnchor: [22, 22],
      html: '<div class="me-marker"><svg class="cone" viewBox="0 0 44 44" aria-hidden="true" style="display:none"><path d="M22 22L14 2a22 22 0 0 1 16 0z" fill="#2D6FD6" fill-opacity=".35" stroke="none"/></svg><div class="dotc"></div></div>' }) });
    walkMap.fitBounds(layers.todo.getBounds(), { padding: [30, 30] });
    walkMap.on('dragstart', function () { setFollow(false); });
    setFollow(true);
    walkMap.getContainer().classList.toggle('dim', !!settings.dim);
    hook('map', walkMap, r, w);
  }
  function setFollow(on) { follow = on; $('recentre').classList.toggle('following', on); $('recentre').setAttribute('aria-label', on ? 'Following you' : 'Follow me'); }
  $('zoomIn').addEventListener('click', function () { walkMap && walkMap.zoomIn(); });
  $('zoomOut').addEventListener('click', function () { walkMap && walkMap.zoomOut(); });
  $('recentre').addEventListener('click', function () {
    setFollow(true); followZoomSet = false;
    if (lastInfo && walkMap) render(lastInfo, true);
  });
  $('showAll').addEventListener('click', function () {
    if (!walkMap) return; setFollow(false);
    walkMap.fitBounds(layers.todo.getBounds(), { paddingTopLeft: [70, 110], paddingBottomRight: [70, sheetHeight() + 20] });
  });
  $('btnWayBack').addEventListener('click', function () {
    if (!walkMap || !lastInfo || !lastFix) return; setFollow(false);
    walkMap.fitBounds(L.latLngBounds([[lastFix.lat, lastFix.lon], lastInfo.point]).pad(0.6), { paddingTopLeft: [20, 110], paddingBottomRight: [70, sheetHeight() + 20], maxZoom: 18 });
  });
  $('btnMute').addEventListener('click', function () {
    if (!session) return;
    session.mutedUntil = session.mutedUntil > Date.now() ? 0 : Date.now() + 10 * 60 * 1000;
    save(KEY_SESSION, session);
    if (lastInfo) render(lastInfo, true);
  });
  $('btnReverse').addEventListener('click', function () {
    if (!session) return;
    var r = currentRoute(), progress = lastInfo ? lastInfo.along : 0;
    session.reversed = !session.reversed;
    var w = findWalk(session.walkId); w.reversed = session.reversed; saveWalks();
    var nr = currentRoute();
    session.along = Math.max(0, r.length - progress); save(KEY_SESSION, session);
    tracker = new Geo.Tracker(nr, { threshold: w.threshold || 30, offSeconds: 20, along: session.along });
    announced = {};
    if (walkMap) { walkMap.remove(); walkMap = null; }
    buildWalkMap(w, nr); renderTurnList();
    setTimeout(function () { walkMap.invalidateSize(); }, 0);
    Alerts.alert('back', { say: 'OK. Following the route this way round.' });
    if (lastFix) handleFix(lastFix);
  });
  $('btnEnd').addEventListener('click', function () {
    confirmSheet('End this walk?', 'Tracking stops and the warnings switch off.', 'End walk', function () { endWalk(); });
  });
  $('btnTurns').addEventListener('click', function () { setSheet('full'); });
  $('btnSound').addEventListener('click', function () {
    var on = !(settings.speech || settings.sound);
    settings.speech = on; settings.sound = on; saveSettings(); updateSoundButton();
    toast(on ? 'Voice and sounds on' : 'Voice and sounds off. Vibration stays on.');
  });
  function updateSoundButton() {
    var on = settings.speech || settings.sound;
    $('btnSound').setAttribute('aria-pressed', String(on)); $('btnSound').setAttribute('aria-label', on ? 'Voice and sounds on' : 'Voice and sounds off');
    $('soundIcon').innerHTML = on ? ICON.soundOn : ICON.soundOff;
  }
  $('btnDim').addEventListener('click', function () { settings.dim = !settings.dim; saveSettings(); updateDimButton(); });
  function updateDimButton() {
    $('btnDim').setAttribute('aria-pressed', String(!!settings.dim));
    if (walkMap) walkMap.getContainer().classList.toggle('dim', !!settings.dim);
  }

  /* ---- three-height panel: peek / half / full ---- */
  function setSheet(size) {
    var s = $('walkSheet'); s.setAttribute('data-size', size); settings.sheet = size === 'full' ? 'half' : size; save(KEY_SETTINGS, settings);
    $('sheetGrab').setAttribute('aria-label', size === 'peek' ? 'Show more' : size === 'half' ? 'Show the turns ahead' : 'Show less');
    requestAnimationFrame(function () { applySheetSpace(); });
  }
  function sheetHeight() { return $('walkSheet').offsetHeight || 200; }
  function applySheetSpace() { $('walkMap').style.setProperty('--sheet-h', sheetHeight() + 'px'); }
  (function () {
    var g = $('sheetGrab'), startY = null, moved = false, sizes = ['peek', 'half', 'full'];
    g.addEventListener('click', function () { if (moved) return; var cur = $('walkSheet').getAttribute('data-size'); setSheet(sizes[(sizes.indexOf(cur) + 1) % 3]); });
    g.addEventListener('pointerdown', function (e) { startY = e.clientY; moved = false; g.setPointerCapture && g.setPointerCapture(e.pointerId); });
    g.addEventListener('pointermove', function (e) { if (startY == null) return; var dy = e.clientY - startY; if (Math.abs(dy) > 8) { moved = true; $('walkSheet').style.transform = 'translateY(' + Math.max(-40, dy) + 'px)'; } });
    var end = function (e) {
      if (startY == null) return; var dy = e.clientY - startY; startY = null; $('walkSheet').style.transform = '';
      if (!moved) return;
      var i = sizes.indexOf($('walkSheet').getAttribute('data-size'));
      if (dy < -30) setSheet(sizes[Math.min(2, i + 1)]); else if (dy > 30) setSheet(sizes[Math.max(0, i - 1)]);
      setTimeout(function () { moved = false; }, 50);
    };
    g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  })();

  function renderTurnList() {
    var r = currentRoute(); if (!r) return;
    var from = lastInfo ? lastInfo.progress : 0;
    var items = r.turns.filter(function (t) { return t.along > from; }).slice(0, 25);
    $('turnList').innerHTML = items.length ? items.map(function (t) {
      return '<li><span class="d">' + Geo.fmtShort(t.along - from) + '</span><span>' + esc(Geo.describeTurn(t)) + '</span></li>';
    }).join('') : '<li><span>No more turns. Follow the line to the finish.</span></li>';
  }

  /* ---- GPS ---- */
  function startTracking() {
    if (gpsWatch || sim) return;
    if (session.practice) { startPractice(); return; }
    var onErr = function (err) {
      if (err && err.code === 1) banner('weak', ICON.gps, 'Location is off', IS_IOS ? 'Settings → Privacy → Location Services → allow this app.' : 'Allow location for this app in the phone\'s settings.');
      else banner('weak', ICON.gps, 'Finding you…', 'Waiting for GPS. Open sky helps.');
    };
    if (Native.startGPS) { gpsWatch = Native.startGPS(handleFix, onErr); return; }
    if (!('geolocation' in navigator)) { banner('weak', ICON.gps, 'No GPS', 'This phone or browser can\'t share its location.'); return; }
    var id = navigator.geolocation.watchPosition(function (pos) {
      var c = pos.coords;
      handleFix({ lat: c.latitude, lon: c.longitude, accuracy: c.accuracy, speed: c.speed, heading: c.heading, time: pos.timestamp || Date.now() });
    }, onErr, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
    gpsWatch = { stop: function () { navigator.geolocation.clearWatch(id); } };
  }
  function stopTracking() {
    if (gpsWatch) { gpsWatch.stop(); gpsWatch = null; }
    if (sim) { clearInterval(sim.timer); sim = null; }
    tracker = null; lastFix = null; lastInfo = null;
    releaseWakeLock();
  }
  var hiddenAt = null;
  document.addEventListener('visibilitychange', function () {
    if (!session) return;
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (currentTab === 'walk') requestWakeLock();
    if (hiddenAt && Date.now() - hiddenAt > 30000 && !Native.isNative) toast('Checking paused while the screen was off. Back on now.');
    hiddenAt = null;
  });

  function handleFix(fix) {
    if (!tracker || !session) return;
    var prevFix = lastFix;
    lastFix = fix;
    var info = tracker.update(fix);
    lastInfo = info;
    // Moving time and distance, for the summary and to learn your pace.
    if (prevFix && !info.weak) {
      var dt = (fix.time - prevFix.time) / 1000, dd = Geo.haversine([prevFix.lat, prevFix.lon], [fix.lat, fix.lon]);
      if (dt > 0 && dt < 120 && dd / dt > 0.4 && dd / dt < 3) { session.moving += dt; session.walked += dd; }
    }
    if (!info.weak && (!session.track.length || Geo.haversine(session.track[session.track.length - 1], [fix.lat, fix.lon]) >= 15)) {
      session.track.push([+fix.lat.toFixed(6), +fix.lon.toFixed(6), Math.round(fix.time / 1000)]);
    }
    if (info.course != null) Compass.setCourse(info.course, fix.speed != null ? fix.speed : 1);
    session.along = tracker.along;
    save(KEY_SESSION, session);
    render(info);
    announce(info);
    hook('fix', info, fix);
  }

  function banner(cls, icon, title, sub, arrowDeg) {
    var b = $('banner'); b.className = 'banner ' + cls;
    $('bannerIcon').innerHTML = icon; $('bannerTitle').textContent = title; $('bannerSub').textContent = sub;
    var a = $('bannerArrow');
    if (arrowDeg == null) a.hidden = true; else { a.hidden = false; a.querySelector('svg').style.transform = 'rotate(' + Math.round(arrowDeg) + 'deg)'; }
  }
  function backDirection(info) {
    var h = Compass.heading(), rel = Geo.relative(info.back.bearing, h);
    return { rel: rel, words: rel ? rel.say : 'to the ' + info.back.dir, short: rel ? rel.word : info.back.dir, arrow: h != null ? Geo.angleDiff(h, info.back.bearing) : info.back.bearing };
  }

  var followZoomSet = false;
  function render(info, force) {
    var r = tracker.route;
    var muted = session.mutedUntil > Date.now();
    var off = info.state === 'off';
    var now = Date.now();
    var nt = Geo.nextTurn(r, info.progress);

    if (info.finished) banner('done', ICON.flag, 'Walk complete', Geo.fmtMiles(r.length) + ' · well done');
    else if (off && muted) banner('muted', ICON.mute, 'Warnings muted', Math.ceil((session.mutedUntil - now) / 60000) + ' min left · ' + Geo.fmtShort(info.dist) + ' from the route');
    else if (off && info.reason === 'reverse') banner('off', ICON.reverse, 'Wrong way round', 'You\'re walking the route backwards');
    else if (off) { var bd = backDirection(info); banner('off', ICON.warn, 'Off route', 'Route is ' + Geo.fmtShort(info.dist) + ' ' + bd.short, bd.arrow); }
    else if (info.state === 'on' && nt && nt.inM <= 60 && nt.turn.side) banner('turn', turnIcon(nt.turn), cap(nt.turn.word) + ' in ' + Geo.fmtShort(nt.inM), nt.turn.text || 'On route');
    else if (info.state === 'on') banner('on', ICON.tickCircle, 'On route', info.weak ? 'Weak GPS · holding last check' : 'GPS accurate to ' + Math.round(info.accuracy || 0) + ' m');
    else if (info.state === 'checking') banner('checking', ICON.gps, 'Checking…', Geo.fmtShort(info.dist) + ' from the route');
    else banner('weak', ICON.gps, 'Weak GPS', 'Accurate to ' + Math.round(info.accuracy || 0) + ' m · waiting for a better fix');

    // Step panel
    $('offActions').hidden = !off;
    $('walkSheet').classList.toggle('is-off', off);
    $('btnReverse').hidden = !(off && info.reason === 'reverse');
    $('btnMute').textContent = muted ? 'Turn warnings back on' : 'I\'m taking a detour · mute 10 min';
    $('stepIcon').className = 'step-icon' + (off ? ' off' : '');
    $('stepWhen').className = 'step-when' + (off ? ' off' : '');
    if (off && info.reason === 'reverse') {
      $('stepIcon').innerHTML = ICON.reverse; $('stepWhen').textContent = 'Wrong direction'; $('stepText').textContent = 'Turn around, or walk the route this way round instead.';
    } else if (off) {
      $('stepIcon').innerHTML = ICON.back; $('stepWhen').textContent = 'You left the route';
      $('stepText').textContent = 'The route is ' + Geo.fmtShort(info.dist) + ' ' + backDirection(info).words + '.';
    } else if (info.finished) {
      $('stepIcon').innerHTML = ICON.flag; $('stepWhen').textContent = 'Finished'; $('stepText').textContent = 'You\'re at the end of the route.';
    } else if (nt) {
      $('stepIcon').innerHTML = turnIcon(nt.turn); $('stepWhen').textContent = 'In ' + Geo.fmtShort(nt.inM); $('stepText').textContent = Geo.describeTurn(nt.turn);
    } else {
      $('stepIcon').innerHTML = ICON.straight; $('stepWhen').textContent = 'Next'; $('stepText').textContent = 'Follow the line to the finish';
    }

    // Progress
    var done = Math.min(info.progress, r.length), left = Math.max(0, r.length - done);
    $('progBar').style.width = (done / r.length * 100).toFixed(1) + '%';
    $('walked').textContent = Geo.fmtMiles(done);
    $('toGo').textContent = Geo.fmtMiles(left);
    $('eta').textContent = left > 50 ? ' · ' + Geo.fmtDuration(Geo.estimateMinutes(r, settings.paceKmh, done)) : '';

    // Map: only redraw when we've moved, the state changed, or 5 s passed (saves battery)
    var ll = [lastFix.lat, lastFix.lon];
    var movedEnough = !lastRenderPos || Geo.haversine(lastRenderPos, ll) > 3;
    if (!(force || info.changed || movedEnough || now - lastRenderAt > 5000)) return;
    lastRenderAt = now; lastRenderPos = ll;
    if (!walkMap.hasLayer(layers.me)) { layers.acc.addTo(walkMap); layers.me.addTo(walkMap); }
    layers.me.setLatLng(ll); layers.acc.setLatLng(ll).setRadius(Math.min(lastFix.accuracy || 10, 200));
    updateCone();
    layers.done.setLatLngs(walkedPart(r, done));
    layers.backLine.setLatLngs(off && info.reason !== 'reverse' ? [ll, info.point] : []);
    if (off && info.reason !== 'reverse') { if (!walkMap.hasLayer(layers.backPt)) layers.backPt.addTo(walkMap); layers.backPt.setLatLng(info.point); }
    else if (walkMap.hasLayer(layers.backPt)) walkMap.removeLayer(layers.backPt);
    if (follow) {
      // Zoom in once when following starts; after that keep whatever zoom the walker chose.
      var z = walkMap.getZoom();
      if (!followZoomSet) { z = Math.max(z, 16); followZoomSet = true; }
      walkMap.setView(walkMap.unproject(walkMap.project(ll, z).add(visibleOffset()), z), z, { animate: true });
    }
    applySheetSpace();
    updateDot(off);
    if (info.changed) renderTurnList();
    Native.watchStatus && Native.watchStatus(watchPayload(info, nt));
    hook('render', info);
  }
  /** How far the middle of the uncovered map is from the middle of the map box (banner on top, panel below or at the side). */
  function visibleOffset() {
    var box = $('walkMap').getBoundingClientRect(), sh = $('walkSheet').getBoundingClientRect(), bn = $('banner').getBoundingClientRect();
    var top = Math.max(box.top, bn.bottom), left = box.left, right = box.right, bottom = box.bottom;
    if (sh.width < box.width * 0.7) right = Math.min(right, sh.left); else bottom = Math.min(bottom, sh.top);
    return [(box.left + box.right) / 2 - (left + right) / 2, (box.top + box.bottom) / 2 - (top + bottom) / 2];
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function updateCone() {
    var h = Compass.heading(), el = layers.me && layers.me.getElement && layers.me.getElement();
    if (!el) return;
    var cone = el.querySelector('.cone');
    if (h == null) { cone.style.display = 'none'; return; }
    cone.style.display = ''; cone.style.transform = 'rotate(' + Math.round(h) + 'deg)';
  }
  Compass.on(function () {
    updateCone();
    if (lastInfo && lastInfo.state === 'off' && lastInfo.reason !== 'reverse' && !(session && session.mutedUntil > Date.now())) {
      var bd = backDirection(lastInfo); $('bannerArrow').hidden = false; $('bannerArrow').querySelector('svg').style.transform = 'rotate(' + Math.round(bd.arrow) + 'deg)';
    }
  });
  function walkedPart(r, along) {
    var out = [];
    for (var i = 0; i < r.points.length; i++) {
      if (r.cum[i] > along) {
        var a = r.points[i - 1], b = r.points[i], t = (along - r.cum[i - 1]) / ((r.cum[i] - r.cum[i - 1]) || 1);
        if (a) out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
        break;
      }
      out.push([r.points[i][0], r.points[i][1]]);
    }
    return out;
  }
  function updateDot(off) { var d = $('walkDot'); d.hidden = !session; d.classList.toggle('off', !!off); }
  function watchPayload(info, nt) {
    var state = info.finished ? 'done' : info.state === 'off' ? 'off' : (nt && nt.inM <= 60 && nt.turn.side && info.state === 'on') ? 'turn' : info.state === 'on' ? 'on' : 'wait';
    var text = state === 'off' ? (info.reason === 'reverse' ? 'Wrong way round' : 'Back ' + Geo.fmtShort(info.dist) + ' ' + backDirection(info).short)
      : state === 'turn' ? cap(nt.turn.word) + ' in ' + Geo.fmtShort(nt.inM) : state === 'done' ? 'Walk complete' : state === 'on' ? Geo.fmtMiles(Math.max(0, tracker.route.length - info.progress)) + ' to go' : 'Finding GPS';
    return { state: state, text: text, dist: Math.round(info.dist), muted: session.mutedUntil > Date.now() };
  }

  /* ---- spoken and sounded alerts ---- */
  function say(text) { $('announce').textContent = text; }
  function announce(info) {
    var r = tracker.route, now = Date.now(), muted = session.mutedUntil > now;
    if (info.weak) { if (weakSince == null) weakSince = now; } else weakSince = null;

    if (info.finished && info.changed) {
      Alerts.alert('done', { say: 'Walk complete. Well done!', title: 'Walk complete', body: Geo.fmtMiles(r.length) + ' · well done' }); say('Walk complete');
      return;
    }
    if (info.state === 'off') {
      if (info.changed) session.wrongTurns++;
      if (muted) return;
      var first = info.changed, repeat = now - lastOffAlert > 60000;
      if (!first && !repeat) return;
      lastOffAlert = now;
      var words, body;
      if (info.reason === 'reverse') { words = first ? 'You\'re walking the route the wrong way round. Turn around.' : 'Still walking the wrong way round.'; body = 'Turn around'; }
      else { var bd = backDirection(info); words = (first ? 'You\'ve left the route. ' : 'Still off route. ') + 'It\'s ' + Geo.sayShort(info.dist) + ' ' + bd.words + '.'; body = 'Route is ' + Geo.fmtShort(info.dist) + ' ' + bd.short; }
      Alerts.alert('off', { say: words, title: info.reason === 'reverse' ? 'Wrong way round' : 'Off route', body: body }); say(words);
      return;
    }
    if (info.state === 'on' && info.changed && lastOffAlert) {
      lastOffAlert = 0;
      Alerts.alert('back', { say: 'Back on the route.', title: 'Back on route', body: 'You\'re on the path again.' }); say('Back on the route');
    }
    if (info.state !== 'on' || info.weak) return;
    // Turn coming up: tell them 40–70 m before; tick once they've taken it.
    var nt = Geo.nextTurn(r, info.progress);
    if (nt) {
      var key = 't' + nt.index, a = announced[key] || (announced[key] = {});
      if (!a.prep && nt.inM <= 70) {
        a.prep = true;
        var dist = nt.inM < 25 ? 'Now, ' : 'In ' + Geo.sayShort(Math.round(nt.inM / 10) * 10) + ', ';
        var words = dist + Geo.describeTurn(nt.turn).replace(/^./, function (c) { return c.toLowerCase(); });
        Alerts.alert(nt.turn.side ? 'turn' : 'ok', { say: words, title: nt.turn.side ? cap(nt.turn.word) + ' ahead' : null, body: Geo.describeTurn(nt.turn) }); say(words);
      }
    }
    if (settings.confirm) {
      (r.turns || []).forEach(function (t, i) {
        var a = announced['t' + i];
        if (a && a.prep && !a.ok && t.side && info.progress > t.along + 35 && info.progress < t.along + 120) { a.ok = true; Alerts.alert('ok', {}); }
      });
    }
  }

  /* ---- keep the screen on during a walk ---- */
  function requestWakeLock() {
    if (Native.isNative || !('wakeLock' in navigator) || wakeLock || document.visibilityState !== 'visible') return;
    navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; l.addEventListener('release', function () { wakeLock = null; }); }).catch(function () {});
  }
  function releaseWakeLock() { if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; } }

  /* ---- Where am I? ---- */
  $('btnWhere').addEventListener('click', function () {
    var show = function (p) {
      var g = Geo.osGridRef(p.lat, p.lon), g6 = Geo.osGridRef(p.lat, p.lon, 6);
      $('whereGrid').textContent = g ? g.text : p.lat.toFixed(5) + ', ' + p.lon.toFixed(5);
      $('whereMore').textContent = (g ? 'Short form ' + g6.text + ' · ' : '') + 'Lat/long ' + p.lat.toFixed(5) + ', ' + p.lon.toFixed(5) + ' · accurate to ' + Math.round(p.accuracy || 0) + ' m';
      var msg = 'I\'m at ' + (g ? 'grid reference ' + g.text + ' (' : '') + p.lat.toFixed(5) + ', ' + p.lon.toFixed(5) + (g ? ')' : '') + ' https://www.openstreetmap.org/?mlat=' + p.lat.toFixed(5) + '&mlon=' + p.lon.toFixed(5) + '#map=16/' + p.lat.toFixed(5) + '/' + p.lon.toFixed(5);
      $('btnWhereText').href = 'sms:' + (IS_IOS ? '&' : '?') + 'body=' + encodeURIComponent(msg);
      $('btnWhereCopy').onclick = function () { (navigator.clipboard ? navigator.clipboard.writeText(msg) : Promise.reject()).then(function () { toast('Copied'); }, function () { toast(msg, null, null, 10000); }); };
    };
    $('whereGrid').textContent = 'Finding you…'; $('whereMore').textContent = '';
    openSheet('whereSheet');
    if (lastFix && Date.now() - lastFix.time < 30000) show(lastFix);
    else getPosition().then(show).catch(function () { $('whereGrid').textContent = 'No GPS fix'; $('whereMore').textContent = 'Move to open ground and try again.'; });
  });

  /* ---- practice mode: pretend to walk the route, with one wrong turn ---- */
  function startPractice() {
    // Hurry along the straight bits, slow down near turns so you can hear them, and take one wrong fork.
    var r = tracker.route, along = 0, t = Date.now();
    var real = r.turns.filter(function (x) { return x.side && Math.abs(x.angle) >= 35; });
    var wrong = real[1] || real[0] || null, detour = null, detourDone = false;
    banner('checking', ICON.gps, 'Practice walk', 'Pretending to walk the route…');
    sim = { timer: setInterval(function () {
      t += 1000;
      if (detour) {
        detour.d += detour.dir * 3;
        if (detour.d >= 110) detour.dir = -1;
        if (detour.d <= 0) { detour = null; detourDone = true; }
        else {
          var o = detour.origin, k = Math.cos(o[0] * Math.PI / 180), br = detour.bearing * Math.PI / 180;
          handleFix({ lat: o[0] + Math.cos(br) * detour.d / 111320, lon: o[1] + Math.sin(br) * detour.d / (111320 * k), accuracy: 6, speed: 1.3, time: t });
          return;
        }
      }
      var nt = Geo.nextTurn(r, along), near = nt && nt.inM < 120, past = r.turns.some(function (x) { return along > x.along && along - x.along < 50; });
      along += near || past ? 3 : 25;
      if (wrong && !detourDone && !detour && along >= wrong.along) {
        along = wrong.along;
        detour = { origin: Geo.pointAt(r, wrong.along), bearing: Geo.bearingAt(r, wrong.along - 30), d: 0, dir: 1 };
      }
      if (along >= r.length) { along = r.length; clearInterval(sim.timer); }
      var p = Geo.pointAt(r, along);
      handleFix({ lat: p[0], lon: p[1], accuracy: 6, speed: 1.3, time: t });
    }, 250) };
  }
  $('btnPractice').addEventListener('click', function () {
    if (!walks.length) { showTab('setup'); setMsg('setupMsg', 'Import a walk first, then come back to practise.', true); return; }
    Alerts.unlock();
    startWalk(walks[0].id, true);
  });

  /* ---------------- Guide + settings ---------------- */
  function renderGuide() {
    $('setSpeech').checked = !!settings.speech; $('setSound').checked = !!settings.sound; $('setVibrate').checked = !!settings.vibrate;
    $('setConfirm').checked = !!settings.confirm; $('setNotify').checked = !!settings.notify;
    $('paceLine').textContent = settings.paceKmh.toFixed(1) + ' km/h (' + (settings.paceKmh / 1.609).toFixed(1) + ' mph)';
    $('setVibrate').closest('label').hidden = IS_IOS && !Native.isNative;
    if (Native.isNative) $('platformNotes').innerHTML = '<li>You can lock the phone and put it in your pocket: the app keeps following the walk, speaks the turns and buzzes your watch. A "Walk in progress" notification shows while it does.</li><li>Grey "weak GPS" means the phone isn\'t sure where you are, so it won\'t warn you until it is.</li>';
  }
  [['setSpeech', 'speech'], ['setSound', 'sound'], ['setVibrate', 'vibrate'], ['setConfirm', 'confirm']].forEach(function (p) {
    $(p[0]).addEventListener('change', function () { settings[p[1]] = $(p[0]).checked; saveSettings(); updateSoundButton(); });
  });
  $('setNotify').addEventListener('change', function () {
    var want = $('setNotify').checked;
    if (!want) { settings.notify = false; saveSettings(); return; }
    Alerts.requestNotify().then(function (p) {
      settings.notify = p === 'granted'; saveSettings(); $('setNotify').checked = settings.notify;
      if (p === 'unsupported') toast(IS_IOS ? 'On iPhone, notifications work once the app is added to the home screen.' : 'This browser can\'t show notifications.');
      else if (p !== 'granted') toast('Notifications are blocked. Allow them in the phone\'s settings for this app.');
    });
  });
  $('btnTestAlerts').addEventListener('click', testAlerts);

  /* ---------------- boot ---------------- */
  $('buildMarker').textContent = (CFG.build || 'dev') + (Native.isNative ? ' · Android app' : '');
  if (!Native.isNative && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});
  updateDot();
  // Start once more.js has added its parts.
  setTimeout(function () { if (!currentTab) showTab(session ? 'walk' : 'setup'); }, 0);

  // What more.js (phase 4 features) can use.
  window.WR = {
    Geo: Geo, Tiles: Tiles, Alerts: Alerts, api: api, esc: esc, toast: toast, ICON: ICON, IS_IOS: IS_IOS,
    openSheet: openSheet, closeSheet: closeSheet, confirmSheet: confirmSheet, openLayer: openLayer, closeLayer: closeLayer,
    walks: function () { return walks; }, findWalk: findWalk, saveWalks: saveWalks, routeOf: routeOf, forgetRoute: forgetRoute, makeWalk: makeWalk,
    renderList: renderList, openDetails: openDetails, closeDetails: closeDetails, importGPX: importGPX, refreshShared: refreshShared,
    settings: function () { return settings; }, saveSettings: saveSettings,
    session: function () { return session; }, saveSession: function () { if (session) save(KEY_SESSION, session); },
    lastFix: function () { return lastFix; }, lastInfo: function () { return lastInfo; }, walkMap: function () { return walkMap; },
    currentRoute: currentRoute, startWalk: startWalk, showTab: showTab, setMsg: setMsg, thumbSVG: thumbSVG, toGPX: toGPX,
    getPosition: getPosition, sheetSize: function () { return $('walkSheet').getAttribute('data-size'); }, hooks: hooks, load: load, save: save
  };

  // Hooks for automated tests only.
  window.__walkRoute = { importGPX: importGPX, openDetails: openDetails, startWalk: startWalk, handleFix: handleFix, renderList: renderList, showTab: showTab,
    state: function () { return { info: lastInfo, session: session, settings: settings, walks: walks }; } };
})();
