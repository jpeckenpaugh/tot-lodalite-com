/* Tower of Tides — IslandArt
   Classic script. Exposes window.IslandArt.

   IslandArt.draw(ctx, g, x, y, facing, step, t, opts)
     draws the miniature overworld and generic local maps at 256 x 240,
     using window.Book maps and the shared atlas/tile contract.
     opts.hideLeader (optional) omits the party sprite for cutscenes while
     keeping the camera centered on tile (x, y); IslandArt paints no HUD.

   IslandArt.terrain  supported terrain art names
   IslandArt.arts     supported event / building art names

   No campaign story branch lives here: overlays and active events come from
   map JSON, and the only flag read directly is manifest.lightFlag. */
(function (root) {
  'use strict';

  var VIEW_W = 256, VIEW_H = 240, TS = 16;
  var TERRAIN = [
    'grass', 'sand', 'road', 'sea', 'river', 'mountain', 'tree',
    'floor', 'wall', 'bridge', 'broken', 'path', 'plank', 'rug',
    'stone', 'water', 'flowers'
  ];
  var ARTS = [
    'town', 'tower', 'forest', 'shrine', 'beach', 'bridge', 'chest',
    'fight', 'npc', 'prop', 'pet', 'offering', 'stairs', 'door', 'bed', 'counter',
    'crystal', 'switch', 'rock', 'sign', 'gate', 'cottage',
    'stairsDown', 'stairsUp', 'fountain', 'drain'
  ];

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
    for (var i = 0; i < 160; i++) {
      P(g, x0, y0, 1, 1, c);
      if (x0 === x1 && y0 === y1) break;
      var e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  function canCanvas() {
    return typeof document !== 'undefined' && document &&
      typeof document.createElement === 'function';
  }
  function has(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }

  /* ------------------------------------------------------------------ *
   *  Content state helpers (mirror the shared Atlas contract)
   * ------------------------------------------------------------------ */
  function flagsOf(g) { return (g && g.flags && typeof g.flags === 'object') ? g.flags : {}; }
  function itemsOf(g) { return (g && g.items && typeof g.items === 'object') ? g.items : {}; }
  function wonOf(g) { return (g && g.won && typeof g.won === 'object') ? g.won : {}; }

  function testCond(g, when) {
    if (!when || typeof when !== 'object') return true;
    var flags = flagsOf(g), items = itemsOf(g), won = wonOf(g);
    if (root.Atlas && typeof root.Atlas.test === 'function') {
      try { return !!root.Atlas.test(g, when); } catch (err) { /* fall through */ }
    }
    if (has(when, 'flag') && !flags[when.flag]) return false;
    if (has(when, 'unset') && flags[when.unset]) return false;
    if (has(when, 'item') && !((Number(items[when.item]) || 0) > 0)) return false;
    if (has(when, 'level') && ((Number(g && g.level) || 0) < (Number(when.level) || 0))) return false;
    if (has(when, 'won') && !won[when.won]) return false;
    if (has(when, 'notWon') && won[when.notWon]) return false;
    if (has(when, 'stage') && (g && g.stage) !== when.stage) return false;
    return true;
  }

  function bookOf() {
    return (root.Book && typeof root.Book === 'object') ? root.Book : null;
  }
  function mapOf(g) {
    var b = bookOf();
    if (!b || !b.maps || !g || !g.map) return null;
    return b.maps[g.map] || null;
  }
  function lightFlagOf() {
    var b = bookOf();
    var key = b && b.manifest && b.manifest.lightFlag;
    return (typeof key === 'string' && key) ? key : '';
  }
  function isLit(g) {
    var key = lightFlagOf();
    if (!key) return false;
    return !!flagsOf(g)[key];
  }
  function mapDims(map) {
    var rows = (map && Array.isArray(map.rows)) ? map.rows : [];
    var w = 0;
    for (var i = 0; i < rows.length; i++) w = Math.max(w, String(rows[i] || '').length);
    return { w: w, h: rows.length };
  }
  function resolveSymbol(map, g, tx, ty) {
    var rows = (map && Array.isArray(map.rows)) ? map.rows : [];
    if (ty < 0 || ty >= rows.length) return null;
    var row = String(rows[ty] == null ? '' : rows[ty]);
    if (tx < 0 || tx >= row.length) return null;
    var sym = row.charAt(tx);
    var ovs = (map && Array.isArray(map.overlays)) ? map.overlays : [];
    for (var i = 0; i < ovs.length; i++) {
      var o = ovs[i];
      if (!o) continue;
      if (Number(o.x) !== tx || Number(o.y) !== ty) continue;
      if (o.tile === undefined || o.tile === null) continue;
      if (testCond(g, o.when)) sym = String(o.tile).charAt(0);
    }
    return sym;
  }
  function resolveTile(map, g, tx, ty) {
    var sym = resolveSymbol(map, g, tx, ty);
    if (sym === null) return null;
    var defs = (map && map.tiles && typeof map.tiles === 'object') ? map.tiles : {};
    var def = has(defs, sym) ? defs[sym] : null;
    if (!def || typeof def !== 'object') {
      var fallback = 'grass';
      if (sym === '~') fallback = 'river';
      else if (sym === 's') fallback = 'sea';
      else if (sym === 'T') fallback = 'tree';
      else if (sym === 'M') fallback = 'mountain';
      else if (sym === ':') fallback = 'road';
      else if (sym === '=') fallback = 'bridge';
      else if (sym === 'B') fallback = 'broken';
      else if (sym === '#') fallback = 'wall';
      else if (sym === 'S') fallback = 'sand';
      else if (sym === '.') fallback = 'floor';
      return { art: fallback, walk: false, encounter: false };
    }
    return def;
  }
  function resolveArt(map, g, tx, ty) {
    var t = resolveTile(map, g, tx, ty);
    return t ? String(t.art || 'grass') : 'void';
  }

  /* ------------------------------------------------------------------ *
   *  Tile sprite cache
   * ------------------------------------------------------------------ */
  var tileCache = {};
  var tileCacheCount = 0;

  function artSeed(art) {
    var s = 17;
    for (var i = 0; i < art.length; i++) s = (Math.imul(s, 31) + art.charCodeAt(i)) >>> 0;
    return s & 1023;
  }
  function drawCachedTile(ctx, art, wx, wy, v, mask, wm, enc) {
    var key = art + ':' + v + ':' + mask + ':' + wm + ':' + enc;
    var spr = tileCache[key];
    if (spr === undefined) {
      spr = null;
      if (canCanvas() && tileCacheCount < 1800) {
        try {
          var cv = document.createElement('canvas');
          cv.width = 16; cv.height = 16;
          var c2 = cv.getContext('2d');
          if (c2) {
            paintTileArt(c2, art, v, mask, wm, enc);
            spr = cv;
            tileCacheCount++;
          }
        } catch (err) { spr = null; }
      }
      tileCache[key] = spr;
    }
    if (spr && ctx && typeof ctx.drawImage === 'function') {
      ctx.drawImage(spr, wx, wy);
      return;
    }
    if (ctx && typeof ctx.save === 'function' && typeof ctx.translate === 'function') {
      ctx.save(); ctx.translate(wx, wy);
      paintTileArt(ctx, art, v, mask, wm, enc);
      ctx.restore();
    } else {
      paintTileArt(ctx, art, v, mask, wm, enc);
    }
  }

  /* ------------------------------------------------------------------ *
   *  Terrain painters (16 x 16 local pixels)
   *  mask: 1 up | 2 down | 4 left | 8 right  (same art neighbour)
   *  wm:  16 up | 32 down | 64 left | 128 right (any water neighbour)
   * ------------------------------------------------------------------ */
  var WATER_ARTS = { sea: 1, river: 1, water: 1 };

  function grassBase(c, v, enc) {
    var bases = enc
      ? ['#358a4e', '#31824a', '#399052', '#2f7d48']
      : ['#3f9c56', '#399252', '#43a25a', '#3a9654'];
    P(c, 0, 0, 16, 16, bases[v % 4]);
    var i, x, y;
    for (i = 0; i < 4; i++) {
      x = Math.floor(hash(i, v, 11) * 15);
      y = Math.floor(hash(i, v, 12) * 15);
      P(c, x, y, 2, 1, enc ? '#2a7544' : '#348a50');
    }
    for (i = 0; i < (enc ? 5 : 7); i++) {
      x = Math.floor(hash(i, v, 21) * 14);
      y = 1 + Math.floor(hash(i, v, 22) * 12);
      if (enc) {
        /* distinct tall meadow grass clumps */
        P(c, x, y + 1, 1, 4, '#246b40');
        P(c, x + 2, y + 2, 1, 3, '#2c7a48');
        P(c, x + 1, y, 1, 3, '#65c36b');
        P(c, x + 2, y + 1, 1, 1, '#8fe07d');
        if (i % 2 === 0) P(c, x, y - 1, 1, 2, '#a4e27f');
      } else if (i % 3 === 0) {
        P(c, x, y + 1, 1, 2, '#287a49'); P(c, x + 1, y, 1, 1, '#63c46a');
      } else if (i % 3 === 1) {
        P(c, x, y, 1, 2, '#74cd6c'); P(c, x + 1, y + 1, 1, 1, '#8fdc78');
      } else {
        P(c, x, y, 1, 1, '#2c804c');
      }
    }
    if (!enc && v === 3) {
      P(c, 4, 5, 1, 1, '#ffe36e'); P(c, 4, 4, 1, 1, '#fff7c4'); P(c, 3, 5, 1, 1, '#ffd24a');
    }
    if (!enc && v === 2) {
      P(c, 11, 11, 1, 1, '#ffb1c8'); P(c, 10, 12, 1, 1, '#ff8fb0'); P(c, 12, 12, 1, 1, '#fff0d0');
    }
  }

  function paintGrass(c, v, mask, wm, enc) {
    grassBase(c, v, enc);
    if (wm) {
      /* cool damp tint along water edges */
      if (wm & 16) P(c, 0, 0, 16, 1, '#2f7f54');
      if (wm & 32) P(c, 0, 15, 16, 1, '#2a7048');
      if (wm & 64) P(c, 0, 0, 1, 16, '#2f7f54');
      if (wm & 128) P(c, 15, 0, 1, 16, '#2a7048');
    }
  }

  function paintFlowers(c, v, mask, wm, enc) {
    grassBase(c, v, false);
    P(c, 0, 0, 16, 16, 'rgba(255,255,255,0)');
    var palettes = [
      ['#ffe06a', '#fff7c4', '#ffd24a', '#5aa45c'],
      ['#ff8fb0', '#ffd0dc', '#e06a91', '#3f8f58'],
      ['#c4a6ff', '#e8dcff', '#9a7ae0', '#438e58'],
      ['#ffffff', '#fff6dc', '#ffd35a', '#3f9c56']
    ];
    var pal = palettes[v % palettes.length];
    var dots = [
      [3, 4], [11, 3], [7, 9], [13, 11], [4, 12]
    ];
    for (var i = 0; i < dots.length; i++) {
      var x = dots[i][0] + (v % 2 ? 1 : 0);
      var y = dots[i][1] - (v === 3 ? 1 : 0);
      if (i === 4 && v % 2 === 0) continue;
      P(c, x, y + 1, 1, 2, '#2e7a48');
      P(c, x - 1, y, 2, 1, pal[0]); P(c, x, y - 1, 1, 2, pal[1]);
      P(c, x + 1, y, 1, 1, pal[2]); P(c, x, y, 1, 1, pal[3]);
      if (i % 2 === 0) P(c, x + 2, y + 2, 1, 1, pal[0]);
    }
    if (wm) {
      if (wm & 16) P(c, 0, 0, 16, 1, '#2f7f54');
      if (wm & 32) P(c, 0, 15, 16, 1, '#2a7048');
      if (wm & 64) P(c, 0, 0, 1, 16, '#2f7f54');
      if (wm & 128) P(c, 15, 0, 1, 16, '#2a7048');
    }
  }

  function paintRoad(c, v, mask, wm) {
    var bases = ['#c9a36a', '#c59d63', '#cfa972', '#c19a5f'];
    P(c, 0, 0, 16, 16, bases[v % 4]);
    var i;
    for (i = 0; i < 4; i++) {
      var x = 2 + Math.floor(hash(i, v, 110) * 11);
      var y = 2 + Math.floor(hash(i, v, 130) * 11);
      P(c, x, y, 3, 1, '#ead0a0');
      P(c, x, y + 1, 3, 1, '#9b7447');
    }
    if (v % 2 === 0) { P(c, 4, 5, 1, 2, '#b58c58'); P(c, 11, 10, 1, 2, '#b58c58'); }
    P(c, 7 + (v % 3), 10, 1, 1, '#8a6540');
    P(c, 12, 3 + v, 1, 1, '#f4e0b6');
    /* soft edges where road meets grass */
    if (!(mask & 1)) { P(c, 0, 0, 16, 1, '#9b7447'); }
    if (!(mask & 2)) { P(c, 0, 15, 16, 1, '#8a6540'); }
    if (!(mask & 4)) { P(c, 0, 0, 1, 16, '#9b7447'); }
    if (!(mask & 8)) { P(c, 15, 0, 1, 16, '#8a6540'); }
    if (!(mask & 1) && !(mask & 4)) P(c, 0, 0, 2, 2, '#3d8a52');
    if (!(mask & 1) && !(mask & 8)) P(c, 14, 0, 2, 2, '#3d8a52');
    if (!(mask & 2) && !(mask & 4)) P(c, 0, 14, 2, 2, '#39824c');
    if (!(mask & 2) && !(mask & 8)) P(c, 14, 14, 2, 2, '#39824c');
    if (mask & 1) { P(c, 3, 0, 2, 1, '#ead0a0'); P(c, 10, 0, 2, 1, '#e3c591'); }
    if (mask & 4) { P(c, 0, 4, 1, 2, '#ead0a0'); P(c, 0, 10, 1, 2, '#e3c591'); }
    /* faint grass tufts at corners for a hand-placed look */
    if (!(mask & 1)) { P(c, 3 + (v % 2) * 8, 0, 1, 1, '#5cb566'); }
    if (!(mask & 2)) { P(c, 5 + (v % 2) * 6, 15, 1, 1, '#5cb566'); }
  }

  function paintPath(c, v, mask, wm, enc) {
    var bases = ['#6b7a4c', '#667546', '#70804f', '#637143'];
    P(c, 0, 0, 16, 16, bases[v % 4]);
    /* mossy dirt tread with leaf litter */
    for (var i = 0; i < 5; i++) {
      var x = 1 + Math.floor(hash(i, v, 210) * 12);
      var y = 1 + Math.floor(hash(i, v, 211) * 12);
      P(c, x, y, 3, 2, '#8b8a54');
      P(c, x + 1, y, 2, 1, '#a8a367');
    }
    P(c, 2, 11, 4, 1, '#4e6a3e'); P(c, 10, 3, 3, 1, '#4e6a3e');
    P(c, 8, 8, 2, 1, '#9c8a4e'); P(c, 3, 5, 2, 1, '#7f6f3e');
    P(c, 12, 12, 1, 2, '#5b7f48');
    if (v % 2) { P(c, 6, 13, 1, 1, '#8fdc78'); P(c, 7, 12, 1, 1, '#63c46a'); }
    else { P(c, 4, 3, 1, 1, '#c4a6ff'); P(c, 5, 2, 1, 1, '#e3d2ff'); }
    if (!(mask & 1)) P(c, 0, 0, 16, 1, '#47663b');
    if (!(mask & 2)) P(c, 0, 15, 16, 1, '#3f5c36');
    if (!(mask & 4)) P(c, 0, 0, 1, 16, '#47663b');
    if (!(mask & 8)) P(c, 15, 0, 1, 16, '#3f5c36');
    if (!(mask & 1) && !(mask & 4)) { P(c, 0, 0, 3, 3, '#2f6b45'); P(c, 1, 1, 1, 1, '#63c46a'); }
    if (!(mask & 1) && !(mask & 8)) { P(c, 13, 0, 3, 3, '#2f6b45'); P(c, 14, 1, 1, 1, '#63c46a'); }
    if (!(mask & 2) && !(mask & 4)) { P(c, 0, 13, 3, 3, '#295f3f'); P(c, 1, 14, 1, 1, '#4fa45e'); }
    if (!(mask & 2) && !(mask & 8)) { P(c, 13, 13, 3, 3, '#295f3f'); P(c, 14, 14, 1, 1, '#4fa45e'); }
  }

  function paintSand(c, v, mask, wm, enc) {
    var bases = ['#e6c387', '#e2bd80', '#e8c88e', '#dfb97b'];
    P(c, 0, 0, 16, 16, bases[v % 4]);
    var i;
    for (i = 0; i < 4; i++) {
      var x = Math.floor(hash(i, v, 150) * 10);
      var y = 2 + Math.floor(hash(i, v, 160) * 11);
      P(c, x, y, 4, 1, '#d2aa70');
      P(c, x + 1, y + 1, 2, 1, '#f7e2b0');
    }
    if (v === 2) { P(c, 10, 10, 2, 1, '#fff0c4'); P(c, 11, 9, 1, 2, '#fff0c4'); P(c, 11, 11, 1, 1, '#c59a63'); }
    if (v === 0) { P(c, 4, 5, 2, 1, '#ffb1c8'); P(c, 5, 4, 1, 1, '#fff0d0'); }
    if (enc) { P(c, 3, 11, 1, 1, '#fff6dc'); P(c, 12, 4, 1, 1, '#f7e2b0'); }
    if (wm) {
      var wet = '#c29561', wetD = '#a97e50', foamC = '#f4f0d0';
      if (wm & 16) { P(c, 0, 0, 16, 2, wet); P(c, 0, 2, 16, 1, '#d8b27c'); }
      if (wm & 32) { P(c, 0, 14, 16, 2, wet); P(c, 0, 13, 16, 1, '#d8b27c'); }
      if (wm & 64) { P(c, 0, 0, 2, 16, wet); P(c, 2, 0, 1, 16, '#d8b27c'); }
      if (wm & 128) { P(c, 14, 0, 2, 16, wet); P(c, 13, 0, 1, 16, '#d8b27c'); }
      if (wm & 16) P(c, 2, 0, 3, 1, foamC);
      if (wm & 32) P(c, 9, 15, 4, 1, foamC);
      if (wm & 64) P(c, 0, 10, 1, 4, foamC);
      if (wm & 128) P(c, 15, 3, 1, 4, foamC);
      P(c, 7, 12, 2, 1, wetD);
    }
  }

  function waterBase(c, art, v) {
    var bases;
    if (art === 'river') bases = ['#2b7fa8', '#2a7ca5', '#2d82ab', '#2978a0'];
    else if (art === 'water') bases = ['#2a789c', '#287396', '#2c7da0', '#276f92'];
    else bases = ['#1a5c90', '#19598d', '#1c5f94', '#18578b'];
    P(c, 0, 0, 16, 16, bases[v % 4]);
    if (art === 'sea') {
      /* deep water bands and dither */
      P(c, 0, 4, 16, 2, '#164f80');
      P(c, 0, 11, 16, 2, '#164b7a');
      for (var i = 0; i < 5; i++) {
        var x = Math.floor(hash(i, v, 310) * 15);
        var y = Math.floor(hash(i, v, 311) * 15);
        P(c, x, y, 1, 1, i % 2 ? '#236ea4' : '#134571');
      }
      P(c, 3, 7, 4, 1, '#1f6b9e'); P(c, 10, 14, 3, 1, '#1f6b9e');
    } else if (art === 'river') {
      /* current ribbons */
      P(c, 1, 3, 7, 1, '#246f98'); P(c, 8, 8, 6, 1, '#246f98'); P(c, 2, 13, 8, 1, '#3189b4');
      P(c, 6, 5, 2, 1, '#3f9cc4'); P(c, 12, 11, 2, 1, '#3f9cc4');
      P(c, 4, 10, 1, 2, '#1f6389');
    } else {
      /* pond / still water */
      P(c, 2, 4, 7, 1, '#23698c'); P(c, 8, 10, 5, 1, '#23698c');
      P(c, 5, 7, 4, 1, '#3f93b4'); P(c, 11, 2, 2, 1, '#3f93b4');
      if (v % 2 === 0) P(c, 4, 12, 2, 1, '#8fd6e6');
    }
  }

  function paintWaterEdge(c, art, v, wm) {
    /* wm bits mark water neighbours; a missing side faces land or the map edge */
    if (art === 'river') {
      var bank = '#1d567c', lip = '#3f8fb4';
      if (!(wm & 16)) { P(c, 0, 0, 16, 2, bank); P(c, 0, 2, 16, 1, lip); }
      if (!(wm & 32)) { P(c, 0, 14, 16, 2, bank); P(c, 0, 13, 16, 1, '#4aa0c2'); }
      if (!(wm & 64)) { P(c, 0, 0, 2, 16, bank); P(c, 2, 0, 1, 16, lip); }
      if (!(wm & 128)) { P(c, 14, 0, 2, 16, bank); P(c, 13, 0, 1, 16, '#2f80aa'); }
      if (!(wm & 16) && !(wm & 64)) P(c, 0, 0, 2, 2, '#1d567c');
      if (!(wm & 16) && !(wm & 128)) P(c, 14, 0, 2, 2, '#1d567c');
      if (!(wm & 32) && !(wm & 64)) P(c, 0, 14, 2, 2, '#1d567c');
      if (!(wm & 32) && !(wm & 128)) P(c, 14, 14, 2, 2, '#1d567c');
    } else if (art === 'water') {
      var rim = '#245b78', rimHi = '#4a93ae';
      if (!(wm & 16)) { P(c, 0, 0, 16, 2, rim); P(c, 0, 1, 16, 1, rimHi); }
      if (!(wm & 32)) { P(c, 0, 14, 16, 2, rim); P(c, 0, 14, 16, 1, '#1c4d68'); }
      if (!(wm & 64)) { P(c, 0, 0, 2, 16, rim); P(c, 1, 0, 1, 16, rimHi); }
      if (!(wm & 128)) { P(c, 14, 0, 2, 16, rim); P(c, 14, 0, 1, 16, '#1c4d68'); }
      if (!(wm & 16) && !(wm & 64)) P(c, 0, 0, 2, 2, rim);
      if (!(wm & 16) && !(wm & 128)) P(c, 14, 0, 2, 2, rim);
      if (!(wm & 32) && !(wm & 64)) P(c, 0, 14, 2, 2, '#1c4d68');
      if (!(wm & 32) && !(wm & 128)) P(c, 14, 14, 2, 2, '#1c4d68');
    }
  }

  function paintMountain(c, v, mask, wm) {
    var bases = ['#4a5673', '#505d7c', '#566482', '#46516c'];
    P(c, 0, 0, 16, 16, bases[v % 4]);
    /* angular rock facets, deliberately varied per tile */
    if (v === 0) {
      P(c, 2, 3, 7, 2, '#7e8ca9'); P(c, 4, 2, 4, 1, '#9ba9c2'); P(c, 3, 5, 4, 2, '#687795');
      P(c, 9, 5, 5, 4, '#3d4863'); P(c, 8, 9, 4, 3, '#39435c'); P(c, 3, 9, 5, 2, '#5f6e8c');
      P(c, 2, 13, 4, 2, '#333d56'); P(c, 10, 12, 4, 2, '#3e4964');
    } else if (v === 1) {
      P(c, 8, 2, 6, 3, '#7b89a7'); P(c, 9, 1, 4, 1, '#a5b2c9'); P(c, 8, 5, 4, 2, '#647392');
      P(c, 1, 6, 5, 4, '#414c67'); P(c, 5, 8, 6, 3, '#586785'); P(c, 2, 10, 4, 2, '#39435d');
      P(c, 11, 9, 3, 4, '#333d56'); P(c, 5, 13, 4, 2, '#39435d');
    } else if (v === 2) {
      P(c, 4, 1, 5, 2, '#8b98b4'); P(c, 5, 1, 3, 1, '#b4c0d6'); P(c, 2, 4, 6, 3, '#667594'); P(c, 7, 4, 4, 2, '#434e69');
      P(c, 10, 7, 4, 3, '#3a4560'); P(c, 4, 9, 5, 3, '#5b6a88'); P(c, 1, 12, 5, 2, '#34405a');
      P(c, 9, 12, 5, 2, '#414c67');
    } else {
      P(c, 3, 2, 4, 3, '#7583a0'); P(c, 1, 7, 5, 3, '#5c6b89'); P(c, 7, 6, 5, 3, '#3f4a65');
      P(c, 10, 2, 4, 3, '#7d8ba8'); P(c, 11, 10, 3, 4, '#343f59'); P(c, 3, 11, 4, 3, '#414c67');
      P(c, 8, 12, 3, 2, '#4b5773');
    }
    /* mossy seams and mineral glints */
    if (v % 2 === 0) { P(c, 2, 11, 3, 1, '#3f7d56'); P(c, 1, 12, 2, 1, '#356b4c'); }
    else { P(c, 10, 10, 2, 1, '#3a7a52'); }
    if (v === 2) { P(c, 8, 6, 1, 1, '#9fc4d8'); }
    if (v === 3) { P(c, 5, 4, 1, 1, '#b7d3e2'); }
    /* top ridge and cliff foot based on neighbours */
    if (!(mask & 1)) {
      P(c, 0, 0, 16, 1, '#b6c2d8');
      P(c, 0, 1, 16, 1, '#8b98b4');
      if (v % 2 === 0) { P(c, 2, 0, 5, 2, '#e4ecf8'); P(c, 10, 1, 4, 1, '#d8e2f2'); }
      else { P(c, 9, 0, 5, 2, '#e4ecf8'); P(c, 2, 1, 3, 1, '#cbd7ea'); }
    }
    if (!(mask & 2)) {
      P(c, 0, 14, 16, 2, '#333c56');
      P(c, 0, 15, 16, 1, '#252d43');
      P(c, 3, 14, 4, 1, '#535f7c'); P(c, 10, 14, 3, 1, '#48536f');
    }
    if (!(mask & 4)) P(c, 0, 0, 1, 16, '#39435d');
    if (!(mask & 8)) P(c, 15, 0, 1, 16, '#2c354d');
    if (wm & 16) P(c, 0, 0, 16, 2, '#252d43');
    if (wm & 32) P(c, 0, 13, 16, 3, '#36415c');
    if (wm & 64) P(c, 0, 0, 2, 16, '#2c354d');
    if (wm & 128) P(c, 14, 0, 2, 16, '#252d43');
  }

  function paintTree(c, v, mask, wm) {
    /* deep forest floor under canopy */
    var floor = (v % 2) ? '#255a3b' : '#225337';
    P(c, 0, 0, 16, 16, floor);
    P(c, 1, 10, 5, 2, '#1d4a31'); P(c, 9, 7, 5, 2, '#1d4a31');
    /* canopy lobes */
    var pal = [
      ['#123024', '#1a4c34', '#266b42', '#358a4e', '#64bd66', '#98dc80'],
      ['#143628', '#1d5238', '#2a7146', '#3b9454', '#6dc870', '#a4e27f'],
      ['#102d26', '#184a3c', '#226148', '#307f54', '#5db56c', '#8edb84']
    ][v % 3];
    var ox = (v === 1 ? 1 : (v === 3 ? -1 : 0));
    if (!(mask & 2)) {
      /* visible trunk where the forest edge opens below */
      P(c, 6, 10, 4, 6, '#33241f');
      P(c, 7, 10, 2, 5, '#6a4a34');
      P(c, 5, 15, 6, 1, '#2a1c18');
      P(c, 4, 14, 3, 1, '#4a3528'); P(c, 10, 14, 3, 1, '#4a3528');
    }
    /* canopy mass (slightly taller on open top edges) */
    var top = (mask & 1) ? 1 : 0;
    E(c, 5 + ox, 6 + top, 6, 5, pal[0]);
    E(c, 11 - ox, 6 + top, 5, 5, pal[0]);
    E(c, 8 + ox, 4 + top, 6, 5, pal[0]);
    E(c, 4 + ox, 6 + top, 5, 4, pal[1]);
    E(c, 11 - ox, 7 + top, 4, 4, pal[1]);
    E(c, 8 + ox, 5 + top, 5, 4, pal[2]);
    D(c, 5 + ox, 5 + top, 2, pal[3]); D(c, 10 - ox, 6 + top, 2, pal[3]);
    P(c, 6 + ox, 3 + top, 4, 2, pal[4]); P(c, 11 - ox, 5 + top, 2, 1, pal[4]);
    P(c, 7 + ox, 3 + top, 2, 1, pal[5]);
    P(c, 2, 9, 4, 2, pal[1]); P(c, 11, 10, 4, 2, pal[1]);
    P(c, 3, 12, 2, 1, pal[1]); P(c, 12, 12, 2, 1, pal[1]);
    if (v % 2 === 0) { P(c, 4, 8, 1, 1, '#ffd86a'); P(c, 13, 7, 1, 1, '#ff9ab4'); }
    if (v === 3) { P(c, 8, 8, 2, 1, pal[5]); P(c, 2, 7, 1, 1, pal[4]); }
    if (!(mask & 1)) { P(c, 5, 1, 4, 1, pal[5]); P(c, 10, 2, 2, 1, pal[4]); }
    if (!(mask & 4)) P(c, 0, 2, 1, 13, '#1a3f2f');
    if (!(mask & 8)) P(c, 15, 2, 1, 13, '#143327');
    /* shade cast on ground beside open edges */
    if (!(mask & 2)) { P(c, 0, 15, 16, 1, '#1a3f2f'); }
    if (!(mask & 4)) { P(c, 0, 4, 1, 12, '#173a2b'); }
    if (!(mask & 8)) { P(c, 15, 4, 1, 12, '#123024'); }
  }

  function paintFloor(c, v, mask, wm) {
    var bases = ['#c59a6a', '#be9364', '#cca171', '#c09463'];
    P(c, 0, 0, 16, 16, bases[v % 4]);
    var i;
    for (i = 0; i < 4; i++) {
      var y = i * 4;
      P(c, 0, y, 16, 1, '#8a5e3c');
      P(c, 0, y + 1, 16, 1, '#daae7a');
      P(c, (v * 3 + i * 5 + 2) % 14, y, 1, 4, '#7a5034');
      P(c, (v * 5 + i * 3 + 7) % 14, y + 2, 3, 1, '#d4a878');
    }
    P(c, 3 + (v % 4) * 2, 5, 1, 1, '#e8c898');
    P(c, 10 - (v % 3) * 2, 13, 1, 1, '#a97c50');
    if (v === 2) { P(c, 6, 9, 3, 1, '#9b7048'); P(c, 7, 10, 1, 1, '#9b7048'); }
    if (v === 0) { P(c, 12, 2, 2, 1, '#e0b684'); }
    if (!(mask & 1)) P(c, 0, 0, 16, 1, '#7a5034');
    if (!(mask & 4)) P(c, 0, 0, 1, 16, '#9b7048');
    if (!(mask & 8)) P(c, 15, 0, 1, 16, '#8a5e3c');
  }

  function paintPlank(c, v, mask, wm) {
    var bases = ['#b08250', '#aa7c4c', '#b78857', '#a57749'];
    P(c, 0, 0, 16, 16, bases[v % 4]);
    for (var y = 0; y < 16; y += 4) {
      P(c, 0, y, 16, 1, '#5a3822');
      P(c, 0, y + 1, 16, 1, '#d4a56f');
      P(c, ((v * 3 + y * 2 + 3) % 14), y, 1, 4, '#6a452a');
      P(c, 2 + ((v + y) % 4) * 3, y + 2, 3, 1, '#93673d');
    }
    P(c, 3, 2, 1, 1, '#e6d2a8'); P(c, 11, 6, 1, 1, '#e6d2a8');
    P(c, 6, 10, 1, 1, '#e6d2a8'); P(c, 13, 14, 1, 1, '#e6d2a8');
    if (v % 2 === 0) { P(c, 8, 11, 3, 1, '#7f5a37'); P(c, 9, 12, 1, 1, '#7f5a37'); }
    if (wm) {
      var wet = '#7d5c3f';
      if (wm & 16) P(c, 0, 0, 16, 2, wet);
      if (wm & 32) P(c, 0, 14, 16, 2, wet);
      if (wm & 64) P(c, 0, 0, 2, 16, wet);
      if (wm & 128) P(c, 14, 0, 2, 16, wet);
      if (wm & 32) P(c, 3, 14, 4, 1, '#3f7d68');
    }
  }

  function paintRug(c, v, mask, wm) {
    P(c, 0, 0, 16, 16, '#8f2a36');
    P(c, 2, 2, 12, 12, '#a83a42');
    /* woven pattern */
    if (v % 2 === 0) {
      P(c, 7, 4, 2, 1, '#e8c56a'); P(c, 6, 5, 4, 1, '#d9a94e'); P(c, 5, 6, 6, 4, '#b77a32');
      P(c, 6, 10, 4, 1, '#d9a94e'); P(c, 7, 11, 2, 1, '#e8c56a');
      P(c, 7, 7, 2, 2, '#ffe9a8'); P(c, 8, 8, 1, 1, '#8f2a36');
    } else {
      P(c, 4, 4, 8, 2, '#d9a94e'); P(c, 4, 10, 8, 2, '#d9a94e');
      P(c, 6, 6, 4, 4, '#b77a32'); P(c, 7, 7, 2, 2, '#ffe9a8');
      P(c, 3, 7, 10, 1, '#e8c56a');
    }
    P(c, 2, 3, 1, 1, '#ffe9a8'); P(c, 13, 3, 1, 1, '#ffe9a8');
    P(c, 2, 12, 1, 1, '#ffe9a8'); P(c, 13, 12, 1, 1, '#ffe9a8');
    /* gold border only on open edges, so adjacent rug tiles merge */
    var gold = '#e8b64a', goldD = '#a8752a';
    if (!(mask & 1)) { P(c, 0, 0, 16, 2, gold); P(c, 0, 1, 16, 1, '#ffe08a'); P(c, 0, 2, 16, 1, goldD); }
    if (!(mask & 2)) { P(c, 0, 14, 16, 2, goldD); P(c, 0, 14, 16, 1, gold); P(c, 0, 13, 16, 1, '#7a1e2a'); }
    if (!(mask & 4)) { P(c, 0, 0, 2, 16, gold); P(c, 1, 0, 1, 16, '#ffe08a'); P(c, 2, 0, 1, 16, goldD); }
    if (!(mask & 8)) { P(c, 14, 0, 2, 16, goldD); P(c, 14, 0, 1, 16, gold); P(c, 13, 0, 1, 16, '#7a1e2a'); }
    if (!(mask & 4) && !(mask & 1)) { P(c, 0, 0, 3, 3, '#ffe08a'); P(c, 1, 1, 1, 1, '#8f2a36'); }
    if (!(mask & 8) && !(mask & 1)) { P(c, 13, 0, 3, 3, '#ffe08a'); P(c, 14, 1, 1, 1, '#8f2a36'); }
    if (!(mask & 4) && !(mask & 2)) { P(c, 0, 13, 3, 3, '#c8943a'); P(c, 1, 14, 1, 1, '#ffe08a'); }
    if (!(mask & 8) && !(mask & 2)) { P(c, 13, 13, 3, 3, '#c8943a'); P(c, 14, 14, 1, 1, '#ffe08a'); }
  }

  function paintStone(c, v, mask, wm) {
    var bases = ['#78879a', '#728194', '#7f8ea1', '#6d7c90'];
    P(c, 0, 0, 16, 16, bases[v % 4]);
    /* irregular flagstone joints */
    P(c, 0, (v % 2 ? 7 : 8), 16, 1, '#4c596d');
    P(c, (v % 2 ? 5 : 10), 0, 1, 8, '#4c596d');
    P(c, (v % 2 ? 11 : 6), 8, 1, 8, '#4c596d');
    P(c, 1, 1, 4, 1, '#98a8ba'); P(c, 9, 9, 4, 1, '#95a5b8');
    P(c, 11, 2, 3, 1, '#8b9bae'); P(c, 2, 10, 3, 1, '#8b9bae');
    if (v === 1) { P(c, 10, 11, 3, 2, '#3f8f5c'); P(c, 11, 10, 1, 1, '#6fc47a'); }
    if (v === 3) { P(c, 3, 3, 2, 1, '#5d6c80'); P(c, 9, 12, 2, 1, '#5d6c80'); }
    if (wm) {
      if (wm & 16) P(c, 0, 0, 16, 1, '#4c596d');
      if (wm & 32) P(c, 0, 15, 16, 1, '#3c485b');
      if (wm & 64) P(c, 0, 0, 1, 16, '#4c596d');
      if (wm & 128) P(c, 15, 0, 1, 16, '#3c485b');
    }
    if (!(mask & 1)) P(c, 0, 0, 16, 1, '#a6b5c6');
    if (!(mask & 2)) P(c, 0, 15, 16, 1, '#465368');
    if (!(mask & 4)) P(c, 0, 0, 1, 16, '#8fa0b2');
    if (!(mask & 8)) P(c, 15, 0, 1, 16, '#465368');
  }

  function paintWall(c, v, mask, wm) {
    /* Warm half-timbered plaster wall used by local interiors, matching the
       cream-and-timber houses of Driftwood village. Neighbour masks keep
       crown, corner posts and wainscot attached to the room edges. */
    var plasters = ['#e6d2a8', '#e0c99c', '#ead6ae', '#dcc497'];
    P(c, 0, 0, 16, 16, plasters[v % 4]);
    var i, x, y;
    /* soft plaster mottling and hairline cracks */
    for (i = 0; i < 3; i++) {
      x = 2 + Math.floor(hash(i, v, 447) * 11);
      y = 4 + Math.floor(hash(i, v, 448) * 10);
      P(c, x, y, 3, 1, i % 2 ? '#f2e2bd' : '#cdb68a');
    }
    if (v === 0) { P(c, 10, 5, 3, 1, '#d0b68c'); P(c, 11, 6, 1, 1, '#d0b68c'); }
    else if (v === 1) { P(c, 5, 8, 1, 3, '#c2aa80'); P(c, 6, 9, 1, 1, '#c2aa80'); }
    else if (v === 2) { P(c, 11, 10, 2, 1, '#f6e8c8'); P(c, 5, 4, 1, 1, '#f6e8c8'); }
    else { P(c, 9, 9, 3, 1, '#d0b68a'); P(c, 4, 6, 2, 1, '#f0dfba'); }
    /* vertical timber stud at the left edge creates a half-timber rhythm */
    P(c, 0, 0, 1, 16, '#3d251a');
    P(c, 1, 0, 1, 16, '#8a5a36');
    if (v % 2 === 0) { P(c, 1, 4, 1, 1, '#b98258'); P(c, 1, 11, 1, 1, '#6a4029'); }
    P(c, 3, 8, 1, 1, '#a88e68');
    if (v % 2) P(c, 12, 3, 1, 1, '#a88e68');
    /* small lived-in wall touches */
    if (v === 1) {
      P(c, 10, 1, 1, 1, '#8a5a36');
      P(c, 10, 2, 1, 4, '#3f8a52'); P(c, 9, 3, 1, 2, '#5fbe6a'); P(c, 11, 3, 1, 3, '#2e7a48');
      P(c, 9, 5, 1, 1, '#64bd66');
    } else if (v === 3) {
      P(c, 10, 3, 2, 1, '#5a3822'); P(c, 11, 4, 1, 2, '#c9a45a'); P(c, 11, 6, 1, 1, '#8ff0a8');
    } else if (v === 0) {
      P(c, 10, 2, 3, 3, '#6a4029'); P(c, 11, 3, 1, 1, '#f4e4bc');
    }
    /* bottom wainscot and baseboard only where the wall opens onto a room */
    if (!(mask & 2)) {
      P(c, 0, 10, 16, 2, '#2a1810');
      P(c, 0, 10, 16, 1, '#96603a'); P(c, 0, 11, 16, 1, '#6a4029');
      P(c, 0, 12, 16, 3, '#3a2118');
      for (i = 0; i < 4; i++) {
        var px = 1 + i * 4;
        var pc = ((i + v) % 2) ? '#8a5630' : '#a86a3a';
        P(c, px, 12, 3, 2, pc);
        P(c, px, 12, 3, 1, ((i + v) % 2) ? '#b87c48' : '#d4925a');
      }
      P(c, 0, 14, 16, 1, '#c9a46a');
      P(c, 0, 15, 16, 1, '#1a0908');
    }
    /* crown beam along open top edges */
    if (!(mask & 1)) {
      P(c, 0, 0, 16, 2, '#2a1810');
      P(c, 0, 1, 16, 1, '#7a4a2c');
      P(c, 1, 1, 6, 1, '#b98258');
      P(c, 0, 2, 16, 1, '#4a2c1c');
    } else {
      P(c, 0, 0, 16, 1, '#c6ae82');
    }
    /* corner posts on open sides */
    if (!(mask & 4)) {
      P(c, 0, 0, 2, 16, '#2a1810');
      P(c, 1, 2, 1, 11, '#7a4a2c');
    }
    if (!(mask & 8)) {
      P(c, 14, 0, 2, 16, '#1e110c');
      P(c, 14, 2, 1, 11, '#5a3520');
    }
    if (wm & 16) P(c, 0, 0, 16, 1, '#241812');
    if (wm & 32) P(c, 0, 15, 16, 1, '#120b0a');
  }

  function paintBridge(c, v, mask, wm) {
    var horiz = !!(mask & 12) && !((mask & 3) === 3);
    var O = '#18213a';
    var D0 = '#cfd8e6', D1 = '#f1f5fb', D2 = '#aeb9cc', D3 = '#7f8ca3', D4 = '#53617a';
    /* high-contrast stone deck with a dark continuous silhouette */
    P(c, 0, 0, 16, 16, O);
    P(c, 1, 1, 14, 14, D0);
    P(c, 1, 1, 14, 2, D1);
    P(c, 1, 8, 14, 1, D4);
    P(c, 7, 1, 1, 7, D4);
    P(c, 4, 9, 1, 6, D4); P(c, 12, 9, 1, 6, D4);
    P(c, 2, 3, 4, 1, D2); P(c, 9, 4, 4, 1, D2);
    P(c, 2, 11, 1, 3, D1); P(c, 6, 11, 5, 1, D1); P(c, 13, 11, 1, 3, D2);
    P(c, 6, 13, 3, 1, D2); P(c, 13, 3, 1, 2, D3);
    if (v % 2 === 0) { P(c, 11, 13, 3, 1, '#6fcf7b'); P(c, 2, 6, 2, 1, '#6fcf7b'); }
    if (v === 3) P(c, 8, 10, 3, 1, D1);
    var railHi = '#f8fbff', rail = '#6f82a4', railD = '#1b2740', railMid = '#3f5274', post = '#28344e', postCap = '#ffe2a0';
    if (horiz) {
      /* bridge runs left-right: bright capped rails along top and bottom */
      if (!(mask & 1)) {
        P(c, 0, 0, 16, 4, railD); P(c, 0, 1, 16, 2, rail); P(c, 0, 1, 16, 1, railHi);
        P(c, 2, 0, 3, 4, post); P(c, 2, 0, 3, 1, postCap); P(c, 11, 0, 3, 4, post); P(c, 11, 0, 3, 1, postCap);
      }
      if (!(mask & 2)) {
        P(c, 0, 12, 16, 4, railD); P(c, 0, 13, 16, 2, railMid); P(c, 0, 14, 16, 1, rail);
        P(c, 2, 12, 3, 4, post); P(c, 2, 12, 3, 1, postCap); P(c, 11, 12, 3, 4, post); P(c, 11, 12, 3, 1, postCap);
      }
      if (!(mask & 4)) { P(c, 0, 0, 3, 16, railD); P(c, 1, 0, 1, 16, railHi); }
      if (!(mask & 8)) { P(c, 13, 0, 3, 16, railD); P(c, 14, 0, 1, 16, rail); }
    } else {
      /* bridge runs up-down: bright capped rails along left and right */
      if (!(mask & 4)) {
        P(c, 0, 0, 4, 16, railD); P(c, 1, 0, 2, 16, rail); P(c, 1, 0, 1, 16, railHi);
        var ply = (v % 2 === 0) ? [1, 9] : [4, 12];
        for (var pi = 0; pi < 2; pi++) {
          P(c, 0, ply[pi], 4, 4, post); P(c, 0, ply[pi], 4, 1, postCap);
        }
      }
      if (!(mask & 8)) {
        P(c, 12, 0, 4, 16, railD); P(c, 13, 0, 2, 16, railMid); P(c, 14, 0, 1, 16, rail);
        var pry = (v % 2 === 0) ? [1, 9] : [4, 12];
        for (var pj = 0; pj < 2; pj++) {
          P(c, 12, pry[pj], 4, 4, post); P(c, 12, pry[pj], 4, 1, postCap);
        }
      }
      /* solid end curbs make the repaired span read clearly from either bank */
      if (!(mask & 1)) {
        P(c, 0, 0, 16, 3, railD);
        P(c, 1, 1, 14, 1, railHi);
        P(c, 3, 0, 2, 3, post); P(c, 3, 0, 2, 1, postCap);
        P(c, 11, 0, 2, 3, post); P(c, 11, 0, 2, 1, postCap);
      }
      if (!(mask & 2)) {
        P(c, 0, 13, 16, 3, railD);
        P(c, 1, 14, 14, 1, rail);
        P(c, 3, 13, 2, 3, post); P(c, 3, 13, 2, 1, postCap);
        P(c, 11, 13, 2, 3, post); P(c, 11, 13, 2, 1, postCap);
      }
    }
  }

  function paintBroken(c, v, mask, wm) {
    /* open river through the failed span, with bright torn bridge ends */
    waterBase(c, 'river', (v + 1) % 4);
    P(c, 0, 6, 16, 2, '#154a72');
    P(c, 2, 11, 9, 1, '#154a72');
    var O = '#1a2038';
    var D0 = '#d7dfec', D1 = '#f6f8fd', D2 = '#a9b5c9', D3 = '#6d7b94';
    var TIM = '#b9793f', TIMD = '#6e4428', TIMHI = '#f5c58a';
    var up = !!(mask & 1), down = !!(mask & 2), lf = !!(mask & 4), rt = !!(mask & 8);
    if (up && down) {
      /* middle of the collapsed span: dark water, foam and outlined debris */
      P(c, 2, 4, 4, 1, '#eaffff'); P(c, 10, 8, 2, 1, '#a8f0ff');
      P(c, 5, 9, 3, 1, '#eaffff'); P(c, 11, 12, 4, 1, '#8fe8ff');
      P(c, 0, 1, 6, 5, O); P(c, 1, 2, 4, 3, D0); P(c, 1, 2, 4, 1, D1); P(c, 3, 4, 2, 1, D2);
      P(c, 9, 10, 7, 4, O); P(c, 10, 11, 5, 2, TIM); P(c, 10, 11, 3, 1, TIMHI);
      P(c, 7, 6, 3, 2, O); P(c, 8, 6, 1, 1, TIM);
      P(c, 13, 3, 3, 2, O); P(c, 14, 3, 1, 1, D1);
      P(c, 5, 13, 4, 1, '#a8f0ff');
    } else if (down && !up) {
      /* north abutment: bright deck at the top, torn lip and splinters below */
      P(c, 0, 0, 16, 10, O);
      P(c, 1, 0, 14, 8, D0);
      P(c, 1, 0, 14, 2, D1);
      P(c, 1, 6, 14, 2, D3); P(c, 1, 6, 14, 1, D2);
      P(c, 2, 3, 4, 1, '#ffffff'); P(c, 9, 4, 5, 1, D2);
      P(c, 5, 1, 1, 6, D3); P(c, 11, 1, 1, 6, D3);
      /* jagged beams hanging into the gap */
      P(c, 2, 9, 3, 4, O); P(c, 3, 9, 2, 3, TIM); P(c, 3, 9, 1, 2, TIMHI);
      P(c, 6, 9, 3, 6, O); P(c, 7, 9, 2, 5, TIMD); P(c, 7, 9, 1, 3, TIM); P(c, 7, 9, 1, 2, TIMHI);
      P(c, 11, 9, 3, 5, O); P(c, 12, 9, 2, 4, TIM); P(c, 12, 9, 1, 2, TIMHI);
      /* dangling pale rope and foam at the broken lip */
      P(c, 10, 9, 1, 6, O); P(c, 10, 10, 1, 4, '#f4e6b8');
      P(c, 4, 11, 4, 1, '#eaffff'); P(c, 12, 13, 3, 1, '#8fe8ff');
    } else if (up && !down) {
      /* south abutment: torn lip above, bright solid deck at the bottom */
      P(c, 0, 6, 16, 10, O);
      P(c, 1, 8, 14, 7, D0);
      P(c, 1, 8, 14, 1, D3);
      P(c, 1, 9, 14, 2, D1);
      P(c, 1, 13, 14, 2, D3); P(c, 1, 13, 14, 1, D2);
      P(c, 4, 9, 1, 7, D3); P(c, 11, 9, 1, 7, D3);
      P(c, 2, 11, 4, 1, '#ffffff'); P(c, 9, 12, 4, 1, D2);
      /* jagged beams rising into the gap */
      P(c, 3, 1, 3, 7, O); P(c, 4, 2, 2, 6, TIM); P(c, 4, 1, 2, 3, TIMHI);
      P(c, 9, 0, 3, 8, O); P(c, 10, 1, 2, 7, TIMD); P(c, 10, 0, 1, 4, TIM); P(c, 10, 0, 1, 2, TIMHI);
      P(c, 13, 2, 2, 6, O); P(c, 13, 3, 1, 5, TIM);
      P(c, 6, 1, 1, 7, O); P(c, 6, 2, 1, 5, '#f4e6b8');
      P(c, 1, 5, 3, 1, '#eaffff'); P(c, 11, 4, 4, 1, '#8fe8ff');
    } else {
      /* detached chunk / horizontal break with a bright water gap */
      P(c, 6, 3, 4, 1, '#eaffff'); P(c, 7, 8, 2, 1, '#a8f0ff'); P(c, 6, 13, 4, 1, '#8fe8ff');
      P(c, 0, 2, 6, 12, O); P(c, 1, 3, 4, 10, D0);
      P(c, 1, 3, 4, 2, D1); P(c, 1, 8, 4, 1, D3); P(c, 1, 11, 4, 2, D2);
      P(c, 10, 2, 6, 12, O); P(c, 11, 3, 4, 10, D0);
      P(c, 11, 3, 4, 2, D1); P(c, 11, 8, 4, 1, D3); P(c, 11, 11, 4, 2, D2);
      /* splinters and fallen timber in the gap */
      P(c, 5, 5, 3, 2, O); P(c, 6, 5, 1, 1, TIM);
      P(c, 8, 10, 3, 2, O); P(c, 9, 10, 1, 1, TIMHI);
      P(c, 4, 12, 2, 3, O); P(c, 4, 12, 1, 2, TIMD);
      P(c, 10, 4, 2, 3, O); P(c, 11, 4, 1, 2, TIM);
    }
    if (v % 2 === 0) { P(c, 1, 7, 1, 1, '#6fcf7b'); P(c, 14, 13, 1, 1, '#6fcf7b'); }
  }

  function paintTileArt(c, art, v, mask, wm, enc) {
    switch (art) {
      case 'grass': paintGrass(c, v, mask, wm, enc); return;
      case 'flowers': paintFlowers(c, v, mask, wm, enc); return;
      case 'road': paintRoad(c, v, mask, wm); return;
      case 'path': paintPath(c, v, mask, wm, enc); return;
      case 'sand': paintSand(c, v, mask, wm, enc); return;
      case 'sea': waterBase(c, 'sea', v); paintWaterEdge(c, 'sea', v, wm); return;
      case 'river': waterBase(c, 'river', v); paintWaterEdge(c, 'river', v, wm); return;
      case 'water': waterBase(c, 'water', v); paintWaterEdge(c, 'water', v, wm); return;
      case 'mountain': paintMountain(c, v, mask, wm); return;
      case 'tree': paintTree(c, v, mask, wm); return;
      case 'floor': paintFloor(c, v, mask, wm); return;
      case 'plank': paintPlank(c, v, mask, wm); return;
      case 'rug': paintRug(c, v, mask, wm); return;
      case 'stone': paintStone(c, v, mask, wm); return;
      case 'wall': paintWall(c, v, mask, wm); return;
      case 'bridge': paintBridge(c, v, mask, wm); return;
      case 'broken': paintBroken(c, v, mask, wm); return;
      default:
        P(c, 0, 0, 16, 16, '#3f9c56');
        loserGrassDot(c, v);
    }
  }
  function loserGrassDot(c, v) {
    P(c, 3 + (v % 3) * 4, 7, 2, 1, '#348a50');
    P(c, 5 + (v % 2) * 3, 11, 1, 2, '#63c46a');
  }

  /* ------------------------------------------------------------------ *
   *  Local fallback leader (full tile-scale height, used only when the
   *  shared Sanctuary hero painter is unavailable)
   * ------------------------------------------------------------------ */
  function drawLeader(g, x, y, facing, step, t) {
    x = Math.round(Number(x) || 0);
    y = Math.round(Number(y) || 0);
    var dir = (facing === 'up' || facing === 'left' || facing === 'right') ? facing : 'down';
    var anim = (step === 1) ? 1 : (step === 2 ? 2 : 0);
    var bob = anim === 0 ? (Math.sin(t * 2.6) > 0.55 ? -1 : 0) : (anim === 1 ? -1 : 0);
    var O = '#141a2c', RED = '#d8343e', RHI = '#ff6a55', RLO = '#9c2038', RDK = '#6e1730';
    var ST = '#eef4f7', SHI = '#ffffff', SM = '#bccbd8', SLO = '#7c90a6';
    var GOLD = '#ffd05a', GH = '#fff2b0', SKIN = '#f6cc9e', SKD = '#cf946b';
    var HAIR = '#7a4526', HHI = '#b9793d', BOOT = '#5c3a2c', BOOTH = '#8a5a3c', TRO = '#2f4f8c';

    /* ground shadow */
    P(g, x - 5, y - 1, 10, 2, '#12323c');
    P(g, x - 3, y + 1, 6, 1, '#12323c');

    if (dir === 'down') {
      var ll = anim === 1 ? -1 : 0, rl = anim === 2 ? -1 : 0;
      /* boots and legs */
      P(g, x - 3, y - 5, 3, 4, TRO); P(g, x + 1, y - 5, 3, 4, TRO);
      P(g, x - 4, y - 2 + ll, 3, 3, BOOT); P(g, x + 1, y - 2 + rl, 3, 3, BOOT);
      P(g, x - 4, y - 2 + ll, 3, 1, BOOTH); P(g, x + 1, y - 2 + rl, 3, 1, BOOTH);
      /* cape and red tunic */
      P(g, x - 5, y - 12 + bob, 10, 9, O);
      P(g, x - 4, y - 11 + bob, 8, 7, RED);
      P(g, x - 4, y - 11 + bob, 2, 6, RHI);
      P(g, x + 2, y - 10 + bob, 2, 5, RLO);
      P(g, x - 3, y - 6 + bob, 6, 1, GOLD);
      P(g, x + 1, y - 5 + bob, 2, 2, RDK);
      /* pauldrons and arms */
      P(g, x - 6, y - 11 + bob, 2, 3, ST); P(g, x - 6, y - 11 + bob, 1, 2, SHI);
      P(g, x + 4, y - 11 + bob, 2, 3, SM); P(g, x + 5, y - 9 + bob, 1, 2, SKIN);
      /* tiny sword at the side */
      P(g, x + 6, y - 8 + bob, 1, 6, '#dfe8f2'); P(g, x + 5, y - 3 + bob, 3, 1, GOLD);
      /* head and hair */
      P(g, x - 4, y - 18 + bob, 8, 7, O);
      P(g, x - 3, y - 16 + bob, 6, 5, SKIN);
      P(g, x - 3, y - 18 + bob, 6, 2, HAIR); P(g, x - 2, y - 18 + bob, 3, 1, HHI);
      P(g, x - 4, y - 17 + bob, 1, 2, HAIR); P(g, x + 3, y - 17 + bob, 1, 2, HAIR);
      P(g, x - 2, y - 14 + bob, 1, 1, O); P(g, x + 1, y - 14 + bob, 1, 1, O);
      P(g, x - 1, y - 12 + bob, 2, 1, SKD);
      P(g, x - 1, y - 11 + bob, 2, 1, RHI);
      return;
    }
    if (dir === 'up') {
      var ul = anim === 1 ? -1 : 0, ur = anim === 2 ? -1 : 0;
      P(g, x - 3, y - 5, 3, 4, TRO); P(g, x + 1, y - 5, 3, 4, TRO);
      P(g, x - 4, y - 2 + ul, 3, 3, BOOT); P(g, x + 1, y - 2 + ur, 3, 3, BOOT);
      /* cloak seen from behind */
      P(g, x - 5, y - 12 + bob, 10, 9, O);
      P(g, x - 4, y - 11 + bob, 8, 8, RED);
      P(g, x - 4, y - 11 + bob, 2, 7, RHI);
      P(g, x + 2, y - 10 + bob, 2, 6, RLO);
      P(g, x - 2, y - 8 + bob, 4, 5, '#8a5a3c');
      P(g, x - 1, y - 7 + bob, 2, 3, '#c98b55');
      P(g, x - 3, y - 12 + bob, 6, 1, GOLD);
      P(g, x - 6, y - 11 + bob, 2, 3, ST); P(g, x + 4, y - 11 + bob, 2, 3, SM);
      /* back of head / hair */
      P(g, x - 4, y - 18 + bob, 8, 7, O);
      P(g, x - 3, y - 17 + bob, 6, 4, HAIR);
      P(g, x - 2, y - 17 + bob, 3, 1, HHI);
      P(g, x - 3, y - 13 + bob, 6, 2, SKD);
      return;
    }
    /* side view, drawn facing right then mirrored */
    var flip = dir === 'left';
    function S(lx, ly, w, h, c) {
      var gx = flip ? (x - 6 - lx) : (x - 6 + lx);
      P(g, gx, ly, w, h, c);
    }
    var fl = anim === 1 ? -1 : 0, bl = anim === 2 ? -1 : 0;
    S(2, y - 5, 3, 4, TRO); S(7, y - 5, 3, 4, TRO);
    S(1, y - 2 + fl, 4, 3, BOOT); S(7, y - 2 + bl, 4, 3, BOOT);
    S(1, y - 2 + fl, 4, 1, BOOTH);
    /* trailing cape */
    S(1, y - 12 + bob, 3, 8, RLO); S(1, y - 11 + bob, 2, 6, RDK);
    /* body */
    S(3, y - 12 + bob, 7, 8, O);
    S(4, y - 11 + bob, 5, 6, RED);
    S(4, y - 11 + bob, 1, 5, RHI);
    S(8, y - 8 + bob, 2, 2, GOLD);
    /* arm and sword */
    S(7, y - 10 + bob, 2, 4, ST); S(7, y - 10 + bob, 1, 3, SHI);
    S(9, y - 8 + bob, 2, 5, '#dfe8f2'); S(9, y - 3 + bob, 2, 1, GOLD);
    /* head */
    S(3, y - 18 + bob, 6, 7, O);
    S(4, y - 16 + bob, 4, 5, SKIN);
    S(4, y - 18 + bob, 5, 2, HAIR); S(5, y - 18 + bob, 2, 1, HHI);
    S(9, y - 15 + bob, 1, 2, SKD);
    S(7, y - 14 + bob, 1, 1, O);
    S(4, y - 12 + bob, 2, 1, SKD);
  }

  /* ------------------------------------------------------------------ *
   *  Miniature overworld leader: a compact ~10 x 13 sprite with a bright
   *  red cape, clearly smaller than the tall local Sanctuary hero.
   * ------------------------------------------------------------------ */
  function drawMiniLeader(g, x, y, facing, step, t) {
    x = Math.round(Number(x) || 0);
    y = Math.round(Number(y) || 0);
    var dir = (facing === 'up' || facing === 'left' || facing === 'right') ? facing : 'down';
    var anim = (step === 1) ? 1 : (step === 2 ? 2 : 0);
    var bob = anim === 0 ? (Math.sin(t * 3.1) > 0.62 ? -1 : 0) : -1;
    var O = '#141a2c';
    var RED = '#e2353f', RHI = '#ff7360', RLO = '#a8243a', RDK = '#741932';
    var ST = '#eef4f7', SM = '#b8c8d8';
    var SKIN = '#f6cc9e', HAIR = '#7a4526', HHI = '#b9793d';
    var BOOT = '#4f3328', BOOTH = '#8a5a3c', TRO = '#2f4f8c', GOLD = '#ffd05a';

    /* footprint shadow: spans x-4..x+4, y-1..y (boundary y+1) */
    P(g, x - 4, y - 1, 9, 2, '#12323c');

    if (dir === 'down') {
      var ll = anim === 1 ? -1 : 0, rl = anim === 2 ? -1 : 0;
      /* boots and legs */
      P(g, x - 3, y - 4, 2, 2, TRO); P(g, x + 1, y - 4, 2, 2, TRO);
      P(g, x - 4, y - 2 + ll, 3, 2, O); P(g, x - 4, y - 2 + ll, 2, 1, BOOTH);
      P(g, x + 1, y - 2 + rl, 3, 2, O); P(g, x + 1, y - 2 + rl, 2, 1, BOOTH);
      /* outlined red cape and tunic, full 10 px silhouette */
      P(g, x - 5, y - 8 + bob, 10, 5, O);
      P(g, x - 4, y - 8 + bob, 8, 4, RED);
      P(g, x - 4, y - 8 + bob, 2, 4, RHI);
      P(g, x + 2, y - 7 + bob, 2, 4, RLO);
      P(g, x - 5, y - 6 + bob, 1, 3, RLO);
      P(g, x + 4, y - 6 + bob, 1, 3, RDK);
      P(g, x - 4, y - 8 + bob, 2, 2, ST);
      P(g, x + 2, y - 8 + bob, 2, 2, SM);
      P(g, x - 1, y - 4 + bob, 3, 1, GOLD);
      P(g, x + 1, y - 3 + bob, 1, 1, RDK);
      /* head with hair outline and bright eyes */
      P(g, x - 3, y - 11 + bob, 7, 5, O);
      P(g, x - 2, y - 10 + bob, 5, 4, SKIN);
      P(g, x - 2, y - 11 + bob, 4, 2, HAIR);
      P(g, x - 2, y - 11 + bob, 2, 1, HHI);
      P(g, x - 3, y - 10 + bob, 1, 2, HAIR);
      P(g, x + 2, y - 10 + bob, 1, 2, HAIR);
      P(g, x - 1, y - 8 + bob, 1, 1, O);
      P(g, x + 1, y - 8 + bob, 1, 1, O);
      P(g, x, y - 7 + bob, 1, 1, '#cf946b');
      return;
    }
    if (dir === 'up') {
      var ul = anim === 1 ? -1 : 0, ur = anim === 2 ? -1 : 0;
      P(g, x - 3, y - 4, 2, 2, TRO); P(g, x + 1, y - 4, 2, 2, TRO);
      P(g, x - 4, y - 2 + ul, 3, 2, O); P(g, x - 4, y - 2 + ul, 2, 1, BOOT);
      P(g, x + 1, y - 2 + ur, 3, 2, O); P(g, x + 1, y - 2 + ur, 2, 1, BOOT);
      /* back of the red cape with a small pack */
      P(g, x - 5, y - 8 + bob, 10, 6, O);
      P(g, x - 4, y - 8 + bob, 8, 5, RED);
      P(g, x - 4, y - 8 + bob, 2, 5, RHI);
      P(g, x + 2, y - 7 + bob, 2, 5, RLO);
      P(g, x - 1, y - 7 + bob, 3, 3, '#8a5a3c');
      P(g, x, y - 7 + bob, 1, 2, '#c98b55');
      P(g, x - 4, y - 8 + bob, 2, 2, ST);
      P(g, x + 2, y - 8 + bob, 2, 2, SM);
      P(g, x - 1, y - 8 + bob, 3, 1, GOLD);
      /* hair from behind */
      P(g, x - 3, y - 11 + bob, 7, 5, O);
      P(g, x - 2, y - 10 + bob, 5, 3, HAIR);
      P(g, x - 2, y - 10 + bob, 2, 1, HHI);
      P(g, x - 2, y - 7 + bob, 5, 1, '#cf946b');
      return;
    }
    /* side view, drawn facing right then mirrored inside the 10 px box */
    var flip = dir === 'left';
    function S(lx, ly, w, h, c) {
      var gx = flip ? (x + 5 - lx - w) : (x - 5 + lx);
      P(g, gx, ly, w, h, c);
    }
    var fl = anim === 1 ? -1 : 0, bl = anim === 2 ? -1 : 0;
    S(2, y - 4, 2, 2, TRO); S(6, y - 4, 2, 2, TRO);
    S(1, y - 2 + fl, 3, 2, O); S(1, y - 2 + fl, 2, 1, BOOT);
    S(6, y - 2 + bl, 3, 2, O); S(6, y - 2 + bl, 2, 1, BOOT);
    /* trailing bright cape */
    S(0, y - 8 + bob, 3, 6, O);
    S(1, y - 8 + bob, 2, 5, RLO);
    S(1, y - 7 + bob, 1, 4, RDK);
    /* body and red tunic */
    S(3, y - 8 + bob, 6, 5, O);
    S(4, y - 8 + bob, 4, 4, RED);
    S(4, y - 8 + bob, 1, 4, RHI);
    S(7, y - 7 + bob, 2, 3, RLO);
    S(4, y - 4 + bob, 4, 1, GOLD);
    S(7, y - 7 + bob, 2, 3, ST);
    S(7, y - 7 + bob, 1, 2, '#ffffff');
    /* head */
    S(3, y - 11 + bob, 6, 5, O);
    S(4, y - 10 + bob, 4, 4, SKIN);
    S(4, y - 11 + bob, 4, 2, HAIR);
    S(4, y - 11 + bob, 2, 1, HHI);
    S(7, y - 8 + bob, 1, 1, O);
  }

  /* ------------------------------------------------------------------ *
   *  Event art
   * ------------------------------------------------------------------ */
  function fightFoeId(map, ev) {
    if (!ev) return 'rat';
    var list = (map && Array.isArray(map.events)) ? map.events : [];
    for (var i = 0; i < list.length; i++) {
      var src = list[i];
      if (!src || (src.id !== ev.id && !(src.x === ev.x && src.y === ev.y))) continue;
      var cases = Array.isArray(src.cases) ? src.cases : [];
      for (var c = 0; c < cases.length; c++) {
        var effs = (cases[c] && Array.isArray(cases[c].effects)) ? cases[c].effects : [];
        for (var e = 0; e < effs.length; e++) {
          var b = effs[e] && effs[e].battle;
          if (b && Array.isArray(b.ids) && b.ids.length) return String(b.ids[0]);
        }
      }
    }
    if (Array.isArray(ev.ids) && ev.ids.length) return String(ev.ids[0]);
    if (ev.foe) return String(ev.foe);
    return 'rat';
  }

  function paintSign(g, wx, wy, t) {
    P(g, wx + 2, wy + 14, 12, 2, '#17323c');
    P(g, wx + 7, wy + 8, 2, 7, '#3f2518');
    P(g, wx + 8, wy + 8, 1, 6, '#8a5a3c');
    P(g, wx + 2, wy + 3, 13, 8, '#2a1a12');
    P(g, wx + 3, wy + 4, 11, 6, '#cf955c');
    P(g, wx + 3, wy + 4, 11, 1, '#f0bc7c'); P(g, wx + 3, wy + 9, 11, 1, '#9c6a3c');
    P(g, wx + 14, wy + 5, 2, 4, '#cf955c'); P(g, wx + 15, wy + 3, 1, 8, '#2a1a12');
    P(g, wx + 4, wy + 6, 8, 1, '#ffd766');
    P(g, wx + 4, wy + 8, 5, 1, '#7a4a2c');
    P(g, wx + 13, wy + 4, 1, 1, '#fff0c4');
  }

  function paintChest(g, wx, wy, t) {
    P(g, wx + 2, wy + 14, 12, 2, '#17323c');
    /* base and lid */
    P(g, wx + 1, wy + 7, 14, 7, '#2a1a12');
    P(g, wx + 2, wy + 8, 12, 5, '#8a5630');
    P(g, wx + 2, wy + 8, 12, 1, '#c88f55');
    P(g, wx + 2, wy + 12, 12, 1, '#5a3520');
    P(g, wx + 1, wy + 4, 14, 4, '#2a1a12');
    P(g, wx + 2, wy + 5, 12, 3, '#b07a3f');
    P(g, wx + 3, wy + 5, 10, 1, '#e8b77c');
    /* gold bands, lock and rivets */
    P(g, wx + 4, wy + 5, 1, 8, '#f0c24e'); P(g, wx + 11, wy + 5, 1, 8, '#d9a63a');
    P(g, wx + 2, wy + 7, 12, 1, '#c8943a');
    P(g, wx + 7, wy + 8, 2, 3, '#ffe070'); P(g, wx + 8, wy + 9, 1, 1, '#7a4a1c');
    P(g, wx + 2, wy + 12, 1, 1, '#ffe9a8'); P(g, wx + 13, wy + 12, 1, 1, '#ffe9a8');
    if (Math.sin(t * 3.2 + wx) > 0.35) {
      P(g, wx + 12, wy + 3, 1, 1, '#fff8d0'); P(g, wx + 11, wy + 4, 1, 1, '#ffe06a');
      P(g, wx + 13, wy + 4, 1, 1, '#ffe06a'); P(g, wx + 12, wy + 5, 1, 1, '#ffe06a');
    }
  }

  function paintFight(g, ev, map, wx, wy, t) {
    var cx = wx + 8, by = wy + 15;
    var bob = Math.sin(t * 2.4) > 0.5 ? -1 : 0;
    P(g, cx - 7, by - 1, 14, 3, '#1a1f34');
    P(g, cx - 10, by - 2, 5, 2, '#2a2f48');
    /* danger pennant */
    P(g, wx + 13, wy - 8, 1, 12, '#3a2418');
    P(g, wx + 13, wy - 8, 5, 4, '#e04a3e'); P(g, wx + 14, wy - 7, 3, 2, '#ff8a72');
    P(g, wx + 15, wy - 7, 1, 2, '#fff0c4');
    var fa = root.FoeArt;
    if (fa && typeof fa.draw === 'function') {
      try {
        g.save();
        if (typeof g.translate === 'function') g.translate(cx, by + 1);
        if (typeof g.scale === 'function') g.scale(0.78, 0.78);
        fa.draw(g, fightFoeId(map, ev), 0, 0, 'idle', t);
        g.restore();
        return;
      } catch (err) {
        try { g.restore(); } catch (e2) { /* ignore */ }
      }
    }
    /* fallback crossed-swords emblem */
    P(g, cx - 6, by - 18 + bob, 12, 14, '#241a3a');
    P(g, cx - 5, by - 17 + bob, 10, 12, '#3f2a66');
    L(g, cx - 4, by - 15 + bob, cx + 4, by - 5 + bob, '#e8f0f8');
    L(g, cx + 4, by - 15 + bob, cx - 4, by - 5 + bob, '#e8f0f8');
    P(g, cx - 4, by - 8 + bob, 3, 1, '#ffd05a'); P(g, cx + 2, by - 8 + bob, 3, 1, '#ffd05a');
    P(g, cx - 1, by - 12 + bob, 2, 2, '#ff8a72');
  }

  function paintNpc(g, ev, wx, wy, t) {
    var cx = wx + 8, by = wy + 15;
    var seed = 0, s = String(ev && (ev.id || ev.name) || 'npc');
    for (var i = 0; i < s.length; i++) seed = (seed * 31 + s.charCodeAt(i)) >>> 0;
    var palettes = [
      { tunic: '#2f7f8a', hi: '#67c1c2', lo: '#1d5566', trim: '#ffd05a', hat: '#c98b55' },
      { tunic: '#7a4fa8', hi: '#b08ad8', lo: '#4f2f78', trim: '#ffe08a', hat: '#42648c' },
      { tunic: '#3f8a4e', hi: '#7fd086', lo: '#25603c', trim: '#f0d070', hat: '#b07840' },
      { tunic: '#b06a3a', hi: '#e6a268', lo: '#744226', trim: '#9ff4ff', hat: '#3d5d78' }
    ];
    var pal = palettes[seed % palettes.length];
    var bob = Math.sin(t * 2.2 + (seed % 7)) > 0.55 ? -1 : 0;
    P(g, cx - 6, by - 1, 12, 3, '#17323c');
    P(g, cx - 3, by - 5, 2, 4, pal.lo); P(g, cx + 1, by - 5, 2, 4, pal.lo);
    P(g, cx - 4, by - 2, 3, 2, '#3a2a2c'); P(g, cx + 1, by - 2, 3, 2, '#3a2a2c');
    /* tunic */
    P(g, cx - 5, by - 12 + bob, 10, 8, '#141a2c');
    P(g, cx - 4, by - 11 + bob, 8, 6, pal.tunic);
    P(g, cx - 4, by - 11 + bob, 2, 5, pal.hi);
    P(g, cx + 2, by - 10 + bob, 2, 5, pal.lo);
    P(g, cx - 4, by - 6 + bob, 8, 1, pal.trim);
    P(g, cx - 1, by - 10 + bob, 2, 4, pal.lo);
    /* arms */
    P(g, cx - 6, by - 11 + bob, 2, 4, pal.lo); P(g, cx + 4, by - 11 + bob, 2, 4, pal.lo);
    P(g, cx - 6, by - 8 + bob, 2, 2, '#f6cc9e'); P(g, cx + 4, by - 8 + bob, 2, 2, '#f6cc9e');
    /* head and hat/hair */
    P(g, cx - 4, by - 18 + bob, 8, 7, '#141a2c');
    P(g, cx - 3, by - 17 + bob, 6, 5, '#f6cc9e');
    P(g, cx - 3, by - 18 + bob, 6, 2, pal.hat); P(g, cx - 5, by - 17 + bob, 10, 1, pal.hat);
    P(g, cx - 2, by - 18 + bob, 3, 1, '#fff0c4');
    P(g, cx - 2, by - 15 + bob, 1, 1, '#20233a'); P(g, cx + 1, by - 15 + bob, 1, 1, '#20233a');
    P(g, cx - 1, by - 13 + bob, 2, 1, '#cf946b');
    if (seed % 3 === 0) { P(g, cx + 5, by - 9 + bob, 1, 7, '#c9a46a'); P(g, cx + 4, by - 10 + bob, 3, 2, '#ffd05a'); }
  }

  function paintPet(g, wx, wy, t) {
    var cx = wx + 8, by = wy + 14;
    var tail = Math.round(Math.sin(t * 4 + wx) * 2);
    var blink = Math.sin(t * 1.8 + wx) > 0.94;
    P(g, cx - 6, by - 1, 13, 3, '#17323c');
    P(g, cx - 5, by - 5, 9, 5, '#8f6b4a'); P(g, cx - 4, by - 6, 7, 2, '#b58a5c');
    P(g, cx - 4, by - 8, 7, 5, '#c6925c'); P(g, cx - 3, by - 7, 4, 2, '#e6b77a');
    P(g, cx - 5, by - 11, 2, 3, '#8f6b4a'); P(g, cx + 1, by - 11, 2, 3, '#8f6b4a');
    P(g, cx - 5, by - 10, 1, 2, '#ffb1a8'); P(g, cx + 2, by - 10, 1, 2, '#ffb1a8');
    P(g, cx - 4, by - 8, 7, 4, '#e6b77a');
    P(g, cx - 3, by - 6, 1, 1, blink ? '#c6925c' : '#20233a');
    P(g, cx + 1, by - 6, 1, 1, blink ? '#c6925c' : '#20233a');
    P(g, cx - 1, by - 5, 1, 1, '#ff8fa8');
    P(g, cx - 4, by - 4, 7, 1, '#8f6b4a');
    P(g, cx - 5, by - 2, 2, 2, '#e6b77a'); P(g, cx + 1, by - 2, 2, 2, '#e6b77a');
    P(g, cx + 4, by - 4 + tail, 4, 2, '#b58a5c'); P(g, cx + 7, by - 6 + tail, 2, 3, '#c6925c');
    /* tiny collar bell */
    P(g, cx - 2, by - 4, 5, 1, '#d8343e'); P(g, cx - 1, by - 3, 1, 1, '#ffe070');
  }

  function paintOffering(g, wx, wy, t) {
    var cx = wx + 8, by = wy + 14;
    var glint = 0.5 + 0.5 * Math.sin(t * 3 + wx + wy);
    P(g, cx - 6, by - 1, 12, 3, '#17323c');
    P(g, cx - 5, by - 5, 10, 4, '#6a4029'); P(g, cx - 4, by - 6, 8, 2, '#c98b55');
    P(g, cx - 5, by - 5, 10, 1, '#e8b77c'); P(g, cx - 2, by - 2, 4, 1, '#4a2c1c');
    P(g, cx - 4, by - 9, 8, 4, '#2f1d18'); P(g, cx - 3, by - 9, 6, 3, '#8a5a3c');
    /* moss and leaves */
    P(g, cx - 4, by - 11, 3, 4, '#2f8a52'); P(g, cx - 3, by - 12, 1, 3, '#63c46a');
    P(g, cx - 1, by - 12, 2, 5, '#3f9c56'); P(g, cx + 1, by - 11, 2, 5, '#247246');
    P(g, cx + 2, by - 12, 2, 3, '#58b96a');
    P(g, cx - 2, by - 12, 2, 2, glint > 0.5 ? '#ffe98a' : '#ffd35a');
    P(g, cx + 1, by - 10, 1, 1, '#fff7bf');
    if (glint > 0.65) { P(g, cx - 5, by - 13, 1, 1, '#fff8d0'); P(g, cx + 5, by - 9, 1, 1, '#ffe06a'); }
  }

  function paintTown(g, wx, wy, t, lit) {
    /* Compact, richly colored cluster of three outlined cottages. Anchored
       fully above the shoreline row and clear of the miniature leader. */
    var top = wy - 1;
    var baseY = wy + 14;
    var cx = wx + 8;
    var O = '#18203a';
    var glass = lit ? '#ffe36e' : '#3f6f9c';
    var glassHi = lit ? '#fffbe0' : '#9fd0ee';

    function house(hx, hw, roofTop, wallTop, wallC, pal, doorX, doorW, wins) {
      /* timber-framed wall with dark outline and lit/dark window frames */
      P(g, hx - 1, wallTop, hw + 2, baseY - wallTop, O);
      P(g, hx, wallTop + 1, hw, baseY - wallTop - 1, wallC);
      P(g, hx, wallTop + 1, 1, baseY - wallTop - 1, '#fff4d4');
      P(g, hx + hw - 1, wallTop + 1, 1, baseY - wallTop - 1, '#c7ab7c');
      P(g, hx, wallTop + 1, hw, 1, '#8a5a34');
      P(g, hx, baseY - 1, hw, 1, '#a98d66');
      /* stepped gable roof: dark 1 px silhouette plus shingle bands */
      var rh = Math.max(2, wallTop - roofTop);
      for (var r = 0; r < rh; r++) {
        var tt = r / (rh - 1);
        var half = Math.max(2, Math.round((hw * 0.5 + 1.5) * (0.42 + 0.58 * tt)));
        var rx = hx + Math.floor(hw / 2) - half;
        var rw = half * 2;
        var y = roofTop + r;
        P(g, rx - 1, y, rw + 2, 1, O);
        var col = r === rh - 1 ? pal[2] : (r === 0 ? pal[3] : (r % 2 === 0 ? pal[0] : pal[1]));
        P(g, rx, y, rw, 1, col);
        if (r === 1) P(g, rx + 1, y, Math.max(1, half - 1), 1, pal[3]);
        P(g, rx + rw - 1, y, 1, 1, pal[2]);
      }
      /* dark eave tips over the walls */
      P(g, hx - 2, wallTop - 1, 2, 1, O);
      P(g, hx + hw, wallTop - 1, 2, 1, O);
      /* windows: outlined 4 x 4 frames with 2 x 2 glass */
      for (var wi = 0; wi < wins.length; wi++) {
        var winX = wins[wi][0], winY = wins[wi][1];
        P(g, winX - 1, winY - 1, 4, 4, O);
        P(g, winX, winY, 2, 2, glass);
        P(g, winX, winY, 1, 1, glassHi);
      }
      /* little plank door */
      var doorH = Math.max(3, Math.min(5, baseY - wallTop - 2));
      P(g, doorX, baseY - doorH, doorW, doorH, '#2a1c18');
      P(g, doorX + 1, baseY - doorH + 1, Math.max(1, doorW - 2), doorH - 1, '#7a4628');
      P(g, doorX + 1, baseY - doorH + 1, 1, doorH - 1, '#b57849');
      P(g, doorX + doorW - 2, baseY - Math.ceil(doorH / 2), 1, 1, '#ffd05a');
      P(g, doorX - 1, baseY - 1, 1, 1, '#8e9db0');
      P(g, doorX + doorW, baseY - 1, 1, 1, '#8e9db0');
    }

    /* ground shadow / little common, stays on this tile above the sea */
    P(g, cx - 18, baseY, 36, 1, '#16303a');

    /* tall teal-roofed central hall behind the two flanking cottages */
    var chx = cx - 5;
    house(chx, 11, top, top + 5, '#f3e2bb', ['#2f8fa0', '#46b4bf', '#1e6f84', '#b4f0f2'],
      chx + 4, 3, [[chx + 1, top + 6], [chx + 8, top + 6]]);
    /* chimney on the central roof */
    P(g, chx + 7, top + 1, 5, 5, O);
    P(g, chx + 8, top + 2, 3, 3, '#8a5a45');
    P(g, chx + 8, top + 2, 3, 1, '#cf9268');
    P(g, cx, top, 1, 1, '#fff2b0');

    /* left terracotta-roofed cottage */
    var lhx = cx - 15;
    house(lhx, 9, top + 3, top + 8, '#ecd4a2', ['#d9623a', '#f28755', '#a9432a', '#ffc08a'],
      lhx + 5, 3, [[lhx + 1, top + 10]]);
    /* right golden-roofed cottage */
    var rhx = cx + 7;
    house(rhx, 9, top + 5, top + 9, '#f1e2c0', ['#d69a2f', '#f0bf55', '#9f6c1e', '#ffe9a0'],
      rhx + 1, 3, [[rhx + 6, top + 11]]);

    /* tiny warm beacon glints when the campaign light flag is set */
    if (lit && Math.sin(t * 2.4 + wx) > -0.2) {
      P(g, cx - 10, top + 8, 1, 1, '#fff7c0');
      P(g, cx + 10, top + 3, 1, 1, '#ffe36e');
    }
  }

  function paintTower(g, wx, wy, t, lit) {
    var cx = wx + 8, base = wy + 15;
    var O = '#141c30';
    var S0 = lit ? '#4a5878' : '#374560';
    var S1 = lit ? '#6f82a4' : '#526487';
    var S2 = lit ? '#2c3854' : '#222d47';
    var win = lit ? '#ffe884' : '#3a9fbd';
    var winHi = lit ? '#fffbe0' : '#9fe6f4';
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.6);

    /* shadow and rocky base */
    E(g, cx, base + 1, 15, 3, '#122a3e');
    P(g, cx - 15, base - 4, 30, 5, O);
    P(g, cx - 14, base - 4, 28, 4, S2);
    P(g, cx - 12, base - 3, 24, 2, S0);
    /* lower keep */
    P(g, cx - 12, base - 21, 24, 18, O);
    P(g, cx - 11, base - 20, 22, 17, S0);
    P(g, cx - 11, base - 20, 4, 17, S1);
    P(g, cx + 7, base - 20, 4, 17, S2);
    /* masonry */
    for (var ry = base - 17; ry < base - 3; ry += 4) {
      P(g, cx - 11, ry, 22, 1, S2);
      var off = ((ry - base) % 8 === 0) ? -5 : 0;
      P(g, cx + off, ry, 1, 4, S2); P(g, cx + off + 11, ry, 1, 4, S2);
    }
    /* buttresses */
    P(g, cx - 15, base - 18, 4, 15, O); P(g, cx - 14, base - 17, 3, 13, S1); P(g, cx + 11, base - 18, 4, 15, O);
    P(g, cx + 12, base - 17, 3, 13, S2);
    /* doorway with steps */
    P(g, cx - 5, base - 12, 10, 11, O);
    P(g, cx - 4, base - 11, 8, 10, '#14233e');
    P(g, cx - 3, base - 10, 6, 9, '#223454');
    P(g, cx, base - 10, 1, 9, '#0e1a30');
    P(g, cx - 4, base - 13, 9, 2, S1); P(g, cx - 5, base - 14, 11, 1, '#a8b8d0');
    P(g, cx - 4, base - 9, 1, 1, win); P(g, cx + 3, base - 9, 1, 1, win);
    /* lower windows */
    P(g, cx - 9, base - 17, 3, 4, O); P(g, cx - 8, base - 16, 1, 2, win);
    P(g, cx + 6, base - 17, 3, 4, O); P(g, cx + 7, base - 16, 1, 2, win);
    /* mid tier with crenellated shoulders */
    P(g, cx - 9, base - 33, 18, 13, O);
    P(g, cx - 8, base - 32, 16, 12, S0);
    P(g, cx - 8, base - 32, 3, 12, S1);
    P(g, cx + 5, base - 32, 3, 12, S2);
    for (var cxp = cx - 8; cxp < cx + 8; cxp += 4) {
      P(g, cxp, base - 34, 2, 3, O); P(g, cxp, base - 34, 2, 2, S0);
    }
    P(g, cx - 8, base - 28, 16, 1, S2);
    P(g, cx - 8, base - 24, 16, 1, S2);
    /* tall lit/dark window */
    P(g, cx - 2, base - 31, 4, 7, O); P(g, cx - 1, base - 30, 2, 5, win);
    P(g, cx - 1, base - 30, 1, 3, winHi);
    if (lit) { P(g, cx - 3, base - 32, 6, 1, '#ffd766'); P(g, cx - 2, base - 31, 4, 1, '#fff0a8'); }
    /* upper watch / crown */
    P(g, cx - 6, base - 41, 12, 9, O);
    P(g, cx - 5, base - 40, 10, 8, S0);
    P(g, cx - 5, base - 40, 2, 8, S1);
    P(g, cx + 3, base - 40, 2, 8, S2);
    /* battlements */
    P(g, cx - 7, base - 42, 14, 2, O);
    for (var bx = cx - 7; bx < cx + 6; bx += 3) {
      P(g, bx, base - 43, 2, 2, O);
      P(g, bx, base - 43, 2, 1, S1);
    }
    P(g, cx - 1, base - 39, 2, 4, O); P(g, cx, base - 38, 1, 2, win);
    /* beacon crown */
    D(g, cx, base - 45, 2, O);
    D(g, cx, base - 45, lit ? 2 : 1, lit ? (pulse > 0.45 ? '#fff6c4' : '#ffe070') : '#4aa8c4');
    P(g, cx, base - 49, 1, 3, lit ? '#ffe884' : '#3a8fa8');
    if (lit) {
      P(g, cx, base - 57, 1, 9, '#fff6c4');
      P(g, cx - 1, base - 53, 1, 4, '#ffe884'); P(g, cx + 1, base - 53, 1, 4, '#ffe884');
      P(g, cx - 4, base - 46, 2, 1, '#ffe884'); P(g, cx + 3, base - 46, 2, 1, '#ffe884');
      if (pulse > 0.6) { P(g, cx - 5, base - 50, 1, 1, '#fffbe0'); P(g, cx + 5, base - 49, 1, 1, '#fffbe0'); }
    } else {
      P(g, cx - 2, base - 48, 1, 1, '#5fb6d0'); P(g, cx + 2, base - 47, 1, 1, '#3a8fa8');
    }
    /* mossy cracks */
    P(g, cx - 10, base - 9, 2, 4, '#2f5f4e'); P(g, cx + 8, base - 25, 2, 3, '#2f5f4e');
    P(g, cx - 12, base - 3, 4, 2, '#2a4f44');
  }

  function paintForest(g, wx, wy, t) {
    var cx = wx + 8, by = wy + 15;
    var sway = Math.sin(t * 1.5 + wx) > 0.5 ? 1 : 0;
    E(g, cx, by, 14, 3, '#122a30');
    /* dark trail into the woods */
    P(g, cx - 5, by - 12, 10, 12, '#142e2a');
    P(g, cx - 3, by - 10, 6, 10, '#1d3c32');
    P(g, cx - 2, by - 4, 4, 2, '#7b8a52'); P(g, cx - 1, by - 8, 3, 2, '#6e7c49');
    /* trunks */
    P(g, cx - 12, by - 22, 6, 22, '#2a1c18'); P(g, cx - 11, by - 21, 4, 20, '#5c3f2c');
    P(g, cx - 10, by - 21, 1, 19, '#8a643f');
    P(g, cx + 6, by - 22, 6, 22, '#2a1c18'); P(g, cx + 7, by - 21, 4, 20, '#543a29');
    P(g, cx + 8, by - 20, 1, 18, '#7d5a3b');
    /* roots */
    P(g, cx - 14, by - 4, 6, 2, '#3f2a20'); P(g, cx + 8, by - 4, 6, 2, '#3f2a20');
    P(g, cx - 12, by - 2, 3, 2, '#5c3f2c'); P(g, cx + 9, by - 2, 3, 2, '#5c3f2c');
    /* canopy arch */
    E(g, cx - 8, by - 27, 9, 6, '#163a2b');
    E(g, cx + 8, by - 27, 9, 6, '#163a2b');
    E(g, cx, by - 31, 11, 6, '#123024');
    E(g, cx - 8, by - 28, 7, 5, '#266b42');
    E(g, cx + 8, by - 28, 7, 5, '#226040');
    E(g, cx + sway, by - 31, 9, 5, '#2f7f4e');
    D(g, cx - 6, by - 32, 3, '#3f9c56'); D(g, cx + 4, by - 30, 3, '#3b9453');
    P(g, cx - 3 + sway, by - 36, 5, 2, '#64bd66'); P(g, cx + 5, by - 35, 2, 1, '#8fdc78');
    P(g, cx - 7, by - 24, 4, 2, '#18452f'); P(g, cx + 4, by - 24, 4, 2, '#143a29');
    /* hanging vines and fireflies */
    P(g, cx - 6, by - 22, 1, 6, '#3f8f56'); P(g, cx + 5, by - 22, 1, 5, '#357e4e');
    P(g, cx - 7, by - 16, 1, 2, '#63c46a'); P(g, cx + 6, by - 16, 1, 2, '#63c46a');
    if (Math.sin(t * 2.6 + 1) > 0.2) { P(g, cx - 4, by - 14, 1, 1, '#ffe884'); P(g, cx + 3, by - 18, 1, 1, '#b8f4a0'); }
    if (Math.sin(t * 2.2 + 3) > 0.55) P(g, cx + 1, by - 12, 1, 1, '#fff6c4');
    /* small carved marker */
    P(g, cx - 2, by - 6, 4, 4, '#3f2518'); P(g, cx - 1, by - 5, 2, 2, '#d8b06a');
  }

  function paintShrine(g, wx, wy, t) {
    var cx = wx + 8, by = wy + 15;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + 1);
    E(g, cx, by, 14, 3, '#17323c');
    /* stone steps */
    P(g, cx - 12, by - 3, 24, 3, '#4a586e'); P(g, cx - 12, by - 3, 24, 1, '#9aa9bc');
    P(g, cx - 9, by - 6, 18, 3, '#6d7c90'); P(g, cx - 9, by - 6, 18, 1, '#b4c1d0');
    /* pillars */
    P(g, cx - 10, by - 24, 5, 18, '#39485e'); P(g, cx - 9, by - 23, 4, 17, '#8e9db0');
    P(g, cx - 9, by - 23, 1, 16, '#c6d2de'); P(g, cx - 6, by - 22, 1, 15, '#5b6a80');
    P(g, cx + 5, by - 24, 5, 18, '#39485e'); P(g, cx + 6, by - 23, 4, 17, '#7d8ca0');
    P(g, cx + 7, by - 23, 1, 16, '#aebccb'); P(g, cx + 9, by - 22, 1, 15, '#526176');
    /* inner alcove and glowing basin */
    P(g, cx - 5, by - 22, 10, 16, '#16233c');
    P(g, cx - 4, by - 20, 8, 14, '#1f3252');
    P(g, cx - 3, by - 13, 6, 5, '#38445c'); P(g, cx - 2, by - 14, 4, 2, '#73829a');
    var gc = pulse > 0.5 ? '#7fe9f2' : '#3fa8c4';
    P(g, cx - 2, by - 18, 4, 5, gc); P(g, cx - 1, by - 19, 2, 6, pulse > 0.5 ? '#d9fbff' : '#9fe6f0');
    P(g, cx, by - 21, 1, 2, '#c8f8ff');
    if (pulse > 0.6) { P(g, cx - 4, by - 17, 1, 1, '#9ff4ff'); P(g, cx + 3, by - 15, 1, 1, '#9ff4ff'); }
    /* curved tiled roof */
    P(g, cx - 13, by - 28, 26, 4, '#263650'); P(g, cx - 12, by - 30, 24, 3, '#3f6c78');
    P(g, cx - 13, by - 27, 26, 1, '#8fd0d8'); P(g, cx - 14, by - 26, 3, 1, '#263650'); P(g, cx + 11, by - 26, 3, 1, '#263650');
    P(g, cx - 9, by - 32, 18, 3, '#4b7f88'); P(g, cx - 8, by - 33, 16, 1, '#9ad8dc');
    P(g, cx - 4, by - 35, 8, 3, '#31505c'); P(g, cx - 3, by - 36, 6, 1, '#7db5b8');
    /* moss and dangling charms */
    P(g, cx - 11, by - 25, 4, 3, '#3f7d56'); P(g, cx + 8, by - 25, 3, 2, '#356b4c');
    P(g, cx - 11, by - 10, 3, 4, '#3d7d50'); P(g, cx + 8, by - 8, 2, 3, '#397850');
    P(g, cx - 8, by - 22, 1, 4, '#d9b25c'); P(g, cx + 7, by - 22, 1, 3, '#d9b25c');
    P(g, cx - 8, by - 18, 1, 1, '#ffe08a'); P(g, cx + 7, by - 19, 1, 1, '#ffe08a');
  }

  function paintBeach(g, wx, wy, t) {
    var cx = wx + 8, by = wy + 15;
    var sway = Math.sin(t * 1.7 + wx) > 0.4 ? 1 : 0;
    E(g, cx, by, 14, 3, '#17323c');
    /* dune mound */
    E(g, cx - 1, by - 2, 12, 3, '#d9b478'); E(g, cx - 1, by - 3, 9, 2, '#f1d698');
    P(g, cx - 10, by - 2, 16, 1, '#b98f5d');
    /* little wave curling at the dune edge */
    P(g, cx - 13, by - 1, 5, 2, '#3fa8c8'); P(g, cx - 13, by - 2, 4, 1, '#c8f8ff');
    P(g, cx + 8, by - 2, 5, 2, '#3fa8c8'); P(g, cx + 9, by - 3, 3, 1, '#c8f8ff');
    /* leaning palm trunk */
    L(g, cx - 4, by - 4, cx + 2, by - 22, '#5a3a26');
    L(g, cx - 3, by - 4, cx + 3, by - 22, '#c08a52');
    L(g, cx - 2, by - 4, cx + 4, by - 22, '#8a5a3c');
    P(g, cx - 5, by - 4, 5, 2, '#6a452a');
    /* palm fronds */
    var fc = ['#1f6b42', '#2f8f52', '#4fb463', '#8fdc78'];
    L(g, cx + 2, by - 22, cx - 8, by - 26 + sway, fc[0]); L(g, cx + 2, by - 22, cx - 7, by - 25 + sway, fc[1]);
    L(g, cx + 2, by - 22, cx - 6, by - 19, fc[0]); L(g, cx + 2, by - 22, cx - 5, by - 18, fc[1]);
    L(g, cx + 2, by - 22, cx + 10, by - 27 + sway, fc[1]); L(g, cx + 2, by - 22, cx + 8, by - 25 + sway, fc[2]);
    L(g, cx + 2, by - 22, cx + 10, by - 19, fc[1]); L(g, cx + 2, by - 22, cx + 8, by - 18, fc[0]);
    L(g, cx + 2, by - 22, cx + 1, by - 30 + sway, fc[2]); L(g, cx + 1, by - 22, cx - 2, by - 29 + sway, fc[3]);
    P(g, cx, by - 23, 5, 3, '#1a5a3c'); P(g, cx + 1, by - 24, 2, 1, '#3f9c56');
    P(g, cx - 1, by - 22, 2, 2, '#3a2518'); P(g, cx + 3, by - 22, 2, 2, '#3a2518');
    /* shell and starfish */
    P(g, cx - 8, by - 4, 2, 2, '#fff0d0'); P(g, cx - 8, by - 4, 1, 1, '#ffb1c8');
    P(g, cx + 5, by - 4, 3, 2, '#ff8a72'); P(g, cx + 6, by - 5, 1, 1, '#ffd0a0');
    /* tiny surf board marker */
    P(g, cx - 12, by - 10, 3, 7, '#8a5a3c'); P(g, cx - 12, by - 11, 3, 2, '#e04a3e');
    P(g, cx - 12, by - 9, 1, 4, '#f4d8a0');
  }

  function paintBridgeEvent(g, wx, wy, t) {
    /* event art bridge is only active while the crossing is unset: draw it
       broken, with the same bright stone / dark outline language as tiles */
    var wob = Math.round(Math.sin(t * 2.8 + wx) * 1);
    var O = '#18213a';
    var D0 = '#d7dfec', D1 = '#f6f8fd', D2 = '#a9b5c9', D3 = '#6d7b94';
    var seg = (Math.floor(t * 3) % 2) ? '#4aa8cc' : '#3f97be';
    /* dark churning gap with bright foam */
    P(g, wx, wy + 7, 16, 9, '#154a72');
    P(g, wx + 3, wy + 9, 10, 3, seg);
    P(g, wx + 3, wy + 9, 5, 1, '#eaffff'); P(g, wx + 9, wy + 11, 4, 1, '#a8f0ff');
    P(g, wx + 6, wy + 8, 4, 1, '#8fe8ff');
    /* clearly outlined stone abutments on each side */
    P(g, wx, wy + 4, 7, 5, O); P(g, wx + 1, wy + 5, 5, 3, D0); P(g, wx + 1, wy + 5, 5, 1, D1); P(g, wx + 1, wy + 7, 4, 1, D2);
    P(g, wx + 9, wy + 5, 7, 5, O); P(g, wx + 10, wy + 6, 5, 3, D0); P(g, wx + 10, wy + 6, 5, 1, D1); P(g, wx + 10, wy + 8, 4, 1, D2);
    /* hanging splintered beams */
    P(g, wx + 3, wy + 9, 2, 4, O); P(g, wx + 3, wy + 9, 1, 3, '#b9793f');
    P(g, wx + 11, wy + 9, 2, 3, O); P(g, wx + 12, wy + 9, 1, 2, '#f5c58a');
    P(g, wx + 7, wy + 12, 2, 4, O); P(g, wx + 7, wy + 12, 1, 3, '#6e4428');
    P(g, wx + 6, wy + 8, 4, 1, '#f6f8fd'); P(g, wx + 8, wy + 9, 1, 2, '#eaffff');
    /* bright warning pennant on a dark post */
    P(g, wx + 5, wy + 2, 1, 6, O);
    P(g, wx + 6, wy + 2, 5, 3, O);
    P(g, wx + 6, wy + 3 + wob, 4, 1, '#e8433e');
    P(g, wx + 7, wy + 3 + wob, 2, 1, '#ff9a84');
    P(g, wx + 1, wy + 11, 1, 1, '#6fcf7b'); P(g, wx + 13, wy + 4, 1, 1, '#6fcf7b');
  }

  function paintGate(g, wx, wy, lit) {
    /* low town gateway so it sits cleanly inside the wall row */
    P(g, wx - 4, wy + 12, 24, 4, '#17323c');
    P(g, wx - 4, wy + 1, 24, 14, '#1b2740');
    P(g, wx - 3, wy + 2, 22, 12, '#4c5d78');
    P(g, wx - 3, wy + 2, 22, 2, '#9db0c8');
    P(g, wx - 3, wy + 4, 22, 1, '#2e3b54');
    /* crenellations */
    for (var i = 0; i < 5; i++) {
      P(g, wx - 4 + i * 5, wy, 3, 3, '#1b2740');
      P(g, wx - 4 + i * 5, wy, 3, 1, '#b6c6da');
    }
    /* archway and portcullis */
    P(g, wx + 1, wy + 5, 14, 11, '#141d30');
    P(g, wx + 2, wy + 6, 12, 10, '#1d2b44');
    P(g, wx + 2, wy + 5, 12, 2, '#334663');
    for (var bx = wx + 4; bx < wx + 14; bx += 3) P(g, bx, wy + 5, 1, 10, '#53657e');
    P(g, wx + 2, wy + 9, 12, 1, '#53657e');
    /* open door hint */
    P(g, wx + 5, wy + 10, 6, 6, '#2c3f5c'); P(g, wx + 6, wy + 11, 1, 5, '#3f5878'); P(g, wx + 9, wy + 11, 1, 5, '#3f5878');
    /* lanterns and banner */
    var lamp = lit ? '#ffe884' : '#8fb4d0';
    P(g, wx - 2, wy + 6, 3, 4, '#25344e'); P(g, wx - 1, wy + 7, 1, 2, lamp);
    P(g, wx + 15, wy + 6, 3, 4, '#25344e'); P(g, wx + 16, wy + 7, 1, 2, lamp);
    P(g, wx + 14, wy + 3, 2, 7, '#b8404a'); P(g, wx + 15, wy + 4, 1, 4, '#ffd05a');
    P(g, wx - 4, wy + 15, 24, 1, '#2a364e');
  }

  function paintCottageEvent(g, wx, wy, t, lit, style) {
    drawCottage(g, wx - 6, wy - 10, 28, 26, wx + 8, wy + 16, t, lit, style || 'cottage');
  }

  function paintStairs(g, wx, wy, t, up) {
    P(g, wx + 1, wy + 2, 14, 13, '#18233a');
    P(g, wx + 2, wy + 3, 12, 12, '#2b3a54');
    if (up) {
      P(g, wx + 3, wy + 3, 10, 3, '#8fa3bd'); P(g, wx + 4, wy + 4, 8, 1, '#d8e2f0');
      P(g, wx + 3, wy + 7, 10, 2, '#6d809c'); P(g, wx + 3, wy + 10, 10, 2, '#516480');
      P(g, wx + 6, wy + 1, 4, 2, '#ffd35a'); P(g, wx + 7, wy, 2, 2, '#fff2b0');
    } else {
      P(g, wx + 3, wy + 3, 10, 2, '#6d809c');
      for (var i = 0; i < 4; i++) {
        P(g, wx + 3, wy + 6 + i * 2, 10, 2, i % 2 ? '#445772' : '#3a4b66');
        P(g, wx + 4, wy + 6 + i * 2, 8, 1, i % 2 ? '#637894' : '#556a86');
      }
      P(g, wx + 2, wy + 2, 12, 1, '#a8b9d0');
      P(g, wx + 6, wy + 9, 4, 2, '#ffd35a'); P(g, wx + 7, wy + 10, 2, 1, '#fff2b0');
    }
    /* side rails */
    P(g, wx, wy + 3, 2, 12, '#1b2740'); P(g, wx + 14, wy + 3, 2, 12, '#1b2740');
    P(g, wx, wy + 3, 1, 11, '#7a8ea8'); P(g, wx + 15, wy + 3, 1, 11, '#52667e');
  }

  function paintDoor(g, wx, wy, t, lit) {
    P(g, wx + 1, wy + 1, 14, 15, '#1b253a');
    P(g, wx + 2, wy + 2, 12, 14, '#6d809c');
    P(g, wx + 2, wy + 2, 12, 2, '#b2c2d8');
    P(g, wx + 3, wy + 4, 10, 12, '#442619');
    P(g, wx + 4, wy + 5, 8, 11, '#7a4628');
    P(g, wx + 5, wy + 5, 2, 10, '#a66a3e');
    P(g, wx + 9, wy + 5, 1, 10, '#5a3520');
    P(g, wx + 10, wy + 10, 1, 2, '#ffd05a'); P(g, wx + 10, wy + 9, 1, 1, '#fff2b0');
    P(g, wx + 4, wy + 13, 8, 2, '#5a3520');
    if (lit) P(g, wx + 7, wy + 2, 2, 1, '#ffe884');
  }

  function paintBed(g, wx, wy, t) {
    P(g, wx + 1, wy + 14, 14, 2, '#17323c');
    P(g, wx, wy + 2, 3, 14, '#3a2418'); P(g, wx, wy + 2, 2, 13, '#6a4029');
    P(g, wx + 2, wy + 4, 13, 11, '#3a2418');
    P(g, wx + 3, wy + 5, 11, 9, '#d9c9a8');
    P(g, wx + 4, wy + 5, 8, 3, '#f8f2e4'); P(g, wx + 5, wy + 5, 4, 2, '#ffffff');
    P(g, wx + 4, wy + 9, 10, 5, '#b8404a'); P(g, wx + 4, wy + 9, 10, 1, '#e06a60');
    P(g, wx + 4, wy + 12, 10, 1, '#8a2a3a'); P(g, wx + 13, wy + 9, 1, 5, '#7a1e2a');
    P(g, wx + 6, wy + 10, 2, 1, '#ffd8a0'); P(g, wx + 9, wy + 11, 2, 1, '#ffd8a0');
  }

  function paintCounter(g, wx, wy, t) {
    P(g, wx + 1, wy + 15, 15, 1, '#17323c');
    P(g, wx, wy + 6, 16, 10, '#3a2418');
    P(g, wx + 1, wy + 7, 14, 4, '#c98b55'); P(g, wx + 1, wy + 7, 14, 1, '#e8b77c');
    P(g, wx + 1, wy + 11, 14, 4, '#8a5a36'); P(g, wx + 2, wy + 12, 12, 1, '#a66e40');
    P(g, wx + 3, wy + 11, 1, 4, '#5a3520'); P(g, wx + 8, wy + 11, 1, 4, '#5a3520'); P(g, wx + 12, wy + 11, 1, 4, '#5a3520');
    /* wares on the counter */
    P(g, wx + 2, wy + 3, 3, 4, '#2f7f8a'); P(g, wx + 2, wy + 3, 3, 1, '#8fd8e0'); P(g, wx + 3, wy + 2, 1, 1, '#e8d2a0');
    P(g, wx + 7, wy + 4, 4, 3, '#8a5a3c'); P(g, wx + 8, wy + 3, 2, 1, '#ffd05a');
    P(g, wx + 12, wy + 4, 3, 3, '#d9b25c'); P(g, wx + 13, wy + 3, 1, 2, '#fff2b0');
  }

  function paintCrystal(g, wx, wy, t, lit) {
    var cx = wx + 8, by = wy + 15;
    var pulse = 0.5 + 0.5 * Math.sin(t * 3 + wx);
    var cA = lit ? '#ffd35a' : '#5fd6e6';
    var cB = lit ? '#fff2b0' : '#b49cf4';
    var cC = lit ? '#c88a2e' : '#2f7fa8';
    E(g, cx, by, 10, 3, '#17323c');
    D(g, cx, by - 3, 8, '#232b50'); D(g, cx - 2, by - 4, 6, '#3c4a78');
    /* central shard */
    P(g, cx - 1, by - 24, 3, 16, cC);
    P(g, cx - 2, by - 20, 5, 12, cA);
    P(g, cx - 1, by - 22, 2, 12, pulse > 0.5 ? '#ffffff' : cB);
    P(g, cx, by - 26, 1, 4, cA);
    /* side shards */
    P(g, cx - 6, by - 15, 3, 11, cC); P(g, cx - 5, by - 17, 2, 12, cA); P(g, cx - 5, by - 16, 1, 5, cB);
    P(g, cx + 4, by - 17, 3, 13, cC); P(g, cx + 5, by - 18, 2, 12, cA); P(g, cx + 5, by - 16, 1, 6, cB);
    /* base prongs and glints */
    P(g, cx - 2, by - 8, 2, 5, cC); P(g, cx + 2, by - 7, 2, 4, cC);
    if (pulse > 0.4) {
      P(g, cx - 4, by - 25, 1, 1, '#ffffff'); P(g, cx + 5, by - 21, 1, 1, '#fff8d0');
      P(g, cx + 2, by - 27, 1, 1, pulse > 0.7 ? '#ffffff' : cB);
    }
    if (pulse > 0.75) { P(g, cx - 8, by - 18, 1, 1, cA); P(g, cx + 8, by - 14, 1, 1, cA); }
  }

  function paintSwitch(g, wx, wy, t) {
    var cx = wx + 8, by = wy + 15;
    var ang = Math.sin(t * 1.6 + wx) > 0 ? 1 : 0;
    P(g, cx - 8, by - 1, 16, 2, '#17323c');
    P(g, cx - 7, by - 8, 14, 7, '#23284a'); P(g, cx - 6, by - 9, 12, 3, '#4a568a');
    P(g, cx - 6, by - 9, 12, 1, '#8a98c8');
    P(g, cx - 3, by - 7, 6, 2, '#1a1e3a'); P(g, cx - 2, by - 7, 4, 1, '#6fd6e6');
    /* lever */
    P(g, cx - 1, by - 17, 2, 9, '#2a1c14'); P(g, cx - 1, by - 17, 1, 8, '#d8b06a');
    P(g, cx - 3, by - 19 + ang, 6, 4, '#3a2418'); P(g, cx - 2, by - 18 + ang, 4, 2, '#ffd05a');
    P(g, cx - 1, by - 18 + ang, 1, 1, '#fff8d0');
    P(g, cx + 5, by - 5, 1, 1, '#8ff0a8'); P(g, cx - 6, by - 5, 1, 1, '#ff9a7a');
  }

  function paintRock(g, wx, wy, t) {
    var cx = wx + 8, by = wy + 15;
    var pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + wx);
    E(g, cx, by, 10, 2, '#17323c');
    P(g, cx - 8, by - 4, 16, 4, '#2a3348');
    P(g, cx - 7, by - 13, 14, 10, '#39455c');
    P(g, cx - 5, by - 16, 10, 5, '#4d5b74');
    P(g, cx - 4, by - 16, 6, 2, '#7f8ea4'); P(g, cx - 1, by - 17, 4, 1, '#a8b8cc');
    P(g, cx + 3, by - 13, 3, 6, '#2d3850'); P(g, cx - 7, by - 6, 4, 3, '#333f55');
    /* moss */
    P(g, cx - 7, by - 5, 4, 2, '#3f7d56'); P(g, cx + 4, by - 7, 3, 2, '#356b4c');
    P(g, cx - 5, by - 14, 1, 2, '#63c46a');
    /* glowing runes */
    var rune = pulse > 0.45 ? '#9ff4ff' : '#4aa8c0';
    P(g, cx - 2, by - 12, 1, 4, rune); P(g, cx - 1, by - 10, 2, 1, rune);
    P(g, cx + 1, by - 12, 1, 4, rune); P(g, cx + 2, by - 12, 2, 1, rune); P(g, cx + 2, by - 9, 2, 1, rune);
    if (pulse > 0.72) { P(g, cx - 4, by - 13, 1, 1, '#ffffff'); P(g, cx + 5, by - 9, 1, 1, '#d9fdff'); }
  }

  function paintFountain(g, wx, wy, t) {
    var cx = wx + 8, by = wy + 15;
    var ph = Math.floor(t * 6) % 3;
    E(g, cx, by, 11, 3, '#17323c');
    P(g, cx - 9, by - 7, 18, 6, '#3d4a60'); P(g, cx - 8, by - 8, 16, 3, '#8e9db0');
    P(g, cx - 7, by - 8, 14, 2, '#3f8fae'); P(g, cx - 5, by - 8, 5, 1, '#bff4ff');
    P(g, cx - 2, by - 19, 4, 11, '#9aa9bc'); P(g, cx - 1, by - 20, 2, 12, '#d8e2f0');
    P(g, cx - 5, by - 21, 10, 3, '#6f7f96'); P(g, cx - 4, by - 23, 8, 2, '#b4c2d2');
    P(g, cx - 1, by - 25, 2, 3, '#7fd6f2');
    /* falling arcs */
    P(g, cx - 5 - ph, by - 17 + ph, 1, 2, '#bff4ff'); P(g, cx + 4 + ph, by - 17 + ph, 1, 2, '#9ff0ff');
    P(g, cx - 7, by - 7 + (ph % 2), 2, 1, '#d9fdff'); P(g, cx + 5, by - 7 + ((ph + 1) % 2), 2, 1, '#d9fdff');
    if (ph === 0) { P(g, cx - 1, by - 27, 1, 1, '#ffffff'); P(g, cx + 1, by - 26, 1, 1, '#9ff4ff'); }
  }

  function paintEventArt(g, ev, map, gState, ex, ey, wx, wy, t, lit) {
    var art = (ev && ev.art) ? String(ev.art) : 'npc';
    var tp = root.TownProps;
    if (art === 'prop') {
      if (tp && typeof tp.prop === 'function' && tp.prop(g, ev, wx, wy, t, lit)) return;
    }
    if (art === 'npc') {
      if (tp && typeof tp.npc === 'function' && tp.npc(g, ev, wx, wy, t, lit)) return;
      paintNpc(g, ev, wx, wy, t); return;
    }
    if (art === 'sign') { paintSign(g, wx, wy, t); return; }
    if (art === 'chest') { paintChest(g, wx, wy, t); return; }
    if (art === 'fight') { paintFight(g, ev, map, wx, wy, t); return; }
    if (art === 'pet') { paintPet(g, wx, wy, t); return; }
    if (art === 'offering') { paintOffering(g, wx, wy, t); return; }
    if (art === 'town') { paintTown(g, wx, wy, t, lit); return; }
    if (art === 'tower') { paintTower(g, wx, wy, t, lit); return; }
    if (art === 'forest') { paintForest(g, wx, wy, t); return; }
    if (art === 'shrine') { paintShrine(g, wx, wy, t); return; }
    if (art === 'beach') { paintBeach(g, wx, wy, t); return; }
    if (art === 'bridge') { paintBridgeEvent(g, wx, wy, t); return; }
    if (art === 'gate') { paintGate(g, wx, wy, lit); return; }
    if (art === 'cottage') { paintCottageEvent(g, wx, wy, t, lit, 'cottage'); return; }
    if (art === 'stairs' || art === 'stairsDown') { paintStairs(g, wx, wy, t, false); return; }
    if (art === 'stairsUp') { paintStairs(g, wx, wy, t, true); return; }
    if (art === 'door') { paintDoor(g, wx, wy, t, lit); return; }
    if (art === 'bed') { paintBed(g, wx, wy, t); return; }
    if (art === 'counter') { paintCounter(g, wx, wy, t); return; }
    if (art === 'crystal') { paintCrystal(g, wx, wy, t, lit); return; }
    if (art === 'switch' || art === 'drain') { paintSwitch(g, wx, wy, t); return; }
    if (art === 'rock') { paintRock(g, wx, wy, t); return; }
    if (art === 'fountain') { paintFountain(g, wx, wy, t); return; }
    /* generic landmark marker */
    P(g, wx + 4, wy + 5, 8, 10, '#232f48'); P(g, wx + 5, wy + 6, 6, 8, '#5b6f90');
    P(g, wx + 7, wy + 8, 2, 2, lit ? '#ffe884' : '#9ff4ff');
  }


  /* ------------------------------------------------------------------ *
   *  Building art (template footprints: walls, roof and door agree)
   * ------------------------------------------------------------------ */
  function drawCottage(g, px, py, pw, ph, doorCenterX, baseY, t, lit, style) {
    px = Math.round(px); py = Math.round(py);
    pw = Math.max(24, Math.round(pw)); ph = Math.max(22, Math.round(ph));
    baseY = Math.round(baseY == null ? py + ph : baseY);
    var wallTop = py + Math.round(ph * 0.42);
    var wallBottom = baseY - 2;
    var roofPal = style === 'inn'
      ? ['#1f6178', '#2b7f96', '#3a9cb2', '#174b62', '#8bd6df']
      : (style === 'store'
        ? ['#3f6b4a', '#4f875c', '#65a26f', '#2e5339', '#b8dc9a']
        : (style === 'ferry'
          ? ['#2a5d8c', '#3a76aa', '#5695c8', '#1f446c', '#a8d8f0']
          : ['#b8402f', '#d15a3a', '#e3764a', '#933024', '#ffb07a']));
    var wallC = '#ecd9aa', wallHi = '#f8ebc8', wallLo = '#cbb488', beam = '#6a4029', beamHi = '#95623a';

    /* shadow and stone foundation */
    E(g, px + pw / 2, baseY + 1, pw * 0.45, 3, '#14303c');
    /* walls */
    P(g, px + 1, wallTop, pw - 2, wallBottom - wallTop + 2, '#2a1c18');
    P(g, px + 2, wallTop + 1, pw - 4, wallBottom - wallTop, wallC);
    P(g, px + 2, wallTop + 1, 2, wallBottom - wallTop, wallHi);
    P(g, px + pw - 4, wallTop + 1, 2, wallBottom - wallTop, wallLo);
    /* timber frame */
    P(g, px + 2, wallTop + 1, pw - 4, 2, beam);
    P(g, px + 2, wallTop + 1, pw - 4, 1, beamHi);
    P(g, px + 2, wallTop + 1, 2, wallBottom - wallTop, beam);
    P(g, px + pw - 4, wallTop + 1, 2, wallBottom - wallTop, beam);
    var midBeamX = px + Math.round(pw * 0.24);
    var midBeam2 = px + Math.round(pw * 0.76);
    if (pw >= 48) {
      P(g, midBeamX, wallTop + 3, 1, wallBottom - wallTop - 2, beam);
      P(g, midBeam2, wallTop + 3, 1, wallBottom - wallTop - 2, beam);
    }
    /* stone footing */
    P(g, px + 1, wallBottom - 3, pw - 2, 5, '#3c4a5e');
    P(g, px + 2, wallBottom - 3, pw - 4, 2, '#74859c');
    P(g, px + 3, wallBottom - 1, 5, 1, '#2b3648');
    P(g, px + pw - 9, wallBottom - 2, 4, 1, '#2b3648');

    /* roof: stepped gable from ridge down to eaves */
    var roofH = Math.max(10, wallTop - py + 4);
    var ridgeY = py + 1;
    var mid = px + pw / 2;
    for (var i = 0; i < roofH; i++) {
      var tt = i / Math.max(1, roofH - 1);
      var half = Math.round(pw * (0.14 + tt * 0.40));
      var y = ridgeY + i;
      var col = (i % 6 === 0) ? roofPal[1] : (i % 6 === 1 ? roofPal[2] : (i % 6 === 3 ? roofPal[3] : roofPal[0]));
      P(g, mid - half, y, half * 2, 1, col);
      P(g, mid - half, y, 2, 1, roofPal[2]);
      if (i % 6 === 0) {
        P(g, mid - half + 3, y, 2, 1, roofPal[4]);
        for (var tx = mid - half + 7; tx < mid + half - 2; tx += 7) P(g, tx, y, 1, 2, roofPal[3]);
      }
      if (i === roofH - 1) {
        P(g, mid - half - 1, y, half * 2 + 2, 2, '#2a1c18');
        P(g, mid - half, y, half * 2, 1, roofPal[3]);
        P(g, mid - half + 1, y + 1, half * 2 - 2, 1, roofPal[1]);
      }
    }
    /* ridge cap and gable edge shading */
    P(g, mid - 4, ridgeY - 1, 8, 2, '#2a1c18');
    P(g, mid - 3, ridgeY - 1, 6, 1, roofPal[4]);
    for (var rj = 0; rj < roofH; rj += 4) {
      var rw = Math.round(pw * (0.14 + (rj / Math.max(1, roofH - 1)) * 0.40));
      P(g, mid - rw, ridgeY + rj, 1, 2, roofPal[3]);
      P(g, mid + rw - 1, ridgeY + rj, 1, 2, roofPal[3]);
    }
    /* chimney and smoke */
    var chX = mid + Math.round(pw * 0.18);
    P(g, chX, ridgeY - 2, 5, 9, '#2a1c18');
    P(g, chX + 1, ridgeY - 1, 3, 7, '#8a5a45');
    P(g, chX, ridgeY - 3, 5, 2, '#b98262');
    P(g, chX + 1, ridgeY - 2, 3, 1, '#e0b090');
    if (t != null && style !== 'ferry') {
      var smoke = Math.floor((t * 2.2 + px * 0.1) % 3);
      P(g, chX + 2 + smoke, ridgeY - 6 - smoke, 1, 1, '#cfd8e4');
      P(g, chX + 3 - smoke, ridgeY - 8 - smoke, 1, 1, '#9fb0c4');
    }

    /* door aligned with the template door tile */
    var doorW = clamp(Math.round(pw * 0.16), 7, 12);
    if (pw < 36) doorW = 8;
    var doorH = clamp(Math.round(ph * 0.34), 9, 18);
    var doorX = Math.round(doorCenterX - doorW / 2);
    var doorY = baseY - doorH - 3;
    /* clamp to footprint */
    doorX = clamp(doorX, px + 4, px + pw - doorW - 4);
    doorY = Math.max(wallTop + 4, doorY);
    P(g, doorX - 1, doorY - 1, doorW + 2, doorH + 1, '#2a1c18');
    P(g, doorX, doorY, doorW, doorH, '#4a2c1c');
    P(g, doorX + 1, doorY + 1, doorW - 2, doorH - 1, '#7a4628');
    P(g, doorX + 1, doorY + 1, Math.max(1, doorW - 4), doorH - 1, '#a2683d');
    P(g, doorX + doorW - 3, doorY + 1, 1, doorH - 1, '#5a3520');
    P(g, doorX + Math.floor(doorW / 2), doorY + 1, 1, doorH - 1, '#6a4029');
    P(g, doorX + doorW - 3, doorY + Math.floor(doorH * 0.55), 1, 2, '#ffd05a');
    P(g, doorX + doorW - 3, doorY + Math.floor(doorH * 0.55), 1, 1, '#fff2b0');
    P(g, doorX - 2, baseY - 3, doorW + 4, 2, '#8e9db0');
    P(g, doorX - 1, baseY - 3, doorW + 2, 1, '#c8d4e0');
    if (lit) P(g, doorX, doorY, doorW, 1, '#ffe884');

    /* windows either side of the door */
    var winCol = lit ? '#ffe37a' : '#31527c';
    var winHi = lit ? '#fff8c8' : '#5c86b0';
    var winY = wallTop + Math.round((wallBottom - wallTop) * 0.42);
    function windowAt(wx, ww) {
      P(g, wx - 1, winY - 1, ww + 2, ww + 3, '#2a1c18');
      P(g, wx, winY, ww, ww + 1, '#5b3b28');
      P(g, wx + 1, winY + 1, ww - 2, ww - 1, winCol);
      P(g, wx + 1, winY + 1, Math.max(1, ww - 3), Math.max(1, ww - 3), winHi);
      P(g, wx + Math.floor(ww / 2), winY + 1, 1, ww - 1, '#3a2a22');
      P(g, wx + 1, winY + Math.floor(ww / 2), ww - 2, 1, '#3a2a22');
      if (lit) { P(g, wx + 1, winY + 1, 1, 1, '#ffffff'); }
      /* flower box or sill */
      if (pw >= 44) {
        P(g, wx - 1, winY + ww + 2, ww + 2, 2, '#5a3a2c');
        P(g, wx + 1, winY + ww + 1, 1, 1, '#3f9c56'); P(g, wx + 3, winY + ww + 1, 1, 1, '#ff8fb0');
      }
    }
    var ww = pw >= 64 ? 7 : 5;
    var leftWin = px + Math.round(pw * 0.17);
    var rightWin = px + Math.round(pw * 0.83) - ww;
    if (doorX - leftWin > ww + 3) windowAt(leftWin, ww);
    if (rightWin - (doorX + doorW) > 4) windowAt(rightWin, ww);

    /* small style accents without hardcoding any campaign state */
    if (style === 'inn' || style === 'store') {
      var awY = wallTop + 3;
      P(g, px + 3, awY, pw - 6, 3, style === 'inn' ? '#2f8088' : '#4f875c');
      P(g, px + 3, awY, pw - 6, 1, style === 'inn' ? '#9be3d4' : '#b8dc9a');
      for (var aw = px + 4; aw < px + pw - 4; aw += 6) P(g, aw, awY + 3, 3, 1, style === 'inn' ? '#e8f8f4' : '#f0e8c0');
    }
    if (style === 'ferry') {
      P(g, px + pw - 14, wallTop + 4, 7, 5, '#f4ecd0');
      P(g, px + pw - 13, wallTop + 5, 5, 3, '#2f7090');
    }
  }

  function drawGateBuilding(g, b, t, lit) {
    var px = b.x * TS, py = b.y * TS, pw = b.w * TS, ph = b.h * TS;
    P(g, px + 1, py + 1, pw - 2, ph - 2, '#1b2740');
    P(g, px + 2, py + 2, pw - 4, ph - 4, '#4c5d78');
    P(g, px + 2, py + 2, pw - 4, 2, '#9db0c8');
    for (var i = 0; i < pw; i += 6) {
      P(g, px + 2 + i, py, 4, 3, '#1b2740');
      P(g, px + 2 + i, py, 4, 1, '#b6c6da');
    }
    for (var ry = py + 7; ry < py + ph - 2; ry += 5) {
      P(g, px + 2, ry, pw - 4, 1, '#2e3b54');
      P(g, px + 5 + ((ry / 5) % 2) * 6, ry, 1, 5, '#2e3b54');
    }
    var dx = b.doorX * TS, dy = b.doorY * TS;
    P(g, dx + 1, dy, 14, 16, '#141d30');
    P(g, dx + 2, dy + 1, 12, 15, '#1d2b44');
    for (var bx = dx + 4; bx < dx + 14; bx += 3) P(g, bx, dy + 1, 1, 15, '#53657e');
    P(g, dx + 2, dy + 8, 12, 1, '#53657e');
    P(g, dx - 3, dy + 3, 3, 5, lit ? '#ffe884' : '#8fb4d0');
    P(g, dx + 16, dy + 3, 3, 5, lit ? '#ffe884' : '#8fb4d0');
  }

  function drawBuilding(g, b, t, lit) {
    var px = b.x * TS, py = b.y * TS, pw = b.w * TS, ph = b.h * TS;
    if (b.art === 'gate') { drawGateBuilding(g, b, t, lit); return; }
    if (b.art === 'tower') {
      /* a footprint-sized tower entrance if a campaign reuses tower as a building */
      var cx = px + pw / 2, base = py + ph;
      P(g, px + 2, py + 4, pw - 4, ph - 6, '#1b2740');
      P(g, px + 4, py + 6, pw - 8, ph - 10, '#3a4a68');
      P(g, px + 4, py + 6, 3, ph - 10, '#667a9c');
      P(g, px + pw - 7, py + 6, 3, ph - 10, '#263452');
      P(g, cx - 5, base - 14, 10, 14, '#141f36');
      P(g, cx - 3, base - 12, 6, 12, '#223454');
      P(g, cx - 2, py + 12, 4, 8, lit ? '#ffe884' : '#2f6f90');
      P(g, cx - 2, base - 30, 4, 5, lit ? '#fff6c4' : '#4aa8c4');
      return;
    }
    var style = (b.art && b.art !== 'cottage') ? String(b.art) : 'cottage';
    var tname = String(b.template || '');
    if (style === 'cottage' && /inn|store|shop|ferry/i.test(tname)) {
      if (/inn/i.test(tname)) style = 'inn';
      else if (/store|shop/i.test(tname)) style = 'store';
      else if (/ferry/i.test(tname)) style = 'ferry';
    }
    var doorX = b.doorX * TS + 8;
    drawCottage(g, px, py, pw, ph, doorX, py + ph - 1, t, lit, style);
  }

  function buildingList(map, gState) {
    var out = [];
    if (!map || !Array.isArray(map.buildings)) return out;
    var tpls = (map.templates && typeof map.templates === 'object') ? map.templates : {};
    for (var i = 0; i < map.buildings.length; i++) {
      var b = map.buildings[i];
      if (!b) continue;
      if (b.when && !testCond(gState, b.when)) continue;
      var tpl = null;
      if (typeof b.template === 'string' && has(tpls, b.template)) tpl = tpls[b.template];
      else if (b.template && typeof b.template === 'object') tpl = b.template;
      if (!tpl) tpl = {};
      var door = (tpl.door && typeof tpl.door === 'object') ? tpl.door : (b.door || { x: 0, y: 0 });
      var bx = Number(b.x) || 0, by = Number(b.y) || 0;
      out.push({
        id: b.id,
        x: bx,
        y: by,
        w: Math.max(1, Math.floor(Number(tpl.w) || 1)),
        h: Math.max(1, Math.floor(Number(tpl.h) || 1)),
        art: String(tpl.art || b.art || 'cottage'),
        template: (typeof b.template === 'string') ? b.template : '',
        doorX: bx + Math.floor(Number(door.x) || 0),
        doorY: by + Math.floor(Number(door.y) || 0)
      });
    }
    return out;
  }

  function activeEventList(map, gState) {
    if (root.Atlas && typeof root.Atlas.events === 'function') {
      try {
        var arr = root.Atlas.events(gState);
        if (Array.isArray(arr)) return arr;
      } catch (err) { /* fall through */ }
    }
    var out = [];
    var list = (map && Array.isArray(map.events)) ? map.events : [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && testCond(gState, list[i].when)) out.push(list[i]);
    }
    return out;
  }

  /* ------------------------------------------------------------------ *
   *  Local interior dressing: warm prop light pools and wall contact
   *  shadows layered over the shared floor tiles.
   * ------------------------------------------------------------------ */
  var ROOM_FLOOR_ARTS = { floor: 1, rug: 1, plank: 1, stone: 1 };
  function drawLocalRoomDetail(g, map, gState, tx0, ty0, tx1, ty1, t, lit, artAt, ox, oy) {
    var i, tx, ty;
    var evs = activeEventList(map, gState);
    for (i = 0; i < evs.length; i++) {
      var ev = evs[i];
      if (!ev) continue;
      var kind = '';
      if (ev.art === 'prop') kind = String(ev.prop || '');
      else if (ev.art === 'fireplace' || ev.art === 'forge' || ev.art === 'candle' || ev.art === 'lamp') kind = String(ev.art);
      if (kind !== 'candle' && kind !== 'lamp' && kind !== 'fireplace' && kind !== 'forge') continue;
      var lx = Number(ev.x), ly = Number(ev.y);
      if (!isFinite(lx) || !isFinite(ly)) continue;
      var cx = lx * TS + 8, cy = ly * TS + 8;
      var rad = (lit || kind === 'fireplace' || kind === 'forge') ? 26 : 20;
      var pulse = 0.5 + 0.5 * Math.sin(t * 2.6 + lx * 1.3 + ly * 0.7);
      if (pulse < 0.18 && kind !== 'fireplace' && kind !== 'forge') rad -= 3;
      var gx0 = Math.max(tx0, Math.floor((cx - rad) / TS));
      var gx1 = Math.min(tx1, Math.floor((cx + rad) / TS));
      var gy0 = Math.max(ty0, Math.floor((cy - rad) / TS));
      var gy1 = Math.min(ty1, Math.floor((cy + rad) / TS));
      for (ty = gy0; ty <= gy1; ty++) {
        for (tx = gx0; tx <= gx1; tx++) {
          if (!ROOM_FLOOR_ARTS[artAt(tx, ty)]) continue;
          for (var py = 0; py < TS; py++) {
            for (var px = 0; px < TS; px++) {
              if (((px + py + tx + ty) & 1) !== 0) continue;
              var wx = tx * TS + px, wy = ty * TS + py;
              var dx = wx + 0.5 - cx, dy = wy + 0.5 - cy;
              var d2 = dx * dx + dy * dy;
              if (d2 > rad * rad) continue;
              var ring = d2 / (rad * rad);
              if (ring > 0.68) continue;
              if (ring > 0.34) P(g, ox + wx, oy + wy, 1, 1, '#f0cf94');
              else P(g, ox + wx, oy + wy, 1, 1, '#f8dfa8');
            }
          }
        }
      }
    }
    /* soft contact shadows where local floor tiles meet walls */
    for (ty = ty0; ty <= ty1; ty++) {
      for (tx = tx0; tx <= tx1; tx++) {
        if (!ROOM_FLOOR_ARTS[artAt(tx, ty)]) continue;
        var bx = ox + tx * TS, by = oy + ty * TS;
        if (artAt(tx, ty - 1) === 'wall') {
          P(g, bx, by, 16, 1, '#6b462c');
          for (var sx = 0; sx < 16; sx += 2) P(g, bx + sx, by + 1, 1, 1, '#9a6a44');
        }
        if (artAt(tx - 1, ty) === 'wall') {
          P(g, bx, by, 1, 16, '#8a5c3a');
          for (var sy = 1; sy < 16; sy += 2) P(g, bx + 1, by + sy, 1, 1, '#b98a5c');
        }
        if (artAt(tx + 1, ty) === 'wall') {
          P(g, bx + 15, by, 1, 16, '#7a4e32');
          for (sy = 1; sy < 16; sy += 2) P(g, bx + 14, by + sy, 1, 1, '#a87a50');
        }
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Animated water, shoreline foam and sparkles
   * ------------------------------------------------------------------ */
  function drawWaterAnim(g, map, gState, tx0, ty0, tx1, ty1, t, artAt) {
    var animRows = (map && Array.isArray(map.rows)) ? map.rows : [];
    var animW = 0, animH = animRows.length;
    for (var ar = 0; ar < animRows.length; ar++) animW = Math.max(animW, String(animRows[ar] || '').length);
    for (var ty = ty0; ty <= ty1; ty++) {
      for (var tx = tx0; tx <= tx1; tx++) {
        var art = artAt(tx, ty);
        if (art !== 'sea' && art !== 'river' && art !== 'water' && art !== 'broken') continue;
        var wx = tx * TS, wy = ty * TS;
        var hv = hash(tx, ty, 811);
        var hv2 = hash(tx, ty, 823);
        var i, px, py;
        if (art === 'sea') {
          /* drifting highlight crests */
          for (i = 0; i < 2; i++) {
            var sp = 4 + i * 3;
            px = Math.floor((hv * 16 + t * (sp + i * 2)) % 18) - 1;
            py = 2 + Math.floor(hash(tx, ty, 830 + i) * 12);
            var wrap = function (xx, yy, ww, col) {
              P(g, wx + xx, wy + yy, ww, 1, col);
              if (xx + ww > 16) P(g, wx + xx - 16, wy + yy, ww, 1, col);
            };
            wrap(px, py, 3, i === 0 ? '#4aa8d0' : '#2f86b8');
            wrap(px, py - 1, 1, '#8fdfff');
            if (hv2 > 0.7) wrap(px + 2, py + 1, 2, '#236fa4');
          }
          if (hv > 0.82) {
            var gl = Math.sin(t * 2.2 + hv * 30);
            if (gl > 0.55) {
              P(g, wx + 3 + Math.floor(hv2 * 10), wy + 5 + Math.floor(hv * 6), 1, 1, '#e6fbff');
              P(g, wx + 4 + Math.floor(hv2 * 10), wy + 5 + Math.floor(hv * 6), 1, 1, '#8fdfff');
            }
          }
          /* foam where water meets land */
          var tick = Math.floor(t * 5);
          if (artAt(tx, ty - 1) !== 'sea' && artAt(tx, ty - 1) !== 'river' && artAt(tx, ty - 1) !== 'water' && ty > 0) {
            for (i = 0; i < 16; i++) {
              if (((i + tick + tx * 3) % 9) < 5) P(g, wx + i, wy + 1, 1, 1, i % 3 === 0 ? '#ffffff' : '#c8f4ff');
              if (((i + tick + tx * 3 + 2) % 9) < 2) P(g, wx + i, wy + 2, 1, 1, '#9fe2f4');
            }
          }
          if (artAt(tx, ty + 1) !== 'sea' && artAt(tx, ty + 1) !== 'river' && artAt(tx, ty + 1) !== 'water' && ty < animH - 1) {
            for (i = 0; i < 16; i++) {
              if ((((i - tick + tx * 5) % 9) + 9) % 9 < 5) P(g, wx + i, wy + 14, 1, 1, i % 3 === 0 ? '#ffffff' : '#c8f4ff');
              if ((((i - tick + tx * 5 + 3) % 9) + 9) % 9 < 2) P(g, wx + i, wy + 13, 1, 1, '#9fe2f4');
            }
          }
          if (artAt(tx - 1, ty) !== 'sea' && artAt(tx - 1, ty) !== 'river' && artAt(tx - 1, ty) !== 'water' && tx > 0) {
            for (i = 0; i < 16; i++) {
              if (((i + tick + ty * 3) % 9) < 5) P(g, wx + 1, wy + i, 1, 1, i % 3 === 0 ? '#ffffff' : '#c8f4ff');
              if (((i + tick + ty * 3 + 2) % 9) < 2) P(g, wx + 2, wy + i, 1, 1, '#9fe2f4');
            }
          }
          if (artAt(tx + 1, ty) !== 'sea' && artAt(tx + 1, ty) !== 'river' && artAt(tx + 1, ty) !== 'water' && tx < animW - 1) {
            for (i = 0; i < 16; i++) {
              if ((((i - tick + ty * 5) % 9) + 9) % 9 < 5) P(g, wx + 14, wy + i, 1, 1, i % 3 === 0 ? '#ffffff' : '#c8f4ff');
              if ((((i - tick + ty * 5 + 3) % 9) + 9) % 9 < 2) P(g, wx + 13, wy + i, 1, 1, '#9fe2f4');
            }
          }
        } else if (art === 'river') {
          /* current streaks flow left to right */
          var flow = (t * 13 + hv * 16) % 16;
          P(g, wx + Math.floor(flow) - 3, wy + 2 + Math.floor(hv2 * 2), 4, 1, '#4aa8cc');
          P(g, wx + Math.floor((flow + 9) % 16) - 2, wy + 9 + Math.floor(hv * 3), 3, 1, '#6fc6dc');
          P(g, wx + Math.floor((flow + 5) % 16), wy + 13, 2, 1, '#bff4ff');
          if (hv > 0.7) {
            var rf = Math.floor((t * 8 + hv * 20) % 14);
            P(g, wx + rf, wy + 11, 1, 1, '#e6fbff');
          }
          var rbank = '#c8f4ff';
          if (artAt(tx, ty - 1) !== 'river' && artAt(tx, ty - 1) !== 'sea' && artAt(tx, ty - 1) !== 'water' && ty > 0) {
            for (i = 0; i < 16; i += 2) P(g, wx + i + (Math.floor(t * 4 + i) % 2), wy + 2, 1, 1, rbank);
          }
          if (artAt(tx, ty + 1) !== 'river' && artAt(tx, ty + 1) !== 'sea' && artAt(tx, ty + 1) !== 'water' && ty < animH - 1) {
            for (i = 0; i < 16; i += 2) P(g, wx + i + (Math.floor(t * 4 + i + 1) % 2), wy + 13, 1, 1, rbank);
          }
          if (artAt(tx - 1, ty) !== 'river' && artAt(tx - 1, ty) !== 'sea' && artAt(tx - 1, ty) !== 'water' && tx > 0) {
            for (i = 0; i < 16; i += 3) P(g, wx + 2, wy + i, 1, 1, '#7fd6e8');
          }
          if (artAt(tx + 1, ty) !== 'river' && artAt(tx + 1, ty) !== 'sea' && artAt(tx + 1, ty) !== 'water' && tx < animW - 1) {
            for (i = 0; i < 16; i += 3) P(g, wx + 13, wy + i, 1, 1, '#7fd6e8');
          }
        } else if (art === 'water') {
          var ripple = (Math.floor(t * 2.5 + hv * 6) % 4);
          var rx = 3 + Math.floor(hv * 7);
          var ry = 4 + Math.floor(hv2 * 7);
          if (ripple === 0) { P(g, wx + rx, wy + ry, 4, 1, '#8fd8e8'); P(g, wx + rx + 1, wy + ry + 1, 2, 1, '#5fb4cc'); }
          else if (ripple === 1) { P(g, wx + rx + 1, wy + ry, 1, 1, '#d9fbff'); P(g, wx + rx - 1, wy + ry + 2, 3, 1, '#4aa0bc'); }
          else { P(g, wx + rx, wy + ry + 1, 2, 1, '#7fcfe0'); }
          if (hv > 0.6 && Math.sin(t * 2.4 + hv * 20) > 0.7) {
            P(g, wx + 2 + Math.floor(hv2 * 9), wy + 3 + Math.floor(hv * 8), 1, 1, '#ffffff');
          }
          var wb = '#d8fbff';
          if (artAt(tx, ty - 1) !== 'water' && artAt(tx, ty - 1) !== 'river' && artAt(tx, ty - 1) !== 'sea' && ty > 0) P(g, wx + 2, wy + 1, 5, 1, wb);
          if (artAt(tx, ty + 1) !== 'water' && artAt(tx, ty + 1) !== 'river' && artAt(tx, ty + 1) !== 'sea' && ty < animH - 1) P(g, wx + 9, wy + 14, 4, 1, wb);
        } else if (art === 'broken') {
          var bp = (t * 9 + hv * 16) % 16;
          P(g, wx + Math.floor(bp), wy + 9, 2, 1, '#8fd6e6');
          P(g, wx + Math.floor((bp + 7) % 16), wy + 12, 2, 1, '#5fb4cc');
          if (hv > 0.5) P(g, wx + 5, wy + 6 + (Math.floor(t * 3 + hv * 4) % 5), 1, 1, '#c8f4ff');
        }
      }
    }
  }

  /* ------------------------------------------------------------------ *
   *  Main renderer
   * ------------------------------------------------------------------ */
  function draw(ctx, gState, x, y, facing, step, t, opts) {
    if (!ctx) return;
    if (!gState || typeof gState !== 'object') gState = {};
    x = Number(x); y = Number(y);
    if (!isFinite(x)) x = 1;
    if (!isFinite(y)) y = 1;
    t = Number(t);
    if (!isFinite(t)) t = 0;
    if (facing !== 'up' && facing !== 'down' && facing !== 'left' && facing !== 'right') facing = 'down';
    var hideLeader = !!(opts && typeof opts === 'object' && opts.hideLeader);
    var map = mapOf(gState);
    var overworld = false;
    if (!map) {
      P(ctx, 0, 0, VIEW_W, VIEW_H, '#0c2438');
      return;
    }
    var dims = mapDims(map);
    if (!dims.w || !dims.h) {
      P(ctx, 0, 0, VIEW_W, VIEW_H, '#0c2438');
      return;
    }
    var profile = map.profile || 'local';
    overworld = profile === 'overworld';
    var lit = isLit(gState);
    var worldW = dims.w * TS, worldH = dims.h * TS;
    var footX = (x + 0.5) * TS;
    var footY = (y + 0.5) * TS;

    var offX, offY;
    if (worldW <= VIEW_W) offX = Math.floor((VIEW_W - worldW) / 2);
    else offX = -clamp(Math.round(footX - VIEW_W / 2), 0, worldW - VIEW_W);
    if (worldH <= VIEW_H) offY = Math.floor((VIEW_H - worldH) / 2);
    else if (overworld) {
      /* Overworld view keeps the leader's feet at screen y=160 (north bias),
         so tall landmarks like the tower crown are not cut off. */
      offY = -clamp(Math.round(footY - 160), 0, worldH - VIEW_H);
    } else {
      offY = -clamp(Math.round(footY - VIEW_H / 2), 0, worldH - VIEW_H);
    }

    P(ctx, 0, 0, VIEW_W, VIEW_H, overworld ? '#0c2438' : '#101828');
    var canTranslate = typeof ctx.translate === 'function' && typeof ctx.save === 'function';
    if (canTranslate) {
      ctx.save();
      ctx.translate(offX, offY);
    }
    var ox = canTranslate ? 0 : offX;
    var oy = canTranslate ? 0 : offY;

    var viewL = -offX, viewT = -offY, viewR = viewL + VIEW_W, viewB = viewT + VIEW_H;
    var tx0 = Math.max(0, Math.floor(viewL / TS) - 1);
    var tx1 = Math.min(dims.w - 1, Math.floor(viewR / TS) + 1);
    var ty0 = Math.max(0, Math.floor(viewT / TS) - 1);
    var ty1 = Math.min(dims.h - 1, Math.floor(viewB / TS) + 1);

    var artMemo = {};
    function artAt(ax, ay) {
      if (ax < 0 || ay < 0 || ax >= dims.w || ay >= dims.h) return 'void';
      var k = ax + ',' + ay;
      if (has(artMemo, k)) return artMemo[k];
      var a = resolveArt(map, gState, ax, ay);
      artMemo[k] = a;
      return a;
    }

    /* terrain */
    var tx, ty;
    var roomWalls = false;
    for (ty = ty0; ty <= ty1; ty++) {
      for (tx = tx0; tx <= tx1; tx++) {
        var tile = resolveTile(map, gState, tx, ty);
        if (!tile) continue;
        var art = String(tile.art || (overworld ? 'grass' : 'floor'));
        if (art === 'wall' && profile === 'local') roomWalls = true;
        if (art === 'void') {
          P(ctx, ox + tx * TS, oy + ty * TS, TS, TS, overworld ? '#0c2438' : '#101828');
          continue;
        }
        var mask = 0;
        if (artAt(tx, ty - 1) === art) mask |= 1;
        if (artAt(tx, ty + 1) === art) mask |= 2;
        if (artAt(tx - 1, ty) === art) mask |= 4;
        if (artAt(tx + 1, ty) === art) mask |= 8;
        var wm = 0;
        if (WATER_ARTS[artAt(tx, ty - 1)]) wm |= 16;
        if (WATER_ARTS[artAt(tx, ty + 1)]) wm |= 32;
        if (WATER_ARTS[artAt(tx - 1, ty)]) wm |= 64;
        if (WATER_ARTS[artAt(tx + 1, ty)]) wm |= 128;
        var v = Math.floor(hash(tx, ty, 700 + artSeed(art)) * 4) % 4;
        var enc = tile.encounter ? 1 : 0;
        if (canTranslate) {
          drawCachedTile(ctx, art, tx * TS, ty * TS, v, mask, wm, enc);
        } else {
          drawCachedTile(ctx, art, ox + tx * TS, oy + ty * TS, v, mask, wm, enc);
        }
      }
    }

    /* animated water pass */
    if (canTranslate) {
      drawWaterAnim(ctx, map, gState, tx0, ty0, tx1, ty1, t, artAt);
    } else {
      ctx.save();
      if (typeof ctx.translate === 'function') ctx.translate(ox, oy);
      drawWaterAnim(ctx, map, gState, tx0, ty0, tx1, ty1, t, artAt);
      ctx.restore();
    }
    if (profile === 'local' && roomWalls) {
      drawLocalRoomDetail(ctx, map, gState, tx0, ty0, tx1, ty1, t, lit, artAt, ox, oy);
    }

    /* buildings, events and the party leader sorted by depth */
    var drawables = [];
    var buildings = buildingList(map, gState);
    var doorIds = {};
    var i;
    for (i = 0; i < buildings.length; i++) {
      (function (bld) {
        doorIds[bld.doorX + ',' + bld.doorY] = bld.id;
        drawables.push({
          y: (bld.y + bld.h) * TS,
          draw: function () { drawBuilding(ctx, bld, t, lit); }
        });
      })(buildings[i]);
    }
    var events = activeEventList(map, gState);
    for (i = 0; i < events.length; i++) {
      (function (ev) {
        if (!ev) return;
        if (ev._building || ev.building) return;
        var ex = Number(ev.x), ey = Number(ev.y);
        if (!isFinite(ex) || !isFinite(ey)) return;
        var dk = ex + ',' + ey;
        if (has(doorIds, dk) && doorIds[dk] === ev.id) return;
        var drawX = Number(ev.drawX), drawY = Number(ev.drawY);
        if (!isFinite(drawX)) drawX = ex;
        if (!isFinite(drawY)) drawY = ey;
        var wx = Math.round(drawX * TS), wy = Math.round(drawY * TS);
        var padX = 3, padUp = 4, padDn = 2;
        if (ev.motion && typeof ev.motion === 'object') { padX = 16; padUp = 10; padDn = 10; }
        if (drawX < tx0 - padX || drawX > tx1 + padX || drawY < ty0 - padUp || drawY > ty1 + padDn) return;
        drawables.push({
          y: wy + 14,
          draw: function () { paintEventArt(ctx, ev, map, gState, ex, ey, wx, wy, t, lit); }
        });
      })(events[i]);
    }
    var drawStep = step;
    if (!hideLeader) {
      drawables.push({
        y: footY + 6,
        draw: function () {
          var sx = Math.round(footX), sy = Math.round(footY + 6);
          if (overworld) {
            drawMiniLeader(ctx, sx, sy, facing, drawStep, t);
          } else if (root.Sanctuary && typeof root.Sanctuary.leader === 'function') {
            try {
              root.Sanctuary.leader(ctx, sx, sy, facing, drawStep);
            } catch (err) {
              drawLeader(ctx, sx, sy, facing, drawStep, t);
            }
          } else {
            drawLeader(ctx, sx, sy, facing, drawStep, t);
          }
        }
      });
    }
    drawables.sort(function (a, b) { return a.y - b.y; });
    for (i = 0; i < drawables.length; i++) drawables[i].draw();

    if (canTranslate) ctx.restore();
  }


  var IslandArt = { draw: draw, terrain: TERRAIN.slice(), arts: ARTS.slice() };
  if (root) root.IslandArt = IslandArt;
  if (typeof module !== 'undefined' && module.exports) module.exports = IslandArt;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
