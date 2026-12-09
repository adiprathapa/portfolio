(function () {
  var STORAGE_KEY = 'adi-portfolio-arcade-v1';
  var TOKEN_KEY = 'adi-portfolio-arcade-token-v1';
  var DAILY_STORAGE_KEY = 'adi-portfolio-404-daily-v1';
  var SOUND_KEY = 'adi-portfolio-arcade-sound-v1';
  var audioCtx = null;
  var noiseBuf = null;

  function getAudioCtx() {
    try {
      if (localStorage.getItem(SOUND_KEY) !== '1') return null;
      if (!audioCtx) {
        var Ctor = window.AudioContext || window.webkitAudioContext;
        if (!Ctor) return null;
        audioCtx = new Ctor();
      }
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
      return audioCtx;
    } catch (e) { return null; }
  }

  function playWhoosh(speed) {
    try {
      var c = getAudioCtx();
      if (!c) return;
      if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
        noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
        var d = noiseBuf.getChannelData(0);
        for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      var v = Math.min(1, Math.max(0.05, (Math.abs(speed || 600) - 80) / 1800));
      var dur = 0.11 + (1 - v) * 0.07;
      var now = c.currentTime;
      var src = c.createBufferSource();
      src.buffer = noiseBuf;
      var flt = c.createBiquadFilter();
      flt.type = 'bandpass';
      flt.Q.setValueAtTime(1.6 + v * 1.8, now);
      flt.frequency.setValueAtTime(260 + v * 460, now);
      flt.frequency.exponentialRampToValueAtTime(720 + v * 1680, now + dur * 0.35);
      flt.frequency.exponentialRampToValueAtTime(240 + v * 280, now + dur);
      var g = c.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.06 + v * 0.12, now + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      src.connect(flt);
      flt.connect(g);
      g.connect(c.destination);
      src.start(now);
      src.stop(now + dur + 0.015);
    } catch (e) {}
  }

  // --- Claude Debussy: Clair de Lune (1905, Public Domain) — Felt Grand Piano ---
  // Each point pickup plays the next voiced chord/note of Clair de Lune in D-flat major
  var pianoBus = null;
  var pianoDelayA = null;
  var pianoDelayB = null;
  var clairIdx = 0;
  var soundBtn = null;

  function midiToHz(m) {
    return 440 * Math.pow(2, (m - 69) / 12);
  }

  // Exact 1905 E. Fromont Urtext transcription of Debussy's Clair de Lune (D-flat major, 9/8)
  // Each pickup triggers the next authentic musical gesture:
  //   { lh: [bass/chord MIDI...], seq: [[dtSec, [rh MIDI...], durSec, amp], ...] }
  // Gesture timing scales smoothly with runner speed so the music accelerates as the run speeds up!
  var CLAIR_GESTURES = [
    // m.1: pp pickup F4+Ab4 -> iconic F5+Ab5
    { lh: [], seq: [[0.0, [65, 68], 1.6, 0.085], [0.16, [77, 80], 2.4, 0.165]] },
    // m.1-2: Db5+F5 held
    { lh: [65, 68], seq: [[0.0, [73, 77], 2.5, 0.16]] },
    // m.2: Eb5+C5 -> F5+Db5 -> Eb5+C5 (over Gb4+A4)
    { lh: [66, 69], seq: [[0.0, [72, 75], 0.55, 0.145], [0.17, [73, 77], 0.55, 0.155], [0.34, [72, 75], 2.1, 0.16]] },
    // m.3: Eb5+C5 -> Db5+Bb4 -> Eb5+C5 -> F5+Db5 (over F4+Ab4)
    { lh: [65, 68], seq: [[0.0, [72, 75], 0.48, 0.14], [0.16, [70, 73], 0.48, 0.145], [0.32, [72, 75], 0.52, 0.15], [0.49, [73, 77], 1.8, 0.16]] },
    // m.4: Db5+Bb4 -> C5+Ab4 -> Db5+Bb4 -> C5+Ab4 (over Eb4+Gb4)
    { lh: [63, 66], seq: [[0.0, [70, 73], 0.48, 0.14], [0.16, [68, 72], 0.48, 0.145], [0.32, [70, 73], 0.48, 0.15], [0.48, [68, 72], 2.1, 0.16]] },
    // m.5a: C5 -> Bb4 -> C5 -> Bb4 -> Eb5 (over Db4+Eb4+Gb4)
    { lh: [61, 63, 66], seq: [[0.0, [72], 0.45, 0.145], [0.15, [70], 0.45, 0.14], [0.30, [72], 0.45, 0.15], [0.45, [70], 0.45, 0.145], [0.60, [75], 1.4, 0.165]] },
    // m.5b: Bb4 -> Ab4 -> Bb4 -> Ab4 (over C4+Eb4+Gb4)
    { lh: [60, 63, 66], seq: [[0.0, [70], 0.45, 0.145], [0.16, [68], 0.45, 0.14], [0.32, [70], 0.45, 0.15], [0.48, [68], 1.8, 0.155]] },
    // m.6: Ab4 -> Gb4 -> Ab4 -> Gb4 -> F4 (over Bb3+Db4+Eb4)
    { lh: [58, 61, 63], seq: [[0.0, [68], 0.45, 0.145], [0.16, [66], 0.45, 0.14], [0.32, [68], 0.45, 0.145], [0.48, [66], 0.8, 0.145], [0.68, [65], 1.8, 0.15]] },
    // m.7a: F4 -> Gb4 -> F4 -> Bb4 (over Ab3+Bb3+Db4)
    { lh: [56, 58, 61], seq: [[0.0, [65], 0.45, 0.14], [0.16, [66], 0.45, 0.145], [0.32, [65], 0.45, 0.14], [0.48, [70], 1.4, 0.155]] },
    // m.7b: F4 -> Eb4 -> F4 -> Eb4 (over Gb3+Bb3+Db4)
    { lh: [54, 58, 61], seq: [[0.0, [65], 0.45, 0.14], [0.16, [63], 0.45, 0.14], [0.32, [65], 0.45, 0.145], [0.48, [63], 1.6, 0.15]] },
    // m.8: Eb4 -> Db4 -> Eb4 -> Db4 -> C4 (warm cadence)
    { lh: [53, 56, 58], seq: [[0.0, [63], 0.45, 0.14], [0.16, [61], 0.45, 0.14], [0.32, [63], 0.45, 0.145], [0.48, [61], 0.85, 0.145], [0.68, [60], 2.0, 0.15]] },

    // mm. 9-14: Lush octave-doubled repeat with deep bass
    // m.9: Db3+Ab3 -> F5+Ab5 -> Db5+F5
    { lh: [49, 56, 65], seq: [[0.0, [77, 80], 1.6, 0.175], [0.34, [73, 77], 2.1, 0.165]] },
    // m.10: Db5+F5 -> Eb5 -> F5 -> Eb5 (over Gb2+Db3+Gb3+Bb3)
    { lh: [42, 49, 54, 58], seq: [[0.0, [73, 77], 0.48, 0.155], [0.16, [75], 0.48, 0.16], [0.32, [77], 0.48, 0.165], [0.48, [75], 2.0, 0.165]] },
    // m.11: Eb5 -> Db5 -> Eb5 -> Ab5 -> F5 (over F2+Db3+F3+Ab3)
    { lh: [41, 49, 53, 56], seq: [[0.0, [75], 0.45, 0.155], [0.15, [73], 0.45, 0.155], [0.30, [75], 0.45, 0.16], [0.46, [68, 73, 80], 1.4, 0.18], [0.74, [65, 73, 77], 1.9, 0.17]] },
    // m.12: F5 -> Eb5 -> F5 -> Eb5 -> Db5 (over Gb2+Db3+Gb3+Bb3)
    { lh: [42, 49, 54, 58], seq: [[0.0, [77], 0.45, 0.16], [0.15, [75], 0.45, 0.155], [0.30, [77], 0.45, 0.16], [0.46, [75], 0.85, 0.16], [0.68, [73], 2.0, 0.165]] },
    // m.13: Db5 -> Eb5 -> Bb5 -> Ab5 -> F5 (soaring climax)
    { lh: [44, 53, 59], seq: [[0.0, [73], 0.45, 0.16], [0.16, [75], 0.45, 0.165], [0.32, [70, 82], 0.9, 0.185], [0.54, [68, 80], 1.0, 0.18], [0.76, [65, 77], 1.8, 0.17]] },
    // m.14: F5 -> Eb5 -> F5 -> Eb5 -> Db5 -> Bb4
    { lh: [46, 53, 58], seq: [[0.0, [77], 0.42, 0.16], [0.14, [75], 0.42, 0.155], [0.28, [77], 0.42, 0.16], [0.42, [75], 0.48, 0.155], [0.58, [73], 0.65, 0.155], [0.74, [70], 2.0, 0.16]] },

    // mm. 27-32: Un poco mosso — famous shimmering 16th-note D-flat moonlight arpeggios!
    // m.27a: Db3-Ab3-Db4-F4-Ab4-Db5 + F5+Ab5
    { lh: [49], seq: [[0.0, [56, 77, 80], 1.7, 0.155], [0.09, [61], 1.5, 0.095], [0.18, [65], 1.5, 0.10], [0.27, [68], 1.5, 0.11], [0.36, [73], 1.6, 0.12]] },
    // m.27b: F2-C3-F3-Ab3-C4-F4 + Ab5+Cb6 -> Db6
    { lh: [41], seq: [[0.0, [48, 80, 83], 1.6, 0.16], [0.09, [53], 1.4, 0.095], [0.18, [56], 1.4, 0.10], [0.27, [60], 1.4, 0.11], [0.36, [65, 85], 1.9, 0.165]] },
    // m.29: Db3 arpeggio + F5+Db6 -> Ab5+Eb6 -> Db6+F6
    { lh: [49], seq: [[0.0, [56, 65, 73], 1.5, 0.15], [0.10, [61], 1.4, 0.095], [0.20, [68, 75], 1.5, 0.16], [0.32, [73, 77], 1.9, 0.17]] },
    // m.30: Eb3-Bb3-Eb4-G4-Bb4-Eb5 + G5 -> F5 -> Db5
    { lh: [51], seq: [[0.0, [58, 75, 79], 1.4, 0.16], [0.11, [63], 1.3, 0.10], [0.22, [67, 73, 77], 1.4, 0.16], [0.35, [70, 73], 1.8, 0.155]] },
    // m.31: Ab2-Eb3-Gb3-Bb3-C4-Gb4 + Bb4 -> C5 -> F5
    { lh: [44], seq: [[0.0, [51, 70], 1.5, 0.15], [0.09, [54], 1.3, 0.095], [0.18, [58], 1.3, 0.10], [0.27, [60, 72], 1.4, 0.155], [0.38, [66, 77], 2.0, 0.17]] },
    // m.33-34: Eb3-Bb3-Eb4-Gb4-Bb4 + Gb5 -> F5 -> Eb5 -> Bb5 -> Ab5 (resolves back to m.1!)
    { lh: [51], seq: [[0.0, [58, 78], 1.4, 0.165], [0.11, [63, 77], 1.4, 0.155], [0.22, [66, 75], 1.4, 0.155], [0.34, [70, 82], 1.6, 0.175], [0.48, [68, 80], 2.3, 0.17]] }
  ];

  function ensurePianoBus(c) {
    if (pianoBus && pianoBus.context === c) return pianoBus;
    pianoBus = c.createGain();
    pianoBus.gain.setValueAtTime(1.0, c.currentTime);
    var dry = c.createGain();
    dry.gain.value = 0.80;
    pianoBus.connect(dry);
    dry.connect(c.destination);

    // Dual-tap warm concert-hall sustain reverb
    pianoDelayA = c.createDelay(1.0);
    pianoDelayA.delayTime.value = 0.19;
    var fbA = c.createGain();
    fbA.gain.value = 0.28;
    var dampA = c.createBiquadFilter();
    dampA.type = 'lowpass';
    dampA.frequency.value = 1800;
    var wetA = c.createGain();
    wetA.gain.value = 0.24;
    pianoBus.connect(pianoDelayA);
    pianoDelayA.connect(dampA);
    dampA.connect(fbA);
    fbA.connect(pianoDelayA);
    dampA.connect(wetA);
    wetA.connect(c.destination);

    pianoDelayB = c.createDelay(1.0);
    pianoDelayB.delayTime.value = 0.34;
    var fbB = c.createGain();
    fbB.gain.value = 0.24;
    var dampB = c.createBiquadFilter();
    dampB.type = 'lowpass';
    dampB.frequency.value = 1300;
    var wetB = c.createGain();
    wetB.gain.value = 0.22;
    pianoBus.connect(pianoDelayB);
    pianoDelayB.connect(dampB);
    dampB.connect(fbB);
    fbB.connect(pianoDelayB);
    dampB.connect(wetB);
    wetB.connect(c.destination);
    return pianoBus;
  }

  function schedulePianoNote(c, bus, midi, t0, dur, amp) {
    var freq = midiToHz(midi);
    var lpf = c.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.Q.value = 0.7;
    var bright = Math.min(4600, 1800 + (midi - 48) * 65);
    lpf.frequency.setValueAtTime(bright, t0);
    lpf.frequency.exponentialRampToValueAtTime(620, t0 + dur * 0.75);

    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(amp, t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(amp * 0.42, t0 + 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    // Detuned unison strings (triangle + sine blend) for authentic acoustic piano shimmer
    var o1 = c.createOscillator();
    o1.type = 'triangle';
    o1.frequency.setValueAtTime(freq * 0.9993, t0);
    var o1b = c.createOscillator();
    o1b.type = 'sine';
    o1b.frequency.setValueAtTime(freq * 1.0007, t0);
    var g1b = c.createGain();
    g1b.gain.setValueAtTime(0.65, t0);

    // 2nd & 3rd harmonics decaying faster than fundamental (real piano string physics)
    var o2 = c.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2, t0);
    var g2 = c.createGain();
    g2.gain.setValueAtTime(0.28, t0);
    g2.gain.exponentialRampToValueAtTime(0.008, t0 + dur * 0.38);

    var o3 = c.createOscillator();
    o3.type = 'sine';
    o3.frequency.setValueAtTime(freq * 3, t0);
    var g3 = c.createGain();
    g3.gain.setValueAtTime(0.11, t0);
    g3.gain.exponentialRampToValueAtTime(0.002, t0 + dur * 0.2);

    o1.connect(lpf);
    o1b.connect(g1b);
    g1b.connect(lpf);
    o2.connect(g2);
    g2.connect(lpf);
    o3.connect(g3);
    g3.connect(lpf);
    lpf.connect(g);
    g.connect(bus);

    o1.start(t0);
    o1b.start(t0);
    o2.start(t0);
    o3.start(t0);
    o1.stop(t0 + dur + 0.05);
    o1b.stop(t0 + dur + 0.05);
    o2.stop(t0 + dur + 0.05);
    o3.stop(t0 + dur + 0.05);
  }

  function playClairGesture(lv, boost) {
    try {
      var c = getAudioCtx();
      if (!c) return;
      var bus = ensurePianoBus(c);
      var g = CLAIR_GESTURES[clairIdx];
      clairIdx = (clairIdx + 1) % CLAIR_GESTURES.length;
      var now = c.currentTime;
      // Gently accelerate piano phrasing as the runner speeds up through levels
      var tempoScale = Math.max(0.55, 1.0 - ((lv || 1) - 1) * 0.09);
      // Soft warm left-hand harmonic bed
      for (var b = 0; b < g.lh.length; b++) {
        schedulePianoNote(c, bus, g.lh[b], now + b * 0.014, 2.1 * tempoScale + 0.5, 0.055);
      }
      // Expressive right-hand melody/turn/arpeggio gesture
      for (var s = 0; s < g.seq.length; s++) {
        var step = g.seq[s];
        var t0 = now + step[0] * tempoScale;
        var notes = step[1];
        var dur = Math.max(0.42, step[2] * tempoScale);
        var amp = step[3] * (boost ? 1.12 : 1.0);
        for (var n = 0; n < notes.length; n++) {
          // Highest note in the chord sings slightly louder than inner harmony
          var isTop = n === notes.length - 1;
          schedulePianoNote(c, bus, notes[n], t0 + n * 0.008, dur, isTop ? amp : amp * 0.62);
        }
      }
    } catch (e) {}
  }

  function playWinChime() {
    try {
      var c = getAudioCtx();
      if (!c) return;
      var bus = ensurePianoBus(c);
      var now = c.currentTime;
      var chord = [49, 56, 61, 65, 68, 73, 77];
      for (var i = 0; i < chord.length; i++) {
        schedulePianoNote(c, bus, chord[i], now + i * 0.06, 1.5, 0.095);
      }
    } catch (e) {}
  }

  function isSoundOn() {
    try { return localStorage.getItem(SOUND_KEY) === '1'; } catch (e) { return false; }
  }

  function syncSoundButton() {
    if (!soundBtn) return;
    var on = isSoundOn();
    soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    soundBtn.textContent = on ? 'Sound: On' : 'Sound: Off';
    if (on) {
      soundBtn.style.background = '#0671A4';
      soundBtn.style.color = '#ffffff';
      soundBtn.style.borderColor = '#0671A4';
    } else {
      soundBtn.style.background = 'rgba(255, 255, 255, 0.85)';
      soundBtn.style.color = '#0671A4';
      soundBtn.style.borderColor = 'rgba(6, 113, 164, 0.22)';
    }
  }

  function toggleSound() {
    var next = !isSoundOn();
    try { localStorage.setItem(SOUND_KEY, next ? '1' : '0'); } catch (e) {}
    syncSoundButton();
    if (next) {
      clairIdx = 0;
      playClairGesture(1, false);
    }
  }

  function getUtcDateKey() {
    var d = new Date();
    var y = d.getUTCFullYear();
    var m = d.getUTCMonth() + 1;
    var day = d.getUTCDate();
    return y + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }

  function hashSeed(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function readDailyBest(dateKey) {
    try {
      var raw = localStorage.getItem(DAILY_STORAGE_KEY);
      if (!raw) return 0;
      var parsed = JSON.parse(raw);
      return parsed && parsed.date === dateKey && typeof parsed.best === 'number' ? parsed.best : 0;
    } catch (e) { return 0; }
  }

  function saveDailyBest(dateKey, pts) {
    if (pts <= 0) return;
    try {
      var prev = readDailyBest(dateKey);
      if (pts > prev) {
        localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ date: dateKey, best: pts }));
      }
    } catch (e) {}
  }

  function getPlayerToken() {
    try {
      var existing = localStorage.getItem(TOKEN_KEY);
      if (existing && existing.length >= 12) return existing;
      var created = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
        ? crypto.randomUUID()
        : 'p-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + '-' + Math.random().toString(36).slice(2);
      localStorage.setItem(TOKEN_KEY, created);
      return created;
    } catch (e) {
      return 'ephemeral-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    }
  }
  var overlay = document.getElementById('runner-overlay');
  var canvas = document.getElementById('runner-canvas');
  if (!overlay || !canvas) return;
  var ctx = canvas.getContext('2d');
  var capooEl = document.getElementById('runner-capoo');
  var scoreEl = document.getElementById('runner-score');
  var levelEl = document.getElementById('runner-level');
  var comboEl = document.getElementById('runner-combo');
  var timeEl = document.getElementById('runner-time');
  var bestEl = document.getElementById('runner-best');
  var modal = document.getElementById('runner-modal');
  var modalTitle = document.getElementById('modal-title');
  var modalSub = document.getElementById('modal-sub');
  var modalScore = document.getElementById('modal-score');
  var modalLevel = document.getElementById('modal-level');
  var modalTime = document.getElementById('modal-time');

  var prefersReducedMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var searchParams = new URLSearchParams(window.location.search);
  var dailyMode = searchParams.get('daily') === '1';
  var dailyDateKey = getUtcDateKey();
  var waveRng = Math.random;
  var dailyBtn = null;

  (function mountDailyToggle() {
    var exitBtn = document.getElementById('runner-exit');
    if (!exitBtn || !exitBtn.parentNode) return;
    var group = document.createElement('div');
    group.className = 'runner-actions';

    dailyBtn = document.createElement('button');
    dailyBtn.type = 'button';
    dailyBtn.id = 'runner-daily-toggle';
    dailyBtn.className = 'runner-exit';
    dailyBtn.title = 'Toggle Daily Run (deterministic UTC-date obstacle stream)';

    soundBtn = document.createElement('button');
    soundBtn.type = 'button';
    soundBtn.id = 'runner-sound-toggle';
    soundBtn.className = 'runner-exit';
    soundBtn.title = 'Toggle Clair de Lune pickup piano & foley (M)';

    exitBtn.parentNode.insertBefore(group, exitBtn);
    group.appendChild(soundBtn);
    group.appendChild(dailyBtn);
    group.appendChild(exitBtn);

    soundBtn.addEventListener('click', toggleSound);

    dailyBtn.addEventListener('click', function () {
      dailyMode = !dailyMode;
      syncDailyButton();
      startRun();
    });
  })();

  syncSoundButton();

  function syncDailyButton() {
    if (!dailyBtn) return;
    dailyDateKey = getUtcDateKey();
    dailyBtn.setAttribute('aria-pressed', dailyMode ? 'true' : 'false');
    if (dailyMode) {
      dailyBtn.textContent = 'Daily · ' + dailyDateKey;
      dailyBtn.style.background = '#0671A4';
      dailyBtn.style.color = '#ffffff';
      dailyBtn.style.borderColor = '#0671A4';
    } else {
      dailyBtn.textContent = 'Daily';
      dailyBtn.style.background = 'rgba(255, 255, 255, 0.85)';
      dailyBtn.style.color = '#0671A4';
      dailyBtn.style.borderColor = 'rgba(6, 113, 164, 0.22)';
    }
  }
  syncDailyButton();

  var running = false;
  var rafId = null;
  var lane = 1;
  var playerY = 0;
  var playerVy = 0;
  var score = 0;
  var combo = 0;
  var shield = false;
  var invulnUntil = 0;
  var shakeMag = 0;
  var startedAt = 0;
  var lastT = 0;
  var spawnTimer = 0;
  var lastSafeLane = 1;
  var waveCount = 0;
  var items = [];
  var trail = [];
  var ghosts = [];
  var particles = [];
  var popups = [];
  var windLines = [];
  var lanePulse = [0, 0, 0];
  var hopSquash = 0;
  var sparkTimer = 0;
  var w = 0, h = 0;
  var pointerStartY = null;
  var activeRunTicket = null;
  var runTicketSeq = 0;
  var pendingRunTicket = null;

  function requestRunTicket() {
    activeRunTicket = null;
    if (typeof fetch !== 'function') {
      pendingRunTicket = null;
      return;
    }
    var seq = ++runTicketSeq;
    var req = fetch('/api/leaderboard', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'start',
        game: 'notfound',
        token: getPlayerToken(),
      }),
    })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (data) {
        if (seq !== runTicketSeq) return null;
        if (
          data &&
          data.mode === 'global' &&
          typeof data.runId === 'string' &&
          data.runId.length > 0 &&
          typeof data.seed === 'number' &&
          typeof data.issuedAt === 'number' &&
          typeof data.mac === 'string' &&
          data.mac.length > 0
        ) {
          var ticket = {
            runId: data.runId,
            seed: data.seed,
            issuedAt: data.issuedAt,
            mac: data.mac,
          };
          activeRunTicket = ticket;
          return ticket;
        }
        return null;
      })
      .catch(function () { return null; })
      .finally(function () {
        if (pendingRunTicket === req) pendingRunTicket = null;
      });
    pendingRunTicket = req;
  }

  function fmtTime(sec) {
    var m = Math.floor(sec / 60);
    var s = Math.floor(sec % 60);
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function currentLevel(elapsedSec) {
    if (elapsedSec < 15) return 1;
    if (elapsedSec < 35) return 2;
    if (elapsedSec < 60) return 3;
    return 4;
  }

  function comboMultiplier() {
    if (combo >= 10) return 3;
    if (combo >= 5) return 2;
    return 1;
  }

  function readLocalBest() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return 0;
      var st = JSON.parse(raw);
      var initials = (st.initials || 'YOU').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'YOU';
      var best = (st.entries || []).find(function (e) { return e.game === 'notfound' && e.initials === initials; });
      return best ? best.score : 0;
    } catch (e) { return 0; }
  }

  function saveScore(pts, timeStr) {
    if (pts <= 0) return;
    var ticket = activeRunTicket;
    var pending = ticket ? null : pendingRunTicket;
    activeRunTicket = null;
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var st = raw ? JSON.parse(raw) : { initials: 'YOU', entries: [], plays: {} };
      var initials = (st.initials || 'YOU').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'YOU';
      st.plays = st.plays || {};
      st.plays.notfound = (st.plays.notfound || 0) + 1;
      var prev = (st.entries || []).find(function (e) { return e.game === 'notfound' && e.initials === initials; });
      if (!prev || pts > prev.score) {
        var date = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
        var entry = {
          id: 'local-notfound-' + Date.now(),
          game: 'notfound',
          initials: initials,
          score: pts,
          meta: timeStr,
          date: date,
          source: 'you',
        };
        st.entries = (st.entries || []).filter(function (e) { return !(e.game === 'notfound' && e.initials === initials); }).concat(entry);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
        var submitScore = function (resolvedTicket) {
          var payload = {
            game: 'notfound',
            initials: initials,
            score: pts,
            meta: timeStr,
            token: getPlayerToken(),
          };
          if (resolvedTicket) {
            payload.ticket = resolvedTicket;
          }
          fetch('/api/leaderboard', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            keepalive: true,
          }).catch(function () {});
        };
        if (ticket) {
          submitScore(ticket);
        } else if (pending) {
          pending.then(function (resolved) {
            if (resolved && activeRunTicket && activeRunTicket.runId === resolved.runId) {
              activeRunTicket = null;
            }
            submitScore(resolved);
          });
        } else {
          submitScore(null);
        }
      } else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
      }
    } catch (e) {}
  }

  function laneBaseY(idx) {
    var gap = Math.min(104, Math.max(70, h * 0.14));
    return h / 2 + (idx - 1) * gap;
  }

  var wasmSim = null;
  if (typeof WebAssembly !== 'undefined') {
    var wasmPromise = typeof WebAssembly.instantiateStreaming === 'function'
      ? WebAssembly.instantiateStreaming(fetch('/sim.wasm')).catch(function () {
          return fetch('/sim.wasm')
            .then(function (r) { return r.ok ? r.arrayBuffer() : null; })
            .then(function (buf) { return buf ? WebAssembly.instantiate(buf) : null; });
        })
      : fetch('/sim.wasm')
          .then(function (r) { return r.ok ? r.arrayBuffer() : null; })
          .then(function (buf) { return buf ? WebAssembly.instantiate(buf) : null; });
    wasmPromise
      .then(function (res) {
        if (!res) return;
        var ex = res.instance.exports;
        wasmSim = {
          laneWave: ex.runner_lane_wave,
          fillTrack: ex.runner_fill_track,
          stepParticles: ex.step_particles,
          followStep: ex.runner_follow_step,
          trackYs: new Float32Array(ex.memory.buffer, ex.track_ys_ptr(), 160),
          particles: new Float32Array(ex.memory.buffer, ex.particles_ptr(), 256 * 6),
          followOut: new Float32Array(ex.memory.buffer, ex.follow_out_ptr(), 2),
        };
      })
      .catch(function () {});
  }

  function laneWaveY(idx, xPos, timeSec) {
    if (wasmSim) return wasmSim.laneWave(idx, xPos, timeSec, h);
    var base = laneBaseY(idx);
    var wave = Math.sin(xPos * 0.0045 - timeSec * 2.4 + idx * 1.45) * 6.5;
    var micro = Math.cos(xPos * 0.009 + timeSec * 1.6 - idx) * 2.2;
    return base + wave + micro;
  }

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!running) playerY = laneBaseY(lane);
  }

  function burst(xPos, yPos, color, count) {
    for (var i = 0; i < count; i++) {
      var ang = Math.random() * Math.PI * 2;
      var spd = 70 + Math.random() * 190;
      particles.push({
        x: xPos,
        y: yPos,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: 2.5 + Math.random() * 3.5,
        color: color,
        life: 0.42 + Math.random() * 0.22,
        maxLife: 0.64,
      });
    }
  }

  function addPopup(xPos, yPos, text, color) {
    popups.push({ x: xPos, y: yPos, text: text, color: color, life: 0.78, maxLife: 0.78 });
  }

  function spawnWave(elapsedSec) {
    waveCount += 1;
    var lv = currentLevel(elapsedSec);
    // Escalating speed so the runner gets continuously faster and more exciting
    var speed = 340 + Math.min(520, elapsedSec * 8.2 + (lv - 1) * 44);

    // Randomized reachable safe lane (never monotonous, always fair at high speed)
    var candidates = [0, 1, 2].filter(function (l) {
      return lv >= 3 ? Math.abs(l - lastSafeLane) <= 1 : true;
    });
    var safeLane = candidates[Math.floor(waveRng() * candidates.length)];
    lastSafeLane = safeLane;

    var otherLanes = [0, 1, 2].filter(function (l) { return l !== safeLane; });
    var doubleWallChance = lv === 1 ? 0.0 : lv === 2 ? 0.34 : lv === 3 ? 0.54 : 0.70;
    var isDoubleWall = waveRng() < doubleWallChance;

    if (isDoubleWall) {
      for (var d = 0; d < otherLanes.length; d++) {
        items.push({ x: w + 45, lane: otherLanes[d], targetLane: otherLanes[d], kind: '404', speed: speed });
      }
    } else {
      var hazLane = otherLanes[Math.floor(waveRng() * otherLanes.length)];
      var canShift = lv >= 3 && waveRng() < (lv === 3 ? 0.34 : 0.50);
      var shiftTarget = hazLane;
      if (canShift) {
        shiftTarget = otherLanes.find(function (l) { return l !== hazLane; });
        if (shiftTarget === undefined) shiftTarget = hazLane;
      }
      items.push({
        x: w + 45,
        lane: hazLane,
        targetLane: shiftTarget,
        shiftAtX: w * (0.56 + waveRng() * 0.16),
        shifted: false,
        kind: canShift ? 'bug' : '404',
        speed: speed * (canShift ? 1.06 : 1),
      });
    }

    // Spawn a pickup in the safe lane (almost every wave so Clair de Lune flows continuously)
    var pickupRoll = waveRng();
    if (!shield && waveCount % 11 === 0 && pickupRoll < 0.75) {
      items.push({ x: w + 55, lane: safeLane, targetLane: safeLane, kind: 'shield', speed: speed });
    } else if (pickupRoll < 0.20 + lv * 0.03) {
      items.push({ x: w + 55, lane: safeLane, targetLane: safeLane, kind: 'coffee', speed: speed });
    } else {
      items.push({ x: w + 55, lane: safeLane, targetLane: safeLane, kind: 'fish', speed: speed });
    }

    // Tightening spawn interval as speed ramps up
    return Math.max(0.36, 0.90 - elapsedSec * 0.0085 - (lv - 1) * 0.055);
  }

  function setLane(nextLane) {
    var clamped = Math.max(0, Math.min(2, nextLane));
    if (clamped !== lane) {
      var playerX = Math.max(82, Math.min(220, w * 0.21));
      // Leave a soft motion ghost + dust puff where Capoo kicked off
      ghosts.push({ x: playerX, y: playerY, life: 0.24, maxLife: 0.24 });
      burst(playerX - 16, playerY + 12, 'rgba(6, 113, 164, 0.55)', 6);
      hopSquash = 1;
      lane = clamped;
      lanePulse[lane] = 1;
      playWhoosh(700);
    }
  }

  function startRun() {
    modal.classList.remove('open');
    lane = 1;
    playerY = laneBaseY(1);
    playerVy = 0;
    score = 0;
    combo = 0;
    clairIdx = 0;
    shield = false;
    invulnUntil = 0;
    shakeMag = 0;
    waveCount = 0;
    lastSafeLane = 1;
    items = [];
    trail = [];
    ghosts = [];
    particles = [];
    popups = [];
    windLines = [];
    hopSquash = 0;
    sparkTimer = 0;
    syncDailyButton();
    waveRng = dailyMode
      ? mulberry32(hashSeed('404-runner-daily:' + dailyDateKey))
      : Math.random;
    var windCount = prefersReducedMotion ? 0 : 14;
    for (var i = 0; i < windCount; i++) {
      windLines.push({ x: Math.random() * w, y: Math.random() * h, len: 36 + Math.random() * 70, spd: 180 + Math.random() * 240 });
    }
    startedAt = performance.now();
    lastT = startedAt;
    spawnTimer = 0.25;
    requestRunTicket();
    scoreEl.textContent = '0';
    levelEl.textContent = '1';
    comboEl.textContent = 'x1';
    timeEl.textContent = '0:00';
    bestEl.textContent = String(dailyMode ? readDailyBest(dailyDateKey) : readLocalBest());
    if (capooEl) {
      var startX = Math.max(82, Math.min(220, w * 0.21));
      var capooW = w <= 760 ? 58 : 72;
      var capooH = capooW * 0.76;
      capooEl.style.display = 'block';
      capooEl.style.opacity = '1';
      capooEl.style.filter = 'drop-shadow(0 8px 10px rgba(6, 113, 164, 0.25))';
      capooEl.style.transform =
        'translate3d(' + (startX - capooW / 2).toFixed(1) + 'px, ' + (playerY - capooH / 2).toFixed(1) + 'px, 0) scale(-1, 1)';
    }
    running = true;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(loop);
  }

  function endRun() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    var elapsedSec = (performance.now() - startedAt) / 1000;
    var tStr = fmtTime(elapsedSec);
    var lv = currentLevel(elapsedSec);
    var prevBest = readLocalBest();
    var prevDailyBest = dailyMode ? readDailyBest(dailyDateKey) : 0;
    saveScore(score, tStr);
    if (dailyMode) {
      saveDailyBest(dailyDateKey, score);
      bestEl.textContent = String(Math.max(score, prevDailyBest));
      var isDailyBest = score > prevDailyBest && score > 0;
      if (isDailyBest) playWinChime();
      modalTitle.textContent = isDailyBest ? 'New Daily Best!' : 'Daily Run Complete';
      modalSub.textContent = 'Daily ' + dailyDateKey + ' · Capoo survived ' + tStr + ' through Level ' + lv + '.';
    } else {
      bestEl.textContent = String(Math.max(score, prevBest));
      var isPersonalBest = score > prevBest && score > 0;
      if (isPersonalBest) playWinChime();
      modalTitle.textContent = isPersonalBest ? 'New Personal Best!' : 'Run Complete';
      modalSub.textContent = 'Capoo survived ' + tStr + ' through Level ' + lv + '.';
    }
    modalScore.textContent = String(score);
    modalLevel.textContent = String(lv);
    modalTime.textContent = tStr;
    modal.classList.add('open');
  }

  function drawFish(xPos, yPos) {
    ctx.save();
    ctx.translate(xPos, yPos);
    ctx.fillStyle = '#0671A4';
    // Soft outer halo instead of GPU-stalling shadowBlur
    ctx.fillStyle = 'rgba(6, 113, 164, 0.14)';
    ctx.beginPath();
    ctx.ellipse(2, 0, 17, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0671A4';
    // Body
    ctx.beginPath();
    ctx.ellipse(-2, 0, 12, 7.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Tail fin
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(16, -6.5);
    ctx.lineTo(16, 6.5);
    ctx.closePath();
    ctx.fill();
    // Cute white eye
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-7, -1.5, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(-7.5, -1.5, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawCoffee(xPos, yPos, timeSec) {
    ctx.save();
    ctx.translate(xPos, yPos + Math.sin(timeSec * 5 + xPos * 0.02) * 2.5);
    ctx.fillStyle = 'rgba(202, 138, 4, 0.16)';
    ctx.beginPath();
    ctx.arc(0, 1, 18, 0, Math.PI * 2);
    ctx.fill();
    // Cup body
    ctx.fillStyle = '#CA8A04';
    ctx.beginPath();
    ctx.roundRect(-9, -6, 18, 15, [2, 2, 5, 5]);
    ctx.fill();
    // Cup handle
    ctx.strokeStyle = '#CA8A04';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(9, 1, 4.5, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    // Steam wisps
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(202, 138, 4, 0.7)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-3, -10);
    ctx.quadraticCurveTo(-5, -13, -3, -16);
    ctx.moveTo(3, -10);
    ctx.quadraticCurveTo(5, -13, 3, -16);
    ctx.stroke();
    ctx.restore();
  }

  function drawShieldPickup(xPos, yPos, timeSec) {
    ctx.save();
    ctx.translate(xPos, yPos);
    var pulse = 1 + Math.sin(timeSec * 6) * 0.08;
    ctx.scale(pulse, pulse);
    ctx.fillStyle = 'rgba(26, 159, 212, 0.18)';
    ctx.strokeStyle = '#0671A4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Inner sparkle
    ctx.fillStyle = '#0671A4';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(2.2, -2.2);
    ctx.lineTo(7, 0);
    ctx.lineTo(2.2, 2.2);
    ctx.lineTo(0, 7);
    ctx.lineTo(-2.2, 2.2);
    ctx.lineTo(-7, 0);
    ctx.lineTo(-2.2, -2.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function draw404Pill(xPos, yPos) {
    ctx.save();
    ctx.translate(xPos, yPos);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.14)';
    ctx.beginPath();
    ctx.roundRect(-25, -16, 50, 32, 12);
    ctx.fill();
    ctx.fillStyle = '#DC2626';
    ctx.beginPath();
    ctx.roundRect(-22, -13, 44, 26, 9);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 12px Poppins, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('404', 0, 0.5);
    ctx.restore();
  }

  function drawGlitchBug(item, xPos, yPos, timeSec) {
    // Telegraph curved shift path before shifting
    if (!item.shifted && item.targetLane !== item.lane && item.x > item.shiftAtX) {
      var endY = laneWaveY(item.targetLane, item.shiftAtX - 40, timeSec);
      ctx.save();
      ctx.setLineDash([4, 5]);
      ctx.strokeStyle = 'rgba(147, 51, 234, 0.45)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(xPos, yPos);
      ctx.quadraticCurveTo(item.shiftAtX, yPos, item.shiftAtX - 40, endY);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(xPos, yPos);
    ctx.fillStyle = 'rgba(147, 51, 234, 0.16)';
    ctx.beginPath();
    ctx.roundRect(-24, -16, 48, 32, 12);
    ctx.fill();
    ctx.fillStyle = '#7C3AED';
    ctx.beginPath();
    ctx.roundRect(-21, -13, 42, 26, 9);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 11px Poppins, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BUG', 0, 0.5);
    ctx.restore();
  }

  function loop(t) {
    if (!running) return;
    var dt = Math.min(0.05, (t - lastT) / 1000);
    lastT = t;
    var elapsedSec = (t - startedAt) / 1000;
    var lv = currentLevel(elapsedSec);
    timeEl.textContent = fmtTime(elapsedSec);
    levelEl.textContent = String(lv);

    var playerX = Math.max(82, Math.min(220, w * 0.21));
    var targetY = laneWaveY(lane, playerX, elapsedSec);
    if (wasmSim) {
      wasmSim.followStep(playerY, targetY, dt);
      playerY = wasmSim.followOut[0];
      playerVy = wasmSim.followOut[1];
    } else {
      var prevY = playerY;
      playerY += (targetY - playerY) * Math.min(1, dt * 16);
      playerVy = (playerY - prevY) / Math.max(0.001, dt);
    }
    hopSquash = Math.max(0, hopSquash - dt * 5.2);

    // Emit extra motion ghosts when moving quickly between lanes
    if (Math.abs(playerVy) > 260 && Math.random() < 0.45) {
      ghosts.push({ x: playerX, y: playerY, life: 0.2, maxLife: 0.2 });
    }
    for (var gi = ghosts.length - 1; gi >= 0; gi--) {
      ghosts[gi].x -= (260 + lv * 35) * dt;
      ghosts[gi].life -= dt;
      if (ghosts[gi].life <= 0) ghosts.splice(gi, 1);
    }

    // Stream combo speed sparkles behind Capoo at x2 / x3
    var multNow = comboMultiplier();
    sparkTimer -= dt;
    if (multNow >= 2 && sparkTimer <= 0) {
      sparkTimer = multNow >= 3 ? 0.045 : 0.085;
      particles.push({
        x: playerX - 24,
        y: playerY + (Math.random() - 0.5) * 26,
        vx: -(140 + Math.random() * 110),
        vy: (Math.random() - 0.5) * 36,
        r: multNow >= 3 ? 3 : 2.2,
        color: multNow >= 3 ? '#EAB308' : '#38BDF8',
        life: 0.34,
        maxLife: 0.34,
      });
    }

    // Smooth ribbon trail behind Capoo
    trail.push({ x: playerX - 18, y: playerY + 4 });
    if (trail.length > 34) trail.shift();
    for (var ti = 0; ti < trail.length; ti++) trail[ti].x -= (340 + lv * 40) * dt;

    // Subtle speed lines
    for (var wi = 0; wi < windLines.length; wi++) {
      var wl = windLines[wi];
      wl.x -= (wl.spd + lv * 60) * dt;
      if (wl.x + wl.len < 0) {
        wl.x = w + 20;
        wl.y = Math.random() * h;
      }
    }

    for (var lp = 0; lp < 3; lp++) {
      lanePulse[lp] = Math.max(0, lanePulse[lp] - dt * 2.8);
    }

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnTimer = Math.max(0.05, spawnTimer + spawnWave(elapsedSec));
    }

    // Update & collide items
    for (var i = items.length - 1; i >= 0; i--) {
      var it = items[i];
      it.x -= it.speed * dt;
      if (it.kind === 'bug' && !it.shifted && it.x <= it.shiftAtX) {
        it.shifted = true;
        it.lane = it.targetLane;
      }
      var iy = laneWaveY(it.lane, it.x, elapsedSec);
      var dx = Math.abs(it.x - playerX);
      var dy = Math.abs(iy - playerY);

      if (dx < 32 && dy < 24) {
        if (it.kind === 'fish' || it.kind === 'coffee') {
          combo += 1;
          var mult = comboMultiplier();
          var basePts = it.kind === 'coffee' ? 3 : 1;
          var gained = basePts * mult;
          score += gained;
          scoreEl.textContent = String(score);
          comboEl.textContent = 'x' + mult;
          playClairGesture(lv, it.kind === 'coffee');
          burst(it.x, iy, it.kind === 'coffee' ? '#38BDF8' : '#0671A4', it.kind === 'coffee' ? 14 : 9);
          addPopup(it.x, iy - 16, '+' + gained, it.kind === 'coffee' ? '#B45309' : '#0671A4');
          items.splice(i, 1);
          continue;
        } else if (it.kind === 'shield') {
          shield = true;
          playClairGesture(lv, true);
          burst(it.x, iy, '#1A9FD4', 16);
          addPopup(it.x, iy - 16, 'SHIELD!', '#0671A4');
          items.splice(i, 1);
          continue;
        } else if (t > invulnUntil) {
          if (shield) {
            shield = false;
            invulnUntil = t + 900;
            shakeMag = 9;
            burst(playerX, playerY, '#1A9FD4', 18);
            addPopup(playerX, playerY - 24, 'BLOCKED!', '#0671A4');
            items.splice(i, 1);
            continue;
          } else {
            shakeMag = 14;
            burst(playerX, playerY, '#DC2626', 22);
            endRun();
            return;
          }
        }
      }
      if (it.x < -60) {
        if (it.kind === 'fish' || it.kind === 'coffee') {
          combo = 0;
          comboEl.textContent = 'x1';
        }
        items.splice(i, 1);
      }
    }

    // Update particles & popups (Rust/WASM zero-alloc integrator when loaded)
    if (wasmSim && particles.length > 0 && particles.length <= 256) {
      var pBuf = wasmSim.particles;
      var pCount = particles.length;
      for (var pw = 0; pw < pCount; pw++) {
        var wp = particles[pw];
        var off = pw * 6;
        pBuf[off] = wp.x;
        pBuf[off + 1] = wp.y;
        pBuf[off + 2] = wp.vx;
        pBuf[off + 3] = wp.vy;
        pBuf[off + 4] = wp.life;
        pBuf[off + 5] = pw;
      }
      var alive = wasmSim.stepParticles(pCount, dt, 0);
      var nextParticles = [];
      for (var pr = 0; pr < alive; pr++) {
        var roff = pr * 6;
        var orig = particles[pBuf[roff + 5] | 0];
        if (!orig) continue;
        orig.x = pBuf[roff];
        orig.y = pBuf[roff + 1];
        orig.vx = pBuf[roff + 2];
        orig.vy = pBuf[roff + 3];
        orig.life = pBuf[roff + 4];
        nextParticles.push(orig);
      }
      particles = nextParticles;
    } else {
      for (var pi = particles.length - 1; pi >= 0; pi--) {
        var p = particles[pi];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) particles.splice(pi, 1);
      }
    }
    for (var fi = popups.length - 1; fi >= 0; fi--) {
      var pop = popups[fi];
      pop.y -= 42 * dt;
      pop.life -= dt;
      if (pop.life <= 0) popups.splice(fi, 1);
    }
    shakeMag = Math.max(0, shakeMag - dt * 36);

    // Render frame
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    if (!prefersReducedMotion && shakeMag > 0.2) {
      ctx.translate((Math.random() - 0.5) * shakeMag, (Math.random() - 0.5) * shakeMag);
    }

    // Background wind lines (batched into 1 GPU stroke call)
    ctx.strokeStyle = 'rgba(6, 113, 164, 0.08)';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (var wj = 0; wj < windLines.length; wj++) {
      var line = windLines[wj];
      ctx.moveTo(line.x, line.y);
      ctx.lineTo(line.x + line.len, line.y);
    }
    ctx.stroke();

    // 3 fluid waving stream tracks (batched in Rust/WASM when loaded)
    for (var li = 0; li < 3; li++) {
      var isActive = li === lane;
      var pulseBoost = lanePulse[li];
      ctx.beginPath();
      var step = 24;
      if (wasmSim) {
        var count = wasmSim.fillTrack(li, w, h, step, elapsedSec);
        var ys = wasmSim.trackYs;
        for (var ti = 0; ti < count; ti++) {
          var tx = ti * step;
          if (ti === 0) ctx.moveTo(tx, ys[ti]);
          else ctx.lineTo(tx, ys[ti]);
        }
      } else {
        for (var sx = 0; sx <= w + step; sx += step) {
          var sy = laneWaveY(li, sx, elapsedSec);
          if (sx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        }
      }
      ctx.strokeStyle = isActive
        ? 'rgba(6, 113, 164, ' + (0.28 + pulseBoost * 0.22).toFixed(2) + ')'
        : 'rgba(6, 113, 164, 0.13)';
      ctx.lineWidth = isActive ? 2.4 + pulseBoost * 1.4 : 1.4;
      ctx.stroke();
    }

    // Smooth curved flow ribbon behind Capoo (turns golden at x3 combo!)
    if (trail.length > 2) {
      for (var k = 1; k < trail.length; k++) {
        var alpha = (k / trail.length) * (multNow >= 3 ? 0.52 : 0.36);
        ctx.beginPath();
        ctx.moveTo(trail[k - 1].x, trail[k - 1].y);
        ctx.lineTo(trail[k].x, trail[k].y);
        ctx.strokeStyle = multNow >= 3
          ? 'rgba(234, 179, 8, ' + alpha.toFixed(2) + ')'
          : shield
          ? 'rgba(26, 159, 212, ' + (alpha * 1.4).toFixed(2) + ')'
          : 'rgba(6, 113, 164, ' + alpha.toFixed(2) + ')';
        ctx.lineWidth = 2 + (k / trail.length) * (multNow >= 3 ? 5.5 : 4);
        ctx.lineCap = 'round';
        ctx.stroke();
      }
    }

    // Soft lane-switch ghost afterimages
    for (var gj = 0; gj < ghosts.length; gj++) {
      var gh = ghosts[gj];
      var ga = (gh.life / gh.maxLife) * 0.24;
      ctx.fillStyle = multNow >= 3
        ? 'rgba(234, 179, 8, ' + ga.toFixed(2) + ')'
        : 'rgba(56, 189, 248, ' + ga.toFixed(2) + ')';
      ctx.beginPath();
      ctx.ellipse(gh.x, gh.y, 24, 15, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Grounded contact shadow under Capoo (shrinks slightly mid-hop)
    var hopDist = Math.min(1, Math.abs(targetY - playerY) / 70);
    ctx.fillStyle = 'rgba(6, 113, 164, ' + (0.18 * (1 - hopDist * 0.6)).toFixed(2) + ')';
    ctx.beginPath();
    ctx.ellipse(playerX, playerY + 23, 24 * (1 - hopDist * 0.3), 5.5 * (1 - hopDist * 0.3), 0, 0, Math.PI * 2);
    ctx.fill();

    // Shield bubble around Capoo
    if (shield) {
      ctx.save();
      ctx.translate(playerX, playerY);
      ctx.fillStyle = 'rgba(26, 159, 212, 0.14)';
      ctx.strokeStyle = 'rgba(6, 113, 164, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 38, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Draw themed items
    for (var j = 0; j < items.length; j++) {
      var item = items[j];
      var yPos = laneWaveY(item.lane, item.x, elapsedSec);
      if (item.kind === 'fish') drawFish(item.x, yPos);
      else if (item.kind === 'coffee') drawCoffee(item.x, yPos, elapsedSec);
      else if (item.kind === 'shield') drawShieldPickup(item.x, yPos, elapsedSec);
      else if (item.kind === 'bug') drawGlitchBug(item, item.x, yPos, elapsedSec);
      else draw404Pill(item.x, yPos);
    }

    // Particles
    for (var pj = 0; pj < particles.length; pj++) {
      var pt = particles[pj];
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Floating score popups
    ctx.font = '600 13px Poppins, sans-serif';
    ctx.textAlign = 'center';
    for (var fj = 0; fj < popups.length; fj++) {
      var pp = popups[fj];
      ctx.globalAlpha = Math.max(0, pp.life / pp.maxLife);
      ctx.fillStyle = pp.color;
      ctx.fillText(pp.text, pp.x, pp.y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // Sync animated running Capoo sprite (flipped right, bouncy stride, squash & stretch, combo glow)
    if (capooEl) {
      var capooW = w <= 760 ? 58 : 72;
      var capooH = capooW * 0.76;
      var strideBob = Math.sin(elapsedSec * (11 + lv * 2.5)) * 2.6;
      var tilt = Math.max(-18, Math.min(18, playerVy * 0.032));
      var stretchY = 1 + hopSquash * 0.16;
      var stretchX = 1 - hopSquash * 0.1;
      var blink = t < invulnUntil && Math.floor(t / 80) % 2 === 0 ? 0.45 : 1;
      capooEl.style.opacity = String(blink);
      capooEl.style.filter = multNow >= 3
        ? 'drop-shadow(0 0 12px rgba(234, 179, 8, 0.65)) drop-shadow(0 6px 8px rgba(6, 113, 164, 0.22))'
        : multNow >= 2
        ? 'drop-shadow(0 0 10px rgba(56, 189, 248, 0.55)) drop-shadow(0 6px 8px rgba(6, 113, 164, 0.22))'
        : 'drop-shadow(0 8px 10px rgba(6, 113, 164, 0.25))';
      capooEl.style.transform =
        'translate3d(' + (playerX - capooW / 2).toFixed(1) + 'px, ' + (playerY - capooH / 2 + strideBob).toFixed(1) + 'px, 0) ' +
        'rotate(' + tilt.toFixed(1) + 'deg) scale(' + (-stretchX).toFixed(3) + ', ' + stretchY.toFixed(3) + ')';
    }

    rafId = requestAnimationFrame(loop);
  }

  function openRunner() {
    overlay.classList.add('open');
    document.body.style.overflow = 'hidden';
    resize();
    startRun();
    syncSoundButton();
  }

  function closeRunner() {
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    overlay.classList.remove('open');
    modal.classList.remove('open');
    document.body.style.overflow = '';
  }

  document.getElementById('open-runner').addEventListener('click', openRunner);
  document.getElementById('runner-exit').addEventListener('click', closeRunner);
  document.getElementById('runner-close').addEventListener('click', closeRunner);
  document.getElementById('runner-again').addEventListener('click', startRun);

  window.addEventListener('resize', function () {
    if (overlay.classList.contains('open')) resize();
  });

  window.addEventListener('keydown', function (e) {
    if (!overlay.classList.contains('open')) return;
    if (e.key === 'Escape') { closeRunner(); return; }
    if (e.key === 'd' || e.key === 'D') {
      e.preventDefault();
      dailyMode = !dailyMode;
      syncDailyButton();
      startRun();
      return;
    }
    if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      toggleSound();
      return;
    }
    if (!running && (e.key === ' ' || e.key === 'Enter')) {
      e.preventDefault();
      startRun();
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      setLane(lane - 1);
    } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
      e.preventDefault();
      setLane(lane + 1);
    }
  });

  canvas.addEventListener('pointerdown', function (e) {
    if (!running) return;
    pointerStartY = e.clientY;
    var rect = canvas.getBoundingClientRect();
    var py = e.clientY - rect.top;
    var bestLane = 0, bestDist = Infinity;
    for (var l = 0; l < 3; l++) {
      var d = Math.abs(py - laneBaseY(l));
      if (d < bestDist) { bestDist = d; bestLane = l; }
    }
    setLane(bestLane);
  });

  canvas.addEventListener('pointermove', function (e) {
    if (!running || pointerStartY === null) return;
    var delta = e.clientY - pointerStartY;
    if (Math.abs(delta) > 34) {
      setLane(lane + (delta > 0 ? 1 : -1));
      pointerStartY = e.clientY;
    }
  });

  window.addEventListener('pointerup', function () { pointerStartY = null; });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && running) {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (!document.hidden && running && !rafId) {
      lastT = performance.now();
      rafId = requestAnimationFrame(loop);
    }
  });

  if (searchParams.get('play') === '1') {
    openRunner();
  }
})();
