/* Tower of Tides — SceneFX
   Classic script. Exposes window.SceneFX.

   SceneFX.draw(ctx, from, to, kind, p, origin)
     Draws a full 256x240 retro scene transition from `from` to `to`.
     p: 0..1 (0 = from, 1 = to).
     kind: tile, mosaic, radial, blinds, checker, spiral, palette, iris, wipe.
     origin: optional { x, y } in pixels (radial / iris).

   All transitions are deterministic (no Math.random / Date), step cleanly,
   never use alpha cross-fades and produce exact `from` / `to` endpoints.
   The pixel buffer path writes straight to the destination canvas through
   putImageData, so dirty transforms, alpha and composite state cannot leak
   into the result. */
(function () {
  'use strict';

  var root = typeof window !== 'undefined'
    ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  var W = 256;
  var H = 240;
  var LEN = W * H * 4;
  var TILE = 8;
  var COLS = W / TILE;             /* 32 */
  var ROWS = H / TILE;             /* 30 */
  var CELLS = COLS * ROWS;         /* 960 */
  var STRIP_H = 16;                /* blinds slats: 15 rows */
  var STRIPS = H / STRIP_H;
  var PALETTE_STEPS = 6;

  var NAMES = ['tile', 'mosaic', 'radial', 'blinds', 'checker', 'spiral', 'palette', 'iris', 'wipe'];

  /* ------------------------------------------------------------------ *
   *  Deterministic helpers
   * ------------------------------------------------------------------ */
  function mulberry32(seed) {
    var a = seed | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clampP(p) {
    if (typeof p !== 'number') {
      p = p === null || p === undefined ? 0 : Number(p);
    }
    if (!isFinite(p)) return 0;
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    return p;
  }

  function num(v, fallback) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (v !== null && v !== undefined && v !== '') {
      var n = Number(v);
      if (isFinite(n)) return n;
    }
    return fallback;
  }

  function normalizeKind(kind) {
    var s = kind === null || kind === undefined ? '' : String(kind).toLowerCase();
    for (var i = 0; i < NAMES.length; i++) {
      if (NAMES[i] === s) return s;
    }
    return 'wipe';
  }

  function normalizeOrigin(origin) {
    var ox = origin && typeof origin === 'object' ? num(origin.x, W / 2) : W / 2;
    var oy = origin && typeof origin === 'object' ? num(origin.y, H / 2) : H / 2;
    if (ox < 0) ox = 0; else if (ox > W) ox = W;
    if (oy < 0) oy = 0; else if (oy > H) oy = H;
    return { x: ox, y: oy };
  }

  /* ------------------------------------------------------------------ *
   *  Cached deterministic orders
   * ------------------------------------------------------------------ */
  var tileRank = null;
  var spiralRank = null;
  var checkerRank = null;
  var checkerCount = null;

  function buildSpiral(cols, rows) {
    var out = [];
    var top = 0, bottom = rows - 1, left = 0, right = cols - 1;
    while (top <= bottom && left <= right) {
      var x, y;
      for (x = left; x <= right; x++) out.push(top * cols + x);
      top++;
      for (y = top; y <= bottom; y++) out.push(y * cols + right);
      right--;
      if (top <= bottom) {
        for (x = right; x >= left; x--) out.push(bottom * cols + x);
        bottom--;
      }
      if (left <= right) {
        for (y = bottom; y >= top; y--) out.push(y * cols + left);
        left++;
      }
    }
    return out;
  }

  function ensureOrders() {
    if (tileRank) return;

    var rnd = mulberry32(0x51A7E5);
    var order = [];
    var i, r;
    for (i = 0; i < CELLS; i++) order.push(i);
    for (i = CELLS - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }
    tileRank = new Int32Array(CELLS);
    for (r = 0; r < CELLS; r++) tileRank[order[r]] = r;

    var spiral = buildSpiral(COLS, ROWS);
    spiralRank = new Int32Array(CELLS);
    for (r = 0; r < spiral.length; r++) spiralRank[spiral[r]] = r;

    var even = [];
    var odd = [];
    for (var cy = 0; cy < ROWS; cy++) {
      for (var cx = 0; cx < COLS; cx++) {
        var idx = cy * COLS + cx;
        if (((cx + cy) & 1) === 0) even.push(idx);
        else odd.push(idx);
      }
    }
    checkerRank = new Int32Array(CELLS);
    for (r = 0; r < even.length; r++) checkerRank[even[r]] = r;
    for (r = 0; r < odd.length; r++) checkerRank[odd[r]] = r;
    checkerCount = [even.length, odd.length];
  }

  /* ------------------------------------------------------------------ *
   *  Pixel sources
   * ------------------------------------------------------------------ */
  var blackPixels = null;
  function getBlackPixels() {
    if (!blackPixels) {
      blackPixels = new Uint8ClampedArray(LEN);
      for (var i = 3; i < LEN; i += 4) blackPixels[i] = 255;
    }
    return blackPixels;
  }

  function resample(img, sw, sh) {
    var out = new Uint8ClampedArray(LEN);
    var sd = img.data;
    for (var y = 0; y < H; y++) {
      var sy = Math.floor(y * sh / H);
      if (sy < 0) sy = 0; else if (sy >= sh) sy = sh - 1;
      for (var x = 0; x < W; x++) {
        var sx = Math.floor(x * sw / W);
        if (sx < 0) sx = 0; else if (sx >= sw) sx = sw - 1;
        var si = (sy * sw + sx) * 4;
        var di = (y * W + x) * 4;
        out[di] = sd[si];
        out[di + 1] = sd[si + 1];
        out[di + 2] = sd[si + 2];
        out[di + 3] = sd[si + 3];
      }
    }
    return out;
  }

  function readPixels(src) {
    if (!src) return null;
    try {
      /* ImageData (or ImageData-like object) at native size. */
      if (src.data && typeof src.data.length === 'number' &&
          src.width === W && src.height === H && src.data.length === LEN) {
        return src.data;
      }
      var ctx = typeof src.getContext === 'function' ? src.getContext('2d') : null;
      if (!ctx || typeof ctx.getImageData !== 'function') return null;
      var sw = Math.round(num(src.width, ctx.canvas && ctx.canvas.width ? ctx.canvas.width : W));
      var sh = Math.round(num(src.height, ctx.canvas && ctx.canvas.height ? ctx.canvas.height : H));
      if (!sw || sw < 1 || !sh || sh < 1) return null;
      var img = ctx.getImageData(0, 0, sw, sh);
      if (!img || !img.data) return null;
      if (sw === W && sh === H && img.data.length === LEN) return img.data;
      return resample(img, sw, sh);
    } catch (err) {
      return null;
    }
  }

  /* ------------------------------------------------------------------ *
   *  Palette lookup cache (stepped posterised darken / lighten)
   * ------------------------------------------------------------------ */
  var paletteLuts = null;
  function getPaletteLuts() {
    if (paletteLuts) return paletteLuts;
    paletteLuts = [];
    for (var k = 0; k <= PALETTE_STEPS; k++) {
      var lut = new Uint8Array(256);
      var scale = k / PALETTE_STEPS;
      for (var v = 0; v < 256; v++) {
        var q = Math.round(v / 51) * 51;
        if (q > 255) q = 255;
        lut[v] = Math.round(q * scale);
      }
      paletteLuts.push(lut);
    }
    return paletteLuts;
  }

  /* ------------------------------------------------------------------ *
   *  Radial tile modes: 0 = black, 1 = from, 2 = to
   * ------------------------------------------------------------------ */
  function radialModes(p, origin) {
    var modes = new Uint8Array(CELLS);
    var ox = origin.x;
    var oy = origin.y;

    /* Tile centres are (tx*TILE+4, ty*TILE+4). */
    var maxDx = Math.max(Math.abs(4 - ox), Math.abs((COLS - 1) * TILE + 4 - ox));
    var maxDy = Math.max(Math.abs(4 - oy), Math.abs((ROWS - 1) * TILE + 4 - oy));
    var maxD = Math.sqrt(maxDx * maxDx + maxDy * maxDy) + TILE;
    var closing = p < 0.5;
    var local = closing ? p * 2 : (p - 0.5) * 2;
    var limit = local * maxD;
    var limit2 = limit * limit;

    var idx = 0;
    for (var ty = 0; ty < ROWS; ty++) {
      var cy = ty * TILE + 4;
      var dy = cy - oy;
      for (var tx = 0; tx < COLS; tx++) {
        var cx = tx * TILE + 4;
        var dx = cx - ox;
        var inside = dx * dx + dy * dy <= limit2;
        if (closing) modes[idx] = inside ? 0 : 1;
        else modes[idx] = inside ? 2 : 0;
        idx++;
      }
    }
    return modes;
  }

  /* ------------------------------------------------------------------ *
   *  Core pixel renderer
   * ------------------------------------------------------------------ */
  function render(kind, p, origin, F, T, O) {
    var i, x, y;

    if (p <= 0) {
      O.set(F);
      return;
    }
    if (p >= 1) {
      O.set(T);
      return;
    }

    if (kind === 'tile') {
      ensureOrders();
      var tileCut = p * CELLS;
      for (y = 0; y < H; y++) {
        var ty = (y / TILE) | 0;
        var rowCell = ty * COLS;
        for (x = 0; x < W; x++) {
          var cell = rowCell + ((x / TILE) | 0);
          var src = tileCut > tileRank[cell] ? T : F;
          i = (y * W + x) * 4;
          O[i] = src[i];
          O[i + 1] = src[i + 1];
          O[i + 2] = src[i + 2];
          O[i + 3] = src[i + 3];
        }
      }
      return;
    }

    if (kind === 'spiral') {
      ensureOrders();
      var spiralCut = p * CELLS;
      for (y = 0; y < H; y++) {
        var sRowCell = ((y / TILE) | 0) * COLS;
        for (x = 0; x < W; x++) {
          var sCell = sRowCell + ((x / TILE) | 0);
          var sSrc = spiralCut > spiralRank[sCell] ? T : F;
          i = (y * W + x) * 4;
          O[i] = sSrc[i];
          O[i + 1] = sSrc[i + 1];
          O[i + 2] = sSrc[i + 2];
          O[i + 3] = sSrc[i + 3];
        }
      }
      return;
    }

    if (kind === 'checker') {
      ensureOrders();
      var first = p < 0.5;
      var local = first ? p * 2 : (p - 0.5) * 2;
      var cutoff = local * (first ? checkerCount[0] : checkerCount[1]);
      for (y = 0; y < H; y++) {
        var cty = (y / TILE) | 0;
        for (x = 0; x < W; x++) {
          var ctxTile = (x / TILE) | 0;
          var cCell = cty * COLS + ctxTile;
          var parity = (ctxTile + cty) & 1;
          var flipped;
          if (first) flipped = parity === 0 && checkerRank[cCell] < cutoff;
          else flipped = parity === 0 || checkerRank[cCell] < cutoff;
          var cSrc = flipped ? T : F;
          i = (y * W + x) * 4;
          O[i] = cSrc[i];
          O[i + 1] = cSrc[i + 1];
          O[i + 2] = cSrc[i + 2];
          O[i + 3] = cSrc[i + 3];
        }
      }
      return;
    }

    if (kind === 'radial') {
      var modes = radialModes(p, origin);
      for (y = 0; y < H; y++) {
        var rRowCell = ((y / TILE) | 0) * COLS;
        for (x = 0; x < W; x++) {
          var mode = modes[rRowCell + ((x / TILE) | 0)];
          i = (y * W + x) * 4;
          if (mode === 0) {
            O[i] = 0; O[i + 1] = 0; O[i + 2] = 0; O[i + 3] = 255;
          } else {
            var rSrc = mode === 1 ? F : T;
            O[i] = rSrc[i];
            O[i + 1] = rSrc[i + 1];
            O[i + 2] = rSrc[i + 2];
            O[i + 3] = rSrc[i + 3];
          }
        }
      }
      return;
    }

    if (kind === 'blinds') {
      var closing = p < 0.5;
      var bLocal = closing ? p * 2 : (p - 0.5) * 2;
      var extent = Math.ceil(bLocal * W);
      if (extent > W) extent = W;
      if (extent < 0) extent = 0;
      for (var s = 0; s < STRIPS; s++) {
        var y0 = s * STRIP_H;
        var y1 = y0 + STRIP_H;
        var fromLeft = (s & 1) === 0;
        var x0 = fromLeft ? 0 : W - extent;
        var x1 = fromLeft ? extent : W;
        for (y = y0; y < y1; y++) {
          for (x = 0; x < W; x++) {
            var inBar = x >= x0 && x < x1;
            i = (y * W + x) * 4;
            if (closing) {
              if (inBar) {
                O[i] = 0; O[i + 1] = 0; O[i + 2] = 0; O[i + 3] = 255;
              } else {
                O[i] = F[i];
                O[i + 1] = F[i + 1];
                O[i + 2] = F[i + 2];
                O[i + 3] = F[i + 3];
              }
            } else if (inBar) {
              O[i] = T[i];
              O[i + 1] = T[i + 1];
              O[i + 2] = T[i + 2];
              O[i + 3] = T[i + 3];
            } else {
              O[i] = 0; O[i + 1] = 0; O[i + 2] = 0; O[i + 3] = 255;
            }
          }
        }
      }
      return;
    }

    if (kind === 'mosaic') {
      var mFirst = p < 0.5;
      var mSrc = mFirst ? F : T;
      var mLevel = Math.round((mFirst ? p * 2 : (1 - p) * 2) * 5);
      if (mLevel < 0) mLevel = 0; else if (mLevel > 5) mLevel = 5;
      var block = 1 << mLevel;
      if (block === 1) {
        O.set(mSrc);
        return;
      }
      var halfBlock = block >> 1;
      for (var by = 0; by < H; by += block) {
        var sy = by + halfBlock;
        if (sy >= H) sy = H - 1;
        var bh = block;
        if (by + bh > H) bh = H - by;
        for (var bx = 0; bx < W; bx += block) {
          var sx = bx + halfBlock;
          if (sx >= W) sx = W - 1;
          var bw = block;
          if (bx + bw > W) bw = W - bx;
          var si = (sy * W + sx) * 4;
          var r = mSrc[si], g = mSrc[si + 1], b = mSrc[si + 2], a = mSrc[si + 3];
          for (var yy = 0; yy < bh; yy++) {
            var rowStart = ((by + yy) * W + bx) * 4;
            for (var xx = 0; xx < bw; xx++) {
              var di = rowStart + xx * 4;
              O[di] = r;
              O[di + 1] = g;
              O[di + 2] = b;
              O[di + 3] = a;
            }
          }
        }
      }
      return;
    }

    if (kind === 'palette') {
      var palClosing = p < 0.5;
      var pLocal = palClosing ? p * 2 : (p - 0.5) * 2;
      var step = Math.floor(pLocal * PALETTE_STEPS);
      if (step < 0) step = 0; else if (step > PALETTE_STEPS - 1) step = PALETTE_STEPS - 1;
      var k = palClosing ? PALETTE_STEPS - step : step;
      if (k === 0) {
        for (i = 0; i < LEN; i += 4) {
          O[i] = 0; O[i + 1] = 0; O[i + 2] = 0; O[i + 3] = 255;
        }
        return;
      }
      var luts = getPaletteLuts();
      var palLut = luts[k];
      var pSrc = palClosing ? F : T;
      for (i = 0; i < LEN; i += 4) {
        O[i] = palLut[pSrc[i]];
        O[i + 1] = palLut[pSrc[i + 1]];
        O[i + 2] = palLut[pSrc[i + 2]];
        O[i + 3] = pSrc[i + 3];
      }
      return;
    }

    if (kind === 'iris') {
      var ox = origin.x;
      var oy = origin.y;
      var c0 = Math.sqrt(ox * ox + oy * oy);
      var c1 = Math.sqrt((W - 1 - ox) * (W - 1 - ox) + oy * oy);
      var c2 = Math.sqrt(ox * ox + (H - 1 - oy) * (H - 1 - oy));
      var c3 = Math.sqrt((W - 1 - ox) * (W - 1 - ox) + (H - 1 - oy) * (H - 1 - oy));
      var maxR = Math.ceil(Math.max(c0, c1, c2, c3)) + 1;
      var irisClosing = p < 0.5;
      var irisR = Math.round(maxR * (irisClosing ? 1 - p * 2 : (p - 0.5) * 2));
      var irisSrc = irisClosing ? F : T;
      var rr = irisR * irisR;
      for (y = 0; y < H; y++) {
        var idy = y - oy;
        var idy2 = idy * idy;
        for (x = 0; x < W; x++) {
          var idx2 = x - ox;
          var insideCircle = irisR > 0 && idx2 * idx2 + idy2 <= rr;
          i = (y * W + x) * 4;
          if (insideCircle) {
            O[i] = irisSrc[i];
            O[i + 1] = irisSrc[i + 1];
            O[i + 2] = irisSrc[i + 2];
            O[i + 3] = irisSrc[i + 3];
          } else {
            O[i] = 0; O[i + 1] = 0; O[i + 2] = 0; O[i + 3] = 255;
          }
        }
      }
      return;
    }

    /* wipe: directional left-to-right hard vertical sweep */
    var cut = Math.floor(p * W);
    for (y = 0; y < H; y++) {
      for (x = 0; x < W; x++) {
        var wSrc = x < cut ? T : F;
        i = (y * W + x) * 4;
        O[i] = wSrc[i];
        O[i + 1] = wSrc[i + 1];
        O[i + 2] = wSrc[i + 2];
        O[i + 3] = wSrc[i + 3];
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  DrawImage fallback for contexts without pixel buffers
   * ------------------------------------------------------------------ */
  function fallbackDraw(ctx, from, to, kind, p, origin) {
    if (!ctx || typeof ctx.drawImage !== 'function') return;

    function blit(src, sx, sy, sw, sh, dx, dy, dw, dh) {
      if (!src) return;
      try {
        if (sx === undefined) ctx.drawImage(src, 0, 0, W, H, 0, 0, W, H);
        else ctx.drawImage(src, sx, sy, sw, sh, dx, dy, dw, dh);
      } catch (err) { /* ignore mock / unclearable source */ }
    }
    function black(x, y, w, h) {
      try {
        ctx.fillStyle = '#000000';
        ctx.fillRect(x, y, w, h);
      } catch (err) { /* ignore */ }
    }
    function drawTiles(src, flipFn) {
      for (var ty = 0; ty < ROWS; ty++) {
        for (var tx = 0; tx < COLS; tx++) {
          if (flipFn(tx, ty)) blit(src, tx * TILE, ty * TILE, TILE, TILE,
            tx * TILE, ty * TILE, TILE, TILE);
        }
      }
    }

    if (p <= 0) {
      if (from) blit(from); else black(0, 0, W, H);
      return;
    }
    if (p >= 1) {
      if (to) blit(to); else black(0, 0, W, H);
      return;
    }

    if (kind === 'tile') {
      ensureOrders();
      if (from) blit(from);
      var tileCut = p * CELLS;
      drawTiles(to, function (tx, ty) {
        return tileCut > tileRank[ty * COLS + tx];
      });
      return;
    }
    if (kind === 'spiral') {
      ensureOrders();
      if (from) blit(from);
      var spiralCut = p * CELLS;
      drawTiles(to, function (tx, ty) {
        return spiralCut > spiralRank[ty * COLS + tx];
      });
      return;
    }
    if (kind === 'checker') {
      ensureOrders();
      if (from) blit(from);
      var first = p < 0.5;
      var local = first ? p * 2 : (p - 0.5) * 2;
      var cutoff = local * (first ? checkerCount[0] : checkerCount[1]);
      drawTiles(to, function (tx, ty) {
        var cell = ty * COLS + tx;
        var parity = (tx + ty) & 1;
        if (first) return parity === 0 && checkerRank[cell] < cutoff;
        return parity === 0 || checkerRank[cell] < cutoff;
      });
      return;
    }
    if (kind === 'radial') {
      black(0, 0, W, H);
      var modes = radialModes(p, origin);
      for (var ty = 0; ty < ROWS; ty++) {
        for (var tx = 0; tx < COLS; tx++) {
          var mode = modes[ty * COLS + tx];
          if (mode === 1) blit(from, tx * TILE, ty * TILE, TILE, TILE,
            tx * TILE, ty * TILE, TILE, TILE);
          else if (mode === 2) blit(to, tx * TILE, ty * TILE, TILE, TILE,
            tx * TILE, ty * TILE, TILE, TILE);
        }
      }
      return;
    }
    if (kind === 'blinds') {
      black(0, 0, W, H);
      var closing = p < 0.5;
      var bLocal = closing ? p * 2 : (p - 0.5) * 2;
      var extent = Math.ceil(bLocal * W);
      if (extent > W) extent = W;
      var bSrc = closing ? from : to;
      for (var s = 0; s < STRIPS; s++) {
        var y0 = s * STRIP_H;
        var fromLeft = (s & 1) === 0;
        if (closing) {
          /* reveal the part of from not covered by the growing black bar */
          var restW = W - extent;
          if (restW > 0) {
            var sx = fromLeft ? extent : 0;
            blit(bSrc, sx, y0, restW, STRIP_H, sx, y0, restW, STRIP_H);
          }
        } else if (extent > 0) {
          var dx = fromLeft ? 0 : W - extent;
          blit(bSrc, dx, y0, extent, STRIP_H, dx, y0, extent, STRIP_H);
        }
      }
      return;
    }
    if (kind === 'mosaic') {
      if (p < 0.5) blit(from); else blit(to);
      return;
    }
    if (kind === 'palette') {
      black(0, 0, W, H);
      if (p < 0.5) {
        if (p < 0.25) blit(from);
      } else if (p > 0.75) {
        blit(to);
      }
      return;
    }
    if (kind === 'iris') {
      black(0, 0, W, H);
      var ox = origin.x;
      var oy = origin.y;
      var c0 = Math.sqrt(ox * ox + oy * oy);
      var c1 = Math.sqrt((W - 1 - ox) * (W - 1 - ox) + oy * oy);
      var c2 = Math.sqrt(ox * ox + (H - 1 - oy) * (H - 1 - oy));
      var c3 = Math.sqrt((W - 1 - ox) * (W - 1 - ox) + (H - 1 - oy) * (H - 1 - oy));
      var maxR = Math.ceil(Math.max(c0, c1, c2, c3)) + 1;
      var irisClosing = p < 0.5;
      var r = Math.round(maxR * (irisClosing ? 1 - p * 2 : (p - 0.5) * 2));
      var irisSrc = irisClosing ? from : to;
      if (r > 1 && irisSrc && typeof ctx.arc === 'function' &&
          typeof ctx.clip === 'function') {
        try {
          ctx.beginPath();
          ctx.arc(ox, oy, r, 0, Math.PI * 2);
          ctx.clip();
          blit(irisSrc);
        } catch (err) { /* ignore */ }
      }
      return;
    }
    /* wipe */
    if (from) blit(from);
    var cut = Math.floor(p * W);
    if (cut > 0) blit(to, 0, 0, cut, H, 0, 0, cut, H);
  }

  /* ------------------------------------------------------------------ *
   *  Canvas state reset
   * ------------------------------------------------------------------ */
  function withReset(ctx, fn) {
    var saved = false;
    if (typeof ctx.save === 'function') {
      try { ctx.save(); saved = true; } catch (err) { saved = false; }
    }
    try {
      if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
      else if (typeof ctx.resetTransform === 'function') ctx.resetTransform();
    } catch (err) { /* ignore */ }
    try { ctx.globalAlpha = 1; } catch (err) { /* ignore */ }
    try { ctx.globalCompositeOperation = 'source-over'; } catch (err) { /* ignore */ }
    try { ctx.filter = 'none'; } catch (err) { /* ignore */ }
    try { ctx.imageSmoothingEnabled = false; } catch (err) { /* ignore */ }
    try { ctx.shadowColor = 'transparent'; } catch (err) { /* ignore */ }
    try { ctx.shadowBlur = 0; } catch (err) { /* ignore */ }
    try { ctx.shadowOffsetX = 0; } catch (err) { /* ignore */ }
    try { ctx.shadowOffsetY = 0; } catch (err) { /* ignore */ }
    try { fn(); } finally {
      if (saved) {
        try { ctx.restore(); } catch (err) { /* ignore */ }
      }
    }
  }

  function makeOutput(ctx) {
    try {
      if (typeof ctx.createImageData === 'function') {
        var created = ctx.createImageData(W, H);
        if (created && created.data && created.data.length === LEN) return created;
      }
      if (typeof ctx.getImageData === 'function') {
        var read = ctx.getImageData(0, 0, W, H);
        if (read && read.data && read.data.length === LEN) return read;
      }
    } catch (err) { /* ignore */ }
    return null;
  }

  /* ------------------------------------------------------------------ *
   *  Public API
   * ------------------------------------------------------------------ */
  function draw(ctx, from, to, kind, p, origin) {
    if (!ctx) return;
    var prog = clampP(p);
    var k = normalizeKind(kind);
    var o = normalizeOrigin(origin);

    withReset(ctx, function () {
      var canWrite = typeof ctx.putImageData === 'function';
      var out = canWrite ? makeOutput(ctx) : null;
      if (!out) {
        fallbackDraw(ctx, from, to, k, prog, o);
        return;
      }
      var F = readPixels(from) || getBlackPixels();
      var T = readPixels(to) || getBlackPixels();
      render(k, prog, o, F, T, out.data);
      try {
        ctx.putImageData(out, 0, 0);
      } catch (err) {
        fallbackDraw(ctx, from, to, k, prog, o);
      }
    });
  }

  root.SceneFX = {
    names: NAMES.slice(),
    draw: draw
  };
})();
