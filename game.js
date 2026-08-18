/* ============================================================
   ECHO WIEŻY — prototyp (czysty JS, bez zależności)
   Poziom 1: "Sala Wahadeł"

   Mechaniki (w kolejności implementacji):
   1. ruch + grawitacja
   2. puls echa odsłaniający geometrię na ~2.6 s
   3. zasięg pulsu: krótkie przytrzymanie = wąski/daleki,
      długie = szeroki/bliski (widoczne na HUD)
   4. głośność: głośny puls budzi Nasłuchującego
   5. fałszywe echa: platformy bez kolizji, przygaszona czerwień
      i opóźniona animacja odsłonięcia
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
    // prosty pogłos wieży: delay z sprzężeniem
    delayNode = AC.createDelay(1.0);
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
  canvas.addEventListener('mousedown', function () { resumeAudio(); if (state === 'title') startGame(); });

  function held() {
    for (var i = 0; i < arguments.length; i++) if (keys[arguments[i]]) return true;
    return false;
  }

  /* ---------------- poziom ---------------- */
  var LEVEL = {
    name: 'SALA WAHADEŁ',
    spawn: { x: 80, y: 430 },
    statics: [
      { x: 40,  y: 480, w: 220, h: 14 },              // start
      { x: 320, y: 400, w: 150, h: 14 },              // środkowa
      { x: 120, y: 316, w: 110, h: 14 },              // boczna (ślepa) półka
      { x: 730, y: 270, w: 190, h: 14 },              // platforma wyjścia
      { x: 585, y: 268, w: 115, h: 14, fake: true }   // FAŁSZYWE ECHO przy wyjściu
    ],
    pend: { px: 560, py: 170, len: 190, amp: 0.60, speed: 1.15, w: 120, h: 12 },
    exit: { x: 855, y: 218, w: 46, h: 52 },
    enemyHome: { x: 500, y: 130 }
  };

  var LIFE_REAL = 2.6;    // jak długo widać prawdziwy kontur (s)
  var LIFE_FAKE = 2.25;   // fałszywe echo gaśnie odrobinę szybciej
  var FAKE_DELAY = 0.17;  // ... i zapala się z opóźnieniem
  var PULSE_SPEED = 720;
  var ALERT_LEVEL = 0.40;

  /* ---------------- geometria + próbki ---------------- */
  var SAMPLE_STEP = 7;
  var shapes = [];
  var pend = { angle: 0, cx: 0, cy: 0, px: 0, py: 0, x: 0, y: 0, w: 0, h: 0 };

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
        samples.push({
          lx: sg[0] + dx * u, ly: sg[1] + dy * u,
          nx: nx, ny: ny, seg: s, k: k++,
          t0: -99, s: 0, pid: -1
        });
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
    // ściany wieży (tylko krawędzie wewnętrzne)
    shapes.push(makeShape('wall', [
      [12, 12, 12, H], [W - 12, 12, W - 12, H], [12, 12, W - 12, 12]
    ]));
    // platformy statyczne
    for (var i = 0; i < LEVEL.statics.length; i++) {
      var p = LEVEL.statics[i];
      shapes.push(makeShape(p.fake ? 'fake' : 'real', rectSegs(p.x, p.y, p.w, p.h)));
    }
    // ruchomy pomost (współrzędne lokalne wokół środka)
    var pw = LEVEL.pend.w, ph = LEVEL.pend.h;
    shapes.push(makeShape('real', rectSegs(-pw / 2, -ph / 2, pw, ph), function (x, y) {
      return [x + pend.cx, y + pend.cy];
    }));
    // lina wahadła (obracana wokół osi)
    shapes.push(makeShape('rope', [[0, 0, 0, LEVEL.pend.len]], function (x, y) {
      var s = Math.sin(pend.angle), c = Math.cos(pend.angle);
      return [LEVEL.pend.px + (x * c + y * s), LEVEL.pend.py + (y * c - x * s)];
    }));
    // wyjście
    var e = LEVEL.exit;
    shapes.push(makeShape('exit', rectSegs(e.x, e.y, e.w, e.h)));
  }
  function worldPos(shape, s) {
    return shape.tf ? shape.tf(s.lx, s.ly) : [s.lx, s.ly];
  }

  /* ---------------- stan gry ---------------- */
  var state = 'title';
  var player, enemy, pulses, noiseMeter, charging, chargeT, pulseId, deathCause;
  var timeAlive, pulseCount, beaconT, heartT, now = 0;

  var GRAV = 1500, MOVE = 215, JUMP = 560;

  function reset() {
    player = { x: LEVEL.spawn.x, y: LEVEL.spawn.y, w: 14, h: 20,
               vx: 0, vy: 0, onGround: false, face: 1, rider: false };
    enemy = { x: LEVEL.enemyHome.x, y: LEVEL.enemyHome.y,
              tx: LEVEL.enemyHome.x, ty: LEVEL.enemyHome.y,
              alert: 0, litT: -99, litS: 0 };
    pulses = [];
    noiseMeter = 0; charging = false; chargeT = 0; pulseId = 0;
    deathCause = ''; timeAlive = 0; pulseCount = 0; beaconT = 0; heartT = 0;
    pend.angle = 0;
    updatePendulum(0);
    for (var i = 0; i < shapes.length; i++) {
      var sm = shapes[i].samples;
      for (var j = 0; j < sm.length; j++) { sm[j].t0 = -99; sm[j].pid = -1; }
    }
  }
  function startGame() { reset(); state = 'play'; resumeAudio(); ping(520, 0.5, 0.12); }

  function onKeyDown(code) {
    if (code === 'Space') {
      if (state === 'play' && !charging) { charging = true; chargeT = 0; }
      else if (state === 'title') startGame();
      return;
    }
    if (code === 'Enter' || code === 'NumpadEnter') {
      if (state === 'title') startGame();
      else if (state === 'dead' || state === 'win') startGame();
      return;
    }
    if (code === 'KeyR') { if (state !== 'title') startGame(); }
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
      maxR: 720 - 440 * t,               // krótko = daleko
      half: 0.36 + (Math.PI - 0.36) * t, // długo = szeroko
      noise: 0.16 + 0.78 * t
    };
  }
  function emitPulse(t) {
    var sh = pulseShape(t);
    pulses.push({
      x: player.x + player.w / 2, y: player.y + player.h / 2,
      r: 0, maxR: sh.maxR, half: sh.half, dir: aimDir(),
      id: ++pulseId, strength: 0.65 + 0.35 * (1 - t)
    });
    pulseCount++;
    noiseMeter = Math.min(1.4, noiseMeter + sh.noise);
    ping(900 - 560 * t, 0.30 + 0.55 * t, 0.16 + 0.16 * t, 'sine');
    if (sh.noise > 0.30) {
      enemy.tx = player.x; enemy.ty = player.y;
      enemy.alert = Math.max(enemy.alert, Math.min(1, sh.noise));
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
    // Nasłuchujący też odbija echo
    var de = Math.hypot(enemy.x - p.x, enemy.y - p.y);
    if (de <= p.r && de <= p.maxR && inSector(p, enemy.x, enemy.y)) {
      enemy.litT = now; enemy.litS = p.strength;
    }
  }
  function alphaOf(s, life) {
    var u = (now - s.t0) / life;
    if (u < 0 || u > 1) return 0;
    var a = s.s * Math.pow(1 - u, 1.5);
    if (u < 0.05) a *= u / 0.05;             // krótki nabieg = "opóźnienie" animacji
    return a;
  }

  /* ---------------- wahadło ---------------- */
  function updatePendulum(dt) {
    var P = LEVEL.pend;
    pend.px = pend.cx; pend.py = pend.cy;
    pend.angle = P.amp * Math.sin(now * P.speed);
    pend.cx = P.px + P.len * Math.sin(pend.angle);
    pend.cy = P.py + P.len * Math.cos(pend.angle);
    if (dt === 0) { pend.px = pend.cx; pend.py = pend.cy; }
    pend.x = pend.cx - P.w / 2; pend.y = pend.cy - P.h / 2;
    pend.w = P.w; pend.h = P.h;
  }

  /* ---------------- fizyka gracza ---------------- */
  function solids() {
    var out = [];
    for (var i = 0; i < LEVEL.statics.length; i++) {
      var p = LEVEL.statics[i];
      if (!p.fake) out.push(p);                     // fałszywe echa nie mają kolizji
    }
    // pomost jest "jednokierunkowy" — wskakuje się na niego od dołu,
    // bez uderzania głową w spód
    out.push({ x: pend.x, y: pend.y, w: pend.w, h: pend.h, moving: true, oneWay: true });
    return out;
  }
  function hits(p) {
    return player.x < p.x + p.w && player.x + player.w > p.x &&
           player.y < p.y + p.h && player.y + player.h > p.y;
  }
  function physics(dt) {
    var list = solids();
    // jazda na ruchomym pomoście
    if (player.rider) { player.x += pend.cx - pend.px; player.y += pend.cy - pend.py; }

    player.x += player.vx * dt;
    for (var i = 0; i < list.length; i++) {
      if (list[i].oneWay || !hits(list[i])) continue;
      if (player.vx > 0) player.x = list[i].x - player.w;
      else if (player.vx < 0) player.x = list[i].x + list[i].w;
      player.vx = 0;
    }
    var fell = player.vy;
    var prevBottom = player.y + player.h;
    player.vy = Math.min(player.vy + GRAV * dt, 1250);
    player.y += player.vy * dt;
    player.onGround = false; player.rider = false;
    for (var j = 0; j < list.length; j++) {
      var p = list[j];
      if (!hits(p)) continue;
      if (p.oneWay && (player.vy < 0 || prevBottom > p.y + 10)) continue;
      if (player.vy >= 0) {
        player.y = p.y - player.h;
        player.onGround = true;
        if (p.moving) player.rider = true;
        if (fell > 420) { noiseMeter = Math.min(1.4, noiseMeter + 0.12); noiseBurst(0.10, 0.05, 400); }
      } else {
        player.y = p.y + p.h;
      }
      player.vy = 0;
    }
    if (player.x < 12) { player.x = 12; player.vx = 0; }
    if (player.x + player.w > W - 12) { player.x = W - 12 - player.w; player.vx = 0; }
    if (player.y < 12) { player.y = 12; player.vy = 0; }
  }

  /* ---------------- Nasłuchujący ---------------- */
  function updateEnemy(dt) {
    enemy.alert = Math.max(0, enemy.alert - 0.11 * dt);
    if (noiseMeter > 0.75) {                       // bardzo głośno = namierza na żywo
      enemy.tx = player.x; enemy.ty = player.y;
      enemy.alert = Math.max(enemy.alert, 0.85);
    }
    var tx, ty, spd;
    if (enemy.alert > 0.14) { tx = enemy.tx; ty = enemy.ty; spd = 28 + 115 * enemy.alert; }
    else { tx = LEVEL.enemyHome.x; ty = LEVEL.enemyHome.y; spd = 22; }
    var dx = tx - enemy.x, dy = ty - enemy.y, d = Math.hypot(dx, dy);
    if (d > 1) { enemy.x += (dx / d) * spd * dt; enemy.y += (dy / d) * spd * dt; }

    // udźwiękowione zbliżanie: bicie serca panoramowane w stereo
    var pd = Math.hypot(player.x - enemy.x, player.y - enemy.y);
    heartT -= dt;
    if (heartT <= 0 && pd < 340) {
      heartT = 0.35 + (pd / 340) * 0.9;
      ping(58 + 24 * enemy.alert, 0.16, 0.05 + 0.10 * (1 - pd / 340), 'sine',
           (enemy.x - player.x) / 320);
    }
    if (pd < 20) die('DOTKNĄŁ CIĘ NASŁUCHUJĄCY');
  }

  /* ---------------- pętla stanu gry ---------------- */
  function die(cause) {
    if (state !== 'play') return;
    state = 'dead'; deathCause = cause;
    noiseBurst(0.7, 0.25, 260);
    ping(160, 0.9, 0.18, 'triangle');
  }
  function win() {
    if (state !== 'play') return;
    state = 'win';
    ping(720, 0.5, 0.16); setTimeout(function () { ping(1080, 0.8, 0.14); }, 160);
  }

  function update(dt) {
    now += dt;
    updatePendulum(dt);
    if (state !== 'play') { updatePulses(dt); return; }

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
    updateEnemy(dt);

    // latarnia wyjścia — słaby, powolny sygnał, żeby dało się je odnaleźć
    beaconT -= dt;
    if (beaconT <= 0) {
      beaconT = 3.2;
      var ex = shapes[shapes.length - 1].samples;
      for (var i = 0; i < ex.length; i++) { ex[i].t0 = now; ex[i].s = 0.45; }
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

  function drawGeometry() {
    ctx.lineCap = 'round';
    for (var i = 0; i < shapes.length; i++) {
      var sh = shapes[i], sm = sh.samples;
      var c = COLORS[sh.kind] || COLORS.real;
      var life = sh.kind === 'fake' ? LIFE_FAKE : LIFE_REAL;
      var jitter = sh.kind === 'fake' ? 1.25 : 0.85;
      ctx.lineWidth = sh.kind === 'rope' ? 1 : 1.6;
      for (var j = 0; j < sm.length - 1; j++) {
        var a = sm[j], b = sm[j + 1];
        if (a.seg !== b.seg) continue;
        var aa = alphaOf(a, life), ab = alphaOf(b, life);
        var al = Math.min(aa, ab);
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
  function tremble(s, alpha) {
    return (Math.sin(now * 7.3 + s.k * 1.9) + Math.sin(now * 12.1 + s.k * 0.7)) *
           0.55 * (1.2 - alpha * 0.6);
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
    if (sh.half < Math.PI - 0.01) {
      ctx.lineTo(cx, cy);
      ctx.closePath();
    }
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
      ctx.strokeStyle = 'rgba(0,255,255,' + (0.10 + 0.25 * Math.min(1, chargeT / 0.9)).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(cx, cy, 13 + 10 * Math.min(1, chargeT / 0.9), 0, Math.PI * 2);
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

  function drawEnemy() {
    var echoA = 0, u = (now - enemy.litT) / 2.0;
    if (u >= 0 && u <= 1) echoA = enemy.litS * Math.pow(1 - u, 1.5);
    var ambient = enemy.alert > ALERT_LEVEL ? 0.05 + 0.09 * enemy.alert : 0.02 * enemy.alert;
    var a = Math.max(echoA, ambient);
    if (a < 0.02) return;
    ctx.strokeStyle = 'rgba(255,70,70,' + a.toFixed(3) + ')';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (var i = 0; i <= 12; i++) {
      var ang = (i / 12) * Math.PI * 2;
      var r = 15 + 4 * Math.sin(now * 5 + i * 2.1) + 3 * Math.sin(i * 3.7);
      var x = enemy.x + Math.cos(ang) * r, y = enemy.y + Math.sin(ang) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.stroke();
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
  function drawHUD() {
    var t = charging ? Math.min(1, chargeT / 0.9) : 0;
    var sh = pulseShape(t);
    var y = 508;
    bar(24, y, 150, 10, sh.maxR / 720, 'rgba(0,255,255,0.55)', 'ZASIĘG');
    bar(196, y, 150, 10, sh.half / Math.PI, 'rgba(0,255,255,0.35)', 'SZEROKOŚĆ');

    var loud = Math.min(1, noiseMeter);
    var hot = noiseMeter > ALERT_LEVEL;
    bar(W - 24 - 200, y, 200, 10, loud,
        hot ? 'rgba(255,70,70,0.65)' : 'rgba(0,255,255,0.45)', 'GŁOŚNOŚĆ');
    // próg czujności Nasłuchującego
    ctx.fillStyle = 'rgba(255,70,70,0.7)';
    ctx.fillRect(W - 24 - 200 + 200 * ALERT_LEVEL, y - 3, 1, 16);

    ctx.fillStyle = 'rgba(0,255,255,0.22)';
    ctx.font = '11px "Courier New", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(LEVEL.name, W / 2, y + 9);
    if (state === 'play' && enemy.alert > ALERT_LEVEL) {
      ctx.fillStyle = 'rgba(255,70,70,' + (0.25 + 0.35 * Math.abs(Math.sin(now * 4))).toFixed(3) + ')';
      ctx.fillText('NASŁUCHUJĄCY SIĘ PORUSZYŁ', W / 2, 30);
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
    ctx.fillText('ECHO WIEŻY', W / 2, 118);
    lines(['— SALA WAHADEŁ —'], 148, 14, 0.35);
    lines([
      'Jesteś bezcielesnym echem uwięzionym w ciemnej wieży.',
      'Widzisz tylko to, co odsłoni twój puls.'
    ], 200, 15, 0.45);
    lines([
      'A / D  lub  ← / →   ruch          W / ↑   skok',
      'SPACJA (przytrzymaj i puść)   puls echa       MYSZ   kierunek pulsu',
      'krótkie przytrzymanie = wąski, DALEKI, cichy',
      'długie przytrzymanie = szeroki, BLISKI, GŁOŚNY',
      'R   restart poziomu'
    ], 268, 14, 0.55, 26);
    lines([
      'cyjan = prawdziwa platforma        przygaszona czerwień = fałszywe echo',
      'hałas budzi Nasłuchującego — pilnuj paska głośności'
    ], 400, 13, 0.3);
    lines(['[ ENTER lub SPACJA — zaczynasz ]'], 462, 16,
          (0.4 + 0.35 * Math.abs(Math.sin(now * 2))).toFixed(3));
  }
  function drawDead() {
    ctx.textAlign = 'center';
    ctx.font = '34px "Courier New", monospace';
    ctx.fillStyle = 'rgba(255,80,80,0.8)';
    ctx.fillText('ECHO ZGASŁO', W / 2, 230);
    lines([deathCause], 268, 16, 0.5);
    lines(['[ R — jeszcze raz ]'], 330, 16,
          (0.35 + 0.35 * Math.abs(Math.sin(now * 2))).toFixed(3));
  }
  function drawWin() {
    ctx.textAlign = 'center';
    ctx.font = '34px "Courier New", monospace';
    ctx.fillStyle = 'rgba(140,255,235,0.85)';
    ctx.fillText('WYJŚCIE ODNALEZIONE', W / 2, 230);
    lines([
      'czas: ' + timeAlive.toFixed(1) + ' s     pulsy: ' + pulseCount
    ], 272, 16, 0.5);
    lines(['[ R — od nowa ]'], 330, 16,
          (0.35 + 0.35 * Math.abs(Math.sin(now * 2))).toFixed(3));
  }

  function render() {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    drawGeometry();
    drawPulses();
    if (state === 'play') {
      drawAimPreview();
      drawEnemy();
      drawPlayer();
      drawCrosshair();
      drawHUD();
    } else if (state === 'title') {
      drawTitle();
    } else {
      drawEnemy();
      drawPlayer();
      drawHUD();
      if (state === 'dead') drawDead(); else drawWin();
    }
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

  buildLevel();
  reset();
  resize();
  requestAnimationFrame(frame);
})();
