/* Tower of Tides — Crystal Sanctuary art and battle Duel.
   Classic script. Exposes window.Sanctuary and window.Duel.

   Sanctuary.draw(ctx, t, lit, beam)   full 256 x 240 animated chamber
   Sanctuary.leader(ctx, x, y, facing, step)  Aldric, feet at (x, y)
   Sanctuary.actor(ctx, id, x, y, pose)       battle sprite, feet at (x, y)

   Duel.start(potions, onFinish) -> Battle.create(20260624)
   Duel.draw(ctx, t)             whole 256 x 240 combat screen
   Duel.input(key)               up/down/left/right/a/b/start

   The lower resolve band is fixed to y144..239.                          */
(function (root) {
  'use strict';

  var W = 256, H = 240;

  /* ------------------------------------------------------------------ *
   *  Small raster helpers
   * ------------------------------------------------------------------ */
  function rect(g, x, y, w, h, c) {
    if (!g || typeof g.fillRect !== 'function') return;
    if (w <= 0 || h <= 0) return;
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function hash2(x, y, s) {
    var n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }

  function disc(g, cx, cy, r, c) {
    for (var dy = -r; dy <= r; dy++) {
      var half = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
      rect(g, cx - half, cy + dy, half * 2 + 1, 1, c);
    }
  }

  function ellipse(g, cx, cy, rx, ry, c) {
    if (rx <= 0 || ry <= 0) return;
    for (var dy = -ry; dy <= ry; dy++) {
      var q = 1 - (dy * dy) / (ry * ry);
      var half = Math.floor(rx * Math.sqrt(Math.max(0, q)));
      rect(g, cx - half, cy + dy, half * 2 + 1, 1, c);
    }
  }

  function linePx(g, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
    for (var i = 0; i < 400; i++) {
      rect(g, x0, y0, 1, 1, c);
      if (x0 === x1 && y0 === y1) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  function ditherDisc(g, cx, cy, r, colors, phase) {
    for (var y = -r; y <= r; y += 2) {
      var half = Math.floor(Math.sqrt(Math.max(0, r * r - y * y)));
      for (var x = -half; x <= half; x += 4) {
        var bx = (Math.floor((x + cx) / 2) + Math.floor((y + cy) / 2) + phase) & 1;
        if (bx) continue;
        var d = Math.sqrt(x * x + y * y) / r;
        var ci = d < 0.36 ? 0 : (d < 0.68 ? 1 : 2);
        rect(g, cx + x, cy + y, 2, 2, colors[ci]);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Sanctuary chamber background
   * ------------------------------------------------------------------ */
  function drawSanctuary(g, t, lit, beam) {
    if (!g || typeof g.fillRect !== 'function') return;
    t = Number(t);
    if (!isFinite(t)) t = 0;
    lit = !!lit;
    beam = Number(beam);
    if (!isFinite(beam)) beam = 0;
    beam = clamp(beam, 0, 1);

    var pulse = 0.5 + 0.5 * Math.sin(t * 2.1);
    var flick = Math.sin(t * 7.3);

    /* ---------------- back wall masonry ---------------- */
    rect(g, 0, 0, W, 104, '#0b1020');
    for (var by = 0; by < 100; by += 10) {
      var off = ((by / 10) % 2) ? 16 : 0;
      for (var bx = -32 + off; bx < W; bx += 32) {
        var hv = hash2(bx, by, 7);
        var bc = hv < 0.34 ? (lit ? '#202a43' : '#182038')
          : (hv < 0.67 ? (lit ? '#242f4a' : '#1a2440') : (lit ? '#1d263f' : '#151d33'));
        rect(g, bx + 1, by + 1, 30, 9, bc);
        rect(g, bx + 1, by + 1, 30, 1, lit ? '#30405f' : '#24314e');
        rect(g, bx + 1, by + 9, 30, 1, '#0a0f1e');
        rect(g, bx, by, 1, 10, '#0a0f1e');
      }
    }
    /* moisture streaks and sparse moss on the outer wall */
    for (var mi = 0; mi < 18; mi++) {
      var mx = Math.floor(hash2(mi, 3, 44) * W);
      var my = 8 + Math.floor(hash2(mi, 5, 45) * 86);
      rect(g, mx, my, 1, 2 + Math.floor(hash2(mi, 7, 46) * 4), lit ? '#26364e' : '#1b2a40');
      if (mi % 5 === 0) rect(g, mx, my + 1, 1, 3, lit ? '#2c5c58' : '#21494c');
    }

    /* wall base ledge */
    rect(g, 0, 92, W, 12, lit ? '#25324c' : '#1d2840');
    rect(g, 0, 92, W, 1, lit ? '#4c6282' : '#374b6b');
    rect(g, 0, 93, W, 1, lit ? '#30415e' : '#263652');
    rect(g, 0, 102, W, 2, '#0a1020');
    for (var lx = 6; lx < W; lx += 26) {
      rect(g, lx, 95, 14, 4, lit ? '#2d3d59' : '#23324d');
      rect(g, lx, 95, 14, 1, lit ? '#3d5272' : '#2f4261');
    }

    /* ---------------- central vault arch ---------------- */
    var archStone = lit ? '#344764' : '#293853';
    var archHi = lit ? '#708daf' : '#4b6182';
    var archShade = lit ? '#1c2942' : '#162137';
    var archRim = lit ? '#49617f' : '#344662';
    var archDark = lit ? '#0c162d' : '#070c1a';
    for (var ay = 2; ay <= 104; ay++) {
      var oh;
      if (ay < 34) {
        var p = (ay - 2) / 32;
        oh = Math.round(54 * Math.sqrt(Math.max(0, 1 - (1 - p) * (1 - p))));
      } else oh = 54;
      var ih = -1;
      if (ay >= 6) {
        if (ay < 36) {
          var p2 = (ay - 6) / 30;
          ih = Math.round(44 * Math.sqrt(Math.max(0, 1 - (1 - p2) * (1 - p2))));
        } else ih = 44;
      }
      if (oh > 0) {
        rect(g, 128 - oh, ay, oh * 2 + 1, 1, archStone);
        rect(g, 128 - oh, ay, 2, 1, archHi);
        rect(g, 128 + oh - 1, ay, 2, 1, archShade);
        if (ay % 8 === 0) {
          var jl = ih >= 0 ? Math.max(0, 128 - oh) : 128 - oh;
          var jr = ih >= 0 ? 128 + ih : 128 + oh;
          rect(g, jl, ay, Math.max(1, (128 - (ih >= 0 ? ih : 0)) - jl), 1, archShade);
          rect(g, jr + 1, ay, Math.max(1, (128 + oh) - jr), 1, archShade);
        }
      }
      if (ih >= 0) {
        rect(g, 128 - ih, ay, ih * 2 + 1, 1, archRim);
        if (ih >= 3) rect(g, 128 - (ih - 2), ay, (ih - 2) * 2 + 1, 1, archDark);
        if (ih >= 4) {
          rect(g, 128 - (ih - 2), ay, 1, 1, lit ? '#1d2e4a' : '#13213a');
          rect(g, 128 + (ih - 2), ay, 1, 1, lit ? '#132039' : '#0c172b');
        }
      }
    }
    /* subtle inner vault pillars / vertical shadow bands */
    rect(g, 89, 36, 3, 68, lit ? '#0a1328' : '#060b16');
    rect(g, 164, 36, 3, 68, lit ? '#0a1328' : '#060b16');
    rect(g, 92, 40, 1, 64, lit ? '#13213a' : '#0b1326');
    rect(g, 163, 40, 1, 64, lit ? '#13213a' : '#0b1326');

    /* ---------------- circular tide window behind crystal ---------------- */
    var wcx = 128, wcy = 47;
    var glassOuter = lit ? '#1c5871' : '#11284a';
    var glassMid = lit ? '#2f879c' : '#183761';
    var glassDeep = lit ? '#15425c' : '#0e2341';
    var glassLite = lit ? '#79e2df' : '#2e5b8e';
    var mullion = lit ? '#0f3449' : '#0b1a31';
    disc(g, wcx, wcy, 32, '#080d1b');
    disc(g, wcx, wcy, 30, lit ? '#40536f' : '#2f415d');
    /* highlighted upper arc of the stone ring */
    for (var aa = Math.PI * 1.04; aa < Math.PI * 1.92; aa += 0.065) {
      var hx = wcx + Math.round(Math.cos(aa) * 31);
      var hy = wcy + Math.round(Math.sin(aa) * 31);
      rect(g, hx, hy, 1, 1, lit ? '#8299b8' : '#5f7898');
    }
    /* eight stone bosses around the ring */
    for (var bi = 0; bi < 8; bi++) {
      var ba = bi * Math.PI / 4 + Math.PI / 8;
      var bxp = wcx + Math.round(Math.cos(ba) * 28);
      var byp = wcy + Math.round(Math.sin(ba) * 28);
      rect(g, bxp - 1, byp - 1, 3, 3, lit ? '#1d2c47' : '#1a2740');
      rect(g, bxp, byp, 1, 1, lit ? '#ffe28a' : (pulse > 0.45 ? '#6f90bc' : '#45628f'));
    }
    disc(g, wcx, wcy, 26, '#101d34');
    disc(g, wcx, wcy, 24, glassOuter);
    disc(g, wcx, wcy, 20, glassMid);
    disc(g, wcx, wcy, 13, glassDeep);
    /* eight sectored panes */
    for (var pi = 0; pi < 8; pi++) {
      var pa = pi * Math.PI / 4 + Math.PI / 8;
      var pr = pi % 2 === 0 ? 16 : 17;
      var pxp = wcx + Math.round(Math.cos(pa) * pr);
      var pyp = wcy + Math.round(Math.sin(pa) * pr);
      rect(g, pxp - 1, pyp - 1, 2, 2, pi === 2 || pi === 5 ? glassLite : glassOuter);
      if (lit && (pi === 1 || pi === 4)) rect(g, pxp, pyp - 1, 2, 1, '#ffe884');
    }
    /* spokes */
    for (var si = 0; si < 8; si++) {
      var sa = si * Math.PI / 4 + Math.PI / 8;
      linePx(g, wcx + Math.round(Math.cos(sa) * 6), wcy + Math.round(Math.sin(sa) * 6),
        wcx + Math.round(Math.cos(sa) * 23), wcy + Math.round(Math.sin(sa) * 23), mullion);
    }
    disc(g, wcx, wcy, 6, '#0b172c');
    disc(g, wcx, wcy, 4, lit ? '#2e899b' : '#1a3b64');

    /* ---------------- beam of returning light ---------------- */
    if (beam > 0.035) {
      var beamTop = 0, beamBase = 37;
      var bOuter = lit ? '#e8912f' : '#2b7596';
      var bMid = lit ? '#ffd35a' : '#5ecfe4';
      var bCore = lit ? '#fff6c4' : '#d8fdff';
      for (var yb = beamTop; yb <= beamBase; yb++) {
        var f = 0.58 + 0.42 * (yb / beamBase);
        var wob = Math.round(Math.sin(t * 3.1 + yb * 0.23) * 1.1 * beam);
        var outer = Math.max(1, Math.round((2 + beam * 12) * f));
        var mid = Math.max(1, Math.round(outer * 0.62));
        var core = Math.max(1, Math.round(outer * 0.26));
        var cxs = 128 + Math.round(wob * (1 - yb / beamBase));
        rect(g, cxs - outer, yb, outer * 2, 1, bOuter);
        if (beam > 0.15) rect(g, cxs - mid, yb, mid * 2, 1, bMid);
        if (beam > 0.35) rect(g, cxs - core, yb, core * 2, 1, bCore);
        if (beam > 0.65 && ((yb + Math.floor(t * 14)) % 9 === 0)) {
          rect(g, cxs - 1, yb, 2, 1, '#ffffff');
        }
      }
      /* drifting motes inside the beam */
      var motes = Math.round(4 + beam * 7);
      for (var mi2 = 0; mi2 < motes; mi2++) {
        var mph = ((t * (0.45 + (mi2 % 4) * 0.11) + mi2 * 0.173) % 1 + 1) % 1;
        var my2 = Math.max(0, Math.round(36 - mph * 36));
        var mw = 1 + ((mi2 % 3 === 0) ? 1 : 0);
        var mx2 = 128 + Math.round(Math.sin(mi2 * 2.3 + t * 1.7) * (2 + beam * 5) * (1 - mph * 0.35));
        rect(g, mx2, my2, mw, 1, mi2 % 2 ? bMid : bCore);
      }
    }

    /* ---------------- crystal (centered x128 y47) ---------------- */
    var cbob = Math.round(Math.sin(t * (lit ? 1.4 : 1.8)) * 1.15);
    var ccy = 47 + cbob;
    /* pixel-dithered aura */
    if (lit) {
      ditherDisc(g, 128, ccy, 28, ['#6f4b2d', '#b3742f', '#e5a03b'], Math.floor(t * 2.5) % 2);
      ditherDisc(g, 128, ccy, 19, ['#c07b2d', '#ffcb52', '#fff0a8'], Math.floor(t * 2.5 + 1) % 2);
    } else {
      ditherDisc(g, 128, ccy, 22, ['#10203a', '#19335a', '#264d79'], Math.floor(t * 1.6) % 2);
      ditherDisc(g, 128, ccy, 12, ['#1f4a6d', '#2b6f91', '#3b94ad'], Math.floor(t * 1.6 + 1) % 2);
    }
    /* orbiting glints */
    for (var gi = 0; gi < 4; gi++) {
      var ga = t * (lit ? 0.85 : 0.45) + gi * Math.PI / 2;
      var gr = lit ? 25 : 23;
      var gxp = 128 + Math.round(Math.cos(ga) * gr);
      var gyp = ccy + Math.round(Math.sin(ga) * gr * 0.78);
      if ((Math.floor(t * 3 + gi) % 3) !== 0) {
        rect(g, gxp, gyp, 1, 1, lit ? '#fff8d0' : '#7fd8e8');
        if (gi % 2 === 0) {
          rect(g, gxp - 1, gyp, 3, 1, lit ? '#ffd35a' : '#3b94ad');
          rect(g, gxp, gyp - 1, 1, 3, lit ? '#ffd35a' : '#3b94ad');
        }
      }
    }
    var cOut = lit ? '#4a2418' : '#081b2e';
    var cBase = lit ? '#f0a234' : '#1c5b7c';
    var cLight = lit ? '#ffd35a' : '#2f8ea8';
    var cHi = lit ? '#fff2b0' : '#7fe0e8';
    var cCore = lit ? '#ffffff' : '#c7fbff';
    var cDark = lit ? '#b96a22' : '#123b5d';
    for (var cdy = -14; cdy <= 14; cdy++) {
      var chalf = Math.min(9, Math.round((14 - Math.abs(cdy)) * 9 / 10));
      var cyy = ccy + cdy;
      if (chalf <= 0) {
        rect(g, 125 - 1, cyy - 0, 7, 1, cOut);
        rect(g, 125, cyy, 5, 1, cBase);
      } else {
        rect(g, 128 - chalf - 1, cyy, chalf * 2 + 3, 1, cOut);
        rect(g, 128 - chalf, cyy, chalf * 2 + 1, 1, cBase);
        /* left light facet */
        var lw = Math.max(1, Math.round(chalf * 0.62));
        rect(g, 128 - chalf, cyy, lw, 1, cLight);
        if (chalf >= 3) rect(g, 128 - chalf + 1, cyy, Math.max(1, Math.round(lw * 0.45)), 1, cHi);
        /* right shadow facet */
        var rw = Math.max(1, Math.round(chalf * 0.38));
        rect(g, 128 + chalf - rw + 1, cyy, rw, 1, cDark);
        /* bright core */
        if (chalf >= 2) {
          rect(g, 127, cyy, 3, 1, cCore);
          if (cdy > 6) rect(g, 128, cyy, 1, 1, cLight);
        }
        /* internal cut lines */
        if (cdy === -5 || cdy === 5) {
          rect(g, 122, cyy, 3, 1, cDark);
          rect(g, 132, cyy, 3, 1, cDark);
        }
        if (cdy < -8 && chalf >= 3) rect(g, 128 - Math.max(1, Math.round(chalf * 0.25)), cyy, 1, 1, '#ffffff');
      }
    }
    /* little light motes falling below the crystal */
    for (var ci = 0; ci < 3; ci++) {
      var cph = ((t * 0.4 + ci * 0.33) % 1 + 1) % 1;
      var cy2 = Math.round(ccy + 17 + cph * 16);
      rect(g, 128 + Math.round(Math.sin(t * 1.5 + ci * 2.1) * 5), cy2, 1, 1,
        lit ? '#ffd35a' : '#4b9ab2');
    }

    /* ---------------- flanking columns ---------------- */
    function drawColumn(colX, colW, seed) {
      var top = 28, bot = 102;
      var shaft = lit ? '#33445f' : '#27354f';
      var shaftHi = lit ? '#587392' : '#3d5372';
      var shaftLo = lit ? '#1b2740' : '#152036';
      rect(g, colX, top, colW, bot - top, '#0b1120');
      rect(g, colX + 1, top, colW - 2, bot - top, shaft);
      rect(g, colX + 1, top, 3, bot - top, shaftHi);
      rect(g, colX + colW - 4, top, 3, bot - top, shaftLo);
      for (var sy = top + 8; sy < bot - 4; sy += 12) {
        rect(g, colX + 1, sy, colW - 2, 1, shaftLo);
        rect(g, colX + 3, sy + 1, colW - 8, 1, lit ? '#3c516f' : '#2f425e');
        rect(g, colX + Math.floor(colW / 2), sy + 2, 1, 9, shaftLo);
      }
      /* rune mark on shaft */
      var runePulse = (Math.floor(t * 2 + seed) % 2) === 0;
      var runeCol = lit ? (runePulse ? '#fff2b0' : '#ffd35a') : (runePulse ? '#5db6cf' : '#2e7591');
      var rxc = colX + Math.floor(colW / 2);
      [44, 60, 76].forEach(function (ry, ri) {
        rect(g, rxc, ry, 1, 1, runeCol);
        rect(g, rxc - 1, ry + 1, 3, 1, runeCol);
        if (ri === 1) rect(g, rxc, ry + 2, 1, 2, runeCol);
        else rect(g, rxc, ry + 2, 1, 1, runeCol);
      });
      /* capital */
      rect(g, colX - 3, 19, colW + 6, 9, '#0b1120');
      rect(g, colX - 2, 20, colW + 4, 7, lit ? '#425876' : '#30425e');
      rect(g, colX - 2, 20, colW + 4, 1, lit ? '#7e99b8' : '#587090');
      rect(g, colX - 2, 26, colW + 4, 1, lit ? '#1d2b44' : '#18243a');
      rect(g, colX + 2, 22, colW - 4, 1, lit ? '#8b6a38' : '#5a4a35');
      rect(g, colX + Math.floor(colW / 2) - 1, 22, 3, 3, lit ? '#ffd35a' : '#8a7440');
      rect(g, colX + Math.floor(colW / 2), 22, 1, 1, lit ? '#fff8d0' : '#b7a36a');
      /* base */
      rect(g, colX - 4, 92, colW + 8, 11, '#0b1120');
      rect(g, colX - 3, 93, colW + 6, 9, lit ? '#3c4f6d' : '#2b3b57');
      rect(g, colX - 3, 93, colW + 6, 1, lit ? '#7089a8' : '#4e6484');
      rect(g, colX - 2, 96, colW + 4, 1, lit ? '#1e2c46' : '#18243a');
      rect(g, colX - 3, 100, colW + 6, 2, lit ? '#17223a' : '#111a2e');
    }
    drawColumn(68, 18, 0);
    drawColumn(171, 18, 1);

    /* ---------------- wall torches ---------------- */
    function drawTorch(tx, ty, idx) {
      /* warm dithered pool on the masonry */
      ditherDisc(g, tx, ty - 7, 25, ['#4a2e37', '#37263a', '#252036'], Math.floor(t * 2 + idx) % 2);
      ditherDisc(g, tx, ty - 7, 13, ['#6f3c31', '#523035', '#3a2838'], Math.floor(t * 2 + idx + 1) % 2);
      /* iron bracket and wooden haft */
      rect(g, tx - 6, ty - 3, 12, 6, '#0c1220');
      rect(g, tx - 5, ty - 2, 10, 4, '#27344c');
      rect(g, tx - 5, ty - 2, 10, 1, '#4b607d');
      rect(g, tx - 2, ty + 2, 4, 16, '#2b1812');
      rect(g, tx - 1, ty + 3, 2, 14, '#6b4326');
      rect(g, tx - 1, ty + 4, 1, 10, '#a0653a');
      rect(g, tx - 4, ty + 15, 8, 2, '#b9822f');
      rect(g, tx - 4, ty + 15, 8, 1, '#ffd05a');
      /* brass bowl */
      rect(g, tx - 7, ty - 6, 14, 4, '#3a2418');
      rect(g, tx - 6, ty - 5, 12, 2, '#b9822f');
      rect(g, tx - 5, ty - 5, 7, 1, '#ffd05a');
      rect(g, tx - 6, ty - 2, 12, 1, '#6f4a20');
      /* flame rows, animated */
      var w1 = Math.round(Math.sin(t * 8.4 + idx * 2.3) * 1.4);
      var w2 = Math.round(Math.sin(t * 6.1 + idx * 1.2 + 1) * 1.1);
      var rows = [
        [0, 1, '#e86128'], [0, 2, '#f27a2a'], [w1, 3, '#ff9a32'], [w1, 4, '#ffb13b'],
        [w2, 5, '#ffc248'], [w2, 6, '#ffd35a'], [0, 7, '#ffe884'], [0, 8, '#fff8d0']
      ];
      for (var ri = 0; ri < rows.length; ri++) {
        var yy = ty - 22 + ri;
        var wd = rows[ri][1];
        var xo = tx + rows[ri][0] - Math.floor(wd / 2);
        rect(g, xo, yy, wd, 1, rows[ri][2]);
        if (ri >= 5) rect(g, tx - 1 + rows[ri][0], yy, 2, 1, ri === 7 ? '#ffffff' : '#fffbe0');
      }
      /* outer tongue */
      rect(g, tx - 4, ty - 12, 2, 3, '#e86128');
      rect(g, tx + 3, ty - 11, 2, 2, '#f27a2a');
      /* sparks */
      for (var sp = 0; sp < 2; sp++) {
        var sph = ((t * (0.9 + sp * 0.3) + idx * 0.37 + sp * 0.4) % 1 + 1) % 1;
        var sx = tx + Math.round(Math.sin(t * 3 + sp * 2 + idx) * 4);
        var sy = Math.round(ty - 22 - sph * 15);
        if (sph < 0.75) rect(g, sx, sy, 1, 1, sp === 0 ? '#ffe884' : '#ff9a32');
      }
    }
    drawTorch(32, 55, 0);
    drawTorch(224, 55, 1);

    /* ---------------- stone floor ---------------- */
    var floorY = 104;
    var floorBases = lit
      ? ['#222d45', '#26334c', '#202a40', '#2b3954']
      : ['#1a2338', '#1d2840', '#182136', '#1f2a43'];
    var floorHi = lit ? '#405373' : '#2d3d5b';
    var floorLo = lit ? '#131a2b' : '#101727';
    var fRows = [104, 113, 123, 135, 149, 166, 187, 212, 240];
    for (var fr = 0; fr < fRows.length - 1; fr++) {
      var fy0 = fRows[fr], fy1 = fRows[fr + 1], fh = fy1 - fy0;
      var tileW = 24 + fr * 7;
      var foff = Math.floor(hash2(fr, 7, 37) * tileW);
      for (var fx = -foff; fx < W; fx += tileW) {
        var fseed = hash2(fx, fr, 19);
        var fcol = floorBases[Math.floor(fseed * floorBases.length)];
        rect(g, fx, fy0, tileW, fh, fcol);
        rect(g, fx + 1, fy0 + 1, tileW - 2, 1, floorHi);
        rect(g, fx, fy1 - 1, tileW, 1, floorLo);
        rect(g, fx, fy0, 1, fh, '#0b1120');
        if (fseed > 0.62) {
          var cxx = fx + 5 + Math.floor(hash2(fx, fr, 23) * Math.max(4, tileW - 12));
          rect(g, cxx, fy0 + 4, 4, 1, floorLo);
          rect(g, cxx + 3, fy0 + 5, 1, 2, floorLo);
        }
        if (fseed < 0.16 && fr > 2) rect(g, fx + 4, fy0 + 5, 3, 1, lit ? '#2d514f' : '#254145');
      }
    }
    rect(g, 0, 104, W, 1, lit ? '#111a2c' : '#0d1525');

    /* faint tide-circle runes set into the floor */
    var runeA = lit ? '#7b6538' : '#2e4b6b';
    var runeB = lit ? '#b8934b' : '#3f6487';
    var ringPh = Math.floor(t * 1.3) % 2;
    for (var ra = 0; ra < Math.PI * 2; ra += 0.055) {
      var rxx = 128 + Math.round(Math.cos(ra) * 88);
      var ryy = 132 + Math.round(Math.sin(ra) * 22);
      if (ryy < H) rect(g, rxx, ryy, 1, 1, (Math.floor(ra * 10) + ringPh) % 2 ? runeA : runeB);
    }
    for (var rm = 0; rm < 8; rm++) {
      var rma = rm * Math.PI / 4 + Math.PI / 8;
      var rmx = 128 + Math.round(Math.cos(rma) * 82);
      var rmy = 132 + Math.round(Math.sin(rma) * 20);
      rect(g, rmx - 1, rmy, 3, 1, runeB);
      rect(g, rmx, rmy - 1, 1, 3, runeB);
      rect(g, rmx, rmy, 1, 1, runeA);
    }

    /* ---------------- tide pool ---------------- */
    var pcx = 128, pcy = 101;
    ellipse(g, pcx, pcy + 1, 53, 14, '#080d19');
    ellipse(g, pcx, pcy, 51, 13, lit ? '#3d4f6b' : '#2e3d59');
    ellipse(g, pcx, pcy - 1, 49, 12, lit ? '#566d8c' : '#415778');
    ellipse(g, pcx, pcy, 46, 10, '#0a182b');
    ellipse(g, pcx, pcy + 1, 44, 9, lit ? '#1b607e' : '#113a5d');
    ellipse(g, pcx, pcy + 2, 40, 7, lit ? '#2a7c92' : '#16496c');
    ellipse(g, pcx, pcy - 1, 36, 4, lit ? '#39a0ad' : '#1d5b7c');
    /* rim glints */
    var rimCol = lit ? (pulse > 0.5 ? '#fff2b0' : '#ffd35a') : (pulse > 0.5 ? '#5fb6cc' : '#2f7f9d');
    rect(g, pcx - 48, pcy - 2, 3, 1, rimCol);
    rect(g, pcx + 46, pcy - 2, 3, 1, rimCol);
    rect(g, pcx - 29, pcy + 12, 2, 1, rimCol);
    rect(g, pcx + 28, pcy + 12, 2, 1, rimCol);
    /* shivering reflection of the crystal */
    for (var rk = 0; rk < 6; rk++) {
      var rky = pcy - 5 + rk * 2;
      var rkx = pcx + Math.round(Math.sin(t * 2.2 + rk * 0.9) * (2 + rk * 0.25));
      var rkw = 8 - Math.abs(rk - 2) * 2;
      rect(g, rkx - Math.floor(rkw / 2), rky, Math.max(1, rkw), 1,
        lit ? (rk % 2 ? '#ffe884' : '#fff6c4') : (rk % 2 ? '#3f8ea8' : '#7fe0e8'));
    }
    /* moving ripples clipped by the pool ellipse */
    var ripA = lit ? '#8be8e0' : '#3f8ea8';
    var ripB = lit ? '#fff2b0' : '#a6e6f5';
    for (var ri = 0; ri < 12; ri++) {
      var ryo = [-5, -3, -1, 1, 3][ri % 5];
      var maxX = Math.floor(40 * Math.sqrt(Math.max(0, 1 - (ryo * ryo) / 64))) - 5;
      var rph = ((t * (0.2 + (ri % 3) * 0.07) + ri * 0.181) % 1 + 1) % 1;
      var rx2 = Math.round(((ri % 2 === 0) ? rph : 1 - rph) * maxX * 2 - maxX);
      var rlen = 3 + (ri % 3);
      if (Math.abs(rx2) + rlen <= maxX) {
        rect(g, pcx + rx2, pcy + ryo, rlen, 1, (ri % 3 === 0) ? ripB : ripA);
        if (ri % 4 === 0 && ((Math.floor(t * 3) + ri) % 2 === 0)) {
          rect(g, pcx + rx2 + 1, pcy + ryo - 1, 1, 1, ripB);
        }
      }
    }

    /* ---------------- drifting dust and embers ---------------- */
    for (var di = 0; di < 12; di++) {
      var dh = hash2(di, 4, 93);
      var dspeed = 0.5 + dh * 1.3;
      var dxp = ((dh * W + t * dspeed * 7) % W + W) % W;
      var dyp = 12 + hash2(di, 8, 94) * 108 + Math.round(Math.sin(t * 0.7 + di * 1.7) * 5);
      var dcol = di % 4 === 0 ? '#d99a4a' : (lit ? '#ffd35a' : (di % 2 ? '#3f7f9a' : '#5ca8bd'));
      rect(g, dxp, dyp, di % 3 === 0 ? 2 : 1, 1, dcol);
      if (di % 5 === 0 && ((Math.floor(t * 2.4 + di) % 3) === 0)) {
        rect(g, dxp, dyp - 1, 1, 3, dcol);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Aldric field leader (16 x 24, feet anchored at x,y)
   * ------------------------------------------------------------------ */
  function drawLeader(g, x, y, facing, step) {
    if (!g || typeof g.fillRect !== 'function') return;
    x = Math.round(Number(x) || 0);
    y = Math.round(Number(y) || 0);
    var fdir = typeof facing === 'string' ? facing.toLowerCase() : 'down';
    var dir = fdir === 'left' || fdir === 'right' || fdir === 'up' ? fdir : 'down';
    var anim = (step === 1 || step === true) ? 1 : (step === 2 ? 2 : 0);

    var O = '#161a2c', RED = '#d8343e', RHI = '#ff6a55', RLO = '#9c2038', RDK = '#6e1730';
    var ST = '#eef4f7', SHI = '#ffffff', SM = '#bccbd8', SLO = '#7c90a6', SDK = '#53657f';
    var GOLD = '#ffd05a', GH = '#fff2b0', GD = '#b9822f';
    var SKIN = '#f6cc9e', SKD = '#cf946b', HAIR = '#7a4526', HHI = '#b9793d', HDK = '#4d2b1c';
    var TRO = '#2f4f8c', TRD = '#1e3461', BOOT = '#5c3a2c', BOOTH = '#8a5a3c', BOOTD = '#2f1d20';
    var ox = x - 8, oy = y - 24;

    if (dir === 'down') {
      function D(lx, ly, w, h, c) { rect(g, ox + lx, oy + ly, w, h, c); }
      /* billowing cape behind */
      var spans = [[8, 4, 11], [9, 3, 12], [10, 2, 13], [11, 2, 13], [12, 2, 13], [13, 2, 13],
        [14, 1, 14], [15, 1, 14], [16, 1, 14], [17, 1, 14], [18, 2, 13], [19, 2, 13],
        [20, 3, 12], [21, 4, 11]];
      for (var i = 0; i < spans.length; i++) {
        var sp = spans[i];
        D(sp[1], sp[0], sp[2] - sp[1] + 1, 1, O);
        D(sp[1] + 1, sp[0], sp[2] - sp[1] - 1, 1, sp[0] >= 19 ? RLO : RED);
        if (sp[0] >= 9 && sp[0] <= 17) {
          D(sp[1] + 1, sp[0], 1, 1, RHI);
          D(sp[2] - 1, sp[0], 1, 1, RLO);
        }
        if (sp[0] === 12 || sp[0] === 16) D(sp[1] + 3, sp[0], 2, 1, RDK);
      }
      /* legs and boots */
      var lb = anim === 1 ? 20 : 21;
      var rb = anim === 2 ? 20 : 21;
      D(5, 18, 2, lb - 18, TRO); D(5, 18, 1, lb - 18, '#4470b4');
      D(9, 18, 2, rb - 18, TRO); D(9, 18, 1, rb - 18, '#4470b4');
      D(4, lb, 4, 21 - lb, BOOT); D(4, lb, 4, 1, BOOTH); D(4, 21, 4, 2, BOOT); D(4, 22, 4, 1, BOOTD);
      D(8, rb, 4, 21 - rb, BOOT); D(8, rb, 4, 1, BOOTH); D(8, 21, 4, 2, BOOT); D(8, 22, 4, 1, BOOTD);
      D(4, 23, 4, 1, O); D(8, 23, 4, 1, O);
      /* shoulders, arms, breastplate */
      D(3, 9, 10, 2, ST); D(3, 9, 10, 1, SHI); D(4, 10, 3, 1, SM); D(9, 10, 2, 1, SLO);
      D(2, 10, 2, 4, ST); D(2, 10, 1, 3, SHI); D(2, 14, 2, 2, SLO); D(12, 10, 2, 4, SM); D(13, 10, 1, 4, SLO); D(12, 14, 2, 2, SDK);
      D(5, 11, 6, 5, ST); D(5, 11, 2, 4, SHI); D(6, 12, 2, 2, '#dbe7ee'); D(9, 12, 2, 3, SLO); D(7, 13, 1, 2, SDK);
      D(7, 11, 2, 2, GOLD); D(7, 11, 1, 1, GH); D(8, 12, 1, 1, GD);
      D(4, 16, 8, 1, '#2a2320'); D(7, 16, 2, 1, GOLD);
      /* head */
      D(5, 1, 6, 1, O);
      D(4, 2, 8, 3, HAIR); D(6, 2, 3, 1, HHI); D(5, 3, 3, 1, HHI); D(10, 3, 2, 2, HDK);
      D(4, 4, 1, 2, HAIR); D(11, 4, 1, 2, HDK);
      D(5, 5, 6, 3, SKIN); D(5, 5, 1, 3, SKD); D(10, 5, 1, 3, SKD);
      D(6, 6, 1, 1, O); D(9, 6, 1, 1, O);
      D(7, 7, 2, 1, SKD);
      D(6, 8, 4, 1, SKD);
      D(5, 8, 1, 1, HAIR); D(10, 8, 1, 1, HAIR);
      D(7, 9, 2, 1, RED); D(7, 9, 1, 1, GOLD);
      return;
    }

    if (dir === 'up') {
      function U(lx, ly, w, h, c) { rect(g, ox + lx, oy + ly, w, h, c); }
      /* cloak fills the back */
      var csp = [[8, 4, 11], [9, 3, 12], [10, 2, 13], [11, 2, 13], [12, 2, 13], [13, 1, 14],
        [14, 1, 14], [15, 1, 14], [16, 1, 14], [17, 1, 14], [18, 2, 13], [19, 2, 13],
        [20, 3, 12], [21, 4, 11]];
      for (var j = 0; j < csp.length; j++) {
        var cs = csp[j];
        U(cs[1], cs[0], cs[2] - cs[1] + 1, 1, O);
        U(cs[1] + 1, cs[0], cs[2] - cs[1] - 1, 1, cs[0] >= 19 ? RLO : RED);
        if (cs[0] >= 9 && cs[0] <= 17) {
          U(cs[1] + 1, cs[0], 1, 1, RHI);
          U(cs[2] - 1, cs[0], 1, 1, RLO);
        }
        if (cs[0] === 13 || cs[0] === 17) U(cs[1] + 4, cs[0], 2, 1, RDK);
      }
      /* boots shifting under the hem */
      var ulb = anim === 1 ? 21 : 22;
      var urb = anim === 2 ? 21 : 22;
      U(4, ulb, 4, 23 - ulb, BOOT); U(4, ulb, 4, 1, BOOTH); U(4, 23, 4, 1, O);
      U(8, urb, 4, 23 - urb, BOOT); U(8, urb, 4, 1, BOOTH); U(8, 23, 4, 1, O);
      /* pauldrons and nape */
      U(2, 9, 3, 2, ST); U(2, 9, 2, 1, SHI); U(11, 9, 3, 2, SM); U(12, 9, 2, 1, SLO);
      U(2, 11, 2, 3, SM); U(12, 11, 2, 3, SLO);
      U(6, 9, 4, 1, GOLD); U(7, 9, 2, 1, GH);
      U(5, 1, 6, 1, O);
      U(4, 2, 8, 3, HAIR); U(6, 2, 3, 1, HHI); U(10, 3, 2, 2, HDK);
      U(4, 5, 2, 3, HAIR); U(10, 5, 2, 3, HDK);
      U(6, 5, 4, 2, SKIN); U(6, 5, 4, 1, HHI); U(6, 7, 4, 2, SKD);
      U(7, 8, 2, 1, SKIN);
      return;
    }

    /* side view, drawn facing right and mirrored for left */
    var flip = dir === 'left';
    function S(lx, ly, w, h, c) {
      var gx = flip ? (ox + 16 - lx - w) : (ox + lx);
      rect(g, gx, oy + ly, w, h, c);
    }
    /* trailing cape behind (to the left) */
    var ssp = [[8, 5, 10], [9, 3, 10], [10, 2, 10], [11, 1, 9], [12, 1, 9], [13, 1, 9],
      [14, 1, 9], [15, 1, 9], [16, 1, 9], [17, 1, 8], [18, 2, 8], [19, 2, 8], [20, 3, 8], [21, 4, 8]];
    for (var k = 0; k < ssp.length; k++) {
      var ss = ssp[k];
      S(ss[1], ss[0], ss[2] - ss[1] + 1, 1, O);
      S(ss[1] + 1, ss[0], ss[2] - ss[1] - 1, 1, ss[0] >= 19 ? RLO : RED);
      if (ss[0] >= 10 && ss[0] <= 16) {
        S(ss[1] + 1, ss[0], 1, 1, RHI);
        S(ss[2] - 1, ss[0], 1, 1, RLO);
      }
    }
    /* legs */
    var nearLift = anim === 1;
    var farLift = anim === 2;
    var nB = nearLift ? 19 : 21;
    var fB = farLift ? 19 : 21;
    var nX = nearLift ? 9 : (anim === 2 ? 7 : 8);
    var fX = farLift ? 5 : (anim === 1 ? 4 : 5);
    S(fX, 18, 2, fB - 18, TRD); S(fX - 1, fB, 4, 23 - fB, BOOTD); S(fX - 1, fB, 4, 1, BOOTH); S(fX - 1, 23, 4, 1, O);
    S(nX, 18, 2, nB - 18, TRO); S(nX, 18, 1, nB - 18, '#4470b4'); S(nX - 1, nB, 4, 23 - nB, BOOT); S(nX - 1, nB, 4, 1, BOOTH); S(nX - 1, 23, 4, 1, O);
    /* torso */
    S(6, 10, 5, 5, ST); S(6, 10, 2, 4, SHI); S(9, 11, 2, 4, SLO); S(7, 11, 1, 2, SM);
    S(5, 9, 6, 2, ST); S(5, 9, 4, 1, SHI); S(5, 10, 2, 1, SM);
    S(5, 14, 6, 1, '#2a2320'); S(8, 14, 2, 1, GOLD);
    S(7, 16, 3, 2, TRO); S(7, 16, 1, 2, '#4470b4');
    /* arm */
    S(6, 11, 2, 4, ST); S(6, 11, 1, 3, SHI); S(6, 15, 2, 2, SLO);
    /* sword hilt at hip */
    S(10, 15, 1, 4, GOLD); S(11, 14, 2, 1, GH); S(12, 15, 1, 5, SM);
    /* head facing right */
    S(5, 1, 6, 1, O);
    S(5, 2, 7, 3, HAIR); S(6, 2, 3, 1, HHI); S(7, 3, 3, 1, HHI); S(5, 4, 2, 2, HDK);
    S(6, 4, 6, 4, SKIN); S(6, 4, 1, 4, SKD); S(10, 4, 2, 2, SKIN);
    S(10, 5, 1, 1, O); S(11, 6, 1, 2, SKD); S(8, 7, 3, 1, SKD);
    S(11, 8, 1, 1, O);
    S(6, 8, 3, 1, HAIR); S(6, 8, 2, 1, HDK);
    S(7, 9, 3, 1, RED); S(7, 9, 1, 1, GOLD);
  }

  /* ------------------------------------------------------------------ *
   *  Battle actor sprites (centered feet, max 36 x 30)
   * ------------------------------------------------------------------ */
  function drawAldricActor(g, cx, fy, pose) {
    var hit = pose === 'hit';
    var O = hit ? '#4a2c38' : '#161a2c', RED = hit ? '#ffe6b0' : '#d8343e', RHI = hit ? '#ffffff' : '#ff6a55';
    var RLO = hit ? '#d9a96b' : '#9c2038', RDK = hit ? '#b07a45' : '#6e1730';
    var ST = hit ? '#ffffff' : '#eef4f7', SHI = '#ffffff', SM = hit ? '#ffeec2' : '#bccbd8';
    var SLO = hit ? '#d9b878' : '#7c90a6', SDK = hit ? '#a57c4a' : '#53657f';
    var GOLD = hit ? '#fff8d0' : '#ffd05a', GH = '#fff2b0', GD = hit ? '#c9984a' : '#b9822f';
    var SKIN = hit ? '#fff2d2' : '#f6cc9e', SKD = hit ? '#e6c292' : '#cf946b';
    var HAIR = hit ? '#f0d29a' : '#7a4526', HHI = hit ? '#fff0c0' : '#b9793d', HDK = hit ? '#c99858' : '#4d2b1c';
    var TRO = hit ? '#e8dcc0' : '#2f4f8c', TRD = hit ? '#c2a878' : '#1e3461';
    var BOOT = hit ? '#e0bd85' : '#5c3a2c', BOOTH = hit ? '#fff0c8' : '#8a5a3c', BOOTD = hit ? '#b58d58' : '#2f1d20';
    function R(dx, dy, w, h, c) { rect(g, cx + dx, fy + dy, w, h, c); }

    if (pose === 'down') {
      R(-13, -5, 26, 4, O); R(-12, -4, 23, 3, RLO); R(-10, -4, 14, 1, RED); R(-8, -2, 12, 1, RDK);
      R(3, -7, 9, 4, TRO); R(4, -7, 7, 1, TRD); R(9, -4, 5, 4, BOOT); R(9, -4, 5, 1, BOOTH); R(9, -1, 5, 1, BOOTD);
      R(-8, -9, 14, 6, O); R(-7, -8, 12, 4, ST); R(-7, -8, 3, 3, SHI); R(1, -6, 4, 2, SLO); R(-4, -7, 3, 2, RED);
      R(-14, -10, 7, 7, O); R(-13, -9, 6, 5, SKIN); R(-11, -10, 6, 3, HAIR); R(-11, -10, 3, 1, HHI);
      R(-10, -6, 1, 1, O); R(-8, -6, 1, 1, O); R(-10, -4, 4, 1, SKD);
      R(-17, -4, 12, 4, O); R(-16, -3, 10, 2, SM); R(-14, -3, 5, 1, RED); R(-12, -3, 2, 1, GOLD); R(-16, -1, 10, 1, SLO);
      R(2, -3, 15, 2, O); R(3, -3, 13, 1, ST); R(5, -2, 4, 1, GOLD); R(7, -1, 9, 1, SLO);
      return;
    }

    var atk = pose === 'attack';
    var lean = atk ? -2 : (hit ? 2 : 0);

    /* billowing cape behind, to the right */
    for (var k = 0; k < 23; k++) {
      var cy = -25 + k;
      var xl = 1 + lean;
      var xr = 5 + Math.round(k * 0.27) + (atk ? 2 : 0) + (hit ? 0 : 0);
      if (cy >= -4 && (k % 3 === 1)) xr -= 2;
      if (xr > 13) xr = 13;
      R(xl, cy, xr - xl + 1, 1, O);
      if (xr - xl >= 2) {
        R(xl + 1, cy, xr - xl - 1, 1, cy >= -5 ? RLO : RED);
        R(xl + 1, cy, 1, 1, RHI);
        if (xr - xl > 5) R(xr - 1, cy, 1, 1, RLO);
      }
      if (cy >= -15 && cy <= -11 && xr - xl > 4) R(xl + 3, cy, 2, 1, RDK);
    }

    /* sword / arm */
    if (atk) {
      /* shield arm and blade thrust forward (left) */
      R(-18, -21, 11, 1, SHI);
      R(-18, -20, 11, 2, ST);
      R(-17, -18, 10, 1, SLO);
      R(-18, -20, 2, 2, SM);
      R(-9, -22, 4, 1, GOLD);
      R(-9, -21, 1, 3, GD);
      R(-9, -19, 4, 1, GOLD);
      R(-5, -21, 5, 3, ST);
      R(-5, -20, 2, 1, SHI);
      R(-5, -18, 5, 1, SLO);
      R(-7, -20, 3, 3, SKD);
    } else {
      var swx = 9 + lean;
      R(swx, -29, 3, 15, O);
      R(swx, -29, 2, 14, ST);
      R(swx, -29, 1, 14, SHI);
      R(swx + 1, -28, 1, 12, SLO);
      R(swx - 1, -15, 5, 1, GOLD);
      R(swx - 1, -15, 5, 1, GD);
      R(swx, -15, 3, 1, GOLD);
      R(swx + 1, -14, 2, 5, BOOT);
      R(swx + 1, -14, 1, 4, BOOTH);
      R(swx + 1, -9, 2, 1, GOLD);
      R(5 + lean, -21, 4, 3, ST);
      R(5 + lean, -21, 3, 1, SHI);
      R(5 + lean, -19, 4, 1, SLO);
      R(7 + lean, -19, 2, 2, SKD);
    }

    /* legs */
    if (atk) {
      R(-10, -11, 4, 7, TRO); R(-10, -11, 1, 7, '#4470b4'); R(-10, -4, 4, 1, TRD);
      R(-11, -4, 5, 4, BOOT); R(-11, -4, 5, 1, BOOTH); R(-11, -1, 5, 1, BOOTD);
      R(2, -11, 4, 7, TRO); R(4, -11, 2, 7, TRD);
      R(2, -4, 5, 4, BOOT); R(2, -4, 5, 1, BOOTH); R(2, -1, 5, 1, BOOTD);
    } else if (hit) {
      R(-4, -10, 4, 6, TRO); R(-4, -10, 1, 6, '#4470b4'); R(-5, -4, 5, 4, BOOT); R(-5, -4, 5, 1, BOOTH); R(-5, -1, 5, 1, BOOTD);
      R(3, -10, 4, 6, TRO); R(5, -10, 2, 6, TRD); R(3, -4, 5, 4, BOOT); R(3, -4, 5, 1, BOOTH); R(3, -1, 5, 1, BOOTD);
    } else {
      R(-6, -11, 4, 7, TRO); R(-6, -11, 1, 7, '#4470b4');
      R(1, -11, 4, 7, TRO); R(3, -11, 2, 7, TRD);
      R(-7, -4, 5, 4, BOOT); R(-7, -4, 5, 1, BOOTH); R(-7, -1, 5, 1, BOOTD);
      R(1, -4, 5, 4, BOOT); R(1, -4, 5, 1, BOOTH); R(1, -1, 5, 1, BOOTD);
    }

    /* torso and shoulders */
    var tx = lean;
    R(-6 + tx, -21, 12, 11, O);
    R(-5 + tx, -20, 10, 9, ST);
    R(-5 + tx, -20, 3, 8, SHI);
    R(3 + tx, -19, 2, 8, SLO);
    R(-2 + tx, -20, 4, 8, RED);
    R(-2 + tx, -20, 1, 8, RHI);
    R(0 + tx, -18, 3, 3, GOLD);
    R(0 + tx, -18, 2, 2, GH);
    R(1 + tx, -16, 1, 1, GD);
    R(-6 + tx, -13, 12, 2, '#2a2320');
    R(-5 + tx, -13, 10, 1, GD);
    R(-1 + tx, -13, 3, 2, GOLD);
    R(-8 + tx, -22, 4, 3, ST); R(-8 + tx, -22, 3, 1, SHI); R(-8 + tx, -20, 3, 1, SLO);
    R(4 + tx, -22, 4, 3, SM); R(6 + tx, -22, 2, 2, SLO);
    R(-6 + tx, -21, 2, 1, RED);

    /* head */
    var hx = lean;
    R(-2 + hx, -22, 4, 2, SKD);
    R(-2 + hx, -29, 6, 4, HAIR);
    R(-2 + hx, -29, 4, 1, HHI);
    R(2 + hx, -27, 3, 5, HDK);
    R(-6 + hx, -29, 7, 2, HAIR);
    R(-6 + hx, -28, 4, 1, HHI);
    R(-7 + hx, -27, 7, 6, O);
    R(-6 + hx, -27, 6, 5, SKIN);
    R(-6 + hx, -27, 1, 5, SKD);
    R(-5 + hx, -25, 1, 2, O);
    R(-4 + hx, -25, 1, 1, SM);
    R(-7 + hx, -24, 1, 2, SKIN);
    R(-5 + hx, -22, 3, 1, SKD);
    R(-7 + hx, -25, 2, 1, HHI);
    R(-5 + hx, -28, 6, 1, GOLD);
    R(-3 + hx, -28, 2, 1, GH);

    /* shield */
    var shX = atk ? -11 : (hit ? -8 : -10);
    var shY = atk ? -17 : -21;
    var shH = atk ? 13 : 14;
    for (var s = 0; s < shH; s++) {
      var dy = shY + s;
      var half = (s === 0 || s === shH - 1) ? 3 : 4;
      R(shX - half, dy, half * 2 + 1, 1, O);
      R(shX - half + 1, dy, half * 2 - 1, 1, SM);
      R(shX - half + 1, dy, half * 2 - 1, 1, s > shH * 0.55 ? SLO : SM);
      if (s >= 2 && s <= shH - 3) {
        R(shX - 2, dy, 5, 1, s < shH * 0.45 ? '#2f4f8c' : '#1e3461');
        R(shX - 2, dy, 1, 1, '#4470b4');
      }
      if (s === Math.floor(shH / 2) || s === Math.floor(shH / 2) + 1) {
        R(shX - 1, dy, 3, 1, GOLD);
        R(shX, dy, 1, 1, GH);
      }
    }
    if (hit) {
      /* impact glint on the armour */
      R(-3 + hx, -18, 1, 1, '#ffffff'); R(-2 + hx, -19, 1, 3, '#ffffff'); R(-4 + hx, -17, 3, 1, '#ffffff');
    }
  }

  function drawMiraActor(g, cx, fy, pose) {
    var hit = pose === 'hit';
    var O = hit ? '#4a3c36' : '#162022';
    var GREEN = hit ? '#e6f4c8' : '#3fae62', GHI = hit ? '#ffffff' : '#78d682', GLO = hit ? '#bcd690' : '#2c7d4b', GDK = hit ? '#93a872' : '#1c5635';
    var WRAP = hit ? '#ffffff' : '#f6efd7', WHI = '#ffffff', WLO = hit ? '#e2cda0' : '#cdbf9d', SM = hit ? '#ffffff' : '#d8eef5';
    var SKIN = hit ? '#fff2d2' : '#f2c59a', SKD = hit ? '#e2c192' : '#cc946c';
    var HAIR = hit ? '#f0d29a' : '#3a2418', HHI = hit ? '#fff0c0' : '#6b3f24';
    var GOLD = hit ? '#fff8d0' : '#ffd35a', SASH = hit ? '#fff0c0' : '#e6a23c', SASHLO = hit ? '#d9b878' : '#b47426';
    function R(dx, dy, w, h, c) { rect(g, cx + dx, fy + dy, w, h, c); }

    if (pose === 'down') {
      R(-12, -5, 24, 4, O); R(-11, -4, 22, 3, GREEN); R(-9, -4, 8, 2, GHI); R(3, -4, 7, 2, GLO);
      R(-4, -7, 9, 4, O); R(-3, -6, 7, 2, GREEN); R(-2, -6, 6, 1, SASH);
      R(8, -6, 4, 4, O); R(8, -5, 3, 2, WRAP); R(9, -5, 2, 1, WLO); R(11, -4, 3, 2, SKIN);
      R(-14, -8, 8, 6, O); R(-13, -7, 6, 4, SKIN); R(-13, -9, 7, 3, HAIR); R(-10, -10, 4, 2, HAIR); R(-12, -6, 1, 1, O); R(-10, -6, 1, 1, O);
      R(-15, -4, 4, 3, O); R(-14, -4, 3, 2, WRAP); R(-14, -3, 3, 1, WLO); R(-11, -2, 3, 1, SKIN);
      R(-4, -2, 4, 1, GOLD); R(1, -1, 10, 1, O);
      return;
    }

    var atk = pose === 'attack';
    var lean = atk ? -2 : (hit ? 2 : 0);
    var L = lean;

    /* ponytail / topknot behind */
    R(2 + L, -29, 3, 3, O); R(2 + L, -29, 2, 2, HAIR); R(3 + L, -27, 3, 4, HAIR); R(4 + L, -27, 2, 3, HHI); R(4 + L, -24, 2, 2, HAIR);

    /* legs with baggy trousers and ankle wraps */
    if (atk) {
      R(-9, -11, 5, 7, GREEN); R(-9, -11, 2, 6, GHI); R(-9, -5, 4, 2, GREEN);
      R(-10, -4, 5, 3, WRAP); R(-10, -3, 5, 1, WLO); R(-10, -1, 5, 1, WLO);
      R(3, -11, 5, 7, GLO); R(5, -11, 2, 7, GDK); R(3, -5, 4, 2, GLO);
      R(3, -4, 5, 3, WRAP); R(3, -3, 5, 1, WLO); R(3, -1, 5, 1, WLO);
    } else if (hit) {
      R(-3, -10, 4, 6, GREEN); R(-3, -10, 1, 6, GHI); R(-4, -4, 5, 3, WRAP); R(-4, -3, 5, 1, WLO); R(-4, -1, 5, 1, WLO);
      R(3, -10, 4, 6, GLO); R(5, -10, 2, 6, GDK); R(3, -4, 5, 3, WRAP); R(3, -3, 5, 1, WLO); R(3, -1, 5, 1, WLO);
    } else {
      R(-5, -11, 4, 7, GREEN); R(-5, -11, 1, 6, GHI); R(1, -11, 4, 7, GLO); R(3, -11, 2, 6, GDK);
      R(-6, -4, 5, 4, O); R(-5, -4, 4, 3, WRAP); R(-5, -3, 4, 1, WLO); R(-5, -1, 4, 1, WLO);
      R(1, -4, 5, 4, O); R(2, -4, 4, 3, WRAP); R(2, -3, 4, 1, WLO); R(2, -1, 4, 1, WLO);
      R(-6, -4, 1, 3, O); R(5, -4, 1, 3, O);
    }

    /* torso: green gi, pale wrap lapel, sash */
    R(-6 + L, -21, 12, 11, O);
    R(-5 + L, -20, 10, 10, GREEN);
    R(-5 + L, -20, 2, 9, GHI);
    R(3 + L, -19, 2, 9, GLO);
    R(-2 + L, -20, 4, 5, SKIN);
    R(-1 + L, -20, 2, 4, SKD);
    R(-4 + L, -20, 2, 8, WRAP);
    R(-4 + L, -19, 2, 1, WLO);
    R(-3 + L, -16, 2, 1, WLO);
    R(0 + L, -20, 2, 7, WRAP);
    R(0 + L, -19, 2, 1, WLO);
    R(0 + L, -16, 2, 1, WLO);
    R(-6 + L, -13, 12, 2, SASH);
    R(-6 + L, -13, 12, 1, GOLD);
    R(-5 + L, -12, 9, 1, SASHLO);
    R(4 + L, -12, 2, 5, SASH); R(4 + L, -9, 1, 2, SASHLO);
    R(-6 + L, -11, 11, 1, GLO);

    /* arms */
    if (atk) {
      /* straight wrapped punch to the left */
      R(-15, -18, 9, 4, O);
      R(-14, -17, 8, 2, GREEN);
      R(-15, -16, 4, 3, WRAP);
      R(-15, -15, 4, 1, WLO);
      R(-16, -16, 3, 3, SKIN);
      R(-16, -15, 2, 1, WHI);
      R(-10, -17, 2, 2, GHI);
      /* rear arm drawn back */
      R(4 + L, -19, 4, 5, GREEN);
      R(5 + L, -15, 4, 3, WRAP);
      R(5 + L, -14, 4, 1, WLO);
      R(6 + L, -13, 3, 2, SKIN);
    } else if (hit) {
      R(-8 + L, -23, 4, 6, GREEN); R(-9 + L, -25, 4, 4, WRAP); R(-9 + L, -23, 4, 1, WLO); R(-9 + L, -26, 3, 2, SKIN);
      R(4 + L, -23, 4, 6, GREEN); R(5 + L, -25, 4, 4, WRAP); R(5 + L, -23, 4, 1, WLO); R(6 + L, -26, 3, 2, SKIN);
    } else {
      /* front guard arm with wrapped forearm and fist */
      R(-10 + L, -20, 5, 4, GREEN); R(-10 + L, -20, 2, 3, GHI);
      R(-14 + L, -18, 5, 4, O); R(-13 + L, -17, 4, 3, WRAP);
      R(-13 + L, -16, 4, 1, WLO); R(-12 + L, -14, 3, 1, WLO);
      R(-15 + L, -17, 3, 3, SKIN); R(-15 + L, -16, 2, 1, WHI);
      /* rear arm at chest */
      R(2 + L, -19, 5, 4, GREEN); R(4 + L, -19, 2, 3, GLO);
      R(1 + L, -16, 4, 3, WRAP); R(1 + L, -15, 4, 1, WLO); R(2 + L, -13, 3, 2, SKIN);
    }

    /* head */
    R(-1 + L, -22, 4, 2, SKD);
    R(-6 + L, -28, 9, 3, HAIR); R(-4 + L, -28, 5, 1, HHI);
    R(2 + L, -26, 3, 5, HAIR); R(2 + L, -25, 2, 3, HHI);
    R(-7 + L, -26, 7, 6, O);
    R(-6 + L, -26, 6, 5, SKIN);
    R(-6 + L, -26, 1, 5, SKD);
    R(-5 + L, -25, 1, 2, O);
    R(-4 + L, -25, 1, 1, SM);
    R(-7 + L, -23, 1, 2, SKIN);
    R(-5 + L, -22, 3, 1, SKD);
    R(-6 + L, -26, 7, 1, GOLD);
    R(-4 + L, -26, 3, 1, WHI);
    R(-7 + L, -22, 2, 1, '#3a2418');
    R(-6 + L, -21, 3, 1, SKD);
    if (hit) {
      R(-5 + L, -25, 2, 1, O); R(-5 + L, -24, 2, 1, O);
    }
  }
  function drawOrinActor(g, cx, fy, pose) {
    var hit = pose === 'hit';
    var O = hit ? '#4a3c50' : '#1b1630';
    var ROBE = hit ? '#f0e0c0' : '#8f58e3', RHI = hit ? '#ffffff' : '#c79cff', RLO = hit ? '#cdb18a' : '#5f31a8', RDK = hit ? '#9e8468' : '#3a1c70';
    var CYAN = hit ? '#ffffff' : '#8cf2ff', CL = hit ? '#e8e4d0' : '#3fb8d4', CD = hit ? '#b8b0a0' : '#1f6b8a';
    var GOLD = hit ? '#fff8d0' : '#ffd05a', GH = '#fff2b0', GD = hit ? '#c9984a' : '#b9822f';
    var SKIN = hit ? '#fff2d2' : '#f0c49a', SKD = hit ? '#e2c192' : '#c7936c';
    var HAIR = hit ? '#fff4d4' : '#e8e2f0', HD = hit ? '#d9cba8' : '#a7a0bc';
    var WOOD = hit ? '#ffe0b0' : '#8a5a36', WOODL = hit ? '#fff2d0' : '#c98b55', WOODD = hit ? '#c9a070' : '#4f2e20';
    function R(dx, dy, w, h, c) { rect(g, cx + dx, fy + dy, w, h, c); }

    if (pose === 'down') {
      R(-12, -5, 23, 4, O); R(-11, -4, 21, 3, RLO); R(-9, -4, 11, 2, ROBE); R(2, -3, 6, 2, RDK);
      R(-15, -9, 12, 5, O); R(-14, -8, 10, 3, ROBE); R(-13, -8, 6, 1, RHI); R(-14, -6, 10, 1, GOLD);
      R(-13, -12, 7, 3, ROBE); R(-12, -11, 5, 1, RHI); R(-9, -10, 2, 1, GOLD);
      R(-5, -7, 6, 4, O); R(-4, -6, 5, 2, SKIN); R(-1, -6, 3, 2, HAIR); R(-2, -5, 1, 1, O);
      R(-17, -4, 31, 3, O); R(-17, -3, 29, 1, WOOD); R(-16, -3, 8, 1, WOODL);
      R(-18, -5, 4, 4, O); R(-17, -4, 3, 2, CYAN); R(-16, -4, 2, 1, '#ffffff'); R(11, -3, 2, 1, GOLD);
      return;
    }

    var atk = pose === 'attack';
    var lean = atk ? -2 : (hit ? 2 : 0);
    var L = lean;
    var sh = atk ? -2 : 0;
    var sx = -12 + sh;

    /* robe, flaring to the hem */
    var robeTop = -21, robeBot = -1;
    for (var dy = robeTop; dy <= robeBot; dy++) {
      var prog = (dy - robeTop) / (robeBot - robeTop);
      var half = Math.round(4 + prog * 6);
      var x0 = -half + L, x1 = half + L;
      if (dy <= -3) {
        R(x0, dy, x1 - x0 + 1, 1, O);
        R(x0 + 1, dy, x1 - x0 - 1, 1, ROBE);
        if (dy <= -4) {
          R(x0 + 1, dy, 1, 1, RHI);
          if (prog > 0.35) R(x0 + 2, dy, 1, 1, RHI);
          R(x1 - 1, dy, 1, 1, RLO);
        } else {
          R(x0 + 1, dy, x1 - x0 - 1, 1, GOLD);
          R(x0 + 2, dy, Math.max(1, Math.floor((x1 - x0) / 2)), 1, GH);
        }
        if (dy === -12 || dy === -7) R(x0 + 2, dy, Math.max(1, x1 - x0 - 4), 1, RDK);
      } else {
        R(x0, dy, x1 - x0 + 1, 1, O);
        R(x0 + 1, dy, x1 - x0 - 1, 1, RDK);
      }
    }
    R(-9 + L, -3, 19, 1, GOLD);
    R(-6 + L, -3, 9, 1, GH);
    R(-10 + L, -2, 20, 1, RDK);
    R(-6 + L, -1, 4, 1, WOODD);
    R(3 + L, -1, 4, 1, WOODD);
    /* sash and robe trim */
    R(-5 + L, -14, 11, 2, CL);
    R(-5 + L, -14, 5, 1, CYAN);
    R(2 + L, -13, 4, 1, CD);
    R(2 + L, -12, 2, 3, CL);
    R(3 + L, -10, 1, 2, CD);
    R(-1 + L, -21, 3, 3, SKD);

    /* staff */
    if (atk) {
      /* raised, thrust staff */
      R(sx - 2, -28, 5, 28, O);
      R(sx - 1, -27, 2, 27, WOOD);
      R(sx - 1, -26, 1, 24, WOODL);
      R(sx - 2, -15, 4, 1, GOLD); R(sx - 2, -3, 4, 2, GOLD);
      /* orb */
      R(sx - 3, -29, 6, 5, O);
      R(sx - 2, -28, 4, 4, CL); R(sx - 2, -28, 2, 2, CYAN); R(sx - 1, -27, 1, 2, '#ffffff');
      R(sx - 4, -27, 1, 2, CYAN); R(sx + 3, -27, 1, 2, CL);
    } else {
      R(sx - 2, -28, 5, 28, O);
      R(sx - 1, -27, 2, 27, WOOD);
      R(sx - 1, -26, 1, 24, WOODL);
      R(sx - 2, -15, 4, 1, GOLD); R(sx - 2, -4, 4, 2, GOLD);
      /* orb */
      R(sx - 3, -29, 6, 5, O);
      R(sx - 2, -28, 4, 4, CL); R(sx - 2, -28, 2, 2, CYAN); R(sx - 1, -27, 1, 2, '#ffffff');
    }

    /* arm holding the staff */
    if (atk) {
      R(-10 + L, -19, 7, 4, O); R(-9 + L, -18, 6, 2, ROBE);
      R(-12 + L, -18, 4, 3, SKIN); R(-12 + L, -17, 3, 1, SKD);
    } else if (hit) {
      R(-9 + L, -23, 4, 6, ROBE); R(-9 + L, -24, 3, 2, RHI); R(-10 + L, -25, 3, 2, SKIN);
      R(4 + L, -23, 4, 6, RLO); R(4 + L, -24, 3, 2, ROBE); R(5 + L, -25, 3, 2, SKIN);
    } else {
      R(-9 + L, -19, 6, 4, ROBE); R(-9 + L, -19, 2, 3, RHI);
      R(-11 + L, -17, 3, 3, SKIN); R(-11 + L, -16, 2, 1, SKD);
    }

    /* head, beard and pointed hat */
    R(-1 + L, -22, 4, 2, SKD);
    R(-6 + L, -26, 7, 6, O);
    R(-5 + L, -26, 5, 5, SKIN);
    R(-5 + L, -26, 1, 5, SKD);
    R(-3 + L, -25, 1, 2, O);
    R(-2 + L, -25, 1, 1, CYAN);
    R(-7 + L, -23, 2, 2, SKIN);
    R(-6 + L, -22, 4, 3, HAIR);
    R(-5 + L, -22, 4, 1, '#ffffff');
    R(-6 + L, -20, 3, 1, HD);
    R(-1 + L, -25, 1, 4, HAIR);
    /* hat brim + crown */
    R(-10 + L, -27, 16, 2, O);
    R(-9 + L, -27, 14, 1, ROBE);
    R(-9 + L, -27, 8, 1, RHI);
    R(-6 + L, -29, 10, 2, O);
    R(-5 + L, -29, 8, 1, ROBE);
    R(-5 + L, -29, 5, 1, RHI);
    R(2 + L, -29, 2, 1, GOLD);
    R(-6 + L, -28, 9, 1, GOLD);
    R(-1 + L, -27, 2, 1, GD);
    if (hit) {
      R(-4 + L, -25, 1, 1, O); R(-3 + L, -24, 1, 1, O); R(-5 + L, -25, 1, 1, O);
    }
  }

  function drawRowanActor(g, cx, fy, pose) {
    var hit = pose === 'hit';
    var O = hit ? '#3f3a34' : '#1a1c22';
    var GREEN = hit ? '#f0e6c0' : '#3f8f56', GHI = hit ? '#ffffff' : '#6cc47c', GLO = hit ? '#cdbb8a' : '#28613e';
    var HOOD = hit ? '#ffe0b0' : '#b85a32', HHI = hit ? '#fff8e0' : '#e88552', HD = hit ? '#c9a070' : '#7a3520';
    var SKIN = hit ? '#fff2d2' : '#f2c59a', SKD = hit ? '#e2c192' : '#c98f68';
    var CREAM = hit ? '#ffffff' : '#f1dfb2', CHI = '#ffffff', CLO = hit ? '#e0cda0' : '#cdb98a', SM = hit ? '#ffffff' : '#d8eef5';
    var RED = hit ? '#ffe6b0' : '#d8343e', RHI = hit ? '#ffffff' : '#ff6a55';
    var WOOD = hit ? '#ffe0b0' : '#a2683d', WOODL = hit ? '#fff2d0' : '#d99c5c', WOODD = hit ? '#c9a070' : '#6b432b';
    var GOLD = hit ? '#fff8d0' : '#ffd05a', BOOT = hit ? '#e0bd85' : '#5c3a2c', BOOTH = hit ? '#fff0c8' : '#8a5a3c';
    function R(dx, dy, w, h, c) { rect(g, cx + dx, fy + dy, w, h, c); }

    if (pose === 'down') {
      R(-8, -6, 18, 5, O); R(-7, -5, 16, 3, GREEN); R(-5, -5, 7, 2, GHI); R(4, -4, 5, 2, GLO);
      R(-3, -7, 7, 2, CREAM); R(-1, -6, 5, 1, CLO); R(3, -7, 3, 2, RED);
      R(-12, -8, 7, 6, O); R(-11, -7, 5, 4, SKIN); R(-12, -10, 7, 4, HOOD); R(-10, -10, 4, 1, HHI);
      R(-10, -6, 1, 1, O); R(-8, -6, 1, 1, O); R(-11, -4, 4, 1, SKD);
      R(-6, -3, 6, 3, GREEN); R(-6, -3, 5, 1, GHI); R(-6, -1, 5, 1, BOOT);
      R(-16, -5, 14, 2, O); R(-16, -4, 13, 1, WOOD); R(-15, -3, 10, 1, WOODL); R(-17, -6, 2, 2, WOODD); R(-3, -6, 2, 2, WOODD);
      R(-15, -5, 1, 4, CREAM); R(-1, -5, 1, 4, CREAM);
      R(6, -8, 5, 5, BOOT); R(7, -8, 3, 4, CLO); R(7, -9, 1, 3, RED); R(9, -9, 1, 3, GOLD);
      return;
    }

    var atk = pose === 'attack';
    var lean = atk ? -2 : (hit ? 2 : 0);
    var L = lean;

    /* quiver with fletching behind the shoulder */
    if (!atk) {
      R(4 + L, -24, 5, 11, O);
      R(5 + L, -23, 3, 9, BOOT);
      R(5 + L, -23, 1, 8, BOOTH);
      R(6 + L, -21, 2, 1, GOLD);
      R(5 + L, -28, 1, 5, CREAM); R(7 + L, -29, 1, 6, RED); R(8 + L, -27, 1, 4, GOLD);
    } else {
      R(5 + L, -24, 5, 10, O);
      R(6 + L, -23, 3, 8, BOOT);
      R(6 + L, -23, 1, 7, BOOTH);
      R(6 + L, -28, 1, 5, CREAM); R(8 + L, -29, 1, 5, RED);
    }

    /* legs and boots */
    if (atk) {
      R(-8, -11, 4, 7, GREEN); R(-8, -11, 1, 6, GHI); R(-9, -4, 5, 4, BOOT); R(-9, -4, 5, 1, BOOTH); R(-9, -1, 5, 1, O);
      R(2, -11, 4, 7, GLO); R(4, -11, 2, 7, GLO); R(2, -4, 5, 4, BOOT); R(2, -4, 5, 1, BOOTH); R(2, -1, 5, 1, O);
    } else if (hit) {
      R(-3, -10, 4, 6, GREEN); R(-3, -10, 1, 6, GHI); R(-4, -4, 5, 4, BOOT); R(-4, -4, 5, 1, BOOTH); R(-4, -1, 5, 1, O);
      R(3, -10, 4, 6, GLO); R(5, -10, 2, 6, GLO); R(3, -4, 5, 4, BOOT); R(3, -4, 5, 1, BOOTH); R(3, -1, 5, 1, O);
    } else {
      R(-5, -11, 4, 7, GREEN); R(-5, -11, 1, 6, GHI);
      R(1, -11, 4, 7, GLO); R(3, -11, 2, 6, GLO);
      R(-6, -4, 5, 4, BOOT); R(-6, -4, 5, 1, BOOTH); R(-6, -1, 5, 1, O);
      R(1, -4, 5, 4, BOOT); R(1, -4, 5, 1, BOOTH); R(1, -1, 5, 1, O);
    }

    /* torso: green tunic, cream trim, red scarf, leather strap */
    R(-6 + L, -21, 12, 11, O);
    R(-5 + L, -20, 10, 9, GREEN);
    R(-5 + L, -20, 2, 8, GHI);
    R(3 + L, -20, 2, 8, GLO);
    R(-2 + L, -20, 4, 2, SKIN);
    R(-6 + L, -20, 12, 1, RED); R(-5 + L, -20, 9, 1, RHI); R(2 + L, -19, 3, 1, RED);
    R(-4 + L, -18, 2, 2, BOOT); R(-2 + L, -16, 2, 3, BOOTH); R(0 + L, -13, 2, 2, BOOT);
    R(-6 + L, -12, 12, 2, '#2a2320');
    R(-5 + L, -12, 10, 1, BOOTH);
    R(-1 + L, -12, 3, 2, GOLD);
    R(-5 + L, -11, 10, 1, GLO);
    /* left shoulder cap */
    R(-7 + L, -21, 3, 2, GREEN); R(-7 + L, -21, 2, 1, GHI);

    /* head with green hood and auburn hair */
    R(-1 + L, -22, 4, 2, SKD);
    R(-6 + L, -24, 7, 6, O);
    R(-5 + L, -24, 6, 5, SKIN);
    R(-5 + L, -24, 1, 5, SKD);
    R(-3 + L, -23, 1, 2, O);
    R(-2 + L, -23, 1, 1, SM);
    R(-6 + L, -22, 1, 2, SKIN);
    R(-4 + L, -20, 3, 1, SKD);
    R(-6 + L, -26, 8, 3, HOOD); R(-6 + L, -26, 5, 1, HHI); R(1 + L, -26, 2, 3, HD);
    R(-5 + L, -25, 3, 1, HOOD); R(-5 + L, -25, 2, 1, HHI);
    R(-1 + L, -28, 5, 3, HOOD); R(0 + L, -28, 3, 1, HHI); R(2 + L, -27, 2, 2, HD);
    R(-4 + L, -24, 3, 1, HOOD); R(-4 + L, -24, 2, 1, HD);

    /* bow and arrow */
    if (atk) {
      /* arrow nocked and drawn */
      R(-18, -18, 10, 1, CREAM); R(-18, -17, 9, 1, CREAM);
      R(-18, -18, 2, 2, SM); R(-18, -19, 1, 3, CHI);
      R(-8, -18, 2, 2, RED); R(-7, -17, 1, 2, RHI);
      /* bow */
      R(-13, -25, 3, 2, O); R(-14, -23, 2, 4, O); R(-15, -19, 2, 7, O); R(-14, -12, 2, 5, O); R(-13, -7, 3, 2, O);
      R(-13, -24, 2, 2, WOODL); R(-14, -22, 1, 4, WOOD); R(-15, -18, 1, 6, WOOD); R(-15, -14, 1, 3, WOODD);
      R(-14, -11, 1, 4, WOOD); R(-13, -7, 2, 1, WOODL);
      R(-10, -24, 1, 19, '#e6dcc0');
      /* drawing arm */
      R(-10 + L, -19, 6, 3, GREEN); R(-10 + L, -19, 2, 2, GHI);
      R(-7 + L, -18, 3, 3, SKIN); R(-8 + L, -18, 2, 1, SKD);
      R(1 + L, -18, 3, 3, CREAM);
    } else if (hit) {
      /* bow tilted in a loose hand */
      R(-14, -23, 2, 4, O); R(-15, -20, 2, 5, O); R(-14, -15, 2, 4, O);
      R(-14, -22, 1, 4, WOOD); R(-15, -19, 1, 4, WOOD); R(-14, -14, 1, 3, WOODD);
      R(-12, -23, 1, 11, '#e6dcc0');
      R(-10 + L, -18, 5, 4, GREEN); R(-11 + L, -18, 3, 3, SKIN);
    } else {
      /* bow held out front, string vertical */
      R(-12, -25, 3, 2, O); R(-14, -23, 2, 3, O); R(-15, -20, 2, 6, O); R(-14, -14, 2, 5, O); R(-12, -9, 3, 2, O); R(-11, -7, 2, 2, O);
      R(-12, -24, 2, 2, WOODL); R(-14, -22, 1, 3, WOOD); R(-15, -19, 1, 5, WOOD); R(-15, -15, 1, 2, WOODD);
      R(-14, -13, 1, 4, WOOD); R(-12, -9, 2, 1, WOODL);
      R(-10, -24, 1, 17, '#e6dcc0');
      /* front arm and hand */
      R(-10 + L, -19, 6, 4, GREEN); R(-10 + L, -19, 2, 3, GHI);
      R(-11 + L, -18, 4, 3, SKIN); R(-11 + L, -17, 3, 1, SKD);
      /* bow grip wrap */
      R(-14, -17, 2, 3, CREAM); R(-14, -16, 2, 1, CLO);
      /* rear hand */
      R(1 + L, -17, 3, 3, SKIN);
    }
  }

  function drawSlimeActor(g, cx, fy, pose) {
    var hit = pose === 'hit';
    var down = pose === 'down';
    var atk = pose === 'attack';
    var O = hit ? '#355044' : (down ? '#173b2e' : '#143a2c');
    var DARK = hit ? '#9bcf9b' : (down ? '#2a6b43' : '#2a7a45');
    var BASE = hit ? '#c8f0b8' : (down ? '#3a8f56' : '#3fae5a');
    var LIGHT = hit ? '#e6ffd8' : (down ? '#57a86b' : '#6bd66d');
    var HI = hit ? '#ffffff' : (down ? '#7cc48a' : '#b8f58a');
    var WHITE = '#ffffff', EYE = hit ? '#3a4a40' : '#10241f';
    var MOUTH = hit ? '#5a3a4c' : '#6a2548', TONGUE = hit ? '#ffd0d8' : '#ff9aa0';
    function R(dx, dy, w, h, c) { rect(g, cx + dx, fy + dy, w, h, c); }

    if (down) {
      var dHalf = [5, 9, 12, 14, 15];
      for (var dk = 0; dk < dHalf.length; dk++) {
        var ddy = -5 + dk;
        var dh = dHalf[dk];
        R(-dh - 1, ddy, dh * 2 + 3, 1, O);
        R(-dh, ddy, dh * 2 + 1, 1, BASE);
        R(-dh, ddy, Math.max(1, Math.round(dh * 0.7)), 1, LIGHT);
        if (dk >= 3) R(2, ddy, Math.max(1, dh - 2), 1, DARK);
      }
      R(-10, -4, 2, 1, EYE); R(-9, -3, 2, 1, EYE); R(-10, -3, 1, 1, EYE); R(-9, -4, 1, 1, EYE);
      R(4, -4, 2, 1, EYE); R(5, -3, 2, 1, EYE); R(4, -3, 1, 1, EYE); R(5, -4, 1, 1, EYE);
      R(-2, -3, 5, 1, MOUTH); R(-1, -2, 3, 1, TONGUE);
      R(-12, -7, 2, 1, LIGHT); R(-13, -9, 1, 1, HI); R(8, -8, 2, 2, LIGHT); R(10, -10, 1, 1, HI);
      return;
    }

    var halves, top, shift;
    if (atk) {
      halves = [2, 4, 6, 9, 12, 14, 15, 16, 16, 16, 16, 16, 15, 14];
      top = -14; shift = 0;
    } else if (hit) {
      halves = [1, 2, 3, 5, 7, 9, 11, 12, 13, 14, 15, 16, 16, 15, 14];
      top = -15; shift = -1;
    } else {
      halves = [1, 2, 3, 4, 6, 8, 9, 10, 11, 12, 13, 14, 14, 15, 15, 15, 14];
      top = -17; shift = 0;
    }
    var n = halves.length;
    for (var k = 0; k < n; k++) {
      var dy = top + k;
      var half = halves[k];
      var x0 = shift - half;
      R(x0 - 1, dy, half * 2 + 3, 1, O);
      R(x0, dy, half * 2 + 1, 1, BASE);
      if (half >= 2) {
        R(x0, dy, Math.max(1, Math.round(half * 0.72)), 1, LIGHT);
        if (half >= 4 && k < n * 0.55) R(x0 + 1, dy, Math.max(1, Math.round(half * 0.32)), 1, HI);
      }
      if (k >= n - 2) R(x0, dy, half * 2 + 1, 1, DARK);
      if (k >= n - 1) R(x0 + 2, dy, Math.max(1, half * 2 - 5), 1, O);
    }
    /* face on the right, looking at the party */
    if (atk) {
      R(2, -9, 4, 3, WHITE); R(3, -9, 2, 2, EYE);
      R(9, -9, 4, 3, WHITE); R(10, -9, 2, 2, EYE);
      R(1, -6, 12, 4, MOUTH); R(2, -5, 10, 2, EYE); R(4, -4, 5, 2, TONGUE); R(2, -3, 2, 1, WHITE); R(10, -3, 2, 1, WHITE);
      R(-5, -12, 3, 1, HI); R(-2, -11, 2, 1, HI);
    } else if (hit) {
      R(1, -11, 4, 3, WHITE); R(2, -11, 2, 1, EYE); R(3, -10, 1, 2, EYE);
      R(8, -11, 4, 3, WHITE); R(9, -11, 2, 1, EYE); R(10, -10, 1, 2, EYE);
      R(4, -7, 5, 2, MOUTH); R(5, -6, 3, 1, TONGUE);
      R(-10, -13, 2, 1, HI); R(11, -12, 2, 1, HI);
    } else {
      R(2, -11, 3, 3, WHITE); R(3, -10, 2, 2, EYE); R(3, -11, 1, 1, WHITE);
      R(8, -11, 3, 3, WHITE); R(9, -10, 2, 2, EYE); R(9, -11, 1, 1, WHITE);
      R(4, -7, 5, 1, EYE); R(5, -6, 4, 1, MOUTH); R(6, -6, 2, 1, TONGUE);
      R(0, -8, 2, 1, LIGHT); R(11, -8, 2, 1, LIGHT);
      R(-7, -14, 3, 1, HI); R(-4, -15, 2, 1, HI);
    }
  }

  function drawRatActor(g, cx, fy, pose) {
    var hit = pose === 'hit';
    var down = pose === 'down';
    var atk = pose === 'attack';
    var O = hit ? '#5a4c48' : '#241a1d';
    var FD = hit ? '#c9b89a' : '#4a3a36', F = hit ? '#e8d8b6' : '#6b5a52', FL = hit ? '#ffffff' : '#9a8373';
    var BELLY = hit ? '#fff2d0' : '#c4b09a', PINK = hit ? '#ffe0d8' : '#f0a0a0', PINKD = hit ? '#e0b8b0' : '#c96b78';
    var EYE = hit ? '#5a3c3c' : '#ff5a4a', NOSE = '#e06a7a', TEETH = '#fff8e8', WHISK = hit ? '#f4ead8' : '#d9c9b8';
    var TAIL = hit ? '#ffe0d8' : '#d98a8a';
    function R(dx, dy, w, h, c) { rect(g, cx + dx, fy + dy, w, h, c); }

    if (down) {
      R(-16, -3, 14, 2, O); R(-15, -3, 12, 1, TAIL); R(-17, -2, 4, 1, PINK);
      ellipse(g, cx - 1, fy - 4, 10, 3, O);
      ellipse(g, cx - 1, fy - 4, 9, 2, F);
      ellipse(g, cx - 3, fy - 5, 5, 1, FL);
      ellipse(g, cx + 8, fy - 4, 6, 3, O);
      ellipse(g, cx + 8, fy - 4, 5, 2, F);
      R(5, -7, 3, 3, PINK); R(11, -7, 3, 3, PINK);
      R(4, -8, 2, 2, PINK); R(12, -6, 2, 2, PINK);
      R(7, -5, 2, 1, EYE); R(8, -4, 1, 1, EYE); R(11, -5, 2, 1, EYE); R(11, -4, 1, 1, EYE);
      R(13, -3, 2, 2, NOSE); R(12, -2, 2, 1, TEETH);
      R(-6, -8, 2, 4, PINK); R(-2, -7, 2, 3, PINK); R(2, -8, 2, 4, PINKD);
      return;
    }

    var hs = atk ? 1 : (hit ? -1 : 0);
    /* tail curling out behind */
    if (hit) {
      R(-15, -12, 4, 1, O); R(-17, -11, 3, 2, O); R(-14, -11, 3, 1, TAIL); R(-16, -10, 2, 1, TAIL); R(-16, -9, 2, 1, PINK);
    } else {
      R(-16, -10, 5, 1, O); R(-17, -9, 2, 2, O); R(-16, -7, 4, 2, O); R(-14, -6, 4, 2, O);
      R(-15, -10, 4, 1, TAIL); R(-17, -8, 2, 2, PINK); R(-16, -7, 3, 1, TAIL); R(-13, -6, 3, 1, PINK); R(-12, -5, 3, 1, TAIL);
    }
    /* legs */
    if (atk) {
      R(-10, -7, 4, 4, FD); R(-12, -3, 5, 3, O); R(-11, -3, 4, 2, PINK);
      R(2, -7, 4, 4, F); R(4, -3, 5, 3, O); R(5, -3, 4, 2, PINK);
      R(8, -6, 3, 4, FD); R(9, -2, 4, 2, PINK);
    } else {
      R(-8, -7, 4, 5, FD); R(-9, -2, 4, 2, O); R(-8, -2, 3, 1, PINK); R(-9, -1, 4, 1, O);
      R(3, -7, 4, 5, F); R(2, -2, 4, 2, O); R(3, -2, 3, 1, PINK); R(2, -1, 4, 1, O);
    }
    /* body */
    var bx = hs;
    ellipse(g, cx - 2 + bx, fy - 8, 10, 5, O);
    ellipse(g, cx - 2 + bx, fy - 8, 9, 4, F);
    ellipse(g, cx - 4 + bx, fy - 9, 5, 2, FL);
    ellipse(g, cx - 1 + bx, fy - 5, 6, 2, BELLY);
    R(-7 + bx, -5, 7, 1, FD);
    /* head */
    var hx = bx + (atk ? 1 : 0);
    ellipse(g, cx + 7 + hx, fy - 9, 6, 5, O);
    ellipse(g, cx + 7 + hx, fy - 9, 5, 4, F);
    ellipse(g, cx + 8 + hx, fy - 10, 3, 2, FL);
    /* ears */
    R(4 + hx, -17, 4, 4, O); R(5 + hx, -16, 2, 3, PINK); R(5 + hx, -15, 1, 1, PINKD);
    R(1 + hx, -16, 3, 3, O); R(2 + hx, -15, 2, 2, PINKD);
    /* face, eye, snout */
    if (atk) {
      R(9 + hx, -11, 2, 2, EYE); R(10 + hx, -11, 1, 1, O);
      R(11 + hx, -10, 4, 4, O); R(11 + hx, -9, 3, 2, FL); R(14 + hx, -8, 2, 2, NOSE);
      R(10 + hx, -7, 6, 3, O); R(11 + hx, -6, 4, 2, '#6a2548'); R(12 + hx, -3, 4, 2, TEETH);
      R(4 + hx, -8, 4, 1, WHISK); R(13 + hx, -7, 3, 1, WHISK);
    } else if (hit) {
      R(8 + hx, -12, 3, 2, EYE); R(9 + hx, -11, 1, 2, O); R(7 + hx, -12, 1, 1, EYE);
      R(10 + hx, -10, 4, 3, O); R(10 + hx, -9, 3, 2, FL); R(13 + hx, -8, 2, 2, NOSE);
      R(10 + hx, -6, 3, 2, TEETH); R(4 + hx, -8, 4, 1, WHISK);
    } else {
      R(9 + hx, -11, 2, 2, EYE); R(10 + hx, -11, 1, 1, O);
      R(11 + hx, -10, 4, 3, O); R(11 + hx, -9, 3, 2, FL); R(14 + hx, -8, 2, 2, NOSE); R(15 + hx, -8, 1, 1, '#ffd0d0');
      R(12 + hx, -7, 2, 2, TEETH); R(11 + hx, -5, 4, 1, '#5a2a2e');
      R(4 + hx, -8, 4, 1, WHISK); R(13 + hx, -8, 4, 1, WHISK); R(13 + hx, -7, 3, 1, WHISK);
    }
    if (hit) {
      R(-12, -14, 2, 1, '#ffffff'); R(-14, -13, 1, 1, '#ffffff');
    }
  }

  function drawBatActor(g, cx, fy, pose) {
    var hit = pose === 'hit';
    var down = pose === 'down';
    var atk = pose === 'attack';
    var O = hit ? '#5a4a70' : '#1a1028';
    var WD = hit ? '#d8c8e8' : '#3a2564', W = hit ? '#f0e2ff' : '#5a3c9c', WL = hit ? '#ffffff' : '#8a62d8';
    var BD = hit ? '#b8a4cc' : '#2a1a44', B = hit ? '#e6d8f4' : '#4b2f89', BL = hit ? '#ffffff' : '#7b4fc4', FUR = hit ? '#fff6e0' : '#b48af0';
    var EYE = '#ffe15c', EHI = '#fff8b0', PUP = hit ? '#6a4a4a' : '#2a140d', FANG = '#fff6e0', EARIN = hit ? '#ffe0e8' : '#8a62d8';
    function R(dx, dy, w, h, c) { rect(g, cx + dx, fy + dy, w, h, c); }

    if (down) {
      /* crumpled wings on the ground */
      R(-17, -4, 15, 3, O); R(-16, -4, 13, 2, W); R(-15, -3, 7, 1, WL); R(-7, -6, 4, 4, O); R(-6, -5, 2, 3, WD);
      R(2, -4, 15, 3, O); R(2, -4, 14, 2, W); R(6, -3, 7, 1, WL);
      R(-7, -5, 14, 4, O); R(-6, -4, 12, 2, B); R(-4, -4, 6, 1, BL);
      R(-3, -8, 7, 4, O); R(-2, -7, 5, 3, B);
      R(-2, -10, 2, 3, O); R(2, -9, 2, 3, O); R(-2, -9, 1, 2, EARIN); R(2, -8, 1, 2, EARIN);
      R(0, -6, 2, 1, EYE); R(2, -6, 2, 1, EYE); R(-1, -4, 1, 2, FANG); R(2, -4, 1, 2, FANG);
      return;
    }

    var shift = atk ? 1 : 0;
    var flap = atk ? 2 : 0;
    /* left wing */
    for (var lk = 0; lk < 13; lk++) {
      var ldy = -17 + lk - (atk ? 1 : 0);
      var lx;
      if (atk) {
        lx = -3 - Math.round(Math.sin(lk / 12 * Math.PI) * 11);
        if (lk > 9) lx += (lk - 9) * 2;
      } else {
        lx = -3 - Math.round(Math.sin(lk / 12 * Math.PI) * 14);
      }
      lx = Math.max(-17, lx);
      if (lk <= 11) {
        rect(g, cx + lx - 1, fy + ldy, -2 - (lx - 1) + 1, 1, O);
        rect(g, cx + lx, fy + ldy, -4 - lx + 1, 1, ldy < -12 ? WL : (ldy < -8 ? W : WD));
        if (lk === 2 || lk === 5 || lk === 8) rect(g, cx + lx + 2, fy + ldy, 2, 1, O);
      }
    }
    /* right wing */
    for (var rk = 0; rk < 13; rk++) {
      var rdy = -17 + rk - (atk ? 1 : 0);
      var rx;
      if (atk) {
        rx = 3 + Math.round(Math.sin(rk / 12 * Math.PI) * 13);
        if (rk > 9) rx -= (rk - 9) * 2;
      } else {
        rx = 3 + Math.round(Math.sin(rk / 12 * Math.PI) * 13);
      }
      rx = Math.min(16, rx);
      if (rk <= 11) {
        rect(g, cx + 3, fy + rdy, rx - 3 + 2, 1, O);
        rect(g, cx + 3, fy + rdy, rx - 3 + 1, 1, rdy < -12 ? WL : (rdy < -8 ? W : WD));
        if (rk === 2 || rk === 5 || rk === 8) rect(g, cx + rx - 3, fy + rdy, 2, 1, O);
      }
    }
    /* body */
    var bx = shift;
    R(-4 + bx, -13, 9, 9, O); R(-3 + bx, -12, 7, 7, B); R(-3 + bx, -12, 3, 5, BL); R(1 + bx, -8, 3, 3, BD);
    R(-1 + bx, -9, 3, 3, FUR); R(-1 + bx, -9, 2, 1, '#e6d0ff');
    /* head and big ears */
    R(-2 + bx, -15, 9, 7, O); R(-1 + bx, -14, 7, 5, B); R(0 + bx, -14, 3, 3, BL);
    R(0 + bx, -18, 3, 4, O); R(1 + bx, -17, 1, 3, EARIN);
    R(4 + bx, -18, 3, 4, O); R(5 + bx, -17, 1, 3, EARIN);
    R(3 + bx, -13, 2, 2, EYE); R(3 + bx, -13, 1, 1, EHI);
    R(6 + bx, -13, 2, 2, EYE); R(6 + bx, -13, 1, 1, EHI);
    if (hit) {
      R(3 + bx, -13, 2, 1, PUP); R(3 + bx, -12, 1, 1, PUP); R(6 + bx, -13, 2, 1, PUP); R(7 + bx, -12, 1, 1, PUP);
      R(4 + bx, -10, 4, 2, O);
    } else if (atk) {
      R(3 + bx, -13, 1, 2, PUP); R(6 + bx, -13, 1, 2, PUP);
      R(3 + bx, -10, 6, 3, O); R(4 + bx, -9, 4, 2, '#6a2548');
      R(4 + bx, -8, 1, 2, FANG); R(7 + bx, -8, 1, 2, FANG);
    } else {
      R(3 + bx, -13, 1, 2, PUP); R(6 + bx, -13, 1, 2, PUP);
      R(4 + bx, -10, 4, 1, O); R(5 + bx, -11, 2, 1, FUR);
      R(4 + bx, -9, 1, 2, FANG); R(7 + bx, -9, 1, 2, FANG);
      R(3 + bx, -9, 1, 1, FANG);
    }
    /* little feet on the ground */
    R(-3 + bx, -4, 2, 4, O); R(-2 + bx, -3, 1, 2, BD); R(1 + bx, -4, 2, 4, O); R(2 + bx, -3, 1, 2, BD);

    if (hit) {
      R(-12, -13, 2, 1, '#ffffff'); R(11, -15, 2, 1, '#ffffff'); R(-9, -16, 1, 1, '#ffffff');
    }
  }

  function drawActor(g, id, x, y, pose) {
    if (!g || typeof g.fillRect !== 'function') return;
    x = Math.round(Number(x) || 0);
    y = Math.round(Number(y) || 0);
    var p = (pose === 'attack' || pose === 'hit' || pose === 'down') ? pose : 'idle';
    switch (id) {
      case 'aldric': drawAldricActor(g, x, y, p); break;
      case 'mira': drawMiraActor(g, x, y, p); break;
      case 'orin': drawOrinActor(g, x, y, p); break;
      case 'rowan': drawRowanActor(g, x, y, p); break;
      case 'green_slime': drawSlimeActor(g, x, y, p); break;
      case 'wild_rat': drawRatActor(g, x, y, p); break;
      case 'night_bat': drawBatActor(g, x, y, p); break;
      default: break;
    }
  }

  /* ------------------------------------------------------------------ *
   *  Duel state, input and log-driven animation
   * ------------------------------------------------------------------ */
  var SEED = 20260624;
  var MENU_ACTIONS = ['attack', 'defend', 'skill', 'potion', 'auto', 'escape'];
  var ENEMY_POS = [{ x: 34, y: 132 }, { x: 68, y: 132 }, { x: 103, y: 132 }];
  var HERO_POS = [{ x: 150, y: 132 }, { x: 176, y: 132 }, { x: 202, y: 132 }, { x: 228, y: 132 }];
  var ENEMY_TOP = { green_slime: 18, wild_rat: 18, night_bat: 20 };
  var HERO_TOP = 30;
  var duel = null;

  function cloneState(s) {
    return {
      seed: s.seed, rng: s.rng, round: s.round, status: s.status,
      gold: s.gold, xp: s.xp, rewardsPaid: s.rewardsPaid, potions: s.potions,
      heroes: s.heroes.map(function (h) {
        return {
          id: h.id, name: h.name, className: h.className, index: h.index,
          hp: h.hp, maxHp: h.maxHp, mp: h.mp, maxMp: h.maxMp,
          skill: h.skill, skillCost: h.skillCost,
          alive: h.alive, defending: h.defending, protectTarget: h.protectTarget
        };
      }),
      enemies: s.enemies.map(function (e) {
        return {
          id: e.id, name: e.name, index: e.index,
          hp: e.hp, maxHp: e.maxHp, weakness: e.weakness,
          alive: e.alive
        };
      })
    };
  }

  function firstLivingHero(s) {
    for (var i = 0; i < s.heroes.length; i++) if (s.heroes[i].alive) return i;
    return 0;
  }

  function heroByIndex(d, i) { return d.battle.heroes[i]; }
  function heroByName(d, name) {
    for (var i = 0; i < d.battle.heroes.length; i++) if (d.battle.heroes[i].name === name) return i;
    return -1;
  }
  function enemyByName(d, name) {
    for (var i = 0; i < d.battle.enemies.length; i++) if (d.battle.enemies[i].name === name) return i;
    return -1;
  }
  function enemyShortName(d, idx) {
    var e = d.battle.enemies[idx];
    if (!e) return 'FOE';
    if (e.id === 'green_slime') return 'SLIME';
    if (e.id === 'wild_rat') return 'RAT';
    if (e.id === 'night_bat') return 'BAT';
    return e.name.toUpperCase();
  }
  function heroShortName(d, idx) {
    var h = d.battle.heroes[idx];
    return h ? h.name.toUpperCase() : 'ALLY';
  }

  function wrapText(text, max) {
    var words = String(text == null ? '' : text).split(/\s+/);
    var lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
      var w = words[i];
      if (w.length > max) {
        if (cur) { lines.push(cur); cur = ''; }
        while (w.length > max) { lines.push(w.slice(0, max)); w = w.slice(max); }
        cur = w;
        continue;
      }
      if (!cur) cur = w;
      else if (cur.length + 1 + w.length <= max) cur += ' ' + w;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (!lines.length) lines.push('');
    if (lines.length > 2) {
      var rest = lines.slice(1).join(' ');
      lines = [lines[0], rest.slice(0, max)];
    }
    return lines;
  }

  function actionIndex(action) {
    for (var i = 0; i < MENU_ACTIONS.length; i++) if (MENU_ACTIONS[i] === action) return i;
    return 0;
  }

  function skillLabel(hero) {
    var name = String(hero.skill || 'Skill').toUpperCase();
    if (hero.skillCost > 0) return name + ' ' + hero.skillCost + 'MP';
    return name;
  }

  function canUseAction(d, hero, action) {
    var s = d.battle;
    var livingFoes = s.enemies.filter(function (e) { return e.alive; });
    var livingAllies = s.heroes.filter(function (h) { return h.alive; });
    if (action === 'attack') return livingFoes.length > 0;
    if (action === 'defend' || action === 'auto' || action === 'escape') return true;
    if (action === 'potion') {
      return s.potions > 0 && livingAllies.some(function (h) { return h.hp < h.maxHp; });
    }
    if (action === 'skill') {
      if (hero.id === 'aldric') return livingAllies.some(function (h) { return h.index !== hero.index; });
      if (hero.id === 'mira') return hero.mp >= hero.skillCost && livingAllies.some(function (h) { return h.hp < h.maxHp; });
      if (hero.id === 'orin') return hero.mp >= hero.skillCost && livingFoes.length > 0;
      if (hero.id === 'rowan') return livingFoes.length > 0;
    }
    return false;
  }

  function unavailableHint(d, hero, action) {
    var s = d.battle;
    if (action === 'potion') {
      if (s.potions <= 0) return ['NO POTIONS REMAIN.', 'CHOOSE ANOTHER COMMAND.'];
      return ['NO WOUNDED ALLY.', 'POTIONS HEAL ONLY THE HURT.'];
    }
    if (action === 'skill') {
      if ((hero.id === 'mira' || hero.id === 'orin') && hero.mp < hero.skillCost) {
        return [hero.name.toUpperCase() + ' LACKS MP FOR ' + String(hero.skill).toUpperCase() + '.', 'A FEW MP ARE NEEDED.'];
      }
      if (hero.id === 'aldric') return ['NO ALLY TO PROTECT.', 'PROTECT SHIELDS A FRIEND.'];
      if (hero.id === 'mira') return ['NO WOUNDED ALLY.', 'HEAL NEEDS A HURT FRIEND.'];
      return ['NO TARGET FOR ' + String(hero.skill).toUpperCase() + '.', 'THE FOES ARE GONE.'];
    }
    if (action === 'attack') return ['NO FOE TO STRIKE.', ''];
    return ['NOT AVAILABLE.', ''];
  }

  function getTargetInfo(d, action, hero) {
    var s = d.battle;
    if (action === 'attack') {
      return { side: 'enemy', cands: s.enemies.filter(function (e) { return e.alive; }).map(function (e) { return e.index; }) };
    }
    if (action === 'skill') {
      if (hero.id === 'aldric') {
        return { side: 'hero', cands: s.heroes.filter(function (h) { return h.alive && h.index !== hero.index; }).map(function (h) { return h.index; }) };
      }
      if (hero.id === 'mira') {
        return { side: 'hero', cands: s.heroes.filter(function (h) { return h.alive && h.hp < h.maxHp; }).map(function (h) { return h.index; }) };
      }
      return { side: 'enemy', cands: s.enemies.filter(function (e) { return e.alive; }).map(function (e) { return e.index; }) };
    }
    if (action === 'potion') {
      return { side: 'hero', cands: s.heroes.filter(function (h) { return h.alive && h.hp < h.maxHp; }).map(function (h) { return h.index; }) };
    }
    return { side: 'enemy', cands: [] };
  }

  function menuDescription(d, hero, action) {
    if (action === 'attack') return 'STRIKE A FOE.';
    if (action === 'defend') return 'BRACE FOR THE TIDE.';
    if (action === 'skill') {
      if (hero.id === 'aldric') return 'PROTECT AN ALLY.';
      if (hero.id === 'mira') return 'HEAL ALLY. COSTS ' + hero.skillCost + ' MP.';
      if (hero.id === 'orin') return 'FIRE A FOE. COSTS ' + hero.skillCost + ' MP.';
      return 'LOOSE TWO ARROWS.';
    }
    if (action === 'potion') return 'POTIONS X' + d.battle.potions + ' - HEAL ALLY.';
    if (action === 'auto') return 'FILL ALL ORDERS.';
    return 'LEAVE THE FIGHT.';
  }

  function autoCommand(d, i) {
    var s = d.battle, h = s.heroes[i];
    var foes = s.enemies.filter(function (e) { return e.alive; });
    var allies = s.heroes.filter(function (x) { return x.alive; });
    var firstFoe = foes.length ? foes[0].index : 0;
    var hurtRatio = function (a, b) { return (a.hp / a.maxHp) - (b.hp / b.maxHp); };
    if (h.id === 'aldric') {
      var ward = allies.filter(function (x) { return x.index !== h.index && x.hp < x.maxHp * 0.72; }).sort(hurtRatio)[0];
      if (ward) return { action: 'skill', target: ward.index };
      return { action: 'attack', target: firstFoe };
    }
    if (h.id === 'mira') {
      var hurt = allies.filter(function (x) { return x.hp < x.maxHp * 0.68; }).sort(hurtRatio)[0];
      if (hurt && h.mp >= h.skillCost) return { action: 'skill', target: hurt.index };
      return { action: 'attack', target: firstFoe };
    }
    if (h.id === 'orin') {
      if (h.mp >= h.skillCost && foes.length) {
        var slime = foes.filter(function (e) { return e.weakness === 'fire'; })[0];
        return { action: 'skill', target: (slime || foes[0]).index };
      }
      return { action: 'attack', target: firstFoe };
    }
    if (h.id === 'rowan') {
      if (foes.length) {
        var weakest = foes.slice().sort(function (a, b) { return a.hp - b.hp; })[0];
        return { action: 'skill', target: weakest.index };
      }
      return { action: 'attack', target: firstFoe };
    }
    return { action: 'attack', target: firstFoe };
  }

  function autoFill(d) {
    for (var i = 0; i < d.battle.heroes.length; i++) {
      var h = d.battle.heroes[i];
      if (!h.alive) { d.commands[i] = null; continue; }
      if (!d.commands[i]) d.commands[i] = autoCommand(d, i);
    }
    d.stage = 'review';
    d.hint = null;
    d.active = firstLivingHero(d.battle);
    d.pendingAction = null;
  }

  function sanitizeCommands(d) {
    var s = d.battle;
    var livingFoes = s.enemies.filter(function (e) { return e.alive; }).map(function (e) { return e.index; });
    var out = [];
    for (var i = 0; i < s.heroes.length; i++) {
      var h = s.heroes[i];
      if (!h.alive) { out[i] = { action: 'attack', target: livingFoes.length ? livingFoes[0] : 0 }; continue; }
      var c = d.commands[i];
      if (!c || !c.action || MENU_ACTIONS.indexOf(c.action) < 0 || c.action === 'auto') {
        c = { action: 'attack', target: livingFoes.length ? livingFoes[0] : 0 };
      }
      if (c.action === 'defend' || c.action === 'escape') {
        out[i] = { action: c.action };
        continue;
      }
      if (c.action === 'attack') {
        if (livingFoes.indexOf(c.target) < 0) c.target = livingFoes.length ? livingFoes[0] : 0;
      } else if (c.action === 'skill') {
        var ti = getTargetInfo(d, 'skill', h);
        if (!canUseAction(d, h, 'skill') || ti.cands.indexOf(c.target) < 0) {
          c = { action: 'attack', target: livingFoes.length ? livingFoes[0] : 0 };
        }
      } else if (c.action === 'potion') {
        var pi = getTargetInfo(d, 'potion', h);
        if (!canUseAction(d, h, 'potion') || pi.cands.indexOf(c.target) < 0) {
          c = { action: 'attack', target: livingFoes.length ? livingFoes[0] : 0 };
        }
      }
      out[i] = { action: c.action, target: c.target };
    }
    return out;
  }

  /* -------------------- event parsing -------------------- */
  function parseEvent(raw, d) {
    var line = String(raw == null ? '' : raw);
    var ev = { raw: line, type: 'text', duration: 0.7, impactAt: 0.25, elapsed: 0, applied: false, lines: wrapText(line, 30) };
    var m;
    if ((m = line.match(/^Round (\d+)$/))) {
      ev.type = 'round'; ev.round = Number(m[1]); ev.duration = 0.42; ev.impactAt = 0;
      ev.lines = ['Round ' + m[1]]; ev.col1 = '#ffd35a'; ev.col2 = '#ffd35a';
      return ev;
    }
    if ((m = line.match(/^(.+?) attacks (.+?), but (.+?) intercepts!$/))) {
      ev.type = 'intercept';
      ev.actorSide = 'enemy'; ev.actorIndex = enemyByName(d, m[1]);
      ev.targetSide = 'hero'; ev.targetIndex = heroByName(d, m[2]);
      ev.guardSide = 'hero'; ev.guardIndex = heroByName(d, m[3]);
      ev.duration = 0.78; ev.impactAt = 0.34; ev.lunge = 16;
      ev.lines = wrapText(line, 30); ev.col2 = '#ffd35a';
      return ev;
    }
    if ((m = line.match(/^(.+?) attacks (.+?) for (\d+) damage\.$/))) {
      ev.type = 'attack'; ev.dmg = Number(m[3]);
      var ah = heroByName(d, m[1]), ae = enemyByName(d, m[1]);
      var th = heroByName(d, m[2]), te = enemyByName(d, m[2]);
      if (ah >= 0) { ev.actorSide = 'hero'; ev.actorIndex = ah; }
      else if (ae >= 0) { ev.actorSide = 'enemy'; ev.actorIndex = ae; }
      if (te >= 0) { ev.targetSide = 'enemy'; ev.targetIndex = te; }
      else if (th >= 0) { ev.targetSide = 'hero'; ev.targetIndex = th; }
      ev.duration = ev.actorSide === 'hero' ? 0.86 : 0.82;
      ev.impactAt = 0.44; ev.lunge = ev.actorSide === 'hero' ? 20 : 16;
      if (ev.targetSide === 'enemy' && d.battle.enemies[ev.targetIndex].weakness === 'physical' && ev.actorSide === 'hero') {
        ev.weak = true;
        ev.lines = [m[1] + ' strikes ' + m[2] + '!', 'The blow scares the rat! -' + ev.dmg];
        ev.col2 = '#ffd35a';
      } else {
        ev.lines = wrapText(line, 30);
      }
      return ev;
    }
    if ((m = line.match(/^(.+?) casts Fire on (.+?) for (\d+) damage\.$/))) {
      ev.type = 'fire'; ev.dmg = Number(m[3]);
      ev.actorSide = 'hero'; ev.actorIndex = heroByName(d, m[1]);
      ev.targetSide = 'enemy'; ev.targetIndex = enemyByName(d, m[2]);
      ev.duration = 1.12; ev.impactAt = 0.58; ev.castAt = 0.12; ev.lunge = 5;
      if (ev.targetIndex >= 0 && d.battle.enemies[ev.targetIndex].weakness === 'fire') {
        ev.weak = true;
        ev.lines = [m[1] + ' casts Fire!', 'Fire scorches the slime! -' + ev.dmg];
        if (d.battle.enemies[ev.targetIndex].id !== 'green_slime') ev.lines[1] = 'Fire finds a weakness! -' + ev.dmg;
        ev.col2 = '#ffd35a';
      } else {
        ev.lines = wrapText(line, 30);
      }
      return ev;
    }
    if ((m = line.match(/^(.+?) fires Double Shot at (.+?) for (\d+) damage\.$/))) {
      ev.type = 'shot'; ev.dmg = Number(m[3]);
      ev.actorSide = 'hero'; ev.actorIndex = heroByName(d, m[1]);
      ev.targetSide = 'enemy'; ev.targetIndex = enemyByName(d, m[2]);
      ev.duration = 0.6; ev.impactAt = 0.25; ev.lunge = 8;
      if (ev.targetIndex >= 0 && d.battle.enemies[ev.targetIndex].weakness === 'arrows') {
        ev.weak = true;
        ev.lines = [m[1] + ' fires Double Shot!', 'Arrows strike the bat! -' + ev.dmg];
        ev.col2 = '#ffd35a';
      } else {
        ev.lines = wrapText(line, 30);
      }
      return ev;
    }
    if ((m = line.match(/^(.+?) is defeated\.$/))) {
      ev.type = 'defeat'; ev.duration = 0.66; ev.impactAt = 0.1;
      var dh = heroByName(d, m[1]), de = enemyByName(d, m[1]);
      if (de >= 0) { ev.targetSide = 'enemy'; ev.targetIndex = de; }
      else if (dh >= 0) { ev.targetSide = 'hero'; ev.targetIndex = dh; }
      ev.lines = wrapText(line, 30); ev.col2 = '#ffd35a';
      return ev;
    }
    if ((m = line.match(/^(.+?) casts Heal on (.+?), restoring (\d+) HP\.$/))) {
      ev.type = 'heal'; ev.amt = Number(m[3]);
      ev.actorSide = 'hero'; ev.actorIndex = heroByName(d, m[1]);
      ev.targetSide = 'hero'; ev.targetIndex = heroByName(d, m[2]);
      ev.duration = 0.94; ev.impactAt = 0.36;
      ev.lines = wrapText(line, 30); ev.col2 = '#9ff4b0';
      return ev;
    }
    if ((m = line.match(/^(.+?) uses a Potion on (.+?), restoring (\d+) HP\.$/))) {
      ev.type = 'potion'; ev.amt = Number(m[3]);
      ev.actorSide = 'hero'; ev.actorIndex = heroByName(d, m[1]);
      ev.targetSide = 'hero'; ev.targetIndex = heroByName(d, m[2]);
      ev.duration = 0.94; ev.impactAt = 0.36;
      ev.lines = wrapText(line, 30); ev.col2 = '#9ff4b0';
      return ev;
    }
    if ((m = line.match(/^(.+?) defends\.$/))) {
      ev.type = 'defend'; ev.actorSide = 'hero'; ev.actorIndex = heroByName(d, m[1]);
      ev.duration = 0.58; ev.impactAt = 0.1;
      ev.lines = wrapText(line, 30); ev.col2 = '#7fd6f2';
      return ev;
    }
    if ((m = line.match(/^(.+?) moves to protect (.+)\.$/))) {
      ev.type = 'protect';
      ev.actorSide = 'hero'; ev.actorIndex = heroByName(d, m[1]);
      ev.targetSide = 'hero'; ev.targetIndex = heroByName(d, m[2]);
      ev.duration = 0.8; ev.impactAt = 0.3;
      ev.lines = wrapText(line, 30); ev.col2 = '#7fd6f2';
      return ev;
    }
    if ((m = line.match(/^Victory! Gained (\d+) XP and (\d+) gold\.$/))) {
      ev.type = 'victory'; ev.xp = Number(m[1]); ev.gold = Number(m[2]);
      ev.duration = 1.0; ev.impactAt = 0.1;
      ev.lines = ['Victory! Gained ' + m[1] + ' XP', 'and ' + m[2] + ' gold.'];
      ev.col1 = '#ffd35a'; ev.col2 = '#ffd35a';
      return ev;
    }
    if (/^Defeat\./.test(line)) {
      ev.type = 'defeatmsg'; ev.duration = 0.92; ev.impactAt = 0.1;
      ev.lines = wrapText(line, 30); ev.col1 = '#ff9a7a'; ev.col2 = '#ff9a7a';
      return ev;
    }
    if (/leads the party to safety/.test(line)) {
      ev.type = 'escaped'; ev.duration = 0.95; ev.impactAt = 0.18;
      ev.lines = wrapText(line, 30); ev.col1 = '#ffd35a'; ev.col2 = '#ffd35a';
      return ev;
    }
    if (/tries to escape/.test(line)) {
      ev.type = 'fail'; ev.duration = 0.82; ev.impactAt = 0.12;
      ev.actorSide = 'hero'; ev.actorIndex = heroByName(d, line.split(' ')[0]);
      ev.lines = wrapText(line, 30); ev.col2 = '#ffb07a';
      return ev;
    }
    if (/does not have enough MP|has no ally to protect|No potions remain|cannot use a potion|cannot heal that target/.test(line)) {
      ev.type = 'fail'; ev.duration = 0.82; ev.impactAt = 0.12;
      var fn = line.split(' ')[0];
      ev.actorSide = 'hero'; ev.actorIndex = heroByName(d, fn);
      ev.lines = wrapText(line, 30); ev.col2 = '#ffb07a';
      return ev;
    }
    return ev;
  }

  function pushFloater(d, text, x, y, color, dur, big) {
    d.floaters.push({
      text: String(text), x: x, y: y, color: color || '#f4f0e2',
      age: 0, dur: dur || 0.95, big: !!big
    });
  }

  function randNext(d) {
    d.lcg = (Math.imul(d.lcg, 1664525) + 1013904223) >>> 0;
    return d.lcg / 4294967296;
  }

  function spawnBurst(d, x, y, colors, count, power) {
    for (var i = 0; i < count; i++) {
      var a = randNext(d) * Math.PI * 2;
      var sp = (0.4 + randNext(d) * 0.9) * power;
      d.particles.push({
        x: x + (randNext(d) - 0.5) * 8,
        y: y + (randNext(d) - 0.5) * 6,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 8,
        age: 0, dur: 0.35 + randNext(d) * 0.35,
        color: colors[Math.floor(randNext(d) * colors.length)],
        size: randNext(d) < 0.35 ? 2 : 1
      });
    }
  }

  function targetPos(d, side, index) {
    if (side === 'enemy') {
      var ep = ENEMY_POS[index] || ENEMY_POS[0];
      return { x: ep.x, y: ep.y };
    }
    var hp = HERO_POS[index] || HERO_POS[0];
    return { x: hp.x, y: hp.y };
  }

  function applyEventImpact(d, ev) {
    if (!ev || ev.applied) return;
    ev.applied = true;
    var v = d.view;
    var tp, tx, ty;
    if (ev.type === 'round') {
      v.round = ev.round;
      return;
    }
    if (ev.type === 'intercept') {
      tp = targetPos(d, ev.guardSide, ev.guardIndex);
      pushFloater(d, 'INTERCEPT!', tp.x, tp.y - 34, '#9ff4ff', 0.85);
      spawnBurst(d, tp.x, tp.y - 14, ['#ffffff', '#9ff4ff', '#5fb6cc'], 8, 3.0);
      return;
    }
    if (ev.type === 'attack' || ev.type === 'fire' || ev.type === 'shot') {
      tp = targetPos(d, ev.targetSide, ev.targetIndex);
      var tgt = ev.targetSide === 'enemy' ? v.enemies[ev.targetIndex] : v.heroes[ev.targetIndex];
      if (tgt) {
        tgt.hp = Math.max(0, tgt.hp - ev.dmg);
      }
      var waveCols = ev.type === 'fire'
        ? ['#ff8a2a', '#ffb13b', '#ffd35a', '#fff8d0']
        : (ev.type === 'shot' ? ['#fff2b0', '#ffd35a', '#d99c5c', '#ffffff'] : ['#ffffff', '#ffd0a0', '#ff8a6a', '#ffe884']);
      spawnBurst(d, tp.x + (ev.targetSide === 'enemy' ? 5 : -4), tp.y - 14, waveCols, ev.type === 'fire' ? 16 : 10, ev.type === 'fire' ? 4.6 : 3.4);
      pushFloater(d, '-' + ev.dmg, tp.x + (ev.targetSide === 'enemy' ? 5 : -4), tp.y - 30, ev.weak ? '#fff2b0' : '#ff8a70', 0.95, ev.weak);
      if (ev.weak) {
        pushFloater(d, 'WEAK!', tp.x + (ev.targetSide === 'enemy' ? 2 : -2), tp.y - 40, '#ffd35a', 0.95);
        spawnBurst(d, tp.x, tp.y - 16, ['#fff8d0', '#ffd35a', '#ffffff'], 10, 4.2);
      }
      return;
    }
    if (ev.type === 'heal') {
      tp = targetPos(d, ev.targetSide, ev.targetIndex);
      var ht = v.heroes[ev.targetIndex];
      if (ht) ht.hp = Math.min(ht.maxHp, ht.hp + ev.amt);
      pushFloater(d, '+' + ev.amt, tp.x, tp.y - 30, '#8be86a', 0.95);
      spawnBurst(d, tp.x, tp.y - 14, ['#8be86a', '#d6ffb0', '#9ff4ff', '#ffffff'], 12, 2.4);
      return;
    }
    if (ev.type === 'potion') {
      tp = targetPos(d, ev.targetSide, ev.targetIndex);
      v.potions = Math.max(0, v.potions - 1);
      var pt = v.heroes[ev.targetIndex];
      if (pt) pt.hp = Math.min(pt.maxHp, pt.hp + ev.amt);
      pushFloater(d, '+' + ev.amt, tp.x, tp.y - 30, '#9ff4b0', 0.95);
      spawnBurst(d, tp.x, tp.y - 14, ['#ffb0c0', '#9ff4ff', '#ffe884', '#ffffff'], 11, 2.4);
      return;
    }
    if (ev.type === 'defeat') {
      tp = targetPos(d, ev.targetSide, ev.targetIndex);
      var dt = ev.targetSide === 'enemy' ? v.enemies[ev.targetIndex] : v.heroes[ev.targetIndex];
      if (dt) { dt.alive = false; if (dt.hp > 0) dt.hp = 0; }
      spawnBurst(d, tp.x, tp.y - 12, ev.targetSide === 'enemy' ? ['#6bd66d', '#8be86a', '#d6ffb0'] : ['#bccbd8', '#ffffff', '#7c90a6'], 10, 2.8);
      pushFloater(d, ev.targetSide === 'enemy' ? 'DOWN!' : 'FALLEN', tp.x, tp.y - 32, '#ffd35a', 0.85);
      return;
    }
    if (ev.type === 'defend') {
      tp = targetPos(d, ev.actorSide, ev.actorIndex);
      if (v.heroes[ev.actorIndex]) v.heroes[ev.actorIndex].defending = true;
      pushFloater(d, 'GUARD', tp.x, tp.y - 31, '#9ff4ff', 0.8);
      spawnBurst(d, tp.x, tp.y - 14, ['#9ff4ff', '#ffffff', '#5fb6cc'], 6, 2.0);
      return;
    }
    if (ev.type === 'protect') {
      tp = targetPos(d, ev.actorSide, ev.actorIndex);
      if (v.heroes[ev.actorIndex] && ev.targetIndex >= 0) v.heroes[ev.actorIndex].protectTarget = ev.targetIndex;
      pushFloater(d, 'PROTECT', tp.x, tp.y - 32, '#9ff4ff', 0.85);
      spawnBurst(d, tp.x, tp.y - 14, ['#9ff4ff', '#ffe884', '#ffffff'], 8, 2.2);
      return;
    }
    if (ev.type === 'fail') {
      if (ev.actorIndex >= 0) tp = targetPos(d, ev.actorSide, ev.actorIndex);
      else tp = { x: 128, y: 132 };
      pushFloater(d, '...', tp.x, tp.y - 32, '#ffb07a', 0.7);
    }
  }

  function setEventMessage(d, ev) {
    d.msg1 = ev.lines && ev.lines[0] ? ev.lines[0] : '';
    d.msg2 = ev.lines && ev.lines[1] ? ev.lines[1] : '';
    d.col1 = ev.col1 || '#f4f0e2';
    d.col2 = ev.col2 || '#f4f0e2';
  }

  function startNextEvent(d) {
    if (!d || d.phase !== 'resolve') return false;
    if (d.logQueue.length === 0) return false;
    var raw = d.logQueue.shift();
    var ev = parseEvent(raw, d);
    ev.elapsed = 0;
    ev.applied = false;
    d.event = ev;
    setEventMessage(d, ev);
    if (ev.impactAt <= 0) applyEventImpact(d, ev);
    return true;
  }

  function endRound(d) {
    d.event = null;
    d.hint = null;
    d.pendingAction = null;
    d.view = cloneState(d.battle);
    d.commands = new Array(d.battle.heroes.length).fill(null);
    if (d.battle.status === 'active') {
      d.phase = 'command';
      d.stage = 'menu';
      d.round = d.battle.round + 1;
      d.active = firstLivingHero(d.battle);
      d.menuIndex = 0;
      d.hint = null;
      setCommandMessage(d);
    } else {
      d.phase = 'result';
      d.stage = null;
      d.result = d.battle.status;
      d.resultT = 0;
      if (d.result === 'victory') {
        d.msg1 = 'VICTORY!'; d.msg2 = 'PRESS A TO CONTINUE'; d.col1 = '#ffd35a'; d.col2 = '#fff2b0';
      } else if (d.result === 'defeat') {
        d.msg1 = 'DEFEAT...'; d.msg2 = 'PRESS A TO CONTINUE'; d.col1 = '#ff9a7a'; d.col2 = '#ffd0a0';
      } else {
        d.msg1 = 'ESCAPED!'; d.msg2 = 'PRESS A TO CONTINUE'; d.col1 = '#ffd35a'; d.col2 = '#fff2b0';
      }
    }
  }

  function finishDuel(d) {
    if (!d || d.finished) return;
    d.finished = true;
    d.phase = 'done';
    var cb = d.onFinish;
    if (typeof cb === 'function') cb(d.battle);
  }

  function skipCurrentEvent(d) {
    if (!d || d.phase !== 'resolve' || !d.event) return;
    var ev = d.event;
    if (!ev.applied) applyEventImpact(d, ev);
    ev.elapsed = ev.duration;
    d.event = null;
    if (!startNextEvent(d)) endRound(d);
  }

  function commitRound(d) {
    if (!d || d.phase !== 'command' || d.stage !== 'review') return;
    var cmds = sanitizeCommands(d);
    d.commands = cmds;
    d.phase = 'resolve';
    d.stage = null;
    d.event = null;
    d.hint = null;
    d.pendingAction = null;
    d.view = cloneState(d.battle);
    for (var i = 0; i < d.view.heroes.length; i++) {
      d.view.heroes[i].defending = false;
      d.view.heroes[i].protectTarget = null;
    }
    var before = d.battle.log.length;
    var Battle = root.Battle;
    if (!Battle || typeof Battle.step !== 'function') {
      d.logQueue = [];
    } else {
      Battle.step(d.battle, cmds);
      d.logQueue = d.battle.log.slice(before);
    }
    d.msg1 = ''; d.msg2 = ''; d.col1 = '#f4f0e2'; d.col2 = '#f4f0e2';
    if (!startNextEvent(d)) endRound(d);
  }

  function setCommandMessage(d) {
    if (!d) return;
    if (d.phase === 'command' && d.stage === 'menu') {
      var hero = d.battle.heroes[d.active];
      if (d.hint) {
        d.msg1 = d.hint[0] || '';
        d.msg2 = d.hint[1] || '';
        d.col1 = '#ffcf8a'; d.col2 = '#ffb07a';
      } else if (hero) {
        d.msg1 = 'ROUND ' + d.round + ' - ' + hero.name.toUpperCase() + "'S ORDER";
        d.msg2 = menuDescription(d, hero, MENU_ACTIONS[d.menuIndex]);
        d.col1 = '#f4f0e2'; d.col2 = '#ffd35a';
      }
    } else if (d.phase === 'command' && d.stage === 'target') {
      var h2 = d.battle.heroes[d.active];
      var act = d.pendingAction;
      var label = act === 'attack' ? 'ATTACK' : (act === 'potion' ? 'POTION' : skillLabel(h2));
      d.msg1 = h2.name.toUpperCase() + ': ' + label + '  B:BACK';
      var tg = null;
      if (d.targetSide === 'enemy') tg = d.battle.enemies[d.targetCandidates[d.targetPos]];
      else tg = d.battle.heroes[d.targetCandidates[d.targetPos]];
      d.msg2 = 'TARGET: ' + (tg ? tg.name.toUpperCase() : '?') + '  A:OK';
      d.col1 = '#f4f0e2'; d.col2 = '#ffd35a';
    } else if (d.phase === 'command' && d.stage === 'review') {
      d.msg1 = 'ROUND ' + d.round + ' ORDERS READY';
      d.msg2 = 'A: COMMIT  B: EDIT LAST';
      d.col1 = '#ffd35a'; d.col2 = '#9ff4ff';
    } else if (d.phase === 'command' && d.stage === 'confirm') {
      d.msg1 = 'ESCAPE THE BATTLE?';
      d.msg2 = 'DEFAULT IS NO.  A: CHOOSE';
      d.col1 = '#ffd35a'; d.col2 = '#ffb07a';
    }
  }

  function afterCommand(d) {
    var next = -1;
    for (var i = d.active + 1; i < d.battle.heroes.length; i++) {
      if (d.battle.heroes[i].alive && !d.commands[i]) { next = i; break; }
    }
    d.pendingAction = null;
    d.hint = null;
    d.targetCandidates = [];
    if (next >= 0) {
      d.active = next;
      d.stage = 'menu';
      d.menuIndex = 0;
    } else {
      d.stage = 'review';
    }
    setCommandMessage(d);
  }

  function enterTargetStage(d, action, hero) {
    var info = getTargetInfo(d, action, hero);
    if (!info.cands.length) return;
    d.stage = 'target';
    d.pendingAction = action;
    d.targetSide = info.side;
    d.targetCandidates = info.cands;
    d.targetPos = 0;
    d.hint = null;
    setCommandMessage(d);
  }

  function moveMenu(d, delta) {
    d.menuIndex = (d.menuIndex + delta + MENU_ACTIONS.length) % MENU_ACTIONS.length;
    d.hint = null;
    setCommandMessage(d);
  }

  function activateMenu(d) {
    var hero = d.battle.heroes[d.active];
    if (!hero) return;
    var action = MENU_ACTIONS[d.menuIndex];
    if (action === 'auto') { autoFill(d); setCommandMessage(d); return; }
    if (action === 'escape') {
      d.stage = 'confirm';
      d.confirmChoice = 0;
      d.hint = null;
      setCommandMessage(d);
      return;
    }
    if (!canUseAction(d, hero, action)) {
      d.hint = unavailableHint(d, hero, action);
      setCommandMessage(d);
      return;
    }
    if (action === 'defend') {
      d.commands[d.active] = { action: 'defend', target: null };
      afterCommand(d);
      return;
    }
    enterTargetStage(d, action, hero);
  }

  function backMenu(d) {
    if (d.phase !== 'command') return;
    if (d.stage === 'target') {
      var act = d.pendingAction;
      d.stage = 'menu';
      d.pendingAction = null;
      d.hint = null;
      d.targetCandidates = [];
      d.menuIndex = actionIndex(act);
      setCommandMessage(d);
      return;
    }
    if (d.stage === 'confirm') {
      d.stage = 'menu';
      d.confirmChoice = 0;
      d.hint = null;
      setCommandMessage(d);
      return;
    }
    if (d.stage === 'review') {
      var last = -1;
      for (var i = d.battle.heroes.length - 1; i >= 0; i--) {
        if (d.battle.heroes[i].alive && d.commands[i]) { last = i; break; }
      }
      if (last >= 0) {
        d.active = last;
        d.stage = 'menu';
        d.menuIndex = actionIndex(d.commands[last].action);
        d.hint = null;
        setCommandMessage(d);
      }
      return;
    }
    if (d.stage === 'menu') {
      var prev = -1;
      for (var j = d.active - 1; j >= 0; j--) {
        if (d.battle.heroes[j].alive) { prev = j; break; }
      }
      if (prev >= 0) {
        d.active = prev;
        d.menuIndex = d.commands[prev] ? actionIndex(d.commands[prev].action) : 0;
        d.hint = null;
        setCommandMessage(d);
      }
    }
  }

  function chooseTarget(d, delta) {
    if (d.stage !== 'target' || !d.targetCandidates.length) return;
    var n = d.targetCandidates.length;
    d.targetPos = (d.targetPos + delta + n) % n;
    setCommandMessage(d);
  }

  function confirmTarget(d) {
    if (d.stage !== 'target' || !d.targetCandidates.length) return;
    var idx = d.targetCandidates[d.targetPos];
    d.commands[d.active] = { action: d.pendingAction, target: idx };
    afterCommand(d);
  }

  function commitOrEditReview(d) {
    if (d.stage !== 'review') return;
    commitRound(d);
  }

  function normalizeKey(key) {
    if (key && typeof key === 'object') {
      if (key.code) key = key.code;
      else if (key.key) key = key.key;
    }
    var s = String(key == null ? '' : key);
    if (!s) return null;
    if (s === 'up' || s === 'Up' || s === 'ArrowUp' || s === 'KeyW' || s === 'w' || s === 'W') return 'up';
    if (s === 'down' || s === 'Down' || s === 'ArrowDown' || s === 'KeyS' || s === 's' || s === 'S') return 'down';
    if (s === 'left' || s === 'Left' || s === 'ArrowLeft' || s === 'KeyA') return 'left';
    if (s === 'right' || s === 'Right' || s === 'ArrowRight' || s === 'KeyD' || s === 'd' || s === 'D') return 'right';
    if (s === 'a' || s === 'A' || s === 'confirm' || s === 'KeyE' || s === 'e' || s === 'E' || s === 'Space' || s === 'Spacebar' || s === ' ') return 'a';
    if (s === 'b' || s === 'B' || s === 'cancel' || s === 'Escape' || s === 'Esc' || s === 'Backspace' || s === 'KeyB' || s === 'KeyX') return 'b';
    if (s === 'start' || s === 'Start' || s === 'Enter' || s === 'NumpadEnter') return 'start';
    return null;
  }

  function inputDuel(key) {
    var d = duel;
    if (!d || d.finished) return;
    var k = normalizeKey(key);
    if (!k) return;
    if (d.phase === 'result') {
      if (k === 'a' || k === 'start') finishDuel(d);
      return;
    }
    if (d.phase === 'resolve') {
      if (k === 'a') skipCurrentEvent(d);
      return;
    }
    if (d.phase !== 'command') return;
    if (d.stage === 'confirm') {
      if (k === 'left' || k === 'up') { d.confirmChoice = 0; return; }
      if (k === 'right' || k === 'down') { d.confirmChoice = 1; return; }
      if (k === 'b') { d.stage = 'menu'; d.confirmChoice = 0; d.hint = null; setCommandMessage(d); return; }
      if (k === 'a') {
        if (d.confirmChoice === 1) {
          d.commands[d.active] = { action: 'escape', target: null };
          afterCommand(d);
        } else {
          d.stage = 'menu';
          d.confirmChoice = 0;
          d.menuIndex = actionIndex('escape');
          d.hint = null;
          setCommandMessage(d);
        }
      }
      return;
    }
    if (d.stage === 'target') {
      if (k === 'left' || k === 'up') chooseTarget(d, -1);
      else if (k === 'right' || k === 'down') chooseTarget(d, 1);
      else if (k === 'b') backMenu(d);
      else if (k === 'a') confirmTarget(d);
      return;
    }
    if (d.stage === 'review') {
      if (k === 'a' || k === 'start') commitOrEditReview(d);
      else if (k === 'b') backMenu(d);
      return;
    }
    if (d.stage === 'menu') {
      if (k === 'up') moveMenu(d, -1);
      else if (k === 'down') moveMenu(d, 1);
      else if (k === 'a') activateMenu(d);
      else if (k === 'b') backMenu(d);
    }
  }

  /* -------------------- per-frame update -------------------- */
  function updateDuel(d, dt) {
    if (!d || d.finished) return;
    var i;
    /* floaters and particles always tick */
    for (i = d.floaters.length - 1; i >= 0; i--) {
      var f = d.floaters[i];
      f.age += dt;
      if (f.age >= f.dur) d.floaters.splice(i, 1);
    }
    for (i = d.particles.length - 1; i >= 0; i--) {
      var pt = d.particles[i];
      pt.age += dt;
      if (pt.age >= pt.dur) { d.particles.splice(i, 1); continue; }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 24 * dt;
    }
    if (d.phase === 'result') {
      d.resultT += dt;
      if (d.resultT >= 2.1) finishDuel(d);
      return;
    }
    if (d.phase !== 'resolve') return;

    var remaining = dt;
    var guard = 0;
    while (d.phase === 'resolve' && guard < 120) {
      guard++;
      if (!d.event) {
        if (!startNextEvent(d)) { endRound(d); break; }
      }
      var ev = d.event;
      if (!ev) break;
      var need = ev.duration - ev.elapsed;
      if (remaining >= need) {
        ev.elapsed = ev.duration;
        if (!ev.applied) applyEventImpact(d, ev);
        d.event = null;
        remaining -= need;
        if (remaining <= 1e-9) {
          if (!startNextEvent(d)) endRound(d);
          break;
        }
        continue;
      }
      var prev = ev.elapsed;
      ev.elapsed += remaining;
      remaining = 0;
      if (!ev.applied && ev.elapsed >= ev.impactAt) applyEventImpact(d, ev);
      if (ev.elapsed >= ev.duration) {
        if (!ev.applied) applyEventImpact(d, ev);
        d.event = null;
        if (!startNextEvent(d)) endRound(d);
      }
      break;
    }
  }

  /* -------------------- rendering -------------------- */
  function easeOut(p) { p = clamp(p, 0, 1); return 1 - (1 - p) * (1 - p); }
  function easeInOut(p) { p = clamp(p, 0, 1); return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }

  function actorRenderState(d, side, index, t) {
    var base = side === 'enemy' ? ENEMY_POS[index] : HERO_POS[index];
    var viewActor = side === 'enemy' ? d.view.enemies[index] : d.view.heroes[index];
    var out = { x: base.x, y: base.y, pose: 'idle', isDown: false };
    if (!viewActor || !viewActor.alive) {
      out.pose = 'down'; out.isDown = true;
      return out;
    }
    /* bat hovers a touch */
    if (side === 'enemy' && viewActor.id === 'night_bat') {
      out.y += Math.round(Math.sin(t * 3.4 + index) * 1.2);
    }
    var ev = (d.phase === 'resolve') ? d.event : null;
    if (!ev) return out;
    var el = ev.elapsed;
    var imp = ev.impactAt;
    var dur = ev.duration;
    var isActor = ev.actorSide === side && ev.actorIndex === index;
    var isTarget = ev.targetSide === side && ev.targetIndex === index;
    var isGuard = ev.guardSide === side && ev.guardIndex === index;

    if (ev.type === 'escaped' && side === 'hero') {
      out.x += Math.round(easeOut(el / dur) * 22);
      return out;
    }
    if (isActor) {
      if (ev.type === 'attack' || ev.type === 'fire' || ev.type === 'shot' || ev.type === 'intercept') {
        var dir = side === 'hero' ? -1 : 1;
        var lunge = ev.lunge || 16;
        var off;
        if (el < imp) {
          off = dir * lunge * easeOut(el / imp);
          out.pose = el > imp * 0.12 ? 'attack' : 'idle';
        } else if (el < imp + 0.16) {
          off = dir * lunge;
          out.pose = 'attack';
        } else {
          var q = clamp((el - imp - 0.16) / Math.max(0.05, dur - imp - 0.16), 0, 1);
          off = dir * lunge * (1 - easeInOut(q));
          out.pose = 'idle';
        }
        out.x += Math.round(off);
      } else if (ev.type === 'protect') {
        var tp = targetPos(d, ev.targetSide, ev.targetIndex);
        var pdir = tp.x >= base.x ? 1 : -1;
        var poff = 10 * easeOut(el / Math.max(0.05, imp));
        if (el > dur - 0.18) poff *= (dur - el) / 0.18;
        out.x += Math.round(pdir * poff);
      } else if (ev.type === 'heal' || ev.type === 'potion' || ev.type === 'defend') {
        if (el > 0.05 && el < imp) out.pose = 'attack';
      } else if (ev.type === 'fail' && el >= imp && el < imp + 0.25) {
        out.x += Math.round(Math.sin(el * 70) * 1.5);
      }
    }
    if (isGuard && ev.type === 'intercept') {
      var gp = ev.guardIndex;
      var gbase = HERO_POS[gp] || HERO_POS[0];
      var goff = 12 * easeOut(el / Math.max(0.05, imp));
      if (el > dur - 0.15) goff *= Math.max(0, (dur - el) / 0.15);
      out.x -= Math.round(goff);
    }
    if (isTarget) {
      if (ev.type === 'attack' || ev.type === 'fire' || ev.type === 'shot') {
        if (el >= imp && el < imp + 0.3) {
          out.pose = 'hit';
          var away = ev.actorSide === 'enemy' ? 1 : -1;
          if (side === 'hero') away = 1;
          else away = -1;
          out.x += Math.round(Math.sin((el - imp) * 75) * 2) * away;
        }
      } else if (ev.type === 'intercept') {
        if (el >= imp && el < imp + 0.24) out.x += 2;
      }
    }
    return out;
  }

  function drawShadow(g, x, y, width) {
    rect(g, x - Math.floor(width / 2), y - 1, width, 1, '#0b1222');
    rect(g, x - Math.floor(width / 2) - 2, y, width + 4, 1, '#0b1222');
    rect(g, x - Math.floor(width / 2) + 2, y + 1, Math.max(2, width - 4), 1, '#0e1728');
  }

  function drawSlash(g, cx, cy, prog, color) {
    var p = clamp(prog, 0, 1);
    var r = 8 + Math.round(p * 4);
    for (var a = -1.15; a <= -0.15; a += 0.15) {
      var x = cx + Math.round(Math.cos(a) * r);
      var y = cy + Math.round(Math.sin(a) * r);
      rect(g, x, y, 2, 2, color);
    }
    var a2 = -0.65;
    for (var r2 = 4; r2 <= r + 3; r2 += 2) {
      rect(g, cx + Math.round(Math.cos(a2) * r2), cy + Math.round(Math.sin(a2) * r2), 2, 1, '#ffffff');
    }
    rect(g, cx - r - 2, cy - r - 1, 2, 2, color);
    rect(g, cx + r - 1, cy - 1, 2, 2, color);
  }

  function drawFireball(g, x, y, t) {
    disc(g, Math.round(x), Math.round(y), 5, '#c9441f');
    disc(g, Math.round(x), Math.round(y), 3, '#ff9a32');
    rect(g, Math.round(x) - 2, Math.round(y) - 2, 3, 3, '#ffd35a');
    rect(g, Math.round(x) - 1, Math.round(y) - 2, 2, 2, '#fff8d0');
    rect(g, Math.round(x) - 1, Math.round(y) - 6 - (Math.floor(t * 20) % 2), 2, 2, '#ffd35a');
  }

  function drawExplosion(g, cx, cy, prog, t) {
    var p = clamp(prog, 0, 1);
    var e = easeOut(p);
    var colors = ['#ff8a2a', '#ffd35a', '#fff8d0', '#ffb13b'];
    var count = 10;
    for (var i = 0; i < count; i++) {
      var a = i * Math.PI * 2 / count + 0.3;
      var d = 4 + Math.round(e * (14 + (i % 2) * 5));
      var px = cx + Math.round(Math.cos(a) * d);
      var py = cy + Math.round(Math.sin(a) * d * 0.8);
      var sz = p < 0.45 ? 3 : (p < 0.75 ? 2 : 1);
      rect(g, px, py, sz, sz, colors[i % colors.length]);
      if (i % 3 === 0) rect(g, px + 1, py - 2, 1, 2, '#ffffff');
    }
    if (p < 0.7) {
      disc(g, cx, cy, Math.round(7 * (1 - p * 0.6)), '#ffb13b');
      disc(g, cx, cy, Math.round(4 * (1 - p * 0.5)), '#fff8d0');
    }
    for (var k = 0; k < 5; k++) {
      var ph = ((t * 2 + k * 0.27) % 1 + 1) % 1;
      rect(g, cx + Math.round(Math.sin(k * 1.9 + t * 8) * 9), cy - 4 - Math.round(ph * 16), 2, 2, k % 2 ? '#ffd35a' : '#ff8a2a');
    }
  }

  function drawSparkles(g, cx, cy, el, dur, colors, radius) {
    var p = clamp(el / dur, 0, 1);
    for (var i = 0; i < 10; i++) {
      var a = i * Math.PI * 2 / 10 + el * 1.8;
      var r = radius * (0.55 + 0.45 * Math.sin(Math.PI * ((i * 0.37 + p * 1.3) % 1)));
      var x = cx + Math.round(Math.cos(a) * r);
      var y = cy + Math.round(Math.sin(a) * r * 0.65);
      var rise = Math.round(p * 8 + ((i * 3) % 5));
      var sz = (i % 3 === 0) ? 2 : 1;
      rect(g, x, y - rise, sz, sz, colors[i % colors.length]);
      if (i % 4 === 0) {
        rect(g, x - 1, y - rise, 3, 1, colors[(i + 1) % colors.length]);
        rect(g, x, y - rise - 1, 1, 3, colors[(i + 1) % colors.length]);
      }
    }
  }

  function drawWorldEffects(g, d, t) {
    var ev = d.phase === 'resolve' ? d.event : null;
    if (ev) {
      var el = ev.elapsed, imp = ev.impactAt, dur = ev.duration;
      var tpos = ev.targetIndex >= 0 ? targetPos(d, ev.targetSide, ev.targetIndex) : null;
      var apos = ev.actorIndex >= 0 ? targetPos(d, ev.actorSide, ev.actorIndex) : null;
      if (ev.type === 'attack' && tpos && el >= imp - 0.02 && el <= imp + 0.22) {
        var sp = (el - (imp - 0.02)) / 0.24;
        drawSlash(g, tpos.x + (ev.targetSide === 'enemy' ? -2 : 2), tpos.y - 15, sp, ev.actorSide === 'hero' ? '#fff2b0' : '#ff9a7a');
      }
      if (ev.type === 'fire' && apos && tpos) {
        if (el >= 0.05 && el < imp) {
          /* gathering flame at the staff orb */
          var cast = clamp((el - 0.05) / 0.18, 0, 1);
          if (cast < 1) {
            var ox = apos.x - 14, oy = apos.y - 26;
            rect(g, ox - 2, oy - 2, 4, 4, '#ffb13b'); rect(g, ox - 1, oy - 1, 2, 2, '#fff8d0');
          }
        }
        if (el >= (ev.castAt || 0.12) && el < imp) {
          var fp = clamp((el - (ev.castAt || 0.12)) / Math.max(0.05, imp - (ev.castAt || 0.12)), 0, 1);
          var sx0 = apos.x - 14, sy0 = apos.y - 27;
          var ex0 = tpos.x + 4, ey0 = tpos.y - 15;
          var arc = Math.sin(fp * Math.PI) * 16;
          var fx = sx0 + (ex0 - sx0) * fp;
          var fy = sy0 + (ey0 - sy0) * fp - arc;
          for (var tr = 1; tr <= 5; tr++) {
            var tp = Math.max(0, fp - tr * 0.04);
            var tfx = sx0 + (ex0 - sx0) * tp;
            var tfy = sy0 + (ey0 - sy0) * tp - Math.sin(tp * Math.PI) * 16;
            rect(g, tfx, tfy, 2, 2, tr < 3 ? '#ffd35a' : '#e86128');
          }
          drawFireball(g, fx, fy, t);
        }
        if (el >= imp && el <= imp + 0.46) {
          drawExplosion(g, tpos.x + 3, tpos.y - 14, (el - imp) / 0.46, t);
        }
      }
      if (ev.type === 'shot' && apos && tpos && el < imp) {
        var sp2 = clamp(el / Math.max(0.05, imp), 0, 1);
        var asx = apos.x - 12, asy = apos.y - 19;
        var atx = tpos.x + (ev.targetSide === 'enemy' ? 5 : 0), aty = tpos.y - 15;
        var ax = asx + (atx - asx) * sp2;
        var ay = asy + (aty - asy) * sp2 - Math.sin(sp2 * Math.PI) * 3;
        for (var st = 0; st < 5; st++) {
          var sxx = asx + (atx - asx) * Math.max(0, sp2 - st * 0.035);
          var syy = asy + (aty - asy) * Math.max(0, sp2 - st * 0.035);
          rect(g, sxx, syy, 2, 1, st < 2 ? '#fff2b0' : '#d99c5c');
        }
        rect(g, ax, ay, 4, 2, '#fff2b0');
        rect(g, ax - 2, ay - 1, 2, 2, '#ffffff');
      }
      if (ev.type === 'shot' && tpos && el >= imp && el <= imp + 0.2) {
        var q2 = (el - imp) / 0.2;
        rect(g, tpos.x - 5, tpos.y - 16, 3, 1, '#fff2b0');
        rect(g, tpos.x + 2, tpos.y - 18, 2, 2, '#ffd35a');
        if (q2 < 0.7) rect(g, tpos.x, tpos.y - 13, 1, 1, '#ffffff');
      }
      if ((ev.type === 'heal' || ev.type === 'potion') && tpos) {
        if (el >= imp - 0.12 && el <= dur) {
          var cols = ev.type === 'heal'
            ? ['#8be86a', '#d6ffb0', '#9ff4ff', '#ffffff']
            : ['#ffb0c0', '#9ff4ff', '#ffe884', '#ffffff'];
          drawSparkles(g, tpos.x, tpos.y - 12, el - (imp - 0.12), dur - (imp - 0.12), cols, 15);
          /* small bottle or leaf glyph above the healed hero */
          if (el >= imp && el < imp + 0.35) {
            if (ev.type === 'potion') {
              rect(g, tpos.x + 11, tpos.y - 28, 6, 7, '#0c1830');
              rect(g, tpos.x + 12, tpos.y - 27, 4, 5, '#9ff4ff');
              rect(g, tpos.x + 13, tpos.y - 29, 2, 2, '#ffe884');
              rect(g, tpos.x + 13, tpos.y - 25, 2, 2, '#3f9fe0');
            } else {
              rect(g, tpos.x + 11, tpos.y - 28, 6, 6, '#0c1830');
              rect(g, tpos.x + 12, tpos.y - 27, 4, 4, '#8be86a');
              rect(g, tpos.x + 13, tpos.y - 29, 2, 2, '#d6ffb0');
              rect(g, tpos.x + 12, tpos.y - 25, 4, 1, '#2c7d4b');
            }
          }
        }
      }
      if (ev.type === 'protect' && tpos && apos) {
        if (el >= imp - 0.1 && el <= dur) {
          var pp = clamp((el - (imp - 0.1)) / 0.25, 0, 1);
          var guardX = apos.x - 10, guardY = apos.y - 16;
          var wardX = tpos.x, wardY = tpos.y - 16;
          for (var li = 0; li <= 8; li++) {
            var lf = (li / 8 + t * 0.35) % 1;
            var lx = Math.round(guardX + (wardX - guardX) * lf);
            var ly = Math.round(guardY + (wardY - guardY) * lf - Math.sin(lf * Math.PI) * 5);
            rect(g, lx, ly, li % 2 === 0 ? 2 : 1, 2, li % 3 === 0 ? '#fff2b0' : '#9ff4ff');
          }
          /* hovering shield sigil over the protected ally */
          var sgx = tpos.x, sgy = tpos.y - 34;
          rect(g, sgx - 4, sgy - 3, 8, 7, '#0c1830');
          rect(g, sgx - 3, sgy - 3, 6, 6, '#7fd6f2');
          rect(g, sgx - 3, sgy - 3, 6, 1, '#ffffff');
          rect(g, sgx - 1, sgy - 1, 2, 3, '#ffd35a');
          rect(g, sgx - 2, sgy + 1, 4, 1, '#ffd35a');
        }
      }
      if (ev.type === 'defend' && apos && el <= dur - 0.05) {
        if (el >= imp && el < imp + 0.3) {
          var dx = apos.x, dy = apos.y - 16;
          rect(g, dx - 9, dy - 8, 2, 5, '#9ff4ff'); rect(g, dx - 7, dy - 10, 4, 2, '#9ff4ff');
          rect(g, dx + 7, dy - 8, 2, 5, '#9ff4ff'); rect(g, dx + 3, dy - 10, 4, 2, '#9ff4ff');
        }
      }
      if (ev.type === 'intercept' && ev.guardIndex >= 0 && el >= imp - 0.05 && el < imp + 0.25) {
        var gpos = targetPos(d, 'hero', ev.guardIndex);
        var gx = gpos.x - 10, gy = gpos.y - 17;
        rect(g, gx - 3, gy - 8, 8, 1, '#fff2b0');
        rect(g, gx - 4, gy - 5, 10, 2, '#9ff4ff');
        rect(g, gx - 2, gy + 2, 6, 1, '#9ff4ff');
      }
    }
    /* persistent particles */
    for (var i = 0; i < d.particles.length; i++) {
      var p = d.particles[i];
      if (p.age < p.dur) rect(g, p.x, p.y, p.size, p.size, p.color);
    }
    /* rising numbers / labels */
    for (var fi = 0; fi < d.floaters.length; fi++) {
      var f = d.floaters[fi];
      var fp = clamp(f.age / f.dur, 0, 1);
      var rise = Math.round(easeOut(fp) * 12);
      var tx = Math.round(f.x - f.text.length * 4);
      var ty = Math.round(f.y - rise);
      if (fp > 0.72 && (Math.floor(f.age * 24) % 2 === 0)) continue;
      rect(g, tx + 1, ty + 1, f.text.length * 8 - 1, 1, '#050912');
      rect(g, tx + 1, ty + 1, 1, 7, '#050912');
      var px = root.Pixel;
      if (px && typeof px.text === 'function') {
        px.text(g, f.text, tx + 1, ty + 1, '#050912');
        px.text(g, f.text, tx, ty, f.color);
      } else {
        rect(g, tx, ty, f.text.length * 8 - 2, 7, f.color);
      }
    }
  }

  function drawTargetArrow(g, d, t) {
    if (!d || d.phase !== 'command' || d.stage !== 'target' || !d.targetCandidates.length) return;
    var idx = d.targetCandidates[d.targetPos];
    var side = d.targetSide;
    var pos = targetPos(d, side, idx);
    var top = HERO_TOP;
    if (side === 'enemy') {
      var e = d.battle.enemies[idx];
      top = (e && ENEMY_TOP[e.id]) || 18;
    }
    var bob = Math.round(Math.sin(t * 5.2) * 1.5);
    var ax = pos.x - 4;
    var ay = pos.y - top - 11 + bob;
    /* dark outline then bright arrow */
    rect(g, ax + 1, ay, 7, 1, '#0a0f1e');
    rect(g, ax, ay + 1, 9, 2, '#0a0f1e');
    rect(g, ax + 1, ay + 3, 7, 1, '#0a0f1e');
    rect(g, ax + 2, ay + 4, 5, 1, '#0a0f1e');
    rect(g, ax + 3, ay + 5, 3, 1, '#0a0f1e');
    rect(g, ax + 4, ay + 6, 1, 1, '#0a0f1e');
    rect(g, ax, ay, 7, 1, '#ffd35a');
    rect(g, ax - 1, ay + 1, 9, 1, '#ffe884');
    rect(g, ax + 1, ay + 2, 5, 1, '#ffd35a');
    rect(g, ax + 2, ay + 3, 3, 1, '#ffe884');
    rect(g, ax + 3, ay + 4, 1, 1, '#ffd35a');
    rect(g, ax + 1, ay, 3, 1, '#fff8d0');
  }

  function drawCursorGlyph(g, x, y, color) {
    rect(g, x + 1, y, 2, 1, '#050912');
    rect(g, x + 2, y + 1, 2, 1, '#050912');
    rect(g, x + 3, y + 2, 2, 1, '#050912');
    rect(g, x + 3, y + 3, 2, 1, '#050912');
    rect(g, x + 2, y + 4, 2, 1, '#050912');
    rect(g, x + 1, y + 5, 2, 1, '#050912');
    rect(g, x, y, 2, 1, color);
    rect(g, x + 1, y + 1, 2, 1, color);
    rect(g, x + 2, y + 2, 2, 1, color);
    rect(g, x + 2, y + 3, 2, 1, color);
    rect(g, x + 1, y + 4, 2, 1, color);
    rect(g, x, y + 5, 2, 1, color);
    rect(g, x, y, 1, 1, '#fff8d0');
  }

  function shortOrder(d, i) {
    var c = d.commands[i];
    if (!c) return 'NO ORDER';
    if (c.action === 'attack') return 'ATK';
    if (c.action === 'defend') return 'DEF';
    if (c.action === 'escape') return 'ESC';
    if (c.action === 'potion') return 'POT';
    if (c.action === 'skill') {
      var h = d.battle.heroes[i];
      if (h.id === 'aldric') return 'PRT';
      if (h.id === 'mira') return 'HEAL';
      if (h.id === 'orin') return 'FIRE';
      return 'DBL';
    }
    return 'ATK';
  }

  function orderText(d, i) {
    var c = d.commands[i];
    var h = d.battle.heroes[i];
    if (!c) return 'NO ORDER';
    if (c.action === 'attack') return 'ATK ' + enemyShortName(d, c.target);
    if (c.action === 'defend') return 'DEFEND';
    if (c.action === 'escape') return 'ESCAPE';
    if (c.action === 'potion') return 'POTION ' + heroShortName(d, c.target);
    if (c.action === 'skill') {
      if (h.id === 'aldric') return 'PROTECT ' + heroShortName(d, c.target);
      if (h.id === 'mira') return 'HEAL ' + heroShortName(d, c.target);
      if (h.id === 'orin') return 'FIRE ' + enemyShortName(d, c.target);
      return 'DBL SHOT ' + enemyShortName(d, c.target);
    }
    return '';
  }

  function txt(g, str, x, y, color) {
    var px = root.Pixel;
    if (px && typeof px.text === 'function') {
      px.text(g, str, x, y, color);
    } else {
      rect(g, x, y, String(str).length * 8 - 2, 7, color);
    }
  }

  function txtShadow(g, str, x, y, color) {
    txt(g, str, x + 1, y + 1, '#03070f');
    txt(g, str, x, y, color);
  }

  function miniShield(g, x, y, c, hi) {
    rect(g, x + 1, y, 2, 1, c);
    rect(g, x, y + 1, 4, 2, c);
    rect(g, x + 1, y + 3, 2, 1, c);
    rect(g, x + 1, y + 1, 1, 1, hi || '#ffffff');
  }

  function drawPartyBlock(g, d, colX, rowY, heroIdx) {
    var h = d.view.heroes[heroIdx];
    var bh = d.battle.heroes[heroIdx];
    if (!h || !bh) return;
    var active = d.phase === 'command' && heroIdx === d.active && (d.stage === 'menu' || d.stage === 'target' || d.stage === 'confirm');
    var nameCol = !h.alive ? '#66738c' : (active ? '#ffd35a' : '#f4f0e2');
    txt(g, bh.name.toUpperCase(), colX, rowY, nameCol);
    var hp = Math.max(0, h.hp);
    var hpCol = !h.alive ? '#8a4d52' : (hp <= bh.maxHp * 0.25 ? '#ff7a6a' : (hp <= bh.maxHp * 0.5 ? '#ffcf6a' : '#8be86a'));
    txt(g, 'HP ' + hp + '/' + bh.maxHp, colX, rowY + 10, hpCol);
    var mpCol = !h.alive ? '#4f6a86' : (h.mp > 0 ? '#7fd6f2' : '#526b8a');
    txt(g, 'MP ' + Math.max(0, h.mp) + '/' + bh.maxMp, colX, rowY + 20, mpCol);
    /* fixed tiny status shields: defend, protect, protected */
    if (h.alive) {
      var marks = [];
      if (h.defending) marks.push(['#6fd6f2', '#ffffff']);
      if (h.protectTarget !== null && h.protectTarget !== undefined) marks.push(['#ffd35a', '#fff8d0']);
      for (var k = 0; k < d.view.heroes.length; k++) {
        var other = d.view.heroes[k];
        if (k !== heroIdx && other && other.alive && other.protectTarget === heroIdx) {
          marks.push(['#9ff4ff', '#ffffff']);
          break;
        }
      }
      var startX = colX + 59 - Math.max(0, Math.min(1, marks.length - 1)) * 5;
      for (var mi = 0; mi < marks.length && mi < 2; mi++) {
        miniShield(g, startX + mi * 5, rowY + 1, marks[mi][0], marks[mi][1]);
      }
    }
  }

  function drawMenuList(g, d, t) {
    var hero = d.battle.heroes[d.active];
    if (!hero) return;
    var labels = [
      'ATTACK',
      'DEFEND',
      skillLabel(hero),
      'POTION',
      'AUTO',
      'ESCAPE'
    ];
    for (var i = 0; i < MENU_ACTIONS.length; i++) {
      var y = 170 + i * 11;
      var selected = i === d.menuIndex && (d.stage === 'menu');
      var avail = canUseAction(d, hero, MENU_ACTIONS[i]);
      var col;
      if (selected) col = avail ? '#fff2b0' : '#ffb07a';
      else col = avail ? '#f4f0e2' : '#5f6d86';
      txt(g, labels[i], 18, y, col);
      if (selected) {
        var bob = Math.round(Math.sin(t * 6) * 0.8);
        drawCursorGlyph(g, 8, y - 1 + bob, '#ffd35a');
      }
    }
    if (d.stage === 'target' || d.stage === 'confirm') {
      var act = d.stage === 'target' ? d.pendingAction : 'escape';
      var idx = actionIndex(act);
      drawCursorGlyph(g, 8, 170 + idx * 11 - 1, '#b8934b');
    }
  }

  function drawResolveList(g, d) {
    var title = d.phase === 'result'
      ? (d.result === 'victory' ? 'VICTORY' : (d.result === 'defeat' ? 'DEFEAT' : 'ESCAPED'))
      : ('ROUND ' + (d.view.round || 1));
    txt(g, title, 8, 170, '#ffd35a');
    for (var i = 0; i < d.battle.heroes.length; i++) {
      var h = d.view.heroes[i];
      if (!h) continue;
      var y = 182 + i * 11;
      var col = h.alive ? '#f4f0e2' : '#5f6d86';
      var line = d.battle.heroes[i].name.toUpperCase() + ' ' + (h.alive ? shortOrder(d, i) : 'DOWN');
      txt(g, line, 8, y, col);
    }
    txt(g, 'POTION X' + Math.max(0, d.view.potions), 8, 227, '#8ea6c8');
  }

  function drawReviewRows(g, d) {
    for (var i = 0; i < d.battle.heroes.length; i++) {
      var bh = d.battle.heroes[i];
      var vh = d.view.heroes[i];
      if (!bh || !vh) continue;
      var y = 168 + i * 16;
      var name = bh.name.toUpperCase();
      var line1 = vh.alive
        ? name + ' HP ' + Math.max(0, vh.hp) + '/' + bh.maxHp + ' MP ' + Math.max(0, vh.mp) + '/' + bh.maxMp
        : name + ' DOWN';
      txt(g, line1, 8, y, vh.alive ? '#f4f0e2' : '#66738c');
      if (vh.alive) {
        txt(g, orderText(d, i), 16, y + 8, '#ffd35a');
      }
    }
  }

  function drawBand(g, d, t) {
    rect(g, 0, 144, W, 96, '#070f1f');
    var px = root.Pixel;
    if (px && typeof px.box === 'function') px.box(g, 2, 144, 252, 96);
    else {
      rect(g, 2, 144, 252, 96, '#0c1830');
      rect(g, 2, 144, 252, 1, '#f6ecca');
      rect(g, 2, 239, 252, 1, '#f6ecca');
      rect(g, 2, 144, 1, 96, '#f6ecca');
      rect(g, 253, 144, 1, 96, '#f6ecca');
    }
    /* fixed message strip */
    txtShadow(g, d.msg1 || '', 10, 148, d.col1 || '#f4f0e2');
    txtShadow(g, d.msg2 || '', 10, 158, d.col2 || '#f4f0e2');
    rect(g, 7, 167, 242, 1, '#2b4166');

    if (d.phase === 'command' && d.stage === 'review') {
      drawReviewRows(g, d);
      return;
    }
    /* left column: menu while selecting, order summary while resolving */
    if (d.phase === 'command') drawMenuList(g, d, t);
    else drawResolveList(g, d);
    /* vertical divider never moves */
    rect(g, 111, 170, 1, 64, '#2b4166');
    /* fixed 2 x 2 numerical party status */
    drawPartyBlock(g, d, 115, 170, 0);
    drawPartyBlock(g, d, 184, 170, 1);
    drawPartyBlock(g, d, 115, 203, 2);
    drawPartyBlock(g, d, 184, 203, 3);
  }

  function drawConfirmModal(g, d) {
    if (d.phase !== 'command' || d.stage !== 'confirm') return;
    var x = 44, y = 73, w = 168, h = 60;
    rect(g, x + 3, y + 3, w, h, '#03070f');
    var px = root.Pixel;
    if (px && typeof px.box === 'function') px.box(g, x, y, w, h);
    else {
      rect(g, x, y, w, h, '#0c1830');
      rect(g, x, y, w, 1, '#f6ecca'); rect(g, x, y + h - 1, w, 1, '#f6ecca');
      rect(g, x, y, 1, h, '#f6ecca'); rect(g, x + w - 1, y, 1, h, '#f6ecca');
    }
    txtShadow(g, 'ESCAPE THE BATTLE?', 56, 84, '#ffd35a');
    rect(g, 54, 96, 148, 1, '#3a5175');
    var noSel = d.confirmChoice === 0;
    txt(g, 'NO', 90, 107, noSel ? '#fff2b0' : '#9ea9bd');
    txt(g, 'YES', 146, 107, !noSel ? '#fff2b0' : '#9ea9bd');
    if (noSel) drawCursorGlyph(g, 80, 106, '#ffd35a');
    else drawCursorGlyph(g, 136, 106, '#ffd35a');
    txt(g, 'B: CANCEL', 90, 120, '#8ea6c8');
  }

  function drawDuel(ctx, t) {
    var d = duel;
    if (!ctx || !d) return;
    t = Number(t);
    if (!isFinite(t)) t = 0;
    var dt = 0;
    if (d.lastT === null || d.lastT === undefined) dt = 0;
    else if (t > d.lastT) dt = t - d.lastT;
    d.lastT = t;
    if (dt > 4) dt = 4;
    d.clock = t;
    updateDuel(d, dt);

    /* chamber, crystal dark for the fight */
    drawSanctuary(ctx, t, false, 0);

    /* shadows under all combatants */
    for (var ei = 0; ei < 3; ei++) drawShadow(ctx, ENEMY_POS[ei].x, ENEMY_POS[ei].y, [24, 24, 22][ei]);
    for (var hi = 0; hi < 4; hi++) drawShadow(ctx, HERO_POS[hi].x, HERO_POS[hi].y, 22);

    /* actors */
    for (var i = 0; i < 3; i++) {
      var eview = d.view.enemies[i];
      if (!eview) continue;
      var est = actorRenderState(d, 'enemy', i, t);
      drawActor(ctx, eview.id, est.x, est.y, est.pose);
    }
    for (var j = 0; j < 4; j++) {
      var hview = d.view.heroes[j];
      if (!hview) continue;
      var hst = actorRenderState(d, 'hero', j, t);
      drawActor(ctx, hview.id, hst.x, hst.y, hst.pose);
    }

    /* magic, projectiles, hits, numbers */
    drawWorldEffects(ctx, d, t);

    /* target cursor */
    drawTargetArrow(ctx, d, t);

    /* fixed lower band */
    drawBand(ctx, d, t);

    /* escape confirmation floats above the field */
    drawConfirmModal(ctx, d);
  }

  /* -------------------- public start -------------------- */
  function startDuel(potions, onFinish) {
    if (typeof potions === 'function' && onFinish === undefined) {
      onFinish = potions;
      potions = undefined;
    }
    var Battle = root.Battle;
    if (!Battle || typeof Battle.create !== 'function') return;
    var battle = Battle.create(SEED);
    if (typeof potions === 'number' && isFinite(potions)) battle.potions = Math.max(0, Math.floor(potions));
    var d = {
      battle: battle,
      onFinish: typeof onFinish === 'function' ? onFinish : null,
      phase: 'command',
      stage: 'menu',
      active: firstLivingHero(battle),
      menuIndex: 0,
      commands: new Array(battle.heroes.length).fill(null),
      pendingAction: null,
      targetSide: 'enemy',
      targetCandidates: [],
      targetPos: 0,
      hint: null,
      confirmChoice: 0,
      round: battle.round + 1,
      view: cloneState(battle),
      logQueue: [],
      event: null,
      floaters: [],
      particles: [],
      lcg: 0x9e3779b9,
      msg1: '',
      msg2: '',
      col1: '#f4f0e2',
      col2: '#ffd35a',
      result: null,
      resultT: 0,
      finished: false,
      lastT: null,
      clock: 0
    };
    duel = d;
    setCommandMessage(d);
  }

  root.Sanctuary = { draw: drawSanctuary, leader: drawLeader, actor: drawActor };
  root.Duel = { start: startDuel, draw: drawDuel, input: inputDuel };
})(typeof window !== 'undefined' ? window : globalThis);
