/* fx.js: canvas layers. Particle hero text (b1) that streams into the infinity retry loop (b2), the agent orb,
   the three gates, plus background dust and film grain. Every frame is recomputed from t (no accumulation). */
(function (G) {
  'use strict';
  var K = G.K, E = K.E, C = K.C;
  var FX = G.FX = {};
  var B = K.B = {};
  WR.beats.forEach(function (b) { B[b.id.split('-')[0]] = b; });

  // ---------- timeline of the loop world ----------
  var T = FX.T = {
    cap: B.b1.s + 1.2,
    morph: B.b1.s + 2.62,
    orb: B.b2.s + 0.55,
    gates: [B.b2.s + 3.8, B.b2.s + 4.1, B.b2.s + 4.4],
    push: B.b3.s - 0.36
  };
  var LOOP = FX.LOOP = { cx: 540, cy: 640, a: 380 };
  var U0 = 0.25, C1 = 0.5, UG1 = 0.06, LAPS = 5;
  var D = T.gates[0] - T.orb;
  var C2 = (LAPS + UG1 - U0 - C1 * D) / (D * D);
  FX.gateU = [UG1 + 0.014, 0.56, 0.25];

  // orb position along the loop, in laps (fractional part = place on the track)
  FX.s = function (t) {
    if (t <= T.orb) return U0;
    if (t < T.gates[0]) { var d = t - T.orb; return U0 + C1 * d + C2 * d * d; }
    var sG = U0 + C1 * D + C2 * D * D;
    return sG - 0.018 * Math.sin(Math.PI * K.P(t, T.gates[0], 0.5));
  };
  FX.speed = function (t) { if (t <= T.orb || t >= T.gates[0]) return 0; return C1 + 2 * C2 * (t - T.orb); };
  FX.fails = [];
  for (var n = 1; n <= LAPS; n++) FX.fails.push(T.orb + (-C1 + Math.sqrt(C1 * C1 + 4 * C2 * (n - U0))) / (2 * C2));
  var VG = 0.06 + 0.22 * (C1 + 2 * C2 * D);
  function flow(t) {
    if (t < T.gates[0]) return 0.06 * Math.max(0, t - B.b2.s + 0.4) + 0.22 * (FX.s(t) - U0);
    var f0 = 0.06 * (T.gates[0] - B.b2.s + 0.4) + 0.22 * (LAPS + UG1 - U0);
    return f0 + VG * (1 - Math.exp(-4 * (t - T.gates[0]))) / 4;
  }

  // ---------- arc-length lookup for the lemniscate ----------
  var LN = 1600, LX = new Float32Array(LN), LY = new Float32Array(LN), LA = new Float32Array(LN);
  (function () {
    var M = 6000, xs = new Float64Array(M + 1), ys = new Float64Array(M + 1), len = new Float64Array(M + 1);
    for (var i = 0; i <= M; i++) {
      var th = i / M * Math.PI * 2, s = Math.sin(th), c = Math.cos(th), d = 1 + s * s;
      xs[i] = LOOP.cx + LOOP.a * c / d; ys[i] = LOOP.cy + LOOP.a * s * c / d;
      if (i > 0) len[i] = len[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
    }
    var total = len[M], j = 0;
    for (var k = 0; k < LN; k++) {
      var target = k / LN * total;
      while (j < M - 1 && len[j + 1] < target) j++;
      var f = (target - len[j]) / Math.max(1e-6, len[j + 1] - len[j]);
      LX[k] = xs[j] + (xs[j + 1] - xs[j]) * f; LY[k] = ys[j] + (ys[j + 1] - ys[j]) * f;
    }
    for (k = 0; k < LN; k++) { var nx = (k + 1) % LN, pv = (k - 1 + LN) % LN; LA[k] = Math.atan2(LY[nx] - LY[pv], LX[nx] - LX[pv]); }
  })();
  FX.at = function (u) {
    u = u - Math.floor(u);
    var f = u * LN, i = Math.floor(f) % LN, nx = (i + 1) % LN, r = f - Math.floor(f);
    return { x: LX[i] + (LX[nx] - LX[i]) * r, y: LY[i] + (LY[nx] - LY[i]) * r, a: LA[i] };
  };

  // ---------- particles from the hero text ----------
  var N = 0, TX, TY, GRP, PH1, PH2, W1, W2, UU, LAT, DEL, SW, SPK, SR, SA, SV, SH;
  var glowTxt, glowRed, glowLime, sprite, spriteR, dustG, dust = [];
  FX.TXT = {};
  var CTX = ['2', 'd'].join('');

  function circleSprite(r, c) {
    var cv = document.createElement('canvas'); cv.width = cv.height = r * 2;
    var g = cv.getContext(CTX), gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, K.rgb(c[0], c[1], c[2], 1)); gr.addColorStop(0.25, K.rgb(c[0], c[1], c[2], 0.55)); gr.addColorStop(1, K.rgb(c[0], c[1], c[2], 0));
    g.fillStyle = gr; g.fillRect(0, 0, r * 2, r * 2); return cv;
  }
  function blur(px) { return 'blur(' + px + 'px)'; }

  FX.build = function (fxCanvas, dustCanvas, grainWrap) {
    FX.c = fxCanvas; FX.g = fxCanvas.getContext(CTX);
    var c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
    var g = c.getContext(CTX);
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = C.white;
    var TWO = String(2);
    g.font = K.font(800, 790, K.BARLOW);
    var m2 = g.measureText(TWO);
    var asc2 = m2.actualBoundingBoxAscent || 560, des2 = m2.actualBoundingBoxDescent || 0;
    var top2 = 336, base2 = top2 + asc2;
    g.fillText(TWO, 540, base2);
    var d2 = g.getImageData(0, 0, 1080, 1920).data;
    g.clearRect(0, 0, 1080, 1920);
    g.font = K.font(800, 206, K.BARLOW);
    var m3 = g.measureText('CALLS MAX');
    var asc3 = m3.actualBoundingBoxAscent || 145;
    var top3 = base2 + des2 + 62, base3 = top3 + asc3;
    g.fillText('CALLS MAX', 540, base3);
    var d3 = g.getImageData(0, 0, 1080, 1920).data;
    FX.TXT = { top2: top2, bot2: base2 + des2, top3: top3, bot3: base3 };

    var step = 7, pts = [];
    for (var y = 0; y < 1920; y += step) for (var x = 0; x < 1080; x += step) {
      var idx = ((y + 3) * 1080 + (x + 3)) * 4 + 3;
      if (d2[idx] > 120) pts.push([x + 3.5, y + 3.5, 0]);
      else if (d3[idx] > 120) pts.push([x + 3.5, y + 3.5, 1]);
    }
    N = pts.length;
    TX = new Float32Array(N); TY = new Float32Array(N); GRP = new Uint8Array(N); PH1 = new Float32Array(N); PH2 = new Float32Array(N);
    W1 = new Float32Array(N); W2 = new Float32Array(N); UU = new Float32Array(N); LAT = new Float32Array(N); DEL = new Float32Array(N); SW = new Float32Array(N);
    SPK = new Uint8Array(N); SR = new Float32Array(N); SA = new Float32Array(N); SV = new Float32Array(N); SH = new Float32Array(N);
    var r = VideoScene.rng(20261210);
    for (var i = 0; i < N; i++) {
      TX[i] = pts[i][0]; TY[i] = pts[i][1]; GRP[i] = pts[i][2];
      PH1[i] = r() * 6.283; PH2[i] = r() * 6.283; W1[i] = 7 + r() * 9; W2[i] = 7 + r() * 9;
      // the text unfolds onto the loop: left half -> left lobe, right half -> right lobe, top -> upper branch
      var fx2 = K.clamp(Math.abs(TX[i] - 540) / 420, 0, 1), upper = TY[i] < 720;
      if (TX[i] < 540) UU[i] = upper ? 0.25 + 0.25 * fx2 : 0.75 - 0.25 * fx2;
      else UU[i] = upper ? 0.75 + 0.25 * fx2 : 0.25 - 0.25 * fx2;
      UU[i] += (r() - 0.5) * 0.05;
      LAT[i] = (r() + r() + r() - 1.5) * 9;
      DEL[i] = 0.3 * K.clamp((TY[i] - 330) / 780, 0, 1) + 0.12 * r(); SW[i] = (r() - 0.5) * 70;
      SPK[i] = (GRP[i] === 0 ? r() < 0.075 : r() < 0.03) ? 1 : 0;
      SR[i] = 50 + r() * 190; SA[i] = r() * 6.283; SV[i] = (r() - 0.5) * 3; SH[i] = 40 + r() * 170;
    }
    // glow of the text (half resolution, blurred once)
    glowTxt = document.createElement('canvas'); glowTxt.width = 540; glowTxt.height = 960;
    var gg = glowTxt.getContext(CTX); gg.filter = blur(16); gg.textAlign = 'center'; gg.textBaseline = 'alphabetic';
    gg.fillStyle = C.lime; gg.font = K.font(800, 395, K.BARLOW); gg.fillText(TWO, 270, base2 / 2);
    gg.fillStyle = C.text; gg.font = K.font(800, 103, K.BARLOW); gg.fillText('CALLS MAX', 270, base3 / 2);
    // glow of the loop track
    function loopGlow(col) {
      var cc = document.createElement('canvas'); cc.width = 540; cc.height = 960;
      var q = cc.getContext(CTX); q.filter = blur(9); q.strokeStyle = col; q.lineWidth = 16; q.lineJoin = 'round';
      q.beginPath(); for (var k = 0; k <= LN; k++) { var p = k % LN; if (k === 0) q.moveTo(LX[p] / 2, LY[p] / 2); else q.lineTo(LX[p] / 2, LY[p] / 2); } q.stroke();
      return cc;
    }
    glowRed = loopGlow(K.rgb(255, 80, 64, 0.9)); glowLime = loopGlow(K.rgb(199, 249, 78, 0.85));
    sprite = circleSprite(64, [214, 255, 120]); spriteR = circleSprite(64, [255, 110, 90]);
    // dust (half-res canvas behind the stage)
    dustG = dustCanvas.getContext(CTX);
    var rd = VideoScene.rng(77);
    for (i = 0; i < 26; i++) dust.push({ x: rd() * 540, y: rd() * 960, d: 0.3 + rd() * 0.7, ph: rd() * 6.28, s: 6 + rd() * 26, lime: rd() < 0.45 });
    FX.dustSprite = circleSprite(32, [255, 255, 255]); FX.dustLime = circleSprite(32, [199, 249, 78]);
    // grain: 4 static noise tiles, one shown per frame
    var rn = VideoScene.rng(9);
    FX.grain = [];
    for (var gi = 0; gi < 4; gi++) {
      var gc = document.createElement('canvas'); gc.width = 270; gc.height = 480;
      var gx = gc.getContext(CTX), im = gx.createImageData(270, 480), px = im.data;
      for (var p2 = 0; p2 < px.length; p2 += 4) { var v = rn() * 255; px[p2] = px[p2 + 1] = px[p2 + 2] = v; px[p2 + 3] = 255; }
      gx.putImageData(im, 0, 0); grainWrap.appendChild(gc); FX.grain.push(gc);
    }
  };

  FX.renderDust = function (t) {
    if (!dustG) return;
    dustG.clearRect(0, 0, 540, 960);
    for (var i = 0; i < dust.length; i++) {
      var o = dust[i];
      var x = o.x + Math.sin(t * 0.23 + o.ph) * 26 * o.d;
      var y = ((o.y - t * 9 * o.d) % 960 + 960) % 960;
      dustG.globalAlpha = (0.05 + 0.11 * o.d) * (0.7 + 0.3 * Math.sin(t * 0.8 + o.ph));
      var sp = o.lime ? FX.dustLime : FX.dustSprite, s = o.s * (0.6 + o.d);
      dustG.drawImage(sp, x - s, y - s, s * 2, s * 2);
    }
    dustG.globalAlpha = 1;
    var gi = Math.floor(t * 12) % 4;
    for (var k = 0; k < 4; k++) FX.grain[k].style.display = k === gi ? 'block' : 'none';
  };

  // ---------- the hero text + loop canvas ----------
  FX.render = function (t) {
    var g = FX.g;
    if (!g) return;
    g.clearRect(0, 0, 1080, 1920);
    if (t > T.push + 0.8) return;
    var tc = T.cap, pre = K.P(t, 0, tc);
    var A, press, size;
    if (t < tc) { A = 3.0 + 5.5 * pre * pre; press = 30 * pre * pre; size = 4.9; }
    else {
      A = K.L(8.5, 0.35, E.outC(K.P(t, tc, 0.16)));
      press = 30 * (1 - E.outB2(K.P(t, tc, 0.36)));
      size = K.L(4.9, 6.7, E.outC(K.P(t, tc, 0.12)));
    }
    var sparkOut = t < tc ? E.outC(pre) : 1 - E.outC(K.P(t, tc, 0.3));
    var fl = flow(t), loopVis = K.P(t, T.morph + 0.25, 0.7);
    var calm = E.ioC(K.P(t, T.gates[0] + 0.15, 0.9));
    var top2 = FX.TXT.top2, h2 = FX.TXT.bot2 - FX.TXT.top2;

    var textVis = 1 - K.P(t, T.morph + 0.1, 0.5);
    if (textVis > 0) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = textVis * (t < tc ? 0.32 + 0.12 * pre : 0.62 - 0.22 * K.P(t, tc + 0.2, 0.8));
      g.drawImage(glowTxt, 0, 0, 1080, 1920);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    if (loopVis > 0) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.55 * loopVis * (1 - calm); if (g.globalAlpha > 0.002) g.drawImage(glowRed, 0, 0, 1080, 1920);
      g.globalAlpha = 0.42 * loopVis * calm; if (g.globalAlpha > 0.002) g.drawImage(glowLime, 0, 0, 1080, 1920);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    }
    var trackCol = calm > 0.5 ? K.rgb(206, 250, 110, 0.9) : K.rgb(255, 104, 86, 0.9);
    var sparkCol = t < tc + 0.25 ? K.rgb(255, 107, 79) : C.lime;
    for (var pass = 0; pass < 4; pass++) {
      g.fillStyle = pass === 0 ? C.lime : pass === 1 ? C.text : pass === 2 ? sparkCol : trackCol;
      for (var i = 0; i < N; i++) {
        var k = t < T.morph ? 0 : E.ioC(K.P(t, T.morph + DEL[i], 0.72));
        var isTrack = k >= 0.5, isSpark = SPK[i] === 1 && sparkOut > 0.01 && k === 0;
        var myPass = isTrack ? 3 : (isSpark ? 2 : GRP[i]);
        if (myPass !== pass) continue;
        var x = TX[i], y = TY[i], sz = size;
        if (k < 1) {
          x += A * Math.sin(t * W1[i] + PH1[i]); y += A * Math.cos(t * W2[i] + PH2[i]);
          if (GRP[i] === 0) y -= press * Math.max(0, 1 - (TY[i] - top2) / h2) * 1.15;
          if (SPK[i] === 1 && sparkOut > 0.01) {
            var ang = SA[i] + t * SV[i], rr = SR[i] * sparkOut;
            x += Math.cos(ang) * rr; y += Math.sin(ang) * rr * 0.55 - sparkOut * SH[i];
          }
        }
        if (k > 0) {
          var p = FX.at(UU[i] + fl), nx = -Math.sin(p.a), ny = Math.cos(p.a);
          var lx = p.x + nx * LAT[i], ly = p.y + ny * LAT[i];
          var sw = Math.sin(Math.PI * k) * SW[i];
          var dx = lx - x, dy = ly - y, dl = Math.sqrt(dx * dx + dy * dy) || 1;
          x = K.L(x, lx, k) + (-dy / dl) * sw; y = K.L(y, ly, k) + (dx / dl) * sw;
          sz = K.L(size, 3.4, k);
        }
        g.fillRect(x - sz / 2, y - sz / 2, sz, sz);
      }
    }
    // the agent orb and its trail
    if (t > T.orb) {
      var pop = E.outB(K.P(t, T.orb, 0.35)), s = FX.s(t);
      var spd = FX.speed(t), trailLen = Math.min(0.32, 0.03 + spd * 0.11);
      var hot = 1 - calm;
      g.globalCompositeOperation = 'lighter';
      for (var j = 30; j >= 1; j--) {
        var q = FX.at(s - trailLen * j / 30), a1 = (1 - j / 30);
        g.globalAlpha = 0.6 * a1 * a1 * pop * (t < T.gates[0] ? 1 : 1 - K.P(t, T.gates[0], 0.25));
        var rs = 8 + 26 * a1;
        g.drawImage(hot > 0.5 ? spriteR : sprite, q.x - rs, q.y - rs, rs * 2, rs * 2);
      }
      var o = FX.at(s), hit = K.decay(t, T.gates[0], 0.5);
      g.globalAlpha = 0.95 * pop; var R = 70 + 60 * hit;
      g.drawImage(hot > 0.5 ? spriteR : sprite, o.x - R, o.y - R, R * 2, R * 2);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.fillStyle = C.white; g.beginPath(); g.arc(o.x, o.y, 15 * pop, 0, Math.PI * 2); g.fill();
    }
    // the three gates
    for (var gi = 0; gi < 3; gi++) {
      var tg = T.gates[gi], dk = K.P(t, tg - 0.17, 0.2);
      if (dk <= 0) continue;
      var kk = E.outB2(dk), gp = FX.at(FX.gateU[gi]);
      var oy = (1 - kk) * -260;
      g.save();
      g.globalAlpha = Math.min(1, dk * 3);
      g.shadowColor = K.rgb(199, 249, 78, 0.8); g.shadowBlur = 26;
      if (gi < 2) {
        g.translate(gp.x, gp.y + oy); g.rotate(gp.a + Math.PI / 2);
        g.fillStyle = C.lime; roundRect(g, -78, -15, 156, 30, 15); g.fill();
      } else {
        g.translate(gp.x, gp.y + oy);
        g.fillStyle = C.ink; g.beginPath(); g.arc(0, 0, 58, 0, Math.PI * 2); g.fill();
        g.lineWidth = 14; g.strokeStyle = C.lime; g.beginPath(); g.arc(0, 0, 52, 0, Math.PI * 2); g.stroke();
        g.shadowBlur = 0; g.fillStyle = C.lime; roundRect(g, -32, -9, 64, 18, 9); g.fill();
      }
      g.restore();
      var sh = K.P(t, tg, 0.55);
      if (sh > 0 && sh < 1) {
        g.strokeStyle = K.rgb(199, 249, 78, 0.85 * (1 - sh)); g.lineWidth = 6 * (1 - sh) + 1;
        g.beginPath(); g.arc(gp.x, gp.y, 30 + 150 * E.outC(sh), 0, Math.PI * 2); g.stroke();
      }
    }
  };
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.arcTo(x + w, y, x + w, y + r, r); g.lineTo(x + w, y + h - r);
    g.arcTo(x + w, y + h, x + w - r, y + h, r); g.lineTo(x + r, y + h); g.arcTo(x, y + h, x, y + h - r, r); g.lineTo(x, y + r); g.arcTo(x, y, x + r, y, r); g.closePath();
  }
})(window);
