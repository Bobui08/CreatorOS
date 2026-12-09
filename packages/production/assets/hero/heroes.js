// WR hero compositions (A7). Inlined verbatim
// into each compiled scene with a hero shot;
// the scene lineage records this file's sha256.
// Pure functions of lt (seconds into the shot).

// code_swarm: the five lines below ARE the
// composition. 2,400 points in 3D form a
// torus knot, the camera orbits, then the
// swarm flies apart and re-forms as a word.
function codeSwarm(particles, torusKnot, word, camera, light) {
  // @swarm:start
  var swarm = particles({ count: 2400 });
  swarm.form(torusKnot({ p: 2, q: 3 }));
  swarm.morph(word(), { at: 1.6 });
  camera.orbit({ turn: 0.45, tilt: 0.35 });
  light.bloom({ size: 26, alpha: 0.55 });
  // @swarm:end
}

// code_to_motion: the four lines below ARE the
// composition. The scene shows them and lights
// each one as the shape it creates appears.
function codeToMotion(circle, bars, glow) {
  // @composition:start
  var ring = circle({ r: 150 });
  ring.dash({ spin: 260 });
  bars([0.45, 0.8, 0.55, 0.95, 0.65]);
  glow({ width: 46, alpha: 0.35 });
  // @composition:end
}

// Sizes are composition units. The ring and the bars
// sit side by side or stacked, whichever is larger,
// and the whole drawing scales to fit the canvas
// (like an SVG viewBox): nothing is cut or overlaps.
function heroCode(cv, pal) {
  var W = cv.width, H = cv.height, g = cv.getContext('2d');
  var shape = { r: 0, spin: 0, bars: [], glow: { width: 0, alpha: 0 } };
  codeToMotion(
    function (o) { shape.r = o.r; return { dash: function (d) { shape.spin = d.spin; } }; },
    function (hs) { shape.bars = hs; },
    function (o) { shape.glow = o; }
  );
  var n = shape.bars.length, bw = 70, gap = 26, barH = 170, sp = 56;
  var barsW = Math.max(0, n * bw + (n - 1) * gap);
  // 1.1: the ring's outBack overshoot; the glow or the 14 px dash, whichever is wider
  var ringD = 2 * shape.r * 1.1 + Math.max(14, shape.glow.width);
  var kSide = Math.min(W / (ringD + sp + barsW), H / Math.max(ringD, barH));
  var kStack = Math.min(W / Math.max(ringD, barsW), H / (ringD + sp + barH));
  var across = kSide >= kStack, k = Math.min(1.5, Math.max(kSide, kStack));
  var boxW = across ? ringD + sp + barsW : Math.max(ringD, barsW);
  var boxH = across ? Math.max(ringD, barH) : ringD + sp + barH;
  var cx = across ? ringD / 2 : boxW / 2, cy = boxH - ringD / 2 - (across ? 0 : sp + barH);
  var x0 = across ? ringD + sp : (boxW - barsW) / 2, base = boxH, top = 0;
  shape.bars.forEach(function (h) { top = Math.max(top, h); });
  return function (lt, first) {
    var k0 = first ? 1.2 : 0;
    var on = function (j) { return E.outCubic(P(lt + k0, 0.35 + j * 0.6, 0.45)); };
    var q0 = on(0), q1 = on(1), q2 = on(2), q3 = on(3), R = Math.max(1, shape.r * E.outBack(q0));
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
    g.setTransform(k, 0, 0, k, (W - boxW * k) / 2, (H - boxH * k) / 2);
    if (q3 > 0) { g.globalAlpha = shape.glow.alpha * q3; g.strokeStyle = pal.accent; g.lineWidth = shape.glow.width; g.beginPath(); g.arc(cx, cy, R, 0, 6.2832); g.stroke(); }
    g.globalAlpha = 1; g.strokeStyle = pal.accent; g.lineWidth = 14; g.setLineDash([36, 22]); g.lineDashOffset = -(lt + k0) * shape.spin * q1;
    if (q0 > 0) { g.beginPath(); g.arc(cx, cy, R, 0, 6.2832); g.stroke(); }
    g.setLineDash([]);
    shape.bars.forEach(function (h, j) { var hh = barH * Math.min(1, h) * E.outCubic(P(lt + k0, 1.55 + j * 0.08, 0.5)) * q2; g.fillStyle = h === top ? pal.accent : pal.fg; g.globalAlpha = 0.92; g.fillRect(x0 + j * (bw + gap), base - hh, bw, hh); });
    g.globalAlpha = 1; g.setTransform(1, 0, 0, 1, 0, 0);
  };
}

