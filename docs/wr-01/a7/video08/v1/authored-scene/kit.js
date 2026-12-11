/* kit.js: small deterministic helpers shared by every shot. Everything is a pure function of t.
   Style strings are assembled from numeric values (no digits inside string literals). */
(function (G) {
  'use strict';
  var K = G.K = {};
  K.clamp = function (x, a, b) { return x < a ? a : (x > b ? b : x); };
  K.P = function (t, s, d) { if (d <= 0) return t >= s ? 1 : 0; return K.clamp((t - s) / d, 0, 1); };
  K.L = function (a, b, k) { return a + (b - a) * k; };
  var E = K.E = {
    lin: function (x) { return x; },
    inC: function (x) { return x * x * x; },
    outC: function (x) { var y = 1 - x; return 1 - y * y * y; },
    outQ: function (x) { var y = 1 - x; return 1 - y * y * y * y; },
    ioC: function (x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; },
    ioS: function (x) { return x * x * (3 - 2 * x); },
    outB: function (x) { var c1 = 1.70158, c3 = c1 + 1, y = x - 1; return 1 + c3 * y * y * y + c1 * y * y; },
    outB2: function (x) { var c1 = 2.4, c3 = c1 + 1, y = x - 1; return 1 + c3 * y * y * y + c1 * y * y; }
  };
  K.win = function (t, a, b, fi, fo) { if (fo === undefined) fo = fi; return Math.min(K.P(t, a, fi), 1 - K.P(t, b - fo, fo)); };
  K.decay = function (t, te, dur) { if (t < te || t >= te + dur) return 0; var k = (t - te) / dur; return (1 - k) * (1 - k); };
  K.ring = function (t, te, f, d) { if (t < te) return 0; var x = t - te; return Math.exp(-d * x) * Math.sin(f * x); };
  K.$ = function (id) { return document.getElementById(id); };

  // ---- style builders ----
  K.rgb = function (r, g, b, a) { return a === undefined ? 'rgb(' + r + ',' + g + ',' + b + ')' : 'rgba(' + r + ',' + g + ',' + b + ',' + (+a).toFixed(3) + ')'; };
  K.px = function (n) { return (+n).toFixed(1) + 'px'; };
  K.font = function (w, size, fam) { return w + ' ' + size + 'px ' + fam; };
  // shadow layers: [x, y, blur, color] or [x, y, blur, spread, color]
  K.shadow = function () {
    var out = [];
    for (var i = 0; i < arguments.length; i++) {
      var s = arguments[i];
      out.push(s.length > 4 ? K.px(s[0]) + ' ' + K.px(s[1]) + ' ' + K.px(s[2]) + ' ' + K.px(s[3]) + ' ' + s[4] : K.px(s[0]) + ' ' + K.px(s[1]) + ' ' + K.px(s[2]) + ' ' + s[3]);
    }
    return out.join(', ');
  };
  K.C = {
    lime: K.rgb(199, 249, 78), red: K.rgb(255, 90, 78), redT: K.rgb(255, 107, 94), amb: K.rgb(255, 181, 71), ink: K.rgb(16, 17, 19), text: K.rgb(245, 245, 240),
    mute: K.rgb(158, 161, 166), soft: K.rgb(201, 204, 208), panel: K.rgb(26, 28, 31), dark: K.rgb(22, 24, 27), white: K.rgb(255, 255, 255)
  };
  K.BARLOW = "'Barlow Condensed'"; K.MONO = "'JetBrains Mono'"; K.MANROPE = "'Manrope'";

  K.NS = null; // taken from an <svg> already in the page
  K.svg = function (tag, attrs, parent) {
    var e = document.createElementNS(K.NS, tag); if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e;
  };
  K.op = function (el, v) { v = K.clamp(v, 0, 1); el.style.opacity = v < 0.002 ? 0 : (v > 0.998 ? 1 : +v.toFixed(3)); };
  K.show = function (el, on) { var d = on ? '' : 'none'; if (el.style.display !== d) el.style.display = d; };
  K.txt = function (el, s) { if (el.textContent !== s) el.textContent = s; };
  K.pos = function (el, x, y) { el.style.left = K.px(x); el.style.top = K.px(y); };
  K.tr = function (x, y) { return 'translate(' + K.px(x) + ',' + K.px(y) + ')'; };
  K.sc = function (s) { return 'scale(' + (+s).toFixed(4) + ')'; };
  K.rot = function (d) { return 'rotate(' + (+d).toFixed(2) + 'deg)'; };
  K.persp = function (p) { return 'perspective(' + p + 'px)'; };

  // camera keys: [{t0, t1, S, x, y}] sequential; returns the state at t
  K.cam = function (keys, t) {
    var cur = { S: keys[0].S, x: keys[0].x, y: keys[0].y };
    for (var i = 1; i < keys.length; i++) {
      var k = keys[i];
      if (t <= k.t0) break;
      var m = (k.ease || E.ioC)(K.P(t, k.t0, k.t1 - k.t0));
      var S = Math.exp(K.L(Math.log(cur.S), Math.log(k.S), m));
      cur = { S: S, x: K.L(cur.x, k.x, m), y: K.L(cur.y, k.y, m) };
    }
    return cur;
  };

  // ---------- proof viewer: the real picture in an overflow-hidden window, camera in picture pixels ----------
  K.Viewer = function (parent, mediaId, id) {
    var m = WR.media[mediaId];
    this.m = m;
    this.el = document.createElement('div'); this.el.className = 'viewer'; this.el.id = id; parent.appendChild(this.el);
    this.cam = document.createElement('div'); this.cam.className = 'vcam'; this.el.appendChild(this.cam);
    this.img = document.createElement('img'); this.img.className = 'vimg'; this.img.alt = '';
    this.img.style.width = K.px(m.w); this.img.style.height = K.px(m.h);
    this.img.src = m.src; this.cam.appendChild(this.img);
    this.ov = K.svg('svg', { 'class': 'vov', width: m.w, height: m.h, viewBox: [0, 0, m.w, m.h].join(' ') }, this.cam);
    this.dimP = K.svg('path', { fill: K.rgb(5, 6, 7), 'fill-rule': 'evenodd', opacity: 0 }, this.ov);
    this.hl = {};
    this.x = 0; this.y = 0; this.w = 972; this.h = 500; this.S = 1; this.px = 540; this.py = 770;
  };
  var VP = K.Viewer.prototype;
  VP.box = function (name, r, color, rad) {
    var g = K.svg('g', {}, this.ov);
    var w = r[2] - r[0], h = r[3] - r[1];
    var fill = K.svg('rect', { x: r[0], y: r[1], width: w, height: h, rx: rad || 10, fill: color, opacity: 0 }, g);
    var st = K.svg('rect', { x: r[0], y: r[1], width: w, height: h, rx: rad || 10, fill: 'none', stroke: color, 'stroke-width': 4, 'stroke-linecap': 'round' }, g);
    var per = 2 * (w + h);
    st.setAttribute('stroke-dasharray', [per.toFixed(1), per.toFixed(1)].join(' '));
    this.hl[name] = { g: g, fill: fill, st: st, per: per, r: r };
    g.style.display = 'none';
  };
  VP.drawBox = function (name, k, alpha, fillA) {
    var b = this.hl[name], on = k > 0.002 && alpha > 0.002;
    K.show(b.g, on); if (!on) return;
    b.st.setAttribute('stroke-dashoffset', (b.per * (1 - k)).toFixed(1));
    b.st.setAttribute('stroke-width', (5 / this.S).toFixed(2));
    b.g.setAttribute('opacity', alpha.toFixed(3));
    b.fill.setAttribute('opacity', ((fillA === undefined ? 0.16 : fillA) * k).toFixed(3));
  };
  VP.dim = function (holes, a) {
    if (a <= 0.002) { this.dimP.setAttribute('opacity', 0); return; }
    var d = 'M' + [0, 0].join(' ') + 'H' + this.m.w + 'V' + this.m.h + 'H' + 0 + 'Z';
    for (var i = 0; i < holes.length; i++) { var r = holes[i]; d += 'M' + r[0] + ' ' + r[1] + 'V' + r[3] + 'H' + r[2] + 'V' + r[1] + 'Z'; }
    this.dimP.setAttribute('d', d); this.dimP.setAttribute('opacity', a.toFixed(3));
  };
  VP.set = function (x, y, w, h, S, px, py) {
    this.x = x; this.y = y; this.w = w; this.h = h; this.S = S; this.px = px; this.py = py;
    var s = this.el.style;
    s.left = K.px(x); s.top = K.px(y); s.width = K.px(w); s.height = K.px(h);
    this.cam.style.transform = K.tr(w / 2 - S * px, h / 2 - S * py) + ' ' + K.sc(S);
  };
  VP.screen = function (px, py) { return { x: this.x + this.w / 2 + this.S * (px - this.px), y: this.y + this.h / 2 + this.S * (py - this.py) }; };
  // 1 when the picture point is inside the window, fading to 0 as it leaves it
  VP.vis = function (px, py) {
    var p = this.screen(px, py);
    var dx = Math.max(this.x + 10 - p.x, p.x - (this.x + this.w - 10), 0);
    var dy = Math.max(this.y + 10 - p.y, p.y - (this.y + this.h - 10), 0);
    return K.clamp(1 - Math.max(dx, dy) / 60, 0, 1);
  };

  // ---------- connector: screen-space curve with end dots, drawn on by k ----------
  K.Link = function (svgParent, color) {
    this.p = K.svg('path', { fill: 'none', stroke: color, 'stroke-width': 4, 'stroke-linecap': 'round' }, svgParent);
    this.d0 = K.svg('circle', { r: 9, fill: color }, svgParent);
    this.d1 = K.svg('circle', { r: 9, fill: color }, svgParent);
  };
  K.Link.prototype.draw = function (a, b, k, alpha, bend) {
    var on = k > 0.002 && alpha > 0.002;
    K.show(this.p, on); K.show(this.d0, on); K.show(this.d1, on && k > 0.98);
    if (!on) return;
    var mx = (a.x + b.x) / 2 + (bend || 0), my = (a.y + b.y) / 2;
    var q1x = K.L(a.x, mx, k), q1y = K.L(a.y, my, k), q2x = K.L(mx, b.x, k), q2y = K.L(my, b.y, k);
    var ex = K.L(q1x, q2x, k), ey = K.L(q1y, q2y, k);
    this.p.setAttribute('d', 'M' + a.x.toFixed(1) + ' ' + a.y.toFixed(1) + ' Q' + q1x.toFixed(1) + ' ' + q1y.toFixed(1) + ' ' + ex.toFixed(1) + ' ' + ey.toFixed(1));
    this.p.setAttribute('opacity', alpha.toFixed(3));
    this.d0.setAttribute('cx', a.x.toFixed(1)); this.d0.setAttribute('cy', a.y.toFixed(1)); this.d0.setAttribute('opacity', alpha.toFixed(3));
    this.d1.setAttribute('cx', b.x.toFixed(1)); this.d1.setAttribute('cy', b.y.toFixed(1)); this.d1.setAttribute('opacity', alpha.toFixed(3));
  };
})(window);
