/* shots.js: wires the static DOM of every shot (setup) and draws the whole frame from t (render). */
(function (G) {
  'use strict';
  var K = G.K, E = K.E, FX = G.FX, B = K.B, P = K.P, L = K.L, $ = K.$, C = K.C;
  var SH = G.SH = {};
  var el = {}, VC = null, VC2 = null, VT = null, LK = {}, allLinks = [];
  var LIME = C.lime, RED = C.red, AMB = C.amb, INK = C.ink;
  var b1 = B.b1, b2 = B.b2, b3 = B.b3, b4 = B.b4, b5 = B.b5, b6 = B.b6, b7 = B.b7, b8 = B.b8, b9 = B.b9;

  // ---------- timeline, anchored on the measured beats ----------
  var T3 = { k1: b3.s + 1.35, h1: b3.s + 1.85, fill1: b3.s + 2.2, k2: b3.s + 2.45, h2: b3.s + 2.9, fill2: b3.s + 3.18,
    k3: b3.s + 3.5, h3: b3.s + 3.8, h4: b3.s + 4.25, tot: b3.s + 4.35, run: b3.s + 4.75, hit: b3.s + 5.18, never: b3.s + 5.35, out: b4.s - 0.25 };
  var T4 = { drop: b4.s + 0.2, quota: b4.s + 0.5, hop: b4.s + 1.75, land: b4.s + 2.5, fover: b4.s + 2.7, vin: b4.s + 3.05,
    h6: b4.s + 3.45, once: b4.s + 3.55, h5: b4.s + 3.75, out: b5.s - 0.35 };
  var T5 = { wipe: b5.s - 0.35, ticks: b5.s + 0.1, tree: b5.s + 0.4, lbl: b5.s + 1.5, c0: b5.s + 2.1, c1: b5.s + 4.1, flag: b5.s + 4.35,
    rout: b5.s + 4.8, vin: b5.s + 4.85, shock: b5.s + 5.35, h7: b5.s + 5.5, killed: b5.s + 6.2 };
  var T6 = { wipe: b6.s - 0.2, tin: b6.s - 0.3, appr: b6.s + 0.8, ins1: b6.s + 1.05, run: b6.s + 1.35, back1: b6.s + 1.4, used: b6.s + 1.75,
    ins2: b6.s + 2.15, ref: b6.s + 2.45, refStamp: b6.s + 3.0, shrink: b6.s + 3.45, vin: b6.s + 3.45, h8: b6.s + 3.95, lnk: b6.s + 4.3, never: b6.s + 4.7, out: b7.s - 0.3 };
  var T7 = { flip: b7.s - 0.3, tick0: b7.s + 0.45, tickGap: 0.26, crop: b7.s + 1.75, h9: b7.s + 2.3, back: b7.s + 3.0, h10: b7.s + 3.75, h11: b7.s + 4.0,
    rin: b7.s + 4.25, r0: b7.s + 4.45, rgap: 0.2, ctch: b7.s + 5.2, out: b8.s - 0.4 };
  var T8 = { inn: b8.s - 0.05, on: [b8.s + 1.35, b8.s + 2.4, b8.s + 3.55], all: b8.s + 3.85 };
  var T9 = { lift: b9.s, title: b9.s + 0.25, q: [b9.s + 0.4, b9.s + 0.65, b9.s + 0.9], box: b9.s + 1.3, type0: b9.s + 2.0, type1: b9.s + 2.9, arrow: b9.s + 2.1 };
  SH.T = { T3: T3, T4: T4, T5: T5, T6: T6, T7: T7, T8: T8, T9: T9 };

  function link(name, color) { var l = new K.Link($('links'), color); l.used = false; LK[name] = l; allLinks.push(l); return l; }
  function drawLink(name, a, b, k, alpha, bend) { var l = LK[name]; l.used = true; l.draw(a, b, k, alpha, bend); }
  function q(root, sel) { return root.querySelector(sel); }
  function pt(x, y) { return K.px(x) + ' ' + K.px(y); }
  function wedge(k, cx, cy, ox, oy, comp) {
    var a0 = -Math.PI / 2, a1 = a0 + Math.PI * 2 * k, R = 2600, pts = [pt(cx - ox, cy - oy)];
    var from = comp ? a1 : a0, to = comp ? a0 + Math.PI * 2 : a1, n = Math.max(2, Math.ceil((to - from) / 0.15));
    for (var i = 0; i <= n; i++) { var a = from + (to - from) * i / n; pts.push(pt(cx + Math.cos(a) * R - ox, cy + Math.sin(a) * R - oy)); }
    return 'polygon(' + pts.join(',') + ')';
  }
  function slashX(k) { return L(-120, 1900, k); }
  function slash(k, ox, oy, comp) {
    var xk = slashX(k);
    var p = comp ? [[xk, 0], [2300, 0], [2300, 1920], [xk - 760, 1920]] : [[-1000, 0], [xk, 0], [xk - 760, 1920], [-1000, 1920]];
    return 'polygon(' + p.map(function (v) { return pt(v[0] - ox, v[1] - oy); }).join(',') + ')';
  }
  function clip(e, v) { if (e.style.clipPath !== v) e.style.clipPath = v; }
  function rotAround(a, cx, cy) { return 'rotate(' + a.toFixed(1) + ' ' + cx + ' ' + cy + ')'; }
  var SHD = K.rgb(0, 0, 0, 0.5), SHD2 = K.rgb(0, 0, 0, 0.55);

  // ======================= BUILD =======================
  SH.build = function () {
    K.NS = $('links').namespaceURI;
    el.chap = $('chap'); el.chapN = $('chapN'); el.chapT = $('chapT'); el.pips = el.chap.querySelectorAll('.pips i'); el.tile = q(el.chap, '.tile');
    // b1 / b2
    el.w12 = $('w12'); el.cap = $('cap'); el.status = $('status'); el.stPill = q(el.status, '.pill'); el.stDot = q(el.status, '.dot'); el.stV = q(el.status, '.v');
    el.step = $('stepCard'); el.stepLbl = $('stepLbl'); el.clock = $('clock'); el.clockLbl = $('clockLbl');
    el.clkM = $('clkM'); el.clkH = $('clkH'); el.clkSpin = $('clkSpin');
    el.log = $('log'); el.logLines = Array.prototype.slice.call(el.log.querySelectorAll('.ln'));
    el.cnt = $('cnt'); el.cntDigits = el.cnt.querySelectorAll('#cntNum span'); el.cntTxt = $('cntTxt');
    // viewers (real proof pictures)
    VC = new K.Viewer($('vwrap'), 'a-code', 'vcode');
    VT = new K.Viewer($('vwrap'), 'a-tests', 'vtests');
    VC.box('h0', [126, 214, 954, 310], LIME, 14);
    VC.box('h1', [576, 220, 940, 262], LIME); VC.box('h2', [68, 264, 306, 306], LIME); VC.box('h3', [718, 262, 876, 266], LIME, 2);
    VC.box('h4a', [188, 308, 1002, 350], LIME); VC.box('h4b', [68, 352, 492, 394], LIME);
    VC.box('h8a', [604, 599, 1002, 641], RED); VC.box('h8b', [68, 643, 500, 685], RED);
    VC2 = new K.Viewer($('vwrap'), 'a-code', 'vcode2');
    VC2.box('h5', [188, 396, 796, 438], LIME); VC2.box('h6', [526, 440, 666, 482], RED);
    VT.box('h7', [64, 630, 502, 674], LIME);
    VT.box('h9', [62, 1286, 652, 1382], LIME);
    VT.box('h10', [704, 454, 956, 498], AMB); VT.box('h11', [736, 1114, 868, 1158], AMB);
    el.vtTicks = [300, 476, 652, 828, 1048].map(function (y) {
      var g = K.svg('g', {}, VT.ov);
      return { g: g, c1: K.svg('circle', { cx: 88, cy: y, r: 26, fill: 'none', stroke: LIME, 'stroke-width': 5 }, g), c2: K.svg('circle', { cx: 88, cy: y, r: 26, fill: 'none', stroke: LIME, 'stroke-width': 4 }, g) };
    });
    // b3
    el.s3 = $('s3'); el.meter = $('meter'); el.mTitle = $('mTitle'); el.mIn = $('mIn'); el.slot1 = $('slot1'); el.slot2 = $('slot2'); el.wall = $('wall'); el.ghost = $('ghost');
    el.gLoop = $('gLoop'); el.gHead = $('gHead'); el.gX = $('gX'); el.mBrace = $('mBrace'); el.mTotal = $('mTotal'); el.never = $('never'); el.mOrb = $('mOrb');
    [el.slot1, el.slot2].forEach(function (s) { s._b = q(s, 'b'); s._n = q(s, '.n'); });
    link('l31', LIME); link('l32', LIME);
    // b4
    el.s4 = $('s4'); el.w4a = $('w4a'); el.w4hop = $('w4hop'); el.callPill = $('callPill'); el.provA = $('provA'); el.provB = $('provB');
    el.aBadge = $('aBadge'); el.bBadge = $('bBadge'); el.quota = $('quota'); el.fover = $('fover'); el.once = $('once'); el.orb4 = $('orb4');
    el.hopLen = el.w4hop.getTotalLength(); el.dropLen = el.w4a.getTotalLength();
    el.w4hop.setAttribute('stroke-dasharray', [el.hopLen.toFixed(1), el.hopLen.toFixed(1)].join(' '));
    el.provA._s = q(el.provA, 'svg path'); el.provB._s = q(el.provB, 'svg path');
    link('l4q', RED);
    // b5
    el.s5 = $('s5'); el.ringFg = $('ringFg'); el.shock = $('shock'); el.tTop = $('tTop'); el.tFlag = $('tFlag'); el.killSt = $('killSt');
    el.tRead = $('tRead'); el.tNum = $('tNum'); el.tUnit = $('tUnit');
    el.ringC = 2 * Math.PI * 268;
    el.ringFg.setAttribute('stroke-dasharray', [el.ringC.toFixed(1), el.ringC.toFixed(1)].join(' '));
    el.ticks = [];
    for (var i = 0; i < 60; i++) {
      var a = i / 60 * Math.PI * 2 - Math.PI / 2, major = i % 5 === 0, r0 = major ? 292 : 298, r1 = major ? 322 : 314;
      el.ticks.push(K.svg('line', { x1: (540 + Math.cos(a) * r0).toFixed(1), y1: (640 + Math.sin(a) * r0).toFixed(1), x2: (540 + Math.cos(a) * r1).toFixed(1), y2: (640 + Math.sin(a) * r1).toFixed(1),
        stroke: major ? C.text : K.rgb(255, 255, 255, 0.35), 'stroke-width': major ? 5 : 3, 'stroke-linecap': 'round' }, $('tks')));
    }
    el.tLines = Array.prototype.slice.call($('treeL').querySelectorAll('path'));
    var NODES = [[540, 545], [400, 680], [540, 680], [680, 680], [360, 780], [450, 790], [630, 790], [720, 780]];
    el.nodes = Array.prototype.slice.call(el.s5.querySelectorAll('.pnode')).map(function (n, k) { return { e: n, d: Math.hypot(NODES[k][0] - 540, NODES[k][1] - 640), dead: false }; });
    el.lineNodes = [[0, 1], [0, 2], [0, 3], [1, 4], [1, 5], [3, 6], [3, 7]];
    el.pulses = el.tLines.map(function (p) { return { p: p, len: p.getTotalLength(), c: K.svg('circle', { r: 7, fill: LIME }, $('pulses')) }; });
    // b6
    el.s6 = $('s6'); el.tktGroup = $('tktGroup'); el.ticket = $('ticket'); el.punch = $('punch'); el.stA = $('stA'); el.stU = $('stU'); el.stR = $('stR');
    el.scanner = $('scanner'); el.led = q(el.scanner, '.led'); el.proc = $('proc'); el.procPill = q(el.proc, '.pill'); el.procV = q(el.proc, '.v'); el.procPw = q(el.proc, '.pw');
    link('l6', RED);
    el.slashGlow = K.svg('line', { stroke: K.rgb(199, 249, 78, 0.25), 'stroke-width': 44, 'stroke-linecap': 'round' }, $('links'));
    el.slashLine = K.svg('line', { stroke: LIME, 'stroke-width': 12, 'stroke-linecap': 'round' }, $('links'));
    // b7
    el.s7 = $('s7'); el.receipt = $('receipt'); el.rRows = el.receipt.querySelectorAll('.row'); el.rCatch = q(el.receipt, '.catch'); el.rHl = q(el.receipt, '.catch .hl'); el.rSub = q(el.receipt, '.sub');
    // b8 / b9
    el.s8 = $('s8'); el.panel = $('panel'); el.pTitle = $('pTitle'); el.pBadge = $('pBadge'); el.pSheen = $('pSheen');
    el.prows = ['pr0', 'pr1', 'pr2'].map(function (id) {
      var r = $(id);
      return { r: r, sw: q(r, '.sweep'), tg: q(r, '.tg'), kn: q(r, '.kn'), ck: q(r, '.kn svg'), qm: q(r, '.q'), b: q(r, '.tx b') };
    });
    el.s9 = $('s9'); el.cbox = $('cbox'); el.cTyped = $('cTyped'); el.cPh = $('cPh'); el.cCaret = $('cCaret'); el.arrow = $('arrow');
  };

  // ======================= RENDER =======================
  var CH = [{ s: b3.s + 0.05, n: String(1), t: 'CALL BUDGET' }, { s: b5.s + 0.1, n: String(2), t: 'HARD TIMER' }, { s: b6.s + 0.2, n: String(3), t: 'SINGLE-USE APPROVAL' }];
  function renderHeader(t) {
    var on = K.win(t, CH[0].s, b7.s - 0.1, 0.35, 0.3);
    K.show(el.chap, on > 0); if (on <= 0) return;
    K.op(el.chap, on);
    var idx = 0; for (var i = 0; i < CH.length; i++) if (t >= CH[i].s) idx = i;
    K.txt(el.chapN, CH[idx].n); K.txt(el.chapT, CH[idx].t);
    var k = E.outC(P(t, CH[idx].s, 0.45));
    el.chapT.style.transform = 'translateY(' + K.px((1 - k) * 92) + ')';
    el.tile.style.transform = K.persp(400) + ' rotateX(' + ((1 - E.outB(P(t, CH[idx].s, 0.5))) * 90).toFixed(1) + 'deg)';
    for (var p = 0; p < 3; p++) el.pips[p].style.background = p <= idx ? LIME : K.rgb(255, 255, 255, 0.16);
  }

  // ---------------- b1 + b2 world ----------------
  function renderW12(t) {
    var on = t < b3.s + 0.3;
    K.show(el.w12, on); if (!on) return;
    var push = E.inC(P(t, FX.T.push, 0.45));
    var slow = E.ioS(P(t, b2.s, FX.T.push - b2.s));
    var g1 = FX.at(FX.gateU[0]);
    el.w12.style.transformOrigin = pt(g1.x, g1.y);
    var sc = (1 + 0.035 * slow) * (1 + 2.8 * push);
    el.w12.style.transform = sc > 1.0005 ? K.sc(sc) : 'none';
    K.op(el.w12, 1 - P(t, FX.T.push + 0.2, 0.25));
    FX.render(t);
    renderB1(t); renderB2(t);
  }
  function renderB1(t) {
    var tc = FX.T.cap;
    var capOn = t >= tc - 0.2 && t < b2.s + 0.5;
    K.show(el.cap, capOn);
    if (capOn) {
      var y = L(-420, 0, E.inC(P(t, tc - 0.2, 0.2)));
      var sq = K.ring(t, tc, 34, 9);
      var out = E.inC(P(t, FX.T.morph, 0.45));
      el.cap.style.transform = 'translateY(' + K.px(y - out * 120) + ') scaleY(' + (1 - 0.4 * sq).toFixed(3) + ') scaleX(' + (1 + 0.06 * sq).toFixed(3) + ')';
      K.op(el.cap, 1 - out);
    }
    var stOn = t < b2.s + 0.35;
    K.show(el.status, stOn);
    if (stOn) {
      var ts = b1.s + 2.05, stopped = t >= ts;
      K.txt(el.stV, stopped ? 'STOPPED' : 'RUNNING');
      el.stV.style.color = stopped ? LIME : C.redT;
      el.stPill.style.borderColor = stopped ? K.rgb(199, 249, 78, 0.95) : K.rgb(255, 90, 78, 0.75);
      el.stPill.style.boxShadow = stopped ? K.shadow([0, 0, 50, K.rgb(199, 249, 78, 0.15 + 0.35 * K.decay(t, ts, 0.8))], [0, 20, 60, SHD]) : K.shadow([0, 20, 60, SHD]);
      el.stDot.style.borderRadius = stopped ? K.px(7) : K.px(99);
      el.stDot.style.background = stopped ? LIME : RED;
      K.op(el.stDot, stopped ? 1 : 0.45 + 0.55 * Math.abs(Math.sin(t * 6.5)));
      var sc = stopped ? L(1.25, 1, E.outB(P(t, ts, 0.32))) : 1;
      var o2 = E.inC(P(t, FX.T.morph + 0.05, 0.35));
      el.stPill.style.transform = 'translateY(' + K.px(o2 * 70) + ') ' + K.sc(sc);
      K.op(el.status, 1 - o2);
    }
  }
  function renderB2(t) {
    var on = t >= b2.s - 0.1;
    [el.step, el.stepLbl, el.clock, el.clockLbl, el.log, el.cnt].forEach(function (e) { K.show(e, on); });
    if (!on) return;
    var away = 1 - P(t, FX.T.push - 0.05, 0.2);   // the cards clear out as the camera pushes through gate 1
    var vin = E.outC(P(t, b2.s + 0.1, 0.5)) * away;
    var fl = 0, sh = 0;
    for (var i = 0; i < FX.fails.length; i++) { fl = Math.max(fl, K.decay(t, FX.fails[i], 0.5)); sh += K.ring(t, FX.fails[i], 70, 9); }
    var calm = E.ioC(P(t, FX.T.gates[0] + 0.15, 0.9));
    el.step.style.transform = 'translateX(' + K.px(sh * 12) + ') ' + K.sc(L(0.6, 1, E.outB(vin)) * (1 + 0.1 * fl));
    el.step.style.background = fl > 0.01 ? K.rgb(120, 30, 24, 0.6 + 0.4 * fl) : C.panel;
    el.step.style.boxShadow = K.shadow([0, 20, 50, SHD2], [0, 0, 70 * fl, K.rgb(255, 90, 78, 0.75 * fl)]);
    el.step.style.borderColor = calm > 0.5 ? K.rgb(255, 90, 78, 0.45) : K.rgb(255, 90, 78, 0.9);
    K.op(el.step, vin);
    K.op(el.stepLbl, (t >= FX.fails[0] ? 1 : 0) * (0.6 + 0.4 * fl) * (1 - calm * 0.55));
    var s = FX.s(t);
    el.clkM.setAttribute('transform', rotAround((s * 720) % 360, 66, 66));
    el.clkH.setAttribute('transform', rotAround((s * 60) % 360, 66, 66));
    el.clkSpin.setAttribute('transform', rotAround((t * 70 + s * 300) % 360, 66, 66));
    K.op(el.clock, vin * (1 - calm * 0.45)); K.op(el.clockLbl, vin * (1 - calm * 0.55));
    el.clock.style.transform = K.sc(L(0.6, 1, E.outB(vin)));
    // agent.log: one line per failed pass, collapses when the first gate lands
    var logIn = E.outC(P(t, b2.s + 0.3, 0.45)), logOut = E.ioC(P(t, FX.T.gates[0] - 0.02, 0.3));
    K.show(el.log, logOut < 1);
    el.log.style.transform = 'translateY(' + K.px((1 - logIn) * 90) + ') scaleY(' + (1 - logOut).toFixed(3) + ')';
    K.op(el.log, logIn * (1 - logOut * 0.6));
    var times = [FX.T.orb + 0.05].concat(FX.fails);
    for (var j = 0; j < el.logLines.length; j++) {
      var lk = E.outC(P(t, times[j], 0.18)), ln = el.logLines[j];
      K.show(ln, lk > 0);
      if (lk <= 0) continue;
      ln.style.top = K.px(14 + j * 63);
      ln.style.transform = 'translateX(' + K.px((1 - lk) * -70) + ')';
      K.op(ln, lk * (j === 0 ? 0.75 : 1));
    }
    // counter 1-2-3 with the gates
    var cIn = P(t, FX.T.gates[0] - 0.08, 0.2);
    K.show(el.cnt, cIn > 0 && away > 0);
    if (cIn > 0) {
      K.op(el.cnt, cIn * away);
      for (var d = 0; d < 3; d++) {
        var tg = FX.T.gates[d], tn = d < 2 ? FX.T.gates[d + 1] : 1e9;
        var kin = E.outB(P(t, tg - 0.04, 0.22)), kout = E.ioC(P(t, tn - 0.04, 0.16)), sp = el.cntDigits[d];
        K.show(sp, t >= tg - 0.04 && kout < 1);
        sp.style.transform = 'translateY(' + K.px((1 - kin) * 320 - kout * 380) + ')';
      }
      var tx = E.outC(P(t, FX.T.gates[2] + 0.12, 0.4));
      el.cntTxt.style.transform = 'translateX(' + K.px((1 - tx) * 70) + ')';
      K.op(el.cntTxt, tx);
    }
  }

  // ---------------- proof viewers ----------------
  var CAM3 = [
    { S: 1.0, x: 540, y: 560 },
    { t0: T3.k1 - 0.1, t1: T3.k1 + 0.5, S: 1.6, x: 735, y: 250 },
    { t0: T3.k2, t1: T3.k2 + 0.5, S: 1.6, x: 330, y: 272 },
    { t0: T3.k3, t1: T3.k3 + 0.6, S: 1.04, x: 535, y: 305 },
    { t0: T3.k3 + 0.6, t1: T3.out + 0.4, S: 1.08, x: 535, y: 305, ease: E.lin }
  ];
  var CAM7 = [
    { S: 0.9, x: 540, y: 838 },
    { t0: T7.crop, t1: T7.crop + 0.6, S: 1.5, x: 360, y: 1290 },
    { t0: T7.back, t1: T7.back + 0.6, S: 1.0, x: 540, y: 806 },
    { t0: T7.back + 0.6, t1: T7.out + 0.4, S: 1.04, x: 540, y: 806, ease: E.lin }
  ];
  function boxes(V, states) { for (var n in V.hl) { var s = states[n]; if (s) V.drawBox(n, s[0], s[1], s[2]); else V.drawBox(n, 0, 0); } }

  // b4: a second window on the same real source, sliding in with the provider diagram
  function renderVC2(t) {
    var on = t >= b4.s - 0.3 && t < b5.s + 0.15;
    K.show(VC2.el, on);
    if (!on) return;
    var pin = E.ioC(P(t, T3.out, 0.5));
    VC2.set(54 + (1 - pin) * 1100, 880, 972, 470, L(1.17, 1.21, P(t, b4.s, 5)), 594, 452);
    var st = { h6: [E.outC(P(t, T4.quota + 0.1, 0.3)), 1, 0.2], h5: [E.outC(P(t, T4.fover, 0.3)), 1] };
    var holes = [VC2.hl.h6.r]; if (t >= T4.fover - 0.1) holes.push(VC2.hl.h5.r);
    VC2.dim(holes, 0.42 * P(t, T4.quota, 0.3));
    boxes(VC2, st);
    var wk = P(t, T4.out, 0.7);
    clip(VC2.el, wk > 0 ? wedge(wk, 540, 640, VC2.x, VC2.y, true) : 'none');
  }

  function renderVC(t) {
    var w3 = t >= b3.s - 0.25 && t < b4.s + 0.35, w6 = t >= T6.vin - 0.05 && t < b7.s - 0.05;
    var on = w3 || w6;
    K.show(VC.el, on);
    if (!on) return;
    var st = {}, opv = 1, tf = 'none', cp = 'none';
    if (w3) {
      var a = E.outC(P(t, b3.s - 0.2, 0.5)), pan = E.ioC(P(t, T3.out, 0.5));
      var c = K.cam(CAM3, t);
      // establishing: the real source large, then the window closes down onto the line as the meter arrives
      var hh = L(988, 440, E.ioC(P(t, T3.k1 - 0.1, 0.6)));
      VC.set(54 - pan * 1100, 372 + (1 - a) * 150, 972, hh, c.S, c.x, c.y);
      opv = Math.min(1, a * 1.4);
      st.h0 = [E.outC(P(t, b3.s + 0.8, 0.35)), 1 - P(t, T3.k1 - 0.1, 0.3), 0.12];
      st.h1 = [E.outC(P(t, T3.h1, 0.3)), 1];
      st.h2 = [E.outC(P(t, T3.h2, 0.3)), 1];
      st.h3 = [E.outC(P(t, T3.h3, 0.3)), 1, 1];
      st.h4a = [E.outC(P(t, T3.h4, 0.3)), 1]; st.h4b = [E.outC(P(t, T3.h4 + 0.15, 0.3)), 1];
      if (t < T3.h1 - 0.1) VC.dim([VC.hl.h0.r], 0.36 * K.win(t, b3.s + 0.8, T3.k1 + 0.2, 0.3, 0.3));
      else {
        var holes = [VC.hl.h1.r];
        if (t >= T3.h2 - 0.1) holes.push(VC.hl.h2.r);
        if (t >= T3.h4 - 0.1) { holes.push(VC.hl.h4a.r); holes.push(VC.hl.h4b.r); }
        VC.dim(holes, 0.42 * P(t, T3.h1 - 0.1, 0.3));
      }
    } else {
      var a6 = E.outB(P(t, T6.vin, 0.45));
      VC.set(54, L(-460, 372, a6), 972, 400, L(1.0, 1.04, P(t, T6.vin, 2.0)), 535, 642);
      st.h8a = [E.outC(P(t, T6.h8, 0.3)), 1, 0.18]; st.h8b = [E.outC(P(t, T6.h8 + 0.15, 0.3)), 1, 0.18];
      VC.dim([VC.hl.h8a.r, VC.hl.h8b.r], 0.42 * P(t, T6.h8 - 0.1, 0.3));
      var fk = P(t, T6.out, 0.22);
      if (fk > 0) tf = K.persp(1600) + ' rotateY(' + (fk * 90).toFixed(1) + 'deg)';
    }
    boxes(VC, st);
    K.op(VC.el, opv);
    VC.el.style.transform = tf;
    clip(VC.el, cp);
  }

  function renderVT(t) {
    var w5 = t >= T5.vin - 0.05 && t < b6.s + 0.35, w7 = t >= T7.flip + 0.2 && t < b8.s + 0.4;
    var on = w5 || w7;
    K.show(VT.el, on);
    if (!on) return;
    var st = {}, tf = 'none', cp = 'none', opv = 1;
    if (w5) {
      var a = E.outC(P(t, T5.vin, 0.45));
      VT.set(54, 958 + (1 - a) * 520, 972, 400, L(1.3, 1.4, E.outC(P(t, T5.vin, 2.0))), 400, 676);
      st.h7 = [E.outC(P(t, T5.h7, 0.3)), 1, 0.2];
      VT.dim([VT.hl.h7.r], 0.42 * P(t, T5.h7 - 0.1, 0.3));
      var sk = P(t, T6.wipe, 0.5);
      if (sk > 0) cp = slash(sk, VT.x, VT.y, true);
    } else {
      var c = K.cam(CAM7, t);
      var kc = E.ioC(P(t, T7.crop, 0.6)), kb = E.ioC(P(t, T7.back, 0.6));
      var y = L(L(300, 380, kc), 330, kb), h = L(L(1060, 920, kc), 740, kb);
      var ex = E.inC(P(t, T7.out, 0.35));
      VT.set(54, y + ex * 300, 972, h, c.S, c.x, c.y);
      opv = 1 - ex;
      var fi = P(t, T7.flip + 0.22, 0.28);
      if (fi < 1) tf = K.persp(1600) + ' rotateY(' + ((1 - E.outC(fi)) * -90).toFixed(1) + 'deg)';
      st.h9 = [E.outC(P(t, T7.h9, 0.3)), 1 - P(t, T7.back, 0.3)];
      st.h10 = [E.outC(P(t, T7.h10, 0.3)), 1, 0.25]; st.h11 = [E.outC(P(t, T7.h11, 0.3)), 1, 0.25];
      var dimA = Math.max(0.42 * K.win(t, T7.h9 - 0.1, T7.back + 0.2, 0.3, 0.3), 0.42 * P(t, T7.h10 - 0.1, 0.3));
      VT.dim(t < T7.back + 0.1 ? [VT.hl.h9.r] : [VT.hl.h10.r, VT.hl.h11.r], dimA);
    }
    for (var i = 0; i < 5; i++) {
      var tk = T7.tick0 + i * T7.tickGap, pk = P(t, tk, 0.5), vis = w7 && t >= tk;
      K.show(el.vtTicks[i].g, vis);
      if (!vis) continue;
      el.vtTicks[i].c1.setAttribute('opacity', ((1 - P(t, T7.crop, 0.3)) * 0.95).toFixed(3));
      el.vtTicks[i].c2.setAttribute('r', (26 + 40 * E.outC(pk)).toFixed(1));
      el.vtTicks[i].c2.setAttribute('opacity', ((1 - pk) * 0.9).toFixed(3));
    }
    boxes(VT, st);
    K.op(VT.el, opv);
    VT.el.style.transform = tf;
    clip(VT.el, cp);
  }

  // ---------------- b3 budget meter ----------------
  function fillSlot(s, k, dt) {
    var on = k > 0;
    s.style.background = on ? LIME : C.dark;
    s.style.borderColor = on ? LIME : K.rgb(255, 255, 255, 0.16);
    s._b.style.color = on ? INK : C.soft;
    K.op(s._n, k);
    s.style.transform = K.sc(1 + 0.12 * K.decay(dt, 0, 0.4));
    s.style.boxShadow = on ? K.shadow([0, 0, 60, K.rgb(199, 249, 78, 0.32)]) : 'none';
  }
  function renderB3(t) {
    var on = t >= b3.s + 0.2 && t < b4.s + 0.35;
    K.show(el.s3, on);
    if (!on) return;
    var a = E.outC(P(t, T3.k1 - 0.05, 0.55)), pan = E.ioC(P(t, T3.out, 0.5));
    var mx = 54 - pan * 1100, my = 862 + (1 - a) * 420;
    el.meter.style.transform = K.tr(mx - 54, my - 862);
    K.op(el.meter, a);
    var tk = P(t, T3.h3, 0.25);
    el.mTitle.style.color = tk > 0.5 ? LIME : C.mute;
    el.mIn.style.borderColor = tk > 0.5 ? LIME : K.rgb(255, 255, 255, 0.18);
    el.mIn.style.boxShadow = K.shadow([0, 0, 50 * K.decay(t, T3.h3, 0.8), K.rgb(199, 249, 78, 0.7)]);
    fillSlot(el.slot1, P(t, T3.fill1, 0.15), t - T3.fill1);
    fillSlot(el.slot2, P(t, T3.fill2, 0.15), t - T3.fill2);
    var p1 = E.ioC(P(t, T3.fill1 - 0.3, 0.3)), p2 = E.ioC(P(t, T3.fill2 - 0.3, 0.3)), p3 = E.inC(P(t, T3.run, T3.hit - T3.run)), rb = E.outC(P(t, T3.hit, 0.45));
    var ox = 100; ox = L(ox, 314, p1); ox = L(ox, 580, p2); ox = L(ox, 702, p3); if (t > T3.hit) ox = L(702, 640, rb);
    var ok = E.outB(P(t, T3.fill1 - 0.55, 0.3));
    K.show(el.mOrb, ok > 0);
    var sq = K.decay(t, T3.hit, 0.3);
    el.mOrb.style.transform = K.tr(ox, 204) + ' scale(' + Math.max(0.01, ok * (1 - 0.35 * sq)).toFixed(3) + ',' + Math.max(0.01, ok * (1 + 0.3 * sq)).toFixed(3) + ')';
    el.mOrb.style.boxShadow = t > T3.hit ? K.shadow([0, 0, 30, 10, K.rgb(255, 90, 78, 0.7)]) : K.shadow([0, 0, 30, 10, K.rgb(199, 249, 78, 0.65)]);
    var wf = K.decay(t, T3.hit, 0.6);
    el.wall.style.transform = 'scaleY(' + (1 + 0.1 * K.ring(t, T3.hit, 40, 8)).toFixed(3) + ')';
    el.wall.style.boxShadow = K.shadow([0, 0, 40 + 80 * wf, K.rgb(199, 249, 78, 0.6 + 0.4 * wf)]);
    var gh = t > T3.hit;
    el.gLoop.setAttribute('stroke', gh ? RED : K.rgb(110, 113, 119)); el.gHead.setAttribute('fill', gh ? RED : K.rgb(110, 113, 119));
    el.ghost.style.borderColor = gh ? K.rgb(255, 90, 78, 0.7) : K.rgb(255, 255, 255, 0.16);
    el.gX.setAttribute('stroke-dashoffset', (94 * (1 - E.outC(P(t, T3.hit + 0.1, 0.25)))).toFixed(1));
    K.show(el.gX, t > T3.hit + 0.1);
    var bk = E.outC(P(t, T3.tot, 0.35));
    el.mBrace.style.transform = 'scaleY(' + bk.toFixed(3) + ')'; K.op(el.mBrace, bk);
    el.mTotal.style.transform = 'translateY(' + K.px((1 - bk) * 30) + ')'; K.op(el.mTotal, bk);
    var nk = E.outC(P(t, T3.never, 0.4));
    clip(el.never, 'inset(' + [K.px(-10), ((1 - nk) * 100).toFixed(1) + '%', K.px(-10), K.px(-10)].join(' ') + ')');
    var fade = 1 - P(t, T3.out, 0.2);
    var s1 = { x: mx + 314, y: my + 118 }, s2 = { x: mx + 580, y: my + 118 };
    // one connector at a time, so they never cross: token -> its slot, then the sum line -> the total
    drawLink('l31', VC.screen(758, 264), s1, E.outC(P(t, T3.h1 + 0.15, 0.3)), fade * VC.vis(758, 241) * (1 - P(t, T3.k3, 0.25)), 0);
    drawLink('l32', VC.screen(187, 308), s2, E.outC(P(t, T3.h2 + 0.15, 0.3)), fade * VC.vis(187, 285) * (1 - P(t, T3.h4 - 0.1, 0.25)), 0);
  }

  // ---------------- b4 failover ----------------
  function pop(e, k, base) { K.op(e, Math.min(1, k * 2)); e.style.transform = K.sc(Math.max(0.01, k) * (base || 1)); }
  function renderB4(t) {
    var on = t >= b4.s - 0.3 && t < b5.s + 0.45;
    K.show(el.s4, on);
    if (!on) return;
    var pin = E.ioC(P(t, T3.out, 0.5));
    el.s4.style.transform = pin < 1 ? 'translateX(' + K.px((1 - pin) * 1100) + ')' : 'none';
    var wk = P(t, T4.out, 0.7);
    clip(el.s4, wk > 0 ? wedge(wk, 540, 640, 0, 0, true) : 'none');
    var dk = E.ioC(P(t, T4.drop, 0.3)), hk = E.ioC(P(t, T4.hop, T4.land - T4.hop));
    var p = t < T4.hop ? el.w4a.getPointAtLength(el.dropLen * dk) : el.w4hop.getPointAtLength(el.hopLen * hk);
    K.pos(el.orb4, p.x, p.y);
    var red = t >= T4.quota && t < T4.hop;
    el.orb4.style.boxShadow = K.shadow([0, 0, 34, 14, red ? K.rgb(255, 90, 78, 0.75) : K.rgb(199, 249, 78, 0.7)]);
    K.op(el.orb4, P(t, T4.drop - 0.15, 0.15));
    el.w4hop.setAttribute('stroke-dashoffset', (el.hopLen * (1 - hk)).toFixed(1));
    var qa = t >= T4.quota, qf = K.decay(t, T4.quota, 0.6), sh = K.ring(t, T4.quota, 60, 9), dimA = P(t, T4.fover, 0.4);
    el.provA.style.borderColor = qa ? RED : K.rgb(255, 255, 255, 0.16);
    el.provA.style.boxShadow = K.shadow([0, 30, 70, SHD], [0, 0, 80 * qf, K.rgb(255, 90, 78, 0.7 * qf)]);
    el.provA.style.transform = 'translateX(' + K.px(sh * 12) + ')';
    K.op(el.provA, 1 - 0.4 * dimA);
    el.provA._s.setAttribute('stroke', qa ? RED : C.soft);
    pop(el.aBadge, E.outB(P(t, T4.quota, 0.3)));
    pop(el.quota, E.outB(P(t, T4.quota + 0.05, 0.3)));
    pop(el.fover, E.outB(P(t, T4.fover, 0.3)));
    var lb = t >= T4.land, lf = K.decay(t, T4.land, 0.7);
    el.provB.style.borderColor = lb ? LIME : K.rgb(255, 255, 255, 0.16);
    el.provB.style.boxShadow = K.shadow([0, 30, 70, SHD], [0, 0, lb ? 40 + 60 * lf : 0, K.rgb(199, 249, 78, lb ? 0.25 + 0.5 * lf : 0)]);
    el.provB._s.setAttribute('stroke', lb ? LIME : C.soft);
    el.provB.style.transform = K.sc(1 + 0.05 * lf);
    pop(el.bBadge, E.outB(P(t, T4.land, 0.3)));
    var ok = E.outB2(P(t, T4.once, 0.35));
    K.op(el.once, Math.min(1, ok * 2));
    el.once.style.transform = K.sc(Math.max(0.01, L(1.6, 1, ok))) + ' ' + K.rot(-4);
    K.op(el.callPill, E.outC(P(t, b4.s - 0.1, 0.4)));
    var f = 1 - P(t, T4.out, 0.25);
    drawLink('l4q', { x: 288, y: 832 }, VC2.screen(596, 440), E.outC(P(t, T4.quota + 0.35, 0.3)), f * VC2.vis(596, 461), -60);
  }

  // ---------------- b5 hard timer ----------------
  function renderB5(t) {
    var on = t >= T5.wipe && t < b6.s + 0.45;
    K.show(el.s5, on);
    if (!on) return;
    var wk = P(t, T5.wipe, 0.7), sk = P(t, T6.wipe, 0.5);
    clip(el.s5, sk > 0 ? slash(sk, 0, 0, true) : (wk < 1 ? wedge(wk, 540, 640, 0, 0, false) : 'none'));
    // slow push on the timer while time runs out
    el.s5.style.transformOrigin = pt(540, 640);
    el.s5.style.transform = K.sc(1 + 0.045 * E.ioS(P(t, b5.s, 6.2)));
    for (var i = 0; i < 60; i++) el.ticks[i].setAttribute('opacity', P(t, T5.ticks + i * 0.009, 0.12).toFixed(2));
    var ce = E.outQ(P(t, T5.c0, T5.c1 - T5.c0)), counting = t >= T5.c0, done = t >= T5.c1;
    var v = Math.max(1, Math.round(180 * ce));
    el.ringFg.setAttribute('stroke-dashoffset', (el.ringC * (1 - (counting ? ce : 0))).toFixed(1));
    el.ringFg.setAttribute('stroke', done ? RED : LIME);
    el.ringFg.setAttribute('stroke-width', (24 + 14 * K.decay(t, T5.c1, 0.5)).toFixed(1));
    var rin = E.outC(P(t, T5.lbl, 0.4)), rout = E.inC(P(t, T5.rout, 0.4));
    K.show(el.tRead, rin > 0 && rout < 1);
    el.tRead.style.transform = 'translateY(' + K.px((1 - rin) * 60 + rout * 160) + ')';
    K.op(el.tRead, rin * (1 - rout));
    K.txt(el.tNum, counting ? String(v) : '');
    K.op(el.tUnit, counting ? 1 : 0);
    el.tNum.style.color = done ? RED : C.text;
    el.tNum.style.transform = K.sc(1 + 0.08 * K.decay(t, T5.c1, 0.4));
    K.op(el.tTop, 1 - P(t, T5.flag - 0.15, 0.15));
    pop(el.tFlag, E.outB(P(t, T5.flag, 0.3)));
    var shk = E.ioC(P(t, T5.shock, 0.65)), shockR = L(268, 20, shk);
    el.shock.setAttribute('r', shockR.toFixed(1));
    el.shock.setAttribute('opacity', t >= T5.shock && shk < 1 ? 0.9 : 0);
    var treeIn = E.outB(P(t, T5.tree, 0.4));
    el.nodes.forEach(function (n, k) {
      var dead = t >= T5.shock && shockR <= n.d + 26, pk = E.outB(P(t, T5.tree + k * 0.05, 0.35));
      n.dead = dead;
      n.e.style.borderColor = dead ? K.rgb(90, 35, 32) : LIME;
      n.e.style.background = dead ? K.rgb(20, 16, 17) : (k >= 4 ? K.rgb(199, 249, 78, 0.25) : K.rgb(23, 25, 28));
      n.e.style.color = dead ? K.rgb(94, 90, 90) : C.text;
      n.e.style.transform = 'translateY(' + K.px(dead ? Math.min(14, (t - T5.shock) * 30) : 0) + ') ' + K.sc(Math.max(0.01, pk));
      n.e.style.boxShadow = dead ? 'none' : K.shadow([0, 0, 24, K.rgb(199, 249, 78, 0.25)]);
      K.op(n.e, dead ? 0.55 : 1);
    });
    for (var j = 0; j < el.tLines.length; j++) {
      var dd = el.nodes[el.lineNodes[j][1]].dead;
      el.tLines[j].setAttribute('stroke', dd ? K.rgb(90, 35, 32) : K.rgb(199, 249, 78, 0.7));
      el.tLines[j].setAttribute('stroke-dasharray', dd ? [6, 14].join(' ') : 'none');
      el.tLines[j].setAttribute('opacity', (treeIn * (dd ? 0.6 : 1)).toFixed(2));
      var pu = el.pulses[j], alive = !dd && t > T5.tree + 0.4;
      pu.c.setAttribute('opacity', alive ? 0.95 : 0);
      if (alive) { var ph = ((t - T5.tree) * 0.9 + j * 0.37) % 1, pp = pu.p.getPointAtLength(pu.len * ph); pu.c.setAttribute('cx', pp.x.toFixed(1)); pu.c.setAttribute('cy', pp.y.toFixed(1)); }
    }
    var ks = E.outB(P(t, T5.killed, 0.3));
    K.show(el.killSt, ks > 0);
    if (ks > 0) { K.op(el.killSt, Math.min(1, ks * 2)); el.killSt.style.transform = K.rot(-9) + ' ' + K.sc(L(1.8, 1, ks)); }
  }

  // ---------------- b6 single-use approval ----------------
  function renderB6(t) {
    var on = t >= T6.wipe && t < b7.s + 0.1;
    K.show(el.s6, on);
    var sk = P(t, T6.wipe, 0.5), sl = on && sk > 0 && sk < 1;
    K.show(el.slashLine, sl); K.show(el.slashGlow, sl);
    if (sl) {
      var xk = slashX(sk);
      [el.slashLine, el.slashGlow].forEach(function (ln) { ln.setAttribute('x1', xk.toFixed(1)); ln.setAttribute('y1', -20); ln.setAttribute('x2', (xk - 768).toFixed(1)); ln.setAttribute('y2', 1940); });
    }
    if (!on) return;
    clip(el.s6, sk < 1 ? slash(sk, 0, 0, false) : 'none');
    var tin = E.outB(P(t, T6.tin, 0.4));
    var ins1 = E.ioC(P(t, T6.ins1, 0.3)), back1 = E.outC(P(t, T6.back1, 0.3)), ins2 = E.ioC(P(t, T6.ins2, 0.3)), back2 = E.outB(P(t, T6.ref + 0.05, 0.35));
    var depth = 250 * (ins1 - back1 + ins2 - back2), rj = K.ring(t, T6.ref, 60, 9);
    el.ticket.style.transform = K.tr(rj * 14, (1 - tin) * -520 + depth) + ' ' + K.rot((1 - tin) * -10);
    K.op(el.ticket, P(t, T6.tin, 0.15));
    var sa = E.outB(P(t, T6.appr, 0.28));
    K.op(el.stA, Math.min(1, sa * 2) * (1 - P(t, T6.refStamp, 0.2) * 0.7));
    el.stA.style.transform = K.rot(-8) + ' ' + K.sc(L(1.8, 0.62, sa));
    var su = E.outB(P(t, T6.used, 0.25));
    K.op(el.stU, Math.min(1, su * 2));
    el.stU.style.transform = K.rot(-14) + ' ' + K.sc(L(1.6, 0.9, su));
    K.op(el.punch, P(t, T6.used, 0.05));
    var sr = E.outB(P(t, T6.refStamp, 0.3));
    K.show(el.stR, sr > 0);
    K.op(el.stR, Math.min(1, sr * 2));
    el.stR.style.transform = K.rot(-8) + ' ' + K.sc(L(1.9, 1, sr));
    var green = K.win(t, T6.run - 0.05, T6.back1 + 0.35, 0.05, 0.2), redL = t >= T6.ref;
    el.led.style.background = redL ? RED : (green > 0.5 ? LIME : K.rgb(58, 61, 66));
    el.led.style.boxShadow = redL ? K.shadow([0, 0, 40, 10, K.rgb(255, 90, 78, 0.7)]) : (green > 0.5 ? K.shadow([0, 0, 40, 10, K.rgb(199, 249, 78, 0.7)]) : 'none');
    el.scanner.style.transform = 'translateX(' + K.px(K.ring(t, T6.ref, 70, 10) * 10) + ')';
    var state, col, bcol;
    if (t >= T6.never) { state = 'NEVER STARTS'; col = RED; bcol = K.rgb(255, 90, 78, 0.9); }
    else if (t >= T6.ref) { state = 'BLOCKED'; col = RED; bcol = K.rgb(255, 90, 78, 0.9); }
    else if (t >= T6.used) { state = 'RAN ONCE'; col = C.soft; bcol = K.rgb(255, 255, 255, 0.18); }
    else if (t >= T6.run) { state = 'RUNNING'; col = LIME; bcol = K.rgb(199, 249, 78, 0.95); }
    else { state = 'WAITING'; col = C.soft; bcol = K.rgb(255, 255, 255, 0.18); }
    K.txt(el.procV, state); el.procV.style.color = col; el.procPill.style.borderColor = bcol; el.procPw.setAttribute('stroke', col);
    el.procPill.style.boxShadow = K.shadow([0, 20, 60, SHD], [0, 0, 60 * (K.decay(t, T6.run, 0.6) + K.decay(t, T6.never, 0.8)), t >= T6.ref ? K.rgb(255, 90, 78, 0.6) : K.rgb(199, 249, 78, 0.6)]);
    K.op(el.proc, P(t, T6.tin + 0.1, 0.3));
    K.op(el.scanner, P(t, T6.wipe + 0.2, 0.3));
    var shr = E.ioC(P(t, T6.shrink, 0.45));
    el.tktGroup.style.transform = shr > 0 ? 'translateY(' + K.px(shr * 390) + ') ' + K.sc(L(1, 0.72, shr)) : 'none';
    K.op(el.tktGroup, 1 - P(t, T6.out, 0.3));
    drawLink('l6', VC.screen(284, 686), { x: 470, y: 430 + 94 * 0.72 + 390 }, E.outC(P(t, T6.lnk, 0.3)), 1 - P(t, T6.out, 0.15), 0);
  }

  // ---------------- b7 receipt ----------------
  function renderB7(t) {
    var on = t >= T7.rin && t < b8.s + 0.4;
    K.show(el.s7, on);
    if (!on) return;
    var a = E.outB(P(t, T7.rin, 0.45)), ex = E.inC(P(t, T7.out, 0.35));
    el.receipt.style.transform = 'translateY(' + K.px((1 - a) * 620 + ex * 700) + ') ' + K.rot(L(4, -1.5, a) + ex * 8);
    for (var i = 0; i < 3; i++) {
      var rk = E.outC(P(t, T7.r0 + i * T7.rgap, 0.25));
      K.op(el.rRows[i], rk); el.rRows[i].style.transform = 'translateX(' + K.px((1 - rk) * -40) + ')';
    }
    K.op(el.rCatch, E.outC(P(t, T7.ctch, 0.25)));
    el.rHl.style.transform = 'scaleX(' + E.outC(P(t, T7.ctch + 0.1, 0.45)).toFixed(3) + ')';
    K.op(el.rSub, E.outC(P(t, T7.ctch + 0.4, 0.3)));
  }

  // ---------------- b8 + b9 panel ----------------
  var TYPED = 'My agent is missing the…';
  function renderPanel(t) {
    var on = t >= T8.inn;
    K.show(el.s8, on); K.show(el.s9, on);
    if (!on) return;
    var a = E.outC(P(t, T8.inn, 0.6)), lift = E.ioC(P(t, T9.lift, 0.6));
    var rx = L(22, 4, a) - 4 * lift + 2 * Math.sin(t * 0.6) * (1 - lift);
    el.panel.style.transform = 'translateY(' + K.px((1 - a) * 300 - lift * 70) + ') rotateX(' + rx.toFixed(2) + 'deg) ' + K.sc(L(1, 0.8, lift) * (1 + 0.012 * P(t, T8.inn, 4)));
    K.op(el.panel, Math.min(1, a * 1.5));
    var allOn = E.outC(P(t, T8.all, 0.4)), question = t >= T9.title;
    K.txt(el.pTitle, question ? 'YOUR AGENT?' : 'AGENT GUARDRAILS');
    el.pTitle.style.fontSize = K.px(question ? 58 : 46);
    el.pTitle.style.color = question ? LIME : C.text;
    K.op(el.pBadge, 1 - P(t, T9.title - 0.1, 0.2));
    el.pBadge.style.background = allOn > 0.5 ? LIME : 'transparent';
    el.pBadge.style.color = allOn > 0.5 ? INK : LIME;
    el.pBadge.style.transform = K.sc(1 + 0.18 * K.decay(t, T8.all, 0.45));
    var shk = P(t, T8.all, 0.6);
    K.op(el.pSheen, shk > 0 && shk < 1 ? 1 : 0);
    el.pSheen.style.transform = 'translateX(' + K.px(L(-420, 1100, E.ioS(shk))) + ') ' + K.rot(18);
    el.panel.style.borderColor = allOn > 0.5 && !question ? K.rgb(199, 249, 78, 0.7) : K.rgb(255, 255, 255, 0.12);
    el.panel.style.boxShadow = K.shadow([0, 60, 140, K.rgb(0, 0, 0, 0.7)], [0, 0, 90 * allOn * (1 - lift), K.rgb(199, 249, 78, 0.25)]);
    for (var i = 0; i < 3; i++) {
      var r = el.prows[i], rin = E.outC(P(t, T8.inn + 0.25 + i * 0.1, 0.4));
      var tk = E.outB(P(t, T8.on[i], 0.22)), onK = P(t, T8.on[i], 0.12), isQ = t >= T9.q[i];
      r.r.style.transform = 'translateX(' + K.px((1 - rin) * 80) + ')';
      K.op(r.r, rin);
      if (isQ) {
        r.tg.style.background = 'transparent'; r.tg.style.border = K.px(4) + ' dashed ' + K.rgb(255, 255, 255, 0.45);
        K.pos(r.kn, 36, 4); r.kn.style.background = C.mute;
        K.show(r.ck, false); K.show(r.qm, true);
        r.kn.style.transform = K.sc(1 + 0.25 * K.decay(t, T9.q[i], 0.35) + 0.06 * Math.sin((t - T9.q[i]) * 5 + i * 1.3) * P(t, T9.q[i] + 0.35, 0.3));
        // the question scans the rows: which one is missing?
        var scan = t > T9.type0 + 0.2 && Math.floor((t - T9.type0 - 0.2) * 1.5) % 3 === i;
        r.r.style.borderColor = scan ? K.rgb(199, 249, 78, 0.85) : K.rgb(255, 255, 255, 0.06);
        r.r.style.boxShadow = scan ? K.shadow([0, 0, 40, K.rgb(199, 249, 78, 0.25)]) : 'none';
        r.b.style.color = scan ? LIME : C.text;
      } else {
        r.tg.style.border = 'none';
        r.tg.style.background = onK > 0.5 ? LIME : K.rgb(46, 49, 54);
        K.pos(r.kn, L(8, 72, tk), 8); r.kn.style.background = C.text;
        K.show(r.ck, onK > 0.5); K.show(r.qm, false);
        r.ck.style.transform = K.sc(Math.max(0.01, E.outB(P(t, T8.on[i] + 0.05, 0.25))));
        r.kn.style.transform = 'none';
        r.r.style.borderColor = onK > 0.5 ? K.rgb(199, 249, 78, 0.45) : K.rgb(255, 255, 255, 0.06);
        r.r.style.boxShadow = 'none';
        r.b.style.color = onK > 0.5 ? LIME : C.text;
      }
      var swk = P(t, T8.on[i], 0.7);
      r.sw.style.transform = 'translateX(' + K.px(L(-900, 900, swk)) + ')';
      K.op(r.sw, swk > 0 && swk < 1 ? 1 : 0);
    }
    var bx = E.outB(P(t, T9.box, 0.45));
    K.show(el.cbox, bx > 0); K.show(el.arrow, t >= T9.arrow);
    if (bx > 0) {
      el.cbox.style.transform = 'translateY(' + K.px((1 - bx) * 140) + ')'; K.op(el.cbox, Math.min(1, bx * 1.5));
      var n = Math.floor(TYPED.length * P(t, T9.type0, T9.type1 - T9.type0));
      K.txt(el.cTyped, TYPED.slice(0, n)); K.show(el.cPh, n === 0);
      K.op(el.cCaret, Math.floor(t * 2.4) % 2 === 0 || (t > T9.type0 && t < T9.type1) ? 1 : 0);
    }
    if (t >= T9.arrow) {
      var ak = E.outB(P(t, T9.arrow, 0.4));
      el.arrow.style.transform = 'translateY(' + K.px((1 - ak) * -60 + 16 * Math.abs(Math.sin((t - T9.arrow) * 4.2))) + ')';
      K.op(el.arrow, Math.min(1, ak * 2));
    }
  }

  // ---------------- background, shake, flash ----------------
  var IMP = [[FX.T.cap, 16, 0.22], [FX.T.gates[0], 9, 0.12], [FX.T.gates[1], 5, 0], [FX.T.gates[2], 7, 0.08], [T3.hit, 5, 0], [T5.killed, 8, 0.1], [T6.ref, 5, 0], [T6.refStamp, 6, 0]];
  function renderBg(t) {
    var tr = Math.max(
      (1 - P(t, FX.T.cap, 0.35)) * (0.5 + 0.4 * P(t, 0, 1.2)),
      K.win(t, b2.s + 0.3, FX.T.gates[0] + 0.6, 0.6, 0.6) * (0.3 + 0.6 * K.clamp(FX.speed(t) / 2.5, 0, 1)),
      K.win(t, T5.c1, b6.s + 0.1, 0.3, 0.5) * 0.7,
      K.win(t, T6.ref, T6.shrink + 0.8, 0.2, 0.6) * 0.55);
    var tg = Math.max(
      K.win(t, FX.T.cap, b2.s + 0.6, 0.15, 0.6) * 0.85,
      K.win(t, FX.T.gates[0] + 0.2, b3.s + 0.3, 0.6, 0.4) * 0.7,
      K.win(t, b3.s, b5.s, 0.6, 0.6) * 0.3,
      K.win(t, T8.on[0], 99, 0.5, 0.1) * 0.75);
    K.op($('tintR'), tr); K.op($('tintG'), tg); K.op($('tintA'), K.win(t, T7.back - 0.1, b8.s + 0.1, 0.3, 0.4) * 0.8);
    $('floor').style.backgroundPosition = K.px(0) + ' ' + K.px((t * 46) % 120);
    var sx = 0, sy = 0, fl = 0;
    for (var i = 0; i < IMP.length; i++) { var m = IMP[i]; sx += K.ring(t, m[0], 55, 11) * m[1]; sy += K.ring(t, m[0] + 0.02, 47, 11) * m[1] * 0.7; fl = Math.max(fl, m[2] * K.decay(t, m[0], 0.3)); }
    $('stage').style.transform = (Math.abs(sx) + Math.abs(sy) > 0.05) ? K.tr(sx, sy) : 'none';
    K.op($('flash'), fl);
  }

  SH.setup = function () {
    var fonts = VideoScene.fontsReady([K.font(800, 790, K.BARLOW), K.font(800, 206, K.BARLOW), K.font(700, 36, K.MONO), K.font(800, 40, K.MANROPE)]);
    SH.build();
    var imgs = [VC.img, VC2.img, VT.img].map(function (im) { return im.decode ? im.decode().catch(function () {}) : null; });
    return Promise.all([fonts].concat(imgs)).then(function () { FX.build($('fx'), $('dust'), $('grainWrap')); });
  };

  SH.render = function (t) {
    for (var i = 0; i < allLinks.length; i++) allLinks[i].used = false;
    renderBg(t);
    FX.renderDust(t);
    renderW12(t);
    renderVC(t); renderVC2(t); renderVT(t);
    renderB3(t); renderB4(t); renderB5(t); renderB6(t); renderB7(t); renderPanel(t);
    renderHeader(t);
    for (i = 0; i < allLinks.length; i++) if (!allLinks[i].used) allLinks[i].draw({ x: 0, y: 0 }, { x: 0, y: 0 }, 0, 0);
  };
})(window);
