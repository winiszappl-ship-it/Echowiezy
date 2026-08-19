/* ============================================================
   ECHO WIEŻY — prototyp (czysty JS, bez zależności)

   Poziomy 1-3 są zaprojektowane ręcznie, od 4. w górę generowane
   proceduralnie z ziarna (seed) i sprawdzane algorytmem BFS pod kątem
   przechodniości, zanim trafią do gry.

   Mechaniki:
   1. ruch + grawitacja (platformy jednokierunkowe — wskakuje się od dołu)
   2. puls echa odsłaniający geometrię na ~2.6 s
   3. zasięg pulsu: krótko = wąski/daleki, długo = szeroki/bliski
   4. głośność: głośny puls budzi Nasłuchujących
   5. fałszywe echa (od 3. poziomu): platformy bez kolizji
   ============================================================ */
(function () {
  'use strict';

  var W = 960, H = 540;
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  /* ---------------- skalowanie ---------------- */
  var scale = 1;
  function resize() {
    var dpr = window.devicePixelRatio || 1;
    var stage = document.getElementById('stage');
    var availW = (stage.clientWidth || W) - 16;
    var availH = (stage.clientHeight || H) - 16;
    scale = Math.max(0.25, Math.min(availW / W, availH / H));
    canvas.style.width = (W * scale) + 'px';
    canvas.style.height = (H * scale) + 'px';
    canvas.width = Math.round(W * scale * dpr);
    canvas.height = Math.round(H * scale * dpr);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  /* ---------------- dźwięk (Web Audio) ---------------- */
  var AC = null, master = null, delayNode = null;
  function audio() {
    if (AC) return AC;
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    AC = new Ctor();
    master = AC.createGain();
    master.gain.value = 0.55;
    master.connect(AC.destination);
    delayNode = AC.createDelay(1.0);          // pogłos wieży
    delayNode.delayTime.value = 0.23;
    var fb = AC.createGain(); fb.gain.value = 0.34;
    var wet = AC.createGain(); wet.gain.value = 0.5;
    delayNode.connect(fb); fb.connect(delayNode);
    delayNode.connect(wet); wet.connect(master);
    return AC;
  }
  function resumeAudio() { var a = audio(); if (a && a.state === 'suspended') a.resume(); }

  function ping(freq, dur, vol, type, pan) {
    var a = audio(); if (!a) return;
    var t = a.currentTime;
    var osc = a.createOscillator();
    var g = a.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.72), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    var node = g;
    if (pan !== undefined && a.createStereoPanner) {
      var p = a.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); node = p;
    }
    osc.connect(g);
    node.connect(master);
    if (delayNode) node.connect(delayNode);
    osc.start(t); osc.stop(t + dur + 0.05);
  }
  function noiseBurst(dur, vol, freq) {
    var a = audio(); if (!a) return;
    var t = a.currentTime;
    var len = Math.floor(a.sampleRate * dur);
    var buf = a.createBuffer(1, len, a.sampleRate);
    var d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = a.createBufferSource(); src.buffer = buf;
    var f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 700;
    var g = a.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t);
  }

  /* ---------------- fizyka i zasięg skoku ---------------- */
  var GRAV = 1500, MOVE = 215, JUMP = 560;
  var MAX_RISE = JUMP * JUMP / (2 * GRAV) - 16;   // ~88 px bezpiecznego podbicia

  var PW = 14, PH = 20;

  // czas lotu od wybicia do powrotu na wysokość celu (dy > 0 = cel wyżej)
  function flightTime(dy) {
    if (dy >= 0) {
      var disc = JUMP * JUMP - 2 * GRAV * dy;
      if (disc <= 0) return -1;
      return (JUMP + Math.sqrt(disc)) / GRAV;
    }
    return JUMP / GRAV + Math.sqrt(2 * (-dy + JUMP * JUMP / (2 * GRAV)) / GRAV);
  }
  function overlapLen(a0, a1, b0, b1) { return Math.min(a1, b1) - Math.max(a0, b0); }

  /* Czy da się przejść z platformy a na b (y = górna krawędź)?
     Gracz porusza się ze stałą prędkością, więc miejsce lądowania to punkt
     wybicia przesunięty o MOVE * czas_lotu. Sprawdzamy trzy sposoby:
     skok z rozbiegu w lewo/prawo, skok pionowy i zejście z krawędzi. */
  function canReach(a, b) {
    var dy = a.y - b.y;
    if (dy > MAX_RISE) return false;
    var t0 = b.x - PW + 6, t1 = b.x + b.w - 6;          // gdzie ma trafić lewy bok gracza
    var lo = a.x, hi = a.x + Math.max(0, a.w - PW);     // skąd może się wybić
    var t = flightTime(dy);
    if (t > 0) {
      var d = MOVE * t;
      if (overlapLen(lo + d, hi + d, t0, t1) >= 12) return true;
      if (overlapLen(lo - d, hi - d, t0, t1) >= 12) return true;
    }
    if (dy >= 12 && overlapLen(lo, hi, t0, t1) >= 12) return true;   // skok pionowo w górę
    if (dy < 0) {                                                    // zejście z krawędzi
      var df = MOVE * Math.sqrt(2 * (-dy) / GRAV);
      if (hi + df >= t0 + 6 && hi + df <= t1 - 6) return true;
      if (lo - df >= t0 + 6 && lo - df <= t1 - 6) return true;
    }
    return false;
  }

  /* Symulacja lotu tą samą fizyką co physics(): sprawdza, czy skok z platformy
     `fi` faktycznie kończy się na `ti`, a nie na czymś, co stoi po drodze. */
  function simStep(p, list, jump) {
    if (jump) p.vy = -JUMP;
    p.x += p.vx / 60;
    var prevBottom = p.y + PH;
    p.vy = Math.min(p.vy + GRAV / 60, 1250);
    p.y += p.vy / 60;
    var land = -1;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!(p.x < s.x + s.w && p.x + PW > s.x && p.y < s.y + s.h && p.y + PH > s.y)) continue;
      if (p.vy < 0 || prevBottom > s.y + 10) continue;
      p.y = s.y - PH; p.vy = 0; land = i;
    }
    if (p.x < 12) p.x = 12;
    if (p.x + PW > W - 12) p.x = W - 12 - PW;
    return land;
  }
  function traverse(list, fi, ti) {
    var from = list[fi], to = list[ti];
    if (!canReach(from, to)) return false;
    var dirs = (to.x + to.w / 2 >= from.x + from.w / 2) ? [1, -1, 0] : [-1, 1, 0];
    for (var ji = 0; ji < 2; ji++) {
      var jump = ji === 0;
      for (var di = 0; di < dirs.length; di++) {
        if (!jump && dirs[di] === 0) continue;
        for (var off = 0; off <= from.w; off += 6) {
          var sx = Math.max(from.x, Math.min(from.x + from.w - PW, from.x + off));
          var p = { x: sx, y: from.y - PH, vx: dirs[di] * MOVE, vy: 0 };
          for (var f = 0; f < 180; f++) {
            var land = simStep(p, list, f === 0 && jump);
            if (land === ti) return true;
            if (land >= 0 && !(land === fi && f < 5)) break;
            if (p.y > H + 60) break;
          }
        }
      }
    }
    return false;
  }

  /* ---------------- generator liczb pseudolosowych ---------------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /* ---------------- poziomy zaprojektowane ręcznie ---------------- */
  var HAND = [
    {
      name: 'SALA WAHADEŁ',
      spawn: { x: 80, y: 430 },
      statics: [
        { x: 40,  y: 480, w: 220, h: 14 },
        { x: 320, y: 400, w: 150, h: 14 },
        { x: 120, y: 316, w: 110, h: 14 },
        { x: 730, y: 270, w: 190, h: 14 },
        { x: 585, y: 268, w: 115, h: 14, fake: true }
      ],
      pends: [{ px: 560, py: 170, len: 190, amp: 0.60, speed: 1.15, phase: 0, w: 120, h: 12 }],
      exit: { x: 855, y: 218, w: 46, h: 52 },
      enemies: [{ x: 500, y: 130 }],
      startIdx: 0, goalIdx: 3
    },
    {
      name: 'STUDNIA KROKÓW',
      spawn: { x: 70, y: 440 },
      statics: [
        { x: 40,  y: 490, w: 180, h: 14 },
        { x: 290, y: 440, w: 80,  h: 14 },
        { x: 430, y: 470, w: 70,  h: 14 },
        { x: 580, y: 400, w: 80,  h: 14 },
        { x: 720, y: 340, w: 80,  h: 14 },
        { x: 560, y: 270, w: 90,  h: 14 },
        { x: 390, y: 210, w: 105, h: 14 },
        { x: 170, y: 150, w: 160, h: 14 }
      ],
      pends: [],
      exit: { x: 200, y: 98, w: 46, h: 52 },
      enemies: [{ x: 520, y: 120 }],
      startIdx: 0, goalIdx: 7
    },
    {
      name: 'CHÓR FAŁSZYWYCH ECH',
      spawn: { x: 70, y: 430 },
      statics: [
        { x: 40,  y: 480, w: 160, h: 14 },
        { x: 250, y: 420, w: 100, h: 14 },
        { x: 420, y: 360, w: 100, h: 14 },
        { x: 590, y: 300, w: 100, h: 14 },
        { x: 610, y: 230, w: 90,  h: 14 },
        { x: 760, y: 180, w: 160, h: 14 },
        { x: 420, y: 290, w: 100, h: 14, fake: true },
        { x: 760, y: 300, w: 100, h: 14, fake: true },
        { x: 560, y: 180, w: 110, h: 14, fake: true },
        { x: 230, y: 300, w: 90,  h: 14, fake: true }
      ],
      pends: [],
      exit: { x: 830, y: 128, w: 46, h: 52 },
      enemies: [{ x: 300, y: 150 }, { x: 720, y: 430 }],
      startIdx: 0, goalIdx: 5
    }
  ];

  /* ---------------- walidacja przechodniości (BFS) ----------------
     Węzły: prawdziwe platformy (połączenia sprawdzane symulacją lotu)
     oraz skrajne położenia wahadeł (model geometryczny — pomost się rusza). */
  function validate(L) {
    var list = [], map = {}, i, k;
    for (i = 0; i < L.statics.length; i++) {
      var p = L.statics[i];
      if (p.fake) continue;
      map['s' + i] = list.length;
      list.push({ x: p.x, y: p.y, w: p.w, h: p.h });
    }
    var nStatic = list.length;
    var extra = [];
    for (k = 0; k < L.pends.length; k++) {
      var P = L.pends[k];
      var sx = P.len * Math.sin(P.amp);
      var cy = P.py + P.len * Math.cos(P.amp);
      var ia = nStatic + extra.length;
      extra.push({ x: P.px - sx - P.w / 2, y: cy - P.h / 2, w: P.w, h: P.h, pair: ia + 1 });
      extra.push({ x: P.px + sx - P.w / 2, y: cy - P.h / 2, w: P.w, h: P.h, pair: ia });
    }
    var total = nStatic + extra.length;
    function node(idx) { return idx < nStatic ? list[idx] : extra[idx - nStatic]; }
    function linked(a, bIdx) {
      var na = node(a);
      if (a >= nStatic && na.pair === bIdx) return true;
      if (a < nStatic && bIdx < nStatic) return traverse(list, a, bIdx);
      return canReach(na, node(bIdx));
    }
    var start = map['s' + L.startIdx], goal = map['s' + L.goalIdx];
    if (start === undefined || goal === undefined) return false;
    var seen = {}, queue = [start];
    seen[start] = true;
    while (queue.length) {
      var cur = queue.shift();
      if (cur === goal) return true;
      for (var j = 0; j < total; j++) {
        if (seen[j]) continue;
        if (linked(cur, j)) { seen[j] = true; queue.push(j); }
      }
    }
    return false;
  }

  /* ---------------- generator poziomów ---------------- */
  var NAME_A = ['SALA', 'KOMNATA', 'STUDNIA', 'GALERIA', 'KRUŻGANEK', 'LOCH',
                'SKARBIEC', 'DZWONNICA', 'KRYPTA', 'SZYB', 'PRZEDSIONEK'];
  var NAME_B = ['WAHADEŁ', 'SZEPTÓW', 'ZŁUDZEŃ', 'MILCZENIA', 'ODBIĆ', 'PYŁU',
                'KROKÓW', 'GŁODU', 'LUSTER', 'CIENI', 'ZIMNA', 'IGIEŁ', 'POPIOŁU'];

  function rectsOverlap(a, b, m) {
    m = m || 0;
    return a.x - m < b.x + b.w && a.x + a.w + m > b.x &&
           a.y - m < b.y + b.h && a.y + a.h + m > b.y;
  }
  function pendBoxes(P) {                       // pozycje pomostu w kilku fazach
    var out = [];
    for (var i = 0; i <= 8; i++) {
      var ang = -P.amp + (2 * P.amp) * (i / 8);
      var cx = P.px + P.len * Math.sin(ang), cy = P.py + P.len * Math.cos(ang);
      out.push({ x: cx - P.w / 2, y: cy - P.h / 2, w: P.w, h: P.h });
    }
    return out;
  }
  function collidesWithLevel(rect, statics, pends, m) {
    var i, j;
    for (i = 0; i < statics.length; i++) if (rectsOverlap(rect, statics[i], m)) return true;
    for (i = 0; i < pends.length; i++) {
      var bx = pendBoxes(pends[i]);
      for (j = 0; j < bx.length; j++) if (rectsOverlap(rect, bx[j], m)) return true;
    }
    return false;
  }

  function tryGenerate(n, seed) {
    var R = mulberry32(seed >>> 0);
    var statics = [], pends = [];
    var steps = 4 + Math.min(7, Math.floor(n / 2));
    var first = { x: 36 + Math.floor(R() * 50), y: 470 + Math.floor(R() * 20), w: 150 + Math.floor(R() * 60), h: 14 };
    statics.push(first);
    var cur = first, dir = 1, path = [0];

    for (var s = 0; s < steps; s++) {
      var placed = null;
      for (var t = 0; t < 18 && !placed; t++) {
        var rise = 26 + R() * 56;
        if (R() < 0.22) rise = -(12 + R() * 40);          // czasem krok w dół
        var gap = 45 + R() * 70;
        var w = 70 + R() * 85;
        var ny = cur.y - rise;
        if (ny < 110 || ny > 500) continue;
        var nx = dir > 0 ? cur.x + cur.w + gap : cur.x - gap - w;
        if (nx < 30 || nx + w > W - 30) {
          dir = -dir;
          nx = dir > 0 ? cur.x + cur.w + gap : cur.x - gap - w;
        }
        if (nx < 30 || nx + w > W - 30) continue;
        var cand = { x: nx, y: ny, w: w, h: 14 };
        if (collidesWithLevel(cand, statics, pends, 26)) continue;
        if (!canReach(cur, cand)) continue;
        var solidsSoFar = statics.filter(function (q) { return !q.fake; });
        solidsSoFar.push(cand);
        if (!traverse(solidsSoFar, solidsSoFar.length - 2, solidsSoFar.length - 1)) continue;
        placed = cand;
      }
      if (!placed) break;
      statics.push(placed);
      path.push(statics.length - 1);
      cur = placed;
      if (R() < 0.30) dir = -dir;
    }
    if (statics.length < 4) return null;

    var goalIdx = statics.length - 1;
    var last = statics[goalIdx];
    var ex = Math.min(W - 60, Math.max(20, last.x + last.w / 2 - 23));
    var exit = { x: ex, y: last.y - 52, w: 46, h: 52 };

    // wahadła — skrót/ozdoba nad przerwami między platformami ścieżki
    var wantPends = n >= 4 ? (R() < 0.45 ? 2 : 1) : (n >= 2 ? 1 : 0);
    for (var q = 0; q < wantPends * 4 && pends.length < wantPends; q++) {
      var i0 = 1 + Math.floor(R() * (path.length - 2));
      var A = statics[path[i0]], B = statics[path[i0 + 1]];
      if (!A || !B) continue;
      var left = Math.min(A.x + A.w, B.x + B.w), right = Math.max(A.x, B.x);
      if (A.x > B.x) { left = Math.min(B.x + B.w, A.x + A.w); right = Math.max(B.x, A.x); }
      var xL = Math.min(A.x + A.w * 0.5, B.x + B.w * 0.5);
      var xR = Math.max(A.x + A.w * 0.5, B.x + B.w * 0.5);
      var span = xR - xL;
      if (span < 130 || span > 420) continue;
      var h = Math.min(A.y, B.y) - (52 + R() * 22);
      var amp = 0.55 + R() * 0.12;
      var len = (span / 2) / Math.sin(amp);
      var py = h - len * Math.cos(amp);
      if (py < 26 || len > 300) continue;
      var P = { px: (xL + xR) / 2, py: py, len: len, amp: amp,
                speed: 0.85 + R() * 0.5, phase: R() * 6.28, w: 100 + Math.floor(R() * 30), h: 12 };
      var bad = false, bx = pendBoxes(P);
      for (var bi = 0; bi < bx.length; bi++) {
        if (collidesWithLevel(bx[bi], statics, pends, 20)) { bad = true; break; }
        if (rectsOverlap(bx[bi], exit, 12)) { bad = true; break; }
      }
      if (!bad) pends.push(P);
    }

    // fałszywe echa — dopiero od 3. poziomu
    var wantFakes = n >= 3 ? Math.min(2 + Math.floor((n - 3) / 2), 6) : 0;
    for (var f = 0; f < wantFakes * 5 && wantFakes > 0; f++) {
      var fakesNow = 0;
      for (var c = 0; c < statics.length; c++) if (statics[c].fake) fakesNow++;
      if (fakesNow >= wantFakes) break;
      var base = statics[path[1 + Math.floor(R() * (path.length - 1))]];
      if (!base) continue;
      var fw = 70 + R() * 70;
      var fx, fy;
      if (R() < 0.5) {                                   // obok, na tej samej wysokości
        fy = base.y + (R() < 0.5 ? 0 : -4);
        fx = R() < 0.5 ? base.x - fw - (40 + R() * 80) : base.x + base.w + (40 + R() * 80);
      } else {                                           // piętro wyżej, kusi skrótem
        fy = base.y - (42 + R() * 46);
        fx = base.x + (R() * 2 - 1) * (60 + R() * 60);
      }
      if (fy < 100 || fy > 500 || fx < 30 || fx + fw > W - 30) continue;
      var fr = { x: fx, y: fy, w: fw, h: 14 };
      if (collidesWithLevel(fr, statics, pends, 22)) continue;
      if (rectsOverlap(fr, exit, 24)) continue;
      fr.fake = true;
      statics.push(fr);
    }

    // Nasłuchujący
    var enemyCount = Math.min(1 + Math.floor((n - 1) / 4), 3);
    var enemies = [];
    for (var e = 0; e < enemyCount * 6 && enemies.length < enemyCount; e++) {
      var epx = 90 + R() * (W - 180), epy = 90 + R() * (H - 240);
      if (Math.hypot(epx - first.x, epy - first.y) < 260) continue;
      if (collidesWithLevel({ x: epx - 18, y: epy - 18, w: 36, h: 36 }, statics, pends, 6)) continue;
      enemies.push({ x: epx, y: epy });
    }
    if (!enemies.length) enemies.push({ x: W / 2, y: 110 });

    return {
      name: NAME_A[Math.floor(R() * NAME_A.length)] + ' ' + NAME_B[Math.floor(R() * NAME_B.length)],
      spawn: { x: first.x + 30, y: first.y - 60 },
      statics: statics, pends: pends, exit: exit, enemies: enemies,
      startIdx: 0, goalIdx: goalIdx, seed: seed, generated: true
    };
  }

  function staircase(n, seed) {                       // awaryjny, zawsze przechodni
    var R = mulberry32(seed >>> 0);
    var statics = [], x = 40, y = 480;
    for (var i = 0; i < 6; i++) {
      statics.push({ x: x, y: y, w: 110, h: 14 });
      x += 160; y -= 60;
      if (x + 110 > W - 30) { x = 40; }
    }
    var last = statics[statics.length - 1];
    return {
      name: 'SZYB ' + NAME_B[Math.floor(R() * NAME_B.length)],
      spawn: { x: 70, y: 420 },
      statics: statics, pends: [],
      exit: { x: last.x + 30, y: last.y - 52, w: 46, h: 52 },
      enemies: [{ x: W / 2, y: 110 }],
      startIdx: 0, goalIdx: statics.length - 1, seed: seed, generated: true, fallback: true
    };
  }

  function makeLevel(n) {
    if (n <= HAND.length) return JSON.parse(JSON.stringify(HAND[n - 1]));
    for (var a = 0; a < 60; a++) {
      var L = tryGenerate(n, (SEED_BASE + n * 7013 + a * 7919) >>> 0);
      if (L && validate(L)) return L;
    }
    return staircase(n, (SEED_BASE + n * 7013) >>> 0);
  }

  /* ---------------- parametry z adresu URL ---------------- */
  var SEED_BASE = 1337, START_LEVEL = 0;
  (function readParams() {
    try {
      var q = new URLSearchParams(window.location.search);
      var s = parseInt(q.get('seed'), 10);
      if (isFinite(s)) SEED_BASE = s;
      var l = parseInt(q.get('poziom') || q.get('level'), 10);
      if (isFinite(l) && l > 0) START_LEVEL = l;
    } catch (e) { /* starsze przeglądarki — trudno */ }
  })();

  /* ---------------- postęp gracza ---------------- */
  var STORE = 'echo-wiezy-poziom';
  function loadProgress() {
    try { return Math.max(1, parseInt(window.localStorage.getItem(STORE), 10) || 1); }
    catch (e) { return 1; }
  }
  function saveProgress(n) {
    try { window.localStorage.setItem(STORE, String(n)); } catch (e) { /* ignoruj */ }
  }

  /* ---------------- geometria poziomu ---------------- */
  var SAMPLE_STEP = 7;
  var shapes = [], exitShape = null, pendState = [];
  var LEVEL = null, levelNo = 1;
  var lifeReal = 2.6, lifeFake = 2.25;
  var FAKE_DELAY = 0.17, PULSE_SPEED = 720, ALERT_LEVEL = 0.40;

  function makeShape(kind, segs, tf) {
    var samples = [], k = 0;
    for (var s = 0; s < segs.length; s++) {
      var sg = segs[s];
      var dx = sg[2] - sg[0], dy = sg[3] - sg[1];
      var len = Math.hypot(dx, dy);
      var n = Math.max(2, Math.round(len / SAMPLE_STEP) + 1);
      var nx = -dy / len, ny = dx / len;
      for (var i = 0; i < n; i++) {
        var u = i / (n - 1);
        samples.push({ lx: sg[0] + dx * u, ly: sg[1] + dy * u,
                       nx: nx, ny: ny, seg: s, k: k++, t0: -99, s: 0, pid: -1 });
      }
    }
    return { kind: kind, samples: samples, tf: tf || null };
  }
  function rectSegs(x, y, w, h) {
    return [[x, y, x + w, y], [x + w, y, x + w, y + h],
            [x + w, y + h, x, y + h], [x, y + h, x, y]];
  }

  function buildLevel() {
    shapes = [];
    pendState = [];
    shapes.push(makeShape('wall', [
      [12, 12, 12, H], [W - 12, 12, W - 12, H], [12, 12, W - 12, 12]
    ]));
    for (var i = 0; i < LEVEL.statics.length; i++) {
      var p = LEVEL.statics[i];
      shapes.push(makeShape(p.fake ? 'fake' : 'real', rectSegs(p.x, p.y, p.w, p.h)));
    }
    for (var k = 0; k < LEVEL.pends.length; k++) {
      pendState.push({ angle: 0, cx: 0, cy: 0, px: 0, py: 0, x: 0, y: 0,
                       w: LEVEL.pends[k].w, h: LEVEL.pends[k].h });
      shapes.push(makeShape('real', rectSegs(-LEVEL.pends[k].w / 2, -LEVEL.pends[k].h / 2,
                                             LEVEL.pends[k].w, LEVEL.pends[k].h),
        (function (idx) {
          return function (x, y) { return [x + pendState[idx].cx, y + pendState[idx].cy]; };
        })(k)));
      shapes.push(makeShape('rope', [[0, 0, 0, LEVEL.pends[k].len]],
        (function (idx) {
          return function (x, y) {
            var P = LEVEL.pends[idx], a = pendState[idx].angle;
            var s = Math.sin(a), c = Math.cos(a);
            return [P.px + (x * c + y * s), P.py + (y * c - x * s)];
          };
        })(k)));
    }
    var e = LEVEL.exit;
    exitShape = makeShape('exit', rectSegs(e.x, e.y, e.w, e.h));
    shapes.push(exitShape);
  }
  function worldPos(shape, s) {
    return shape.tf ? shape.tf(s.lx, s.ly) : [s.lx, s.ly];
  }

  /* ---------------- stan gry ---------------- */
  var state = 'title';
  var player, enemies, pulses, noiseMeter, charging, chargeT, pulseId, deathCause;
  var timeAlive, pulseCount, beaconT, heartT, now = 0, enemySpeedMul = 1;
  var maxLevel = loadProgress();

  function loadLevel(n) {
    levelNo = n;
    LEVEL = makeLevel(n);
    lifeReal = Math.max(1.9, 2.6 - 0.055 * (n - 1));
    lifeFake = lifeReal - 0.35;
    enemySpeedMul = Math.min(1.5, 1 + 0.04 * (n - 1));
    buildLevel();
    reset();
  }
  function reset() {
    player = { x: LEVEL.spawn.x, y: LEVEL.spawn.y, w: 14, h: 20,
               vx: 0, vy: 0, onGround: false, face: 1, ride: -1 };
    enemies = [];
    for (var i = 0; i < LEVEL.enemies.length; i++) {
      var e = LEVEL.enemies[i];
      enemies.push({ x: e.x, y: e.y, hx: e.x, hy: e.y, tx: e.x, ty: e.y,
                     alert: 0, litT: -99, litS: 0 });
    }
    pulses = [];
    noiseMeter = 0; charging = false; chargeT = 0; pulseId = 0;
    deathCause = ''; timeAlive = 0; pulseCount = 0; beaconT = 0; heartT = 0;
    updatePendulums(0);
    for (var s = 0; s < shapes.length; s++) {
      var sm = shapes[s].samples;
      for (var j = 0; j < sm.length; j++) { sm[j].t0 = -99; sm[j].pid = -1; }
    }
  }
  function startGame(n) {
    loadLevel(n);
    state = 'play';
    resumeAudio();
    ping(520, 0.5, 0.12);
  }

  /* ---------------- wejście ---------------- */
  var keys = Object.create(null);
  var mouse = { x: W / 2, y: H / 2, active: false };

  window.addEventListener('keydown', function (e) {
    if (e.repeat) { if (e.code === 'Space') e.preventDefault(); return; }
    keys[e.code] = true;
    resumeAudio();
    onKeyDown(e.code);
    if (e.code === 'Space' || e.code.indexOf('Arrow') === 0) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) {
    keys[e.code] = false;
    if (e.code === 'Space') onSpaceRelease();
  });
  window.addEventListener('blur', function () { keys = Object.create(null); charging = false; });
  canvas.addEventListener('mousemove', function (e) {
    var r = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - r.left) / (r.width / W);
    mouse.y = (e.clientY - r.top) / (r.height / H);
    mouse.active = true;
  });
  canvas.addEventListener('mousedown', function () {
    resumeAudio();
    if (state === 'title') startGame(START_LEVEL || 1);
    else if (state === 'win') startGame(levelNo + 1);
  });
  function held() {
    for (var i = 0; i < arguments.length; i++) if (keys[arguments[i]]) return true;
    return false;
  }
  function onKeyDown(code) {
    if (code === 'Space') {
      if (state === 'play' && !charging) { charging = true; chargeT = 0; }
      else if (state === 'title') startGame(START_LEVEL || 1);
      return;
    }
    if (code === 'Enter' || code === 'NumpadEnter') {
      if (state === 'title') startGame(START_LEVEL || 1);
      else if (state === 'win') startGame(levelNo + 1);
      else if (state === 'dead') startGame(levelNo);
      return;
    }
    if (code === 'KeyC' && state === 'title' && maxLevel > 1) { startGame(maxLevel); return; }
    if (code === 'KeyR' && state !== 'title') startGame(levelNo);
  }
  function onSpaceRelease() {
    if (state !== 'play' || !charging) { charging = false; return; }
    charging = false;
    emitPulse(Math.min(1, chargeT / 0.9));
  }

  /* ---------------- puls echa ---------------- */
  function aimDir() {
    if (mouse.active) {
      var dx = mouse.x - (player.x + player.w / 2);
      var dy = mouse.y - (player.y + player.h / 2);
      if (Math.hypot(dx, dy) > 12) return Math.atan2(dy, dx);
    }
    return player.face > 0 ? 0 : Math.PI;
  }
  function pulseShape(t) {
    return {
      maxR: 720 - 440 * t,
      half: 0.36 + (Math.PI - 0.36) * t,
      noise: 0.16 + 0.78 * t
    };
  }
  function emitPulse(t) {
    var sh = pulseShape(t);
    var ox = player.x + player.w / 2, oy = player.y + player.h / 2;
    pulses.push({ x: ox, y: oy, r: 0, maxR: sh.maxR, half: sh.half, dir: aimDir(),
                  id: ++pulseId, strength: 0.65 + 0.35 * (1 - t) });
    pulseCount++;
    noiseMeter = Math.min(1.4, noiseMeter + sh.noise);
    ping(900 - 560 * t, 0.30 + 0.55 * t, 0.16 + 0.16 * t, 'sine');
    var hearing = 380 + 520 * sh.noise;
    for (var i = 0; i < enemies.length; i++) {
      var en = enemies[i];
      if (sh.noise > 0.30 && Math.hypot(en.x - ox, en.y - oy) < hearing) {
        en.tx = ox; en.ty = oy;
        en.alert = Math.max(en.alert, Math.min(1, sh.noise));
      }
    }
  }
  function updatePulses(dt) {
    for (var i = pulses.length - 1; i >= 0; i--) {
      var p = pulses[i];
      p.r += PULSE_SPEED * dt;
      revealWith(p);
      if (p.r > p.maxR + 30) pulses.splice(i, 1);
    }
  }
  function inSector(p, x, y) {
    if (p.half >= Math.PI) return true;
    var a = Math.atan2(y - p.y, x - p.x) - p.dir;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return Math.abs(a) <= p.half;
  }
  function revealWith(p) {
    for (var i = 0; i < shapes.length; i++) {
      var sh = shapes[i], sm = sh.samples;
      var delay = sh.kind === 'fake' ? FAKE_DELAY : 0;
      for (var j = 0; j < sm.length; j++) {
        var s = sm[j];
        if (s.pid === p.id) continue;
        var w = worldPos(sh, s);
        var d = Math.hypot(w[0] - p.x, w[1] - p.y);
        if (d > p.r || d > p.maxR) continue;
        if (!inSector(p, w[0], w[1])) continue;
        s.pid = p.id;
        s.t0 = now + delay;
        s.s = p.strength * (1 - 0.4 * (d / p.maxR));
      }
    }
    for (var e = 0; e < enemies.length; e++) {
      var en = enemies[e];
      var de = Math.hypot(en.x - p.x, en.y - p.y);
      if (de <= p.r && de <= p.maxR && inSector(p, en.x, en.y)) {
        en.litT = now; en.litS = p.strength;
      }
    }
  }
  function alphaOf(s, life) {
    var u = (now - s.t0) / life;
    if (u < 0 || u > 1) return 0;
    var a = s.s * Math.pow(1 - u, 1.5);
    if (u < 0.05) a *= u / 0.05;
    return a;
  }

  /* ---------------- wahadła ---------------- */
  function updatePendulums(dt) {
    for (var i = 0; i < LEVEL.pends.length; i++) {
      var P = LEVEL.pends[i], S = pendState[i];
      S.px = S.cx; S.py = S.cy;
      S.angle = P.amp * Math.sin(now * P.speed + (P.phase || 0));
      S.cx = P.px + P.len * Math.sin(S.angle);
      S.cy = P.py + P.len * Math.cos(S.angle);
      if (dt === 0) { S.px = S.cx; S.py = S.cy; }
      S.x = S.cx - P.w / 2; S.y = S.cy - P.h / 2;
    }
  }

  /* ---------------- fizyka gracza ---------------- */
  var solidBuf = [];
  function solids() {
    solidBuf.length = 0;
    for (var i = 0; i < LEVEL.statics.length; i++) {
      var p = LEVEL.statics[i];
      if (!p.fake) solidBuf.push({ x: p.x, y: p.y, w: p.w, h: p.h, ride: -1 });
    }
    for (var k = 0; k < pendState.length; k++) {
      var S = pendState[k];
      solidBuf.push({ x: S.x, y: S.y, w: S.w, h: S.h, ride: k });
    }
    return solidBuf;
  }
  function hits(p) {
    return player.x < p.x + p.w && player.x + player.w > p.x &&
           player.y < p.y + p.h && player.y + player.h > p.y;
  }
  function physics(dt) {
    // wszystkie platformy są jednokierunkowe — wskakuje się na nie od dołu
    if (player.ride >= 0) {
      var S = pendState[player.ride];
      player.x += S.cx - S.px; player.y += S.cy - S.py;
    }
    player.x += player.vx * dt;
    var fell = player.vy;
    var prevBottom = player.y + player.h;
    player.vy = Math.min(player.vy + GRAV * dt, 1250);
    player.y += player.vy * dt;
    player.onGround = false; player.ride = -1;

    var list = solids();
    for (var j = 0; j < list.length; j++) {
      var p = list[j];
      if (!hits(p)) continue;
      if (player.vy < 0 || prevBottom > p.y + 10) continue;
      player.y = p.y - player.h;
      player.vy = 0;
      player.onGround = true;
      if (p.ride >= 0) player.ride = p.ride;
      if (fell > 420) { noiseMeter = Math.min(1.4, noiseMeter + 0.12); noiseBurst(0.10, 0.05, 400); }
    }
    if (player.x < 12) { player.x = 12; player.vx = 0; }
    if (player.x + player.w > W - 12) { player.x = W - 12 - player.w; player.vx = 0; }
    if (player.y < 12) { player.y = 12; player.vy = 0; }
  }

  /* ---------------- Nasłuchujący ---------------- */
  function updateEnemies(dt) {
    var nearest = 1e9, nearestDx = 0;
    for (var i = 0; i < enemies.length; i++) {
      var en = enemies[i];
      en.alert = Math.max(0, en.alert - 0.11 * dt);
      var pd = Math.hypot(player.x - en.x, player.y - en.y);
      if (noiseMeter > 0.75 && pd < 520) {
        en.tx = player.x; en.ty = player.y;
        en.alert = Math.max(en.alert, 0.85);
      }
      var tx, ty, spd;
      if (en.alert > 0.14) { tx = en.tx; ty = en.ty; spd = (28 + 115 * en.alert) * enemySpeedMul; }
      else { tx = en.hx; ty = en.hy; spd = 22; }
      var dx = tx - en.x, dy = ty - en.y, d = Math.hypot(dx, dy);
      if (d > 1) { en.x += (dx / d) * spd * dt; en.y += (dy / d) * spd * dt; }
      if (pd < nearest) { nearest = pd; nearestDx = en.x - player.x; }
      if (pd < 20) die('DOTKNĄŁ CIĘ NASŁUCHUJĄCY');
    }
    heartT -= dt;
    if (heartT <= 0 && nearest < 340) {
      heartT = 0.35 + (nearest / 340) * 0.9;
      ping(60, 0.16, 0.05 + 0.10 * (1 - nearest / 340), 'sine', nearestDx / 320);
    }
  }

  /* ---------------- przebieg gry ---------------- */
  function die(cause) {
    if (state !== 'play') return;
    state = 'dead'; deathCause = cause;
    noiseBurst(0.7, 0.25, 260);
    ping(160, 0.9, 0.18, 'triangle');
  }
  function win() {
    if (state !== 'play') return;
    state = 'win';
    if (levelNo + 1 > maxLevel) { maxLevel = levelNo + 1; saveProgress(maxLevel); }
    ping(720, 0.5, 0.16);
    setTimeout(function () { ping(1080, 0.8, 0.14); }, 160);
  }

  function update(dt) {
    now += dt;
    if (LEVEL) updatePendulums(dt);
    if (state !== 'play') { if (LEVEL) updatePulses(dt); return; }

    timeAlive += dt;
    if (charging) chargeT += dt;

    var dir = (held('KeyD', 'ArrowRight') ? 1 : 0) - (held('KeyA', 'ArrowLeft') ? 1 : 0);
    if (dir) player.face = dir;
    player.vx = dir * MOVE;
    if (held('KeyW', 'ArrowUp') && player.onGround) {
      player.vy = -JUMP;
      noiseMeter = Math.min(1.4, noiseMeter + 0.05);
    }
    physics(dt);
    if (dir && player.onGround) noiseMeter = Math.min(1.4, noiseMeter + 0.055 * dt);
    noiseMeter = Math.max(0, noiseMeter - 0.34 * dt);

    updatePulses(dt);
    updateEnemies(dt);

    beaconT -= dt;
    if (beaconT <= 0) {
      beaconT = 3.2;
      for (var i = 0; i < exitShape.samples.length; i++) {
        exitShape.samples[i].t0 = now;
        exitShape.samples[i].s = 0.45;
      }
    }
    var e = LEVEL.exit;
    if (player.x < e.x + e.w && player.x + player.w > e.x &&
        player.y < e.y + e.h && player.y + player.h > e.y) win();
    if (player.y > H + 60) die('SPADŁEŚ W CISZĘ');
  }

  /* ---------------- rysowanie ---------------- */
  var COLORS = {
    real: [0, 255, 255], wall: [0, 190, 200], rope: [0, 150, 160],
    exit: [140, 255, 235], fake: [190, 60, 60]
  };
  function tremble(s, alpha) {
    return (Math.sin(now * 7.3 + s.k * 1.9) + Math.sin(now * 12.1 + s.k * 0.7)) *
           0.55 * (1.2 - alpha * 0.6);
  }
  function drawGeometry() {
    ctx.lineCap = 'round';
    for (var i = 0; i < shapes.length; i++) {
      var sh = shapes[i], sm = sh.samples;
      var c = COLORS[sh.kind] || COLORS.real;
      var life = sh.kind === 'fake' ? lifeFake : lifeReal;
      var jitter = sh.kind === 'fake' ? 1.25 : 0.85;
      ctx.lineWidth = sh.kind === 'rope' ? 1 : 1.6;
      for (var j = 0; j < sm.length - 1; j++) {
        var a = sm[j], b = sm[j + 1];
        if (a.seg !== b.seg) continue;
        var al = Math.min(alphaOf(a, life), alphaOf(b, life));
        if (al < 0.025) continue;
        var wa = worldPos(sh, a), wb = worldPos(sh, b);
        var ja = tremble(a, al) * jitter, jb = tremble(b, al) * jitter;
        ctx.strokeStyle = 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + al.toFixed(3) + ')';
        ctx.beginPath();
        ctx.moveTo(wa[0] + a.nx * ja, wa[1] + a.ny * ja);
        ctx.lineTo(wb[0] + b.nx * jb, wb[1] + b.ny * jb);
        ctx.stroke();
      }
    }
  }
  function drawPulses() {
    for (var i = 0; i < pulses.length; i++) {
      var p = pulses[i];
      var f = 1 - p.r / p.maxR;
      if (f <= 0) continue;
      ctx.strokeStyle = 'rgba(0,255,255,' + (0.30 * f).toFixed(3) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, p.dir - p.half, p.dir + p.half);
      ctx.stroke();
    }
  }
  function drawAimPreview() {
    if (!charging) return;
    var t = Math.min(1, chargeT / 0.9);
    var sh = pulseShape(t);
    var d = aimDir();
    var cx = player.x + player.w / 2, cy = player.y + player.h / 2;
    ctx.strokeStyle = 'rgba(0,255,255,0.09)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, sh.maxR, d - sh.half, d + sh.half);
    if (sh.half < Math.PI - 0.01) { ctx.lineTo(cx, cy); ctx.closePath(); }
    ctx.stroke();
  }
  function drawPlayer() {
    var cx = player.x + player.w / 2, cy = player.y + player.h / 2;
    var pulse = 0.45 + 0.18 * Math.sin(now * 3.4);
    ctx.strokeStyle = 'rgba(0,255,255,' + pulse.toFixed(3) + ')';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 9); ctx.lineTo(cx + 6, cy);
    ctx.lineTo(cx, cy + 9); ctx.lineTo(cx - 6, cy);
    ctx.closePath(); ctx.stroke();
    if (charging) {
      var t = Math.min(1, chargeT / 0.9);
      ctx.strokeStyle = 'rgba(0,255,255,' + (0.10 + 0.25 * t).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(cx, cy, 13 + 10 * t, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  function drawCrosshair() {
    if (!mouse.active || state !== 'play') return;
    ctx.strokeStyle = 'rgba(0,255,255,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(mouse.x - 7, mouse.y); ctx.lineTo(mouse.x + 7, mouse.y);
    ctx.moveTo(mouse.x, mouse.y - 7); ctx.lineTo(mouse.x, mouse.y + 7);
    ctx.stroke();
  }
  function drawEnemies() {
    for (var e = 0; e < enemies.length; e++) {
      var en = enemies[e];
      var echoA = 0, u = (now - en.litT) / 2.0;
      if (u >= 0 && u <= 1) echoA = en.litS * Math.pow(1 - u, 1.5);
      var ambient = en.alert > ALERT_LEVEL ? 0.05 + 0.09 * en.alert : 0.02 * en.alert;
      var a = Math.max(echoA, ambient);
      if (a < 0.02) continue;
      ctx.strokeStyle = 'rgba(255,70,70,' + a.toFixed(3) + ')';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (var i = 0; i <= 12; i++) {
        var ang = (i / 12) * Math.PI * 2;
        var r = 15 + 4 * Math.sin(now * 5 + i * 2.1 + e) + 3 * Math.sin(i * 3.7);
        var x = en.x + Math.cos(ang) * r, y = en.y + Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.stroke();
    }
  }

  /* ---------------- HUD ---------------- */
  function bar(x, y, w, h, fill, color, label) {
    ctx.strokeStyle = 'rgba(0,255,255,0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x + 1.5, y + 1.5, Math.max(0, (w - 2) * Math.min(1, fill)), h - 2);
    ctx.fillStyle = 'rgba(0,255,255,0.45)';
    ctx.font = '10px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(label, x, y - 4);
  }
  function anyAlert() {
    for (var i = 0; i < enemies.length; i++) if (enemies[i].alert > ALERT_LEVEL) return true;
    return false;
  }
  function drawHUD() {
    var t = charging ? Math.min(1, chargeT / 0.9) : 0;
    var sh = pulseShape(t);
    var y = 508;
    bar(24, y, 150, 10, sh.maxR / 720, 'rgba(0,255,255,0.55)', 'ZASIĘG');
    bar(196, y, 150, 10, sh.half / Math.PI, 'rgba(0,255,255,0.35)', 'SZEROKOŚĆ');
    var hot = noiseMeter > ALERT_LEVEL;
    bar(W - 24 - 200, y, 200, 10, Math.min(1, noiseMeter),
        hot ? 'rgba(255,70,70,0.65)' : 'rgba(0,255,255,0.45)', 'GŁOŚNOŚĆ');
    ctx.fillStyle = 'rgba(255,70,70,0.7)';
    ctx.fillRect(W - 24 - 200 + 200 * ALERT_LEVEL, y - 3, 1, 16);

    ctx.fillStyle = 'rgba(0,255,255,0.30)';
    ctx.font = '11px "Courier New", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('POZIOM ' + levelNo + '  ·  ' + LEVEL.name, 24, 26);
    if (LEVEL.generated) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(0,255,255,0.18)';
      ctx.fillText('SEED ' + LEVEL.seed, W - 24, 26);
    }
    ctx.textAlign = 'center';
    if (state === 'play' && anyAlert()) {
      ctx.fillStyle = 'rgba(255,70,70,' + (0.25 + 0.35 * Math.abs(Math.sin(now * 4))).toFixed(3) + ')';
      ctx.fillText('NASŁUCHUJĄCY SIĘ PORUSZYŁ', W / 2, 52);
    }
  }

  /* ---------------- ekrany ---------------- */
  function lines(arr, startY, size, alpha, gap) {
    ctx.textAlign = 'center';
    ctx.font = size + 'px "Courier New", monospace';
    ctx.fillStyle = 'rgba(0,255,255,' + alpha + ')';
    for (var i = 0; i < arr.length; i++) ctx.fillText(arr[i], W / 2, startY + i * (gap || size + 6));
  }
  function drawTitle() {
    var glow = 0.5 + 0.25 * Math.sin(now * 1.6);
    ctx.textAlign = 'center';
    ctx.font = '46px "Courier New", monospace';
    ctx.fillStyle = 'rgba(0,255,255,' + glow.toFixed(3) + ')';
    ctx.fillText('ECHO WIEŻY', W / 2, 104);
    lines(['Jesteś bezcielesnym echem uwięzionym w ciemnej wieży.',
           'Widzisz tylko to, co odsłoni twój puls.'], 148, 15, 0.45);
    lines([
      'A / D  lub  ← / →   ruch          W / ↑   skok',
      'SPACJA (przytrzymaj i puść)   puls echa       MYSZ   kierunek pulsu',
      'krótkie przytrzymanie = wąski, DALEKI, cichy',
      'długie przytrzymanie = szeroki, BLISKI, GŁOŚNY',
      'R   restart poziomu'
    ], 216, 14, 0.55, 26);
    lines([
      'cyjan = prawdziwa platforma        przygaszona czerwień = fałszywe echo',
      'hałas budzi Nasłuchujących — pilnuj paska głośności',
      '3 poziomy zaprojektowane ręcznie, dalej wieża generuje się sama'
    ], 348, 13, 0.3);
    var blink = (0.4 + 0.35 * Math.abs(Math.sin(now * 2))).toFixed(3);
    if (maxLevel > 1) {
      lines(['[ ENTER — od początku ]    [ C — dalej, poziom ' + maxLevel + ' ]'], 432, 16, blink);
    } else {
      lines(['[ ENTER lub SPACJA — zaczynasz ]'], 432, 16, blink);
    }
  }
  function drawDead() {
    ctx.textAlign = 'center';
    ctx.font = '34px "Courier New", monospace';
    ctx.fillStyle = 'rgba(255,80,80,0.8)';
    ctx.fillText('ECHO ZGASŁO', W / 2, 226);
    lines([deathCause, 'poziom ' + levelNo + ' — ' + LEVEL.name], 264, 16, 0.5, 24);
    lines(['[ R — jeszcze raz ]'], 336, 16,
          (0.35 + 0.35 * Math.abs(Math.sin(now * 2))).toFixed(3));
  }
  function drawWin() {
    ctx.textAlign = 'center';
    ctx.font = '34px "Courier New", monospace';
    ctx.fillStyle = 'rgba(140,255,235,0.85)';
    ctx.fillText('POZIOM ' + levelNo + ' UKOŃCZONY', W / 2, 226);
    lines([LEVEL.name, 'czas: ' + timeAlive.toFixed(1) + ' s     pulsy: ' + pulseCount],
          264, 16, 0.5, 24);
    lines(['[ ENTER — poziom ' + (levelNo + 1) + ' ]     [ R — powtórka ]'], 340, 16,
          (0.35 + 0.35 * Math.abs(Math.sin(now * 2))).toFixed(3));
  }

  function render() {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (state === 'title') { drawTitle(); return; }
    drawGeometry();
    drawPulses();
    if (state === 'play') drawAimPreview();
    drawEnemies();
    drawPlayer();
    if (state === 'play') drawCrosshair();
    drawHUD();
    if (state === 'dead') drawDead();
    else if (state === 'win') drawWin();
  }

  /* ---------------- pętla ---------------- */
  var last = 0;
  function frame(ts) {
    var dt = Math.min((ts - last) / 1000 || 0, 1 / 30);
    last = ts;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  loadLevel(START_LEVEL || 1);
  state = START_LEVEL ? 'play' : 'title';
  resize();
  requestAnimationFrame(frame);
})();
