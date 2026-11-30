/* Walk Route — bridge to the Android app. In a browser everything here does nothing and the web versions are used. */
(function () {
  'use strict';
  var Cap = window.Capacitor;
  var isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  var N = window.WRNative = {
    isNative: isNative, platform: isNative ? Cap.getPlatform() : 'web',
    haptics: function () { return false; }, notify: function () { return false; }, speak: function () { return false; },
    requestNotify: function () { return Promise.resolve('unsupported'); }, watchStatus: function () {},
    startGPS: null, getPosition: null, watches: 0
  };
  if (!isNative) return;

  var BG = Cap.registerPlugin('BackgroundGeolocation');
  var LN = Cap.registerPlugin('LocalNotifications');
  var Bridge = Cap.registerPlugin('WalkBridge');

  // Notification channels: wrong-turn warnings pop up and buzz; turn reminders are quieter.
  LN.createChannel({ id: 'offroute', name: 'Wrong-turn warnings', description: 'When you leave the route', importance: 5, vibration: true, visibility: 1 }).catch(function () {});
  LN.createChannel({ id: 'walk', name: 'Turns and progress', description: 'Turns ahead and walk complete', importance: 4, vibration: true, visibility: 1 }).catch(function () {});

  N.haptics = function (pattern) { Bridge.vibrate({ pattern: pattern || [100] }).catch(function () {}); return true; };
  // The phone's own voice keeps talking with the screen off and the phone in a pocket.
  N.speak = function (text, interrupt) { Bridge.speak({ text: text, interrupt: !!interrupt }).catch(function () {}); return true; };
  var noteId = 100;
  N.notify = function (title, body, name) {
    if (name === 'ok') return true; // the small "turn taken" tick needs no notification
    // Only show notifications when the app isn't on screen; on screen, the banner, sound and voice do the job.
    if (document.visibilityState === 'visible' && name !== 'off') return true;
    noteId = noteId >= 120 ? 100 : noteId + 1;
    LN.schedule({ notifications: [{ id: name === 'off' ? 1 : noteId, title: title, body: body, channelId: name === 'off' ? 'offroute' : 'walk', smallIcon: 'ic_stat_walk', iconColor: name === 'off' ? '#B24E19' : '#2F6B47', autoCancel: true }] }).catch(function () {});
    return true;
  };
  N.requestNotify = function () {
    return LN.requestPermissions().then(function (r) { return r.display === 'granted' ? 'granted' : 'denied'; }).catch(function () { return 'denied'; });
  };
  // GPS that keeps going with the screen off (a "Walk in progress" notification shows while it runs).
  N.startGPS = function (onFix, onErr) {
    var id = null, stopped = false;
    N.requestNotify();
    BG.addWatcher({
      backgroundTitle: 'Walk in progress',
      backgroundMessage: 'Checking you stay on the route. Tap to open.',
      requestPermissions: true, stale: false, distanceFilter: 2
    }, function (loc, err) {
      if (err) {
        if (err.code === 'NOT_AUTHORIZED') { onErr({ code: 1 }); if (confirm('Walk Route needs your location to follow the walk. Open settings now?')) BG.openSettings(); }
        else onErr({ code: 2 });
        return;
      }
      if (!loc) return;
      onFix({ lat: loc.latitude, lon: loc.longitude, accuracy: loc.accuracy, speed: loc.speed, heading: loc.bearing, time: loc.time || Date.now() });
    }).then(function (w) { id = w; if (stopped) BG.removeWatcher({ id: id }); });
    return { stop: function () { stopped = true; if (id) BG.removeWatcher({ id: id }); } };
  };
  // Tell the watch app how things stand (only when something changed, or every 30 s).
  var lastSent = '', lastAt = 0;
  N.watchStatus = function (s) {
    var json = JSON.stringify(s), now = Date.now();
    if (json === lastSent && now - lastAt < 30000) return;
    lastSent = json; lastAt = now;
    Bridge.sendToWatch({ json: json }).then(function (r) { N.watches = (r && r.watches) || 0; }).catch(function () {});
  };
})();
