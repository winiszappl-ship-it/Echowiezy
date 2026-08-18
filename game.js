/* Echo Wieży — krok 1: szkielet, pętla gry, ruch i grawitacja.
   Na tym etapie geometria jest jeszcze rysowana na stałe (tryb podglądu),
   żeby dało się sprawdzić fizykę przed dodaniem mechaniki echa. */
(function () {
  'use strict';

  var W = 960, H = 540;
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  /* ---------- skalowanie canvasu do okna ---------- */
  var scale = 1;
  function resize() {
    var dpr = window.devicePixelRatio || 1;
    var stage = document.getElementById('stage');
    var availW = stage.clientWidth - 16;
    var availH = stage.clientHeight - 16;
    scale = Math.max(0.25, Math.min(availW / W, availH / H));
    canvas.style.width = (W * scale) + 'px';
    canvas.style.height = (H * scale) + 'px';
    canvas.width = Math.round(W * scale * dpr);
    canvas.height = Math.round(H * scale * dpr);
    ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  /* ---------- wejście ---------- */
  var keys = Object.create(null);
  window.addEventListener('keydown', function (e) {
    keys[e.code] = true;
    if (e.code === 'Space' || e.code.indexOf('Arrow') === 0) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  function held(a, b, c) { return !!(keys[a] || keys[b] || keys[c]); }

  /* ---------- poziom ---------- */
  var platforms = [
    { x: 40, y: 470, w: 220, h: 14 },
    { x: 330, y: 392, w: 160, h: 14 },
    { x: 740, y: 248, w: 190, h: 14 }
  ];

  /* ---------- gracz ---------- */
  var GRAV = 1500, MOVE = 210, JUMP = 520;
  var player = { x: 90, y: 440, w: 14, h: 20, vx: 0, vy: 0, onGround: false };

  function collide(dt) {
    player.x += player.vx * dt;
    for (var i = 0; i < platforms.length; i++) resolveX(platforms[i]);
    player.vy = Math.min(player.vy + GRAV * dt, 1200);
    player.y += player.vy * dt;
    player.onGround = false;
    for (var j = 0; j < platforms.length; j++) resolveY(platforms[j]);
  }
  function overlaps(p) {
    return player.x < p.x + p.w && player.x + player.w > p.x &&
           player.y < p.y + p.h && player.y + player.h > p.y;
  }
  function resolveX(p) {
    if (!overlaps(p)) return;
    if (player.vx > 0) player.x = p.x - player.w;
    else if (player.vx < 0) player.x = p.x + p.w;
    player.vx = 0;
  }
  function resolveY(p) {
    if (!overlaps(p)) return;
    if (player.vy >= 0) { player.y = p.y - player.h; player.onGround = true; }
    else player.y = p.y + p.h;
    player.vy = 0;
  }

  function update(dt) {
    var dir = (held('KeyD', 'ArrowRight') ? 1 : 0) - (held('KeyA', 'ArrowLeft') ? 1 : 0);
    player.vx = dir * MOVE;
    if (held('KeyW', 'ArrowUp') && player.onGround) player.vy = -JUMP;
    collide(dt);
    if (player.y > H + 80) { player.x = 90; player.y = 440; player.vx = player.vy = 0; }
  }

  function render() {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#0ff';
    ctx.lineWidth = 1.5;
    for (var i = 0; i < platforms.length; i++) {
      var p = platforms[i];
      ctx.strokeRect(p.x + 0.5, p.y + 0.5, p.w, p.h);
    }
    ctx.fillStyle = '#0ff';
    ctx.fillRect(player.x, player.y, player.w, player.h);
  }

  var last = 0;
  function frame(now) {
    var dt = Math.min((now - last) / 1000 || 0, 1 / 30);
    last = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }

  resize();
  requestAnimationFrame(frame);
})();
