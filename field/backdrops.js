/* Tower of Tides — battle backdrops
   Classic script. Exposes window.BattleScene = { draw(ctx, map, t) }.

   Full 256 x 240 original pixel art, drawn with hard-edged rectangles only.
   Combatants stand with feet at y = 130; y = 144..239 sits behind the panel.
   wild  : pine forest clearing, distant mountains, stream and stone bridge
   f1    : mossy overgrown ruins and ivy
   f2    : flooded stone chambers
   f3    : ancient barracks with crossed banners
   f4    : arcane laboratory
   f5 or any other map: Sanctuary.draw(ctx, t, false, 0)

   No external files, fonts, audio or libraries. t is seconds.              */
(function (root) {
  'use strict';

  var W = 256, H = 240;
  var TWO_PI = Math.PI * 2;

  /* ================================================================
   *  Small raster helpers (integer fills only, clipped to the canvas)
   * ================================================================ */
  function hash(x, y, s) {
    var n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }

  function mod(a, n) { return ((a % n) + n) % n; }

  function rect(g, x, y, w, h, c) {
    x = Math.round(x); y = Math.round(y); w = Math.round(w); h = Math.round(h);
    if (x < 0) { w += x; x = 0; }
    if (y < 0) { h += y; y = 0; }
    if (x + w > W) w = W - x;
    if (y + h > H) h = H - y;
    if (w <= 0 || h <= 0) return;
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  }

  function px(g, x, y, c) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    g.fillStyle = c;
    g.fillRect(x, y, 1, 1);
  }

  /* Solid ellipse, scanline spans. */
  function ellipse(g, cx, cy, rx, ry, c) {
    rx = Math.round(rx); ry = Math.round(ry);
    if (rx < 0 || ry < 0) return;
    cx = Math.round(cx); cy = Math.round(cy);
    for (var dy = -ry; dy <= ry; dy++) {
      var q = 1 - (ry === 0 ? 0 : (dy * dy) / (ry * ry));
      var half = Math.floor(rx * Math.sqrt(Math.max(0, q)));
      rect(g, cx - half, cy + dy, half * 2 + 1, 1, c);
    }
  }

  function circleOutline(g, cx, cy, r, c) {
    if (r <= 0) return;
    cx = Math.round(cx); cy = Math.round(cy);
    var steps = Math.max(16, Math.round(r * 6.6));
    for (var i = 0; i < steps; i++) {
      var a = (i / steps) * TWO_PI;
      px(g, cx + Math.round(Math.cos(a) * r), cy + Math.round(Math.sin(a) * r), c);
    }
  }

  function linePx(g, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    var err = dx + dy;
    for (var i = 0; i < 600; i++) {
      px(g, x0, y0, c);
      if (x0 === x1 && y0 === y1) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  /* 1px checker dither across one row (classic banded gradient seam). */
  function ditherRow(g, y, c, phase) {
    if (y < 0 || y >= H) return;
    var x = ((y + (phase || 0)) & 1);
    g.fillStyle = c;
    for (; x < W; x += 2) g.fillRect(x, y, 1, 1);
  }

  /* 50% checker dither inside an ellipse: soft light, shadow and glow patches. */
  function ditherEllipse(g, cx, cy, rx, ry, c, phase) {
    if (rx <= 0 || ry <= 0) return;
    cx = Math.round(cx); cy = Math.round(cy);
    for (var dy = -ry; dy <= ry; dy++) {
      var y = cy + dy;
      if (y < 0 || y >= H) continue;
      var q = 1 - (dy * dy) / (ry * ry);
      var half = Math.floor(rx * Math.sqrt(Math.max(0, q)));
      var a = Math.max(0, cx - half), b = Math.min(W - 1, cx + half);
      if (a > b) continue;
      g.fillStyle = c;
      for (var x = a + (((a + y + (phase || 0)) & 1) ? 1 : 0); x <= b; x += 2) g.fillRect(x, y, 1, 1);
    }
  }

  /* 25% dither inside an ellipse: softer light and shadow patches. */
  function sparseEllipse(g, cx, cy, rx, ry, c, phase) {
    if (rx <= 0 || ry <= 0) return;
    cx = Math.round(cx); cy = Math.round(cy);
    for (var dy = -ry; dy <= ry; dy++) {
      var y = cy + dy;
      if (y < 0 || y >= H || ((y + (phase || 0)) & 1) !== 0) continue;
      var q = 1 - (dy * dy) / (ry * ry);
      var half = Math.floor(rx * Math.sqrt(Math.max(0, q)));
      var a = Math.max(0, cx - half), b = Math.min(W - 1, cx + half);
      if (a > b) continue;
      g.fillStyle = c;
      for (var x = a + (((a + y + (phase || 0)) & 1) ? 1 : 0); x <= b; x += 2) g.fillRect(x, y, 1, 1);
    }
  }

  function arcPixels(g, cx, cy, r, a0, a1, c) {
    var steps = Math.max(1, Math.round(Math.abs(a1 - a0) * r));
    for (var i = 0; i <= steps; i++) {
      var a = a0 + (a1 - a0) * (i / steps);
      px(g, cx + Math.round(Math.cos(a) * r), cy + Math.round(Math.sin(a) * r), c);
    }
  }

  /* Irregular ashlar masonry inside a rectangle. */
  function paintWall(g, x0, y0, x1, y1, rowH, cols, mortar, hi, shade, seed) {
    rect(g, x0, y0, x1 - x0, y1 - y0, mortar);
    var row = 0, y, bh, off, x, i, w, xa, xb, c, hv;
    for (y = y0; y < y1; y += rowH, row++) {
      bh = Math.min(rowH, y1 - y);
      off = Math.floor(hash(seed, row, 41) * 20);
      x = x0 - off;
      i = 0;
      while (x < x1 && i < 40) {
        w = 18 + Math.floor(hash(seed, row, 100 + i) * 17);
        xa = Math.max(x0, x + 1);
        xb = Math.min(x1, x + w);
        if (xb - xa > 2 && bh > 2) {
          hv = hash(seed, row, 200 + i);
          c = cols[Math.floor(hv * cols.length)];
          rect(g, xa, y + 1, xb - xa, bh - 2, c);
          if (hash(seed, row, 300 + i) > 0.3) rect(g, xa, y + 1, xb - xa, 1, hi);
          if (bh > 4 && hash(seed, row, 400 + i) > 0.62) rect(g, xa, y + bh - 2, xb - xa, 1, shade);
        }
        x += w;
        i++;
      }
    }
  }

  /* Row of stone slabs: cells separated by 1px joints, beveled individually. */
  function paintSlabs(g, y0, y1, cols, hi, joint, shade, seed, minW, maxW) {
    var h = y1 - y0;
    if (h < 3) return;
    rect(g, 0, y0, W, h, joint);
    var x = -Math.floor(hash(seed, 7, 33) * maxW);
    var i = 0, w, xa, xb, c, nx, ny, guard = 0;
    while (x < W && guard++ < 80) {
      w = minW + Math.floor(hash(seed, i, 34) * (maxW - minW + 1));
      xa = Math.max(0, x);
      xb = Math.min(W, x + w - 1);
      if (xb - xa > 2) {
        c = cols[Math.floor(hash(seed, i, 35) * cols.length)];
        rect(g, xa, y0 + 1, xb - xa, h - 2, c);
        rect(g, xa, y0 + 1, xb - xa, 1, hi);
        if (h > 5) rect(g, xa, y1 - 2, xb - xa, 1, shade);
        if (hash(seed, i, 36) > 0.7) {
          nx = xa + 3 + Math.floor(hash(seed, i, 37) * Math.max(1, xb - xa - 8));
          ny = y0 + 3 + Math.floor(hash(seed, i, 38) * Math.max(1, h - 6));
          rect(g, nx, ny, 3, 1, shade);
        }
      }
      x += w;
      i++;
    }
  }

  function drawMoss(g, cx, cy, rx, ry, seed, pal) {
    if (!pal) pal = ['#346b4b', '#4a8a55', '#69b062', '#9ad986'];
    var i, n = 3 + (seed % 3), ang, dx, dy, lr;
    ellipse(g, cx, cy, Math.max(1, rx), Math.max(1, ry), pal[0]);
    for (i = 0; i < n; i++) {
      ang = hash(seed, i, 801) * TWO_PI;
      dx = Math.round(Math.cos(ang) * rx * 0.55);
      dy = Math.round(Math.sin(ang) * ry * 0.55);
      lr = Math.max(1, Math.round(Math.min(rx, ry) * (0.45 + hash(seed, i, 802) * 0.35)));
      ellipse(g, cx + dx, cy + dy, lr, Math.max(1, Math.round(lr * (ry / Math.max(1, rx)) + 0.4)), pal[1]);
    }
    ellipse(g, cx - Math.round(rx * 0.28), cy - Math.round(ry * 0.28), Math.max(1, Math.round(rx * 0.45)), Math.max(1, Math.round(ry * 0.45)), pal[2]);
    px(g, cx - Math.round(rx * 0.38), cy - Math.round(ry * 0.48), pal[3]);
    for (i = 0; i < 6; i++) {
      ang = hash(seed, i, 803) * TWO_PI;
      px(g, cx + Math.round(Math.cos(ang) * (rx + 1)), cy + Math.round(Math.sin(ang) * (ry + 1)), pal[0]);
    }
  }

  function drawTuft(g, x, y, seed, dark, mid, light) {
    var r = seed % 3;
    px(g, x, y, dark); px(g, x, y - 1, mid); px(g, x, y - 2, light);
    if (r !== 1) { px(g, x - 2, y, dark); px(g, x - 2, y - 1, mid); px(g, x - 1, y - 1, light); }
    if (r !== 0) { px(g, x + 2, y, dark); px(g, x + 2, y - 1, mid); px(g, x + 1, y - 1, mid); px(g, x + 3, y - 2, light); }
    if (r === 2) { px(g, x - 1, y - 2, mid); px(g, x + 1, y - 3, light); }
  }

  function drawFlower(g, x, y, petal, center) {
    px(g, x, y, center);
    px(g, x - 1, y, petal); px(g, x + 1, y, petal); px(g, x, y - 1, petal); px(g, x, y + 1, petal);
    px(g, x, y + 2, '#2f6b46'); px(g, x, y + 3, '#24573c');
  }

  /* ================================================================
   *  WILD — Whispering Woods clearing
   * ================================================================ */
  var PINE_FAR = { o: '#22515c', d: '#2a6468', m: '#347a74', l: '#4a9384', h: '#7cbba0', trunk: '#2c4a50' };
  var PINE_MID = { o: '#163d30', d: '#1e5040', m: '#296a4a', l: '#3c8a56', h: '#74c274', trunk: '#392920', trunkL: '#694a32', trunkD: '#20150f' };
  var PINE_BIG = { o: '#0e2c23', d: '#153d2b', m: '#1e5437', l: '#2b7244', h: '#55a35c', trunk: '#3a2820', trunkL: '#735036', trunkD: '#1a110e' };

  function drawPine(g, cx, baseY, h, pal, seed, big) {
    cx = Math.round(cx); baseY = Math.round(baseY); h = Math.max(6, Math.round(h));
    var trunkH = Math.max(2, Math.round(h * (big ? 0.15 : 0.14)));
    var tw = Math.max(1, Math.round(h * (big ? 0.065 : 0.09)));
    var tx = cx - Math.floor(tw / 2);
    rect(g, tx, baseY - trunkH, tw, trunkH, pal.trunk || pal.d);
    if (tw >= 2) rect(g, tx, baseY - trunkH, Math.max(1, tw - 2), trunkH, pal.trunkL || pal.m);
    if (tw >= 4) rect(g, tx + tw - 1, baseY - trunkH, 1, trunkH, pal.trunkD || pal.o);

    var top = baseY - h, bot = baseY - trunkH;
    var ch = Math.max(3, bot - top);
    var maxHalf = Math.max(2, Math.round(h * (big ? 0.33 : 0.34)));
    var tiers = big ? 6 : (h > 28 ? 4 : (h > 18 ? 3 : 2));
    var y, row, t, seg, k, p, startHalf, endHalf, hw, x0, w, sw, lw, hw2, jit;
    for (y = 0; y < ch; y++) {
      t = y / Math.max(1, ch - 1);
      seg = t * tiers; k = Math.floor(seg); if (k >= tiers) k = tiers - 1;
      p = seg - k;
      startHalf = 1 + Math.round((maxHalf - 1) * (k / tiers) * 0.72);
      endHalf = 1 + Math.round((maxHalf - 1) * ((k + 1) / tiers));
      if (k === tiers - 1) endHalf = maxHalf;
      hw = startHalf + Math.round((endHalf - startHalf) * p);
      jit = hash(seed, y + k * 7, 501);
      if (p > 0.7 && jit > 0.45) hw += 1;
      hw = Math.max(1, hw);
      row = top + y;
      x0 = cx - hw; w = hw * 2 + 1;
      rect(g, x0, row, w, 1, pal.d);
      sw = Math.max(1, Math.round(w * 0.22));
      rect(g, cx + hw - sw + 1, row, sw, 1, pal.o);
      lw = Math.max(1, Math.round(w * 0.45));
      rect(g, x0 + 1, row, Math.max(1, lw - 1), 1, pal.m);
      hw2 = Math.max(1, Math.round(w * 0.17));
      rect(g, x0 + 1, row, Math.min(hw, hw2), 1, pal.h);
      if (k > 0 && p < 0.16) rect(g, x0 + 2, row, Math.max(1, lw - 1), 1, pal.o);
      if (p > 0.82) {
        px(g, cx - hw - 1, row, pal.h);
        if (hw > 3) px(g, cx + hw + 1, row, pal.o);
      }
    }
    px(g, cx, top, pal.h);
    if (h > 14) px(g, cx - 1, top + 2, pal.h);
    if (!big) rect(g, cx - Math.max(2, Math.round(h * 0.1)), baseY, Math.max(5, Math.round(h * 0.2)), 1, pal.o);
  }

  function drawCloud(g, x, y, w, h) {
    var body = '#eef7fb', hi = '#ffffff', shade = '#b9d6e8', deep = '#8fb4d2';
    x = Math.round(x); y = Math.round(y);
    ellipse(g, x + w * 0.5, y + h * 0.74, w * 0.40, h * 0.24, deep);
    ellipse(g, x + w * 0.26, y + h * 0.67, w * 0.19, h * 0.25, shade);
    ellipse(g, x + w * 0.68, y + h * 0.65, w * 0.22, h * 0.27, shade);
    ellipse(g, x + w * 0.46, y + h * 0.52, w * 0.22, h * 0.33, shade);
    ellipse(g, x + w * 0.5, y + h * 0.63, w * 0.37, h * 0.22, body);
    ellipse(g, x + w * 0.26, y + h * 0.59, w * 0.18, h * 0.23, body);
    ellipse(g, x + w * 0.68, y + h * 0.57, w * 0.20, h * 0.25, body);
    ellipse(g, x + w * 0.45, y + h * 0.41, w * 0.21, h * 0.33, body);
    ellipse(g, x + w * 0.42, y + h * 0.34, w * 0.13, h * 0.16, hi);
    ellipse(g, x + w * 0.24, y + h * 0.51, w * 0.08, h * 0.10, hi);
    ellipse(g, x + w * 0.64, y + h * 0.47, w * 0.08, h * 0.10, hi);
    rect(g, x + w * 0.16, y + h * 0.80, w * 0.68, Math.max(1, Math.round(h * 0.08)), shade);
  }

  function drawBird(g, x, y, up, c) {
    px(g, x, y, c);
    px(g, x - 1, y - (up ? 1 : 0), c);
    px(g, x - 2, y - (up ? 1 : -1), c);
    px(g, x + 1, y - (up ? 1 : 0), c);
    px(g, x + 2, y - (up ? 1 : -1), c);
  }

  function rangeTop(peaks, x) {
    var best = 0, bi = -1, i, p, d, e;
    for (i = 0; i < peaks.length; i++) {
      p = peaks[i]; d = Math.abs(x - p[0]);
      if (d >= p[2]) continue;
      e = p[1] * (1 - d / p[2]);
      if (e > best) { best = e; bi = i; }
    }
    return [best, bi];
  }

  function drawRange(g, peaks, baseY, C) {
    var x, r, e, bi, p, top, lit, snowLine, edge, y0, y1;
    for (x = 0; x < W; x++) {
      r = rangeTop(peaks, x); e = r[0]; bi = r[1];
      if (bi < 0) continue;
      p = peaks[bi];
      top = Math.round(baseY - e);
      lit = x >= p[0];
      snowLine = C.snow ? p[1] * 0.64 : 9999;
      if (e > snowLine) {
        edge = top + Math.round(e - snowLine);
        rect(g, x, top, 1, edge - top, lit ? C.snow : C.snowShade);
        if (lit && e > p[1] * 0.84) rect(g, x, top, 1, Math.max(1, Math.round(e * 0.06)), C.snowHi);
        rect(g, x, edge, 1, baseY - edge, lit ? C.light : C.dark);
      } else {
        rect(g, x, top, 1, baseY - top, lit ? C.light : C.dark);
      }
      if (e > snowLine) px(g, x, top, lit ? C.snowHi || C.snow : C.snowShade);
      else px(g, x, top, lit ? C.rim : C.rimDark);
    }
  }

  var FAR_PEAKS = [[4, 27, 30], [58, 35, 36], [112, 24, 30], [176, 38, 38], [234, 28, 34], [276, 24, 32]];
  var NEAR_PEAKS = [[-8, 22, 38], [34, 27, 40], [82, 18, 34], [150, 22, 36], [204, 23, 34], [248, 29, 40], [286, 18, 34]];
  var FAR_ROCK = { light: '#7c9dc3', dark: '#5b7ca7', rim: '#abc5de', rimDark: '#4c6d99', snow: '#e8f2f8', snowShade: '#b9d2e6', snowHi: '#ffffff' };
  var NEAR_ROCK = { light: '#4f8189', dark: '#376571', rim: '#77a8a6', rimDark: '#2d5763', snow: null };

  var CLOUDS = [
    { x: 10, y: 4, w: 54, h: 17, v: 1.7 },
    { x: 98, y: 21, w: 34, h: 11, v: 1.15 },
    { x: 160, y: 7, w: 28, h: 10, v: 2.05 },
    { x: 228, y: 24, w: 20, h: 7, v: 1.45 }
  ];
  var BIRDS = [[82, 31, 0.0], [96, 25, 1.3], [67, 37, 2.4]];

  function cloudX(c, t) {
    var span = W + c.w + 24;
    return mod(c.x + t * c.v + c.w + 12, span) - c.w - 12;
  }

  /* Stream outline, in world pixels, flowing toward the viewer. */
  function streamCenter(y) {
    if (y <= 104) return 128;
    return 128 - (y - 104) * 0.085 + Math.sin((y - 104) * 0.05) * 3;
  }

  function streamHalf(y) {
    if (y < 72) return 0;
    if (y < 84) return 1 + (y - 72) * 0.28;
    if (y < 104) return 4.36 + (y - 84) * 0.28;
    if (y < 150) return 9.96 + (y - 104) * 0.2;
    return 19.16 + (y - 150) * 0.135;
  }

  function bridgeArchHalf(y) {
    if (y < 92 || y > 103) return -1;
    var k = (104 - y) / 12;
    return Math.max(1, Math.round(15 * Math.sqrt(Math.max(0, 1 - k * k))));
  }

  function drawStreamBase(g) {
    var y, c, hw, x0, x1, w;
    for (y = 72; y < H; y++) {
      c = streamCenter(y); hw = streamHalf(y);
      if (hw < 0.6) continue;
      x0 = Math.round(c - hw); x1 = Math.round(c + hw); w = x1 - x0 + 1;
      if (y > 102) {
        px(g, x0 - 1, y, '#3a6a50'); px(g, x1 + 1, y, '#3a6a50');
        if (y % 3 === 0) { px(g, x0 - 2, y, '#346049'); px(g, x1 + 2, y, '#346049'); }
        if (y % 5 === 0) {
          px(g, x0 - 2, y - 1, y % 10 === 0 ? '#86d17c' : '#5fae66');
          px(g, x1 + 2, y - 1, y % 10 === 5 ? '#86d17c' : '#5fae66');
        }
      }
      rect(g, x0, y, w, 1, '#184570');
      if (w > 2) rect(g, x0 + 1, y, w - 2, 1, '#225d8e');
      if (w > 6) rect(g, x0 + 2, y, w - 4, 1, '#2c75a8');
      if (w > 10) rect(g, x0 + 4, y, w - 8, 1, '#3a8bbd');
      if (w > 14) rect(g, x0 + 7, y, w - 14, 1, '#4a9ccb');
    }
  }

  function drawStoneBridge(g) {
    var y, hw, x, lx, rx, i, segs;
    var stoneD = '#5a6e71', stone = '#899b9b', stoneL = '#b8c6c0', stoneHi = '#dbe2d8', deep = '#3d5157';

    /* rear parapet wall and posts */
    rect(g, 92, 81, 73, 5, '#6f8387');
    rect(g, 92, 81, 73, 1, '#b6c4be');
    rect(g, 92, 82, 73, 2, '#859898');
    rect(g, 92, 85, 73, 1, '#566b6f');
    /* crenel posts */
    var posts = [[90, 9], [122, 11], [158, 9]];
    for (i = 0; i < posts.length; i++) {
      x = posts[i][0];
      rect(g, x, 76, posts[i][1], 10, deep);
      rect(g, x + 1, 77, posts[i][1] - 2, 8, '#98a9a7');
      rect(g, x + 1, 77, posts[i][1] - 2, 1, stoneHi);
      rect(g, x + 1, 78, 2, 6, stoneL);
      rect(g, x + posts[i][1] - 3, 79, 2, 6, '#687c80');
    }

    /* deck slab */
    rect(g, 88, 86, 81, 4, deep);
    rect(g, 89, 86, 79, 1, stoneHi);
    rect(g, 89, 87, 79, 1, stoneL);
    rect(g, 89, 88, 79, 1, '#839596');
    rect(g, 89, 89, 79, 1, stoneD);

    /* bridge body */
    rect(g, 92, 90, 73, 14, deep);
    rect(g, 93, 90, 71, 13, '#849695');
    rect(g, 93, 90, 71, 2, '#9baba8');
    /* masonry courses */
    rect(g, 93, 92, 71, 1, '#62767a');
    rect(g, 93, 96, 71, 1, '#5a6e72');
    rect(g, 93, 100, 71, 1, '#4c6065');
    for (i = 0; i < 7; i++) {
      x = 99 + i * 10 + (i % 2) * 2;
      if (x < 163) { px(g, x, 93, '#5f7377'); px(g, x, 94, '#6b7f82'); }
    }
    for (i = 0; i < 6; i++) {
      x = 104 + i * 11;
      if (x < 162 && (x < 112 || x > 144)) rect(g, x, 97, 1, 3, '#5c7074');
    }
    for (i = 0; i < 6; i++) {
      x = 98 + i * 12;
      if (x < 112 || x > 144) rect(g, x, 101, 1, 2, '#566a6e');
    }

    /* arch opening filled with dark water */
    for (y = 92; y <= 103; y++) {
      hw = bridgeArchHalf(y);
      lx = 128 - hw; rx = 128 + hw;
      rect(g, lx, y, rx - lx + 1, 1, y < 96 ? '#13365c' : (y < 100 ? '#1a476f' : '#215780'));
      rect(g, lx + 2, y, Math.max(1, rx - lx - 3), 1, y < 98 ? '#1c4d77' : '#286894');
      if (hw > 5) rect(g, 128 - Math.round(hw * 0.45), y, Math.max(1, Math.round(hw * 0.5)), 1, '#357ead');
    }
    /* voussoir ring around the arch */
    for (y = 91; y <= 103; y++) {
      hw = bridgeArchHalf(y);
      if (y === 91) {
        rect(g, 122, 91, 12, 1, '#b9c6c0');
        rect(g, 124, 90, 8, 1, '#d2dbd1');
        continue;
      }
      var ringC = (((y - 91) % 4) < 2) ? '#aab9b5' : '#92a4a3';
      rect(g, 128 - hw - 3, y, 3, 1, '#607479');
      rect(g, 128 + hw + 1, y, 3, 1, '#607479');
      rect(g, 128 - hw - 2, y, 2, 1, ringC);
      rect(g, 128 + hw + 1, y, 2, 1, ringC);
      px(g, 128 - hw - 2, y, '#c4d0ca');
      px(g, 128 + hw + 2, y, '#b3c1bd');
    }
    /* keystone */
    rect(g, 124, 88, 9, 7, '#50656a');
    rect(g, 125, 88, 7, 6, '#c5d0c9');
    rect(g, 125, 88, 2, 5, '#e2e8dc');
    rect(g, 130, 89, 2, 5, '#96a8a5');
    px(g, 128, 91, '#667b7e');

    /* footings */
    rect(g, 88, 101, 25, 4, '#465a60');
    rect(g, 88, 101, 25, 2, '#9fafac');
    rect(g, 88, 101, 25, 1, '#c3cfc8');
    rect(g, 88, 103, 25, 1, '#2e434b');
    rect(g, 143, 101, 25, 4, '#465a60');
    rect(g, 143, 101, 25, 2, '#9fafac');
    rect(g, 143, 101, 25, 1, '#c3cfc8');
    rect(g, 143, 103, 25, 1, '#2e434b');
    for (i = 0; i < 4; i++) {
      px(g, 93 + i * 6, 100, '#5e7276');
      px(g, 148 + i * 6, 100, '#5e7276');
      px(g, 96 + i * 5, 102, '#6a7f81');
    }

    /* moss and little vines over the stone */
    ellipse(g, 96, 87, 5, 2, '#3c7650');
    ellipse(g, 95, 86, 3, 2, '#5da05c');
    px(g, 94, 85, '#8ed07a'); px(g, 99, 88, '#8ed07a');
    ellipse(g, 154, 87, 5, 2, '#3c7650');
    ellipse(g, 155, 86, 3, 2, '#5da05c');
    px(g, 157, 85, '#8ed07a');
    rect(g, 94, 89, 1, 7, '#3c7650'); px(g, 93, 92, '#5da05c'); px(g, 95, 94, '#6fb868');
    rect(g, 161, 89, 1, 6, '#3c7650'); px(g, 162, 91, '#5da05c');
    rect(g, 125, 86, 4, 1, '#4f8f58'); px(g, 126, 85, '#8ed07a');
    ellipse(g, 108, 102, 4, 1, '#3c7650');
    ellipse(g, 150, 102, 4, 1, '#3c7650');
  }

  function drawStreamRock(g, cx, cy, r) {
    var dark = '#2d454f', mid = '#566e77', light = '#8ba3a4', hi = '#c6d8d0';
    cx = Math.round(cx); cy = Math.round(cy);
    ellipse(g, cx, cy + 1, r + 1, Math.max(1, Math.round(r * 0.55)), '#143c64');
    ellipse(g, cx, cy, r, Math.max(1, Math.round(r * 0.7)), dark);
    ellipse(g, cx, cy - 1, Math.max(1, r - 1), Math.max(1, Math.round(r * 0.55)), mid);
    ellipse(g, cx - 1, cy - 2, Math.max(1, Math.round(r * 0.5)), Math.max(1, Math.round(r * 0.3)), light);
    px(g, cx - Math.max(1, Math.round(r * 0.5)), cy - Math.max(1, Math.round(r * 0.5)) - 1, hi);
    if (r >= 2) {
      px(g, cx - r - 1, cy + 1, '#c7f3f5'); px(g, cx + r + 1, cy, '#9fe2ec');
      rect(g, cx - r + 1, cy + Math.round(r * 0.6), Math.max(2, r), 1, '#d8fbff');
    }
  }

  function drawReeds(g, x, y, seed) {
    var i, h, ox;
    for (i = 0; i < 3; i++) {
      ox = (i - 1) * 2 + Math.round((hash(seed, i, 651) - 0.5) * 2);
      h = 5 + Math.floor(hash(seed, i, 652) * 4);
      rect(g, x + ox, y - h, 1, h, i === 1 ? '#3d7c52' : '#2c6146');
      px(g, x + ox, y - h, '#7cbd72');
      if (i === 1) { rect(g, x + ox, y - h - 2, 1, 2, '#6b4a2e'); px(g, x + ox, y - h - 2, '#a6784a'); }
      if (i === 0) { px(g, x + ox - 1, y - h + 1, '#4f9460'); px(g, x + ox + 1, y - h + 2, '#4f9460'); }
    }
  }

  var WILD_ROCKS = [
    [106, -1, 3], [115, 1, 2], [127, -1, 3], [137, 1, 3], [145, -1, 2],
    [158, 1, 4], [172, -1, 3], [189, 1, 4], [207, -1, 4], [225, 1, 5], [236, -1, 3]
  ];
  var WILD_REEDS = [[111, -1, 1], [123, 1, 2], [140, -1, 3], [165, 1, 4], [183, -1, 5], [203, 1, 6]];

  function drawBush(g, cx, cy, rx, ry, seed, pal) {
    var i, ang, dx, dy, lr;
    ellipse(g, cx, cy, rx, ry, pal[0]);
    ellipse(g, cx - 1, cy - 1, Math.max(1, rx - 2), Math.max(1, ry - 1), pal[1]);
    ellipse(g, cx + rx * 0.42, cy - ry * 0.32, Math.max(1, rx * 0.46), Math.max(1, ry * 0.56), pal[1]);
    ellipse(g, cx - rx * 0.38, cy - ry * 0.42, Math.max(1, rx * 0.42), Math.max(1, ry * 0.52), pal[1]);
    ellipse(g, cx - rx * 0.42, cy - ry * 0.55, Math.max(1, rx * 0.26), Math.max(1, ry * 0.3), pal[2]);
    ellipse(g, cx + rx * 0.18, cy - ry * 0.58, Math.max(1, rx * 0.22), Math.max(1, ry * 0.25), pal[2]);
    px(g, cx - Math.round(rx * 0.5), cy - Math.round(ry * 0.7), '#8ed07a');
    px(g, cx + Math.round(rx * 0.1), cy - Math.round(ry * 0.75), '#a4e08a');
    for (i = 0; i < 7; i++) {
      ang = hash(seed, i, 661) * TWO_PI;
      dx = Math.round(Math.cos(ang) * (rx + 1));
      dy = Math.round(Math.sin(ang) * (ry + 1));
      px(g, cx + dx, cy + dy, pal[0]);
    }
    for (i = 0; i < 4; i++) {
      dx = Math.round((hash(seed, i, 662) * 2 - 1) * rx * 0.7);
      dy = Math.round((hash(seed, i, 663) * 2 - 1) * ry * 0.55 - ry * 0.1);
      px(g, cx + dx, cy + dy, pal[3]);
    }
  }

  function paintWildStatic(g) {
    var i, x, y, j, c, side, r, cst, hw, sx, sy, len, gx;

    rect(g, 0, 0, W, H, '#2c6ea7');

    /* sky, banded with dithered seams */
    var sky = [
      [0, 10, '#2c6ea7'], [10, 20, '#387fb8'], [20, 30, '#4893c6'], [30, 40, '#5eabd1'],
      [40, 49, '#7bc1dc'], [49, 57, '#9cd6e4'], [57, 64, '#c4e7de'], [64, 76, '#e9eecb']
    ];
    for (i = 0; i < sky.length; i++) rect(g, 0, sky[i][0], W, sky[i][1] - sky[i][0], sky[i][2]);
    for (i = 1; i < sky.length; i++) {
      ditherRow(g, sky[i][0] - 1, sky[i][2], 0);
      ditherRow(g, sky[i][0], sky[i - 1][2], 1);
      if (sky[i][0] + 1 < 76) ditherRow(g, sky[i][0] + 1, sky[i - 1][2], 0);
    }

    /* warm afternoon sun */
    ditherEllipse(g, 206, 20, 26, 23, '#cde9dd', 0);
    ditherEllipse(g, 206, 20, 18, 17, '#f3edc2', 1);
    ellipse(g, 206, 20, 13, 13, '#ffe6a3');
    ellipse(g, 206, 20, 10, 10, '#fff2c4');
    ellipse(g, 206, 20, 6, 6, '#fffbe6');

    /* distant mountains */
    drawRange(g, FAR_PEAKS, 74, FAR_ROCK);
    rect(g, 0, 71, W, 1, '#cfe6e0');
    rect(g, 0, 72, W, 2, '#b6d6da');
    drawRange(g, NEAR_PEAKS, 88, NEAR_ROCK);

    /* meadow floor */
    var mb = [
      [90, 10, '#4b975b'], [100, 10, '#52a360'], [110, 12, '#57ab65'], [122, 14, '#52a361'],
      [136, 16, '#4a965c'], [152, 24, '#428c58'], [176, 30, '#397e52'], [206, 34, '#316f4c']
    ];
    for (i = 0; i < mb.length; i++) rect(g, 0, mb[i][0], W, mb[i][1], mb[i][2]);
    for (i = 1; i < mb.length; i++) {
      ditherRow(g, mb[i][0] - 1, mb[i][2], 0);
      ditherRow(g, mb[i][0], mb[i - 1][2], 1);
    }

    /* soft sunlit and shaded patches; the centre stage stays calm */
    ditherEllipse(g, 72, 126, 42, 15, '#64b96b', 0);
    ditherEllipse(g, 196, 121, 38, 13, '#64b96b', 1);
    ditherEllipse(g, 128, 105, 44, 6, '#66bc6d', 0);
    ditherEllipse(g, 22, 122, 26, 22, '#3b8254', 0);
    ditherEllipse(g, 238, 124, 26, 22, '#3b8254', 1);
    ditherEllipse(g, 58, 99, 30, 5, '#3b8254', 0);
    ditherEllipse(g, 202, 99, 32, 5, '#3b8254', 1);

    /* scattered meadow flecks */
    for (i = 0; i < 64; i++) {
      x = Math.floor(hash(i, 1, 701) * W);
      y = 103 + Math.floor(hash(i, 2, 701) * 134);
      if (Math.abs(x - streamCenter(y)) < streamHalf(y) + 4) continue;
      if (y > 108 && y < 142 && x > 28 && x < 228 && (i % 3) !== 0) continue;
      if (i % 2) rect(g, x, y, 2, 1, '#62b56a');
      else px(g, x, y, '#479459');
    }

    /* far pine fringe on the horizon */
    j = 0;
    for (x = -6; x < 264; x += 8, j++) {
      if (x > 106 && x < 148) continue;
      sx = x + (hash(j, 3, 601) - 0.5) * 5;
      sy = 86 + Math.floor(hash(j, 4, 601) * 3);
      drawPine(g, sx, sy, 13 + Math.floor(hash(j, 5, 601) * 8), PINE_FAR, 20 + j, false);
    }

    /* solid forest mass behind the near pines */
    drawForestMass(g, -6, 120, 1);
    drawForestMass(g, 136, 262, 2);

    /* near pine belt, leaving the stream gap open */
    var near = [
      [2, 96, 28], [16, 99, 36], [33, 97, 30], [49, 100, 38], [66, 97, 30], [82, 100, 34],
      [99, 98, 26], [110, 96, 19], [146, 96, 20], [158, 99, 27], [174, 100, 36],
      [192, 97, 30], [208, 100, 38], [224, 98, 32], [242, 99, 36], [256, 96, 28]
    ];
    for (i = 0; i < near.length; i++) drawPine(g, near[i][0], near[i][1], near[i][2], PINE_MID, 40 + i, false);

    /* stream, stone bridge, rocks and reeds */
    drawStreamBase(g);
    drawStoneBridge(g);
    for (i = 0; i < WILD_ROCKS.length; i++) {
      y = WILD_ROCKS[i][0]; side = WILD_ROCKS[i][1]; r = WILD_ROCKS[i][2];
      cst = streamCenter(y); hw = streamHalf(y);
      drawStreamRock(g, cst + side * (hw - 1), y, r);
      if (i % 2 === 0) { px(g, cst + side * (hw - r - 3), y - 2, '#8fe0f0'); px(g, cst + side * (hw - r - 1), y + 1, '#d8fbff'); }
    }
    for (i = 0; i < WILD_REEDS.length; i++) {
      y = WILD_REEDS[i][0]; side = WILD_REEDS[i][1];
      drawReeds(g, Math.round(streamCenter(y) + side * (streamHalf(y) + 2)), y, WILD_REEDS[i][2]);
    }

    /* bank and edge flowers, grass tufts */
    var petals = ['#fff4d6', '#ffe36e', '#ff9ab4', '#c8a8ff'];
    for (i = 0; i < 20; i++) {
      var isLeft = (i % 2 === 0);
      x = isLeft ? 2 + hash(i, 1, 621) * 22 : 232 + hash(i, 2, 622) * 22;
      y = 104 + hash(i, 3, 623) * 42;
      if (y < 108 && x > 86 && x < 170) continue;
      drawTuft(g, Math.round(x), Math.round(y), i + 10, '#2f7349', '#4f9c5c', '#74c374');
    }
    for (i = 0; i < 18; i++) {
      x = hash(i, 4, 624) * W;
      y = 97 + hash(i, 5, 625) * 7;
      if ((x > 80 && x < 176) || Math.abs(x - 128) < 14) continue;
      drawTuft(g, Math.round(x), Math.round(y), i + 3, '#357a4e', '#57a35f', '#7cc878');
    }
    for (i = 0; i < 16; i++) {
      x = 4 + hash(i, 6, 626) * 26;
      if (i >= 8) x = 226 + hash(i, 6, 626) * 26;
      y = 105 + hash(i, 7, 627) * 40;
      drawFlower(g, Math.round(x), Math.round(y), petals[i % 4], i % 2 ? '#ffe08a' : '#f39a54');
    }
    for (i = 0; i < 8; i++) {
      x = (i % 2 === 0) ? 16 + hash(i, 8, 628) * 70 : 170 + hash(i, 9, 629) * 70;
      y = 100 + hash(i, 10, 630) * 5;
      drawFlower(g, Math.round(x), Math.round(y), petals[(i + 1) % 4], '#ffe08a');
    }
    /* little flowers on the stream banks */
    var bankFlowers = [[112, 1], [131, -1], [147, 1], [168, -1]];
    for (i = 0; i < bankFlowers.length; i++) {
      y = bankFlowers[i][0]; side = bankFlowers[i][1];
      drawFlower(g, Math.round(streamCenter(y) + side * (streamHalf(y) + 3)), y, petals[i % 4], '#fff6cf');
    }
    /* sparse low grass flecks inside the stage, kept subtle */
    for (i = 0; i < 18; i++) {
      x = 28 + hash(i, 11, 631) * 200;
      y = 109 + hash(i, 12, 632) * 31;
      if (Math.abs(x - streamCenter(y)) < streamHalf(y) + 5) continue;
      if (x > 108 && x < 148) continue;
      px(g, x, y, '#448f58'); px(g, x + 1, y - 1, '#69bb70');
      if (i % 4 === 0) px(g, x + 2, y, '#448f58');
    }

    /* foreground pines arcing in from the outer corners */
    drawPine(g, -28, 160, 168, PINE_BIG, 71, true);
    drawPine(g, 284, 162, 172, PINE_BIG, 72, true);
    drawBush(g, -2, 146, 24, 15, 7, ['#113526', '#1b5137', '#2b6f47', '#5aa562']);
    drawBush(g, 258, 147, 24, 15, 9, ['#113526', '#1b5137', '#2b6f47', '#5aa562']);
    drawBush(g, 14, 146, 12, 8, 11, ['#16402d', '#225c3d', '#377f4d', '#74bd6c']);
    drawBush(g, 243, 146, 12, 8, 13, ['#16402d', '#225c3d', '#377f4d', '#74bd6c']);
    drawTuft(g, 20, 143, 21, '#16432f', '#25683f', '#4a9c5c');
    drawTuft(g, 15, 137, 22, '#16432f', '#25683f', '#4a9c5c');
    drawTuft(g, 236, 143, 23, '#16432f', '#25683f', '#4a9c5c');
    drawTuft(g, 241, 137, 24, '#16432f', '#25683f', '#4a9c5c');
    drawFlower(g, 7, 142, '#fff4d6', '#ffe08a');
    drawFlower(g, 249, 143, '#ff9ab4', '#fff6cf');
  }

  function drawForestMass(g, x0, x1, seed) {
    var x, y, top, i;
    for (x = x0; x < x1; x += 2) {
      top = 89 + Math.floor(hash(x, 9 + seed, 611) * 5) - Math.round(Math.sin(x * 0.31 + seed) * 1.5);
      if (top < 85) top = 85; if (top > 94) top = 94;
      rect(g, x, top, 2, 99 - top, '#1d4f3b');
      if (hash(x, 11, 612) > 0.55) px(g, x, top - 1, '#2c6c4b');
      if (hash(x, 12, 613) > 0.7) px(g, x + 1, top, '#3b8555');
    }
    for (i = 0; i < 34; i++) {
      x = x0 + Math.floor(hash(i, 13 + seed, 614) * (x1 - x0));
      y = 90 + Math.floor(hash(i, 14, 615) * 6);
      if (y < 98) {
        rect(g, x, y, 3, 1, '#286348');
        if (hash(i, 15, 616) > 0.5) px(g, x, y, '#3f8a58');
      }
    }
  }

  function wildFx(g, t) {
    var i, k, c, x, y, up, cc, hw, bob, lim, xoff, len, gx, minX, maxX, bright, hwA, f, bx, r, ry0, rx, blocked;

    /* drifting clouds */
    for (i = 0; i < CLOUDS.length; i++) {
      c = CLOUDS[i];
      drawCloud(g, cloudX(c, t), c.y, c.w, c.h);
    }

    /* a few birds crossing the sky */
    for (i = 0; i < BIRDS.length; i++) {
      x = mod(BIRDS[i][0] + t * 3.2, 290) - 16;
      y = BIRDS[i][1] + Math.round(Math.sin(t * 1.2 + BIRDS[i][2]) * 2);
      up = ((Math.floor(t * 4 + BIRDS[i][2] * 2) & 1) === 0);
      drawBird(g, Math.round(x), Math.round(y), up, '#204767');
    }

    /* stream glints */
    for (y = 76; y < H; y += 4) {
      if (y >= 84 && y <= 103) continue;
      cc = streamCenter(y); hw = streamHalf(y);
      if (hw < 2.4) continue;
      for (k = 0; k < 2; k++) {
        bob = Math.round(Math.sin(t * 2.1 + y * 0.47 + k * 2.3) * Math.min(3, hw * 0.3));
        lim = Math.max(1, Math.floor(hw - 3.4));
        xoff = Math.round((hash(k, y, 641) * 2 - 1) * lim) + bob;
        len = 2 + Math.floor(hash(k, y, 642) * 4);
        gx = Math.round(cc + xoff - len / 2);
        minX = Math.round(cc - hw + 2); maxX = Math.round(cc + hw - 2);
        if (gx < minX) gx = minX;
        if (gx + len > maxX) gx = maxX - len;
        if (gx < minX) continue;
        blocked = false;
        for (r = 0; r < WILD_ROCKS.length; r++) {
          ry0 = WILD_ROCKS[r][0];
          if (Math.abs(ry0 - y) > 4) continue;
          rx = streamCenter(ry0) + WILD_ROCKS[r][1] * (streamHalf(ry0) - 1);
          if (Math.abs(gx + len / 2 - rx) < WILD_ROCKS[r][2] + 4) { blocked = true; break; }
        }
        if (blocked) continue;
        bright = hash(k, y, 643) > 0.62;
        rect(g, gx, y, len, 1, bright ? '#8fe0f0' : '#54accd');
        if (bright) rect(g, gx + 1, y, Math.max(1, len - 2), 1, '#d8fbff');
      }
      if (y % 12 === 0 && hw > 5) {
        rect(g, Math.round(cc - 2 + Math.sin(t * 1.7 + y) * hw * 0.25), y + 1, 3, 1, '#18416a');
      }
    }
    /* glints inside the bridge arch */
    for (i = 0; i < 3; i++) {
      y = 95 + i * 3;
      hwA = bridgeArchHalf(y) - 2;
      if (hwA < 2) continue;
      len = 2 + (i % 2);
      gx = Math.round(128 + Math.sin(t * 2.4 + i * 2.1) * (hwA - len));
      bright = ((Math.floor(t * 3 + i) & 1) === 0);
      rect(g, gx, y, len, 1, bright ? '#8fe0f0' : '#4fa6c8');
      if (bright) px(g, gx, y, '#d8fbff');
    }

    /* foreground water dashes, below the panel line but still painted */
    for (i = 0; i < 5; i++) {
      y = 154 + i * 15;
      cc = streamCenter(y); hw = streamHalf(y);
      x = Math.round(cc + (hash(i, 3, 644) * 2 - 1) * (hw - 7) + Math.sin(t * 1.4 + i) * 3);
      len = 4 + (i % 3) * 2;
      rect(g, x, y, len, 1, i % 2 ? '#2e7cae' : '#3f8fbd');
      px(g, x + 1, y, '#6cc0dc');
    }

    /* two bright butterflies near the edge flowers */
    var bfly = [[19, 116, 0.0, '#ffe36e'], [237, 113, 1.7, '#fff4d6']];
    for (i = 0; i < bfly.length; i++) {
      bx = bfly[i][0] + Math.round(Math.sin(t * 1.3 + bfly[i][2]) * 5);
      y = bfly[i][1] + Math.round(Math.cos(t * 1.9 + bfly[i][2]) * 4);
      f = Math.floor(t * 7 + bfly[i][2] * 2) & 1;
      px(g, bx, y, '#2c3a46');
      if (f === 0) {
        px(g, bx - 1, y - 1, bfly[i][3]); px(g, bx + 1, y - 1, bfly[i][3]);
        px(g, bx - 1, y + 1, bfly[i][3]); px(g, bx + 1, y + 1, bfly[i][3]);
      } else {
        px(g, bx - 1, y, bfly[i][3]); px(g, bx + 1, y, bfly[i][3]);
      }
    }
  }

  /* 1px checker dither across part of a row. */
  function ditherRowSpan(g, y, xa, xb, c, phase) {
    if (y < 0 || y >= H) return;
    var a = Math.max(0, Math.round(xa)), b = Math.min(W - 1, Math.round(xb));
    if (a > b) return;
    g.fillStyle = c;
    for (var x = a + (((a + y + (phase || 0)) & 1) ? 1 : 0); x <= b; x += 2) g.fillRect(x, y, 1, 1);
  }

  /* ================================================================
   *  F1 — Overgrown ruins with ivy
   * ================================================================ */
  var IVY = ['#1d5137', '#2f7248', '#4c9857', '#7cc676'];

  var F1_MOSS = ['#2f6747', '#438255', '#5da064', '#8ccf85'];

  /* semicircular arch span: spring line + radius, straight jambs below */
  function archHalf(y, springY, radius) {
    if (y <= springY) {
      var dy = springY - y;
      if (dy >= radius) return 0;
      return Math.sqrt(radius * radius - dy * dy);
    }
    return radius;
  }

  function ivyLeaf(g, x, y, pal, seed) {
    var r = seed & 3;
    x = Math.round(x); y = Math.round(y);
    if (r === 0) {
      rect(g, x, y, 2, 2, pal[1]); px(g, x, y, pal[2]);
      px(g, x + 2, y + 1, pal[0]); px(g, x + 1, y + 2, pal[0]); px(g, x + 2, y, pal[1]);
    } else if (r === 1) {
      rect(g, x, y, 3, 1, pal[1]); rect(g, x + 1, y + 1, 2, 1, pal[0]);
      px(g, x, y, pal[2]); px(g, x + 2, y - 1, pal[2]); px(g, x + 3, y + 1, pal[0]);
    } else if (r === 2) {
      rect(g, x, y, 1, 2, pal[1]); rect(g, x + 1, y + 1, 1, 2, pal[0]);
      px(g, x, y, pal[2]); px(g, x + 1, y, pal[2]); px(g, x - 1, y + 1, pal[0]);
    } else {
      rect(g, x, y, 2, 1, pal[0]); rect(g, x + 1, y + 1, 2, 1, pal[1]);
      px(g, x + 1, y, pal[2]); px(g, x + 2, y + 1, pal[2]);
      px(g, x + 2, y + 2, pal[0]); px(g, x, y + 1, pal[0]); px(g, x - 1, y, pal[1]);
    }
  }

  function drawIvyVine(g, pts, pal, seed) {
    var i, k, x0, y0, x1, y1, dx, dy, len, steps, tt, x, y, off, lx, ly, s;
    for (i = 0; i < pts.length - 1; i++) {
      x0 = pts[i][0]; y0 = pts[i][1]; x1 = pts[i + 1][0]; y1 = pts[i + 1][1];
      linePx(g, x0, y0, x1, y1, pal[0]);
      dx = x1 - x0; dy = y1 - y0;
      len = Math.max(Math.abs(dx), Math.abs(dy));
      steps = Math.max(1, Math.floor(len / 3));
      for (k = 0; k < steps; k++) {
        tt = (k + 0.5) / steps;
        x = Math.round(x0 + dx * tt); y = Math.round(y0 + dy * tt);
        s = seed * 31 + i * 17 + k;
        if (hash(s, 1, 901) < 0.24) continue;
        off = hash(s, 2, 902) > 0.5 ? 2 : -2;
        if (Math.abs(dy) >= Math.abs(dx)) {
          lx = x + off; ly = y + (((k + seed) & 1) ? 1 : -1);
        } else {
          lx = x + (((k + seed) & 1) ? 1 : -1); ly = y + off;
        }
        ivyLeaf(g, lx, ly, pal, Math.floor(hash(s, 3, 903) * 4));
      }
    }
  }

  function drawRuinColumn(g, cx, topY, baseY, seed) {
    var dark = '#17252b', hi = '#a7bab4', l = '#7f9493';
    var FL = ['#16242a', '#51676c', '#768b8b', '#5b7075', '#3d5259', '#61777a', '#859997', '#4a6066',
      '#62777a', '#7f9392', '#465c62', '#586d72', '#394e55', '#4d6368', '#334850', '#1a282e', '#16242a'];
    var xs, x, top, bottom = baseY - 11, k, xk, yk;

    /* stepped plinth */
    rect(g, cx - 15, baseY - 6, 31, 6, dark);
    rect(g, cx - 14, baseY - 5, 29, 5, '#4c6168');
    rect(g, cx - 14, baseY - 5, 29, 1, hi);
    rect(g, cx - 11, baseY - 3, 23, 1, '#2c4047');
    rect(g, cx - 14, baseY - 1, 29, 1, dark);
    /* torus */
    rect(g, cx - 12, baseY - 11, 25, 5, dark);
    rect(g, cx - 11, baseY - 10, 23, 4, '#566c71');
    rect(g, cx - 11, baseY - 10, 23, 1, l);
    rect(g, cx - 11, baseY - 7, 23, 1, '#31454c');
    /* fluted shaft with a broken crown */
    for (xs = -8; xs <= 8; xs++) {
      x = cx + xs;
      top = topY + Math.floor(hash(x, 17, seed) * 7);
      rect(g, x, top, 1, bottom - top, FL[xs + 8]);
      px(g, x, top, xs < 2 ? hi : (xs < 6 ? l : FL[xs + 8]));
      if (xs === -8 || xs === 8) px(g, x, top + 1, dark);
    }
    /* cracks and chipped highlights */
    for (k = 0; k < 5; k++) {
      xk = cx - 6 + Math.floor(hash(seed, k, 771) * 13);
      yk = topY + 10 + Math.floor(hash(seed, k, 772) * Math.max(1, bottom - topY - 26));
      rect(g, xk, yk, 1, 2 + Math.floor(hash(seed, k, 773) * 4), dark);
    }
    for (k = 0; k < 4; k++) {
      xk = cx - 5 + Math.floor(hash(seed, k, 774) * 10);
      yk = topY + 8 + Math.floor(hash(seed, k, 775) * Math.max(1, bottom - topY - 22));
      rect(g, xk, yk, 2, 1, '#91a6a4');
    }
    /* moss on the crown, shaft and base */
    drawMoss(g, cx + 3, topY + 4, 5, 2, seed + 3, F1_MOSS);
    drawMoss(g, cx - 3, baseY - 22, 4, 6, seed + 5, F1_MOSS);
    drawMoss(g, cx - 8, baseY - 12, 6, 2, seed + 7, F1_MOSS);
    drawMoss(g, cx + 9, baseY - 5, 5, 2, seed + 9, F1_MOSS);
  }

  function drawRubble(g, cx, cy, w, h, seed) {
    var x = cx - Math.round(w / 2), y = cy - Math.round(h / 2);
    rect(g, x, y, w, h, '#18262c');
    rect(g, x + 1, y + 1, w - 2, h - 2, '#566b70');
    rect(g, x + 1, y + 1, w - 2, 1, '#899c99');
    rect(g, x + 1, y + h - 2, w - 2, 1, '#3a4f56');
    drawMoss(g, x + Math.round(w * 0.32), y, Math.max(2, Math.round(w * 0.28)), Math.max(1, Math.round(h * 0.35)), seed, F1_MOSS);
  }

  function drawRuinPuddle(g, cx, cy, rx, ry) {
    ellipse(g, cx, cy, rx + 1, ry + 1, '#2d434a');
    ellipse(g, cx, cy, rx, ry, '#3a5d66');
    ellipse(g, cx - 1, cy, Math.max(1, rx - 2), Math.max(1, ry - 1), '#5e8f96');
    if (rx >= 6) rect(g, cx - 2, cy - 1, 4, 1, '#a7d2cc');
    px(g, cx + Math.round(rx * 0.3), cy, '#d6f0e6');
    px(g, cx - Math.round(rx * 0.5), cy, '#c2e3da');
  }

  function paintF1Static(g) {
    var i, x, y, half, inner, outer, ix0, ix1, ox0, ox1, band, x0, x1, rc, rcHi, rx0, rw;
    var ob, fol;

    rect(g, 0, 0, W, H, '#1b292f');

    /* ruined wall and broken cornice */
    paintWall(g, 0, 6, W, 95, 9, ['#35464d', '#3c4e55', '#2f4047', '#42545a', '#384a51'], '#17232a', '#5d7578', '#26363d', 101);
    rect(g, 0, 0, W, 6, '#24343a');
    rect(g, 0, 0, W, 1, '#50666a');
    rect(g, 0, 1, W, 1, '#3a4d54');
    rect(g, 0, 4, W, 1, '#1a272d');
    rect(g, 0, 5, W, 1, '#111b21');
    for (i = 0; i < 16; i++) {
      x = 6 + i * 16 + Math.floor(hash(i, 1, 111) * 4);
      rect(g, x, 2, 3, 1, '#31444b');
    }
    /* weather streaks on the masonry */
    for (i = 0; i < 36; i++) {
      x = Math.floor(hash(i, 2, 112) * W);
      y = 8 + Math.floor(hash(i, 3, 113) * 24);
      if (hash(i, 5, 115) > 0.35) rect(g, x, y, 1, 5 + Math.floor(hash(i, 4, 114) * 16), '#2a3b42');
      else rect(g, x, y, 1, 3 + Math.floor(hash(i, 4, 114) * 6), '#4a5f63');
    }

    /* misty forest seen through the open arch */
    ob = [[12, 12, '#e7f0cf'], [24, 14, '#c5deba'], [38, 14, '#9cc9a4'], [52, 16, '#73a991'], [68, 14, '#528a7d'], [82, 15, '#3c6f6a']];
    for (i = 0; i < ob.length; i++) {
      for (y = ob[i][0]; y < ob[i][0] + ob[i][1] && y <= 96; y++) {
        half = archHalf(y, 40, 29);
        if (half < 0.5) continue;
        x0 = Math.round(128 - half); x1 = Math.round(128 + half);
        rect(g, x0, y, x1 - x0 + 1, 1, ob[i][2]);
        if (i > 0 && y === ob[i][0]) ditherRowSpan(g, y, x0, x1, ob[i - 1][2], 0);
        if (y === ob[i][0] + ob[i][1] - 1 && i < ob.length - 1) ditherRowSpan(g, y, x0, x1, ob[i + 1][2], 1);
      }
    }
    /* sun glow and far trunks */
    ellipse(g, 128, 27, 17, 12, '#f0f3d2');
    ellipse(g, 128, 26, 12, 9, '#faf8dc');
    ellipse(g, 128, 25, 7, 5, '#fffbe8');
    rect(g, 111, 35, 2, 59, '#3c7165'); rect(g, 111, 35, 1, 59, '#4c8877');
    rect(g, 146, 29, 3, 65, '#35695e'); rect(g, 146, 29, 1, 65, '#487f71');
    rect(g, 121, 48, 1, 46, '#487f71'); rect(g, 137, 44, 2, 50, '#3f7569');
    linePx(g, 112, 48, 105, 42, '#35695e'); linePx(g, 147, 42, 155, 36, '#35695e');
    linePx(g, 147, 52, 153, 46, '#3f7569');
    fol = [[105, 43, 7, 4, '#5f9a87'], [112, 51, 6, 3, '#4f887d'], [151, 39, 7, 4, '#68a28d'],
      [143, 57, 6, 3, '#548e82'], [104, 64, 5, 3, '#488076'], [152, 68, 5, 3, '#4c857b'],
      [128, 32, 5, 2, '#7fb59c'], [118, 30, 4, 2, '#7ab198']];
    for (i = 0; i < fol.length; i++) {
      ellipse(g, fol[i][0], fol[i][1], fol[i][2], fol[i][3], fol[i][4]);
      px(g, fol[i][0] - fol[i][2] + 2, fol[i][1] - fol[i][3], '#8fc6a6');
    }
    ellipse(g, 128, 86, 30, 10, '#33646a');

    /* stone voussoir ring around the arch and jambs */
    for (y = 6; y <= 97; y++) {
      inner = (y < 12) ? 0 : archHalf(y, 40, 29);
      outer = archHalf(y, 40, 35);
      if (outer < 1) continue;
      ox0 = Math.round(128 - outer); ox1 = Math.round(128 + outer);
      band = Math.floor((y - 6) / 5);
      rc = (band & 1) ? '#4d6268' : '#41565d';
      rcHi = (band & 1) ? '#7d9594' : '#6d8687';
      if (inner < 1) {
        rect(g, ox0, y, ox1 - ox0 + 1, 1, ((y - 6) % 5 === 0) ? '#1b292f' : rc);
        if ((y - 6) % 5 === 1) rect(g, ox0 + 1, y, Math.max(1, ox1 - ox0 - 2), 1, rcHi);
        px(g, ox0, y, rcHi);
        px(g, ox1, y, '#16242a');
        continue;
      }
      ix0 = Math.round(128 - inner); ix1 = Math.round(128 + inner);
      /* left half of the ring */
      if (ix0 - 1 >= ox0) {
        rect(g, ox0, y, ix0 - ox0, 1, rc);
        if ((y - 6) % 5 === 0) rect(g, ox0, y, ix0 - ox0, 1, '#1c2a31');
        else if ((y - 6) % 5 === 1) rect(g, ox0 + 1, y, Math.max(1, ix0 - ox0 - 3), 1, rcHi);
        px(g, ox0, y, rcHi);
        px(g, ix0 - 1, y, '#142128');
        if ((y - 6) % 5 === 2 && ix0 - 2 > ox0) px(g, ix0 - 2, y, '#8ca19e');
      }
      /* right half of the ring */
      if (ix1 + 1 <= ox1) {
        rx0 = ix1 + 1; rw = ox1 - rx0 + 1;
        rect(g, rx0, y, rw, 1, rc);
        if ((y - 6) % 5 === 0) rect(g, rx0, y, rw, 1, '#1c2a31');
        else if ((y - 6) % 5 === 1) rect(g, rx0, y, Math.max(1, rw - 2), 1, rcHi);
        px(g, rx0, y, rcHi);
        px(g, ox1, y, '#142128');
        if ((y - 6) % 5 === 2 && ix1 + 2 < ox1) px(g, ix1 + 2, y, '#8ca19e');
      }
    }
    /* keystone accent at the crown */
    rect(g, 123, 6, 11, 10, '#17232a');
    rect(g, 124, 6, 9, 9, '#596f73');
    rect(g, 125, 6, 2, 8, '#8ba09d');
    px(g, 129, 11, '#4c6267'); px(g, 130, 11, '#4c6267');

    /* wall moss tufts */
    drawMoss(g, 74, 22, 9, 5, 3, F1_MOSS);
    drawMoss(g, 186, 20, 10, 5, 4, F1_MOSS);
    drawMoss(g, 84, 88, 7, 3, 5, F1_MOSS);
    drawMoss(g, 174, 89, 8, 3, 6, F1_MOSS);
    drawMoss(g, 42, 90, 10, 4, 7, F1_MOSS);
    drawMoss(g, 214, 91, 10, 4, 8, F1_MOSS);

    /* wall base ledge */
    rect(g, 0, 94, W, 1, '#61797b');
    rect(g, 0, 95, W, 2, '#42565d');
    rect(g, 0, 97, W, 1, '#2a3c43');
    rect(g, 0, 98, W, 2, '#1b292f');
    for (x = 4; x < W; x += 22) {
      rect(g, x, 95, 1, 2, '#2c3e45');
      px(g, x + 2, 95, '#718a89');
    }

    /* floor: worn mossy flagstones, calmer across the stage */
    rect(g, 0, 99, W, 141, '#2b3b41');
    paintSlabs(g, 100, 110, ['#738588', '#6c7f82', '#76898b', '#687b7e'], '#93a5a1', '#33454b', '#506267', 111, 28, 46);
    paintSlabs(g, 110, 122, ['#6c7f82', '#66797c', '#708386'], '#8a9d9b', '#2f4147', '#4b5d61', 112, 30, 50);
    paintSlabs(g, 122, 136, ['#64777a', '#5e7174', '#697c7f'], '#809493', '#2c3d43', '#46585c', 113, 32, 54);
    paintSlabs(g, 136, 152, ['#5a6d70', '#54676b', '#5f7275'], '#758987', '#27383e', '#3d4e53', 114, 34, 58);
    paintSlabs(g, 152, 177, ['#506368', '#4b5e63', '#55686c'], '#697d7c', '#233339', '#37484d', 115, 36, 62);
    paintSlabs(g, 177, 207, ['#46595e', '#415459', '#4b5e63'], '#5d7173', '#1f2f35', '#303f44', 116, 38, 64);
    paintSlabs(g, 207, 240, ['#3d5056', '#384b51', '#42555b'], '#536669', '#1b2a30', '#2a3a3f', 117, 40, 68);

    /* sunlit patch falling through the arch, kept low-contrast */
    sparseEllipse(g, 128, 122, 34, 15, '#768b8b', 0);
    sparseEllipse(g, 128, 122, 22, 9, '#7c9090', 1);
    sparseEllipse(g, 128, 136, 46, 10, '#566a6e', 0);

    /* broken columns, stumps and rubble */
    drawRuinColumn(g, 16, 32, 110, 31);
    drawRuinColumn(g, 240, 30, 110, 57);
    drawRuinColumn(g, 58, 82, 101, 83);
    drawRuinColumn(g, 198, 80, 101, 87);
    drawRubble(g, 78, 97, 15, 6, 31);
    drawRubble(g, 179, 98, 13, 5, 37);

    /* ivy cascades and draped vines */
    drawIvyVine(g, [[2, 5], [14, 12], [10, 26], [22, 38], [16, 54], [28, 66], [22, 82], [32, 92]], IVY, 101);
    drawIvyVine(g, [[28, 6], [40, 16], [34, 28], [46, 36]], IVY, 102);
    drawIvyVine(g, [[0, 34], [9, 46], [5, 62], [12, 74]], IVY, 103);
    drawIvyVine(g, [[56, 8], [66, 18], [60, 30], [70, 40]], IVY, 104);
    drawIvyVine(g, [[254, 6], [242, 12], [246, 26], [234, 38], [240, 54], [228, 66], [234, 82], [226, 92]], IVY, 105);
    drawIvyVine(g, [[226, 4], [214, 16], [220, 28], [208, 38]], IVY, 106);
    drawIvyVine(g, [[256, 36], [247, 48], [251, 64], [244, 76]], IVY, 107);
    drawIvyVine(g, [[198, 10], [188, 20], [194, 32], [184, 42]], IVY, 108);
    drawIvyVine(g, [[96, 10], [104, 18], [100, 28], [110, 30]], IVY, 109);
    drawIvyVine(g, [[132, 6], [126, 14], [134, 20], [128, 26]], IVY, 110);
    drawIvyVine(g, [[164, 14], [156, 24], [162, 34], [152, 40]], IVY, 111);
    drawIvyVine(g, [[88, 58], [94, 66], [90, 76], [97, 84]], IVY, 112);
    drawIvyVine(g, [[168, 60], [162, 70], [166, 80], [160, 90]], IVY, 113);
    drawIvyVine(g, [[10, 46], [20, 54], [14, 66], [22, 76], [16, 90]], IVY, 114);
    drawIvyVine(g, [[247, 52], [237, 62], [243, 74], [233, 84], [239, 95]], IVY, 115);
    drawIvyVine(g, [[228, 36], [236, 44], [232, 58]], IVY, 116);

    /* moss along joints, puddles and creeping plants */
    drawMoss(g, 34, 102, 9, 3, 41, F1_MOSS);
    drawMoss(g, 86, 101, 7, 3, 42, F1_MOSS);
    drawMoss(g, 168, 101, 8, 3, 43, F1_MOSS);
    drawMoss(g, 222, 102, 9, 3, 44, F1_MOSS);
    drawMoss(g, 40, 131, 7, 2, 45, F1_MOSS);
    drawMoss(g, 214, 133, 7, 2, 46, F1_MOSS);
    drawMoss(g, 62, 141, 5, 2, 47, F1_MOSS);
    drawMoss(g, 194, 141, 5, 2, 48, F1_MOSS);
    drawMoss(g, 112, 108, 5, 2, 49, F1_MOSS);
    drawMoss(g, 144, 108, 5, 2, 50, F1_MOSS);

    drawRuinPuddle(g, 44, 141, 8, 2);
    drawRuinPuddle(g, 208, 112, 7, 2);
    drawRuinPuddle(g, 76, 106, 5, 1);
    drawRuinPuddle(g, 190, 142, 6, 2);

    /* grass tufts and tiny flowers in the cracks */
    var f1pet = ['#fff4d6', '#ffe36e', '#ff9ab4', '#c8a8ff'];
    var f1t = [[6, 93, 1], [22, 108, 2], [36, 104, 3], [70, 103, 4], [92, 104, 5], [160, 103, 6], [184, 104, 7],
      [210, 103, 8], [232, 108, 9], [248, 96, 10], [12, 136, 11], [28, 146, 12], [44, 127, 13], [60, 146, 14],
      [206, 146, 15], [226, 127, 16], [238, 146, 17], [248, 134, 18], [52, 119, 19], [196, 121, 20]];
    for (i = 0; i < f1t.length; i++) drawTuft(g, f1t[i][0], f1t[i][1], f1t[i][2], '#2f6b49', '#4a9559', '#74bf70');
    var f1f = [[9, 84, 0], [28, 101, 1], [64, 102, 2], [188, 102, 3], [224, 101, 0], [247, 86, 2],
      [20, 130, 1], [38, 139, 3], [230, 136, 0], [212, 143, 1], [68, 140, 2], [190, 139, 3]];
    for (i = 0; i < f1f.length; i++) drawFlower(g, f1f[i][0], f1f[i][1], f1pet[f1f[i][2]], '#ffe08a');
  }

  function f1Fx(g, t) {
    var i, x, y, bx, by, p, tw, c, half;

    /* breathing light in the open arch */
    if (Math.sin(t * 1.3) > 0.1) ditherEllipse(g, 128, 27, 21, 11, '#f5f5d9', 0);

    /* golden motes drifting through the arch light */
    for (i = 0; i < 13; i++) {
      bx = 106 + hash(i, 1, 841) * 44;
      by = 20 + mod(hash(i, 2, 842) * 74 + t * (2.2 + (i % 3) * 0.8), 74);
      x = Math.round(bx + Math.sin(t * 0.9 + i * 1.7) * 3);
      y = Math.round(by);
      half = archHalf(y, 40, 29);
      if (y < 13 || y > 94 || Math.abs(x - 128) > half - 1.5) continue;
      tw = Math.sin(t * 2.2 + i * 1.9);
      if (tw > -0.35) {
        c = tw > 0.55 ? '#fffbe0' : '#e9efbb';
        px(g, x, y, c);
        if (tw > 0.82 && (i % 3 === 0)) {
          px(g, x - 1, y, '#e9efbb'); px(g, x + 1, y, '#e9efbb');
          px(g, x, y - 1, '#e9efbb'); px(g, x, y + 1, '#e9efbb');
        }
      }
    }

    /* a few leaves tumbling down outside the arch */
    for (i = 0; i < 3; i++) {
      p = mod(t * 0.075 + i * 0.31, 1);
      y = 16 + Math.round(p * 112);
      bx = (i === 0 ? 34 : (i === 1 ? 222 : 202));
      x = Math.round(bx + Math.sin(t * 1.5 + i * 2.1) * 8 + p * (i % 2 ? -16 : 14));
      if (p > 0.9) continue;
      c = i === 1 ? '#d7e69a' : '#8fd47e';
      rect(g, x, y, 2, 1, c);
      px(g, x + ((Math.floor(t * 3 + i) & 1) ? 0 : 2), y + 1, '#5a9a58');
      px(g, x + ((Math.floor(t * 3 + i) & 1) ? 2 : 0), y + 1, '#b7dd8c');
    }
  }

  /* ================================================================
   *  F2 — Flooded stone chambers
   * ================================================================ */
  var F2_MOSS = ['#1f5560', '#2b7076', '#3f8f86', '#74bfa2'];
  var F2_PUDDLES = [[118, 107, 9, 2], [44, 109, 8, 2], [196, 110, 8, 2], [22, 137, 7, 2], [236, 136, 7, 2], [150, 133, 6, 1]];

  function drawColumnF2(g, cx, topY, baseY) {
    var FL = ['#142238', '#3a5578', '#55759a', '#416084', '#2b4566', '#4a6b90', '#6688ae', '#355174',
      '#47688c', '#5d7fa5', '#2e496c', '#405f83', '#263f60', '#365377', '#213a58', '#132036', '#14223a'];
    var xs, x, top, bottom = baseY;
    /* abacus and echinus */
    rect(g, cx - 12, topY, 25, 4, '#101c30');
    rect(g, cx - 11, topY + 1, 23, 3, '#436188');
    rect(g, cx - 11, topY + 1, 23, 1, '#7b9ec4');
    rect(g, cx - 12, topY + 4, 25, 2, '#2a4568');
    rect(g, cx - 10, topY + 6, 21, 3, '#355476');
    rect(g, cx - 10, topY + 6, 21, 1, '#6f92b8');
    rect(g, cx - 9, topY + 9, 19, 2, '#223c5c');
    /* fluted shaft */
    for (xs = -8; xs <= 8; xs++) {
      x = cx + xs; top = topY + 11;
      rect(g, x, top, 1, bottom - top, FL[xs + 8]);
      px(g, x, top, xs < 0 ? '#7a9cc2' : '#4a6b90');
    }
    /* drum joints, wet sheen and algae */
    rect(g, cx - 8, topY + 23, 17, 1, '#1c3352');
    rect(g, cx - 8, topY + 41, 17, 1, '#1c3352');
    rect(g, cx - 8, topY + 59, 17, 1, '#1c3352');
    rect(g, cx - 6, topY + 26, 1, 10, '#7ba3c8');
    rect(g, cx - 5, topY + 30, 1, 14, '#5d86ae');
    rect(g, cx + 2, topY + 34, 1, 8, '#6b93ba');
    drawMoss(g, cx - 5, baseY - 9, 4, 4, 21, F2_MOSS);
    drawMoss(g, cx + 4, baseY - 4, 6, 2, 23, F2_MOSS);
  }

  function drawOutlet(g, cx, cy) {
    var top = cy + 9, bot = 86, hgt = bot - top;
    /* stone and bronze drain mouth */
    ellipse(g, cx, cy, 10, 10, '#0c1a2c');
    ellipse(g, cx, cy, 9, 9, '#35557a');
    ellipse(g, cx - 1, cy - 1, 7, 7, '#4d7198');
    arcPixels(g, cx, cy, 8, Math.PI * 0.9, Math.PI * 1.7, '#8fb4d8');
    arcPixels(g, cx, cy, 8, Math.PI * 0.08, Math.PI * 0.6, '#213b5a');
    ellipse(g, cx, cy, 5, 5, '#0a1728');
    ellipse(g, cx, cy + 1, 4, 3, '#144260');
    px(g, cx - 2, cy + 1, '#2f86a4');
    px(g, cx - 6, cy - 4, '#8fb4d8'); px(g, cx + 5, cy - 5, '#2a4668');
    px(g, cx - 6, cy + 5, '#2a4668'); px(g, cx + 5, cy + 4, '#8fb4d8');
    /* steady spill ribbon into the pool */
    if (hgt > 0) {
      rect(g, cx - 3, top, 6, hgt, '#123656');
      rect(g, cx - 2, top, 4, hgt, '#246c8c');
      rect(g, cx - 1, top, 2, hgt, '#49a2be');
      px(g, cx - 1, top, '#8fe0ec');
      px(g, cx - 4, top + 4, '#5fc0d8'); px(g, cx + 3, top + 11, '#3d93b2');
    }
  }

  function drawF2Puddle(g, cx, cy, rx, ry) {
    ellipse(g, cx, cy, rx + 1, ry + 1, '#233c58');
    ellipse(g, cx, cy, rx, ry, '#286084');
    ellipse(g, cx - 1, cy, Math.max(1, rx - 2), Math.max(1, ry - 1), '#3b86a8');
    if (rx >= 6) rect(g, cx - 3, cy - 1, 4, 1, '#9fe4f0');
    px(g, cx + Math.round(rx * 0.4), cy, '#d8fbff');
  }

  function drawF2Post(g, ox, mirror) {
    function pr(x, y, w, h, c) { rect(g, mirror ? ox + 16 - x - w : ox + x, y, w, h, c); }
    function pp(x, y, c) { px(g, mirror ? ox + 16 - x - 1 : ox + x, y, c); }
    /* cap */
    pr(0, 130, 16, 4, '#102036');
    pr(1, 131, 14, 3, '#6f91b0');
    pr(1, 131, 14, 1, '#accbe0');
    pp(3, 133, '#3e5d7e');
    pr(2, 134, 12, 2, '#1b324a');
    pr(3, 134, 10, 1, '#49698a');
    /* body */
    pr(3, 136, 10, 12, '#152b43');
    pr(4, 136, 8, 12, '#4a6a8a');
    pr(4, 136, 2, 12, '#7697b6');
    pr(10, 137, 2, 11, '#2b4664');
    pr(5, 143, 3, 2, '#5f82a2');
    pr(4, 146, 8, 1, '#243d5a');
    /* base in water */
    pr(1, 147, 14, 5, '#12243a');
    pr(2, 147, 12, 3, '#3f5f80');
    pr(2, 147, 12, 1, '#7d9db9');
    pr(2, 150, 12, 2, '#213a55');
    var bx = mirror ? ox + 10 : ox + 6;
    drawMoss(g, bx, 149, 5, 2, 91, F2_MOSS);
  }

  function paintF2Static(g) {
    var i, x, y, half, inner, outer, ix0, ix1, ox0, ox1, rx0, rw, band, rc, rcHi;
    var x0, x1, c, len, wc, wh, maxW, top, bot, hgt;

    rect(g, 0, 0, W, H, '#0b1526');

    /* wet ashlar wall and low ceiling */
    paintWall(g, 0, 8, W, 86, 9, ['#223350', '#1f2f4a', '#273a58', '#1c2a43', '#2b3f5e'], '#0c1628', '#445f82', '#16253c', 211);
    rect(g, 0, 0, W, 8, '#0a1322');
    rect(g, 0, 0, W, 1, '#293e5e');
    rect(g, 0, 1, W, 1, '#1b2c46');
    rect(g, 0, 6, W, 2, '#070e1a');
    for (i = 0; i < 20; i++) {
      x = 3 + i * 13;
      rect(g, x, 3, 6, 1, '#152640');
      if (i % 3 === 0) px(g, x + 2, 4, '#2d4568');
    }
    /* seepage streaks */
    for (i = 0; i < 40; i++) {
      x = Math.floor(hash(i, 2, 212) * W);
      y = 10 + Math.floor(hash(i, 3, 213) * 34);
      len = 6 + Math.floor(hash(i, 4, 214) * 22);
      if (y + len > 80) len = 80 - y;
      if (len < 2) continue;
      if (i % 3 === 0) rect(g, x, y, 1, len, '#3e5b7e');
      else if (i % 3 === 1) rect(g, x, y, 1, len, '#182842');
      else { rect(g, x, y, 1, len, '#1b2e4a'); px(g, x, y + len - 1, '#5b86a8'); }
    }

    /* deep arch interior */
    var ob = [[5, 18, '#0a1e33'], [23, 17, '#0d2942'], [40, 16, '#123854'], [56, 7, '#164562'], [63, 7, '#1a4d6c'], [70, 15, '#1f5c7c']];
    for (i = 0; i < ob.length; i++) {
      for (y = ob[i][0]; y < ob[i][0] + ob[i][1] && y <= 84; y++) {
        half = archHalf(y, 36, 32);
        if (half < 0.5) continue;
        x0 = Math.round(128 - half); x1 = Math.round(128 + half);
        rect(g, x0, y, x1 - x0 + 1, 1, ob[i][2]);
        if (i > 0 && y === ob[i][0]) ditherRowSpan(g, y, x0, x1, ob[i - 1][2], 0);
        if (y === ob[i][0] + ob[i][1] - 1 && i < ob.length - 1) ditherRowSpan(g, y, x0, x1, ob[i + 1][2], 1);
      }
    }
    /* far vault silhouettes and mist behind the fall */
    ditherEllipse(g, 108, 60, 8, 20, '#1a476e', 0);
    ditherEllipse(g, 148, 60, 8, 20, '#1a476e', 1);
    ditherEllipse(g, 128, 48, 18, 22, '#2a6c94', 0);

    /* waterfall body, clipped to the arch opening */
    for (y = 6; y <= 82; y++) {
      wc = 128 + Math.round(Math.sin(y * 0.18));
      wh = 8 + Math.round(Math.sin(y * 0.33));
      maxW = Math.floor(archHalf(y, 36, 32) - 2);
      if (maxW < 2) continue;
      if (wh > maxW) wh = maxW;
      rect(g, wc - wh, y, wh * 2 + 1, 1, '#123e5c');
      rect(g, wc - wh + 1, y, wh * 2 - 1, 1, '#1d5f80');
      rect(g, wc - wh + 3, y, wh * 2 - 5, 1, '#2c83a6');
      if (wh > 5) rect(g, wc - wh + 5, y, wh * 2 - 9, 1, '#47a6c4');
      rect(g, wc - 2, y, 4, 1, '#6ecce0');
    }
    for (i = 0; i < 5; i++) {
      x = 123 + i * 2;
      rect(g, x, 12 + (i % 2) * 4, 1, 46, i % 2 ? '#8fe0ec' : '#59b8d4');
    }
    /* splash base at the lip of the pool */
    ellipse(g, 128, 81, 17, 4, '#2a7c9e');
    ellipse(g, 128, 80, 11, 3, '#59b8d0');
    ellipse(g, 128, 79, 5, 2, '#9fe8f2');
    ditherEllipse(g, 128, 78, 18, 5, '#8fe0ec', 0);

    /* voussoir ring, clipped by the top of the chamber */
    for (y = 0; y <= 84; y++) {
      inner = (y < 5) ? 0 : archHalf(y, 36, 32);
      outer = archHalf(y, 36, 38);
      if (outer < 1) continue;
      ox0 = Math.round(128 - outer); ox1 = Math.round(128 + outer);
      band = Math.floor(y / 6);
      rc = (band & 1) ? '#314b70' : '#294161';
      rcHi = (band & 1) ? '#5b7da3' : '#4d6f95';
      if (inner < 1) {
        rect(g, ox0, y, ox1 - ox0 + 1, 1, (y % 6 === 0) ? '#0a1628' : rc);
        if (y % 6 === 1) rect(g, ox0 + 1, y, Math.max(1, ox1 - ox0 - 2), 1, rcHi);
        px(g, ox0, y, rcHi);
        px(g, ox1, y, '#0e1d32');
        continue;
      }
      ix0 = Math.round(128 - inner); ix1 = Math.round(128 + inner);
      if (ix0 - 1 >= ox0) {
        rect(g, ox0, y, ix0 - ox0, 1, rc);
        if (y % 6 === 0) rect(g, ox0, y, ix0 - ox0, 1, '#0b182a');
        else if (y % 6 === 1) rect(g, ox0 + 1, y, Math.max(1, ix0 - ox0 - 3), 1, rcHi);
        px(g, ox0, y, rcHi);
        px(g, ix0 - 1, y, '#081422');
        if (y % 6 === 2 && ix0 - 2 > ox0) px(g, ix0 - 2, y, '#6f92b8');
      }
      if (ix1 + 1 <= ox1) {
        rx0 = ix1 + 1; rw = ox1 - rx0 + 1;
        rect(g, rx0, y, rw, 1, rc);
        if (y % 6 === 0) rect(g, rx0, y, rw, 1, '#0b182a');
        else if (y % 6 === 1) rect(g, rx0, y, Math.max(1, rw - 2), 1, rcHi);
        px(g, rx0, y, rcHi);
        px(g, ox1, y, '#081422');
        if (y % 6 === 2 && ix1 + 2 < ox1) px(g, ix1 + 2, y, '#6f92b8');
      }
    }
    /* keystone with a teal rune */
    rect(g, 120, 0, 16, 13, '#0a1628');
    rect(g, 121, 0, 14, 12, '#3f5c84');
    rect(g, 122, 0, 12, 3, '#6d8eb2');
    rect(g, 122, 4, 2, 7, '#4d6f95');
    rect(g, 133, 4, 2, 7, '#22395a');
    rect(g, 126, 4, 4, 6, '#1a3050');
    px(g, 127, 5, '#4fc6dc'); px(g, 128, 6, '#8fe0ec'); px(g, 127, 8, '#4fc6dc'); px(g, 128, 5, '#8fe0ec');

    /* wet moss at the wall foot */
    drawMoss(g, 74, 79, 10, 3, 31, F2_MOSS);
    drawMoss(g, 178, 78, 10, 3, 32, F2_MOSS);
    drawMoss(g, 86, 62, 5, 2, 33, F2_MOSS);
    drawMoss(g, 171, 70, 5, 2, 34, F2_MOSS);

    /* columns rising from the flood */
    drawColumnF2(g, 20, 10, 90);
    drawColumnF2(g, 236, 10, 90);

    /* wall drains pouring into the pool */
    drawOutlet(g, 56, 44);
    drawOutlet(g, 200, 44);

    /* pool behind the causeway */
    rect(g, 0, 82, W, 20, '#1a4d6e');
    rect(g, 0, 82, W, 7, '#1a4d6e');
    rect(g, 0, 89, W, 7, '#1e5a7e');
    rect(g, 0, 96, W, 6, '#23678d');
    ditherRow(g, 88, '#1e5a7e', 0);
    ditherRow(g, 89, '#1a4d6e', 1);
    ditherRow(g, 95, '#23678d', 0);
    ditherRow(g, 96, '#1e5a7e', 1);
    /* static dark reflections and upward glow */
    for (i = 0; i < 18; i++) {
      x = Math.floor(hash(i, 5, 215) * W);
      y = 84 + Math.floor(hash(i, 6, 216) * 14);
      len = 4 + Math.floor(hash(i, 7, 217) * 8);
      rect(g, x, y, len, 1, i % 2 ? '#15405f' : '#2a6c90');
    }
    rect(g, 98, 86, 6, 12, '#143a58'); rect(g, 152, 86, 6, 12, '#143a58');
    ditherEllipse(g, 128, 92, 16, 7, '#3182a4', 0);
    ditherEllipse(g, 128, 93, 9, 4, '#59b6d0', 1);
    /* lapping foam at the wall foot */
    for (x = 2; x < W; x += 7) {
      if (hash(x, 9, 218) > 0.42) rect(g, x, 82, 2 + (x % 3), 1, '#8fd6e2');
      if (hash(x, 10, 219) > 0.7) px(g, x + 1, 83, '#c8f6fa');
    }

    /* raised stone causeway */
    rect(g, 0, 100, W, 1, '#0f2c45');
    rect(g, 0, 101, W, 1, '#9fc1d6');
    rect(g, 0, 102, W, 1, '#6e91ae');
    rect(g, 0, 103, W, 1, '#4c6c8a');
    paintSlabs(g, 104, 116, ['#546c86', '#4e6680', '#59728c', '#4a627c'], '#819db8', '#263952', '#3c546e', 221, 28, 46);
    paintSlabs(g, 116, 130, ['#4d657f', '#47607a', '#526a84', '#445c76'], '#7b97b2', '#22354e', '#364e68', 222, 30, 50);
    paintSlabs(g, 130, 143, ['#465e78', '#405973', '#4b637d'], '#738faa', '#1f3149', '#304862', 223, 32, 54);

    /* wet sheen kept gentle over the stage */
    sparseEllipse(g, 66, 111, 26, 4, '#6c8aa6', 0);
    sparseEllipse(g, 192, 114, 22, 4, '#6785a1', 1);
    sparseEllipse(g, 128, 108, 16, 2, '#63819e', 0);
    sparseEllipse(g, 128, 124, 40, 9, '#5b7692', 0);

    /* puddles, algae and damp moss */
    for (i = 0; i < F2_PUDDLES.length; i++) drawF2Puddle(g, F2_PUDDLES[i][0], F2_PUDDLES[i][1], F2_PUDDLES[i][2], F2_PUDDLES[i][3]);
    drawMoss(g, 16, 106, 8, 2, 71, F2_MOSS);
    drawMoss(g, 240, 108, 8, 2, 72, F2_MOSS);
    drawMoss(g, 88, 105, 6, 2, 73, F2_MOSS);
    drawMoss(g, 166, 105, 6, 2, 74, F2_MOSS);
    drawMoss(g, 136, 106, 4, 1, 75, F2_MOSS);
    drawMoss(g, 26, 132, 6, 2, 76, F2_MOSS);
    drawMoss(g, 230, 131, 6, 2, 77, F2_MOSS);
    drawMoss(g, 110, 140, 5, 2, 78, F2_MOSS);
    drawMoss(g, 148, 140, 5, 2, 79, F2_MOSS);
    for (i = 0; i < 16; i++) {
      x = 12 + Math.floor(hash(i, 8, 224) * 232);
      y = 106 + Math.floor(hash(i, 9, 225) * 34);
      if (i % 3 === 0) { px(g, x, y, '#3d8f8a'); px(g, x + 1, y, '#5fae9c'); }
      else px(g, x, y, '#325d82');
    }

    /* bright wet lip of the causeway */
    rect(g, 0, 141, W, 1, '#a6c4da');
    rect(g, 0, 142, W, 1, '#7b9bb8');
    rect(g, 0, 143, W, 1, '#466180');
    rect(g, 0, 144, W, 1, '#22364f');
    rect(g, 0, 145, W, 1, '#122338');

    /* foreground flood, below the panel line */
    rect(g, 0, 146, W, 20, '#1a4c70');
    rect(g, 0, 166, W, 24, '#164368');
    rect(g, 0, 190, W, 26, '#12395c');
    rect(g, 0, 216, W, 24, '#0d2d4c');
    ditherRow(g, 165, '#164368', 0);
    ditherRow(g, 166, '#1a4c70', 1);
    ditherRow(g, 189, '#12395c', 0);
    ditherRow(g, 190, '#164368', 1);
    ditherRow(g, 215, '#0d2d4c', 0);
    ditherRow(g, 216, '#12395c', 1);
    for (i = 0; i < 22; i++) {
      x = Math.floor(hash(i, 11, 226) * W);
      y = 150 + Math.floor(hash(i, 12, 227) * 84);
      len = 4 + Math.floor(hash(i, 13, 228) * 8);
      rect(g, x, y, len, 1, i % 3 === 0 ? '#2a6c92' : (i % 3 === 1 ? '#255f86' : '#1f547c'));
      if (i % 4 === 0) px(g, x + 1, y, '#3f8cb0');
    }
    /* causeway corner posts standing in the flood */
    drawF2Post(g, 0, false);
    drawF2Post(g, 240, true);
    ellipse(g, 8, 152, 10, 2, '#9fdfea');
    ellipse(g, 7, 152, 6, 1, '#17476a');
    ellipse(g, 248, 152, 10, 2, '#9fdfea');
    ellipse(g, 249, 152, 6, 1, '#17476a');
  }

  function f2Fx(g, t) {
    var i, k, x, y, ph, len, c, rx, len2, wc, oh, cx, top, bot, hgt, w, px0;

    /* drifting highlights on the pool */
    for (i = 0; i < 16; i++) {
      y = 83 + Math.floor(hash(i, 1, 941) * 17);
      if (y > 100) continue;
      x = mod(hash(i, 2, 942) * 360 + t * (4 + (i % 4) * 2) * (i % 2 ? 1 : -1), 380) - 50;
      len = 3 + Math.floor(hash(i, 3, 943) * 6);
      c = (i % 3 === 0) ? '#8fe0ec' : ((i % 3 === 1) ? '#53a9c6' : '#3f8fb0');
      rect(g, x, y, len, 1, c);
      if (c === '#8fe0ec') px(g, x + 1, y, '#d8fbff');
    }
    /* rings spreading from the splash */
    for (k = 0; k < 3; k++) {
      ph = mod(t * 0.8 + k / 3, 1);
      rx = Math.round(6 + ph * 30);
      len2 = Math.max(2, Math.round(7 * (1 - ph) + 2));
      y = 84 + (k % 2);
      c = ph < 0.55 ? '#8fe0ec' : '#3f8fb0';
      rect(g, 128 - rx - len2, y, len2, 1, c);
      rect(g, 128 + rx, y, len2, 1, c);
      px(g, 128 - rx - len2 + 1, y - 1, '#c8f6fa');
      px(g, 128 + rx + len2 - 2, y - 1, '#c8f6fa');
    }
    /* splash flecks at the foot of the fall */
    for (i = 0; i < 8; i++) {
      ph = mod(hash(i, 4, 944) * 7 + t * 1.6 * (0.7 + hash(i, 5, 945)), 1);
      x = 118 + Math.round(hash(i, 6, 946) * 20 + Math.sin(t * 4 + i) * 2);
      y = Math.round(78 - ph * 4 + ph * ph * 3);
      if (Math.floor(t * 9 + i) % 4 !== 0) px(g, x, y, i % 2 ? '#ffffff' : '#b8f2f8');
    }
    /* falling bright streaks inside the arch only */
    for (k = 0; k < 11; k++) {
      ph = mod(hash(k, 7, 947) + t * (0.55 + (k % 3) * 0.12), 1);
      y = 7 + ph * 74;
      len = 3 + (k % 3) * 2;
      x = 120 + k * 2 + Math.round(Math.sin(t + k) * 0.6);
      oh = archHalf(y, 36, 32);
      if (oh < 3 || Math.abs(x - 128) > oh - 2) continue;
      if (y + len > 82) len = Math.max(1, Math.round(82 - y));
      rect(g, x, Math.round(y), 1, len, k % 3 === 0 ? '#d8fbff' : (k % 2 ? '#8fe0ec' : '#b8f4f8'));
    }
    /* bright pulses sliding down the drain spills */
    for (i = 0; i < 2; i++) {
      cx = i === 0 ? 56 : 200;
      for (k = 0; k < 2; k++) {
        ph = mod(t * 0.9 + k / 2 + i * 0.37, 1);
        x = cx - 2 + k * 3 + Math.round(Math.sin(t * 3 + k + cx) * 0.5);
        y = Math.round(55 + ph * 27);
        rect(g, x, y, 1, 3, k % 2 ? '#b8f4f8' : '#8fe0ec');
        px(g, x, y, '#ffffff');
      }
      if (Math.sin(t * 3 + cx) > 0.2) px(g, cx - 1, 47, '#8fe0ec');
    }
    /* drips falling from the chamber roof */
    var drips = [38, 72, 86, 170, 184, 218];
    for (i = 0; i < drips.length; i++) {
      ph = mod(t * (0.35 + (i % 3) * 0.08) + i * 0.27, 1);
      y = 10 + Math.round(ph * ph * 70);
      rect(g, drips[i], y, 1, 2, '#aef4ff');
      px(g, drips[i], y, '#ffffff');
    }
    /* wet glints on the columns */
    for (i = 0; i < 2; i++) {
      cx = i === 0 ? 20 : 236;
      y = 24 + mod(t * 9 + i * 23, 56);
      px(g, cx - 6, y, '#b4d8f0');
      px(g, cx - 5, y + 1, '#7ba3c8');
      px(g, cx + 2, 24 + mod(56 - t * 7 + i * 17, 56), '#8fb4d8');
    }
    /* puddle glints */
    for (i = 0; i < F2_PUDDLES.length; i++) {
      rx = F2_PUDDLES[i][2];
      ph = mod(t * (2.6 + (i % 2)) + i * 0.37, 1);
      px0 = F2_PUDDLES[i][0] - rx + 2 + Math.round(ph * Math.max(1, 2 * rx - 4));
      px(g, px0, F2_PUDDLES[i][1], '#d8fbff');
      px(g, px0 + 1, F2_PUDDLES[i][1], '#8fe0ec');
    }
    /* foreground flood motes and post foam, hidden under the panel but complete */
    for (i = 0; i < 10; i++) {
      y = 152 + i * 9 + (i % 2) * 2;
      x = mod(hash(i, 8, 948) * 300 + t * (4 + (i % 3)) * (i % 2 ? 1 : -1), 310) - 25;
      len = 4 + (i % 3) * 2;
      rect(g, x, y, len, 1, i % 2 ? '#2f7198' : '#276489');
      px(g, x + 1, y, '#4a96b8');
    }
    for (i = 0; i < 2; i++) {
      if (Math.sin(t * 2.4 + i * 2.1) > 0.2) {
        px(g, (i ? 248 : 8) + Math.round(Math.sin(t * 1.7 + i) * 4), 152 + (i % 2), '#c8f6fa');
      }
    }
  }

  /* ================================================================
   *  F3 — Ancient barracks with crossed banners
   * ================================================================ */
  function drawDiamond(g, cx, cy, r, outline, hi, lo) {
    var dy, hw, c;
    for (dy = -r; dy <= r; dy++) {
      hw = r - Math.abs(dy);
      rect(g, cx - hw, cy + dy, hw * 2 + 1, 1, outline);
    }
    for (dy = -r + 1; dy <= r - 1; dy++) {
      hw = r - 1 - Math.abs(dy);
      c = dy < 0 ? hi : (dy === 0 ? '#e6b84c' : lo);
      rect(g, cx - hw, cy + dy, hw * 2 + 1, 1, c);
    }
    if (r > 2) px(g, cx - (r - 2), cy - 1, '#fff2b0');
  }

  function drawBrace(g, x0, y0, x1, y1) {
    linePx(g, x0, y0, x1, y1, '#1c100c');
    linePx(g, x0 + 1, y0, x1 + 1, y1, '#4a2e1c');
    linePx(g, x0, y0 + 1, x1, y1 + 1, '#4a2e1c');
    linePx(g, x0 + 1, y0 + 1, x1 + 1, y1 + 1, '#7a5232');
    linePx(g, x0, y0 + 2, x1, y1 + 2, '#2a1a12');
  }

  function drawSlit(g, cx, y0, y1) {
    var y;
    rect(g, cx - 5, y0 - 3, 10, 3, '#13161f');
    rect(g, cx - 5, y1, 10, 3, '#13161f');
    rect(g, cx - 4, y0, 8, y1 - y0, '#0f1524');
    for (y = y0 + 1; y < y1 - 1; y++) {
      var u = (y - y0) / (y1 - y0);
      rect(g, cx - 3, y, 6, 1, u < 0.35 ? '#223b5e' : (u < 0.7 ? '#1e3556' : '#19304e'));
    }
    ditherRowSpan(g, y0 + 5, cx - 3, cx + 2, '#2f4f76', 0);
    ditherRowSpan(g, y0 + 6, cx - 3, cx + 2, '#2f4f76', 1);
    rect(g, cx - 5, y0 + 2, 1, y1 - y0 - 4, '#5c5662');
    rect(g, cx + 4, y0 + 2, 1, y1 - y0 - 4, '#2a2832');
    rect(g, cx - 5, y0 - 3, 10, 1, '#5a5462');
    rect(g, cx - 4, y0 + 9, 8, 1, '#0d0d16');
    px(g, cx + 2, y0 + 9, '#4a4a5c');
  }

  function drawTorchBracket(g, cx) {
    rect(g, cx - 4, 50, 8, 12, '#17141c');
    rect(g, cx - 3, 51, 6, 10, '#3b3648');
    px(g, cx - 3, 51, '#6a6480'); px(g, cx + 2, 59, '#4a4458');
    rect(g, cx - 5, 50, 10, 1, '#0e0c14');
    rect(g, cx - 5, 61, 10, 1, '#0e0c14');
    px(g, cx - 2, 53, '#c89a3a'); px(g, cx + 1, 58, '#e6b84c');
    /* torch shaft and bowl */
    rect(g, cx - 2, 42, 5, 14, '#1c100c');
    rect(g, cx - 1, 42, 3, 14, '#6e4628');
    rect(g, cx - 1, 43, 1, 12, '#b9824c');
    rect(g, cx - 5, 45, 11, 2, '#17141c');
    rect(g, cx - 4, 45, 9, 1, '#c89a3a');
    px(g, cx - 3, 45, '#ffe08a');
    rect(g, cx - 4, 47, 9, 2, '#3a2a20');
    rect(g, cx - 3, 47, 7, 1, '#7a5a2e');
    rect(g, cx - 3, 44, 7, 1, '#a8441e');
    px(g, cx - 1, 44, '#ff9a3a'); px(g, cx + 1, 44, '#ffd35a');
  }

  function bannerTopL(x) { return 74 - (164 - x) * (62 / 72) + 2; }
  function bannerTopR(x) { return 74 - (92 - x) * (62 / 72) + 2; }

  function drawHangingBanner(g, x0, x1, topFn, midX, seed) {
    var x, top, botBase, bot, shift, mid = (x0 + x1) / 2, u, c;
    var f1 = x0 + Math.round((x1 - x0) * 0.4), f2 = x0 + Math.round((x1 - x0) * 0.63);
    for (x = x0; x <= x1; x++) {
      top = Math.round(topFn(x));
      botBase = top + 32;
      shift = Math.round(Math.max(0, 4 - Math.abs(x - mid)) * 1.4);
      bot = botBase - shift;
      u = (x - x0) / (x1 - x0);
      c = u < 0.24 ? '#b4363e' : (u > 0.78 ? '#7f1f2a' : '#a12b34');
      rect(g, x, top, 1, bot - top + 1, c);
      /* gold edging follows the swallowtail */
      rect(g, x, top, 1, 2, '#e6b84c');
      px(g, x, top, '#ffe08a');
      px(g, x, top + 1, '#c8943a');
      rect(g, x, bot - 1, 1, 2, '#c8943a');
      px(g, x, bot, '#8a6424');
      if ((x - x0) % 5 === 1) px(g, x, bot - 3, '#ffe08a');
    }
    /* folds */
    for (x = f1; x <= f1 + 1; x++) {
      top = Math.round(topFn(x));
      rect(g, x, top + 4, 1, 22, '#7d1f2b');
      px(g, x + 1, top + 5, '#b83a42'); px(g, x + 1, top + 13, '#b83a42');
    }
    for (x = f2; x <= f2 + 1; x++) {
      top = Math.round(topFn(x));
      rect(g, x, top + 5, 1, 20, '#7d1f2b');
      px(g, x - 1, top + 7, '#b83a42'); px(g, x - 1, top + 15, '#b83a42');
    }
    /* crest: gold diamond over a little wave */
    top = Math.round(topFn(midX));
    var ey = top + 13;
    drawDiamond(g, midX, ey, 4, '#5e1622', '#ffe08a', '#c8943a');
    rect(g, midX - 1, ey - 1, 2, 2, '#7d1f2b');
    px(g, midX, ey - 2, '#ffd86a'); px(g, midX, ey + 2, '#8a6424');
    rect(g, midX - 3, ey + 5, 2, 1, '#e6b84c');
    rect(g, midX - 1, ey + 6, 2, 1, '#ffd86a');
    rect(g, midX + 1, ey + 5, 2, 1, '#e6b84c');
  }

  function drawPole(g, x0, y0, x1, y1) {
    linePx(g, x0 + 1, y0 + 1, x1 + 1, y1 + 1, '#22140e');
    linePx(g, x0, y0 + 1, x1, y1 + 1, '#3a2416');
    linePx(g, x0 + 1, y0, x1 + 1, y1, '#3a2416');
    linePx(g, x0, y0, x1, y1, '#7a4c2c');
    linePx(g, x0 - 1, y0 - 1, x1 - 1, y1 - 1, '#b9824c');
  }

  function drawCrossedBanners(g) {
    /* cloth first, then poles and the central boss in front */
    drawHangingBanner(g, 96, 125, bannerTopL, 110.5, 51);
    drawHangingBanner(g, 131, 160, bannerTopR, 145.5, 52);
    drawPole(g, 164, 74, 92, 12);
    drawPole(g, 92, 74, 164, 12);
    /* lower pole caps */
    drawDiamond(g, 92, 75, 2, '#22140e', '#ffe08a', '#a87a34');
    drawDiamond(g, 164, 75, 2, '#22140e', '#ffe08a', '#a87a34');
    /* gold spearhead finials at the upper tips */
    drawDiamond(g, 92, 9, 5, '#22140e', '#ffe08a', '#c8943a');
    drawDiamond(g, 164, 9, 5, '#22140e', '#ffe08a', '#c8943a');
    rect(g, 88, 15, 8, 2, '#22140e');
    rect(g, 89, 15, 6, 1, '#e6b84c');
    rect(g, 160, 15, 8, 2, '#22140e');
    rect(g, 161, 15, 6, 1, '#e6b84c');
    /* round boss tied over the crossing */
    ellipse(g, 128, 43, 9, 9, '#22140e');
    ellipse(g, 128, 43, 8, 8, '#c8943a');
    arcPixels(g, 128, 43, 7, Math.PI * 1.05, Math.PI * 1.62, '#ffe08a');
    arcPixels(g, 128, 43, 7, Math.PI * 0.08, Math.PI * 0.62, '#7a5024');
    ellipse(g, 128, 43, 6, 6, '#7d1f2b');
    ellipse(g, 128, 43, 4, 4, '#a12b34');
    px(g, 128, 40, '#ffe08a');
    rect(g, 126, 41, 2, 1, '#ffd86a');
    rect(g, 129, 42, 2, 1, '#ffd86a');
    rect(g, 126, 44, 2, 1, '#e6b84c');
    px(g, 128, 45, '#ffd86a');
    px(g, 123, 43, '#ffe08a'); px(g, 133, 43, '#ffe08a');
  }

  function drawWeaponRack(g) {
    var i, sx, sy;
    /* shadowed backing panel */
    rect(g, 14, 58, 40, 42, '#1c100c');
    rect(g, 15, 59, 38, 40, '#2a1d1b');
    for (i = 0; i < 6; i++) rect(g, 17, 63 + i * 6, 34, 1, '#221715');
    /* three spears */
    var spears = [[22, 30], [30, 27], [38, 31]];
    for (i = 0; i < spears.length; i++) {
      sx = spears[i][0]; sy = spears[i][1];
      rect(g, sx, sy + 6, 2, 90 - sy, '#2a1a12');
      rect(g, sx, sy + 6, 1, 90 - sy, '#8a5a34');
      px(g, sx, sy + 8, '#b9824c');
      /* leaf-shaped iron head and gold ferrule */
      rect(g, sx - 1, sy, 4, 5, '#8fa0b8');
      rect(g, sx, sy - 4, 2, 5, '#dfe8f4');
      px(g, sx, sy - 4, '#ffffff'); px(g, sx + 1, sy - 2, '#ffffff');
      rect(g, sx - 1, sy, 1, 4, '#c6d2e2');
      rect(g, sx + 2, sy + 1, 1, 4, '#6f819b');
      rect(g, sx - 3, sy + 5, 8, 1, '#c89a3a');
      px(g, sx - 2, sy + 5, '#ffe08a');
    }
    /* short sword on the right of the rack */
    rect(g, 44, 64, 2, 17, '#dfe8f4');
    rect(g, 45, 65, 1, 15, '#9fb0c8');
    px(g, 44, 64, '#ffffff');
    rect(g, 42, 81, 6, 1, '#c89a3a'); px(g, 43, 81, '#ffe08a');
    rect(g, 44, 82, 2, 5, '#5a3822'); px(g, 44, 82, '#8a5a34');
    rect(g, 43, 87, 3, 1, '#ffe08a');
    /* round shield */
    ellipse(g, 33, 82, 7, 7, '#1c100c');
    ellipse(g, 33, 82, 6, 6, '#c89a3a');
    ellipse(g, 33, 82, 5, 5, '#8a6424');
    ellipse(g, 33, 82, 4, 4, '#a12b34');
    ellipse(g, 33, 82, 3, 3, '#b4363e');
    px(g, 31, 80, '#d85a52'); px(g, 30, 82, '#ffe08a'); px(g, 36, 82, '#ffe08a');
    ellipse(g, 33, 82, 1, 1, '#ffe08a');
    /* oak frame in front */
    rect(g, 14, 55, 5, 47, '#1c100c');
    rect(g, 15, 55, 3, 47, '#6e4628');
    rect(g, 15, 56, 1, 45, '#b9824c');
    rect(g, 16, 60, 1, 39, '#3a2416');
    rect(g, 49, 55, 5, 47, '#1c100c');
    rect(g, 50, 55, 3, 47, '#6e4628');
    rect(g, 50, 56, 1, 45, '#b9824c');
    rect(g, 51, 60, 1, 39, '#3a2416');
    rect(g, 14, 55, 40, 4, '#1c100c');
    rect(g, 15, 55, 38, 1, '#8a5a34');
    rect(g, 15, 56, 38, 2, '#4a2e1c');
    rect(g, 14, 94, 40, 4, '#1c100c');
    rect(g, 15, 94, 38, 1, '#7a5232');
    rect(g, 15, 95, 38, 2, '#3a2416');
    px(g, 17, 57, '#c89a3a'); px(g, 50, 57, '#c89a3a');
    px(g, 17, 96, '#c89a3a'); px(g, 50, 96, '#c89a3a');
    rect(g, 18, 98, 5, 3, '#1c100c'); rect(g, 46, 98, 5, 3, '#1c100c');
  }

  function drawBunkBed(g) {
    var i, x;
    /* posts */
    rect(g, 204, 56, 5, 46, '#1c100c');
    rect(g, 205, 56, 3, 45, '#5a3822');
    rect(g, 205, 57, 1, 43, '#9a6a3e');
    rect(g, 206, 62, 1, 37, '#3a2416');
    rect(g, 237, 56, 5, 46, '#1c100c');
    rect(g, 238, 56, 3, 45, '#5a3822');
    rect(g, 238, 57, 1, 43, '#9a6a3e');
    rect(g, 239, 62, 1, 37, '#3a2416');
    rect(g, 205, 53, 3, 3, '#1c100c'); px(g, 206, 53, '#c89a3a');
    rect(g, 238, 53, 3, 3, '#1c100c'); px(g, 239, 53, '#c89a3a');

    /* top bunk */
    rect(g, 208, 65, 31, 9, '#1c100c');
    rect(g, 209, 66, 29, 7, '#d8cfb8');
    rect(g, 209, 66, 29, 1, '#f4ecd8');
    rect(g, 209, 71, 29, 1, '#a89a82');
    rect(g, 210, 64, 10, 7, '#8f826e');
    rect(g, 211, 65, 8, 5, '#f0e8d4');
    rect(g, 211, 65, 8, 1, '#fff8e8');
    px(g, 211, 69, '#c8bca4');
    rect(g, 221, 64, 17, 9, '#3a1418');
    rect(g, 222, 65, 16, 7, '#932630');
    rect(g, 222, 65, 16, 2, '#b4363e');
    rect(g, 222, 67, 16, 1, '#c8943a');
    px(g, 224, 67, '#ffe08a'); px(g, 230, 67, '#ffe08a'); px(g, 235, 67, '#ffe08a');
    rect(g, 222, 70, 16, 1, '#8a2029');
    rect(g, 222, 72, 16, 2, '#7f1f2a');
    rect(g, 222, 73, 16, 1, '#5e1622');
    for (i = 0; i < 3; i++) px(g, 224 + i * 6, 74, '#c89a3a');
    /* rail under top bunk */
    rect(g, 207, 76, 33, 4, '#1c100c');
    rect(g, 208, 76, 31, 1, '#8a5a34');
    rect(g, 208, 77, 31, 2, '#5a3822');
    rect(g, 208, 79, 31, 1, '#2a1a12');

    /* bottom bunk */
    rect(g, 208, 83, 31, 9, '#1c100c');
    rect(g, 209, 84, 29, 7, '#cfc6b0');
    rect(g, 209, 84, 29, 1, '#e6dcc4');
    rect(g, 209, 89, 29, 1, '#9a8c74');
    rect(g, 210, 82, 10, 7, '#8f826e');
    rect(g, 211, 83, 8, 5, '#ece2cc');
    rect(g, 211, 83, 8, 1, '#fff4e0');
    px(g, 211, 87, '#c0b49c');
    rect(g, 221, 82, 17, 9, '#3a1418');
    rect(g, 222, 83, 16, 7, '#8a2029');
    rect(g, 222, 83, 16, 2, '#a9333b');
    rect(g, 222, 85, 16, 1, '#c8943a');
    px(g, 225, 85, '#ffe08a'); px(g, 231, 85, '#ffe08a'); px(g, 234, 85, '#ffe08a');
    rect(g, 222, 88, 16, 1, '#7a1c27');
    rect(g, 222, 90, 16, 2, '#7a1c27');
    rect(g, 222, 91, 16, 1, '#5e1622');
    for (i = 0; i < 3; i++) px(g, 224 + i * 6, 92, '#c89a3a');
    /* lower rail and dark under-bed gap */
    rect(g, 207, 94, 33, 4, '#1c100c');
    rect(g, 208, 94, 31, 1, '#7a5232');
    rect(g, 208, 95, 31, 2, '#4a2e1c');
    rect(g, 208, 97, 31, 1, '#24160f');

    /* ladder in front */
    rect(g, 229, 63, 2, 36, '#1c100c');
    rect(g, 229, 64, 1, 34, '#8a5a34');
    rect(g, 234, 63, 2, 36, '#1c100c');
    rect(g, 234, 64, 1, 34, '#8a5a34');
    for (i = 0; i < 6; i++) {
      x = 229;
      var ry = 67 + i * 6;
      rect(g, x, ry, 7, 2, '#1c100c');
      rect(g, x, ry, 6, 1, '#a26c40');
      px(g, x + 1, ry, '#d8a66e');
    }
  }

  function paintF3Static(g) {
    var i, x, y, k, sx, gx, gl, gy, py, ph, pc, jx, ji;
    var plankCols = ['#7a4e30', '#744a2e', '#6e462c', '#68422a', '#623e28', '#5c3a26', '#563624', '#503222'];

    rect(g, 0, 0, W, H, '#15121a');

    /* warm stone wall */
    paintWall(g, 0, 12, W, 96, 10, ['#2c2b35', '#33313c', '#292833', '#383540', '#302e39'], '#141119', '#5a5460', '#1f1d27', 311);
    for (i = 0; i < 26; i++) {
      x = Math.floor(hash(i, 2, 312) * W);
      y = 16 + Math.floor(hash(i, 3, 313) * 30);
      if (i % 2) rect(g, x, y, 1, 4 + Math.floor(hash(i, 4, 314) * 12), '#24222c');
      else rect(g, x, y, 3, 1, '#23212b');
    }
    /* darker central panel behind the banners */
    paintWall(g, 82, 15, 174, 96, 9, ['#24232d', '#292832', '#21202a', '#2c2a35'], '#100e15', '#46414e', '#18171f', 312);

    /* arrow slits high on the wall */
    drawSlit(g, 56, 23, 45);
    drawSlit(g, 218, 23, 45);

    /* heavy oak lintel and tie beam */
    rect(g, 0, 0, W, 8, '#3a2416');
    rect(g, 0, 0, W, 1, '#6e4628');
    rect(g, 0, 1, W, 2, '#5a3822');
    rect(g, 0, 3, W, 1, '#7a502e');
    for (i = 0; i < 14; i++) {
      x = 6 + i * 19 + Math.floor(hash(i, 5, 315) * 3);
      rect(g, x, 4, 8, 1, '#2a1a12');
      if (i % 3 === 0) rect(g, x + 2, 2, 5, 1, '#2e1c12');
    }
    rect(g, 0, 7, W, 1, '#1c100c');
    rect(g, 0, 8, W, 7, '#3f2818');
    rect(g, 0, 8, W, 1, '#70482a');
    rect(g, 0, 13, W, 1, '#5a3822');
    rect(g, 0, 14, W, 1, '#1a0f0b');
    for (i = 0; i < 16; i++) {
      x = 4 + i * 16 + Math.floor(hash(i, 6, 316) * 5);
      rect(g, x, 10 + (i % 2), 6, 1, '#2a1a12');
    }
    var studs = [10, 68, 102, 154, 188, 246];
    for (i = 0; i < studs.length; i++) {
      rect(g, studs[i], 10, 3, 3, '#22140e');
      px(g, studs[i], 10, '#e6b84c'); px(g, studs[i] + 1, 11, '#ffe08a');
    }

    /* outer posts */
    rect(g, 0, 15, 12, 84, '#22140e');
    rect(g, 1, 15, 10, 82, '#4a2e1c');
    rect(g, 2, 15, 2, 82, '#7a502e');
    rect(g, 3, 16, 1, 78, '#4a2e1c');
    for (i = 0; i < 8; i++) rect(g, 5 + (i % 3) * 2, 20 + i * 9, 1, 4, '#2a1a12');
    rect(g, 8, 15, 2, 84, '#2a1a12');
    rect(g, 244, 15, 12, 84, '#22140e');
    rect(g, 245, 15, 10, 82, '#4a2e1c');
    rect(g, 245, 15, 2, 82, '#7a502e');
    rect(g, 247, 16, 1, 78, '#4a2e1c');
    for (i = 0; i < 8; i++) rect(g, 249 + (i % 3) * 2, 20 + i * 9, 1, 4, '#2a1a12');
    rect(g, 246, 15, 1, 84, '#2a1a12');

    /* inner oak posts framing the banners */
    rect(g, 72, 15, 10, 86, '#1c100c');
    rect(g, 73, 15, 8, 85, '#3f2818');
    rect(g, 73, 15, 2, 85, '#7a5232');
    rect(g, 74, 17, 1, 80, '#9a6a3e');
    for (i = 0; i < 8; i++) rect(g, 77 + (i % 2), 22 + i * 9, 1, 4, '#2a1a12');
    rect(g, 80, 15, 1, 86, '#1c100c');
    rect(g, 174, 15, 10, 86, '#1c100c');
    rect(g, 175, 15, 8, 85, '#3f2818');
    rect(g, 175, 15, 2, 85, '#7a5232');
    rect(g, 176, 17, 1, 80, '#9a6a3e');
    for (i = 0; i < 8; i++) rect(g, 179 + (i % 2), 22 + i * 9, 1, 4, '#2a1a12');
    rect(g, 182, 15, 1, 86, '#1c100c');
    /* iron straps on the inner posts */
    for (i = 0; i < 2; i++) {
      sx = i ? 174 : 72;
      rect(g, sx, 58, 10, 2, '#17141c');
      rect(g, sx + 1, 58, 8, 1, '#4a4a5e');
      px(g, sx + 2, 58, '#c89a3a'); px(g, sx + 7, 58, '#c89a3a');
    }

    /* knee braces */
    drawBrace(g, 12, 16, 31, 35);
    drawBrace(g, 244, 16, 225, 35);
    drawBrace(g, 82, 16, 95, 29);
    drawBrace(g, 174, 16, 161, 29);

    /* crossed banners and boss */
    drawCrossedBanners(g);

    /* sconces flanking the banners */
    drawTorchBracket(g, 77);
    drawTorchBracket(g, 179);

    /* baseboard */
    rect(g, 0, 96, W, 1, '#5a3822');
    rect(g, 0, 97, W, 2, '#3a2416');
    rect(g, 0, 99, W, 1, '#1c100c');
    rect(g, 0, 100, W, 1, '#120c0a');
    for (x = 4; x < W; x += 26) px(g, x, 96, '#8a5a34');

    /* crimson runner across the back of the stage */
    rect(g, 0, 101, W, 1, '#e6b84c');
    rect(g, 0, 102, W, 1, '#c8943a');
    rect(g, 0, 103, W, 1, '#8a6424');
    rect(g, 0, 104, W, 1, '#5e1622');
    rect(g, 0, 105, W, 10, '#932630');
    rect(g, 0, 105, W, 2, '#a9333b');
    rect(g, 0, 107, W, 1, '#8a2029');
    rect(g, 0, 112, W, 1, '#8a2029');
    rect(g, 0, 113, W, 1, '#c8943a');
    rect(g, 0, 114, W, 1, '#f0cf6a');
    rect(g, 0, 115, W, 1, '#8a6424');
    for (x = 14; x < W; x += 28) {
      px(g, x, 106, '#c8943a');
      rect(g, x - 1, 107, 3, 1, '#f0cf6a');
      rect(g, x - 2, 108, 5, 1, '#e6b84c');
      px(g, x - 1, 108, '#ffe08a');
      px(g, x, 108, '#7d1f2b');
      px(g, x + 1, 108, '#8a6424');
      rect(g, x - 1, 109, 3, 1, '#f0cf6a');
      px(g, x, 110, '#c8943a');
    }

    /* clean stone slab stage */
    paintSlabs(g, 116, 128, ['#5d595e', '#575358', '#615d62', '#545055'], '#807a7c', '#302c36', '#45414a', 321, 30, 50);
    paintSlabs(g, 128, 143, ['#575359', '#524e54', '#5c585e'], '#787275', '#2c2832', '#403c46', 322, 32, 54);
    sparseEllipse(g, 77, 126, 27, 12, '#6b6262', 0);
    sparseEllipse(g, 179, 126, 27, 12, '#6b6262', 1);
    sparseEllipse(g, 77, 126, 15, 7, '#756a66', 1);
    sparseEllipse(g, 179, 126, 15, 7, '#756a66', 0);

    /* front lip of the dais */
    rect(g, 0, 141, W, 1, '#807a7c');
    rect(g, 0, 142, W, 1, '#57525a');
    rect(g, 0, 143, W, 1, '#38343e');
    rect(g, 0, 144, W, 1, '#1c1820');
    rect(g, 0, 145, W, 1, '#120f18');

    /* lower band: worn plank floor, hidden behind the panel but complete */
    for (i = 0; i < 8; i++) {
      py = 146 + i * 12;
      ph = (i === 7) ? 10 : 12;
      pc = plankCols[i];
      rect(g, 0, py, W, ph, pc);
      rect(g, 0, py, W, 1, i < 4 ? '#9a6a3e' : '#8a5c34');
      rect(g, 0, py + ph - 1, W, 1, '#2e1c12');
      jx = -10 + Math.floor(hash(i, 3, 331) * 26);
      ji = 0;
      while (jx < W && ji < 8) {
        if (jx > 0) {
          rect(g, jx, py + 1, 1, ph - 2, '#3a2416');
          px(g, jx + 1, py + 1, '#8a5c34');
        }
        jx += 42 + Math.floor(hash(i, ji, 332) * 26);
        ji++;
      }
      for (k = 0; k < 7; k++) {
        gx = Math.floor(hash(i, k, 333) * W);
        gl = 5 + Math.floor(hash(i, k, 334) * 12);
        gy = py + 2 + Math.floor(hash(i, k, 335) * Math.max(1, ph - 4));
        rect(g, gx, gy, gl, 1, k % 2 ? '#4a2e1c' : '#8f5f38');
      }
    }

    /* furnishings standing against the wall, behind the fighters */
    drawWeaponRack(g);
    drawBunkBed(g);
  }

  function f3Fx(g, t) {
    var i, k, cx, f, sway, ex, ey, side, bx, by, tw;
    var tassels = [
      [96, Math.round(bannerTopL(96)) + 33, 0.0],
      [125, Math.round(bannerTopL(125)) + 33, 0.9],
      [131, Math.round(bannerTopR(131)) + 33, 1.7],
      [160, Math.round(bannerTopR(160)) + 33, 2.5]
    ];

    for (i = 0; i < 2; i++) {
      cx = i === 0 ? 77 : 179;
      f = Math.floor(t * 10 + i * 3);

      /* warm checker glow on wall and post */
      sparseEllipse(g, cx, 40, 17 + (f & 1), 19, '#4a362d', (f + 1) & 1);
      sparseEllipse(g, cx, 40, 11 + (f & 1), 12, '#6a4c30', f & 1);
      sparseEllipse(g, cx, 40, 6 + (f & 1), 7, '#8a6236', (f + 1) & 1);

      /* layered pixel flame above the bowl */
      rect(g, cx - 4, 42, 9, 2, '#8f3418');
      rect(g, cx - 3, 42, 7, 3, '#b8461e');
      rect(g, cx - 3, 39, 6, 5, '#e06a24');
      rect(g, cx - 2, 37, 4, 6, '#f08e2c');
      if (f % 2) {
        px(g, cx - 2, 35, '#ffb63a'); px(g, cx, 34, '#ffb63a'); px(g, cx + 2, 37, '#ffd35a');
        px(g, cx - 1, 36, '#ffb63a');
      } else {
        px(g, cx - 1, 35, '#ffb63a'); px(g, cx + 1, 34, '#ffb63a'); px(g, cx - 2, 38, '#ffd35a');
        px(g, cx + 1, 37, '#ffb63a');
      }
      rect(g, cx - 2, 40, 4, 4, '#ffc247');
      rect(g, cx - 1, 38, 3, 5, '#ffd35a');
      rect(g, cx - 1, 39, 1, 3, '#ffe98c');
      px(g, cx, (f % 3 === 0) ? 36 : 37, '#fff2b0');
      if (f % 4 === 0) px(g, cx + 2, 35, '#ffd35a');
      if (f % 4 === 1) px(g, cx - 3, 36, '#ffb63a');
      rect(g, cx - 3, 44, 7, 1, '#ff9a3a');
    }

    /* rising embers */
    for (k = 0; k < 5; k++) {
      side = k % 2 ? 179 : 77;
      ex = side + Math.round(Math.sin(t * 2.1 + k * 1.7) * 6);
      var phase = mod(t * 0.55 + k * 0.21 + (k > 1 ? 0.4 : 0), 1);
      ey = 40 - Math.round(phase * 26);
      if (phase < 0.9 && (Math.floor(t * 9 + k) % 3 !== 0)) {
        px(g, ex, ey, k % 2 ? '#ffd35a' : '#ff9a3a');
        if (phase < 0.4 && k % 3 === 0) px(g, ex, ey, '#fff2b0');
      }
    }

    /* tassels at the banner corners sway gently */
    for (i = 0; i < tassels.length; i++) {
      sway = Math.round(Math.sin(t * 2.1 + tassels[i][2]) * 1.2);
      rect(g, tassels[i][0], tassels[i][1], 1, 2, '#c8943a');
      px(g, tassels[i][0], tassels[i][1], '#f0cf6a');
      px(g, tassels[i][0] + sway, tassels[i][1] + 2, '#ffe08a');
      if (i % 2) px(g, tassels[i][0] + sway, tassels[i][1] + 3, '#a87a34');
    }

    /* dust motes in the torchlight */
    for (i = 0; i < 9; i++) {
      side = i % 2 ? 179 : 77;
      bx = side + Math.round(Math.sin(t * 0.7 + i * 1.9) * 15);
      by = 38 + Math.round(Math.cos(t * 0.5 + i * 1.3) * 10);
      tw = Math.sin(t * 1.6 + i * 2.2);
      if (tw > 0.1) px(g, bx, by, tw > 0.6 ? '#ffe0a0' : '#f0c070');
    }
  }

  /* ================================================================
   *  F4 — Arcane laboratory
   * ================================================================ */
  var GLYPHS = [
    ['.#.#.', '.###.', '#####', '.#.#.', '##.##', '.#.#.', '..#..'],
    ['..#..', '.###.', '#.#.#', '..#..', '#.#.#', '.###.', '..#..'],
    ['##...', '#.#..', '#..#.', '#...#', '#..#.', '#.#..', '##...'],
    ['.###.', '#...#', '#.#.#', '#.#.#', '#.#.#', '#...#', '.###.']
  ];

  var TUBE_LIQ = [
    ['#123a56', '#17526f', '#1d6e8a', '#2b93ac', '#63cfe0'],
    ['#2a1e5a', '#3a2a78', '#4f3898', '#6a4cc0', '#b07ae8']
  ];

  function drawGlyph(g, x, y, rows, color) {
    var r, c, row;
    for (r = 0; r < rows.length; r++) {
      row = rows[r];
      for (c = 0; c < row.length; c++) if (row.charAt(c) === '#') px(g, x + c, y + r, color);
    }
  }

  function drawPipeH(g, x0, x1, y) {
    var x;
    rect(g, x0, y, x1 - x0, 6, '#2a1a10');
    rect(g, x0, y + 1, x1 - x0, 1, '#ffe89a');
    rect(g, x0, y + 2, x1 - x0, 2, '#d8ab48');
    rect(g, x0, y + 4, x1 - x0, 1, '#8a6424');
    for (x = x0 + 9; x < x1 - 5; x += 15) {
      rect(g, x, y - 1, 4, 8, '#2a1a10');
      rect(g, x + 1, y, 2, 6, '#a87a34');
      rect(g, x + 1, y, 2, 1, '#ffe89a');
      px(g, x + 1, y + 3, '#6e4a24');
      px(g, x + 2, y + 5, '#6e4a24');
    }
  }

  function drawPipeV(g, x, y0, y1) {
    var y;
    rect(g, x, y0, 6, y1 - y0, '#2a1a10');
    rect(g, x + 1, y0, 1, y1 - y0, '#ffe89a');
    rect(g, x + 2, y0, 2, y1 - y0, '#d8ab48');
    rect(g, x + 4, y0, 1, y1 - y0, '#8a6424');
    for (y = y0 + 10; y < y1 - 6; y += 18) {
      rect(g, x - 1, y, 8, 4, '#2a1a10');
      rect(g, x, y + 1, 6, 2, '#a87a34');
      rect(g, x, y + 1, 6, 1, '#ffe89a');
      px(g, x + 1, y + 3, '#6e4a24');
      px(g, x + 4, y + 3, '#6e4a24');
    }
  }

  function drawPortalStatic(g) {
    var cx = 128, cy = 41, i, k, a, tx, ty, bx, by;

    /* violet halo on the wall behind the frame */
    ditherEllipse(g, cx, cy, 52, 46, '#352a62', 0);
    ditherEllipse(g, cx, cy, 43, 37, '#44347a', 1);

    /* brass gear teeth around the rim */
    for (i = 0; i < 16; i++) {
      a = i * Math.PI / 8 + 0.12;
      tx = Math.round(cx + Math.cos(a) * 40.5);
      ty = Math.round(cy + Math.sin(a) * 40.5);
      rect(g, tx - 2, ty - 2, 4, 4, '#2a1c10');
      rect(g, tx - 1, ty - 1, 2, 2, i % 2 ? '#c89a3a' : '#a87a34');
      px(g, tx - 1, ty - 1, '#ffe89a');
    }
    /* brass frame rings */
    ellipse(g, cx, cy, 39, 39, '#261a12');
    ellipse(g, cx, cy, 38, 38, '#7a5524');
    ellipse(g, cx, cy, 36, 36, '#b5893a');
    ellipse(g, cx, cy, 35, 35, '#c89a3a');
    ellipse(g, cx, cy, 32, 32, '#2e1e12');
    ellipse(g, cx, cy, 31, 31, '#120e28');
    /* rim shading */
    arcPixels(g, cx, cy, 37, Math.PI * 1.02, Math.PI * 1.5, '#ffe89a');
    arcPixels(g, cx, cy, 36, Math.PI * 1.06, Math.PI * 1.4, '#fff2c0');
    arcPixels(g, cx, cy, 37, Math.PI * 0.08, Math.PI * 0.56, '#6e4a24');
    arcPixels(g, cx, cy, 35, Math.PI * 0.2, Math.PI * 0.5, '#8a6424');
    arcPixels(g, cx, cy, 33.5, Math.PI * 1.1, Math.PI * 1.45, '#ffe89a');
    /* segment seams and bolts */
    for (k = 0; k < 8; k++) {
      a = k * Math.PI / 4;
      linePx(g, Math.round(cx + Math.cos(a) * 32), Math.round(cy + Math.sin(a) * 32),
        Math.round(cx + Math.cos(a) * 35.5), Math.round(cy + Math.sin(a) * 35.5), '#8a6424');
      a += Math.PI / 8;
      bx = Math.round(cx + Math.cos(a) * 33.6);
      by = Math.round(cy + Math.sin(a) * 33.6);
      rect(g, bx - 1, by - 1, 2, 2, '#4a2f18');
      px(g, bx - 1, by - 1, '#ffe89a');
    }
    /* glass and glow gradient */
    ellipse(g, cx, cy, 30, 30, '#0c0a1e');
    ellipse(g, cx, 41, 29, 29, '#141236');
    ellipse(g, cx, 40, 27, 27, '#191744');
    ellipse(g, cx, 39, 24, 24, '#1d1c50');
    ellipse(g, cx, 39, 21, 21, '#202962');
    ellipse(g, cx, 38, 17, 17, '#233b78');
    ellipse(g, cx, 38, 13, 13, '#27568e');
    /* inlaid rhombus star behind the core */
    linePx(g, cx, 22, cx + 19, 41, '#35679e');
    linePx(g, cx + 19, 41, cx, 60, '#35679e');
    linePx(g, cx, 60, cx - 19, 41, '#35679e');
    linePx(g, cx - 19, 41, cx, 22, '#35679e');
    linePx(g, cx, 31, cx + 10, 41, '#3e79b4');
    linePx(g, cx + 10, 41, cx, 51, '#3e79b4');
    linePx(g, cx, 51, cx - 10, 41, '#3e79b4');
    linePx(g, cx - 10, 41, cx, 31, '#3e79b4');
    px(g, cx - 13, 41, '#4f8cc4'); px(g, cx + 13, 41, '#4f8cc4');
    px(g, cx, 28, '#4f8cc4'); px(g, cx, 54, '#4f8cc4');
    /* static core, animated in f4Fx */
    ellipse(g, cx, 38, 9, 9, '#2a6a98');
    ellipse(g, cx, 38, 6, 6, '#3aa0c0');
    ellipse(g, cx, 38, 3, 3, '#6fdce8');
    ellipse(g, cx, 38, 2, 2, '#aef2f8');
    /* glass reflections */
    arcPixels(g, cx, 41, 26, Math.PI * 1.06, Math.PI * 1.42, '#5a78c8');
    arcPixels(g, cx, 41, 24.5, Math.PI * 1.12, Math.PI * 1.32, '#9fb8f0');
    arcPixels(g, cx, 41, 27, Math.PI * 0.18, Math.PI * 0.52, '#0f0d2a');
  }

  function drawSpecimenStatic(g, cx, side) {
    var liq = TUBE_LIQ[side ? 1 : 0];
    var i, x;
    /* knob and brass cap */
    rect(g, cx - 2, 25, 4, 5, '#120e28');
    rect(g, cx - 1, 26, 2, 3, '#e6c46a');
    px(g, cx - 1, 26, '#ffe89a'); px(g, cx, 28, '#8a6424');
    rect(g, cx - 12, 30, 24, 8, '#2a1a10');
    rect(g, cx - 11, 31, 22, 6, '#a87a34');
    rect(g, cx - 11, 31, 22, 1, '#ffe89a');
    rect(g, cx - 10, 32, 20, 1, '#e6c46a');
    rect(g, cx - 11, 36, 22, 1, '#6e4a24');
    px(g, cx - 8, 34, '#ffe89a'); px(g, cx + 7, 34, '#6e4a24');
    /* glass tube */
    rect(g, cx - 10, 37, 20, 50, '#120e28');
    rect(g, cx - 8, 38, 16, 48, '#131a3c');
    rect(g, cx - 7, 39, 14, 46, '#18224c');
    rect(g, cx - 7, 40, 1, 12, '#3f5c9a');
    rect(g, cx - 7, 58, 1, 6, '#2d4680');
    px(g, cx - 7, 42, '#b8d8f8'); px(g, cx - 7, 43, '#7fa0d8');
    rect(g, cx + 6, 42, 1, 24, '#101838');
    /* glowing liquid */
    rect(g, cx - 7, 60, 14, 26, liq[1]);
    rect(g, cx - 7, 60, 14, 4, liq[2]);
    rect(g, cx - 7, 60, 14, 2, liq[3]);
    rect(g, cx - 6, 61, 2, 2, liq[4]);
    px(g, cx - 5, 62, '#ffffff');
    rect(g, cx - 7, 73, 14, 6, liq[1]);
    rect(g, cx - 7, 80, 14, 6, liq[0]);
    rect(g, cx - 3, 64, 5, 15, liq[2]);
    rect(g, cx - 2, 66, 2, 9, liq[3]);
    px(g, cx - 1, 68, liq[4]); px(g, cx - 6, 70, liq[2]); px(g, cx + 4, 76, liq[1]);
    for (i = 0; i < 5; i++) px(g, cx + 6, 44 + i * 7, '#3a5c94');
    rect(g, cx - 8, 85, 16, 1, '#0e1430');
    /* brass base with a dark control strip for blinking LEDs */
    rect(g, cx - 14, 86, 28, 15, '#120e28');
    rect(g, cx - 13, 87, 26, 2, '#e6c46a');
    rect(g, cx - 13, 87, 26, 1, '#ffe89a');
    rect(g, cx - 13, 89, 26, 4, '#a87a34');
    rect(g, cx - 12, 90, 24, 2, '#c89a3a');
    rect(g, cx - 12, 93, 24, 4, '#15102a');
    rect(g, cx - 11, 94, 22, 2, '#0c0918');
    rect(g, cx - 13, 97, 26, 2, '#8a6424');
    rect(g, cx - 14, 99, 28, 1, '#120e28');
    rect(g, cx - 13, 100, 26, 1, '#080614');
    /* lock studs */
    x = cx - 13;
    px(g, x, 90, '#ffe89a'); px(g, cx + 12, 90, '#6e4a24');
    px(g, x, 98, '#ffe89a'); px(g, cx + 12, 98, '#6e4a24');
  }

  function paintF4Static(g) {
    var i, x, y, dy, hw, nx, ny;

    rect(g, 0, 0, W, H, '#0e0a1c');

    /* plum ashlar wall and brass-edged ceiling band */
    paintWall(g, 0, 6, W, 95, 10, ['#241d3c', '#2b234a', '#2f2652', '#282047', '#332a5a'], '#100c20', '#554584', '#16122c', 411);
    rect(g, 0, 0, W, 5, '#17122e');
    rect(g, 0, 0, W, 1, '#3f326e');
    rect(g, 0, 4, W, 1, '#0d0a1c');
    for (i = 0; i < 11; i++) {
      x = 6 + i * 23;
      rect(g, x, 1, 3, 2, '#8a6424');
      px(g, x, 1, '#ffe89a');
      rect(g, x + 5, 2, 12, 1, '#2c2458');
    }
    /* faint circuit tracery on the exposed wall */
    for (i = 0; i < 12; i++) {
      x = 8 + i * 21 + Math.floor(hash(i, 1, 412) * 6);
      y = 8 + Math.floor(hash(i, 2, 413) * 12);
      rect(g, x, y, 1, 4 + (i % 3) * 3, '#1c1738');
      if (i % 4 === 0) px(g, x, y + 4, '#3d3470');
    }

    /* brass conduits behind the apparatus */
    drawPipeV(g, 58, 32, 101);
    drawPipeV(g, 193, 32, 101);
    drawPipeH(g, 60, 96, 32);
    drawPipeH(g, 160, 196, 32);
    drawPipeH(g, 60, 97, 54);
    drawPipeH(g, 159, 196, 54);

    /* central arcane reactor window */
    drawPortalStatic(g);

    /* baseboard with a brass inlay line */
    rect(g, 0, 95, W, 1, '#5c4c94');
    rect(g, 0, 96, W, 1, '#a87a34');
    rect(g, 0, 97, W, 3, '#241d46');
    rect(g, 0, 100, W, 1, '#0e0b1e');
    for (x = 6; x < W; x += 18) {
      rect(g, x, 96, 3, 1, '#ffe89a');
      px(g, x + 1, 97, '#6e4a24');
    }

    /* indigo plated floor */
    paintSlabs(g, 101, 113, ['#313468', '#2d3062', '#35396f', '#2a2d5c'], '#5a62a8', '#151538', '#24264e', 421, 30, 48);
    paintSlabs(g, 113, 127, ['#2e3163', '#2a2d5c', '#323669'], '#545ca4', '#131336', '#20224a', 422, 32, 52);
    paintSlabs(g, 127, 143, ['#2b2e5e', '#272a57', '#2f3264'], '#4e569c', '#111132', '#1d1f46', 423, 34, 56);

    /* brass edge strips flanking the stage floor */
    rect(g, 0, 102, 6, 40, '#120e26');
    rect(g, 1, 103, 3, 38, '#7a5524');
    rect(g, 1, 103, 1, 38, '#c89a3a');
    rect(g, 2, 104, 1, 36, '#a87a34');
    for (i = 0; i < 5; i++) {
      rect(g, 1, 106 + i * 8, 2, 1, '#ffe89a');
      px(g, 2, 107 + i * 8, '#5a3d1c');
    }
    rect(g, 250, 102, 6, 40, '#120e26');
    rect(g, 252, 103, 3, 38, '#7a5524');
    rect(g, 254, 103, 1, 38, '#c89a3a');
    rect(g, 253, 104, 1, 36, '#a87a34');
    for (i = 0; i < 5; i++) {
      rect(g, 253, 106 + i * 8, 2, 1, '#ffe89a');
      px(g, 253, 107 + i * 8, '#5a3d1c');
    }

    /* wide arcane inlay circle and rhombus on the stage */
    circleOutline(g, 128, 126, 21, '#3e4788');
    circleOutline(g, 128, 126, 14, '#3a4382');
    for (dy = -21; dy <= 21; dy++) {
      hw = 21 - Math.abs(dy);
      px(g, 128 - hw, 126 + dy, '#414b8e');
      px(g, 128 + hw, 126 + dy, '#414b8e');
    }
    for (dy = -8; dy <= 8; dy++) {
      if (dy === 8 || dy === -8) continue;
      hw = 8 - Math.abs(dy);
      px(g, 128 - hw, 126 + dy, '#3c4686');
      px(g, 128 + hw, 126 + dy, '#3c4686');
    }
    /* static rune studs at the cardinals and centre socket */
    px(g, 107, 126, '#5f6cc0'); px(g, 149, 126, '#5f6cc0');
    px(g, 128, 105, '#5f6cc0'); px(g, 128, 147, '#5f6cc0');
    px(g, 113, 111, '#4a55a0'); px(g, 143, 111, '#4a55a0');
    px(g, 113, 141, '#4a55a0'); px(g, 143, 141, '#4a55a0');
    rect(g, 126, 124, 4, 4, '#1b3c66');
    px(g, 126, 124, '#3a8fb8'); px(g, 127, 125, '#59cfe2');

    /* front lip */
    rect(g, 0, 141, W, 1, '#5a62a8');
    rect(g, 0, 142, W, 1, '#272a58');
    rect(g, 0, 143, W, 1, '#171535');
    rect(g, 0, 144, W, 1, '#0c0a1e');
    rect(g, 0, 145, W, 1, '#080614');

    /* lower band: darkened plating and a second, larger sigil */
    paintSlabs(g, 146, 164, ['#262858', '#232554', '#292b5e'], '#454c94', '#111130', '#1c1e46', 424, 36, 60);
    paintSlabs(g, 164, 186, ['#222453', '#1f214f', '#252758'], '#3f468a', '#0f0f2c', '#181a40', 425, 38, 62);
    paintSlabs(g, 186, 212, ['#1d1f4b', '#1a1c47', '#20224f'], '#384084', '#0d0d28', '#15173c', 426, 40, 64);
    paintSlabs(g, 212, 240, ['#181a43', '#15173f', '#1b1d48'], '#30377a', '#0b0b24', '#111334', 427, 42, 68);
    circleOutline(g, 128, 196, 34, '#2a306a');
    circleOutline(g, 128, 196, 33, '#232858');
    circleOutline(g, 128, 196, 22, '#262c62');
    for (dy = -34; dy <= 34; dy++) {
      hw = 34 - Math.abs(dy);
      px(g, 128 - hw, 196 + dy, '#2a306a');
      px(g, 128 + hw, 196 + dy, '#2a306a');
    }
    rect(g, 126, 194, 4, 4, '#173c5c');
    px(g, 127, 194, '#2f86a8'); px(g, 128, 195, '#3fa2c0'); px(g, 126, 195, '#245e80');
    for (i = 0; i < 4; i++) {
      nx = i === 0 ? 128 : (i === 1 ? 162 : (i === 2 ? 128 : 94));
      ny = i === 0 ? 162 : (i === 1 ? 196 : (i === 2 ? 230 : 196));
      px(g, nx, ny, '#3560a0'); px(g, nx + 1, ny + 1, '#243c70');
    }

    /* specimen tubes on brass bases, framing the stage */
    drawSpecimenStatic(g, 32, 0);
    drawSpecimenStatic(g, 224, 1);
  }

  function f4Fx(g, t) {
    var cx = 128, cy = 41, i, k, a, x, y, p, ph, big, on, c, side, r, phase, tw;
    var tubeCx, bubbleC, surfC, hiC, wy, tx, ty, d2;
    var glyphPos = [[46, 14, 0.0], [68, 16, 1.5], [46, 68, 2.8], [68, 66, 4.1],
      [202, 14, 1.1], [180, 16, 2.4], [202, 68, 3.6], [180, 66, 5.0]];

    /* pulsing reactor core */
    ph = 0.5 + 0.5 * Math.sin(t * 2.4);
    big = ph > 0.5;
    ellipse(g, cx, 38, big ? 9 : 8, big ? 9 : 8, '#3fb8d4');
    ellipse(g, cx, 38, big ? 6 : 5, big ? 6 : 5, '#7fe6f2');
    ellipse(g, cx, 38, big ? 3 : 2, big ? 3 : 2, '#d8fbff');
    if (ph > 0.72) {
      px(g, cx - 11, 38, '#c8f8ff'); px(g, cx + 11, 38, '#c8f8ff');
      px(g, cx, 27, '#c8f8ff'); px(g, cx, 49, '#c8f8ff');
    }
    /* orbiting runes just inside the glass */
    for (i = 0; i < 8; i++) {
      a = t * 0.55 + i * Math.PI / 4;
      x = cx + Math.round(Math.cos(a) * 21);
      y = cy + Math.round(Math.sin(a) * 20);
      d2 = (x - cx) * (x - cx) + (y - cy) * (y - cy);
      if (d2 < 27 * 27) {
        rect(g, x - 1, y - 1, 2, 2, i % 2 ? '#8fe8f2' : '#b8a0ff');
        px(g, x - 1, y - 1, '#ffffff');
        px(g, x, y, i % 2 ? '#4fc6dc' : '#8a66e0');
      }
    }
    /* two counter-orbiting orbs */
    for (i = 0; i < 2; i++) {
      a = (i === 0 ? t * 1.15 : -t * 0.9 + 2.2);
      r = i === 0 ? 14 : 17;
      x = cx + Math.round(Math.cos(a) * r);
      y = 40 + Math.round(Math.sin(a) * r);
      rect(g, x - 1, y - 1, 3, 3, i === 0 ? '#ffb8ff' : '#aef4ff');
      px(g, x - 1, y - 1, '#ffffff');
      px(g, x + 1, y + 1, i === 0 ? '#c85cd6' : '#4fc6dc');
      a = a - (i === 0 ? 0.24 : -0.24);
      px(g, cx + Math.round(Math.cos(a) * r), 40 + Math.round(Math.sin(a) * r), i === 0 ? '#a45cd0' : '#3f9cc0');
    }

    /* bright pulses travelling through the brass pipes */
    for (i = 0; i < 2; i++) {
      p = mod(t * 0.42 + i * 0.5, 1);
      x = i === 0 ? 66 + Math.round(p * 22) : 168 + Math.round(p * 22);
      rect(g, x, 34, 2, 2, '#aef4ff');
      px(g, x, 34, '#ffffff'); px(g, x + 1, 35, '#35b8cc');

      p = mod(t * 0.36 + i * 0.5 + 0.25, 1);
      x = i === 0 ? 66 + Math.round(p * 23) : 165 + Math.round(p * 23);
      rect(g, x, 56, 2, 2, '#b8a0ff');
      px(g, x, 56, '#ffffff'); px(g, x + 1, 57, '#6a5cc8');

      p = mod(t * 0.34 + i * 0.5 + 0.1, 1);
      y = 38 + Math.round(p * 55);
      x = i === 0 ? 60 : 196;
      rect(g, x, y, 2, 2, i === 0 ? '#aef4ff' : '#ffb8ff');
      px(g, x, y, '#ffffff');
      px(g, x + 1, y + 1, i === 0 ? '#35b8cc' : '#c85cd6');
    }

    /* specimen tube liquid surfaces, bubbles and base LEDs */
    for (side = 0; side < 2; side++) {
      tubeCx = side ? 224 : 32;
      bubbleC = side ? '#e6c4ff' : '#aef4ff';
      surfC = side ? '#e6b8ff' : '#9fe8f2';
      hiC = side ? '#ffffff' : '#ffffff';

      for (x = tubeCx - 6; x <= tubeCx + 5; x++) {
        wy = 60 + Math.round(Math.sin(t * 2.4 + x * 0.6 + side * 1.4));
        px(g, x, wy, surfC);
        if (((x + Math.floor(t * 4)) % 3) === 0) px(g, x, wy + 1, hiC);
      }
      for (k = 0; k < 4; k++) {
        phase = mod(t * (0.26 + k * 0.035 + side * 0.03) + k * 0.23 + side * 0.4, 1);
        y = Math.round(84 - phase * 23);
        x = tubeCx + Math.round(Math.sin(t * 1.5 + k * 1.9 + phase * 5) * 3.5);
        if (x < tubeCx - 6) x = tubeCx - 6;
        if (x > tubeCx + 4) x = tubeCx + 4;
        if (y > 62 && y < 85) {
          rect(g, x, y, 2, 2, bubbleC);
          px(g, x, y, '#ffffff');
          if (k % 2 === 0) px(g, x + 1, y + 2, bubbleC);
        }
      }
      for (k = 0; k < 3; k++) {
        x = tubeCx - 8 + k * 6;
        on = (Math.floor(t * 2.6 + k * 1.37 + side * 0.9) % 4) !== 0;
        if (on) {
          c = k === 0 ? '#4fd6e6' : (k === 1 ? '#ff9ef0' : '#ffe089');
          rect(g, x, 94, 2, 2, c);
          px(g, x, 94, '#ffffff');
          px(g, x + 1, 95, k === 0 ? '#1f5a70' : (k === 1 ? '#8a3a78' : '#8a6a2a'));
        } else {
          px(g, x, 95, k === 0 ? '#164058' : (k === 1 ? '#5e2c56' : '#5e4822'));
        }
      }
    }

    /* pulsing rune glyphs in the exposed wall margins */
    for (i = 0; i < glyphPos.length; i++) {
      tw = Math.sin(t * 1.7 + glyphPos[i][2]);
      if (tw > 0.45) drawGlyph(g, glyphPos[i][0], glyphPos[i][1], GLYPHS[i % 4], '#b79cf4');
      else if (tw > -0.2) drawGlyph(g, glyphPos[i][0], glyphPos[i][1], GLYPHS[i % 4], '#7a66c8');
      else drawGlyph(g, glyphPos[i][0], glyphPos[i][1], GLYPHS[i % 4], '#403688');
      if (tw > 0.82) px(g, glyphPos[i][0] + 2, glyphPos[i][1] + 3, '#e6dcff');
    }

    /* centre inlay node and cardinal studs breathe with the core */
    if (ph > 0.35) {
      rect(g, 127, 125, 2, 2, '#7fe6f2');
      px(g, 127, 125, '#e0ffff');
    } else {
      rect(g, 127, 125, 2, 2, '#2f6f96');
    }
    for (i = 0; i < 4; i++) {
      if (Math.sin(t * 2.2 + i * Math.PI / 2) > 0.15) {
        tx = i === 0 ? 128 : (i === 1 ? 149 : (i === 2 ? 128 : 107));
        ty = i === 0 ? 105 : (i === 1 ? 126 : (i === 2 ? 147 : 126));
        rect(g, tx - 1, ty - 1, 2, 2, '#6f8ee0');
        px(g, tx - 1, ty - 1, '#b8d0ff');
      }
    }
    /* hidden-band sigil, complete though behind the panel */
    if (Math.sin(t * 2.0) > 0.1) {
      rect(g, 127, 195, 2, 2, '#3f9cc0');
      px(g, 127, 195, '#9fe8f2');
    } else {
      px(g, 127, 195, '#245e80');
    }
  }

  /* ================================================================
   *  Fallback only if Sanctuary is not loaded (f5 / unknown maps)
   * ================================================================ */
  function paintFallbackSanctuary(g) {
    rect(g, 0, 0, W, H, '#0b1020');
    paintWall(g, 0, 0, W, 100, 10, ['#1a2440', '#182038', '#1e2a48', '#151d33', '#222f50'], '#0a0f1e', '#3a4c70', '#10172a', 901);
    rect(g, 16, 16, 18, 86, '#0e1528');
    rect(g, 18, 16, 14, 84, '#243252');
    rect(g, 20, 18, 3, 82, '#3f5478');
    rect(g, 29, 18, 2, 82, '#182238');
    rect(g, 222, 16, 18, 86, '#0e1528');
    rect(g, 224, 16, 14, 84, '#243252');
    rect(g, 226, 18, 3, 82, '#3f5478');
    rect(g, 235, 18, 2, 82, '#182238');
    ellipse(g, 128, 60, 74, 62, '#080c18');
    ellipse(g, 128, 64, 66, 58, '#0e1730');
    ellipse(g, 128, 68, 58, 54, '#12213e');
    ellipse(g, 128, 62, 16, 26, '#0a1224');
    ellipse(g, 126, 58, 11, 22, '#152446');
    ellipse(g, 124, 54, 6, 16, '#223660');
    rect(g, 122, 66, 10, 16, '#0c1730');
    px(g, 121, 48, '#4a6a9c'); px(g, 120, 54, '#34507e');
    ellipse(g, 128, 86, 28, 5, '#070b16');
    paintSlabs(g, 100, 143, ['#1b2440', '#18203a', '#1e2948'], '#30426a', '#0b1022', '#11172e', 911, 30, 52);
    rect(g, 0, 141, W, 3, '#0a0f20');
    paintSlabs(g, 146, 240, ['#131b34', '#10172e', '#17203c'], '#243258', '#070b18', '#0c1226', 912, 36, 64);
    ditherEllipse(g, 128, 122, 36, 12, '#1c3358', 0);
    circleOutline(g, 128, 124, 22, '#2a3c68');
  }

  function fallbackFx(g, t) {
    if (Math.sin(t * 1.8) > 0) {
      ellipse(g, 128, 58, 4, 6, '#2a4a78');
      px(g, 127, 54, '#5a80b8'); px(g, 127, 60, '#3a5e94');
    }
    if (Math.sin(t * 1.1) > 0.3) px(g, 128, 40, '#7fa0d8');
  }

  /* ================================================================
   *  Dispatch, optional static caching, public API
   * ================================================================ */
  var SCENES = {
    wild: { paint: paintWildStatic, fx: wildFx },
    f1: { paint: paintF1Static, fx: f1Fx },
    f2: { paint: paintF2Static, fx: f2Fx },
    f3: { paint: paintF3Static, fx: f3Fx },
    f4: { paint: paintF4Static, fx: f4Fx }
  };
  var cache = {};

  function isRealContext(ctx) {
    return typeof CanvasRenderingContext2D !== 'undefined' &&
      ctx instanceof CanvasRenderingContext2D &&
      typeof document !== 'undefined' &&
      typeof document.createElement === 'function' &&
      typeof ctx.drawImage === 'function';
  }

  function renderScene(ctx, key, t) {
    var spec = SCENES[key];
    var c, cg;
    if (isRealContext(ctx)) {
      c = cache[key];
      if (c === undefined) {
        try {
          c = document.createElement('canvas');
          c.width = W; c.height = H;
          cg = c.getContext('2d');
          if (cg && typeof cg.fillRect === 'function') {
            spec.paint(cg);
            cache[key] = c;
          } else { cache[key] = null; c = null; }
        } catch (err) { cache[key] = null; c = null; }
      }
      if (c) {
        ctx.drawImage(c, 0, 0);
        spec.fx(ctx, t);
        return;
      }
    }
    spec.paint(ctx);
    spec.fx(ctx, t);
  }

  function draw(ctx, map, t) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    var time = Number(t);
    if (!isFinite(time)) time = 0;
    var key = String(map == null ? '' : map).toLowerCase().replace(/^\s+|\s+$/g, '');
    if (Object.prototype.hasOwnProperty.call(SCENES, key)) {
      renderScene(ctx, key, time);
      return;
    }
    /* f5 (Crystal Sanctuary) and any unknown map delegate to Sanctuary */
    var S = root.Sanctuary;
    if ((!S || typeof S.draw !== 'function') && typeof globalThis !== 'undefined' && globalThis !== root) {
      S = globalThis.Sanctuary;
    }
    if (S && typeof S.draw === 'function') {
      S.draw(ctx, time, false, 0);
      return;
    }
    paintFallbackSanctuary(ctx);
    fallbackFx(ctx, time);
  }

  root.BattleScene = { draw: draw };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.BattleScene;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