// particle_assemble: particles fly into the text drawn on a 5x7 dot grid (each lit cell = 4 particles)
var FONT5 = { A: [14,17,17,17,31,17,17], B: [30,17,17,30,17,17,30], C: [14,17,16,16,16,17,14], D: [28,18,17,17,17,18,28], E: [31,16,16,30,16,16,31], F: [31,16,16,30,16,16,16], G: [14,17,16,23,17,17,15], H: [17,17,17,31,17,17,17], I: [14,4,4,4,4,4,14], J: [7,2,2,2,2,18,12], K: [17,18,20,24,20,18,17], L: [16,16,16,16,16,16,31], M: [17,27,21,21,17,17,17], N: [17,17,25,21,19,17,17], O: [14,17,17,17,17,17,14], P: [30,17,17,30,16,16,16], Q: [14,17,17,17,21,18,13], R: [30,17,17,30,20,18,17], S: [15,16,16,14,1,1,30], T: [31,4,4,4,4,4,4], U: [17,17,17,17,17,17,14], V: [17,17,17,17,17,10,4], W: [17,17,17,21,21,21,10], X: [17,17,10,4,10,17,17], Y: [17,17,17,10,4,4,4], Z: [31,1,2,4,8,16,31],
  '0': [14,17,19,21,25,17,14], '1': [4,12,4,4,4,4,14], '2': [14,17,1,2,4,8,31], '3': [31,2,4,2,1,17,14], '4': [2,6,10,18,31,2,2], '5': [31,16,30,1,1,17,14], '6': [6,8,16,30,17,17,14], '7': [31,1,2,4,8,8,8], '8': [14,17,17,14,17,17,14], '9': [14,17,17,15,1,2,12], '$': [4,15,20,14,5,30,4], '%': [24,25,2,4,8,19,3], '.': [0,0,0,0,0,12,12], '+': [0,4,4,31,4,4,0], '-': [0,0,0,31,0,0,0], ' ': [0,0,0,0,0,0,0] };
function heroParticles(cv, txt, pal, rng) {
  var W = cv.width, H = cv.height, g = cv.getContext('2d'), s = (txt || '').toUpperCase().slice(0, 12), n = Math.max(1, s.length), cols = n * 6 - 1;
  var cell = Math.max(6, Math.min(64, Math.floor((W - 40) / cols), Math.floor((H - 40) / 7))), ox = (W - cols * cell) / 2, oy = (H - 7 * cell) / 2, pts = [], dust = [], rad = Math.max(2, cell * 0.2);
  for (var c = 0; c < n; c++) { var gl = FONT5[s.charAt(c)] || FONT5[' ']; for (var row = 0; row < 7; row++) for (var col = 0; col < 5; col++) if (gl[row] & (16 >> col)) for (var k = 0; k < 4; k++) pts.push({ tx: ox + (c * 6 + col) * cell + ((k % 2) + 0.5) * cell / 2, ty: oy + row * cell + (Math.floor(k / 2) + 0.5) * cell / 2, sx: rng() * W, sy: rng() * H, d: rng() * 0.5, ph: rng() * 6.2832 }); }
  for (var i = 0; i < 160; i++) dust.push({ x: rng() * W, y: rng() * H, v: 10 + rng() * 30, ph: rng() * 6.2832 });
  return function (lt, first) {
    var t0 = first ? 0.55 : 0;
    g.clearRect(0, 0, W, H); g.fillStyle = pal.sub;
    dust.forEach(function (p) { g.globalAlpha = 0.18 + 0.12 * Math.sin(lt * 2 + p.ph); g.fillRect(p.x, (((p.y - p.v * lt) % H) + H) % H, 3, 3); });
    g.fillStyle = pal.accent;
    pts.forEach(function (p) { var q = E.outCubic(P(lt + t0, p.d, 1.1)), sw = (1 - q) * 60, x = L(p.sx, p.tx, q) + Math.sin(lt * 3 + p.ph) * sw, y = L(p.sy, p.ty, q) + Math.cos(lt * 3 + p.ph) * sw; g.globalAlpha = 0.25 * q; g.beginPath(); g.arc(x, y, rad * 2.2, 0, 6.2832); g.fill(); g.globalAlpha = 0.55 + 0.45 * q; g.beginPath(); g.arc(x, y, rad, 0, 6.2832); g.fill(); });
    g.globalAlpha = 1;
  };
}

