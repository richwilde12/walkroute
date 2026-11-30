/* Walk Route — which way the walker is facing: the phone's compass when standing, GPS direction when walking. */
(function () {
  'use strict';
  var compassHeading = null, compassAt = 0, courseHeading = null, courseAt = 0, listening = false, listeners = [];

  function onOrient(e) {
    var h = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading; // iPhone
    else if (e.absolute && typeof e.alpha === 'number') h = (360 - e.alpha) % 360;  // Android
    if (h == null || isNaN(h)) return;
    // Allow for the screen being turned sideways.
    var so = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    compassHeading = (h + so + 360) % 360; compassAt = Date.now();
    emit();
  }
  function start() {
    if (listening) return Promise.resolve(true);
    var D = window.DeviceOrientationEvent;
    var go = function () {
      listening = true;
      if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', onOrient, true);
      else window.addEventListener('deviceorientation', onOrient, true);
      return true;
    };
    // iPhone asks permission, and only from a tap.
    if (D && typeof D.requestPermission === 'function') {
      return D.requestPermission().then(function (p) { return p === 'granted' ? go() : false; }).catch(function () { return false; });
    }
    return Promise.resolve(D ? go() : false);
  }
  function setCourse(deg, speed) {
    if (deg == null || isNaN(deg)) return;
    if (speed != null && speed < 0.6) return; // standing still: GPS direction is noise
    courseHeading = deg; courseAt = Date.now(); emit();
  }
  /** Best guess of facing direction, or null. Walking direction wins when fresh. */
  function heading() {
    var now = Date.now();
    if (courseHeading != null && now - courseAt < 8000) return courseHeading;
    if (compassHeading != null && now - compassAt < 3000) return compassHeading;
    return null;
  }
  var t = 0;
  function emit() { var n = Date.now(); if (n - t < 250) return; t = n; var h = heading(); listeners.forEach(function (f) { f(h); }); }
  window.WRCompass = { start: start, setCourse: setCourse, heading: heading, on: function (f) { listeners.push(f); } };
})();
