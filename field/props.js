/* Tower of Tides — TownProps
   Classic script. Exposes window.TownProps.

   TownProps.prop(ctx, ev, x, y, t, lit)
     Paints an event with art "prop" and ev.prop in PROP_NAMES.
     x, y are the tile's top-left pixel coordinates. Returns true when
     handled, false otherwise so the caller can keep its original art.

   TownProps.npc(ctx, ev, x, y, t, lit)
     Paints an event with art "npc" and ev.style in NPC_STYLES, including
     optional ev.motion (wander / patrol / seated / working) and ev.facing.
     Returns true when handled, false otherwise (legacy maren/fisher art
     stays with the original renderer).

   All artwork is integer-aligned rectangle pixel art, animated by t, with
   no external assets and no mutation of the event or game state. */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ *
   *  Pixel helpers
   * ------------------------------------------------------------------ */
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function hash(x, y, s) {
    var n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    n ^= n >>> 16;
    return (n >>> 0) / 4294967296;
  }
  function P(g, x, y, w, h, c) {
    if (!g || w <= 0 || h <= 0) return;
    g.fillStyle = c;
    g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }
  function D(g, cx, cy, r, c) {
    for (var dy = -r; dy <= r; dy++) {
      var hw = Math.floor(Math.sqrt(Math.max(0, r * r - dy * dy)));
      P(g, cx - hw, cy + dy, hw * 2 + 1, 1, c);
    }
  }
  function E(g, cx, cy, rx, ry, c) {
    if (rx <= 0 || ry <= 0) return;
    for (var dy = -ry; dy <= ry; dy++) {
      var q = 1 - (dy * dy) / (ry * ry);
      var hw = Math.floor(rx * Math.sqrt(Math.max(0, q)));
      P(g, cx - hw, cy + dy, hw * 2 + 1, 1, c);
    }
  }
  function L(g, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0);
    x1 = Math.round(x1); y1 = Math.round(y1);
    var dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    var sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, err = dx + dy;
    for (var i = 0; i < 180; i++) {
      P(g, x0, y0, 1, 1, c);
      if (x0 === x1 && y0 === y1) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function has(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }
  function seedOf(ev) {
    var s = String(ev && (ev.id || ev.name || ev.prop || ev.style) || 'tp') + ':' +
      String(ev && ev.x != null ? ev.x : '') + ',' + String(ev && ev.y != null ? ev.y : '');
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h & 4095;
  }
  function blinkAt(t, phase) {
    return Math.sin(t * 1.35 + phase * 1.7) > 0.955;
  }

  /* ------------------------------------------------------------------ *
   *  Shared animation bits
   * ------------------------------------------------------------------ */
  function drawFlame(g, cx, by, t, lit, seed, big) {
    var k = Math.floor(t * 10 + seed) % 4;
    var sw = [0, 1, 0, -1][Math.floor(t * 6 + seed) % 4];
    var h = big ? 7 : 5;
    var w = big ? 5 : 3;
    P(g, cx - w + 1, by - h + 2, w * 2 - 2, h - 1, '#e85424');
    P(g, cx - w + 2, by - h + 1, w * 2 - 4, h - 2, '#ff9d2e');
    P(g, cx - 1, by - h - 1 - (k % 2), 3, 3, '#ffd75a');
    P(g, cx + sw * (big ? 1 : 0), by - h + (big ? 0 : 1), 2, h - 2, '#ffd75a');
    P(g, cx - 1, by - 3, 2, 2, '#ffe884');
    P(g, cx - 1 + sw, by - h + (big ? 1 : 2), 1, 2, '#fff6c4');
    if (big) {
      P(g, cx - w + (k % 2 ? 0 : 1), by - h + 3, 1, 2, '#ff7a2a');
      P(g, cx + w - 2, by - h + 4, 1, 2, '#ffb13b');
    }
    /* sparks kept inside the tile's upper edge */
    var sp = Math.floor(t * 4 + seed) % 3;
    var sy = by - h + 1 - (sp % 2);
    P(g, cx - 4 + (sp % 2), sy, 1, 1, '#ffbe4a');
    if (sp % 2 === 0) P(g, cx + 4 - (sp % 3), sy - 1, 1, 1, '#ffe884');
    if (lit) {
      P(g, cx - w - 2, by - 3, 1, 1, '#ffd75a');
      P(g, cx + w + 1, by - 4, 1, 1, '#ffe884');
    }
  }
  /* ------------------------------------------------------------------ *
   *  Prop painters — every prop fits its 16x16 tile anchored at (x, y)
   * ------------------------------------------------------------------ */
  var PROP_PAINTERS = {
    table: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* back legs */
      p(2, 9, 2, 6, '#3a2118'); p(12, 9, 2, 6, '#3a2118');
      p(2, 9, 1, 5, '#6a4029'); p(12, 9, 1, 5, '#5a3622');
      /* apron and drawer */
      p(1, 8, 14, 3, '#3a2118');
      p(2, 8, 12, 2, '#7a4a2c');
      p(2, 8, 12, 1, '#9a6238');
      p(6, 8, 4, 2, '#a8703f'); p(7, 9, 2, 1, '#ffd05a');
      /* table top */
      p(0, 4, 16, 5, '#2a1810');
      p(1, 4, 14, 4, '#a86a3a');
      p(1, 4, 14, 1, '#dd9a5e');
      p(1, 6, 14, 1, '#8a522c');
      p(2, 7, 12, 1, '#6a4026');
      p(3, 5, 3, 1, '#f0b474'); p(10, 5, 2, 1, '#c98650');
      /* little mug and cloth on top */
      p(10, 2, 3, 3, '#2a1810'); p(11, 2, 2, 2, '#d9d0b4'); p(11, 2, 1, 1, '#fff8e0');
      p(10, 3, 1, 1, '#8a8070');
      p(3, 3, 4, 1, '#e8d2a0'); p(4, 2, 3, 1, '#f8ecc8'); p(5, 4, 1, 1, '#c9b488');
    },
    chair: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 6, 2, '#132532');
      /* back posts and slats */
      p(2, 1, 2, 10, '#2a1810'); p(12, 1, 2, 10, '#2a1810');
      p(3, 1, 1, 9, '#9a6238'); p(12, 1, 1, 9, '#7a4a2c');
      p(2, 1, 12, 3, '#2a1810');
      p(3, 1, 10, 2, '#a86a3a');
      p(3, 1, 10, 1, '#d9965c');
      p(5, 4, 1, 4, '#6a4029'); p(10, 4, 1, 4, '#6a4029');
      p(7, 4, 2, 4, '#8a522c'); p(7, 5, 2, 1, '#d9965c');
      /* cushion seat */
      p(1, 7, 14, 5, '#2a1810');
      p(2, 7, 12, 3, '#c23e48');
      p(2, 7, 12, 1, '#e66a68');
      p(3, 8, 3, 1, '#f08e84');
      p(11, 8, 2, 2, '#8a2432');
      p(2, 10, 12, 2, '#8a522c');
      p(2, 10, 12, 1, '#bd7c48');
      /* legs and stretcher */
      p(2, 11, 2, 5, '#2a1810'); p(12, 11, 2, 5, '#2a1810');
      p(2, 11, 1, 4, '#8a5a36'); p(12, 11, 1, 4, '#6a4029');
      p(4, 13, 8, 1, '#5a3520');
    },
    wardrobe: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 7, 2, '#132532');
      p(1, 1, 14, 15, '#241610');
      p(2, 2, 12, 13, '#8a522c');
      /* crown */
      p(1, 1, 14, 3, '#5a3420'); p(2, 1, 12, 1, '#c88a54');
      p(4, 0, 8, 1, '#3a2016'); p(6, 0, 4, 1, '#bd7c48');
      /* side posts */
      p(2, 4, 2, 10, '#6a4029'); p(2, 4, 1, 9, '#a86a3a');
      p(12, 4, 2, 10, '#4a2c1c');
      /* two doors */
      p(4, 4, 4, 9, '#2a1810'); p(8, 4, 4, 9, '#2a1810');
      p(5, 5, 3, 7, '#a86a3a'); p(9, 5, 3, 7, '#96602f');
      p(5, 5, 1, 7, '#d4925a'); p(9, 5, 1, 7, '#b87c48');
      p(6, 6, 1, 5, '#7a4a2c'); p(10, 6, 1, 5, '#663d24');
      p(7, 8, 1, 2, '#ffd05a'); p(9, 8, 1, 2, '#ffd05a');
      p(7, 8, 1, 1, '#fff2b0');
      /* feet */
      p(2, 14, 3, 2, '#3a2016'); p(11, 14, 3, 2, '#3a2016');
      p(4, 2, 8, 1, '#e0a26a');
      if (Math.sin(t * 1.2 + x) > 0.92) p(6, 1, 1, 1, '#fff2c0');
    },
    shelf: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 7, 2, '#132532');
      p(1, 1, 14, 15, '#241610');
      p(2, 2, 12, 12, '#3a2418');
      p(2, 2, 12, 1, '#5a3622');
      /* shelves */
      p(2, 5, 12, 2, '#6a4029'); p(2, 5, 12, 1, '#b87c48');
      p(2, 10, 12, 2, '#6a4029'); p(2, 10, 12, 1, '#b87c48');
      p(2, 14, 12, 2, '#6a4029'); p(2, 14, 12, 1, '#9a6238');
      /* top row: colorful books */
      var cols = ['#b8404a', '#2f7f8a', '#d9a94e', '#5a8a4a', '#8659b0', '#c9663a'];
      for (var i = 0; i < 6; i++) {
        var bh = 2 + (i % 3);
        p(3 + i * 2, 5 - bh, 2, bh, '#241610');
        p(3 + i * 2, 5 - bh + 1, 1, bh - 1, cols[i]);
        if (i % 2 === 0) p(3 + i * 2, 5 - bh, 1, 1, '#fff2c8');
      }
      /* middle row: bottles and a pot */
      p(3, 7, 2, 3, '#193542'); p(3, 8, 2, 2, '#3f9cae'); p(3, 7, 1, 1, '#bff4f8');
      p(5, 8, 2, 2, '#4f3a2a'); p(5, 7, 1, 1, '#b98252'); p(6, 8, 2, 2, '#5a8a4a');
      p(9, 7, 3, 3, '#6a4029'); p(10, 7, 1, 3, '#d9d0b4'); p(11, 8, 1, 2, '#c23e48');
      /* bottom row: folded cloth and box */
      p(3, 12, 5, 2, '#8a4a52'); p(3, 12, 5, 1, '#c97680');
      p(9, 12, 4, 2, '#a86a3a'); p(9, 12, 4, 1, '#e0a26a'); p(10, 13, 2, 1, '#ffd05a');
      if (Math.sin(t * 1.7 + x * 0.3) > 0.9) p(7, 3, 1, 1, '#fff2c0');
    },
    bottle: function (g, x, y, t, lit, ev) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var tint = '#3f9cae', liquid = '#d9a13c', hi = '#c8f4f8';
      if (ev && ev.style === 'wine') { tint = '#4a7a4a'; liquid = '#b03048'; hi = '#c8e8c8'; }
      else if (ev && ev.style === 'elixir') { tint = '#7a5ab0'; liquid = '#c98ae0'; hi = '#e8d8ff'; }
      E(g, x + 8, y + 13, 5, 2, '#132532');
      /* body */
      p(5, 5, 7, 10, '#10222c');
      p(6, 6, 5, 8, tint);
      p(6, 6, 2, 7, hi);
      p(7, 10, 4, 4, liquid);
      p(7, 11, 2, 2, '#fff0a8');
      p(10, 8, 1, 5, '#225a6c');
      /* shoulders and neck */
      p(6, 4, 4, 2, '#10222c'); p(7, 3, 2, 2, '#10222c');
      p(7, 4, 2, 2, tint); p(7, 3, 2, 1, '#9be0e8');
      p(7, 2, 3, 2, '#2a1810'); p(8, 2, 1, 2, '#c98650');
      /* label with seal */
      p(6, 10, 5, 3, '#f4e8c8'); p(6, 10, 5, 1, '#fffbe8');
      p(8, 11, 1, 1, '#b8404a');
      p(11, 11, 1, 2, tint);
      /* glint animation */
      var gph = Math.floor(t * 3 + x) % 4;
      p(6 + (gph > 1 ? 1 : 0), 7 + (gph % 2), 1, 1, '#ffffff');
    },
    forge: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 7, 2, '#131b2a');
      /* masonry body */
      p(1, 5, 14, 11, '#1c2032');
      p(2, 6, 12, 9, '#566078');
      p(2, 6, 12, 1, '#8f9bb4');
      p(2, 9, 5, 1, '#3a435a'); p(9, 9, 5, 1, '#3a435a');
      p(5, 6, 1, 3, '#3a435a'); p(11, 10, 1, 3, '#3a435a');
      p(3, 12, 5, 1, '#6d7994'); p(9, 12, 4, 1, '#46516a');
      /* hood / chimney */
      p(3, 1, 10, 5, '#181e30');
      p(4, 2, 8, 4, '#3c445c');
      p(4, 2, 8, 1, '#707c98');
      p(5, 0, 6, 2, '#2a3148'); p(6, 0, 4, 1, '#8794b0');
      /* firebox arch */
      p(4, 6, 8, 8, '#140d10');
      p(5, 7, 6, 7, '#2a1614');
      p(5, 12, 6, 2, '#4a1f14');
      /* hot coals */
      p(6, 11, 4, 2, '#e85424'); p(6, 11, 2, 1, '#ffb13b');
      drawFlame(g, x + 8, y + 12, t, lit, 3, false);
      /* side tuyere pipe */
      p(12, 8, 3, 2, '#2a3148'); p(12, 8, 2, 1, '#7a86a0');
      p(14, 7, 1, 4, '#3c445c');
      /* sparks */
      var sp = Math.floor(t * 5 + x) % 4;
      if (sp < 3) p(4 + sp * 2, 5 - sp, 1, 1, sp % 2 ? '#ffe884' : '#ff9d2e');
    },
    anvil: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 6, 2, '#132532');
      /* stump */
      p(4, 9, 8, 6, '#241610');
      p(5, 9, 6, 5, '#6a4029');
      p(5, 9, 2, 5, '#a06a42');
      p(9, 10, 2, 4, '#4a2c1c');
      p(4, 8, 8, 2, '#2a1810'); p(5, 8, 6, 1, '#b98252');
      p(6, 9, 4, 1, '#8a522c');
      /* anvil waist */
      p(6, 6, 4, 3, '#181d2e');
      p(7, 6, 2, 3, '#46516a');
      p(5, 8, 6, 2, '#181d2e'); p(6, 8, 4, 1, '#62708a');
      /* anvil horn and face */
      p(1, 3, 14, 4, '#141828');
      p(2, 3, 4, 2, '#3a445c');
      p(2, 4, 3, 2, '#5c6b84');
      p(1, 5, 3, 1, '#8e9cb4');
      p(4, 2, 10, 2, '#2a3248');
      p(4, 2, 9, 1, '#8e9cb4');
      p(5, 2, 5, 1, '#dbe4f0');
      p(6, 3, 7, 1, '#46516a');
      p(12, 2, 2, 3, '#1c2234'); p(13, 2, 1, 3, '#5c6b84');
      p(2, 5, 2, 1, '#3a445c');
      /* sparks when hot */
      var sp = Math.floor(t * 4 + x) % 5;
      if (sp === 0) { p(9, 1, 1, 1, '#fff6c4'); p(10, 0, 1, 1, '#ffd05a'); }
      else if (sp === 2) p(5, 1, 1, 1, '#ffe884');
    },
    pew: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* end panels */
      p(1, 1, 2, 13, '#241610'); p(13, 1, 2, 13, '#241610');
      p(1, 2, 1, 11, '#7a4a2c'); p(13, 2, 1, 11, '#5a3520');
      p(2, 0, 2, 3, '#3a2118'); p(2, 0, 1, 2, '#b87c48');
      p(12, 0, 2, 3, '#3a2118'); p(12, 0, 1, 2, '#b87c48');
      /* tall back */
      p(3, 2, 10, 8, '#241610');
      p(4, 2, 8, 7, '#8a522c');
      p(4, 2, 8, 2, '#b47a48'); p(4, 2, 8, 1, '#dda068');
      p(5, 4, 1, 5, '#6a4029'); p(8, 4, 1, 5, '#6a4029'); p(10, 4, 1, 5, '#6a4029');
      p(6, 4, 2, 3, '#d9a25a'); p(9, 4, 1, 3, '#d9a25a');
      p(6, 5, 2, 1, '#8a522c'); p(7, 4, 1, 1, '#fff0b8');
      /* seat */
      p(2, 9, 12, 3, '#241610');
      p(3, 9, 10, 2, '#b47a48');
      p(3, 9, 10, 1, '#e0a870');
      p(3, 11, 10, 1, '#6a4029');
      /* cushion strip */
      p(3, 9, 2, 1, '#b8404a');
      /* legs and book ledge */
      p(2, 12, 2, 4, '#241610'); p(12, 12, 2, 4, '#241610');
      p(2, 12, 1, 3, '#7a4a2c'); p(12, 12, 1, 3, '#5a3520');
      p(4, 13, 8, 2, '#4a2c1c'); p(4, 13, 8, 1, '#8a522c');
      p(5, 12, 6, 1, '#6a4029');
    },
    altar: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + x);
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* step and stone block */
      p(1, 12, 14, 4, '#1a2438');
      p(2, 12, 12, 2, '#73829a');
      p(2, 12, 12, 1, '#b4c2d8');
      p(3, 5, 10, 8, '#1a2438');
      p(4, 6, 8, 6, '#6d7c94');
      p(4, 6, 8, 1, '#a9b8ce');
      p(4, 6, 2, 6, '#8fa0b8');
      p(10, 7, 2, 5, '#4a586e');
      /* slab and white/gold cloth */
      p(2, 4, 12, 3, '#1a2438');
      p(3, 4, 10, 2, '#c8d4e6');
      p(3, 4, 10, 1, '#f4f8ff');
      p(5, 3, 6, 2, '#f4ecd0'); p(5, 3, 6, 1, '#fffbe8');
      p(6, 4, 4, 7, '#e8d8b0');
      p(6, 4, 1, 6, '#fff8e0'); p(9, 4, 1, 6, '#c9b484');
      p(7, 6, 2, 2, '#d9a632'); p(7, 6, 1, 1, '#fff0a8');
      /* little candles */
      p(3, 2, 2, 3, '#f4ecd0'); p(3, 1, 1, 2, '#ffd35a'); p(3, 0, 1, 1, '#fff6c4');
      p(11, 2, 2, 3, '#f4ecd0'); p(12, 1, 1, 2, '#ff9d2e'); p(12, 0, 1, 1, '#ffe884');
      /* glow above */
      if (pulse > 0.4) {
        p(7, 1, 2, 1, pulse > 0.7 ? '#fff6c4' : '#9ff4ff');
        p(6, 2, 1, 1, '#7fd6ea'); p(9, 2, 1, 1, '#7fd6ea');
      }
      if (lit && pulse > 0.6) p(8, 0, 1, 1, '#ffffff');
    },
    candle: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var pulse = 0.5 + 0.5 * Math.sin(t * 3.1 + x);
      E(g, x + 8, y + 13, 4, 1, '#132532');
      /* brass stick */
      p(4, 13, 8, 2, '#2a1c12');
      p(5, 13, 6, 2, '#b8862e');
      p(5, 13, 6, 1, '#ffe08a');
      p(7, 9, 2, 5, '#2a1c12');
      p(7, 9, 1, 4, '#c8943a');
      p(5, 8, 6, 2, '#2a1c12'); p(6, 8, 4, 1, '#ffe08a');
      /* wax candle with drip */
      p(5, 3, 6, 5, '#2a1c12');
      p(6, 3, 4, 5, '#f4ecd0');
      p(6, 3, 1, 4, '#fffbe8');
      p(9, 4, 1, 4, '#c9b484');
      p(6, 4, 1, 2, '#fffbe8'); p(9, 3, 1, 2, '#e8d8b0');
      p(7, 2, 1, 1, '#3a2a22');
      /* flame */
      var fl = Math.floor(t * 9 + x) % 3;
      p(7, 0, 2, 3, '#e85424');
      p(7, 0, 2, 2, '#ffb13b');
      p(7, 1 - (fl % 2), 1, 2, '#fff6c4');
      if (lit || pulse > 0.55) {
        p(5, 1, 1, 1, '#ffe884'); p(10, 2, 1, 1, '#ffd35a');
      }
      /* small warm halo */
      if (lit) {
        p(2, 2, 1, 1, '#ffd75a'); p(13, 1, 1, 1, '#ffe884');
        p(3, 1, 1, 1, '#ffbe4a'); p(12, 3, 1, 1, '#ffbe4a');
      }
    },
    lamp: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var pulse = 0.5 + 0.5 * Math.sin(t * 2.8 + x);
      var glow = lit ? '#fff2b0' : '#ffe07a';
      E(g, x + 8, y + 13, 5, 2, '#132532');
      /* post base */
      p(4, 13, 8, 2, '#181e2e'); p(5, 13, 6, 2, '#3c465e'); p(5, 13, 6, 1, '#7a88a4');
      p(7, 8, 2, 6, '#181e2e'); p(7, 8, 1, 5, '#4c5870');
      p(6, 8, 4, 1, '#2a3246');
      /* lantern housing */
      p(3, 1, 10, 2, '#181e2e'); p(4, 1, 8, 1, '#5c6b84');
      p(5, 0, 6, 1, '#2a3246'); p(6, 0, 4, 1, '#3c465e');
      p(3, 3, 10, 6, '#181e2e');
      p(4, 3, 8, 5, glow);
      p(4, 3, 8, 1, '#fffbe8');
      p(5, 5, 3, 3, '#ffd35a');
      p(7, 4 + (Math.floor(t * 6) % 2), 2, 3, '#fff6c4');
      /* mullions */
      p(7, 3, 1, 5, '#2a3246'); p(4, 6, 8, 1, '#2a3246');
      p(4, 8, 8, 2, '#181e2e'); p(5, 8, 6, 1, '#3c465e');
      /* light rays */
      if (lit || pulse > 0.5) {
        p(2, 4, 1, 1, '#ffe884'); p(13, 4, 1, 1, '#ffe884');
        p(4, 2, 1, 1, '#fff2c0'); p(11, 2, 1, 1, '#fff2c0');
      }
      if (lit && pulse > 0.6) {
        p(1, 6, 1, 1, '#ffd05a'); p(14, 6, 1, 1, '#ffd05a');
        p(8, 6, 1, 1, '#ffffff');
      }
    },
    barrel: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 6, 2, '#132532');
      /* staves body */
      p(2, 3, 12, 12, '#241610');
      p(3, 4, 4, 10, '#8a5a36'); p(7, 4, 3, 10, '#a06a42'); p(10, 4, 3, 10, '#74482a');
      p(3, 4, 1, 10, '#c98b55');
      p(5, 4, 1, 10, '#5e3a22'); p(8, 4, 1, 10, '#87552f'); p(11, 4, 1, 10, '#5a3420');
      p(3, 14, 10, 1, '#3a2016');
      /* top lid */
      p(3, 2, 10, 2, '#241610');
      p(4, 2, 8, 2, '#b98252');
      p(5, 2, 6, 1, '#e8b478');
      p(6, 3, 4, 1, '#8a5a36');
      /* iron hoops */
      p(2, 5, 12, 2, '#1a2030');
      p(3, 5, 10, 1, '#596680'); p(3, 6, 10, 1, '#39445c');
      p(2, 11, 12, 2, '#1a2030');
      p(3, 11, 10, 1, '#596680'); p(3, 12, 10, 1, '#39445c');
      p(4, 5, 1, 1, '#aebbd0'); p(11, 11, 1, 1, '#aebbd0');
      /* bung tap */
      p(7, 8, 2, 2, '#5a3420'); p(8, 9, 2, 1, '#d9a94e');
    },
    crate: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* top face */
      p(2, 2, 12, 4, '#241610');
      p(3, 2, 10, 3, '#c98b55');
      p(3, 2, 10, 1, '#eab47c');
      p(4, 3, 3, 1, '#8a5a36'); p(9, 4, 2, 1, '#8a5a36');
      /* front face */
      p(2, 5, 12, 10, '#241610');
      p(3, 6, 10, 8, '#a06a3c');
      p(3, 6, 10, 1, '#d19a64');
      p(3, 9, 10, 1, '#7a4a2c');
      p(3, 12, 10, 1, '#7a4a2c');
      p(3, 6, 1, 8, '#bd7c48');
      p(12, 7, 1, 7, '#6a4029');
      /* diagonal brace */
      L(g, x + 4, y + 13, x + 12, y + 7, '#3a2118');
      L(g, x + 4, y + 12, x + 11, y + 7, '#c98b55');
      /* metal corners and stencil */
      p(3, 6, 2, 2, '#7c88a0'); p(11, 6, 2, 2, '#7c88a0');
      p(11, 12, 2, 2, '#4c586e'); p(3, 12, 2, 2, '#4c586e');
      p(4, 6, 1, 1, '#d8e2f0');
      p(7, 10, 2, 1, '#5a3420'); p(8, 11, 1, 1, '#5a3420');
      p(12, 11, 1, 1, '#ffd05a');
    },
    plant: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var sway = Math.sin(t * 1.8 + x * 0.21) > 0.35 ? 1 : (Math.sin(t * 1.8 + x * 0.21) < -0.7 ? -1 : 0);
      E(g, x + 8, y + 13, 5, 2, '#132532');
      /* pot */
      p(3, 9, 10, 7, '#2a1410');
      p(4, 10, 8, 5, '#b85c3a');
      p(4, 10, 2, 5, '#e08052');
      p(10, 11, 2, 4, '#8a402a');
      p(4, 14, 8, 1, '#7a3422');
      p(2, 9, 12, 2, '#3a1a14'); p(3, 9, 10, 2, '#d97a4e');
      p(3, 9, 10, 1, '#f4a070'); p(4, 10, 8, 1, '#5a2a1c');
      /* soil */
      p(4, 9, 8, 1, '#3a2418');
      /* stems */
      p(7, 5, 2, 5, '#2a6b3e'); p(7, 5, 1, 4, '#4fa45e');
      L(g, x + 7, y + 8, x + 4, y + 5 + (sway < 0 ? 1 : 0), '#3a8a52');
      L(g, x + 9, y + 8, x + 12, y + 4 - (sway > 0 ? 1 : 0), '#2e7a48');
      /* leaves */
      E(g, x + 5 + sway, y + 6, 3, 2, '#123024');
      E(g, x + 5 + sway, y + 6, 2, 1, '#3f9c56');
      E(g, x + 11 + sway, y + 5, 3, 2, '#123024');
      E(g, x + 11 + sway, y + 5, 2, 1, '#4fae60');
      D(g, x + 8 + sway, y + 3, 3, '#123024');
      D(g, x + 8 + sway, y + 3, 2, '#3f9c56');
      p(7 + sway, 1, 2, 2, '#64bd66');
      p(8 + sway, 1, 1, 1, '#a8e88a');
      p(6, 8, 3, 1, '#2e7a48'); p(9, 7, 3, 1, '#2e7a48');
      p(4 + sway, 5, 1, 1, '#7fd086');
      /* tiny bud */
      p(10 + sway, 2, 1, 1, '#ff9ab4');
    },
    painting: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      /* hanging hook and frame */
      p(7, 0, 2, 2, '#2a1c14'); p(8, 0, 1, 1, '#c9a46a');
      p(1, 2, 14, 12, '#241410');
      p(2, 3, 12, 10, '#9a6a28');
      p(2, 3, 12, 1, '#ffe08a');
      p(2, 12, 12, 1, '#6a4018');
      p(2, 3, 1, 10, '#d9a63e');
      p(13, 3, 1, 10, '#6a4018');
      /* canvas: sea, tower, sail, sun */
      p(3, 4, 10, 8, '#241410');
      p(4, 4, 8, 7, '#8fd0e8');
      p(4, 4, 8, 2, '#bde8f4');
      p(4, 6, 8, 2, '#4f9fc4');
      p(4, 8, 8, 3, '#2f7fa4');
      p(5, 4, 2, 2, '#ffe884'); p(5, 4, 1, 1, '#fff8d0');
      /* distant tower */
      p(9, 5, 2, 4, '#4a5670'); p(10, 4, 1, 1, '#4a5670'); p(9, 5, 1, 3, '#6f7f9c');
      p(9, 6, 1, 1, '#ffe884');
      /* sailboat */
      p(5, 8, 3, 2, '#3a2a22'); p(6, 8, 2, 2, '#f4ecd0'); p(5, 9, 3, 1, '#8a5a36');
      /* wave glints */
      p(4, 9, 2, 1, '#9fe0f0'); p(10, 10, 2, 1, '#9fe0f0');
      /* frame corners */
      p(2, 3, 2, 2, '#ffe08a'); p(12, 3, 2, 2, '#d9a63e');
      p(2, 11, 2, 2, '#c8943a'); p(12, 11, 2, 2, '#8a5a20');
      p(2, 3, 1, 1, '#fffbe8');
      /* glass glint */
      var gl = Math.floor(t * 1.8 + x) % 6;
      if (gl < 3) p(4 + gl, 5 + gl, 1, 1, '#ffffff');
      if (lit) p(5, 3, 1, 1, '#fff2b0');
    },
    book: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* cover */
      p(1, 4, 14, 11, '#241410');
      p(2, 5, 5, 9, '#8a3a3a'); p(9, 5, 5, 9, '#7a303a');
      /* pages left */
      p(3, 4, 5, 9, '#f0e2c0');
      p(4, 5, 4, 7, '#fff8e0');
      p(5, 5, 2, 1, '#d9c8a0');
      /* page curl */
      var curl = Math.sin(t * 1.6 + x) > 0.82 ? 1 : 0;
      p(4, 4 + curl, 4, 1, '#fffbe8');
      /* pages right */
      p(8, 4, 5, 9, '#e8d8b4');
      p(8, 5, 4, 7, '#fff8e0');
      p(8, 4, 1, 8, '#c9b484');
      /* text lines */
      p(4, 6, 3, 1, '#8a7a62'); p(4, 8, 4, 1, '#a08e72'); p(4, 10, 2, 1, '#a08e72');
      p(9, 6, 3, 1, '#8a7a62'); p(9, 8, 2, 1, '#a08e72'); p(9, 10, 3, 1, '#a08e72');
      p(4, 12, 3, 1, '#d9c49a'); p(9, 12, 3, 1, '#d9c49a');
      /* spine and ribbon */
      p(7, 4, 2, 10, '#4a1f22'); p(7, 5, 1, 8, '#b84a52');
      p(1, 4, 14, 1, '#a05a52'); p(1, 13, 14, 2, '#3a1a1a');
      p(11, 15, 2, 1, '#c23e48');
      /* bookmark ribbon */
      p(12, 12, 2, 3, '#c23e48'); p(12, 12, 1, 3, '#f06a68');
      p(1, 5, 1, 7, '#a86a3a');
    },
    fireplace: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var pulse = 0.5 + 0.5 * Math.sin(t * 3.2 + x * 0.17);
      /* brick surround */
      p(0, 0, 16, 16, '#1c1214');
      p(1, 2, 14, 13, '#8a5446');
      p(1, 2, 14, 2, '#a86a54');
      p(2, 2, 12, 1, '#d08a68');
      /* mantel */
      p(0, 0, 16, 3, '#2a1c18');
      p(1, 0, 14, 2, '#6a4029');
      p(1, 0, 14, 1, '#b07948');
      p(13, 1, 1, 1, '#3a2418');
      /* brick lines */
      p(1, 5, 14, 1, '#5a342c');
      p(4, 6, 1, 3, '#5a342c'); p(11, 6, 1, 3, '#5a342c');
      p(2, 9, 12, 1, '#5a342c');
      p(3, 10, 1, 4, '#5a342c'); p(12, 10, 1, 4, '#5a342c');
      p(2, 13, 4, 1, '#6f4238'); p(10, 13, 4, 1, '#6f4238');
      /* firebox */
      p(3, 5, 10, 10, '#140c10');
      p(4, 6, 8, 8, '#2a1416');
      p(4, 6, 8, 1, '#4a2420');
      /* inner brick glow */
      p(4, 11, 8, 2, '#5a2416');
      p(5, 12, 6, 1, '#a83a20');
      /* logs */
      p(5, 12, 6, 2, '#3a1e12'); p(5, 12, 6, 1, '#8a4a28');
      p(6, 13, 2, 1, '#e85424'); p(9, 13, 1, 1, '#ff9d2e');
      /* animated fire */
      drawFlame(g, x + 8, y + 12, t, lit, 7, true);
      /* mantle details: tiny pot and stockings */
      p(11, 0, 3, 2, '#3a2a3a'); p(11, 0, 2, 1, '#7a6a8a');
      p(2, 15, 12, 1, '#100c12');
      /* warm glow in firebox */
      if (lit || pulse > 0.45) {
        p(3, 6, 1, 3, '#7a3420'); p(12, 7, 1, 3, '#7a3420');
        p(7, 4, 2, 1, '#ffb13b');
      }
      if (lit && pulse > 0.65) p(3, 2, 1, 1, '#fff2c0');
    },
    partition: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      /* opaque wood-and-plaster interior divider */
      p(0, 0, 16, 16, '#1e1512');
      p(1, 1, 14, 14, '#6a4029');
      p(1, 1, 14, 2, '#b07948');
      p(1, 1, 14, 1, '#d99a62');
      p(1, 13, 14, 2, '#4a2c1c');
      p(1, 13, 14, 1, '#8a5a36');
      /* vertical posts */
      p(1, 3, 2, 10, '#3a2118'); p(1, 3, 1, 10, '#9a6238');
      p(13, 3, 2, 10, '#3a2118'); p(13, 3, 1, 10, '#7a4a2c');
      /* central plaster panel and wood panel */
      p(3, 3, 10, 5, '#2a1810');
      p(4, 4, 8, 3, '#d9c49a');
      p(4, 4, 8, 1, '#f4e4bc');
      p(4, 6, 8, 1, '#bca67c');
      p(4, 5, 1, 1, '#e8d4a8'); p(11, 5, 1, 1, '#c9b488');
      /* lower wainscot boards */
      p(3, 9, 10, 4, '#2a1810');
      p(4, 9, 2, 4, '#8a522c'); p(7, 9, 2, 4, '#a86a3a'); p(10, 9, 2, 4, '#8a522c');
      p(4, 9, 2, 1, '#c98b55'); p(7, 9, 2, 1, '#dda068');
      p(6, 10, 1, 3, '#5a3520'); p(9, 10, 1, 3, '#5a3520');
      /* iron studs */
      p(1, 8, 1, 1, '#9aa9bc'); p(14, 8, 1, 1, '#5c6b82');
      p(3, 3, 1, 1, '#9aa9bc'); p(12, 3, 1, 1, '#5c6b82');
      p(3, 13, 1, 1, '#d9b25c'); p(12, 13, 1, 1, '#8a5a36');
      if (lit) p(7, 5, 1, 1, '#fff2c0');
    },
    stairUp: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var bob = Math.floor(t * 3 + x) % 2;
      /* stairwell frame */
      p(0, 0, 16, 16, '#141a2c');
      p(1, 1, 14, 14, '#26324a');
      p(2, 2, 12, 12, '#3b4a66');
      /* ascending steps from bottom to top */
      var treads = ['#4a5a76', '#5f7190', '#7d90ae', '#9db0ca', '#c2d2e4'];
      var risers = ['#2e3c58', '#3a4a68', '#4c5d7c', '#617492', '#8598b6'];
      for (var i = 0; i < 5; i++) {
        var sy = 12 - i * 2;
        p(3, sy, 10, 2, risers[i]);
        p(3, sy, 10, 1, treads[i]);
        p(4, sy, 1, 1, i >= 3 ? '#f4f8ff' : '#d0dcec');
        p(10, sy + 1, 2, 1, risers[i]);
      }
      /* carpet runner */
      p(7, 12, 2, 2, '#8f2a36'); p(7, 10, 2, 2, '#a83a42'); p(7, 8, 2, 2, '#a83a42');
      p(7, 6, 2, 2, '#b8424a'); p(7, 4, 2, 2, '#c24a50');
      p(7, 12, 1, 1, '#e8c56a'); p(7, 4, 1, 1, '#ffe08a');
      /* side rails and posts */
      p(1, 3, 2, 11, '#1b2740'); p(1, 3, 1, 10, '#8a9ab4');
      p(13, 3, 2, 11, '#1b2740'); p(13, 3, 1, 10, '#566a86');
      p(1, 1, 2, 3, '#8a9ab4'); p(1, 1, 2, 1, '#ffe08a');
      p(13, 1, 2, 3, '#566a86'); p(13, 1, 2, 1, '#d9b25c');
      /* light spilling from above */
      p(5, 2, 6, 1, '#fff2b0'); p(6, 3, 4, 1, '#ffe884');
      /* up chevron */
      p(7, 1 + bob, 2, 1, '#fffbe8'); p(6, 2 + bob, 1, 1, '#ffd05a'); p(9, 2 + bob, 1, 1, '#ffd05a');
      p(7, 3 + bob, 2, 1, '#ffd05a');
    },
    stairDown: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var bob = Math.floor(t * 3 + x) % 2;
      /* stairwell frame */
      p(0, 0, 16, 16, '#141a2c');
      p(1, 1, 14, 14, '#242e42');
      p(2, 2, 12, 12, '#1c2438');
      /* descending steps into darkness */
      var treads = ['#b4c4d8', '#7d90ae', '#566884', '#37465f', '#1c2740'];
      var risers = ['#617492', '#465876', '#2e3d58', '#1c2740', '#0c1424'];
      for (var i = 0; i < 5; i++) {
        var sy = 3 + i * 2;
        p(3, sy, 10, 2, risers[i]);
        p(3, sy, 10, 1, treads[i]);
        p(4, sy, 1, 1, i < 2 ? '#f4f8ff' : '#7d90ae');
      }
      /* dark pit at the bottom */
      p(4, 12, 8, 2, '#080e1a');
      p(6, 13, 4, 1, '#0e1e34');
      p(7, 13, 1, 1, '#3f9fbd');
      /* side rails */
      p(1, 2, 2, 12, '#161d2e'); p(1, 2, 1, 11, '#5a6d8a');
      p(13, 2, 2, 12, '#161d2e'); p(13, 2, 1, 11, '#3f4f6a');
      p(1, 1, 2, 2, '#7a8ea8'); p(13, 1, 2, 2, '#4c5d7a');
      /* down chevron */
      p(6, 8 + bob, 1, 1, '#ffd05a'); p(9, 8 + bob, 1, 1, '#ffd05a');
      p(7, 9 + bob, 2, 1, '#ffe884'); p(7, 10 + bob, 2, 1, '#fffbe8');
      p(7, 7 + bob, 2, 1, '#c9a45a');
    },
    net: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var sway = Math.sin(t * 1.7 + x * 0.19) > 0.55 ? 1 : (Math.sin(t * 1.7 + x * 0.19) < -0.55 ? -1 : 0);
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* rack posts and bar */
      p(1, 2, 2, 13, '#241610'); p(2, 2, 1, 12, '#9a6238');
      p(13, 2, 2, 13, '#241610'); p(13, 2, 1, 12, '#7a4a2c');
      p(0, 1, 16, 2, '#241610'); p(1, 1, 14, 1, '#c98b55');
      p(1, 0, 2, 2, '#b98252'); p(13, 0, 2, 2, '#8a5a36');
      /* hanging mesh */
      var cols = ['#e0cfa0', '#b9a678', '#8a7952'];
      for (var i = 0; i < 4; i++) {
        var lx = 3 + i * 2;
        L(g, x + lx, y + 3, x + 4 + i * 2 + sway, y + 11, cols[i % 2]);
        L(g, x + 12 - i * 2, y + 3, x + 11 - i * 2 + sway, y + 11, cols[i % 2]);
      }
      for (var r = 0; r < 5; r++) {
        var ry = 4 + r * 2;
        var off = (r % 2) ? 1 : 0;
        for (var j = 0; j < 5; j++) {
          var mx = 3 + j * 2 + off + (r > 2 ? sway : 0);
          if (mx >= 1 && mx <= 13 && !(j === 0 && off) && !(j === 4 && !off)) {
            p(mx, ry, 1, 1, cols[(r + j) % 2]);
          }
        }
      }
      /* thicker rope edge and floats */
      p(3, 3, 10, 1, '#3a2a1c'); p(3, 3, 10, 1, '#d9c49a');
      p(3 + sway, 12, 10, 1, '#3a2a1c'); p(4 + sway, 12, 8, 1, '#c9b484');
      p(2 + sway, 11, 2, 2, '#c23e48'); p(4 + sway, 11, 2, 2, '#d9a13c');
      p(10 + sway, 11, 2, 2, '#3f8fae'); p(12 + sway, 11, 1, 2, '#c9b484');
      /* little shell caught in net */
      p(8, 7, 2, 2, '#fff0d0'); p(9, 7, 1, 1, '#ffb1c8');
    },
    cart: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* handle */
      p(13, 6, 3, 2, '#241610'); p(13, 6, 3, 1, '#9a6238');
      p(15, 5, 1, 3, '#5a3520');
      /* cargo */
      p(3, 1, 6, 5, '#3a2a1c'); p(4, 2, 4, 4, '#d9b274');
      p(4, 2, 1, 4, '#f0d49a'); p(7, 3, 1, 3, '#a88250');
      p(5, 1, 2, 1, '#b98252'); p(5, 1, 1, 1, '#e0b878');
      p(9, 2, 4, 4, '#3a2118'); p(10, 2, 3, 3, '#a86a3a'); p(10, 2, 3, 1, '#dd9a5e');
      /* cart bed */
      p(1, 4, 13, 6, '#241610');
      p(2, 5, 11, 4, '#a86a3a');
      p(2, 5, 11, 1, '#e0a26a');
      p(2, 7, 11, 1, '#7a4a2c');
      p(2, 8, 11, 1, '#8a522c');
      p(3, 5, 1, 4, '#d99a62'); p(12, 5, 1, 4, '#6a4029');
      /* side rail */
      p(1, 4, 2, 5, '#3a2118'); p(12, 4, 2, 5, '#3a2118');
      /* wheel */
      var wy = 11;
      D(g, x + 9, y + wy, 4, '#141018');
      D(g, x + 9, y + wy, 3, '#3a2a22');
      D(g, x + 9, y + wy, 2, '#8a5a36');
      D(g, x + 9, y + wy, 1, '#d9a63e');
      p(9, wy - 3, 1, 7, '#3a2118'); p(6, wy, 7, 1, '#3a2118');
      p(9, wy - 2, 1, 1, '#e0b45a'); p(9, wy, 1, 1, '#fff0a8');
      /* small rear wheel */
      D(g, x + 4, y + 13, 2, '#141018'); D(g, x + 4, y + 13, 1, '#6a452a');
      p(3, 12, 1, 1, '#c9a46a');
    },
    stall: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var flut = Math.sin(t * 2.2 + x * 0.23) > 0.5 ? 1 : 0;
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* posts */
      p(0, 4, 2, 12, '#241610'); p(1, 4, 1, 11, '#9a6238');
      p(14, 4, 2, 12, '#241610'); p(14, 4, 1, 11, '#7a4a2c');
      /* striped awning with scalloped edge */
      for (var i = 0; i < 16; i++) {
        var col = (Math.floor(i / 3) % 2) ? '#f4e8cc' : '#b8404a';
        p(i, 1, 1, 4, col);
        if (i % 3 !== 0) p(i, 5 + ((i + flut) % 3 === 0 ? 1 : 0), 1, 1, col);
      }
      p(0, 0, 16, 1, '#241410');
      p(1, 1, 14, 1, '#f08a7a');
      p(1, 1, 14, 1, '#ffffff');
      p(0, 1, 16, 1, '#241410');
      p(0, 4, 16, 1, '#2a1810');
      /* colors re-overlaid below top outline to retain stripes */
      for (var s = 1; s < 15; s++) {
        var sc = (Math.floor(s / 3) % 2) ? '#f4e8cc' : '#b8404a';
        p(s, 2, 1, 2, sc);
        if (s % 3 !== 0) p(s, 5 + ((s + flut) % 3 === 0 ? 1 : 0), 1, 1, sc);
      }
      /* counter */
      p(1, 9, 14, 4, '#241610');
      p(2, 9, 12, 2, '#c98b55');
      p(2, 9, 12, 1, '#f0b878');
      p(2, 11, 12, 1, '#8a5a36');
      p(2, 12, 12, 3, '#7a4a2c');
      p(3, 12, 1, 3, '#5a3520'); p(8, 12, 1, 3, '#5a3520'); p(12, 12, 1, 3, '#5a3520');
      /* wares: fruit, greens, bread */
      D(g, x + 4, y + 8, 2, '#3a2418'); D(g, x + 4, y + 8, 1, '#e8543e');
      p(3, 7, 1, 1, '#ff9a7a');
      D(g, x + 8, y + 8, 2, '#2a4a2c'); p(7, 7, 2, 2, '#5fae5a'); p(8, 7, 1, 1, '#a8e07a');
      p(11, 8, 3, 2, '#5a3520'); p(11, 7, 3, 2, '#d99a52'); p(12, 7, 1, 1, '#ffe0a0');
      /* little price board */
      p(13, 10, 2, 2, '#f4e8cc'); p(13, 10, 2, 1, '#b8404a');
      /* hanging lantern */
      p(7, 6, 2, 2, '#2a1c14'); p(7, 6, 1, 1, lit ? '#fff6c4' : '#ffe07a');
    },
    boat: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var bob = Math.sin(t * 1.6 + x * 0.13) > 0.25 ? -1 : 0;
      /* water ripples and shadow */
      E(g, x + 8, y + 13, 7, 2, '#17323c');
      var rp = Math.floor(t * 4 + x) % 2;
      p(1, 14, 4, 1, '#4a9ec0'); p(10 + rp, 14, 4, 1, '#3a8aae');
      p(3, 15, 3, 1, '#8fd8e8'); p(11 - rp, 15, 2, 1, '#6fc4dc');
      var oy = bob;
      /* oar resting across */
      L(g, x + 11, y + 4 + oy, x + 15, y + 7 + oy, '#3a2118');
      L(g, x + 11, y + 4 + oy, x + 14, y + 7 + oy, '#d9a26a');
      p(14, 6 + oy, 2, 3, '#9a6238');
      /* hull */
      p(0, 7 + oy, 16, 7, '#241610');
      p(1, 7 + oy, 14, 2, '#d99a62');
      p(1, 7 + oy, 14, 1, '#f4c088');
      p(2, 8 + oy, 12, 1, '#a86a3a');
      p(1, 9 + oy, 14, 3, '#8a522c');
      p(2, 9 + oy, 12, 1, '#6a4029');
      p(2, 11 + oy, 12, 2, '#6a4029');
      p(3, 12 + oy, 10, 1, '#4a2c1c');
      p(1, 9 + oy, 2, 2, '#c98b55'); p(13, 9 + oy, 1, 2, '#5a3520');
      /* inner seats and cargo */
      p(4, 6 + oy, 2, 2, '#5a3520'); p(10, 6 + oy, 2, 2, '#5a3520');
      p(7, 5 + oy, 4, 3, '#3a2a1c'); p(8, 6 + oy, 2, 2, '#c9a46a');
      /* rope coil at bow */
      p(2, 6 + oy, 3, 2, '#3a2a1c'); p(2, 6 + oy, 2, 1, '#d9c49a');
      p(13, 13 + oy, 1, 1, '#ffd05a');
    },
    fence: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      /* grass tufts and base */
      p(0, 14, 16, 2, '#2f6b45');
      p(1, 13, 3, 1, '#3f9c56'); p(12, 14, 3, 1, '#63c46a');
      /* posts */
      p(2, 3, 4, 13, '#241610'); p(3, 4, 2, 11, '#9a6238'); p(3, 4, 1, 10, '#d99a62');
      p(10, 3, 4, 13, '#241610'); p(11, 4, 2, 11, '#8a522c'); p(11, 4, 1, 10, '#c98b55');
      p(2, 2, 4, 2, '#3a2118'); p(3, 2, 2, 1, '#e0a26a');
      p(10, 2, 4, 2, '#3a2118'); p(11, 2, 2, 1, '#c98b55');
      /* rails span tile cleanly */
      p(0, 6, 16, 3, '#241610');
      p(0, 6, 16, 1, '#c98b55'); p(0, 7, 16, 1, '#8a522c');
      p(0, 10, 16, 3, '#241610');
      p(0, 10, 16, 1, '#b87c48'); p(0, 11, 16, 1, '#7a4a2c');
      /* rail end joins */
      p(0, 6, 1, 2, '#e0a26a'); p(15, 10, 1, 2, '#4a2c1c');
      /* nails and moss */
      p(3, 7, 1, 1, '#3a2118'); p(11, 7, 1, 1, '#3a2118');
      p(3, 11, 1, 1, '#3a2118'); p(11, 11, 1, 1, '#3a2118');
      p(4, 13, 2, 2, '#3f7d56'); p(10, 13, 2, 1, '#356b4c');
      p(7, 8, 2, 1, '#4a2c1c');
      if (Math.sin(t * 1.4 + x) > 0.85) p(5, 5, 1, 1, '#98dc80');
    },
    well: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var bob = Math.floor(t * 2 + x) % 2;
      var rp = Math.floor(t * 3 + x) % 2;
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* stone ring */
      p(1, 8, 14, 8, '#141a2c');
      p(2, 8, 12, 6, '#5c6b82');
      p(2, 8, 12, 2, '#93a2b8');
      p(3, 8, 10, 1, '#c8d4e6');
      p(3, 11, 4, 3, '#73829a'); p(9, 11, 4, 3, '#46546c');
      p(5, 10, 1, 4, '#2e3a50'); p(10, 10, 1, 4, '#2e3a50');
      p(2, 13, 12, 2, '#39465e'); p(3, 13, 10, 1, '#1e283c');
      p(2, 9, 1, 2, '#3f7d56');
      /* water hole */
      p(4, 7, 8, 4, '#141a2c');
      p(5, 7, 6, 3, '#1f5f80');
      p(5, 7, 6, 1, '#2f8fb0');
      p(6 + rp, 8, 2, 1, '#8fd8e8'); p(9 - rp, 9, 2, 1, '#5fb4cc');
      p(7, 7, 1, 1, '#d9fbff');
      /* posts and beam */
      p(1, 4, 2, 6, '#241610'); p(2, 4, 1, 6, '#9a6238');
      p(13, 4, 2, 6, '#241610'); p(13, 4, 1, 6, '#7a4a2c');
      p(3, 4, 10, 2, '#241610'); p(4, 4, 8, 1, '#c98b55');
      /* little shingled roof */
      p(1, 0, 14, 4, '#141a2c');
      p(2, 0, 12, 3, '#8a3a32');
      p(3, 0, 10, 1, '#c46448'); p(4, 1, 8, 1, '#a54838');
      p(2, 2, 12, 1, '#5f2622');
      p(5, 0, 1, 2, '#5f2622'); p(10, 0, 1, 2, '#5f2622');
      /* rope and bucket */
      p(7, 6, 2, 3, '#3a2a1c'); p(8, 6, 1, 3, '#d9c49a');
      var by = 8 + bob;
      p(5, by, 6, 4, '#241610');
      p(6, by, 4, 3, '#b07a46'); p(6, by, 1, 3, '#e0a870');
      p(6, by + 1, 4, 1, '#596680'); p(7, by - 1, 2, 1, '#3a2a1c');
      p(9, by, 1, 2, '#7a4a2c');
      if (lit) p(7, 6, 1, 1, '#ffe884');
    },
    fountain: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var ph = Math.floor(t * 6 + x) % 3;
      var rp = Math.floor(t * 3 + x) % 2;
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* basin */
      p(1, 8, 14, 7, '#141a2c');
      p(2, 9, 12, 5, '#56657c');
      p(2, 8, 12, 2, '#94a4ba');
      p(3, 8, 10, 1, '#d0dcec');
      p(2, 10, 12, 1, '#71819a');
      p(3, 12, 4, 1, '#3c4a60'); p(9, 12, 4, 1, '#3c4a60');
      p(2, 13, 12, 2, '#2e3a50');
      /* water surface */
      p(4, 8, 8, 2, '#2f8fb0');
      p(4, 8, 8, 1, '#5fc4dc');
      p(5 + rp, 9, 2, 1, '#c8f8ff'); p(9 - rp, 8, 2, 1, '#9fe6f4');
      /* pedestal and upper bowl */
      p(6, 5, 4, 5, '#1c263a');
      p(7, 5, 2, 4, '#8fa0b8'); p(7, 5, 1, 4, '#c8d4e6');
      p(4, 3, 8, 3, '#141a2c');
      p(5, 3, 6, 2, '#b4c2d6');
      p(5, 3, 6, 1, '#eef4ff');
      p(6, 4, 4, 1, '#4f8fae');
      p(5, 4, 2, 1, '#9fe6f4');
      /* central spout */
      p(7, 1, 2, 3, '#1c263a'); p(8, 1, 1, 2, '#c8d4e6');
      p(7, 0, 2, 2, '#9fe6f4'); p(8, 0, 1, 1, '#ffffff');
      /* falling streams */
      p(4 - ph, 4 + ph, 1, 2, '#bff4ff'); p(11 + ph, 4 + ph, 1, 2, '#9fe6f4');
      p(3 - ph, 7 + (ph % 2), 2, 1, '#d9fbff'); p(12 + ph, 7 + ((ph + 1) % 2), 2, 1, '#bff4ff');
      p(6, 5, 1, 1, '#d9fbff'); p(10, 5, 1, 1, '#bff4ff');
      /* sparkles */
      if (ph === 0) p(8, 0, 1, 1, '#ffffff');
      if (ph === 1) { p(3, 2, 1, 1, '#ffffff'); p(13, 3, 1, 1, '#d9fbff'); }
      if (lit) p(5, 0, 1, 1, '#fff6c4');
    },
    flower: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var sway = Math.sin(t * 1.9 + x * 0.31) > 0.4 ? 1 : (Math.sin(t * 1.9 + x * 0.31) < -0.5 ? -1 : 0);
      /* soil/leaf bed */
      E(g, x + 8, y + 13, 6, 2, '#1d4a31');
      p(3, 12, 10, 3, '#2f6b45');
      p(4, 13, 8, 2, '#3f8a50');
      p(5, 13, 3, 1, '#64bd66');
      /* stems */
      p(4, 7, 1, 6, '#2a7544'); p(8, 6, 1, 7, '#2a7544'); p(12, 8, 1, 5, '#2a7544');
      p(4, 10, 2, 1, '#4fa45e'); p(8, 9, 2, 1, '#4fa45e'); p(10, 11, 2, 1, '#4fa45e');
      /* blossoms */
      var fx = [4 + sway, 8 + sway, 12 - sway];
      var fy = [5, 4, 6];
      var cols = [
        ['#b8404a', '#f06a68', '#ffd0c0'],
        ['#d9a13c', '#ffe07a', '#fff6c4'],
        ['#7a5ab0', '#b08ad8', '#e8d8ff']
      ];
      for (var i = 0; i < 3; i++) {
        var bx = x + fx[i], by = y + fy[i];
        P(g, bx - 2, by, 5, 1, '#241610');
        P(g, bx, by - 2, 1, 5, '#241610');
        P(g, bx - 1, by - 1, 3, 3, cols[i][0]);
        P(g, bx, by - 1, 1, 1, cols[i][1]);
        P(g, bx - 1, by, 1, 1, cols[i][1]);
        P(g, bx, by, 1, 1, cols[i][2]);
      }
      /* tiny white flowers */
      p(6, 9 + (sway > 0 ? 1 : 0), 1, 1, '#fff8e0'); p(6, 10, 1, 1, '#ffd05a');
      p(10, 8 - (sway < 0 ? 1 : 0), 1, 1, '#ffb1c8');
      /* grass tips */
      p(2, 12, 1, 2, '#64bd66'); p(13, 12, 1, 2, '#4fae60');
    },
    tree: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var sway = Math.sin(t * 1.25 + x * 0.17) > 0.45 ? 1 : (Math.sin(t * 1.25 + x * 0.17) < -0.55 ? -1 : 0);
      E(g, x + 8, y + 13, 6, 2, '#132532');
      /* roots and trunk */
      p(4, 14, 8, 2, '#3a2118'); p(5, 14, 6, 1, '#6a4029');
      p(6, 8, 4, 7, '#241610');
      p(7, 8, 2, 6, '#6b4429'); p(7, 8, 1, 5, '#9a6238');
      p(6, 11, 1, 2, '#4a2c1c'); p(10, 10, 1, 3, '#3a2118');
      p(5, 2, 1, 2, '#3a2118'); p(10, 3, 1, 2, '#3a2118');
      /* canopy outline */
      D(g, x + 8 + sway, y + 6, 6, '#123024');
      D(g, x + 5 + sway, y + 6, 4, '#123024');
      D(g, x + 11, y + 6, 4, '#123024');
      D(g, x + 8 + sway, y + 6, 5, '#1a4c34');
      D(g, x + 5 + sway, y + 6, 3, '#266b42');
      D(g, x + 11, y + 6, 3, '#1f5a3a');
      D(g, x + 7 + sway, y + 4, 3, '#358a4e');
      D(g, x + 6 + sway, y + 4, 2, '#4fae60');
      p(6 + sway, 2, 3, 1, '#64bd66'); p(5 + sway, 3, 1, 1, '#98dc80');
      p(9 + sway, 3, 2, 1, '#7fd086'); p(11, 5, 1, 1, '#3f9c56');
      p(3 + sway, 6, 2, 2, '#2a7544'); p(8, 8, 3, 1, '#1a4c34');
      /* tiny fruit */
      p(10, 7, 1, 1, '#ff8fb0'); p(5 + sway, 5, 1, 1, '#ffd05a');
      p(7, 3, 1, 1, '#fff0a0');
      if (lit) p(9 + sway, 2, 1, 1, '#b8f4a0');
    },
    bush: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var sway = Math.sin(t * 1.7 + x * 0.27) > 0.45 ? 1 : 0;
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* dark silhouette */
      D(g, x + 5, y + 9, 4, '#123024');
      D(g, x + 11, y + 9, 4, '#123024');
      D(g, x + 8, y + 7, 5, '#123024');
      p(2, 12, 12, 2, '#123024');
      /* leafy layers */
      D(g, x + 5, y + 9, 3, '#1f5a3a');
      D(g, x + 11, y + 9, 3, '#1c5036');
      D(g, x + 8 + sway, y + 7, 4, '#2e7d4a');
      D(g, x + 6 + sway, y + 7, 3, '#3f9c56');
      D(g, x + 11, y + 8, 2, '#2e7d4a');
      p(5 + sway, 5, 3, 2, '#64bd66'); p(6 + sway, 4, 2, 1, '#98dc80');
      p(10, 7, 2, 1, '#4fae60');
      p(3, 9, 2, 1, '#2a7544'); p(9, 10, 2, 1, '#1a4c34'); p(12, 10, 2, 1, '#1a4c34');
      p(7, 12, 1, 1, '#3a8a50'); p(10, 13, 1, 1, '#3f8a50');
      /* blossoms / berries */
      p(4, 8, 1, 1, '#ff8fb0'); p(4, 9, 1, 1, '#c23e58');
      p(9, 6 + (sway ? 1 : 0), 1, 1, '#ffe07a'); p(10, 11, 1, 1, '#ff8fb0');
      p(7, 9, 1, 1, '#fff0d0'); p(13, 8, 1, 1, '#ffd05a');
      if (lit) p(6 + sway, 4, 1, 1, '#d9ffb0');
    },
    rock: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var pulse = 0.5 + 0.5 * Math.sin(t * 2.1 + x * 0.13);
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* boulder outline */
      p(2, 4, 12, 11, '#141a2c');
      p(4, 2, 9, 3, '#141a2c');
      p(1, 6, 2, 7, '#141a2c'); p(13, 6, 2, 7, '#141a2c');
      /* rock mass */
      p(3, 5, 10, 9, '#5c6b82');
      p(5, 3, 7, 2, '#74839a');
      p(2, 7, 2, 5, '#4a5870'); p(12, 7, 2, 5, '#3d4a60');
      p(3, 5, 4, 2, '#8f9eb4');
      p(5, 3, 4, 1, '#b8c6d8');
      p(4, 5, 2, 1, '#d9e2f0');
      p(9, 4, 3, 2, '#63738c');
      p(10, 7, 3, 6, '#46546c');
      p(3, 10, 4, 3, '#4f5e76');
      p(6, 8, 1, 2, '#2e3a50'); p(7, 9, 2, 1, '#2e3a50');
      /* cracks */
      p(9, 6, 1, 3, '#2e3a50'); p(8, 8, 1, 2, '#2e3a50');
      /* moss */
      p(3, 12, 4, 2, '#2f6b45'); p(3, 12, 3, 1, '#3f7d56');
      p(10, 11, 3, 2, '#356b4c'); p(11, 12, 2, 1, '#4f9a5c');
      p(5, 4, 1, 1, '#63c46a');
      /* mineral glint */
      if (pulse > 0.55) { p(8, 6, 1, 1, '#9ff4ff'); p(7, 7, 1, 1, '#d9fdff'); }
      if (pulse > 0.82) p(9, 5, 1, 1, '#ffffff');
    },
    post: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 5, 2, '#132532');
      /* grass and stones */
      p(3, 14, 10, 2, '#2f6b45'); p(4, 14, 3, 1, '#4f9e5c'); p(10, 15, 2, 1, '#3f8a50');
      /* post */
      p(5, 1, 6, 15, '#241610');
      p(6, 2, 4, 13, '#8a5a36');
      p(6, 2, 1, 12, '#d99a62');
      p(9, 3, 1, 11, '#5a3822');
      p(7, 6, 2, 1, '#9a6238'); p(8, 10, 1, 2, '#5a3822');
      /* cap */
      p(4, 0, 8, 3, '#241610');
      p(5, 1, 6, 2, '#b87c48'); p(5, 1, 6, 1, '#eab47c');
      p(4, 2, 8, 1, '#6a4029');
      p(7, 0, 2, 1, '#3a2118');
      /* iron bands */
      p(5, 5, 6, 2, '#1a2030'); p(6, 5, 4, 1, '#8a97ad');
      p(5, 11, 6, 2, '#1a2030'); p(6, 11, 4, 1, '#6c7a92');
      p(6, 5, 1, 1, '#d9e2f0'); p(9, 11, 1, 1, '#aebbd0');
      /* rope coil and hook */
      p(4, 7, 8, 2, '#3a2a1c'); p(5, 7, 5, 1, '#d9c49a'); p(6, 8, 3, 1, '#b9a678');
      p(11, 3, 2, 1, '#3a3f52'); p(12, 4, 1, 3, '#5c6b82'); p(11, 6, 2, 1, '#9aa9bc');
      /* small hanging charm or lantern ring */
      p(11, 7, 2, 2, '#2a1c14'); p(11, 7, 1, 1, lit ? '#ffe884' : '#c9a45a');
    },
    laundry: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var sway = Math.sin(t * 2.1 + x * 0.23) > 0.35 ? 1 : (Math.sin(t * 2.1 + x * 0.23) < -0.45 ? -1 : 0);
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* pole left */
      p(0, 1, 2, 14, '#241610'); p(1, 2, 1, 12, '#9a6238');
      p(0, 0, 3, 2, '#b87c48');
      /* line */
      p(2, 2, 14, 1, '#d9c49a'); p(2, 3, 14, 1, '#7a6a52');
      L(g, x + 2, y + 2, x + 8, y + 4, '#d9c49a');
      L(g, x + 8, y + 4, x + 15, y + 2, '#d9c49a');
      /* white shirt */
      p(2, 4, 5, 1, '#241610'); p(3, 5, 3, 5, '#241610');
      p(3, 5, 3, 4, '#f0ecdf'); p(3, 5, 1, 4, '#ffffff');
      p(2, 6 + (sway < 0 ? 1 : 0), 1, 2, '#d9d4c4'); p(6, 6 + (sway < 0 ? 1 : 0), 1, 2, '#d9d4c4');
      p(4, 9 + (sway < 0 ? 1 : 0), 1, 1, '#c9c4b4');
      p(4, 4, 1, 1, '#6a4029');
      /* blue cloth */
      p(8, 4, 4, 1, '#241610'); p(9, 5, 3, 6, '#241610');
      p(9, 5, 3, 5, '#3f7fae'); p(9, 5, 1, 5, '#7fb8dc');
      p(9, 9 + (sway > 0 ? 1 : 0), 2, 1, '#2a5e88');
      p(10, 4, 1, 1, '#6a4029');
      /* red kerchief */
      p(12, 3, 3, 1, '#241610'); p(12, 4, 3, 4, '#241610');
      p(12, 4, 2, 3, '#c23e48'); p(12, 4, 1, 2, '#f06a68');
      p(12 + (sway > 0 ? 1 : 0), 7, 1, 1, '#c23e48');
      /* pins */
      p(3, 3, 1, 1, '#ffe08a'); p(9, 3, 1, 1, '#ffe08a'); p(13, 3, 1, 1, '#ffe08a');
      /* basket below */
      p(10, 11, 4, 4, '#241610'); p(11, 11, 2, 3, '#b98252');
      p(10, 12, 4, 1, '#7a4a2c'); p(11, 10, 2, 1, '#8a5a36');
    },
    garden: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      var sway = Math.sin(t * 1.6 + x * 0.29) > 0.45 ? 1 : 0;
      E(g, x + 8, y + 13, 7, 2, '#132532');
      /* soil bed */
      p(1, 5, 14, 10, '#241610');
      p(2, 6, 12, 8, '#5a3a26');
      p(2, 6, 12, 1, '#7a5034');
      p(2, 9, 12, 1, '#3f2718');
      p(2, 12, 12, 1, '#3f2718');
      p(3, 7, 3, 1, '#8a5a3c'); p(9, 10, 3, 1, '#8a5a3c');
      /* marker stake */
      p(2, 1, 2, 6, '#241610'); p(3, 1, 1, 5, '#c9a46a');
      p(1, 1, 4, 2, '#e8d2a0'); p(1, 1, 4, 1, '#fff2c8'); p(2, 2, 1, 1, '#8a5a3c');
      /* cabbages row */
      D(g, x + 5, y + 7, 2, '#1d4a31'); D(g, x + 5, y + 7, 1, '#5abf68');
      D(g, x + 10, y + 7, 2, '#1d4a31'); D(g, x + 10, y + 7, 1, '#6ccc72');
      p(4, 6, 1, 1, '#a8e88a'); p(9, 6, 1, 1, '#a8e88a');
      /* carrots row */
      p(4, 10, 2, 2, '#3f9c56'); p(4, 9, 1, 1, '#64bd66');
      p(6, 10, 1, 2, '#e8803a'); p(6, 11, 1, 1, '#ffb06a');
      p(10, 10, 2, 2, '#3f9c56'); p(11, 9, 1, 1, '#64bd66');
      /* tomatoes on vines */
      p(4, 13, 1, 1, '#c23e48'); p(5, 13, 1, 1, '#f06a58');
      p(9, 13, 1, 1, '#c23e48'); p(11, 13, 1, 1, '#ff9d2e');
      p(3, 12, 1, 1, '#3f9c56'); p(10, 12, 1, 1, '#3f9c56'); p(12, 12, 1, 1, '#4fae60');
      /* flowers / sprout */
      p(8 + sway, 13, 1, 1, '#ffe07a');
      p(13, 8, 1, 2, '#4fae60');
    },
    sack: function (g, x, y, t, lit) {
      function p(a, b, w, h, c) { P(g, x + a, y + b, w, h, c); }
      E(g, x + 8, y + 13, 6, 2, '#132532');
      /* plump body */
      p(3, 6, 10, 9, '#3a2a1c');
      p(2, 8, 12, 6, '#3a2a1c');
      p(4, 7, 8, 7, '#c9a268');
      p(3, 9, 10, 4, '#c9a268');
      p(4, 7, 2, 7, '#e8c88a');
      p(10, 8, 2, 5, '#9a7a4a');
      p(3, 12, 10, 2, '#a88758');
      p(4, 13, 8, 2, '#8a6a42');
      /* folds */
      p(5, 9, 1, 3, '#b08a56'); p(9, 8, 1, 4, '#8a6a42');
      p(7, 11, 2, 1, '#7a5a36');
      /* neck and tie */
      p(5, 4, 6, 3, '#3a2a1c');
      p(6, 4, 4, 2, '#e0c088');
      p(5, 3, 6, 2, '#d9b274'); p(5, 3, 6, 1, '#f4dca8');
      p(5, 4, 6, 1, '#7a4a2c');
      p(4, 4, 2, 1, '#c9a268');
      p(10, 3, 3, 1, '#9a6a3a'); p(11, 4, 2, 1, '#7a4a2c');
      /* stencil mark and patch */
      p(7, 10, 2, 1, '#7a5a36'); p(7, 11, 1, 2, '#7a5a36'); p(8, 12, 1, 1, '#7a5a36');
      p(4, 11, 2, 2, '#b08a56'); p(4, 11, 2, 1, '#d9b274');
      /* spilled grain */
      p(12, 14, 2, 1, '#e8c88a'); p(13, 13, 1, 1, '#ffd86a'); p(11, 15, 3, 1, '#b08a56');
    }
  };

  var PROP_NAMES = [
    'table', 'chair', 'wardrobe', 'shelf', 'bottle', 'forge', 'anvil', 'pew',
    'altar', 'candle', 'lamp', 'barrel', 'crate', 'plant', 'painting', 'book',
    'fireplace', 'partition', 'stairUp', 'stairDown', 'net', 'cart', 'stall',
    'boat', 'fence', 'well', 'fountain', 'flower', 'tree', 'bush', 'rock',
    'post', 'laundry', 'garden', 'sack'
  ];

  function prop(ctx, ev, x, y, t, lit) {
    if (!ctx || !ev) return false;
    var art = String(ev.art == null ? '' : ev.art);
    if (art !== 'prop') return false;
    var name = String(ev.prop == null ? '' : ev.prop);
    if (!has(PROP_PAINTERS, name)) return false;
    var px = Number(x), py = Number(y);
    if (!isFinite(px)) px = 0;
    if (!isFinite(py)) py = 0;
    var tt = Number(t);
    if (!isFinite(tt)) tt = 0;
    PROP_PAINTERS[name](ctx, Math.round(px), Math.round(py), tt, !!lit, ev);
    return true;
  }

  /* ------------------------------------------------------------------ *
   *  NPC styles
   * ------------------------------------------------------------------ */
  var HUMAN_STYLES = {
    guard: {
      skin: '#f0c49a', skinD: '#c9906a', hair: '#5a3a2c', hairD: '#352018',
      outfit: '#3d5f92', outfitL: '#6a90c4', outfitD: '#263e66', trim: '#d9b25c',
      pants: '#2b3450', pantsD: '#171d30', boot: '#3a2a2c', bootL: '#5c4038',
      hat: 'helm', extra: 'spearShield', arms: 'metal'
    },
    sailor: {
      skin: '#f2caa0', skinD: '#cc936c', hair: '#8a5a34', hairD: '#55321e',
      outfit: '#e8eef2', outfitL: '#ffffff', outfitD: '#b8c8d4', trim: '#2f5f9e',
      pants: '#2b4a72', pantsD: '#1a3254', boot: '#3a2a2c', bootL: '#5c4038',
      hat: 'sailor', extra: 'rope', arms: 'stripes', stripe: '#2f5f9e'
    },
    worker: {
      skin: '#e8b98a', skinD: '#bd8a62', hair: '#6a4029', hairD: '#3e2418',
      outfit: '#c9a268', outfitL: '#e8c88a', outfitD: '#8a6a42', trim: '#6a4029',
      pants: '#5a4a3a', pantsD: '#3a2e24', boot: '#33241c', bootL: '#5a4030',
      hat: 'cap', extra: 'tool', arms: 'plain'
    },
    merchant: {
      skin: '#f0c49a', skinD: '#c9906a', hair: '#3e2a22', hairD: '#231610',
      outfit: '#3f7a4e', outfitL: '#6cb07a', outfitD: '#285238', trim: '#e0b04a',
      pants: '#4a3a5a', pantsD: '#2f243c', boot: '#33241c', bootL: '#5a4030',
      hat: 'feather', extra: 'bag', arms: 'plain'
    },
    elder: {
      skin: '#eec49a', skinD: '#c08d66', hair: '#e3e6ef', hairD: '#a7afc4',
      outfit: '#6a4a8a', outfitL: '#9270b8', outfitD: '#432c5e', trim: '#e0c27a',
      pants: '#3f2a58', pantsD: '#2a1c3c', boot: '#3a2a2c', bootL: '#5c4038',
      hat: 'bun', lower: 'robe', extra: 'staffBlue', arms: 'plain'
    },
    priest: {
      skin: '#f4caa0', skinD: '#ca946c', hair: '#6a4a34', hairD: '#3e2a1e',
      outfit: '#efe4c8', outfitL: '#fff8e0', outfitD: '#c2b184', trim: '#d9b25c',
      pants: '#b8a680', pantsD: '#8a7a58', boot: '#4a3a2c', bootL: '#6a5642',
      hat: 'mitre', lower: 'robe', extra: 'amulet', arms: 'plain'
    },
    villager: {
      skin: '#f0c49a', skinD: '#c9906a', hair: '#7a4a2c', hairD: '#4a2c1c',
      outfit: '#7a9a52', outfitL: '#a8c97a', outfitD: '#4f6a34', trim: '#e0b04a',
      pants: '#5a4a38', pantsD: '#3a2e22', boot: '#3a2a22', bootL: '#5c4434',
      hat: 'none', extra: 'none', arms: 'plain', apron: true
    },
    smith: {
      skin: '#e6b688', skinD: '#b8865c', hair: '#2e201c', hairD: '#18100e',
      outfit: '#8a5a3c', outfitL: '#b98258', outfitD: '#55321e', trim: '#3a2118',
      pants: '#3a4052', pantsD: '#222636', boot: '#2a1c1a', bootL: '#4e3a34',
      hat: 'band', extra: 'hammer', arms: 'roll', beard: true, apron: true
    },
    fisher: {
      skin: '#f0c49a', skinD: '#c9906a', hair: '#c9c2b2', hairD: '#8a8478',
      outfit: '#d9a441', outfitL: '#f2c66b', outfitD: '#9c6e24', trim: '#2f6f9e',
      pants: '#2f4a66', pantsD: '#1c3048', boot: '#2a3a4a', bootL: '#4a5e70',
      hat: 'sailor', extra: 'rod', arms: 'plain'
    },
    maren: {
      skin: '#f0c49a', skinD: '#c28f68', hair: '#e3e6ef', hairD: '#a7afc4',
      outfit: '#4a3a86', outfitL: '#6d5cb4', outfitD: '#2e2458', trim: '#f1dfb2',
      pants: '#2e2458', pantsD: '#1b1738', boot: '#3a2a2c', bootL: '#5c4038',
      hat: 'bun', lower: 'robe', extra: 'crystalStaff', arms: 'plain', shawl: true
    }
  };
  var NPC_STYLE_NAMES = [
    'guard', 'sailor', 'worker', 'merchant', 'elder', 'priest', 'child',
    'villager', 'smith', 'fisher', 'maren', 'cat', 'dog'
  ];

  function drawHat(g, p, st, dir, hx, oy, phase) {
    var hat = st.hat;
    if (hat === 'helm') {
      /* steel helmet with nasal guard and small red crest */
      p(hx - 4, oy - 21, 8, 2, '#1c2336');
      p(hx - 3, oy - 21, 6, 2, '#9aa9bc');
      p(hx - 2, oy - 21, 3, 1, '#e0e8f2');
      p(hx - 4, oy - 19, 8, 2, '#5c6b82');
      p(hx - 4, oy - 19, 8, 1, '#c8d4e6');
      p(hx - 1, oy - 19, 2, 2, '#8a97ad');
      p(hx - 1, oy - 18, 2, 1, '#d9e2f0');
      if (dir === 'down' || dir === 'left' || dir === 'right') {
        p(hx - 4, oy - 17, 1, 2, '#5c6b82');
        p(hx + 3, oy - 17, 1, 2, '#46536a');
      }
      if (dir === 'up') {
        p(hx - 3, oy - 18, 6, 2, '#5c6b82');
        p(hx - 2, oy - 18, 3, 1, '#8a97ad');
      }
      p(hx - 1, oy - 23, 2, 2, '#b8404a');
      p(hx, oy - 23, 1, 2, '#f06a68');
      return;
    }
    if (hat === 'sailor') {
      var capC = '#2f6f9e', capL = '#6fb5d8', capD = '#1f4a72';
      if (st === HUMAN_STYLES.fisher) { capC = '#2f6f9e'; capL = '#7fc0dc'; }
      p(hx - 4, oy - 21, 8, 2, '#141a2c');
      p(hx - 3, oy - 21, 6, 2, capC);
      p(hx - 2, oy - 21, 3, 1, capL);
      p(hx - 4, oy - 19, 8, 2, '#141a2c');
      p(hx - 3, oy - 19, 7, 1, '#f0ecdf');
      p(hx - 4, oy - 18, 8, 1, capD);
      if (dir === 'left' || dir === 'right' || dir === 'down') {
        p(hx + (dir === 'left' ? -5 : 3), oy - 18, 2, 1, capD);
      }
      return;
    }
    if (hat === 'cap') {
      p(hx - 4, oy - 20, 8, 2, '#241610');
      p(hx - 3, oy - 20, 6, 2, '#8a5a3c');
      p(hx - 2, oy - 20, 3, 1, '#b98258');
      p(hx + (dir === 'left' ? -4 : (dir === 'right' ? 2 : -3)), oy - 18, 4, 1, '#5a3822');
      p(hx - 1, oy - 20, 1, 1, '#ffe08a');
      return;
    }
    if (hat === 'feather') {
      p(hx - 5, oy - 20, 10, 2, '#241410');
      p(hx - 4, oy - 20, 8, 2, '#5a3a5e');
      p(hx - 3, oy - 20, 4, 1, '#8a5a8e');
      p(hx - 4, oy - 18, 8, 1, '#3e2842');
      p(hx - 3, oy - 19, 6, 1, '#d9b25c');
      p(hx + 3, oy - 23, 2, 4, '#b8404a');
      p(hx + 4, oy - 23, 1, 3, '#f06a68');
      p(hx + 2, oy - 22, 1, 2, '#8a2a3a');
      p(hx - 1, oy - 18, 2, 1, '#e0b04a');
      return;
    }
    if (hat === 'mitre') {
      p(hx - 3, oy - 22, 6, 4, '#141a2c');
      p(hx - 2, oy - 23, 4, 1, '#141a2c');
      p(hx - 2, oy - 22, 4, 3, '#f4ecd0');
      p(hx - 1, oy - 22, 2, 3, '#fffbe8');
      p(hx - 3, oy - 19, 6, 2, '#d9b25c');
      p(hx - 2, oy - 19, 4, 1, '#fff0a8');
      p(hx, oy - 21, 1, 2, '#d9b25c');
      p(hx - 1, oy - 20, 3, 1, '#c8943a');
      return;
    }
    if (hat === 'band') {
      p(hx - 4, oy - 19, 8, 1, '#a83a32');
      p(hx + (dir === 'left' ? -4 : 3), oy - 19, 1, 3, '#a83a32');
      return;
    }
    if (hat === 'bun') {
      p(hx - 3, oy - 20, 6, 2, st.hair);
      p(hx - 2, oy - 20, 3, 1, '#ffffff');
      p(hx + 1, oy - 20, 2, 1, st.hairD);
      p(hx - 2, oy - 23, 4, 3, '#141a2c');
      p(hx - 1, oy - 23, 3, 2, st.hair);
      p(hx - 1, oy - 23, 1, 1, '#ffffff');
      if (st === HUMAN_STYLES.maren) {
        p(hx - 4, oy - 18, 8, 1, '#d9b25c');
        p(hx + (dir === 'left' ? -4 : 3), oy - 18, 1, 1, '#8ff0ff');
      }
      return;
    }
    /* plain hair top */
    p(hx - 3, oy - 20, 6, 2, st.hair);
    p(hx - 2, oy - 20, 3, 1, st.hairD === st.hair ? st.hair : st.hair);
  }

  function drawHuman(g, cx, by, style, ev, t, opts) {
    var st = HUMAN_STYLES[style] || HUMAN_STYLES.villager;
    var dir = opts.dir || 'down';
    var oy = opts.bob || 0;
    var phase = opts.phase || 0;
    var seated = !!opts.seated;
    var working = !!opts.working;
    var walk = opts.walk || 0;
    var work = working ? Math.sin(t * 5.6 + phase) : 0;
    var workBeat = working ? (Math.floor(t * 5.6 + phase) % 2) : 0;
    var flip = dir === 'left';
    var O = '#141a2c';
    var skin = st.skin, skinD = st.skinD;
    var eyeOpen = !blinkAt(t, phase);

    function p(dx, dy, w, h, c) {
      var gx = flip ? cx - dx - w : cx + dx;
      P(g, gx, by + dy + (opts.ground || 0), w, h, c);
    }

    /* ground shadow */
    if (dir === 'left' || dir === 'right') {
      P(g, cx - 5, by - 1 + (opts.ground || 0), 11, 2, '#132b38');
      P(g, cx - 3, by + 1 + (opts.ground || 0), 6, 1, '#132b38');
    } else {
      P(g, cx - 6, by - 1 + (opts.ground || 0), 12, 2, '#132b38');
      P(g, cx - 3, by + 1 + (opts.ground || 0), 6, 1, '#132b38');
    }

    if (seated) {
      drawSeatedHuman(g, p, st, style, dir, oy, phase, work, workBeat, eyeOpen, ev, t, opts);
      return;
    }

    /* ---------------- standing legs / robe ---------------- */
    var ll = (walk && (Math.floor(t * 7 + phase) % 2) === 0) ? -1 : 0;
    var rl = (walk && (Math.floor(t * 7 + phase) % 2) === 1) ? -1 : 0;
    var skirt = st.lower === 'robe';
    if (skirt) {
      /* long robe skirt with hem trim and folds */
      p(-5, -7, 10, 7, O);
      p(-4, -6, 8, 5, st.outfit);
      p(-4, -6, 2, 5, st.outfitL);
      p(2, -6, 2, 5, st.outfitD);
      p(-5, -2, 10, 3, O);
      p(-4, -2, 8, 2, st.outfitD);
      p(-4, -1, 8, 1, st.trim);
      p(-2, -5, 1, 4, st.outfitD); p(1, -5, 1, 4, st.outfitD);
      if (walk) { p(-4, -1 + ll, 2, 2, st.boot); p(2, -1 + rl, 2, 2, st.boot); }
      else { p(-4, -1, 3, 1, st.boot); p(1, -1, 3, 1, st.boot); }
    } else {
      /* trousers and boots */
      p(-4, -7, 3, 4, O); p(1, -7, 3, 4, O);
      p(-4, -6 + ll, 2, 3, st.pants); p(1, -6 + rl, 2, 3, st.pants);
      p(-4, -6 + ll, 1, 2, st.pantsD === st.pants ? st.pants : st.pants);
      p(-4, -3 + ll, 3, 3, O); p(1, -3 + rl, 3, 3, O);
      p(-4, -3 + ll, 2, 2, st.boot); p(1, -3 + rl, 2, 2, st.boot);
      p(-4, -3 + ll, 2, 1, st.bootL); p(1, -3 + rl, 2, 1, st.bootL);
      if (dir === 'left' || dir === 'right') {
        p(3, -3 + rl, 1, 2, st.boot); p(-5, -3 + ll, 1, 2, st.boot);
      }
    }

    /* ---------------- side view ---------------- */
    if (dir === 'left' || dir === 'right') {
      /* back arm */
      p(-4, -12 + oy, 2, 5, O);
      p(-4, -11 + oy, 1, 4, st.arms === 'metal' ? '#5c6b82' : st.outfitD);
      /* torso */
      p(-3, -13 + oy, 7, 8, O);
      p(-2, -12 + oy, 5, 6, st.outfit);
      p(-2, -12 + oy, 1, 5, st.outfitL);
      p(2, -11 + oy, 1, 4, st.outfitD);
      if (st.arms === 'stripes' && st.stripe) {
        p(-1, -11 + oy, 4, 1, st.stripe);
        p(-1, -9 + oy, 4, 1, st.stripe);
      }
      if (st.shawl) {
        p(-3, -13 + oy, 7, 2, O); p(-2, -13 + oy, 6, 1, st.trim);
        p(-3, -11 + oy, 2, 3, st.trim); p(-3, -11 + oy, 1, 2, '#fff8e0');
      }
      if (st.apron) {
        p(0, -10 + oy, 4, 4, '#e8dcc8'); p(0, -10 + oy, 4, 1, '#fff8e8');
      }
      /* belt */
      p(-2, -8 + oy, 5, 1, st.trim);
      /* head */
      p(-3, -19 + oy, 7, 7, O);
      p(-2, -18 + oy, 5, 5, skin);
      p(-1, -18 + oy, 2, 1, '#f8d7b0');
      p(-2, -19 + oy, 4, 2, st.hair);
      p(-2, -19 + oy, 2, 1, st.hair);
      p(-3, -18 + oy, 2, 3, st.hairD);
      /* eye and nose */
      if (eyeOpen) p(2, -16 + oy, 1, 1, '#20233a');
      else p(2, -16 + oy, 1, 1, skinD);
      p(4, -15 + oy, 1, 1, skinD);
      p(2, -13 + oy, 2, 1, skinD);
      if (st.beard) { p(0, -14 + oy, 4, 2, '#2e201c'); p(1, -15 + oy, 2, 1, '#3a2a22'); }
      drawHat(g, p, st, dir, 0, oy, phase);

      /* front arm / working hand */
      var armY = -12 + oy;
      var handX = 1;
      if (working) {
        handX = 2 + (workBeat ? 1 : 0);
        armY = -11 + oy + (work > 0 ? 0 : 1);
      }
      p(0, armY, 3, 5, O);
      p(1, armY + 1, 2, 3, st.arms === 'metal' ? '#8a97ad' : (st.arms === 'roll' ? skin : st.outfitL));
      p(handX + 1, armY + 4, 2, 2, skin);
      p(handX + 1, armY + 5, 2, 1, skinD);
      if (st.arms === 'metal') { p(1, armY + 1, 2, 1, '#dbe4f0'); }
      if (st.arms === 'roll') { p(1, armY + 3, 2, 1, st.outfitD); }
      if (st.arms === 'stripes' && st.stripe) { p(1, armY + 2, 2, 1, st.stripe); }

      /* staves and long tools */
      drawHeldTool(g, p, st, style, dir, oy, work, workBeat, t, ev, opts, 3, 0);

      /* apron front flap */
      if (st.apron && style !== 'smith') {
        p(0, -8 + oy, 3, 3, '#e8dcc8');
        p(0, -8 + oy, 3, 1, '#fff8e8');
        p(1, -6 + oy, 2, 1, '#c9b494');
      } else if (style === 'smith') {
        p(-1, -11 + oy, 3, 5, '#6a4029');
        p(-1, -11 + oy, 1, 5, '#a06a42');
        p(0, -7 + oy, 2, 1, '#3a2118');
      }
      return;
    }

    /* ---------------- back view ---------------- */
    if (dir === 'up') {
      /* arms */
      p(-7, -12 + oy, 2, 5, O); p(5, -12 + oy, 2, 5, O);
      p(-6, -11 + oy, 1, 4, st.arms === 'metal' ? '#5c6b82' : st.outfitD);
      p(5, -11 + oy, 1, 4, st.arms === 'metal' ? '#46536a' : st.outfitD);
      p(-6, -8 + oy, 1, 2, skin); p(5, -8 + oy, 1, 2, skin);
      /* torso back */
      p(-5, -13 + oy, 10, 8, O);
      p(-4, -12 + oy, 8, 6, st.outfit);
      p(-4, -12 + oy, 2, 6, st.outfitL);
      p(2, -11 + oy, 2, 5, st.outfitD);
      if (st.arms === 'stripes' && st.stripe) {
        p(-3, -11 + oy, 6, 1, st.stripe);
        p(-3, -9 + oy, 6, 1, st.stripe);
      }
      if (st.shawl) {
        p(-5, -13 + oy, 10, 3, O); p(-4, -13 + oy, 8, 2, st.trim);
        p(-4, -13 + oy, 2, 2, '#fff8e0');
        p(-2, -10 + oy, 4, 2, st.trim);
      }
      p(-4, -8 + oy, 8, 1, st.trim);
      /* back of head / hair */
      p(-4, -19 + oy, 8, 7, O);
      p(-3, -18 + oy, 6, 5, st.hair);
      p(-2, -18 + oy, 3, 1, '#f4f4f4');
      p(-3, -14 + oy, 6, 2, skinD);
      p(2, -17 + oy, 2, 3, st.hairD);
      drawHat(g, p, st, dir, 0, oy, phase);
      /* back extras */
      if (style === 'guard') {
        p(-4, -11 + oy, 8, 6, '#141a2c');
        p(-3, -10 + oy, 6, 4, '#596680');
        p(-2, -10 + oy, 2, 3, '#8fa0b8');
        p(-1, -8 + oy, 2, 1, '#d9b25c');
      }
      if (style === 'merchant') {
        p(-3, -10 + oy, 6, 5, '#2a1810');
        p(-2, -10 + oy, 4, 4, '#b98252');
        p(-2, -10 + oy, 4, 1, '#e0a86a');
        p(0, -8 + oy, 1, 1, '#ffd05a');
      }
      if (st.apron) {
        p(-1, -13 + oy, 2, 2, '#e8dcc8');
        p(-4, -8 + oy, 8, 1, '#c9b494');
      }
      if (style === 'smith') {
        p(-4, -9 + oy, 8, 2, '#6a4029');
        p(2, -7 + oy, 1, 3, '#d9a63e');
      }
      drawHeldTool(g, p, st, style, dir, oy, work, workBeat, t, ev, opts, -1, 0);
      return;
    }

    /* ---------------- front view ---------------- */
    /* arms behind body */
    p(-7, -12 + oy, 2, 5, O); p(5, -12 + oy, 2, 5, O);
    p(-6, -11 + oy, 1, 4, st.arms === 'metal' ? '#5c6b82' : st.outfitD);
    p(5, -11 + oy, 1, 4, st.arms === 'metal' ? '#46536a' : st.outfitD);
    p(-6, -8 + oy, 1, 2, skin); p(5, -8 + oy, 1, 2, skin);
    /* torso */
    p(-5, -13 + oy, 10, 8, O);
    p(-4, -12 + oy, 8, 6, st.outfit);
    p(-4, -12 + oy, 2, 5, st.outfitL);
    p(2, -11 + oy, 2, 5, st.outfitD);
    if (st.arms === 'stripes' && st.stripe) {
      p(-3, -11 + oy, 6, 1, st.stripe);
      p(-3, -9 + oy, 6, 1, st.stripe);
    }
    if (st.shawl) {
      p(-5, -13 + oy, 10, 3, O);
      p(-4, -13 + oy, 8, 2, '#f1dfb2');
      p(-4, -13 + oy, 2, 2, '#fff4d2');
      p(-2, -12 + oy, 4, 1, '#d9b25c');
      p(-1, -11 + oy, 2, 2, '#ffd05a');
      p(-2, -10 + oy, 4, 2, '#f1dfb2');
    }
    if (st.apron) {
      p(-3, -10 + oy, 6, 4, '#e8dcc8');
      p(-3, -10 + oy, 6, 1, '#fff8e8');
      p(-2, -8 + oy, 4, 1, '#c9b494');
      p(-1, -9 + oy, 2, 1, '#d9b25c');
    }
    if (style === 'smith') {
      p(-2, -12 + oy, 4, 6, '#6a4029');
      p(-2, -12 + oy, 1, 6, '#a06a42');
      p(-1, -7 + oy, 2, 1, '#3a2118');
      p(-4, -12 + oy, 1, 4, skin);
      p(3, -12 + oy, 1, 4, skin);
    }
    if (style === 'guard') {
      p(-4, -12 + oy, 2, 2, '#8a97ad'); p(2, -12 + oy, 2, 2, '#5c6b82');
      p(-1, -11 + oy, 2, 3, '#d9b25c');
      p(0, -10 + oy, 1, 1, '#fff2b0');
    }
    if (style === 'priest') {
      p(-1, -11 + oy, 2, 5, '#d9b25c');
      p(-2, -9 + oy, 4, 2, '#d9b25c');
      p(0, -9 + oy, 2, 2, '#fff0a8');
      p(-2, -12 + oy, 4, 1, '#fff8e0');
    }
    if (style === 'merchant') {
      p(-1, -11 + oy, 2, 4, '#d9b25c');
      p(2, -10 + oy, 1, 2, '#ffd05a');
    }
    if (style === 'fisher') {
      p(-3, -11 + oy, 1, 4, '#f4dc9a'); p(3, -11 + oy, 1, 4, '#b88736');
    }
    if (style === 'worker' || style === 'villager') {
      p(-2, -9 + oy, 3, 2, st.outfitD);
      p(1, -9 + oy, 1, 2, st.trim);
    }
    p(-4, -8 + oy, 8, 1, st.trim);
    /* head */
    p(-4, -19 + oy, 8, 7, O);
    p(-3, -18 + oy, 6, 5, skin);
    p(-3, -18 + oy, 2, 1, '#f8d7b0');
    p(-3, -19 + oy, 5, 2, st.hair);
    p(-2, -19 + oy, 3, 1, st.hair === '#e3e6ef' ? '#ffffff' : st.hair);
    p(-4, -18 + oy, 1, 3, st.hairD); p(3, -18 + oy, 1, 2, st.hairD);
    /* eyes and mouth */
    if (eyeOpen) {
      p(-2, -16 + oy, 1, 2, '#20233a');
      p(1, -16 + oy, 1, 2, '#20233a');
      p(-2, -16 + oy, 1, 1, '#ffffff');
    } else {
      p(-2, -15 + oy, 1, 1, skinD);
      p(1, -15 + oy, 1, 1, skinD);
    }
    p(0, -14 + oy, 1, 1, skinD);
    p(-1, -13 + oy, 2, 1, skinD);
    if (st.beard) {
      p(-3, -14 + oy, 6, 2, '#2e201c');
      p(-2, -13 + oy, 4, 1, '#3a2a22');
      p(-1, -12 + oy, 2, 1, '#2e201c');
    }
    if (style === 'old' || style === 'elder') {
      p(-2, -15 + oy, 4, 1, '#c9b488');
    }
    if (style === 'fisher') {
      /* bushy beard / mustache and rosy cheeks */
      p(-3, -14 + oy, 6, 2, '#c9c2b2');
      p(-2, -13 + oy, 4, 1, '#a8a294');
      p(-3, -15 + oy, 1, 1, '#e8a090'); p(2, -15 + oy, 1, 1, '#e8a090');
    }
    if (style === 'child') {
      /* handled by compact child renderer elsewhere */
    }
    drawHat(g, p, st, dir, 0, oy, phase);
    drawHeldTool(g, p, st, style, dir, oy, work, workBeat, t, ev, opts, 0, 1);

    /* front hand gestures for working */
    if (working) {
      var hx = work > 0 ? 4 : 3;
      p(hx, -10 + oy, 2, 2, skin);
      p(hx, -9 + oy, 2, 1, skinD);
      if (style === 'merchant' || style === 'villager') {
        p(hx + 1, -12 + oy, 1, 2, '#ffd05a');
      }
    }
  }

  function drawSeatedHuman(g, p, st, style, dir, oy, phase, work, workBeat, eyeOpen, ev, t, opts) {
    var O = '#141a2c';
    var skin = st.skin, skinD = st.skinD;
    var breathing = Math.sin(t * 2.1 + phase) > 0.1 ? -1 : 0;
    var yo = oy + breathing;
    var working = !!opts.working;
    var gesture = !working && Math.sin(t * 1.7 + phase * 0.7) > 0.55 ? 1 : 0;
    if (dir === 'left' || dir === 'right') {
      /* seated profile on a stool: bent legs forward */
      p(-4, -5 + yo, 4, 4, O);
      p(-3, -4 + yo, 3, 3, st.lower === 'robe' ? st.outfit : st.pants);
      p(-2, -4 + yo, 1, 3, st.lower === 'robe' ? st.outfitL : st.pantsD);
      p(0, -5 + yo, 5, 4, O);
      p(1, -4 + yo, 4, 3, st.lower === 'robe' ? st.outfit : st.pants);
      p(1, -4 + yo, 4, 1, st.lower === 'robe' ? st.outfitL : st.pantsD);
      p(4, -3 + yo, 2, 2, O); p(5, -3 + yo, 1, 2, st.boot);
      p(0, -1 + yo, 5, 2, O); p(1, -1 + yo, 3, 1, st.boot);
      /* stool hint */
      p(-4, -2 + yo, 2, 3, '#3a2418'); p(2, -2 + yo, 2, 3, '#3a2418');
      p(-4, -2 + yo, 8, 1, '#8a5a36');
      /* torso */
      p(-3, -12 + yo, 7, 8, O);
      p(-2, -11 + yo, 5, 6, st.outfit);
      p(-2, -11 + yo, 1, 5, st.outfitL);
      p(2, -10 + yo, 1, 4, st.outfitD);
      if (st.shawl) {
        p(-3, -12 + yo, 7, 2, st.trim);
        p(-3, -10 + yo, 2, 3, st.trim);
        p(-3, -10 + yo, 1, 2, '#fff8e0');
      }
      if (st.apron) { p(0, -9 + yo, 4, 4, '#e8dcc8'); p(0, -9 + yo, 4, 1, '#fff8e8'); }
      if (style === 'smith') { p(-1, -10 + yo, 3, 5, '#6a4029'); p(-1, -10 + yo, 1, 5, '#a06a42'); }
      p(-2, -7 + yo, 5, 1, st.trim);
      /* head */
      p(-3, -18 + yo, 7, 7, O);
      p(-2, -17 + yo, 5, 5, skin);
      p(-2, -18 + yo, 4, 2, st.hair);
      p(-2, -18 + yo, 2, 1, '#ffffff');
      p(-3, -17 + yo, 2, 3, st.hairD);
      if (eyeOpen) p(2, -15 + yo, 1, 1, '#20233a'); else p(2, -15 + yo, 1, 1, skinD);
      p(4, -14 + yo, 1, 1, skinD);
      p(2, -12 + yo, 2, 1, skinD);
      if (st.beard) { p(0, -13 + yo, 4, 2, '#2e201c'); p(1, -14 + yo, 2, 1, '#3a2a22'); }
      if (style === 'fisher') { p(-2, -13 + yo, 5, 2, '#c9c2b2'); p(-1, -12 + yo, 3, 1, '#a8a294'); }
      drawHat(g, p, st, dir, 0, yo, phase);
      /* arm resting or gesturing */
      var armY = -10 + yo + (working ? (work > 0 ? -1 : 0) : 0);
      p(0, armY, 3, 4, O);
      p(1, armY + 1, 2, 2, st.arms === 'metal' ? '#8a97ad' : st.outfitL);
      var garm = (working && work > 0) || gesture ? 1 : 0;
      p(2 + garm, armY + 3 - (gesture && !working ? 1 : 0), 2, 2, skin);
      p(2 + garm, armY + 4 - (gesture && !working ? 1 : 0), 2, 1, skinD);
      drawHeldTool(g, p, st, style, dir, yo, work, workBeat, t, ev, opts, 3, 0);
      return;
    }
    /* seated front / back */
    var back = dir === 'up';
    /* stool legs */
    p(-5, -1 + yo, 2, 2, '#3a2418'); p(3, -1 + yo, 2, 2, '#3a2418');
    p(-4, -2 + yo, 8, 1, '#8a5a36');
    /* thighs and boots */
    p(-5, -5 + yo, 4, 4, O); p(1, -5 + yo, 4, 4, O);
    p(-4, -4 + yo, 3, 3, st.lower === 'robe' ? st.outfit : st.pants);
    p(1, -4 + yo, 3, 3, st.lower === 'robe' ? st.outfit : st.pants);
    p(-4, -4 + yo, 1, 2, st.lower === 'robe' ? st.outfitL : st.pantsD);
    p(3, -4 + yo, 1, 2, st.lower === 'robe' ? st.outfitD : st.pantsD);
    p(-5, -2 + yo, 3, 2, O); p(1, -2 + yo, 3, 2, O);
    p(-5, -2 + yo, 2, 1, st.boot); p(1, -2 + yo, 2, 1, st.boot);
    p(2, -2 + yo, 1, 1, st.bootL);
    if (st.lower === 'robe') {
      p(-4, -3 + yo, 8, 2, st.outfitD);
      p(-4, -2 + yo, 8, 1, st.trim);
    }
    /* arms */
    p(-7, -11 + yo, 2, 5, O); p(5, -11 + yo, 2, 5, O);
    p(-6, -10 + yo, 1, 4, st.arms === 'metal' ? '#5c6b82' : st.outfitD);
    p(5, -10 + yo, 1, 4, st.arms === 'metal' ? '#46536a' : st.outfitD);
    /* lap hand */
    if (!back) {
      var hx = working ? (work > 0 ? 2 : -2) : -1;
      var hy = -8 + yo - (gesture ? 1 : 0);
      p(hx, hy, 2, 2, skin);
      p(hx, hy + 1, 2, 1, skinD);
    }
    p(-6, -6 + yo, 1, 2, skin); p(5, -6 + yo, 1, 2, skin);
    /* torso */
    p(-5, -13 + yo, 10, 8, O);
    p(-4, -12 + yo, 8, 6, st.outfit);
    p(-4, -12 + yo, 2, 5, st.outfitL);
    p(2, -11 + yo, 2, 5, st.outfitD);
    if (back) {
      p(-3, -18 + yo, 6, 4, st.hair);
      p(-2, -18 + yo, 3, 1, '#f4f4f4');
      p(2, -17 + yo, 2, 3, st.hairD);
      if (style === 'merchant') { p(-3, -10 + yo, 6, 4, '#b98252'); p(-3, -10 + yo, 6, 1, '#e0a86a'); }
      if (st.shawl) { p(-4, -12 + yo, 8, 2, st.trim); }
    } else {
      if (st.arms === 'stripes' && st.stripe) {
        p(-3, -11 + yo, 6, 1, st.stripe); p(-3, -9 + yo, 6, 1, st.stripe);
      }
      if (st.shawl) {
        p(-4, -12 + yo, 8, 2, '#f1dfb2'); p(-4, -12 + yo, 2, 2, '#fff4d2');
        p(-2, -11 + yo, 4, 1, '#d9b25c'); p(-1, -10 + yo, 2, 2, '#ffd05a');
      }
      if (st.apron) {
        p(-3, -10 + yo, 6, 4, '#e8dcc8'); p(-3, -10 + yo, 6, 1, '#fff8e8');
        p(-2, -8 + yo, 4, 1, '#c9b494');
      }
      if (style === 'smith') { p(-2, -12 + yo, 4, 5, '#6a4029'); p(-2, -12 + yo, 1, 5, '#a06a42'); }
      if (style === 'guard') {
        p(-4, -12 + yo, 2, 2, '#8a97ad'); p(2, -12 + yo, 2, 2, '#5c6b82');
        p(-1, -11 + yo, 2, 3, '#d9b25c');
      }
      if (style === 'priest') {
        p(-1, -11 + yo, 2, 5, '#d9b25c'); p(-2, -9 + yo, 4, 2, '#d9b25c'); p(0, -9 + yo, 2, 2, '#fff0a8');
      }
    }
    p(-4, -8 + yo, 8, 1, st.trim);
    /* head */
    p(-4, -19 + yo, 8, 7, O);
    if (back) {
      p(-3, -18 + yo, 6, 5, st.hair);
      p(-2, -18 + yo, 3, 1, '#ffffff');
      p(-2, -14 + yo, 4, 2, skinD);
    } else {
      p(-3, -18 + yo, 6, 5, skin);
      p(-3, -18 + yo, 2, 1, '#f8d7b0');
      p(-3, -19 + yo, 5, 2, st.hair);
      p(-2, -19 + yo, 3, 1, st.hair === '#e3e6ef' ? '#ffffff' : st.hair);
      p(-4, -18 + yo, 1, 3, st.hairD); p(3, -18 + yo, 1, 2, st.hairD);
      if (eyeOpen) {
        p(-2, -16 + yo, 1, 2, '#20233a'); p(1, -16 + yo, 1, 2, '#20233a');
        p(-2, -16 + yo, 1, 1, '#ffffff');
      } else {
        p(-2, -15 + yo, 1, 1, skinD); p(1, -15 + yo, 1, 1, skinD);
      }
      p(0, -14 + yo, 1, 1, skinD); p(-1, -13 + yo, 2, 1, skinD);
      if (st.beard) { p(-3, -14 + yo, 6, 2, '#2e201c'); p(-2, -13 + yo, 4, 1, '#3a2a22'); }
      if (style === 'fisher') { p(-3, -14 + yo, 6, 2, '#c9c2b2'); p(-2, -13 + yo, 4, 1, '#a8a294'); }
    }
    drawHat(g, p, st, dir, 0, yo, phase);
    drawHeldTool(g, p, st, style, dir, yo, work, workBeat, t, ev, opts, back ? -1 : 0, back ? 0 : 1);
  }

  function drawHeldTool(g, p, st, style, dir, oy, work, workBeat, t, ev, opts, sideX, front) {
    var kind = st.extra;
    if (kind === 'spearShield') {
      /* spear */
      p(5, -21 + oy, 1, 18, '#3a2418');
      p(5, -21 + oy, 1, 5, '#b8c6d8');
      p(6, -20 + oy, 1, 3, '#e0e8f2');
      if (dir !== 'up' && front) {
        /* round shield */
        p(-7, -10 + oy, 5, 6, '#141a2c');
        p(-6, -9 + oy, 3, 4, '#8a5a3a');
        p(-5, -8 + oy, 2, 2, '#d9b25c');
        p(-5, -8 + oy, 1, 1, '#fff0a8');
      }
      return;
    }
    if (kind === 'rope') {
      p(-6, -9 + oy, 2, 2, '#d9c49a');
      p(-7, -8 + oy, 2, 1, '#b9a678');
      return;
    }
    if (kind === 'bag') {
      p(4, -8 + oy, 3, 4, '#2a1810');
      p(4, -8 + oy, 2, 3, '#c9a268');
      p(4, -8 + oy, 2, 1, '#e8c88a');
      p(5, -5 + oy, 1, 1, '#ffd05a');
      if (opts.working) {
        var hx = work > 0 ? 4 : 3;
        p(hx, -10 + oy, 2, 2, '#ffe07a');
      }
      return;
    }
    if (kind === 'tool') {
      if (opts.working) {
        var lift = work > 0 ? -3 : 0;
        p(4, -8 + oy + lift, 1, 7, '#3a2418');
        p(3, -9 + oy + lift, 4, 2, '#7c88a0');
        p(4, -9 + oy + lift, 2, 1, '#d8e2f0');
      } else {
        p(4, -9 + oy, 1, 9, '#3a2418');
        p(3, -10 + oy, 4, 2, '#8a97ad');
        p(4, -10 + oy, 2, 1, '#d8e2f0');
      }
      p(5, -4 + oy, 2, 1, '#5a3520');
      return;
    }
    if (kind === 'hammer') {
      var hy = opts.working ? (work > 0 ? -5 : 1) : -2;
      var hx = 4 + (dir === 'left' ? 0 : 0);
      p(hx, -8 + oy + hy, 1, 8, '#3a2418');
      p(hx, -8 + oy + hy, 1, 3, '#8a5a36');
      p(hx - 1, -10 + oy + hy, 4, 3, '#141a2c');
      p(hx - 1, -10 + oy + hy, 3, 2, '#8a97ad');
      p(hx, -10 + oy + hy, 2, 1, '#e0e8f2');
      p(hx + 1, -5 + oy + hy, 2, 2, st.skin || '#e6b688');
      if (opts.working && work > 0.6) {
        p(hx + 3, -9 + oy + hy, 1, 1, '#ffe07a');
        p(hx + 4, -7 + oy + hy, 1, 1, '#ff9d2e');
      }
      return;
    }
    if (kind === 'rod') {
      p(5, -18 + oy, 1, 17, '#5a3a24');
      p(5, -18 + oy, 1, 6, '#c9a46a');
      p(4, -17 + oy, 1, 1, '#d9c49a');
      p(3, -16 + oy, 1, 1, '#d9c49a');
      p(2, -15 + oy, 1, 1, '#d9c49a');
      p(1, -14 + oy, 1, 1, '#d9c49a');
      /* line and bobber */
      p(1, -13 + oy, 1, 7, '#e0dcc8');
      p(1, -14 + oy, 1, 1, '#c23e48');
      if (opts.working && work > 0.5) p(2, -9 + oy, 1, 1, '#9fe6f4');
      return;
    }
    if (kind === 'staffBlue' || kind === 'crystalStaff' || kind === 'amulet') {
      if (kind === 'amulet') {
        p(-2, -11 + oy, 4, 1, '#d9b25c');
        p(-1, -10 + oy, 2, 2, '#9ff4ff');
        p(0, -10 + oy, 1, 1, '#ffffff');
        return;
      }
      var staffX = style === 'maren' ? 5 : 5;
      p(staffX, -18 + oy, 2, 18, '#3a2418');
      p(staffX, -17 + oy, 1, 15, '#8a5a36');
      p(staffX, -6 + oy, 1, 3, '#b87c48');
      if (kind === 'crystalStaff') {
        var pulse = 0.5 + 0.5 * Math.sin(t * (opts.lit ? 3.4 : 2.6) + (opts.phase || 0));
        var c1 = opts.lit ? '#ffe884' : '#8ff0ff';
        var c2 = opts.lit ? '#fffbe8' : '#4fb6d4';
        p(staffX - 1, -21 + oy, 4, 1, c2);
        p(staffX, -22 + oy, 2, 1, c1);
        p(staffX - 1, -20 + oy, 4, 2, c1);
        p(staffX, -19 + oy, 2, 1, c2);
        p(staffX, -21 + oy, 1, 1, '#ffffff');
        if (pulse > 0.55) {
          p(staffX - 2, -19 + oy, 1, 1, c1);
          p(staffX + 3, -21 + oy, 1, 1, c1);
        }
      } else {
        var pulse2 = 0.5 + 0.5 * Math.sin(t * 2.8 + (opts.phase || 0));
        p(staffX, -19 + oy, 2, 2, '#c9a45a');
        p(staffX - 1, -20 + oy, 4, 2, '#8a97ad');
        p(staffX, -20 + oy, 2, 1, pulse2 > 0.5 ? '#9ff4ff' : '#4fb6d4');
        if (pulse2 > 0.65) p(staffX + 3, -20 + oy, 1, 1, '#bff6ff');
      }
      if (opts.working) {
        var gx = work > 0 ? 4 : 3;
        p(gx, -11 + oy, 2, 2, st.skin || '#f0c49a');
      }
      return;
    }
  }

  /* ---------------- child: compact 15px sprite ---------------- */
  function drawChild(g, cx, by, dir, ev, t, opts) {
    var phase = opts.phase || 0;
    var oy = opts.bob || 0;
    var seated = !!opts.seated;
    var working = !!opts.working;
    var walk = opts.walk || 0;
    var work = working ? Math.sin(t * 5.6 + phase) : 0;
    var flip = dir === 'left';
    var O = '#141a2c';
    var skin = '#f6d0a4', skinD = '#cc9c74', hair = '#8a5a2c', hairD = '#55341e';
    var outfit = '#e0743a', outfitL = '#ffa86a', outfitD = '#a84a22', trim = '#ffe08a';
    var pants = '#3f6a94', pantsD = '#284a6c', boot = '#4a3022', bootL = '#76503a';
    var eyeOpen = !blinkAt(t, phase + 1);
    function p(dx, dy, w, h, c) {
      var gx = flip ? cx - dx - w : cx + dx;
      P(g, gx, by + dy, w, h, c);
    }
    P(g, cx - 5, by - 1, 10, 2, '#132b38');
    var yo = oy + (seated ? 4 : 0) + (Math.sin(t * 2.1 + phase) > 0.1 ? -1 : 0);
    if (seated) {
      p(-4, -4 + oy, 3, 4, O); p(1, -4 + oy, 3, 4, O);
      p(-3, -3 + oy, 2, 3, pants); p(1, -3 + oy, 2, 3, pants);
      p(-4, -1 + oy, 3, 2, O); p(1, -1 + oy, 3, 2, O);
      p(-3, -1 + oy, 2, 1, boot); p(1, -1 + oy, 2, 1, boot);
    } else {
      var ll = (walk && (Math.floor(t * 8 + phase) % 2) === 0) ? -1 : 0;
      var rl = (walk && (Math.floor(t * 8 + phase) % 2) === 1) ? -1 : 0;
      p(-3, -4 + ll, 2, 4, O); p(1, -4 + rl, 2, 4, O);
      p(-3, -3 + ll, 1, 3, pants); p(1, -3 + rl, 1, 3, pants);
      p(-4, -2 + ll, 3, 2, O); p(1, -2 + rl, 3, 2, O);
      p(-4, -2 + ll, 2, 1, boot); p(1, -2 + rl, 2, 1, boot);
    }
    /* torso */
    p(-4, -11 + yo, 8, 7, O);
    p(-3, -10 + yo, 6, 5, outfit);
    p(-3, -10 + yo, 2, 4, outfitL);
    p(2, -9 + yo, 1, 4, outfitD);
    p(-3, -6 + yo, 6, 1, trim);
    p(0, -9 + yo, 2, 3, outfitD);
    /* arms */
    p(-5, -10 + yo, 2, 4, O); p(4, -10 + yo, 2, 4, O);
    p(-5, -9 + yo, 1, 3, outfit); p(4, -9 + yo, 1, 3, outfitD);
    p(-5, -7 + yo, 1, 2, skin); p(4, -7 + yo, 1, 2, skin);
    if (working) {
      var hx = work > 0 ? 3 : 2;
      p(hx, -9 + yo - (work > 0 ? 1 : 0), 2, 2, skin);
      if (work > 0.3) p(hx + 1, -11 + yo, 1, 2, '#ffe07a');
    }
    if (seated && !flip) p(-2, -7 + yo, 2, 2, skin);
    /* head */
    if (dir === 'up') {
      p(-4, -17 + yo, 8, 7, O);
      p(-3, -16 + yo, 6, 5, hair);
      p(-2, -16 + yo, 3, 1, '#c98b55');
      p(-3, -12 + yo, 6, 2, skinD);
      p(-3, -18 + yo, 6, 2, '#3f7a4e');
      p(-4, -17 + yo, 8, 1, '#3f7a4e');
    } else if (dir === 'left' || dir === 'right') {
      p(-3, -17 + yo, 7, 7, O);
      p(-2, -16 + yo, 5, 5, skin);
      p(-2, -17 + yo, 4, 2, hair);
      p(-3, -15 + yo, 2, 3, hairD);
      if (eyeOpen) p(2, -14 + yo, 1, 1, '#20233a'); else p(2, -14 + yo, 1, 1, skinD);
      p(4, -13 + yo, 1, 1, skinD); p(2, -11 + yo, 2, 1, skinD);
      p(-1, -18 + yo, 5, 2, '#3f7a4e');
      p(-2, -18 + yo, 3, 1, '#6fb07a');
      p(3, -17 + yo, 2, 1, '#284a5c');
    } else {
      p(-4, -17 + yo, 8, 7, O);
      p(-3, -16 + yo, 6, 5, skin);
      p(-3, -17 + yo, 5, 2, hair);
      p(-2, -17 + yo, 3, 1, '#c98b55');
      p(-4, -16 + yo, 1, 2, hairD); p(3, -16 + yo, 1, 2, hairD);
      if (eyeOpen) {
        p(-2, -14 + yo, 1, 2, '#20233a'); p(1, -14 + yo, 1, 2, '#20233a');
        p(-2, -14 + yo, 1, 1, '#ffffff');
        p(-3, -13 + yo, 1, 1, '#f0a890'); p(2, -13 + yo, 1, 1, '#f0a890');
      } else {
        p(-2, -13 + yo, 1, 1, skinD); p(1, -13 + yo, 1, 1, skinD);
      }
      p(-1, -12 + yo, 2, 1, skinD);
      /* cap */
      p(-4, -18 + yo, 8, 2, '#3f7a4e');
      p(-3, -18 + yo, 4, 1, '#6fb07a');
      p(-5, -17 + yo, 2, 1, '#284a5c');
    }
    if (seated && dir === 'down') p(-4, -4 + yo, 2, 2, outfitD);
  }

  /* ---------------- cat / dog ---------------- */
  function drawCat(g, cx, by, dir, ev, t, opts) {
    var phase = opts.phase || 0;
    var seated = !!opts.seated;
    var working = !!opts.working;
    var walk = opts.walk || 0;
    var flip = dir === 'left';
    var O = '#241a1c';
    var C1 = '#df9a4a', C2 = '#f4c27a', C3 = '#b86a2e', C4 = '#fff0d0';
    var tail = Math.round(Math.sin(t * 4.2 + phase) * 2);
    var blink = blinkAt(t, phase + 0.4);
    var headTilt = working ? (Math.sin(t * 4 + phase) > 0.3 ? 1 : 0) : 0;
    var yo = opts.bob || 0;
    function p(dx, dy, w, h, c) {
      var gx = flip ? cx - dx - w : cx + dx;
      P(g, gx, by + dy, w, h, c);
    }
    /* shadow */
    P(g, cx - 6, by - 1, 12, 2, '#132b38');
    if (dir === 'left' || dir === 'right') {
      if (seated) {
        /* sitting profile */
        p(-4, -8 + yo, 7, 7, O);
        p(-3, -7 + yo, 5, 5, C1);
        p(-3, -7 + yo, 2, 4, C2);
        p(-2, -3 + yo, 4, 2, C4);
        p(-4, -4 + yo, 2, 3, C3);
        /* tail curled forward */
        p(-6, -2 + yo, 3, 2, O); p(-6, -2 + yo, 2, 1, C1);
        p(-7, -4 + yo + (tail > 0 ? 1 : 0), 2, 2, C3);
        /* head */
        p(0, -14 + yo, 6, 6, O);
        p(1, -13 + yo, 4, 4, C1);
        p(1, -13 + yo, 2, 2, C2);
        p(5, -12 + yo, 1, 1, C4);
        if (!blink) p(3, -12 + yo, 1, 1, '#20233a'); else p(3, -12 + yo, 1, 1, C3);
        p(5, -10 + yo, 1, 1, '#ffb1c0');
        p(1, -15 + yo, 2, 2, O); p(1, -15 + yo, 1, 1, C3);
        p(4, -15 + yo, 2, 2, O); p(4, -15 + yo, 1, 1, C2);
        p(2, -9 + yo, 1, 1, C4);
      } else {
        /* walking side view */
        var a = (walk && (Math.floor(t * 7 + phase) % 2) === 0) ? -1 : 0;
        var b = (walk && (Math.floor(t * 7 + phase) % 2) === 1) ? -1 : 0;
        p(-4, -7 + yo, 9, 5, O);
        p(-3, -6 + yo, 7, 3, C1);
        p(-3, -6 + yo, 2, 2, C2);
        p(-2, -3 + yo, 4, 1, C4);
        /* legs */
        p(-4, -3 + yo + a, 2, 3, O); p(-4, -2 + yo + a, 1, 2, C3);
        p(2, -3 + yo + b, 2, 3, O); p(2, -2 + yo + b, 1, 2, C3);
        p(-2, -3 + yo + b, 2, 2, O); p(-2, -2 + yo + b, 1, 2, C2);
        p(0, -3 + yo + a, 2, 2, O); p(0, -2 + yo + a, 1, 2, C1);
        /* tail up */
        p(-7, -9 + yo + tail, 3, 2, O);
        p(-7, -9 + yo + tail, 2, 1, C3);
        p(-8, -7 + yo + (tail > 0 ? 1 : 0), 2, 2, C1);
        /* head */
        p(2, -11 + yo, 6, 6, O);
        p(3, -10 + yo, 4, 4, C1);
        p(3, -10 + yo, 2, 2, C2);
        p(7, -9 + yo, 1, 1, C4);
        if (!blink) p(5, -9 + yo, 1, 1, '#20233a'); else p(5, -9 + yo, 1, 1, C3);
        p(7, -8 + yo, 1, 1, '#ff9ab0');
        p(3, -12 + yo, 2, 2, O); p(3, -12 + yo, 1, 1, C3);
        p(5, -12 + yo, 2, 2, O); p(5, -12 + yo, 1, 1, C2);
        p(5, -6 + yo, 1, 1, C4);
      }
      return;
    }
    if (dir === 'up') {
      /* back view, sitting or standing */
      if (seated) {
        p(-4, -9 + yo, 8, 8, O);
        p(-3, -8 + yo, 6, 6, C1);
        p(-3, -8 + yo, 2, 5, C2);
        p(-1, -6 + yo, 3, 2, C3); p(0, -4 + yo, 2, 3, C3);
        p(-5, -2 + yo, 2, 2, O); p(-5, -2 + yo, 1, 1, C4);
        p(4, -2 + yo, 2, 2, O); p(4, -2 + yo, 1, 1, C4);
        p(-5, -14 + yo, 10, 6, O);
        p(-4, -13 + yo, 8, 4, C1);
        p(-4, -13 + yo, 3, 2, C2);
        p(-4, -15 + yo, 3, 2, O); p(-4, -15 + yo, 2, 1, C1);
        p(2, -15 + yo, 3, 2, O); p(2, -15 + yo, 2, 1, C3);
        /* tail curled at side */
        p(4, -4 + yo + tail, 2, 4, O); p(4, -4 + yo + tail, 1, 3, C3);
        p(3, -2 + yo, 2, 1, C4);
      } else {
        var ua = (walk && (Math.floor(t * 7 + phase) % 2) === 0) ? -1 : 0;
        var ub = (walk && (Math.floor(t * 7 + phase) % 2) === 1) ? -1 : 0;
        p(-4, -8 + yo, 8, 6, O);
        p(-3, -7 + yo, 6, 4, C1);
        p(-3, -7 + yo, 2, 3, C2);
        p(-4, -3 + yo + ua, 2, 3, O); p(-4, -2 + yo + ua, 1, 2, C3);
        p(2, -3 + yo + ub, 2, 3, O); p(2, -2 + yo + ub, 1, 2, C3);
        p(-5, -9 + yo + tail, 2, 4, O); p(-5, -9 + yo + tail, 1, 3, C3);
        p(-5, -13 + yo, 8, 5, O); p(-4, -12 + yo, 6, 3, C1);
        p(-4, -14 + yo, 2, 2, O); p(-4, -14 + yo, 1, 1, C1);
        p(2, -14 + yo, 2, 2, O); p(2, -14 + yo, 1, 1, C3);
      }
      return;
    }
    /* front view */
    if (seated) {
      /* sitting upright, tail curling right */
      p(-4, -8 + yo, 8, 7, O);
      p(-3, -7 + yo, 6, 5, C1);
      p(-3, -7 + yo, 2, 4, C2);
      p(-1, -5 + yo, 3, 3, C4);
      p(-5, -2 + yo, 2, 3, O); p(-5, -2 + yo, 1, 2, C4);
      p(3, -2 + yo, 2, 3, O); p(3, -2 + yo, 1, 2, C4);
      p(4, -5 + yo + tail, 3, 5, O);
      p(4, -4 + yo + tail, 2, 3, C3);
      p(3, -1 + yo, 2, 1, C4);
      p(-4, -14 + yo, 8, 6, O);
      p(-3, -13 + yo, 6, 4, C1);
      p(-3, -13 + yo, 2, 3, C2);
      p(-4, -16 + yo, 3, 3, O); p(-4, -16 + yo, 2, 2, C1);
      p(1, -16 + yo, 3, 3, O); p(1, -16 + yo, 2, 2, C3);
      p(-2, -11 + yo, 1, 1, C3); p(-1, -11 + yo, 1, 1, C4);
      if (!blink) {
        p(-2, -12 + yo, 1, 1, '#20233a'); p(1, -12 + yo, 1, 1, '#20233a');
      } else {
        p(-2, -12 + yo, 1, 1, C3); p(1, -12 + yo, 1, 1, C3);
      }
      p(-1, -10 + yo, 2, 1, '#ff9ab0');
      p(-1, -9 + yo, 2, 1, C4);
      if (working && Math.sin(t * 5 + phase) > 0.4) {
        p(1, -6 + yo, 2, 2, C1); p(1, -6 + yo, 1, 1, C4);
      }
    } else {
      var fa = (walk && (Math.floor(t * 7 + phase) % 2) === 0) ? -1 : 0;
      var fb = (walk && (Math.floor(t * 7 + phase) % 2) === 1) ? -1 : 0;
      p(-4, -8 + yo, 8, 6, O);
      p(-3, -7 + yo, 6, 4, C1);
      p(-3, -7 + yo, 2, 3, C2);
      p(-4, -12 + yo, 8, 5, O);
      p(-3, -11 + yo, 6, 3, C1);
      p(-3, -11 + yo, 2, 2, C2);
      p(-4, -14 + yo, 2, 3, O); p(-4, -14 + yo, 1, 2, C1);
      p(2, -14 + yo, 2, 3, O); p(2, -14 + yo, 1, 2, C3);
      if (!blink) { p(-2, -10 + yo, 1, 1, '#20233a'); p(1, -10 + yo, 1, 1, '#20233a'); }
      else { p(-2, -10 + yo, 1, 1, C3); p(1, -10 + yo, 1, 1, C3); }
      p(-1, -9 + yo, 2, 1, '#ff9ab0');
      p(-1, -4 + yo, 3, 2, C4);
      p(-3, -3 + yo + fa, 2, 3, O); p(-3, -2 + yo + fa, 1, 2, C3);
      p(1, -3 + yo + fb, 2, 3, O); p(1, -2 + yo + fb, 1, 2, C3);
      p(4, -6 + yo + tail, 2, 4, O); p(4, -5 + yo + tail, 1, 3, C3);
    }
  }

  function drawDog(g, cx, by, dir, ev, t, opts) {
    var phase = opts.phase || 0;
    var seated = !!opts.seated;
    var working = !!opts.working;
    var walk = opts.walk || 0;
    var flip = dir === 'left';
    var O = '#241a18';
    var D1 = '#a86a3c', D2 = '#d9a25e', D3 = '#7a4a28', D4 = '#f4e2c0';
    var tail = Math.round(Math.sin(t * 6 + phase) * 2);
    var pant = working ? (Math.floor(t * 5 + phase) % 2) : 0;
    var yo = opts.bob || 0;
    var headBob = working ? (Math.sin(t * 4.5 + phase) > 0.4 ? 1 : 0) : 0;
    function p(dx, dy, w, h, c) {
      var gx = flip ? cx - dx - w : cx + dx;
      P(g, gx, by + dy, w, h, c);
    }
    P(g, cx - 6, by - 1, 12, 2, '#132b38');
    if (dir === 'left' || dir === 'right') {
      if (seated) {
        p(-4, -8 + yo, 7, 7, O);
        p(-3, -7 + yo, 5, 5, D1);
        p(-3, -7 + yo, 2, 4, D2);
        p(-2, -3 + yo, 4, 2, D4);
        p(-4, -4 + yo, 2, 3, D3);
        p(-5, -3 + yo - (tail > 0 ? 1 : 0), 2, 3, O); p(-5, -3 + yo - (tail > 0 ? 1 : 0), 1, 2, D2);
        p(0, -14 + yo, 6, 6, O);
        p(1, -13 + yo, 4, 4, D1);
        p(1, -13 + yo, 2, 2, D2);
        p(5, -12 + yo, 1, 1, D4);
        p(1, -11 + yo, 2, 3, D3);
        p(4, -12 + yo, 1, 1, '#20233a');
        p(5, -10 + yo, 1, 1, '#2a1a18');
        if (pant) p(4, -9 + yo, 1, 2, '#ff8a8a');
        p(1, -15 + yo, 2, 2, D3);
        p(3, -15 + yo, 2, 2, D1);
        p(2, -9 + yo, 2, 1, '#b8404a'); p(3, -8 + yo, 1, 1, '#ffd05a');
      } else {
        var a = (walk && (Math.floor(t * 7 + phase) % 2) === 0) ? -1 : 0;
        var b = (walk && (Math.floor(t * 7 + phase) % 2) === 1) ? -1 : 0;
        p(-5, -8 + yo, 10, 6, O);
        p(-4, -7 + yo, 8, 4, D1);
        p(-4, -7 + yo, 2, 3, D2);
        p(-2, -4 + yo, 4, 1, D4);
        p(-5, -3 + yo + a, 2, 3, O); p(-5, -2 + yo + a, 1, 2, D3);
        p(-2, -3 + yo + b, 2, 3, O); p(-2, -2 + yo + b, 1, 2, D2);
        p(2, -3 + yo + b, 2, 3, O); p(2, -2 + yo + b, 1, 2, D3);
        p(0, -3 + yo + a, 2, 3, O); p(0, -2 + yo + a, 1, 2, D1);
        p(-8, -10 + yo + tail, 3, 2, O); p(-8, -10 + yo + tail, 2, 1, D2);
        p(-9, -8 + yo, 2, 2, D1);
        /* head */
        p(3, -12 + yo, 6, 7, O);
        p(4, -11 + yo, 4, 5, D1);
        p(4, -11 + yo, 2, 3, D2);
        p(8, -10 + yo, 1, 2, D4);
        p(4, -8 + yo, 2, 3, D3);
        p(6, -9 + yo, 1, 1, '#20233a');
        if (pant) p(7, -7 + yo, 1, 2, '#ff8a8a');
        p(3, -14 + yo, 2, 4, D3);
        p(6, -13 + yo, 2, 2, D1);
        p(5, -7 + yo, 2, 1, '#b8404a'); p(6, -6 + yo, 1, 1, '#ffd05a');
        p(8, -6 + yo, 1, 1, '#2a1a18');
      }
      return;
    }
    if (dir === 'up') {
      if (seated) {
        p(-4, -9 + yo, 8, 8, O);
        p(-3, -8 + yo, 6, 6, D1);
        p(-3, -8 + yo, 2, 5, D2);
        p(-1, -5 + yo, 2, 3, D3);
        p(-5, -2 + yo, 2, 2, O); p(-5, -2 + yo, 1, 1, D4);
        p(3, -2 + yo, 2, 2, O); p(3, -2 + yo, 1, 1, D4);
        p(-5, -4 + yo + tail, 2, 4, O); p(-5, -4 + yo + tail, 1, 3, D2);
        p(-5, -14 + yo, 10, 6, O);
        p(-4, -13 + yo, 8, 4, D1);
        p(-4, -13 + yo, 3, 2, D2);
        p(-5, -16 + yo, 3, 4, O); p(-5, -16 + yo, 2, 3, D3);
        p(2, -16 + yo, 3, 4, O); p(2, -16 + yo, 2, 3, D3);
      } else {
        var ua = (walk && (Math.floor(t * 7 + phase) % 2) === 0) ? -1 : 0;
        var ub = (walk && (Math.floor(t * 7 + phase) % 2) === 1) ? -1 : 0;
        p(-4, -8 + yo, 8, 6, O);
        p(-3, -7 + yo, 6, 4, D1);
        p(-3, -7 + yo, 2, 3, D2);
        p(-4, -3 + yo + ua, 2, 3, O); p(-4, -2 + yo + ua, 1, 2, D3);
        p(2, -3 + yo + ub, 2, 3, O); p(2, -2 + yo + ub, 1, 2, D3);
        p(-4, -3 + yo + ub, 2, 3, O); p(-4, -2 + yo + ub, 1, 2, D2);
        p(2, -3 + yo + ua, 2, 3, O); p(2, -2 + yo + ua, 1, 2, D1);
        p(-5, -9 + yo + tail, 2, 4, O); p(-5, -9 + yo + tail, 1, 3, D2);
        p(-5, -13 + yo, 10, 6, O); p(-4, -12 + yo, 8, 4, D1);
        p(-4, -12 + yo, 3, 2, D2);
        p(-5, -15 + yo, 3, 3, O); p(-5, -15 + yo, 2, 2, D3);
        p(2, -15 + yo, 3, 3, O); p(2, -15 + yo, 2, 2, D3);
      }
      return;
    }
    /* front */
    if (seated) {
      p(-4, -9 + yo, 8, 8, O);
      p(-3, -8 + yo, 6, 6, D1);
      p(-3, -8 + yo, 2, 5, D2);
      p(-1, -5 + yo, 3, 3, D4);
      p(-5, -2 + yo, 2, 3, O); p(-5, -2 + yo, 1, 2, D4);
      p(3, -2 + yo, 2, 3, O); p(3, -2 + yo, 1, 2, D4);
      p(4, -5 + yo + tail, 3, 5, O); p(4, -4 + yo + tail, 2, 3, D3);
      p(-5, -15 + yo, 10, 7, O);
      p(-4, -14 + yo, 8, 5, D1);
      p(-4, -14 + yo, 3, 4, D2);
      p(-2, -10 + yo, 4, 3, D4);
      p(-5, -17 + yo, 3, 4, O); p(-5, -17 + yo, 2, 3, D3);
      p(2, -17 + yo, 3, 4, O); p(2, -17 + yo, 2, 3, D3);
      p(-3, -12 + yo, 1, 2, '#20233a'); p(2, -12 + yo, 1, 2, '#20233a');
      p(-2, -9 + yo, 4, 2, D3);
      p(-1, -9 + yo, 2, 1, '#2a1a18');
      if (pant) p(0, -8 + yo, 1, 2, '#ff8a8a');
      p(-3, -7 + yo, 6, 1, '#b8404a'); p(0, -6 + yo, 1, 1, '#ffd05a');
      if (working && Math.sin(t * 5 + phase) > 0.4) {
        p(2, -5 + yo, 2, 2, D1); p(2, -5 + yo, 1, 1, D4);
      }
    } else {
      var fa = (walk && (Math.floor(t * 7 + phase) % 2) === 0) ? -1 : 0;
      var fb = (walk && (Math.floor(t * 7 + phase) % 2) === 1) ? -1 : 0;
      p(-4, -8 + yo, 8, 6, O);
      p(-3, -7 + yo, 6, 4, D1);
      p(-3, -7 + yo, 2, 3, D2);
      p(-5, -11 + yo, 10, 6, O);
      p(-4, -10 + yo, 8, 4, D1);
      p(-4, -10 + yo, 3, 3, D2);
      p(-5, -13 + yo, 3, 4, O); p(-5, -13 + yo, 2, 3, D3);
      p(2, -13 + yo, 3, 4, O); p(2, -13 + yo, 2, 3, D3);
      p(-3, -9 + yo, 1, 1, '#20233a'); p(2, -9 + yo, 1, 1, '#20233a');
      p(-1, -7 + yo, 3, 2, D4);
      p(-1, -7 + yo, 1, 1, '#2a1a18');
      if (pant) p(0, -5 + yo, 2, 1, '#ff8a8a');
      p(-3, -6 + yo, 6, 1, '#b8404a');
      p(-1, -5 + yo, 2, 1, '#ffd05a');
      p(-3, -3 + yo + fa, 2, 3, O); p(-3, -2 + yo + fa, 1, 2, D3);
      p(1, -3 + yo + fb, 2, 3, O); p(1, -2 + yo + fb, 1, 2, D3);
      p(4, -6 + yo + tail, 2, 4, O); p(4, -5 + yo + tail, 1, 3, D3);
    }
  }

  /* ---------------- motion offsets ---------------- */
  var TS_PX = 16;

  function patrolOffsets(ev, motion) {
    var pts = Array.isArray(motion.points) ? motion.points : [];
    var out = [];
    if (!pts.length) {
      var r = clamp(Number(motion.radius) || 2, 0.5, 4) * TS_PX;
      return [{ x: -r, y: 0 }, { x: r, y: 0 }];
    }
    var ex = Number(ev && ev.x), ey = Number(ev && ev.y);
    var absolute = isFinite(ex) && isFinite(ey);
    for (var j = 0; j < pts.length; j++) {
      var pt = pts[j];
      if (!pt) continue;
      var px = Number(pt.x), py = Number(pt.y);
      if (!isFinite(px) || !isFinite(py)) continue;
      if (absolute) {
        out.push({ x: (px - ex) * TS_PX, y: (py - ey) * TS_PX });
      } else {
        out.push({ x: px * TS_PX, y: py * TS_PX });
      }
    }
    return out;
  }

  function motionState(ev, t) {
    var m = ev && ev.motion;
    var res = { xoff: 0, yoff: 0, walking: false, moveDir: '', seated: false, working: false };
    if (!m || typeof m !== 'object') return res;
    var kind = String(m.kind || '');
    var seed = seedOf(ev);
    if (kind === 'seated') { res.seated = true; return res; }
    if (kind === 'working') { res.working = true; return res; }
    if (kind === 'wander') {
      var rad = clamp(Number(m.radius) || 2, 0, 4);
      var base = (seed % 97) * 0.071;
      var rx = rad * 5;
      var ry = rad * 3.5;
      if (rad > 0) {
        var a = t * 0.52;
        res.xoff = Math.round((Math.sin(a + base) - Math.sin(base)) * rx);
        res.yoff = Math.round((Math.sin(a * 0.73 + base * 1.9) - Math.sin(base * 1.9)) * ry);
        var vx = Math.cos(a + base) * 0.52;
        var vy = Math.cos(a * 0.73 + base * 1.9) * 0.73 * 0.73;
        if (Math.abs(vx) + Math.abs(vy) > 0.15) {
          res.walking = true;
          if (Math.abs(vx) > Math.abs(vy)) res.moveDir = vx >= 0 ? 'right' : 'left';
          else res.moveDir = vy >= 0 ? 'down' : 'up';
        }
      }
      return res;
    }
    if (kind === 'patrol') {
      var offs = patrolOffsets(ev, m);
      if (offs.length === 0) return res;
      if (offs.length === 1) {
        res.xoff = Math.round(offs[0].x);
        res.yoff = Math.round(offs[0].y);
        return res;
      }
      /* walk back and forth along the polyline over time */
      var segs = [];
      var total = 0;
      for (var i = 0; i < offs.length - 1; i++) {
        var dx = offs[i + 1].x - offs[i].x;
        var dy = offs[i + 1].y - offs[i].y;
        var len = Math.sqrt(dx * dx + dy * dy);
        if (len < 0.001) continue;
        segs.push({ ax: offs[i].x, ay: offs[i].y, bx: offs[i + 1].x, by: offs[i + 1].y, len: len, dx: dx, dy: dy });
        total += len;
      }
      if (!segs.length) return res;
      /* ping-pong motion, 18 px per second; starts at the first point */
      var span = total * 2;
      var dist = ((t * 18) % span + span) % span;
      if (dist > total) dist = span - dist;
      var walked = 0;
      for (var s = 0; s < segs.length; s++) {
        var sg = segs[s];
        if (dist <= walked + sg.len || s === segs.length - 1) {
          var f = clamp((dist - walked) / sg.len, 0, 1);
          res.xoff = Math.round(sg.ax + sg.dx * f);
          res.yoff = Math.round(sg.ay + sg.dy * f);
          if (sg.len > 0.01) {
            if (Math.abs(sg.dx) > Math.abs(sg.dy)) res.moveDir = sg.dx >= 0 ? 'right' : 'left';
            else res.moveDir = sg.dy >= 0 ? 'down' : 'up';
          }
          res.walking = true;
          break;
        }
        walked += sg.len;
      }
      return res;
    }
    return res;
  }

  function npc(ctx, ev, x, y, t, lit) {
    if (!ctx || !ev) return false;
    var art = String(ev.art == null ? '' : ev.art);
    if (art !== 'npc') return false;
    var style = String(ev.style == null ? '' : ev.style);
    if (!has(HUMAN_STYLES, style) && style !== 'child' && style !== 'cat' && style !== 'dog') return false;
    var px = Number(x), py = Number(y);
    if (!isFinite(px)) px = 0;
    if (!isFinite(py)) py = 0;
    var tt = Number(t);
    if (!isFinite(tt)) tt = 0;
    px = Math.round(px); py = Math.round(py);

    var phase = seedOf(ev) % 13;
    var ms = motionState(ev, tt);
    var cx = px + 8 + ms.xoff;
    var by = py + 15 + ms.yoff;
    var dir = 'down';
    if (ev.facing === 'up' || ev.facing === 'down' || ev.facing === 'left' || ev.facing === 'right') dir = ev.facing;
    else if (ms.moveDir) dir = ms.moveDir;
    else if (ms.seated || ms.working) dir = 'down';

    var bob = 0;
    if (!ms.seated && !ms.working) {
      bob = ms.walking ? -Math.abs(Math.round(Math.sin(tt * 7 + phase))) : (Math.sin(tt * 2.2 + phase) > 0.55 ? -1 : 0);
    }
    var opts = {
      dir: dir,
      bob: bob,
      phase: phase,
      seated: ms.seated,
      working: ms.working,
      walking: ms.walking,
      walk: ms.walking ? 1 : 0,
      lit: !!lit
    };

    if (style === 'cat') {
      drawCat(ctx, cx, by, dir, ev, tt, opts);
      return true;
    }
    if (style === 'dog') {
      drawDog(ctx, cx, by, dir, ev, tt, opts);
      return true;
    }
    if (style === 'child') {
      drawChild(ctx, cx, by, dir, ev, tt, opts);
      return true;
    }
    drawHuman(ctx, cx, by, style, ev, tt, opts);
    return true;
  }

  root.TownProps = {
    prop: prop,
    npc: npc,
    props: PROP_NAMES.slice(),
    styles: NPC_STYLE_NAMES.slice()
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.TownProps;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