// wireframe_globe: a rotating wireframe sphere (front lines bright, back lines dim) with three orbiting points
function heroGlobe(cv, pal) {
  var W = cv.width, H = cv.height, g = cv.getContext('2d'), cx = W / 2, cy = H / 2, R0 = Math.min(W, H) * 0.42, tilt = 0.38;
  function pr(la, lo, rot, R) { var x = Math.cos(la) * Math.sin(lo + rot), y = Math.sin(la), z = Math.cos(la) * Math.cos(lo + rot); return [cx + R * x, cy - R * (y * Math.cos(tilt) - z * Math.sin(tilt)), y * Math.sin(tilt) + z * Math.cos(tilt)]; }
  function line(p) { for (var i = 1; i < p.length; i++) { g.globalAlpha = p[i - 1][2] + p[i][2] > 0 ? 0.95 : 0.16; g.beginPath(); g.moveTo(p[i - 1][0], p[i - 1][1]); g.lineTo(p[i][0], p[i][1]); g.stroke(); } }
  return function (lt, first) {
    var rot = (lt + (first ? 0.8 : 0)) * 0.7, R = R0 * (0.6 + 0.4 * (first ? 1 : E.outCubic(P(lt, 0, 0.8)))), k, a;
    g.clearRect(0, 0, W, H); g.strokeStyle = pal.accent; g.lineWidth = 4;
    for (a = -60; a <= 60; a += 30) { var p1 = []; for (k = 0; k <= 48; k++) p1.push(pr(a * Math.PI / 180, (k / 48) * 6.2832, rot, R)); line(p1); }
    for (a = 0; a < 180; a += 30) { var p2 = []; for (k = 0; k <= 48; k++) p2.push(pr((k / 48) * 6.2832 - Math.PI, a * Math.PI / 180, rot, R)); line(p2); }
    g.globalAlpha = 1; g.fillStyle = pal.fg;
    for (k = 0; k < 3; k++) { var o = pr(0.35 * Math.sin(lt + k * 2.1), lt * 1.4 + k * 2.0944, 0, R * 1.18); g.globalAlpha = o[2] > 0 ? 1 : 0.3; g.beginPath(); g.arc(o[0], o[1], 12, 0, 6.2832); g.fill(); }
    g.globalAlpha = 1;
  };
}

