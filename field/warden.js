/* Tower of Tides — Iron Warden native pixel sprite
   Classic script. Exposes window.WardenSprite.

   Native 88x80 art painted into a local pixel buffer (no scaling, no global
   translation). WardenSprite = { width, height, anchors, paint(ctx,pose,t,stage,form,anchors) }
   pose: 'idle' | 'attack' | 'hit'
   t: seconds, stage: 0..3, form: 1..3
   anchors are in local sprite pixels: core, head, shield, weapon,
   leftShoulder, rightShoulder. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
  var W = 88, H = 80, TAU = Math.PI * 2;

  /* ------------------------------------------------------------------ *
   *  Deterministic helpers
   * ------------------------------------------------------------------ */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function smooth(a, b, v) {
    var f = clamp((v - a) / (b - a), 0, 1);
    return f * f * (3 - 2 * f);
  }
  function frac(v) { return v - Math.floor(v); }
  function ihash(n) {
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    n = n ^ (n >>> 16);
    return (n >>> 0) / 4294967296;
  }
  function hash(n) { return ihash(n | 0); }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : d; }

  /* ------------------------------------------------------------------ *
   *  Palette
   * ------------------------------------------------------------------ */
  var PAL = [null];
  var P = {};
  function add(name, hex) { P[name] = PAL.length; PAL.push(hex); return P[name]; }

  add('out', '#070b16'); add('out2', '#0d1628'); add('ink', '#111d33'); add('black', '#04070f');
  /* blue gunmetal */
  add('b0', '#e8f6ff'); add('b1', '#b8dcf5'); add('b2', '#88bbe3');
  add('b3', '#6499cb'); add('b4', '#487aad'); add('b5', '#315e8b');
  add('b6', '#204168'); add('b7', '#152d4d'); add('b8', '#0c1c34');
  /* deep blue plate */
  add('d0', '#83b8e0'); add('d1', '#5d93c4'); add('d2', '#4477a7');
  add('d3', '#325d89'); add('d4', '#22446b'); add('d5', '#163150'); add('d6', '#0e213a');
  /* shield face */
  add('sh0', '#7ab4e2'); add('sh1', '#5790c1'); add('sh2', '#3d72a3');
  add('sh3', '#2c5982'); add('sh4', '#1f4265'); add('sh5', '#15304e'); add('sh6', '#0d2038');
  /* gold */
  add('g0', '#fff9cc'); add('g1', '#ffec88'); add('g2', '#ffd045');
  add('g3', '#f6ac24'); add('g4', '#d47c14'); add('g5', '#a1530c');
  add('g6', '#6b320a'); add('g7', '#3b1b07');
  /* cyan energy */
  add('c0', '#f4ffff'); add('c1', '#c2fdff'); add('c2', '#78f5ff');
  add('c3', '#34dbf5'); add('c4', '#14a8d4'); add('c5', '#0d73a4');
  add('c6', '#084970'); add('c7', '#052c4d');
  /* steel blade */
  add('s0', '#fbffff'); add('s1', '#d9eefb'); add('s2', '#a9cbe4');
  add('s3', '#7ea5c4'); add('s4', '#5a7f9e'); add('s5', '#3d5c78');
  add('s6', '#283f55'); add('s7', '#152536');
  /* leather / grips */
  add('l0', '#5e4968'); add('l1', '#42324f'); add('l2', '#2c213b'); add('l3', '#1a1326');
  /* haft ironwood */
  add('h0', '#98929c'); add('h1', '#6d6a80'); add('h2', '#4c4d66');
  add('h3', '#31334b'); add('h4', '#1e2037');
  /* wiring */
  add('r0', '#ffb3a2'); add('r1', '#ff6b5b'); add('r2', '#cf3641'); add('r3', '#861c2f');
  /* sparks */
  add('z0', '#fffde8'); add('z1', '#ffed8a'); add('z2', '#ffbe3b'); add('z3', '#ff8a1e'); add('z4', '#e24d12');
  add('w0', '#ffffff');

  var R_BLUE = [P.b0, P.b1, P.b2, P.b3, P.b4, P.b5, P.b6, P.b7];
  var R_BLUE_D = [P.b1, P.b2, P.b3, P.b4, P.b5, P.b6, P.b7, P.b8];
  var R_BLUE_BRIGHT = [P.b0, P.b1, P.b2, P.b3, P.b4, P.b5, P.b6, P.b7];
  var R_LEG_BACK = [P.b2, P.b3, P.b4, P.b5, P.b6, P.b7, P.b8];
  var R_BOOT_BACK = [P.b1, P.b2, P.b3, P.b4, P.b5, P.b6, P.b7, P.b8];
  var R_GOLD = [P.g0, P.g1, P.g2, P.g3, P.g4, P.g5, P.g6];
  var R_GOLD_D = [P.g1, P.g2, P.g3, P.g4, P.g5, P.g6, P.g7];
  var R_GOLD_BRIGHT = [P.g0, P.g0, P.g1, P.g2, P.g3, P.g4, P.g5];
  var R_SHIELD = [P.sh0, P.sh1, P.sh2, P.sh3, P.sh4, P.sh5, P.sh6];
  var R_STEEL = [P.s0, P.s1, P.s2, P.s3, P.s4, P.s5, P.s6, P.s7];
  var R_HAFT = [P.h0, P.h1, P.h2, P.h3, P.h4];
  var R_LEATHER = [P.l0, P.l1, P.l2, P.l3];
  var R_CYAN = [P.c0, P.c1, P.c2, P.c3, P.c4, P.c5, P.c6, P.c7];

  /* ------------------------------------------------------------------ *
   *  Pixel buffer + raster helpers
   * ------------------------------------------------------------------ */
  var buf = new Uint8Array(W * H);

  function put(x, y, c) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || x >= W || y < 0 || y >= H || !c) return;
    buf[y * W + x] = c;
  }
  function get(x, y) {
    if (x < 0 || x >= W || y < 0 || y >= H) return 0;
    return buf[y * W + x];
  }
  function off(pts, dx, dy) {
    var o = [], i;
    for (i = 0; i < pts.length; i++) o.push([pts[i][0] + dx, pts[i][1] + dy]);
    return o;
  }
  function rot(pts, cx, cy, ang, dx, dy) {
    var c = Math.cos(ang), s = Math.sin(ang), o = [], i, X, Y;
    for (i = 0; i < pts.length; i++) {
      X = pts[i][0] - cx; Y = pts[i][1] - cy;
      o.push([cx + X * c - Y * s + dx, cy + X * s + Y * c + dy]);
    }
    return o;
  }
  function rot1(x, y, cx, cy, ang, dx, dy) {
    var X = x - cx, Y = y - cy, c = Math.cos(ang), s = Math.sin(ang);
    return [cx + X * c - Y * s + dx, cy + X * s + Y * c + dy];
  }
  function rectPts(x, y, w, h) { return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; }

  function boundsOf(m) {
    if (m.b) return m.b;
    var minx = W, miny = H, maxx = -1, maxy = -1, x, y;
    for (y = 0; y < H; y++) {
      for (x = 0; x < W; x++) {
        if (m[y * W + x]) {
          if (x < minx) minx = x; if (x > maxx) maxx = x;
          if (y < miny) miny = y; if (y > maxy) maxy = y;
        }
      }
    }
    if (maxx < 0) { minx = 0; miny = 0; maxx = 0; maxy = 0; }
    m.b = [minx, miny, maxx, maxy];
    return m.b;
  }

  function polyMask(pts) {
    var m = new Uint8Array(W * H);
    var n = pts.length, i, k, y, sy, a, b, f, xs, xa, xb, x, x0, x1, y0, y1;
    var minY = H, maxY = -1;
    for (i = 0; i < n; i++) {
      if (pts[i][1] < minY) minY = pts[i][1];
      if (pts[i][1] > maxY) maxY = pts[i][1];
    }
    y0 = Math.max(0, Math.floor(minY));
    y1 = Math.min(H - 1, Math.ceil(maxY));
    for (y = y0; y <= y1; y++) {
      sy = y + 0.5; xs = [];
      for (i = 0; i < n; i++) {
        a = pts[i]; b = pts[(i + 1) % n];
        if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) {
          f = (sy - a[1]) / (b[1] - a[1]);
          xs.push(a[0] + (b[0] - a[0]) * f);
        }
      }
      xs.sort(function (u, v) { return u - v; });
      for (k = 0; k + 1 < xs.length; k += 2) {
        xa = Math.ceil(xs[k] - 0.5); xb = Math.floor(xs[k + 1] - 0.5);
        x0 = Math.max(0, xa); x1 = Math.min(W - 1, xb);
        for (x = x0; x <= x1; x++) m[y * W + x] = 1;
      }
    }
    boundsOf(m);
    return m;
  }

  function circleMask(cx, cy, r, cond) {
    var m = new Uint8Array(W * H);
    var x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(W - 1, Math.ceil(cx + r + 1));
    var y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(H - 1, Math.ceil(cy + r + 1));
    var x, y, dx, dy, r2, rr = r * r;
    for (y = y0; y <= y1; y++) {
      for (x = x0; x <= x1; x++) {
        dx = x + 0.5 - cx; dy = y + 0.5 - cy; r2 = dx * dx + dy * dy;
        if (r2 <= rr && (!cond || cond(x, y, dx, dy, r2))) m[y * W + x] = 1;
      }
    }
    boundsOf(m);
    return m;
  }

  function nearMask(m, x, y, size) {
    var dx, dy, nx, ny, lim;
    if (size <= 1) {
      for (dy = -1; dy <= 1; dy++) {
        ny = y + dy; if (ny < 0 || ny >= H) continue;
        for (dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          nx = x + dx; if (nx < 0 || nx >= W) continue;
          if (m[ny * W + nx]) return true;
        }
      }
      return false;
    }
    lim = size * size;
    for (dy = -size; dy <= size; dy++) {
      ny = y + dy; if (ny < 0 || ny >= H) continue;
      for (dx = -size; dx <= size; dx++) {
        if (dx * dx + dy * dy > lim + 1) continue;
        nx = x + dx; if (nx < 0 || nx >= W) continue;
        if (m[ny * W + nx]) return true;
      }
    }
    return false;
  }

  function drawMask(m, fill, outlinePx, oc) {
    var b = boundsOf(m), x, y, pad, i;
    if (outlinePx) {
      oc = oc || P.out;
      pad = outlinePx;
      var x0 = Math.max(0, b[0] - pad), x1 = Math.min(W - 1, b[2] + pad);
      var y0 = Math.max(0, b[1] - pad), y1 = Math.min(H - 1, b[3] + pad);
      for (y = y0; y <= y1; y++) {
        for (x = x0; x <= x1; x++) {
          i = y * W + x;
          if (!m[i] && nearMask(m, x, y, pad)) buf[i] = oc;
        }
      }
    }
    for (y = b[1]; y <= b[3]; y++) {
      for (x = b[0]; x <= b[2]; x++) {
        i = y * W + x;
        if (!m[i]) continue;
        var c = typeof fill === 'function' ? fill(x, y, m) : fill;
        if (c) buf[i] = c;
      }
    }
  }

  function rampFill(mask, ramp, opt) {
    opt = opt || {};
    var b = boundsOf(mask), minx = b[0], miny = b[1], maxx = b[2], maxy = b[3];
    var cx = (minx + maxx + 1) / 2, cy = (miny + maxy + 1) / 2;
    var hw = Math.max(1, (maxx - minx + 1) / 2), hh = Math.max(1, (maxy - miny + 1) / 2);
    var lx = opt.lx === undefined ? -0.5 : opt.lx;
    var ly = opt.ly === undefined ? -0.86 : opt.ly;
    var len = ramp.length;
    var gain = opt.gain === undefined ? 0.44 : opt.gain;
    var contrast = opt.contrast === undefined ? 1 : opt.contrast;
    var bias = opt.bias || 0;
    var dither = opt.dither === undefined ? 0.10 : opt.dither;
    var edges = opt.edges !== false;
    return function (x, y) {
      var nx = (x + 0.5 - cx) / hw, ny = (y + 0.5 - cy) / hh;
      var v = 0.5 + gain * (nx * lx + ny * ly) * contrast + bias +
        (hash(x * 131 + y * 977 + 5) - 0.5) * dither;
      if (opt.tex) v += opt.tex(x, y);
      var idx = Math.floor((1 - clamp(v, 0, 0.999)) * len);
      if (idx < 0) idx = 0; else if (idx >= len) idx = len - 1;
      if (edges) {
        var i = y * W + x;
        if (y <= 0 || !mask[i - W]) idx = 0;
        else if (x <= 0 || !mask[i - 1]) { if (idx > 1) idx = 1; }
        if (y >= H - 1 || !mask[i + W]) idx = len - 1;
        else if (x >= W - 1 || !mask[i + 1]) { if (idx < len - 2) idx = len - 2; }
      }
      return ramp[idx];
    };
  }

  function shape(pts, fill, opt) {
    opt = opt || {};
    var m = polyMask(pts);
    var f = (typeof fill === 'number' || typeof fill === 'function') ? fill : rampFill(m, fill, opt);
    drawMask(m, f, opt.outline === undefined ? 1 : opt.outline, opt.oc || P.out);
    return m;
  }
  function circle(cx, cy, r, fill, opt) {
    opt = opt || {};
    var m = circleMask(cx, cy, r, opt.cond);
    var f = (typeof fill === 'number' || typeof fill === 'function') ? fill : rampFill(m, fill, opt);
    drawMask(m, f, opt.outline === undefined ? 1 : opt.outline, opt.oc || P.out);
    return m;
  }
  function addMask(m, fill, opt) {
    opt = opt || {};
    var f = (typeof fill === 'number' || typeof fill === 'function') ? fill : rampFill(m, fill, opt);
    drawMask(m, f, opt.outline === undefined ? 1 : opt.outline, opt.oc || P.out);
    return m;
  }

  function line(x0, y0, x1, y1, c, th) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy, e2;
    th = th || 1;
    for (var guard = 0; guard < 300; guard++) {
      put(x0, y0, c);
      if (th > 1) put(x0 + 1, y0, c);
      if (x0 === x1 && y0 === y1) break;
      e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function polyline(pts, c, th) {
    for (var i = 0; i + 1 < pts.length; i++) line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], c, th);
  }
  function crack(pts, offx, offy) {
    for (var i = 0; i + 1 < pts.length; i++) {
      line(pts[i][0] + offx, pts[i][1] + offy, pts[i + 1][0] + offx, pts[i + 1][1] + offy,
        (i % 2) ? P.out2 : P.out);
      var mx = Math.round((pts[i][0] + pts[i + 1][0]) / 2) + offx;
      var my = Math.round((pts[i][1] + pts[i + 1][1]) / 2) + offy;
      if (i % 2 === 0) put(mx, my, P.out2);
    }
  }
  function scratch(pts, offx, offy, hi, lo) {
    for (var i = 0; i < pts.length; i++) {
      put(pts[i][0] + offx, pts[i][1] + offy, hi);
      if (lo && i === pts.length - 1) put(pts[i][0] + offx + 1, pts[i][1] + offy + 1, lo);
    }
  }
  function stud(x, y, hi, lo) {
    put(x, y, hi || P.g0);
    put(x + 1, y + 1, lo || P.g5);
  }

  /* ------------------------------------------------------------------ *
   *  Pose / motion state (quantised for crisp stepping)
   * ------------------------------------------------------------------ */
  function poseState(pose, t, stage, form) {
    t = num(t, 0);
    var s = {
      bx: 0, by: 0, hx: 0, hy: 0, sx: 0, sy: 0, ax: 0, ay: 0, ang: 0,
      eye: 1, pulse: 0.5, blink: false, wind: 0, strike: 0, recoil: 0,
      glint: 0, breath: 0, attack: false, front: false
    };
    var c, tick, bob;
    if (pose === 'attack') {
      c = frac(t / 0.84);
      s.attack = true;
      s.wind = smooth(0, 0.28, c) * (1 - smooth(0.28, 0.42, c));
      s.strike = smooth(0.28, 0.42, c) * (1 - smooth(0.58, 0.88, c));
      s.bx = Math.round(s.strike * 2 - s.wind * 1);
      s.by = Math.round(-s.wind * 1 + s.strike * 1);
      s.hx = s.bx + Math.round(s.strike * 1);
      s.hy = s.by + Math.round(-s.wind * 0.45);
      s.sx = s.bx + Math.round(s.strike * 2 - s.wind * 1);
      s.sy = s.by + Math.round(-s.wind * 2 + s.strike * 0);
      s.ax = s.bx + Math.round(-s.wind * 2 - s.strike * 4);
      s.ay = Math.round(-s.wind * 4 + s.strike * 1.4 + s.by * 0.5);
      s.ang = -0.36 * s.wind + 0.18 * s.strike;
      s.pulse = 0.72 + 0.28 * Math.sin(t * 21);
      s.glint = Math.max(s.wind, s.strike * 0.55);
      s.eye = 1;
      s.breath = 0.15;
      s.front = s.ang > 0.09;
    } else if (pose === 'hit') {
      c = frac(t / 0.52);
      s.recoil = c < 0.18 ? c / 0.18 : 1 - smooth(0.18, 1, c);
      var k = s.recoil;
      s.bx = -Math.round(k * 2);
      s.by = Math.round(k * 1);
      s.hx = s.bx - Math.round(k * 2);
      s.hy = s.by + Math.round(k * 1);
      s.sx = s.bx;
      s.sy = s.by + Math.round(k * 1);
      s.ax = s.bx - Math.round(k * 2);
      s.ay = s.by + Math.round(k * 1) + Math.round(k * 0);
      s.ang = -0.10 * k;
      s.eye = k > 0.5 ? 0.25 : 0.45 + 0.5 * hash(Math.floor(t * 29) + 7);
      s.pulse = 0.25 + 0.55 * hash(Math.floor(t * 23) + 3);
      s.breath = 0.1;
    } else {
      tick = Math.floor(t * 2);
      bob = (Math.floor((t + 0.15) / 1.05) % 2 === 0) ? 0 : -1;
      s.by = bob;
      s.bx = (Math.floor((t + 0.4) / 3.3) % 4 === 0 && frac((t + 0.4) / 3.3) > 0.82) ? 1 : 0;
      s.hy = bob + ((Math.floor((t + 0.55) / 2.1) % 2 === 0) ? 0 : 1);
      s.hx = s.bx;
      s.sy = bob + ((Math.floor((t + 0.25) / 2.65) % 2 === 0) ? 0 : 1);
      s.sx = s.bx;
      s.ay = bob + ((Math.floor((t + 0.8) / 2.4) % 2 === 0) ? 0 : -1);
      s.ax = s.bx;
      s.ang = 0;
      s.pulse = 0.5 + 0.5 * Math.sin(t * 2.7);
      var bcyc = frac((t + 0.7) / 4.3);
      s.blink = bcyc > 0.958;
      s.eye = 1;
      s.breath = (tick % 7 === 0) ? 0.2 : 0;
    }
    /* damage / form modifiers */
    var flick = 1;
    if (stage >= 3) {
      var fh = hash(Math.floor(t * 13) + 41);
      flick = fh < 0.20 ? 0.30 : 0.78 + 0.22 * fh;
    }
    s.glow = flick * (0.86 + 0.28 * s.pulse + (form >= 3 ? 0.16 : (form >= 2 ? 0.07 : 0)));
    if (form >= 3) s.eye = Math.max(s.eye, 1);
    return s;
  }

  /* ------------------------------------------------------------------ *
   *  Axe (drawn first, behind the body; gauntlet closes over the haft)
   * ------------------------------------------------------------------ */
  function drawAxe(s, stage, form, t) {
    /* Pivot (67,46) sits on the haft line from (59.7,7.5) to (72.3,72). */
    var cx = 67, cy = 46, ang = s.ang, ox = s.ax, oy = s.ay;
    function T(pts) { return rot(pts, cx, cy, ang, ox, oy); }
    function TP(x, y) { return rot1(x, y, cx, cy, ang, ox, oy); }
    function tput(x, y, c) { var p = TP(x, y); put(p[0], p[1], c); }
    function tline(x0, y0, x1, y1, c) { var a = TP(x0, y0), b = TP(x1, y1); line(a[0], a[1], b[0], b[1], c); }

    /* top spike is only shown when the axe swings forward, so it never peeks
       out from behind the helmet at rest */
    if (s.front) {
      shape(T([[59, 10.5], [61.2, 7.6], [59, 1.8], [56.6, 5.4]]), R_STEEL,
        { outline: 1, gain: 0.5, contrast: 0.7, bias: 0.08 });
      tput(59.2, 5, P.s0);
    }
    /* haft */
    shape(T([[57.8, 7.5], [61.6, 7.5], [74.2, 72], [70.4, 72]]), R_HAFT,
      { outline: 1, gain: 0.42, contrast: 0.75 });
    /* haft bevel highlight */
    tline(59.8, 9, 72, 70, P.h1);
    tput(60, 11, P.h0); tput(65.2, 36, P.h0); tput(70.4, 62, P.h0);

    /* axe blade */
    var blade = [[60, 14], [66.5, 10.5], [74.5, 6.8], [78.5, 8.2], [81, 13], [81.2, 19.8],
      [79.8, 26.6], [76, 32.6], [71.5, 37.6], [67.8, 33.6], [64, 29.2], [60, 27.6]];
    shape(T(blade), R_STEEL, { outline: 1, gain: 0.36, contrast: 1.05, lx: -0.30, ly: -0.84, bias: 0.03 });

    /* sharpened cutting edge bevel (inner band along right contour) */
    var bevel = [[75.4, 8.4], [78.2, 9.6], [80.2, 13.6], [80.3, 19.8], [79, 26.2], [75.4, 32], [71.4, 36.6],
      [70.6, 35.2], [74.2, 31], [77.2, 25.8], [78.3, 19.9], [78.2, 14.2], [76.6, 10.8], [73.8, 9.4]];
    shape(T(bevel), [P.s0, P.s1, P.s2, P.s3], { outline: 0, gain: 0.4, contrast: 0.9, bias: 0.14 });
    var edgeLine = [[78, 10], [80, 13], [80.4, 20], [79.2, 26], [75.8, 31.8], [71.6, 36.4]];
    for (var e = 0; e < edgeLine.length; e++) {
      tput(edgeLine[e][0] - 0.2, edgeLine[e][1], (e === 0 || e === 4) ? P.s0 : P.s1);
    }

    /* engraved curved fuller */
    var groove = [[68, 15.5], [72, 13.5], [75.5, 13.5], [77.2, 16.5], [77.3, 20.5], [76, 25.5], [73.2, 30.2], [70.6, 32.2]];
    for (e = 0; e + 1 < groove.length; e++) tline(groove[e][0], groove[e][1], groove[e + 1][0], groove[e + 1][1], P.s5);
    var grooveHi = [[68.4, 14.4], [72, 12.5], [75.4, 12.5], [76.2, 14.6]];
    for (e = 0; e + 1 < grooveHi.length; e++) tline(grooveHi[e][0], grooveHi[e][1], grooveHi[e + 1][0], grooveHi[e + 1][1], P.s2);

    /* riveted gold collar where blade meets haft */
    shape(T([[58.6, 12], [64.2, 10.2], [66, 13.6], [65, 29.4], [63.6, 30.6], [59.6, 29], [57.6, 23]]),
      R_GOLD, { outline: 1, gain: 0.44, contrast: 0.9 });
    tput(61, 14, P.g0); tput(62, 19, P.g0); tput(61, 24, P.g0);
    tput(62, 15, P.g5); tput(63, 20, P.g5); tput(62, 25, P.g5);
    tline(60, 16.5, 63, 16.5, P.g4); tline(60, 21.5, 63.5, 21.5, P.g4);

    /* rune medallion in the blade flank */
    var runeC = form >= 3 ? P.c0 : (form >= 2 ? P.c2 : P.g1);
    var runeC2 = form >= 3 ? P.c2 : (form >= 2 ? P.c3 : P.g3);
    var rune = [[71, 17], [69, 19], [73, 19], [67.8, 21.4], [74.2, 21.4], [69, 23.8], [73, 23.8], [71, 26]];
    for (e = 0; e < rune.length; e++) tput(rune[e][0], rune[e][1], e % 2 ? runeC2 : runeC);
    tput(71, 21.5, runeC);
    if (form >= 2) { tput(68, 20, P.c4); tput(74, 22, P.c4); }

    /* grip wrap (tracks the haft centre line) */
    shape(T([[63.95, 40.5], [68.35, 40.5], [70.7, 52.5], [66.3, 52.5]]), R_LEATHER,
      { outline: 1, gain: 0.35, contrast: 0.6 });
    tline(64.6, 43.2, 68.8, 42.4, P.g3); tline(65.2, 47.2, 69.4, 46.4, P.g3); tline(65.8, 51, 70, 50.2, P.g4);

    /* gold bands on the haft */
    shape(T([[62.2, 31.6], [66.6, 31.6], [67.3, 35], [62.9, 35]]), R_GOLD_D,
      { outline: 1, gain: 0.4, contrast: 0.7 });
    shape(T([[66.8, 55], [71.2, 55], [71.9, 58.4], [67.5, 58.4]]), R_GOLD_D,
      { outline: 1, gain: 0.4, contrast: 0.7 });

    /* pommel */
    shape(T([[65.8, 68.4], [70.2, 68.4], [73.2, 72.2], [71.6, 76.2], [67.2, 75.4], [64.6, 72]]), R_GOLD,
      { outline: 1, gain: 0.46, contrast: 0.9 });
    shape(T([[68.6, 70.8], [71.2, 72.2], [69, 74.8], [66.4, 73]]), R_CYAN, { outline: 0, gain: 0.3 });

    /* axe wear */
    if (stage >= 1) {
      tline(72.6, 11.4, 74.4, 12.8, P.s0);
      tput(75, 14, P.s5); tput(69, 12.6, P.s2);
    }
    if (stage >= 2) {
      /* chipped cutting edge */
      tput(80.5, 22.4, P.out); tput(80.2, 23.6, P.out); tput(79.6, 24.4, P.out2);
      tput(66.6, 17.4, P.out2); tput(67.4, 18.4, P.out2); tput(68, 19.2, P.out);
      tline(67.6, 16.2, 66, 17.8, P.out); tline(66, 17.8, 66.4, 19.4, P.out2);
    }
    if (stage >= 3) {
      tput(78.8, 28.8, P.out); tput(77.8, 30.2, P.out2); tput(79.2, 27.8, P.out2);
    }

    /* glints: idle machinery sweep + attack flare */
    var gl = 0;
    if (s.wind > 0.25 || s.strike > 0.2) gl = 1;
    else if (frac((t + 0.4) / 3.9) > 0.965) gl = 1;
    if (gl) {
      var gp = TP(79.6, 12.6 + (s.ang < -0.1 ? 1.5 : 0));
      put(gp[0], gp[1], P.w0);
      put(gp[0] - 1, gp[1], P.s0);
      if (s.wind > 0.3 || s.strike > 0.3) {
        var gp2 = TP(76.4, 8.6);
        put(gp2[0], gp2[1], P.w0);
        if (s.strike > 0.4) { var gp3 = TP(80.2, 16.6); put(gp3[0], gp3[1], P.z0); }
      }
    }
    if (form >= 3) {
      var g4p = TP(80.2, 18); put(g4p[0], g4p[1], P.c2);
      var g5p = TP(79.2, 25); put(g5p[0], g5p[1], P.c2);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Legs and boots (planted; footprint x 24..66, y 55..79)
   * ------------------------------------------------------------------ */
  function drawLegs(stage) {
    /* ---- back / screen-left leg ---- */
    shape([[31, 56], [42, 56], [42, 64], [37, 66], [31, 63]], R_LEG_BACK,
      { outline: 1, gain: 0.4, contrast: 0.9 });
    line(33, 58, 39, 58, P.b8); put(35, 60, P.b2); put(40, 61, P.g3);
    /* knee cop */
    shape([[31, 62], [36, 60], [41, 62], [41, 67], [36, 69], [31, 67]], R_LEG_BACK,
      { outline: 1, gain: 0.42 });
    polyline([[32, 62], [36, 61], [40, 62]], P.g3);
    put(36, 64, P.g2); put(37, 65, P.g4);
    /* greave */
    shape([[30, 67], [42, 67], [42, 75], [37, 77], [30, 75]], R_LEG_BACK,
      { outline: 1, gain: 0.42, contrast: 0.9 });
    polyline([[35, 68], [35, 74]], P.b2);
    line(38, 70, 38, 74, P.b8); put(32, 70, P.b3); put(40, 71, P.b2);
    /* boot */
    shape([[25, 73], [42, 73], [44, 75], [43, 79], [24, 79], [23, 77]], R_BOOT_BACK,
      { outline: 1, gain: 0.44, contrast: 0.9 });
    line(36, 74, 42, 75, P.g3); put(40, 75, P.g2); put(41, 77, P.g4);
    line(25, 78, 42, 78, P.out2);
    put(30, 75, P.b1); put(37, 76, P.b2); put(28, 77, P.b7);
    put(32, 76, P.b8); put(36, 77, P.b8);

    /* ---- front / screen-right leg ---- */
    shape([[44, 55], [56, 54], [58, 63], [52, 66], [45, 64]], R_BLUE,
      { outline: 1, gain: 0.46, contrast: 1.0 });
    line(47, 58, 55, 57, P.b8); put(50, 57, P.g1); put(55, 60, P.g2);
    line(49, 63, 56, 62, P.g3); put(52, 61, P.b0);
    /* knee poleyn */
    shape([[46, 62], [52, 60], [58, 63], [57, 68], [52, 70], [46, 67]], R_BLUE,
      { outline: 1, gain: 0.46 });
    polyline([[47, 62], [52, 61], [57, 63]], P.g1);
    put(48, 62, P.g3); put(56, 64, P.g3);
    put(52, 64, P.g1); put(53, 65, P.g4); put(52, 67, P.b7);
    /* greave */
    shape([[47, 67], [59, 67], [59, 75], [54, 77], [47, 75]], R_BLUE,
      { outline: 1, gain: 0.44, contrast: 1.0 });
    polyline([[53, 68], [53, 73], [52, 75]], P.b0);
    line(56, 69, 56, 74, P.b8); put(49, 69, P.b2); put(58, 70, P.b1);
    line(48, 73, 57, 73, P.g3); put(51, 73, P.g1); put(55, 73, P.g1);
    /* sabaton */
    shape([[46, 73], [61, 73], [64, 75], [66, 78], [65, 79], [45, 79], [44, 77]], R_BLUE,
      { outline: 1, gain: 0.48, contrast: 1.0 });
    line(57, 74, 63, 76, P.g2); put(60, 75, P.g0); put(64, 77, P.g4);
    line(46, 78, 64, 78, P.out2);
    put(49, 75, P.b0); put(55, 76, P.b1); put(52, 77, P.b8);
    put(58, 77, P.b8); put(61, 77, P.b2); put(47, 76, P.b7);
    if (stage >= 2) { put(34, 68, P.out2); put(52, 69, P.b7); }
  }

  /* ------------------------------------------------------------------ *
   *  Waist, fauld and tassets
   * ------------------------------------------------------------------ */
  function drawFauld(s, stage) {
    var bx = s.bx, by = s.by;
    /* waist core */
    shape(off([[31, 43], [58, 43], [59, 50], [32, 50]], bx, by), R_LEATHER,
      { outline: 1, gain: 0.36, contrast: 0.7 });
    /* tassets: left, right, then centre on top */
    shape(off([[29, 49], [38, 49], [38, 59], [34, 63], [28, 59], [26, 53]], bx, by), R_BLUE_D,
      { outline: 1, gain: 0.42, contrast: 0.95 });
    polyline(off([[29, 60], [34, 62], [37, 59]], bx, by), P.g3);
    stud(32 + bx, 51 + by); stud(35 + bx, 56 + by);

    shape(off([[47, 49], [59, 49], [61, 57], [56, 63], [48, 61]], bx, by), R_BLUE_BRIGHT,
      { outline: 1, gain: 0.46, contrast: 1.0 });
    polyline(off([[50, 61], [56, 62], [59, 57]], bx, by), P.g2);
    stud(51 + bx, 51 + by); stud(56 + bx, 52 + by); stud(55 + bx, 58 + by);
    line(54 + bx, 54 + by, 58 + bx, 55 + by, P.b8); put(57 + bx, 54 + by, P.g2);

    /* centre tasset */
    shape(off([[37, 49], [48, 49], [48, 61], [43, 65], [36, 61]], bx, by), R_BLUE,
      { outline: 1, gain: 0.44, contrast: 1.0 });
    polyline(off([[38, 59], [43, 62], [47, 59]], bx, by), P.g2);
    put(38 + bx, 60 + by, P.g0); put(46 + bx, 60 + by, P.g1); put(43 + bx, 62 + by, P.g0);
    /* embossed tower mark */
    put(42 + bx, 52 + by, P.g1); put(43 + bx, 52 + by, P.g2);
    put(42 + bx, 55 + by, P.g3); put(43 + bx, 55 + by, P.g1);
    line(42 + bx, 54 + by, 42 + bx, 55 + by, P.g2);
    stud(39 + bx, 51 + by); stud(45 + bx, 51 + by);

    /* belt + buckle */
    shape(off([[30, 46], [59, 46], [59, 50], [30, 50]], bx, by), R_LEATHER,
      { outline: 1, gain: 0.32, contrast: 0.6 });
    line(31 + bx, 47 + by, 40 + bx, 47 + by, P.l0);
    line(51 + bx, 47 + by, 58 + bx, 47 + by, P.l1);
    shape(off([[43, 44.6], [50, 44.6], [51.2, 50.4], [43, 50.4]], bx, by), R_GOLD,
      { outline: 1, gain: 0.4, contrast: 0.8 });
    shape(off([[45.2, 46.4], [48.6, 46.4], [48.6, 48.8], [45.2, 48.8]], bx, by), P.out2, { outline: 0 });
    put(46 + bx, 47 + by, P.c2); put(47 + bx, 47 + by, P.c1); put(47 + bx, 48 + by, P.c3);
    stud(35 + bx, 47 + by, P.g2, P.l3);
    stud(54 + bx, 48 + by, P.g2, P.l3);
  }

  /* ------------------------------------------------------------------ *
   *  Reactor and torso
   * ------------------------------------------------------------------ */
  function energyFill(cx, cy, r, pulse, boost) {
    var ramp = [P.c6, P.c5, P.c4, P.c3, P.c2, P.c1, P.c0, P.w0];
    return function (x, y) {
      var dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      var rr = Math.sqrt(dx * dx + dy * dy) / r;
      var hx = (dx + 1.4) / r, hy = (dy + 1.5) / r;
      var hv = 1 - Math.sqrt(hx * hx + hy * hy) * 0.8;
      var v = 1.04 - rr * 1.05 + (hv - 0.5) * 0.40 + (pulse - 0.5) * 0.16 + boost;
      var idx = Math.floor(clamp(v, 0, 0.999) * ramp.length);
      if (idx < 0) idx = 0; if (idx >= ramp.length) idx = ramp.length - 1;
      return ramp[idx];
    };
  }

  function drawTorso(s, stage, form, t) {
    var bx = s.bx, by = s.by;
    var cx = 46 + bx, cy = 36 + by;

    /* abdomen lamellar */
    shape(off([[32, 40], [58, 40], [59, 46], [56, 49], [33, 49], [30, 45]], bx, by), R_BLUE_D,
      { outline: 1, gain: 0.38, contrast: 0.9 });
    line(33 + bx, 42 + by, 57 + bx, 42 + by, P.b8);
    line(32 + bx, 44 + by, 58 + bx, 44 + by, P.b7);
    put(35 + bx, 41 + by, P.b1); put(52 + bx, 41 + by, P.b2);
    put(34 + bx, 46 + by, P.b7); put(57 + bx, 46 + by, P.b8);

    /* main cuirass */
    shape(off([[28, 27], [36, 24], [54, 23], [61, 27], [61, 38], [58, 45], [45, 47], [31, 45], [27, 38]], bx, by),
      R_BLUE, { outline: 1, gain: 0.48, contrast: 1.05 });

    /* pectoral plates */
    shape(off([[30, 29], [42, 26], [44, 34], [39, 38], [30, 36]], bx, by), R_BLUE,
      { outline: 1, gain: 0.42, contrast: 0.95, oc: P.out2 });
    shape(off([[48, 26], [59, 28], [61, 35], [57, 39], [48, 36]], bx, by), R_BLUE_BRIGHT,
      { outline: 1, gain: 0.48, contrast: 0.95, oc: P.out2 });
    /* under-pec lames */
    shape(off([[29, 38], [43, 37], [44, 43], [32, 44]], bx, by), R_BLUE_D,
      { outline: 1, gain: 0.4, contrast: 0.9, oc: P.out2 });
    shape(off([[47, 37], [59, 38], [58, 44], [47, 43]], bx, by), R_BLUE,
      { outline: 1, gain: 0.44, contrast: 0.9, oc: P.out2 });
    line(31 + bx, 40 + by, 37 + bx, 40 + by, P.b2);
    line(50 + bx, 40 + by, 57 + bx, 41 + by, P.b1);
    /* flank shadow strips */
    line(29 + bx, 38 + by, 31 + bx, 44 + by, P.b8);
    line(60 + bx, 36 + by, 58 + bx, 44 + by, P.b6);
    /* gold trim edging on right pec */
    polyline(off([[50, 28], [57, 30], [59, 34]], bx, by), P.g3);
    put(51 + bx, 28 + by, P.g1); put(56 + bx, 30 + by, P.g2);
    /* rivets on pec corners */
    stud(32 + bx, 30 + by, P.b0, P.b7);
    stud(56 + bx, 30 + by, P.g1, P.b8);
    stud(33 + bx, 42 + by, P.g2, P.b8);
    stud(56 + bx, 42 + by, P.g1, P.b8);
    put(33 + bx, 32 + by, P.b0); put(34 + bx, 32 + by, P.b1);

    /* collar / gorget */
    shape(off([[38, 23], [56, 23], [57, 27], [51, 29], [43, 29], [37, 27]], bx, by), R_BLUE_D,
      { outline: 1, gain: 0.42, contrast: 0.8 });
    polyline(off([[39, 25], [44, 24], [50, 24], [55, 25]], bx, by), P.g2);
    put(40 + bx, 24 + by, P.g0); put(54 + bx, 24 + by, P.g1);
    put(41 + bx, 27 + by, P.g2); put(54 + bx, 27 + by, P.g1);

    /* chest vents */
    line(31 + bx, 40 + by, 36 + bx, 40 + by, P.out2);
    line(31 + bx, 42 + by, 35 + bx, 42 + by, P.out2);
    line(54 + bx, 40 + by, 58 + bx, 40 + by, P.out);
    line(54 + bx, 42 + by, 57 + bx, 42 + by, P.out2);
    if (form >= 2 || stage >= 3) {
      var vg = form >= 3 ? P.c2 : P.c3;
      put(32 + bx, 40 + by, vg); put(55 + bx, 42 + by, vg);
      if (form >= 3) { put(35 + bx, 40 + by, P.c4); put(56 + bx, 40 + by, P.c4); }
    } else if (s.breath > 0) {
      put(32 + bx, 40 + by, P.c4); put(56 + bx, 42 + by, P.c4);
    }

    /* ---- reactor assembly ---- */
    var pulse = clamp((s.glow + (0.5 - 0.1)) / 1.15, 0.15, 1.2);
    circle(cx, cy, 7.4, R_GOLD, { outline: 1, gain: 0.46, contrast: 1.0 });
    /* small notch marks on gold bezel */
    put(cx - 8, cy, P.out); put(cx + 7, cy, P.out); put(cx, cy - 8, P.out); put(cx, cy + 7, P.out);
    circle(cx, cy, 5.9, P.out2, { outline: 0 });
    /* inner rim */
    circle(cx, cy, 5.2, [P.b3, P.b4, P.b5, P.b6, P.b7], { outline: 0, gain: 0.5, contrast: 0.8 });
    var boost = form >= 3 ? 0.12 : (form >= 2 ? 0.06 : 0);
    if (stage >= 3) boost -= 0.08;
    circle(cx, cy, 4.25, energyFill(cx, cy, 4.25, pulse, boost), { outline: 1, oc: P.c7 });
    /* bezel rivets */
    put(cx - 5, cy - 5, P.g1); put(cx + 4, cy - 5, P.g2);
    put(cx - 5, cy + 4, P.g2); put(cx + 4, cy + 4, P.g4);
    put(cx - 6, cy - 4, P.g5); put(cx + 5, cy - 4, P.g5);
    put(cx - 6, cy + 5, P.g5); put(cx + 5, cy + 5, P.g6);
    /* glass reflection */
    if (pulse > 0.32 && !(stage >= 3 && hash(Math.floor(t * 13) + 41) < 0.2)) {
      put(cx - 2, cy - 2, P.w0); put(cx - 3, cy - 2, P.c0); put(cx - 2, cy - 3, P.c1);
    } else {
      put(cx - 2, cy - 2, P.c2); put(cx - 2, cy - 3, P.c3);
    }
    /* orbiting energy motes for later forms */
    if (form >= 2) {
      var count = form >= 3 ? 5 : 3;
      for (var k = 0; k < count; k++) {
        var a = t * (form >= 3 ? 2.1 : 1.35) + k * TAU / count;
        var rr = form >= 3 ? 11.2 : 10.2;
        var mx = cx + Math.round(Math.cos(a) * rr);
        var my = cy + Math.round(Math.sin(a) * rr * 0.66);
        if (mx > 31 + bx && mx < 60 + bx && my > 27 + by && my < 45 + by) {
          put(mx, my, k % 2 ? P.c2 : P.c1);
          if (form >= 3) put(mx, my + 1, P.c4);
        }
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Arms, gauntlet, shoulder plates
   * ------------------------------------------------------------------ */
  function drawArms(s, stage, form, t) {
    var bx = s.bx, by = s.by;

    /* left / shield arm tucked behind the shield */
    shape(off([[25, 33], [34, 33], [36, 40], [32, 47], [25, 45], [23, 39]], bx, by), R_BLUE_D,
      { outline: 1, gain: 0.36, contrast: 0.8 });
    line(27 + bx, 38 + by, 33 + bx, 38 + by, P.b8);
    stud(27 + bx, 42 + by, P.g2, P.g5);

    /* right / axe arm upper plate */
    shape(off([[56, 33], [66, 32], [68, 38], [66, 45], [60, 45], [56, 39]], bx, by), R_BLUE,
      { outline: 1, gain: 0.44, contrast: 0.95 });
    line(61 + bx, 36 + by, 66 + bx, 36 + by, P.b8);
    put(62 + bx, 34 + by, P.b0); stud(65 + bx, 38 + by, P.g1, P.b8);

    /* elbow cop */
    shape(off([[60, 40], [64, 38], [68, 41], [67, 46], [63, 48], [59, 45]], bx, by), R_BLUE,
      { outline: 1, gain: 0.44, contrast: 0.9 });
    polyline(off([[61, 41], [64, 40], [66, 42]], bx, by), P.g2);
    put(63 + bx, 43 + by, P.g1); put(64 + bx, 44 + by, P.b0); put(64 + bx, 46 + by, P.g4);

  }

  /* Gauntlet wrapped around the axe grip at (67,46); drawn separately so an
     attacking swing can place the axe in front of the shoulder. */
  function drawGauntlet(s, form) {
    var gx = 67 + s.ax, gy = 46 + s.ay;
    shape([[gx - 6, gy - 4], [gx - 1, gy - 5], [gx + 2, gy - 3], [gx - 4, gy], [gx - 5, gy + 3]],
      R_GOLD_D, { outline: 1, gain: 0.42, contrast: 0.85 });
    put(gx - 4, gy - 3, P.g0); put(gx - 1, gy - 4, P.g1); put(gx - 4, gy - 1, P.g5);
    shape([[gx - 3, gy - 3], [gx + 3, gy - 3], [gx + 4, gy - 1], [gx - 3, gy + 0.4]], R_BLUE_BRIGHT,
      { outline: 1, gain: 0.48, contrast: 0.9, oc: P.out2 });
    shape([[gx - 4, gy + 0.4], [gx + 4, gy + 0.4], [gx + 4, gy + 2.4], [gx - 4, gy + 2.4]], R_BLUE_BRIGHT,
      { outline: 1, gain: 0.48, contrast: 0.9, oc: P.out2 });
    shape([[gx - 4, gy + 2.4], [gx + 4, gy + 2.4], [gx + 3, gy + 5], [gx - 3, gy + 5]], R_BLUE,
      { outline: 1, gain: 0.44, contrast: 0.9, oc: P.out2 });
    put(gx + 2, gy - 2, P.g0); put(gx + 3, gy + 1, P.g1); put(gx + 2, gy + 3, P.g2);
    put(gx + 3, gy + 4, P.g5);
    shape([[gx - 1, gy - 1], [gx + 3, gy - 1], [gx + 4, gy + 1], [gx, gy + 2]], R_BLUE_BRIGHT,
      { outline: 1, gain: 0.46, contrast: 0.9, oc: P.out2 });
    put(gx + 1, gy, P.b0); put(gx + 2, gy, P.b1);
    if (form >= 3) put(gx + 1, gy - 2, P.c2);
  }

  function drawLeftPauldron(s, stage) {
    var bx = s.bx, by = s.by;
    shape(off([[18, 30], [21, 24], [27, 21], [34, 21], [38, 25], [39, 31], [36, 36], [28, 38], [20, 36]], bx, by),
      R_BLUE, { outline: 1, gain: 0.44, contrast: 1.0 });
    /* raised upper lame */
    shape(off([[21, 27], [25, 22], [32, 22], [36, 25], [35, 30], [27, 32], [21, 31]], bx, by),
      R_BLUE_BRIGHT, { outline: 1, gain: 0.42, contrast: 0.9, oc: P.out2 });
    /* lower lame */
    shape(off([[20, 32], [28, 34], [37, 32], [38, 36], [30, 39], [20, 37]], bx, by),
      R_BLUE_D, { outline: 1, gain: 0.42, contrast: 0.9, oc: P.out2 });
    /* gold rim and edge ornaments */
    polyline(off([[20, 28], [24, 23], [31, 21], [36, 24]], bx, by), P.g2);
    put(23 + bx, 22 + by, P.g0); put(31 + bx, 20 + by, P.g1); put(35 + bx, 23 + by, P.g1);
    polyline(off([[21, 37], [29, 39], [37, 36]], bx, by), P.g3);
    put(28 + bx, 37 + by, P.g1); put(33 + bx, 36 + by, P.g2);
    /* embossed wave */
    polyline(off([[24, 31], [29, 32], [34, 30]], bx, by), P.b8);
    put(25 + bx, 30 + by, P.b1); put(29 + bx, 31 + by, P.b2);
    stud(23 + bx, 29 + by, P.g1, P.b8);
    stud(28 + bx, 25 + by, P.g0, P.b8);
    stud(34 + bx, 26 + by, P.g1, P.b8);
    stud(34 + bx, 32 + by, P.g2, P.b8);
  }

  function drawRightPauldron(s, stage) {
    var bx = s.bx, by = s.by;
    shape(off([[52, 29], [55, 23], [61, 20], [68, 21], [72, 25], [73, 31], [70, 36], [62, 38], [55, 35]], bx, by),
      R_BLUE, { outline: 1, gain: 0.5, contrast: 1.05 });
    shape(off([[55, 27], [58, 23], [64, 21], [69, 23], [71, 27], [69, 31], [62, 32], [56, 30]], bx, by),
      R_BLUE_BRIGHT, { outline: 1, gain: 0.44, contrast: 0.95, oc: P.out2 });
    shape(off([[55, 33], [62, 35], [71, 32], [71, 36], [63, 39], [55, 37]], bx, by),
      R_BLUE_D, { outline: 1, gain: 0.44, contrast: 0.9, oc: P.out2 });
    /* gold wing fin */
    shape(off([[63, 21.5], [65.5, 17], [68, 18], [72, 22.5], [69, 23], [66.5, 21.8]], bx, by),
      R_GOLD, { outline: 1, gain: 0.44, contrast: 0.9 });
    put(66 + bx, 18 + by, P.g0); put(68 + bx, 19 + by, P.g1); put(67 + bx, 21 + by, P.g5);
    /* gold ridge + lower trim */
    polyline(off([[56, 25], [60, 21], [66, 21], [70, 24]], bx, by), P.g2);
    put(60 + bx, 20 + by, P.g0); put(65 + bx, 20 + by, P.g1); put(69 + bx, 23 + by, P.g2);
    polyline(off([[56, 36], [63, 38], [70, 35]], bx, by), P.g2);
    put(62 + bx, 37 + by, P.g1); put(67 + bx, 36 + by, P.g0);
    /* embossed swirl */
    polyline(off([[58, 29], [63, 27], [68, 29]], bx, by), P.b8);
    put(59 + bx, 28 + by, P.b0); put(63 + bx, 26 + by, P.b1);
    stud(58 + bx, 28 + by, P.g0, P.b8);
    stud(64 + bx, 24 + by, P.g1, P.b8);
    stud(69 + bx, 27 + by, P.g0, P.b8);
    stud(60 + bx, 34 + by, P.g1, P.b8);
    stud(68 + bx, 32 + by, P.g1, P.b8);
  }

  /* Stage 3: missing right shoulder plate, exposed clockwork + wiring */
  function drawShoulderSocket(s, stage, form, t) {
    var bx = s.bx, by = s.by;
    /* ragged dark hollow where the pauldron was torn away */
    shape(off([[51, 29], [53, 23], [58, 19.5], [65, 18.5], [71, 21], [74, 26], [74, 32],
      [71, 37], [65, 40], [57, 38.5], [52, 34]], bx, by), P.out2, { outline: 1, oc: P.out });
    shape(off([[54.5, 28], [56.5, 23.5], [62, 21.5], [68, 22.5], [71.5, 26], [71.5, 31.5],
      [68.5, 35.5], [63, 37.5], [57.5, 35.5], [54.5, 32]], bx, by), P.black, { outline: 0 });
    /* torn blue shards of the old collar with gold edge remnants */
    shape(off([[52.5, 31], [56, 28.5], [58.5, 31.5], [57.5, 36.5], [53.5, 35.5]], bx, by), R_BLUE_D,
      { outline: 1, gain: 0.42, contrast: 0.9 });
    shape(off([[64.5, 32], [69, 30], [72.5, 31.5], [71, 36], [67, 38.5], [64, 37]], bx, by), R_BLUE_D,
      { outline: 1, gain: 0.42, contrast: 0.9 });
    shape(off([[55, 22.5], [58.5, 20.5], [61, 22], [59, 25.5], [55, 25]], bx, by), R_BLUE_D,
      { outline: 1, gain: 0.42, contrast: 0.9 });
    put(54 + bx, 32 + by, P.g2); put(56 + bx, 34 + by, P.g3);
    put(66 + bx, 35 + by, P.g2); put(69 + bx, 33 + by, P.g3); put(71 + bx, 35 + by, P.g4);
    put(57 + bx, 22 + by, P.g2); put(59 + bx, 21 + by, P.g3);
    put(67 + bx, 37 + by, P.b7); put(54 + bx, 35 + by, P.b8);
    /* exposed socket ring + brass clockwork joint */
    var gx = 61 + bx, gy = 29 + by;
    circle(gx, gy, 5.9, R_BLUE_D, { outline: 1, oc: P.out, gain: 0.42, contrast: 0.9 });
    var gear = circleMask(gx, gy, 4.3, function (x, y, dx, dy) {
      var ang = Math.atan2(dy, dx);
      var r = Math.sqrt(dx * dx + dy * dy);
      return r <= (Math.cos(ang * 6) > 0.1 ? 4.3 : 3.3);
    });
    addMask(gear, [P.g2, P.g3, P.g4, P.g5, P.g6, P.g7], { outline: 1, gain: 0.44, contrast: 0.95, oc: P.out });
    circle(gx, gy, 1.9, P.black, { outline: 0 });
    put(gx - 1, gy - 1, P.g1); put(gx, gy - 1, P.s2); put(gx + 1, gy + 1, P.b5);
    put(gx - 3, gy - 2, P.g0); put(gx + 2, gy + 2, P.g6);
    /* posed wires spilling from the socket */
    var red = [[63 + bx, 33 + by], [65 + bx, 35 + by], [67 + bx, 36 + by], [69 + bx, 38 + by], [70 + bx, 41 + by]];
    var red2 = [[65 + bx, 35 + by], [66 + bx, 38 + by], [66 + bx, 41 + by]];
    var amber = [[58 + bx, 33 + by], [57 + bx, 36 + by], [58 + bx, 39 + by], [60 + bx, 42 + by]];
    var cyan = [[64 + bx, 31 + by], [67 + bx, 32 + by], [70 + bx, 34 + by], [72 + bx, 36 + by]];
    for (var i = 0; i + 1 < red.length; i++) {
      line(red[i][0], red[i][1], red[i + 1][0], red[i + 1][1], i % 2 ? P.r2 : P.r1);
    }
    for (i = 0; i + 1 < red2.length; i++) line(red2[i][0], red2[i][1], red2[i + 1][0], red2[i + 1][1], P.r3);
    line(red[0][0] + 1, red[0][1], red[1][0] + 1, red[1][1], P.r3);
    line(red[2][0], red[2][1] + 1, red[3][0], red[3][1] + 1, P.r3);
    put(70 + bx, 41 + by, P.g1); put(71 + bx, 42 + by, P.g4); put(70 + bx, 42 + by, P.out2);
    for (i = 0; i + 1 < amber.length; i++) line(amber[i][0], amber[i][1], amber[i + 1][0], amber[i + 1][1], i % 2 ? P.z2 : P.z3);
    put(58 + bx, 36 + by, P.z0); put(60 + bx, 42 + by, P.g1); put(61 + bx, 43 + by, P.g4);
    for (i = 0; i + 1 < cyan.length; i++) line(cyan[i][0], cyan[i][1], cyan[i + 1][0], cyan[i + 1][1], i % 2 ? P.c3 : P.c4);
    put(65 + bx, 31 + by, P.c2); put(68 + bx, 32 + by, P.c2);
    put(71 + bx, 35 + by, P.c2); put(72 + bx, 36 + by, P.c2); put(72 + bx, 37 + by, P.g2);
    /* a loose cut wire stub */
    line(57 + bx, 28 + by, 55 + bx, 27 + by, P.r2); put(54 + bx, 26 + by, P.z2);

    /* exposed side cable on the chest crack */
    line(57 + bx, 41 + by, 59 + bx, 44 + by, P.r2); put(59 + bx, 44 + by, P.z3);
    put(58 + bx, 42 + by, P.r1);
  }

  /* ------------------------------------------------------------------ *
   *  Gold horned helmet
   * ------------------------------------------------------------------ */
  function drawHead(s, stage, form, t) {
    var hx = s.hx, hy = s.hy;

    /* horns sweep out first so the dome tucks over their bases */
    shape(off([[40, 12.5], [36, 12], [33, 10], [31, 7.5], [30, 4], [32.2, 3], [34, 5.6], [36.5, 7.8], [41, 8.5]], hx, hy),
      R_GOLD, { outline: 1, gain: 0.4, contrast: 0.95, lx: -0.4, ly: -0.9 });
    line(35 + hx, 9 + hy, 33 + hx, 7 + hy, P.g5);
    line(33 + hx, 6 + hy, 32 + hx, 5 + hy, P.g5);
    put(32 + hx, 4 + hy, P.g0); put(34 + hx, 6 + hy, P.g1); put(37 + hx, 9 + hy, P.g1);
    put(35 + hx, 10 + hy, P.g5); put(33 + hx, 8 + hy, P.g6);

    shape(off([[54, 10], [58, 10], [62, 8], [65, 5], [68, 3], [70.5, 3.5], [69, 6.5], [66, 10.5], [62, 13], [57, 14], [54, 13]], hx, hy),
      R_GOLD, { outline: 1, gain: 0.44, contrast: 1.0 });
    line(61 + hx, 10 + hy, 63 + hx, 8 + hy, P.g5);
    line(64 + hx, 7 + hy, 66 + hx, 5 + hy, P.g5);
    line(66 + hx, 4 + hy, 68 + hx, 4 + hy, P.g1);
    put(68 + hx, 4 + hy, P.g0); put(65 + hx, 6 + hy, P.g0); put(62 + hx, 9 + hy, P.g1);
    put(60 + hx, 12 + hy, P.g4); put(66 + hx, 9 + hy, P.g5);

    /* dome */
    shape(off([[39, 20], [38, 14], [41, 9], [47, 6], [53, 6], [59, 10], [60, 16], [59, 22], [54, 25], [47, 26], [42, 24]], hx, hy),
      R_GOLD, { outline: 1, gain: 0.5, contrast: 1.0 });
    /* dome seams */
    polyline(off([[41, 18], [43, 13], [46, 10]], hx, hy), P.g5);
    polyline(off([[57, 11], [59, 16], [58, 21]], hx, hy), P.g6);
    put(44 + hx, 12 + hy, P.g4);

    /* ear / temple disc on the near side */
    circle(40.2 + hx, 16.2 + hy, 2.8, R_GOLD_D, { outline: 1, gain: 0.4, contrast: 0.9 });
    put(40 + hx, 16 + hy, P.g0); put(41 + hx, 17 + hy, P.g5);

    /* dark visor cavity */
    shape(off([[42, 13], [48, 13], [52, 12], [58, 13], [58, 18], [54, 20], [46, 20], [42, 18]], hx, hy),
      function (x, y) {
        return ((y - hy) <= 14) ? P.black : (((y - hy) >= 19) ? P.out2 : P.out);
      }, { outline: 1, oc: P.out2 });
    /* subtle interior reflection */
    put(42 + hx, 17 + hy, P.ink); put(57 + hx, 17 + hy, P.ink);

    /* glowing eyes (slanted toward the nose guard) */
    var glow = s.glow;
    var eyeOn = !s.blink && s.eye > 0.4;
    if (eyeOn) {
      var dim = stage >= 3 && glow < 0.52 && form < 2;
      var hot = dim ? P.c3 : ((form >= 2 || glow > 0.95) ? P.c0 : P.c1);
      var mid = dim ? P.c4 : ((form >= 2 || glow > 0.95) ? P.c1 : P.c2);
      var rim = dim ? P.c5 : (form >= 3 ? P.c2 : P.c3);
      /* left eye */
      put(43 + hx, 14 + hy, rim); put(44 + hx, 14 + hy, hot); put(45 + hx, 14 + hy, hot);
      put(44 + hx, 15 + hy, hot); put(45 + hx, 15 + hy, mid); put(46 + hx, 15 + hy, mid);
      put(43 + hx, 15 + hy, rim); put(46 + hx, 16 + hy, rim);
      /* right eye, larger on the 3/4 far cheek */
      put(54 + hx, 13 + hy, mid); put(55 + hx, 13 + hy, hot); put(56 + hx, 13 + hy, hot); put(57 + hx, 13 + hy, hot);
      put(53 + hx, 14 + hy, mid); put(54 + hx, 14 + hy, dim ? mid : P.c0); put(55 + hx, 14 + hy, dim ? hot : P.w0);
      put(56 + hx, 14 + hy, dim ? hot : P.w0); put(57 + hx, 14 + hy, hot);
      put(52 + hx, 15 + hy, rim); put(53 + hx, 15 + hy, hot); put(54 + hx, 15 + hy, hot); put(55 + hx, 15 + hy, mid);
      put(56 + hx, 15 + hy, mid);
      put(52 + hx, 16 + hy, dim ? P.c5 : P.c4); put(57 + hx, 16 + hy, rim); put(53 + hx, 16 + hy, dim ? P.c5 : P.c4);
      if (form >= 3 && !dim) { put(58 + hx, 13 + hy, P.c2); put(51 + hx, 15 + hy, P.c3); put(47 + hx, 14 + hy, P.c3); }
      if (glow > 0.98 && !dim) { put(55 + hx, 16 + hy, P.c2); put(44 + hx, 16 + hy, P.c3); }
    } else if (s.blink) {
      line(43 + hx, 15 + hy, 46 + hx, 15 + hy, P.c4);
      line(52 + hx, 15 + hy, 56 + hx, 15 + hy, P.c4);
      put(55 + hx, 15 + hy, P.c5);
    } else {
      /* dazed hit eyes */
      put(44 + hx, 14 + hy, P.c5); put(45 + hx, 15 + hy, P.c4); put(46 + hx, 15 + hy, P.c5);
      put(53 + hx, 14 + hy, P.c5); put(55 + hx, 14 + hy, P.c4); put(57 + hx, 14 + hy, P.c5);
      put(54 + hx, 15 + hy, P.c4);
    }

    /* lower jaw / mouth guard */
    shape(off([[43, 20], [55, 20], [54, 24], [51, 26], [46, 26], [43, 23.5]], hx, hy),
      R_GOLD, { outline: 1, gain: 0.44, contrast: 0.95 });
    line(45 + hx, 22 + hy, 52 + hx, 22 + hy, P.g7);
    line(46 + hx, 23 + hy, 51 + hx, 23 + hy, P.g6);
    line(46 + hx, 25 + hy, 51 + hx, 25 + hy, P.g5);
    put(47 + hx, 22 + hy, P.out); put(50 + hx, 22 + hy, P.out);
    put(49 + hx, 21 + hy, P.g1); put(49 + hx, 24 + hy, P.g0);

    /* cheek guards */
    shape(off([[40, 17], [45, 19], [46, 24], [41, 22]], hx, hy),
      R_GOLD, { outline: 1, gain: 0.42, contrast: 0.95 });
    shape(off([[53, 19], [59, 17], [58, 23], [53, 25], [51, 21]], hx, hy),
      R_GOLD, { outline: 1, gain: 0.5, contrast: 1.0 });
    put(41 + hx, 18 + hy, P.g0); put(42 + hx, 18 + hy, P.g1); put(43 + hx, 19 + hy, P.g1);
    put(55 + hx, 19 + hy, P.g0); put(56 + hx, 18 + hy, P.g0); put(57 + hx, 18 + hy, P.g1);
    put(55 + hx, 23 + hy, P.g4); put(56 + hx, 21 + hy, P.g1);
    put(42 + hx, 20 + hy, P.g5); put(43 + hx, 21 + hy, P.g2);
    put(56 + hx, 21 + hy, P.g0); put(57 + hx, 22 + hy, P.g4);

    /* nose guard */
    shape(off([[47, 12], [50, 12], [50, 19], [48.5, 21], [47, 19]], hx, hy),
      R_GOLD_BRIGHT, { outline: 1, gain: 0.4, contrast: 0.85, oc: P.out2 });
    put(48 + hx, 13 + hy, P.g0); put(48 + hx, 15 + hy, P.g0); put(48 + hx, 17 + hy, P.g1);
    put(49 + hx, 19 + hy, P.g4);

    /* heavy angled brow ridge */
    shape(off([[40, 11], [43, 9], [48, 10], [53, 9], [59, 11], [58, 13], [53, 12], [48, 14], [44, 12], [41, 13]], hx, hy),
      R_GOLD, { outline: 1, gain: 0.5, contrast: 1.0, oc: P.out2 });
    put(43 + hx, 10 + hy, P.g0); put(44 + hx, 10 + hy, P.g0);
    put(53 + hx, 10 + hy, P.g0); put(54 + hx, 10 + hy, P.g0); put(55 + hx, 11 + hy, P.g0);
    put(48 + hx, 11 + hy, P.g0); put(48 + hx, 12 + hy, P.g1);
    put(41 + hx, 12 + hy, P.g1); put(57 + hx, 12 + hy, P.g1);
    put(45 + hx, 11 + hy, P.g2); put(52 + hx, 11 + hy, P.g2);
    put(42 + hx, 13 + hy, P.g5); put(56 + hx, 13 + hy, P.g5);

    /* forehead crest with cyan jewel */
    shape(off([[48, 5.2], [51.4, 8], [48, 10.8], [44.6, 8]], hx, hy),
      R_GOLD, { outline: 1, gain: 0.42, contrast: 0.9 });
    put(47 + hx, 8 + hy, P.c1); put(48 + hx, 8 + hy, P.c0); put(47 + hx, 7 + hy, P.c0); put(48 + hx, 9 + hy, P.c3);
    put(46 + hx, 8 + hy, P.g0); put(45 + hx, 8 + hy, P.g1); put(50 + hx, 9 + hy, P.g4);

    /* temple rivets */
    stud(44 + hx, 9 + hy, P.g0, P.g5);
    stud(57 + hx, 12 + hy, P.g1, P.g5);
    stud(54 + hx, 23 + hy, P.g1, P.g5);

    if (stage >= 3) {
      /* tiny unstable eye halo sparks */
      var tk = Math.floor(t * 15);
      if (hash(tk * 7 + 5) > 0.55) {
        put(59 + hx, 12 + hy, P.c2); put(60 + hx, 12 + hy, P.c3);
      }
      if (hash(tk * 11 + 2) > 0.78) put(41 + hx, 13 + hy, P.c3);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Massive embossed tower shield
   * ------------------------------------------------------------------ */
  function drawShield(s, stage, form, t) {
    var sx = s.sx, sy = s.sy;
    function O(pts) { return off(pts, sx, sy); }
    var outer = [[4, 34], [10, 30], [18, 31], [26, 29], [35, 31], [38, 35], [39, 43], [37, 52],
      [33, 60], [27, 67], [22, 72], [16, 68], [10, 60], [5, 51], [4, 43]];
    shape(O(outer), R_GOLD, { outline: 1, gain: 0.32, contrast: 0.95, lx: -0.6, ly: -0.8 });

    /* rim top-left speculars */
    polyline(O([[7, 33], [11, 31], [15, 31]]), P.g0);
    put(14 + sx, 30 + sy, P.g0); put(26 + sx, 30 + sy, P.g1); put(35 + sx, 31 + sy, P.g1);
    put(37 + sx, 34 + sy, P.g1); put(38 + sx, 39 + sy, P.g2);
    put(5 + sx, 46 + sy, P.g2); put(6 + sx, 52 + sy, P.g3); put(11 + sx, 61 + sy, P.g3);

    /* inner face */
    var face = [[8, 36], [12, 34.4], [18, 35.6], [26, 33.4], [33, 35.6], [35.4, 38.6], [36, 43],
      [34.2, 50.6], [30.4, 57.4], [26.4, 63.4], [22, 68], [17.4, 65.2], [12.4, 58.4], [8.4, 50.8], [6.2, 43]];
    shape(O(face), R_SHIELD, { outline: 1, gain: 0.44, contrast: 1.05, oc: P.out2 });

    /* face bevel + engraved panel lines */
    polyline(O([[9.4, 37.6], [12.6, 36], [17.6, 37]]), P.b1);
    put(27 + sx, 34 + sy, P.b1); put(31 + sx, 35 + sy, P.b2);
    polyline(O([[13, 37], [15.6, 39.4]]), P.sh5);
    polyline(O([[29.6, 36], [27, 39.4]]), P.sh5);
    polyline(O([[9.6, 47], [11, 52], [14, 57]]), P.sh5);
    polyline(O([[31.6, 48], [30.4, 53], [27.6, 58]]), P.sh6);
    put(14 + sx, 53 + sy, P.b1); put(30 + sx, 47 + sy, P.b2);

    /* rim rivets */
    var riv = [[9, 32], [16, 32], [24, 31], [32, 32], [36, 34], [38, 41], [37, 48],
      [34, 55], [30, 62], [25, 67], [18, 67], [12, 61], [7, 55], [5, 48], [5, 41]];
    for (var i = 0; i < riv.length; i++) {
      var rx = riv[i][0] + sx, ry = riv[i][1] + sy;
      if (get(rx, ry) && get(rx, ry) !== P.out) {
        put(rx, ry, P.g0); put(rx + 1, ry + 1, P.g5);
      }
    }

    /* ---- embossed gear medallion ---- */
    var cx = 21 + sx, cy = 45.6 + sy;
    var gear = circleMask(cx, cy, 9.5, function (x, y, dx, dy, r2) {
      var ang = Math.atan2(dy, dx);
      var r = Math.sqrt(r2);
      return r <= (Math.cos(ang * 8) > 0.16 ? 9.45 : 7.95);
    });
    addMask(gear, R_GOLD, { outline: 1, gain: 0.46, contrast: 1.0 });
    circle(cx, cy, 6.95, P.out2, { outline: 0 });
    circle(cx, cy, 6.1, R_GOLD, { outline: 1, gain: 0.44, contrast: 0.95, oc: P.out2 });
    circle(cx, cy, 5.05, P.out2, { outline: 0 });
    var gemPulse = s.pulse;
    if (stage >= 3) {
      gemPulse *= 0.7 + 0.3 * hash(Math.floor(t * 15) + 9);
    }
    var gboost = form >= 3 ? 0.12 : (form >= 2 ? 0.06 : 0.0);
    circle(cx, cy, 4.35, energyFill(cx, cy, 4.35, gemPulse, gboost), { outline: 1, oc: P.c7 });
    /* gem glint */
    if (gemPulse > 0.25) {
      put(cx - 2, cy - 2, P.w0); put(cx - 1, cy - 3, P.c0); put(cx - 3, cy - 1, P.c1);
    }
    /* studs on the gold bezel ring */
    put(cx - 5, cy, P.g0); put(cx + 4, cy, P.g4);
    put(cx, cy - 5, P.g1); put(cx, cy + 4, P.g5);

    /* embossed chevron below the medallion */
    shape(O([[11, 56.4], [21, 60.4], [31, 56.4], [31, 59], [21, 63.2], [11, 59]]), R_GOLD,
      { outline: 1, gain: 0.44, contrast: 0.95, oc: P.out2 });
    polyline(O([[13, 57.8], [21, 61.2], [29, 57.8]]), P.g0);
    put(21 + sx, 60 + sy, P.g1); put(16 + sx, 59 + sy, P.g2); put(26 + sx, 59 + sy, P.g2);

    /* pendant diamond boss */
    shape(O([[21, 62.8], [24.2, 65.7], [21, 68.6], [17.8, 65.7]]), R_GOLD,
      { outline: 1, gain: 0.42, contrast: 0.9, oc: P.out2 });
    put(20 + sx, 65 + sy, P.c2); put(21 + sx, 65 + sy, P.c1); put(21 + sx, 66 + sy, P.c3);
    put(19 + sx, 64 + sy, P.g0);

    /* corner embossed studs */
    stud(11 + sx, 39 + sy, P.g1, P.out2);
    stud(32 + sx, 39 + sy, P.g2, P.out2);
    put(12 + sx, 40 + sy, P.g4); put(31 + sx, 40 + sy, P.g4);

    /* shield wear */
    if (stage >= 1) {
      scratch([[12, 41], [13, 42], [14, 42], [15, 43]], sx, sy, P.b1, P.out2);
      scratch([[28, 52], [29, 53], [29, 55]], sx, sy, P.b1, P.out2);
      put(33 + sx, 55 + sy, P.g4); put(34 + sx, 54 + sy, P.g5);
      put(17 + sx, 47 + sy, P.sh0);
    }
    if (stage >= 2) {
      crack([[30, 44], [32, 47], [32, 50], [33, 52]], sx, sy);
      crack([[12, 48], [14, 51], [14, 54], [16, 56]], sx, sy);
      line(31 + sx, 46 + sy, 31 + sx, 47 + sy, P.out);
      put(18 + sx, 44 + sy, P.sh6); put(19 + sx, 45 + sy, P.out2);
    }
    if (stage >= 3) {
      crack([[18, 58], [19, 60], [21, 61]], sx, sy);
      put(36 + sx, 44 + sy, P.out); put(35 + sx, 45 + sy, P.out2);
    }

    /* shield glint sweep */
    if (s.strike > 0.3 || frac((t + 1.1) / 5.2) > 0.975) {
      put(8 + sx, 35 + sy, P.w0); put(9 + sx, 34 + sy, P.g0);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Damage overlays attached per part (local offsets)
   * ------------------------------------------------------------------ */
  function drawDamage(s, stage, form, t) {
    var bx = s.bx, by = s.by, hx = s.hx, hy = s.hy;

    if (stage >= 1) {
      /* fine scratches */
      scratch([[43, 7], [44, 8], [45, 8], [46, 9]], hx, hy, P.g0, P.g5);
      put(54 + hx, 10 + hy, P.g5); put(55 + hx, 11 + hy, P.g4);
      put(56 + hx, 20 + hy, P.g1); put(57 + hx, 21 + hy, P.g5);
      scratch([[33, 30], [34, 31], [36, 32], [37, 33]], bx, by, P.b0, P.b7);
      put(55 + bx, 29 + by, P.b0); put(56 + bx, 30 + by, P.b0); put(58 + bx, 32 + by, P.b7);
      put(50 + bx, 44 + by, P.b2); put(51 + bx, 45 + by, P.b2); put(53 + bx, 46 + by, P.b8);
      put(22 + bx, 27 + by, P.b1); put(24 + bx, 28 + by, P.b0); put(26 + bx, 29 + by, P.b7);
      if (stage < 3) {
        put(58 + bx, 24 + by, P.b0); put(60 + bx, 25 + by, P.b0); put(62 + bx, 26 + by, P.b1);
        put(63 + bx, 27 + by, P.b7);
      }
      put(49, 58, P.b1); put(50, 59, P.b0); put(52, 60, P.b1); put(53, 61, P.b2); put(54, 62, P.b7);
      put(57, 76, P.b2); put(59, 77, P.b1); put(60, 77, P.b8);
      put(33, 61, P.b0); put(34, 62, P.b7);
    }

    if (stage >= 2) {
      /* short 1px cracks following the plates */
      crack([[55, 13], [56, 15], [55, 17], [57, 19], [56, 21]], hx, hy);
      put(57 + hx, 16 + hy, P.out2);
      crack([[53, 34], [55, 33], [57, 34], [58, 36]], bx, by);
      line(57 + bx, 34 + by, 58 + bx, 32 + by, P.out);
      crack([[40, 41], [38, 42], [37, 44]], bx, by);
      if (stage < 3) {
        crack([[61, 27], [62, 29], [64, 30], [65, 32], [64, 34]], bx, by);
        put(61 + bx, 31 + by, P.out2);
      }
      crack([[27, 23], [26, 25], [27, 27], [26, 29]], bx, by);
      crack([[50, 57], [51, 59], [50, 61], [52, 62]], 0, 0);
      put(52, 60, P.out2);
      crack([[34, 68], [35, 70], [34, 72]], 0, 0);
      put(31, 74, P.out2); put(32, 75, P.out);
      /* nicked gold trim */
      put(30 + hx, 21 + hy, P.g5); put(31 + hx, 21 + hy, P.g6);
      put(64 + bx, 38 + by, P.b7); put(65 + bx, 39 + by, P.out2);
    }

    if (stage >= 3) {
      crack([[50, 68], [52, 70], [51, 72], [52, 73]], 0, 0);
      put(59 + bx, 45 + by, P.out2);
      /* unstable reactor leak */
      var tk = Math.floor(t * 12);
      if (hash(tk * 5 + 3) > 0.45) {
        put(53 + bx, 38 + by, P.c3); put(54 + bx, 39 + by, P.c4);
      }
      if (hash(tk * 9 + 11) > 0.7) {
        put(38 + bx, 40 + by, P.c3);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Stage 3 unstable sparks (tiny, deterministic)
   * ------------------------------------------------------------------ */
  function drawSparks(s, stage, form, t) {
    if (stage < 3) return;
    var bx = s.bx, by = s.by;
    var tk = Math.floor(t * 12);
    var r = hash(tk * 17 + 3);
    if (r > 0.30) {
      var ang = hash(tk * 7 + 5) * TAU;
      var dist = 4 + hash(tk * 11 + 2) * 6.5;
      var px = Math.round(61 + bx + Math.cos(ang) * dist);
      var py = Math.round(29 + by + Math.sin(ang) * dist * 0.78);
      put(px, py, P.z0); put(px + 1, py, P.z1); put(px, py + 1, P.z2);
      if (r > 0.72) {
        put(px - 1, py, P.z2); put(px, py - 1, P.z1); put(px + 1, py + 1, P.z3);
      }
    }
    /* wire-end crackle */
    var r2 = hash(tk * 13 + 29);
    if (r2 > 0.60) {
      put(70 + bx, 40 + by, P.w0); put(71 + bx, 39 + by, P.z1); put(72 + bx, 41 + by, P.z2);
      if (r2 > 0.84) put(69 + bx, 39 + by, P.z1);
    }
    /* reactor micro arc */
    var r3 = hash(tk * 19 + 43);
    if (r3 > 0.68) {
      var axx = 46 + bx + (hash(tk * 3 + 1) > 0.5 ? 8 : -8);
      var ayy = 36 + by + Math.round(hash(tk * 5 + 4) * 7 - 3.5);
      put(axx, ayy, P.w0); put(axx + 1, ayy, P.c2);
      if (r3 > 0.88) put(axx, ayy - 1, P.z1);
    }
    /* shield gem flicker */
    if (hash(tk * 23 + 7) > 0.86) {
      var sx = s.sx, sy = s.sy;
      put(31 + sx, 43 + sy, P.w0); put(32 + sx, 42 + sy, P.c2);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Flush buffer to the context as horizontal runs of pixels
   * ------------------------------------------------------------------ */
  function flush(ctx) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    var x, y, row, c, x1, len;
    for (y = 0; y < H; y++) {
      row = y * W; x = 0;
      while (x < W) {
        c = buf[row + x];
        if (!c) { x++; continue; }
        x1 = x + 1;
        while (x1 < W && buf[row + x1] === c) x1++;
        len = x1 - x;
        ctx.fillStyle = PAL[c];
        ctx.fillRect(x, y, len, 1);
        x = x1;
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Public API
   * ------------------------------------------------------------------ */
  var anchors = {
    core: { x: 46, y: 36 },
    head: { x: 47, y: 16 },
    shield: { x: 21, y: 46 },
    weapon: { x: 72, y: 22 },
    leftShoulder: { x: 28, y: 29 },
    rightShoulder: { x: 61, y: 29 }
  };

  function paint(ctx, pose, t, stage, form, anchorArg) {
    pose = (pose === 'attack' || pose === 'hit') ? pose : 'idle';
    t = num(t, 0);
    stage = clamp(Math.floor(num(stage, 0)), 0, 3);
    form = clamp(Math.floor(num(form, 1)), 1, 3);
    buf.fill(0);

    var s = poseState(pose, t, stage, form);

    if (!s.front) drawAxe(s, stage, form, t);
    drawLegs(stage);
    drawFauld(s, stage);
    drawTorso(s, stage, form, t);
    drawArms(s, stage, form, t);
    drawLeftPauldron(s, stage);
    if (stage < 3) drawRightPauldron(s, stage);
    else drawShoulderSocket(s, stage, form, t);
    drawHead(s, stage, form, t);
    if (s.front) drawAxe(s, stage, form, t);
    drawGauntlet(s, form);
    drawShield(s, stage, form, t);
    drawDamage(s, stage, form, t);
    drawSparks(s, stage, form, t);
    flush(ctx);
    return true;
  }

  root.WardenSprite = {
    width: W,
    height: H,
    anchors: anchors,
    paint: paint
  };
})();
