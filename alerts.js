/* Walk Route — alerts: tones, spoken words, vibration and notifications (which Android passes to the watch). */
(function () {
  'use strict';
  var ctx = null, unlocked = false, voice = null, settings = { sound: true, speech: true, vibrate: true, notify: false };

  function audio() {
    if (!ctx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    return ctx;
  }
  /** Call from a tap (Start walk) — iPhone only allows sound and speech after the person has tapped. */
  function unlock() {
    var c = audio();
    if (c) {
      if (c.state === 'suspended') c.resume().catch(function () {});
      var b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0);
    }
    if (window.speechSynthesis) {
      try { var u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) {}
      pickVoice();
    }
    unlocked = true;
  }
  function pickVoice() {
    if (!window.speechSynthesis) return;
    var vs = speechSynthesis.getVoices() || [];
    voice = vs.filter(function (v) { return /en-GB/i.test(v.lang) && /female|Serena|Kate|Martha|Google UK English Female/i.test(v.name); })[0] ||
      vs.filter(function (v) { return /en-GB/i.test(v.lang); })[0] || vs.filter(function (v) { return /^en/i.test(v.lang); })[0] || null;
  }
  if (window.speechSynthesis) speechSynthesis.onvoiceschanged = pickVoice;

  // Each alert has its own sound, so you can tell them apart without looking.
  var TONES = {
    off: [[660, 0, .22], [520, .28, .22], [400, .56, .38]],        // falling: wrong way
    turn: [[587, 0, .14], [880, .18, .22]],                      // rising: turn coming
    back: [[523, 0, .12], [659, .14, .12], [784, .28, .26]],     // happy: back on route
    ok: [[784, 0, .09]],                                         // tiny tick: you took the turn right
    done: [[523, 0, .15], [659, .17, .15], [784, .34, .15], [1047, .51, .4]]
  };
  function tone(name) {
    if (!settings.sound) return;
    var c = audio(); if (!c || !TONES[name]) return;
    if (c.state === 'suspended') c.resume().catch(function () {});
    var now = c.currentTime + 0.02;
    TONES[name].forEach(function (n) {
      var o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = n[0];
      g.gain.setValueAtTime(0.0001, now + n[1]);
      g.gain.exponentialRampToValueAtTime(0.6, now + n[1] + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + n[1] + n[2]);
      o.connect(g); g.connect(c.destination);
      o.start(now + n[1]); o.stop(now + n[1] + n[2] + 0.05);
    });
  }
  var lastSaid = '', lastSaidAt = 0;
  function say(text, opts) {
    if (!settings.speech || !text) return;
    var nativeVoice = window.WRNative && WRNative.isNative;
    if (!nativeVoice && !window.speechSynthesis) return;
    var now = Date.now();
    if (text === lastSaid && now - lastSaidAt < 8000) return; // don't repeat ourselves
    lastSaid = text; lastSaidAt = now;
    if (window.WRNative && WRNative.speak(text, opts && opts.interrupt)) return;
    try {
      if (opts && opts.interrupt) speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(text);
      if (!voice) pickVoice();
      if (voice) u.voice = voice;
      u.lang = (voice && voice.lang) || 'en-GB'; u.rate = 0.98; u.volume = 1;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  var PATTERNS = { off: [500, 200, 500, 200, 500], turn: [150, 120, 150], back: [120], ok: [40], done: [200, 100, 200, 100, 400] };
  function vibrate(name) {
    if (!settings.vibrate) return;
    if (window.WRNative && WRNative.haptics(PATTERNS[name])) return;
    try { if (navigator.vibrate) navigator.vibrate(PATTERNS[name] || [100]); } catch (e) {}
  }
  function notify(title, body, name) {
    if (window.WRNative && WRNative.notify(title, body, name)) return;
    if (!settings.notify || !('Notification' in window) || Notification.permission !== 'granted') return;
    var opts = { body: body, tag: 'walk-route', renotify: true, vibrate: PATTERNS[name] || [100], icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', silent: name === 'ok' };
    if (navigator.serviceWorker && navigator.serviceWorker.ready) {
      navigator.serviceWorker.ready.then(function (reg) { reg.showNotification(title, opts); }).catch(function () {});
    } else { try { new Notification(title, opts); } catch (e) {} }
  }
  /** One call per event: sound + vibration + spoken words + notification. */
  function alert(name, opts) {
    opts = opts || {};
    tone(name); vibrate(name);
    if (opts.say) say(opts.say, { interrupt: name === 'off' });
    if (opts.title) notify(opts.title, opts.body || opts.say || '', name);
  }
  function canNotify() { return (window.WRNative && WRNative.isNative) || ('Notification' in window); }
  function requestNotify() {
    if (window.WRNative && WRNative.isNative) return WRNative.requestNotify();
    if (!('Notification' in window)) return Promise.resolve('unsupported');
    if (Notification.permission === 'granted') return Promise.resolve('granted');
    return Notification.requestPermission();
  }

  window.WRAlerts = {
    unlock: unlock, tone: tone, say: say, vibrate: vibrate, notify: notify, alert: alert,
    canVibrate: function () { return !!(navigator.vibrate || (window.WRNative && WRNative.isNative)); },
    canSpeak: function () { return !!window.speechSynthesis || !!(window.WRNative && WRNative.isNative); }, canNotify: canNotify, requestNotify: requestNotify,
    set: function (s) { Object.assign(settings, s); }, settings: settings, isUnlocked: function () { return unlocked; }
  };
})();