// Draws code_swarm: real 3D points (perspective, depth of field,
// additive glow, motion streaks). The word is hero.text or the
// heading; with no letters the swarm re-forms as a sphere.
function heroSwarm(cv, txt, pal, rng) {
  var W = cv.width, H = cv.height, g = cv.getContext('2d'), cfg = { n: 0, from: null, to: null, at: 0, turn: 0, tilt: 0, size: 0, alpha: 0 };
  codeSwarm(
    function (o) { cfg.n = o.count; return { form: function (s) { cfg.from = s; }, morph: function (s, m) { cfg.to = s; cfg.at = m.at; } }; },
    function (o) { return function (i, n) { var u = (i / n) * 6.2832, r = Math.cos(o.q * u) + 2, a = rng() * 6.2832, b = rng() * 6.2832, w = 0.05 + 0.1 * rng(); return [r * Math.cos(o.p * u) / 3 + w * Math.cos(a) * Math.sin(b), r * Math.sin(o.p * u) / 3 + w * Math.sin(a) * Math.sin(b), -Math.sin(o.q * u) / 3 + w * Math.cos(b)]; }; },
    function () { return 'word'; },
    { orbit: function (o) { cfg.turn = o.turn; cfg.tilt = o.tilt; } },
    { bloom: function (o) { cfg.size = o.size; cfg.alpha = o.alpha; } }
  );
  var s = (txt || '').toUpperCase().slice(0, 12), cells = [], c, row, col;
  for (c = 0; c < s.length; c++) { var gl = FONT5[s.charAt(c)] || FONT5[' ']; for (row = 0; row < 7; row++) for (col = 0; col < 5; col++) if (gl[row] & (16 >> col)) cells.push([c * 6 + col, row]); }
  var cols = Math.max(1, s.length * 6 - 1), cw = Math.min(2.5 / cols, 1.25 / 7), n = cfg.n, P0 = [], P1 = [], D = [], tone = [];
  for (var i = 0; i < n; i++) {
    P0.push(cfg.from(i, n));
    if (cfg.to === 'word' && cells.length) { var ce = cells[i % cells.length]; P1.push([(ce[0] + rng() - cols / 2) * cw, (3.5 - ce[1] - rng()) * cw, (rng() - 0.5) * 0.22]); }
    else { var yy = 1 - 2 * (i + 0.5) / n, rr = Math.sqrt(1 - yy * yy), ph = i * 2.39996; P1.push([0.8 * rr * Math.cos(ph), 0.8 * yy, 0.8 * rr * Math.sin(ph)]); }
    D.push(0.45 * (P1[i][0] / 2.5 + 0.5) + 0.12 * rng()); tone.push(rng() < 0.28 ? 1 : 0);
  }
  var j, dust = []; for (i = 0; i < 150; i++) dust.push([rng() * 2 - 1, rng() * 2 - 1, rng(), rng() * 6.2832]);
  function sprite(col, core) { var sc = document.createElement('canvas'); sc.width = sc.height = 64; var x = sc.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, core); gr.addColorStop(0.25, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return sc; }
  var spA = sprite(pal.accent, '#FFFFFF'), spF = sprite(pal.fg, '#FFFFFF'), cx = W / 2, cy = H / 2, CAM = 3.2;
  // a: orbit angle, sw: the word's sway, q: morph 0..1; returns [x, y] on a unit screen, perspective k, depth z
  function proj(j, a, sw, q) {
    var ca = Math.cos(a), sa = Math.sin(a), ct = Math.cos(cfg.tilt), st = Math.sin(cfg.tilt);
    var p = P0[j], x = p[0] * ca + p[2] * sa, z = -p[0] * sa + p[2] * ca, y = p[1] * ct - z * st; z = p[1] * st + z * ct;
    var w = P1[j], wx = w[0] * Math.cos(sw) + w[2] * Math.sin(sw), wz = -w[0] * Math.sin(sw) + w[2] * Math.cos(sw);
    var boom = 1 + 0.35 * Math.sin(3.1416 * q), X = L(x, wx, q) * boom, Y = L(y, w[1], q) * boom + 0.12 * Math.sin(3.1416 * q), Z = L(z, wz, q) * boom;
    var k = (CAM - 1) / (CAM - Z);
    return [X * k, Y * k, k, Z];
  }
  // fit like an SVG viewBox: the knot at every orbit angle and the swaying word stay inside the canvas
  // (each shape gets its own scale; the scale moves with the morph)
  function fit(angles, sways, q) { var ex = 0.01, ey = 0.01, f, m, u; for (m = 0; m < angles; m++) for (u = 0; u < sways.length; u++) for (j = 0; j < n; j += 3) { f = proj(j, m * 6.2832 / angles, sways[u], q); ex = Math.max(ex, Math.abs(f[0])); ey = Math.max(ey, Math.abs(f[1])); } return Math.min((W / 2 - 16) / ex, (H / 2 - 16) / ey); }
  var R0 = fit(36, [0], 0), R1 = fit(1, [-0.18, 0, 0.18], 1);
  function pos(j, t) {
    var q = cfg.to ? E.inOutCubic(P(t, cfg.at + D[j], 0.9)) : 0, f = proj(j, t * cfg.turn, 0.18 * Math.sin(t * 0.9), q), R = L(R0, R1, q);
    return [cx + f[0] * R, cy - f[1] * R, f[2], f[3], q];
  }
  return function (lt, first) {
    var t = lt + (first ? 0.4 : 0);
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, W, H);
    var halo = g.createRadialGradient(cx, cy, 0, cx, cy, Math.min(W, H) * 0.6); halo.addColorStop(0, hexA(pal.accent, 0.10)); halo.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = halo; g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = 'lighter';
    for (j = 0; j < dust.length; j++) { var d = dust[j], dx = ((d[0] + 0.02 * t * (0.5 + d[2]) + 1) % 2 + 2) % 2 - 1; g.globalAlpha = (0.15 + 0.2 * d[2]) * (0.6 + 0.4 * Math.sin(t * 1.7 + d[3])); g.drawImage(spF, cx + dx * W * 0.55 - 4, cy + d[1] * H * 0.55 - 4, 8, 8); }
    for (j = 0; j < n; j++) {
      var p = pos(j, t), depth = (p[3] + 1) / 2, blur = Math.abs(p[3] - 0.25), sz = (6 + 10 * p[2] * p[2]) * (1 + 1.6 * blur), sp = tone[j] ? spF : spA;
      g.globalAlpha = Math.min(1, (0.28 + 0.72 * depth) / (1 + 1.4 * blur));
      g.drawImage(sp, p[0] - sz / 2, p[1] - sz / 2, sz, sz);
      if (j % 7 === 0) { var bz = cfg.size * p[2]; g.globalAlpha = cfg.alpha * 0.35 * depth; g.drawImage(spA, p[0] - bz / 2, p[1] - bz / 2, bz, bz); }
      if (p[4] > 0.02 && p[4] < 0.98) { var o = pos(j, t - 0.06); g.globalAlpha = 0.35 * depth; g.strokeStyle = tone[j] ? pal.fg : pal.accent; g.lineWidth = 1.5 * p[2]; g.beginPath(); g.moveTo(o[0], o[1]); g.lineTo(p[0], p[1]); g.stroke(); }
    }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  };
}
