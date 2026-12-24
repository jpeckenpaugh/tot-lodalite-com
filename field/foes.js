/* Tower of Tides — FoeArt
   Classic script. Exposes window.FoeArt.

   FoeArt.draw(ctx, id, x, y, pose, t)
     feet centre at (x, y), artwork fits in a 44 x 40 pixel box,
     pose is idle | attack | hit | down, t is seconds.

   Enemy ids:
     slime blue rat bat thorn bear crab spirit scout sentry wisp drone
     crystal construct warden tidekeeper

   slime, rat and bat reuse Sanctuary.actor (green_slime, wild_rat, night_bat).
   Everything else is original pixel art painted procedurally into a fixed
   44 x 40 grid at load time and blitted with hand-placed pixel accents. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
  var OUT = '#141828';
  var GW = 44;
  var GH = 40;

  /* ------------------------------------------------------------------ *
   *  Small raster helpers used while painting the sprites once at load
   * ------------------------------------------------------------------ */
  function makeGrid() {
    var grid = [];
    for (var y = 0; y < GH; y++) {
      var row = [];
      for (var x = 0; x < GW; x++) row.push('.');
      grid.push(row);
    }
    return grid;
  }

  function paintSprite(paint) {
    var grid = makeGrid();

    function P(x, y, c) {
      x = Math.round(x); y = Math.round(y);
      if (x < 0 || x >= GW || y < 0 || y >= GH) return;
      if (!c || c === '.') return;
      grid[y][x] = c;
    }

    function R(x, y, w, h, c) {
      x = Math.round(x); y = Math.round(y);
      w = Math.round(w); h = Math.round(h);
      for (var yy = y; yy < y + h; yy++) {
        for (var xx = x; xx < x + w; xx++) P(xx, yy, c);
      }
    }

    function ell(cx, cy, rx, ry, c) {
      if (rx <= 0 || ry <= 0) return;
      for (var dy = -ry; dy <= ry; dy++) {
        var k = 1 - (dy * dy) / (ry * ry);
        if (k < 0) continue;
        var half = Math.floor(rx * Math.sqrt(k));
        R(cx - half, cy + dy, half * 2 + 1, 1, c);
      }
    }

    function line(x0, y0, x1, y1, c) {
      x0 = Math.round(x0); y0 = Math.round(y0);
      x1 = Math.round(x1); y1 = Math.round(y1);
      var dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
      var dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
      var err = dx + dy;
      for (var i = 0; i < 200; i++) {
        P(x0, y0, c);
        if (x0 === x1 && y0 === y1) break;
        var e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }

    function tline(x0, y0, x1, y1, c, th) {
      th = Math.max(1, Math.round(th || 1));
      var lo = -Math.floor((th - 1) / 2), hi = lo + th - 1;
      x0 = Math.round(x0); y0 = Math.round(y0);
      x1 = Math.round(x1); y1 = Math.round(y1);
      var dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
      var dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
      var err = dx + dy;
      for (var i = 0; i < 200; i++) {
        for (var by = lo; by <= hi; by++) {
          for (var bx = lo; bx <= hi; bx++) P(x0 + bx, y0 + by, c);
        }
        if (x0 === x1 && y0 === y1) break;
        var e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
    }

    function poly(pts, c) {
      var minX = GW, maxX = -1, minY = GH, maxY = -1;
      for (var i = 0; i < pts.length; i++) {
        if (pts[i][0] < minX) minX = pts[i][0];
        if (pts[i][0] > maxX) maxX = pts[i][0];
        if (pts[i][1] < minY) minY = pts[i][1];
        if (pts[i][1] > maxY) maxY = pts[i][1];
      }
      minX = Math.max(0, Math.floor(minX) - 1);
      maxX = Math.min(GW - 1, Math.ceil(maxX) + 1);
      minY = Math.max(0, Math.floor(minY) - 1);
      maxY = Math.min(GH - 1, Math.ceil(maxY) + 1);
      for (var y = minY; y <= maxY; y++) {
        for (var x = minX; x <= maxX; x++) {
          var px = x + 0.5, py = y + 0.5, inside = false;
          for (var a = 0, b = pts.length - 1; a < pts.length; b = a++) {
            var ax = pts[a][0], ay = pts[a][1];
            var bx = pts[b][0], by = pts[b][1];
            if (((ay > py) !== (by > py)) && (px < (bx - ax) * (py - ay) / (by - ay) + ax)) inside = !inside;
          }
          if (inside) P(x, y, c);
        }
      }
    }

    paint({ P: P, R: R, ell: ell, line: line, tline: tline, poly: poly });

    /* Compile the grid into horizontal runs; the frame stays a fixed 44x40
       so accents authored in the same grid share its coordinates. */
    var runs = [];
    var minX = GW, maxX = -1, minY = GH, maxY = -1;
    for (var y = 0; y < GH; y++) {
      var x = 0;
      while (x < GW) {
        var c = grid[y][x];
        if (c === '.') { x++; continue; }
        var sx = x;
        while (x < GW && grid[y][x] === c) x++;
        runs.push({ x: sx, y: y, w: x - sx, color: c });
        if (sx < minX) minX = sx;
        if (x - 1 > maxX) maxX = x - 1;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    if (maxX < 0) { minX = 0; maxX = GW - 1; minY = 0; maxY = GH - 1; }
    return { runs: runs, minX: minX, maxX: maxX, minY: minY, maxY: maxY };
  }

  /* ------------------------------------------------------------------ *
   *  Colour grading for hit flash and defeated collapse
   * ------------------------------------------------------------------ */
  function hexToRgb(hex) {
    var s = String(hex || '#000000').replace('#', '');
    if (s.length === 3) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
    var n = parseInt(s, 16);
    if (!isFinite(n)) return [0, 0, 0];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(r, g, b) {
    function h(v) {
      var s = Math.max(0, Math.min(255, Math.round(v))).toString(16);
      return s.length < 2 ? '0' + s : s;
    }
    return '#' + h(r) + h(g) + h(b);
  }
  function mix(a, b, f) {
    var A = hexToRgb(a), B = hexToRgb(b);
    return rgbToHex(A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f);
  }
  var hitCache = {};
  var downCache = {};
  function hitColor(c) {
    var out = hitCache[c];
    if (out) return out;
    var rgb = hexToRgb(c);
    var lum = rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114;
    out = lum < 70 ? mix(c, '#6a3a52', 0.55) : mix(c, '#fff8e8', 0.78);
    hitCache[c] = out;
    return out;
  }
  function downColor(c) {
    var out = downCache[c];
    if (out) return out;
    out = mix(c, '#1a2034', 0.52);
    downCache[c] = out;
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  Sprite paintings (44 x 40 grid; feet baseline at row 39, centre 22)
   * ------------------------------------------------------------------ */

  /* 1 — Blue Slime: watery droplet slime with a curling wave crest. */
  function paintBlue(q) {
    var P = q.P, R = q.R, ell = q.ell, poly = q.poly, line = q.line;
    var O = '#102a4c', D = '#17427e', B = '#2e86d8', C = '#5ac8f0', L = '#b8f0ff', W = '#f0fbff';
    var E = '#0c1c36', T = '#ff8fa8', TD = '#d85a7a';
    /* curling wave crest */
    poly([[12, 27], [13, 20], [17, 14], [22, 10], [28, 9], [31, 12], [28, 13], [25, 13], [22, 15], [20, 20], [19, 26]], O);
    poly([[14, 26], [15, 21], [19, 16], [23, 12], [28, 11], [26, 13], [22, 15], [19, 20], [18, 26]], C);
    poly([[17, 22], [19, 18], [22, 15], [24, 14], [21, 18], [20, 22]], L);
    R(21, 11, 5, 2, L); R(25, 10, 3, 2, W); R(15, 22, 2, 4, L);
    /* body */
    ell(22, 30, 15, 10, O);
    ell(22, 30, 14, 9, B);
    ell(20, 26, 10, 5, C);
    ell(17, 24, 6, 3, L);
    R(13, 23, 4, 1, W); R(15, 22, 3, 1, L);
    /* deep water underside */
    poly([[9, 31], [13, 35], [20, 37], [28, 37], [34, 34], [36, 31], [35, 37], [30, 39], [15, 39], [10, 36]], D);
    /* internal bubbles */
    ell(13, 33, 2, 2, O); ell(13, 33, 1, 1, L); P(12, 32, W);
    ell(18, 35, 2, 2, O); ell(18, 35, 1, 1, C); P(18, 34, L);
    P(15, 29, L); P(10, 30, L);
    /* eyes on the right, looking toward the party */
    R(23, 26, 5, 5, E); R(24, 27, 4, 4, W); R(26, 28, 2, 2, E); P(25, 27, W);
    R(30, 27, 5, 5, E); R(31, 28, 4, 4, W); R(33, 29, 2, 2, E); P(32, 28, W);
    /* open mouth */
    ell(28, 34, 5, 3, E);
    poly([[24, 32], [26, 32], [25, 34]], W);
    R(30, 35, 4, 2, T); R(31, 36, 2, 1, TD);
    R(27, 31, 2, 1, L); R(32, 32, 2, 1, L);
    /* droplets kicked up at the base */
    R(7, 36, 2, 1, C); R(6, 38, 3, 1, B); R(37, 36, 2, 1, C);
  }

  /* 2 — Thorn Beast: bristling forest quadruped with a poison bulb vine. */
  function paintThorn(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P;
    var O = '#1a1424', BRD = '#3a2824', BR = '#6b4a34', BRL = '#9a7048', TAN = '#d8b078';
    var GN = '#1e5a3c', GM = '#3fae5a', GL = '#7bd66e', GH = '#c0f590';
    var PURD = '#4a2a7a', PUR = '#8f58e3', PURL = '#c79cff';
    var BONE = '#e8dcc0', BONED = '#a89878', EYE = '#ff5a4a', EYEH = '#ffe15c';
    function spike(bx, by, tx, ty, half, fill, hi) {
      poly([[bx - half, by], [tx, ty], [bx + half, by]], O);
      poly([[bx - half + 1, by - 1], [tx, ty + 2], [bx + half - 1, by - 1]], fill);
      if (hi) poly([[bx - 1, by - 1], [tx, ty + 2], [tx + 1, ty + 4], [bx + 1, by - 1]], hi);
    }
    /* poison vine tail */
    tline(12, 25, 8, 22, O, 4); tline(8, 22, 5, 18, O, 4); tline(5, 18, 4, 13, O, 4);
    tline(12, 25, 8, 22, GN, 2); tline(8, 22, 5, 18, GM, 2); tline(5, 18, 4, 13, GN, 2);
    P(8, 23, GL); P(5, 19, GL);
    ell(5, 9, 4, 4, O); ell(5, 9, 3, 3, PUR); ell(4, 8, 2, 2, PURL); P(4, 7, '#f0dcff'); P(6, 10, PURD);
    R(3, 5, 1, 2, PURD); R(7, 6, 1, 2, PURD); R(6, 4, 1, 1, PURD);
    /* rear legs */
    R(11, 30, 6, 9, O); R(12, 30, 4, 8, BR); R(12, 35, 4, 3, BRD);
    R(17, 32, 6, 7, O); R(18, 32, 4, 6, BRD); R(18, 36, 4, 2, BR);
    R(11, 37, 6, 2, O); R(11, 37, 5, 1, BRD); P(11, 38, BONE); P(14, 38, BONE);
    /* body */
    ell(20, 26, 13, 9, O);
    ell(20, 26, 12, 8, BR);
    ell(19, 23, 10, 5, BRL);
    ell(21, 29, 10, 4, TAN);
    ell(18, 30, 7, 3, BRD);
    /* back leaves */
    ell(15, 20, 5, 3, GN); ell(15, 19, 4, 2, GM); R(13, 18, 3, 1, GL); P(16, 17, GH);
    ell(22, 18, 4, 3, GN); ell(22, 17, 3, 2, GM); P(21, 16, GL);
    /* thorn mane */
    spike(14, 20, 12, 11, 3, BONE, '#fff6e0');
    spike(19, 19, 18, 8, 3, BONE, '#fff6e0');
    spike(24, 19, 25, 9, 3, BONE, '#fff6e0');
    spike(29, 20, 31, 12, 3, BONE, '#fff6e0');
    spike(12, 23, 8, 18, 2, BONED, null);
    /* front legs */
    R(26, 31, 6, 8, O); R(27, 31, 4, 7, BR); R(27, 35, 4, 3, BRD);
    R(32, 31, 6, 8, O); R(33, 31, 4, 7, BRL); R(33, 37, 5, 1, BRD);
    R(26, 37, 6, 2, O); R(26, 37, 5, 1, BRD); P(26, 38, BONE); P(29, 38, BONE);
    R(32, 37, 6, 2, O); R(32, 37, 5, 1, BRD); P(33, 38, BONE); P(36, 38, BONE);
    /* head */
    ell(32, 24, 8, 7, O);
    ell(32, 24, 7, 6, BRL);
    ell(31, 21, 5, 3, TAN);
    /* ear */
    poly([[27, 19], [28, 13], [32, 17]], O);
    poly([[28, 18], [29, 15], [31, 17]], BR);
    /* horn */
    poly([[33, 18], [38, 10], [37, 17], [35, 20]], O);
    poly([[34, 18], [37, 12], [36, 17]], BONE);
    /* snout and jaw */
    ell(38, 27, 5, 4, O);
    ell(38, 27, 4, 3, TAN);
    R(41, 25, 2, 2, O); P(41, 25, '#ffe0d8');
    R(34, 29, 7, 3, O); R(35, 30, 5, 2, '#4a1c28'); R(36, 31, 3, 1, '#a02a34');
    /* tusks */
    poly([[35, 29], [34, 34], [38, 30]], O); poly([[36, 30], [35, 33], [37, 30]], BONE);
    poly([[39, 30], [40, 35], [42, 31]], O); poly([[40, 31], [40, 33], [41, 31]], BONE);
    /* eye */
    R(33, 22, 4, 3, O); R(34, 22, 3, 2, EYE); P(35, 22, EYEH); P(36, 23, O);
    /* scratches */
    R(15, 26, 4, 1, BRD); R(22, 25, 3, 1, BRD); P(20, 28, TAN);
  }

  /* 3 — Forest Bear: hulking brown bear with mossy shoulders. */
  function paintBear(q) {
    var R = q.R, ell = q.ell, poly = q.poly, P = q.P;
    var O = '#1a1420', BD = '#3e2a22', BR = '#5f4130', BRL = '#8a5e3e', TAN = '#c8925c', LT = '#e8c080';
    var GN = '#1e5a3c', GM = '#3fae5a', GL = '#7bd66e', GH = '#c0f590';
    var CLAW = '#fff0cc', EYE = '#ffd35a';
    /* rear legs */
    R(8, 27, 8, 10, O); R(9, 27, 6, 9, BD); R(10, 28, 3, 6, BR); R(8, 35, 8, 4, O); R(9, 35, 6, 3, BD);
    R(15, 29, 7, 9, O); R(16, 29, 5, 8, BR); R(17, 31, 2, 4, BRL); R(15, 36, 7, 3, O); R(16, 36, 5, 2, BD);
    R(8, 37, 2, 2, CLAW); R(11, 37, 2, 2, CLAW); R(16, 37, 2, 2, CLAW); R(19, 37, 2, 2, CLAW);
    /* front legs */
    R(26, 30, 7, 9, O); R(27, 30, 5, 8, BR); R(28, 32, 2, 4, BRL); R(26, 37, 7, 2, O); R(27, 37, 5, 1, BD);
    R(33, 29, 7, 10, O); R(34, 29, 5, 9, BD); R(35, 31, 2, 4, BR); R(33, 36, 7, 3, O); R(34, 36, 5, 2, BR);
    R(27, 38, 2, 1, CLAW); R(30, 38, 2, 1, CLAW); R(34, 38, 2, 1, CLAW); R(37, 38, 2, 1, CLAW);
    /* body and shoulder hump */
    ell(19, 18, 10, 8, O);
    ell(19, 18, 9, 7, BR);
    ell(17, 15, 6, 4, BRL);
    ell(20, 26, 15, 11, O);
    ell(20, 26, 14, 10, BR);
    ell(19, 23, 11, 6, BRL);
    ell(16, 21, 7, 4, TAN);
    R(12, 20, 4, 2, LT); R(18, 19, 3, 2, LT);
    ell(22, 31, 11, 5, BD);
    ell(28, 27, 6, 6, BRL);
    /* moss and leaves on the back */
    ell(14, 16, 6, 3, O); ell(14, 16, 5, 2, GN); ell(13, 15, 3, 2, GM); R(11, 14, 3, 1, GL); P(14, 13, GH);
    ell(22, 15, 4, 3, O); ell(22, 15, 3, 2, GN); ell(22, 14, 2, 1, GM); P(23, 13, GL);
    R(9, 18, 2, 6, GN); R(10, 19, 1, 5, GM); P(8, 23, GL); R(7, 19, 2, 1, GM);
    /* head */
    ell(33, 24, 9, 8, O);
    ell(33, 24, 8, 7, BR);
    ell(32, 21, 6, 4, BRL);
    /* ears */
    ell(28, 16, 4, 4, O); ell(28, 16, 3, 3, BR); ell(28, 16, 2, 2, BD); P(27, 15, TAN);
    ell(37, 15, 4, 4, O); ell(37, 15, 3, 3, BR); ell(37, 15, 2, 2, BD); P(36, 14, TAN);
    /* muzzle */
    ell(38, 27, 5, 4, O);
    ell(38, 27, 4, 3, LT);
    ell(41, 26, 2, 2, O);
    P(41, 25, '#ffe0d8');
    /* mouth and teeth */
    R(36, 30, 6, 2, O);
    R(37, 30, 4, 1, '#5a1e2a');
    P(37, 31, CLAW); P(40, 31, CLAW);
    /* eye */
    R(34, 22, 3, 3, O); R(35, 22, 2, 2, EYE); P(36, 23, O); P(34, 21, BRL);
    /* claws on shoulder */
    R(33, 15, 2, 1, CLAW); R(38, 14, 2, 1, CLAW);
  }

  /* 4 — Reef Crab: coral-shelled crab with one oversized pincer. */
  function paintCrab(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P, line = q.line;
    var O = '#261420', RD = '#7c2228', RED = '#c83e36', CORAL = '#ff8064', LT = '#ffb08a';
    var CREAM = '#f0d8a8', CYAN = '#5ac8f0', CYAND = '#1c6c80', GOLD = '#ffd35a';
    /* walking legs */
    tline(11, 28, 5, 33, O, 4); tline(11, 28, 5, 33, RD, 2); tline(5, 33, 4, 39, O, 4); tline(5, 33, 4, 39, RED, 2);
    tline(14, 30, 9, 35, O, 3); tline(14, 30, 9, 35, RD, 1); tline(9, 35, 9, 39, O, 3); tline(9, 35, 9, 39, RED, 1);
    tline(17, 31, 14, 35, O, 3); tline(17, 31, 14, 35, RD, 1); tline(14, 35, 15, 39, O, 3); tline(14, 35, 15, 39, RED, 1);
    tline(33, 28, 39, 33, O, 4); tline(33, 28, 39, 33, RD, 2); tline(39, 33, 40, 39, O, 4); tline(39, 33, 40, 39, RED, 2);
    tline(30, 30, 35, 35, O, 3); tline(30, 30, 35, 35, RD, 1); tline(35, 35, 35, 39, O, 3); tline(35, 35, 35, 39, RED, 1);
    tline(27, 31, 30, 35, O, 3); tline(27, 31, 30, 35, RD, 1); tline(30, 35, 29, 39, O, 3); tline(30, 35, 29, 39, RED, 1);
    /* eye stalks */
    tline(27, 19, 29, 13, O, 4); tline(27, 19, 29, 13, RED, 2);
    tline(33, 19, 35, 13, O, 4); tline(33, 19, 35, 13, CORAL, 2);
    ell(29, 11, 3, 3, O); ell(29, 11, 2, 2, CREAM); R(29, 10, 2, 2, O); P(29, 10, '#ffffff');
    ell(35, 11, 3, 3, O); ell(35, 11, 2, 2, CREAM); R(35, 10, 2, 2, O); P(35, 10, '#ffffff');
    /* left small claw */
    tline(10, 25, 6, 22, O, 4); tline(10, 25, 6, 22, RD, 2);
    poly([[5, 22], [2, 16], [5, 14], [8, 18], [8, 23]], O);
    poly([[3, 19], [4, 16], [6, 17], [6, 20]], CORAL);
    poly([[6, 20], [2, 21], [2, 17], [4, 16], [5, 20]], O);
    poly([[4, 19], [3, 18], [4, 17], [5, 19]], RED);
    /* shell */
    ell(22, 24, 15, 10, O);
    ell(22, 24, 14, 9, RED);
    ell(20, 21, 10, 5, CORAL);
    R(15, 18, 5, 2, LT); R(18, 17, 3, 1, LT);
    ell(22, 29, 12, 4, RD);
    /* shell ridges and plates */
    line(22, 15, 16, 22, RD); line(22, 15, 22, 20, RD); line(22, 15, 29, 21, RD);
    line(10, 25, 16, 28, RD); line(34, 25, 28, 28, RD);
    R(20, 17, 4, 1, RD); R(19, 19, 6, 1, LT);
    /* barnacles */
    ell(13, 22, 3, 3, O); ell(13, 22, 2, 2, CYAN); P(13, 21, '#dcfff8'); P(14, 23, CYAND);
    ell(18, 27, 3, 2, O); ell(18, 27, 2, 1, CREAM); P(18, 27, RD);
    ell(26, 19, 2, 2, O); ell(26, 19, 1, 1, GOLD);
    ell(10, 28, 2, 2, O); ell(10, 28, 1, 1, CYAN);
    R(24, 24, 2, 1, LT); R(29, 25, 2, 1, RD);
    /* mandibles / mouth */
    R(28, 21, 6, 2, O); R(30, 21, 3, 1, '#5a1c28');
    P(30, 22, CREAM); P(33, 22, CREAM);
    /* big right claw */
    tline(34, 24, 38, 23, O, 5); tline(34, 24, 38, 23, RD, 3); tline(38, 23, 39, 19, O, 5); tline(38, 23, 39, 19, RED, 3);
    poly([[35, 21], [37, 14], [41, 11], [43, 13], [42, 17], [39, 20]], O);
    poly([[37, 18], [38, 14], [41, 12], [42, 14], [40, 17], [38, 19]], RED);
    poly([[39, 13], [41, 12], [42, 14], [40, 16]], CORAL);
    poly([[38, 21], [41, 20], [43, 21], [43, 24], [41, 25], [37, 24]], O);
    poly([[39, 21], [42, 21], [42, 23], [39, 24]], RED);
    R(41, 21, 2, 1, LT);
    R(41, 17, 1, 2, CREAM); R(41, 19, 1, 1, CREAM);
    R(35, 22, 2, 1, RD);
  }

  /* 5 — Water Spirit: drifting wave spirit with a foam crest crown. */
  function paintSpirit(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P;
    var O = '#0e2a4e', D = '#17427e', B = '#2e86d8', C = '#5ac8f0', L = '#b8f0ff', W = '#f0fbff', TD = '#125e68';
    /* tail curls (outline then fills) */
    tline(20, 21, 20, 27, O, 12); tline(18, 26, 17, 31, O, 10); tline(15, 30, 13, 34, O, 8); tline(11, 34, 7, 35, O, 6);
    tline(20, 21, 20, 27, D, 10); tline(18, 26, 17, 31, D, 8); tline(15, 30, 13, 34, B, 6); tline(11, 34, 7, 35, C, 4);
    ell(8, 34, 3, 2, L); R(5, 33, 2, 1, W); R(13, 36, 2, 1, C);
    /* inner tail swirls */
    tline(21, 23, 20, 28, TD, 3); tline(18, 29, 15, 33, TD, 2); R(16, 24, 2, 2, C); R(14, 28, 2, 1, L);
    R(18, 31, 1, 2, L); R(12, 33, 2, 1, W);
    /* left arm curl */
    tline(16, 19, 11, 21, O, 4); tline(11, 21, 8, 24, O, 4); tline(16, 19, 11, 21, B, 2); tline(11, 21, 8, 24, C, 2);
    ell(7, 24, 2, 2, L); P(6, 23, W);
    /* torso */
    ell(22, 20, 8, 7, O); ell(22, 20, 7, 6, D); ell(21, 19, 5, 4, B); R(18, 17, 4, 2, C);
    /* trailing water curls on the left torso */
    R(13, 17, 2, 4, O); R(13, 17, 1, 3, C);
    /* right arm curl reaching forward */
    tline(28, 19, 34, 19, O, 4); tline(34, 19, 37, 16, O, 4);
    tline(28, 19, 34, 19, B, 2); tline(34, 19, 37, 16, C, 2);
    ell(38, 15, 2, 2, O); ell(38, 15, 1, 1, L); P(39, 14, W);
    /* head */
    ell(24, 12, 8, 8, O);
    ell(24, 12, 7, 7, B);
    ell(23, 10, 5, 4, C);
    ell(22, 8, 3, 2, L);
    R(20, 6, 3, 1, W);
    /* foam crest crown */
    poly([[17, 9], [15, 4], [19, 6], [21, 2], [24, 5], [28, 2], [28, 7], [32, 6], [30, 11], [25, 9]], O);
    poly([[18, 8], [18, 5], [20, 7], [22, 4], [24, 7], [27, 4], [27, 8], [29, 8], [28, 10], [24, 9]], C);
    R(21, 5, 1, 3, L); R(24, 5, 1, 2, W); R(27, 6, 1, 2, L); R(19, 7, 1, 1, L);
    /* face */
    R(23, 11, 4, 4, '#0c2440'); R(24, 12, 3, 3, W); R(26, 13, 1, 2, TD);
    R(29, 12, 4, 4, '#0c2440'); R(30, 13, 3, 3, W); R(32, 14, 1, 2, TD);
    R(26, 16, 4, 1, '#0c2440'); P(27, 17, L); P(28, 17, L);
    /* cheek swirl */
    R(18, 13, 2, 2, TD); R(19, 12, 2, 1, L);
    /* floating droplets */
    R(12, 9, 2, 2, C); P(12, 8, L); R(35, 8, 2, 2, C); P(35, 7, L); R(37, 25, 2, 2, C); R(10, 29, 1, 2, C);
  }

  /* 6 — Scout Bot: darting reconnaissance machine with blade arms. */
  function paintScout(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P;
    var O = '#141828', SD = '#2a3550', SM = '#4a5878', SL = '#7b8ca8', SH = '#c0cfe4', W = '#fff6e0';
    var RD = '#8e2a2e', RED = '#d94a3d', HOT = '#ff5a4a', AMB = '#ffc050', GOLD = '#ffd35a';
    var CY = '#5ac8f0', CYD = '#1c5c9c';
    /* antenna */
    tline(20, 10, 16, 4, O, 2); tline(20, 10, 16, 4, SL, 1);
    ell(15, 3, 2, 2, O); ell(15, 3, 1, 1, RED);
    /* rear blade arm */
    tline(13, 22, 8, 24, O, 4); tline(13, 22, 8, 24, SM, 2);
    poly([[8, 21], [2, 20], [1, 23], [4, 26], [9, 26]], O);
    poly([[7, 22], [3, 22], [4, 24], [8, 24]], SL);
    R(3, 22, 3, 1, SH); R(2, 24, 2, 1, SH);
    /* thruster nozzle */
    R(19, 31, 6, 3, O); R(20, 32, 4, 2, SD); R(21, 32, 2, 1, SL);
    /* torso */
    ell(22, 23, 10, 9, O);
    ell(22, 23, 9, 8, SM);
    ell(22, 20, 7, 5, SL);
    ell(20, 18, 4, 3, SH);
    R(18, 16, 3, 1, W);
    ell(22, 28, 7, 3, SD);
    /* side armor and hazard stripes */
    R(14, 24, 6, 2, GOLD); R(15, 26, 5, 2, SD); R(14, 28, 5, 1, GOLD);
    R(26, 26, 4, 2, SD); P(27, 25, SL); P(29, 25, SL);
    /* sensor head */
    ell(24, 12, 5, 4, O); ell(24, 12, 4, 3, SL); R(22, 10, 3, 1, SH);
    /* red cyclops lens */
    ell(28, 13, 3, 3, O); ell(28, 13, 2, 2, RED); R(28, 12, 1, 2, HOT); P(29, 12, W);
    R(20, 10, 1, 2, SD);
    /* bolts */
    P(16, 21, SH); P(18, 21, SH); P(26, 22, SD);
    /* front curved blade arm */
    tline(31, 22, 36, 24, O, 4); tline(31, 22, 36, 24, SM, 2);
    poly([[35, 21], [39, 15], [42, 16], [41, 20], [39, 25], [37, 28], [34, 25]], O);
    poly([[36, 21], [39, 17], [40, 18], [39, 21], [37, 25], [35, 24]], SL);
    R(39, 17, 1, 2, SH); R(38, 20, 1, 2, SH);
    R(40, 19, 1, 3, RED); P(40, 18, HOT);
  }

  /* 7 — Iron Sentry: armored guard with tower shield and spear. */
  function paintSentry(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P, line = q.line;
    var O = '#141828', SD = '#2a3550', SM = '#4a5878', SL = '#7b8ca8', SH = '#aebfd8', HI = '#e2edf8';
    var BRD = '#7a5a20', BRASS = '#c89a4a', GOLD = '#ffd35a', RED = '#d94a3d', HOT = '#ff5a4a';
    var CY = '#5ac8f0', CYD = '#1c5c9c', WOOD = '#6a4a2e', WOODL = '#9a7048';
    /* spear */
    tline(6, 10, 6, 39, O, 3); tline(6, 10, 6, 39, WOOD, 1); R(5, 14, 3, 2, BRASS); R(5, 31, 3, 2, BRASS);
    P(6, 17, WOODL); P(6, 25, WOODL); P(6, 36, WOODL);
    poly([[6, 1], [10, 8], [8, 11], [4, 11], [2, 8]], O);
    poly([[6, 3], [8, 8], [6, 10], [4, 8]], SH);
    R(6, 3, 1, 6, HI); R(4, 8, 1, 2, SL);
    /* boots */
    R(11, 34, 9, 6, O); R(12, 35, 7, 4, SM); R(13, 35, 5, 1, SL); R(17, 36, 3, 4, O); R(17, 37, 2, 3, BRASS);
    R(24, 34, 9, 6, O); R(25, 35, 7, 4, SM); R(26, 35, 5, 1, SL); R(30, 36, 3, 4, O); R(30, 37, 2, 3, BRASS);
    /* greaves */
    R(13, 26, 6, 9, O); R(14, 26, 4, 8, SM); R(14, 27, 1, 5, SL);
    R(26, 26, 6, 9, O); R(27, 26, 4, 8, SM); R(27, 27, 1, 5, SL);
    ell(16, 28, 4, 3, O); ell(16, 28, 3, 2, SL); P(16, 27, GOLD);
    ell(29, 28, 4, 3, O); ell(29, 28, 3, 2, SL); P(29, 27, GOLD);
    /* left gauntlet on spear */
    ell(8, 25, 3, 3, O); ell(8, 25, 2, 2, SL); P(8, 24, SH);
    /* torso */
    ell(22, 21, 12, 10, O);
    ell(22, 21, 11, 9, SL);
    ell(22, 18, 8, 5, SH);
    R(17, 15, 7, 1, HI);
    ell(22, 25, 9, 4, SM);
    R(13, 28, 18, 2, BRD); R(14, 28, 16, 1, BRASS);
    P(15, 28, GOLD); P(22, 28, GOLD); P(29, 28, GOLD);
    R(14, 24, 16, 1, SD); R(15, 26, 14, 1, SD);
    /* chest gear emblem */
    ell(22, 20, 4, 4, O); ell(22, 20, 3, 3, BRASS); ell(22, 20, 2, 2, GOLD); R(22, 20, 1, 1, SD); P(21, 19, GOLD);
    P(17, 22, SH); P(27, 22, SH); P(18, 18, SD); P(26, 18, SD);
    /* shoulders */
    ell(10, 16, 6, 5, O); ell(10, 16, 5, 4, SH); ell(9, 14, 3, 2, HI); R(6, 18, 8, 1, SM); P(10, 17, GOLD);
    ell(33, 16, 5, 4, O); ell(33, 16, 4, 3, SL); ell(32, 14, 2, 2, SH); P(33, 17, GOLD);
    /* helmet */
    ell(22, 10, 6, 6, O);
    ell(22, 10, 5, 5, SH);
    ell(21, 8, 3, 2, HI);
    poly([[20, 5], [22, 1], [24, 5]], O);
    poly([[21, 5], [22, 2], [23, 5]], GOLD);
    R(17, 9, 10, 3, O);
    R(19, 10, 7, 1, HOT);
    R(20, 10, 5, 1, '#ffd35a');
    R(18, 13, 8, 2, SD); P(19, 13, SL); P(25, 13, SL);
    /* tower shield */
    poly([[32, 17], [38, 15], [41, 18], [41, 33], [37, 38], [32, 35]], O);
    poly([[33, 18], [37, 17], [39, 19], [39, 32], [37, 36], [33, 34]], SM);
    poly([[34, 20], [37, 19], [38, 21], [38, 31], [36, 34], [34, 32]], SL);
    line(33, 19, 33, 33, BRASS); line(39, 19, 39, 32, BRD);
    R(34, 34, 4, 2, BRASS); P(37, 16, GOLD); P(36, 35, GOLD);
    /* shield crest: small crystal tower */
    R(36, 21, 2, 8, CYD); R(36, 22, 1, 6, CY); R(34, 25, 6, 2, CYD); R(35, 25, 4, 1, CY);
    P(36, 20, CY); P(37, 24, '#b8f0ff'); P(35, 22, BRASS); P(38, 30, BRASS);
    /* shield boss highlight */
    R(34, 22, 1, 4, HI);
  }

  /* 8 — Arcane Wisp: floating violet flame with orbiting runes. */
  function paintWisp(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P;
    var O = '#120a24', HD = '#2e164e', PD = '#4a2a7a', PM = '#8f58e3', PL = '#c79cff', PV = '#f0dcff';
    var CY = '#7ef0e0', CYL = '#dcfff8', GOLD = '#ffe15c', GOLDD = '#c89a2a', PINK = '#ff9ad0';
    /* lower flame tail */
    poly([[18, 29], [26, 29], [24, 34], [21, 37], [18, 34], [16, 36], [15, 32]], O);
    poly([[20, 30], [24, 30], [22, 34], [20, 35], [18, 32]], PM);
    R(20, 33, 2, 2, PL); P(18, 34, PD); R(23, 33, 1, 2, PINK);
    /* outer flame outline */
    poly([[22, 2], [27, 7], [29, 12], [31, 18], [31, 24], [28, 30], [22, 34], [16, 31], [12, 26], [11, 20], [13, 14], [15, 10], [16, 13], [18, 8]], O);
    /* flame body layers */
    poly([[22, 5], [26, 9], [28, 14], [29, 19], [29, 24], [26, 29], [22, 31], [17, 29], [14, 25], [13, 20], [15, 15], [17, 12], [18, 15], [20, 9]], HD);
    ell(22, 21, 9, 9, PD);
    ell(22, 22, 7, 7, PM);
    ell(23, 23, 4, 5, PL);
    ell(23, 24, 2, 3, PV);
    /* flame tongues */
    tline(22, 9, 23, 15, PM, 3); tline(22, 9, 22, 13, PL, 1);
    tline(17, 14, 16, 21, PD, 3); tline(27, 14, 28, 21, PM, 2);
    R(15, 18, 2, 4, PM); R(16, 16, 1, 2, PL);
    R(28, 17, 2, 4, PL); R(29, 20, 1, 2, PV);
    /* glowing arcane eyes */
    poly([[21, 20], [26, 21], [25, 23], [20, 22]], O);
    poly([[29, 21], [34, 21], [32, 24], [28, 23]], O);
    R(22, 21, 3, 2, CY); P(22, 21, CYL);
    R(29, 22, 3, 2, CY); P(31, 22, CYL);
    /* brow rune */
    poly([[25, 14], [28, 17], [25, 20], [22, 17]], O);
    poly([[25, 15], [27, 17], [25, 19], [23, 17]], GOLD);
    R(25, 16, 1, 2, '#fff8b0');
    /* mouth: small arcane grin */
    R(25, 26, 4, 1, O); P(26, 27, CY); P(28, 27, CY);
    /* orbiting rune shards */
    poly([[8, 11], [11, 14], [8, 17], [5, 14]], O); poly([[8, 12], [10, 14], [8, 16], [6, 14]], GOLDD); R(8, 14, 1, 1, GOLD);
    poly([[35, 12], [38, 15], [35, 18], [32, 15]], O); poly([[35, 13], [37, 15], [35, 17], [33, 15]], GOLDD); R(35, 15, 1, 1, GOLD);
    poly([[9, 29], [11, 31], [9, 33], [7, 31]], O); poly([[9, 30], [10, 31], [9, 32], [8, 31]], PINK);
    R(35, 28, 2, 2, O); P(35, 29, CY); P(36, 28, CYL);
    R(11, 8, 2, 2, O); P(12, 9, PL); R(33, 7, 1, 2, PM);
    R(15, 34, 2, 1, PM); R(26, 36, 2, 1, PD);
  }

  /* 9 — Repair Drone: hovering mechanic with wrench, torch and green cross. */
  function paintDrone(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P;
    var O = '#141828', SD = '#2a3550', SM = '#4a5878', SL = '#7b8ca8', SH = '#c0cfe4';
    var TAND = '#8a7448', TAN = '#c0a878', CREAM = '#e8dcc0', WHITE = '#fff6e0';
    var TD = '#125e68', TM = '#23a6a0', TL = '#7ef0e0';
    var GD = '#2a7a3a', GM = '#5dd06a', GL = '#b8f58a';
    var GOLDD = '#b8862a', GOLD = '#ffd35a', AMB = '#ffc050', CY = '#5ac8f0', CYL = '#b8f0ff';
    /* antenna mast */
    R(21, 4, 2, 6, O); R(21, 5, 1, 4, SL); ell(22, 3, 2, 2, O); ell(22, 3, 1, 1, GOLD);
    /* rear wrench arm */
    tline(12, 24, 7, 27, O, 4); tline(12, 24, 7, 27, SM, 2);
    R(2, 24, 6, 2, O); R(2, 29, 6, 2, O); R(2, 26, 2, 3, O); R(3, 26, 1, 3, SL); R(3, 25, 4, 1, SH); R(3, 30, 4, 1, SL);
    /* body */
    ell(22, 21, 12, 10, O);
    ell(22, 21, 11, 9, TAN);
    ell(22, 20, 9, 7, CREAM);
    ell(20, 17, 5, 3, WHITE);
    /* teal lower band and belly */
    ell(22, 27, 9, 4, TD);
    ell(22, 28, 7, 2, TM);
    R(18, 29, 4, 1, TL);
    /* repair cross on rear flank */
    R(14, 18, 2, 7, GD); R(11, 20, 8, 2, GD);
    R(14, 19, 1, 5, GM); R(12, 20, 6, 1, GM); P(14, 20, GL);
    /* hazard chevrons */
    R(13, 26, 3, 2, GOLDD); P(15, 26, GOLD); R(17, 26, 3, 2, GOLDD); P(19, 26, GOLD);
    /* front scanner eye */
    ell(29, 19, 4, 4, O);
    ell(29, 19, 3, 3, TD);
    ell(29, 19, 2, 2, GM);
    R(29, 18, 2, 2, GL); P(31, 18, WHITE);
    /* small sensor light */
    ell(30, 25, 2, 2, O); ell(30, 25, 1, 1, AMB);
    R(16, 15, 2, 1, SH); P(25, 13, SH); P(26, 14, SD);
    /* front torch arm */
    tline(32, 23, 38, 25, O, 4); tline(32, 23, 38, 25, SM, 2);
    R(37, 23, 4, 4, O); R(38, 24, 2, 2, SL); R(39, 27, 2, 2, SD);
    /* lower hover nozzle */
    R(18, 30, 8, 4, O); R(19, 31, 6, 3, SD); R(20, 32, 4, 1, SL); R(21, 33, 2, 1, TM);
    /* rotor hub */
    ell(22, 3, 2, 1, O); P(22, 2, SH);
  }

  /* 10 — Crystal Slime: faceted prism creature with cyan shard crown. */
  function paintCrystal(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P, line = q.line;
    var O = '#160e34', HD = '#2e164e', PD = '#4a2a7a', PM = '#6a2a8a', PL = '#8f58e3', PV = '#c79cff';
    var MD = '#7a2a6a', MG = '#c85a9a', ML = '#ff9ad0', MP = '#ffd0e8';
    var CYD = '#1c6c80', CY = '#3cb8c0', CL = '#7ef0e0', CW = '#dcfff8', W = '#fff6e0';
    /* base crystal chunks */
    poly([[3, 39], [4, 35], [8, 33], [9, 39]], O); poly([[5, 39], [5, 36], [7, 35], [8, 39]], CY); R(5, 36, 1, 3, CL);
    poly([[35, 39], [36, 34], [40, 36], [41, 39]], O); poly([[37, 39], [37, 36], [39, 37], [40, 39]], CYD); P(37, 37, CL);
    /* crystal shards on back (outline, dark facet, bright facet) */
    poly([[12, 23], [10, 12], [14, 7], [18, 13], [19, 24]], O);
    poly([[12, 22], [11, 13], [14, 9], [16, 14], [16, 22]], CL);
    poly([[14, 9], [17, 13], [18, 23], [15, 22], [15, 14]], CYD);
    R(12, 13, 1, 5, CW);
    poly([[19, 19], [20, 6], [24, 1], [27, 6], [27, 20]], O);
    poly([[20, 18], [21, 7], [24, 3], [24, 18]], CW);
    poly([[24, 3], [26, 7], [26, 19], [24, 18]], CL);
    R(22, 7, 1, 6, W); R(25, 9, 1, 4, CY);
    poly([[28, 21], [30, 10], [34, 7], [36, 14], [35, 25]], O);
    poly([[29, 21], [31, 11], [33, 9], [33, 21]], CL);
    poly([[33, 9], [35, 14], [34, 23], [33, 22]], CY);
    R(31, 12, 1, 4, CW);
    poly([[36, 28], [38, 21], [41, 19], [42, 26], [39, 31]], O);
    poly([[37, 28], [39, 22], [41, 21], [40, 27]], CL); R(39, 23, 1, 3, CW);
    /* main faceted body */
    poly([[4, 39], [5, 31], [9, 23], [15, 18], [22, 16], [30, 19], [36, 25], [39, 31], [40, 39]], O);
    poly([[7, 39], [8, 32], [11, 25], [16, 20], [22, 18], [29, 21], [34, 26], [37, 32], [38, 39]], PM);
    /* facets */
    poly([[8, 39], [9, 32], [12, 26], [17, 21], [16, 31], [14, 39]], PD);
    poly([[17, 21], [22, 18], [22, 39], [14, 39], [16, 31]], PL);
    poly([[22, 18], [28, 21], [26, 29], [22, 27]], PV);
    poly([[28, 21], [34, 26], [37, 32], [38, 39], [23, 39], [23, 29]], MG);
    poly([[28, 22], [33, 27], [31, 31], [25, 26]], ML);
    poly([[23, 30], [37, 33], [38, 39], [23, 39]], MD);
    /* facet cracks and glints */
    line(17, 21, 16, 31, PL); line(22, 18, 22, 27, PV); line(28, 21, 26, 29, ML);
    R(12, 31, 2, 1, PL); R(15, 24, 1, 2, PV); R(29, 25, 2, 1, MP); R(32, 29, 2, 1, MG);
    R(9, 35, 3, 1, PM); R(24, 35, 3, 1, HD); R(34, 37, 2, 1, MD);
    /* smug face on the right front facet */
    poly([[24, 28], [29, 29], [28, 32], [23, 31]], O);
    poly([[31, 29], [36, 29], [35, 33], [30, 32]], O);
    R(25, 29, 3, 2, W); R(26, 29, 2, 2, HD); P(25, 29, CL);
    R(32, 30, 3, 2, W); R(33, 30, 2, 2, HD); P(32, 30, CL);
    line(24, 27, 29, 28, O); line(31, 28, 36, 28, O);
    /* mouth and fang */
    poly([[25, 34], [33, 34], [31, 37], [27, 37]], O);
    R(27, 35, 4, 1, HD); P(29, 35, CL); P(31, 35, W); P(26, 34, W);
    /* inner glowing core */
    poly([[17, 32], [20, 29], [23, 32], [20, 35]], O);
    poly([[18, 32], [20, 30], [22, 32], [20, 34]], CL);
    R(20, 31, 1, 2, W);
    /* tiny embedded shards */
    R(11, 35, 2, 2, CL); P(11, 35, CW); R(33, 34, 1, 2, CY);
  }

  /* 11 — Ancient Construct: rune-carved stone golem with a lightning core. */
  function paintConstruct(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P, line = q.line;
    var O = '#101624', STN = '#262f48', ST = '#3e4c6c', SL = '#5a6a8c', SH = '#8496b8', HI = '#b8c6dc';
    var BRD = '#5a4426', BRASS = '#c89a4a', GOLD = '#ffd35a';
    var CD = '#123764', CB = '#2e86d8', CY = '#5ac8f0', CL = '#b8f0ff', W = '#fff6e0';
    var GN = '#1e5a3c', GM = '#3fae5a';
    /* legs */
    poly([[10, 30], [20, 30], [19, 39], [9, 39]], O);
    poly([[12, 31], [18, 31], [17, 37], [11, 37]], ST);
    poly([[12, 32], [14, 32], [14, 36], [11, 36]], SL);
    R(8, 36, 13, 4, O); R(9, 37, 11, 2, SL); R(9, 38, 11, 1, ST); R(17, 37, 3, 2, BRASS);
    poly([[26, 30], [36, 30], [37, 39], [27, 39]], O);
    poly([[28, 31], [34, 31], [35, 37], [29, 37]], ST);
    poly([[28, 32], [30, 32], [30, 36], [28, 36]], SL);
    R(26, 36, 13, 4, O); R(27, 37, 11, 2, SL); R(27, 38, 11, 1, ST); R(33, 37, 3, 2, BRASS);
    /* hips and belt */
    R(12, 26, 22, 6, O); R(14, 27, 18, 4, ST);
    R(11, 25, 24, 3, O); R(12, 25, 22, 2, BRD); R(13, 25, 6, 1, BRASS); R(15, 25, 3, 1, GOLD); P(22, 25, BRASS); P(30, 25, BRASS);
    R(16, 27, 1, 4, STN); R(22, 27, 1, 3, STN); R(29, 27, 1, 4, STN);
    /* torso block */
    poly([[9, 14], [35, 14], [37, 24], [32, 30], [13, 30], [7, 24]], O);
    poly([[11, 16], [33, 16], [35, 24], [31, 28], [14, 28], [9, 24]], ST);
    poly([[12, 16], [32, 16], [33, 20], [11, 20]], SL);
    R(13, 16, 8, 1, SH); R(15, 17, 4, 1, SH);
    /* torso cracks and plates */
    line(11, 22, 18, 23, STN); line(26, 23, 34, 22, STN); line(14, 27, 31, 27, STN);
    R(11, 21, 2, 1, SH); R(31, 21, 2, 1, SH);
    /* glowing chest core */
    ell(22, 21, 6, 6, O);
    ell(22, 21, 5, 5, CD);
    ell(22, 21, 4, 4, CB);
    ell(22, 21, 3, 3, CY);
    ell(22, 21, 2, 2, CL);
    R(22, 20, 1, 2, W);
    /* bronze socket rim */
    R(21, 14, 3, 1, BRASS); R(21, 27, 3, 1, BRASS); R(15, 20, 1, 3, BRASS); R(29, 20, 1, 3, BRASS);
    P(18, 16, BRASS); P(26, 16, BRASS); P(18, 26, BRASS); P(26, 26, BRASS);
    /* lightning scars from the core */
    line(17, 17, 13, 15, CB); line(27, 17, 32, 15, CB); line(17, 25, 13, 27, CB); line(27, 25, 32, 27, CB);
    P(14, 15, CY); P(31, 15, CY); P(14, 27, CY); P(31, 27, CY);
    /* abdomen runes */
    R(15, 28, 2, 1, CY); P(15, 29, CY); R(20, 28, 1, 1, GOLD); R(23, 28, 1, 1, GOLD); R(28, 28, 2, 1, CY); P(29, 29, CY);
    /* shoulders (boulders) */
    ell(8, 15, 6, 6, O); ell(8, 15, 5, 5, ST); ell(7, 13, 3, 2, SL); R(8, 11, 2, 1, SH);
    R(3, 16, 9, 2, O); R(4, 16, 7, 1, BRD); P(6, 16, BRASS);
    line(4, 12, 7, 19, STN); R(5, 13, 2, 1, SH);
    ell(36, 15, 6, 6, O); ell(36, 15, 5, 5, ST); ell(35, 13, 3, 2, SL); R(36, 11, 2, 1, SH);
    R(32, 16, 9, 2, O); R(33, 16, 7, 1, BRD); P(38, 16, BRASS);
    line(40, 12, 37, 19, STN); R(37, 13, 2, 1, SH);
    /* moss on left shoulder */
    R(4, 10, 4, 2, GN); R(5, 9, 2, 1, GM); P(4, 11, GM);
    /* arms and fists */
    R(3, 20, 8, 9, O); R(4, 20, 6, 8, ST); R(4, 21, 2, 6, SL); P(8, 22, SH);
    R(1, 27, 10, 7, O); R(2, 28, 8, 5, SL); R(2, 28, 8, 1, ST); R(3, 29, 2, 3, SH); R(8, 31, 2, 2, STN); P(5, 31, BRASS);
    R(33, 20, 8, 9, O); R(34, 20, 6, 8, ST); R(34, 21, 2, 6, SL); P(39, 22, SH);
    R(33, 27, 10, 7, O); R(34, 28, 8, 5, SL); R(34, 28, 8, 1, ST); R(35, 29, 2, 3, SH); R(36, 31, 2, 2, STN); P(37, 31, BRASS);
    /* head */
    ell(22, 9, 6, 5, O);
    ell(22, 9, 5, 4, SL);
    poly([[17, 7], [22, 4], [27, 7], [26, 11], [18, 11]], ST);
    R(17, 9, 11, 2, BRD); P(19, 9, BRASS); P(25, 9, BRASS);
    R(18, 10, 9, 2, O);
    R(19, 11, 7, 1, CY);
    R(21, 11, 3, 1, W);
    R(18, 13, 9, 2, O); R(19, 13, 7, 1, ST);
    /* crest */
    R(20, 3, 5, 4, O); R(21, 4, 3, 2, BRD); R(22, 3, 1, 3, GOLD);
    R(20, 6, 1, 1, BRASS); R(24, 6, 1, 1, BRASS);
  }

  /* 12 — Iron Warden: horned tower guardian with halberd and lightning shield. */
  function paintWarden(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P, line = q.line;
    var O = '#101424', SD = '#222c44', SM = '#3e4c6c', SL = '#64789c', SH = '#93a8c8', HI = '#d0e0f4';
    var BRD = '#6a4c20', BRASS = '#c89a4a', GOLD = '#ffd35a', GOLDD = '#9a7228';
    var REDD = '#5a1c26', RED = '#a02a34', REDL = '#d94a3d';
    var CD = '#123764', CB = '#2e86d8', CY = '#5ac8f0', CL = '#b8f0ff', W = '#fff6e0';
    var BONE = '#e8dcc0', BONED = '#a89878', WOOD = '#4a3024', WOODL = '#7a5238';
    /* halberd shaft */
    tline(6, 12, 6, 39, O, 4); tline(6, 12, 6, 39, WOOD, 2); P(6, 16, WOODL); P(6, 26, WOODL); P(6, 34, WOODL);
    R(4, 14, 5, 2, O); R(5, 14, 3, 1, BRASS); R(4, 30, 5, 2, O); R(5, 30, 3, 1, BRASS);
    /* halberd head (axe blade + top spike) */
    poly([[7, 1], [10, 6], [10, 11], [5, 12], [3, 8]], O);
    poly([[7, 3], [9, 7], [9, 10], [6, 10], [5, 8]], SL);
    poly([[5, 12], [10, 12], [14, 10], [15, 6], [12, 3], [8, 4], [5, 8]], O);
    poly([[6, 11], [10, 11], [13, 9], [13, 6], [11, 5], [8, 6], [6, 9]], SM);
    poly([[11, 9], [13, 8], [13, 6], [12, 5], [10, 6]], SH);
    line(11, 4, 8, 11, BRASS); line(12, 4, 14, 5, GOLD);
    poly([[8, 6], [11, 9], [8, 12], [5, 9]], O);
    poly([[8, 7], [10, 9], [8, 11], [6, 9]], CB);
    R(8, 8, 1, 3, CL);
    R(9, 2, 2, 1, HI); P(6, 4, HI);
    /* feet and boots */
    poly([[9, 34], [19, 34], [18, 39], [8, 39]], O);
    poly([[10, 35], [18, 35], [17, 38], [9, 38]], SM);
    poly([[11, 35], [15, 35], [14, 37], [10, 37]], SL);
    R(14, 36, 4, 3, O); R(15, 36, 3, 2, BRASS); P(16, 36, GOLD);
    R(8, 38, 11, 1, SD);
    poly([[25, 34], [35, 34], [36, 39], [26, 39]], O);
    poly([[26, 35], [34, 35], [35, 38], [27, 38]], SM);
    poly([[27, 35], [31, 35], [30, 37], [27, 37]], SL);
    R(31, 36, 4, 3, O); R(32, 36, 3, 2, BRASS); P(33, 36, GOLD);
    R(26, 38, 11, 1, SD);
    /* greaves and knees */
    R(11, 26, 8, 9, O); R(12, 27, 6, 8, SM); R(12, 27, 2, 6, SL); R(17, 29, 1, 5, SD);
    ell(15, 28, 4, 3, O); ell(15, 28, 3, 2, SL); P(15, 27, GOLD); P(17, 29, BRASS);
    R(25, 26, 8, 9, O); R(26, 27, 6, 8, SM); R(26, 27, 2, 6, SL); R(31, 29, 1, 5, SD);
    ell(29, 28, 4, 3, O); ell(29, 28, 3, 2, SL); P(29, 27, GOLD); P(31, 29, BRASS);
    /* fauld / armored skirt */
    poly([[10, 24], [34, 24], [37, 30], [7, 30]], O);
    poly([[11, 25], [33, 25], [35, 29], [9, 29]], SM);
    R(12, 25, 6, 4, SL); R(28, 25, 5, 4, SL); R(21, 25, 3, 4, SL);
    R(23, 26, 1, 3, SD); R(19, 26, 1, 3, SD);
    R(8, 29, 28, 2, O); R(9, 29, 26, 1, BRASS); P(11, 29, GOLD); P(22, 29, GOLD); P(33, 29, GOLD);
    /* red tabard hanging between the legs */
    poly([[19, 26], [25, 26], [25, 34], [22, 37], [19, 34]], O);
    poly([[20, 27], [24, 27], [24, 34], [22, 35], [20, 34]], REDD);
    R(21, 28, 2, 5, RED); R(21, 29, 1, 1, REDL); poly([[20, 33], [24, 33], [22, 36]], REDD); P(22, 31, GOLD);
    /* left gauntlet gripping the halberd */
    ell(8, 24, 4, 4, O); ell(8, 24, 3, 3, SL); R(6, 22, 3, 2, SH); P(8, 25, BRASS);
    /* torso */
    poly([[8, 13], [36, 13], [38, 21], [34, 26], [10, 26], [6, 21]], O);
    poly([[10, 15], [34, 15], [36, 21], [32, 24], [12, 24], [8, 21]], SM);
    poly([[12, 15], [32, 15], [33, 19], [11, 19]], SL);
    R(13, 15, 7, 1, SH); R(20, 15, 4, 1, SH); R(28, 16, 3, 1, SH);
    R(9, 21, 26, 2, SD); R(10, 23, 24, 1, SD);
    R(11, 16, 1, 5, SH); R(33, 16, 1, 5, SD);
    P(13, 20, BRASS); P(31, 20, BRASS); P(14, 23, BRASS); P(30, 23, BRASS);
    /* chest furnace / lightning core */
    ell(22, 20, 6, 6, O);
    ell(22, 20, 5, 5, BRD);
    ell(22, 20, 4, 4, CD);
    ell(22, 20, 3, 3, CB);
    ell(22, 20, 2, 2, CY);
    R(22, 19, 1, 2, W);
    R(21, 14, 3, 1, GOLD); R(21, 26, 3, 1, GOLDD); R(16, 19, 1, 3, BRASS); R(28, 19, 1, 3, BRASS);
    P(18, 16, GOLD); P(26, 16, GOLD); P(18, 25, GOLD); P(26, 25, GOLD);
    /* pauldrons */
    ell(7, 14, 7, 7, O);
    ell(7, 14, 6, 6, SM);
    ell(6, 12, 4, 3, SL);
    R(4, 10, 4, 2, SH);
    poly([[2, 10], [1, 3], [5, 9]], O); poly([[3, 9], [2, 5], [4, 8]], SL);
    R(2, 16, 10, 2, O); R(3, 16, 8, 1, BRASS); P(5, 16, GOLD); P(9, 16, GOLD);
    line(3, 12, 6, 18, SD);
    ell(37, 14, 7, 7, O);
    ell(37, 14, 6, 6, SM);
    ell(36, 12, 4, 3, SL);
    R(34, 10, 4, 2, SH);
    poly([[42, 10], [43, 3], [39, 9]], O); poly([[41, 9], [42, 5], [40, 8]], SL);
    R(32, 16, 10, 2, O); R(33, 16, 8, 1, BRASS); P(35, 16, GOLD); P(39, 16, GOLD);
    line(41, 12, 38, 18, SD);
    /* right arm behind shield */
    R(33, 19, 8, 9, O); R(34, 19, 6, 8, SD); R(34, 20, 2, 6, SM);
    /* helmet and horns */
    ell(22, 9, 6, 6, O);
    ell(22, 9, 5, 5, SM);
    ell(21, 8, 3, 3, SL);
    R(18, 9, 10, 2, O);
    R(20, 9, 6, 1, CY); R(21, 9, 4, 1, CL);
    R(19, 12, 8, 2, SD); P(20, 12, SL); P(26, 12, SL);
    P(18, 8, GOLD); P(27, 8, GOLD);
    /* left horn */
    tline(18, 6, 13, 4, O, 4); tline(13, 4, 8, 2, O, 4); tline(8, 2, 7, 1, O, 4);
    tline(18, 6, 13, 4, BONED, 2); tline(13, 4, 8, 2, BONE, 2); tline(8, 2, 7, 1, BONE, 2);
    P(11, 3, '#fff6e0'); P(14, 4, BONED);
    /* right horn */
    tline(27, 6, 32, 4, O, 4); tline(32, 4, 37, 2, O, 4); tline(37, 2, 39, 1, O, 4);
    tline(27, 6, 32, 4, BONED, 2); tline(32, 4, 37, 2, BONE, 2); tline(37, 2, 39, 1, BONE, 2);
    P(35, 3, '#fff6e0'); P(31, 4, BONED);
    /* gold crown crest on helm */
    R(21, 2, 3, 5, O); R(22, 2, 1, 4, BRASS); P(22, 2, GOLD); R(20, 5, 5, 1, GOLDD);
    /* tower shield */
    poly([[32, 17], [37, 15], [42, 18], [42, 33], [37, 38], [32, 35]], O);
    poly([[33, 18], [37, 17], [41, 19], [41, 32], [37, 36], [33, 34]], SM);
    poly([[35, 20], [37, 19], [40, 21], [40, 31], [37, 34], [35, 32]], SL);
    line(34, 20, 34, 33, BRASS); line(40, 19, 40, 32, GOLDD);
    R(34, 18, 5, 1, BRASS); P(37, 16, GOLD); P(36, 36, GOLD);
    /* shield lightning crest */
    poly([[38, 21], [40, 26], [38, 26], [39, 31], [35, 25], [37, 25]], O);
    poly([[37, 22], [39, 26], [37, 26], [38, 29], [36, 25], [38, 25]], CY);
    R(37, 23, 1, 2, CL); P(37, 27, W);
    R(35, 22, 1, 4, HI); P(36, 32, BRASS);
  }

  /* 13 — Tidekeeper: crowned sea sovereign with wave mantle and trident. */
  function paintTidekeeper(q) {
    var R = q.R, ell = q.ell, poly = q.poly, tline = q.tline, P = q.P, line = q.line;
    var O = '#0c1830', ND = '#0e2a4e', D = '#17427e', B = '#2e86d8', C = '#5ac8f0', L = '#b8f0ff', W = '#f0fbff';
    var TD = '#125e68', TM = '#23a6a0', TL = '#7ef0e0';
    var BRD = '#6a4c20', BRASS = '#c89a4a', GOLD = '#ffd35a', GOLDD = '#9a7228';
    var CORAL = '#ff8064', CORALD = '#a02a34', PINK = '#ff9ad0', SHELL = '#f0d8a8';
    /* wave mantle: big foam-crested swells behind the shoulders */
    poly([[15, 15], [9, 11], [4, 12], [0, 17], [0, 23], [2, 28], [7, 27], [11, 23], [13, 19]], O);
    poly([[14, 16], [9, 13], [5, 14], [2, 18], [2, 22], [4, 25], [7, 24], [10, 21], [12, 18]], ND);
    poly([[13, 17], [9, 15], [6, 16], [4, 19], [5, 22], [8, 20], [10, 19]], D);
    R(4, 13, 4, 1, C); R(2, 15, 3, 1, L); R(2, 19, 2, 2, B); R(5, 25, 3, 1, TM);
    R(8, 12, 3, 1, B); P(3, 14, W); P(9, 17, C);
    poly([[29, 15], [35, 11], [40, 12], [43, 17], [43, 23], [41, 28], [36, 27], [32, 23], [30, 19]], O);
    poly([[30, 16], [35, 13], [39, 14], [41, 18], [41, 22], [39, 25], [36, 24], [33, 21], [31, 18]], ND);
    poly([[31, 17], [35, 15], [38, 16], [39, 19], [38, 22], [35, 20], [33, 19]], D);
    R(36, 12, 4, 1, C); R(39, 14, 3, 1, L); R(39, 19, 2, 2, B); R(34, 25, 3, 1, TM);
    R(33, 12, 3, 1, B); P(40, 13, W); P(34, 17, C);
    /* barnacles on the mantle */
    ell(9, 20, 2, 2, O); ell(9, 20, 1, 1, SHELL);
    ell(34, 18, 2, 2, O); ell(34, 18, 1, 1, CORAL);
    /* coiling tentacle base */
    ell(22, 35, 19, 6, O);
    ell(22, 35, 18, 5, TD);
    ell(22, 36, 16, 4, TM);
    ell(22, 37, 13, 3, D);
    R(7, 32, 8, 2, O); R(8, 32, 6, 1, C); R(30, 32, 7, 2, O); R(31, 32, 5, 1, C);
    R(12, 38, 8, 1, TD); R(24, 38, 8, 1, TD);
    R(14, 34, 4, 1, L); R(27, 35, 5, 1, L); R(19, 37, 3, 1, C);
    /* curling side waves / tentacles */
    tline(9, 34, 5, 29, O, 5); tline(5, 29, 3, 25, O, 5); tline(3, 25, 5, 21, O, 5);
    tline(9, 34, 5, 29, TM, 3); tline(5, 29, 3, 25, TM, 3); tline(3, 25, 5, 21, C, 3);
    ell(6, 20, 3, 2, O); ell(6, 20, 2, 1, C); P(5, 19, W);
    R(4, 27, 1, 2, L); R(5, 31, 1, 2, B); P(6, 24, SHELL);
    tline(35, 34, 39, 29, O, 5); tline(39, 29, 41, 25, O, 5); tline(41, 25, 39, 21, O, 5);
    tline(35, 34, 39, 29, TM, 3); tline(39, 29, 41, 25, TM, 3); tline(41, 25, 39, 21, C, 3);
    ell(38, 20, 3, 2, O); ell(38, 20, 2, 1, C); P(39, 19, W);
    R(40, 27, 1, 2, L); R(39, 31, 1, 2, B); P(38, 24, SHELL);
    /* torso */
    ell(22, 28, 9, 6, O);
    ell(22, 28, 8, 5, TD);
    ell(22, 27, 6, 4, TM);
    R(18, 29, 8, 2, D); R(19, 30, 3, 1, C);
    ell(22, 22, 11, 9, O);
    ell(22, 22, 10, 8, ND);
    ell(22, 20, 8, 6, D);
    ell(21, 18, 5, 3, B);
    R(18, 17, 4, 1, C);
    /* gold collar and pectoral trim */
    R(14, 16, 16, 3, O); R(15, 16, 14, 2, BRD); R(16, 16, 12, 1, BRASS);
    P(17, 16, GOLD); P(22, 16, GOLD); P(27, 16, GOLD);
    R(13, 24, 18, 2, O); R(15, 24, 14, 1, BRD); P(16, 24, BRASS); P(28, 24, BRASS);
    /* tide core */
    ell(22, 22, 6, 6, O);
    ell(22, 22, 5, 5, BRD);
    ell(22, 22, 4, 4, BRASS);
    ell(22, 22, 3, 3, D);
    ell(22, 22, 2, 2, C);
    ell(22, 22, 1, 1, L);
    P(22, 22, W);
    P(18, 20, GOLD); P(26, 20, GOLD); P(22, 17, GOLD); P(22, 27, GOLD);
    /* left arm reaching to the trident */
    tline(15, 19, 10, 22, O, 6); tline(10, 22, 9, 23, O, 6);
    tline(15, 19, 10, 22, D, 4); tline(10, 22, 9, 23, B, 4);
    R(8, 21, 4, 2, BRASS); R(9, 21, 2, 1, GOLD);
    ell(8, 24, 3, 3, O); ell(8, 24, 2, 2, TL); P(8, 23, W);
    /* trident */
    tline(6, 10, 6, 39, O, 4); tline(6, 10, 6, 39, BRD, 2); P(6, 13, BRASS); P(6, 20, BRASS); P(6, 29, BRASS); P(6, 35, BRASS);
    /* trident head */
    poly([[5, 0], [8, 0], [8, 6], [5, 6]], O);
    poly([[6, 1], [7, 1], [7, 6], [6, 6]], BRASS);
    tline(4, 9, 1, 6, O, 3); tline(1, 6, 1, 2, O, 3);
    tline(4, 9, 1, 6, BRASS, 1); tline(1, 6, 1, 2, BRASS, 1);
    tline(9, 9, 12, 6, O, 3); tline(12, 6, 12, 2, O, 3);
    tline(9, 9, 12, 6, BRASS, 1); tline(12, 6, 12, 2, BRASS, 1);
    R(1, 2, 1, 2, GOLD); R(12, 2, 1, 2, GOLD);
    R(3, 9, 9, 3, O); R(4, 9, 7, 2, BRD); R(5, 9, 5, 1, BRASS);
    poly([[6, 6], [8, 8], [6, 11], [4, 8]], O);
    poly([[6, 7], [7, 8], [6, 10], [5, 8]], TL);
    P(6, 8, W);
    /* head */
    ell(23, 10, 6, 6, O);
    ell(23, 10, 5, 5, D);
    ell(23, 9, 4, 3, B);
    R(21, 8, 3, 1, C);
    /* eyes: bright lamp-like pair */
    R(20, 10, 3, 2, O); R(21, 10, 2, 2, TL); P(21, 10, W);
    R(26, 10, 3, 2, O); R(27, 10, 2, 2, TL); P(27, 10, W);
    R(23, 13, 4, 1, O); P(24, 13, C); P(26, 13, C);
    /* flowing water beard */
    tline(20, 13, 19, 19, O, 3); tline(19, 19, 20, 22, O, 3);
    tline(20, 13, 19, 19, TM, 1); tline(19, 19, 20, 22, C, 1);
    tline(26, 14, 26, 20, O, 3); tline(26, 20, 25, 23, O, 3);
    tline(26, 14, 26, 20, TM, 1); tline(26, 20, 25, 23, C, 1);
    tline(29, 13, 31, 18, O, 3); tline(29, 13, 31, 18, TM, 1); P(31, 17, L);
    /* crown: gold band with coral prongs and aqua gems */
    R(17, 6, 13, 3, O); R(18, 6, 11, 2, BRD); R(19, 6, 9, 1, BRASS);
    poly([[21, 1], [25, 1], [26, 5], [20, 5]], O);
    poly([[22, 2], [24, 2], [25, 5], [21, 5]], BRASS);
    R(23, 2, 1, 3, GOLD);
    poly([[17, 5], [16, 2], [19, 4], [20, 6], [18, 6]], O); poly([[17, 5], [17, 3], [19, 5]], GOLD);
    poly([[27, 6], [28, 4], [31, 2], [30, 5], [29, 6]], O); poly([[28, 5], [29, 3], [30, 4], [29, 5]], GOLD);
    R(18, 5, 2, 1, CORAL); P(18, 4, PINK); R(27, 5, 2, 1, CORAL); P(29, 4, PINK);
    P(20, 6, TL); P(26, 6, TL); P(23, 4, C); P(23, 5, L);
    /* forehead gem */
    poly([[23, 7], [25, 9], [23, 11], [21, 9]], O);
    poly([[23, 8], [24, 9], [23, 10], [22, 9]], C); P(23, 8, W);
    /* right arm lifted with orb of tide */
    tline(29, 19, 34, 21, O, 6); tline(34, 21, 38, 22, O, 6);
    tline(29, 19, 34, 21, D, 4); tline(34, 21, 38, 22, B, 4);
    R(32, 19, 3, 2, BRASS); P(33, 19, GOLD);
    ell(39, 22, 3, 3, O); ell(39, 22, 2, 2, TL); P(39, 21, W);
    /* tide orb above the palm */
    ell(39, 16, 3, 3, O); ell(39, 16, 2, 2, C); P(38, 15, W); P(39, 17, L);
    R(37, 13, 1, 1, L); R(41, 14, 1, 1, C);
    /* shells on the belt */
    ell(15, 26, 2, 2, O); ell(15, 26, 1, 1, CORAL);
    ell(29, 26, 2, 2, O); ell(29, 26, 1, 1, SHELL);
  }

  /* ------------------------------------------------------------------ *
   *  Animated accents in grid coordinates (x 0..43, y 0..39)
   * ------------------------------------------------------------------ */
  function wave(t, speed, phase) { return Math.sin(t * speed + phase); }

  var ACCENTS = {
    blue: {
      front: function (A, t) {
        /* bubbles rising from the crest and mouth */
        var b1 = (t * 6) % 10;
        A(10, 19 - b1, 2, 2, '#5ac8f0'); A(10, 18 - b1, 1, 1, '#f0fbff');
        var b2 = (t * 4 + 4) % 12;
        A(36, 23 - b2, 2, 2, '#b8f0ff'); A(37, 22 - b2, 1, 1, '#ffffff');
        var b3 = (t * 5 + 7) % 9;
        A(5, 28 - b3, 1, 1, '#b8f0ff');
        if (Math.floor(t * 2) % 2 === 0) A(13, 23, 3, 1, '#ffffff');
      }
    },
    thorn: {
      front: function (A, t) {
        /* poison bubbles over the bulb and twitching thorns */
        var p1 = (t * 7) % 8;
        A(4, 5 - p1, 2, 2, '#c79cff'); A(4, 4 - p1, 1, 1, '#f0dcff');
        var p2 = (t * 5 + 3) % 9;
        A(9, 4 - p2, 1, 1, '#8f58e3');
        if (Math.floor(t * 3) % 2 === 0) A(12, 11, 1, 1, '#fff6e0');
        if (Math.floor(t * 2.5 + 1) % 2 === 0) A(18, 8, 1, 1, '#fff6e0');
        if (Math.floor(t * 2.5 + 0.5) % 3 === 0) A(25, 9, 2, 1, '#fff6e0');
        if (Math.floor(t * 4) % 3 === 0) A(35, 22, 1, 1, '#ffe15c');
      }
    },
    bear: {
      front: function (A, t) {
        /* drifting leaf motes and breathing glint on the moss */
        var l1 = (t * 4) % 14;
        A(9 - Math.round(Math.sin(t * 3) * 2), 12 - l1 + 4, 2, 1, '#7bd66e');
        A(17, 8 + Math.round(Math.sin(t * 2) * 1), 2, 1, '#3fae5a');
        var l2 = (t * 3 + 6) % 16;
        A(39 + Math.round(Math.sin(t * 2.4) * 1), 9 + l2, 1, 2, '#c0f590');
        if (Math.floor(t * 2) % 2 === 0) A(12, 14, 2, 1, '#c0f590');
        if (Math.floor(t * 1.5 + 0.4) % 2 === 0) A(35, 22, 1, 1, '#fff6e0');
        A(21, 13 + (Math.floor(t * 2) % 2), 1, 1, '#c0f590');
      }
    },
    crab: {
      front: function (A, t) {
        /* bubbles rising by the big pincer */
        var b1 = (t * 6) % 10;
        A(39, 11 - b1 + 0, 2, 2, '#7ef0e0'); A(39, 10 - b1, 1, 1, '#dcfff8');
        var b2 = (t * 4 + 5) % 12;
        A(35, 15 - b2, 2, 2, '#5ac8f0'); A(35, 14 - b2, 1, 1, '#dcfff8');
        var b3 = (t * 5 + 2) % 8;
        A(31, 18 - b3, 1, 1, '#b8f0ff');
        /* eye glints */
        if (Math.floor(t * 2.2) % 2 === 0) { A(29, 10, 1, 1, '#ffffff'); A(35, 10, 1, 1, '#ffffff'); }
        if (Math.floor(t * 3) % 3 === 0) A(13, 21, 1, 1, '#dcfff8');
      }
    },
    spirit: {
      front: function (A, t) {
        /* orbiting droplets and foam shimmer */
        var a = t * 2.2;
        var x1 = 22 + Math.round(Math.cos(a) * 14);
        var y1 = 20 + Math.round(Math.sin(a) * 8);
        A(x1, y1, 2, 2, '#b8f0ff'); A(x1, y1 - 1, 1, 1, '#ffffff');
        var x2 = 22 + Math.round(Math.cos(a + 2.4) * 12);
        var y2 = 18 + Math.round(Math.sin(a + 2.4) * 9);
        A(x2, y2, 2, 2, '#5ac8f0'); A(x2 + 1, y2 + 1, 1, 1, '#b8f0ff');
        var x3 = 22 + Math.round(Math.cos(a + 4.3) * 15);
        var y3 = 22 + Math.round(Math.sin(a + 4.3) * 7);
        A(x3, y3, 1, 2, '#7ef0e0');
        if (Math.floor(t * 3) % 2 === 0) { A(21, 5, 1, 2, '#ffffff'); A(30, 8, 1, 1, '#ffffff'); }
        if (Math.floor(t * 2 + 0.5) % 2 === 0) A(14, 19, 2, 1, '#b8f0ff');
        var r = (t * 5) % 9;
        A(6, 29 - r, 1, 1, '#7ef0e0');
      }
    },
    scout: {
      front: function (A, t) {
        /* blinking antenna, thruster flame and eye glow */
        var blink = Math.floor(t * 4) % 2 === 0;
        A(13, 1, 3, 3, '#5a1c26'); A(14, 2, 2, 2, blink ? '#ff5a4a' : '#7a2a2e'); if (blink) A(14, 2, 1, 1, '#fff6e0');
        var f = Math.floor(t * 12) % 3;
        var len = 4 + (f === 0 ? 1 : 0);
        A(20, 34, 4, 2, '#1c5c9c'); A(21, 34, 2, len, '#5ac8f0'); A(21, 34, 1, Math.max(1, len - 1), '#fff6e0');
        A(20, 36 + (f === 2 ? 1 : 0), 1, 2, '#ffc050'); A(23, 36, 1, 2, '#ffc050');
        /* sensor glow trail */
        var g = Math.floor(t * 6) % 4;
        A(28 + g, 12, 1, 1, '#fff6e0');
        if (Math.floor(t * 5) % 2 === 0) A(41, 14, 1, 1, '#ff8064');
        if (Math.floor(t * 3) % 2 === 0) A(17, 9, 1, 1, '#ffc050');
      }
    },
    sentry: {
      front: function (A, t) {
        /* visor pulse, spear glint, shield crest glimmer */
        var pulse = Math.floor(t * 3) % 2 === 0;
        A(20, 10, 5, 1, pulse ? '#ff8064' : '#ffd35a');
        if (pulse) A(21, 10, 2, 1, '#fff6e0');
        A(17, 9, 1, 1, '#5a1c26'); A(26, 9, 1, 1, '#5a1c26');
        if (Math.floor(t * 2.2) % 3 === 0) { A(6, 3, 1, 4, '#ffffff'); A(5, 8, 1, 1, '#ffffff'); }
        if (Math.floor(t * 2.6 + 1) % 3 === 0) { A(36, 24, 1, 2, '#ffffff'); A(37, 25, 2, 1, '#dcfff8'); }
        if (Math.floor(t * 4) % 3 === 0) { A(36, 20, 1, 1, '#b8f0ff'); A(38, 29, 1, 1, '#b8f0ff'); }
        A(22, 29, 1, 1, Math.floor(t * 2) % 2 ? '#ffd35a' : '#e8963a');
      }
    },
    wisp: {
      front: function (A, t) {
        /* orbiting sparks around the flame */
        for (var i = 0; i < 3; i++) {
          var a = t * 2.4 + i * 2.094;
          var x = 22 + Math.round(Math.cos(a) * 15);
          var y = 20 + Math.round(Math.sin(a) * 11);
          var col = i === 0 ? '#ffe15c' : (i === 1 ? '#7ef0e0' : '#ff9ad0');
          A(x, y, 2, 2, col); A(x, y, 1, 1, '#ffffff');
        }
        var pulse = Math.floor(t * 4) % 2 === 0;
        A(23, 22, 2, 3, pulse ? '#fff6e0' : '#f0dcff');
        A(24, 26, 2, 2, pulse ? '#7ef0e0' : '#ff9ad0');
        if (Math.floor(t * 3) % 2 === 0) { A(22, 21, 1, 1, '#ffffff'); A(29, 22, 1, 1, '#ffffff'); }
        if (Math.floor(t * 2) % 3 === 0) A(25, 15, 1, 2, '#ffffff');
        var e = (t * 6) % 10;
        A(17 + Math.round(Math.sin(t * 3) * 2), 34 - e, 1, 2, '#c79cff');
      }
    },
    drone: {
      front: function (A, t) {
        /* spinning rotor blur, thruster glow, welding sparks */
        var spin = Math.floor(t * 16) % 2 === 0;
        if (spin) { A(10, 2, 9, 1, '#c0cfe4'); A(26, 2, 9, 1, '#c0cfe4'); A(12, 1, 5, 1, '#7b8ca8'); A(27, 1, 5, 1, '#7b8ca8'); }
        else { A(14, 3, 5, 1, '#7b8ca8'); A(25, 3, 5, 1, '#7b8ca8'); A(9, 3, 3, 1, '#ffffff'); A(32, 3, 3, 1, '#ffffff'); }
        var f = Math.floor(t * 10) % 3;
        var len = 3 + f;
        A(20, 34, 4, 1, '#125e68'); A(21, 34, 2, len, '#5ac8f0'); A(21, 34, 1, Math.max(1, len - 1), '#dcfff8');
        if (f === 1) A(20, 34 + len, 1, 2, '#ffc050');
        /* welding sparks at the torch tip */
        var k = Math.floor(t * 14) % 4;
        if (k === 0) { A(40, 28, 2, 2, '#fff6e0'); A(42, 26, 1, 1, '#ffc050'); A(38, 31, 1, 1, '#ff8064'); }
        else if (k === 1) { A(41, 27, 1, 3, '#b8f0ff'); A(39, 30, 1, 1, '#fff6e0'); }
        else if (k === 2) { A(40, 29, 3, 1, '#ffc050'); A(42, 32, 1, 1, '#ff8064'); }
        else { A(41, 28, 1, 2, '#fff6e0'); A(38, 27, 1, 1, '#5ac8f0'); }
        if (Math.floor(t * 2.5) % 2 === 0) A(30, 18, 1, 1, '#ffffff');
        A(30, 25, 1, 1, Math.floor(t * 3) % 2 ? '#ffd35a' : '#ffc050');
      }
    },
    crystal: {
      front: function (A, t) {
        /* shard glints and pulsing core */
        var g = Math.floor(t * 2.2) % 5;
        var glints = [[24, 4], [13, 11], [32, 9], [39, 22], [8, 35]];
        for (var i = 0; i < glints.length; i++) {
          if ((g + i) % 5 === 0) {
            var gx = glints[i][0], gy = glints[i][1];
            A(gx, gy, 1, 3, '#ffffff'); A(gx - 1, gy + 1, 3, 1, '#ffffff');
          } else if ((g + i) % 5 === 1) {
            A(glints[i][0], glints[i][1] + 1, 1, 1, '#dcfff8');
          }
        }
        var pulse = Math.floor(t * 3) % 2 === 0;
        A(19, 31, 2, 2, pulse ? '#ffffff' : '#dcfff8');
        A(18, 32, 4, 1, pulse ? '#b8f0ff' : '#7ef0e0');
        A(20, 30, 1, 4, pulse ? '#7ef0e0' : '#b8f0ff');
        if (Math.floor(t * 2.6) % 3 === 0) { A(26, 34, 1, 1, '#ffffff'); A(32, 30, 1, 1, '#ffffff'); }
        var m = (t * 5) % 12;
        A(4 + Math.round(Math.sin(t * 2) * 2), 30 - m, 1, 1, '#b8f0ff');
      }
    },
    construct: {
      front: function (A, t) {
        /* crackling lightning core and rune pulses */
        var ph = t * 7;
        var pulse = Math.floor(t * 5) % 2 === 0;
        A(22, 20, 1, 2, '#ffffff');
        A(20, 21, 1, 1, pulse ? '#ffffff' : '#b8f0ff');
        A(23, 19, 1, 1, '#b8f0ff');
        /* branching arcs around the core */
        var a1 = Math.floor((Math.sin(ph) * 0.5 + 0.5) * 3);
        var shots = [
          [[17, 17], [16, 16]], [[27, 17], [28, 16]], [[17, 25], [16, 26]], [[27, 25], [28, 26]],
          [[22, 14], [22, 13]], [[22, 28], [22, 29]]
        ];
        for (var i = 0; i < shots.length; i++) {
          if ((i + Math.floor(t * 8)) % 3 === 0) {
            A(shots[i][0][0], shots[i][0][1], 1, 1, '#b8f0ff');
            A(shots[i][1][0], shots[i][1][1], 1, 1, (i % 2 === 0) ? '#ffe15c' : '#5ac8f0');
          }
        }
        if (a1 === 0) { A(14, 14, 1, 1, '#ffe15c'); A(30, 26, 1, 1, '#ffe15c'); }
        if (Math.floor(t * 3) % 2 === 0) { A(20, 11, 3, 1, '#ffffff'); A(24, 11, 2, 1, '#7ef0e0'); }
        if (Math.floor(t * 4) % 2 === 0) { A(15, 28, 2, 1, '#b8f0ff'); A(28, 28, 2, 1, '#ffe15c'); }
        A(5, 9, 1, 1, Math.floor(t * 2.5) % 2 ? '#c0f590' : '#3fae5a');
      }
    },
    warden: {
      front: function (A, t) {
        /* furnace core sparks, visor flare, shield lightning */
        var pulse = Math.floor(t * 5) % 2 === 0;
        A(22, 19, 1, 2, '#ffffff');
        A(21, 20, 2, 1, pulse ? '#dcfff8' : '#5ac8f0');
        A(20, 19, 1, 1, '#5ac8f0'); A(24, 21, 1, 1, '#2e86d8');
        /* arcs jumping from the core */
        var seq = Math.floor(t * 9);
        var arcs = [
          [[17, 17], [15, 16], [13, 17]], [[27, 17], [29, 16], [31, 17]],
          [[17, 24], [15, 25], [13, 24]], [[27, 24], [29, 25], [31, 24]],
          [[19, 15], [18, 13]], [[25, 15], [26, 13]]
        ];
        for (var i = 0; i < arcs.length; i++) {
          if ((i + seq) % 4 === 0) {
            for (var j = 0; j < arcs[i].length; j++) {
              A(arcs[i][j][0], arcs[i][j][1], 1, 1, j === arcs[i].length - 1 ? '#ffe15c' : '#b8f0ff');
            }
          }
        }
        /* visor flare */
        A(20, 9, 5, 1, pulse ? '#dcfff8' : '#5ac8f0');
        if (pulse) A(21, 9, 2, 1, '#ffffff');
        /* shield bolt flicker */
        if (Math.floor(t * 6) % 3 === 0) { A(36, 24, 2, 1, '#ffffff'); A(38, 28, 1, 2, '#b8f0ff'); }
        else if (Math.floor(t * 6) % 3 === 1) { A(37, 23, 1, 2, '#b8f0ff'); A(36, 29, 1, 1, '#ffe15c'); }
        /* halberd rune and horn glints */
        var rune = Math.floor(t * 3) % 2 === 0;
        A(6, 8, 2, 2, rune ? '#7ef0e0' : '#b8f0ff'); A(7, 9, 1, 1, '#ffffff');
        if (Math.floor(t * 2.4) % 3 === 0) { A(8, 2, 1, 2, '#ffffff'); A(37, 2, 1, 2, '#ffffff'); }
        if (Math.floor(t * 2) % 2 === 0) A(22, 3, 1, 2, '#fff8b0');
        /* rising embers */
        var e = (t * 6) % 12;
        A(11 + Math.round(Math.sin(t * 3) * 2), 12 - e + 6, 1, 1, '#ffc050');
        A(33, 10 - ((e + 6) % 12) + 4, 1, 1, '#7ef0e0');
      }
    },
    tidekeeper: {
      front: function (A, t) {
        /* swirling tide core, orb pulse and drifting bubbles */
        var p = Math.floor(t * 3) % 4;
        var core = ['#ffffff', '#dcfff8', '#7ef0e0', '#b8f0ff'];
        A(22, 22, 1, 1, '#ffffff');
        A(21 + (p === 1 ? 1 : 0), 21, 1, 2, core[p]);
        A(23, 22 + (p === 2 ? 1 : 0), 1, 1, core[(p + 2) % 4]);
        A(20, 23, 1, 1, core[(p + 1) % 4]);
        A(24, 20, 1, 1, core[(p + 3) % 4]);
        /* orbiting droplets around the orb */
        for (var i = 0; i < 3; i++) {
          var a = t * 2.1 + i * 2.094;
          var ox = 39 + Math.round(Math.cos(a) * 5);
          var oy = 16 + Math.round(Math.sin(a) * 4);
          A(ox, oy, 1, 1, i === 0 ? '#ffffff' : (i === 1 ? '#7ef0e0' : '#5ac8f0'));
        }
        if (Math.floor(t * 3) % 2 === 0) { A(38, 15, 2, 2, '#ffffff'); A(37, 13, 1, 1, '#dcfff8'); }
        /* crown gem and trident gem flashes */
        var glint = Math.floor(t * 2.4) % 5;
        if (glint === 0) { A(23, 3, 1, 3, '#ffffff'); A(22, 4, 3, 1, '#ffffff'); }
        if (glint === 2) { A(6, 7, 1, 3, '#ffffff'); A(5, 8, 3, 1, '#ffffff'); }
        if (glint === 4) { A(39, 21, 1, 1, '#ffffff'); A(23, 8, 1, 1, '#ffffff'); }
        /* mantle foam shimmer */
        A(2 + (Math.floor(t * 3) % 5), 19, 2, 1, '#b8f0ff');
        A(36 + (Math.floor(t * 2.6 + 1) % 5), 20, 2, 1, '#b8f0ff');
        if (Math.floor(t * 2) % 2 === 0) { A(21, 10, 2, 1, '#ffffff'); A(27, 10, 2, 1, '#ffffff'); }
        /* rising tide bubbles */
        var b1 = (t * 5) % 10;
        A(4, 33 - b1, 2, 2, '#7ef0e0'); A(4, 32 - b1, 1, 1, '#ffffff');
        var b2 = (t * 4 + 5) % 11;
        A(40, 34 - b2, 2, 2, '#5ac8f0'); A(40, 33 - b2, 1, 1, '#ffffff');
        var b3 = (t * 6 + 3) % 9;
        A(15, 35 - b3, 1, 1, '#dcfff8');
        var b4 = (t * 4 + 8) % 10;
        A(29, 35 - b4, 1, 1, '#b8f0ff');
      }
    }
  };

  /* ------------------------------------------------------------------ *
   *  Sprite registry
   * ------------------------------------------------------------------ */
  var DEFS = [
    ['blue', paintBlue, false, 0.0],
    ['thorn', paintThorn, false, 0.7],
    ['bear', paintBear, false, 1.5],
    ['crab', paintCrab, false, 2.3],
    ['spirit', paintSpirit, true, 0.4],
    ['scout', paintScout, true, 1.1],
    ['sentry', paintSentry, false, 1.9],
    ['wisp', paintWisp, true, 0.9],
    ['drone', paintDrone, true, 2.0],
    ['crystal', paintCrystal, false, 2.8],
    ['construct', paintConstruct, false, 0.3],
    ['warden', paintWarden, false, 1.2],
    ['tidekeeper', paintTidekeeper, false, 0.6]
  ];

  var SPRITES = {};
  (function build() {
    for (var i = 0; i < DEFS.length; i++) {
      var id = DEFS[i][0];
      var sp = paintSprite(DEFS[i][1]);
      sp.float = DEFS[i][2];
      sp.phase = DEFS[i][3];
      sp.lunge = Math.min(3, 43 - sp.maxX);
      if (sp.lunge < 1) sp.lunge = 1;
      sp.kick = Math.min(2, sp.minX);
      if (sp.kick < 0) sp.kick = 0;
      SPRITES[id] = sp;
    }
  })();

  var ALIASES = { slime: 'green_slime', rat: 'wild_rat', bat: 'night_bat' };

  /* ------------------------------------------------------------------ *
   *  Runtime drawing
   * ------------------------------------------------------------------ */
  function plot(g, cx, fy, dx, dy, w, h, color) {
    var x0 = Math.round(cx + dx), y0 = Math.round(fy + dy);
    var w0 = Math.round(w), h0 = Math.round(h);
    if (w0 <= 0 || h0 <= 0) return;
    var x1 = x0 + w0, y1 = y0 + h0;
    var xa = cx - 22, xb = cx + 22, ya = fy - 40, yb = fy;
    if (x0 < xa) x0 = xa;
    if (y0 < ya) y0 = ya;
    if (x1 > xb) x1 = xb;
    if (y1 > yb) y1 = yb;
    if (x1 <= x0 || y1 <= y0) return;
    g.fillStyle = color;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
  }

  function drawBase(g, sp, cx, fy, offX, offY, mode) {
    var runs = sp.runs;
    var x0 = cx - 22 + offX;
    var y0 = fy - 40 + offY;
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i];
      var color = mode === 'hit' ? hitColor(r.color) : r.color;
      plot(g, cx, fy, x0 - cx + r.x, y0 - fy + r.y, r.w, 1, color);
    }
  }

  function drawDown(g, sp, cx, fy) {
    var runs = sp.runs;
    var facX = 1.06;
    var facY = 0.44;
    for (var i = 0; i < runs.length; i++) {
      var r = runs[i];
      var fromBottom = 39 - r.y;
      var ty = fy - 2 - Math.round(fromBottom * facY);
      var center = (r.x + r.w / 2) - 22;
      var tw = Math.max(1, Math.round(r.w * facX));
      var tx = cx + Math.round(center * facX - tw / 2);
      plot(g, cx, fy, tx - cx, ty - fy, tw, 1, downColor(r.color));
    }
  }

  function drawDownMotes(g, cx, fy, t, offX, offY) {
    var k = Math.floor((Number(t) || 0) * 7);
    var motes = [
      [-16, -14, '#8ea6c8'], [14, -11, '#e8dcc0'], [-10, -23, '#6f88ad'], [9, -21, '#fff6e0'],
      [-18, -5, '#4a5878'], [17, -4, '#8ea6c8'], [0, -28, '#c0cfe4']
    ];
    for (var i = 0; i < motes.length; i++) {
      if ((k + i * 2) % 3 === 0) continue;
      var m = motes[i];
      plot(g, cx, fy, m[0] + offX, m[1] + offY - ((k + i) % 3), 2, 1, m[2]);
    }
  }

  function drawFallbackSlime(g, cx, fy, pose) {
    /* only used if Sanctuary failed to load */
    var O = '#143a2c', B = '#3fae5a', L = '#6bd66d', HI = '#b8f58a';
    var hit = pose === 'hit', down = pose === 'down';
    if (hit) { O = '#355044'; B = '#c8f0b8'; L = '#e6ffd8'; HI = '#ffffff'; }
    if (down) { O = '#173b2e'; B = '#3a8f56'; L = '#57a86b'; HI = '#7cc48a'; }
    var rows = down ? [6, 10, 13, 15, 16] : [2, 4, 6, 8, 10, 12, 14, 16, 16, 16, 16, 16, 15, 14, 13];
    var top = down ? -6 : -16;
    for (var i = 0; i < rows.length; i++) {
      var half = rows[i], dy = top + i;
      plot(g, cx, fy, -half - 1, dy, half * 2 + 3, 1, O);
      plot(g, cx, fy, -half, dy, half * 2 + 1, 1, B);
      plot(g, cx, fy, -half, dy, Math.max(1, Math.round(half * 0.7)), 1, L);
      if (i < 5) plot(g, cx, fy, -half + 1, dy, Math.max(1, Math.round(half * 0.3)), 1, HI);
    }
    if (!down) {
      plot(g, cx, fy, -4, top + 7, 3, 3, '#10241f');
      plot(g, cx, fy, 4, top + 7, 3, 3, '#10241f');
      plot(g, cx, fy, -3, top + 7, 1, 1, '#ffffff');
      plot(g, cx, fy, 5, top + 7, 1, 1, '#ffffff');
    }
  }

  function drawFoe(g, id, x, y, pose, t) {
    if (!g || typeof g.fillRect !== 'function') return;
    if (!id) return;
    id = String(id);

    /* delegated classic enemies */
    if (ALIASES[id]) {
      var sid = ALIASES[id];
      var p0 = (pose === 'attack' || pose === 'hit' || pose === 'down') ? pose : 'idle';
      var ax = Number(x), ay = Number(y);
      if (!isFinite(ax)) ax = 0;
      if (!isFinite(ay)) ay = 0;
      ax = Math.round(ax); ay = Math.round(ay);
      if (root.Sanctuary && typeof root.Sanctuary.actor === 'function') {
        root.Sanctuary.actor(g, sid, ax, ay, p0);
        return;
      }
      /* graceful stand-in only if the page loaded without Sanctuary */
      if (id === 'slime') {
        drawFallbackSlime(g, ax, ay, p0);
      } else {
        var col = id === 'rat' ? '#6b5a52' : '#5a3c9c';
        var dark = id === 'rat' ? '#241a1d' : '#1a1028';
        plot(g, ax, ay, -8, -14, 16, 12, dark);
        plot(g, ax, ay, -6, -12, 12, 8, col);
        plot(g, ax, ay, -3, -10, 3, 2, '#ff5a4a');
        plot(g, ax, ay, 3, -10, 3, 2, '#ff5a4a');
      }
      return;
    }

    var sp = SPRITES[id];
    if (!sp) return;

    x = Number(x); y = Number(y);
    if (!isFinite(x)) x = 0;
    if (!isFinite(y)) y = 0;
    var cx = Math.round(x), fy = Math.round(y);
    t = Number(t);
    if (!isFinite(t)) t = 0;
    if (t < 0) t = 0;
    var p = (pose === 'attack' || pose === 'hit' || pose === 'down') ? pose : 'idle';

    if (p === 'down') {
      drawDown(g, sp, cx, fy);
      drawDownMotes(g, cx, fy, t, 0, 0);
      return;
    }

    var ph = sp.phase;
    var bob = sp.float ? Math.round(Math.sin(t * 2.5 + ph) * 1.4) : 0;
    var offX = 0, offY = 0;
    if (p === 'idle') {
      offY = bob;
    } else if (p === 'attack') {
      offX = sp.lunge;
      offY = sp.float ? bob : -1;
    } else if (p === 'hit') {
      var jig = Math.round(Math.sin(t * 46 + ph) * 1.2);
      offX = -sp.kick + (jig > 0 ? 1 : jig < 0 ? -1 : 0);
      if (offX > 0) offX = 0;
      offY = sp.float ? bob : 0;
    }

    function R(dx, dy, w, h, c) { plot(g, cx, fy, dx + offX, dy + offY, w, h, c); }
    function A(gx, gy, w, h, c) { R(gx - 22, gy - 40, w, h, c); }

    var acc = ACCENTS[id];

    if (p === 'hit') {
      drawBase(g, sp, cx, fy, offX, offY, 'hit');
      /* impact sparks at the front of the target */
      var frontX = sp.maxX - 22 + offX - 1;
      if (frontX > 20) frontX = 20;
      var sparkY = sp.minY - 40 + Math.round((sp.maxY - sp.minY) * 0.35) + offY;
      var fr = Math.floor(t * 24 + ph) % 4;
      if (fr === 0) {
        R(frontX, sparkY, 2, 2, '#fff6e0'); R(frontX - 2, sparkY - 3, 1, 2, '#ffe15c'); R(frontX + 1, sparkY + 2, 1, 2, '#fff6e0');
      } else if (fr === 1) {
        R(frontX - 1, sparkY - 1, 2, 2, '#ffffff'); R(frontX + 1, sparkY - 4, 1, 1, '#ffe15c'); R(frontX - 4, sparkY + 1, 2, 1, '#fff6e0');
      } else if (fr === 2) {
        R(frontX, sparkY, 1, 3, '#fff6e0'); R(frontX + 1, sparkY + 2, 2, 1, '#ffe15c');
      } else {
        R(frontX - 2, sparkY, 2, 1, '#ffffff'); R(frontX, sparkY - 2, 1, 1, '#ffe15c');
      }
      return;
    }

    if (p === 'attack') {
      /* short speed streaks trailing behind the lunge */
      var leftX = sp.minX - 22 + offX;
      var streakCols = ['#fff6e0', '#ffd35a', '#8ea6c8'];
      for (var s = 0; s < 3; s++) {
        var sy = sp.minY - 40 + 6 + s * Math.max(2, Math.round((sp.maxY - sp.minY) * 0.26)) + offY;
        var sx = leftX - 2 - (s % 2);
        var sl = 3 + (s === 1 ? 2 : 0);
        R(sx - sl, sy, sl, 1, streakCols[s]);
      }
    }

    if (acc && acc.back) acc.back(A, t, p);

    drawBase(g, sp, cx, fy, offX, offY, 'normal');

    if (acc && acc.front) acc.front(A, t, p);

    if (p === 'attack') {
      /* bright leading edge flash */
      var ex = sp.maxX - 22 + offX;
      if (ex < 21) {
        R(ex, sp.minY - 40 + 3 + offY, 1, 4, '#fff6e0');
        R(ex - 1, sp.minY - 40 + 5 + offY, 1, 2, '#ffd35a');
      }
    }
  }

  var FoeArt = { draw: drawFoe };
  if (root) root.FoeArt = FoeArt;
  if (typeof module !== 'undefined' && module.exports) module.exports = FoeArt;
})();
