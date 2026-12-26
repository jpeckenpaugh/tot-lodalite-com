/* Tower of Tides — DefeatFX
   Classic script. Exposes window.DefeatFX.

   DefeatFX.draw(ctx, frame, x, y, kind, p)
     frame: { canvas, anchors, stage } from SpriteRig.frame(...)
     x, y: feet centre in world pixels
     kind: one of DefeatFX.names
     p: progress 0..1

   Every style is deterministic and paints only opaque pixel-art blocks using
   colours sampled from the supplied frame. Nothing is drawn at p >= 1, and
   every style draws the untouched frame at p <= 0. No whole-sprite alpha
   fades are used. DefeatFX never mutates the frame or its canvas. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  var TAU = Math.PI * 2;
  var NAMES = ['slice', 'pixel', 'shatter', 'collapse', 'ash', 'liquid', 'spectral', 'mechanical'];
  var BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function hash2(x, y, seed) {
    var n = Math.imul(x | 0, 0x27d4eb2d) ^
      Math.imul(y | 0, 0x165667b1) ^
      Math.imul(seed | 0, 0x9e3779b1);
    n = Math.imul(n ^ (n >>> 15), 0x85ebca6b);
    n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
    n = (n ^ (n >>> 16)) >>> 0;
    return n / 4294967296;
  }

  function hexByte(v) {
    v = v < 0 ? 0 : (v > 255 ? 255 : v | 0);
    return v < 16 ? '0' + v.toString(16) : v.toString(16);
  }
  function hexColor(r, g, b) {
    return '#' + hexByte(r) + hexByte(g) + hexByte(b);
  }

  function anchorPoint(v) {
    if (!v) return null;
    if (Array.isArray(v) && v.length >= 2) {
      var ax = Number(v[0]), ay = Number(v[1]);
      if (isFinite(ax) && isFinite(ay)) return { x: ax, y: ay };
      return null;
    }
    if (typeof v === 'object') {
      var px = Number(v.x), py = Number(v.y);
      if (isFinite(px) && isFinite(py)) return { x: px, y: py };
    }
    return null;
  }

  function readAnchors(frame, w, h) {
    var a = (frame && frame.anchors) || {};
    var foot = anchorPoint(a.feet) || anchorPoint(a.foot) || anchorPoint(a.baseline);
    if (!foot) foot = { x: w / 2, y: h };
    var core = anchorPoint(a.core);
    if (!core) core = { x: w / 2, y: h * 0.44 };
    var shield = anchorPoint(a.shield);
    if (!shield) shield = { x: w * 0.78, y: h * 0.48 };
    return {
      foot: { x: clamp(foot.x, 0, w), y: clamp(foot.y, 0, h) },
      core: { x: clamp(core.x, 0, w), y: clamp(core.y, 0, h) },
      shield: { x: clamp(shield.x, 0, w), y: clamp(shield.y, 0, h) }
    };
  }

  /* Extract the opaque source pixels. Re-reading the source each call keeps
     DefeatFX safe if a rig reuses and repaints the same scratch canvas. */
  function readFrame(frame) {
    var canvas = frame && frame.canvas ? frame.canvas : frame;
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    var w = canvas.width | 0, h = canvas.height | 0;
    if (w <= 0 || h <= 0) return null;
    var c2d;
    try { c2d = canvas.getContext('2d'); } catch (e) { return null; }
    if (!c2d || typeof c2d.getImageData !== 'function') return null;
    var data;
    try { data = c2d.getImageData(0, 0, w, h).data; } catch (e) { return null; }
    if (!data || data.length < w * h * 4) return null;

    var pixels = [];
    var metas = {};
    var list = [];
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var i = (y * w + x) * 4;
        if (data[i + 3] < 128) continue;
        var r = data[i] | 0, g = data[i + 1] | 0, b = data[i + 2] | 0;
        var key = (r << 16) | (g << 8) | b;
        var meta = metas[key];
        if (!meta) {
          meta = {
            color: hexColor(r, g, b),
            lum: r * 0.299 + g * 0.587 + b * 0.114,
            warm: r - b,
            count: 0
          };
          metas[key] = meta;
          list.push(meta);
        }
        meta.count++;
        pixels.push({ x: x, y: y, c: meta.color });
      }
    }
    if (!pixels.length) return null;

    /* Every effect colour is selected from the frame's own opaque palette,
       so particles and sparks remain real pixel-art colours, not haze. */
    var ranked = list.slice().sort(function (p, q) {
      if (q.lum !== p.lum) return q.lum - p.lum;
      if (q.count !== p.count) return q.count - p.count;
      return p.color < q.color ? -1 : (p.color > q.color ? 1 : 0);
    });
    var warmest = list.slice().sort(function (p, q) {
      if (q.warm !== p.warm) return q.warm - p.warm;
      if (q.lum !== p.lum) return q.lum - p.lum;
      return q.count - p.count;
    });
    var fx = [];
    function addColor(c) { if (c && fx.indexOf(c) < 0) fx.push(c); }
    if (ranked[0]) addColor(ranked[0].color);
    if (warmest[0]) addColor(warmest[0].color);
    if (ranked[1]) addColor(ranked[1].color);
    if (ranked[2]) addColor(ranked[2].color);
    if (!fx.length) return null;

    return { w: w, h: h, pixels: pixels, fx: fx, palette: ranked.length };
  }

  /* Crisp integer-pixel painter. All blocks are opaque and 1px (or 2px sparks)
     with colours already drawn from the frame palette. */
  function Painter(ctx) {
    this.ctx = ctx;
    this.last = null;
  }
  Painter.prototype.put = function (x, y, color) {
    x = Math.round(x);
    y = Math.round(y);
    if (this.last !== color) {
      this.ctx.fillStyle = color;
      this.last = color;
    }
    this.ctx.fillRect(x, y, 1, 1);
  };

  function drawIntact(ctx, px, origin) {
    var P = new Painter(ctx);
    for (var i = 0; i < px.pixels.length; i++) {
      var pix = px.pixels[i];
      P.put(origin.x + pix.x, origin.y + pix.y, pix.c);
    }
  }

  /* ------------------------------------------------------------------ *
   *  1. slice — flash/recoil, then alternating 2-4px strips shear apart
   * ------------------------------------------------------------------ */
  function drawSlice(ctx, px, anc, origin, p) {
    var w = px.w, h = px.h, P = new Painter(ctx);
    var FLASH_END = 0.14;

    if (p <= FLASH_END) {
      var rp = clamp(p / FLASH_END, 0, 1);
      var env = Math.sin(Math.PI * rp);              /* zero at both ends */
      var recoilX = -2.7 * env;
      var recoilY = -0.9 * env;
      var flash = Math.sin(Math.PI * clamp(rp / 0.78, 0, 1));
      var bright = px.fx[0];
      for (var i = 0; i < px.pixels.length; i++) {
        var pix = px.pixels[i];
        var col = pix.c;
        if (flash > 0.01 && hash2(pix.x, pix.y, 21) < flash * 0.9) col = bright;
        P.put(origin.x + pix.x + recoilX, origin.y + pix.y + recoilY, col);
      }
      return;
    }

    /* Deterministic 2-4px horizontal bands. */
    var stripOf = new Int16Array(h);
    var y = 0, s = 0;
    while (y < h) {
      var rem = h - y;
      var sh;
      if (rem <= 4) {
        sh = rem;
      } else {
        sh = 2 + Math.floor(hash2(s, 11, 17) * 3);
        if (rem - sh === 1) sh = sh === 2 ? 3 : sh - 1;
      }
      if (sh < 2) sh = 2;
      if (sh > 4) sh = 4;
      if (sh > rem) sh = rem;
      for (var yy = y; yy < y + sh; yy++) stripOf[yy] = s;
      y += sh;
      s++;
    }

    for (var j = 0; j < px.pixels.length; j++) {
      var q0 = px.pixels[j];
      var strip = stripOf[q0.y];
      var delay = hash2(strip, 7, 23) * 0.08;
      var q = (p - FLASH_END - delay) / (1 - FLASH_END - delay);
      if (q <= 0) {
        P.put(origin.x + q0.x, origin.y + q0.y, q0.c);
        continue;
      }
      if (q >= 1) continue;

      var dir = (strip & 1) ? 1 : -1;
      var travel = (w * 1.04 + 14) * (0.84 + 0.34 * hash2(strip, 3, 29)) *
        Math.pow(q, 1.85);
      var dx = dir * travel;

      /* Progressive ordered erosion: the trailing end of each strip peels
         first in an ordered sweep, with deterministic pixel grain. */
      var u = q0.x / Math.max(1, w - 1);
      var order = dir > 0 ? u : (1 - u);
      var key = 0.66 * order + 0.34 * hash2(q0.x, q0.y, 31) + 0.001;
      if (key <= q * 1.09) continue;

      P.put(origin.x + q0.x + dx, origin.y + q0.y, q0.c);
    }
  }

  /* ------------------------------------------------------------------ *
   *  2. pixel — every source pixel bursts into a separate flying speck
   * ------------------------------------------------------------------ */
  function drawPixel(ctx, px, anc, origin, p) {
    var w = px.w, h = px.h, P = new Painter(ctx);
    var cx = anc.core.x, cy = anc.core.y;
    var span = Math.max(w, h) * 0.5;
    var burst = w * 0.48 + 14;

    for (var i = 0; i < px.pixels.length; i++) {
      var pix = px.pixels[i];
      var n1 = hash2(pix.x, pix.y, 41);
      var dxc = pix.x + 0.5 - cx, dyc = pix.y + 0.5 - cy;
      var rad = Math.min(1, Math.sqrt(dxc * dxc + dyc * dyc) / span);
      var delay = clamp(0.025 + 0.20 * n1 + 0.08 * rad, 0, 0.34);
      var q = (p - delay) / (1 - delay);
      if (q <= 0) {
        P.put(origin.x + pix.x, origin.y + pix.y, pix.c);
        continue;
      }
      if (q >= 1) continue;
      var life = 0.80 + 0.18 * hash2(pix.x, pix.y, 43);
      if (q >= life) continue;

      var ang;
      if (rad > 0.08) ang = Math.atan2(dyc, dxc) + (hash2(pix.x, pix.y, 47) - 0.5) * 1.15;
      else ang = hash2(pix.x, pix.y, 47) * TAU;
      var speed = burst * (0.30 + 0.95 * hash2(pix.x, pix.y, 49));
      var vx = Math.cos(ang) * speed;
      var vy = Math.sin(ang) * speed * 0.86 - h * 0.12;
      var travel = q * (0.42 + 0.58 * q); /* accelerating scatter */
      var X = origin.x + pix.x + vx * travel;
      var Y = origin.y + pix.y + vy * travel + (h * 0.44 + 8) * q * q;
      P.put(X, Y, pix.c);
    }
  }

  /* ------------------------------------------------------------------ *
   *  3. shatter — rotating rectangular tiles burst away from the core
   * ------------------------------------------------------------------ */
  function drawShatter(ctx, px, anc, origin, p) {
    var w = px.w, h = px.h, P = new Painter(ctx);
    var tw = Math.max(4, Math.round(w / 8));
    var th = Math.max(4, Math.round(h / 8));
    var core = anc.core;
    var diag = Math.max(w, h) * 0.65;

    for (var i = 0; i < px.pixels.length; i++) {
      var pix = px.pixels[i];
      var tx = Math.floor(pix.x / tw), ty = Math.floor(pix.y / th);
      var pcx = tx * tw + Math.floor(tw / 2);
      var pcy = ty * th + Math.floor(th / 2);
      var dxc = pcx - core.x, dyc = pcy - core.y;
      var dist = Math.min(1, Math.sqrt(dxc * dxc + dyc * dyc) / diag);
      var delay = 0.025 + 0.20 * dist + hash2(tx, ty, 53) * 0.06;
      var q = (p - delay) / (1 - delay);
      if (q <= 0) {
        P.put(origin.x + pix.x, origin.y + pix.y, pix.c);
        continue;
      }
      if (q >= 1) continue;
      var life = 0.82 + 0.14 * hash2(tx, ty, 60);
      if (q >= life) continue;

      var n1 = hash2(tx, ty, 59);
      var ang;
      if (Math.abs(dxc) + Math.abs(dyc) < 0.001) ang = hash2(tx, ty, 61) * TAU;
      else ang = Math.atan2(dyc, dxc) + (hash2(tx, ty, 61) - 0.5) * 0.95;
      var speed = (w * 0.55 + 12) * (0.45 + 0.65 * n1);
      var vx = Math.cos(ang) * speed;
      var vy = Math.sin(ang) * speed * 0.68 - (h * 0.22 + 8) * n1;
      var travel = q * (0.34 + 0.66 * q);
      var transX = vx * travel;
      var transY = vy * travel + (h * 0.56 + 10) * q * q;

      var spin = (hash2(tx, ty, 62) < 0.5 ? -1 : 1) *
        (1.8 + 2.6 * hash2(tx, ty, 63)) * Math.pow(q, 1.15);
      var co = Math.cos(spin), si = Math.sin(spin);
      var lx = pix.x - pcx, ly = pix.y - pcy;
      var X = pcx + lx * co - ly * si + transX;
      var Y = pcy + lx * si + ly * co + transY;
      P.put(origin.x + X, origin.y + Y, pix.c);
    }
  }

  /* ------------------------------------------------------------------ *
   *  4. collapse — support gives way; vertical chunks drop under gravity
   * ------------------------------------------------------------------ */
  function drawCollapse(ctx, px, anc, origin, p) {
    var w = px.w, h = px.h, P = new Painter(ctx);
    var colW = w > 64 ? 6 : 4;
    var cols = Math.ceil(w / colW);
    var bound1 = new Float32Array(cols);
    var bound2 = new Float32Array(cols);
    var c;
    for (c = 0; c < cols; c++) {
      var r1 = hash2(c, 17, 67), r2 = hash2(c, 19, 68);
      var a = h * (0.24 + r1 * 0.16);
      var b = a + h * (0.28 + r2 * 0.16);
      if (b > h - 3) b = h - 3;
      bound1[c] = a;
      bound2[c] = b;
    }

    var grav = h * 1.10 + 18;
    for (var i = 0; i < px.pixels.length; i++) {
      var pix = px.pixels[i];
      var col = Math.floor(pix.x / colW);
      if (col < 0) col = 0;
      if (col >= cols) col = cols - 1;
      var seg = pix.y < bound1[col] ? 0 : (pix.y < bound2[col] ? 1 : 2);
      var ch = hash2(col, seg, 71);
      var delay = (seg === 0 ? 0.020 : (seg === 1 ? 0.075 : 0.125)) + ch * 0.055;
      var q = (p - delay) / (1 - delay);
      if (q <= 0) {
        P.put(origin.x + pix.x, origin.y + pix.y, pix.c);
        continue;
      }
      if (q >= 1) continue;
      var life = 0.86 + 0.10 * hash2(col, seg, 73);
      if (q >= life) continue;

      var v0 = (h * 0.13 + 4) * (0.5 + hash2(col, seg, 74));
      var drop = v0 * q + grav * q * q;
      var drift = (hash2(col, seg, 75) - 0.5) * 3.2 * q;
      var shear = (hash2(col, seg, 77) - 0.5) * 2.4 * q * (pix.y / h - 0.5);
      P.put(origin.x + pix.x + drift + shear, origin.y + pix.y + drop, pix.c);
    }
  }

  /* ------------------------------------------------------------------ *
   *  5. ash — charred from the base up, flakes lift and drift upward
   * ------------------------------------------------------------------ */
  function drawAsh(ctx, px, anc, origin, p) {
    var w = px.w, h = px.h, P = new Painter(ctx);
    for (var i = 0; i < px.pixels.length; i++) {
      var pix = px.pixels[i];
      var ny = (pix.y + 0.5) / h;
      var n1 = hash2(pix.x, pix.y, 81);
      var delay = 0.28 * (1 - ny) + 0.11 * n1;
      var q = (p - delay) / (1 - delay);
      if (q <= 0) {
        P.put(origin.x + pix.x, origin.y + pix.y, pix.c);
        continue;
      }
      if (q >= 1) continue;
      var life = 0.72 + 0.20 * hash2(pix.x, pix.y, 82);
      if (q >= life) continue;

      var u = q / life;
      var n2 = hash2(pix.x, pix.y, 83);
      var rise = ((0.30 + 0.55 * n2) * h + 10) * Math.pow(u, 1.15);
      var phase = n1 * TAU;
      var sway = Math.sin(phase + u * 6.0) * (1.5 + 3.5 * n2) * u;
      var drift = (hash2(pix.x, pix.y, 84) - 0.38) * w * 0.18 * u;
      var flutter = Math.sin(u * 8.0 + phase) * 0.8 * u;
      P.put(origin.x + pix.x + sway + drift, origin.y + pix.y - rise + flutter, pix.c);
    }
  }

  /* ------------------------------------------------------------------ *
   *  6. liquid — splash droplets, melting puddle and expanding ripples.
   *     Large frames (the Tidekeeper) get an extra-dramatic arc and rings.
   * ------------------------------------------------------------------ */
  function drawLiquid(ctx, px, anc, origin, p, wx, wy) {
    var w = px.w, h = px.h, P = new Painter(ctx);
    var area = w * h;
    var large = w >= 80 && h >= 80;
    var extra = large ? (area >= 8000 ? 1.45 : 1.25) : 1;
    var cols = px.fx;
    var cA = cols[0], cB = cols[1 % cols.length], cC = cols[2 % cols.length];

    /* Expanding dotted pixel ripples on the ground line. */
    var ringCount = large ? 3 : 2;
    for (var r = 0; r < ringCount; r++) {
      var start = 0.10 + r * 0.11;
      var end = 0.80 + r * 0.035;
      if (p <= start || p >= end) continue;
      var rq = (p - start) / (end - start);
      var ease = 1 - (1 - rq) * (1 - rq);
      var maxRx = w * (0.40 + r * 0.10) * extra;
      var rx = 3 + maxRx * ease;
      var ry = Math.max(1, rx * 0.26);
      var steps = Math.max(8, Math.ceil(rx));
      var col = r === 0 ? cA : (r === 1 ? cB : cC);
      for (var k = 0; k < steps; k++) {
        if (k % 4 === (r & 1)) continue;
        if (hash2(k, r, 301) < 0.22) continue;
        var ang = (k / steps) * TAU;
        P.put(wx + Math.cos(ang) * rx, wy - 1 + Math.sin(ang) * ry, col);
      }
    }

    var dropBaseX = origin.x + w * 0.5;
    var puddleRx = w * 0.43 * (large ? 1.22 : 1.0);
    for (var i = 0; i < px.pixels.length; i++) {
      var pix = px.pixels[i];
      var ny = (pix.y + 0.5) / h;
      var n1 = hash2(pix.x, pix.y, 101);
      var n2 = hash2(pix.x, pix.y, 102);
      var sxNorm = clamp((pix.x + 0.5 - w * 0.5) / (w * 0.5), -1.2, 1.2);
      var splashProb = 0.22 + 0.56 * (1 - ny);
      var startX = origin.x + pix.x;
      var startY = origin.y + pix.y;

      if (n1 < splashProb) {
        /* Splash droplet: arcs up and out, lands just past the ground line. */
        var dDelay = 0.035 + 0.16 * ny + 0.09 * hash2(pix.x, pix.y, 103);
        var dq = (p - dDelay) / (1 - dDelay);
        if (dq <= 0) {
          P.put(startX, startY, pix.c);
          continue;
        }
        if (dq >= 1) continue;
        var dLife = 0.78 + 0.17 * n2;
        if (dq >= dLife) continue;
        var u = dq / dLife;
        var landY = wy + 1 + hash2(pix.x, pix.y, 105) * (4 + 3 * extra);
        var apex = (0.30 + 0.48 * hash2(pix.x, pix.y, 106)) * h * extra * 0.85;
        var vx = (sxNorm * 0.42 + (hash2(pix.x, pix.y, 107) - 0.5) * 0.9) *
          w * (large ? 0.60 : 0.55) * Math.sqrt(extra);
        var X = startX + vx * u;
        var Y = startY + (landY - startY) * u * u - apex * 4 * u * (1 - u);
        P.put(X, Y, pix.c);
      } else {
        /* Puddle pixel: melts down, spreads along the ground, then breaks up. */
        var pDelay = 0.035 + 0.18 * ny + 0.08 * hash2(pix.x, pix.y, 111);
        var q = (p - pDelay) / (1 - pDelay);
        if (q <= 0) {
          P.put(startX, startY, pix.c);
          continue;
        }
        if (q >= 1) continue;
        var pLife = 0.72 + 0.21 * hash2(pix.x, pix.y, 112);
        if (q >= pLife) continue;
        var uu = q / pLife;
        var txNorm = clamp(sxNorm + (hash2(pix.x, pix.y, 113) - 0.5) * 0.35, -1.2, 1.2);
        var targetX = dropBaseX + txNorm * puddleRx;
        var targetY = wy - 1 - hash2(pix.x, pix.y, 114) * Math.max(2, 4 * extra) +
          Math.sin(pix.x * 0.35 + uu * 7 + n1 * TAU) * 1.5;
        var e = 1 - Math.pow(1 - uu, 2.2);
        var wob = Math.sin(uu * 9 + ny * 4 + n1 * TAU) * 2.5 * Math.sin(Math.PI * uu);
        var PX = startX * (1 - e) + targetX * e + wob;
        var PY = startY * (1 - e) + targetY * e;
        P.put(PX, PY, pix.c);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  7. spectral — ordered Bayer dither erosion into drifting spiral motes
   * ------------------------------------------------------------------ */
  function drawSpectral(ctx, px, anc, origin, p) {
    var w = px.w, h = px.h, P = new Painter(ctx);
    var core = anc.core;
    var halfW = w * 0.5, halfH = h * 0.5;
    for (var i = 0; i < px.pixels.length; i++) {
      var pix = px.pixels[i];
      var b = (BAYER4[(pix.y & 3) * 4 + (pix.x & 3)] + 0.5) / 16;
      var nx = (pix.x - core.x) / halfW, ny = (pix.y - core.y) / halfH;
      var rad = clamp(Math.sqrt(nx * nx + ny * ny) / 1.2, 0, 1);
      var delay = 0.035 + 0.44 * (0.74 * b + 0.26 * rad) +
        0.03 * hash2(pix.x, pix.y, 201);
      var q = (p - delay) / (1 - delay);
      if (q <= 0) {
        P.put(origin.x + pix.x, origin.y + pix.y, pix.c);
        continue;
      }
      if (q >= 1) continue;
      var life = 0.70 + 0.24 * hash2(pix.x, pix.y, 203);
      if (q >= life) continue;

      var u = q / life;
      var n1 = hash2(pix.x, pix.y, 204), n2 = hash2(pix.x, pix.y, 205);
      var phase = n1 * TAU;
      var lift = ((0.22 + 0.55 * n2) * h + 8) * Math.pow(u, 1.2);
      var swirl = Math.cos(phase + u * 5.0) * (1.2 + 3.8 * n2) * u;
      var drift = (hash2(pix.x, pix.y, 206) - 0.5) * w * 0.20 * u;
      var bob = Math.sin(phase + u * 7.0) * (1.0 + 1.8 * n1) * u;
      P.put(origin.x + pix.x + swirl + drift, origin.y + pix.y - lift + bob, pix.c);
    }
  }

  /* ------------------------------------------------------------------ *
   *  8. mechanical — multi-stage destruction:
   *     shield breaks away -> armour plates peel off -> core blows out
   *     -> remaining spine strips disassemble, with palette-coloured sparks.
   * ------------------------------------------------------------------ */
  function drawMechanical(ctx, px, anc, origin, p) {
    var w = px.w, h = px.h, P = new Painter(ctx);
    var core = anc.core, shield = anc.shield;
    var pixels = px.pixels;
    var i, pix;

    var rx = Math.max(4, w * 0.105);
    var ry = Math.max(5, h * 0.125);
    var spineHalf = Math.max(2, w * 0.065);
    var bandH = Math.max(4, Math.round(h / 8));
    var bands = Math.max(1, Math.ceil(h / bandH));
    var shHalfW = Math.max(5, Math.round(w * 0.15));
    var shHalfH = Math.max(7, Math.round(h * 0.18));

    /* If the shield anchor sits over transparent pixels, fall back to a
       right-flank chunk so mechanical destruction still reads on any rig. */
    var hasShield = false;
    for (i = 0; i < pixels.length; i++) {
      pix = pixels[i];
      if (Math.abs(pix.x + 0.5 - shield.x) <= shHalfW &&
          Math.abs(pix.y + 0.5 - shield.y) <= shHalfH) {
        hasShield = true;
        break;
      }
    }
    var altShieldX = core.x + w * 0.12;

    var pieces = {};
    var groups = new Array(pixels.length);
    for (i = 0; i < pixels.length; i++) {
      pix = pixels[i];
      var dx = pix.x + 0.5 - core.x, dy = pix.y + 0.5 - core.y;
      var dn = Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
      var id, type, extra = 0;

      var inShield = hasShield
        ? (Math.abs(pix.x + 0.5 - shield.x) <= shHalfW &&
           Math.abs(pix.y + 0.5 - shield.y) <= shHalfH)
        : (pix.x >= altShieldX && dn > 1.0);

      if (inShield) {
        id = 'shield'; type = 0;
      } else if (dn <= 1.0) {
        id = 'core'; type = 1;
      } else if (Math.abs(pix.x - core.x) <= spineHalf) {
        var band = clamp(Math.floor(pix.y / bandH), 0, bands - 1);
        id = 'strip' + band; type = 2; extra = band;
      } else {
        var ang = Math.atan2(dy, dx);
        if (ang < 0) ang += TAU;
        var sec = Math.min(5, Math.floor(ang / (TAU / 6)));
        var ring = dn <= 1.85 ? 0 : 1;
        id = 'plate' + ring + '_' + sec; type = 3; extra = ring * 10 + sec;
      }

      groups[i] = id;
      var pc = pieces[id];
      if (!pc) {
        pc = pieces[id] = {
          id: id, type: type, extra: extra,
          n: 0, sx: 0, sy: 0,
          minx: w, miny: h, maxx: 0, maxy: 0
        };
      }
      pc.n++;
      pc.sx += pix.x + 0.5;
      pc.sy += pix.y + 0.5;
      if (pix.x < pc.minx) pc.minx = pix.x;
      if (pix.y < pc.miny) pc.miny = pix.y;
      if (pix.x > pc.maxx) pc.maxx = pix.x;
      if (pix.y > pc.maxy) pc.maxy = pix.y;
    }

    function radialDir(pc) {
      var ddx = pc.cx - core.x, ddy = pc.cy - core.y;
      var d = Math.sqrt(ddx * ddx + ddy * ddy);
      if (d < 0.001) {
        var hx = hash2(pc.n, pc.extra, 403) - 0.5;
        var hy = -0.25 - hash2(pc.n, pc.extra, 405);
        var hl = Math.sqrt(hx * hx + hy * hy) || 1;
        return { x: hx / hl, y: hy / hl };
      }
      return { x: ddx / d, y: ddy / d };
    }

    var idx = 0, pid;
    for (pid in pieces) {
      var piece = pieces[pid];
      piece.cx = piece.sx / piece.n;
      piece.cy = piece.sy / piece.n;
      piece.pivotX = Math.round(piece.cx);
      piece.pivotY = Math.round(piece.cy);
      var rnd = hash2(idx, piece.n, 401);
      var dir = radialDir(piece);

      if (piece.type === 0) {
        /* Shield: knocked off almost immediately, spinning away. */
        piece.delay = 0.035 + rnd * 0.012;
        var side = shield.x >= core.x ? 1 : -1;
        piece.vx = (dir.x * 0.72 + side * 0.24) * w * 0.72;
        piece.vy = -(0.24 + 0.20 * rnd) * h;
        piece.grav = h * 1.45 + 22;
        piece.spin = side * (2.0 + 1.9 * rnd);
        piece.life = 0.89 + 0.06 * rnd;
      } else if (piece.type === 3) {
        /* Armour plates peel off in two staggered rings. */
        var ringId = piece.extra >= 10 ? 1 : 0;
        var secId = piece.extra % 10;
        piece.delay = (ringId === 0
          ? 0.095 + secId * 0.032
          : 0.180 + secId * 0.038) + rnd * 0.025;
        piece.vx = dir.x * w * (0.45 + 0.45 * rnd);
        piece.vy = dir.y * h * 0.18 - (0.15 + 0.35 * rnd) * h;
        piece.grav = h * (1.25 + 0.35 * rnd) + 18;
        piece.spin = (rnd < 0.5 ? -1 : 1) * (2.2 + 2.4 * hash2(idx, piece.n, 407));
        piece.life = 0.86 + 0.09 * rnd;
      } else if (piece.type === 2) {
        /* Spine strips: last to go, sliding apart and dropping. */
        var bandId = piece.extra;
        piece.delay = 0.54 + (bandId / Math.max(1, bands - 1)) * 0.11 + rnd * 0.02;
        piece.vx = (bandId & 1 ? 1 : -1) * w * (0.38 + 0.25 * rnd);
        piece.vy = -h * 0.06 + (rnd - 0.5) * h * 0.10;
        piece.grav = h * 1.55 + 20;
        piece.spin = (rnd - 0.5) * 0.8;
        piece.life = 0.87 + 0.07 * rnd;
      } else {
        /* Core stays intact until its timed blow-out. */
        piece.delay = 0.46;
        piece.life = 0.90;
      }
      idx++;
    }

    for (i = 0; i < pixels.length; i++) {
      pix = pixels[i];
      var g = pieces[groups[i]];
      var q = (p - g.delay) / (1 - g.delay);
      if (q <= 0) {
        P.put(origin.x + pix.x, origin.y + pix.y, pix.c);
        continue;
      }
      if (q >= 1) continue;

      if (g.type === 1) {
        /* Core blows outward radially in every direction. */
        var thresh = 0.84 + 0.11 * hash2(pix.x, pix.y, 431);
        if (q >= thresh) continue;
        var cdx = pix.x + 0.5 - core.x, cdy = pix.y + 0.5 - core.y;
        var ex = cdx / rx, ey = cdy / ry;
        var el = Math.sqrt(ex * ex + ey * ey);
        if (el < 0.001) {
          var ha = hash2(pix.x, pix.y, 433) * TAU;
          ex = Math.cos(ha); ey = Math.sin(ha); el = 1;
        }
        var ddx = ex / el, ddy = ey / el;
        var hv = hash2(pix.x, pix.y, 437);
        var reach = (w * 0.62 + 20) * (0.45 + 0.85 * hv) * Math.pow(q, 0.78);
        var arc = Math.sin(Math.PI * Math.min(1, q * 1.25));
        var coreX = origin.x + pix.x + ddx * reach +
          Math.sin(hv * TAU + q * 6) * 2.5 * q;
        var coreY = origin.y + pix.y + ddy * reach -
          (h * 0.24 + 6) * arc + h * 0.24 * q * q;
        P.put(coreX, coreY, pix.c);
        continue;
      }

      if (q >= g.life) continue;
      var transX = g.vx * q;
      var transY = g.vy * q + g.grav * q * q * 0.58;
      var rot = g.spin * Math.pow(q, 1.2);
      var co = Math.cos(rot), si = Math.sin(rot);
      var lx = pix.x - g.pivotX, ly = pix.y - g.pivotY;
      var X = g.pivotX + lx * co - ly * si + transX;
      var Y = g.pivotY + lx * si + ly * co + transY;
      P.put(origin.x + X, origin.y + Y, pix.c);
    }

    /* Core bloom + expanding shock ring (single burst, never a strobe). */
    var BLAST_START = 0.46, BLAST_DUR = 0.20;
    if (p > BLAST_START && p < BLAST_START + BLAST_DUR) {
      var bq = (p - BLAST_START) / BLAST_DUR;
      var ccx = origin.x + core.x, ccy = origin.y + core.y;
      var c0 = px.fx[0], c1 = px.fx[1] || c0;
      var rr = 3 + bq * (w * 0.32 + 10);
      var ringSteps = Math.max(6, Math.round(rr * 1.35));
      for (var s = 0; s < ringSteps; s++) {
        if (bq > 0.45 && (s & 1)) continue;
        var ra = (s / ringSteps) * TAU + bq * 0.6;
        P.put(ccx + Math.cos(ra) * rr, ccy + Math.sin(ra) * rr * 0.86, (s & 1) ? c0 : c1);
      }
      if (bq < 0.38) {
        var br = Math.round(2 + (1 - bq / 0.38) * w * 0.055);
        for (var by = -br; by <= br; by++) {
          var half = br - Math.abs(by);
          for (var bx = -half; bx <= half; bx++) {
            P.put(ccx + bx, ccy + by, Math.abs(bx) + Math.abs(by) < 2 ? c1 : c0);
          }
        }
      }
    }

    /* Deterministic sparks emitted by every mechanical stage. */
    var fxCols = px.fx;
    var sparks = [];
    function spark(birth, sx, sy, ang, speed, grav, life, colIdx, size, lift) {
      var lifeClamped = Math.min(life, 0.985 - birth);
      if (lifeClamped <= 0.02) return;
      sparks.push({
        b: birth, x: sx, y: sy,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed + (lift || 0),
        g: grav, l: lifeClamped,
        c: fxCols[colIdx % fxCols.length],
        s: size || 1
      });
    }

    /* Shield shower. */
    if (pieces.shield) {
      var shp = pieces.shield;
      for (var s0 = 0; s0 < 9; s0++) {
        var sa = (s0 / 9) * TAU + hash2(s0, 1, 501) * 0.8;
        spark(shp.delay + 0.015, shield.x, shield.y, sa,
          w * (0.32 + 0.30 * hash2(s0, 2, 503)), h * 1.0 + 12,
          0.26 + 0.16 * hash2(s0, 3, 505), s0, (s0 % 3 === 0) ? 2 : 1, -h * 0.05);
      }
    }

    /* Plate separation sparks at each piece centroid. */
    for (pid in pieces) {
      var pp = pieces[pid];
      if (pp.type !== 3) continue;
      var pdir = radialDir(pp);
      var pn = pp.extra + 1;
      for (var s1 = 0; s1 < 2; s1++) {
        var pa = Math.atan2(pdir.y, pdir.x) + (hash2(pn, s1, 511) - 0.5) * 1.8;
        spark(pp.delay + 0.01, pp.cx, pp.cy, pa,
          w * (0.25 + 0.28 * hash2(pn, s1, 513)), h * 1.1 + 14,
          0.24 + 0.16 * hash2(pn, s1, 517), pn + s1, s1 ? 1 : 2, 0);
      }
    }

    /* Core blast: radial spark burst. */
    for (var s2 = 0; s2 < 24; s2++) {
      var ca = (s2 / 24) * TAU + (hash2(s2, 7, 521) - 0.5) * 0.5;
      spark(BLAST_START + 0.012 + hash2(s2, 8, 523) * 0.035,
        core.x, core.y, ca,
        w * (0.50 + 0.55 * hash2(s2, 9, 527)), h * 0.95 + 12,
        0.24 + 0.20 * hash2(s2, 10, 529), s2, (s2 % 4 === 0) ? 2 : 1, -h * 0.08);
    }

    /* Spine strip break sparks. */
    for (pid in pieces) {
      var sp = pieces[pid];
      if (sp.type !== 2) continue;
      var sn = sp.extra + 40;
      var sdir = sp.vx >= 0 ? 1 : -1;
      for (var s3 = 0; s3 < 2; s3++) {
        var sta = (sdir > 0 ? 0 : Math.PI) + (hash2(sn, s3, 531) - 0.5) * 2.2;
        spark(sp.delay + 0.015, sp.cx, sp.cy, sta,
          w * (0.24 + 0.28 * hash2(sn, s3, 533)), h * 1.2 + 16,
          0.24 + 0.14 * hash2(sn, s3, 537), sn + s3, s3 ? 1 : 2, -h * 0.04);
      }
    }

    for (var k = 0; k < sparks.length; k++) {
      var sk = sparks[k];
      if (p <= sk.b || p >= sk.b + sk.l) continue;
      var su = (p - sk.b) / sk.l;
      var SX = origin.x + sk.x + sk.vx * su;
      var SY = origin.y + sk.y + sk.vy * su + sk.g * su * su;
      var size = sk.s;
      if (size > 1) {
        P.put(SX, SY, sk.c);
        P.put(SX + 1, SY, sk.c);
        P.put(SX, SY - 1, sk.c);
        P.put(SX + 1, SY - 1, sk.c);
      } else {
        P.put(SX, SY, sk.c);
      }
    }
  }

  var STYLES = {
    slice: function (ctx, px, anc, origin, p) {
      drawSlice(ctx, px, anc, origin, p);
    },
    pixel: function (ctx, px, anc, origin, p) {
      drawPixel(ctx, px, anc, origin, p);
    },
    shatter: function (ctx, px, anc, origin, p) {
      drawShatter(ctx, px, anc, origin, p);
    },
    collapse: function (ctx, px, anc, origin, p) {
      drawCollapse(ctx, px, anc, origin, p);
    },
    ash: function (ctx, px, anc, origin, p) {
      drawAsh(ctx, px, anc, origin, p);
    },
    liquid: function (ctx, px, anc, origin, p, wx, wy) {
      drawLiquid(ctx, px, anc, origin, p, wx, wy);
    },
    spectral: function (ctx, px, anc, origin, p) {
      drawSpectral(ctx, px, anc, origin, p);
    },
    mechanical: function (ctx, px, anc, origin, p) {
      drawMechanical(ctx, px, anc, origin, p);
    }
  };

  function draw(ctx, frame, x, y, kind, p) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    var prog = Number(p);
    if (!isFinite(prog)) prog = 0;
    if (prog >= 1) return;
    if (prog < 0) prog = 0;

    var px = readFrame(frame);
    if (!px) return;
    var anc = readAnchors(frame, px.w, px.h);
    var wx = Number(x), wy = Number(y);
    if (!isFinite(wx)) wx = 0;
    if (!isFinite(wy)) wy = 0;
    wx = Math.round(wx);
    wy = Math.round(wy);
    var origin = {
      x: Math.round(wx - anc.foot.x),
      y: Math.round(wy - anc.foot.y)
    };

    var saved = false;
    try {
      if (typeof ctx.save === 'function') { ctx.save(); saved = true; }
    } catch (e) { saved = false; }
    try { ctx.imageSmoothingEnabled = false; } catch (e) { /* ignore */ }

    try {
      if (prog <= 0) {
        drawIntact(ctx, px, origin);
        return;
      }
      var key = String(kind == null ? '' : kind).toLowerCase();
      var fn = STYLES[key] || STYLES.pixel;
      fn(ctx, px, anc, origin, prog, wx, wy);
    } finally {
      if (saved) {
        try { ctx.restore(); } catch (e) { /* ignore */ }
      }
    }
  }

  var DefeatFX = {
    names: NAMES.slice(),
    kinds: NAMES.slice(),
    draw: draw
  };

  root.DefeatFX = DefeatFX;
  if (typeof module !== 'undefined' && module.exports) module.exports = DefeatFX;
})();
