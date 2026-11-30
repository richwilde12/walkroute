/* Walk Route — route maths. Works in the browser (window.Geo) and in Node (module.exports). */
(function (root) {
  'use strict';
  var R = 6371008.8; // earth radius, metres
  var rad = Math.PI / 180;

  function haversine(a, b) {
    var dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
  }
  function bearing(a, b) {
    var y = Math.sin((b[1] - a[1]) * rad) * Math.cos(b[0] * rad);
    var x = Math.cos(a[0] * rad) * Math.sin(b[0] * rad) -
      Math.sin(a[0] * rad) * Math.cos(b[0] * rad) * Math.cos((b[1] - a[1]) * rad);
    return (Math.atan2(y, x) / rad + 360) % 360;
  }
  /** Signed smallest difference b - a in degrees, -180..180. */
  function angleDiff(a, b) { var d = ((b - a) % 360 + 540) % 360 - 180; return d; }

  var COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
  function compass(deg) { return COMPASS[Math.round(deg / 45) % 8]; }

  /** Direction of a target relative to the way you are facing. */
  function relative(targetBearing, heading) {
    if (heading == null || isNaN(heading)) return null;
    var d = angleDiff(heading, targetBearing), a = Math.abs(d), side = d < 0 ? 'left' : 'right';
    if (a <= 25) return { word: 'ahead', say: 'straight ahead', d: d };
    if (a <= 65) return { word: 'ahead ' + side, say: 'ahead, on your ' + side, d: d };
    if (a <= 115) return { word: side, say: 'to your ' + side, d: d };
    if (a <= 155) return { word: 'behind ' + side, say: 'behind you, on your ' + side, d: d };
    return { word: 'behind', say: 'behind you', d: d };
  }

  /* ---------- GPX ---------- */
  function textOf(el, tag) {
    var n = el.getElementsByTagName(tag)[0];
    return n ? (n.textContent || '').trim() : '';
  }
  function ptsOf(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var lat = parseFloat(list[i].getAttribute('lat')), lon = parseFloat(list[i].getAttribute('lon'));
      if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      var ele = parseFloat(textOf(list[i], 'ele'));
      out.push({ lat: lat, lon: lon, ele: isFinite(ele) ? ele : null, name: textOf(list[i], 'name'), desc: textOf(list[i], 'desc') || textOf(list[i], 'cmt') });
    }
    return out;
  }
  function round6(v) { return Math.round(v * 1e6) / 1e6; }
  function toPoints(list) {
    var out = [];
    list.forEach(function (p) {
      var q = [round6(p.lat), round6(p.lon), p.ele == null ? null : Math.round(p.ele)];
      var last = out[out.length - 1];
      if (!last || last[0] !== q[0] || last[1] !== q[1]) out.push(q);
    });
    return out;
  }
  function lengthOf(points) { var d = 0; for (var i = 1; i < points.length; i++) d += haversine(points[i - 1], points[i]); return d; }

  /**
   * Parse a GPX file. Each <trk> and <rte> becomes one option in `tracks`, never joined to another.
   * Segments inside one track are joined; a jump of over 200 m between them is reported in `gaps`.
   */
  function parseGPX(text, DOMParserImpl) {
    var P = DOMParserImpl || (typeof DOMParser !== 'undefined' ? DOMParser : null);
    if (!P) throw new Error('No XML parser available');
    var doc = new P().parseFromString(String(text || ''), 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('That file is not valid GPX.');
    var gpx = doc.getElementsByTagName('gpx')[0];
    if (!gpx) throw new Error('That file is not a GPX file.');
    var meta = doc.getElementsByTagName('metadata')[0];
    var fileName = (meta && textOf(meta, 'name')) || '';

    var tracks = [];
    var trks = doc.getElementsByTagName('trk');
    for (var t = 0; t < trks.length; t++) {
      var segs = trks[t].getElementsByTagName('trkseg'), pts = [], gaps = 0;
      for (var s = 0; s < segs.length; s++) {
        var sp = toPoints(ptsOf(segs[s].getElementsByTagName('trkpt')));
        if (!sp.length) continue;
        if (pts.length && haversine(pts[pts.length - 1], sp[0]) > 200) gaps++;
        pts = pts.concat(sp);
      }
      pts = toPoints(pts.map(function (p) { return { lat: p[0], lon: p[1], ele: p[2] }; }));
      if (pts.length >= 2) tracks.push({ name: nameOf(trks[t]) || 'Track ' + (tracks.length + 1), points: pts, gaps: gaps, length: lengthOf(pts) });
    }
    var rtes = doc.getElementsByTagName('rte'), rteSteps = [];
    for (var r = 0; r < rtes.length; r++) {
      var rp = ptsOf(rtes[r].getElementsByTagName('rtept'));
      rteSteps = rteSteps.concat(rp.filter(function (p) { return p.name || p.desc; }));
      var rpts = toPoints(rp);
      if (rpts.length >= 2) tracks.push({ name: nameOf(rtes[r]) || 'Route ' + (r + 1), points: rpts, gaps: 0, length: lengthOf(rpts), fromRte: true });
    }
    if (!tracks.length) throw new Error('No route found in that GPX file.');
    // A file with both a track and a route of the same walk: the route is usually just the turn points. Prefer tracks.
    if (tracks.some(function (x) { return !x.fromRte; })) tracks = tracks.filter(function (x) { return !x.fromRte; });

    var steps = ptsOf(doc.getElementsByTagName('wpt')).concat(rteSteps)
      .map(function (s) { return { lat: round6(s.lat), lon: round6(s.lon), text: [s.name, s.desc].filter(Boolean).join(' — ') }; })
      .filter(function (s) { return s.text; });

    var name = fileName || (tracks.length === 1 ? tracks[0].name : '') || 'Untitled walk';
    if (/^(Track|Route) \d+$/.test(name)) name = 'Untitled walk';
    return { name: name, tracks: tracks, points: tracks[0].points, steps: steps };
  }
  function nameOf(el) {
    for (var i = 0; i < el.childNodes.length; i++) if (el.childNodes[i].nodeName === 'name') return (el.childNodes[i].textContent || '').trim();
    return '';
  }

  /* ---------- route summary ---------- */
  function buildRoute(walk) {
    var pts = walk.points, cum = [0];
    for (var i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
    var route = { points: pts, cum: cum, length: cum[cum.length - 1] };
    route.climb = climbOf(pts, 0, pts.length - 1);
    route.descent = descentOf(pts);
    route.loop = haversine(pts[0], pts[pts.length - 1]) < 150;
    route.steps = placeSteps(route, walk.steps || []);
    route.turns = findTurns(route, route.steps);
    route.climbs = findClimbs(route);
    route.hasEle = pts.some(function (p) { return p[2] != null; });
    return route;
  }
  function climbOf(pts, a, b) {
    var climb = 0, last = null;
    for (var j = a; j <= b; j++) { var e = pts[j][2]; if (e == null) continue; if (last != null && e > last) climb += e - last; last = e; }
    return Math.round(climb);
  }
  function descentOf(pts) {
    var d = 0, last = null;
    for (var j = 0; j < pts.length; j++) { var e = pts[j][2]; if (e == null) continue; if (last != null && e < last) d += last - e; last = e; }
    return Math.round(d);
  }

  /** Put written instructions on the route in file order, so a loop's finish isn't put at its start. */
  function placeSteps(route, steps) {
    var out = [], prev = 0;
    steps.forEach(function (s) {
      var pos = [s.lat, s.lon];
      var fwd = scanFirst(route, pos, prev - 50);
      var any = scanRange(route, pos, -Infinity, Infinity);
      var m = fwd && (fwd.dist < 150 || fwd.dist < any.dist + 30) ? fwd : any;
      if (!m || m.dist > 150) return; // not on this route
      var along = alongOf(route, m);
      out.push({ text: s.text, lat: s.lat, lon: s.lon, along: along, off: m.dist });
      if (m === fwd) prev = along;
    });
    return out.sort(function (a, b) { return a.along - b.along; });
  }

  // Naismith-style estimate: walking speed (default 4.5 km/h) plus 1 minute per 10 m of climb.
  function estimateMinutes(route, kmh, fromAlong) {
    var speed = kmh || 4.5, from = fromAlong || 0;
    var dist = Math.max(0, route.length - from);
    var climb = from ? climbAfter(route, from) : route.climb;
    return Math.round(dist / 1000 / speed * 60 + climb / 10);
  }
  function climbAfter(route, along) {
    var i = indexAt(route, along);
    return climbOf(route.points, i, route.points.length - 1);
  }
  function indexAt(route, along) {
    var lo = 0, hi = route.cum.length - 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (route.cum[mid] < along) lo = mid + 1; else hi = mid; }
    return lo;
  }
  function pointAt(route, along) {
    var cum = route.cum, pts = route.points;
    if (along <= 0) return [pts[0][0], pts[0][1]];
    if (along >= route.length) { var l = pts[pts.length - 1]; return [l[0], l[1]]; }
    var i = Math.max(1, indexAt(route, along));
    var a = pts[i - 1], b = pts[i], t = (along - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1);
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  function bearingAt(route, along) {
    var a = pointAt(route, Math.max(0, along - 10)), b = pointAt(route, Math.min(route.length, along + 10));
    return bearing(a, b);
  }
  function elevationAt(route, along) {
    var i = Math.max(1, indexAt(route, along)), a = route.points[i - 1], b = route.points[i];
    if (!a || !b || a[2] == null || b[2] == null) return null;
    var t = (along - route.cum[i - 1]) / ((route.cum[i] - route.cum[i - 1]) || 1);
    return a[2] + (b[2] - a[2]) * t;
  }

  /* ---------- turns worked out from the route's shape ---------- */
  /**
   * A turn is a change of direction of 35° or more, measured from 25 m before to 25 m after a point.
   * Turns within 40 m of a written instruction take its words.
   */
  function findTurns(route, steps) {
    var L = route.length, out = [];
    if (L < 120) return out;
    var cand = [];
    for (var s = 30; s < L - 30; s += 5) {
      var p = pointAt(route, s), before = bearing(pointAt(route, s - 25), p), after = bearing(p, pointAt(route, s + 25));
      var d = angleDiff(before, after);
      if (Math.abs(d) >= 35) cand.push({ along: s, angle: d });
    }
    // Keep the sharpest point of each run of candidates.
    for (var i = 0; i < cand.length; i++) {
      var best = cand[i];
      while (i + 1 < cand.length && cand[i + 1].along - cand[i].along <= 10) { i++; if (Math.abs(cand[i].angle) > Math.abs(best.angle)) best = cand[i]; }
      if (out.length && best.along - out[out.length - 1].along < 40) {
        if (Math.abs(best.angle) > Math.abs(out[out.length - 1].angle)) out[out.length - 1] = best;
        continue;
      }
      out.push(best);
    }
    // Hairpins and switchbacks within 40 m of each other read as one turn; keep them, they matter.
    out = out.map(function (t) {
      var a = Math.abs(t.angle), side = t.angle < 0 ? 'left' : 'right';
      var word = a >= 135 ? 'turn sharp ' + side : a >= 70 ? 'turn ' + side : 'bear ' + side;
      var pt = pointAt(route, t.along);
      return { along: t.along, angle: Math.round(t.angle), side: side, word: word, lat: pt[0], lon: pt[1], text: '' };
    });
    // Attach written instructions; written ones with no turn become their own "turn" entries.
    (steps || []).forEach(function (st) {
      var near = null;
      out.forEach(function (t) { if (Math.abs(t.along - st.along) <= 40 && (!near || Math.abs(t.along - st.along) < Math.abs(near.along - st.along))) near = t; });
      if (near) near.text = near.text ? near.text + '. ' + st.text : st.text;
      else out.push({ along: st.along, angle: 0, side: null, word: '', lat: st.lat, lon: st.lon, text: st.text });
    });
    return out.sort(function (a, b) { return a.along - b.along; });
  }

  /** Climbs of 40 m or more gained within 1 km. */
  function findClimbs(route) {
    var out = [], pts = route.points, cum = route.cum;
    if (!pts.some(function (p) { return p[2] != null; })) return out;
    var i = 0;
    while (i < pts.length - 1) {
      if (pts[i][2] == null) { i++; continue; }
      // find the highest point reachable within 1 km
      var best = i;
      for (var j = i + 1; j < pts.length && cum[j] - cum[i] <= 1000; j++) if (pts[j][2] != null && pts[j][2] > pts[best][2]) best = j;
      var gain = best > i ? pts[best][2] - pts[i][2] : 0;
      if (gain >= 40) {
        // extend while still climbing
        var k = best;
        for (var m = best + 1; m < pts.length; m++) {
          if (pts[m][2] == null) continue;
          if (pts[m][2] > pts[k][2] + 0.5) k = m;
          else if (pts[k][2] - pts[m][2] > 8 || cum[m] - cum[k] > 200) break; // dropped, or flat for 200 m
        }
        // Start where the climbing really starts (skip flat ground before it).
        var st = i;
        for (var q = i + 1; q < k; q++) if (pts[q][2] != null && pts[q][2] <= pts[i][2] + 1) st = q;
        var len = cum[k] - cum[st], g = pts[k][2] - pts[st][2];
        out.push({ from: cum[st], to: cum[k], gain: Math.round(g), grade: Math.round(g / Math.max(1, len) * 100) });
        i = k + 1;
      } else i++;
    }
    return out;
  }

  /* ---------- nearest point on route ---------- */
  function project(origin, p) {
    var k = Math.cos(origin[0] * rad);
    return [(p[1] - origin[1]) * rad * R * k, (p[0] - origin[0]) * rad * R];
  }
  function segNearest(pos, a, b) {
    var A = project(pos, a), B = project(pos, b);
    var dx = B[0] - A[0], dy = B[1] - A[1], len2 = dx * dx + dy * dy;
    var t = len2 ? Math.max(0, Math.min(1, -(A[0] * dx + A[1] * dy) / len2)) : 0;
    var x = A[0] + t * dx, y = A[1] + t * dy;
    return { t: t, dist: Math.sqrt(x * x + y * y) };
  }
  function scanRange(route, pos, fromM, toM) {
    var pts = route.points, cum = route.cum, best = null;
    for (var i = 0; i < pts.length - 1; i++) {
      if (cum[i + 1] < fromM || cum[i] > toM) continue;
      var s = segNearest(pos, pts[i], pts[i + 1]);
      if (!best || s.dist < best.dist) best = { dist: s.dist, seg: i, t: s.t };
    }
    return best;
  }
  /** Nearest stretch after fromM, preferring the earliest one when two are about as close (a loop's start and finish). */
  function scanFirst(route, pos, fromM) {
    var pts = route.points, cum = route.cum, best = null, segs = [];
    for (var i = 0; i < pts.length - 1; i++) {
      if (cum[i + 1] < fromM) continue;
      var s = segNearest(pos, pts[i], pts[i + 1]);
      segs.push({ dist: s.dist, seg: i, t: s.t });
      if (!best || s.dist < best.dist) best = segs[segs.length - 1];
    }
    if (!best) return null;
    for (var j = 0; j < segs.length; j++) if (segs[j].dist <= best.dist + 15) return segs[j];
    return best;
  }
  function alongOf(route, m) { return route.cum[m.seg] + (route.cum[m.seg + 1] - route.cum[m.seg]) * m.t; }
  /**
   * Nearest point of the route to pos. With `around` (metres along), the stretch from 300 m behind
   * to 1500 m ahead is preferred, so a loop that crosses itself doesn't jump ahead.
   */
  function nearest(route, pos, around) {
    var best = null;
    if (around != null) best = scanRange(route, pos, around - 300, around + 1500);
    if (!best || best.dist > 60) {
      var global = scanRange(route, pos, -Infinity, Infinity);
      if (!best || global.dist < best.dist - 20) best = global;
    }
    var a = route.points[best.seg], b = route.points[best.seg + 1];
    return { dist: best.dist, seg: best.seg, along: alongOf(route, best), point: [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t] };
  }

  /* ---------- on/off route tracker ---------- */
  /**
   * Feed it GPS fixes; it reports state: unknown | checking | on | off | weak.
   * When off, `reason` says why: 'distance' (beyond the limit for offSeconds), 'diverging'
   * (moving steadily away from the route, caught early at forks) or 'reverse' (walking the route backwards).
   */
  function Tracker(route, opts) {
    opts = opts || {};
    this.route = route;
    this.threshold = opts.threshold || 30;
    this.offSeconds = opts.offSeconds == null ? 20 : opts.offSeconds;
    this.maxAccuracy = opts.maxAccuracy || 60;
    this.state = 'unknown';
    this.reason = null;
    this.along = opts.along == null ? null : opts.along;
    this.outsideSince = null;
    this.reverseFrom = null;
    this.walked = 0;
    this.hist = []; // recent good fixes {pos, walked, dist, along, time}
    this.lastGood = null;
    this.last = null;
  }
  Tracker.prototype.update = function (fix) {
    var pos = [fix.lat, fix.lon];
    var m = nearest(this.route, pos, this.along);
    var acc = fix.accuracy == null ? 10 : fix.accuracy;
    var weak = acc > this.maxAccuracy;
    var prev = this.state, prevReason = this.reason;
    var info = { dist: m.dist, along: m.along, point: m.point, accuracy: fix.accuracy, weak: weak };

    if (!weak) {
      // Distance walked, ignoring jitter smaller than the GPS's own uncertainty.
      if (this.lastGood) {
        var step = haversine(this.lastGood, pos);
        if (step >= Math.max(3, acc * 0.4)) { this.walked += step; this.lastGood = pos; }
      } else this.lastGood = pos;
      this.hist.push({ pos: pos, walked: this.walked, dist: m.dist, along: m.along, time: fix.time });
      while (this.hist.length > 2 && this.walked - this.hist[0].walked > 60) this.hist.shift();
      info.course = this.course();

      var limit = this.threshold + Math.min(15, acc / 2);
      var inside = m.dist <= limit;
      var diverging = this.diverging(acc, m.dist);

      if (inside && !diverging) {
        this.outsideSince = null;
        if (this.along == null) this.along = m.along;
        if (m.along >= this.along - 40) {
          this.reverseFrom = null;
          if (m.along > this.along) this.along = m.along;
          // Off for diverging clears only once clearly back near the line.
          if (!(this.state === 'off' && this.reason === 'diverging' && m.dist > 15)) { this.state = 'on'; this.reason = null; }
        } else {
          // Going backwards along the route.
          if (this.reverseFrom == null) this.reverseFrom = { along: this.along, time: fix.time };
          var back = this.reverseFrom.along - m.along;
          if (back >= 60 && (fix.time - this.reverseFrom.time) / 1000 >= 15) { this.state = 'off'; this.reason = 'reverse'; }
          else if (this.state !== 'off') this.state = 'on';
        }
      } else if (diverging) {
        this.state = 'off'; this.reason = 'diverging';
        if (this.outsideSince == null) this.outsideSince = fix.time;
      } else {
        if (this.outsideSince == null) this.outsideSince = fix.time;
        if ((fix.time - this.outsideSince) / 1000 >= this.offSeconds) { this.state = 'off'; if (this.reason !== 'diverging') this.reason = 'distance'; }
        else if (this.state === 'unknown') this.state = 'checking';
      }
    } else if (this.state === 'unknown') {
      info.state = 'weak';
    }
    info.state = info.state || this.state;
    info.reason = this.state === 'off' ? this.reason : null;
    if (this.along == null && !weak) this.along = m.along;
    info.progress = this.along == null ? 0 : this.along;
    info.walked = this.walked;
    info.changed = info.state !== prev || (info.state === 'off' && info.reason !== prevReason);
    var bk = bearing(pos, m.point);
    info.back = { bearing: bk, dir: compass(bk) };
    info.routeBearing = bearingAt(this.route, info.progress);
    info.finished = this.along != null && this.route.length - this.along < 40 && (this.route.length > 200);
    this.last = info;
    return info;
  };
  /** Direction of travel over the last 15–40 m, or null when standing still. */
  Tracker.prototype.course = function () {
    var h = this.hist, cur = h[h.length - 1];
    for (var i = h.length - 2; i >= 0; i--) {
      var d = haversine(h[i].pos, cur.pos);
      if (d >= 15) return bearing(h[i].pos, cur.pos);
    }
    return null;
  };
  /**
   * True when the walker is moving steadily away from the route: over the last 25+ m walked, the
   * distance from the route grew by at least 35% of the distance walked, and is now 20 m or more.
   * Catches wrong forks of about 25° and wider long before the plain distance check would.
   */
  Tracker.prototype.diverging = function (acc, dist) {
    if (acc > 25 || dist < 20) return false;
    var h = this.hist, cur = h[h.length - 1], base = null;
    for (var i = h.length - 2; i >= 0; i--) if (cur.walked - h[i].walked >= 25) { base = h[i]; break; }
    if (!base) return false;
    var walked = cur.walked - base.walked, growth = cur.dist - base.dist;
    if (growth / walked < 0.35) return false;
    // And steady: the middle of the stretch must be in between (not one GPS jump).
    var mid = null;
    for (var j = h.length - 1; j >= 0; j--) if (cur.walked - h[j].walked >= walked / 2) { mid = h[j]; break; }
    return !mid || (mid.dist > base.dist + growth * 0.2 && mid.dist < cur.dist - growth * 0.2);
  };
  /** The next turn or instruction ahead of `along` (metres), with distance to it. */
  function nextTurn(route, along) {
    var t = route.turns || [];
    for (var i = 0; i < t.length; i++) if (t[i].along > along + 10) return { turn: t[i], index: i, inM: t[i].along - along };
    return null;
  }
  function describeTurn(t) {
    if (!t) return '';
    if (t.word && t.text) return cap(t.word) + '. ' + t.text;
    return t.text || cap(t.word);
  }
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  /** Same walk, the other way round. */
  function reverseWalk(walk) {
    return { points: walk.points.slice().reverse(), steps: (walk.steps || []).slice().reverse() };
  }

  /* ---------- offline map tiles along the route ---------- */
  function lon2x(lon, z) { return Math.floor((lon + 180) / 360 * Math.pow(2, z)); }
  function lat2y(lat, z) {
    var r = lat * rad;
    return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * Math.pow(2, z));
  }
  /** Every tile within bufferM metres of the route, for zooms minZ..maxZ. */
  function corridorTiles(points, bufferM, minZ, maxZ) {
    var seen = {}, out = [];
    var samples = [points[0]];
    for (var i = 1; i < points.length; i++) {
      var d = haversine(points[i - 1], points[i]), n = Math.ceil(d / 100);
      for (var k = 1; k <= n; k++) samples.push([points[i - 1][0] + (points[i][0] - points[i - 1][0]) * k / n, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * k / n]);
    }
    for (var z = minZ; z <= maxZ; z++) {
      for (var s = 0; s < samples.length; s++) {
        var p = samples[s];
        var dLat = bufferM / 111320, dLon = bufferM / (111320 * Math.cos(p[0] * rad));
        var x0 = lon2x(p[1] - dLon, z), x1 = lon2x(p[1] + dLon, z);
        var y0 = lat2y(p[0] + dLat, z), y1 = lat2y(p[0] - dLat, z);
        for (var x = x0; x <= x1; x++) for (var y = y0; y <= y1; y++) {
          var key = z + '/' + x + '/' + y;
          if (!seen[key]) { seen[key] = 1; out.push({ z: z, x: x, y: y }); }
        }
      }
    }
    return out;
  }

  /* ---------- Ordnance Survey grid reference (WGS84 → OSGB36 → National Grid) ---------- */
  function osGridRef(lat, lon, digits) {
    // Helmert transform WGS84 → OSGB36
    var a1 = 6378137, b1 = 6356752.314245, a2 = 6377563.396, b2 = 6356256.909;
    var tx = -446.448, ty = 125.157, tz = -542.060, s = 20.4894e-6, rx = -0.1502 / 3600 * rad, ry = -0.2470 / 3600 * rad, rz = -0.8421 / 3600 * rad;
    var phi = lat * rad, lam = lon * rad, e1 = 1 - b1 * b1 / (a1 * a1);
    var nu = a1 / Math.sqrt(1 - e1 * Math.sin(phi) * Math.sin(phi));
    var x1 = nu * Math.cos(phi) * Math.cos(lam), y1 = nu * Math.cos(phi) * Math.sin(lam), z1 = (1 - e1) * nu * Math.sin(phi);
    var x2 = tx + (1 + s) * x1 - rz * y1 + ry * z1, y2 = ty + rz * x1 + (1 + s) * y1 - rx * z1, z2 = tz - ry * x1 + rx * y1 + (1 + s) * z1;
    var e2 = 1 - b2 * b2 / (a2 * a2), p = Math.sqrt(x2 * x2 + y2 * y2);
    var ph = Math.atan2(z2, p * (1 - e2)), prev = 2 * Math.PI;
    while (Math.abs(ph - prev) > 1e-12) { var n2 = a2 / Math.sqrt(1 - e2 * Math.sin(ph) * Math.sin(ph)); prev = ph; ph = Math.atan2(z2 + e2 * n2 * Math.sin(ph), p); }
    var la = Math.atan2(y2, x2);
    // Transverse Mercator → eastings/northings
    var a = a2, b = b2, F0 = 0.9996012717, lat0 = 49 * rad, lon0 = -2 * rad, N0 = -100000, E0 = 400000;
    var e = 1 - b * b / (a * a), n = (a - b) / (a + b), n_2 = n * n, n_3 = n * n * n;
    var cos = Math.cos(ph), sin = Math.sin(ph);
    var v = a * F0 / Math.sqrt(1 - e * sin * sin), rho = a * F0 * (1 - e) / Math.pow(1 - e * sin * sin, 1.5), eta2 = v / rho - 1;
    var Ma = (1 + n + 5 / 4 * n_2 + 5 / 4 * n_3) * (ph - lat0), Mb = (3 * n + 3 * n_2 + 21 / 8 * n_3) * Math.sin(ph - lat0) * Math.cos(ph + lat0);
    var Mc = (15 / 8 * n_2 + 15 / 8 * n_3) * Math.sin(2 * (ph - lat0)) * Math.cos(2 * (ph + lat0)), Md = 35 / 24 * n_3 * Math.sin(3 * (ph - lat0)) * Math.cos(3 * (ph + lat0));
    var M = b * F0 * (Ma - Mb + Mc - Md);
    var cos3 = cos * cos * cos, cos5 = cos3 * cos * cos, tan2 = Math.tan(ph) * Math.tan(ph), tan4 = tan2 * tan2;
    var I = M + N0, II = v / 2 * sin * cos, III = v / 24 * sin * cos3 * (5 - tan2 + 9 * eta2), IIIA = v / 720 * sin * cos5 * (61 - 58 * tan2 + tan4);
    var IV = v * cos, V = v / 6 * cos3 * (v / rho - tan2), VI = v / 120 * cos5 * (5 - 18 * tan2 + tan4 + 14 * eta2 - 58 * tan2 * eta2);
    var dL = la - lon0;
    var N = I + II * dL * dL + III * Math.pow(dL, 4) + IIIA * Math.pow(dL, 6);
    var E = E0 + IV * dL + V * Math.pow(dL, 3) + VI * Math.pow(dL, 5);
    if (E < 0 || E >= 700000 || N < 0 || N >= 1300000) return null;
    var e100k = Math.floor(E / 100000), n100k = Math.floor(N / 100000);
    var l1 = (19 - n100k) - (19 - n100k) % 5 + Math.floor((e100k + 10) / 5), l2 = (19 - n100k) * 5 % 25 + e100k % 5;
    if (l1 > 7) l1++; if (l2 > 7) l2++;
    var letters = String.fromCharCode(l1 + 65) + String.fromCharCode(l2 + 65);
    var dg = (digits || 10) / 2, div = Math.pow(10, 5 - dg);
    var ee = String(Math.floor((E % 100000) / div)).padStart(dg, '0'), nn = String(Math.floor((N % 100000) / div)).padStart(dg, '0');
    return { letters: letters, e: ee, n: nn, text: letters + ' ' + ee + ' ' + nn, easting: Math.round(E), northing: Math.round(N) };
  }

  /* ---------- sunrise / sunset (NOAA) ---------- */
  function sunTimes(date, lat, lon) {
    var d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    var J = d.getTime() / 86400000 + 2440587.5, n = Math.round(J - 2451545.0 + 0.0008);
    var Js = n - lon / 360, M = (357.5291 + 0.98560028 * Js) % 360;
    var C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
    var lam = (M + C + 180 + 102.9372) % 360;
    var Jt = 2451545.0 + Js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad);
    var dec = Math.asin(Math.sin(lam * rad) * Math.sin(23.4397 * rad));
    var cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
    if (cosH > 1 || cosH < -1) return null;
    var H = Math.acos(cosH) / rad;
    var toDate = function (j) { return new Date((j - 2440587.5) * 86400000); };
    return { sunrise: toDate(Jt - H / 360), sunset: toDate(Jt + H / 360) };
  }

  /* ---------- formatting ---------- */
  function fmtMiles(m) { var mi = m / 1609.344; return (mi < 10 ? mi.toFixed(1) : Math.round(mi)) + ' mi'; }
  function fmtShort(m) { return m < 400 ? Math.max(10, Math.round(m / 10) * 10) + ' m' : fmtMiles(m); }
  function sayShort(m) { return m < 400 ? Math.max(10, Math.round(m / 10) * 10) + ' metres' : (m / 1609.344).toFixed(1).replace(/\.0$/, '') + ' miles'; }
  function fmtDuration(min) { min = Math.max(0, Math.round(min)); var h = Math.floor(min / 60), mm = min % 60; return h ? h + ' h ' + (mm < 10 ? '0' : '') + mm : mm + ' min'; }
  function fmtClock(d) { return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); }

  var Geo = {
    haversine: haversine, bearing: bearing, angleDiff: angleDiff, compass: compass, relative: relative,
    parseGPX: parseGPX, buildRoute: buildRoute, estimateMinutes: estimateMinutes, nearest: nearest, Tracker: Tracker,
    corridorTiles: corridorTiles, pointAt: pointAt, bearingAt: bearingAt, elevationAt: elevationAt, indexAt: indexAt,
    findTurns: findTurns, nextTurn: nextTurn, describeTurn: describeTurn, reverseWalk: reverseWalk, lengthOf: lengthOf,
    osGridRef: osGridRef, sunTimes: sunTimes, climbOf: climbOf,
    fmtMiles: fmtMiles, fmtShort: fmtShort, sayShort: sayShort, fmtDuration: fmtDuration, fmtClock: fmtClock
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Geo; else root.Geo = Geo;
})(this);
