/* Tower of Tides — PartyFX
   Classic script. Exposes window.PartyFX (CommonJS: module.exports = { PartyFX }).

   PartyFX.draw(ctx, id, x, y, state, elapsed)
                                    hero fall / down / revive / idle, feet at x,y

   Pacing and cutscenes are provided by field/pacing.js and field/cutscenes.js.
   Artwork is procedural pixel art or native shared art (Sanctuary.actor).
   Nothing here keeps animation state between frames and every entry point
   restores the destination canvas state. */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;

  /* ------------------------------------------------------------------ *
   *  Small numeric / pixel helpers
   * ------------------------------------------------------------------ */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function num(v, def) {
    if (v === null || v === undefined || v === '') return def;
    var n = Number(v);
    return isFinite(n) ? n : def;
  }
  function own(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }
  function mod(a, n) { return ((a % n) + n) % n; }
  function smooth(p) { p = clamp(p, 0, 1); return p * p * (3 - 2 * p); }
  function easeIn(p) { p = clamp(p, 0, 1); return p * p; }
  function easeOut(p) { p = clamp(p, 0, 1); return 1 - (1 - p) * (1 - p); }
  function easeInOut(p) {
    p = clamp(p, 0, 1);
    return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
  }
  function hash2(x, y, s) {
    var n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^
      Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  function rect(g, x, y, w, h, c) {
    if (!g || typeof g.fillRect !== 'function') return;
    x = Math.round(x); y = Math.round(y);
    w = Math.round(w); h = Math.round(h);
    if (w <= 0 || h <= 0) return;
    g.fillStyle = c;
    g.fillRect(x, y, w, h);
  }
  function px(g, x, y, c) {
    if (!g || typeof g.fillRect !== 'function') return;
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  /* dithered ellipse glow; crisp pixels, no canvas alpha tricks */
  function groundGlow(g, cx, cy, time, strength, rx, ry, palette) {
    strength = clamp(num(strength, 0), 0, 1);
    if (strength <= 0.01 || rx <= 0 || ry <= 0) return;
    var pal = palette || ['#7a4a1c', '#b97a24', '#ffb13b', '#ffd35a', '#fff2b0'];
    var frame = Math.floor(num(time, 0) * 7);
    for (var dy = -Math.round(ry); dy <= Math.round(ry); dy++) {
      for (var dx = -Math.round(rx); dx <= Math.round(rx); dx++) {
        var q = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        if (q > 1) continue;
        var d = Math.sqrt(q);
        if (((dx + dy + frame) & 1) && d > 0.38) continue;
        if (strength < 0.98 && hash2(dx, dy, frame + 9) > strength) continue;
        var ci = d < 0.28 ? 3 : (d < 0.55 ? 2 : (d < 0.82 ? 1 : 0));
        px(g, cx + dx, cy + dy, pal[Math.min(pal.length - 1, ci)]);
      }
    }
  }

  /* vertical golden light column, drawn as crisp layered pixel spans */
  function lightColumn(g, cx, top, bottom, time, strength, palette) {
    strength = clamp(num(strength, 0), 0, 1);
    if (strength <= 0.008) return;
    top = Math.round(top); bottom = Math.round(bottom);
    if (bottom <= top) return;
    cx = Math.round(cx);
    var pal = palette || ['#3a2410', '#8a5a20', '#ffb13b', '#ffd35a', '#ffe884', '#fff8d0'];
    var maxHalf = 16;
    var tick = Math.floor(num(time, 0) * 12);
    for (var y = top; y <= bottom; y++) {
      var v = (y - top) / Math.max(1, bottom - top);
      var taper = 0.62 + 0.38 * v;
      var wob = Math.round(Math.sin(y * 0.17 + time * 5.1) * 1.4 * strength);
      var half = Math.max(1, Math.round(maxHalf * strength * taper));
      var x0 = cx + wob - half;
      var w = half * 2;
      rect(g, x0, y, w, 1, pal[1]);
      if (half >= 3) {
        var h2 = Math.max(1, Math.round(half * 0.78));
        rect(g, cx + wob - h2, y, h2 * 2, 1, pal[2]);
      }
      if (half >= 2 && strength > 0.18) {
        var h3 = Math.max(1, Math.round(half * 0.56));
        rect(g, cx + wob - h3, y, h3 * 2, 1, pal[3]);
      }
      if (strength > 0.34) {
        var h4 = Math.max(1, Math.round(half * 0.34));
        rect(g, cx + wob - h4, y, h4 * 2, 1, pal[4]);
      }
      if (strength > 0.58) {
        var h5 = Math.max(1, Math.round(half * 0.16));
        rect(g, cx + wob - h5, y, h5 * 2, 1, pal[5]);
      }
      /* broken outer dither pixels so the shaft feels like light, not a bar */
      if (half >= 4) {
        if (((y + tick) % 3) !== 0) {
          px(g, x0, y, pal[2]);
          px(g, x0 + w - 1, y, pal[2]);
        }
        if (((y + tick * 2) % 5) < 2) {
          px(g, x0 - 1, y, pal[1]);
          px(g, x0 + w, y, pal[1]);
        }
      }
      if (((y + tick * 3) % 13) === 0) px(g, cx + wob, y, '#ffffff');
    }
  }

  var GOLD_MOTES = ['#fff8d0', '#ffe884', '#ffd35a', '#ffb13b', '#fff2b0'];

  function drawMotes(g, cx, baseY, time, opts) {
    opts = opts || {};
    var strength = clamp(opts.intensity === undefined ? 1 : num(opts.intensity, 1), 0, 1);
    if (strength <= 0.01) return;
    var count = opts.count || 12;
    var height = opts.height || 42;
    var spread = opts.spread || 18;
    var lift = opts.lift || 0;
    var speed = opts.speed || 0.38;
    var seed = opts.seed || 97;
    var pal = opts.palette || GOLD_MOTES;
    var t = num(time, 0);
    cx = Math.round(cx); baseY = Math.round(baseY);
    for (var i = 0; i < count; i++) {
      var h1 = hash2(i, 3, seed);
      var h2 = hash2(i, 7, seed);
      var h3 = hash2(i, 11, seed);
      var h4 = hash2(i, 17, seed);
      if (h4 > strength * 0.96 + 0.04) continue;
      var phase = mod(h2 + t * speed * (0.55 + h1 * 0.85), 1);
      if (phase < 0.06 || phase > 0.94) continue;
      var twinkle = Math.sin(t * (3.2 + h1 * 3.8) + i * 2.13);
      if (twinkle < -0.72) continue;
      var x = cx + (h1 * 2 - 1) * spread * (0.45 + 0.55 * phase) +
        Math.sin(t * (1.05 + h2 * 1.4) + i * 1.71) * (2 + h3 * 4);
      var y = baseY - lift - phase * height;
      x = Math.round(x); y = Math.round(y);
      var c = pal[i % pal.length];
      px(g, x, y, c);
      if (h3 > 0.72 && twinkle > 0.1) {
        px(g, x - 1, y, pal[(i + 1) % pal.length]);
        px(g, x + 1, y, pal[(i + 1) % pal.length]);
        px(g, x, y - 1, pal[(i + 2) % pal.length]);
        px(g, x, y + 1, pal[(i + 2) % pal.length]);
        if (h1 > 0.62) px(g, x, y, '#ffffff');
      } else if (h3 > 0.46 && phase > 0.28 && phase < 0.72) {
        rect(g, x, y, 2, 1, c);
      }
    }
  }

  function sparkle(g, x, y, size, color, hot) {
    x = Math.round(x); y = Math.round(y);
    if (size <= 0) return;
    rect(g, x - size, y, size * 2 + 1, 1, color);
    rect(g, x, y - size, 1, size * 2 + 1, color);
    if (size >= 2) {
      px(g, x - 1, y - 1, color);
      px(g, x + 1, y - 1, color);
      px(g, x - 1, y + 1, color);
      px(g, x + 1, y + 1, color);
    }
    if (hot) px(g, x, y, hot);
  }

  /* ------------------------------------------------------------------ *
   *  PartyFX — hero fall, persistent down and revive
   * ------------------------------------------------------------------ */
  var HEROES = { aldric: 1, mira: 1, orin: 1, rowan: 1 };
  var HERO_COL = {
    aldric: { body: '#d8343e', trim: '#eef4f7', head: '#f6cc9e', hair: '#7a4526' },
    mira: { body: '#3fae62', trim: '#f6efd7', head: '#f2c59a', hair: '#3a2418' },
    orin: { body: '#8f58e3', trim: '#ffd05a', head: '#f0c49a', hair: '#e8e2f0' },
    rowan: { body: '#3f8f56', trim: '#b85a32', head: '#f2c59a', hair: '#f1dfb2' }
  };

  function normalizeHero(id) {
    var s = id === null || id === undefined ? '' : String(id).trim().toLowerCase();
    if (own(HEROES, s)) return s;
    return s || 'aldric';
  }

  var FALL_DURATION = 1.2;
  var REVIVE_DURATION = 2.0;

  function makeCanvas(w, h) {
    try {
      if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        return c;
      }
    } catch (e) { /* ignore */ }
    try {
      if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
      if (root && typeof root.OffscreenCanvas === 'function') return new root.OffscreenCanvas(w, h);
    } catch (e2) { /* ignore */ }
    return null;
  }

  var scratch = {};
  function getScratch(name, w, h) {
    var s = scratch[name];
    if (!s) {
      var cv = makeCanvas(w, h);
      s = { canvas: cv, ctx: null };
      if (cv && typeof cv.getContext === 'function') {
        try { s.ctx = cv.getContext('2d'); } catch (e) { s.ctx = null; }
      }
      scratch[name] = s;
    }
    if (s.canvas) {
      if (s.canvas.width !== w) s.canvas.width = w;
      if (s.canvas.height !== h) s.canvas.height = h;
    }
    return s;
  }

  function sanctuaryActor(g, id, x, y, pose) {
    var S = root && root.Sanctuary;
    if (S && typeof S.actor === 'function') {
      try { S.actor(g, id, x, y, pose); return true; } catch (e) { /* fall through */ }
    }
    return false;
  }

  function fallbackHero(g, id, x, y, pose) {
    if (!g || typeof g.fillRect !== 'function') return;
    var col = HERO_COL[id] || HERO_COL.aldric;
    x = Math.round(x); y = Math.round(y);
    if (pose === 'down') {
      rect(g, x - 12, y - 6, 24, 5, '#161a2c');
      rect(g, x - 10, y - 5, 19, 3, col.body);
      rect(g, x - 15, y - 9, 7, 7, '#161a2c');
      rect(g, x - 14, y - 8, 5, 4, col.head);
      rect(g, x - 14, y - 9, 6, 3, col.hair);
      return;
    }
    if (pose === 'hit') {
      rect(g, x - 7, y - 27, 14, 27, '#4a3c38');
      rect(g, x - 5, y - 25, 10, 22, '#fff0c0');
      rect(g, x - 5, y - 27, 10, 6, '#fff2d2');
      rect(g, x - 7, y - 20, 14, 2, col.body);
      return;
    }
    rect(g, x - 7, y - 28, 14, 28, '#161a2c');
    rect(g, x - 5, y - 26, 10, 22, col.body);
    rect(g, x - 4, y - 21, 8, 2, col.trim);
    rect(g, x - 4, y - 27, 8, 6, col.head);
    rect(g, x - 4, y - 28, 8, 3, col.hair);
    rect(g, x - 5, y - 4, 4, 4, '#2f1d20');
    rect(g, x + 1, y - 4, 4, 4, '#2f1d20');
  }

  function drawHeroDirect(g, id, x, y, pose) {
    if (!g) return;
    if (!sanctuaryActor(g, id, x, y, pose)) fallbackHero(g, id, x, y, pose);
  }

  /* Scratch sprite canvases are kept transparent; rotation is done on the
     native pixel canvas and blitted with nearest-neighbour sampling. */
  var SCR_W = 96, SCR_H = 96, SCR_PX = 48, SCR_PY = 72;

  function paintScratch(slot, id, pose) {
    if (!slot || !slot.canvas || !slot.ctx) return false;
    var c = slot.ctx;
    try {
      if (typeof c.save === 'function') c.save();
      if (typeof c.setTransform === 'function') c.setTransform(1, 0, 0, 1, 0, 0);
      else if (typeof c.resetTransform === 'function') c.resetTransform();
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
      if (typeof c.clearRect === 'function') c.clearRect(0, 0, SCR_W, SCR_H);
      c.imageSmoothingEnabled = false;
      if (!sanctuaryActor(c, id, SCR_PX, SCR_PY, pose)) fallbackHero(c, id, SCR_PX, SCR_PY, pose);
      if (typeof c.restore === 'function') c.restore();
      return true;
    } catch (e) {
      try { if (typeof c.restore === 'function') c.restore(); } catch (e2) { /* ignore */ }
      return false;
    }
  }

  function paintTintScratch(slot, id, pose, color) {
    if (!paintScratch(slot, id, pose)) return false;
    var c = slot.ctx;
    try {
      if (typeof c.save === 'function') c.save();
      if (typeof c.setTransform === 'function') c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-in';
      c.fillStyle = color;
      c.fillRect(0, 0, SCR_W, SCR_H);
      if (typeof c.restore === 'function') c.restore();
      return true;
    } catch (e) {
      try { if (typeof c.restore === 'function') c.restore(); } catch (e2) { /* ignore */ }
      return false;
    }
  }

  /* Draw a hero pose at feet (x,y), optionally rotated around the feet.
     opts: { angle, dx, dy, alpha, glow, glowColor, flash, flashColor } */
  function drawHeroPose(ctx, id, x, y, pose, opts) {
    opts = opts || {};
    x = num(x, 0); y = num(y, 0);
    var dx = num(opts.dx, 0), dy = num(opts.dy, 0);
    var angle = num(opts.angle, 0);
    var alpha = clamp(num(opts.alpha, 1), 0, 1);
    var glow = clamp(num(opts.glow, 0), 0, 1);
    var flash = clamp(num(opts.flash, 0), 0, 1);
    var baseAlpha = Number(ctx && ctx.globalAlpha);
    if (!isFinite(baseAlpha)) baseAlpha = 1;
    var tx = Math.round(x + dx);
    var ty = Math.round(y + dy);

    if (Math.abs(angle) < 0.0005 && glow <= 0.001 && flash <= 0.001) {
      try {
        if (typeof ctx.save === 'function') ctx.save();
        ctx.globalAlpha = clamp(baseAlpha * alpha, 0, 1);
        drawHeroDirect(ctx, id, tx, ty, pose);
        if (typeof ctx.restore === 'function') ctx.restore();
      } catch (e) { try { if (ctx.restore) ctx.restore(); } catch (e2) { /* ignore */ } }
      return;
    }

    var main = getScratch('partyMain', SCR_W, SCR_H);
    if (!main.canvas || !main.ctx || typeof ctx.drawImage !== 'function' ||
        !paintScratch(main, id, pose)) {
      /* transform fallback for environments without a scratch canvas */
      try {
        if (typeof ctx.save === 'function') ctx.save();
        ctx.globalAlpha = clamp(baseAlpha * alpha, 0, 1);
        if (typeof ctx.translate === 'function') ctx.translate(tx, ty);
        if (typeof ctx.rotate === 'function' && Math.abs(angle) > 0.0005) ctx.rotate(angle);
        if (Math.abs(angle) > 0.0005) drawHeroDirect(ctx, id, 0, 0, pose);
        else drawHeroDirect(ctx, id, tx, ty, pose);
        if (typeof ctx.restore === 'function') ctx.restore();
      } catch (e) { try { if (ctx.restore) ctx.restore(); } catch (e2) { /* ignore */ } }
      return;
    }

    var tint = null;
    var flashTint = null;
    if (glow > 0.001) {
      tint = getScratch('partyTint', SCR_W, SCR_H);
      if (!paintTintScratch(tint, id, pose, opts.glowColor || '#ffd35a')) tint = null;
    }
    if (flash > 0.001) {
      flashTint = getScratch('partyFlash', SCR_W, SCR_H);
      if (!paintTintScratch(flashTint, id, pose, opts.flashColor || '#ffffff')) flashTint = null;
    }

    try {
      if (typeof ctx.save === 'function') ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (typeof ctx.translate === 'function') ctx.translate(tx, ty);
      if (typeof ctx.rotate === 'function' && Math.abs(angle) > 0.0005) ctx.rotate(angle);

      if (tint && glow > 0.001) {
        ctx.globalAlpha = clamp(baseAlpha * glow * 0.55, 0, 1);
        var offs = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1]];
        for (var oi = 0; oi < offs.length; oi++) {
          ctx.drawImage(tint.canvas, -SCR_PX + offs[oi][0], -SCR_PY + offs[oi][1]);
        }
      }
      ctx.globalAlpha = clamp(baseAlpha * alpha, 0, 1);
      ctx.drawImage(main.canvas, -SCR_PX, -SCR_PY);
      if (flashTint && flash > 0.001) {
        ctx.globalAlpha = clamp(baseAlpha * flash, 0, 1);
        ctx.drawImage(flashTint.canvas, -SCR_PX, -SCR_PY);
      }
      if (typeof ctx.restore === 'function') ctx.restore();
    } catch (e3) {
      try { if (typeof ctx.restore === 'function') ctx.restore(); } catch (e4) { /* ignore */ }
    }
  }

  function impactBurst(g, cx, cy, radius, t, colors) {
    if (radius <= 0.5) return;
    var cols = colors || ['#ffffff', '#fff8d0', '#ffd35a'];
    var spokes = 7;
    for (var i = 0; i < spokes; i++) {
      var a = (i / spokes) * TAU + 0.35;
      var r0 = radius * 0.28;
      var r1 = radius * (0.72 + hash2(i, 4, 31) * 0.35);
      var steps = Math.max(2, Math.round(r1 - r0));
      for (var s = 0; s <= steps; s++) {
        var r = r0 + (r1 - r0) * (s / steps);
        px(g, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.82,
          cols[(s + i) % cols.length]);
      }
      px(g, cx + Math.cos(a) * r1, cy + Math.sin(a) * r1 * 0.82, cols[0]);
    }
    var rr = Math.round(radius * 0.26);
    if (rr >= 1) {
      rect(g, cx - rr, cy, rr * 2 + 1, 1, '#ffffff');
      rect(g, cx, cy - rr, 1, rr * 2 + 1, '#ffffff');
    }
  }

  function drawDownState(ctx, id, x, y, elapsed) {
    var bx = Math.round(num(x, 0));
    var by = Math.round(num(y, 0));
    var t = Math.max(0, num(elapsed, 0));
    drawHeroDirect(ctx, id, bx, by, 'down');
    /* faint persistent golden promise around a fallen ally */
    groundGlow(ctx, bx, by, t * 0.45, 0.5, 18, 4,
      ['#3a2410', '#6a4218', '#b97a24', '#ffd35a', '#fff2b0']);
    drawMotes(ctx, bx, by - 4, t, {
      count: 6, spread: 16, height: 22, speed: 0.2,
      intensity: 0.55, seed: 709, palette: GOLD_MOTES
    });
  }

  function drawFallState(ctx, id, x, y, elapsed) {
    var t = Math.max(0, num(elapsed, 0));
    var bx = Math.round(num(x, 0));
    var by = Math.round(num(y, 0));
    if (t <= 0) {
      drawHeroDirect(ctx, id, bx, by, 'idle');
      return;
    }
    if (t >= FALL_DURATION) {
      drawDownState(ctx, id, bx, by, t);
      return;
    }

    var tipStart = 0.72, tipEnd = 1.05, blendStart = 0.96;

    if (t < 0.14) {
      var p1 = t / 0.14;
      var dx1 = Math.round(3 * easeOut(p1));
      var ang1 = -0.10 * easeOut(p1);
      drawHeroPose(ctx, id, bx, by, 'hit', {
        angle: ang1, dx: dx1, dy: -Math.round(p1),
        flash: 0.85 * (1 - p1 * 0.55)
      });
      impactBurst(ctx, bx - 5, by - 17, 13 * (1 - p1 * 0.34), t);
    } else if (t < 0.44) {
      var p2 = (t - 0.14) / 0.30;
      var decay = 1 - p2;
      var dx2 = Math.round(3.4 * decay + Math.sin(t * 53) * 1.7 * decay);
      var ang2 = -0.10 * decay + Math.sin(t * 29) * 0.055 * decay;
      drawHeroPose(ctx, id, bx, by, 'hit', {
        angle: ang2, dx: dx2,
        flash: 0.35 * decay * decay
      });
      if (p2 < 0.7) impactBurst(ctx, bx - 5, by - 17, 8 * decay, t, ['#fff8d0', '#ffd35a']);
      /* little scuffed pebbles at the feet */
      if (p2 > 0.24) {
        px(ctx, bx + 7 + Math.round(p2 * 5), by - 1, '#d8c8a0');
        px(ctx, bx - 8 - Math.round(p2 * 4), by - 2, '#b8a888');
      }
    } else if (t < tipStart) {
      var p3 = (t - 0.44) / (tipStart - 0.44);
      var wob = Math.sin(p3 * Math.PI * 3) * (1 - p3 * 0.42);
      var ang3 = wob * 0.095;
      var dx3 = Math.round(Math.sin(p3 * Math.PI * 4) * 1.3 * (1 - p3));
      drawHeroPose(ctx, id, bx, by, 'idle', { angle: ang3, dx: dx3 });
      /* dizzy stagger ticks beside the head */
      if (p3 > 0.15 && p3 < 0.88) {
        var side = Math.sin(p3 * Math.PI * 5) > 0 ? 1 : -1;
        px(ctx, bx + side * (13 + Math.round(p3 * 3)), by - 22, '#fff8d0');
        px(ctx, bx + side * (15 + Math.round(p3 * 3)), by - 25, '#ffd35a');
      }
    } else {
      var tipP = clamp((t - tipStart) / (tipEnd - tipStart), 0, 1);
      var tipE = easeIn(tipP);
      var ang4 = -0.07 - tipE * 1.24;
      var dx4 = Math.round(10 * tipE);
      var dy4 = -Math.round(8 * tipE);
      var blend = clamp((t - blendStart) / (FALL_DURATION - blendStart), 0, 1);
      if (blend < 1) {
        drawHeroPose(ctx, id, bx, by, 'idle', {
          angle: ang4, dx: dx4, dy: dy4, alpha: 1 - blend
        });
      }
      if (blend > 0) {
        var settleY = by - Math.round((1 - blend) * 2);
        drawHeroPose(ctx, id, bx, settleY, 'down', { alpha: blend });
      }
      /* ground dust on landing */
      if (t > tipEnd - 0.05) {
        var dust = clamp((t - (tipEnd - 0.05)) / 0.16, 0, 1);
        if (dust < 1) {
          for (var di = 0; di < 5; di++) {
            var dir = di < 3 ? -1 : 1;
            var dxx = bx + dir * (12 + Math.round(dust * (8 + di * 2)));
            var dyy = by - 1 - (di % 2);
            if (((di + Math.floor(t * 30)) & 1) === 0) px(ctx, dxx, dyy, '#e6d8b4');
          }
        }
      }
    }
  }

  function drawReviveState(ctx, id, x, y, elapsed) {
    var t = Math.max(0, num(elapsed, 0));
    var bx = Math.round(num(x, 0));
    var by = Math.round(num(y, 0));
    if (t <= 0) {
      drawDownState(ctx, id, bx, by, t);
      return;
    }
    if (t >= REVIVE_DURATION) {
      drawHeroDirect(ctx, id, bx, by, 'idle');
      return;
    }

    var beamIn = easeOut(clamp((t - 0.06) / 0.42, 0, 1));
    var beamOut = 1 - easeInOut(clamp((t - 1.35) / 0.55, 0, 1));
    var beam = beamIn * beamOut;
    var glowIn = smooth(clamp((t - 0.04) / 0.34, 0, 1));
    var glowOut = 1 - smooth(clamp((t - 1.58) / 0.38, 0, 1));
    var glow = glowIn * glowOut;
    var stand = clamp((t - 0.55) / 0.95, 0, 1);
    var standE = easeInOut(stand);
    var energy = Math.max(beam, glow * 0.78);

    /* ground halo and heavenly column sit behind the hero */
    groundGlow(ctx, bx, by, t, Math.max(0.2, energy), 30, 9,
      ['#3a2410', '#7a4a1c', '#c88828', '#ffd35a', '#fff2b0']);
    lightColumn(ctx, bx, 0, by + 2, t, beam);
    if (beam > 0.32) {
      /* inner core pulse just before the silhouette */
      rect(ctx, bx - 2, Math.max(0, by - 86), 4, 86, '#ffe884');
      rect(ctx, bx - 1, Math.max(0, by - 86), 2, 86, '#fff8d0');
    }

    if (stand <= 0.001) {
      drawHeroPose(ctx, id, bx, by, 'down', { glow: glow, glowColor: '#ffe884' });
    } else if (stand < 0.999) {
      var downAlpha = 1 - smooth(clamp(stand / 0.28, 0, 1));
      if (downAlpha > 0.01) {
        drawHeroPose(ctx, id, bx, by, 'down', {
          alpha: downAlpha, glow: glow, glowColor: '#ffe884'
        });
      }
      var ang = -1.32 * (1 - standE);
      var dx = Math.round(10 * (1 - standE));
      var dy = -Math.round(8 * (1 - standE));
      drawHeroPose(ctx, id, bx, by, 'idle', {
        angle: ang, dx: dx, dy: dy, glow: glow, glowColor: '#ffe884'
      });
    } else {
      drawHeroPose(ctx, id, bx, by, 'idle', {
        glow: glow, glowColor: '#ffe884'
      });
    }

    /* rising golden motes, sparkles and a soft assimilation flash */
    drawMotes(ctx, bx, by - 4, t, {
      count: 16, spread: 24, height: 66, speed: 0.62,
      intensity: clamp(beam * 0.92 + glow * 0.35, 0, 1),
      seed: 811, palette: GOLD_MOTES
    });
    var spCount = 4 + Math.round(energy * 5);
    for (var i = 0; i < spCount; i++) {
      var h = hash2(i, 5, 821);
      var ph = mod(t * (0.5 + h * 0.4) + h, 1);
      var sx = bx + Math.round((h * 2 - 1) * (12 + 8 * ph));
      var sy = by - 8 - Math.round(ph * 52);
      if (ph < 0.9 && Math.sin(t * (5 + i) + i) > -0.2) {
        sparkle(ctx, sx, sy, h > 0.7 ? 2 : 1, h > 0.5 ? '#fff8d0' : '#ffd35a', '#ffffff');
      }
    }
    var settleFlash = clamp((t - 1.34) / 0.2, 0, 1) * (1 - clamp((t - 1.54) / 0.22, 0, 1));
    if (settleFlash > 0.05) {
      drawHeroPose(ctx, id, bx, by, 'idle', {
        flash: settleFlash * 0.5, flashColor: '#fff8d0'
      });
    }
  }

  function partyDraw(ctx, id, x, y, state, elapsed) {
    if (!ctx || typeof ctx.fillRect !== 'function') return;
    var hx = num(x, 0);
    var hy = num(y, 0);
    var elapsedN = Math.max(0, num(elapsed, 0));
    var hero = normalizeHero(id);
    var st = state === null || state === undefined ? 'idle' : String(state).trim().toLowerCase();
    if (st !== 'fall' && st !== 'down' && st !== 'revive') st = 'idle';

    var saved = false;
    try {
      if (typeof ctx.save === 'function') { ctx.save(); saved = true; }
    } catch (e) { saved = false; }
    try {
      ctx.imageSmoothingEnabled = false;
      try { ctx.globalCompositeOperation = 'source-over'; } catch (e0) { /* ignore */ }
      if (st === 'fall') drawFallState(ctx, hero, hx, hy, elapsedN);
      else if (st === 'down') drawDownState(ctx, hero, hx, hy, elapsedN);
      else if (st === 'revive') drawReviveState(ctx, hero, hx, hy, elapsedN);
      else drawHeroDirect(ctx, hero, Math.round(hx), Math.round(hy), 'idle');
    } finally {
      if (saved) {
        try { ctx.restore(); } catch (e1) { /* ignore */ }
      }
    }
  }

  var PartyFX = {
    draw: partyDraw,
    fallDuration: FALL_DURATION,
    reviveDuration: REVIVE_DURATION,
    durations: { fall: FALL_DURATION, revive: REVIVE_DURATION },
    heroes: ['aldric', 'mira', 'orin', 'rowan']
  };

  root.PartyFX = PartyFX;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { PartyFX: PartyFX };
  }
})(typeof window !== 'undefined' ? window
  : (typeof globalThis !== 'undefined' ? globalThis : this));
