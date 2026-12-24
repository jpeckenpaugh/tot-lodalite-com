/* Tower of Tides — original battle backdrops.
   Classic script. Exposes window.BattleScene.

   BattleScene.draw(ctx, map, t)   full 256 x 240 terrain scene
     map: village | wild | f1 | f2 | f3 | f4 | f5
     t:   seconds (drives subtle pixel animation)

   Silent pixel artwork painted with fillRect only. The lower command band
   (y 144..239) is reserved for AdventureFight overlay panels. */
(function (root) {
  'use strict';

  var W = 256, H = 240;

  function num(v, d) {
    var n = Number(v);
    return isFinite(n) ? n : d;
  }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function hash(x, y, s) {
    var n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }

  /* Clipped pixel rectangle: every write stays inside the 256 x 240 picture. */
  function P(g, x, y, w, h, c) {
    if (!g || !c) return;
    x = Math.round(x); y = Math.round(y);
    w = Math.round(w); h = Math.round(h);
    if (w <= 0 || h <= 0) return;
    var x2 = x + w, y2 = y + h;
    if (x < 0) x = 0;
    if (y < 0) y = 0;
    if (x2 > W) x2 = W;
    if (y2 > H) y2 = H;
    if (x2 <= x || y2 <= y) return;
    g.fillStyle = c;
    g.fillRect(x, y, x2 - x, y2 - y);
  }

  function disc(g, cx, cy, r, c) {
    for (var dy = -r; dy <= r; dy++) {
      var half = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
      P(g, cx - half, cy + dy, half * 2 + 1, 1, c);
    }
  }
  function ellipse(g, cx, cy, rx, ry, c) {
    if (rx <= 0 || ry <= 0) return;
    for (var dy = -ry; dy <= ry; dy++) {
      var q = 1 - (dy * dy) / (ry * ry);
      var half = Math.floor(rx * Math.sqrt(Math.max(0, q)));
      P(g, cx - half, cy + dy, half * 2 + 1, 1, c);
    }
  }
  function line(g, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0);
    x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
    for (var i = 0; i < 400; i++) {
      P(g, x0, y0, 1, 1, c);
      if (x0 === x1 && y0 === y1) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function dither(g, x, y, w, h, cols, phase) {
    for (var yy = 0; yy < h; yy++) {
      for (var xx = 0; xx < w; xx++) {
        if (((xx + yy + (phase || 0)) & 1) !== 0) continue;
        var ci = Math.min(cols.length - 1, Math.floor((xx / w) * cols.length));
        P(g, x + xx, y + yy, 1, 1, cols[ci]);
      }
    }
  }
  function wrap(v, m) { return ((v % m) + m) % m; }

  /* Reusable animated flame (brass torch bowl or wall sconce). */
  function flame(g, tx, ty, t, phase, small) {
    var w1 = Math.round(Math.sin(t * 8.4 + phase * 2.3) * 1.4);
    var w2 = Math.round(Math.sin(t * 6.1 + phase * 1.2 + 1) * 1.1);
    var rows = small
      ? [[0, 1, '#e86128'], [w1, 2, '#ff9a32'], [w1, 3, '#ffb13b'], [w2, 4, '#ffd35a'], [0, 5, '#fff2b0']]
      : [[0, 1, '#e86128'], [0, 2, '#f27a2a'], [w1, 3, '#ff9a32'], [w1, 4, '#ffb13b'],
         [w2, 5, '#ffc248'], [w2, 6, '#ffd35a'], [0, 7, '#ffe884'], [0, 8, '#fff8d0']];
    var top = small ? 8 : 13;
    for (var i = 0; i < rows.length; i++) {
      var yy = ty - top + i;
      var wd = rows[i][1];
      var xo = tx + rows[i][0] - Math.floor(wd / 2);
      P(g, xo, yy, wd, 1, rows[i][2]);
      if (i >= rows.length - 2) P(g, tx - 1 + rows[i][0], yy, 2, 1, i === rows.length - 1 ? '#ffffff' : '#fffbe0');
    }
    if (!small) {
      P(g, tx - 4, ty - 12, 2, 3, '#e86128');
      P(g, tx + 3, ty - 11, 2, 2, '#f27a2a');
    }
    for (var sp = 0; sp < 2; sp++) {
      var ph = wrap(t * (0.9 + sp * 0.3) + phase * 0.37 + sp * 0.4, 1);
      if (ph < 0.72) {
        P(g, tx + Math.round(Math.sin(t * 3 + sp * 2 + phase) * 4), ty - top - ph * 13, 1, 1, sp === 0 ? '#ffe884' : '#ff9a32');
      }
    }
  }

  function wallTorch(g, tx, ty, t, phase) {
    P(g, tx - 6, ty - 3, 12, 6, '#0c1220');
    P(g, tx - 5, ty - 2, 10, 4, '#27344c');
    P(g, tx - 5, ty - 2, 10, 1, '#4b607d');
    P(g, tx - 2, ty + 2, 4, 14, '#2b1812');
    P(g, tx - 1, ty + 3, 2, 12, '#6b4326');
    P(g, tx - 1, ty + 4, 1, 9, '#a0653a');
    P(g, tx - 4, ty + 15, 8, 2, '#b9822f');
    P(g, tx - 4, ty + 15, 8, 1, '#ffd05a');
    P(g, tx - 7, ty - 6, 14, 4, '#3a2418');
    P(g, tx - 6, ty - 5, 12, 2, '#b9822f');
    P(g, tx - 5, ty - 5, 7, 1, '#ffd05a');
    P(g, tx - 6, ty - 2, 12, 1, '#6f4a20');
    flame(g, tx, ty, t, phase, false);
  }

  function motes(g, t, colors, count, seed, y0, y1, speed) {
    for (var i = 0; i < count; i++) {
      var h = hash(i, seed, 71);
      var sp = (speed || 1) * (4 + h * 7);
      var x = wrap(h * W + t * sp + Math.sin(t * 1.3 + i * 1.7) * 5, W);
      var y = y0 + wrap(hash(i, seed, 72) * (y1 - y0) - t * (1.5 + h * 4), (y1 - y0));
      var c = colors[i % colors.length];
      var tw = (Math.floor(t * 2.4 + i * 1.3) & 1);
      if (tw && i % 3 === 0) continue;
      P(g, Math.round(x), Math.round(y), i % 4 === 0 ? 2 : 1, 1, c);
      if (i % 6 === 0) P(g, Math.round(x) - 1, Math.round(y), 3, 1, c);
    }
  }

  /* ================================================================== *
   *  DRIFTWOOD VILLAGE — golden-hour square, harbor and distant tower
   * ================================================================== */
  function villageHouse(g, x, side) {
    /* side -1 = left house (roof slope up to the right), 1 = right house */
    var roofA = side < 0 ? '#c44a32' : '#b04434';
    var roofB = side < 0 ? '#d85c39' : '#c44a32';
    var roofC = side < 0 ? '#8b2b2d' : '#7d262e';
    var plaster = side < 0 ? '#ecd9aa' : '#f1e2c0';
    var plasterD = '#cdb17c';
    var beam = '#5a3a2c';
    var beamL = '#8a5c3c';
    /* roof slope */
    for (var y = 26; y < 58; y++) {
      var band = Math.floor((y - 26) / 4);
      var off = side < 0 ? Math.max(0, (58 - y) / 3) : Math.max(0, (58 - y) / 3);
      var x0 = side < 0 ? (x - 6 + off) : (x - off);
      var x1 = side < 0 ? (x + 46) : (x + 56 - off);
      P(g, x0, y, x1 - x0, 1, band % 2 ? roofA : roofB);
      P(g, x0, y, 2, 1, roofC);
      for (var sx = x0 + 4 + ((band * 3) % 6); sx < x1 - 2; sx += 7) {
        P(g, sx, y, 1, 4, roofC);
      }
      if (y % 4 === 0) P(g, x0 + 2, y, x1 - x0 - 4, 1, '#ea7d46');
    }
    P(g, x, 26, side < 0 ? 46 : 50, 2, '#5a1d26');
    /* plaster wall */
    P(g, x, 58, side < 0 ? 46 : 46, 32, plaster);
    P(g, x, 58, side < 0 ? 46 : 46, 2, plasterD);
    /* timber frame */
    P(g, x, 58, 3, 32, beam);
    P(g, x, 58, 1, 32, beamL);
    P(g, x + 43, 58, 3, 32, beam);
    P(g, x + 43, 58, 1, 32, beamL);
    P(g, x, 72, 46, 2, beam);
    /* small lit window */
    var wx = side < 0 ? x + 12 : x + 20;
    P(g, wx - 2, 76, 18, 12, beam);
    P(g, wx, 78, 14, 8, '#ffd35e');
    P(g, wx, 78, 14, 1, '#fff6c4');
    P(g, wx + 6, 78, 2, 8, beam);
    P(g, wx, 82, 14, 1, beam);
    P(g, wx - 4, 88, 22, 2, beam);
    /* stone footing */
    P(g, x - 1, 88, side < 0 ? 48 : 48, 4, '#3d485c');
    for (var fx = x; fx < x + 44; fx += 8) {
      P(g, fx, 89, 7, 2, ((fx / 8) & 1) ? '#7a8799' : '#8e9aa8');
    }
  }

  function drawVillage(g, t) {
    /* dusk sky bands */
    var bands = ['#142845', '#1b3558', '#25496b', '#3b647d', '#6f8f8d', '#b99177', '#e8bc82'];
    var ys = [0, 14, 26, 38, 48, 58, 68, 78];
    for (var i = 0; i < bands.length; i++) P(g, 0, ys[i], W, ys[i + 1] - ys[i], bands[i]);

    /* soft sun glow over the harbor */
    dither(g, 148, 34, 86, 34, ['#d8a878', '#c69a74', '#a88c7a'], 0);
    disc(g, 188, 58, 12, '#f2c987');
    disc(g, 188, 58, 8, '#ffe2a8');

    /* pixel clouds */
    function cloud(cx, cy, sc) {
      for (var k = 0; k < 5; k++) {
        var cw = (18 - Math.abs(k - 2) * 4) * sc;
        P(g, cx - cw / 2, cy + k * 2, cw, 2, k < 2 ? '#e8c9a0' : '#cfa88a');
      }
      P(g, cx - 12 * sc, cy + 2, 10 * sc, 2, '#f2d8b0');
    }
    cloud(44, 26, 1);
    cloud(112, 18, 1);
    cloud(228, 32, 1);

    /* distant sea */
    P(g, 0, 74, W, 16, '#1f6f94');
    P(g, 0, 74, W, 2, '#2f8bb0');
    for (var w = 0; w < 12; w++) {
      var wx = Math.floor(hash(w, 3, 12) * W);
      var wy = 78 + Math.floor(hash(w, 5, 13) * 8);
      var wx2 = wrap(wx + Math.floor(t * (4 + (w % 3) * 2)), W);
      P(g, wx2, wy, 6 + (w % 4) * 2, 1, w % 3 === 0 ? '#6fc4dc' : '#2f86aa');
      P(g, wrap(wx2 - 9, W), wy + 2, 4, 1, '#155a80');
    }
    /* sunlight path on water */
    for (var sp = 0; sp < 8; sp++) {
      var sy = 76 + sp * 2;
      var sw = 4 + (sp % 3) * 3;
      var sx = 188 - Math.floor(sw / 2) + Math.round(Math.sin(t * 1.8 + sp) * 2);
      P(g, sx, sy, sw, 1, sp % 2 ? '#ffd98a' : '#f2b96a');
    }

    /* distant dark tower on the headland */
    P(g, 0, 82, 100, 8, '#2f5a5f');
    P(g, 0, 86, 128, 6, '#24474f');
    P(g, 198, 34, 18, 50, '#1c2c44');
    P(g, 200, 38, 14, 46, '#243956');
    P(g, 196, 44, 22, 4, '#162338');
    P(g, 197, 58, 20, 3, '#2f4868');
    P(g, 200, 28, 3, 8, '#162338');
    P(g, 211, 30, 3, 6, '#162338');
    P(g, 205, 28, 4, 4, '#2f4868');
    P(g, 196, 24, 22, 3, '#1c2c44');
    P(g, 203, 25, 4, 6, '#101a2e');
    P(g, 205, 48, 4, 7, '#0e1728');
    P(g, 206, 50, 2, 3, '#3b6c8a');
    P(g, 204, 32, 2, 2, '#3b6c8a');
    /* tower reflection in harbor */
    for (var tr = 0; tr < 5; tr++) {
      P(g, 204 + Math.round(Math.sin(t * 1.5 + tr) * 1.5), 80 + tr * 2, 6 - tr, 1, '#183b58');
    }

    /* far cottage roofs on the left horizon */
    P(g, 16, 62, 42, 24, '#b38f70');
    P(g, 14, 58, 46, 5, '#7d3a32');
    P(g, 20, 66, 8, 7, '#28486a');
    P(g, 38, 68, 6, 5, '#f0b85a');
    P(g, 78, 66, 40, 20, '#c2a07c');
    P(g, 76, 62, 44, 5, '#8a3e32');
    P(g, 86, 70, 7, 6, '#254668');
    P(g, 102, 72, 6, 5, '#e8a94e');
    /* chimney smoke */
    for (var sm = 0; sm < 5; sm++) {
      var sph = wrap(t * 0.25 + sm * 0.2, 1);
      P(g, 60 + Math.round(sph * 8), 56 - Math.round(sph * 18), 3, 2, sph > 0.6 ? '#7f8a96' : '#9a9a96');
    }

    /* foreground Driftwood houses at the edges */
    villageHouse(g, 0, -1);
    villageHouse(g, 214, 1);

    /* central village wall and plaza backdrop */
    P(g, 46, 66, 168, 24, '#e3cfa2');
    P(g, 46, 66, 168, 2, '#b99b6e');
    P(g, 46, 66, 168, 4, '#6a4029');
    P(g, 46, 66, 168, 1, '#93603a');
    var beams = [70, 104, 140, 176, 210];
    for (var b = 0; b < beams.length; b++) {
      P(g, beams[b], 70, 3, 20, '#6a4029');
      P(g, beams[b], 70, 1, 20, '#93603a');
    }
    P(g, 46, 78, 168, 2, '#6a4029');
    /* small warm windows in the wall */
    for (var ww = 0; ww < 4; ww++) {
      var wx = 82 + ww * 34;
      P(g, wx - 2, 69, 14, 11, '#6a4029');
      P(g, wx, 71, 10, 7, ww % 2 ? '#ffd35e' : '#f0b24c');
      P(g, wx, 71, 10, 1, '#fff2b0');
      P(g, wx + 4, 71, 2, 7, '#6a4029');
    }
    /* low foundation stones along wall foot */
    P(g, 46, 86, 168, 5, '#3d485c');
    for (var fs = 46; fs < 214; fs += 12) {
      P(g, fs, 87, 10, 3, ((fs / 12) & 1) ? '#7a8799' : '#8e9aa8');
      P(g, fs, 87, 10, 1, '#b4bfca');
    }

    /* cobblestone plaza floor */
    P(g, 0, 90, W, 150, '#3d4c60');
    var rowY = [90, 98, 108, 120, 134, 152, 174, 204, 240];
    var cobbles = [
      ['#879cae', '#b3c5d1', '#5b6f85'], ['#94a9b8', '#bccbd6', '#697d92'],
      ['#788da0', '#a3b7c6', '#51647a'], ['#a6bac4', '#cddae1', '#788ca0'],
      ['#8fa4ae', '#b9cad2', '#63788b']
    ];
    for (var r = 0; r < rowY.length - 1; r++) {
      var y0 = rowY[r], y1 = rowY[r + 1], rh = y1 - y0;
      var tw = 20 + r * 8;
      var off = Math.floor(hash(r, 7, 31) * tw);
      for (var x = -off; x < W; x += tw) {
        var seed = hash(x, r, 19);
        var col = cobbles[Math.floor(seed * cobbles.length)];
        P(g, x + 1, y0, tw - 2, rh - 1, col[0]);
        P(g, x + 1, y0, tw - 2, 1, col[1]);
        P(g, x + 1, y1 - 2, tw - 2, 1, col[2]);
        P(g, x, y0, 1, rh, '#2e3a4e');
        if (seed > 0.7) P(g, x + 5, y0 + Math.floor(rh / 2), 4, 1, col[2]);
      }
      P(g, 0, y0, W, 1, '#2b374b');
    }
    /* warm reflected pool in the square */
    dither(g, 138, 102, 92, 34, ['#8a7a64', '#9a8466', '#7c766a'], 0);
    /* a few weeds at the stones */
    for (var gd = 0; gd < 16; gd++) {
      var gx = Math.floor(hash(gd, 11, 51) * W);
      var gy = 104 + Math.floor(hash(gd, 12, 52) * 30);
      P(g, gx, gy, 1, 2, '#3f9c56');
      P(g, gx + 1, gy - 1, 1, 2, '#63c46a');
    }

    /* outer lamp posts */
    function lamp(x) {
      P(g, x - 1, 54, 3, 58, '#2c2230');
      P(g, x - 1, 54, 1, 58, '#5a4650');
      P(g, x - 5, 50, 11, 3, '#3a2a30');
      P(g, x - 4, 53, 9, 8, '#ffd35e');
      P(g, x - 2, 55, 5, 4, '#fff6c4');
      P(g, x - 5, 61, 11, 2, '#3a2a30');
      dither(g, x - 8, 52, 17, 14, ['#8a6a3a', '#6a5438'], Math.floor(t * 2) & 1);
    }
    lamp(20);
    lamp(236);

    motes(g, t, ['#ffe884', '#f2b96a', '#fff2b0'], 12, 5, 56, 138, 0.7);
  }

  /* ================================================================== *
   *  WHISPERING WOODS — dusk forest, old bridge, distant tower
   * ================================================================== */
  function pine(g, cx, baseY, h, dark, mid, light) {
    P(g, cx - 2, baseY - h + 8, 4, h - 6, '#2a1c17');
    P(g, cx - 1, baseY - h + 8, 2, h - 8, '#573726');
    var tiers = 4;
    for (var i = 0; i < tiers; i++) {
      var ty = baseY - h + Math.floor(i * (h - 8) / tiers * 0.72);
      var th = Math.floor(h / tiers) + 7;
      var half = 4 + Math.round((h * 0.26) * (0.45 + 0.55 * i / (tiers - 1)));
      for (var dy = 0; dy < th; dy++) {
        var yy = ty + dy;
        if (yy >= baseY) break;
        var hw = Math.max(1, Math.round(half * (dy + 1) / th));
        P(g, cx - hw, yy, hw * 2 + 1, 1, dark);
        P(g, cx - hw + 1, yy, Math.max(1, Math.round(hw * 0.85)), 1, mid);
        if (hw > 2 && (dy + i) % 3 === 0) P(g, cx - hw + 2, yy, Math.max(1, Math.round(hw * 0.3)), 1, light);
        P(g, cx + Math.max(1, Math.round(hw * 0.4)), yy, Math.max(1, Math.round(hw * 0.5)), 1, '#0d3a32');
      }
    }
    P(g, cx, baseY - h, 1, 4, dark);
  }

  function drawWild(g, t) {
    /* twilight sky glow between the far trees */
    var sky = ['#0e2038', '#14304c', '#1e4560', '#2f6370', '#527f76', '#849a74'];
    var ys = [0, 12, 22, 32, 42, 52, 64];
    for (var i = 0; i < sky.length; i++) P(g, 0, ys[i], W, ys[i + 1] - ys[i], sky[i]);
    dither(g, 74, 18, 108, 38, ['#416f72', '#5d8a76', '#739878'], 0);
    /* moonlit cloud strips */
    P(g, 28, 18, 44, 2, '#3f6070');
    P(g, 38, 21, 28, 2, '#31506a');
    P(g, 176, 12, 52, 2, '#3f6070');
    P(g, 190, 15, 30, 2, '#31506a');

    /* distant northern mountains and the dark tower */
    P(g, 0, 60, W, 28, '#1a3148');
    for (var m = 0; m < 6; m++) {
      var mx = 18 + m * 44;
      var mh = 18 + (m % 3) * 7;
      for (var my = 0; my < mh; my++) {
        var hw = Math.round((my / mh) * 34);
        P(g, mx - hw, 68 - mh + my, hw * 2 + 1, 1, my < mh * 0.3 ? '#6d8198' : (my % 3 ? '#3c5068' : '#31445c'));
      }
    }
    P(g, 204, 28, 16, 46, '#14253a');
    P(g, 206, 32, 12, 42, '#1c334c');
    P(g, 202, 38, 20, 4, '#101e32');
    P(g, 202, 26, 20, 3, '#14253a');
    P(g, 210, 46, 3, 6, '#0c182a');
    P(g, 211, 48, 1, 2, '#4f8fa8');
    /* far pine ridge */
    for (var fx = -8; fx < W + 16; fx += 22) {
      pine(g, fx, 90, 36 + Math.floor(hash(fx, 3, 5) * 18), '#173b36', '#1f4e42', '#2a6352');
    }

    /* mid pines framing the glade */
    var pines = [
      [10, 98, 82], [42, 96, 70], [70, 94, 58], [108, 92, 48], [148, 92, 52],
      [186, 94, 66], [218, 96, 78], [246, 98, 88]
    ];
    for (var p = 0; p < pines.length; p++) {
      var pn = pines[p];
      var sway = Math.round(Math.sin(t * 0.8 + p) * 1);
      pine(g, pn[0] + sway, pn[1], pn[2], '#163a31', '#225647', '#37755c');
    }
    /* trunks and roots of nearest trees at the edges */
    function trunk(x, w, top) {
      P(g, x, top, w, 98 - top + 8, '#2a1b15');
      P(g, x + 1, top, Math.max(1, w - 3), 98 - top + 8, '#5b3b27');
      P(g, x + 2, top + 6, 1, 44, '#805638');
      P(g, x - 3, 100, w + 6, 3, '#1f1511');
      P(g, x - 5, 102, w + 10, 2, '#2a1b15');
    }
    trunk(0, 12, 8);
    trunk(244, 12, 4);

    /* stone bridge / low wall crossing behind the glade */
    P(g, 0, 88, W, 6, '#3d485c');
    for (var bx = 0; bx < W; bx += 18) {
      P(g, bx, 86, 16, 6, '#7d8a9c');
      P(g, bx, 86, 16, 1, '#b4c0d2');
      P(g, bx + 2, 89, 10, 1, '#5f6c82');
      if (hash(bx, 2, 8) > 0.55) P(g, bx + 4, 87, 3, 2, '#3f7d50');
    }
    /* bridge posts pairs */
    P(g, 112, 78, 5, 16, '#566378');
    P(g, 113, 79, 3, 14, '#93a0ae');
    P(g, 122, 78, 5, 16, '#566378');
    P(g, 123, 79, 3, 14, '#93a0ae');

    /* mossy trail floor */
    P(g, 0, 92, W, 148, '#2c5840');
    var rows = [92, 100, 110, 122, 136, 154, 176, 206, 240];
    for (var r = 0; r < rows.length - 1; r++) {
      var y0 = rows[r], y1 = rows[r + 1], rh = y1 - y0;
      var base = r % 2 ? '#2a5a3e' : '#2f6345';
      P(g, 0, y0, W, rh, base);
      var tileW = 26 + r * 10;
      for (var x = 0; x < W; x += tileW) {
        var s = hash(x, r, 43);
        if (s > 0.52) P(g, x + 4, y0 + 3, tileW - 10, Math.max(1, rh - 7), '#356e48');
        if (s < 0.22) P(g, x + 8, y0 + 5, 6, 2, '#255438');
        P(g, x, y0, 1, rh, '#224b35');
      }
      P(g, 0, y0, W, 1, '#3e7a52');
    }
    /* winding lighter path where the party stands */
    ellipse(g, 128, 134, 116, 30, '#4b7a4e');
    ellipse(g, 128, 132, 104, 23, '#5a8a58');
    dither(g, 24, 114, 208, 30, ['#3f6f48', '#6b975e', '#4f7f50'], 0);
    /* grass tufts and small flowers */
    for (var gf = 0; gf < 34; gf++) {
      var gx = Math.floor(hash(gf, 9, 61) * W);
      var gy = 98 + Math.floor(hash(gf, 10, 62) * 34);
      P(g, gx, gy, 1, 3, '#2c7448');
      P(g, gx + 1, gy - 1, 1, 3, '#78c06a');
      P(g, gx + 2, gy + 1, 1, 2, '#3f9c56');
      if (gf % 7 === 0) P(g, gx + 1, gy + 1, 2, 2, '#ffe36e');
      if (gf % 11 === 0) P(g, gx, gy + 2, 2, 2, '#ffb1c8');
    }
    /* fallen leaves drifting down */
    for (var lf = 0; lf < 16; lf++) {
      var lh = hash(lf, 21, 77);
      var lx = wrap(lh * W + Math.sin(t * 1.4 + lf * 1.7) * 12 + t * (5 + lh * 8), W);
      var ly = wrap(lh * 120 + t * (8 + lh * 9), 138);
      var lc = lf % 4 === 0 ? '#d98a3c' : (lf % 4 === 1 ? '#e8b84a' : (lf % 4 === 2 ? '#c45a32' : '#8fbf5a'));
      P(g, lx, ly, 2, 1, lc);
      P(g, lx + (Math.floor(t * 2 + lf) & 1), ly + 1, 1, 1, lc);
    }
    /* warm fireflies */
    motes(g, t, ['#ffe884', '#d6ff9c', '#fff2b0'], 14, 9, 70, 138, 0.9);
  }

  /* ================================================================== *
   *  FLOOR 1 — Overgrown Ruins: mossy walls, broken columns, ivy, sun
   * ================================================================== */
  function ruinColumn(g, x, top, bot, broken) {
    var shaft = '#4a5a68', hi = '#7a8a98', lo = '#2a3646', dark = '#141c2a', moss = '#3f7d50';
    P(g, x - 9, bot - 6, 18, 6, dark);
    P(g, x - 8, bot - 5, 16, 4, '#56677a');
    P(g, x - 8, bot - 5, 16, 1, hi);
    P(g, x - 6, top, 12, bot - top - 5, dark);
    P(g, x - 5, top, 10, bot - top - 6, shaft);
    P(g, x - 5, top, 3, bot - top - 6, hi);
    P(g, x + 2, top + 1, 3, bot - top - 7, lo);
    for (var ry = top + 8; ry < bot - 10; ry += 14) {
      P(g, x - 5, ry, 10, 1, lo);
      P(g, x - 4, ry + 1, 7, 1, '#5f7180');
    }
    if (!broken) {
      P(g, x - 8, top - 5, 16, 5, dark);
      P(g, x - 7, top - 4, 14, 3, '#56677a');
      P(g, x - 7, top - 4, 14, 1, hi);
    } else {
      P(g, x - 5, top, 3, 4, lo);
      P(g, x + 2, top, 2, 6, lo);
    }
    /* ivy and moss */
    P(g, x - 5, top + 12, 2, 12, moss);
    P(g, x - 4, top + 16, 3, 2, '#57a86a');
    P(g, x + 2, bot - 14, 3, 8, moss);
    P(g, x - 8, bot - 5, 6, 2, moss);
  }

  function drawF1(g, t) {
    /* dim morning sky glimpsed through the ruined vault */
    P(g, 0, 0, W, 94, '#152238');
    P(g, 0, 0, W, 22, '#1b2d46');
    P(g, 0, 22, W, 20, '#264158');
    P(g, 0, 42, W, 22, '#3a6166');
    P(g, 0, 64, W, 30, '#4f7c6d');
    /* far treetops through the breach */
    for (var ft = 0; ft < 12; ft++) {
      var fx = ft * 24 + 6;
      disc(g, fx, 60 + (ft % 3) * 4, 14, '#1c4a42');
      disc(g, fx - 3, 56 + (ft % 3) * 4, 9, '#2b6450');
      disc(g, fx + 4, 58 + (ft % 3) * 4, 7, '#39785a');
    }
    dither(g, 78, 8, 100, 48, ['#375e68', '#528278', '#6b9a84'], 0);
    /* sun shaft through the broken roof */
    for (var sy = 0; sy < 60; sy++) {
      var sw = Math.round(sy * 0.5) + 8;
      P(g, 168 - sy * 0.35, sy, sw, 1, sy % 3 === 0 ? '#6f968a' : '#4f7c78');
    }

    /* mossy ruined stone back wall */
    function blockWall(gx, gy, gw, gh, seed) {
      for (var yy = 0; yy < gh; yy += 10) {
        var off = ((yy / 10) & 1) ? 13 : 0;
        for (var xx = -off; xx < gw; xx += 26) {
          var hv = hash(xx + gx, yy + gy, seed);
          var c = hv < 0.34 ? '#2c3d4a' : (hv < 0.68 ? '#334652' : '#3a4e58');
          P(g, gx + xx + 1, gy + yy + 1, 24, 8, c);
          P(g, gx + xx + 1, gy + yy + 1, 24, 1, '#516a70');
          P(g, gx + xx + 1, gy + yy + 9, 24, 1, '#17232e');
        }
      }
    }
    blockWall(0, 10, 92, 80, 7);
    blockWall(164, 10, 92, 80, 9);
    /* jagged broken edges of the wall around the breach */
    P(g, 88, 8, 8, 82, '#131e2e');
    P(g, 160, 8, 8, 82, '#131e2e');
    for (var j = 0; j < 12; j++) {
      var jy = 14 + j * 6;
      P(g, 90 - (j % 3) * 3, jy, 6, 5, '#2c3d4a');
      P(g, 160 + (j % 3) * 2, jy, 6, 5, '#334652');
    }
    /* moss drape and ivy across wall */
    for (var iv = 0; iv < 26; iv++) {
      var ix = Math.floor(hash(iv, 4, 81) * W);
      var iy = 14 + Math.floor(hash(iv, 6, 82) * 64);
      if (ix > 92 && ix < 158) continue;
      P(g, ix, iy, 2, 4, iv % 2 ? '#2f6f4c' : '#3f8a58');
      P(g, ix + 1, iy, 1, 2, '#68b46c');
      if (iv % 5 === 0) P(g, ix, iy + 4, 1, 5, '#2a5f44');
    }
    /* hanging vines from top */
    for (var v = 0; v < 14; v++) {
      var vx = 8 + v * 19 + Math.floor(hash(v, 8, 83) * 8);
      var vh = 10 + Math.floor(hash(v, 9, 84) * 22);
      P(g, vx, 0, 2, vh, '#234f3e');
      P(g, vx, 0, 1, vh, '#3f8a58');
      var sw2 = Math.round(Math.sin(t * 1.2 + v) * 1);
      P(g, vx + sw2, vh, 3, 2, '#68b46c');
      P(g, vx + sw2 + 1, vh + 2, 1, 2, '#3f8a58');
    }

    /* floor ledge */
    P(g, 0, 88, W, 6, '#19242e');
    P(g, 0, 88, W, 2, '#4c6264');
    P(g, 0, 94, W, 2, '#0f1822');

    /* broken columns at the edges and flanking the breach */
    ruinColumn(g, 22, 30, 96, false);
    ruinColumn(g, 236, 24, 96, false);
    ruinColumn(g, 84, 54, 92, true);
    ruinColumn(g, 168, 48, 92, true);
    ruinColumn(g, 58, 64, 92, true);

    /* grassy ruined floor */
    P(g, 0, 94, W, 150, '#3b4a4a');
    var rows = [94, 102, 112, 124, 138, 156, 178, 208, 240];
    for (var r = 0; r < rows.length - 1; r++) {
      var y0 = rows[r], y1 = rows[r + 1], rh = y1 - y0;
      var tileW = 22 + r * 9;
      var off2 = Math.floor(hash(r, 5, 37) * tileW);
      for (var x = -off2; x < W; x += tileW) {
        var s = hash(x, r, 29);
        var base = s < 0.34 ? '#4d5c5e' : (s < 0.68 ? '#566668' : '#48585a');
        P(g, x + 1, y0, tileW - 2, rh - 1, base);
        P(g, x + 1, y0, tileW - 2, 1, '#748686');
        P(g, x + 1, y1 - 2, tileW - 2, 1, '#2c3a3e');
        P(g, x, y0, 1, rh, '#1c282e');
        if (s > 0.72) {
          var cx = x + 4 + Math.floor(hash(x, r, 41) * Math.max(3, tileW - 12));
          P(g, cx, y0 + 3, 5, 1, '#2c3a3e');
          P(g, cx + 4, y0 + 4, 1, 2, '#2c3a3e');
        }
        if (s < 0.24 && r > 1) {
          P(g, x + 4, y0 + 3, 8, 3, '#3f7d50');
          P(g, x + 5, y0 + 2, 5, 1, '#65ad6a');
          P(g, x + 7, y0 + 1, 2, 1, '#8fdc78');
        }
      }
      P(g, 0, y0, W, 1, '#2a383c');
    }
    /* grass creeping across the battlefield */
    dither(g, 18, 104, 220, 36, ['#2f5c43', '#3c7450', '#4a8a58'], 0);
    for (var gf = 0; gf < 36; gf++) {
      var gx = Math.floor(hash(gf, 17, 91) * W);
      var gy = 98 + Math.floor(hash(gf, 18, 92) * 36);
      P(g, gx, gy, 1, 3, '#2f744c');
      P(g, gx + 1, gy - 1, 1, 3, '#78c06a');
      P(g, gx + 2, gy + 1, 1, 2, '#4a9a5c');
      if (gf % 6 === 0) { P(g, gx + 1, gy + 1, 2, 2, '#fff2b0'); P(g, gx + 2, gy + 2, 1, 1, '#ffd35a'); }
      if (gf % 9 === 0) { P(g, gx, gy + 2, 2, 2, '#b78cff'); }
    }
    /* shaft of warm light falling across the floor */
    dither(g, 116, 96, 54, 34, ['#6f8a7c', '#8fa48a', '#a8b496'], 0);

    /* drifting leaves and dust motes in the sunbeam */
    for (var lf = 0; lf < 10; lf++) {
      var lh = hash(lf, 33, 95);
      var lx = 86 + wrap(lh * 90 + Math.sin(t * 1.2 + lf * 1.5) * 9 + t * 4, 90);
      var ly = wrap(lh * 100 + t * (6 + lh * 6), 130);
      P(g, lx, ly, 2, 1, lf % 2 ? '#78c06a' : '#a4e27f');
      P(g, lx + 1, ly + 1, 1, 1, '#3f8a58');
    }
    motes(g, t, ['#cfe6c0', '#ffe884', '#9adf8a'], 10, 12, 40, 138, 0.55);
  }

  /* ================================================================== *
   *  FLOOR 2 — Flooded Chambers: deep water, sluice, wet stone, ripples
   * ================================================================== */
  function drawF2(g, t) {
    /* deep chamber wall */
    P(g, 0, 0, W, 94, '#0c1a30');
    for (var by = 0; by < 88; by += 10) {
      var off = ((by / 10) & 1) ? 15 : 0;
      for (var bx = -off; bx < W; bx += 30) {
        var hv = hash(bx, by, 61);
        var c = hv < 0.34 ? '#1b2c48' : (hv < 0.68 ? '#20334f' : '#253a58');
        P(g, bx + 1, by + 1, 28, 8, c);
        P(g, bx + 1, by + 1, 28, 1, '#3a5878');
        P(g, bx + 1, by + 9, 28, 1, '#0a1424');
        P(g, bx, by, 1, 10, '#0a1424');
      }
    }
    /* wet streaks and slime lines */
    for (var ms = 0; ms < 26; ms++) {
      var mx = Math.floor(hash(ms, 3, 45) * W);
      var my = 6 + Math.floor(hash(ms, 5, 46) * 76);
      P(g, mx, my, 1, 3 + Math.floor(hash(ms, 7, 47) * 7), ms % 3 === 0 ? '#1f5a72' : '#2a4c6e');
      if (ms % 5 === 0) P(g, mx, my + 2, 1, 2, '#3f94ac');
    }

    /* huge sluice arch in the center of the wall */
    var arch = ['#0a1528', '#142440', '#1f3656'];
    disc(g, 128, 42, 42, arch[0]);
    disc(g, 128, 42, 38, arch[1]);
    disc(g, 128, 42, 32, arch[2]);
    P(g, 86, 42, 84, 50, '#142440');
    P(g, 90, 42, 76, 50, '#0c1a30');
    /* arch masonry ring */
    for (var a = Math.PI; a < Math.PI * 2; a += 0.055) {
      var ax = 128 + Math.round(Math.cos(a) * 40);
      var ay = 42 + Math.round(Math.sin(a) * 40);
      P(g, ax - 2, ay - 2, 5, 5, (Math.floor(a * 8) & 1) ? '#3a5678' : '#2c4566');
      P(g, ax - 1, ay - 2, 3, 1, '#5a7e9c');
    }
    /* iron sluice grate with water behind it */
    P(g, 94, 24, 68, 66, '#0a1426');
    P(g, 98, 28, 60, 58, '#103050');
    for (var gy = 30; gy < 84; gy += 3) {
      var gr = (gy % 6 === 0) ? '#1d5f84' : '#164468';
      P(g, 99, gy, 58, 2, gr);
      P(g, 99 + Math.round(Math.sin(t * 2 + gy * 0.3) * 2), gy, 14, 1, '#4fa6c0');
    }
    for (var gx = 100; gx <= 158; gx += 10) {
      P(g, gx, 24, 3, 70, '#0a1426');
      P(g, gx, 24, 2, 70, '#3c5676');
      P(g, gx, 24, 1, 70, '#6488a8');
    }
    P(g, 92, 86, 72, 4, '#2b4162');
    P(g, 92, 86, 72, 1, '#6d8aa6');
    P(g, 92, 90, 72, 2, '#0a1524');

    /* water pouring below the grate */
    for (var wp = 0; wp < 18; wp++) {
      var wx = 100 + (wp * 7) % 58;
      var wy = 88 + wrap(wp * 3 + t * (22 + (wp % 5) * 8), 14);
      P(g, wx, wy, 1, 4, wp % 3 === 0 ? '#7fd6e8' : '#2f7da0');
    }

    /* flanking wet pillars */
    function wetPillar(x) {
      var top = 12, bot = 94;
      P(g, x - 10, top, 20, bot - top, '#0a1424');
      P(g, x - 9, top, 18, bot - top, '#2a3f5c');
      P(g, x - 9, top, 4, bot - top, '#466488');
      P(g, x + 4, top, 4, bot - top, '#172840');
      P(g, x - 12, top - 4, 24, 8, '#0a1424');
      P(g, x - 11, top - 3, 22, 6, '#355070');
      P(g, x - 11, top - 3, 22, 1, '#6d8aa6');
      P(g, x - 12, bot - 4, 24, 6, '#0a1424');
      P(g, x - 11, bot - 3, 22, 4, '#2b4262');
      for (var sy = top + 6; sy < bot - 8; sy += 16) {
        P(g, x - 9, sy, 18, 1, '#172840');
        P(g, x - 7, sy + 1, 10, 1, '#3d5b7c');
      }
      /* moss and water runnel */
      P(g, x - 8, top + 18, 2, 16, '#216b66');
      P(g, x - 7, top + 22, 2, 3, '#3fa0a0');
      P(g, x + 3, top + 34, 2, 12, '#1d5c74');
    }
    wetPillar(18);
    wetPillar(238);
    wetPillar(64);
    wetPillar(192);

    /* waterline shadow on wall */
    P(g, 0, 88, W, 6, '#0a1526');
    P(g, 0, 88, W, 1, '#31597a');

    /* flooded floor: deep water base */
    P(g, 0, 94, W, 146, '#123e60');
    var rows = [94, 102, 112, 124, 138, 156, 178, 208, 240];
    for (var r = 0; r < rows.length - 1; r++) {
      var y0 = rows[r], y1 = rows[r + 1], rh = y1 - y0;
      var base = r % 2 ? '#16486e' : '#123f62';
      P(g, 0, y0, W, rh, base);
      var tileW = 28 + r * 10;
      var off2 = Math.floor(hash(r, 6, 37) * tileW);
      for (var x = -off2; x < W; x += tileW) {
        var s = hash(x, r, 23);
        /* sunken flagstones seen through the water */
        P(g, x + 2, y0 + 2, tileW - 5, Math.max(2, rh - 5), s > 0.5 ? '#1a587e' : '#175074');
        P(g, x + 2, y0 + 2, tileW - 5, 1, '#2a7498');
        P(g, x, y0, 1, rh, '#0d3454');
        if (s > 0.76) {
          P(g, x + 6, y0 + Math.floor(rh / 2), 6, 2, '#0f3c5c');
          P(g, x + 7, y0 + Math.floor(rh / 2), 3, 1, '#3f94b8');
        }
        if (s < 0.18) {
          P(g, x + 8, y0 + 3, 4, 2, '#1f6b5c');
          P(g, x + 9, y0 + 3, 2, 1, '#4fa88a');
        }
      }
      P(g, 0, y0, W, 1, '#2a6c90');
    }

    /* moving ripples and caustic glints */
    var ripPal = ['#3f94b8', '#5fc0d8', '#9ff0f4', '#2a7a9c'];
    for (var rp = 0; rp < 38; rp++) {
      var rh2 = hash(rp, 11, 53);
      var ry = 98 + Math.floor(hash(rp, 13, 54) * 40);
      var rx = wrap(rh2 * W + Math.sin(t * (0.8 + (rp % 4) * 0.2) + rp * 1.3) * 12 + t * (3 + (rp % 3) * 2), W + 24) - 12;
      var rw = 5 + (rp % 5) * 3;
      P(g, rx, ry, rw, 1, ripPal[rp % ripPal.length]);
      if (rp % 5 === 0) P(g, rx + 2, ry - 1, Math.max(2, rw - 5), 1, '#c7fbff');
      if (rp % 7 === 0) P(g, rx + rw - 2, ry + 1, 2, 1, '#1a5278');
    }
    /* rings spreading from falling drips */
    for (var dr = 0; dr < 5; dr++) {
      var dph = wrap(t * (0.35 + dr * 0.08) + dr * 0.21, 1);
      var dx = 30 + dr * 48;
      var dy = 104 + (dr % 3) * 7;
      var rr = 2 + Math.floor(dph * 11);
      for (var ra = 0; ra < Math.PI * 2; ra += 0.3) {
        P(g, dx + Math.round(Math.cos(ra) * rr), dy + Math.round(Math.sin(ra) * rr * 0.42), 2, 1, dph > 0.7 ? '#2a7a9c' : '#8fe0f0');
      }
    }
    /* reflection of the grate light */
    dither(g, 96, 98, 64, 36, ['#2f86a8', '#3f9ab8', '#256e92'], 0);
    motes(g, t, ['#9ff0f4', '#5fc0d8', '#c7fbff'], 10, 15, 30, 136, 0.5);
  }

  /* ================================================================== *
   *  FLOOR 3 — Ancient Barracks: timber walls, bunks, banners, plank floor
   * ================================================================== */
  function drawF3(g, t) {
    /* stone upper wall */
    P(g, 0, 0, W, 94, '#221c26');
    for (var by = 0; by < 62; by += 10) {
      var off = ((by / 10) & 1) ? 14 : 0;
      for (var bx = -off; bx < W; bx += 28) {
        var hv = hash(bx, by, 47);
        var c = hv < 0.34 ? '#3a3038' : (hv < 0.68 ? '#453a40' : '#332a34');
        P(g, bx + 1, by + 1, 26, 8, c);
        P(g, bx + 1, by + 1, 26, 1, '#5f5058');
        P(g, bx + 1, by + 9, 26, 1, '#161118');
      }
    }
    /* lower timber paneling */
    P(g, 0, 62, W, 30, '#3a2418');
    var planks = ['#5a3822', '#634026', '#52321f', '#5d3b24'];
    for (var px = 0; px < W; px += 20) {
      P(g, px, 62, 19, 30, planks[(px / 20) % planks.length]);
      P(g, px, 62, 1, 30, '#2a1a12');
      P(g, px + 2, 64, 1, 26, '#7a5232');
    }
    P(g, 0, 60, W, 4, '#2a1a12');
    P(g, 0, 60, W, 1, '#8a5a34');

    /* heavy wall beams */
    var beams = [34, 98, 158, 222];
    for (var b = 0; b < beams.length; b++) {
      P(g, beams[b] - 3, 0, 7, 94, '#2a1a12');
      P(g, beams[b] - 2, 0, 4, 94, '#6b4528');
      P(g, beams[b] - 2, 0, 1, 94, '#9a6a3e');
    }
    /* diagonal braces */
    line(g, 40, 62, 62, 30, '#2a1a12');
    line(g, 41, 62, 63, 30, '#6b4528');
    line(g, 216, 62, 194, 30, '#2a1a12');
    line(g, 215, 62, 193, 30, '#6b4528');

    /* crimson banners with gold tide emblem */
    function banner(cx, top, h) {
      P(g, cx - 13, top, 26, h, '#2a1a12');
      P(g, cx - 12, top + 1, 24, h - 2, '#8e2a34');
      P(g, cx - 12, top + 1, 3, h - 2, '#b4363e');
      P(g, cx + 8, top + 1, 4, h - 2, '#661d2a');
      P(g, cx - 14, top - 3, 28, 4, '#c89a4a');
      P(g, cx - 14, top - 3, 28, 1, '#ffe0a0');
      P(g, cx - 12, top + h - 4, 24, 2, '#c89a4a');
      /* swallowtail bottom */
      P(g, cx - 8, top + h - 2, 5, 4, '#8e2a34');
      P(g, cx + 3, top + h - 2, 5, 4, '#8e2a34');
      P(g, cx - 3, top + h - 2, 6, 4, '#2a1a12');
      /* gold wave emblem */
      disc(g, cx, top + Math.floor(h / 2) - 3, 8, '#c89a4a');
      disc(g, cx, top + Math.floor(h / 2) - 3, 6, '#661d2a');
      P(g, cx - 5, top + Math.floor(h / 2) - 3, 11, 2, '#ffd35a');
      P(g, cx - 3, top + Math.floor(h / 2) - 5, 6, 2, '#ffe884');
      P(g, cx - 1, top + Math.floor(h / 2) + 2, 3, 4, '#ffd35a');
      P(g, cx, top + Math.floor(h / 2) + 5, 1, 1, '#fff2b0');
    }
    banner(68, 12, 42);
    banner(128, 8, 48);
    banner(188, 12, 42);

    /* wall torches between banners */
    wallTorch(g, 98, 44, t, 0);
    wallTorch(g, 158, 44, t, 1);

    /* weapon rack and bunks on the flanking wall pods */
    function rack(x, y) {
      P(g, x, y, 2, 26, '#2a1a12');
      P(g, x + 20, y, 2, 26, '#2a1a12');
      P(g, x, y + 8, 22, 2, '#8a5a34');
      P(g, x, y + 18, 22, 2, '#8a5a34');
      P(g, x + 4, y + 2, 1, 22, '#5a3822');
      P(g, x + 4, y, 3, 4, '#cfd8e6');
      P(g, x + 10, y + 3, 1, 20, '#6b4528');
      P(g, x + 9, y + 1, 3, 4, '#dfe8f4');
      P(g, x + 16, y + 4, 2, 6, '#8e2a34');
      disc(g, x + 17, y + 5, 4, '#c89a4a');
      disc(g, x + 17, y + 5, 2, '#8e2a34');
    }
    rack(6, 20);
    rack(226, 20);

    /* wooden feet/ledge transition */
    P(g, 0, 88, W, 6, '#2a1a12');
    P(g, 0, 88, W, 2, '#8a5a34');
    P(g, 0, 94, W, 2, '#160e0c');

    /* plank floor */
    P(g, 0, 94, W, 150, '#3f2a1c');
    var rows = [94, 102, 112, 124, 138, 156, 178, 208, 240];
    for (var r = 0; r < rows.length - 1; r++) {
      var y0 = rows[r], y1 = rows[r + 1], rh = y1 - y0;
      var base = r % 2 ? '#6e4628' : '#7a4e2c';
      P(g, 0, y0, W, rh, base);
      P(g, 0, y0, W, 1, '#a36a3e');
      P(g, 0, y1 - 1, W, 1, '#3a2416');
      var tileW = 34 + r * 12;
      var off2 = Math.floor(hash(r, 6, 37) * tileW);
      for (var x = -off2; x < W; x += tileW) {
        var s = hash(x, r, 29);
        P(g, x, y0, 1, rh, '#4a3020');
        P(g, x + 2, y0 + 2, tileW - 8, 1, s > 0.5 ? '#8f5f39' : '#845532');
        if (s > 0.68) {
          P(g, x + 8, y0 + Math.floor(rh / 2), 4, 1, '#4a3020');
          P(g, x + 11, y0 + Math.floor(rh / 2) + 1, 1, 2, '#4a3020');
        }
        if (s < 0.2 && r > 1) P(g, x + 5, y0 + 3, 5, 2, '#5a3822');
      }
      P(g, 0, y0, W, 1, '#382216');
    }
    /* crimson runner down the middle */
    P(g, 104, 94, 48, 146, '#2a1a12');
    P(g, 106, 94, 44, 146, '#8e2a34');
    P(g, 106, 94, 4, 146, '#b4363e');
    P(g, 146, 94, 4, 146, '#661d2a');
    for (var dy = 98; dy < 238; dy += 16) {
      P(g, 106, dy, 44, 1, '#661d2a');
      P(g, 115, dy + 1, 26, 1, '#c89a4a');
    }
    /* straw and scuffs */
    for (var st = 0; st < 26; st++) {
      var sx = Math.floor(hash(st, 13, 81) * W);
      var sy = 98 + Math.floor(hash(st, 14, 82) * 36);
      if (sx > 104 && sx < 152) continue;
      P(g, sx, sy, 2 + (st % 2), 1, st % 3 === 0 ? '#d8b45a' : '#9a7a3e');
    }
    /* torch glow reflections on the planks */
    dither(g, 26, 98, 70, 34, ['#9a6a3c', '#8a5a30', '#a87642'], 0);
    dither(g, 160, 98, 70, 34, ['#9a6a3c', '#8a5a30', '#a87642'], 0);
    /* drifting dust / embers */
    motes(g, t, ['#ffd35a', '#ffb13b', '#f2d8a0'], 12, 21, 30, 138, 0.6);
  }

  /* ================================================================== *
   *  FLOOR 4 — Arcane Laboratory: violet walls, glowing vats, rune floor
   * ================================================================== */
  function drawF4(g, t) {
    /* dark indigo chamber */
    P(g, 0, 0, W, 94, '#100e28');
    for (var by = 0; by < 88; by += 12) {
      var off = ((by / 12) & 1) ? 16 : 0;
      for (var bx = -off; bx < W; bx += 32) {
        var hv = hash(bx, by, 73);
        var c = hv < 0.34 ? '#1c1940' : (hv < 0.68 ? '#221e4a' : '#181636');
        P(g, bx + 1, by + 1, 30, 10, c);
        P(g, bx + 1, by + 1, 30, 1, '#39326c');
        P(g, bx + 1, by + 11, 30, 1, '#0a0920');
        P(g, bx, by, 1, 12, '#0a0920');
      }
    }

    /* central arcane reactor arch behind the combatants */
    disc(g, 128, 46, 42, '#0a0920');
    disc(g, 128, 46, 38, '#2a2258');
    disc(g, 128, 46, 32, '#161238');
    disc(g, 128, 46, 26, '#251b58');
    /* rotating rune ring */
    for (var a = 0; a < Math.PI * 2; a += 0.16) {
      var rr = 27 + (Math.floor(a * 10 + t) & 1);
      var rx = 128 + Math.round(Math.cos(a + t * 0.15) * rr);
      var ry = 46 + Math.round(Math.sin(a + t * 0.15) * rr);
      P(g, rx, ry, 2, 2, (Math.floor(a * 12) & 1) ? '#c85cd6' : '#7a5cd8');
    }
    /* core glow */
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
    disc(g, 128, 46, 18, '#3a1f6a');
    disc(g, 128, 46, 13, '#6a3fc0');
    disc(g, 128, 46, 9, pulse > 0.5 ? '#c85cd6' : '#a04ae0');
    disc(g, 128, 46, 5, '#ffd0ff');
    disc(g, 128, 46, 2, '#ffffff');
    /* arch rim with brass and violet runes */
    for (var a2 = Math.PI; a2 < Math.PI * 2; a2 += 0.06) {
      var ax = 128 + Math.round(Math.cos(a2) * 41);
      var ay = 46 + Math.round(Math.sin(a2) * 41);
      P(g, ax - 2, ay - 2, 5, 5, (Math.floor(a2 * 9) & 1) ? '#3b326e' : '#4c4288');
      if (Math.floor(a2 * 9) % 5 === 0) P(g, ax, ay - 1, 2, 2, '#ffe15c');
    }
    /* brass conduit pipes from the arch */
    P(g, 74, 30, 14, 5, '#0a0920');
    P(g, 75, 31, 12, 3, '#8a6a2a');
    P(g, 76, 31, 8, 1, '#ffe0a0');
    P(g, 168, 30, 14, 5, '#0a0920');
    P(g, 169, 31, 12, 3, '#8a6a2a');
    P(g, 170, 31, 8, 1, '#ffe0a0');
    P(g, 60, 32, 15, 4, '#0a0920');
    P(g, 61, 33, 13, 2, '#6a5224');
    P(g, 182, 32, 15, 4, '#0a0920');
    P(g, 183, 33, 13, 2, '#6a5224');

    /* glass alchemical vats at the edges */
    function vat(cx, liquid, hi, dark, phase) {
      var top = 22, bot = 92;
      /* base */
      P(g, cx - 14, bot - 6, 28, 6, '#0a0920');
      P(g, cx - 13, bot - 5, 26, 4, '#2b2658');
      P(g, cx - 13, bot - 5, 26, 1, '#6a64a8');
      P(g, cx - 11, bot - 2, 22, 1, '#151238');
      /* glass vessel */
      P(g, cx - 11, top, 22, bot - top - 5, '#0a0920');
      P(g, cx - 10, top + 1, 20, bot - top - 7, '#1a2c54');
      P(g, cx - 9, top + 7, 18, bot - top - 18, dark);
      /* liquid */
      var wave = Math.round(Math.sin(t * 2 + phase) * 1.4);
      P(g, cx - 9, top + 9 + wave, 18, bot - top - 22, liquid);
      P(g, cx - 9, top + 9 + wave, 18, 2, hi);
      P(g, cx - 7, top + 12, 3, bot - top - 30, hi);
      P(g, cx + 4, top + 15, 3, bot - top - 34, '#151238');
      /* bubbles */
      for (var b = 0; b < 5; b++) {
        var bh = wrap(t * (0.35 + b * 0.07) + b * 0.21 + phase, 1);
        var bx2 = cx - 5 + ((b * 5 + phase * 3) % 12);
        var by2 = bot - 13 - Math.round(bh * (bot - top - 26));
        P(g, bx2, by2, 2, 2, b % 2 ? '#d8fbff' : hi);
        P(g, bx2, by2, 1, 1, '#ffffff');
      }
      /* glass shine and rim */
      P(g, cx - 10, top + 2, 1, bot - top - 8, '#6fa8c8');
      P(g, cx + 8, top + 5, 1, bot - top - 14, '#3f6a98');
      P(g, cx - 13, top, 26, 4, '#0a0920');
      P(g, cx - 12, top + 1, 24, 2, '#39326c');
      P(g, cx - 12, top + 1, 24, 1, '#8a90c8');
      P(g, cx - 5, top - 5, 10, 6, '#0a0920');
      P(g, cx - 4, top - 4, 8, 4, '#39326c');
      P(g, cx - 4, top - 4, 8, 1, '#8a90c8');
      P(g, cx - 2, top - 2, 4, 2, hi);
      /* glow halo */
      dither(g, cx - 20, top + 6, 40, bot - top - 16, [liquid, dark, '#1a143c'], Math.floor(t * 2 + phase) & 1);
    }
    vat(26, '#2f9a5a', '#b8f4a8', '#1c5a3e', 0);
    vat(230, '#8a3fc0', '#ffd0ff', '#4a206e', 1.7);

    /* wall conduits with pulse motes */
    for (var cm = 0; cm < 3; cm++) {
      var tpos = wrap(t * (0.25 + cm * 0.08) + cm * 0.33, 1);
      var mx = 56 + Math.round(tpos * 144);
      P(g, mx, 37, 2, 2, cm % 2 ? '#9ff4ff' : '#ffe15c');
    }

    /* floor ledge */
    P(g, 0, 88, W, 6, '#0a0920');
    P(g, 0, 88, W, 2, '#5a4a96');
    P(g, 0, 94, W, 2, '#07061a');

    /* polished arcane tile floor */
    P(g, 0, 94, W, 150, '#15122e');
    var rows = [94, 102, 112, 124, 138, 156, 178, 208, 240];
    for (var r = 0; r < rows.length - 1; r++) {
      var y0 = rows[r], y1 = rows[r + 1], rh = y1 - y0;
      var tileW = 30 + r * 10;
      var off2 = Math.floor(hash(r, 5, 31) * tileW);
      for (var x = -off2; x < W; x += tileW) {
        var s = hash(x, r, 27);
        var base = s < 0.34 ? '#201a46' : (s < 0.68 ? '#262052' : '#1b173e');
        P(g, x + 1, y0, tileW - 2, rh - 1, base);
        P(g, x + 1, y0, tileW - 2, 1, '#4a3f8a');
        P(g, x + 1, y1 - 2, tileW - 2, 1, '#0d0b24');
        P(g, x, y0, 1, rh, '#0a091f');
        if (s > 0.78) P(g, x + 6, y0 + Math.floor(rh / 2), 4, 1, '#c85cd6');
        if (s < 0.14) P(g, x + 8, y0 + 3, 3, 2, '#4fd6e6');
      }
      P(g, 0, y0, W, 1, '#0d0b24');
    }

    /* glowing arcane circle set into the floor */
    var ringPh = Math.floor(t * 1.4) & 1;
    for (var ra = 0; ra < Math.PI * 2; ra += 0.05) {
      var rxp = 128 + Math.round(Math.cos(ra) * 92);
      var ryp = 132 + Math.round(Math.sin(ra) * 23);
      P(g, rxp, ryp, 1, 1, (Math.floor(ra * 10) + ringPh) & 1 ? '#c85cd6' : '#7a5cd8');
    }
    for (var ra2 = 0; ra2 < Math.PI * 2; ra2 += 0.07) {
      var rx2 = 128 + Math.round(Math.cos(ra2) * 64);
      var ry2 = 132 + Math.round(Math.sin(ra2) * 15);
      P(g, rx2, ry2, 1, 1, '#4fd6e6');
    }
    for (var rm = 0; rm < 8; rm++) {
      var rma = rm * Math.PI / 4 + t * 0.08;
      var rmx = 128 + Math.round(Math.cos(rma) * 86);
      var rmy = 132 + Math.round(Math.sin(rma) * 21);
      P(g, rmx - 1, rmy, 3, 1, '#ffd0ff');
      P(g, rmx, rmy - 1, 1, 3, '#ffd0ff');
      P(g, rmx, rmy, 1, 1, '#ffffff');
    }
    /* colored light pools from vats and reactor */
    dither(g, 8, 100, 46, 34, ['#2a5e46', '#234c40', '#1d3a3e'], 0);
    dither(g, 202, 100, 46, 34, ['#4a2a70', '#3a2460', '#2e1e50'], 0);
    dither(g, 98, 96, 60, 36, ['#3a2466', '#4a2d7c', '#2e1e5a'], 0);

    /* floating arcane motes */
    motes(g, t, ['#ffd0ff', '#9ff4ff', '#c79cff', '#ffe15c'], 18, 27, 14, 138, 0.8);
    /* drifting glyph particles near the reactor */
    for (var gp = 0; gp < 6; gp++) {
      var gph = wrap(t * (0.3 + gp * 0.06) + gp * 0.19, 1);
      var gx2 = 128 + Math.round(Math.sin(gp * 2.1 + t * 0.9) * (22 + gp * 4));
      var gy2 = 84 - Math.round(gph * 42);
      P(g, gx2, gy2, 2, 2, gp % 2 ? '#9ff4ff' : '#ffd0ff');
      P(g, gx2 - 1, gy2 + 1, 4, 1, gp % 2 ? '#5ac8f0' : '#c85cd6');
    }
  }

  /* ================================================================== *
   *  FLOOR 5 — Crystal Sanctuary: dark crystal, tide pool, vault arch
   * ================================================================== */
  function drawF5(g, t) {
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.1);

    /* back wall masonry */
    P(g, 0, 0, W, 104, '#0b1020');
    for (var by = 0; by < 100; by += 10) {
      var off = ((by / 10) & 1) ? 16 : 0;
      for (var bx = -32 + off; bx < W; bx += 32) {
        var hv = hash(bx, by, 7);
        var bc = hv < 0.34 ? '#182038' : (hv < 0.67 ? '#1a2440' : '#151d33');
        P(g, bx + 1, by + 1, 30, 9, bc);
        P(g, bx + 1, by + 1, 30, 1, '#24314e');
        P(g, bx + 1, by + 9, 30, 1, '#0a0f1e');
        P(g, bx, by, 1, 10, '#0a0f1e');
      }
    }
    /* moisture streaks and sparse moss */
    for (var mi = 0; mi < 18; mi++) {
      var mx = Math.floor(hash(mi, 3, 44) * W);
      var my = 8 + Math.floor(hash(mi, 5, 45) * 86);
      P(g, mx, my, 1, 2 + Math.floor(hash(mi, 7, 46) * 4), '#1b2a40');
      if (mi % 5 === 0) P(g, mx, my + 1, 1, 3, '#21494c');
    }

    /* central vault arch */
    var archStone = '#293853', archHi = '#4b6182', archShade = '#162137', archRim = '#344662', archDark = '#070c1a';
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
        P(g, 128 - oh, ay, oh * 2 + 1, 1, archStone);
        P(g, 128 - oh, ay, 2, 1, archHi);
        P(g, 128 + oh - 1, ay, 2, 1, archShade);
        if (ay % 8 === 0) {
          P(g, 128 - oh, ay, Math.max(1, oh - ih), 1, archShade);
          P(g, 128 + (ih >= 0 ? ih : 0) + 1, ay, Math.max(1, oh - ih), 1, archShade);
        }
      }
      if (ih >= 0) {
        P(g, 128 - ih, ay, ih * 2 + 1, 1, archRim);
        if (ih >= 3) P(g, 128 - (ih - 2), ay, (ih - 2) * 2 + 1, 1, archDark);
      }
    }
    P(g, 89, 36, 3, 68, '#060b16');
    P(g, 164, 36, 3, 68, '#060b16');
    P(g, 92, 40, 1, 64, '#0b1326');
    P(g, 163, 40, 1, 64, '#0b1326');

    /* circular tide window behind the dark crystal */
    var wcx = 128, wcy = 44;
    disc(g, wcx, wcy, 32, '#080d1b');
    disc(g, wcx, wcy, 30, '#2f415d');
    disc(g, wcx, wcy, 26, '#101d34');
    disc(g, wcx, wcy, 24, '#11284a');
    disc(g, wcx, wcy, 20, '#183761');
    disc(g, wcx, wcy, 13, '#0e2341');
    for (var pi = 0; pi < 8; pi++) {
      var pa = pi * Math.PI / 4 + Math.PI / 8;
      var pxp = wcx + Math.round(Math.cos(pa) * 16);
      var pyp = wcy + Math.round(Math.sin(pa) * 16);
      P(g, pxp - 1, pyp - 1, 2, 2, pi === 2 || pi === 5 ? '#2e5b8e' : '#11284a');
    }
    var mullion = '#0b1a31';
    for (var si = 0; si < 8; si++) {
      var sa = si * Math.PI / 4 + Math.PI / 8;
      line(g, wcx + Math.round(Math.cos(sa) * 6), wcy + Math.round(Math.sin(sa) * 6),
        wcx + Math.round(Math.cos(sa) * 23), wcy + Math.round(Math.sin(sa) * 23), mullion);
    }
    disc(g, wcx, wcy, 6, '#0b172c');
    disc(g, wcx, wcy, 4, '#1a3b64');

    /* dark crystal hovering in the arch */
    var cbob = Math.round(Math.sin(t * 1.8) * 1.15);
    var ccy = 44 + cbob;
    dither(g, 128 - 22, ccy - 22, 44, 44, ['#10203a', '#19335a', '#264d79'], Math.floor(t * 1.6) & 1);
    disc(g, 128, ccy, 12, '#1f4a6d');
    disc(g, 128, ccy, 8, '#2b6f91');
    disc(g, 128, ccy, 4, '#3b94ad');
    var cOut = '#081b2e', cBase = '#1c5b7c', cLight = '#2f8ea8', cHi = '#7fe0e8', cCore = '#c7fbff', cDark = '#123b5d';
    for (var cdy = -14; cdy <= 14; cdy++) {
      var chalf = Math.min(9, Math.round((14 - Math.abs(cdy)) * 9 / 10));
      var cyy = ccy + cdy;
      if (chalf <= 0) {
        P(g, 124, cyy, 7, 1, cOut);
        P(g, 125, cyy, 5, 1, cBase);
      } else {
        P(g, 128 - chalf - 1, cyy, chalf * 2 + 3, 1, cOut);
        P(g, 128 - chalf, cyy, chalf * 2 + 1, 1, cBase);
        var lw = Math.max(1, Math.round(chalf * 0.62));
        P(g, 128 - chalf, cyy, lw, 1, cLight);
        if (chalf >= 3) P(g, 128 - chalf + 1, cyy, Math.max(1, Math.round(lw * 0.45)), 1, cHi);
        var rw = Math.max(1, Math.round(chalf * 0.38));
        P(g, 128 + chalf - rw + 1, cyy, rw, 1, cDark);
        if (chalf >= 2) {
          P(g, 127, cyy, 3, 1, cCore);
          if (cdy > 6) P(g, 128, cyy, 1, 1, cLight);
        }
        if (cdy === -5 || cdy === 5) {
          P(g, 122, cyy, 3, 1, cDark);
          P(g, 132, cyy, 3, 1, cDark);
        }
      }
    }
    /* orbiting glints and falling sparks */
    for (var gi = 0; gi < 4; gi++) {
      var ga = t * 0.45 + gi * Math.PI / 2;
      var gxp = 128 + Math.round(Math.cos(ga) * 23);
      var gyp = ccy + Math.round(Math.sin(ga) * 23 * 0.78);
      if ((Math.floor(t * 3 + gi) % 3) !== 0) {
        P(g, gxp, gyp, 1, 1, '#7fd8e8');
        if (gi % 2 === 0) { P(g, gxp - 1, gyp, 3, 1, '#3b94ad'); P(g, gxp, gyp - 1, 1, 3, '#3b94ad'); }
      }
    }
    for (var ci = 0; ci < 3; ci++) {
      var cph = wrap(t * 0.4 + ci * 0.33, 1);
      P(g, 128 + Math.round(Math.sin(t * 1.5 + ci * 2.1) * 5), Math.round(ccy + 17 + cph * 14), 1, 1, '#4b9ab2');
    }

    /* flanking columns */
    function column(colX, colW, seed) {
      var top = 26, bot = 102;
      P(g, colX, top, colW, bot - top, '#0b1120');
      P(g, colX + 1, top, colW - 2, bot - top, '#27354f');
      P(g, colX + 1, top, 3, bot - top, '#3d5372');
      P(g, colX + colW - 4, top, 3, bot - top, '#152036');
      for (var sy = top + 8; sy < bot - 4; sy += 12) {
        P(g, colX + 1, sy, colW - 2, 1, '#152036');
        P(g, colX + 3, sy + 1, colW - 8, 1, '#2f425e');
        P(g, colX + Math.floor(colW / 2), sy + 2, 1, 9, '#152036');
      }
      var runePulse = (Math.floor(t * 2 + seed) % 2) === 0;
      var runeCol = runePulse ? '#5db6cf' : '#2e7591';
      var rxc = colX + Math.floor(colW / 2);
      var rys = [44, 60, 76];
      for (var ri = 0; ri < rys.length; ri++) {
        var ry = rys[ri];
        P(g, rxc, ry, 1, 1, runeCol);
        P(g, rxc - 1, ry + 1, 3, 1, runeCol);
        P(g, rxc, ry + 2, 1, ri === 1 ? 2 : 1, runeCol);
      }
      P(g, colX - 3, 19, colW + 6, 9, '#0b1120');
      P(g, colX - 2, 20, colW + 4, 7, '#30425e');
      P(g, colX - 2, 20, colW + 4, 1, '#587090');
      P(g, colX - 2, 26, colW + 4, 1, '#18243a');
      P(g, colX + 2, 22, colW - 4, 1, '#5a4a35');
      P(g, colX + Math.floor(colW / 2) - 1, 22, 3, 3, '#8a7440');
      P(g, colX + Math.floor(colW / 2), 22, 1, 1, '#b7a36a');
      P(g, colX - 4, 92, colW + 8, 11, '#0b1120');
      P(g, colX - 3, 93, colW + 6, 9, '#2b3b57');
      P(g, colX - 3, 93, colW + 6, 1, '#4e6484');
      P(g, colX - 2, 96, colW + 4, 1, '#18243a');
      P(g, colX - 3, 100, colW + 6, 2, '#111a2e');
    }
    column(22, 18, 0);
    column(216, 18, 1);

    /* wall torches */
    wallTorch(g, 62, 43, t, 0.2);
    wallTorch(g, 194, 43, t, 1.4);

    /* wall base ledge */
    P(g, 0, 92, W, 12, '#1d2840');
    P(g, 0, 92, W, 1, '#374b6b');
    P(g, 0, 93, W, 1, '#263652');
    P(g, 0, 102, W, 2, '#0a1020');
    for (var lx = 6; lx < W; lx += 26) {
      P(g, lx, 95, 14, 4, '#23324d');
      P(g, lx, 95, 14, 1, '#2f4261');
    }

    /* stone floor */
    P(g, 0, 104, W, 136, '#1a2338');
    var floorBases = ['#1a2338', '#1d2840', '#182136', '#1f2a43'];
    var fRows = [104, 113, 123, 135, 149, 166, 187, 212, 240];
    for (var fr = 0; fr < fRows.length - 1; fr++) {
      var fy0 = fRows[fr], fy1 = fRows[fr + 1], fh = fy1 - fy0;
      var tileW = 24 + fr * 7;
      var foff = Math.floor(hash(fr, 7, 37) * tileW);
      for (var fx = -foff; fx < W; fx += tileW) {
        var fseed = hash(fx, fr, 19);
        var fcol = floorBases[Math.floor(fseed * floorBases.length)];
        P(g, fx, fy0, tileW, fh, fcol);
        P(g, fx + 1, fy0 + 1, tileW - 2, 1, '#2d3d5b');
        P(g, fx, fy1 - 1, tileW, 1, '#101727');
        P(g, fx, fy0, 1, fh, '#0b1120');
        if (fseed > 0.62) {
          var cxx = fx + 5 + Math.floor(hash(fx, fr, 23) * Math.max(4, tileW - 12));
          P(g, cxx, fy0 + 4, 4, 1, '#101727');
          P(g, cxx + 3, fy0 + 5, 1, 2, '#101727');
        }
        if (fseed < 0.16 && fr > 2) P(g, fx + 4, fy0 + 5, 3, 1, '#254145');
      }
    }
    P(g, 0, 104, W, 1, '#0d1525');

    /* faint tide-circle runes in the floor */
    var ringPh = Math.floor(t * 1.3) & 1;
    for (var ra = 0; ra < Math.PI * 2; ra += 0.055) {
      var rxx = 128 + Math.round(Math.cos(ra) * 88);
      var ryy = 132 + Math.round(Math.sin(ra) * 22);
      P(g, rxx, ryy, 1, 1, (Math.floor(ra * 10) + ringPh) & 1 ? '#2e4b6b' : '#3f6487');
    }
    for (var rm = 0; rm < 8; rm++) {
      var rma = rm * Math.PI / 4 + Math.PI / 8;
      var rmx = 128 + Math.round(Math.cos(rma) * 82);
      var rmy = 132 + Math.round(Math.sin(rma) * 20);
      P(g, rmx - 1, rmy, 3, 1, '#3f6487');
      P(g, rmx, rmy - 1, 1, 3, '#3f6487');
      P(g, rmx, rmy, 1, 1, '#2e4b6b');
    }

    /* tide pool beneath the crystal */
    var pcx = 128, pcy = 101;
    ellipse(g, pcx, pcy + 1, 53, 14, '#080d19');
    ellipse(g, pcx, pcy, 51, 13, '#2e3d59');
    ellipse(g, pcx, pcy - 1, 49, 12, '#415778');
    ellipse(g, pcx, pcy, 46, 10, '#0a182b');
    ellipse(g, pcx, pcy + 1, 44, 9, '#113a5d');
    ellipse(g, pcx, pcy + 2, 40, 7, '#16496c');
    ellipse(g, pcx, pcy - 1, 36, 4, '#1d5b7c');
    var rimCol = pulse > 0.5 ? '#5fb6cc' : '#2f7f9d';
    P(g, pcx - 48, pcy - 2, 3, 1, rimCol);
    P(g, pcx + 46, pcy - 2, 3, 1, rimCol);
    P(g, pcx - 29, pcy + 12, 2, 1, rimCol);
    P(g, pcx + 28, pcy + 12, 2, 1, rimCol);
    for (var rk = 0; rk < 6; rk++) {
      var rky = pcy - 5 + rk * 2;
      var rkx = pcx + Math.round(Math.sin(t * 2.2 + rk * 0.9) * (2 + rk * 0.25));
      var rkw = 8 - Math.abs(rk - 2) * 2;
      P(g, rkx - Math.floor(rkw / 2), rky, Math.max(1, rkw), 1, rk % 2 ? '#3f8ea8' : '#7fe0e8');
    }
    for (var ri2 = 0; ri2 < 12; ri2++) {
      var ryo = [-5, -3, -1, 1, 3][ri2 % 5];
      var maxX = Math.floor(40 * Math.sqrt(Math.max(0, 1 - (ryo * ryo) / 64))) - 5;
      var rph = wrap(t * (0.2 + (ri2 % 3) * 0.07) + ri2 * 0.181, 1);
      var rx3 = Math.round(((ri2 % 2 === 0) ? rph : 1 - rph) * maxX * 2 - maxX);
      var rlen = 3 + (ri2 % 3);
      if (Math.abs(rx3) + rlen <= maxX) {
        P(g, pcx + rx3, pcy + ryo, rlen, 1, ri2 % 3 === 0 ? '#a6e6f5' : '#3f8ea8');
      }
    }

    /* drifting dust and cool embers */
    motes(g, t, ['#3f7f9a', '#5ca8bd', '#d99a4a'], 12, 31, 12, 138, 0.8);
  }

  /* ================================================================== *
   *  Public API
   * ================================================================== */
  function draw(ctx, map, t) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    var key = String(map == null ? '' : map).toLowerCase();
    var time = num(t, 0);
    /* Always cover the full picture first so no stale frame survives. */
    P(ctx, 0, 0, W, H, '#0c1830');
    if (key === 'wild') drawWild(ctx, time);
    else if (key === 'f1') drawF1(ctx, time);
    else if (key === 'f2') drawF2(ctx, time);
    else if (key === 'f3') drawF3(ctx, time);
    else if (key === 'f4') drawF4(ctx, time);
    else if (key === 'f5') drawF5(ctx, time);
    else drawVillage(ctx, time);
  }

  root.BattleScene = { draw: draw };
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
