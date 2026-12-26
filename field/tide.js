/* Tower of Tides — Tidekeeper native pixel art
   Classic script. Owns window.TideSprite only.
   Native canvas is 96x96. All coordinates are local; the rig supplies motion.
   Anchors use the same local coordinate space. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  var W = 96, H = 96;

  var C = {
    out: '#051224',
    ink: '#071a30',
    deep: '#092238',
    face: '#0b2942',
    faceLt: '#164b69',
    robeD: '#0a3654',
    robeM: '#0f5f7c',
    robeL: '#17959c',
    robeG: '#35d6c2',
    robeH: '#a8fff2',
    foam: '#e6fffb',
    goldOut: '#3a2410',
    goldD: '#8a5a1c',
    goldM: '#d39a35',
    goldL: '#ffd66e',
    goldH: '#fff3b8',
    aqua: '#5fe8d8',
    white: '#ffffff'
  };

  var ANCHORS = {
    core: { x: 50, y: 44 },
    head: { x: 55, y: 23 },
    weapon: { x: 85, y: 10 },
    trident: { x: 85, y: 10 },
    crown: { x: 55, y: 7 },
    hand: { x: 27, y: 67 },
    base: { x: 48, y: 91 },
    feet: { x: 48, y: 91 }
  };

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function frac(v) { return v - Math.floor(v); }
  function hash(i, s) {
    var v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
    return v - Math.floor(v);
  }

  function hexRgb(h) {
    var n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mixHex(a, b, f) {
    var x = hexRgb(a), y = hexRgb(b);
    f = clamp(f, 0, 1);
    function m(i) { return Math.round(x[i] + (y[i] - x[i]) * f); }
    var r = m(0), g = m(1), bl = m(2);
    return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
  }

  function palette(stage) {
    var f = (stage / 3) * 0.30;
    return {
      goldD: mixHex(C.goldD, '#5d6a76', f),
      goldM: mixHex(C.goldM, '#6b7a86', f),
      goldL: mixHex(C.goldL, '#85939d', f),
      goldH: mixHex(C.goldH, '#a8b3ba', f),
      alpha: 1 - stage * 0.14
    };
  }

  /* ------------------------------------------------------------------ *
   *  Crisp pixel helpers (local fillRect only)
   * ------------------------------------------------------------------ */
  function R(ctx, x, y, w, h, c, a) {
    if (a === undefined) a = 1;
    if (a <= 0.004) return;
    var ix = Math.round(x), iy = Math.round(y);
    var iw = Math.round(w), ih = Math.round(h);
    if (iw <= 0 || ih <= 0) return;
    if (ix + iw <= 0 || iy + ih <= 0 || ix >= W || iy >= H) return;
    ctx.globalAlpha = a;
    ctx.fillStyle = c;
    ctx.fillRect(ix, iy, iw, ih);
    ctx.globalAlpha = 1;
  }

  function poly(ctx, pts, color, alpha) {
    if (alpha === undefined) alpha = 1;
    if (alpha <= 0.004 || !pts || pts.length < 3) return;
    var minY = 1e9, maxY = -1e9, i;
    for (i = 0; i < pts.length; i++) {
      if (pts[i][1] < minY) minY = pts[i][1];
      if (pts[i][1] > maxY) maxY = pts[i][1];
    }
    var y0 = Math.max(0, Math.floor(minY));
    var y1 = Math.min(H, Math.ceil(maxY));
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    for (var y = y0; y < y1; y++) {
      var sy = y + 0.5, xs = [];
      for (i = 0; i < pts.length; i++) {
        var p = pts[i], q = pts[(i + 1) % pts.length];
        if ((p[1] <= sy && q[1] > sy) || (q[1] <= sy && p[1] > sy)) {
          xs.push(p[0] + (sy - p[1]) / (q[1] - p[1]) * (q[0] - p[0]));
        }
      }
      xs.sort(function (a, b) { return a - b; });
      for (var j = 0; j + 1 < xs.length; j += 2) {
        var xa = Math.round(clamp(xs[j], 0, W));
        var xb = Math.round(clamp(xs[j + 1], 0, W));
        if (xb > xa) ctx.fillRect(xa, y, xb - xa, 1);
      }
    }
    ctx.globalAlpha = 1;
  }

  function ellipse(ctx, cx, cy, rx, ry, color, alpha) {
    if (alpha === undefined) alpha = 1;
    if (rx <= 0 || ry <= 0 || alpha <= 0.004) return;
    var y0 = Math.max(0, Math.floor(cy - ry));
    var y1 = Math.min(H, Math.ceil(cy + ry));
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    for (var y = y0; y < y1; y++) {
      var dy = (y + 0.5 - cy) / ry;
      if (dy <= -1 || dy >= 1) continue;
      var span = rx * Math.sqrt(1 - dy * dy);
      var xa = Math.round(clamp(cx - span, 0, W));
      var xb = Math.round(clamp(cx + span, 0, W));
      if (xb > xa) ctx.fillRect(xa, y, xb - xa, 1);
    }
    ctx.globalAlpha = 1;
  }

  function line(ctx, x0, y0, x1, y1, color, thick, alpha) {
    if (alpha === undefined) alpha = 1;
    if (alpha <= 0.004) return;
    var ddx = x1 - x0, ddy = y1 - y0;
    var steps = Math.max(1, Math.round(Math.max(Math.abs(ddx), Math.abs(ddy))));
    var half = Math.floor((thick || 1) / 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    for (var i = 0; i <= steps; i++) {
      var u = steps === 0 ? 0 : i / steps;
      var x = Math.round(x0 + ddx * u) - half;
      var y = Math.round(y0 + ddy * u) - half;
      ctx.fillRect(x, y, thick || 1, thick || 1);
    }
    ctx.globalAlpha = 1;
  }

  function path(ctx, pts, color, thick, alpha) {
    for (var i = 0; i + 1 < pts.length; i++) {
      line(ctx, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], color, thick, alpha);
    }
  }

  function pixelArc(ctx, cx, cy, rx, ry, a0, a1, color, thick, alpha) {
    if (alpha === undefined) alpha = 1;
    if (alpha <= 0.004) return;
    var steps = Math.max(6, Math.ceil(Math.max(rx, ry) * Math.abs(a1 - a0) * 1.1));
    var half = Math.floor((thick || 1) / 2);
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    for (var i = 0; i <= steps; i++) {
      var a = a0 + (a1 - a0) * (i / steps);
      var x = Math.round(cx + Math.cos(a) * rx) - half;
      var y = Math.round(cy + Math.sin(a) * ry) - half;
      if (x < -thick || x >= W || y < -thick || y >= H) continue;
      ctx.fillRect(x, y, thick || 1, thick || 1);
    }
    ctx.globalAlpha = 1;
  }

  function liftPts(pts, lift, cutoff, span) {
    if (!lift) return pts;
    var out = [];
    for (var i = 0; i < pts.length; i++) {
      var x = pts[i][0], y = pts[i][1];
      var k = clamp((cutoff - y) / span, 0, 1);
      out.push([x, y - lift * k]);
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  Backdrop: storm aura, tall rear crests, wave base
   * ------------------------------------------------------------------ */
  function boltPath(x0, y0, x1, y1, seed, n) {
    var pts = [[x0, y0]];
    var ddx = x1 - x0, ddy = y1 - y0;
    var len = Math.sqrt(ddx * ddx + ddy * ddy) || 1;
    var nx = -ddy / len, ny = ddx / len;
    for (var i = 1; i < n; i++) {
      var u = i / n;
      var j = (hash(i * 7 + 3, seed) - 0.5) * 12;
      pts.push([Math.round(x0 + ddx * u + nx * j), Math.round(y0 + ddy * u + ny * j)]);
    }
    pts.push([x1, y1]);
    return pts;
  }

  function drawBolt(ctx, pts, env) {
    if (env <= 0.03) return;
    path(ctx, pts, '#2e86d8', 4, 0.22 * env);
    path(ctx, pts, '#7fffe8', 2, 0.65 * env);
    path(ctx, pts, '#ffffff', 1, 0.92 * env);
  }

  function drawStormBack(ctx, t, form) {
    if (form < 3) return;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.1);
    ellipse(ctx, 47, 54, 43, 40, '#11718a', 0.10 + 0.025 * pulse);
    ellipse(ctx, 47, 54, 33, 32, '#2aa7b4', 0.07 + 0.03 * pulse);
    pixelArc(ctx, 47, 48, 38, 17, t * 0.7, t * 0.7 + 1.1, '#4fe0cc', 2, 0.34);
    pixelArc(ctx, 47, 48, 38, 17, t * 0.7 + 2.5, t * 0.7 + 3.3, '#a8fff2', 1, 0.36);
    pixelArc(ctx, 47, 48, 38, 17, -t * 0.55 + 1.4, -t * 0.55 + 2.2, '#2e86d8', 2, 0.36);
    pixelArc(ctx, 47, 54, 42, 38, t * 0.35, t * 0.35 + 0.55, '#7fffe8', 2, 0.36);
    pixelArc(ctx, 47, 54, 42, 38, t * 0.35 + 2.2, t * 0.35 + 2.6, '#b8fff8', 1, 0.34);
    var period = 1.65;
    var cyc = Math.floor(t / period), ph = frac(t / period);
    var env = Math.pow(Math.sin(Math.PI * ph), 2);
    if (env > 0.04) {
      drawBolt(ctx, boltPath(5, 5, 19, 39, 11 + cyc * 17, 6), env);
      if (hash(cyc + 5, 4) > 0.25) {
        drawBolt(ctx, boltPath(92, 4, 78, 36, 29 + cyc * 13, 5), env * 0.8);
      }
    }
  }

  function drawRearCrests(ctx, t, form) {
    if (form < 2) return;
    var lift = form >= 3 ? 13 : 0;
    var lift2 = form >= 3 ? 10 : 0;
    var boost = form >= 3 ? 1 : 0;

    /* left rising wave crown */
    var LO = liftPts([[0, 94], [0, 82], [2, 70], [6, 60], [11, 53], [17, 49], [23, 48], [28, 51], [31, 56], [30, 61], [27, 64], [23, 64], [21, 62], [22, 58], [20, 55], [16, 55], [12, 59], [8, 66], [5, 76], [4, 86], [5, 94]], lift, 74, 26);
    poly(ctx, LO, C.out, 1);
    var LI = liftPts([[2, 92], [2, 82], [4, 71], [8, 62], [12, 56], [18, 52], [23, 51], [27, 53], [29, 57], [28, 60], [26, 62], [24, 61], [24, 58], [22, 56], [18, 57], [14, 61], [10, 68], [7, 77], [6, 86], [7, 92]], lift, 74, 26);
    poly(ctx, LI, form >= 3 ? '#0a3a5c' : C.robeD, 1);
    var LI2 = liftPts([[4, 89], [5, 79], [8, 69], [12, 62], [17, 57], [22, 54], [26, 55], [27, 58], [25, 60], [23, 58], [19, 59], [15, 63], [11, 70], [8, 79], [7, 89]], lift, 74, 26);
    poly(ctx, LI2, C.robeM, 0.96);
    var LI3 = liftPts([[6, 85], [8, 75], [12, 67], [17, 61], [21, 57], [25, 56], [26, 58], [22, 58], [18, 62], [13, 69], [9, 79], [8, 86]], lift, 74, 26);
    poly(ctx, LI3, C.robeL, 0.95);
    var LI4 = liftPts([[8, 79], [11, 70], [15, 64], [19, 60], [23, 58], [24, 58], [20, 61], [16, 65], [12, 72], [10, 80]], lift, 74, 26);
    poly(ctx, LI4, C.robeG, 0.9);
    var LI5 = liftPts([[10, 76], [13, 69], [17, 64], [21, 61]], lift, 74, 26);
    path(ctx, LI5, C.robeH, 1, 0.8);

    /* foam beads riding the left crest */
    var lb = liftPts([[18, 48], [22, 47], [26, 49], [29, 54], [29, 59], [26, 62], [23, 62]], lift, 74, 26);
    for (var i = 0; i < lb.length; i++) {
      var wb = Math.round(Math.sin(t * 2.0 + i * 0.9));
      var rr = 1 + (i % 2) + boost;
      ellipse(ctx, lb[i][0] + wb, lb[i][1] - 1, rr, rr, C.foam, 0.92);
      ellipse(ctx, lb[i][0] + wb + 1, lb[i][1], rr - 0.6, rr - 0.6, C.robeG, 0.75);
    }

    /* right rising wave crown (behind trident) */
    var RO = liftPts([[60, 94], [64, 86], [69, 78], [75, 71], [81, 66], [87, 65], [92, 68], [94, 73], [92, 77], [89, 77], [88, 72], [85, 69], [81, 71], [77, 77], [73, 85], [71, 94]], lift2, 86, 22);
    poly(ctx, RO, C.out, 1);
    var RI = liftPts([[64, 92], [67, 86], [72, 79], [77, 73], [82, 69], [87, 68], [91, 70], [92, 73], [91, 75], [89, 75], [88, 71], [85, 71], [81, 73], [77, 79], [74, 86], [72, 92]], lift2, 86, 22);
    poly(ctx, RI, C.robeD, 1);
    var RI2 = liftPts([[67, 89], [70, 84], [74, 78], [79, 73], [84, 70], [88, 70], [90, 72], [89, 73], [86, 72], [82, 74], [78, 79], [75, 85], [73, 89]], lift2, 86, 22);
    poly(ctx, RI2, C.robeM, 0.95);
    var RI3 = liftPts([[71, 85], [74, 80], [78, 75], [82, 72], [86, 71], [88, 71], [86, 73], [82, 74], [78, 78], [75, 83], [73, 87]], lift2, 86, 22);
    poly(ctx, RI3, C.robeL, 0.92);
    var rb = liftPts([[83, 67], [87, 66], [91, 69], [92, 73], [90, 76]], lift2, 86, 22);
    for (var j = 0; j < rb.length; j++) {
      var wb2 = Math.round(Math.sin(t * 1.9 + j * 1.1));
      ellipse(ctx, rb[j][0] + wb2, rb[j][1] - 1, 1 + (j % 2), 1 + (j % 2), C.foam, 0.9);
      ellipse(ctx, rb[j][0] + wb2 + 1, rb[j][1], 1, 1, C.robeG, 0.75);
    }

    /* spray thrown off both crests */
    var tips = [liftPts([[28, 55]], lift, 74, 26)[0], liftPts([[88, 68]], lift2, 86, 22)[0]];
    for (var s = 0; s < 5 + boost * 2; s++) {
      var tip = tips[s % 2];
      var dir = s % 2 ? 1 : -1;
      var period = 1.1 + hash(s, 41) * 0.8;
      var ph = frac(t / period + hash(s, 42));
      var env = Math.sin(Math.PI * ph);
      if (env < 0.08) continue;
      var dist = 2 + ph * (8 + boost * 4);
      var sx = tip[0] + dir * dist * 0.55;
      var sy = tip[1] - dist * 0.8 + ph * ph * 8;
      R(ctx, sx, sy, s % 3 === 0 ? 2 : 1, 2, s % 2 ? C.foam : C.robeG, env * 0.85);
    }
  }

  function drawBaseBack(ctx, t, form) {
    var pulse = 0.5 + 0.5 * Math.sin(t * 1.7);
    /* main curving wave base */
    poly(ctx, [[4, 94], [6, 90], [12, 87], [20, 85], [28, 86], [36, 88], [44, 89], [54, 88], [64, 86], [74, 85], [82, 86], [89, 89], [93, 93], [94, 95], [4, 95]], C.out, 1);
    poly(ctx, [[8, 94], [10, 91], [16, 88], [23, 87], [30, 88], [38, 90], [45, 91], [54, 90], [63, 88], [72, 87], [80, 88], [87, 91], [90, 94], [86, 95], [11, 95]], C.robeD, 1);
    poly(ctx, [[11, 93], [14, 91], [20, 89], [27, 89], [35, 91], [43, 92], [52, 92], [61, 90], [70, 89], [78, 89], [85, 91], [88, 93], [82, 95], [15, 95]], C.robeM, 0.95);
    /* left curling wave ribbon */
    poly(ctx, [[3, 93], [3, 86], [5, 80], [9, 75], [14, 72], [19, 70], [24, 70], [28, 72], [29, 76], [27, 79], [24, 80], [22, 78], [23, 75], [20, 74], [16, 76], [12, 80], [9, 85], [8, 89], [10, 93], [14, 95], [7, 95]], C.out, 1);
    poly(ctx, [[5, 92], [5, 86], [7, 81], [11, 77], [15, 74], [20, 72], [24, 72], [26, 74], [26, 77], [25, 78], [24, 77], [23, 76], [20, 75], [16, 77], [12, 81], [10, 85], [9, 89], [11, 92], [15, 94], [8, 94]], C.robeD, 1);
    poly(ctx, [[7, 90], [8, 84], [11, 80], [15, 77], [19, 75], [23, 74], [24, 76], [21, 77], [17, 79], [13, 82], [11, 86], [10, 90], [12, 92]], C.robeM, 0.96);
    poly(ctx, [[9, 88], [10, 84], [13, 81], [17, 79], [21, 77], [22, 78], [18, 80], [14, 83], [12, 86], [12, 89]], C.robeL, 0.95);
    var sh = Math.round(Math.sin(t * 1.8) * 0.8);
    poly(ctx, [[11, 87], [13, 83], [16, 81], [20, 78], [22, 78], [19, 81], [15, 84], [13, 88]], C.robeG, 0.85);
    /* crest foam */
    var foamPts = [[19, 69], [22, 69], [25, 70], [27, 72], [28, 75], [27, 78], [25, 80], [22, 79]];
    for (var i = 0; i < foamPts.length; i++) {
      var wob = Math.round(Math.sin(t * 2.1 + i * 0.8)) + (i === 0 ? sh : 0);
      var rad = i < 5 ? 1.6 : 1.1;
      ellipse(ctx, foamPts[i][0] + wob, foamPts[i][1], rad, rad, C.foam, 0.95);
      ellipse(ctx, foamPts[i][0] + wob + 1, foamPts[i][1] + 1, 1, 1, C.robeG, 0.8);
    }
    /* mist glow under the water */
    ellipse(ctx, 48, 93, 44, 4, C.robeG, 0.08 + 0.03 * pulse);
    /* form 2/3 extra swell on the right base */
    if (form >= 2) {
      poly(ctx, [[74, 93], [77, 88], [82, 85], [88, 84], [93, 86], [95, 91], [94, 95], [78, 95]], C.out, 1);
      poly(ctx, [[78, 93], [80, 89], [84, 87], [88, 87], [92, 88], [93, 92], [90, 94], [81, 94]], C.robeM, 0.95);
      poly(ctx, [[82, 92], [84, 89], [88, 88], [91, 89], [91, 91], [87, 92], [84, 93]], C.robeL, 0.85);
      ellipse(ctx, 86, 84, 2, 1.8, C.foam, 0.9);
      ellipse(ctx, 89, 85, 1.6, 1.5, C.foam, 0.85);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Trident
   * ------------------------------------------------------------------ */
  function drawTrident(ctx, t, pose, form, stage, wx, pal, armorA) {
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + 0.9);
    var gp = pose === 'attack' ? 1 : 0;

    /* subtle glow behind head for form 2+ */
    if (form >= 2) {
      ellipse(ctx, 85 + wx, 11, 11 + gp + (form >= 3 ? 3 : 0), 12 + gp, C.robeG, 0.10 + 0.04 * pulse);
    }

    /* shaft */
    R(ctx, 82 + wx, 18, 6, 71, C.out, 1);
    R(ctx, 83 + wx, 19, 4, 70, pal.goldM, armorA);
    R(ctx, 83 + wx, 20, 1, 68, pal.goldL, armorA);
    R(ctx, 86 + wx, 20, 1, 68, pal.goldD, armorA);
    /* butt spike in the water */
    poly(ctx, [[82 + wx, 88], [85 + wx, 95], [88 + wx, 88]], C.out, 1);
    poly(ctx, [[83 + wx, 88], [85 + wx, 93], [87 + wx, 88]], pal.goldM, armorA);
    R(ctx, 84 + wx, 88, 1, 5, pal.goldH, armorA);
    /* gold rings */
    var rings = [33, 55, 73];
    for (var i = 0; i < rings.length; i++) {
      var ry = rings[i];
      R(ctx, 80 + wx, ry, 10, 4, C.out, 1);
      R(ctx, 81 + wx, ry + 1, 8, 2, pal.goldL, armorA);
      R(ctx, 82 + wx, ry + 2, 6, 1, pal.goldD, armorA);
      R(ctx, 82 + wx, ry + 1, 3, 1, pal.goldH, armorA);
    }

    /* trident head silhouette */
    poly(ctx, [[79 + wx, 18], [75 + wx, 14], [74 + wx, 7], [77 + wx, 6], [78 + wx, 12], [82 + wx, 16]], C.out, 1);
    poly(ctx, [[88 + wx, 16], [91 + wx, 12], [92 + wx, 6], [90 + wx, 5], [89 + wx, 12], [85 + wx, 17]], C.out, 1);
    poly(ctx, [[82 + wx, 20], [83 + wx, 4], [85 + wx, 0], [87 + wx, 4], [88 + wx, 20], [85 + wx, 23]], C.out, 1);
    poly(ctx, [[76 + wx, 15], [93 + wx, 15], [94 + wx, 21], [88 + wx, 24], [82 + wx, 24], [75 + wx, 21]], C.out, 1);

    /* inner gold: outer left prong */
    poly(ctx, [[78 + wx, 16], [76 + wx, 13], [76 + wx, 8], [77 + wx, 8], [78 + wx, 13], [81 + wx, 16]], pal.goldM, armorA);
    R(ctx, 76 + wx, 8, 1, 5, pal.goldH, armorA);
    R(ctx, 77 + wx, 12, 1, 2, pal.goldD, armorA);
    R(ctx, 74 + wx, 6, 3, 1, pal.goldL, armorA);
    /* inner gold: outer right prong */
    poly(ctx, [[89 + wx, 16], [90 + wx, 12], [90 + wx, 7], [91 + wx, 7], [91 + wx, 13], [86 + wx, 17]], pal.goldM, armorA);
    R(ctx, 90 + wx, 7, 1, 5, pal.goldH, armorA);
    R(ctx, 89 + wx, 12, 1, 2, pal.goldD, armorA);
    R(ctx, 91 + wx, 5, 2, 1, pal.goldL, armorA);

    /* center spike: gold edges, luminous tide core */
    poly(ctx, [[84 + wx, 20], [85 + wx, 4], [85 + wx, 1], [87 + wx, 4], [87 + wx, 20], [85 + wx, 22]], pal.goldM, armorA);
    R(ctx, 84 + wx, 5, 1, 15, pal.goldL, armorA);
    R(ctx, 87 + wx, 5, 1, 15, pal.goldD, armorA);
    R(ctx, 85 + wx, 1, 1, 4, pal.goldH, armorA);
    R(ctx, 85 + wx, 6, 1, 11, C.robeG, 0.85);
    R(ctx, 85 + wx, 7, 1, 5 + (form >= 2 ? 1 : 0), C.foam, 0.72 + 0.2 * pulse);
    R(ctx, 86 + wx, 9, 1, 5, C.robeL, 0.7);

    /* crossguard / collar */
    poly(ctx, [[77 + wx, 17], [91 + wx, 17], [92 + wx, 20], [87 + wx, 22], [83 + wx, 22], [78 + wx, 20]], pal.goldM, armorA);
    R(ctx, 78 + wx, 17, 13, 1, pal.goldH, armorA);
    R(ctx, 79 + wx, 20, 12, 1, pal.goldD, armorA);
    R(ctx, 80 + wx, 19, 2, 1, pal.goldL, armorA);
    R(ctx, 89 + wx, 18, 2, 1, pal.goldL, armorA);
    R(ctx, 77 + wx, 16, 2, 1, pal.goldL, armorA);

    /* aqua jewel set into the head */
    ellipse(ctx, 85 + wx, 18, 4.5, 4, C.robeG, 0.28 + 0.12 * pulse);
    R(ctx, 84 + wx, 16, 3, 5, C.out, 1);
    R(ctx, 84 + wx, 17, 3, 3, C.robeL, 1);
    R(ctx, 85 + wx, 17, 1, 3, C.robeH, 0.95);
    R(ctx, 85 + wx, 17, 1, 1 + (pulse > 0.5 ? 1 : 0), C.white, 1);
    /* tips caps */
    R(ctx, 74 + wx, 7, 2, 2, C.out, 1);
    R(ctx, 91 + wx, 5, 2, 2, C.out, 1);
    R(ctx, 84 + wx, 0, 3, 2, C.out, 1);

    /* glint on the trident jewel */
    var ga = 0.35 + 0.5 * pulse + (pose === 'attack' ? 0.15 : 0);
    if (ga > 0.35) {
      var g = 2 + Math.round(2 * pulse);
      R(ctx, 85 + wx - g, 18, g * 2 + 1, 1, C.foam, Math.min(1, ga) * 0.6);
      R(ctx, 85 + wx, 18 - g, 1, g * 2 + 1, C.foam, Math.min(1, ga) * 0.6);
    }
    if (form >= 3) {
      /* crackling energy between prongs */
      var ph = frac(t / 1.1 + 0.2);
      var env = Math.pow(Math.sin(Math.PI * ph), 2);
      if (env > 0.06) {
        var p1 = [[77 + wx, 9], [79 + wx, 12], [80 + wx, 10], [82 + wx, 13], [84 + wx, 11], [86 + wx, 15]];
        var p2 = [[86 + wx, 8], [88 + wx, 11], [89 + wx, 9], [91 + wx, 12], [92 + wx, 10]];
        path(ctx, p1, C.robeG, 1, env * 0.8);
        path(ctx, p1, C.white, 1, env * 0.5);
        path(ctx, p2, C.robeG, 1, env * 0.75);
      }
    }
    if (pose === 'attack') {
      ellipse(ctx, 85 + wx, 17, 8, 6, C.robeG, 0.22);
      var spark = [[71, 3], [93, 3], [69, 20], [95, 18]];
      for (var s = 0; s < spark.length; s++) {
        R(ctx, spark[s][0] + wx, spark[s][1], 2, 2, s % 2 ? C.foam : C.robeG, 0.9);
        R(ctx, spark[s][0] + wx + (s % 2 ? -2 : 2), spark[s][1] + 3, 1, 1, C.white, 0.75);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Robe skirt, layers and gold hem
   * ------------------------------------------------------------------ */
  function drawSkirt(ctx, t, pose, form, pal, armorA) {
    var s = pose === 'attack' ? 1 : (pose === 'hit' ? -1 : 0);
    function W(pts) {
      var out = [];
      for (var i = 0; i < pts.length; i++) {
        var x = pts[i][0], y = pts[i][1];
        var amp = clamp((y - 58) / 16, 0, 1.7);
        var w = Math.round(Math.sin(t * 1.9 + y * 0.13 + x * 0.045) * amp);
        out.push([x + w + s * amp * 0.4, y]);
      }
      return out;
    }

    /* silhouette */
    poly(ctx, W([[33, 49], [66, 49], [70, 56], [76, 64], [81, 73], [79, 82], [74, 88], [65, 91], [53, 93], [41, 92], [29, 90], [18, 88], [9, 84], [10, 81], [18, 78], [14, 73], [19, 66], [26, 58]]), C.out, 1);
    /* deep base */
    poly(ctx, W([[35, 51], [64, 51], [68, 57], [73, 65], [77, 73], [76, 80], [72, 85], [63, 88], [52, 90], [41, 89], [30, 87], [20, 86], [13, 83], [15, 81], [22, 78], [18, 74], [23, 67], [29, 60]]), C.robeD, 1);
    /* deep shadow folds */
    poly(ctx, W([[22, 76], [28, 66], [33, 60], [33, 70], [30, 82], [27, 86], [21, 84], [16, 81]]), '#082a45', 0.95);
    poly(ctx, W([[43, 58], [47, 60], [45, 70], [47, 80], [45, 87], [42, 86], [43, 77], [41, 68]]), '#082d49', 0.9);
    poly(ctx, W([[60, 63], [64, 69], [68, 77], [67, 82], [63, 85], [61, 78], [58, 70]]), '#082d49', 0.9);
    /* mid luminous sheet */
    poly(ctx, W([[38, 57], [60, 57], [64, 65], [68, 73], [68, 79], [63, 84], [55, 86], [47, 86], [41, 82], [40, 75], [42, 67], [44, 61]]), C.robeM, 0.97);
    /* bright cloth ribbons */
    poly(ctx, W([[42, 57], [46, 58], [44, 68], [42, 77], [44, 85], [41, 87], [38, 79], [39, 69]]), C.robeL, 0.96);
    poly(ctx, W([[55, 58], [59, 59], [62, 67], [66, 75], [64, 81], [61, 83], [60, 76], [56, 68], [53, 62]]), C.robeL, 0.96);
    poly(ctx, W([[23, 74], [28, 68], [31, 72], [29, 80], [25, 84], [20, 84], [17, 81]]), C.robeL, 0.88);
    /* glowing water sheen on folds */
    poly(ctx, W([[44, 60], [45, 62], [43, 71], [42, 78], [43, 83], [42, 84], [41, 78], [42, 70]]), C.robeG, 0.9);
    poly(ctx, W([[57, 60], [59, 63], [61, 69], [64, 76], [63, 80], [62, 78], [60, 72], [57, 65]]), C.robeG, 0.9);
    poly(ctx, W([[27, 72], [29, 70], [29, 78], [27, 82], [24, 82]]), C.robeG, 0.75);
    poly(ctx, W([[35, 66], [37, 64], [36, 74], [37, 82], [35, 84], [34, 78]]), C.robeL, 0.7);
    /* foam highlights along ridges */
    var hi = W([[44, 61], [43, 68], [42, 74], [58, 61], [60, 66], [62, 72], [28, 71], [27, 76]]);
    for (var i = 0; i < hi.length; i++) {
      var tw = 0.5 + 0.5 * Math.sin(t * 2.2 - i * 1.1);
      if (tw > 0.35) R(ctx, hi[i][0], hi[i][1], 1, 2, C.robeH, 0.55 + 0.35 * tw);
    }
    /* gold hem band */
    poly(ctx, W([[13, 82], [18, 86], [28, 88], [40, 90], [52, 90], [63, 88], [72, 85], [77, 81], [80, 83], [74, 88], [64, 91], [52, 93], [40, 92], [28, 90], [17, 88], [10, 84]]), pal.goldD, 0.55 + 0.45 * armorA);
    poly(ctx, W([[15, 83], [20, 86], [29, 88], [40, 90], [52, 90], [63, 88], [72, 85], [76, 82], [78, 83], [73, 86], [63, 89], [52, 91], [40, 90], [29, 88], [20, 87], [15, 84]]), pal.goldM, armorA);
    var gl = W([[18, 84], [24, 86], [30, 88], [38, 89], [47, 89], [56, 89], [64, 87], [71, 84], [74, 83]]);
    for (var j = 0; j < gl.length; j++) {
      R(ctx, gl[j][0], gl[j][1], 2, 1, pal.goldH, armorA * 0.9);
    }
    /* embroidered tide curls on the skirt */
    var sw = Math.round(Math.sin(t * 2.4) * 0.6);
    R(ctx, 50 + sw, 72, 1, 1, C.robeH, 0.75);
    R(ctx, 51 + sw, 73, 2, 1, C.robeG, 0.8);
    R(ctx, 52 + sw, 74, 1, 2, C.robeG, 0.75);
    R(ctx, 50 + sw, 76, 2, 1, C.robeH, 0.7);
    /* water droplets flicking off the train */
    if (form >= 2) {
      for (var d = 0; d < 3; d++) {
        var ph = frac(t / (1.2 + d * 0.4) + d * 0.31);
        var env = Math.sin(Math.PI * ph);
        if (env < 0.1) continue;
        var ddx = 8 - ph * (6 + d * 2);
        var ddy = 86 - ph * (8 + d * 2) + ph * ph * 5;
        R(ctx, ddx, ddy, 2, 1, d % 2 ? C.foam : C.robeG, env * 0.8);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Torso, cuirass, belt, sash tails
   * ------------------------------------------------------------------ */
  function drawTorso(ctx, t, pose, form, stage, lx, pal, armorA) {
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    var cx0 = 50 + lx;

    /* neck */
    R(ctx, 50 + lx, 27, 9, 9, C.out, 1);
    R(ctx, 51 + lx, 28, 7, 8, C.face, 1);
    R(ctx, 53 + lx, 29, 3, 5, C.faceLt, 0.75);

    /* torso silhouette */
    poly(ctx, [[35 + lx, 31], [64 + lx, 31], [67 + lx, 40], [65 + lx, 52], [59 + lx, 58], [43 + lx, 58], [36 + lx, 52], [33 + lx, 41]], C.out, 1);
    poly(ctx, [[37 + lx, 33], [62 + lx, 33], [64 + lx, 41], [62 + lx, 51], [58 + lx, 56], [44 + lx, 56], [38 + lx, 51], [35 + lx, 41]], C.robeD, 1);
    poly(ctx, [[42 + lx, 35], [58 + lx, 35], [60 + lx, 42], [59 + lx, 51], [56 + lx, 54], [46 + lx, 54], [42 + lx, 51], [40 + lx, 42]], C.robeM, 1);
    R(ctx, 48 + lx, 36, 6, 14, C.robeL, 0.6);
    R(ctx, 50 + lx, 36, 2, 15, C.robeG, 0.55);

    /* cuirass */
    var A = armorA;
    poly(ctx, [[38 + lx, 35], [62 + lx, 35], [65 + lx, 42], [63 + lx, 51], [57 + lx, 56], [47 + lx, 56], [39 + lx, 51], [36 + lx, 42]], C.out, 1);
    poly(ctx, [[40 + lx, 37], [60 + lx, 37], [62 + lx, 42], [60 + lx, 50], [55 + lx, 54], [47 + lx, 54], [40 + lx, 50], [38 + lx, 42]], pal.goldM, A);
    /* lit left plate */
    poly(ctx, [[41 + lx, 38], [48 + lx, 38], [46 + lx, 46], [42 + lx, 50], [39 + lx, 48], [38 + lx, 42]], pal.goldL, A * 0.95);
    poly(ctx, [[42 + lx, 38], [45 + lx, 38], [44 + lx, 44], [41 + lx, 47], [40 + lx, 43]], pal.goldH, A * 0.8);
    /* shadowed right plate */
    poly(ctx, [[53 + lx, 38], [59 + lx, 38], [60 + lx, 42], [59 + lx, 49], [55 + lx, 53], [52 + lx, 50], [54 + lx, 44]], pal.goldD, A);
    poly(ctx, [[57 + lx, 39], [59 + lx, 42], [58 + lx, 48], [55 + lx, 51], [56 + lx, 46], [55 + lx, 41]], pal.goldM, A * 0.9);
    /* top trim */
    R(ctx, 41 + lx, 37, 18, 1, pal.goldH, A * 0.9);
    R(ctx, 40 + lx, 50, 4, 1, pal.goldH, A * 0.7);
    R(ctx, 55 + lx, 53, 3, 1, pal.goldH, A * 0.6);

    /* chest core gem in an ornate bezel */
    ellipse(ctx, cx0, 44, 9, 9, C.robeG, 0.16 + 0.06 * pulse + (form >= 3 ? 0.06 : 0));
    poly(ctx, [[cx0, 37], [cx0 + 7, 44], [cx0, 51], [cx0 - 7, 44]], C.out, 1);
    poly(ctx, [[cx0, 38], [cx0 + 6, 44], [cx0, 50], [cx0 - 6, 44]], pal.goldL, A);
    poly(ctx, [[cx0, 39], [cx0 + 5, 44], [cx0, 49], [cx0 - 5, 44]], C.robeD, 1);
    poly(ctx, [[cx0, 40], [cx0 + 4, 44], [cx0, 48], [cx0 - 4, 44]], C.robeL, 1);
    poly(ctx, [[cx0, 41], [cx0 + 3, 44], [cx0, 47], [cx0 - 3, 44]], C.robeG, 1);
    R(ctx, cx0 - 1, 42, 2, 4, C.robeH, 0.95);
    R(ctx, cx0 - 1, 43, 1, 1 + (pulse > 0.45 ? 1 : 0), C.white, 1);
    R(ctx, cx0 - 5, 42, 1, 1, pal.goldH, A * 0.9);
    R(ctx, cx0 + 4, 45, 1, 1, pal.goldH, A * 0.8);

    /* battle damage cracks and missing plates */
    if (stage >= 1) {
      path(ctx, [[42 + lx, 39], [44 + lx, 43], [43 + lx, 46], [45 + lx, 48]], '#1b1208', 1, 0.85);
      path(ctx, [[58 + lx, 38], [56 + lx, 42], [57 + lx, 45]], '#1b1208', 1, 0.85);
    }
    if (stage >= 2) {
      poly(ctx, [[38 + lx, 41], [43 + lx, 41], [42 + lx, 46], [39 + lx, 45]], C.robeD, 0.96);
      R(ctx, 42 + lx, 41, 1, 5, C.out, 0.8);
      R(ctx, 38 + lx, 45, 5, 1, C.out, 0.8);
      path(ctx, [[51 + lx, 37], [49 + lx, 40], [51 + lx, 42]], '#1b1208', 1, 0.8);
    }
    if (stage >= 3) {
      poly(ctx, [[56 + lx, 41], [61 + lx, 41], [61 + lx, 47], [58 + lx, 48], [56 + lx, 45]], C.robeM, 0.95);
      R(ctx, 56 + lx, 41, 1, 7, C.out, 0.8);
      R(ctx, 56 + lx, 47, 5, 1, C.out, 0.8);
      path(ctx, [[47 + lx, 46], [49 + lx, 50], [48 + lx, 53]], '#1b1208', 1, 0.85);
    }

    /* belt and sash */
    poly(ctx, [[33 + lx, 50], [66 + lx, 50], [69 + lx, 56], [63 + lx, 58], [49 + lx, 59], [35 + lx, 58], [31 + lx, 55]], C.out, 1);
    poly(ctx, [[35 + lx, 52], [65 + lx, 52], [66 + lx, 55], [62 + lx, 56], [49 + lx, 57], [36 + lx, 56], [33 + lx, 55]], pal.goldM, A);
    R(ctx, 36 + lx, 52, 26, 1, pal.goldH, A * 0.9);
    R(ctx, 36 + lx, 56, 26, 1, pal.goldD, A);
    R(ctx, 38 + lx, 54, 6, 1, pal.goldL, A * 0.85);
    R(ctx, 58 + lx, 54, 5, 1, pal.goldD, A);
    /* buckle */
    poly(ctx, [[cx0, 49], [cx0 + 6, 54], [cx0, 60], [cx0 - 6, 54]], C.out, 1);
    poly(ctx, [[cx0, 50], [cx0 + 5, 54], [cx0, 59], [cx0 - 5, 54]], pal.goldL, A);
    poly(ctx, [[cx0, 52], [cx0 + 3, 54], [cx0, 57], [cx0 - 3, 54]], C.out, 1);
    R(ctx, cx0 - 1, 53, 2, 3, C.robeG, 1);
    R(ctx, cx0 - 1, 53, 1, 1, C.foam, 0.95);

    /* hanging sash tails */
    var sw = Math.round(Math.sin(t * 1.9) * 1.0);
    var sw2 = Math.round(Math.sin(t * 1.9 + 1.2) * 1.0);
    poly(ctx, [[37 + lx, 56], [43 + lx, 56], [44 + lx, 63], [42 + lx + sw, 72], [44 + lx + sw, 80], [40 + lx + sw, 83], [36 + lx + sw, 78], [39 + lx + sw, 70], [37 + lx, 63]], C.out, 1);
    poly(ctx, [[38 + lx, 57], [42 + lx, 57], [42 + lx, 64], [41 + lx + sw, 72], [42 + lx + sw, 79], [40 + lx + sw, 81], [38 + lx + sw, 77], [40 + lx + sw, 70], [38 + lx, 63]], C.robeM, 0.97);
    R(ctx, 39 + lx, 59, 1, 8, C.robeL, 0.9);
    R(ctx, 39 + lx + sw, 73, 1, 5, C.robeG, 0.85);
    R(ctx, 38 + lx + sw, 80, 3, 1, pal.goldL, A);
    R(ctx, 39 + lx + sw, 81, 2, 1, pal.goldM, A);

    poly(ctx, [[57 + lx, 56], [63 + lx, 56], [65 + lx, 62], [63 + lx + sw2, 70], [65 + lx + sw2, 76], [61 + lx + sw2, 79], [58 + lx + sw2, 74], [60 + lx + sw2, 67], [58 + lx, 61]], C.out, 1);
    poly(ctx, [[58 + lx, 57], [62 + lx, 57], [63 + lx, 62], [61 + lx + sw2, 70], [63 + lx + sw2, 75], [61 + lx + sw2, 77], [59 + lx + sw2, 73], [61 + lx + sw2, 67], [59 + lx, 61]], C.robeD, 0.97);
    R(ctx, 60 + lx, 59, 1, 6, C.robeM, 0.95);
    R(ctx, 61 + lx + sw2, 70, 1, 4, C.robeG, 0.8);
    R(ctx, 60 + lx + sw2, 76, 3, 1, pal.goldM, A * 0.95);
  }

  /* ------------------------------------------------------------------ *
   *  Arms and pauldrons
   * ------------------------------------------------------------------ */
  function drawLeftArm(ctx, t, pose, form, lx, pal, armorA) {
    var A = armorA;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.3 + 0.4);
    var ax = lx;

    /* sleeve */
    poly(ctx, [[26 + ax, 39], [34 + ax, 40], [35 + ax, 47], [32 + ax, 53], [26 + ax, 52], [24 + ax, 46]], C.out, 1);
    poly(ctx, [[27 + ax, 41], [32 + ax, 42], [33 + ax, 47], [30 + ax, 51], [27 + ax, 50], [26 + ax, 46]], C.robeM, 1);
    R(ctx, 28 + ax, 42, 2, 7, C.robeL, 0.9);
    R(ctx, 31 + ax, 44, 1, 6, C.robeD, 0.9);
    /* gold bracer */
    poly(ctx, [[23 + ax, 49], [32 + ax, 49], [34 + ax, 54], [31 + ax, 58], [25 + ax, 58], [22 + ax, 54]], C.out, 1);
    poly(ctx, [[24 + ax, 51], [31 + ax, 51], [32 + ax, 54], [30 + ax, 56], [26 + ax, 56], [24 + ax, 54]], pal.goldM, A);
    R(ctx, 25 + ax, 51, 6, 1, pal.goldL, A);
    R(ctx, 26 + ax, 52, 2, 2, pal.goldH, A * 0.85);
    R(ctx, 26 + ax, 56, 4, 1, pal.goldD, A);
    /* hand / glove */
    poly(ctx, [[26 + ax, 57], [32 + ax, 57], [33 + ax, 61], [30 + ax, 63], [26 + ax, 62], [24 + ax, 60]], C.out, 1);
    poly(ctx, [[27 + ax, 58], [31 + ax, 58], [31 + ax, 61], [29 + ax, 62], [26 + ax, 61], [26 + ax, 60]], C.face, 1);
    R(ctx, 27 + ax, 58, 3, 1, C.faceLt, 0.9);
    R(ctx, 28 + ax, 59, 1, 2, C.robeL, 0.7);

    /* cradled tide orb */
    var ox = 27 + ax, oy = 68;
    var r = 4.2 + (form >= 3 ? 0.8 : 0);
    ellipse(ctx, ox, oy, r + 6 + (form >= 2 ? 1 : 0), r + 6, C.robeG, 0.10 + 0.04 * pulse);
    ellipse(ctx, ox, oy, r + 3, r + 3, C.robeG, 0.14 + 0.05 * pulse);
    ellipse(ctx, ox, oy, r + 0.6, r + 0.6, C.out, 1);
    ellipse(ctx, ox, oy, r, r, C.robeD, 1);
    ellipse(ctx, ox - 0.2, oy - 0.2, r - 1.2, r - 1.2, C.robeM, 1);
    ellipse(ctx, ox - 0.4, oy - 0.4, r - 2.0, r - 2.0, C.robeL, 1);
    ellipse(ctx, ox - 0.6, oy - 0.6, r - 2.9, r - 2.9, C.robeG, 1);
    ellipse(ctx, ox - 0.8, oy - 0.8, r - 3.6, r - 3.6, C.foam, 0.95);
    R(ctx, Math.round(ox) - 2, Math.round(oy) - 2, 1, 1, C.white, 1);
    /* swirl inside orb */
    var sa = t * 1.8;
    pixelArc(ctx, ox, oy, 3.1, 3.1, sa, sa + 1.5, C.foam, 1, 0.7);
    pixelArc(ctx, ox, oy, 2.0, 2.0, sa + 2.3, sa + 3.6, C.white, 1, 0.6);
    /* orbiting droplets */
    var drops = form >= 3 ? 4 : (form >= 2 ? 3 : 2);
    for (var i = 0; i < drops; i++) {
      var a = t * (1.15 + i * 0.17) + i * (Math.PI * 2 / drops);
      var dxp = Math.cos(a) * (r + 4.2);
      var dyp = Math.sin(a) * (r + 2.6);
      R(ctx, ox + dxp, oy + dyp, 2, 2, i % 2 ? C.foam : C.robeG, 0.85);
      R(ctx, ox + dxp, oy + dyp, 1, 1, C.white, 0.95);
    }
    /* fingertips over orb rim */
    R(ctx, 27 + ax, 63, 2, 1, C.face, 1);
    R(ctx, 30 + ax, 63, 2, 1, C.faceLt, 1);
    R(ctx, 25 + ax, 60, 1, 2, C.out, 1);
  }

  function drawRightArm(ctx, t, pose, form, wx, pal, armorA) {
    var A = armorA;
    var ax = wx;
    var cyc = pose === 'attack' ? -1 : 0;
    /* sleeve */
    poly(ctx, [[63, 34], [72 + ax, 37], [78 + ax, 44], [77 + ax, 50], [69 + ax, 47], [62, 42]], C.out, 1);
    poly(ctx, [[64, 36], [71 + ax, 39], [75 + ax, 44], [75 + ax, 47], [70 + ax, 44], [63, 40]], C.robeM, 1);
    R(ctx, 65, 37, 6, 2, C.robeL, 0.9);
    R(ctx, 71 + ax, 40, 3, 5, C.robeD, 0.85);
    R(ctx, 66, 40, 4, 2, C.robeG, 0.6);
    /* bracer */
    poly(ctx, [[70 + ax, 42 + cyc], [79 + ax, 42 + cyc], [81 + ax, 47 + cyc], [79 + ax, 51 + cyc], [72 + ax, 50 + cyc], [69 + ax, 46 + cyc]], C.out, 1);
    poly(ctx, [[71 + ax, 44 + cyc], [78 + ax, 44 + cyc], [79 + ax, 47 + cyc], [78 + ax, 49 + cyc], [73 + ax, 49 + cyc], [71 + ax, 46 + cyc]], pal.goldM, A);
    R(ctx, 73 + ax, 44 + cyc, 4, 1, pal.goldH, A * 0.9);
    R(ctx, 74 + ax, 46 + cyc, 3, 1, pal.goldL, A);
    R(ctx, 74 + ax, 49 + cyc, 4, 1, pal.goldD, A);
    /* hand gripping the trident shaft */
    poly(ctx, [[78 + ax, 45], [87 + ax, 45], [88 + ax, 49], [86 + ax, 53], [80 + ax, 53], [78 + ax, 49]], C.out, 1);
    poly(ctx, [[80 + ax, 46], [86 + ax, 46], [86 + ax, 49], [85 + ax, 51], [81 + ax, 51], [79 + ax, 49]], C.face, 1);
    R(ctx, 80 + ax, 46, 5, 1, C.faceLt, 0.9);
    /* fingers wrapped over shaft */
    R(ctx, 81 + ax, 47, 5, 1, C.out, 0.9);
    R(ctx, 81 + ax, 48, 5, 1, C.robeL, 0.85);
    R(ctx, 81 + ax, 49, 5, 1, C.out, 0.9);
    R(ctx, 82 + ax, 50, 4, 1, C.robeM, 0.85);
    R(ctx, 82 + ax, 47, 2, 1, C.robeG, 0.75);
    R(ctx, 80 + ax, 48, 1, 2, pal.goldL, A * 0.85);
    /* glove cuff jewel */
    R(ctx, 78 + ax, 46 + cyc, 1, 2, C.robeG, 0.9);
  }

  function drawPauldrons(ctx, t, pose, form, stage, lx, pal, armorA) {
    var A = armorA;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.0 + 1.0);
    /* left pauldron */
    poly(ctx, [[26 + lx, 37], [30 + lx, 31], [38 + lx, 30], [43 + lx, 33], [44 + lx, 39], [40 + lx, 44], [33 + lx, 43], [27 + lx, 40]], C.out, 1);
    poly(ctx, [[28 + lx, 37], [31 + lx, 33], [37 + lx, 32], [41 + lx, 34], [42 + lx, 38], [39 + lx, 42], [33 + lx, 41], [29 + lx, 39]], pal.goldM, A);
    poly(ctx, [[30 + lx, 34], [32 + lx, 32], [37 + lx, 32], [39 + lx, 33], [36 + lx, 34], [32 + lx, 35], [30 + lx, 38]], pal.goldL, A * 0.95);
    poly(ctx, [[33 + lx, 41], [40 + lx, 42], [43 + lx, 38], [41 + lx, 34], [38 + lx, 38], [34 + lx, 40]], pal.goldD, A);
    /* teal scale inlay */
    poly(ctx, [[33 + lx, 34], [38 + lx, 34], [39 + lx, 38], [36 + lx, 40], [32 + lx, 38]], C.robeM, A * 0.95);
    poly(ctx, [[34 + lx, 35], [37 + lx, 35], [38 + lx, 38], [36 + lx, 39], [34 + lx, 38]], C.robeL, A * 0.95);
    R(ctx, 36 + lx, 36, 1, 1, C.foam, A * 0.95);
    R(ctx, 29 + lx, 37, 1, 2, pal.goldH, A);
    R(ctx, 39 + lx, 35, 1, 1, pal.goldH, A);
    R(ctx, 35 + lx, 41, 1, 1, pal.goldH, A * 0.8);
    /* pointed crest on pauldron */
    poly(ctx, [[29 + lx, 32], [27 + lx, 28], [32 + lx, 31]], C.out, 1);
    poly(ctx, [[29 + lx, 31], [28 + lx, 29], [31 + lx, 31]], pal.goldL, A);

    /* right pauldron */
    poly(ctx, [[58 + lx, 33], [64 + lx, 30], [71 + lx, 32], [74 + lx, 37], [73 + lx, 42], [67 + lx, 44], [61 + lx, 42], [57 + lx, 38]], C.out, 1);
    poly(ctx, [[60 + lx, 34], [65 + lx, 32], [70 + lx, 34], [72 + lx, 37], [71 + lx, 41], [67 + lx, 42], [62 + lx, 40], [59 + lx, 38]], pal.goldM, A);
    poly(ctx, [[62 + lx, 34], [66 + lx, 32], [70 + lx, 34], [68 + lx, 35], [64 + lx, 35], [61 + lx, 37]], pal.goldL, A * 0.95);
    poly(ctx, [[62 + lx, 40], [67 + lx, 42], [71 + lx, 41], [72 + lx, 38], [67 + lx, 39]], pal.goldD, A);
    poly(ctx, [[64 + lx, 36], [69 + lx, 36], [69 + lx, 39], [65 + lx, 40], [62 + lx, 38]], C.robeM, A * 0.95);
    poly(ctx, [[65 + lx, 37], [68 + lx, 37], [68 + lx, 39], [65 + lx, 39], [64 + lx, 38]], C.robeL, A * 0.95);
    R(ctx, 66 + lx, 37, 1, 1, C.foam, A * 0.95);
    R(ctx, 70 + lx, 34, 1, 2, pal.goldH, A);
    R(ctx, 61 + lx, 35, 1, 1, pal.goldH, A);
    R(ctx, 67 + lx, 41, 1, 1, pal.goldH, A * 0.8);
    /* pointed crest */
    poly(ctx, [[68 + lx, 31], [72 + lx, 27], [71 + lx, 33]], C.out, 1);
    poly(ctx, [[69 + lx, 31], [71 + lx, 29], [70 + lx, 32]], pal.goldL, A);

    /* cracks */
    if (stage >= 1) {
      path(ctx, [[68 + lx, 33], [66 + lx, 36], [67 + lx, 38]], '#1b1208', 1, 0.85);
    }
    if (stage >= 2) {
      path(ctx, [[33 + lx, 32], [35 + lx, 36], [34 + lx, 39]], '#1b1208', 1, 0.85);
      poly(ctx, [[60 + lx, 34], [63 + lx, 33], [63 + lx, 36], [61 + lx, 37]], C.robeD, 0.95);
    }
    if (stage >= 3) {
      poly(ctx, [[29 + lx, 33], [33 + lx, 33], [32 + lx, 37], [30 + lx, 36]], C.robeM, 0.9);
      path(ctx, [[69 + lx, 38], [71 + lx, 40], [70 + lx, 42]], '#1b1208', 1, 0.85);
    }
    /* form shimmer on gold rims */
    if (form >= 2) {
      R(ctx, 42 + lx, 35, 1, 1, C.foam, 0.5 + 0.4 * pulse);
      R(ctx, 59 + lx, 35, 1, 1, C.foam, 0.5 + 0.4 * pulse);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Head, fin, beard of water, crown
   * ------------------------------------------------------------------ */
  function drawHead(ctx, t, pose, form, stage, lx, pal) {
    var hx = lx + (pose === 'hit' ? 1 : 0);
    var hy = pose === 'hit' ? 1 : 0;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.3);
    var blink = pose !== 'hit' && frac(t / 4.6) > 0.94;

    /* fin ear behind the face */
    var sw = Math.round(Math.sin(t * 2.0) * 1.0);
    var finOut = [[46, 21], [42, 17], [37 + sw, 18], [40, 21], [37 + sw, 23], [42, 23], [44, 27], [48, 27]];
    var finIn = [[44, 21], [41, 19], [39 + sw, 20], [41, 22], [39 + sw, 23], [42, 23], [44, 25]];
    var ff = function (p) { var o = []; for (var i = 0; i < p.length; i++) o.push([p[i][0] + hx, p[i][1] + hy]); return o; };
    poly(ctx, ff(finOut), C.out, 1);
    poly(ctx, ff(finIn), C.robeM, 0.97);
    poly(ctx, ff([[42, 20], [40 + sw, 20], [41, 22], [43, 23]]), C.robeL, 0.9);
    path(ctx, ff([[43, 21], [40 + sw, 21]]), C.robeG, 1, 0.8);
    path(ctx, ff([[44, 23], [41 + sw, 23]]), C.robeG, 1, 0.7);
    /* gold ear cuff */
    R(ctx, 44 + hx, 24 + hy, 2, 3, C.out, 1);
    R(ctx, 44 + hx, 25 + hy, 2, 1, pal.goldL, pal.alpha);
    R(ctx, 45 + hx, 25 + hy, 1, 1, pal.goldH, pal.alpha);

    /* head silhouette */
    poly(ctx, ff([[45, 16], [62, 15], [64, 17], [64, 20], [66, 22], [68, 24], [68, 26], [66, 28], [65, 30], [62, 32], [56, 32], [50, 30], [46, 26], [44, 21]]), C.out, 1);
    poly(ctx, ff([[47, 18], [61, 17], [63, 19], [63, 21], [65, 23], [66, 25], [64, 27], [63, 29], [61, 30], [56, 30], [51, 28], [48, 25], [46, 21]]), C.face, 1);
    /* shadowed back of the head */
    poly(ctx, ff([[47, 19], [52, 18], [52, 24], [55, 28], [51, 27], [48, 24], [46, 21]]), C.ink, 0.9);
    /* lit cheek and brow planes */
    poly(ctx, ff([[59, 26], [64, 26], [63, 29], [60, 30], [57, 29]]), C.faceLt, 0.75);
    R(ctx, 63 + hx, 24 + hy, 3, 2, C.faceLt, 0.9);
    R(ctx, 64 + hx, 24 + hy, 2, 1, '#237a98', 0.85);
    /* brow ridge */
    poly(ctx, ff([[54, 19], [64, 20], [64, 22], [56, 21]]), C.ink, 0.95);
    R(ctx, 56 + hx, 19 + hy, 7, 1, '#18506b', 0.85);
    /* cheek fin markings */
    R(ctx, 57 + hx, 26 + hy, 2, 1, C.robeL, 0.75);
    R(ctx, 58 + hx, 27 + hy, 1, 1, C.robeG, 0.65);

    /* eyes */
    var eyeGlow = 0.16 + 0.07 * pulse + (form >= 3 ? 0.10 : 0);
    ellipse(ctx, 61 + hx, 23 + hy, 8, 5, C.robeG, eyeGlow);
    if (pose === 'hit') {
      /* pained squint */
      R(ctx, 58 + hx, 23 + hy, 5, 1, C.robeH, 0.95);
      R(ctx, 60 + hx, 24 + hy, 2, 1, C.robeL, 0.85);
      R(ctx, 50 + hx, 23 + hy, 3, 1, C.robeL, 0.85);
      R(ctx, 56 + hx, 20 + hy, 2, 1, C.faceLt, 0.9);
      R(ctx, 63 + hx, 20 + hy, 2, 1, C.faceLt, 0.9);
    } else if (blink && pose === 'idle') {
      R(ctx, 58 + hx, 23 + hy, 5, 1, C.robeG, 0.9);
      R(ctx, 50 + hx, 23 + hy, 3, 1, C.robeL, 0.8);
    } else {
      /* near eye: bright, readable */
      R(ctx, 57 + hx, 22 + hy, 7, 1, '#1fb4aa', 0.8);
      R(ctx, 58 + hx, 21 + hy, 4, 1, '#5ff0dc', 0.85);
      R(ctx, 58 + hx, 22 + hy, 5, 3, C.robeG, 1);
      R(ctx, 59 + hx, 22 + hy, 4, 2, C.robeH, 1);
      R(ctx, 59 + hx, 22 + hy, 3, 1, C.white, 1);
      R(ctx, 62 + hx, 22 + hy, 1, 3, '#0f6f86', 0.95);
      R(ctx, 63 + hx, 24 + hy, 1, 1, C.robeG, 0.9);
      /* far eye */
      R(ctx, 49 + hx, 22 + hy, 5, 1, '#1fb4aa', 0.75);
      R(ctx, 50 + hx, 22 + hy, 3, 2, C.robeL, 0.95);
      R(ctx, 50 + hx, 22 + hy, 2, 1, C.robeH, 0.95);
      R(ctx, 51 + hx, 23 + hy, 1, 1, '#0f6f86', 0.85);
      if (form >= 3 || pose === 'attack') {
        R(ctx, 60 + hx, 21 + hy, 2, 1, C.white, 0.95);
        R(ctx, 64 + hx, 23 + hy, 1, 1, C.white, 0.85);
      }
    }
    /* nose and mouth */
    R(ctx, 66 + hx, 26 + hy, 2, 1, C.faceLt, 0.95);
    R(ctx, 66 + hx, 27 + hy, 1, 1, C.out, 1);
    R(ctx, 60 + hx, 29 + hy, 5, 1, C.out, 0.95);
    R(ctx, 64 + hx, 30 + hy, 1, 1, C.out, 0.9);
    if (pose === 'attack') {
      R(ctx, 61 + hx, 29 + hy, 4, 1, C.robeL, 0.5);
    }

    /* beard of living water */
    function B(pts) {
      var out = [];
      for (var i = 0; i < pts.length; i++) {
        var x = pts[i][0], y = pts[i][1];
        var k = clamp((y - 39) / 9, 0, 1);
        var wv = Math.round(Math.sin(t * 2.1 + y * 0.18) * 1.3 * k);
        out.push([x + hx + wv, y + hy]);
      }
      return out;
    }
    poly(ctx, B([[49, 29], [64, 30], [65, 34], [62, 39], [58, 45], [54, 52], [50, 46], [45, 42], [47, 36], [48, 32]]), C.out, 1);
    poly(ctx, B([[50, 31], [63, 32], [63, 35], [60, 39], [57, 44], [54, 49], [51, 45], [47, 41], [49, 36]]), C.robeD, 1);
    poly(ctx, B([[51, 32], [59, 33], [60, 36], [57, 40], [54, 47], [51, 42], [49, 38]]), C.robeM, 0.97);
    poly(ctx, B([[52, 33], [56, 34], [56, 38], [54, 44], [52, 39]]), C.robeL, 0.95);
    poly(ctx, B([[53, 34], [55, 35], [54, 39], [53, 42]]), C.robeG, 0.9);
    /* bright water strands */
    var strands = B([[53, 36], [51, 40], [55, 40], [52, 44], [56, 37], [50, 37]]);
    for (var i = 0; i < strands.length; i++) {
      var tw = 0.5 + 0.5 * Math.sin(t * 2.5 - i * 0.9);
      R(ctx, strands[i][0], strands[i][1], 1, 2, i % 2 ? C.robeH : C.foam, 0.55 + 0.35 * tw);
    }
    /* gold clasp across the beard */
    R(ctx, 52 + hx, 34 + hy, 8, 3, C.out, 1);
    R(ctx, 53 + hx, 35 + hy, 6, 1, pal.goldL, pal.alpha);
    R(ctx, 54 + hx, 36 + hy, 4, 1, pal.goldD, pal.alpha);
    R(ctx, 56 + hx, 35 + hy, 1, 1, C.robeG, 0.95);
    R(ctx, 53 + hx, 35 + hy, 1, 1, pal.goldH, pal.alpha);
    /* little bead tip */
    R(ctx, 54 + hx, 50 + hy, 2, 2, C.out, 1);
    R(ctx, 54 + hx, 50 + hy, 1, 1, pal.goldL, pal.alpha);
    /* dripping water from the beard */
    var dph = frac(t / 1.5);
    if (dph > 0.25) {
      var dp = (dph - 0.25) / 0.75;
      var denv = Math.sin(Math.PI * dp);
      var dropX = 54 + hx + Math.round(Math.sin(t * 1.4) * 1);
      var dropY = 52 + hy + dp * (10 + (form >= 2 ? 6 : 0));
      R(ctx, dropX, dropY, 1, 2, C.robeG, denv * 0.85);
      R(ctx, dropX, dropY, 1, 1, C.foam, denv * 0.9);
    }

    /* crown */
    drawCrown(ctx, t, pose, form, stage, hx, hy, pal);
  }

  function drawCrown(ctx, t, pose, form, stage, hx, hy, pal) {
    var A = pal.alpha;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.5 + 0.6);
    var gx = hx, gy = hy;
    function P(pts) {
      var out = [];
      for (var i = 0; i < pts.length; i++) out.push([pts[i][0] + gx, pts[i][1] + gy]);
      return out;
    }

    /* silhouette spikes */
    poly(ctx, P([[41, 15], [40, 6], [46, 10], [48, 4], [52, 12], [52, 15]]), C.out, 1);
    poly(ctx, P([[57, 15], [59, 4], [63, 10], [69, 5], [69, 15]]), C.out, 1);
    poly(ctx, P([[51, 14], [54, 2], [56, 2], [58, 14]]), C.out, 1);
    R(ctx, 41 + gx, 11 + gy, 29, 7, C.out, 1);
    R(ctx, 42 + gx, 12 + gy, 27, 5, pal.goldM, A);

    /* left spike inner */
    poly(ctx, P([[42, 14], [42, 8], [46, 11], [48, 6], [50, 13]]), pal.goldM, A);
    poly(ctx, P([[42, 13], [42, 9], [45, 11], [44, 13]]), pal.goldL, A);
    R(ctx, 48 + gx, 7 + gy, 1, 6, pal.goldL, A);
    R(ctx, 42 + gx, 10 + gy, 1, 3, pal.goldH, A);
    /* right spike inner */
    poly(ctx, P([[58, 14], [60, 6], [63, 11], [67, 8], [68, 14]]), pal.goldM, A);
    poly(ctx, P([[61, 9], [62, 8], [64, 11], [63, 13], [61, 12]]), pal.goldL, A);
    R(ctx, 67 + gx, 9 + gy, 1, 5, pal.goldH, A);
    R(ctx, 59 + gx, 8 + gy, 1, 5, pal.goldD, A);
    /* center spike inner */
    poly(ctx, P([[52, 13], [54, 4], [55, 3], [56, 13]]), pal.goldM, A);
    R(ctx, 54 + gx, 4 + gy, 1, 9, pal.goldL, A);
    R(ctx, 55 + gx, 3 + gy, 1, 9, pal.goldD, A);
    R(ctx, 54 + gx, 3 + gy, 1, 2, pal.goldH, A);
    /* tip pearls */
    R(ctx, 54 + gx, 1 + gy, 3, 2, C.out, 1);
    R(ctx, 55 + gx, 1 + gy, 1, 1, C.robeH, 1);
    R(ctx, 41 + gx, 5 + gy, 2, 2, C.out, 1);
    R(ctx, 41 + gx, 5 + gy, 1, 1, pal.goldH, A);
    R(ctx, 68 + gx, 4 + gy, 2, 2, C.out, 1);
    R(ctx, 68 + gx, 4 + gy, 1, 1, pal.goldH, A);
    R(ctx, 47 + gx, 4 + gy, 2, 2, C.out, 1);
    R(ctx, 47 + gx, 4 + gy, 1, 1, C.robeG, 0.9);
    R(ctx, 62 + gx, 3 + gy, 2, 2, C.out, 1);
    R(ctx, 62 + gx, 3 + gy, 1, 1, pal.goldH, A);

    /* band highlights and shadow */
    R(ctx, 43 + gx, 12 + gy, 24, 1, pal.goldL, A);
    R(ctx, 42 + gx, 16 + gy, 27, 1, pal.goldD, A);
    R(ctx, 44 + gx, 13 + gy, 4, 1, pal.goldH, A * 0.9);
    R(ctx, 59 + gx, 13 + gy, 5, 1, pal.goldL, A * 0.9);
    R(ctx, 65 + gx, 13 + gy, 2, 1, pal.goldH, A * 0.75);

    /* crown gems */
    var gems = [[46, 14], [55, 14], [64, 14]];
    for (var i = 0; i < gems.length; i++) {
      var gxi = gems[i][0] + gx, gyi = gems[i][1] + gy;
      var big = i === 1;
      var rad = big ? 3 : 2;
      var gl = 0.55 + 0.45 * pulse;
      ellipse(ctx, gxi + 0.5, gyi + 0.5, rad + 2.2, rad + 2.2, C.robeG, 0.16 + 0.12 * pulse + (form >= 3 ? 0.08 : 0));
      if (big) {
        R(ctx, gxi - 2, gyi - 2, 5, 5, C.out, 1);
        R(ctx, gxi - 1, gyi - 1, 3, 3, C.robeL, 1);
        R(ctx, gxi - 1, gyi - 1, 2, 2, C.robeG, 1);
        R(ctx, gxi - 1, gyi - 1, 1, 1, C.white, 0.7 + 0.3 * gl);
      } else {
        R(ctx, gxi - 1, gyi - 1, 3, 3, C.out, 1);
        R(ctx, gxi - 1, gyi - 1, 2, 2, C.robeL, 1);
        R(ctx, gxi - 1, gyi - 1, 1, 1, C.robeH, 0.55 + 0.4 * gl);
      }
    }

    /* gem glint rays in forms 2 and 3 */
    if (form >= 2) {
      var gx2 = 55 + gx, gy2 = 14 + gy;
      var len = 2 + Math.round(pulse * (form >= 3 ? 4 : 2));
      R(ctx, gx2 - len, gy2, len * 2 + 1, 1, C.foam, 0.35 + 0.35 * pulse);
      R(ctx, gx2, gy2 - len, 1, len * 2 + 1, C.foam, 0.3 + 0.3 * pulse);
    }
    if (stage >= 3) {
      path(ctx, P([[63, 12], [61, 15], [62, 17]]), '#3a2a16', 1, 0.7);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Front wave foam, weather, damage flecks, pose accents
   * ------------------------------------------------------------------ */
  function waveBand(ctx, t, yBase, amp, freq, speed, phase, color, thick, alpha) {
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    for (var x = 2; x < W - 2; x++) {
      var y = Math.round(yBase + Math.sin(x * freq + t * speed + phase) * amp);
      if (y < 0 || y + thick > H) continue;
      ctx.fillRect(x, y, 1, thick);
    }
    ctx.globalAlpha = 1;
  }

  function drawFrontFoam(ctx, t, form, stage) {
    waveBand(ctx, t, 93, 1.2, 0.20, 2.2, 0.4, C.robeD, 2, 0.95);
    waveBand(ctx, t, 91.5, 1.0, 0.24, 2.4, 1.7, C.robeM, 2, 0.95);
    waveBand(ctx, t, 90.5, 0.9, 0.27, 2.6, 3.0, C.robeL, 1, 0.9);
    waveBand(ctx, t, 89.5, 0.8, 0.30, 2.8, 4.4, C.robeG, 1, 0.72);
    /* foam clumps */
    var clumps = [[10, 91], [17, 90], [25, 92], [33, 90], [41, 92], [50, 91], [58, 92], [66, 90], [74, 91], [82, 90], [89, 92]];
    for (var i = 0; i < clumps.length; i++) {
      var w = Math.round(Math.sin(t * 2.2 + i * 0.8) * 1);
      var cx = clumps[i][0] + w, cy = clumps[i][1];
      R(ctx, cx, cy, 3, 2, C.foam, 0.9);
      R(ctx, cx + 2, cy + 1, 2, 1, C.robeH, 0.85);
      R(ctx, cx - 1, cy + 1, 1, 1, C.robeG, 0.8);
      if (form >= 2) {
        R(ctx, cx + 1, cy - 2, 1, 1, C.foam, 0.75);
        R(ctx, cx - 2, cy, 1, 1, C.robeG, 0.7);
      }
    }
    /* rising bubbles */
    var count = form >= 3 ? 7 : (form === 2 ? 4 : 2);
    for (var b = 0; b < count; b++) {
      var period = 2.3 + hash(b, 61) * 1.5;
      var ph = frac(t / period + hash(b, 62));
      var env = Math.sin(Math.PI * ph);
      if (env < 0.08) continue;
      var side = b % 2 ? 1 : -1;
      var bx = 48 + side * (22 + hash(b, 63) * 20) + Math.sin(t * 1.5 + b * 1.7) * 2;
      var by = 88 - ph * (20 + hash(b, 64) * 12);
      var br = b % 3 === 0 ? 2 : 1;
      R(ctx, bx, by, br + 1, br + 1, C.robeL, env * 0.55);
      R(ctx, bx, by, br, br, C.foam, env * 0.85);
    }
    /* front splash accents */
    if (form >= 3) {
      ellipse(ctx, 48, 92, 43, 3, C.robeG, 0.10 + 0.04 * Math.sin(t * 2.1));
    }
  }

  function jj_ok(x, y) { return x >= 1 && x < W - 1 && y >= 0 && y < 72; }

  function drawWeatherFront(ctx, t, pose, form, lx) {
    /* rain only during storm form, kept to the flanks and upper sky */
    if (form >= 3) {
      for (var i = 0; i < 12; i++) {
        var period = 0.62 + hash(i, 71) * 0.45;
        var ph = frac(t / period + hash(i, 72));
        var flank = i % 2;
        var x0 = flank ? 66 + hash(i, 73) * 27 : 2 + hash(i, 73) * 26;
        if (i === 2 || i === 7) x0 = 14 + hash(i, 74) * 62;
        var y = -8 + ph * 76;
        var len = 4 + Math.round(hash(i, 75) * 4);
        var slant = i % 3 === 0 ? -1 : 0;
        var a = Math.sin(Math.PI * ph) * 0.5 + 0.16;
        for (var j = 0; j < len; j++) {
          var xx = Math.round(x0 + slant * (j * 0.4) - ph * 2);
          var yy = Math.round(y - j);
          if (jj_ok(xx, yy)) R(ctx, xx, yy, 1, 1, i % 2 ? '#b8fff8' : C.robeG, a * (j === 0 ? 0.95 : 0.6));
        }
      }
      /* energy ring across the storm monarch */
      var cx = 48 + lx;
      pixelArc(ctx, cx, 55, 34, 15, t * 0.9, t * 0.9 + 0.9, C.robeG, 2, 0.30);
      pixelArc(ctx, cx, 55, 34, 15, t * 0.9 + 2.0, t * 0.9 + 2.8, C.robeH, 1, 0.34);
      pixelArc(ctx, cx, 55, 34, 15, -t * 0.7 + 0.6, -t * 0.7 + 1.6, C.robeL, 2, 0.28);
      /* storm arc licking the trident head */
      var cyc = Math.floor(t / 1.3), ph2 = frac(t / 1.3);
      var env = Math.pow(Math.sin(Math.PI * ph2), 2);
      if (env > 0.05) {
        var bolt = boltPath(68, 2, 85 + lx, 11, 31 + cyc * 9, 5);
        drawBolt(ctx, bolt, env * 0.85);
      }
    } else if (form === 2) {
      /* gentle rising spray around the crests */
      for (var s = 0; s < 6; s++) {
        var period2 = 1.4 + hash(s, 81) * 0.7;
        var ph3 = frac(t / period2 + hash(s, 82));
        var env2 = Math.sin(Math.PI * ph3);
        if (env2 < 0.1) continue;
        var sx = s % 2 ? 4 + hash(s, 83) * 18 : 74 + hash(s, 83) * 18;
        var sy = 60 - ph3 * 18 + (s % 3) * 6;
        R(ctx, sx, sy, 2, 2, s % 2 ? C.foam : C.robeG, env2 * 0.8);
      }
    }
  }

  function drawDamage(ctx, t, stage, lx, pal) {
    if (stage <= 0) return;
    var count = stage === 1 ? 3 : (stage === 2 ? 5 : 7);
    var spots = [
      [42, 38], [59, 40], [36, 34], [64, 36], [46, 50],
      [55, 52], [40, 44], [61, 47]
    ];
    for (var i = 0; i < count; i++) {
      var period = 1.6 + hash(i, 91) * 1.3;
      var ph = frac(t / period + hash(i, 92));
      var env = Math.sin(Math.PI * ph);
      if (env < 0.08) continue;
      var s = spots[i];
      var fx = s[0] + lx + Math.sin(t * 1.8 + i * 1.4) * 2 + (ph - 0.5) * 4;
      var fy = s[1] - ph * (8 + hash(i, 93) * 4);
      var two = i % 3 === 0;
      R(ctx, fx, fy, two ? 2 : 1, two ? 2 : 1, i % 2 ? C.foam : C.robeG, env * 0.85);
      R(ctx, fx, fy + 1, 1, 1, C.robeL, env * 0.6);
    }
    /* leaking trickles from cracks at heavier damage */
    if (stage >= 2) {
      var leak = [[58 + lx, 43], [43 + lx, 44]];
      for (var k = 0; k < leak.length; k++) {
        var lx0 = leak[k][0], ly0 = leak[k][1];
        var ph2 = frac(t / 0.9 + k * 0.5);
        for (var j = 0; j < 5; j++) {
          R(ctx, lx0 + (j % 2 ? 1 : 0), ly0 + j, 1, 1, j < 2 ? C.robeL : C.robeG, 0.55 * (1 - j / 6));
        }
        var dy = ly0 + 5 + ph2 * 4;
        R(ctx, lx0, dy, 1, 2, C.foam, 0.8 * (1 - ph2 * 0.6));
      }
    }
    /* stage 3: a few drifting mist motes */
    if (stage >= 3) {
      for (var m = 0; m < 5; m++) {
        var pm = frac(t / (2.0 + m * 0.3) + hash(m, 97));
        var em = Math.sin(Math.PI * pm);
        var mx = [30, 68, 24, 72, 48][m] + Math.sin(t * 1.2 + m) * 2;
        var my = [48, 46, 68, 66, 30][m] - pm * 10;
        R(ctx, mx, my, 2, 1, pal.goldL, em * 0.35);
      }
    }
  }

  function drawPoseAccents(ctx, t, pose, form, lx, pal) {
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + 0.5);
    if (pose === 'hit') {
      /* recoil spray around the shoulders */
      var drops = [[24, 34], [72, 32], [19, 44], [77, 41], [30, 26], [66, 24], [22, 54], [80, 52]];
      for (var i = 0; i < drops.length; i++) {
        var wob = Math.round(Math.sin(t * 6 + i * 1.3) * 1);
        R(ctx, drops[i][0] + lx + wob, drops[i][1] + (i % 3), i % 2 ? 2 : 1, 2, i % 2 ? C.foam : C.robeG, 0.78);
        R(ctx, drops[i][0] + lx + wob + (i % 2 ? 2 : -1), drops[i][1] + 3, 1, 1, C.white, 0.65);
      }
      /* core flash */
      ellipse(ctx, 50 + lx, 44, 10, 10, C.foam, 0.10 + 0.06 * pulse);
    }
    if (pose === 'attack' && form >= 2) {
      /* pressure wave in front of the trident */
      pixelArc(ctx, 74 + lx, 34, 20, 28, -0.55, 0.55, C.robeG, 2, 0.34 + 0.1 * pulse);
      pixelArc(ctx, 74 + lx, 34, 20, 28, -0.42, 0.42, C.robeH, 1, 0.42 + 0.1 * pulse);
    }
    /* crown glint for higher forms */
    if (form >= 2 && pose !== 'hit') {
      var gx = 55 + lx, gy = 7;
      var len = 2 + Math.round(pulse * 2);
      R(ctx, gx - len, gy, len * 2 + 1, 1, C.foam, 0.35 * pulse + 0.2);
      R(ctx, gx, gy - len, 1, len * 2 + 1, C.foam, 0.32 * pulse + 0.18);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Main paint entry — local 96x96 canvas only
   * ------------------------------------------------------------------ */
  function paint(ctx, pose, t, stage, form, anchors) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    pose = pose === 'attack' || pose === 'hit' ? pose : 'idle';
    t = (typeof t === 'number' && isFinite(t)) ? t : 0;
    stage = clamp(Math.round(stage || 0), 0, 3);
    form = clamp(Math.round(form || 1), 1, 3);
    var pal = palette(stage);
    var armorA = pal.alpha;
    var lx = pose === 'attack' ? 2 : (pose === 'hit' ? -2 : 0);
    var wx = lx;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.2);

    var canSave = typeof ctx.save === 'function';
    var canRestore = typeof ctx.restore === 'function';
    if (canSave) ctx.save();
    try {
      if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, W, H);
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 1;

      /* backdrop layers */
      drawStormBack(ctx, t, form);
      drawRearCrests(ctx, t, form);
      drawBaseBack(ctx, t, form);

      /* trident behind the torso and arm */
      drawTrident(ctx, t, pose, form, stage, wx, pal, armorA);

      /* robe and lower body */
      drawSkirt(ctx, t, pose, form, pal, armorA);
      drawTorso(ctx, t, pose, form, stage, lx, pal, armorA);

      /* arms then pauldrons over the shoulder joints */
      drawLeftArm(ctx, t, pose, form, lx, pal, armorA);
      drawRightArm(ctx, t, pose, form, wx, pal, armorA);
      drawPauldrons(ctx, t, pose, form, stage, lx, pal, armorA);

      /* face, watery beard, crown */
      drawHead(ctx, t, pose, form, stage, lx, pal);

      /* front water, weather, damage flecks and pose accents */
      if (form >= 3) {
        ellipse(ctx, 50 + lx, 44, 12, 12, C.robeG, 0.06 + 0.04 * pulse);
      }
      drawFrontFoam(ctx, t, form, stage);
      drawWeatherFront(ctx, t, pose, form, lx);
      drawDamage(ctx, t, stage, lx, pal);
      drawPoseAccents(ctx, t, pose, form, lx, pal);
    } finally {
      ctx.globalAlpha = 1;
      if (canRestore) ctx.restore();
    }
  }

  root.TideSprite = {
    id: 'tidekeeper',
    width: W,
    height: H,
    anchors: ANCHORS,
    paint: paint
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.TideSprite;
})();
