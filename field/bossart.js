/* Tower of Tides — BossArt
   Classic script. Exposes window.BossArt.

   BossArt.draw(ctx, id, x, y, pose, t, presentation, form, death)
     feet centre at (x, y); art is clipped to y=4..142 with a margin.
     form: 1 (default), 2 (damaged), 3 (transformed).
     death: null while alive, or progress 0..1 through a 1.7s choreography.
     returns true when this module handled the draw. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);

  var LEFT = 4, TOP = 4, RIGHT = 252, BOTTOM = 142;
  var TAU = Math.PI * 2;

  /* ------------------------------------------------------------------ *
   *  Deterministic helpers (no Math.random / Date)
   * ------------------------------------------------------------------ */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function lerp(a, b, f) { return a + (b - a) * f; }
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
  function h2(a, b) { return ihash(Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)); }
  function h3(a, b, c) { return ihash(Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1440662683)); }

  /* ------------------------------------------------------------------ *
   *  Colour helpers
   * ------------------------------------------------------------------ */
  var rgbCache = {};
  function hexRgb(hex) {
    var c = rgbCache[hex];
    if (c) return c;
    var s = String(hex || '#000000').replace('#', '');
    if (s.length === 3) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    var n = parseInt(s, 16);
    if (!isFinite(n)) n = 0;
    c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    rgbCache[hex] = c;
    return c;
  }
  function rgbCss(r, g, b) {
    function q(v) { v = Math.round(clamp(v, 0, 255)); return v < 10 ? '00' + v : (v < 100 ? '0' + v : '' + v); }
    return '#' + q(r) + q(g) + q(b);
  }
  function mixRgb(a, b, f) {
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  }

  /* ------------------------------------------------------------------ *
   *  Canvas helpers (defensive for lightweight/mock contexts)
   * ------------------------------------------------------------------ */
  function rect(ctx, x, y, w, h, color, alpha) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    var x0 = Math.max(LEFT, x), y0 = Math.max(TOP, y);
    var x1 = Math.min(RIGHT, x + w), y1 = Math.min(BOTTOM, y + h);
    if (x1 <= x0 || y1 <= y0) return;
    ctx.fillStyle = color;
    if (alpha !== undefined && alpha !== null && alpha !== 1) {
      var prev = ctx.globalAlpha;
      ctx.globalAlpha = clamp(alpha, 0, 1);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      if (typeof prev === 'number') ctx.globalAlpha = prev;
    } else {
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }

  function save(ctx) {
    if (ctx && typeof ctx.save === 'function') { try { ctx.save(); return true; } catch (e) {} }
    return false;
  }
  function restore(ctx, didSave) {
    if (didSave && ctx && typeof ctx.restore === 'function') { try { ctx.restore(); } catch (e) {} }
  }
  function setAlpha(ctx, a) {
    if (ctx && typeof ctx.globalAlpha === 'number') ctx.globalAlpha = clamp(a, 0, 1);
  }

  function polyline(ctx, pts, color, lw, alpha) {
    if (!ctx || !pts || pts.length < 2) return;
    if (typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' &&
        typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
      var sv = save(ctx);
      setAlpha(ctx, alpha === undefined ? 1 : alpha);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw || 1;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
      restore(ctx, sv);
      return;
    }
    var s = Math.max(1, Math.round(lw || 1));
    for (var j = 0; j < pts.length - 1; j++) {
      var a = pts[j], b = pts[j + 1];
      var steps = Math.max(1, Math.round(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))));
      for (var k = 0; k <= steps; k++) {
        rect(ctx, lerp(a[0], b[0], k / steps), lerp(a[1], b[1], k / steps), s, s, color, alpha === undefined ? 1 : alpha);
      }
    }
  }

  function fillPoly(ctx, pts, color, alpha) {
    if (!ctx || !pts || pts.length < 3) return;
    if (typeof ctx.beginPath === 'function' && typeof ctx.moveTo === 'function' &&
        typeof ctx.lineTo === 'function' && typeof ctx.closePath === 'function' && typeof ctx.fill === 'function') {
      var sv = save(ctx);
      setAlpha(ctx, alpha === undefined ? 1 : alpha);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.closePath();
      ctx.fill();
      restore(ctx, sv);
      return;
    }
    var minX = pts[0][0], maxX = pts[0][0], minY = pts[0][1], maxY = pts[0][1];
    for (var j = 1; j < pts.length; j++) {
      if (pts[j][0] < minX) minX = pts[j][0];
      if (pts[j][0] > maxX) maxX = pts[j][0];
      if (pts[j][1] < minY) minY = pts[j][1];
      if (pts[j][1] > maxY) maxY = pts[j][1];
    }
    rect(ctx, minX, minY, maxX - minX, maxY - minY, color, alpha);
  }

  function circle(ctx, cx, cy, r, fill, stroke, lw, alpha) {
    if (!ctx || r <= 0) return;
    if (typeof ctx.arc === 'function' && typeof ctx.beginPath === 'function') {
      var sv = save(ctx);
      setAlpha(ctx, alpha === undefined ? 1 : alpha);
      ctx.beginPath();
      if (typeof ctx.arc === 'function') ctx.arc(cx, cy, Math.max(0.5, r), 0, TAU);
      if (fill && typeof ctx.fill === 'function') { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke && typeof ctx.stroke === 'function') {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw || 1;
        ctx.stroke();
      }
      restore(ctx, sv);
      return;
    }
    /* square-pixel fallback */
    var rr = Math.max(1, Math.round(r));
    var a = alpha === undefined ? 1 : alpha;
    rect(ctx, cx - rr, cy - rr, rr * 2, rr * 2, fill || stroke, a * (fill ? 1 : 0.35));
  }

  function ringArc(ctx, cx, cy, r, a0, a1, color, lw, alpha) {
    if (!ctx || r <= 0) return;
    if (typeof ctx.arc === 'function' && typeof ctx.beginPath === 'function' && typeof ctx.stroke === 'function') {
      var sv = save(ctx);
      setAlpha(ctx, alpha === undefined ? 1 : alpha);
      ctx.strokeStyle = color;
      ctx.lineWidth = lw || 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a1);
      ctx.stroke();
      restore(ctx, sv);
      return;
    }
    var pts = [];
    var steps = 14;
    for (var i = 0; i <= steps; i++) {
      var a = lerp(a0, a1, i / steps);
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
    polyline(ctx, pts, color, lw, alpha);
  }

  function pixelEllipse(ctx, cx, cy, rx, ry, color, alpha) {
    rx = Math.max(1, rx); ry = Math.max(1, ry);
    for (var dy = -Math.ceil(ry); dy <= Math.ceil(ry); dy++) {
      var k = 1 - (dy * dy) / (ry * ry);
      if (k < 0) continue;
      var half = Math.floor(rx * Math.sqrt(k));
      if (half < 0) continue;
      rect(ctx, cx - half, cy + dy, half * 2 + 1, 1, color, alpha);
    }
  }

  function blit(ctx, src, sx, sy, sw, sh, dx, dy, dw, dh, alpha) {
    if (!ctx || !src || typeof ctx.drawImage !== 'function') return false;
    var sv = save(ctx);
    setAlpha(ctx, alpha === undefined ? 1 : alpha);
    try { ctx.imageSmoothingEnabled = false; } catch (e) {}
    try { ctx.drawImage(src, sx, sy, sw, sh, Math.round(dx), Math.round(dy), Math.round(dw), Math.round(dh)); }
    catch (e) { restore(ctx, sv); return false; }
    restore(ctx, sv);
    return true;
  }

  function blitRot(ctx, src, sx, sy, sw, sh, cx, cy, dw, dh, angle, alpha) {
    if (!ctx || !src || typeof ctx.drawImage !== 'function' || typeof ctx.translate !== 'function') return false;
    var sv = save(ctx);
    setAlpha(ctx, alpha === undefined ? 1 : alpha);
    try { ctx.imageSmoothingEnabled = false; } catch (e) {}
    ctx.translate(cx, cy);
    if (typeof ctx.rotate === 'function') ctx.rotate(angle);
    try { ctx.drawImage(src, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh); }
    catch (e) { restore(ctx, sv); return false; }
    restore(ctx, sv);
    return true;
  }

  /* ------------------------------------------------------------------ *
   *  Offscreen sprite sampling
   * ------------------------------------------------------------------ */
  var scratch = null, scratchCtx = null, scratchTried = false;
  var sampleCache = {};

  function makeCanvas(w, h) {
    try {
      if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        return c;
      }
      if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    } catch (e) {}
    return null;
  }

  function getScratch() {
    if (scratchTried) return scratchCtx;
    scratchTried = true;
    scratch = makeCanvas(44, 40);
    if (scratch && typeof scratch.getContext === 'function') {
      try { scratchCtx = scratch.getContext('2d'); } catch (e) { scratchCtx = null; }
    }
    return scratchCtx;
  }

  function paintFallback(g, id, pose) {
    /* Procedural stand-in only when FoeArt has not loaded. */
    if (!g || typeof g.fillRect !== 'function') return;
    var tide = id === 'tidekeeper';
    var hit = pose === 'hit', lunge = pose === 'attack' ? 1 : 0;
    var O = '#101828', M = tide ? '#2e86d8' : '#3e4c6c', L = tide ? '#7ef0e0' : '#93a8c8';
    var A = tide ? '#23a6a0' : '#c89a4a';
    if (hit) { M = '#9fb8d8'; L = '#ffffff'; }
    if (tide) {
      g.fillStyle = O; g.fillRect(2 + lunge, 12, 40, 26);
      g.fillStyle = '#17427e'; g.fillRect(4 + lunge, 14, 36, 20);
      g.fillStyle = M; g.fillRect(14 + lunge, 12, 16, 18);
      g.fillStyle = A; g.fillRect(17 + lunge, 2, 10, 5);
      g.fillStyle = L; g.fillRect(20 + lunge, 10, 4, 4);
      g.fillStyle = '#ffd35a'; g.fillRect(5 + lunge, 1, 3, 37);
    } else {
      g.fillStyle = O; g.fillRect(8 + lunge, 12, 28, 26);
      g.fillStyle = M; g.fillRect(10 + lunge, 14, 24, 22);
      g.fillStyle = L; g.fillRect(12 + lunge, 15, 8, 6);
      g.fillStyle = O; g.fillRect(16 + lunge, 4, 12, 11);
      g.fillStyle = M; g.fillRect(18 + lunge, 6, 8, 8);
      g.fillStyle = A; g.fillRect(20 + lunge, 2, 4, 4);
      g.fillStyle = '#5ac8f0'; g.fillRect(20 + lunge, 18, 4, 4);
      g.fillStyle = L; g.fillRect(32 + lunge, 15, 10, 22);
    }
  }

  function renderInto(g, id, pose, t) {
    if (!g) return;
    try {
      if (typeof g.clearRect === 'function') g.clearRect(0, 0, 44, 40);
      else if (scratch) { scratch.width = 44; scratch.height = 40; }
    } catch (e) {}
    if (root.FoeArt && typeof root.FoeArt.draw === 'function') {
      try {
        root.FoeArt.draw(g, id, 22, 40, pose, t);
        return;
      } catch (e) {}
    }
    paintFallback(g, id, pose);
  }

  function fallbackCellRgb(id, x, y) {
    var tide = id === 'tidekeeper';
    if (tide) {
      if (x >= 5 && x <= 8 && y <= 39) return [150, 112, 60];
      if (y <= 7 && x >= 17 && x <= 29) return [208, 162, 76];
      if (y >= 8 && y <= 14 && x >= 18 && x <= 28) return [56, 142, 220];
      if (y >= 13 && y <= 29 && x >= 8 && x <= 36) return [30, 92, 168];
      if (y >= 27 && y <= 39 && x >= 4 && x <= 40) return [24, 126, 136];
      return null;
    }
    if (y <= 4 && x >= 19 && x <= 25) return [204, 152, 70];
    if (y >= 4 && y <= 14 && x >= 15 && x <= 29) return [96, 116, 152];
    if (y >= 14 && y <= 26 && x >= 8 && x <= 36) {
      if (x >= 18 && x <= 26 && y >= 17 && y <= 24) return [90, 200, 240];
      return [64, 78, 110];
    }
    if ((x <= 13 || x >= 31) && y >= 8 && y <= 20 && y <= 16) return [72, 90, 126];
    if (x >= 32 && x <= 43 && y >= 16 && y <= 38) return [70, 110, 158];
    if (y >= 24 && y <= 39 && x >= 8 && x <= 36) return [46, 58, 86];
    if (x <= 14 && y >= 2 && y <= 7) return [226, 214, 188];
    if (x >= 30 && y >= 2 && y <= 7) return [226, 214, 190];
    return null;
  }

  function fallbackCells(id) {
    var cells = [];
    for (var y = 0; y < 40; y += 2) {
      for (var x = 0; x < 44; x += 2) {
        var c = fallbackCellRgb(id, x + 1, y + 1);
        if (c) cells.push({ bx: x, by: y, r: c[0], g: c[1], b: c[2], a: 255 });
      }
    }
    return cells;
  }

  function getCells(sample, id) {
    if (sample.cells) return sample.cells;
    var cells = [];
    var data = sample.data;
    if (data && data.length >= 44 * 40 * 4) {
      for (var by = 0; by < 40; by += 2) {
        for (var bx = 0; bx < 44; bx += 2) {
          var best = -1, bestA = 0;
          for (var yy = 0; yy < 2; yy++) {
            for (var xx = 0; xx < 2; xx++) {
              var idx = ((by + yy) * 44 + (bx + xx)) * 4;
              var a = data[idx + 3];
              if (a > 32 && a > bestA) { bestA = a; best = idx; }
            }
          }
          if (best >= 0) {
            cells.push({ bx: bx, by: by, r: data[best], g: data[best + 1], b: data[best + 2], a: bestA });
          }
        }
      }
    } else {
      cells = fallbackCells(id);
    }
    sample.cells = cells;
    return cells;
  }

  function getSample(id, pose) {
    var key = id + '|' + pose;
    if (sampleCache[key]) return sampleCache[key];
    var g = getScratch();
    if (!g) return null;
    renderInto(g, id, pose, 0);
    var sc = makeCanvas(44, 40);
    if (!sc) return null;
    var sctx = null;
    try { sctx = sc.getContext('2d'); } catch (e) { sctx = null; }
    if (!sctx || typeof sctx.drawImage !== 'function') return null;
    try { sctx.imageSmoothingEnabled = false; sctx.drawImage(scratch, 0, 0); } catch (e) { return null; }
    var data = null;
    try { data = sctx.getImageData(0, 0, 44, 40).data; } catch (e) { data = null; }
    var sample = { canvas: sc, data: data, cells: null };
    sampleCache[key] = sample;
    return sample;
  }

  /* ------------------------------------------------------------------ *
   *  Armor shed data (Warden)
   * ------------------------------------------------------------------ */
  var WARDEN_LIVE_PIECES = [
    { sx: 0, sy: 4, sw: 10, sh: 10, ox: -13, oy: -5, ax: 4, ay: 3, sp: 0.62, ph: 0.2, rot: -0.55, rs: 0.22 },
    { sx: 34, sy: 4, sw: 10, sh: 10, ox: 13, oy: -8, ax: 3, ay: 4, sp: 0.74, ph: 2.0, rot: 0.50, rs: -0.25 },
    { sx: 32, sy: 16, sw: 12, sh: 12, ox: 14, oy: 1, ax: 4, ay: 5, sp: 0.55, ph: 3.6, rot: -0.35, rs: 0.20 },
    { sx: 6, sy: 24, sw: 12, sh: 10, ox: -11, oy: 3, ax: 3, ay: 4, sp: 0.66, ph: 5.1, rot: 0.40, rs: -0.18 }
  ];
  var IRON_PLATES = [
    { sx: 0, sy: 4, sw: 10, sh: 10, delay: 0.16, vx: -34, vy: -40, spin: -3.4, spin0: 0.2 },
    { sx: 34, sy: 4, sw: 10, sh: 10, delay: 0.19, vx: 38, vy: -34, spin: 3.0, spin0: -0.4 },
    { sx: 32, sy: 16, sw: 12, sh: 12, delay: 0.23, vx: 32, vy: -8, spin: -2.6, spin0: 0.3 },
    { sx: 6, sy: 24, sw: 12, sh: 10, delay: 0.25, vx: -28, vy: 6, spin: 2.8, spin0: -0.2 },
    { sx: 24, sy: 28, sw: 12, sh: 12, delay: 0.28, vx: 22, vy: 10, spin: -2.2, spin0: 0.5 },
    { sx: 16, sy: 0, sw: 12, sh: 8, delay: 0.21, vx: 3, vy: -50, spin: 1.9, spin0: 0.1 }
  ];

  var shedRunsCache = null;
  function getShedRuns() {
    if (shedRunsCache) return shedRunsCache;
    var holes = WARDEN_LIVE_PIECES;
    function hidden(x, y) {
      for (var i = 0; i < holes.length; i++) {
        var h = holes[i];
        if (x >= h.sx && x < h.sx + h.sw && y >= h.sy && y < h.sy + h.sh) return true;
      }
      return false;
    }
    var rects = [], active = [];
    for (var y = 0; y < 40; y++) {
      var segs = [], start = -1;
      for (var x = 0; x < 44; x++) {
        var hid = hidden(x, y);
        if (!hid && start < 0) start = x;
        if ((hid || x === 43) && start >= 0) {
          var end = hid ? x : x + 1;
          segs.push([start, end - start]);
          start = -1;
        }
      }
      var next = [];
      for (var s = 0; s < segs.length; s++) {
        var found = null;
        for (var a = 0; a < active.length; a++) {
          if (active[a].sx === segs[s][0] && active[a].w === segs[s][1] && active[a].y + active[a].h === y) { found = active[a]; break; }
        }
        if (found) { found.h++; next.push(found); }
        else { var r = { sx: segs[s][0], sy: y, w: segs[s][1], h: 1 }; rects.push(r); active.push(r); next.push(r); }
      }
      active = next;
    }
    shedRunsCache = rects;
    return rects;
  }

  var ironMaskCache = null;
  function getIronMask() {
    if (ironMaskCache) return ironMaskCache;
    var m = [];
    for (var y = 0; y < 40; y++) { var row = []; for (var x = 0; x < 44; x++) row.push(false); m.push(row); }
    for (var i = 0; i < IRON_PLATES.length; i++) {
      var p = IRON_PLATES[i];
      for (var yy = p.sy; yy < p.sy + p.sh; yy++) {
        for (var xx = p.sx; xx < p.sx + p.sw; xx++) {
          if (yy >= 0 && yy < 40 && xx >= 0 && xx < 44) m[yy][xx] = true;
        }
      }
    }
    ironMaskCache = m;
    return m;
  }
  function getIronCells(sample, id) {
    if (sample.ironCells) return sample.ironCells;
    var mask = getIronMask();
    var all = getCells(sample, id), out = [];
    for (var i = 0; i < all.length; i++) {
      var c = all[i];
      if (!mask[c.by][c.bx]) out.push(c);
    }
    sample.ironCells = out;
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  Live base sprite rendering
   * ------------------------------------------------------------------ */
  function drawDirectFoe(ctx, id, x, y, pose, t, scale) {
    if (root.FoeArt && typeof root.FoeArt.draw === 'function' &&
        typeof ctx.translate === 'function' && typeof ctx.scale === 'function') {
      var sv = save(ctx);
      try { ctx.imageSmoothingEnabled = false; } catch (e) {}
      ctx.translate(x, y);
      ctx.scale(scale, scale);
      try { root.FoeArt.draw(ctx, id, 0, 0, pose, t); } catch (e) {}
      restore(ctx, sv);
      return true;
    }
    /* last-resort screen-space block figure */
    var tide = id === 'tidekeeper', k = scale / 2;
    var ox = Math.round(x - 22 * scale), oy = Math.round(y - 40 * scale);
    var g = { fillRect: function (rx, ry, rw, rh) { rect(ctx, ox + rx * scale, oy + ry * scale, rw * scale, rh * scale, ctx.fillStyle); } };
    paintFallback(g, id, pose);
    return true;
  }

  function drawLiveSprite(ctx, id, x, y, pose, t, form, style, scale) {
    var g = getScratch();
    if (g) {
      renderInto(g, id, pose, t);
      if (style === 'iron' && form >= 3) {
        var sample = getSample(id, pose);
        if (sample && sample.canvas && typeof ctx.drawImage === 'function') {
          var runs = getShedRuns();
          var dx = Math.round(x - 22 * scale), dy = Math.round(y - 40 * scale);
          var sv = save(ctx);
          try { ctx.imageSmoothingEnabled = false; } catch (e) {}
          for (var i = 0; i < runs.length; i++) {
            var r = runs[i];
            try {
              ctx.drawImage(sample.canvas, r.sx, r.sy, r.w, r.h,
                Math.round(dx + r.sx * scale), Math.round(dy + r.sy * scale),
                Math.round(r.w * scale), Math.round(r.h * scale));
            } catch (e) {}
          }
          restore(ctx, sv);
          return;
        }
      }
      var sv2 = save(ctx);
      try { ctx.imageSmoothingEnabled = false; } catch (e) {}
      try {
        ctx.drawImage(scratch, 0, 0, 44, 40,
          Math.round(x - 22 * scale), Math.round(y - 40 * scale),
          Math.round(44 * scale), Math.round(40 * scale));
      } catch (e) {}
      restore(ctx, sv2);
      return;
    }
    drawDirectFoe(ctx, id, x, y, pose, t, scale);
  }

  function drawShedPlates(ctx, id, x, y, t, scale, sample) {
    if (!sample || !sample.canvas) return;
    var k = scale / 2;
    for (var i = 0; i < WARDEN_LIVE_PIECES.length; i++) {
      var p = WARDEN_LIVE_PIECES[i];
      var bx = x + ((p.sx + p.sw / 2) - 22) * scale;
      var by = y + ((p.sy + p.sh / 2) - 40) * scale;
      var px = bx + (p.ox + Math.sin(t * p.sp + p.ph) * p.ax) * k;
      var py = by + (p.oy + Math.cos(t * p.sp * 0.8 + p.ph) * p.ay) * k;
      var ang = p.rot + Math.sin(t * p.sp + p.ph) * p.rs + Math.sin(t * 0.3 + p.ph) * 0.08;
      blitRot(ctx, sample.canvas, p.sx, p.sy, p.sw, p.sh, px, py, p.sw * scale, p.sh * scale, ang, 0.96);
      /* hot torn edge glint */
      var ga = 0.35 + 0.25 * Math.sin(t * 2.1 + p.ph);
      rect(ctx, px - (p.sw * scale) * 0.42, py - (p.sh * scale) * 0.42, Math.max(1, k), Math.max(1, k), i % 2 ? '#ffe15c' : '#7ef0e0', ga);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Shared decorative primitives
   * ------------------------------------------------------------------ */
  function coreGlow(ctx, cx, cy, r, t, warm, power) {
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.1 + 0.4);
    var a1 = (0.10 + 0.04 * pulse) * power;
    var a2 = (0.20 + 0.06 * pulse) * power;
    circle(ctx, cx, cy, r * 3.1, warm ? '#2e86d8' : '#2e86d8', null, 0, a1);
    circle(ctx, cx, cy, r * 2.05, warm ? '#5ac8f0' : '#5ac8f0', null, 0, a2);
    circle(ctx, cx, cy, r * 1.22, warm ? '#7ef0e0' : '#7ef0e0', null, 0, 0.50 + 0.12 * pulse);
    circle(ctx, cx, cy, r * 0.72, warm ? '#fff2b0' : '#dcfff8', null, 0, 0.85 + 0.1 * pulse);
    circle(ctx, cx, cy, Math.max(1.5, r * 0.36), '#ffffff', null, 0, 0.95);
    /* soft four-point gleam (slow, never strobing) */
    var gl = r * (0.75 + 0.22 * pulse) * 2.1;
    polyline(ctx, [[cx - gl, cy], [cx + gl, cy]], '#fff8e0', Math.max(1, Math.round(r * 0.22)), 0.36 * pulse * power);
    polyline(ctx, [[cx, cy - gl], [cx, cy + gl]], '#fff8e0', Math.max(1, Math.round(r * 0.18)), 0.28 * pulse * power);
  }

  function orbitDrops(ctx, cx, cy, t, k, count, radX, radY, alpha, cols) {
    for (var i = 0; i < count; i++) {
      var sp = 0.9 + h2(i, 5) * 0.5;
      var a = t * sp + i * (TAU / count);
      for (var tr = 2; tr >= 1; tr--) {
        var aa = a - tr * 0.13;
        var tx = cx + Math.cos(aa) * radX * k;
        var ty = cy + Math.sin(aa) * radY * k;
        rect(ctx, tx, ty, Math.max(1, tr === 1 ? 2 * k : k), Math.max(1, tr === 1 ? 2 * k : k),
          cols[(i + tr) % cols.length], alpha * (tr === 1 ? 0.75 : 0.35));
      }
      var x = cx + Math.cos(a) * radX * k;
      var y = cy + Math.sin(a) * radY * k;
      rect(ctx, x - k * 0.5, y - k * 0.5, 3 * k, 3 * k, cols[i % cols.length], alpha);
      rect(ctx, x - k * 0.5, y - k * 0.5, Math.max(1, 1.2 * k), Math.max(1, 1.2 * k), '#ffffff', alpha);
    }
  }

  function bubble(ctx, x, y, r, alpha, t, idx) {
    if (r < 0.6 || alpha <= 0.01) return;
    circle(ctx, x, y, r, '#2e86d8', null, 0, 0.30 * alpha);
    circle(ctx, x, y, r, null, '#b8f0ff', Math.max(1, r * 0.22), 0.82 * alpha);
    rect(ctx, x - r * 0.42, y - r * 0.42, Math.max(1, Math.round(r * 0.34)), Math.max(1, Math.round(r * 0.34)), '#ffffff', 0.9 * alpha);
  }

  function drawBubbles(ctx, x, y, t, k, count, spread, rise, alphaMul, seed) {
    for (var i = 0; i < count; i++) {
      var period = 2.6 + h2(i, seed) * 1.9;
      var ph = frac(t / period + h2(i, seed + 1));
      var a = Math.sin(Math.PI * clamp(ph, 0, 1)) * alphaMul;
      if (a <= 0.015) continue;
      var bx = x + ((h2(i, seed + 2) - 0.5) * spread) * k + Math.sin(t * 1.4 + i * 1.7) * 2.4 * k;
      var by = y - (6 + rise * ph) * k;
      var r = (1.2 + h2(i, seed + 3) * 1.7 + 0.7 * ph) * k;
      bubble(ctx, bx, by, r, a, t, i);
    }
  }

  function lightning(ctx, pts, alpha, width) {
    if (alpha <= 0.02 || !pts || pts.length < 2) return;
    polyline(ctx, pts, '#2e86d8', Math.max(1.5, width * 2.6), alpha * 0.28);
    polyline(ctx, pts, '#b8f0ff', width, alpha * 0.9);
    polyline(ctx, pts, '#fffdf0', Math.max(1, width * 0.45), alpha);
  }

  /* ------------------------------------------------------------------ *
   *  Warden — Iron Warden
   * ------------------------------------------------------------------ */
  var WARDEN_CRACKS = [
    [[22, 20], [18, 17], [15, 16], [13, 13], [11, 12]],
    [[22, 20], [27, 18], [30, 17], [33, 14], [36, 12]],
    [[22, 20], [21, 24], [18, 27], [16, 30], [14, 33]],
    [[22, 20], [25, 24], [28, 27], [31, 29]],
    [[22, 20], [23, 15], [24, 11], [23, 8]],
    [[36, 20], [39, 23], [40, 27], [39, 31]]
  ];

  function spriteToScreen(px, py, x, y, scale) {
    return [x + (px - 22) * scale, y + (py - 40) * scale];
  }

  function wardenBack(ctx, x, y, t, scale) {
    var k = scale / 2;
    var cx = x, cy = y - 20 * scale;
    var pulse = 0.5 + 0.5 * Math.sin(t * 1.4);
    circle(ctx, cx, cy, 17 * scale, '#2e86d8', null, 0, 0.06 + 0.02 * pulse);
    circle(ctx, cx, cy, 12.5 * scale, '#5ac8f0', null, 0, 0.08 + 0.03 * pulse);
    /* slow rotating energy spokes behind the body */
    for (var i = 0; i < 8; i++) {
      var a = t * 0.42 + i * (TAU / 8);
      var r0 = (8.5 + 1.0 * pulse) * scale, r1 = (12.5 + 1.8 * pulse) * scale;
      polyline(ctx, [
        [cx + Math.cos(a) * r0, cy + Math.sin(a) * r0],
        [cx + Math.cos(a) * r1, cy + Math.sin(a) * r1]
      ], i % 2 ? '#7ef0e0' : '#ffd35a', Math.max(1, 1.6 * k), 0.30 + 0.12 * pulse);
    }
  }

  function drawCracks(ctx, x, y, t, form, scale) {
    var count = form >= 3 ? WARDEN_CRACKS.length : 5;
    var k = scale / 2;
    for (var i = 0; i < count; i++) {
      var raw = WARDEN_CRACKS[i];
      var pts = [];
      for (var j = 0; j < raw.length; j++) {
        var sp = spriteToScreen(raw[j][0], raw[j][1], x, y, scale);
        pts.push(sp);
      }
      polyline(ctx, pts, '#0b1020', Math.max(1.5, 2.6 * k), 0.85);
      var glow = 0.62 + 0.28 * Math.sin(t * 2.1 + i * 0.9);
      var col = form >= 3 ? (i % 2 ? '#ffe15c' : '#fff2b0') : (i % 2 ? '#7ef0e0' : '#b8f0ff');
      polyline(ctx, pts, col, Math.max(1, 1.15 * k), glow);
      if (form >= 3) {
        /* a second hairline fork shows deeper fracturing */
        var mid = pts[2] || pts[1];
        var fork = [[mid[0], mid[1]], [mid[0] + (i % 2 ? 1 : -1) * 4 * k, mid[1] - 3 * k], [mid[0] + (i % 2 ? -1 : 1) * 2 * k, mid[1] - 6 * k]];
        polyline(ctx, fork, '#ffd35a', Math.max(1, k), glow * 0.75);
      }
      var tip = pts[pts.length - 1];
      rect(ctx, tip[0] - 1, tip[1] - 1, 2 * k, 2 * k, '#fff8e0', 0.45 + 0.3 * Math.sin(t * 2.1 + i * 0.9 + 1));
    }
  }

  function drawWardenBolts(ctx, x, y, t, form, scale) {
    var k = scale / 2;
    var cx = x, cy = y - 20 * scale;
    var defs = form >= 3 ? [
      { tx: 11, ty: 12, period: 1.25, off: 0.0, seed: 11 },
      { tx: 36, ty: 12, period: 1.55, off: 0.35, seed: 23 },
      { tx: 39, ty: 29, period: 1.85, off: 0.7, seed: 37 },
      { tx: 15, ty: 32, period: 2.05, off: 0.15, seed: 51 }
    ] : [
      { tx: 11, ty: 12, period: 1.7, off: 0.0, seed: 13 },
      { tx: 39, ty: 29, period: 2.2, off: 0.5, seed: 29 }
    ];
    for (var i = 0; i < defs.length; i++) {
      var d = defs[i];
      var cyc = t / d.period + d.off;
      var ci = Math.floor(cyc);
      var ph = frac(cyc);
      var env = Math.pow(Math.sin(Math.PI * ph), 1.3);
      if (env < 0.03) continue;
      var target = spriteToScreen(d.tx, d.ty, x, y, scale);
      var pts = [[cx + (h3(ci, i, d.seed) - 0.5) * 4 * k, cy]];
      for (var j = 1; j <= 4; j++) {
        var f = j / 5;
        var px = lerp(cx, target[0], f) + (h3(ci, j, d.seed + 1) - 0.5) * 7 * k * (j === 4 ? 0.4 : 1);
        var py = lerp(cy, target[1], f) + (h3(ci, j, d.seed + 2) - 0.5) * 7 * k * (j === 4 ? 0.4 : 1);
        pts.push([px, py]);
      }
      pts.push(target);
      lightning(ctx, pts, env * (form >= 3 ? 0.92 : 0.72), Math.max(1, (form >= 3 ? 1.5 : 1.15) * k));
    }
  }

  function drawWardenSparks(ctx, x, y, t, form, scale) {
    var k = scale / 2;
    var count = form >= 3 ? 12 : 8;
    var periods = [1.6, 2.2, 1.9, 2.7, 1.4, 2.5, 2.0, 1.7, 2.9, 2.3, 1.5, 2.6];
    for (var i = 0; i < count; i++) {
      var period = periods[i % periods.length];
      var cyc = t / period + h2(i, 61);
      var ci = Math.floor(cyc), ph = frac(cyc);
      if (ph > 0.42) continue;
      var loc = ph / 0.42;
      var env = Math.sin(Math.PI * loc);
      if (env < 0.03) continue;
      var origin = spriteToScreen(10 + h2(i, 62) * 26, 8 + h2(i, 63) * 24, x, y, scale);
      var ang = -Math.PI * (0.15 + h2(i, 64) * 0.7);
      var spd = (18 + h2(i, 65) * 28) * k;
      var tsec = loc * 0.42 * period;
      var px = origin[0] + Math.cos(ang) * spd * tsec + (h2(ci, i + 9) - 0.5) * 4 * k;
      var py = origin[1] + Math.sin(ang) * spd * tsec + 40 * k * tsec * tsec;
      var col = i % 3 === 0 ? '#ffe15c' : (i % 3 === 1 ? '#ffb07a' : '#7ef0e0');
      var tail = 2.2 + loc * 3.2;
      polyline(ctx, [[px - Math.cos(ang) * tail * k, py - Math.sin(ang) * tail * k * 0.5], [px, py]], col, Math.max(1, 1.2 * k), env * 0.85);
      rect(ctx, px - 1, py - 1, 2 * k, 2 * k, '#fff8e0', env);
    }
  }

  function drawWardenEmbers(ctx, x, y, t, form, scale) {
    var k = scale / 2;
    var count = form >= 3 ? 10 : 6;
    for (var i = 0; i < count; i++) {
      var period = 1.9 + h2(i, 41) * 1.5;
      var ph = frac(t / period + h2(i, 42));
      var env = Math.sin(Math.PI * ph);
      if (env < 0.03) continue;
      var ox = x + ((h2(i, 43) - 0.5) * 44) * k + Math.sin(t * 1.8 + i) * 2 * k;
      var oy = y - (14 + h2(i, 44) * 44) * k - ph * 22 * k;
      var col = i % 3 === 0 ? '#7ef0e0' : (i % 3 === 1 ? '#ffd35a' : '#ff9a5a');
      rect(ctx, ox, oy, Math.max(1, (i % 2 ? 1.5 : 2.1) * k), Math.max(1, (i % 2 ? 1.5 : 2.1) * k), col, env * 0.78);
      if (i % 3 === 0) circle(ctx, ox, oy, 2.4 * k, col, null, 0, env * 0.13);
    }
  }

  function wardenFront(ctx, x, y, t, form, scale, sample) {
    var k = scale / 2;
    var cx = x, cy = y - 20 * scale;
    var coreR = (form >= 3 ? 8.4 : form === 2 ? 5.4 : 4.3) * k;
    var power = form >= 3 ? 1.25 : form === 2 ? 1.0 : 0.8;

    if (form >= 3) {
      /* transformed: floating shed plates + exposed furnace core */
      drawShedPlates(ctx, 'warden', x, y, t, scale, sample);
      var pulse = 0.5 + 0.5 * Math.sin(t * 1.8);
      circle(ctx, cx, cy, coreR * 2.9, '#5ac8f0', null, 0, 0.09 + 0.03 * pulse);
      for (var a = 0; a < 3; a++) {
        var ang = t * (a % 2 ? -0.7 : 0.6) + a * 2.094;
        ringArc(ctx, cx, cy, coreR * (1.75 + a * 0.22), ang, ang + 1.5 + 0.4 * pulse, a === 1 ? '#ffe15c' : '#7ef0e0', Math.max(1, 1.5 * k), 0.58);
      }
      for (var ray = 0; ray < 8; ray++) {
        var ra = -t * 0.5 + ray * (TAU / 8);
        var r0 = coreR * 1.45, r1 = coreR * (2.1 + 0.35 * pulse);
        polyline(ctx, [[cx + Math.cos(ra) * r0, cy + Math.sin(ra) * r0],
          [cx + Math.cos(ra) * r1, cy + Math.sin(ra) * r1]],
          ray % 2 ? '#fff2b0' : '#b8f0ff', Math.max(1, 1.4 * k), 0.55);
      }
    } else if (form === 2) {
      circle(ctx, cx, cy, coreR * 2.1, '#2e86d8', null, 0, 0.13 + 0.04 * Math.sin(t * 2.1));
    }

    coreGlow(ctx, cx, cy, coreR, t, true, power);

    if (form >= 2) drawCracks(ctx, x, y, t, form, scale);
    if (form >= 2) drawWardenBolts(ctx, x, y, t, form, scale);
    if (form >= 2) drawWardenSparks(ctx, x, y, t, form, scale);

    /* visor glint — slow breathing brightness */
    var visor = spriteToScreen(22, 9, x, y, scale);
    var va = 0.45 + 0.35 * Math.sin(t * 1.7);
    rect(ctx, visor[0] - 3.5 * k, visor[1] - 0.5 * k, 7 * k, Math.max(1, 1.2 * k), form >= 2 ? '#ffe15c' : '#b8f0ff', 0.45 + 0.3 * va);
    if (form >= 3) rect(ctx, visor[0] - 1.4 * k, visor[1] - 0.5 * k, 2.8 * k, Math.max(1, 1.2 * k), '#ffffff', 0.85);

    if (form >= 3) {
      /* lingering motes orbiting the torn plating */
      orbitDrops(ctx, cx, cy - 4 * k, t, k, 4, 27, 20, 0.72, ['#ffd35a', '#7ef0e0', '#fff2b0', '#5ac8f0']);
    }
    drawWardenEmbers(ctx, x, y, t, form, scale);
  }

  /* ------------------------------------------------------------------ *
   *  Tidekeeper — Crowned tide sovereign
   * ------------------------------------------------------------------ */
  function crestSpine(cx, baseY, w, h, phase, dir) {
    var pts = [];
    var sway = Math.sin(phase) * 0.025 * w;
    var n = 9;
    var mainEnd = cx - w * 0.5 + w * 0.62;
    for (var i = 0; i <= n; i++) {
      var u = i / n;
      var px = cx - w * 0.5 + w * 0.62 * u + sway * u;
      var py = baseY - h * Math.pow(Math.sin(u * Math.PI * 0.5), 1.35);
      pts.push([px, py]);
    }
    var peakX = mainEnd + sway, peakY = baseY - h;
    var r = w * 0.155;
    var ccx = peakX, ccy = peakY + r;
    var steps = 7;
    for (var j = 1; j <= steps; j++) {
      var u2 = j / steps;
      var ang = -Math.PI * 0.5 + u2 * Math.PI * 1.22;
      var rr = r * (1 - 0.52 * u2);
      var x2 = ccx + Math.cos(ang) * rr;
      var y2 = ccy + Math.sin(ang) * rr;
      pts.push([x2, y2]);
    }
    if (dir < 0) {
      for (var m = 0; m < pts.length; m++) pts[m][0] = 2 * cx - pts[m][0];
    }
    return pts;
  }

  function drawCrest(ctx, cx, baseY, w, h, phase, k, alpha, power, dir) {
    if (w <= 1 || h <= 1 || alpha <= 0.01) return;
    dir = dir || 1;
    var pts = crestSpine(cx, baseY, w, h, phase, dir);
    var lift = Math.sin(phase * 1.3) * 1.4 * k;
    for (var i = 0; i < pts.length; i++) pts[i][1] += lift;
    var lwBase = Math.max(2, 6.6 * k * (0.82 + 0.18 * power));
    polyline(ctx, pts, '#0c1830', lwBase + 2 * k, 0.92 * alpha);
    polyline(ctx, pts, '#123764', lwBase, 0.95 * alpha);
    polyline(ctx, pts, '#2e86d8', lwBase * 0.62, 0.92 * alpha);
    polyline(ctx, pts, '#5ac8f0', lwBase * 0.34, 0.88 * alpha);
    /* lifted highlight follows only the main rise */
    var hi = [];
    for (var hpi = 0; hpi < 10 && hpi < pts.length; hpi++) hi.push([pts[hpi][0], pts[hpi][1] - 1.1 * k]);
    polyline(ctx, hi, '#b8f0ff', Math.max(1, 1.1 * k), 0.6 * alpha);

    /* foam beads sitting along the crest ridge and curling tip */
    var beads = 7 + Math.round(power * 4);
    for (var b = 0; b < beads; b++) {
      var idx = Math.min(pts.length - 1, Math.floor(h2(b, 21) * (pts.length - 2)) + 1);
      var p = pts[idx];
      var wob = Math.sin(phase * 1.7 + b * 1.3) * 1.3 * k;
      var rad = (1.1 + h2(b, 22) * 1.5 + (b > beads - 3 ? 0.8 : 0)) * k * (0.75 + 0.25 * power);
      circle(ctx, p[0] + wob, p[1] - 2.2 * k, rad, '#f0fbff', null, 0, 0.88 * alpha);
      circle(ctx, p[0] + wob + 1.2 * k, p[1] - 1.2 * k, rad * 0.72, '#7ef0e0', null, 0, 0.75 * alpha);
    }
    /* spray droplets thrown from the curl */
    var tip = pts[pts.length - 1];
    var spray = power > 0.5 ? 5 : 2;
    for (var s = 0; s < spray; s++) {
      var ph = frac(phase * 0.22 + h2(s, 31));
      var a = -0.9 + h2(s, 32) * 1.5;
      var dist = (4 + ph * (9 + power * 5)) * k;
      var sx = tip[0] + Math.cos(a) * dist * dir;
      var sy = tip[1] + Math.sin(a) * dist + ph * 6 * k;
      var sa = Math.sin(Math.PI * ph) * 0.8 * alpha;
      rect(ctx, sx, sy, Math.max(1, 1.7 * k), Math.max(1, 1.7 * k), s % 2 ? '#f0fbff' : '#7ef0e0', sa);
    }
  }

  function drawWaveRing(ctx, x, y, t, k, scale, form, alpha) {
    /* low curling foam ring around the base */
    var rx = (25 + form * 4.5) * k;
    var ry = (5.5 + form * 0.9) * k;
    pixelEllipse(ctx, x, y - 1 * k, rx, ry, '#17427e', 0.34 * alpha);
    var beads = 18 + form * 5;
    for (var i = 0; i < beads; i++) {
      var a = Math.PI * 1.02 + (i / (beads - 1)) * Math.PI * 0.96;
      var wob = Math.sin(t * 1.5 + i * 0.8) * 1.0 * k;
      var bx = x + Math.cos(a) * (rx + wob);
      var by = y - 1 * k + Math.sin(a) * ry;
      var wave = 0.55 + 0.35 * Math.sin(t * 1.7 + i * 0.62);
      var rad = (1.0 + h2(i, 55) * 1.1) * k;
      circle(ctx, bx, by, rad, '#f0fbff', null, 0, alpha * wave * 0.85);
      circle(ctx, bx + 1.1 * k, by + 1.1 * k, rad * 0.8, '#5ac8f0', null, 0, alpha * wave * 0.65);
    }
    /* gentle side curls */
    for (var d = -1; d <= 1; d += 2) {
      var curl = [];
      for (var j = 0; j <= 6; j++) {
        var u = j / 6;
        curl.push([
          x + d * (rx * 0.7 + u * 8 * k),
          y - 2 * k - Math.sin(u * Math.PI) * (3.5 + form) * k
        ]);
      }
      polyline(ctx, curl, '#5ac8f0', Math.max(1, 1.7 * k), alpha * 0.62);
      polyline(ctx, curl, '#f0fbff', Math.max(1, k), alpha * 0.75);
    }
  }

  function tideBack(ctx, x, y, t, form, scale) {
    var k = scale / 2;
    var baseY = y - 26 * scale;
    var cy = y - 22 * scale;
    var pulse = 0.5 + 0.5 * Math.sin(t * 1.5);

    if (form >= 3) {
      /* storm aura rings and spiral arms behind the sovereign */
      circle(ctx, x, cy, 25 * scale, '#123764', null, 0, 0.10 + 0.03 * pulse);
      circle(ctx, x, cy, 17 * scale, '#2e86d8', null, 0, 0.10 + 0.03 * pulse);
      for (var arm = 0; arm < 3; arm++) {
        var pts = [];
        for (var j = 0; j <= 10; j++) {
          var u = j / 10;
          var a = t * 0.85 + arm * 2.094 + u * 2.1;
          var rr = (10 + u * 14.5) * k * 1.9;
          pts.push([x + Math.cos(a) * rr, cy + Math.sin(a) * rr * 0.72]);
        }
        polyline(ctx, pts, arm === 1 ? '#7ef0e0' : '#5ac8f0', Math.max(1, 1.9 * k), 0.34 + 0.10 * pulse);
      }
      for (var ring = 0; ring < 3; ring++) {
        var aa = t * (ring % 2 ? -0.55 : 0.45) + ring * 2.1;
        ringArc(ctx, x, cy, (20 + ring * 3.6) * k * 1.5, aa, aa + 1.8, ring === 1 ? '#b8f0ff' : '#5ac8f0', Math.max(1, 1.5 * k), 0.45);
      }
      drawCrest(ctx, x - 4 * k, baseY, 86 * k, 39 * k, t * 1.15, k, 0.88, 1, 1);
      drawCrest(ctx, x + 10 * k, baseY + 5 * k, 58 * k, 26 * k, t * 1.15 + 2.1, k, 0.78, 0.8, -1);
      drawWaveRing(ctx, x, y, t, k, scale, 3, 0.85);
    } else if (form === 2) {
      drawCrest(ctx, x - 2 * k, baseY, 84 * k, 33 * k, t * 1.0, k, 0.9, 0.85, 1);
      drawCrest(ctx, x + 14 * k, baseY + 6 * k, 48 * k, 21 * k, t * 1.0 + 1.7, k, 0.8, 0.6, -1);
      drawWaveRing(ctx, x, y, t, k, scale, 2, 0.82);
    } else {
      drawCrest(ctx, x, baseY, 72 * k, 27 * k, t * 0.85, k, 0.86, 0.42, 1);
      drawWaveRing(ctx, x, y, t, k, scale, 1, 0.62);
    }
  }

  function drawTideRain(ctx, x, y, t, k, alpha) {
    for (var i = 0; i < 14; i++) {
      var period = 0.85 + h2(i, 71) * 0.7;
      var ph = frac(t / period + h2(i, 72));
      var env = Math.sin(Math.PI * ph) * alpha;
      if (env < 0.03) continue;
      var sx = x + ((h2(i, 73) - 0.5) * 96) * k;
      var sy = y - (84 - ph * 74) * k;
      var len = (4 + h2(i, 74) * 4) * k;
      polyline(ctx, [[sx, sy], [sx - len * 0.35, sy + len]], i % 2 ? '#b8f0ff' : '#5ac8f0', Math.max(1, 1.1 * k), env * 0.55);
    }
    /* storm arcs across the upper crest */
    var seeds = [7, 19];
    for (var a = 0; a < seeds.length; a++) {
      var period2 = 1.7 + a * 0.55;
      var cyc = t / period2 + a * 0.37;
      var ci = Math.floor(cyc), ph2 = frac(cyc);
      var env2 = Math.pow(Math.sin(Math.PI * ph2), 1.4);
      if (env2 < 0.03) continue;
      var y0 = y - (56 + a * 10) * k;
      var pts = [];
      for (var j = 0; j <= 6; j++) {
        var u = j / 6;
        var px = x + (-40 + 80 * u + (h3(ci, j, seeds[a]) - 0.5) * 7) * k;
        var py = y0 + (h2(j, seeds[a] + ci) - 0.5) * 12 * k + Math.sin(u * Math.PI) * (a ? -7 : 5) * k;
        pts.push([px, py]);
      }
      lightning(ctx, pts, env2 * 0.72, Math.max(1, 1.2 * k));
    }
    /* swirl ring across the torso */
    var rr = 19 * k;
    ringArc(ctx, x, y - 44 * k, rr * 1.9, -0.4 + t * 0.5, 1.3 + t * 0.5, '#b8f0ff', Math.max(1, 1.4 * k), 0.36 * alpha);
    ringArc(ctx, x, y - 44 * k, rr * 1.5, 2.2 - t * 0.4, 3.8 - t * 0.4, '#7ef0e0', Math.max(1, 1.2 * k), 0.32 * alpha);
  }

  function tideFront(ctx, x, y, t, form, scale) {
    var k = scale / 2;
    var cy = y - 18 * scale;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.0 + 0.7);

    if (form >= 3) {
      drawTideRain(ctx, x, y, t, k, 1);
      circle(ctx, x, cy, 24 * k, '#5ac8f0', null, 0, 0.07 + 0.03 * pulse);
    }

    var coreR = (form >= 3 ? 6.2 : form === 2 ? 4.9 : 4.0) * k;
    coreGlow(ctx, x, cy, coreR, t, false, form >= 3 ? 1.2 : form === 2 ? 1.0 : 0.82);

    if (form >= 3) {
      for (var r = 0; r < 2; r++) {
        var a0 = t * (r ? -0.9 : 0.8) + r * 1.7;
        ringArc(ctx, x, cy, coreR * (1.9 + r * 0.55), a0, a0 + 1.6, r ? '#ffe15c' : '#7ef0e0', Math.max(1, 1.5 * k), 0.55);
      }
    }

    /* orb droplets circling the tide core */
    orbitDrops(ctx, x, y - 17 * scale, t, k, form >= 3 ? 4 : (form === 2 ? 3 : 2),
      (form >= 3 ? 19 : 15) * scale * 0.62, (form >= 3 ? 13 : 10) * scale * 0.62, 0.82,
      ['#f0fbff', '#7ef0e0', '#5ac8f0', '#b8f0ff']);

    /* crown gem & trident gem glints */
    var gem = spriteToScreen(22, 4, x, y, scale);
    var ga = 0.45 + 0.4 * Math.sin(t * 1.9);
    rect(ctx, gem[0] - 1.2 * k, gem[1] - 1.2 * k, 2.4 * k, 2.4 * k, '#ffffff', 0.55 + 0.3 * ga);
    if (form >= 2) {
      polyline(ctx, [[gem[0] - 5 * k, gem[1]], [gem[0] + 5 * k, gem[1]]], '#f0fbff', Math.max(1, k), 0.4 + 0.3 * ga);
      polyline(ctx, [[gem[0], gem[1] - 5 * k], [gem[0], gem[1] + 5 * k]], '#f0fbff', Math.max(1, k), 0.4 + 0.3 * ga);
    }
    var tri = spriteToScreen(6, 8, x, y, scale);
    rect(ctx, tri[0] - 1.2 * k, tri[1] - 1.2 * k, 2.4 * k, 2.4 * k, '#7ef0e0', 0.45 + 0.3 * Math.sin(t * 1.7 + 2));

    /* rising foam bubbles; denser when transformed */
    drawBubbles(ctx, x, y, t, k, form >= 3 ? 10 : (form === 2 ? 7 : 5),
      form >= 3 ? 86 : 72, form >= 3 ? 54 : 38, 0.9, 81 + form * 7);
    if (form >= 3) drawBubbles(ctx, x, y, t, k, 4, 104, 64, 0.65, 151);

    /* brighter eye glow */
    var eye = spriteToScreen(23, 10, x, y, scale);
    rect(ctx, eye[0] - 3.4 * k, eye[1] - 0.5 * k, 2.5 * k, Math.max(1, 1.4 * k), '#ffffff', 0.6 + 0.3 * pulse);
    rect(ctx, eye[0] + 1.0 * k, eye[1] - 0.5 * k, 2.5 * k, Math.max(1, 1.4 * k), '#ffffff', 0.6 + 0.3 * pulse);
  }

  /* ------------------------------------------------------------------ *
   *  Death choreography — Iron Warden
   * ------------------------------------------------------------------ */
  function drawIronDeath(ctx, id, x, y, pose, t, p, form, scale) {
    var k = scale / 2;
    var sample = getSample(id, pose);
    if (!sample || !sample.canvas) return false;
    var gFade = 1 - smooth(0.72, 1, p);
    if (gFade <= 0.001) return true;

    var u = clamp(p / 0.26, 0, 1);
    var bump = Math.sin(u * Math.PI);
    var lurchX = -7 * bump * k;
    var lurchY = -1.6 * bump * k + Math.sin(p * 24) * 0.7 * (1 - u) * k;

    /* dying core glow */
    var coreA = (1 - smooth(0.0, 0.36, p)) * (0.8 + 0.2 * Math.sin(p * 20));
    if (coreA > 0.02) {
      var cx = x + lurchX, cy = y + lurchY - 20 * scale;
      circle(ctx, cx, cy, 16 * k, '#2e86d8', null, 0, 0.14 * coreA);
      circle(ctx, cx, cy, 9 * k, '#5ac8f0', null, 0, 0.22 * coreA);
      circle(ctx, cx, cy, 4.2 * k, '#fff2b0', null, 0, 0.65 * coreA);
    }

    /* 1. armored body cells: intact -> metallic shrapnel */
    var cells = getIronCells(sample, id);
    var dxBase = x - 22 * scale + lurchX;
    var dyBase = y - 40 * scale + lurchY;
    var idx = 0, c;
    var alpha0 = ctx.globalAlpha;
    /* intact cells batched by horizontal runs for speed */
    var sv = save(ctx);
    setupBlit(ctx, gFade);
    for (var by = 0; by < 40; by += 2) {
      var runStart = -1;
      for (var bx = 0; bx < 44; bx += 2) {
        var cell = null;
        /* cells list is row-major: find without quadratic search using lookup */
        cell = cellAt(cells, bx, by);
        var aliveCell = false;
        if (cell) {
          if (!cell._d) cell._d = 0.16 + 0.26 * h2((bx >> 1) * 31 + (by >> 1) * 7, 71) + 0.10 * ((40 - by) / 40) * 0.6;
          aliveCell = p <= cell._d;
        }
        if (aliveCell) {
          if (runStart < 0) runStart = bx;
        } else {
          if (runStart >= 0) {
            try { ctx.drawImage(sample.canvas, runStart, by, bx - runStart, 2,
              Math.round(dxBase + runStart * scale), Math.round(dyBase + by * scale),
              Math.round((bx - runStart) * scale), Math.round(2 * scale)); } catch (e) {}
            runStart = -1;
          }
        }
      }
      if (runStart >= 0) {
        try { ctx.drawImage(sample.canvas, runStart, by, 44 - runStart, 2,
          Math.round(dxBase + runStart * scale), Math.round(dyBase + by * scale),
          Math.round((44 - runStart) * scale), Math.round(2 * scale)); } catch (e) {}
      }
    }
    restore(ctx, sv);
    try { ctx.globalAlpha = alpha0; } catch (e) {}

    /* detached shrapnel fragments (real sampled colours) */
    var cxS = 22, cyS = 20;
    for (var i = 0; i < cells.length; i++) {
      c = cells[i];
      if (!c._d) c._d = 0.16 + 0.26 * h2((c.bx >> 1) * 31 + (c.by >> 1) * 7, 71) + 0.10 * ((40 - c.by) / 40) * 0.6;
      if (p <= c._d) continue;
      var tsec = (p - c._d) * 1.7;
      var ox = dxBase + c.bx * scale;
      var oy = dyBase + c.by * scale;
      var side = ((c.bx + 1) - cxS) / 22;
      var up = ((c.by + 1) - cyS) / 20;
      var vx = (side * 36 + (h2(i, 72) - 0.5) * 62) * k;
      var vy = (-30 + up * 14 + (h2(i, 73) - 0.5) * 46) * k;
      var grav = 148 * k;
      var px = ox + vx * tsec;
      var py = oy + vy * tsec + 0.5 * grav * tsec * tsec;
      var life = 1 - smooth(0.20, 0.64, p - c._d);
      var alpha = life * gFade * (c.a / 255);
      if (alpha <= 0.015) continue;
      var shrink = 1 - 0.35 * clamp(tsec / 0.8, 0, 1);
      var sz = Math.max(1, Math.round(2 * scale * shrink));
      var shim = smooth(0.03, 0.22, tsec);
      var base = [c.r, c.g, c.b];
      var hot = [236, 245, 255];
      var col = rgbCss(lerp(base[0], hot[0], shim * 0.65), lerp(base[1], hot[1], shim * 0.65), lerp(base[2], hot[2], shim * 0.65));
      rect(ctx, px, py, sz, sz, col, alpha);
      if (tsec < 0.26 && (i % 5) === 0) {
        rect(ctx, px + Math.round(k), py - Math.round(k), Math.max(1, Math.round(k)), Math.max(1, Math.round(k)), '#fff8e0', alpha * (1 - tsec / 0.26));
      }
    }

    /* 2. large sampled armor plates detach, tumble and fall */
    for (var pi = 0; pi < IRON_PLATES.length; pi++) {
      var pl = IRON_PLATES[pi];
      var origCx = x + ((pl.sx + pl.sw / 2) - 22) * scale + lurchX;
      var origCy = y + ((pl.sy + pl.sh / 2) - 40) * scale + lurchY;
      if (p <= pl.delay) {
        blit(ctx, sample.canvas, pl.sx, pl.sy, pl.sw, pl.sh,
          origCx - pl.sw * scale / 2, origCy - pl.sh * scale / 2, pl.sw * scale, pl.sh * scale, gFade);
      } else {
        var ts = (p - pl.delay) * 1.7;
        var pxp = origCx + pl.vx * ts * k;
        var pyp = origCy + pl.vy * ts * k + 0.5 * 150 * ts * ts * k;
        var rot = pl.spin0 + pl.spin * ts;
        var palpha = gFade * (1 - smooth(0.20, 0.56, p - pl.delay));
        if (palpha > 0.015) {
          if (!blitRot(ctx, sample.canvas, pl.sx, pl.sy, pl.sw, pl.sh, pxp, pyp,
              pl.sw * scale, pl.sh * scale, rot, palpha)) {
            rect(ctx, pxp - pl.sw * scale / 4, pyp - pl.sh * scale / 4, pl.sw * scale / 2, pl.sh * scale / 2, '#64789c', palpha);
          }
          /* metallic edge gleam while tumbling */
          if (ts < 0.45) {
            var ga = (1 - ts / 0.45) * 0.7 * gFade;
            polyline(ctx, [
              [pxp - Math.cos(rot) * pl.sw * scale * 0.35, pyp - Math.sin(rot) * pl.sw * scale * 0.35],
              [pxp + Math.cos(rot) * pl.sw * scale * 0.2, pyp + Math.sin(rot) * pl.sw * scale * 0.2]
            ], '#d0e0f4', Math.max(1, k), ga);
          }
        }
      }
    }

    /* 3. stagger and shrapnel sparks (single burst, smooth envelopes) */
    for (var si = 0; si < 30; si++) {
      var spawn = h2(si, 81) * 0.30;
      var lifeS = 0.16 + h2(si, 82) * 0.19;
      var loc = (p - spawn) / lifeS;
      if (loc <= 0 || loc >= 1) continue;
      var env = Math.sin(Math.PI * loc);
      if (env < 0.03) continue;
      var sox = x + lurchX + ((h2(si, 83) - 0.5) * 58) * k;
      var soy = y + lurchY - (14 + h2(si, 84) * 46) * k;
      var ang = -Math.PI + h2(si, 85) * TAU;
      var spd = (38 + h2(si, 86) * 78) * k;
      var ssec = loc * lifeS;
      var spx = sox + Math.cos(ang) * spd * ssec;
      var spy = soy + Math.sin(ang) * spd * ssec + 0.5 * 120 * k * ssec * ssec;
      var tail = (4 + h2(si, 87) * 6) * k * (0.4 + 0.6 * env);
      var colS = si % 4 === 0 ? '#ffe15c' : si % 4 === 1 ? '#fff8e0' : si % 4 === 2 ? '#7ef0e0' : '#ffb07a';
      polyline(ctx, [[spx - Math.cos(ang) * tail, spy - Math.sin(ang) * tail * 0.55], [spx, spy]], colS, Math.max(1, 1.25 * k), env * gFade * 0.9);
      rect(ctx, spx - k, spy - k, Math.max(1, 2.2 * k), Math.max(1, 2.2 * k), '#ffffff', env * gFade);
    }

    /* 4. fading embers lifting away */
    for (var ei = 0; ei < 26; ei++) {
      var es = 0.40 + h2(ei, 91) * 0.24;
      var el = 0.34 + h2(ei, 96) * 0.06;
      var eloc = (p - es) / el;
      if (eloc <= 0 || eloc >= 1) continue;
      var eenv = Math.sin(Math.PI * eloc);
      if (eenv < 0.03) continue;
      var eox = x + ((h2(ei, 92) - 0.5) * 48) * k;
      var eoy = y - (8 + h2(ei, 93) * 44) * k;
      var drift = (h2(ei, 94) - 0.5) * 22 * k;
      var epx = eox + drift * eloc + Math.sin(eloc * 4.2 + ei) * 3.5 * k;
      var epy = eoy - (22 + h2(ei, 95) * 30) * k * eloc;
      var ecol = ei % 4 === 0 ? '#ffe15c' : ei % 4 === 1 ? '#ffb07a' : ei % 4 === 2 ? '#fff2b0' : '#7ef0e0';
      var esz = (1.1 + h2(ei, 97) * 1.3) * k;
      circle(ctx, epx, epy, esz * 2.1, ecol, null, 0, eenv * gFade * 0.14);
      rect(ctx, epx, epy, Math.max(1, esz), Math.max(1, esz), ecol, eenv * gFade * 0.9);
    }
    return true;
  }

  function setupBlit(ctx, alpha) {
    try { ctx.globalAlpha = alpha; } catch (e) {}
    try { ctx.imageSmoothingEnabled = false; } catch (e) {}
  }

  /* cache a fast row lookup for death cells */
  function cellAt(cells, bx, by) {
    if (!cells._lookup) {
      var map = {};
      for (var i = 0; i < cells.length; i++) map[cells[i].bx + ',' + cells[i].by] = cells[i];
      cells._lookup = map;
    }
    return cells._lookup[bx + ',' + by] || null;
  }

  /* ------------------------------------------------------------------ *
   *  Death choreography — Tidekeeper
   * ------------------------------------------------------------------ */
  function drawDissolveWave(ctx, x, y, t, k, w, local, alpha, formScale) {
    var env = Math.pow(Math.sin(Math.PI * clamp(local, 0, 1)), 1.15);
    if (env < 0.025) return;
    var dir = w % 2 === 0 ? 1 : -1;
    var width = (46 + 76 * local) * k;
    var height = (19 + 14 * Math.sin(Math.PI * local)) * k;
    var cx = x + dir * ((w * 6 - 12) + 26 * local) * k;
    var baseY = y - (13 + 25 * local) * k;
    var phase = local * 3.2 + w * 1.7;
    var pts = crestSpine(cx, baseY, width, height, phase, dir);
    var thin = 1 - 0.45 * local;
    var lw = Math.max(1.5, 6.2 * k * thin);
    polyline(ctx, pts, '#123764', lw + 1.5 * k, alpha * env * 0.7);
    polyline(ctx, pts, '#2e86d8', lw * 0.66, alpha * env * 0.8);
    polyline(ctx, pts, '#b8f0ff', lw * 0.34, alpha * env * 0.88);
    polyline(ctx, pts, '#ffffff', Math.max(1, lw * 0.16), alpha * env * 0.85);

    /* foam breaks off the crest and drifts upward/outward */
    for (var i = 0; i < 15; i++) {
      var idx = Math.min(pts.length - 1, Math.floor(h2(i, 201 + w) * (pts.length - 1)));
      var p = pts[idx];
      var da = -0.9 + h2(i, 202 + w) * 2.0 + (dir > 0 ? 0 : Math.PI);
      var dist = local * (8 + h2(i, 203 + w) * 19) * k;
      var fx = p[0] + Math.cos(da) * dist;
      var fy = p[1] + Math.sin(da) * dist * 0.75 - local * 5 * k;
      var fr = (1.2 + h2(i, 204 + w) * 1.8) * k * (1 - 0.35 * local);
      var fa = alpha * env * (0.65 + 0.3 * h2(i, 205 + w));
      circle(ctx, fx, fy, fr * 1.3, '#5ac8f0', null, 0, fa * 0.45);
      circle(ctx, fx, fy, fr, '#f0fbff', null, 0, fa);
      if (local > 0.45) {
        rect(ctx, fx + Math.cos(da) * fr * 1.6, fy + Math.sin(da) * fr * 1.6, Math.max(1, 1.4 * k), Math.max(1, 1.4 * k), '#ffffff', fa * 0.8);
      }
    }
  }

  function drawFoamSpray(ctx, x, y, p, k, alpha) {
    for (var i = 0; i < 30; i++) {
      var spawn = 0.10 + h2(i, 111) * 0.36;
      var life = 0.24 + h2(i, 112) * 0.20;
      var loc = (p - spawn) / life;
      if (loc <= 0 || loc >= 1) continue;
      var env = Math.sin(Math.PI * loc);
      if (env < 0.03) continue;
      var dir = h2(i, 113) < 0.5 ? -1 : 1;
      var ox = x + ((h2(i, 114) - 0.5) * 62) * k;
      var oy = y - (15 + h2(i, 115) * 55) * k;
      var sweep = (30 + h2(i, 116) * 42) * k;
      var lift = (15 + h2(i, 117) * 25) * k;
      var bend = (8 + h2(i, 118) * 12) * k;
      function at(u) {
        var eu = u < 0 ? 0 : (u > 1 ? 1 : u);
        var se = eu * eu * (3 - 2 * eu);
        return [
          ox + dir * sweep * se,
          oy - lift * Math.sin(se * Math.PI) + bend * se * se
        ];
      }
      var col = i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#d8fbff' : '#7ef0e0';
      /* luminous curved trail */
      for (var j = 5; j >= 1; j--) {
        var u = loc - j * 0.055;
        if (u <= 0) continue;
        var q = at(u);
        var tr = (2.6 + h2(i, 119) * 1.8) * k * (1 - j * 0.13) * (0.4 + 0.6 * env);
        circle(ctx, q[0], q[1], tr * 1.5, '#5ac8f0', null, 0, env * alpha * 0.18 * (1 - j * 0.12));
        circle(ctx, q[0], q[1], tr, col, null, 0, env * alpha * 0.60 * (1 - j * 0.12));
      }
      var head = at(loc);
      var hr = (3.0 + h2(i, 120) * 2.2) * k * (0.75 + 0.35 * Math.sin(Math.PI * loc));
      circle(ctx, head[0], head[1], hr * 1.9, '#5ac8f0', null, 0, env * alpha * 0.20);
      circle(ctx, head[0], head[1], hr, col, null, 0, env * alpha * 0.92);
      rect(ctx, head[0] - hr * 0.35, head[1] - hr * 0.35, Math.max(1, hr * 0.55), Math.max(1, hr * 0.55), '#ffffff', env * alpha);
    }
  }

  function drawTideBubblesDeath(ctx, x, y, p, k, alpha) {
    for (var i = 0; i < 30; i++) {
      var spawn = 0.10 + h2(i, 121) * 0.52;
      var life = 0.24 + h2(i, 122) * 0.17;
      var loc = (p - spawn) / life;
      if (loc <= 0 || loc >= 1) continue;
      var env = Math.sin(Math.PI * loc);
      if (env < 0.03) continue;
      var ox = x + ((h2(i, 123) - 0.5) * 88) * k;
      var oy = y - (6 + h2(i, 124) * 56) * k;
      var bx = ox + (h2(i, 125) - 0.5) * 46 * k * loc + Math.sin(loc * 7.5 + i) * 4 * k;
      var by = oy - (20 + h2(i, 126) * 38) * k * loc;
      var r = (1.7 + h2(i, 127) * 2.5) * k * (0.45 + 0.65 * Math.sin(Math.PI * loc));
      var a = env * alpha * 0.9;
      if (loc > 0.82) {
        /* pop into a foam ring */
        var pr = r * (1.3 + (loc - 0.82) * 2.5);
        ringArc(ctx, bx, by, pr, 0, TAU, '#f0fbff', Math.max(1, 1.2 * k), a);
        ringArc(ctx, bx, by, pr * 0.72, 0, TAU, '#7ef0e0', Math.max(1, k), a * 0.75);
      } else {
        bubble(ctx, bx, by, r, a, 0, i);
      }
    }
  }

  function drawTideDeath(ctx, id, x, y, pose, t, p, form, scale) {
    var k = scale / 2;
    var sample = getSample(id, pose);
    if (!sample || !sample.canvas) return false;
    var gFade = 1 - smooth(0.74, 1, p);
    if (gFade <= 0.001) return true;

    var swell = Math.sin(clamp(p / 0.18, 0, 1) * Math.PI);
    var wobX = Math.sin(p * 34) * 1.1 * (1 - clamp(p / 0.2, 0, 1)) * k + 3.5 * swell * k;
    var wobY = -2.2 * swell * k;

    /* soft core glow while dissolving */
    var coreA = 1 - smooth(0.0, 0.42, p);
    if (coreA > 0.02) {
      var cy = y + wobY - 18 * scale;
      circle(ctx, x + wobX, cy, 18 * k, '#2e86d8', null, 0, 0.12 * coreA);
      circle(ctx, x + wobX, cy, 9.5 * k, '#5ac8f0', null, 0, 0.18 * coreA);
    }

    /* 1. expanding dissolving waves behind the breaking body */
    for (var w = 0; w < 4; w++) {
      var start = 0.12 + w * 0.065;
      var dur = 0.52 + (w % 2) * 0.07;
      var loc = (p - start) / dur;
      if (loc > 0 && loc < 1) drawDissolveWave(ctx, x, y, t, k, w, loc, gFade, scale);
    }

    /* 2. sampled sprite cells dissolve into sweeping droplets */
    var cells = getCells(sample, id);
    var dxBase = x - 22 * scale + wobX;
    var dyBase = y - 40 * scale + wobY;
    var alpha0 = ctx.globalAlpha;
    var sv = save(ctx);
    setupBlit(ctx, gFade);
    var rowMap = {};
    for (var ci0 = 0; ci0 < cells.length; ci0++) {
      var cc = cells[ci0];
      if (!rowMap[cc.by]) rowMap[cc.by] = {};
      rowMap[cc.by][cc.bx] = cc;
    }
    for (var by = 0; by < 40; by += 2) {
      var row = rowMap[by];
      if (!row) continue;
      var runStart = -1;
      for (var bx = 0; bx <= 44; bx += 2) {
        var cell = bx < 44 ? row[bx] : null;
        var intact = false;
        if (cell) {
          if (cell._td === undefined) {
            cell._td = 0.10 + 0.20 * Math.abs((bx + 1 - 22) / 22) + 0.08 * ((40 - by) / 40) + 0.10 * h2((bx >> 1) * 17 + (by >> 1) * 53, 101);
          }
          intact = p <= cell._td;
        }
        if (intact) {
          if (runStart < 0) runStart = bx;
        } else if (runStart >= 0) {
          try { ctx.drawImage(sample.canvas, runStart, by, bx - runStart, 2,
            Math.round(dxBase + runStart * scale), Math.round(dyBase + by * scale),
            Math.round((bx - runStart) * scale), Math.round(2 * scale)); } catch (e) {}
          runStart = -1;
        }
      }
    }
    restore(ctx, sv);
    try { ctx.globalAlpha = alpha0; } catch (e) {}

    /* detached water-coloured cells sweep outwards like a breaking wave */
    var foamA = [214, 250, 255], foamB = [126, 240, 224];
    for (var i = 0; i < cells.length; i++) {
      var c = cells[i];
      if (c._td === undefined) {
        c._td = 0.10 + 0.20 * Math.abs((c.bx + 1 - 22) / 22) + 0.08 * ((40 - c.by) / 40) + 0.10 * h2((c.bx >> 1) * 17 + (c.by >> 1) * 53, 101);
      }
      if (p <= c._td) continue;
      var dt = p - c._td;
      var tsec = dt * 1.7;
      var side = ((c.bx + 1) - 22) / 22;
      var dir = side >= 0 ? 1 : -1;
      var ox = dxBase + c.bx * scale;
      var oy = dyBase + c.by * scale;
      var vx = (side * 34 + dir * 14) * k;
      var vy = (-26 - h2(i, 128) * 26) * k;
      var wob = Math.sin(tsec * 6.2 + i * 1.37) * 6 * k * clamp(tsec * 2.2, 0, 1);
      var px = ox + vx * tsec + wob;
      var py = oy + vy * tsec + 0.5 * 70 * k * tsec * tsec;
      var life = (1 - smooth(0.20, 0.50, dt)) * gFade;
      if (life <= 0.015) continue;
      var shrink = 1 - 0.38 * clamp(tsec / 0.7, 0, 1);
      var sz = Math.max(1, Math.round(2 * scale * shrink));
      var target = i % 2 ? foamA : foamB;
      var base = [c.r, c.g, c.b];
      var mix = clamp(tsec / 0.32, 0, 1);
      var col = rgbCss(mixRgb(base, target, mix)[0], mixRgb(base, target, mix)[1], mixRgb(base, target, mix)[2]);
      rect(ctx, px, py, sz, sz, col, life * (c.a / 255));
      if (tsec < 0.24 && i % 4 === 0) {
        rect(ctx, px + Math.round(k), py - Math.round(k), Math.max(1, Math.round(k)), Math.max(1, Math.round(k)), '#ffffff', life);
      }
    }

    /* 3. sweeping luminous foam spray */
    drawFoamSpray(ctx, x, y, p, k, gFade);

    /* 4. dissolving waves in front */
    for (var w2 = 0; w2 < 2; w2++) {
      var st = 0.22 + w2 * 0.09;
      var du = 0.48;
      var lo = (p - st) / du;
      if (lo > 0 && lo < 1) drawDissolveWave(ctx, x, y + 4 * k, t, k, w2 + 4, lo, gFade * 0.92, scale);
    }

    /* 5. rising bubbles and foam pops */
    drawTideBubblesDeath(ctx, x, y, p, k, gFade);
    return true;
  }

  /* ------------------------------------------------------------------ *
   *  Last-resort death (no offscreen sampling at all)
   * ------------------------------------------------------------------ */
  function fallbackDeath(ctx, id, x, y, pose, t, p, form, scale, style) {
    var k = scale / 2, gFade = 1 - smooth(0.7, 1, p);
    if (gFade <= 0.001) return;
    var u = clamp(p / 0.26, 0, 1);
    var lurch = style === 'iron' ? -7 * Math.sin(u * Math.PI) * k : 0;
    var wobX = style === 'tide' ? Math.sin(clamp(p / 0.18, 0, 1) * Math.PI) * 3.5 * k : 0;
    var wobY = style === 'tide' ? -2.2 * Math.sin(clamp(p / 0.18, 0, 1) * Math.PI) * k : -1.6 * Math.sin(u * Math.PI) * k;

    if (style === 'tide') {
      for (var w = 0; w < 4; w++) {
        var lo = (p - (0.12 + w * 0.065)) / 0.55;
        if (lo > 0 && lo < 1) drawDissolveWave(ctx, x, y, t, k, w, lo, gFade, scale);
      }
    }

    /* live base translated and fading for the first half */
    var bodyA = gFade * (1 - smooth(style === 'tide' ? 0.18 : 0.20, style === 'tide' ? 0.62 : 0.58, p));
    if (bodyA > 0.02) {
      var sv = save(ctx);
      if (root.FoeArt && typeof root.FoeArt.draw === 'function' && typeof ctx.translate === 'function' && typeof ctx.scale === 'function') {
        setAlpha(ctx, bodyA);
        try { ctx.imageSmoothingEnabled = false; } catch (e) {}
        ctx.translate(x + lurch + wobX, y + wobY);
        ctx.scale(scale, scale);
        try { root.FoeArt.draw(ctx, id, 0, 0, pose, t); } catch (e) {}
      }
      restore(ctx, sv);
      var lx = x + lurch + wobX, ly = y + wobY;
      pixelEllipse(ctx, lx, ly - 16 * scale, 20 * scale, 14 * scale, style === 'tide' ? '#2e86d8' : '#64789c', bodyA * 0.55);
    }

    if (style === 'iron') {
      for (var i = 0; i < 56; i++) {
        var spawn = h2(i, 301) * 0.42;
        if (p <= spawn) continue;
        var ts = (p - spawn) * 1.7;
        var ox = x + ((h2(i, 302) - 0.5) * 58) * k;
        var oy = y - (10 + h2(i, 303) * 54) * k;
        var vx = (h2(i, 304) - 0.5) * 90 * k;
        var vy = (-20 - h2(i, 305) * 44) * k;
        var px = ox + vx * ts, py = oy + vy * ts + 0.5 * 150 * k * ts * ts;
        var a = gFade * (1 - smooth(0.25, 0.62, p - spawn));
        if (a <= 0.02) continue;
        var col = i % 3 === 0 ? '#93a8c8' : i % 3 === 1 ? '#64789c' : '#ffd35a';
        rect(ctx, px, py, Math.max(2, 2.4 * k), Math.max(2, 2.4 * k), col, a);
      }
    } else {
      drawFoamSpray(ctx, x, y, p, k, gFade);
      drawTideBubblesDeath(ctx, x, y, p, k, gFade);
    }

    if (style === 'iron') {
      for (var e = 0; e < 22; e++) {
        var es = 0.40 + h2(e, 91) * 0.24;
        var el = (p - es) / 0.36;
        if (el <= 0 || el >= 1) continue;
        var env = Math.sin(Math.PI * el);
        var ex = x + (h2(e, 92) - 0.5) * 48 * k + Math.sin(el * 4 + e) * 3 * k;
        var ey = y - (10 + h2(e, 93) * 44) * k - el * 40 * k;
        rect(ctx, ex, ey, Math.max(1, 2 * k), Math.max(1, 2 * k), e % 2 ? '#ffe15c' : '#ffb07a', env * gFade * 0.85);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Main entry
   * ------------------------------------------------------------------ */
  function drawBoss(ctx, id, x, y, pose, t, presentation, form, death) {
    if (!ctx || typeof ctx.fillRect !== 'function') return false;
    if (id === null || id === undefined || id === '') return false;
    id = String(id);

    var style = '';
    if (presentation && presentation.style === 'iron') style = 'iron';
    else if (presentation && presentation.style === 'tide') style = 'tide';
    else if (id === 'warden') style = 'iron';
    else if (id === 'tidekeeper') style = 'tide';
    else if (presentation && typeof presentation === 'object' && (presentation.beats || presentation.intro || presentation.victory)) {
      style = 'iron';
    }

    var known = id === 'warden' || id === 'tidekeeper';
    if (!known && !style) return false;
    if (!known && !(root.FoeArt && typeof root.FoeArt.draw === 'function')) return false;
    if (!style) style = 'iron';

    var scale = 2;
    if (presentation && presentation.scale !== undefined && presentation.scale !== null) {
      var sn = Number(presentation.scale);
      if (isFinite(sn) && sn > 0) scale = clamp(sn, 1, 3);
    }

    var fm = Number(form);
    if (!isFinite(fm)) fm = 1;
    fm = clamp(Math.floor(fm), 1, 3);

    var p = pose === 'attack' || pose === 'hit' || pose === 'down' ? pose : 'idle';
    x = Number(x); y = Number(y);
    if (!isFinite(x)) x = 0;
    if (!isFinite(y)) y = 0;
    x = Math.round(x); y = Math.round(y);
    t = Number(t);
    if (!isFinite(t)) t = 0;
    if (t < 0) t = 0;

    var dp = null;
    if (death !== null && death !== undefined && death !== false) {
      var dn = Number(death);
      if (isFinite(dn)) dp = clamp(dn, 0, 1);
    }
    if (dp !== null && dp >= 0.9995) return true; /* fully faded, handled */

    var deathPose = (dp !== null && p === 'down') ? 'hit' : p;

    var sv = save(ctx);
    if (typeof ctx.beginPath === 'function' && typeof ctx.rect === 'function' && typeof ctx.clip === 'function') {
      try {
        ctx.beginPath();
        ctx.rect(LEFT, TOP, RIGHT - LEFT, BOTTOM - TOP);
        ctx.clip();
      } catch (e) {}
    }
    try { ctx.imageSmoothingEnabled = false; } catch (e) {}

    try {
      if (dp !== null) {
        var done = false;
        if (style === 'iron') done = drawIronDeath(ctx, id, x, y, deathPose, t, dp, fm, scale);
        else done = drawTideDeath(ctx, id, x, y, deathPose, t, dp, fm, scale);
        if (!done) fallbackDeath(ctx, id, x, y, deathPose, t, dp, fm, scale, style);
      } else if (style === 'iron') {
        if (fm >= 3) wardenBack(ctx, x, y, t, scale);
        drawLiveSprite(ctx, id, x, y, p, t, fm, style, scale);
        var sample = null;
        if (fm >= 3) sample = getSample(id, p);
        wardenFront(ctx, x, y, t, fm, scale, sample);
      } else {
        tideBack(ctx, x, y, t, fm, scale);
        drawLiveSprite(ctx, id, x, y, p, t, fm, style, scale);
        tideFront(ctx, x, y, t, fm, scale);
      }
    } finally {
      restore(ctx, sv);
    }
    return true;
  }

  var BossArt = { draw: drawBoss };
  if (root) root.BossArt = BossArt;
  if (typeof module !== 'undefined' && module.exports) module.exports = BossArt;
})();
